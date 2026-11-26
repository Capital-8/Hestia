//! F5.1: traço do GI em tela na GPU contra a referência em CPU (`gi_trace_cpu.rs`), na mesma cena
//! sintética de `cena_validacao` (parede, piso, degrau e fundo) em 16 × 16.
//!
//! ESCRITO E NÃO EXECUTADO nesta frente (regra de GPU: só na janela de validação de qualidade, um teste por
//! vez, pelo `pesado.sh`, app fechado). Comando da validação:
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test gi_trace -- --ignored --test-threads=1`
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).

use bytemuck::cast_slice;
use render_raster::gi_trace::{GiInputs, GiOutputs, GiPlan, GiTrace, GI_OUTPUT_FORMAT};
use render_raster::gi_trace_cpu::{cena_validacao, render_gi, render_synthetic, synthetic_camera};
use render_raster::readback::{f16_to_f32, fill_depth_texture, read_texture};
use render_raster::{GpuContext, GpuError};

const SIDE: u32 = 16;
const NEAR: f32 = 0.1;

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn textura(gpu: &GpuContext, rotulo: &str, formato: wgpu::TextureFormat, uso: wgpu::TextureUsages) -> wgpu::Texture {
    gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some(rotulo),
        size: wgpu::Extent3d {
            width: SIDE,
            height: SIDE,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: formato,
        usage: uso,
        view_formats: &[],
    })
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn traco_em_tela_na_gpu_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let frame = render_synthetic(SIDE, SIDE, NEAR, &cena_validacao());
    let camera = synthetic_camera(NEAR);
    let plan = GiPlan {
        rays_per_pixel: 2,
        max_steps: 256,
        start_level: 2,
        max_level: 5,
    };
    // Histórico: cor distinta por pixel (r = x/16, g = y/16, b = 0,5), em float 32 (o shader só exige float não filtrável).
    let history: Vec<[f32; 4]> = (0..SIDE * SIDE)
        .map(|i| [(i % SIDE) as f32 / SIDE as f32, (i / SIDE) as f32 / SIDE as f32, 0.5, 1.0])
        .collect();

    let depth = textura(
        &gpu,
        "teste.gi.depth",
        wgpu::TextureFormat::R32Float,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let depth_full = textura(
        &gpu,
        "teste.gi.depth.full",
        wgpu::TextureFormat::Depth32Float,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
    );
    fill_depth_texture(&gpu, &depth_full, &frame.raw);
    let normal = textura(
        &gpu,
        "teste.gi.normal",
        wgpu::TextureFormat::Rgba32Float,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let hist = textura(
        &gpu,
        "teste.gi.history",
        wgpu::TextureFormat::Rgba32Float,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let out = textura(
        &gpu,
        "teste.gi.out",
        GI_OUTPUT_FORMAT,
        wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
    );
    let row = 4 * 4 * SIDE;
    gpu.queue.write_texture(
        depth.as_image_copy(),
        cast_slice(&frame.raw),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4 * SIDE),
            rows_per_image: Some(SIDE),
        },
        wgpu::Extent3d {
            width: SIDE,
            height: SIDE,
            depth_or_array_layers: 1,
        },
    );
    for (tex, data) in [(&normal, frame.normals.as_slice()), (&hist, history.as_slice())] {
        gpu.queue.write_texture(
            tex.as_image_copy(),
            cast_slice(data),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(row),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );
    }

    let trace = GiTrace::new(&gpu.device, SIDE, SIDE, plan);
    let uniform = trace.set_frame(&gpu.queue, &camera, 0);
    let depth_view = depth.create_view(&wgpu::TextureViewDescriptor::default());
    let depth_full_view = depth_full.create_view(&wgpu::TextureViewDescriptor::default());
    let normal_view = normal.create_view(&wgpu::TextureViewDescriptor::default());
    let hist_view = hist.create_view(&wgpu::TextureViewDescriptor::default());
    let out_view = out.create_view(&wgpu::TextureViewDescriptor::default());
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.gi.trace") });
    trace.encode(
        &mut encoder,
        &GiInputs {
            depth: &depth_view,
            hiz_depth: &depth_full_view,
            normal_rough: &normal_view,
            history: &hist_view,
        },
        &GiOutputs { radiance: &out_view },
    );
    gpu.queue.submit(Some(encoder.finish()));
    let bytes = read_texture(&gpu, &out, SIDE, SIDE).expect("leitura da saída do GI");

    // Referência: mesmo uniform, mesmos dados, em CPU.
    let reference = render_gi(&uniform, &frame.raw, &frame.normals, &history);
    let mut divergentes = 0;
    for (i, expected) in reference.iter().enumerate() {
        let px = &bytes[i * 8..i * 8 + 8];
        let got: [f32; 4] = std::array::from_fn(|c| f16_to_f32(u16::from_le_bytes([px[c * 2], px[c * 2 + 1]])));
        // Confiança e cor com tolerância de f16 e de ordem de operações; pixel divergente se passar disso.
        let ok_conf = (got[3] - expected[3]).abs() < 1e-3;
        let ok_rgb = (0..3).all(|c| (got[c] - expected[c]).abs() < 1e-2);
        if !(ok_conf && ok_rgb) {
            divergentes += 1;
            eprintln!("pixel {i}: gpu {got:?} cpu {expected:?}");
        }
    }
    // Até 2 % dos pixels podem divergir por borda de acerto (arredondamento de f32 na travessia).
    assert!(
        divergentes * 50 <= (SIDE * SIDE) as usize,
        "{divergentes} pixels divergentes de {}",
        SIDE * SIDE
    );
}
