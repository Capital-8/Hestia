//! Teste de GPU do DOF (ficha W13b). **Não roda no portão de CPU** (`#[ignore]`): só na janela de
//! validação de qualidade, com o app fechado.
//!
//! Comando: `~/hestia-tools/pesado.sh cargo test -p render-post --test dof_gpu -- --ignored
//! --test-threads=1`.
//!
//! A cena é sintética: 64×16, metade esquerda a 10 m e metade direita a 2 m, com foco em 5 m
//! (`near = 0,1`, reverse-Z `raw = 0,1/z`). As cores de entrada são valores exatos de f16
//! (0,25; 0,5; 0,75; 1,0), então a referência em CPU lê exatamente os mesmos f32. A comparação usa
//! tolerância de 2e-3 (quantização do alvo `Rgba16Float`).

use render_post::dof::{DofInputs, DofOutputs, DofParams, DofPass};
use render_post::dof_cpu::{process, DofFrame};
use render_raster::readback::{f16_to_f32, fill_depth_texture, read_texture};
use render_raster::GpuContext;

const WIDTH: u32 = 64;
const HEIGHT: u32 = 16;
/// f16 exatos: 0,25; 0,5; 0,75; 1,0.
const CORES: [u16; 4] = [0x3400, 0x3800, 0x3a00, 0x3c00];
/// `raw = 0,1/z`: 10 m à esquerda, 2 m à direita (foco 5 m).
const DEPTH_ESQUERDA: f32 = 0.01;
const DEPTH_DIREITA: f32 = 0.05;

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(error) => {
            eprintln!("teste de GPU pulado: {error}");
            None
        }
    }
}

fn texture(gpu: &GpuContext, label: &str, format: wgpu::TextureFormat, usage: wgpu::TextureUsages) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

fn upload(gpu: &GpuContext, texture: &wgpu::Texture, bytes_per_texel: u32, bytes: &[u8], aspect: wgpu::TextureAspect) {
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect,
        },
        bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(WIDTH * bytes_per_texel),
            rows_per_image: Some(HEIGHT),
        },
        wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
    );
}

fn params() -> DofParams {
    DofParams {
        enabled: true,
        focus_m: 5.0,
        depth_ab: [-0.1, 0.0],
        max_radius_fraction: 0.5,
        ..DofParams::default()
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn dof_gpu_coincide_com_a_referencia_em_cpu() {
    let Some(gpu) = gpu() else {
        return;
    };
    let mut color_bytes = Vec::with_capacity((WIDTH * HEIGHT * 8) as usize);
    let mut frame = DofFrame {
        width: WIDTH,
        height: HEIGHT,
        color: Vec::with_capacity((WIDTH * HEIGHT) as usize),
        depth: Vec::with_capacity((WIDTH * HEIGHT) as usize),
    };
    for _y in 0..HEIGHT {
        for x in 0..WIDTH {
            let bits = CORES[(x as usize) % CORES.len()];
            for _ in 0..3 {
                color_bytes.extend_from_slice(&bits.to_le_bytes());
            }
            color_bytes.extend_from_slice(&0x3c00_u16.to_le_bytes());
            let raw = if x < WIDTH / 2 { DEPTH_ESQUERDA } else { DEPTH_DIREITA };
            let value = f16_to_f32(bits);
            frame.color.push([value, value, value]);
            frame.depth.push(raw);
        }
    }

    let (color_tex, color_view) = texture(
        &gpu,
        "dof.teste.color",
        render_post::dof::DOF_OUTPUT_FORMAT,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    upload(&gpu, &color_tex, 8, &color_bytes, wgpu::TextureAspect::All);
    let (depth_tex, depth_view) = texture(
        &gpu,
        "dof.teste.depth",
        wgpu::TextureFormat::Depth32Float,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
    );
    // Profundidade como no frame graph (`gbuffer.depth`): a fila proíbe `write_texture` em
    // `Depth32Float`, então o teste preenche por um passe de renderização.
    fill_depth_texture(&gpu, &depth_tex, &frame.depth);
    let (out_tex, out_view) = texture(
        &gpu,
        "dof.teste.out",
        render_post::dof::DOF_OUTPUT_FORMAT,
        wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
    );

    let params = params();
    let mut pass = DofPass::new(&gpu.device, WIDTH, HEIGHT, params);
    pass.update(&gpu.queue, params);
    let inputs = DofInputs {
        color: &color_view,
        depth: &depth_view,
    };
    let outputs = DofOutputs { color: &out_view };
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("dof.teste") });
    pass.encode(&mut encoder, &inputs, &outputs);
    gpu.queue.submit(Some(encoder.finish()));

    let bytes = read_texture(&gpu, &out_tex, WIDTH, HEIGHT).expect("readback do DOF");
    let expected = process(&params, &frame);
    let mut max_error = 0.0_f32;
    for (i, want) in expected.iter().enumerate() {
        let offset = i * 8;
        for k in 0..3 {
            let got = f16_to_f32(u16::from_le_bytes([bytes[offset + 2 * k], bytes[offset + 2 * k + 1]]));
            max_error = max_error.max((got - want[k]).abs());
        }
    }
    eprintln!("dof_gpu: erro máximo {max_error}");
    assert!(max_error < 2.0e-3, "erro máximo {max_error} acima de 2e-3");
}
