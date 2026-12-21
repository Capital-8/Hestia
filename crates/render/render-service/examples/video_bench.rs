//! Benchmark e validação visual de vídeo por cenas (`G-video`):
//! gera 3 cenas curtas em `1280×720 @ 30 fps` nos modos `Rápido` e `Final`, mede s/quadro e
//! variação máxima de luminância quadro a quadro (verificando ausência de piscamento de exposição).
//!
//! Uso (com app Hestia fechado):
//!   cargo run --release -p render-service --example video_bench -- --scene <pasta-ou-json> --out <pasta>

use std::env;
use std::fs;
use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_protocol::render::{Camera, RenderSettings, Vec3, VideoKeyframe, VideoOutputSpec, VideoPath, VideoQualityMode, VideoTransition};
use render_protocol::{Envelope, VideoRequest};
use render_service::frame_graph::OidnRawBuffers;
use render_service::job::{
    run_video_with_mode, CancelToken, GpuVideoRenderer, LiveOutput, OidnCpuDenoiser, OutputPolicy, PauseToken, StillError, StillOutcome, VideoExecutionMode,
    VideoFrameDenoiser, VideoFrameRenderer,
};

struct DisabledDenoiser;
impl VideoFrameDenoiser for DisabledDenoiser {
    fn is_enabled(&self) -> bool {
        false
    }
    fn denoise_raw(&self, _raw: &OidnRawBuffers) -> Option<Vec<u8>> {
        None
    }
}

struct MeasuringRenderer {
    inner: GpuVideoRenderer,
    lumas: Vec<f64>,
}

fn luma_mean_rgb8(rgba: &[u8]) -> f64 {
    if rgba.len() < 4 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    let pixels = rgba.len() / 4;
    for chunk in rgba.chunks_exact(4) {
        sum += 0.2126 * f64::from(chunk[0]) + 0.7152 * f64::from(chunk[1]) + 0.0722 * f64::from(chunk[2]);
    }
    sum / (pixels as f64)
}

impl VideoFrameRenderer for MeasuringRenderer {
    fn render_video_frame(
        &mut self,
        req: render_service::job::video::VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &render_service::job::LiveOutput,
        cancel: &render_service::job::CancelToken,
    ) -> Result<render_service::frame_graph::Frame, StillError> {
        let frame = self.inner.render_video_frame(req, locked_ev, live, cancel)?;
        self.lumas.push(luma_mean_rgb8(&frame.pixels));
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
            self.lumas.push(luma_mean_rgb8(&frame.pixels));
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
        self.lumas.push(luma_mean_rgb8(&pixels));
        Ok(pixels)
    }
}

