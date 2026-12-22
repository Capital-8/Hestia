//! Orquestração offline de vídeo por cenas (`render.video.request`, `G-video`).
//!
//! Renderiza uma sequência numerada `frame_00001.png … frame_NNNNN.png` dentro de
//! `<output.dir>/<basename>/` reaproveitando o mesmo [`FrameGraph`] (pipelines, BVH, cache de
//! nuvens e DDGI convergido), **travando a exposição (EV)** do primeiro quadro ao último para
//! evitar qualquer piscamento de brilho entre cenas. Quando `qualityMode == Final` e Intel OIDN
//! estiver disponível e ativo em `settings.quality.aiDenoise`, aplica a filtragem por quadro.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::{Camera as CoreCamera, Vec3 as CoreVec3};
use render_protocol::render::{VideoKeyframe, VideoPath, VideoTransition};
use render_protocol::VideoRequest;

use crate::atmosphere_link::CloudPreviewSnapshot;
use crate::frame_graph::{Frame, FrameError, FrameGraph, OidnRawBuffers};
use crate::job::output::OutputPolicy;
use crate::job::state::JobState;
use crate::job::still::{accumulate_capture_with_options, AccumulateOptions, CaptureTarget, StillRenderer, CAPTURE_PREVIEW_INTERVAL_MS};
use crate::job::video_pipeline::{run_video_with_mode, OidnCpuDenoiser, VideoExecutionMode};
use crate::job::{CancelToken, LiveFrame, LiveOutput, PauseToken, StillError, StillOutcome, StopToken};
use crate::preview::header::Geometry;

/// Amostras padrão por quadro no modo `Rápido` (`VideoQualityMode::Fast`).
// spec: G-video — prévia rápida usa 2 amostras por quadro sem refino lento.
pub const VIDEO_FAST_DEFAULT_SAMPLES: u32 = 2;
/// Amostras padrão por quadro no modo `Final` (`VideoQualityMode::Final`).
// spec: G-video — padrão de 16 amostras no modo final por quadro.
pub const VIDEO_FINAL_DEFAULT_SAMPLES: u32 = 16;

// spec: G-video — fração ao entrar na fase rendering do vídeo (alinhado ao still).
pub(crate) const VIDEO_RENDER_START_FRAC: f64 = 0.20;
// spec: G-video — teto da fração de rendering antes do empacotamento final.
pub(crate) const VIDEO_RENDER_END_FRAC: f64 = 0.96;

/// Estado interpolado de um quadro do vídeo.
#[derive(Debug, Clone, PartialEq)]
pub struct VideoSampleState {
    pub camera: CoreCamera,
    pub hour: Option<f64>,
    pub date: Option<String>,
    pub focus_distance_m: Option<f64>,
    pub aperture_f_stop: Option<f64>,
}

/// Atualiza o EV travado em direção ao alvo medido com limite de variação por quadro (evita piscar).
#[must_use]
pub fn slew_exposure_ev(prev: Option<f32>, target: Option<f32>, max_delta: f32) -> Option<f32> {
    match (prev, target) {
        (Some(p), Some(t)) if p.is_finite() && t.is_finite() => {
            let lim = max_delta.abs();
            Some(p + (t - p).clamp(-lim, lim))
        }
        (None, Some(t)) if t.is_finite() => Some(t),
        (p, _) => p,
    }
}

/// Avança o EV de vídeo com assimetria semelhante ao olho humano: ao clarear (amanhecer)
/// constringe mais rápido para acompanhar a queda da pré-exposição sem estourar; ao escurecer
/// dilata suavemente.
#[must_use]
pub(crate) fn advance_video_exposure_ev(prev_ev: f32, metered_ev: f32, fps: u32) -> f32 {
    if !prev_ev.is_finite() || !metered_ev.is_finite() {
        return prev_ev;
    }
    let fps_scale = 30.0 / (fps.max(1) as f32);
    let max_up = (0.40 * fps_scale).clamp(0.30, 3.0);
    let max_down = (0.25 * fps_scale).clamp(0.18, 2.5);
    let err = metered_ev - prev_ev;
    let step = if err >= 0.0 {
        (err * 0.35).min(max_up)
    } else {
        (err * 0.30).max(-max_down)
    };
    prev_ev + step
}

