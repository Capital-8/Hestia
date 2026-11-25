//! W15c — teste de GPU (ESCRITO E NÃO EXECUTADO nesta frente): céu uniforme no mapa octaédrico,
//! pré-filtro de 7 mips e LUT de BRDF contra os literais da referência em CPU (`ibl_cpu`).
//! Roda só na janela de qualidade:
//! `~/hestia-tools/pesado.sh cargo test -p render-atmosphere --test ibl_gpu -- --ignored --test-threads=1`.
//! Sem adaptador, sai sem falhar (`GpuError::NoAdapter`).
//!
//! Um céu uniforme de radiância L tem todos os mips iguais a L (média ponderada de uma constante),
//! então a GPU é comparada com o literal (0,5; 0,25; 1,0) em 16F (tolerância 5e-3) e a LUT com os
//! valores da integração de referência (tolerância 2e-2, absorvendo math rápida do driver).

use render_atmosphere::ibl::{mip_size, IblGpu, IblInputs, BRDF_LUT_SIZE, PREFILTER_MIPS};
use render_atmosphere::ibl_cpu::{brdf_lut, brdf_lut_texel, ibl_specular_cpu, mip_from_roughness, prefilter_chain, IblSettings, SkyMap};
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::{GpuContext, GpuError};

const SOURCE_SIZE: u32 = 32;
const RADIANCE: [f32; 3] = [0.5, 0.25, 1.0];
// Meia precisão exata dos literais acima + alfa 1 (0x3C00).
const SOURCE_BITS: [u16; 4] = [0x3800, 0x3400, 0x3C00, 0x3C00];

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

/// Céu uniforme `SOURCE_SIZE²` em `Rgba16Float` (linha de 256 B, alinhada para `write_texture`).
fn write_uniform_sky(gpu: &GpuContext) -> wgpu::Texture {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("teste.ibl.sky"),
        size: wgpu::Extent3d {
            width: SOURCE_SIZE,
            height: SOURCE_SIZE,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let mut row = Vec::with_capacity(SOURCE_SIZE as usize * 8);
    for _ in 0..SOURCE_SIZE {
        for bits in SOURCE_BITS {
            row.extend_from_slice(&bits.to_le_bytes());
        }
    }
    let data: Vec<u8> = row.iter().copied().cycle().take(row.len() * SOURCE_SIZE as usize).collect();
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &data,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(SOURCE_SIZE * 8),
            rows_per_image: Some(SOURCE_SIZE),
        },
        wgpu::Extent3d {
            width: SOURCE_SIZE,
            height: SOURCE_SIZE,
            depth_or_array_layers: 1,
        },
    );
    texture
}

/// Lê um mip de uma textura `Rgba16Float` (sem padding de linha no retorno).
fn read_mip(gpu: &GpuContext, texture: &wgpu::Texture, width: u32, height: u32, mip: u32) -> Vec<[f32; 4]> {
    let tight = width * 8;
    let padded = tight.div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("teste.ibl.readback"),
        size: u64::from(padded) * u64::from(height),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.ibl.copy") });
    encoder.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: mip,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded),
                rows_per_image: Some(height),
            },
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
    gpu.queue.submit(Some(encoder.finish()));
    let slice = buffer.slice(..);
    let (sender, receiver) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |result| {
        let _ = sender.send(result);
    });
    gpu.device.poll(wgpu::PollType::wait_indefinitely()).expect("poll do readback");
    receiver.recv().expect("canal do readback").expect("map do readback");
    let data = slice.get_mapped_range().expect("faixa mapeada");
    let mut texels = Vec::with_capacity((width * height) as usize);
    for row in 0..height as usize {
        let start = row * padded as usize;
        for column in 0..width as usize {
            let texel = &data[start + column * 8..start + column * 8 + 8];
            let channel = |index: usize| f16_to_f32(u16::from_le_bytes([texel[2 * index], texel[2 * index + 1]]));
            texels.push([channel(0), channel(1), channel(2), channel(3)]);
        }
    }
    drop(data);
    buffer.unmap();
    texels
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn pre_filtro_e_lut_da_gpu_batem_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let sky = write_uniform_sky(&gpu);
    let sky_view = sky.create_view(&wgpu::TextureViewDescriptor::default());
    let ibl = IblGpu::new(&gpu.device, &gpu.queue);
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.ibl") });
    ibl.encode(&mut encoder, &IblInputs { sky: &sky_view });
    gpu.queue.submit(Some(encoder.finish()));

    // Todos os mips do céu uniforme valem L (consulta o mip 0 e o mip 6, 1×1).
    for mip in [0, PREFILTER_MIPS - 1] {
        let size = mip_size(mip);
        assert_eq!(size, 128 >> mip, "dimensão do mip {mip}");
        for texel in read_mip(&gpu, ibl.prefiltered(), size, size, mip) {
            for (channel, expected) in texel.iter().take(3).zip(RADIANCE) {
                assert!((channel - expected).abs() <= 5e-3, "mip {mip}: {texel:?} ≠ {RADIANCE:?}");
            }
        }
    }

    // LUT: texel (63, 0) = espelho branco (1; 0) e (63, 32) ≈ (0,913959; 0,000037). A LUT é
    // `Rgba16Float`: A no R (canal 0), B no G (canal 1), 8 B por texel.
    let lut = read_texture(&gpu, ibl.brdf_lut(), BRDF_LUT_SIZE, BRDF_LUT_SIZE).expect("leitura da LUT");
    let texel_f32 = |x: u32, y: u32| {
        let offset = (y * BRDF_LUT_SIZE + x) as usize * 8;
        [
            f16_to_f32(u16::from_le_bytes([lut[offset], lut[offset + 1]])),
            f16_to_f32(u16::from_le_bytes([lut[offset + 2], lut[offset + 3]])),
        ]
    };
    let mirror = texel_f32(63, 0);
    assert!((mirror[0] - 1.0).abs() <= 2e-2, "A do espelho = {:?}", mirror[0]);
    assert!(mirror[1].abs() <= 2e-2, "B do espelho = {:?}", mirror[1]);
    let mid = texel_f32(63, 32);
    let cpu = brdf_lut_texel(63, 32, BRDF_LUT_SIZE);
    assert!((mid[0] - cpu[0]).abs() <= 2e-2, "A em (63,32): GPU {} × CPU {}", mid[0], cpu[0]);
    assert!((mid[1] - cpu[1]).abs() <= 2e-2, "B em (63,32): GPU {} × CPU {}", mid[1], cpu[1]);
}

