//! Orquestração offline de vídeo por cenas (`render.video.request`, `G-video`).
//!
//! Renderiza uma sequência numerada `frame_00001.png … frame_NNNNN.png` dentro de
//! `<output.dir>/<basename>/` reaproveitando o mesmo [`FrameGraph`] (pipelines, BVH, cache de
//! nuvens e DDGI convergido), **travando a exposição (EV)** do primeiro quadro ao último para
//! evitar qualquer piscamento de brilho entre cenas. Quando `qualityMode == Final` e Intel OIDN
//! estiver disponível e ativo em `settings.quality.aiDenoise`, aplica a filtragem por quadro.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use render_core::hash::blake3_tagged;
use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::{Camera as CoreCamera, Vec3 as CoreVec3};
use render_protocol::render::{JobDoneMsg, OutputFile, Stats, VideoKeyframe, VideoPath, VideoQualityMode, VideoTransition};
use render_protocol::{Envelope, JobErrorCode, JobErrorMsg, JobKind, Phase, VideoRequest};

use crate::atmosphere_link::CloudPreviewSnapshot;
use crate::frame_graph::{Frame, FrameError, FrameGraph};
use crate::job::output::{remove_part, video_frame_filename, write_png_cancellable, OutputPolicy, OutputTarget};
use crate::job::state::{JobPhase, JobState};
use crate::job::still::{
    accumulate_capture_with_options, check_deadline, enter, map_backend, map_preset, to_core_camera, to_core_settings, AccumulateOptions, CaptureTarget,
    StillRenderer, CAPTURE_PREVIEW_INTERVAL_MS,
};
use crate::job::{CancelToken, LiveFrame, LiveOutput, PauseToken, StillError, StillOutcome, StopToken};
use crate::preview::header::Geometry;

/// Amostras padrão por quadro no modo `Rápido` (`VideoQualityMode::Fast`).
// spec: G-video — prévia rápida usa 2 amostras por quadro sem refino lento.
pub const VIDEO_FAST_DEFAULT_SAMPLES: u32 = 2;
/// Amostras padrão por quadro no modo `Final` (`VideoQualityMode::Final`).
// spec: G-video — padrão de 16 amostras no modo final por quadro.
pub const VIDEO_FINAL_DEFAULT_SAMPLES: u32 = 16;

// spec: G-video — fração ao entrar na fase rendering do vídeo (alinhado ao still).
const VIDEO_RENDER_START_FRAC: f64 = 0.20;
// spec: G-video — teto da fração de rendering antes do empacotamento final.
const VIDEO_RENDER_END_FRAC: f64 = 0.96;

/// Estado interpolado de um quadro do vídeo.
#[derive(Debug, Clone, PartialEq)]
pub struct VideoSampleState {
    pub camera: CoreCamera,
    pub hour: Option<f64>,
}

/// Total de quadros do vídeo (`max(1, round(duration * fps))`).
#[must_use]
pub fn frame_count(duration_seconds: f64, fps: u32) -> u32 {
    if !duration_seconds.is_finite() || duration_seconds <= 0.0 || fps == 0 {
        return 0;
    }
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    {
        (duration_seconds * f64::from(fps)).round().max(1.0) as u32
    }
}

fn smoothstep(t: f64) -> f64 {
    let u = t.clamp(0.0, 1.0);
    u * u * (3.0 - 2.0 * u)
}

fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn add(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

fn mul(a: [f64; 3], s: f64) -> [f64; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn len(v: [f64; 3]) -> f64 {
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}

fn normalize(v: [f64; 3], fallback: [f64; 3]) -> [f64; 3] {
    let l = len(v);
    if l > 1e-6 {
        mul(v, 1.0 / l)
    } else {
        fallback
    }
}

fn catmull_rom(p0: [f64; 3], p1: [f64; 3], p2: [f64; 3], p3: [f64; 3], u: f64) -> [f64; 3] {
    let t = u.clamp(0.0, 1.0);
    let t2 = t * t;
    let t3 = t2 * t;
    let mut out = [0.0_f64; 3];
    for c in 0..3 {
        out[c] = 0.5
            * (2.0 * p1[c] + (-p0[c] + p2[c]) * t + (2.0 * p0[c] - 5.0 * p1[c] + 4.0 * p2[c] - p3[c]) * t2 + (-p0[c] + 3.0 * p1[c] - 3.0 * p2[c] + p3[c]) * t3);
    }
    out
}

fn quat_from_basis(pos: [f64; 3], target: [f64; 3], up_hint: [f64; 3]) -> [f64; 4] {
    let f = normalize(sub(target, pos), [0.0, 0.0, -1.0]);
    let r = normalize(cross(f, up_hint), [1.0, 0.0, 0.0]);
    let u = normalize(cross(r, f), [0.0, 1.0, 0.0]);
    let (b0, b1, b2) = (r[0], u[0], -f[0]);
    let (c0, c1, c2) = (r[1], u[1], -f[1]);
    let (d0, d1, d2) = (r[2], u[2], -f[2]);
    let trace = b0 + c1 + d2;
    let mut q = if trace > 0.0 {
        let s = (trace + 1.0).sqrt() * 2.0;
        [(d1 - c2) / s, (b2 - d0) / s, (c0 - b1) / s, 0.25 * s]
    } else if b0 > c1 && b0 > d2 {
        let s = (1.0 + b0 - c1 - d2).sqrt() * 2.0;
        [0.25 * s, (b1 + c0) / s, (b2 + d0) / s, (d1 - c2) / s]
    } else if c1 > d2 {
        let s = (1.0 + c1 - b0 - d2).sqrt() * 2.0;
        [(b1 + c0) / s, 0.25 * s, (c2 + d1) / s, (b2 - d0) / s]
    } else {
        let s = (1.0 + d2 - b0 - c1).sqrt() * 2.0;
        [(b2 + d0) / s, (c2 + d1) / s, 0.25 * s, (c0 - b1) / s]
    };
    let n = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt().max(1e-9);
    for v in &mut q {
        *v /= n;
    }
    q
}

fn basis_from_quat(q: [f64; 4]) -> ([f64; 3], [f64; 3]) {
    let [x, y, z, w] = q;
    let up = normalize([2.0 * (x * y - z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + x * w)], [0.0, 1.0, 0.0]);
    let back = [2.0 * (x * z + y * w), 2.0 * (y * z - x * w), 1.0 - 2.0 * (x * x + y * y)];
    let forward = normalize([-back[0], -back[1], -back[2]], [0.0, 0.0, -1.0]);
    (forward, up)
}

fn slerp_quat(a: [f64; 4], mut b: [f64; 4], t: f64) -> [f64; 4] {
    let mut cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if cos < 0.0 {
        cos = -cos;
        for v in &mut b {
            *v = -*v;
        }
    }
    let u = t.clamp(0.0, 1.0);
    if cos > 0.9995 {
        let mut q = [
            a[0] + (b[0] - a[0]) * u,
            a[1] + (b[1] - a[1]) * u,
            a[2] + (b[2] - a[2]) * u,
            a[3] + (b[3] - a[3]) * u,
        ];
        let n = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt().max(1e-9);
        for v in &mut q {
            *v /= n;
        }
        return q;
    }
    let theta0 = cos.clamp(-1.0, 1.0).acos();
    let sin0 = theta0.sin();
    let s0 = ((1.0 - u) * theta0).sin() / sin0;
    let s1 = (u * theta0).sin() / sin0;
    [s0 * a[0] + s1 * b[0], s0 * a[1] + s1 * b[1], s0 * a[2] + s1 * b[2], s0 * a[3] + s1 * b[3]]
}

/// Interpola a hora do dia `[0, 24)` pelo menor arco (mesma regra do front em `interpolacao.ts`).
#[must_use]
pub fn interpolate_hour(h0: f64, h1: f64, t: f64) -> f64 {
    let mut diff = h1 - h0;
    if diff > 12.0 {
        diff -= 24.0;
    } else if diff < -12.0 {
        diff += 24.0;
    }
    (h0 + diff * t.clamp(0.0, 1.0)).rem_euclid(24.0)
}

fn to_vec3(v: [f64; 3]) -> CoreVec3 {
    #[allow(clippy::cast_possible_truncation)]
    CoreVec3::new(v[0] as f32, v[1] as f32, v[2] as f32)
}

fn key_pos(k: &VideoKeyframe) -> [f64; 3] {
    [k.position.x, k.position.y, k.position.z]
}

fn key_target(k: &VideoKeyframe) -> [f64; 3] {
    [k.look_at.x, k.look_at.y, k.look_at.z]
}

fn key_up(k: &VideoKeyframe, base: &CoreCamera) -> [f64; 3] {
    match &k.up {
        Some(u) => [u.x, u.y, u.z],
        None => [f64::from(base.up.x), f64::from(base.up.y), f64::from(base.up.z)],
    }
}

/// Avalia câmera e hora interpoladas no instante `time_s` a partir dos pontos-chave do pedido.
#[must_use]
pub fn interpolate_video_frame(path: &VideoPath, base_camera: &CoreCamera, time_s: f64) -> VideoSampleState {
    let keys = &path.keyframes;
    if keys.is_empty() {
        return VideoSampleState {
            camera: *base_camera,
            hour: None,
        };
    }
    if keys.len() == 1 {
        let k = &keys[0];
        let mut cam = *base_camera;
        cam.position = to_vec3(key_pos(k));
        cam.target = to_vec3(key_target(k));
        cam.up = to_vec3(key_up(k, base_camera));
        #[allow(clippy::cast_possible_truncation)]
        {
            cam.fov_y = k.fov_y as f32;
        }
        return VideoSampleState { camera: cam, hour: k.hour };
    }
    let t = time_s.max(0.0);
    let mut idx = keys.len() - 1;
    for i in 0..(keys.len() - 1) {
        if t < keys[i + 1].timestamp_seconds {
            idx = i;
            break;
        }
    }
    if idx >= keys.len() - 1 {
        let k = keys.last().expect("keys não vazio");
        let mut cam = *base_camera;
        cam.position = to_vec3(key_pos(k));
        cam.target = to_vec3(key_target(k));
        cam.up = to_vec3(key_up(k, base_camera));
        #[allow(clippy::cast_possible_truncation)]
        {
            cam.fov_y = k.fov_y as f32;
        }
        return VideoSampleState { camera: cam, hour: k.hour };
    }
    let k1 = &keys[idx];
    let k2 = &keys[idx + 1];
    let span = (k2.timestamp_seconds - k1.timestamp_seconds).max(1e-4);
    let u = ((t - k1.timestamp_seconds) / span).clamp(0.0, 1.0);
    let transition = k1.transition.unwrap_or_default();
    if matches!(transition, VideoTransition::Cut | VideoTransition::Hold) {
        let chosen = if transition == VideoTransition::Cut && u >= 1.0 { k2 } else { k1 };
        let mut cam = *base_camera;
        cam.position = to_vec3(key_pos(chosen));
        cam.target = to_vec3(key_target(chosen));
        cam.up = to_vec3(key_up(chosen, base_camera));
        #[allow(clippy::cast_possible_truncation)]
        {
            cam.fov_y = chosen.fov_y as f32;
        }
        return VideoSampleState {
            camera: cam,
            hour: chosen.hour,
        };
    }

    let s = if k1.easing == "linear" { u } else { smoothstep(u) };
    let k0 = &keys[idx.saturating_sub(1)];
    let k3 = &keys[(idx + 2).min(keys.len() - 1)];
    let p0 = key_pos(k0);
    let p1 = key_pos(k1);
    let p2 = key_pos(k2);
    let p3 = key_pos(k3);
    let pos = catmull_rom(p0, p1, p2, p3, s);

    let q1 = quat_from_basis(p1, key_target(k1), key_up(k1, base_camera));
    let q2 = quat_from_basis(p2, key_target(k2), key_up(k2, base_camera));
    let (forward, up) = basis_from_quat(slerp_quat(q1, q2, s));
    let dist1 = len(sub(key_target(k1), p1)).max(0.01);
    let dist2 = len(sub(key_target(k2), p2)).max(0.01);
    let dist = dist1 + (dist2 - dist1) * s;
    let target = add(pos, mul(forward, dist));

    let mut cam = *base_camera;
    cam.position = to_vec3(pos);
    cam.target = to_vec3(target);
    cam.up = to_vec3(up);
    #[allow(clippy::cast_possible_truncation)]
    {
        cam.fov_y = (k1.fov_y + (k2.fov_y - k1.fov_y) * s) as f32;
    }
    let hour = match (k1.animate_hour.unwrap_or(false), k1.hour, k2.hour) {
        (true, Some(h0), Some(h1)) => Some(interpolate_hour(h0, h1, s)),
        _ => k1.hour,
    };
    VideoSampleState { camera: cam, hour }
}

/// Especificação de um quadro do vídeo offline (`VideoFrameRenderer`).
pub struct VideoFrameRequest<'a> {
    pub width: u32,
    pub height: u32,
    pub frame_index: u32,
    pub samples_per_frame: u32,
    pub fast_plan: bool,
    pub scene: &'a SceneSnapshot,
    pub camera: &'a CoreCamera,
    pub settings: &'a CoreSettings,
}

/// Renderer por quadro reutilizável para vídeo offline (permite testes sem GPU via [`StillRenderer`]).
pub trait VideoFrameRenderer {
    fn render_video_frame(
        &mut self,
        req: VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &LiveOutput,
        cancel: &CancelToken,
    ) -> Result<Frame, StillError>;
}

impl<T: StillRenderer> VideoFrameRenderer for T {
    fn render_video_frame(
        &mut self,
        req: VideoFrameRequest<'_>,
        _locked_ev: &mut Option<f32>,
        _live: &LiveOutput,
        cancel: &CancelToken,
    ) -> Result<Frame, StillError> {
        self.render(req.width, req.height, req.scene, req.camera, req.settings, cancel)
    }
}

/// Renderer real GPU para vídeo: mantém o `FrameGraph` quente e trava `locked_ev` entre todos os quadros.
pub struct GpuVideoRenderer {
    cloud_snapshot: Option<CloudPreviewSnapshot>,
    exposure_ev: Option<f32>,
    graph: Option<FrameGraph>,
    last_live: Option<Instant>,
}

impl GpuVideoRenderer {
    #[must_use]
    pub fn new(cloud_snapshot: Option<CloudPreviewSnapshot>, exposure_ev: Option<f32>, graph: Option<FrameGraph>) -> Self {
        Self {
            cloud_snapshot,
            exposure_ev,
            graph,
            last_live: None,
        }
    }

    pub fn take_graph(&mut self) -> Option<FrameGraph> {
        self.graph.take()
    }
}

impl VideoFrameRenderer for GpuVideoRenderer {
    fn render_video_frame(
        &mut self,
        req: VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &LiveOutput,
        cancel: &CancelToken,
    ) -> Result<Frame, StillError> {
        let VideoFrameRequest {
            width,
            height,
            frame_index,
            samples_per_frame,
            fast_plan,
            scene,
            camera,
            settings,
        } = req;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        let is_first = self.graph.is_none() || frame_index == 0;
        let mut graph = match self.graph.take() {
            Some(mut g) => {
                if g.dimensions() != (width, height) {
                    g.resize(width, height);
                }
                g
            }
            None => FrameGraph::new(width, height).map_err(|e| StillError::from_gpu(e.to_string()))?,
        };
        if is_first {
            let snap = self.cloud_snapshot.or_else(|| graph.cloud_preview_snapshot());
            graph.set_capture_cloud_snapshot(snap);
            if locked_ev.is_none() {
                *locked_ev = self.exposure_ev;
            }
            graph.set_capture_exposure_ev(*locked_ev);
        }

        let begun = graph.begin_video_frame(
            scene,
            camera,
            settings,
            crate::frame_graph::VideoFrameOpts {
                fast_plan,
                warm_resources: is_first,
                locked_ev: *locked_ev,
            },
            &|| cancel.is_cancelled(),
        );
        let mut state = match begun {
            Ok(s) => s,
            Err(err) => {
                self.graph = Some(graph);
                return Err(match err {
                    FrameError::Cancelled => StillError::Cancelled,
                    FrameError::Timeout => StillError::Timeout,
                    other => StillError::from_gpu(other.to_string()),
                });
            }
        };

        let geometry = Geometry::preview_1080p();
        let stop = StopToken::new();
        let acc_opts = AccumulateOptions {
            target: CaptureTarget::Fixed(samples_per_frame.max(1)),
            cancel,
            stop: &stop,
            deadline_at: None,
            seed: None,
            progressive_latest: !fast_plan && settings.quality.pathtrace_enabled(),
        };
        let frame_res = accumulate_capture_with_options(
            acc_opts,
            |_index| {
                graph
                    .capture_sample(scene, camera, settings, &mut state, &|| cancel.is_cancelled())
                    .map_err(|e| match e {
                        FrameError::Cancelled => StillError::Cancelled,
                        FrameError::Timeout => StillError::Timeout,
                        other => StillError::from_gpu(other.to_string()),
                    })
            },
            |accumulated, _tick| {
                let due = self
                    .last_live
                    .is_none_or(|at| at.elapsed() >= Duration::from_millis(CAPTURE_PREVIEW_INTERVAL_MS));
                if due {
                    let pixels = accumulated.downsample(geometry.width, geometry.height);
                    live.store(LiveFrame {
                        width: geometry.width,
                        height: geometry.height,
                        pixels,
                    });
                    self.last_live = Some(Instant::now());
                }
                Ok(())
            },
        );
        if locked_ev.is_none() {
            *locked_ev = state.frozen_ev();
        }
        let mut frame = match frame_res {
            Ok(f) => f,
            Err(err) => {
                self.graph = Some(graph);
                return Err(err);
            }
        };
        if !fast_plan {
            if let Ok(Some(denoised)) = graph.finalize_still_with_ai_denoise(settings, *locked_ev) {
                frame.pixels = denoised;
            }
        }
        self.graph = Some(graph);
        Ok(frame)
    }
}

/// Validação síncrona antes de criar a thread do job de vídeo.
pub fn preflight_video(request: &VideoRequest, policy: &OutputPolicy) -> Result<PathBuf, StillError> {
    policy.resolve_video_dir(request.output.dir.as_deref(), &request.output.basename)
}

/// Executa o job de vídeo offline gravando `frame_00001.png … frame_NNNNN.png`.
#[allow(clippy::too_many_arguments)]
pub fn run_video_with(
    request: &VideoRequest,
    scene: &SceneSnapshot,
    policy: &OutputPolicy,
    renderer: &mut dyn VideoFrameRenderer,
    cancel: &CancelToken,
    pause: &PauseToken,
    live: &LiveOutput,
    progress: &mut dyn FnMut(&JobState),
) -> StillOutcome {
    let started = Instant::now();
    let mut state = JobState::new(request.job_id.clone());
    progress(&state);
    let deadline = Duration::from_millis(u64::from(request.deadline_ms));
    let mut active_part: Option<PathBuf> = None;

    let result = (|| -> Result<JobDoneMsg, StillError> {
        let frames_dir = preflight_video(request, policy)?;
        let base_settings = to_core_settings(&request.settings)?;
        let base_camera = to_core_camera(&request.camera)?;
        if let Some(issue) = base_settings.validate().into_iter().next() {
            return Err(StillError::InvalidSettings(format!("{}: {}", issue.field, issue.message)));
        }
        base_camera.validate().map_err(|error| StillError::InvalidScene(format!("camera: {error}")))?;
        let total = frame_count(request.path.duration_seconds, request.path.fps);
        if total == 0 {
            return Err(StillError::InvalidSettings("video has zero frames".to_owned()));
        }

        enter(&mut state, JobPhase::Preparing, 0.08, progress)?;
        check_deadline(started, deadline)?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }

        let fast_plan = request.path.quality_mode.unwrap_or_default() == VideoQualityMode::Fast;
        let samples_per_frame = request
            .path
            .samples_per_frame
            .unwrap_or(if fast_plan { VIDEO_FAST_DEFAULT_SAMPLES } else { VIDEO_FINAL_DEFAULT_SAMPLES });
        let mut locked_ev: Option<f32> = None;
        let mut total_bytes = 0_u64;
        let mut first_hash: Option<String> = None;
        let mut last_frame: Option<Frame> = None;

        state.set_video_frame(0, total, None);
        enter(&mut state, JobPhase::Rendering, VIDEO_RENDER_START_FRAC, progress)?;

        for frame_idx in 0..total {
            if !pause.wait_while_paused(cancel) {
                return Err(StillError::Cancelled);
            }
            check_deadline(started, deadline)?;

            let time_s = if total <= 1 {
                0.0
            } else {
                (f64::from(frame_idx) / f64::from(request.path.fps)).min(request.path.duration_seconds)
            };
            let sample_state = interpolate_video_frame(&request.path, &base_camera, time_s);
            let mut frame_settings = base_settings.clone();
            if let Some(hour) = sample_state.hour {
                frame_settings.atmosphere.time_of_day = hour;
            }

            let frame = renderer.render_video_frame(
                VideoFrameRequest {
                    width: request.output.width,
                    height: request.output.height,
                    frame_index: frame_idx,
                    samples_per_frame,
                    fast_plan,
                    scene,
                    camera: &sample_state.camera,
                    settings: &frame_settings,
                },
                &mut locked_ev,
                live,
                cancel,
            )?;
            if frame.width != request.output.width || frame.height != request.output.height {
                return Err(StillError::Internal(format!(
                    "frame {}×{} diverge do pedido {}×{}",
                    frame.width, frame.height, request.output.width, request.output.height
                )));
            }

            let png =
                render_post::encode_png_srgb_with_alpha(frame.width, frame.height, &frame.pixels, false).map_err(|error| StillError::Png(error.to_string()))?;
            let filename = video_frame_filename(frame_idx + 1);
            let path = frames_dir.join(&filename);
            let part = frames_dir.join(format!("{filename}.part"));
            active_part = Some(part.clone());
            let target = OutputTarget {
                dir: frames_dir.clone(),
                path,
                part,
            };
            let bytes = write_png_cancellable(&target, &png, cancel)?;
            active_part = None;
            total_bytes = total_bytes.saturating_add(bytes);
            if first_hash.is_none() {
                first_hash = Some(blake3_tagged(&png));
            }
            last_frame = Some(frame);

            let done_frames = frame_idx + 1;
            let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
            #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
            let eta_ms = Some((elapsed_ms * f64::from(total.saturating_sub(done_frames)) / f64::from(done_frames)).round() as u64);
            state.set_video_frame(done_frames, total, eta_ms);
            let frac = VIDEO_RENDER_START_FRAC + (VIDEO_RENDER_END_FRAC - VIDEO_RENDER_START_FRAC) * (f64::from(done_frames) / f64::from(total));
            let _ = state.set_fraction(frac.min(VIDEO_RENDER_END_FRAC));
            progress(&state);
        }

        let frame = last_frame.ok_or_else(|| StillError::Internal("nenhum quadro gerado".to_owned()))?;
        enter(&mut state, JobPhase::Writing, 0.98, progress)?;
        let wall_ms = started.elapsed().as_secs_f64() * 1000.0;
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let duration_ms = (request.path.duration_seconds * 1000.0).round() as u64;

        state.finish_done().map_err(StillError::State)?;
        progress(&state);

        Ok(JobDoneMsg {
            envelope: Envelope {
                seq: None,
                id: Some(request.job_id.clone()),
                re: request.envelope.id.clone(),
            },
            job_id: request.job_id.clone(),
            kind: JobKind::Video,
            scene_revision: request.scene_revision,
            settings_hash: base_settings.settings_hash(),
            seed: request.seed,
            frame_index: total.saturating_sub(1),
            exposure_ev: locked_ev.map(f64::from).or(frame.stats.exposure_ev),
            outputs: vec![OutputFile {
                kind: "video".to_owned(),
                format: "png".to_owned(),
                path: Some(frames_dir.display().to_string()),
                handle: None,
                mime: Some("image/png".to_owned()),
                width: request.output.width,
                height: request.output.height,
                bytes: total_bytes,
                hash: first_hash.unwrap_or_else(|| blake3_tagged(b"video")),
                color_space: Some("srgb".to_owned()),
                icc: Some("sRGB2014".to_owned()),
                fps: Some(request.path.fps),
                frames: Some(u64::from(total)),
                duration_ms: Some(duration_ms),
            }],
            stats: Stats {
                ms: wall_ms,
                wall_ms: Some(wall_ms),
                gpu_ms: None,
                samples: Some(u64::from(samples_per_frame)),
                triangles: Some(frame.stats.vertices / 3),
                draw_calls: Some(u64::from(frame.stats.draw_calls)),
                peak_vram_mb: Some(frame.stats.working_set_mib as f64),
                backend: map_backend(&frame.stats.adapter.backend),
                preset: Some(map_preset(base_settings.quality.capture)),
            },
        })
    })();

    match result {
        Ok(done) => StillOutcome::Done(Box::new(done)),
        Err(error) => {
            if let Some(part) = &active_part {
                remove_part(part);
            }
            let code = error.code();
            let failed_phase = state.phase();
            let retryable = code != JobErrorCode::Cancelled && code.default_retryable();
            StillOutcome::Failed(Box::new(JobErrorMsg {
                envelope: Envelope {
                    seq: None,
                    id: Some(request.job_id.clone()),
                    re: request.envelope.id.clone(),
                },
                job_id: Some(request.job_id.clone()),
                phase: Some(Phase::new(failed_phase.as_str())),
                code,
                message: error.to_string(),
                retryable,
                detail: error.detail(),
            }))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_protocol::render::{Vec3, VideoKeyframe, VideoTransition};

    fn make_key(ts: f64, pos: [f64; 3], target: [f64; 3], hour: f64, animate_hour: bool, transition: VideoTransition) -> VideoKeyframe {
        VideoKeyframe {
            timestamp_seconds: ts,
            position: Vec3 {
                x: pos[0],
                y: pos[1],
                z: pos[2],
            },
            look_at: Vec3 {
                x: target[0],
                y: target[1],
                z: target[2],
            },
            up: Some(Vec3 { x: 0.0, y: 1.0, z: 0.0 }),
            fov_y: 1.0,
            hour: Some(hour),
            easing: "smooth".to_owned(),
            smooth_start_stop: true,
            transition: Some(transition),
            animate_hour: Some(animate_hour),
        }
    }

    #[test]
    fn contagem_e_nome_sequencia_png() {
        assert_eq!(frame_count(4.0, 30), 120);
        assert_eq!(frame_count(0.0, 30), 0);
        assert_eq!(video_frame_filename(1), "frame_00001.png");
        assert_eq!(video_frame_filename(120), "frame_00120.png");
    }

    #[test]
    fn interpolacao_suave_corte_parada_e_hora() {
        let base = CoreCamera::default();
        let path = VideoPath {
            fps: 30,
            duration_seconds: 8.0,
            bitrate: "maximum".to_owned(),
            format: "mp4".to_owned(),
            codec: "auto".to_owned(),
            keyframes: vec![
                make_key(0.0, [0.0, 2.0, 10.0], [0.0, 1.0, 0.0], 8.0, true, VideoTransition::Smooth),
                make_key(4.0, [10.0, 2.0, 10.0], [0.0, 1.0, 0.0], 16.0, false, VideoTransition::Hold),
                make_key(8.0, [20.0, 2.0, 10.0], [10.0, 1.0, 0.0], 20.0, false, VideoTransition::Smooth),
            ],
            quality_mode: Some(VideoQualityMode::Fast),
            samples_per_frame: Some(2),
        };
        let mid = interpolate_video_frame(&path, &base, 2.0);
        assert!((mid.camera.position.x - 5.0).abs() < 0.8);
        assert!((mid.hour.unwrap() - 12.0).abs() < 0.05);

        let held = interpolate_video_frame(&path, &base, 6.0);
        assert!((held.camera.position.x - 10.0).abs() < 1e-4);
        assert!((held.hour.unwrap() - 16.0).abs() < 1e-4);

        // Wrap meia-noite: 22 -> 02 passa pela meia-noite em 00h.
        assert!((interpolate_hour(22.0, 2.0, 0.5) - 0.0).abs() < 1e-6);
    }
}