/// Impede que o cache de luz indireta fique congelado enquanto a pré-exposição varia no crepúsculo.
#[must_use]
pub(crate) fn should_reuse_ddgi_for_video_frame(
    reuse_ddgi_cache: bool,
    prev_pre_exp_stops: Option<f32>,
    cur_pre_exp_stops: f32,
) -> bool {
    let pre_exp_changed = prev_pre_exp_stops.is_some_and(|p| (cur_pre_exp_stops - p).abs() > 0.05);
    reuse_ddgi_cache && !pre_exp_changed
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

/// Curva de velocidade por trecho (`ease-in-out`, `ease-in`, `ease-out`, `linear`, `smooth`).
#[must_use]
pub fn apply_easing(easing: &str, smooth_start_stop: bool, u: f64) -> f64 {
    let t = u.clamp(0.0, 1.0);
    match easing {
        "linear" => t,
        "ease-in" => t * t * t,
        "ease-out" => {
            let inv = 1.0 - t;
            1.0 - inv * inv * inv
        }
        "ease-in-out" => smoothstep(t),
        _ if !smooth_start_stop => t,
        _ => smoothstep(t),
    }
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

fn interpolate_hour_track(keys: &[VideoKeyframe], idx: usize, time_s: f64, s: f64) -> Option<f64> {
    let k1 = &keys[idx];
    let transition = k1.transition.unwrap_or_default();
    if matches!(transition, VideoTransition::Cut | VideoTransition::Hold) && k1.animate_hour == Some(false) {
        return k1.hour;
    }
    if k1.animate_hour == Some(false) && transition == VideoTransition::Smooth {
        // Projeto legado que optou explicitamente por não animar hora mantém k1.hour,
        // exceto se nenhum keyframe vizinho declarar animate_hour = Some(false) com horas distintas?
        // Para manter compatibilidade estrita com contratos legados, respeitamos Some(false).
        return k1.hour;
    }
    let mut prev: Option<(f64, f64)> = None;
    for k in &keys[..=idx] {
        if let Some(h) = k.hour {
            prev = Some((k.timestamp_seconds, h));
        }
    }
    let mut next: Option<(f64, f64)> = None;
    for k in &keys[(idx + 1)..] {
        if let Some(h) = k.hour {
            next = Some((k.timestamp_seconds, h));
            break;
        }
    }
    match (prev, next) {
        (Some((t0, h0)), Some((t1, h1))) if t1 > t0 => {
            let u = if idx < keys.len() - 1 && (t0 - k1.timestamp_seconds).abs() < 1e-6 && (t1 - keys[idx + 1].timestamp_seconds).abs() < 1e-6 {
                s
            } else {
                smoothstep((time_s - t0) / (t1 - t0))
            };
            Some(interpolate_hour(h0, h1, u))
        }
        (Some((_, h0)), _) => Some(h0),
        (None, Some((_, h1))) => Some(h1),
        (None, None) => None,
    }
}

fn interpolate_date_and_hour_track(
    keys: &[VideoKeyframe],
    idx: usize,
    time_s: f64,
    s: f64,
) -> (Option<String>, Option<f64>) {
    let has_any_date = keys.iter().any(|k| k.date.is_some());
    if !has_any_date {
        return (None, interpolate_hour_track(keys, idx, time_s, s));
    }
    let k1 = &keys[idx];
    let transition = k1.transition.unwrap_or_default();
    if matches!(transition, VideoTransition::Cut | VideoTransition::Hold) && k1.animate_hour == Some(false) {
        return (k1.date.clone(), k1.hour);
    }
    if k1.animate_hour == Some(false) && transition == VideoTransition::Smooth {
        return (k1.date.clone(), k1.hour);
    }
    let mut prev: Option<(f64, i64, f64)> = None;
    let mut last_days: Option<i64> = None;
    let mut last_hour: f64 = 12.0;
    for k in &keys[..=idx] {
        if let Some(d) = k.date.as_deref().and_then(render_atmosphere::solar::civil_days_from_date) {
            last_days = Some(d);
        }
        if let Some(h) = k.hour {
            last_hour = h;
        }
        if (k.date.is_some() || k.hour.is_some()) && last_days.is_some() {
            prev = Some((k.timestamp_seconds, last_days.unwrap(), last_hour));
        }
    }
    let mut next: Option<(f64, i64, f64)> = None;
    let mut next_days = last_days;
    let mut next_hour = last_hour;
    for k in &keys[(idx + 1)..] {
        if let Some(d) = k.date.as_deref().and_then(render_atmosphere::solar::civil_days_from_date) {
            next_days = Some(d);
        }
        if let Some(h) = k.hour {
            next_hour = h;
        }
        if (k.date.is_some() || k.hour.is_some()) && next_days.is_some() {
            next = Some((k.timestamp_seconds, next_days.unwrap(), next_hour));
            break;
        }
    }
    let (day, hour) = match (prev, next) {
        (Some((t0, d0, h0)), Some((t1, d1, h1))) if t1 > t0 => {
            let u = if idx < keys.len() - 1
                && (t0 - k1.timestamp_seconds).abs() < 1e-6
                && (t1 - keys[idx + 1].timestamp_seconds).abs() < 1e-6
            {
                s
            } else {
                smoothstep((time_s - t0) / (t1 - t0))
            };
            if (h0 - h1).abs() < 1e-6 && d0 != d1 {
                let d = (d0 as f64 + (d1 - d0) as f64 * u).round() as i64;
                (d, h0.clamp(0.0, 24.0 - 1e-9))
            } else {
                let th0 = d0 as f64 * 24.0 + h0;
                let th1 = d1 as f64 * 24.0 + h1;
                let th = th0 + (th1 - th0) * u;
                let d = (th / 24.0).floor() as i64;
                let h = (th - (d as f64) * 24.0).clamp(0.0, 24.0 - 1e-9);
                (d, h)
            }
        }
        (Some((_, d0, h0)), _) => (d0, h0.clamp(0.0, 24.0 - 1e-9)),
        (None, Some((_, d1, h1))) => (d1, h1.clamp(0.0, 24.0 - 1e-9)),
        (None, None) => return (None, None),
    };
    (Some(render_atmosphere::solar::date_from_civil_days(day)), Some(hour))
}

fn interpolate_optional_scalar(keys: &[VideoKeyframe], time_s: f64, pick: fn(&VideoKeyframe) -> Option<f64>) -> Option<f64> {
    let mut prev: Option<(f64, f64)> = None;
    let mut next: Option<(f64, f64)> = None;
    for k in keys {
        let Some(val) = pick(k) else { continue };
        if k.timestamp_seconds <= time_s {
            prev = Some((k.timestamp_seconds, val));
        } else if next.is_none() {
            next = Some((k.timestamp_seconds, val));
            break;
        }
    }
    match (prev, next) {
        (Some((t0, v0)), Some((t1, v1))) if t1 > t0 => {
            let u = smoothstep((time_s - t0) / (t1 - t0));
            Some(v0 + (v1 - v0) * u)
        }
        (Some((_, v0)), _) => Some(v0),
        (None, Some((_, v1))) => Some(v1),
        (None, None) => None,
    }
}

/// Avalia câmera, hora e foco/abertura interpolados no instante `time_s` a partir dos pontos-chave do pedido.
#[must_use]
pub fn interpolate_video_frame(path: &VideoPath, base_camera: &CoreCamera, time_s: f64) -> VideoSampleState {
    let keys = &path.keyframes;
    if keys.is_empty() {
        return VideoSampleState {
            camera: *base_camera,
            hour: None,
            date: None,
            focus_distance_m: None,
            aperture_f_stop: None,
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
        return VideoSampleState {
            camera: cam,
            hour: k.hour,
            date: k.date.clone(),
            focus_distance_m: k.focus_distance_m,
            aperture_f_stop: k.aperture_f_stop,
        };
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
        return VideoSampleState {
            camera: cam,
            hour: k.hour,
            date: k.date.clone(),
            focus_distance_m: k.focus_distance_m,
            aperture_f_stop: k.aperture_f_stop,
        };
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
        let (date, hour) = interpolate_date_and_hour_track(keys, idx, t, u);
        return VideoSampleState {
            camera: cam,
            hour,
            date,
            focus_distance_m: interpolate_optional_scalar(keys, t, |k| k.focus_distance_m),
            aperture_f_stop: interpolate_optional_scalar(keys, t, |k| k.aperture_f_stop),
        };
    }

    let s = apply_easing(&k1.easing, k1.smooth_start_stop, u);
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
    let (date, hour) = interpolate_date_and_hour_track(keys, idx, t, s);
    let focus_distance_m = interpolate_optional_scalar(keys, t, |k| k.focus_distance_m);
    let aperture_f_stop = interpolate_optional_scalar(keys, t, |k| k.aperture_f_stop);
    VideoSampleState {
        camera: cam,
        hour,
        date,
        focus_distance_m,
        aperture_f_stop,
    }
}

/// Especificação de um quadro do vídeo offline (`VideoFrameRenderer`).
pub struct VideoFrameRequest<'a> {
    pub width: u32,
    pub height: u32,
    pub frame_index: u32,
    pub samples_per_frame: u32,
    pub fast_plan: bool,
    pub time_s: f64,
    pub fps: u32,
    pub scene: &'a SceneSnapshot,
    pub camera: &'a CoreCamera,
    pub settings: &'a CoreSettings,
}

/// Detecta rapidamente se a cena possui vegetação instanciada, trepadeiras ou gramado 3D ativo.
/// Usado para garantir custo zero em cenas sem vegetação durante o vídeo.
#[must_use]
pub fn scene_has_vegetation_or_grass(scene: &SceneSnapshot) -> bool {
    if scene
        .entities
        .iter()
        .any(|e| e.visible && render_core::is_vegetation_entity_kind(&e.kind))
    {
        return true;
    }
    scene
        .materials
        .iter()
        .any(|m| render_core::grass_params_from_override(scene.overrides.get(&m.id)).is_some())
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

    /// Indica se o renderer suporta leitura HDR para executar OIDN em thread de CPU separada.
    fn supports_async_oidn(&self, _fast_plan: bool, _settings: &CoreSettings) -> bool {
        false
    }

    /// Renderiza o quadro na GPU e lê os buffers brutos HDR/GBuffer sem rodar OIDN sincronamente.
    fn render_video_frame_for_oidn(
        &mut self,
        req: VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &LiveOutput,
        cancel: &CancelToken,
    ) -> Result<(Frame, Option<OidnRawBuffers>), StillError> {
        let frame = self.render_video_frame(req, locked_ev, live, cancel)?;
        Ok((frame, None))
    }

    /// Reenvia HDR filtrado pelo OIDN para a GPU e produz o LDR final com o mesmo tonemap.
    fn tonemap_oidn_frame(
        &mut self,
        _packed_hdr: &[u8],
        _settings: &CoreSettings,
        _locked_ev: Option<f32>,
        _awb_bytes: Option<&[u8; 16]>,
    ) -> Result<Vec<u8>, StillError> {
        Err(StillError::Internal("renderer não suporta tonemap OIDN assíncrono".to_owned()))
    }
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
    prev_signature: Option<crate::video_reuse::VideoFrameSignature>,
    prev_pre_exp_stops: Option<f32>,
    prev_sun_dir: Option<[f32; 3]>,
    last_cloud_prep_sun: Option<[f32; 3]>,
    last_cloud_prep_s: Option<f64>,
    video_cloud_clock_s: Option<f64>,
    veg_lod_dist_scale_override: Option<f32>,
    lock_fixed_exposure: bool,
}

fn sun_dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).clamp(-1.0, 1.0)
}

