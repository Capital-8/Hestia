//! Teste de GPU do bloom (W13a). **Não roda no portão de CPU** (`#[ignore]`): só na janela de
//! validação de qualidade, com o app fechado.
//!
//! Comando: `~/hestia-tools/pesado.sh cargo test -p render-post --test bloom_gpu -- --ignored
//! --test-threads=1`.
//!
//! A entrada é montada com bits f16 literais; a referência em CPU recebe exatamente esses valores
//! (`f16_to_f32`) e o kernel roda em f32 nos dois lados. A comparação tolera ~2e-3 relativo (o
//! armazenamento f16 da saída arredonda uma vez a mais que a referência).

use render_post::bloom::{BloomInputs, BloomOutputs, BloomPass, BloomPlan};
use render_post::bloom_cpu::{bloom_chain, compose, Image};
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::GpuContext;

const WIDTH: u32 = 8;
const HEIGHT: u32 = 8;
/// f16 de 0,25 (fundo).
const FUNDO: u16 = 0x3400;
/// f16 de 1,0 (realce central 2×2).
const BRANCO: u16 = 0x3c00;
/// f16 de 1,0 no alfa.
const ALFA: u16 = 0x3c00;

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(error) => {
            eprintln!("teste de GPU pulado: {error}");
            None
        }
    }
}

/// Bit f16 de um texel pelo padrão do teste: realce 2×2 no centro, fundo 0,25.
fn texel(x: u32, y: u32) -> u16 {
    let center = (2..6).contains(&x) && (2..6).contains(&y);
    if center {
        BRANCO
    } else {
        FUNDO
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn gpu_do_bloom_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = gpu() else { return };
    let plan = BloomPlan {
        mips: 3,
        threshold: 0.0,
        knee: 0.0,
        blend: 0.5,
        radius: 1.0,
        intensity: 0.5,
    };
    let input = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("bloom.teste.entrada"),
        size: wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: render_raster::HDR_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let mut bytes = Vec::with_capacity((WIDTH * HEIGHT * 8) as usize);
    let mut reference = Vec::with_capacity((WIDTH * HEIGHT) as usize);
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let value = texel(x, y);
            for channel in [value, value, value, ALFA] {
                bytes.extend_from_slice(&channel.to_le_bytes());
            }
            let rgb = f16_to_f32(value);
            reference.push([rgb, rgb, rgb]);
        }
    }
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &input,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(WIDTH * 8),
            rows_per_image: Some(HEIGHT),
        },
        wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
    );
    let output = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("bloom.teste.saida"),
        size: wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: render_raster::HDR_FORMAT,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let input_view = input.create_view(&wgpu::TextureViewDescriptor::default());
    let output_view = output.create_view(&wgpu::TextureViewDescriptor::default());

    let pass = BloomPass::new(&gpu.device, WIDTH, HEIGHT, plan);
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("bloom.teste") });
    pass.encode(
        &mut encoder,
        &BloomInputs {
            color: &input_view,
            depth: None,
            ext: None,
        },
        &BloomOutputs { bloom: &output_view },
    );
    gpu.queue.submit([encoder.finish()]);

    let gpu_bytes = read_texture(&gpu, &output, WIDTH, HEIGHT).expect("readback do bloom");
    let reference_image = Image {
        width: WIDTH,
        height: HEIGHT,
        pixels: reference,
    };
    let expected = bloom_chain(&reference_image, &plan);
    for (index, pixel) in expected.pixels.iter().enumerate() {
        for (channel, want) in pixel.iter().enumerate() {
            let offset = index * 8 + channel * 2;
            let got = f16_to_f32(u16::from_le_bytes([gpu_bytes[offset], gpu_bytes[offset + 1]]));
            let tolerance = 2.0e-3 * (1.0 + want.abs());
            assert!(
                (got - want).abs() <= tolerance,
                "pixel {index} canal {channel}: GPU {got} vs CPU {want} (tolerância {tolerance})"
            );
        }
    }
    // A composição é do tonemap, mas aqui confere que o peso 0,5 dá o valor esperado do CPU.
    let composed = compose([0.5, 0.5, 0.5], expected.pixels[0], plan.intensity);
    assert!(composed[0] >= 0.5);
    assert_eq!(pass.levels(), 3);
}