/// W21 — a ligação do `fs_ambient` (`mapa(mip(√r·5)) · (F0·A + B)`) bate com a referência em CPU.
///
/// Céu uniforme (todos os mips = L) para isolar o mapeamento de mip e a consulta da LUT: o teste
/// compara a MESMA conta feita com os texels lidos da GPU (mapa + LUT) e com `ibl_specular_cpu`.
#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn ligacao_especular_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let sky = write_uniform_sky(&gpu);
    let sky_view = sky.create_view(&wgpu::TextureViewDescriptor::default());
    let ibl = IblGpu::new(&gpu.device, &gpu.queue);
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("teste.ibl.ligacao"),
    });
    ibl.encode(&mut encoder, &IblInputs { sky: &sky_view });
    gpu.queue.submit(Some(encoder.finish()));

    let lut_gpu = read_texture(&gpu, ibl.brdf_lut(), BRDF_LUT_SIZE, BRDF_LUT_SIZE).expect("leitura da LUT");
    let lut_texel = |x: u32, y: u32| {
        let offset = (y * BRDF_LUT_SIZE + x) as usize * 8;
        [
            f16_to_f32(u16::from_le_bytes([lut_gpu[offset], lut_gpu[offset + 1]])),
            f16_to_f32(u16::from_le_bytes([lut_gpu[offset + 2], lut_gpu[offset + 3]])),
        ]
    };
    // A LUT de referência em CPU (mesma interpolação bilinear da amostragem da GPU).
    let lut_cpu = brdf_lut(BRDF_LUT_SIZE);
    let sky_cpu = SkyMap::uniform(128, RADIANCE);
    let chain_cpu = prefilter_chain(&sky_cpu, &IblSettings::default());

    for (f0, roughness, n_dot_v) in [(0.04, 0.0, 1.0), (0.04, 0.25, 0.5), (1.0, 1.0, 0.1)] {
        let mip = mip_from_roughness(roughness);
        let size = mip_size(mip);
        let texel = read_mip(&gpu, ibl.prefiltered(), size, size, mip);
        // Centro do mip (fora da borda do octaedro).
        let center = texel[(size * size / 2 + size / 2) as usize];
        assert!((center[0] - RADIANCE[0]).abs() <= 5e-3, "mip {mip}: mapa {center:?} ≠ {RADIANCE:?}");

        // A conta de ligação com os valores da GPU: L·(F0·A + B), A/B lidos no texel da LUT
        // correspondente a `(N·V², r)` (arredondado para o texel, como o teste da LUT).
        let x = ((n_dot_v * n_dot_v) * BRDF_LUT_SIZE as f32).round().clamp(0.0, 63.0) as u32;
        let y = (roughness * BRDF_LUT_SIZE as f32).round().clamp(0.0, 63.0) as u32;
        let ab = lut_texel(x, y);
        let expected = center[0] * (f0 * ab[0] + ab[1]);
        let cpu = ibl_specular_cpu(&chain_cpu, 128, &lut_cpu, BRDF_LUT_SIZE, f0, roughness, n_dot_v, [0.0, 0.0, 1.0]);
        // A diferença absorve a quantização da LUT em 16F e a interpolação do texel.
        assert!(
            (expected - cpu[0]).abs() <= 2e-2 * (1.0 + cpu[0].abs()),
            "f0 {f0}, r {roughness}, N·V {n_dot_v}: GPU {expected} × CPU {}",
            cpu[0]
        );
    }
}