impl GpuVideoRenderer {
    #[must_use]
    pub fn new(cloud_snapshot: Option<CloudPreviewSnapshot>, exposure_ev: Option<f32>, graph: Option<FrameGraph>) -> Self {
        Self {
            cloud_snapshot,
            exposure_ev,
            graph,
            last_live: None,
            prev_signature: None,
            prev_pre_exp_stops: None,
            prev_sun_dir: None,
            last_cloud_prep_sun: None,
            last_cloud_prep_s: None,
            video_cloud_clock_s: None,
            veg_lod_dist_scale_override: None,
            lock_fixed_exposure: false,
        }
    }

    pub fn set_veg_lod_dist_scale_override(&mut self, scale: Option<f32>) {
        self.veg_lod_dist_scale_override = scale;
    }

    pub fn set_lock_fixed_exposure(&mut self, locked: bool) {
        self.lock_fixed_exposure = locked;
    }

    pub fn take_graph(&mut self) -> Option<FrameGraph> {
        self.graph.take()
    }

    fn render_gpu_only(
        &mut self,
        req: VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &LiveOutput,
        cancel: &CancelToken,
        read_oidn_buffers: bool,
    ) -> Result<(Frame, Option<OidnRawBuffers>), StillError> {
        let VideoFrameRequest {
            width,
            height,
            frame_index,
            samples_per_frame,
            fast_plan,
            time_s,
            fps,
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

        let has_veg_or_grass = scene_has_vegetation_or_grass(scene);
        let wind_cfg = render_core::wind_params_from_scene(scene);
        let has_moving_veg = has_veg_or_grass && wind_cfg.enabled && wind_cfg.intensity > 1e-4;
        let sun = render_atmosphere::astronomy::CelestialState::from_settings(settings).sun.dir_world;
        let cur_sig = crate::video_reuse::VideoFrameSignature::from_camera(
            width,
            height,
            scene.scene_hash.clone(),
            camera,
            sun,
            fast_plan,
        )
        .with_moving_vegetation(has_moving_veg);
        let reuse = crate::video_reuse::decide_video_frame_reuse(if is_first { None } else { self.prev_signature.as_ref() }, &cur_sig);
        self.prev_signature = Some(cur_sig);
        let raw_cloud_s = crate::atmosphere_link::project_seconds_f64(settings);
        let cloud_clock_s = match (is_first, self.video_cloud_clock_s) {
            (true, _) | (_, None) => raw_cloud_s,
            (false, Some(prev_s)) => {
                let delta = raw_cloud_s - prev_s;
                if delta.abs() > 240.0 {
                    prev_s + delta.clamp(-45.0, 45.0)
                } else {
                    raw_cloud_s
                }
            }
        };
        let dynamic_sun = !is_first && self.prev_sun_dir.is_some_and(|p| sun_dot(p, sun) < 0.999_999);
        let cur_pre_exp = FrameGraph::pre_exp_stops_for_settings(scene, settings);
        // Não somar/subtrair `cur_pre_exp - prev_pre` em `locked_ev`: a pré-exposição noturna já compensa
        // a queda/subida física do céu, então o `EV` de buffer válido permanece suave o dia todo.
        let auto_exposure = settings.atmosphere.exposure.effective_mode().is_auto();
        graph.set_measure_exposure_with_frozen(dynamic_sun && auto_exposure && !self.lock_fixed_exposure);
        graph.set_veg_lod_dist_scale_override(self.veg_lod_dist_scale_override);

        let begun = graph.begin_video_frame(
            scene,
            camera,
            settings,
            crate::frame_graph::VideoFrameOpts {
                fast_plan,
                warm_resources: is_first,
                locked_ev: *locked_ev,
                reuse_clouds: !is_first,
                reuse_ddgi_cache: should_reuse_ddgi_for_video_frame(
                    reuse.reuse_ddgi_cache,
                    self.prev_pre_exp_stops,
                    cur_pre_exp,
                ),
                dynamic_sun,
                wind_time_sec: has_veg_or_grass.then_some(time_s as f32),
                wind_frame_dt_sec: 1.0 / (fps.max(1) as f32),
                samples_per_frame,
                cloud_time_override_s: Some(cloud_clock_s),
            },
            &|| cancel.is_cancelled(),
        );
        if is_first && begun.is_ok() {
            self.last_cloud_prep_sun = Some(sun);
            self.last_cloud_prep_s = Some(cloud_clock_s);
        }
        self.video_cloud_clock_s = Some(cloud_clock_s);
        self.prev_sun_dir = Some(sun);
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
            unbiased_rounding: true,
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
        } else if dynamic_sun && auto_exposure && !self.lock_fixed_exposure {
            if let (Some(prev), Some(m)) = (*locked_ev, graph.last_metered_exposure_ev()) {
                *locked_ev = Some(advance_video_exposure_ev(prev, m, fps));
            }
        }
        self.prev_pre_exp_stops = Some(cur_pre_exp);
        graph.set_measure_exposure_with_frozen(false);
        let mut frame = match frame_res {
            Ok(f) => f,
            Err(err) => {
                self.graph = Some(graph);
                return Err(err);
            }
        };

        let mut raw_buffers = None;
        if !fast_plan && settings.quality.ai_denoise_enabled() && render_post::oidn::is_oidn_available() {
            if read_oidn_buffers {
                let _ = graph.resolve_still_hdr_accum();
                let include_awb = settings.effective_photo().auto_white_balance;
                raw_buffers = graph.read_oidn_raw_buffers(include_awb).ok();
            } else if let Ok(Some(denoised)) = graph.finalize_still_with_ai_denoise(settings, *locked_ev) {
                frame.pixels = denoised;
            }
        }
        graph.clear_still_hdr_accum();
        self.graph = Some(graph);
        Ok((frame, raw_buffers))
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
        let (frame, _) = self.render_gpu_only(req, locked_ev, live, cancel, false)?;
        Ok(frame)
    }

