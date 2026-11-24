//! F4.4: denoise da máscara de sombra na GPU contra a referência em CPU (`shadow_denoise_cpu.rs`).
//!
//! ESCRITO E NÃO EXECUTADO nesta frente (regra de GPU: só na janela de validação de qualidade, um
//! teste por vez, pelo `pesado.sh`, app fechado). Comando:
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test shadow_denoise -- --ignored --test-threads=1`
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).

use bytemuck::cast_slice;
use render_raster::readback::read_texture;
use render_raster::shadow_denoise::{ShadowDenoise, ShadowDenoiseInputs, ShadowDenoiseOutputs, ShadowDenoiseParams, SHADOW_DENOISE_FORMAT};
use render_raster::shadow_denoise_cpu::{denoise_frame, ShadowDenoiseFrame};
use render_raster::{GpuContext, GpuError};

const SIDE: u32 = 16;
const NEAR: f32 = 0.1;
const Z: f32 = 5.0;

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn ruido(x: u32, y: u32) -> f32 {
    let mut h = x.wrapping_mul(374_761_393).wrapping_add(y.wrapping_mul(668_265_263));
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    h ^= h >> 16;
    h as f32 * (1.0 / 4_294_967_296.0)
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

fn enviar(gpu: &GpuContext, texture: &wgpu::Texture, bytes: &[u8], bytes_per_row: u32, profundidade: bool) {
    let origem = if profundidade {
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::DepthOnly,
        }
    } else {
        texture.as_image_copy()
    };
    gpu.queue.write_texture(
        origem,
        bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(bytes_per_row),
            rows_per_image: Some(SIDE),
        },
        wgpu::Extent3d {
            width: SIDE,
            height: SIDE,
            depth_or_array_layers: 1,
        },
    );
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn denoise_na_gpu_bate_com_a_referencia_em_cpu() {
    let Some(mut gpu) = try_gpu() else {
        return;
    };
    let count = (SIDE * SIDE) as usize;
    // Penumbra suave + ruído determinístico em [−0,2, +0,2], plano de profundidade e normal constante.
    let mut mask = vec![0.0_f32; count];
    for y in 0..SIDE {
        for x in 0..SIDE {
            let base = 0.4 + 0.2 * (x as f32) / (SIDE as f32 - 1.0);
            mask[(y * SIDE + x) as usize] = base + 0.2 * (2.0 * ruido(x, y) - 1.0);
        }
    }
    let depth = vec![NEAR / Z; count];
    let normals = vec![[0.0_f32, 0.0, 1.0]; count];
    let velocity = vec![[0.0_f32, 0.0]; count];
    let normals4: Vec<[f32; 4]> = normals.iter().map(|n| [n[0], n[1], n[2], 1.0]).collect();
    let params = ShadowDenoiseParams::default();

    let frame = ShadowDenoiseFrame {
        width: SIDE,
        height: SIDE,
        mask: &mask,
        depth: &depth,
        normals: &normals,
        velocity: &velocity,
        history_mask: &mask,
        history_depth: &depth,
        history_normals: &normals,
        depth_ab: [-NEAR, 0.0],
    };
    let reference = denoise_frame(&frame, &params);

    let entrada = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST;
    let mask_tex = textura(&gpu, "teste.denoise.mask", SHADOW_DENOISE_FORMAT, entrada);
    let depth_tex = textura(&gpu, "teste.denoise.depth", wgpu::TextureFormat::Depth32Float, entrada);
    let normal_tex = textura(&gpu, "teste.denoise.normal", wgpu::TextureFormat::Rgba32Float, entrada);
    let velocity_tex = textura(&gpu, "teste.denoise.velocity", wgpu::TextureFormat::Rg32Float, entrada);
    let history_mask_tex = textura(&gpu, "teste.denoise.history.mask", SHADOW_DENOISE_FORMAT, entrada);
    let history_depth_tex = textura(&gpu, "teste.denoise.history.depth", wgpu::TextureFormat::Depth32Float, entrada);
    let history_normal_tex = textura(&gpu, "teste.denoise.history.normal", wgpu::TextureFormat::Rgba32Float, entrada);
    let out = textura(
        &gpu,
        "teste.denoise.out",
        SHADOW_DENOISE_FORMAT,
        wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
    );
    enviar(&gpu, &mask_tex, cast_slice(&mask), 4 * SIDE, false);
    enviar(&gpu, &depth_tex, cast_slice(&depth), 4 * SIDE, true);
    enviar(&gpu, &normal_tex, cast_slice(&normals4), 16 * SIDE, false);
    enviar(&gpu, &velocity_tex, cast_slice(&velocity), 8 * SIDE, false);
    enviar(&gpu, &history_mask_tex, cast_slice(&mask), 4 * SIDE, false);
    enviar(&gpu, &history_depth_tex, cast_slice(&depth), 4 * SIDE, true);
    enviar(&gpu, &history_normal_tex, cast_slice(&normals4), 16 * SIDE, false);

    let denoise = ShadowDenoise::new(&mut gpu, SIDE, SIDE, params);
    let mask_view = mask_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let depth_view = depth_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let normal_view = normal_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let velocity_view = velocity_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let history_mask_view = history_mask_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let history_depth_view = history_depth_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let history_normal_view = history_normal_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let out_view = out.create_view(&wgpu::TextureViewDescriptor::default());
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.denoise") });
    denoise.encode(
        &mut encoder,
        &ShadowDenoiseInputs {
            mask: &mask_view,
            depth: &depth_view,
            normal: &normal_view,
            velocity: &velocity_view,
            history_mask: &history_mask_view,
            history_depth: &history_depth_view,
            history_normal: &history_normal_view,
            depth_ab: [-NEAR, 0.0],
        },
        &ShadowDenoiseOutputs { denoised: &out_view },
    );
    gpu.queue.submit(Some(encoder.finish()));
    let bytes = read_texture(&gpu, &out, SIDE, SIDE).expect("leitura da saída do denoise");
    let got: Vec<f32> = bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
    assert_eq!(got.len(), reference.len());
    let mut divergentes = 0;
    for (i, expected) in reference.iter().enumerate() {
        if (got[i] - expected).abs() >= 1e-3 {
            divergentes += 1;
            eprintln!("pixel {i}: gpu {} cpu {expected}", got[i]);
        }
    }
    // Tolerância de f32/ordem de operações; nenhum pixel pode divergir além dela.
    assert_eq!(divergentes, 0, "{divergentes} pixels divergentes de {}", reference.len());
}
