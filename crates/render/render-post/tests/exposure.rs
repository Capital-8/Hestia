//! Testes de GPU da auto-exposição (F2.6b). Pulam sem adaptador (CI sem GPU).
//!
//! Entradas HDR em f16 com bits literais. Os valores esperados são literais calculados por Python
//! independente (fórmulas da spec, sem o código testado; script registrado no relatório da ficha),
//! e cada caso também confere o espelho em CPU (`exposure_cpu`).

use render_core::settings::RenderSettings;
use render_post::exposure_cpu::{retention, solve, Histogram};
use render_post::params::EXPOSURE_FRAME_DT_S;
use render_post::{ExposureParams, ExposurePass, ExposureReadback};
use render_raster::gbuffer::{ColorTarget, HDR_FORMAT};
use render_raster::{FrameTargets, GpuContext};

/// f16 de 0,18: 0x31c3 = 0,1800537109375.
const CINZA_018: u16 = 0x31c3;
/// f16 de 0,05: 0x2a66 = 0,04998779296875.
const CINZA_005: u16 = 0x2a66;
/// f16 de 5,0: 0x4500.
const CINZA_5: u16 = 0x4500;
/// f16 de 0,72: 0x39c3 = 0,72021484375 (quatro vezes 0,18 exatos em f16).
const CINZA_072: u16 = 0x39c3;
/// f16 NaN e infinito.
const NAN16: u16 = 0x7e00;
const INF16: u16 = 0x7c00;
/// f16 de 1,0.
const UM: u16 = 0x3c00;

/// Multiplicador de um frame uniforme 0,18 (EV 0, alvo 0,18) com o desvio de calibração de +1,34
/// stops: `2^(1,34 − 0,00043)/1,2` com o f16 0,1800537 (Python): 2,10896502.
const ESPERADO_CONSTANTE_018: f32 = 2.108_965;
/// Frame metade 0,05 e metade 5,0 (8 pixels cada), EV 0, alvo 0,18, desvio +1,34: por Python,
/// 0,6921485893691754. Bins 27 e 40; média log2 = −0,8661193; log2(0,18) − média = −1,6073820;
/// + 1,34 = −0,2673820 de EV-alvo ⇒ multiplicador 2^(−0,2673820)/1,2.
const ESPERADO_MISTURA: f32 = 0.692_148_6;
/// Degrau de +2 EV (0,18 → 0,72) com adaptação de 2/s a 60 fps: 27 frames (ver `exposure_cpu`).
const FRAMES_DEGRAU_2EV: usize = 27;
/// Multiplicador do frame 0,72 (alvo do degrau), com o desvio +1,34: 0,5272412551426036 (Python).
const ESPERADO_072: f32 = 0.527_241_3;

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(error) => {
            eprintln!("teste de GPU pulado: {error}");
            None
        }
    }
}

fn params(fresh: bool) -> ExposureParams {
    ExposureParams::from_settings(&RenderSettings::default(), EXPOSURE_FRAME_DT_S, fresh)
}

/// Frame `width×height` de texels RGBA f16 (linha a linha). O `hdr` do alvo recebe esse conteúdo.
struct Frame {
    targets: FrameTargets,
    width: u32,
    height: u32,
}

impl Frame {
    fn new(gpu: &mut GpuContext, width: u32, height: u32, texels: &[[u16; 4]]) -> Self {
        let mut targets = FrameTargets::new(gpu, width, height);
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("exposure.teste.hdr"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: HDR_FORMAT,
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
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        targets.hdr = ColorTarget {
            texture,
            view,
            format: HDR_FORMAT,
            width,
            height,
        };
        Self { targets, width, height }
    }
}

/// Roda o passe num frame e lê o resultado (submit + readback).
fn measure(gpu: &GpuContext, pass: &ExposurePass, bind: &wgpu::BindGroup, frame: &Frame, params: ExposureParams) -> ExposureReadback {
    pass.update(&gpu.queue, params);
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("exposure.teste") });
    pass.encode(&mut encoder, bind, frame.width, frame.height);
    gpu.queue.submit(Some(encoder.finish()));
    pass.read(&gpu.device).expect("readback da exposição")
}

fn uniform(n: usize, texel: u16) -> Vec<[u16; 4]> {
    vec![[texel, texel, texel, UM]; n]
}

/// Mesmo `f16` do frame dado, convertido para `f32` (entrada do espelho em CPU).
fn as_f32(texels: &[[u16; 4]]) -> Vec<[f32; 3]> {
    texels.iter().map(|t| [0, 1, 2].map(|c| render_raster::readback::f16_to_f32(t[c]))).collect()
}

#[test]
fn constante_de_dezoito_da_multiplicador_de_ev_zero() {
    let Some(mut gpu) = gpu() else { return };
    let pass = ExposurePass::new(&gpu.device);
    let frame = Frame::new(&mut gpu, 4, 4, &uniform(16, CINZA_018));
    let bind = pass.texture_bind_group(&gpu.device, &frame.targets);
    let got = measure(&gpu, &pass, &bind, &frame, params(false));
    // Alvo calibrado: 2^1,34/1,2 = 2,1095943 (0,18 exato); o f16 0,1800537 desloca 0,03 %.
    let calibrado = 2.0_f32.powf(1.34) / 1.2;
    assert!((got.solve.multiplier / calibrado - 1.0).abs() <= 0.02, "multiplicador {}", got.solve.multiplier);
    assert!(
        (got.solve.multiplier - ESPERADO_CONSTANTE_018).abs() <= 1.0e-5,
        "literal: {}",
        got.solve.multiplier
    );
    assert_eq!(got.count, 16);
    assert!((got.solve.ev + 1.34).abs() <= 1.0e-3, "EV {}", got.solve.ev);
}