    fn supports_async_oidn(&self, fast_plan: bool, settings: &CoreSettings) -> bool {
        !fast_plan && settings.quality.ai_denoise_enabled()
    }

    fn render_video_frame_for_oidn(
        &mut self,
        req: VideoFrameRequest<'_>,
        locked_ev: &mut Option<f32>,
        live: &LiveOutput,
        cancel: &CancelToken,
    ) -> Result<(Frame, Option<OidnRawBuffers>), StillError> {
        self.render_gpu_only(req, locked_ev, live, cancel, true)
    }

    fn tonemap_oidn_frame(
        &mut self,
        packed_hdr: &[u8],
        settings: &CoreSettings,
        locked_ev: Option<f32>,
        awb_bytes: Option<&[u8; 16]>,
    ) -> Result<Vec<u8>, StillError> {
        let graph = self
            .graph
            .as_mut()
            .ok_or_else(|| StillError::Internal("grafo de vídeo ausente no tonemap OIDN".to_owned()))?;
        graph
            .tonemap_denoised_hdr_to_ldr(packed_hdr, settings, locked_ev, awb_bytes)
            .map_err(|e| StillError::from_gpu(e.to_string()))
    }
}

/// Validação síncrona antes de criar a thread do job de vídeo.
pub fn preflight_video(request: &VideoRequest, policy: &OutputPolicy) -> Result<PathBuf, StillError> {
    policy.resolve_video_dir(request.output.dir.as_deref(), &request.output.basename)
}

