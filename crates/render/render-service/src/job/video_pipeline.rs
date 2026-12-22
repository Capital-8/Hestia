//! Linha de montagem paralela para renderização offline de vídeo (`G-profissional`).
//!
//! Enquanto a GPU renderiza o quadro `N`:
//! - a thread de CPU OIDN filtra os buffers HDR+GBuffer do quadro `N - 1` usando todos os núcleos;
//! - a GPU aplica o passe leve de tonemap no HDR limpo e despacha os pixels LDR prontos;
//! - a thread de saída codifica PNG (`encode_png_srgb_with_alpha`) e grava `frame_NNNNN.png` em disco
//!   (ou encaminha ao codificador), preservando a ordem exata `0..total`.
//!
//! As filas são limitadas por [`VIDEO_PIPELINE_QUEUE_CAPACITY`] para manter o consumo de memória
//! previsível em máquinas com 7,7 GB de RAM.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError, SyncSender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use render_core::hash::blake3_tagged;
use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::Camera as CoreCamera;
use render_protocol::render::{JobDoneMsg, OutputFile, Stats, VideoQualityMode};
use render_protocol::{Envelope, JobErrorCode, JobErrorMsg, JobKind, Phase, VideoRequest};

use crate::frame_graph::{Frame, FrameGraph, OidnRawBuffers};
use crate::job::checkpoint::JobCheckpoint;
use crate::job::output::{remove_part, video_frame_filename, write_video_frame_atomic, OutputPolicy, OutputTarget};
use crate::job::state::{JobPhase, JobState};
use crate::job::still::{check_deadline, enter, map_backend, map_preset, to_core_camera, to_core_settings};
use crate::job::video::{
    frame_count, interpolate_video_frame, preflight_video, VideoFrameRenderer, VideoFrameRequest, VIDEO_FAST_DEFAULT_SAMPLES, VIDEO_FINAL_DEFAULT_SAMPLES,
    VIDEO_RENDER_END_FRAC, VIDEO_RENDER_START_FRAC,
};
use crate::job::{CancelToken, LiveOutput, PauseToken, StillError, StillOutcome};
use crate::perfil_etapas::{PerfilVideo, QuadroVideoPerfil};

/// Capacidade máxima de quadros em voo por fila entre estágios da linha de montagem.
// spec: G-profissional — filas limitadas a 2 quadros/estágio para conter memória em hosts de 7,7 GB.
pub const VIDEO_PIPELINE_QUEUE_CAPACITY: usize = 2;
/// Número de threads paralelas para codificação PNG + gravação em disco de quadros prontos.
pub const VIDEO_ENCODE_WORKERS: usize = 2;

const CANCEL_POLL_INTERVAL_MS: u64 = 15;

/// Estratégia de execução do loop de quadros de vídeo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum VideoExecutionMode {
    /// Linha de montagem GPU (N) → OIDN CPU (N-1) → PNG/gravação (N-2).
    #[default]
    Pipeline,
    /// Modo sequencial clássico (usado como referência de equivalência bit a bit).
    Sequential,
}

/// Abstração do filtro OIDN para permitir testes determinísticos em CPU sem biblioteca dinâmica.
pub trait VideoFrameDenoiser: Send + Sync {
    fn is_enabled(&self) -> bool;
    fn denoise_raw(&self, raw: &OidnRawBuffers) -> Option<Vec<u8>>;
    /// Habilita acumulação temporal HDR após o filtro espacial (desligada nos mocks de teste).
    fn temporal_enabled(&self) -> bool {
        false
    }
}

/// Denoiser padrão em produção: Intel OIDN carregado dinamicamente em tempo de execução.
#[derive(Debug, Clone, Copy, Default)]
pub struct OidnCpuDenoiser;

impl VideoFrameDenoiser for OidnCpuDenoiser {
    fn is_enabled(&self) -> bool {
        render_post::oidn::is_oidn_available()
    }

    fn denoise_raw(&self, raw: &OidnRawBuffers) -> Option<Vec<u8>> {
        FrameGraph::run_oidn_on_raw_buffers(raw)
    }

    fn temporal_enabled(&self) -> bool {
        true
    }
}

struct OidnJob {
    frame_index: u32,
    raw: OidnRawBuffers,
    fallback_frame: Frame,
    settings: CoreSettings,
    locked_ev: Option<f32>,
    is_scene_cut: bool,
    has_moving_vegetation: bool,
}

struct OidnResult {
    frame_index: u32,
    packed_hdr: Option<Vec<u8>>,
    awb_bytes: Option<[u8; 16]>,
    fallback_frame: Frame,
    settings: CoreSettings,
    locked_ev: Option<f32>,
    denoise_ms: f64,
}

struct EncodeJob {
    frame_index: u32,
    width: u32,
    height: u32,
    pixels: Vec<u8>,
}

struct EncodeReport {
    frame_index: u32,
    bytes: u64,
    png_hash: String,
    active_part: Option<PathBuf>,
    encode_ms: f64,
    write_ms: f64,
}

struct PipelineSummary {
    total_bytes: u64,
    first_hash: Option<String>,
    last_frame: Option<Frame>,
    locked_ev: Option<f32>,
    perfil: PerfilVideo,
}

fn ms_desde(inicio: Instant) -> f64 {
    inicio.elapsed().as_secs_f64() * 1000.0
}

fn registrar_cpu_esperando_gpu(perfil: &mut PerfilVideo, quadros: &mut [QuadroVideoPerfil], indice: u32, ms: f64) {
    perfil.registrar_etapa("cpu_esperando_gpu", ms);
    if let Some(quadro) = quadros.get_mut(indice as usize) {
        quadro.cpu_esperando_gpu_ms += ms;
    }
}

fn registrar_ociosa_gpu(perfil: &mut PerfilVideo, quadros: &mut [QuadroVideoPerfil], indice: u32, ms: f64) {
    if ms <= 0.0 {
        return;
    }
    perfil.registrar_etapa("gpu_ociosa_esperando_cpu", ms);
    if let Some(quadro) = quadros.get_mut(indice as usize) {
        quadro.gpu_ociosa_esperando_cpu_ms += ms;
    }
}

fn prepare_frame_settings(
    base_settings: &CoreSettings,
    hour: Option<f64>,
    date: Option<&str>,
    focus_distance_m: Option<f64>,
    aperture_f_stop: Option<f64>,
) -> CoreSettings {
    let mut frame_settings = base_settings.clone();
    if let Some(d) = date {
        frame_settings.atmosphere.date = d.to_owned();
    }
    if let Some(h) = hour {
        frame_settings.atmosphere.time_of_day = h;
    }
    if focus_distance_m.is_some() || aperture_f_stop.is_some() {
        let lens = frame_settings.lens.get_or_insert_with(Default::default);
        lens.dof_enabled = true;
        if let Some(dist) = focus_distance_m {
            lens.focus_distance = dist;
        }
        if let Some(ap) = aperture_f_stop {
            lens.aperture = ap;
        }
    }
    frame_settings
}

fn emit_frame_progress(state: &mut JobState, started: Instant, done_frames: u32, total: u32, progress: &mut dyn FnMut(&JobState)) {
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let eta_ms = if done_frames == 0 {
        None
    } else {
        Some((elapsed_ms * f64::from(total.saturating_sub(done_frames)) / f64::from(done_frames)).round() as u64)
    };
    state.set_video_frame(done_frames, total, eta_ms);
    let frac = VIDEO_RENDER_START_FRAC + (VIDEO_RENDER_END_FRAC - VIDEO_RENDER_START_FRAC) * (f64::from(done_frames) / f64::from(total.max(1)));
    let _ = state.set_fraction(frac.min(VIDEO_RENDER_END_FRAC));
    progress(state);
}

