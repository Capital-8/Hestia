//! W21b — ligação DOF → motion blur contra a referência em CPU. Teste de GPU **ignorado** (só na
//! janela de qualidade, com o app fechado):
//! `cargo test -p render-service --test lente_grafo_gpu -- --ignored --test-threads=1`.
//!
//! Usa os mesmos formatos do frame graph (`hdr.dof`/`hdr.mb` em `Rgba16Float`, profundidade do
//! GBuffer em `Depth32Float`, velocidade em `Rg16Float`) e o foco automático do pixel central.
//! A profundidade sintética entra por `fill_depth_texture` (a fila proíbe `write_texture` em
//! `Depth32Float`), nunca por upload.

use render_core::settings::{LensSettings, RenderSettings};
use render_core::Tier;
use render_post::autofocus_cpu;
use render_post::dof::{DofInputs, DofOutputs, DofParams, DofPass, DOF_OUTPUT_FORMAT};
use render_post::dof_cpu::{process, DofFrame};
use render_post::motion_blur::{MotionBlurInputs, MotionBlurOutputs, MotionBlurParams, MotionBlurPass, MotionBlurSettings};
use render_raster::gbuffer::GBUFFER_DEPTH_FORMAT;
use render_raster::readback::{f16_to_f32, fill_depth_texture, read_texture};
use render_raster::{GpuContext, HDR_FORMAT};
use render_service::post_plan::{dof_params, passes_de_pos};

const WIDTH: u32 = 16;
const HEIGHT: u32 = 8;
/// `raw = 0,1/z`: 2 m à esquerda, 10 m à direita. O centro (x = 8) cai nos 10 m.
const DEPTH_ESQUERDA: f32 = 0.05;
const DEPTH_DIREITA: f32 = 0.01;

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

fn settings_do_foco_automatico() -> RenderSettings {
    RenderSettings {
        lens: Some(LensSettings {
            dof_enabled: true,
            focus_distance: 0.0,
            aperture: 2.8,
            motion_blur: 0.35,
        }),
        ..RenderSettings::default()
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn dof_autofoco_e_motion_blur_com_zero_velocidade_casam_com_a_cpu() {
    let Some(gpu) = gpu() else {
        return;
    };
    let settings = settings_do_foco_automatico();
    // Decisão pura pelo preset: o DOF executa em `medium`, o motion blur também.
    let passes = passes_de_pos(&settings, Tier::Medium);
    assert!(passes.dof && passes.motion_blur);
    let params = dof_params(&settings, Tier::Medium, [-0.1, 0.0]).expect("DOF ligado");
    assert!(params.focus_auto);

    // Cena sintética: cores exatas de f16 (0,25; 0,5; 0,75; 1,0) e profundidade em duas metades.
    let mut color_bytes = Vec::with_capacity((WIDTH * HEIGHT * 8) as usize);
    let mut frame = DofFrame {
        width: WIDTH,
        height: HEIGHT,
        color: Vec::with_capacity((WIDTH * HEIGHT) as usize),
        depth: Vec::with_capacity((WIDTH * HEIGHT) as usize),
    };
    for _y in 0..HEIGHT {
        for x in 0..WIDTH {
            let bits = [0x3400_u16, 0x3800, 0x3a00, 0x3c00][(x as usize) % 4];
            for _ in 0..3 {
                color_bytes.extend_from_slice(&bits.to_le_bytes());
            }
            color_bytes.extend_from_slice(&0x3c00_u16.to_le_bytes());
            let value = f16_to_f32(bits);
            frame.color.push([value, value, value]);
            frame.depth.push(if x < WIDTH / 2 { DEPTH_ESQUERDA } else { DEPTH_DIREITA });
        }
    }

    // A CPU resolve o mesmo foco automático que o compute 1×1 grava (`R32Float`).
    let focus = autofocus_cpu::focus_from_frame([-0.1, 0.0], &frame.depth, WIDTH, HEIGHT);
    assert!((focus - 10.0).abs() < 1e-6, "foco do centro = {focus}");
    let cpu_params = DofParams {
        focus_m: focus,
        focus_auto: false,
        ..params
    };

    let (color_tex, color_view) = texture(
        &gpu,
        "lente.color",
        DOF_OUTPUT_FORMAT,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    gpu.queue.write_texture(
        color_tex.as_image_copy(),
        &color_bytes,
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
    let (depth_tex, depth_view) = texture(
        &gpu,
        "lente.depth",
        GBUFFER_DEPTH_FORMAT,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
    );
    fill_depth_texture(&gpu, &depth_tex, &frame.depth);
    let (velocity_tex, velocity_view) = texture(
        &gpu,
        "lente.velocity",
        wgpu::TextureFormat::Rg16Float,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    // Velocidade zero: o motion blur deve copiar a cor do DOF bit a bit (early-out da §4.3).
    gpu.queue.write_texture(
        velocity_tex.as_image_copy(),
        &vec![0_u8; (WIDTH * HEIGHT * 4) as usize],
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(WIDTH * 4),
            rows_per_image: Some(HEIGHT),
        },
        wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
    );
    let (dof_tex, dof_view) = texture(
        &gpu,
        "hdr.dof",
        DOF_OUTPUT_FORMAT,
        wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
    );
    let (mb_tex, mb_view) = texture(
        &gpu,
        "hdr.mb",
        HDR_FORMAT,
        wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
    );

    let mut dof = DofPass::new(&gpu.device, WIDTH, HEIGHT, params);
    dof.update(&gpu.queue, params);
    let mb_params = MotionBlurParams::new(
        WIDTH,
        HEIGHT,
        MotionBlurSettings {
            screen_fraction: 0.05 * 0.35,
            ..MotionBlurSettings::default()
        },
        Some((-0.1, 0.0)),
    );
    let mb = MotionBlurPass::new(&gpu.device, WIDTH, HEIGHT, mb_params);

    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("lente.grafo") });
    dof.encode(
        &mut encoder,
        &DofInputs {
            color: &color_view,
            depth: &depth_view,
        },
        &DofOutputs { color: &dof_view },
    );
    mb.encode(
        &mut encoder,
        &MotionBlurInputs {
            color: &dof_view,
            velocity: &velocity_view,
            depth: &depth_view,
        },
        &MotionBlurOutputs { color: &mb_view },
    );
    gpu.queue.submit(Some(encoder.finish()));

    let dof_bytes = read_texture(&gpu, &dof_tex, WIDTH, HEIGHT).expect("readback do DOF");
    let mb_bytes = read_texture(&gpu, &mb_tex, WIDTH, HEIGHT).expect("readback do motion blur");
    assert_eq!(dof_bytes, mb_bytes, "velocidade zero tem de copiar a cor do DOF");

    let expected = process(&cpu_params, &frame);
    let mut max_error = 0.0_f32;
    for (i, want) in expected.iter().enumerate() {
        let offset = i * 8;
        for k in 0..3 {
            let got = f16_to_f32(u16::from_le_bytes([dof_bytes[offset + 2 * k], dof_bytes[offset + 2 * k + 1]]));
            max_error = max_error.max((got - want[k]).abs());
        }
    }
    eprintln!("lente_grafo_gpu: foco {focus} m, erro máximo {max_error}");
    assert!(max_error < 2.0e-3, "erro máximo {max_error} acima de 2e-3");
}