/// Executa o job de vídeo offline em linha de montagem (GPU quadro N / CPU OIDN N-1 / PNG N-2).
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
    run_video_with_mode(
        request,
        scene,
        policy,
        renderer,
        &OidnCpuDenoiser,
        VideoExecutionMode::Pipeline,
        cancel,
        pause,
        live,
        progress,
    )
}

#[cfg(test)]
mod tests {
    use super::super::output::video_frame_filename;
    use super::*;
    use render_protocol::render::{Vec3, VideoKeyframe, VideoQualityMode, VideoTransition};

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
            date: None,
            easing: "smooth".to_owned(),
            smooth_start_stop: true,
            transition: Some(transition),
            animate_hour: Some(animate_hour),
            focus_distance_m: None,
            aperture_f_stop: None,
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

    #[test]
    fn easing_curvas_linear_ease_in_out() {
        assert!((apply_easing("linear", true, 0.25) - 0.25).abs() < 1e-9);
        assert!((apply_easing("ease-in", true, 0.5) - 0.125).abs() < 1e-9);
        assert!((apply_easing("ease-out", true, 0.5) - 0.875).abs() < 1e-9);
        assert!((apply_easing("ease-in-out", true, 0.5) - 0.5).abs() < 1e-9);
        assert!(apply_easing("ease-in-out", true, 0.25) < 0.25);
        assert!(apply_easing("ease-in-out", true, 0.75) > 0.75);
    }