fn build_3_scene_path(fps: u32, mode: VideoQualityMode, samples: u32, cam: &Camera, animated_hour: bool) -> VideoPath {
    let p0 = Vec3 {
        x: cam.position.x,
        y: cam.position.y,
        z: cam.position.z,
    };
    let p1 = Vec3 {
        x: p0.x + 2.5,
        y: p0.y + 0.3,
        z: p0.z - 1.5,
    };
    let p2 = Vec3 {
        x: p0.x - 2.0,
        y: p0.y + 0.5,
        z: p0.z - 2.5,
    };
    let t = cam.target;
    let (h0, h1, h2) = if animated_hour { (8.5, 13.0, 17.5) } else { (11.0, 11.0, 11.0) };
    VideoPath {
        fps,
        duration_seconds: 3.0,
        bitrate: "maximum".to_owned(),
        format: "mp4".to_owned(),
        codec: "auto".to_owned(),
        keyframes: vec![
            VideoKeyframe {
                timestamp_seconds: 0.0,
                position: p0,
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(h0),
                date: None,
                easing: "ease-in-out".to_owned(),
                smooth_start_stop: true,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(animated_hour),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
            VideoKeyframe {
                timestamp_seconds: 1.5,
                position: p1,
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(h1),
                date: None,
                easing: "ease-in-out".to_owned(),
                smooth_start_stop: true,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(animated_hour),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
            VideoKeyframe {
                timestamp_seconds: 3.0,
                position: p2,
                look_at: t,
                up: Some(cam.up),
                fov_y: cam.fov_y,
                hour: Some(h2),
                date: None,
                easing: "ease-in-out".to_owned(),
                smooth_start_stop: true,
                transition: Some(VideoTransition::Smooth),
                animate_hour: Some(animated_hour),
                focus_distance_m: None,
                aperture_f_stop: None,
            },
        ],
        quality_mode: Some(mode),
        samples_per_frame: Some(samples),
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    let mut scene_path = PathBuf::from("tests/render/reference/scenes/REF-praca-v1.json");
    let mut out_dir = env::temp_dir().join("hestia-video-bench");
    let mut animated_hour = false;
    let mut use_oidn = true;
    let mut compare_modes = false;
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--scene" if i + 1 < args.len() => {
                scene_path = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--out" if i + 1 < args.len() => {
                out_dir = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--animated-hour" => {
                animated_hour = true;
                i += 1;
            }
            "--no-oidn" => {
                use_oidn = false;
                i += 1;
            }
            "--compare" => {
                compare_modes = true;
                i += 1;
            }
            _ => i += 1,
        }
    }
    fs::create_dir_all(&out_dir)?;

    let json_path = if scene_path.is_dir() { scene_path.join("cena.json") } else { scene_path };
    let raw = fs::read_to_string(&json_path)?;
    let val: serde_json::Value = serde_json::from_str(&raw)?;
    let snap_val = val.get("snapshot").cloned().unwrap_or(val);
    let snapshot: SceneSnapshot = serde_json::from_value(snap_val)?;
    let cam: Camera = serde_json::from_value(serde_json::to_value(snapshot.camera)?)?;
    let mut settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json"))?;
    settings.quality.ai_denoise = Some(use_oidn);

    let policy = OutputPolicy::new(vec![out_dir.clone()]);
    let exec_modes: &[(&str, VideoExecutionMode)] = if compare_modes {
        &[("sequencial", VideoExecutionMode::Sequential), ("pipeline", VideoExecutionMode::Pipeline)]
    } else {
        &[("pipeline", VideoExecutionMode::Pipeline)]
    };

    for &(exec_name, exec_mode) in exec_modes {
        for (label, mode, samples) in [("rapido", VideoQualityMode::Fast, 2), ("final", VideoQualityMode::Final, 16)] {
            let basename = format!("{label}-{exec_name}");
            let sub = out_dir.join(&basename);
            if sub.exists() {
                let _ = fs::remove_dir_all(&sub);
            }
            let req = VideoRequest {
                envelope: Envelope::default(),
                job_id: format!("bench-{basename}"),
                scene_revision: 1,
                camera_rev: Some(1),
                camera: cam.clone(),
                settings_rev: Some(1),
                settings: settings.clone(),
                settings_hash: None,
                path: build_3_scene_path(30, mode, samples, &cam, animated_hour),
                output: VideoOutputSpec {
                    dir: Some(out_dir.display().to_string()),
                    basename: basename.clone(),
                    width: 1280,
                    height: 720,
                    format: "mp4".to_owned(),
                    alpha: false,
                },
                deterministic: true,
                seed: 42,
                deadline_ms: 1_800_000,
            };
            let mut renderer = MeasuringRenderer {
                inner: GpuVideoRenderer::new(None, None, None),
                lumas: Vec::new(),
            };
            let t0 = Instant::now();
            let oidn_active: &dyn VideoFrameDenoiser = if use_oidn { &OidnCpuDenoiser } else { &DisabledDenoiser };
            let outcome = run_video_with_mode(
                &req,
                &snapshot,
                &policy,
                &mut renderer,
                oidn_active,
                exec_mode,
                &CancelToken::new(),
                &PauseToken::new(),
                &LiveOutput::default(),
                &mut |_| {},
            );
            let wall_s = t0.elapsed().as_secs_f64();
            let StillOutcome::Done(done) = outcome else {
                return Err(format!("video {basename} falhou: {outcome:?}").into());
            };
            let frames = done.outputs.first().and_then(|o| o.frames).unwrap_or(0).max(1);
            let max_jump = renderer.lumas.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0_f64, f64::max);
            println!(
                "G-video [{label}/{exec_name}/oidn={use_oidn}/hora={animated_hour}]: {frames} quadros 1280x720@30fps ({samples} spp) em {wall_s:.2} s ({:.3} s/quadro), salto_luma_max={max_jump:.2}",
                wall_s / (frames as f64)
            );
        }
    }
    Ok(())
}