fn encode_and_write_frame(
    frames_dir: &Path,
    frame_index: u32,
    width: u32,
    height: u32,
    pixels: &[u8],
    cancel: &CancelToken,
    active_part: &mut Option<PathBuf>,
) -> Result<(u64, String, f64, f64), StillError> {
    if cancel.is_cancelled() {
        return Err(StillError::Cancelled);
    }
    let encode_t0 = Instant::now();
    let png = render_post::encode_png_srgb_with_alpha(width, height, pixels, false).map_err(|error| StillError::Png(error.to_string()))?;
    let encode_ms = ms_desde(encode_t0);
    let filename = video_frame_filename(frame_index + 1);
    let path = frames_dir.join(&filename);
    let part = frames_dir.join(format!("{filename}.part"));
    *active_part = Some(part.clone());
    let target = OutputTarget {
        dir: frames_dir.to_path_buf(),
        path,
        part,
    };
    let write_t0 = Instant::now();
    let bytes = write_video_frame_atomic(&target, &png, cancel)?;
    let write_ms = ms_desde(write_t0);
    *active_part = None;
    Ok((bytes, blake3_tagged(&png), encode_ms, write_ms))
}

#[allow(clippy::too_many_arguments)]
fn run_sequential_loop(
    request: &VideoRequest,
    scene: &SceneSnapshot,
    frames_dir: &Path,
    base_camera: &CoreCamera,
    base_settings: &CoreSettings,
    total: u32,
    samples_per_frame: u32,
    fast_plan: bool,
    started: Instant,
    deadline: Duration,
    renderer: &mut dyn VideoFrameRenderer,
    denoiser: &dyn VideoFrameDenoiser,
    cancel: &CancelToken,
    pause: &PauseToken,
    live: &LiveOutput,
    state: &mut JobState,
    progress: &mut dyn FnMut(&JobState),
    active_part: &mut Option<PathBuf>,
    checkpoint: &JobCheckpoint,
    concluidos: &std::collections::BTreeSet<u32>,
) -> Result<PipelineSummary, StillError> {
    let mut locked_ev: Option<f32> = None;
    let mut total_bytes = 0_u64;
    let mut first_hash: Option<String> = None;
    let mut last_frame: Option<Frame> = None;
    let mut perfil = PerfilVideo::novo();
    let use_split_oidn = !fast_plan && denoiser.is_enabled() && renderer.supports_async_oidn(fast_plan, base_settings);
    let adaptive_spp_on = !matches!(std::env::var("HESTIA_VIDEO_ADAPTIVE_SPP").as_deref(), Ok("0" | "false" | "off" | "no"));
    let mut temporal_acc = denoiser
        .temporal_enabled()
        .then(|| crate::video_temporal::VideoTemporalAccumulator::new(crate::video_temporal::VideoTemporalParams::default()));
    let mut prev_sig: Option<crate::video_reuse::VideoFrameSignature> = None;
    let mut smooth_warmup_done = 0_u32;
    let scene_has_veg = crate::job::video::scene_has_vegetation_or_grass(scene);
    let wind_cfg = render_core::wind_params_from_scene(scene);
    let has_moving_vegetation = scene_has_veg && wind_cfg.enabled && wind_cfg.intensity > 1e-4;

    for frame_idx in 0..total {
        if !pause.wait_while_paused(cancel) {
            return Err(StillError::Cancelled);
        }
        check_deadline(started, deadline)?;
        if concluidos.contains(&frame_idx) {
            // Retomada: o quadro já está no arquivo final (o `.part` nunca entra no checkpoint).
            let filename = video_frame_filename(frame_idx + 1);
            if let Ok(bytes) = std::fs::read(frames_dir.join(&filename)) {
                total_bytes = total_bytes.saturating_add(bytes.len() as u64);
                if frame_idx == 0 {
                    first_hash = Some(blake3_tagged(&bytes));
                }
            }
            emit_frame_progress(state, started, frame_idx + 1, total, progress);
            continue;
        }

        let time_s = if total <= 1 {
            0.0
        } else {
            (f64::from(frame_idx) / f64::from(request.path.fps)).min(request.path.duration_seconds)
        };
        let sample_state = interpolate_video_frame(&request.path, base_camera, time_s);
        let frame_settings = prepare_frame_settings(
            base_settings,
            sample_state.hour,
            sample_state.date.as_deref(),
            sample_state.focus_distance_m,
            sample_state.aperture_f_stop,
        );
        let sun = render_atmosphere::astronomy::CelestialState::from_settings(&frame_settings).sun.dir_world;
        let cur_sig = crate::video_reuse::VideoFrameSignature::from_camera(
            request.output.width,
            request.output.height,
            scene.scene_hash.clone(),
            &sample_state.camera,
            sun,
            fast_plan,
        )
        .with_moving_vegetation(has_moving_vegetation);
        let reuse = crate::video_reuse::decide_video_frame_reuse(prev_sig.as_ref(), &cur_sig);
        let is_scene_cut = reuse.is_scene_cut;
        let frame_samples = crate::video_reuse::adaptive_video_frame_samples(
            samples_per_frame,
            reuse,
            adaptive_spp_on && (denoiser.temporal_enabled() || fast_plan),
            smooth_warmup_done,
        );
        smooth_warmup_done = if is_scene_cut { 1 } else { smooth_warmup_done.saturating_add(1) };
        prev_sig = Some(cur_sig);

        let trace_t0 = Instant::now();
        let trace_ms;
        let mut denoise_ms = 0.0;
        let mut denoise_ran = false;
        let mut tonemap_ms = 0.0;
        let mut frame = if use_split_oidn {
            let (mut rendered, raw_opt) = renderer.render_video_frame_for_oidn(
                VideoFrameRequest {
                    width: request.output.width,
                    height: request.output.height,
                    frame_index: frame_idx,
                    samples_per_frame: frame_samples,
                    fast_plan,
                    time_s,
                    fps: request.path.fps,
                    scene,
                    camera: &sample_state.camera,
                    settings: &frame_settings,
                },
                &mut locked_ev,
                live,
                cancel,
            )?;
            trace_ms = ms_desde(trace_t0);
            if let Some(raw) = raw_opt {
                let denoise_t0 = Instant::now();
                let mut packed_opt = denoiser.denoise_raw(&raw);
                if let (Some(acc), Some(packed)) = (temporal_acc.as_mut(), packed_opt.as_mut()) {
                    acc.accumulate_packed_rgba16f_with_motion(
                        raw.width,
                        raw.height,
                        packed,
                        &raw.albedo_bytes,
                        &raw.normal_bytes,
                        is_scene_cut,
                        has_moving_vegetation,
                        None,
                    );
                }
                denoise_ms = ms_desde(denoise_t0);
                denoise_ran = true;
                if let Some(packed) = packed_opt {
                    let tm_t0 = Instant::now();
                    rendered.pixels = renderer.tonemap_oidn_frame(&packed, &frame_settings, locked_ev, raw.awb_bytes.as_ref())?;
                    tonemap_ms = ms_desde(tm_t0);
                }
            }
            rendered
        } else {
            let rendered = renderer.render_video_frame(
                VideoFrameRequest {
                    width: request.output.width,
                    height: request.output.height,
                    frame_index: frame_idx,
                    samples_per_frame: frame_samples,
                    fast_plan,
                    time_s,
                    fps: request.path.fps,
                    scene,
                    camera: &sample_state.camera,
                    settings: &frame_settings,
                },
                &mut locked_ev,
                live,
                cancel,
            )?;
            trace_ms = ms_desde(trace_t0);
            rendered
        };

        if frame.width != request.output.width || frame.height != request.output.height {
            return Err(StillError::Internal(format!(
                "frame {}×{} diverge do pedido {}×{}",
                frame.width, frame.height, request.output.width, request.output.height
            )));
        }

        perfil.registrar_etapa("traçado", trace_ms);
        if denoise_ran {
            perfil.registrar_etapa("redução de ruído", denoise_ms);
        }
        let cpu_esperando_ms = trace_ms + tonemap_ms;
        perfil.registrar_etapa("cpu_esperando_gpu", cpu_esperando_ms);
        let (bytes, hash, encode_ms, write_ms) = encode_and_write_frame(frames_dir, frame_idx, frame.width, frame.height, &frame.pixels, cancel, active_part)?;
        perfil.registrar_etapa("codificação", encode_ms);
        perfil.registrar_etapa("gravação", write_ms);
        let gpu_ociosa_ms = encode_ms + write_ms;
        perfil.registrar_etapa("gpu_ociosa_esperando_cpu", gpu_ociosa_ms);
        perfil.adicionar_quadro(QuadroVideoPerfil {
            indice: frame_idx,
            tracado_ms: trace_ms,
            reducao_ruido_ms: denoise_ms,
            codificacao_ms: encode_ms,
            gravacao_ms: write_ms,
            cpu_esperando_gpu_ms: cpu_esperando_ms,
            gpu_ociosa_esperando_cpu_ms: gpu_ociosa_ms,
        });
        let _ = checkpoint.marcar_quadro(frame_idx);
        total_bytes = total_bytes.saturating_add(bytes);
        if first_hash.is_none() {
            first_hash = Some(hash);
        }
        frame.pixels.clear();
        last_frame = Some(frame);

        emit_frame_progress(state, started, frame_idx + 1, total, progress);
    }

    Ok(PipelineSummary {
        total_bytes,
        first_hash,
        last_frame,
        locked_ev,
        perfil,
    })
}