#[test]
fn metade_cinza_005_metade_5_bate_com_o_espelho() {
    let Some(mut gpu) = gpu() else { return };
    let pass = ExposurePass::new(&gpu.device);
    let mut texels = uniform(8, CINZA_005);
    texels.extend(uniform(8, CINZA_5));
    let frame = Frame::new(&mut gpu, 4, 4, &texels);
    let bind = pass.texture_bind_group(&gpu.device, &frame.targets);
    let got = measure(&gpu, &pass, &bind, &frame, params(false));

    let mirror = solve(
        &Histogram::from_frame(&as_f32(&texels), 4, 4),
        0.18,
        0.0,
        None,
        retention(2.0, EXPOSURE_FRAME_DT_S),
    );
    assert!(
        (got.solve.multiplier / mirror.multiplier - 1.0).abs() <= 0.03,
        "GPU {} vs espelho {}",
        got.solve.multiplier,
        mirror.multiplier
    );
    assert!((got.solve.multiplier - ESPERADO_MISTURA).abs() <= 2.0e-5, "literal: {}", got.solve.multiplier);
    assert_eq!(got.count, 16);
}

#[test]
fn determinismo_em_tres_execucoes() {
    let Some(mut gpu) = gpu() else { return };
    let pass = ExposurePass::new(&gpu.device);
    let mut texels = uniform(8, CINZA_005);
    texels.extend(uniform(8, CINZA_5));
    let frame = Frame::new(&mut gpu, 4, 4, &texels);
    let bind = pass.texture_bind_group(&gpu.device, &frame.targets);
    let bits: Vec<u32> = (0..3)
        .map(|_| measure(&gpu, &pass, &bind, &frame, params(true)).solve.multiplier.to_bits())
        .collect();
    assert_eq!(bits[0], bits[1]);
    assert_eq!(bits[1], bits[2]);
}

#[test]
fn nan_e_infinito_nao_contaminam() {
    let Some(mut gpu) = gpu() else { return };
    let pass = ExposurePass::new(&gpu.device);
    let clean = uniform(16, CINZA_018);
    let frame_clean = Frame::new(&mut gpu, 4, 4, &clean);
    let bind_clean = pass.texture_bind_group(&gpu.device, &frame_clean.targets);
    let expected = measure(&gpu, &pass, &bind_clean, &frame_clean, params(true)).solve.multiplier;

    let mut dirty = uniform(14, CINZA_018);
    dirty.push([NAN16, NAN16, NAN16, UM]);
    dirty.push([INF16, INF16, INF16, UM]);
    let frame_dirty = Frame::new(&mut gpu, 4, 4, &dirty);
    let bind_dirty = pass.texture_bind_group(&gpu.device, &frame_dirty.targets);
    let got = measure(&gpu, &pass, &bind_dirty, &frame_dirty, params(true));
    assert!(
        (got.solve.multiplier / expected - 1.0).abs() <= 1.0e-6,
        "sujo {} vs limpo {expected}",
        got.solve.multiplier
    );
    assert_eq!(got.count, 14, "NaN e inf não entram no histograma");
}

#[test]
fn still_registra_o_mesmo_ev_nas_tres_execucoes() {
    let Some(mut gpu) = gpu() else { return };
    let pass = ExposurePass::new(&gpu.device);
    // Histórico da prévia num frame diferente, que não pode afetar o still.
    let preview = Frame::new(&mut gpu, 4, 4, &uniform(16, CINZA_072));
    let bind_preview = pass.texture_bind_group(&gpu.device, &preview.targets);
    for _ in 0..5 {
        measure(&gpu, &pass, &bind_preview, &preview, params(false));
    }
    let still = Frame::new(&mut gpu, 4, 4, &uniform(16, CINZA_018));
    let bind_still = pass.texture_bind_group(&gpu.device, &still.targets);
    let evs: Vec<u32> = (0..3)
        .map(|_| measure(&gpu, &pass, &bind_still, &still, params(true)).solve.ev.to_bits())
        .collect();
    assert_eq!(evs[0], evs[1]);
    assert_eq!(evs[1], evs[2]);
    let ev = f32::from_bits(evs[0]);
    assert!((ev + 1.34).abs() <= 1.0e-3, "EV registrado {ev}");
}

#[test]
fn degrau_de_dois_ev_converge_em_27_frames_na_gpu() {
    let Some(mut gpu) = gpu() else { return };
    let pass = ExposurePass::new(&gpu.device);
    let dark = Frame::new(&mut gpu, 4, 4, &uniform(16, CINZA_018));
    let bind_dark = pass.texture_bind_group(&gpu.device, &dark.targets);
    let bright = Frame::new(&mut gpu, 4, 4, &uniform(16, CINZA_072));
    let bind_bright = pass.texture_bind_group(&gpu.device, &bright.targets);

    // Primeiro frame (sem histórico) estabelece o estado em 0,18.
    measure(&gpu, &pass, &bind_dark, &dark, params(false));
    let mut frames = 0;
    let mut current = 0.0_f32;
    while frames < 200 {
        let got = measure(&gpu, &pass, &bind_bright, &bright, params(false));
        frames += 1;
        current = got.solve.multiplier;
        if (current / ESPERADO_072 - 1.0).abs() <= 0.05 {
            break;
        }
    }
    assert!(frames <= 60, "convergiu em {frames} frames");
    assert_eq!(frames, FRAMES_DEGRAU_2EV);
    assert!((current / ESPERADO_072 - 1.0).abs() <= 0.05);
}