    #[test]
    fn trilha_hora_suave_sem_salto_em_tres_pontos() {
        let base = CoreCamera::default();
        let path = VideoPath {
            fps: 30,
            duration_seconds: 6.0,
            bitrate: "maximum".to_owned(),
            format: "mp4".to_owned(),
            codec: "auto".to_owned(),
            keyframes: vec![
                make_key(0.0, [0.0, 2.0, 10.0], [0.0, 1.0, 0.0], 8.0, true, VideoTransition::Smooth),
                make_key(3.0, [5.0, 2.0, 10.0], [0.0, 1.0, 0.0], 13.0, true, VideoTransition::Smooth),
                make_key(6.0, [10.0, 2.0, 10.0], [0.0, 1.0, 0.0], 18.0, true, VideoTransition::Smooth),
            ],
            quality_mode: Some(VideoQualityMode::Fast),
            samples_per_frame: Some(2),
        };
        let mut prev_h = interpolate_video_frame(&path, &base, 0.0).hour.unwrap();
        for i in 1..=90 {
            let t = f64::from(i) * 6.0 / 90.0;
            let cur_h = interpolate_video_frame(&path, &base, t).hour.unwrap();
            assert!((cur_h - prev_h).abs() < 0.2, "salto brusco em t={t}: {prev_h} -> {cur_h}");
            prev_h = cur_h;
        }
    }

