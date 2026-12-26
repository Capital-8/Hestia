//! Medição complementar de prévia ao vivo (edição de luminária/material, troca de cena)
//! e vídeo de 120 quadros (movimento suave e movimento brusco com corte).
//!
//! Uso (apenas com dispositivo gráfico livre):
//!   cargo run --release --manifest-path crates/render/Cargo.toml -p render-service --example perf_edicao_video -- \
//!     --scene <cena.json|pasta> --out <saida_dir> [--video] [--amostras-video N] [--sem-ia]

use std::env;
use std::f32::consts::TAU;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use render_core::scene::{SceneLight, SceneSnapshot};
use render_core::settings::RenderSettings as CoreSettings;
use render_core::Camera as CoreCamera;
use render_protocol::render::{
    Camera as WireCamera, RenderSettings as WireSettings, Vec3 as WireVec3, VideoKeyframe, VideoOutputSpec, VideoPath, VideoQualityMode, VideoTransition,
};
use render_protocol::{Envelope, VideoRequest};
use render_service::frame_graph::{FrameGraph, OidnRawBuffers};
use render_service::job::{
    run_video_with_mode, CancelToken, GpuVideoRenderer, LiveOutput, OidnCpuDenoiser, OutputPolicy, PauseToken, StillError, StillOutcome, VideoExecutionMode,
    VideoFrameDenoiser, VideoFrameRenderer,
};
use serde_json::{json, Value};

struct SemDenoise;
impl VideoFrameDenoiser for SemDenoise {
    fn is_enabled(&self) -> bool {
        false
    }
    fn denoise_raw(&self, _raw: &OidnRawBuffers) -> Option<Vec<u8>> {
        None
    }
}

struct MedidorVideo {
    inner: GpuVideoRenderer,
    lumas: Vec<f64>,
}

fn luma_media_rgba8(rgba: &[u8]) -> f64 {
    if rgba.len() < 4 {
        return 0.0;
    }
    let mut soma = 0.0_f64;
    let pixels = rgba.len() / 4;
    for p in rgba.chunks_exact(4) {
        soma += 0.2126 * f64::from(p[0]) + 0.7152 * f64::from(p[1]) + 0.0722 * f64::from(p[2]);
    }
    soma / pixels as f64
}

impl VideoFrameRenderer for MedidorVideo {
    fn render_video_frame(
        &mut self,
        req: render_service::job::video::VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &LiveOutput,
        cancel: &CancelToken,
    ) -> Result<render_service::frame_graph::Frame, StillError> {
        let frame = self.inner.render_video_frame(req, locked_ev, live, cancel)?;
        self.lumas.push(luma_media_rgba8(&frame.pixels));
        Ok(frame)
    }

    fn supports_async_oidn(&self, fast_plan: bool, settings: &CoreSettings) -> bool {
        self.inner.supports_async_oidn(fast_plan, settings)
    }

    fn render_video_frame_for_oidn(
        &mut self,
        req: render_service::job::video::VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &LiveOutput,
        cancel: &CancelToken,
    ) -> Result<(render_service::frame_graph::Frame, Option<OidnRawBuffers>), StillError> {
        let (frame, raw) = self.inner.render_video_frame_for_oidn(req, locked_ev, live, cancel)?;
        if raw.is_none() {
            self.lumas.push(luma_media_rgba8(&frame.pixels));
        }
        Ok((frame, raw))
    }

    fn tonemap_oidn_frame(
        &mut self,
        packed_hdr: &[u8],
        settings: &CoreSettings,
        locked_ev: Option<f32>,
        awb_bytes: Option<&[u8; 16]>,
    ) -> Result<Vec<u8>, StillError> {
        let pixels = self.inner.tonemap_oidn_frame(packed_hdr, settings, locked_ev, awb_bytes)?;
        self.lumas.push(luma_media_rgba8(&pixels));
        Ok(pixels)
    }
}