fn send_cancel_aware<T>(tx: &SyncSender<T>, mut value: T, cancel: &CancelToken) -> Result<(), StillError> {
    loop {
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        match tx.try_send(value) {
            Ok(()) => return Ok(()),
            Err(mpsc::TrySendError::Full(v)) => {
                value = v;
                std::thread::sleep(Duration::from_millis(2));
            }
            Err(mpsc::TrySendError::Disconnected(_)) => return Err(StillError::Cancelled),
        }
    }
}

fn send_cancel_aware_contando<T>(tx: &SyncSender<T>, mut value: T, cancel: &CancelToken, espera_ms: &mut f64) -> Result<(), StillError> {
    loop {
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        match tx.try_send(value) {
            Ok(()) => return Ok(()),
            Err(mpsc::TrySendError::Full(v)) => {
                let t0 = Instant::now();
                value = v;
                std::thread::sleep(Duration::from_millis(2));
                *espera_ms += ms_desde(t0);
            }
            Err(mpsc::TrySendError::Disconnected(_)) => return Err(StillError::Cancelled),
        }
    }
}

fn finalize_oidn_item(
    item: OidnResult,
    renderer: &mut dyn VideoFrameRenderer,
    encode_tx: &SyncSender<EncodeJob>,
    last_frame: &mut Option<Frame>,
    cancel: &CancelToken,
    perfil: &mut PerfilVideo,
    quadros: &mut [QuadroVideoPerfil],
) -> Result<(), StillError> {
    let frame_index = item.frame_index;
    let mut frame = item.fallback_frame;
    let mut tonemap_ms = 0.0;
    let mut tonemap_ran = false;
    if let Some(packed) = item.packed_hdr {
        let tm_t0 = Instant::now();
        frame.pixels = renderer.tonemap_oidn_frame(&packed, &item.settings, item.locked_ev, item.awb_bytes.as_ref())?;
        tonemap_ms = ms_desde(tm_t0);
        tonemap_ran = true;
    }
    perfil.registrar_etapa("redução de ruído", item.denoise_ms);
    if let Some(quadro) = quadros.get_mut(frame_index as usize) {
        quadro.reducao_ruido_ms = item.denoise_ms;
    }
    if tonemap_ran {
        registrar_cpu_esperando_gpu(perfil, quadros, frame_index, tonemap_ms);
    }
    let w = frame.width;
    let h = frame.height;
    let pixels = std::mem::take(&mut frame.pixels);
    *last_frame = Some(frame);
    let mut espera_ms = 0.0;
    send_cancel_aware_contando(
        encode_tx,
        EncodeJob {
            frame_index,
            width: w,
            height: h,
            pixels,
        },
        cancel,
        &mut espera_ms,
    )?;
    registrar_ociosa_gpu(perfil, quadros, frame_index, espera_ms);
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn drain_encode_reports(
    report_rx: &mpsc::Receiver<Result<EncodeReport, StillError>>,
    started: Instant,
    total: u32,
    done_frames: &mut u32,
    total_bytes: &mut u64,
    first_hash: &mut Option<String>,
    active_part: &mut Option<PathBuf>,
    state: &mut JobState,
    progress: &mut dyn FnMut(&JobState),
    perfil: &mut PerfilVideo,
    quadros: &mut [QuadroVideoPerfil],
) -> Result<(), StillError> {
    loop {
        match report_rx.try_recv() {
            Ok(Ok(rep)) => {
                perfil.registrar_etapa("codificação", rep.encode_ms);
                perfil.registrar_etapa("gravação", rep.write_ms);
                if let Some(quadro) = quadros.get_mut(rep.frame_index as usize) {
                    quadro.codificacao_ms = rep.encode_ms;
                    quadro.gravacao_ms = rep.write_ms;
                }
                *active_part = rep.active_part;
                *total_bytes = total_bytes.saturating_add(rep.bytes);
                if rep.frame_index == 0 || first_hash.is_none() {
                    *first_hash = Some(rep.png_hash);
                }
                *done_frames += 1;
                emit_frame_progress(state, started, *done_frames, total, progress);
            }
            Ok(Err(err)) => return Err(err),
            Err(mpsc::TryRecvError::Empty | mpsc::TryRecvError::Disconnected) => return Ok(()),
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn run_parallel_pipeline_loop(
    request: &VideoRequest,
    scene: &SceneSnapshot,
    frames_dir: &Path,
    base_camera: &CoreCamera,
    base_settings: &CoreSettings,
    total: u32,
    samples_per_frame: u32,
    fast_plan: bool,
    started: Instant,
    deadline: Duration,
    renderer: &mut dyn VideoFrameRenderer,
    denoiser: &dyn VideoFrameDenoiser,
    cancel: &CancelToken,
    pause: &PauseToken,
    live: &LiveOutput,
    state: &mut JobState,
    progress: &mut dyn FnMut(&JobState),
    active_part: &mut Option<PathBuf>,
    checkpoint: &JobCheckpoint,
    concluidos: &std::collections::BTreeSet<u32>,
) -> Result<PipelineSummary, StillError> {
    let use_split_oidn = !fast_plan && denoiser.is_enabled() && renderer.supports_async_oidn(fast_plan, base_settings);

    let mut locked_ev: Option<f32> = None;
    let mut total_bytes = 0_u64;
    let mut first_hash: Option<String> = None;
    let mut last_frame: Option<Frame> = None;
    let mut done_frames = concluidos.len() as u32;
    let mut perfil = PerfilVideo::novo();
    let mut quadros: Vec<QuadroVideoPerfil> = (0..total)
        .map(|indice| QuadroVideoPerfil {
            indice,
            ..QuadroVideoPerfil::default()
        })
        .collect();
    for frame_idx in concluidos.iter().copied() {
        let filename = video_frame_filename(frame_idx + 1);
        if let Ok(bytes) = std::fs::read(frames_dir.join(&filename)) {
            total_bytes = total_bytes.saturating_add(bytes.len() as u64);
            if frame_idx == 0 {
                first_hash = Some(blake3_tagged(&bytes));
            }
        }
    }

    std::thread::scope(|scope| {
        let (encode_tx, encode_rx) = mpsc::sync_channel::<EncodeJob>(VIDEO_PIPELINE_QUEUE_CAPACITY);
        let encode_rx = Arc::new(Mutex::new(encode_rx));
        let (report_tx, report_rx) = mpsc::channel::<Result<EncodeReport, StillError>>();

        let mut encode_handles = Vec::with_capacity(VIDEO_ENCODE_WORKERS);
        for _ in 0..VIDEO_ENCODE_WORKERS {
            let frames_dir_owned = frames_dir.to_path_buf();
            let cancel_enc = cancel.clone();
            let report_tx_enc = report_tx.clone();
            let checkpoint_enc = checkpoint.clone();
            let rx_shared = Arc::clone(&encode_rx);
            encode_handles.push(scope.spawn(move || {
                let mut local_part: Option<PathBuf> = None;
                loop {
                    let next_job = {
                        let Ok(guard) = rx_shared.lock() else {
                            break;
                        };
                        guard.recv()
                    };
                    let Ok(job) = next_job else {
                        break;
                    };
                    if cancel_enc.is_cancelled() {
                        let _ = report_tx_enc.send(Err(StillError::Cancelled));
                        break;
                    }
                    match encode_and_write_frame(
                        &frames_dir_owned,
                        job.frame_index,
                        job.width,
                        job.height,
                        &job.pixels,
                        &cancel_enc,
                        &mut local_part,
                    ) {
                        Ok((bytes, png_hash, encode_ms, write_ms)) => {
                            let _ = checkpoint_enc.marcar_quadro(job.frame_index);
                            if report_tx_enc
                                .send(Ok(EncodeReport {
                                    frame_index: job.frame_index,
                                    bytes,
                                    png_hash,
                                    active_part: None,
                                    encode_ms,
                                    write_ms,
                                }))
                                .is_err()
                            {
                                break;
                            }
                        }
                        Err(err) => {
                            if let Some(p) = local_part.take() {
                                remove_part(&p);
                            }
                            cancel_enc.cancel();
                            let _ = report_tx_enc.send(Err(err));
                            break;
                        }
                    }
                }
                if let Some(p) = local_part.take() {
                    remove_part(&p);
                }
            }));
        }
        drop(report_tx);

        let oidn_handles = if use_split_oidn {
            let (gpu_to_oidn_tx, gpu_to_oidn_rx) = mpsc::sync_channel::<OidnJob>(VIDEO_PIPELINE_QUEUE_CAPACITY);
            let (oidn_to_gpu_tx, oidn_to_gpu_rx) = mpsc::sync_channel::<OidnResult>(VIDEO_PIPELINE_QUEUE_CAPACITY);
            let cancel_oidn = cancel.clone();
            let handle = scope.spawn(move || {
                let mut temporal_acc = denoiser
                    .temporal_enabled()
                    .then(|| crate::video_temporal::VideoTemporalAccumulator::new(crate::video_temporal::VideoTemporalParams::default()));
                while let Ok(job) = gpu_to_oidn_rx.recv() {
                    if cancel_oidn.is_cancelled() {
                        break;
                    }
                    let denoise_t0 = Instant::now();
                    let mut packed_hdr = denoiser.denoise_raw(&job.raw);
                    if let (Some(acc), Some(packed)) = (temporal_acc.as_mut(), packed_hdr.as_mut()) {
                        acc.accumulate_packed_rgba16f_with_motion(
                            job.raw.width,
                            job.raw.height,
                            packed,
                            &job.raw.albedo_bytes,
                            &job.raw.normal_bytes,
                            job.is_scene_cut,
                            job.has_moving_vegetation,
                            None,
                        );
                    }
                    let denoise_ms = ms_desde(denoise_t0);
                    let awb_bytes = job.raw.awb_bytes;
                    let res = OidnResult {
                        frame_index: job.frame_index,
                        packed_hdr,
                        awb_bytes,
                        fallback_frame: job.fallback_frame,
                        settings: job.settings,
                        locked_ev: job.locked_ev,
                        denoise_ms,
                    };
                    if send_cancel_aware(&oidn_to_gpu_tx, res, &cancel_oidn).is_err() {
                        break;
                    }
                }
            });
            Some((gpu_to_oidn_tx, oidn_to_gpu_rx, handle))
        } else {
            None
        };

        let mut in_flight_oidn = 0_usize;
        let mut prev_sig: Option<crate::video_reuse::VideoFrameSignature> = None;
        let adaptive_spp_on = !matches!(std::env::var("HESTIA_VIDEO_ADAPTIVE_SPP").as_deref(), Ok("0" | "false" | "off" | "no"));
        let mut smooth_warmup_done = 0_u32;
        let scene_has_veg = crate::job::video::scene_has_vegetation_or_grass(scene);
        let wind_cfg = render_core::wind_params_from_scene(scene);
        let has_moving_vegetation = scene_has_veg && wind_cfg.enabled && wind_cfg.intensity > 1e-4;

        let loop_res: Result<(), StillError> = (|| {
            for frame_idx in 0..total {
                if !pause.wait_while_paused(cancel) {
                    return Err(StillError::Cancelled);
                }
                check_deadline(started, deadline)?;
                if concluidos.contains(&frame_idx) {
                    emit_frame_progress(state, started, frame_idx + 1, total, progress);
                    continue;
                }
                drain_encode_reports(
                    &report_rx,
                    started,
                    total,
                    &mut done_frames,
                    &mut total_bytes,
                    &mut first_hash,
                    active_part,
                    state,
                    progress,
                    &mut perfil,
                    &mut quadros,
                )?;

                if let Some((_, ref oidn_rx, _)) = oidn_handles {
                    // Garante espaço na fila limitada antes de submeter novo quadro GPU -> OIDN.
                    while in_flight_oidn >= VIDEO_PIPELINE_QUEUE_CAPACITY {
                        if cancel.is_cancelled() {
                            return Err(StillError::Cancelled);
                        }
                        let wait_t0 = Instant::now();
                        match oidn_rx.recv_timeout(Duration::from_millis(CANCEL_POLL_INTERVAL_MS)) {
                            Ok(item) => {
                                registrar_ociosa_gpu(&mut perfil, &mut quadros, frame_idx, ms_desde(wait_t0));
                                in_flight_oidn = in_flight_oidn.saturating_sub(1);
                                finalize_oidn_item(item, renderer, &encode_tx, &mut last_frame, cancel, &mut perfil, &mut quadros)?;
                            }
                            Err(RecvTimeoutError::Timeout) => {
                                registrar_ociosa_gpu(&mut perfil, &mut quadros, frame_idx, ms_desde(wait_t0));
                            }
                            Err(RecvTimeoutError::Disconnected) => return Err(StillError::Cancelled),
                        }
                    }
                    while let Ok(item) = oidn_rx.try_recv() {
                        in_flight_oidn = in_flight_oidn.saturating_sub(1);
                        finalize_oidn_item(item, renderer, &encode_tx, &mut last_frame, cancel, &mut perfil, &mut quadros)?;
                    }
                }

                let time_s = if total <= 1 {
                    0.0
                } else {
                    (f64::from(frame_idx) / f64::from(request.path.fps)).min(request.path.duration_seconds)
                };
                let sample_state = interpolate_video_frame(&request.path, base_camera, time_s);
                let frame_settings = prepare_frame_settings(
            base_settings,
            sample_state.hour,
            sample_state.date.as_deref(),
            sample_state.focus_distance_m,
            sample_state.aperture_f_stop,
        );
                let sun = render_atmosphere::astronomy::CelestialState::from_settings(&frame_settings).sun.dir_world;
                let cur_sig = crate::video_reuse::VideoFrameSignature::from_camera(
                    request.output.width,
                    request.output.height,
                    scene.scene_hash.clone(),
                    &sample_state.camera,
                    sun,
                    fast_plan,
                )
                .with_moving_vegetation(has_moving_vegetation);
                let reuse = crate::video_reuse::decide_video_frame_reuse(prev_sig.as_ref(), &cur_sig);
                let is_scene_cut = reuse.is_scene_cut;
                let frame_samples = crate::video_reuse::adaptive_video_frame_samples(
                    samples_per_frame,
                    reuse,
                    adaptive_spp_on && (denoiser.temporal_enabled() || fast_plan),
                    smooth_warmup_done,
                );
                smooth_warmup_done = if is_scene_cut { 1 } else { smooth_warmup_done.saturating_add(1) };
                prev_sig = Some(cur_sig);

                if let Some((ref oidn_tx, _, _)) = oidn_handles {
                    let trace_t0 = Instant::now();
                    let (mut rendered, raw_opt) = renderer.render_video_frame_for_oidn(
                        VideoFrameRequest {
                            width: request.output.width,
                            height: request.output.height,
                            frame_index: frame_idx,
                            samples_per_frame: frame_samples,
                            fast_plan,
                            time_s,
                            fps: request.path.fps,
                            scene,
                            camera: &sample_state.camera,
                            settings: &frame_settings,
                        },
                        &mut locked_ev,
                        live,
                        cancel,
                    )?;
                    let trace_ms = ms_desde(trace_t0);
                    perfil.registrar_etapa("traçado", trace_ms);
                    registrar_cpu_esperando_gpu(&mut perfil, &mut quadros, frame_idx, trace_ms);
                    if rendered.width != request.output.width || rendered.height != request.output.height {
                        return Err(StillError::Internal(format!(
                            "frame {}×{} diverge do pedido {}×{}",
                            rendered.width, rendered.height, request.output.width, request.output.height
                        )));
                    }
                    if let Some(raw) = raw_opt {
                        let job = OidnJob {
                            frame_index: frame_idx,
                            raw,
                            fallback_frame: rendered,
                            settings: frame_settings,
                            locked_ev,
                            is_scene_cut,
                            has_moving_vegetation,
                        };
                        let mut espera_ms = 0.0;
                        send_cancel_aware_contando(oidn_tx, job, cancel, &mut espera_ms)?;
                        registrar_ociosa_gpu(&mut perfil, &mut quadros, frame_idx, espera_ms);
                        in_flight_oidn += 1;
                    } else {
                        let pixels = std::mem::take(&mut rendered.pixels);
                        last_frame = Some(rendered);
                        let mut espera_ms = 0.0;
                        send_cancel_aware_contando(
                            &encode_tx,
                            EncodeJob {
                                frame_index: frame_idx,
                                width: request.output.width,
                                height: request.output.height,
                                pixels,
                            },
                            cancel,
                            &mut espera_ms,
                        )?;
                        registrar_ociosa_gpu(&mut perfil, &mut quadros, frame_idx, espera_ms);
                    }
                } else {
                    let trace_t0 = Instant::now();
                    let mut rendered = renderer.render_video_frame(
                        VideoFrameRequest {
                            width: request.output.width,
                            height: request.output.height,
                            frame_index: frame_idx,
                            samples_per_frame: frame_samples,
                            fast_plan,
                            time_s,
                            fps: request.path.fps,
                            scene,
                            camera: &sample_state.camera,
                            settings: &frame_settings,
                        },
                        &mut locked_ev,
                        live,
                        cancel,
                    )?;
                    let trace_ms = ms_desde(trace_t0);
                    perfil.registrar_etapa("traçado", trace_ms);
                    registrar_cpu_esperando_gpu(&mut perfil, &mut quadros, frame_idx, trace_ms);
                    if rendered.width != request.output.width || rendered.height != request.output.height {
                        return Err(StillError::Internal(format!(
                            "frame {}×{} diverge do pedido {}×{}",
                            rendered.width, rendered.height, request.output.width, request.output.height
                        )));
                    }
                    let pixels = std::mem::take(&mut rendered.pixels);
                    last_frame = Some(rendered);
                    let mut espera_ms = 0.0;
                    send_cancel_aware_contando(
                        &encode_tx,
                        EncodeJob {
                            frame_index: frame_idx,
                            width: request.output.width,
                            height: request.output.height,
                            pixels,
                        },
                        cancel,
                        &mut espera_ms,
                    )?;
                    registrar_ociosa_gpu(&mut perfil, &mut quadros, frame_idx, espera_ms);
                }
            }
            Ok(())
        })();

        if let Some((oidn_tx, oidn_rx, oidn_handle)) = oidn_handles {
            drop(oidn_tx);
            if loop_res.is_ok() {
                for item in oidn_rx {
                    in_flight_oidn = in_flight_oidn.saturating_sub(1);
                    if let Err(err) = finalize_oidn_item(item, renderer, &encode_tx, &mut last_frame, cancel, &mut perfil, &mut quadros) {
                        cancel.cancel();
                        drop(encode_tx);
                        let _ = oidn_handle.join();
                        for eh in encode_handles {
                            let _ = eh.join();
                        }
                        return Err(err);
                    }
                    drain_encode_reports(
                        &report_rx,
                        started,
                        total,
                        &mut done_frames,
                        &mut total_bytes,
                        &mut first_hash,
                        active_part,
                        state,
                        progress,
                        &mut perfil,
                        &mut quadros,
                    )?;
                }
            } else {
                drop(oidn_rx);
            }
            let _ = oidn_handle.join();
        }

        drop(encode_tx);
        if let Err(err) = loop_res {
            cancel.cancel();
            for eh in encode_handles {
                let _ = eh.join();
            }
            return Err(err);
        }

        loop {
            let wait_t0 = Instant::now();
            let rep_res = report_rx.recv();
            registrar_ociosa_gpu(&mut perfil, &mut quadros, total.saturating_sub(1), ms_desde(wait_t0));
            match rep_res {
                Ok(Ok(rep)) => {
                    perfil.registrar_etapa("codificação", rep.encode_ms);
                    perfil.registrar_etapa("gravação", rep.write_ms);
                    if let Some(quadro) = quadros.get_mut(rep.frame_index as usize) {
                        quadro.codificacao_ms = rep.encode_ms;
                        quadro.gravacao_ms = rep.write_ms;
                    }
                    *active_part = rep.active_part;
                    total_bytes = total_bytes.saturating_add(rep.bytes);
                    if rep.frame_index == 0 || first_hash.is_none() {
                        first_hash = Some(rep.png_hash);
                    }
                    done_frames += 1;
                    emit_frame_progress(state, started, done_frames, total, progress);
                }
                Ok(Err(err)) => {
                    cancel.cancel();
                    for eh in encode_handles {
                        let _ = eh.join();
                    }
                    return Err(err);
                }
                Err(_) => break,
            }
        }
        for eh in encode_handles {
            let _ = eh.join();
        }
        for quadro in quadros {
            perfil.adicionar_quadro(quadro);
        }

        Ok(PipelineSummary {
            total_bytes,
            first_hash,
            last_frame,
            locked_ev,
            perfil,
        })
    })
}

/// Executa o job de vídeo no modo selecionado (`Pipeline` paralelo ou `Sequential` clássico).
#[allow(clippy::too_many_arguments)]
pub fn run_video_with_mode(
    request: &VideoRequest,
    scene: &SceneSnapshot,
    policy: &OutputPolicy,
    renderer: &mut dyn VideoFrameRenderer,
    denoiser: &dyn VideoFrameDenoiser,
    mode: VideoExecutionMode,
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
    let checkpoint = JobCheckpoint::novo(&request.job_id, "video");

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
        JobCheckpoint::limpar_parciais(&frames_dir);
        let assinatura = format!(
            "{}|{}|{}|{}|{}|{}",
            request.job_id,
            frames_dir.display(),
            total,
            request.output.width,
            request.output.height,
            base_settings.settings_hash()
        );
        checkpoint.sincronizar_assinatura(&assinatura);
        let concluidos: std::collections::BTreeSet<u32> = checkpoint
            .quadros_concluidos()
            .into_iter()
            .filter(|index| *index < total && frames_dir.join(video_frame_filename(index + 1)).is_file())
            .collect();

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

        state.set_video_frame(0, total, None);
        enter(&mut state, JobPhase::Rendering, VIDEO_RENDER_START_FRAC, progress)?;

        let summary = match mode {
            VideoExecutionMode::Pipeline => run_parallel_pipeline_loop(
                request,
                scene,
                &frames_dir,
                &base_camera,
                &base_settings,
                total,
                samples_per_frame,
                fast_plan,
                started,
                deadline,
                renderer,
                denoiser,
                cancel,
                pause,
                live,
                &mut state,
                progress,
                &mut active_part,
                &checkpoint,
                &concluidos,
            )?,
            VideoExecutionMode::Sequential => run_sequential_loop(
                request,
                scene,
                &frames_dir,
                &base_camera,
                &base_settings,
                total,
                samples_per_frame,
                fast_plan,
                started,
                deadline,
                renderer,
                denoiser,
                cancel,
                pause,
                live,
                &mut state,
                progress,
                &mut active_part,
                &checkpoint,
                &concluidos,
            )?,
        };

        let frame = summary.last_frame.ok_or_else(|| StillError::Internal("nenhum quadro gerado".to_owned()))?;
        enter(&mut state, JobPhase::Writing, 0.98, progress)?;
        let wall_ms = started.elapsed().as_secs_f64() * 1000.0;
        eprintln!("[hestia-render] perfil do vídeo:\n{}", summary.perfil.tabela());
        let perfil_json = summary.perfil.json();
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
            exposure_ev: summary.locked_ev.map(f64::from).or(frame.stats.exposure_ev),
            outputs: vec![OutputFile {
                kind: "video".to_owned(),
                format: "png".to_owned(),
                path: Some(frames_dir.display().to_string()),
                handle: None,
                mime: Some("image/png".to_owned()),
                width: request.output.width,
                height: request.output.height,
                bytes: summary.total_bytes,
                hash: summary.first_hash.unwrap_or_else(|| blake3_tagged(b"video")),
                color_space: Some("srgb".to_owned()),
                icc: Some("sRGB2014".to_owned()),
                fps: Some(request.path.fps),
                frames: Some(u64::from(total)),
                duration_ms: Some(duration_ms),
            }],
            thumbnail: None,
            stats: Stats {
                ms: wall_ms,
                wall_ms: Some(wall_ms),
                gpu_ms: None,
                oidn_ms: None,
                denoised: None,
                denoise_warning: None,
                encode_ms: None,
                write_ms: None,
                thumbnail_ms: None,
                samples: Some(u64::from(samples_per_frame)),
                triangles: Some(frame.stats.vertices / 3),
                draw_calls: Some(u64::from(frame.stats.draw_calls)),
                peak_vram_mb: Some(frame.stats.working_set_mib as f64),
                backend: map_backend(&frame.stats.adapter.backend),
                preset: Some(map_preset(base_settings.quality.capture)),
                perfil_etapas: Some(perfil_json),
            },
        })
    })();

    match result {
        Ok(done) => {
            checkpoint.limpar();
            StillOutcome::Done(Box::new(done))
        }
        Err(error) => {
            if let Some(part) = &active_part {
                remove_part(part);
            }
            // Perda de GPU/OOM no meio mantém o checkpoint para a retomada; o terminal limpa.
            if !matches!(&error, StillError::Gpu(_) | StillError::OutOfMemory(_)) {
                checkpoint.limpar();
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
    use render_protocol::render::{Camera, Vec3, VideoKeyframe, VideoOutputSpec, VideoPath, VideoTransition};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    struct MockOidnStageRenderer {
        in_flight: Arc<AtomicUsize>,
        max_in_flight: Arc<AtomicUsize>,
        render_delay_ms: u64,
        cancel_after_frame: Option<(u32, CancelToken)>,
    }

    impl VideoFrameRenderer for MockOidnStageRenderer {
        fn render_video_frame(
            &mut self,
            req: VideoFrameRequest<'_>,
            locked_ev: &mut Option<f32>,
            _live: &LiveOutput,
            cancel: &CancelToken,
        ) -> Result<Frame, StillError> {
            let (frame, _raw) = self.render_video_frame_for_oidn(req, locked_ev, _live, cancel)?;
            Ok(frame)
        }

        fn supports_async_oidn(&self, fast_plan: bool, _settings: &CoreSettings) -> bool {
            !fast_plan
        }

        fn render_video_frame_for_oidn(
            &mut self,
            req: VideoFrameRequest<'_>,
            locked_ev: &mut Option<f32>,
            _live: &LiveOutput,
            cancel: &CancelToken,
        ) -> Result<(Frame, Option<OidnRawBuffers>), StillError> {
            if cancel.is_cancelled() {
                return Err(StillError::Cancelled);
            }
            if locked_ev.is_none() {
                *locked_ev = Some(0.25);
            }
            if self.render_delay_ms > 0 {
                std::thread::sleep(Duration::from_millis(self.render_delay_ms));
            }
            let cur = self.in_flight.fetch_add(1, Ordering::SeqCst) + 1;
            self.max_in_flight.fetch_max(cur, Ordering::SeqCst);

            let npx = (req.width as usize) * (req.height as usize);
            let mut pixels = vec![0_u8; npx * 4];
            let mut hdr_bytes = Vec::with_capacity(npx * 4);
            let val = ((req.frame_index * 17) % 250) as u8;
            for p in 0..npx {
                pixels[p * 4] = val;
                pixels[p * 4 + 1] = (val / 2).wrapping_add((p % 7) as u8);
                pixels[p * 4 + 2] = 255 - val;
                pixels[p * 4 + 3] = 255;
                hdr_bytes.push(val);
            }
            let raw = OidnRawBuffers {
                width: req.width,
                height: req.height,
                hdr_bytes,
                albedo_bytes: Vec::new(),
                normal_bytes: Vec::new(),
                awb_bytes: Some([val, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]),
            };
            if let Some((limit, ref tok)) = self.cancel_after_frame {
                if req.frame_index >= limit {
                    tok.cancel();
                }
            }
            let frame = Frame::test(req.width, req.height, pixels);
            Ok((frame, Some(raw)))
        }

        fn tonemap_oidn_frame(
            &mut self,
            packed_hdr: &[u8],
            _settings: &CoreSettings,
            _locked_ev: Option<f32>,
            awb_bytes: Option<&[u8; 16]>,
        ) -> Result<Vec<u8>, StillError> {
            self.in_flight.fetch_sub(1, Ordering::SeqCst);
            let gain = awb_bytes.map_or(0, |b| b[0] % 5);
            let mut out = Vec::with_capacity(packed_hdr.len() * 4);
            for &v in packed_hdr {
                out.push(v.wrapping_add(gain));
                out.push(v);
                out.push(255_u8.saturating_sub(v));
                out.push(255);
            }
            Ok(out)
        }
    }

    struct DeterministicMockDenoiser {
        delay_ms: u64,
    }

    impl VideoFrameDenoiser for DeterministicMockDenoiser {
        fn is_enabled(&self) -> bool {
            true
        }

        fn denoise_raw(&self, raw: &OidnRawBuffers) -> Option<Vec<u8>> {
            if self.delay_ms > 0 {
                std::thread::sleep(Duration::from_millis(self.delay_ms));
            }
            Some(raw.hdr_bytes.iter().map(|b| b.saturating_add(11)).collect())
        }
    }

    struct CountingRenderer {
        renderizados: Arc<std::sync::Mutex<Vec<u32>>>,
    }

    impl VideoFrameRenderer for CountingRenderer {
        fn render_video_frame(
            &mut self,
            req: VideoFrameRequest<'_>,
            locked_ev: &mut Option<f32>,
            _live: &LiveOutput,
            cancel: &CancelToken,
        ) -> Result<Frame, StillError> {
            if cancel.is_cancelled() {
                return Err(StillError::Cancelled);
            }
            if locked_ev.is_none() {
                *locked_ev = Some(0.0);
            }
            self.renderizados.lock().unwrap().push(req.frame_index);
            let npx = (req.width as usize) * (req.height as usize);
            let mut pixels = vec![0_u8; npx * 4];
            for (i, px) in pixels.chunks_exact_mut(4).enumerate() {
                px[0] = ((req.frame_index * 31 + i as u32) % 251) as u8;
                px[1] = (req.frame_index % 251) as u8;
                px[2] = 77;
                px[3] = 255;
            }
            Ok(Frame::test(req.width, req.height, pixels))
        }
    }

    fn sample_scene() -> SceneSnapshot {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).unwrap();
        let value: serde_json::Value = serde_json::from_str(&raw).unwrap();
        serde_json::from_value(value["snapshot"].clone()).unwrap()
    }

    fn make_req(out_dir: &Path, basename: &str, frames: u32) -> VideoRequest {
        let cam: Camera = serde_json::from_value(serde_json::json!({
            "projection": "perspective",
            "position": { "x": 0.0, "y": -5.0, "z": 2.0 },
            "target": { "x": 0.0, "y": 0.0, "z": 1.0 },
            "up": { "x": 0.0, "y": 0.0, "z": 1.0 },
            "fovY": 1.0
        }))
        .unwrap();
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let settings_raw = std::fs::read_to_string(root.join("tests/render/contract/fixtures/settings.default.json")).unwrap();
        let settings = serde_json::from_str(&settings_raw).unwrap();
        VideoRequest {
            envelope: Envelope {
                seq: Some(1),
                id: Some(format!("job-{basename}")),
                re: None,
            },
            job_id: format!("job-{basename}"),
            scene_revision: 1,
            camera_rev: Some(1),
            camera: cam,
            settings_rev: Some(1),
            settings,
            settings_hash: None,
            path: VideoPath {
                fps: 10,
                duration_seconds: f64::from(frames) / 10.0,
                bitrate: "maximum".to_owned(),
                format: "png".to_owned(),
                codec: "auto".to_owned(),
                keyframes: vec![
                    VideoKeyframe {
                        timestamp_seconds: 0.0,
                        position: Vec3 { x: 0.0, y: -5.0, z: 2.0 },
                        look_at: Vec3 { x: 0.0, y: 0.0, z: 1.0 },
                        up: Some(Vec3 { x: 0.0, y: 0.0, z: 1.0 }),
                        fov_y: 1.0,
                        hour: Some(10.0),
                        date: None,
                        easing: "ease-in-out".to_owned(),
                        smooth_start_stop: true,
                        transition: Some(VideoTransition::Smooth),
                        animate_hour: Some(true),
                        focus_distance_m: None,
                        aperture_f_stop: None,
                    },
                    VideoKeyframe {
                        timestamp_seconds: f64::from(frames) / 10.0,
                        position: Vec3 { x: 4.0, y: -5.0, z: 2.0 },
                        look_at: Vec3 { x: 0.0, y: 0.0, z: 1.0 },
                        up: Some(Vec3 { x: 0.0, y: 0.0, z: 1.0 }),
                        fov_y: 1.0,
                        hour: Some(16.0),
                        date: None,
                        easing: "ease-in-out".to_owned(),
                        smooth_start_stop: true,
                        transition: Some(VideoTransition::Smooth),
                        animate_hour: Some(true),
                        focus_distance_m: None,
                        aperture_f_stop: None,
                    },
                ],
                quality_mode: Some(VideoQualityMode::Final),
                samples_per_frame: Some(4),
            },
            output: VideoOutputSpec {
                dir: Some(out_dir.display().to_string()),
                basename: basename.to_owned(),
                width: 16,
                height: 16,
                format: "png".to_owned(),
                alpha: false,
            },
            deterministic: true,
            seed: 42,
            deadline_ms: 60_000,
        }
    }

    #[test]
    fn pipeline_preserva_ordem_exata_dos_quadros() {
        let dir = std::env::temp_dir().join(format!("hestia_vid_order_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let policy = OutputPolicy::new(vec![dir.clone()]);
        let req = make_req(&dir, "order", 10);
        let scene = sample_scene();
        let in_flight = Arc::new(AtomicUsize::new(0));
        let max_in_flight = Arc::new(AtomicUsize::new(0));
        let mut renderer = MockOidnStageRenderer {
            in_flight,
            max_in_flight,
            render_delay_ms: 0,
            cancel_after_frame: None,
        };
        let mut reported = Vec::new();
        let out = run_video_with_mode(
            &req,
            &scene,
            &policy,
            &mut renderer,
            &DeterministicMockDenoiser { delay_ms: 2 },
            VideoExecutionMode::Pipeline,
            &CancelToken::new(),
            &PauseToken::new(),
            &LiveOutput::default(),
            &mut |st| {
                if let Some(f) = st.frame() {
                    reported.push(f);
                }
            },
        );
        assert!(matches!(out, StillOutcome::Done(_)));
        assert_eq!(reported.last().copied(), Some(10));
        for i in 1..=10 {
            assert!(dir.join("order").join(video_frame_filename(i)).is_file());
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pipeline_respeita_limite_da_fila_em_voo() {
        let dir = std::env::temp_dir().join(format!("hestia_vid_bound_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let policy = OutputPolicy::new(vec![dir.clone()]);
        let req = make_req(&dir, "bound", 12);
        let scene = sample_scene();
        let in_flight = Arc::new(AtomicUsize::new(0));
        let max_in_flight = Arc::new(AtomicUsize::new(0));
        let mut renderer = MockOidnStageRenderer {
            in_flight,
            max_in_flight: Arc::clone(&max_in_flight),
            render_delay_ms: 0,
            cancel_after_frame: None,
        };
        let out = run_video_with_mode(
            &req,
            &scene,
            &policy,
            &mut renderer,
            &DeterministicMockDenoiser { delay_ms: 8 },
            VideoExecutionMode::Pipeline,
            &CancelToken::new(),
            &PauseToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        assert!(matches!(out, StillOutcome::Done(_)));
        assert!(max_in_flight.load(Ordering::SeqCst) <= VIDEO_PIPELINE_QUEUE_CAPACITY + 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pipeline_cancelamento_no_meio_encerra_imediatamente() {
        let dir = std::env::temp_dir().join(format!("hestia_vid_cancel_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let policy = OutputPolicy::new(vec![dir.clone()]);
        let req = make_req(&dir, "cancel", 20);
        let scene = sample_scene();
        let cancel = CancelToken::new();
        let mut renderer = MockOidnStageRenderer {
            in_flight: Arc::new(AtomicUsize::new(0)),
            max_in_flight: Arc::new(AtomicUsize::new(0)),
            render_delay_ms: 1,
            cancel_after_frame: Some((3, cancel.clone())),
        };
        let out = run_video_with_mode(
            &req,
            &scene,
            &policy,
            &mut renderer,
            &DeterministicMockDenoiser { delay_ms: 3 },
            VideoExecutionMode::Pipeline,
            &cancel,
            &PauseToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        assert!(matches!(out, StillOutcome::Failed(ref err) if err.code == JobErrorCode::Cancelled));
        let entries = std::fs::read_dir(dir.join("cancel")).unwrap().filter_map(Result::ok).collect::<Vec<_>>();
        assert!(!entries.iter().any(|e| e.file_name().to_string_lossy().ends_with(".part")));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn video_done_traz_perfil_por_quadro_e_etapas() {
        let dir = std::env::temp_dir().join(format!("hestia_vid_perfil_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let policy = OutputPolicy::new(vec![dir.clone()]);
        let scene = sample_scene();
        let req = make_req(&dir, "perfil", 3);
        let mut renderer = MockOidnStageRenderer {
            in_flight: Arc::new(AtomicUsize::new(0)),
            max_in_flight: Arc::new(AtomicUsize::new(0)),
            render_delay_ms: 0,
            cancel_after_frame: None,
        };
        let out = run_video_with_mode(
            &req,
            &scene,
            &policy,
            &mut renderer,
            &DeterministicMockDenoiser { delay_ms: 0 },
            VideoExecutionMode::Pipeline,
            &CancelToken::new(),
            &PauseToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        let StillOutcome::Done(done) = out else {
            panic!("esperava done");
        };
        let perfil = done.stats.perfil_etapas.as_ref().expect("perfilEtapas no done do vídeo");
        assert_eq!(perfil["schema"], "hestia.perfil-etapas/1");
        let etapas = perfil["etapas"].as_array().expect("etapas");
        let nomes: Vec<&str> = etapas.iter().filter_map(|etapa| etapa["nome"].as_str()).collect();
        for esperado in ["traçado", "redução de ruído", "codificação", "gravação"] {
            assert!(nomes.contains(&esperado), "faltou {esperado} em {nomes:?}");
        }
        let tracado = etapas
            .iter()
            .find(|etapa| etapa["nome"] == "traçado")
            .expect("etapa traçado");
        assert_eq!(tracado["vezes"], 3);
        let quadros = perfil["quadros"].as_array().expect("quadros");
        assert_eq!(quadros.len(), 3);
        assert_eq!(quadros[0]["indice"], 0);
        assert_eq!(quadros[2]["indice"], 2);
        assert!(quadros.iter().all(|quadro| quadro.get("tracadoMs").is_some()));
        assert!(quadros.iter().all(|quadro| quadro.get("codificacaoMs").is_some()));
        assert!(quadros.iter().all(|quadro| quadro.get("reducaoRuidoMs").is_some()));
        let wire = serde_json::to_string(&*done).expect("serializa done");
        assert!(wire.contains("\"perfilEtapas\""), "campo aditivo no fio");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pipeline_equivalente_bit_a_bit_ao_modo_sequencial() {
        let dir = std::env::temp_dir().join(format!("hestia_vid_equiv_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let policy = OutputPolicy::new(vec![dir.clone()]);
        let scene = sample_scene();
        let denoiser = DeterministicMockDenoiser { delay_ms: 1 };

        let req_seq = make_req(&dir, "seq", 8);
        let mut r_seq = MockOidnStageRenderer {
            in_flight: Arc::new(AtomicUsize::new(0)),
            max_in_flight: Arc::new(AtomicUsize::new(0)),
            render_delay_ms: 0,
            cancel_after_frame: None,
        };
        let out_seq = run_video_with_mode(
            &req_seq,
            &scene,
            &policy,
            &mut r_seq,
            &denoiser,
            VideoExecutionMode::Sequential,
            &CancelToken::new(),
            &PauseToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        assert!(matches!(out_seq, StillOutcome::Done(_)));

        let req_pipe = make_req(&dir, "pipe", 8);
        let mut r_pipe = MockOidnStageRenderer {
            in_flight: Arc::new(AtomicUsize::new(0)),
            max_in_flight: Arc::new(AtomicUsize::new(0)),
            render_delay_ms: 0,
            cancel_after_frame: None,
        };
        let out_pipe = run_video_with_mode(
            &req_pipe,
            &scene,
            &policy,
            &mut r_pipe,
            &denoiser,
            VideoExecutionMode::Pipeline,
            &CancelToken::new(),
            &PauseToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        let (StillOutcome::Done(d_seq), StillOutcome::Done(d_pipe)) = (out_seq, out_pipe) else {
            panic!("esperava Done em ambos os modos");
        };
        assert_eq!(d_seq.outputs[0].bytes, d_pipe.outputs[0].bytes);
        assert_eq!(d_seq.outputs[0].hash, d_pipe.outputs[0].hash);
        for i in 1..=8 {
            let b_seq = std::fs::read(dir.join("seq").join(video_frame_filename(i))).unwrap();
            let b_pipe = std::fs::read(dir.join("pipe").join(video_frame_filename(i))).unwrap();
            assert_eq!(b_seq, b_pipe, "frame {i} divergiu entre sequencial e pipeline");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn video_retoma_do_quadro_concluido_sem_repetir_e_sem_parcial_como_final() {
        for (modo, basename) in [
            (VideoExecutionMode::Sequential, "retoma_seq"),
            (VideoExecutionMode::Pipeline, "retoma_pipe"),
        ] {
            let raiz = std::env::temp_dir().join(format!("hestia_vid_resume_{basename}_{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&raiz);
            std::fs::create_dir_all(&raiz).unwrap();
            let policy = OutputPolicy::new(vec![raiz.clone()]);
            let scene = sample_scene();
            // Gera os PNGs de referência numa pasta irmã para simular os 3 primeiros quadros já prontos.
            let prep = make_req(&raiz, "prep", 6);
            let mut prep_renderer = MockOidnStageRenderer {
                in_flight: Arc::new(AtomicUsize::new(0)),
                max_in_flight: Arc::new(AtomicUsize::new(0)),
                render_delay_ms: 0,
                cancel_after_frame: None,
            };
            let prep_out = run_video_with_mode(
                &prep,
                &scene,
                &policy,
                &mut prep_renderer,
                &DeterministicMockDenoiser { delay_ms: 0 },
                VideoExecutionMode::Sequential,
                &CancelToken::new(),
                &PauseToken::new(),
                &LiveOutput::default(),
                &mut |_| {},
            );
            assert!(matches!(prep_out, StillOutcome::Done(_)));

            let req = make_req(&raiz, basename, 6);
            let frames_dir = raiz.canonicalize().unwrap().join(basename);
            std::fs::create_dir_all(&frames_dir).unwrap();
            for i in 1..=3 {
                let nome = video_frame_filename(i);
                std::fs::copy(raiz.join("prep").join(&nome), frames_dir.join(&nome)).unwrap();
            }
            // `.part` de um quadro não concluído não pode ser confundido com final.
            std::fs::write(frames_dir.join("frame_00004.png.part"), b"parcial").unwrap();

            let settings_hash = to_core_settings(&req.settings).unwrap().settings_hash();
            let checkpoint = JobCheckpoint::novo(&req.job_id, "video");
            let assinatura = format!(
                "{}|{}|{}|{}|{}|{}",
                req.job_id,
                frames_dir.display(),
                6,
                req.output.width,
                req.output.height,
                settings_hash
            );
            checkpoint.sincronizar_assinatura(&assinatura);
            for index in 0..3 {
                checkpoint.marcar_quadro(index).unwrap();
            }

            let renderizados = Arc::new(std::sync::Mutex::new(Vec::new()));
            let mut renderer = CountingRenderer {
                renderizados: Arc::clone(&renderizados),
            };
            let out = run_video_with_mode(
                &req,
                &scene,
                &policy,
                &mut renderer,
                &DeterministicMockDenoiser { delay_ms: 0 },
                modo,
                &CancelToken::new(),
                &PauseToken::new(),
                &LiveOutput::default(),
                &mut |_| {},
            );
            assert!(matches!(out, StillOutcome::Done(_)), "retomada conclui o vídeo em {modo:?}");
            let mut feitos = renderizados.lock().unwrap().clone();
            feitos.sort_unstable();
            assert_eq!(feitos, vec![3, 4, 5], "os 3 primeiros quadros não são traçados de novo ({modo:?})");
            for i in 1..=6 {
                assert!(frames_dir.join(video_frame_filename(i)).is_file(), "quadro {i} final em {modo:?}");
            }
            assert!(!frames_dir.join("frame_00004.png.part").exists(), ".part antigo é removido");
            let entradas = std::fs::read_dir(&frames_dir).unwrap().filter_map(Result::ok).collect::<Vec<_>>();
            assert!(!entradas.iter().any(|e| e.file_name().to_string_lossy().ends_with(".part")));
            assert!(!checkpoint.dir().exists(), "a pasta temporária do job é limpa no terminal");
            let _ = std::fs::remove_dir_all(&raiz);
        }
    }
}
