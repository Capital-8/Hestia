//! Testes de GPU do `grade` (W13d). **Ignorados** por padrão: rodam só na janela de qualidade do
//! coordenador (`cargo test -p render-post --test nitidez-vinheta-grade_gpu -- --ignored`).
//!
//! Entradas HDR em f16 com bits literais; o esperado é a referência em CPU (`grade_cpu`) sobre os
//! mesmos valores decodificados. A tolerância cobre a quantização de entrada/saída em f16 e a
//! diferença de implementação de `pow` entre a GPU e a CPU; o caso neutro exige identidade bit a bit.

use render_post::grade::{GradeParams, GradePass, GRADE_FORMAT};
use render_post::grade_cpu::process_image;
use render_raster::gpu::GpuContext;
use render_raster::readback::{f16_to_f32, read_texture};

/// f16 literais: 0,099976 (0x2e66), 0,18 (0x31c3 = 0,1800537), 0,25, 0,5, 0,75, 0,8 (0x3a66),
/// 1,0, 1,5 e 3,0.
const CINZA_018: u16 = 0x31c3;
const COR_A: [u16; 3] = [0x3a66, 0x3266, 0x2e66];
const COR_B: [u16; 3] = [0x3800, 0x3c00, 0x3400];
const COR_C: [u16; 3] = [0x3a00, 0x3266, 0x4200];

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(error) => {
            eprintln!("teste de GPU pulado: {error}");
            None
        }
    }
}

fn input_texture(gpu: &GpuContext, texels: &[[u16; 4]], width: u32, height: u32) -> wgpu::Texture {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("grade.teste.entrada"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: GRADE_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let bytes: Vec<u8> = texels.iter().flat_map(|texel| texel.iter().flat_map(|channel| channel.to_le_bytes())).collect();
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(width * 8),
            rows_per_image: Some(height),
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
    texture
}

fn output_texture(gpu: &GpuContext, width: u32, height: u32) -> wgpu::Texture {
    gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("grade.teste.saida"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: GRADE_FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
}

/// Roda o passe e devolve os texels de saída (`[r, g, b, a]` em f32 decodificado).
fn render(gpu: &GpuContext, width: u32, height: u32, input: &[[u16; 4]], params: GradeParams) -> Vec<[f32; 4]> {
    let texture = input_texture(gpu, input, width, height);
    let output = output_texture(gpu, width, height);
    let input_view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    let output_view = output.create_view(&wgpu::TextureViewDescriptor::default());
    let mut pass = GradePass::new(&gpu.device, width, height);
    pass.set_params(&gpu.queue, params);
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("grade.teste") });
    pass.encode(
        &mut encoder,
        &render_post::grade::GradeInputs { color: &input_view },
        &render_post::grade::GradeOutputs { color: &output_view },
    );
    gpu.queue.submit(Some(encoder.finish()));
    let bytes = read_texture(gpu, &output, width, height).expect("readback do grade");
    bytes
        .chunks_exact(8)
        .map(|texel| {
            let channel = |i: usize| f16_to_f32(u16::from_le_bytes([texel[i * 2], texel[i * 2 + 1]]));
            [channel(0), channel(1), channel(2), channel(3)]
        })
        .collect()
}

fn decoded(input: &[[u16; 4]]) -> Vec<[f32; 3]> {
    input
        .iter()
        .map(|texel| [f16_to_f32(texel[0]), f16_to_f32(texel[1]), f16_to_f32(texel[2])])
        .collect()
}

fn close(got: f32, want: f32) -> bool {
    (got - want).abs() <= 1.0e-3 + 2.0e-3 * want.abs()
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn grade_neutro_nao_altera_o_hdr_bit_a_bit() {
    let Some(gpu) = gpu() else { return };
    let input: Vec<[u16; 4]> = (0..16)
        .map(|i| {
            let color = [COR_A, COR_B, COR_C][i % 3];
            [color[0], color[1], color[2], 0x3c00]
        })
        .collect();
    let out = render(&gpu, 4, 4, &input, GradeParams::neutral());
    for (got, want) in out.iter().zip(input.iter()) {
        for k in 0..4 {
            assert_eq!(got[k].to_bits(), f16_to_f32(want[k]).to_bits(), "texel canal {k}");
        }
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn grade_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = gpu() else { return };
    // Nitidez + WB + gama + contraste + saturação + vibrance + vinheta num 4×4 com três cores.
    let input: Vec<[u16; 4]> = (0..16)
        .map(|i| {
            let color = [COR_A, COR_B, COR_C][i % 3];
            [color[0], color[1], color[2], 0x3c00]
        })
        .collect();
    let mut params = GradeParams::neutral();
    params.sharpen_white = [0.8, 1.1, 0.95, 1.0];
    params.look = [1.1, 0.9, 0.2, 0.0];
    params.gain = [1.0, 1.05, 0.95, 1.0];
    params.gamma = [1.0, 1.02, 1.0, 1.0];
    params.vignette = [0.4, 1.0, 0.6, 0.0];
    let out = render(&gpu, 4, 4, &input, params);
    let want = process_image(&decoded(&input), 4, 4, &params);
    for (index, (got, want)) in out.iter().zip(want.iter()).enumerate() {
        for k in 0..3 {
            assert!(close(got[k], want[k]), "texel {index} canal {k}: {} vs {}", got[k], want[k]);
        }
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn grade_com_entrada_em_cinza_de_18_por_cento_preserva_o_pivo() {
    let Some(gpu) = gpu() else { return };
    // Contraste 2,0 no pivô: o cinza de 18 % sai em 0,18 (ponto fixo), sem vinheta.
    let input = vec![[CINZA_018, CINZA_018, CINZA_018, 0x3c00]; 16];
    let mut params = GradeParams::neutral();
    params.look[0] = 2.0;
    let out = render(&gpu, 4, 4, &input, params);
    for texel in out {
        assert!((texel[0] - 0.180_053_7).abs() <= 1.0e-3, "cinza 18 %: {}", texel[0]);
    }
}