    #[test]
    fn trilha_foco_dof_interpola_suavemente() {
        let base = CoreCamera::default();
        let mut k0 = make_key(0.0, [0.0, 2.0, 10.0], [0.0, 1.0, 0.0], 12.0, true, VideoTransition::Smooth);
        k0.focus_distance_m = Some(3.0);
        k0.aperture_f_stop = Some(2.8);
        let mut k1 = make_key(4.0, [4.0, 2.0, 10.0], [0.0, 1.0, 0.0], 12.0, true, VideoTransition::Smooth);
        k1.focus_distance_m = Some(11.0);
        k1.aperture_f_stop = Some(8.0);
        let path = VideoPath {
            fps: 30,
            duration_seconds: 4.0,
            bitrate: "mp4".to_owned(),
            format: "mp4".to_owned(),
            codec: "auto".to_owned(),
            keyframes: vec![k0, k1],
            quality_mode: Some(VideoQualityMode::Final),
            samples_per_frame: Some(4),
        };
        let mid = interpolate_video_frame(&path, &base, 2.0);
        assert!((mid.focus_distance_m.unwrap() - 7.0).abs() < 1e-6);
        assert!((mid.aperture_f_stop.unwrap() - 5.4).abs() < 1e-6);
    }

    #[test]
    fn trilha_data_e_hora_cruza_meia_noite_e_doze_meses_sem_salto() {
        let base = CoreCamera::default();
        let mut k0 = make_key(0.0, [0.0, 2.0, 10.0], [0.0, 1.0, 0.0], 22.0, true, VideoTransition::Smooth);
        k0.date = Some("2026-03-21".to_owned());
        k0.easing = "linear".to_owned();
        let mut k1 = make_key(4.0, [4.0, 2.0, 10.0], [0.0, 1.0, 0.0], 2.0, true, VideoTransition::Smooth);
        k1.date = Some("2026-03-22".to_owned());
        k1.easing = "linear".to_owned();
        let path_night = VideoPath {
            fps: 30,
            duration_seconds: 4.0,
            bitrate: "mp4".to_owned(),
            format: "mp4".to_owned(),
            codec: "auto".to_owned(),
            keyframes: vec![k0, k1],
            quality_mode: Some(VideoQualityMode::Final),
            samples_per_frame: Some(2),
        };
        let mid = interpolate_video_frame(&path_night, &base, 2.0);
        assert_eq!(mid.date.as_deref(), Some("2026-03-22"));
        assert!((mid.hour.unwrap() - 0.0).abs() < 1e-6);

        let mut m0 = make_key(0.0, [0.0, 2.0, 10.0], [0.0, 1.0, 0.0], 10.0, true, VideoTransition::Smooth);
        m0.date = Some("2026-01-15".to_owned());
        m0.easing = "linear".to_owned();
        let mut m1 = make_key(12.0, [4.0, 2.0, 10.0], [0.0, 1.0, 0.0], 10.0, true, VideoTransition::Smooth);
        m1.date = Some("2026-12-15".to_owned());
        m1.easing = "linear".to_owned();
        let path_year = VideoPath {
            fps: 30,
            duration_seconds: 12.0,
            bitrate: "mp4".to_owned(),
            format: "mp4".to_owned(),
            codec: "auto".to_owned(),
            keyframes: vec![m0, m1],
            quality_mode: Some(VideoQualityMode::Final),
            samples_per_frame: Some(2),
        };
        let mid_y = interpolate_video_frame(&path_year, &base, 6.0);
        assert!((mid_y.hour.unwrap() - 10.0).abs() < 1e-6);
        assert_eq!(mid_y.date.as_deref(), Some("2026-07-01"));

        let mut prev_date = "2026-01-15".to_owned();
        for i in 1..=10 {
            let t = f64::from(i) * 12.0 / 11.0;
            let sample = interpolate_video_frame(&path_year, &base, t);
            let h = sample.hour.unwrap();
            let d = sample.date.unwrap();
            assert!((h - 10.0).abs() < 1e-6, "hora variou em t={t}: {h}");
            assert!(d >= prev_date, "data regrediu em t={t}: {prev_date} -> {d}");
            prev_date = d;
        }
    }