fn percentil(valores: &mut [f64], q: f64) -> f64 {
    if valores.is_empty() {
        return 0.0;
    }
    valores.sort_by(f64::total_cmp);
    let idx = ((valores.len() as f64 * q).ceil() as usize).saturating_sub(1).min(valores.len() - 1);
    valores[idx]
}

type CameraBounds = ([f64; 3], [f64; 3]);

fn carregar_cena(caminho: &Path) -> Result<(SceneSnapshot, CoreSettings, WireSettings, Option<CameraBounds>), String> {
    let default_raw = include_str!("../../../../tests/render/contract/fixtures/settings.default.json");
    let wire_default: WireSettings = serde_json::from_str(default_raw).map_err(|e| e.to_string())?;
    let core_default: CoreSettings = serde_json::from_str(default_raw).map_err(|e| e.to_string())?;

    let json_path = if caminho.is_dir() { caminho.join("cena.json") } else { caminho.to_path_buf() };
    let raw = fs::read_to_string(&json_path).map_err(|e| format!("{}: {e}", json_path.display()))?;
    let val: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let camera_bounds = val.get("reference").and_then(|r| r.get("cameraBounds")).and_then(|cb| {
        let mn = cb.get("min")?.as_array()?;
        let mx = cb.get("max")?.as_array()?;
        if mn.len() == 3 && mx.len() == 3 {
            Some((
                [mn[0].as_f64()?, mn[1].as_f64()?, mn[2].as_f64()?],
                [mx[0].as_f64()?, mx[1].as_f64()?, mx[2].as_f64()?],
            ))
        } else {
            None
        }
    });
    let snap_val = val.get("snapshot").cloned().unwrap_or(val);
    let mut snapshot: SceneSnapshot = serde_json::from_value(snap_val).map_err(|e| e.to_string())?;

    if caminho.is_dir() {
        let cam_path = caminho.join("camera.json");
        if cam_path.exists() {
            let cj: Value = serde_json::from_str(&fs::read_to_string(&cam_path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            if let Some(c) = cj.get("camera") {
                if let Ok(cam) = serde_json::from_value::<CoreCamera>(c.clone()) {
                    snapshot.camera = cam;
                }
            }
        }
    }

    Ok((snapshot, core_default, wire_default, camera_bounds))
}

fn garantir_luz_teste(scene: &mut SceneSnapshot) {
    if scene.lights.is_empty() {
        let luz: SceneLight = serde_json::from_value(json!({
            "id": "luz:perf_teste",
            "kind": "point",
            "position": { "x": 0.0, "y": 0.0, "z": 3.0 },
            "color": "#fff2df",
            "intensity": 60.0,
            "unit": "cd"
        }))
        .expect("luz de teste");
        scene.lights.push(luz);
    }
}

fn salvar_png_rgba8(path: &Path, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
    if let Some(p) = path.parent() {
        fs::create_dir_all(p).map_err(|e| e.to_string())?;
    }
    let png = render_post::encode_png_srgb_with_alpha(width, height, rgba, false).map_err(|e| e.to_string())?;
    fs::write(path, png).map_err(|e| e.to_string())
}

fn clamp_to_bounds(p: WireVec3, bounds: Option<CameraBounds>) -> WireVec3 {
    let Some((mn, mx)) = bounds else {
        return p;
    };
    let margin = 0.55_f64;
    let clamp_axis = |v: f64, lo: f64, hi: f64| {
        let pad = margin.min((hi - lo) * 0.25).max(0.0);
        v.clamp(lo + pad, hi - pad)
    };
    WireVec3 {
        x: clamp_axis(p.x, mn[0], mx[0]),
        y: clamp_axis(p.y, mn[1], mx[1]),
        z: clamp_axis(p.z, mn[2], mx[2]),
    }
}

fn criar_caminho_video(cam: &WireCamera, brusco: bool, modo: VideoQualityMode, samples: u32, bounds: Option<CameraBounds>) -> VideoPath {
    let p0 = WireVec3 {
        x: cam.position.x,
        y: cam.position.y,
        z: cam.position.z,
    };
    let t = cam.target;
    let dx = p0.x - t.x;
    let dy = p0.y - t.y;
    let mut raio = (dx * dx + dy * dy).sqrt().max(1.0);
    if let Some((mn, mx)) = bounds {
        // Mantem a orbita confortavelmente dentro da sala fechada (sem cruzar paredes/teto).
        let max_rx = (t.x - (mn[0] + 0.55)).min((mx[0] - 0.55) - t.x).max(0.5);
        let max_ry = (t.y - (mn[1] + 0.55)).min((mx[1] - 0.55) - t.y).max(0.5);
        raio = raio.min(max_rx.min(max_ry));
    }
    let ang0 = dy.atan2(dx);
    let ponto = |ang: f64, dz: f64| {
        clamp_to_bounds(
            WireVec3 {
                x: t.x + raio * ang.cos(),
                y: t.y + raio * ang.sin(),
                z: p0.z + dz,
            },
            bounds,
        )
    };

    let keyframes = if brusco {
        // Movimento suave até 1.96s, depois corte abrupto (+120°) e giro rápido até 4.0s.
        vec![
            VideoKeyframe {
                timestamp_seconds: 0.0,
                position: ponto(ang0, 0.0),
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(11.0),
                date: None,
                easing: "linear".to_owned(),
                smooth_start_stop: false,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(false),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
            VideoKeyframe {
                timestamp_seconds: 1.966,
                position: ponto(ang0 + 0.15, 0.0),
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(11.0),
                date: None,
                easing: "linear".to_owned(),
                smooth_start_stop: false,
                transition: Some(VideoTransition::Cut),
                animate_hour: Some(false),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
            VideoKeyframe {
                timestamp_seconds: 2.0,
                position: ponto(ang0 + 2.1, 1.8),
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(11.0),
                date: None,
                easing: "linear".to_owned(),
                smooth_start_stop: false,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(false),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
            VideoKeyframe {
                timestamp_seconds: 4.0,
                position: ponto(ang0 + 3.6, -0.5),
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(11.0),
                date: None,
                easing: "linear".to_owned(),
                smooth_start_stop: false,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(false),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
        ]
    } else {
        vec![
            VideoKeyframe {
                timestamp_seconds: 0.0,
                position: ponto(ang0, 0.0),
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(11.0),
                date: None,
                easing: "ease-in-out".to_owned(),
                smooth_start_stop: true,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(false),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
            VideoKeyframe {
                timestamp_seconds: 2.0,
                position: ponto(ang0 + 0.35, 0.25),
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(11.0),
                date: None,
                easing: "ease-in-out".to_owned(),
                smooth_start_stop: true,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(false),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
            VideoKeyframe {
                timestamp_seconds: 4.0,
                position: ponto(ang0 + 0.70, 0.0),
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(11.0),
                date: None,
                easing: "ease-in-out".to_owned(),
                smooth_start_stop: true,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(false),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
        ]
    };

    VideoPath {
        fps: 30,
        duration_seconds: 4.0,
        bitrate: "maximum".to_owned(),
        format: "mp4".to_owned(),
        codec: "auto".to_owned(),
        keyframes,
        quality_mode: Some(modo),
        samples_per_frame: Some(samples),
    }
}

// Passo de um roteiro de medição: cada parâmetro é um eixo independente do ensaio.
#[allow(clippy::too_many_arguments)]
fn executar_video(
    rotulo: &str,
    brusco: bool,
    samples: u32,
    use_oidn: bool,
    video_w: u32,
    video_h: u32,
    modo: VideoQualityMode,
    bounds: Option<CameraBounds>,
    snapshot: &SceneSnapshot,
    wire_base: &WireSettings,
    out_dir: &Path,
) -> Result<Value, String> {
    let cam: WireCamera = serde_json::from_value(serde_json::to_value(snapshot.camera).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut settings = wire_base.clone();
    settings.quality.ai_denoise = Some(use_oidn);
    let sub = out_dir.join(rotulo);
    if sub.exists() {
        let _ = fs::remove_dir_all(&sub);
    }
    fs::create_dir_all(&sub).map_err(|e| e.to_string())?;
    let policy = OutputPolicy::new(vec![sub.clone()]);
    let req = VideoRequest {
        envelope: Envelope::default(),
        job_id: format!("perf-vid-{rotulo}"),
        scene_revision: u32::try_from(snapshot.revision).unwrap_or(1),
        camera_rev: Some(1),
        camera: cam.clone(),
        settings_rev: Some(1),
        settings,
        settings_hash: None,
        path: criar_caminho_video(&cam, brusco, modo, samples, bounds),
        output: VideoOutputSpec {
            dir: Some(sub.display().to_string()),
            basename: rotulo.to_owned(),
            width: video_w,
            height: video_h,
            format: "mp4".to_owned(),
            alpha: false,
        },
        deterministic: true,
        seed: 42,
        deadline_ms: 1_800_000,
    };

    let mut renderer = MedidorVideo {
        inner: GpuVideoRenderer::new(None, None, None),
        lumas: Vec::new(),
    };
    let denoiser: &dyn VideoFrameDenoiser = if use_oidn { &OidnCpuDenoiser } else { &SemDenoise };
    let t0 = Instant::now();
    let outcome = run_video_with_mode(
        &req,
        snapshot,
        &policy,
        &mut renderer,
        denoiser,
        VideoExecutionMode::Pipeline,
        &CancelToken::new(),
        &PauseToken::new(),
        &LiveOutput::default(),
        &mut |_| {},
    );
    let wall_s = t0.elapsed().as_secs_f64();
    let StillOutcome::Done(done) = outcome else {
        return Err(format!("video {rotulo} falhou: {outcome:?}"));
    };
    let frames = done.outputs.first().and_then(|o| o.frames).unwrap_or(0).max(1);
    let fps = frames as f64 / wall_s.max(1e-6);
    let max_jump = renderer.lumas.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0_f64, f64::max);
    let cut_jump = if renderer.lumas.len() > 62 {
        (renderer.lumas[60] - renderer.lumas[59]).abs()
    } else {
        0.0
    };
    let post_cut_jump = if renderer.lumas.len() > 64 {
        (renderer.lumas[61] - renderer.lumas[60])
            .abs()
            .max((renderer.lumas[62] - renderer.lumas[61]).abs())
    } else {
        0.0
    };

    // Preserva apenas quadros-chave para inspeção e remove o restante para poupar disco.
    let frames_dir = sub.join(rotulo);
    let keep = [1usize, 30, 59, 60, 61, 62, 90, 120];
    let keep_dir = out_dir.join(format!("keyframes-{rotulo}"));
    fs::create_dir_all(&keep_dir).map_err(|e| e.to_string())?;
    for k in keep {
        let src = frames_dir.join(format!("frame_{k:05}.png"));
        if src.exists() {
            let _ = fs::copy(&src, keep_dir.join(format!("frame_{k:05}.png")));
        }
    }
    let _ = fs::remove_dir_all(&sub);

    println!(
        "VIDEO [{rotulo}]: {frames} quadros em {wall_s:.2} s ({fps:.2} fps, {:.3} s/quadro), salto_max={max_jump:.2}, salto_corte={cut_jump:.2}, salto_pos_corte={post_cut_jump:.2}",
        wall_s / frames as f64
    );
    let perfil_json = serde_json::to_value(&done.stats.perfil_etapas).unwrap_or(Value::Null);
    Ok(json!({
        "rotulo": rotulo,
        "brusco": brusco,
        "frames": frames,
        "wall_s": wall_s,
        "fps": fps,
        "s_por_quadro": wall_s / frames as f64,
        "salto_luma_max": max_jump,
        "salto_luma_corte": cut_jump,
        "salto_luma_pos_corte": post_cut_jump,
        "perfil": perfil_json,
    }))
}

fn main() {
    if let Err(e) = executar() {
        eprintln!("perf_edicao_video: {e}");
        std::process::exit(1);
    }
}

fn executar() -> Result<(), String> {
    let args: Vec<String> = env::args().collect();
    let mut scene_path: Option<PathBuf> = None;
    let mut out_dir: Option<PathBuf> = None;
    let mut rodar_video = false;
    let mut samples_video = 2_u32;
    let mut use_oidn = true;
    let mut w = 1280_u32;
    let mut h = 720_u32;
    let mut video_w = 1280_u32;
    let mut video_h = 720_u32;
    let mut video_modo = VideoQualityMode::Fast;
    let mut so_video = false;
    let mut congelar_nuvens = false;
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--scene" if i + 1 < args.len() => {
                scene_path = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--out" if i + 1 < args.len() => {
                out_dir = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--video" => {
                rodar_video = true;
                i += 1;
            }
            "--amostras-video" if i + 1 < args.len() => {
                samples_video = args[i + 1].parse().unwrap_or(2).max(1);
                i += 2;
            }
            "--sem-ia" => {
                use_oidn = false;
                i += 1;
            }
            "--w" if i + 1 < args.len() => {
                w = args[i + 1].parse().unwrap_or(1280);
                i += 2;
            }
            "--h" if i + 1 < args.len() => {
                h = args[i + 1].parse().unwrap_or(720);
                i += 2;
            }
            "--video-w" if i + 1 < args.len() => {
                video_w = args[i + 1].parse().unwrap_or(1280);
                i += 2;
            }
            "--video-h" if i + 1 < args.len() => {
                video_h = args[i + 1].parse().unwrap_or(720);
                i += 2;
            }
            "--video-final" => {
                video_modo = VideoQualityMode::Final;
                i += 1;
            }
            "--so-video" => {
                so_video = true;
                i += 1;
            }
            "--congelar-nuvens" => {
                congelar_nuvens = true;
                i += 1;
            }
            _ => i += 1,
        }
    }
    let scene_path = scene_path.ok_or("uso: --scene <caminho> --out <dir> [--video]")?;
    let out_dir = out_dir.ok_or("uso: --scene <caminho> --out <dir> [--video]")?;
    fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;

    let (mut scene, settings, wire_settings, camera_bounds) = carregar_cena(&scene_path)?;
    if let Some((mn, mx)) = camera_bounds {
        println!("camera_bounds={mn:?}..{mx:?}");
    }
    garantir_luz_teste(&mut scene);
    let cam0 = scene.camera;
    let alvo = cam0.target;
    let raio = ((cam0.position.x - alvo.x).powi(2) + (cam0.position.y - alvo.y).powi(2)).sqrt().max(1.0);
    let ang0 = (cam0.position.y - alvo.y).atan2(cam0.position.x - alvo.x);

    if so_video && rodar_video {
        let videos = vec![executar_video(
            "suave-120",
            false,
            samples_video,
            use_oidn,
            video_w,
            video_h,
            video_modo,
            camera_bounds,
            &scene,
            &wire_settings,
            &out_dir,
        )?];
        let report = json!({
            "schema": "hestia.perf-edicao-video/1",
            "cena": scene_path.display().to_string(),
            "video_resolucao": format!("{video_w}x{video_h}"),
            "videos": videos,
        });
        fs::write(out_dir.join("resultado.json"), serde_json::to_string_pretty(&report).unwrap()).map_err(|e| e.to_string())?;
        return Ok(());
    }

    let mut graph = FrameGraph::new(w, h).map_err(|e| e.to_string())?;
    if congelar_nuvens {
        graph.set_freeze_preview_cloud_clock(true);
    }
    let adaptador = graph.adapter().clone();

    // Aquecimento inicial
    for _ in 0..10 {
        let _ = graph.poll_preview_readback().map_err(|e| e.to_string())?;
        let _ = graph.run_preview_frame(&scene, &cam0, &settings).map_err(|e| e.to_string())?;
    }
    let _ = graph.aguardar_gpu();
    while graph.poll_preview_readback().map_err(|e| e.to_string())?.is_some() {}

    // 1. Prévia parada (1280x720) — 30 quadros
    let mut idle_ms = Vec::with_capacity(30);
    let mut idle_mem_mib = 0.0_f64;
    for _ in 0..30 {
        let t0 = Instant::now();
        let _ = graph.poll_preview_readback().map_err(|e| e.to_string())?;
        let f = graph.run_preview_frame(&scene, &cam0, &settings).map_err(|e| e.to_string())?;
        idle_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
        idle_mem_mib = f.stats.working_set_mib as f64;
    }
    let _ = graph.aguardar_gpu();
    let idle_snap = graph.run_frame(&scene, &cam0, &settings).map_err(|e| e.to_string())?;
    salvar_png_rgba8(&out_dir.join("previa-parada.png"), idle_snap.width, idle_snap.height, &idle_snap.pixels)?;

    // 2. Prévia em movimento (escala 0.5) — 60 quadros
    let mw = ((w as f32) * 0.5).round().max(64.0) as u32;
    let mh = ((h as f32) * 0.5).round().max(64.0) as u32;
    graph.resize(mw, mh);
    let mut cam = cam0;
    let mut mov_ms = Vec::with_capacity(60);
    for idx in 0..70 {
        let ang = ang0 + TAU * (idx as f32 / 120.0);
        cam.position.x = alvo.x + raio * ang.cos();
        cam.position.y = alvo.y + raio * ang.sin();
        let t0 = Instant::now();
        let _ = graph.poll_preview_readback().map_err(|e| e.to_string())?;
        let _ = graph.run_preview_frame(&scene, &cam, &settings).map_err(|e| e.to_string())?;
        if idx >= 10 {
            mov_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
        }
    }
    graph.resize(w, h);
    let _ = graph.aguardar_gpu();
    while graph.poll_preview_readback().map_err(|e| e.to_string())?.is_some() {}

    // 3. Edição de 1 luminária (20 repetições: latência até o próximo quadro disponível)
    let mut light_edit_ms = Vec::with_capacity(20);
    let z0 = scene.lights[0].position.z;
    let i0 = scene.lights[0].intensity;
    for k in 0..20_u32 {
        scene.lights[0].position.z = z0 + if k % 2 == 0 { 0.35 } else { 0.0 };
        scene.lights[0].intensity = i0 + if k % 2 == 0 { 15.0 } else { 0.0 };
        scene.revision += 1;
        let t0 = Instant::now();
        let _ = graph.poll_preview_readback().map_err(|e| e.to_string())?;
        let _ = graph.run_preview_frame(&scene, &cam0, &settings).map_err(|e| e.to_string())?;
        loop {
            if graph.poll_preview_readback().map_err(|e| e.to_string())?.is_some() {
                break;
            }
            std::thread::sleep(Duration::from_micros(200));
        }
        light_edit_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }

    // 4. Edição de 1 material (20 repetições: latência até o próximo quadro disponível)
    let mut mat_edit_ms = Vec::with_capacity(20);
    if !scene.materials.is_empty() {
        let orig_color = scene.materials[0].color.clone();
        let orig_gloss = scene.materials[0].gloss;
        for k in 0..20_u32 {
            scene.materials[0].color = if k % 2 == 0 { "#cc6644".to_owned() } else { orig_color.clone() };
            scene.materials[0].gloss = if k % 2 == 0 { (orig_gloss + 0.15).min(0.95) } else { orig_gloss };
            scene.revision += 1;
            let t0 = Instant::now();
            let _ = graph.poll_preview_readback().map_err(|e| e.to_string())?;
            let _ = graph.run_preview_frame(&scene, &cam0, &settings).map_err(|e| e.to_string())?;
            loop {
                if graph.poll_preview_readback().map_err(|e| e.to_string())?.is_some() {
                    break;
                }
                std::thread::sleep(Duration::from_micros(200));
            }
            mat_edit_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
        }
    }

    // 5. Troca repetida de cena (verifica crescimento de memória / vazamento)
    let mut mem_apos_troca = Vec::new();
    let empty_scene = SceneSnapshot {
        entities: Vec::new(),
        materials: Vec::new(),
        lights: Vec::new(),
        revision: scene.revision + 100,
        ..scene.clone()
    };
    for ciclo in 0..6 {
        let s = if ciclo % 2 == 0 { &empty_scene } else { &scene };
        let f = graph.run_frame(s, &cam0, &settings).map_err(|e| e.to_string())?;
        mem_apos_troca.push(f.stats.working_set_mib as f64);
    }
    drop(graph);

    let idle_p50 = percentil(&mut idle_ms.clone(), 0.50);
    let idle_p95 = percentil(&mut idle_ms.clone(), 0.95);
    let mov_p50 = percentil(&mut mov_ms.clone(), 0.50);
    let mov_p95 = percentil(&mut mov_ms.clone(), 0.95);
    let light_p50 = percentil(&mut light_edit_ms.clone(), 0.50);
    let light_p95 = percentil(&mut light_edit_ms.clone(), 0.95);
    let light_max = light_edit_ms.iter().copied().fold(0.0_f64, f64::max);
    let mat_p50 = percentil(&mut mat_edit_ms.clone(), 0.50);
    let mat_p95 = percentil(&mut mat_edit_ms.clone(), 0.95);
    let mat_max = mat_edit_ms.iter().copied().fold(0.0_f64, f64::max);

    println!("cena={}", scene_path.display());
    println!("adaptador={} ({})", adaptador.name, adaptador.backend);
    println!("PREVIA parada ({w}x{h}): p50={idle_p50:.2} ms p95={idle_p95:.2} ms mem={idle_mem_mib:.1} MiB");
    println!("PREVIA movimento ({mw}x{mh}): p50={mov_p50:.2} ms p95={mov_p95:.2} ms");
    println!("EDICAO luminaria (ate pixel): p50={light_p50:.2} ms p95={light_p95:.2} ms max={light_max:.2} ms");
    println!("EDICAO material (ate pixel): p50={mat_p50:.2} ms p95={mat_p95:.2} ms max={mat_max:.2} ms");
    println!("TROCA cena mem MiB: {mem_apos_troca:?}");

    let mut videos = Vec::new();
    if rodar_video {
        videos.push(executar_video(
            "suave-120",
            false,
            samples_video,
            use_oidn,
            video_w,
            video_h,
            video_modo,
            camera_bounds,
            &scene,
            &wire_settings,
            &out_dir,
        )?);
        videos.push(executar_video(
            "brusco-120",
            true,
            samples_video,
            use_oidn,
            video_w,
            video_h,
            video_modo,
            camera_bounds,
            &scene,
            &wire_settings,
            &out_dir,
        )?);
    }

    let report = json!({
        "schema": "hestia.perf-edicao-video/1",
        "cena": scene_path.display().to_string(),
        "adaptador": { "nome": adaptador.name, "backend": adaptador.backend, "software": adaptador.is_software },
        "resolucao": format!("{w}x{h}"),
        "previa_parada": { "p50_ms": idle_p50, "p95_ms": idle_p95, "mem_mib": idle_mem_mib },
        "previa_movimento": { "p50_ms": mov_p50, "p95_ms": mov_p95, "largura": mw, "altura": mh },
        "edicao_luminaria": { "p50_ms": light_p50, "p95_ms": light_p95, "max_ms": light_max },
        "edicao_material": { "p50_ms": mat_p50, "p95_ms": mat_p95, "max_ms": mat_max },
        "troca_cena_mem_mib": mem_apos_troca,
        "videos": videos,
    });
    fs::write(out_dir.join("resultado.json"), serde_json::to_string_pretty(&report).unwrap()).map_err(|e| e.to_string())?;
    Ok(())
}