    #[test]
    fn slew_exposicao_limita_variacao_por_quadro() {
        assert_eq!(slew_exposure_ev(None, Some(1.5), 0.22), Some(1.5));
        assert!((slew_exposure_ev(Some(0.0), Some(2.0), 0.22).unwrap() - 0.22).abs() < 1e-6);
        assert!((slew_exposure_ev(Some(1.0), Some(-3.0), 0.22).unwrap() - 0.78).abs() < 1e-6);
        assert!((slew_exposure_ev(Some(1.0), Some(1.05), 0.22).unwrap() - 1.05).abs() < 1e-6);
    }

    #[test]
    fn slew_exposicao_amanhecer_nao_afunda_ev_com_pre_exposicao() {
        let mut pre_prev = 9.85_f32;
        let mut locked_ev = -2.50_f32;
        let mut min_ev = locked_ev;
        let mut max_err = 0.0_f32;
        for step in 1..=60 {
            let t = (step as f32 / 35.0).clamp(0.0, 1.0);
            let pre_cur = 9.85 * (1.0 - t);
            let phys_ev = -11.0 + 10.7 * t;
            let metered = phys_ev + pre_cur;
            locked_ev += pre_cur - pre_prev;
            locked_ev = advance_video_exposure_ev(locked_ev, metered, 30);
            pre_prev = pre_cur;
            min_ev = min_ev.min(locked_ev);
            max_err = max_err.max((locked_ev - metered).abs());
        }
        assert!(min_ev >= -3.5, "EV afundou demais no amanhecer: {min_ev}");
        assert!((locked_ev - (-0.3)).abs() <= 0.4, "EV não convergiu para -0.3: {locked_ev}");
        assert!(max_err <= 2.0, "erro transitório alto no amanhecer: {max_err}");
    }

    #[test]
    fn ddgi_invalida_quando_pre_exposicao_muda_no_crepusculo() {
        assert!(should_reuse_ddgi_for_video_frame(true, Some(0.0), 0.0));
        assert!(!should_reuse_ddgi_for_video_frame(true, Some(1.0), 1.25));
        assert!(!should_reuse_ddgi_for_video_frame(false, Some(0.0), 0.0));
    }
}
