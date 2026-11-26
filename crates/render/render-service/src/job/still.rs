//! Orquestração do still de fumaça (`PLANO-F1` F1.11, `PROTOCOLO §5`, `SCHEMAS §2`).
//!
//! O job é **autocontido**: recebe a cena (clone do snapshot aplicado), a câmera e o settings
//! pinados no pedido, e não lê nem escreve a sessão. Re-renderiza na resolução/qualidade pedidas
//! (alvo novo no tamanho do `output`, não o canvas da prévia), codifica PNG 8-bit sRGB fora do
//! frame time e grava com `.part` → `fsync` → `rename`.
//!
//! Um [`StillRenderer`] é injetável para os testes exercitarem cancelamento/paths sem GPU; o
//! caminho real é [`GpuStillRenderer`] (`FrameGraph`).

use std::time::{Duration, Instant};

use render_core::hash::blake3_tagged;
use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::Camera as CoreCamera;
use render_protocol::render::{Backend, CapturePreset, JobDoneMsg, OutputFile, Stats, StillFormat};
use render_protocol::{Envelope, JobErrorCode, JobErrorMsg, JobKind, Message, Phase, RenderSettings, StillRequest};

use crate::atmosphere_link::CloudPreviewSnapshot;
use crate::frame_graph::{Frame, FrameError, FrameGraph};
use crate::job::output::{write_png_cancellable, OutputPolicy, OutputTarget};
use crate::job::state::{JobPhase, JobState};
use crate::job::{CancelToken, StillError};

/// Renderer abstrato do still: recebe o alvo no tamanho do pedido e devolve `ldr.linear`.
pub trait StillRenderer {
    fn render(
        &mut self,
        width: u32,
        height: u32,
        scene: &SceneSnapshot,
        camera: &CoreCamera,
        settings: &CoreSettings,
        cancel: &CancelToken,
    ) -> Result<Frame, StillError>;
}

/// Renderer real: um `FrameGraph` novo no tamanho pedido (o framebuffer da prévia nunca é lido).
#[derive(Debug, Clone, Copy, Default)]
pub struct GpuStillRenderer {
    cloud_snapshot: Option<CloudPreviewSnapshot>,
}

impl GpuStillRenderer {
    /// Cria o renderer still opcionalmente alinhado ao instante de nuvens da prévia (W31 item 1).
    #[must_use]
    pub const fn new(cloud_snapshot: Option<CloudPreviewSnapshot>) -> Self {
        Self { cloud_snapshot }
    }
}

impl StillRenderer for GpuStillRenderer {
    fn render(
        &mut self,
        width: u32,
        height: u32,
        scene: &SceneSnapshot,
        camera: &CoreCamera,
        settings: &CoreSettings,
        cancel: &CancelToken,
    ) -> Result<Frame, StillError> {
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        let mut graph = FrameGraph::new(width, height).map_err(|error| StillError::from_gpu(error.to_string()))?;
        graph.set_capture_cloud_snapshot(self.cloud_snapshot);
        // Still = captura: o plano de sombra é `QualityPlan::for_capture` (F2.4). O cancelamento é
        // conferido entre as amostras jitteradas (o RT roda uma vez por amostra).
        let frame = graph
            .run_capture_frame_cancellable(scene, camera, settings, &|| cancel.is_cancelled())
            .map_err(|error| match error {
                FrameError::Cancelled => StillError::Cancelled,
                other => StillError::from_gpu(other.to_string()),
            })?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        Ok(frame)
    }
}

/// Terminal do job, já na forma de fio.
#[derive(Debug, Clone)]
pub enum StillOutcome {
    Done(Box<JobDoneMsg>),
    Failed(Box<JobErrorMsg>),
}

impl StillOutcome {
    #[must_use]
    pub fn job_id(&self) -> &str {
        match self {
            Self::Done(done) => &done.job_id,
            Self::Failed(error) => error.job_id.as_deref().unwrap_or_default(),
        }
    }

    #[must_use]
    pub fn is_done(&self) -> bool {
        matches!(self, Self::Done(_))
    }

    /// Forma de fio pronta para `send_numbered`.
    #[must_use]
    pub fn to_value(&self) -> serde_json::Value {
        let message = match self {
            Self::Done(done) => Message::JobDone((**done).clone()),
            Self::Failed(error) => Message::JobError((**error).clone()),
        };
        serde_json::to_value(message).unwrap_or_else(|error| {
            serde_json::json!({
                "t": "render.job.error",
                "code": "internal",
                "message": format!("terminal do job não serializou: {error}"),
                "retryable": true
            })
        })
    }
}

/// Executa o still de ponta a ponta. Devolve o terminal; nunca propaga `Result` — erro de job é
/// terminal (`PROTOCOLO §5.2` #7).
pub fn run_still(
    request: &StillRequest,
    scene: &SceneSnapshot,
    policy: &OutputPolicy,
    renderer: &mut dyn StillRenderer,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(&JobState),
) -> StillOutcome {
    let started = Instant::now();
    let mut state = JobState::new(request.job_id.clone());
    progress(&state);
    let deadline = Duration::from_millis(u64::from(request.deadline_ms));
    let mut target: Option<OutputTarget> = None;

    let result = (|| -> Result<JobDoneMsg, StillError> {
        // 1. `preparing`: valida forma/paths antes de tocar em GPU.
        target = Some(policy.resolve(&request.output)?);
        let settings = to_core_settings(&request.settings)?;
        let camera = to_core_camera(&request.camera)?;
        if let Some(issue) = settings.validate().into_iter().next() {
            return Err(StillError::InvalidSettings(format!("{}: {}", issue.field, issue.message)));
        }
        camera.validate().map_err(|error| StillError::InvalidScene(format!("camera: {error}")))?;
        check_deadline(started, deadline)?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }

        // 2. `rendering`: alvo no tamanho do request (nunca o canvas da prévia).
        enter(&mut state, JobPhase::Rendering, 0.20, progress)?;
        let frame = renderer.render(request.output.width, request.output.height, scene, &camera, &settings, cancel)?;
        if frame.width != request.output.width || frame.height != request.output.height {
            return Err(StillError::Internal(format!(
                "frame {}×{} diverge do pedido {}×{}",
                frame.width, frame.height, request.output.width, request.output.height
            )));
        }
        enter(&mut state, JobPhase::Rendering, 0.86, progress)?;
        check_deadline(started, deadline)?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }

        // 3. `encoding`: PNG 8-bit sRGB fora do frame time.
        enter(&mut state, JobPhase::Encoding, 0.92, progress)?;
        let png = render_post::encode_png_with_alpha(frame.width, frame.height, &frame.pixels, request.output.alpha)
            .map_err(|error| StillError::Png(error.to_string()))?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }

        // 4. `writing`: `.part` → fsync → rename; hash do arquivo final.
        enter(&mut state, JobPhase::Writing, 0.97, progress)?;
        check_deadline(started, deadline)?;
        let target = target.as_ref().expect("alvo resolvido na preparação");
        let bytes = write_png_cancellable(target, &png, cancel)?;
        let hash = blake3_tagged(&png);
        let wall_ms = started.elapsed().as_secs_f64() * 1000.0;

        state.finish_done().map_err(StillError::State)?;
        progress(&state);

        Ok(JobDoneMsg {
            envelope: Envelope {
                seq: None,
                id: Some(request.job_id.clone()),
                re: request.envelope.id.clone(),
            },
            job_id: request.job_id.clone(),
            kind: JobKind::Still,
            scene_revision: request.scene_revision,
            settings_hash: settings.settings_hash(),
            seed: request.seed,
            frame_index: 0,
            exposure_ev: frame.stats.exposure_ev.or(Some(settings.atmosphere.exposure.ev)),
            outputs: vec![OutputFile {
                kind: "color".to_owned(),
                format: format_still(StillFormat::Png),
                path: Some(target.path.display().to_string()),
                handle: None,
                mime: Some("image/png".to_owned()),
                width: frame.width,
                height: frame.height,
                bytes,
                hash,
                color_space: Some("srgb".to_owned()),
                icc: Some("sRGB2014".to_owned()),
                fps: None,
                frames: None,
                duration_ms: None,
            }],
            stats: Stats {
                ms: wall_ms,
                wall_ms: Some(wall_ms),
                gpu_ms: None,
                // F4.5: o still acumula N frames jitterados (média em LDR). O campo reporta o
                // valor efetivo (N), não o pedido.
                samples: Some(u64::from(frame.stats.samples)),
                triangles: Some(frame.stats.vertices / 3),
                draw_calls: Some(u64::from(frame.stats.draw_calls)),
                peak_vram_mb: Some(frame.stats.working_set_mib as f64),
                backend: map_backend(&frame.stats.adapter.backend),
                preset: Some(map_preset(settings.quality.capture)),
            },
        })
    })();

    match result {
        Ok(done) => StillOutcome::Done(Box::new(done)),
        Err(error) => {
            if let Some(target) = &target {
                crate::job::output::remove_part(&target.part);
            }
            let code = error.code();
            let failed_phase = state.phase();
            let phase = match code {
                JobErrorCode::Cancelled => JobPhaseTerminal::Cancelled,
                _ => JobPhaseTerminal::Error,
            };
            match phase {
                JobPhaseTerminal::Cancelled => {
                    let _ = state.finish_cancelled();
                }
                JobPhaseTerminal::Error => {
                    let _ = state.finish_error();
                }
            }
            // M4: `PROTOCOLO §3.10` só admite fases de trabalho (e `done`) em
            // `render.job.progress`; o terminal de cancel/erro é o `render.job.error`. Não se
            // emite progresso depois dele (nem `phase:"cancelled"`/`"error"`).
            let message = error_message(request, code, &error, phase, failed_phase);
            StillOutcome::Failed(Box::new(message))
        }
    }
}

fn enter(state: &mut JobState, phase: JobPhase, fraction: f64, progress: &mut dyn FnMut(&JobState)) -> Result<(), StillError> {
    state.enter(phase, fraction).map_err(StillError::State)?;
    progress(state);
    Ok(())
}

#[derive(Debug, Clone, Copy)]
enum JobPhaseTerminal {
    Cancelled,
    Error,
}

fn error_message(request: &StillRequest, code: JobErrorCode, error: &StillError, terminal: JobPhaseTerminal, failed_phase: JobPhase) -> JobErrorMsg {
    let retryable = match terminal {
        JobPhaseTerminal::Cancelled => false,
        JobPhaseTerminal::Error => code.default_retryable(),
    };
    JobErrorMsg {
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
    }
}

fn check_deadline(started: Instant, deadline: Duration) -> Result<(), StillError> {
    if started.elapsed() > deadline {
        return Err(StillError::Timeout);
    }
    Ok(())
}

fn to_core_settings(settings: &RenderSettings) -> Result<CoreSettings, StillError> {
    let value = serde_json::to_value(settings).map_err(|error| StillError::InvalidSettings(format!("settings: {error}")))?;
    serde_json::from_value(value).map_err(|error| StillError::InvalidSettings(format!("settings: {error}")))
}

fn to_core_camera(camera: &render_protocol::render::Camera) -> Result<CoreCamera, StillError> {
    let value = serde_json::to_value(camera).map_err(|error| StillError::InvalidScene(format!("camera: {error}")))?;
    serde_json::from_value(value).map_err(|error| StillError::InvalidScene(format!("camera: {error}")))
}

fn format_still(format: StillFormat) -> String {
    match format {
        StillFormat::Png => "png".to_owned(),
        StillFormat::Exr => "exr".to_owned(),
    }
}

fn map_backend(backend: &str) -> Backend {
    match backend {
        "vulkan" => Backend::Vulkan,
        "metal" => Backend::Metal,
        "dx12" => Backend::Dx12,
        "webgpu" => Backend::Webgpu,
        // GLES/GL não têm variante no perfil 1.2; o desktop de referência é Vulkan.
        _ => Backend::Vulkan,
    }
}

fn map_preset(preset: render_core::settings::CaptureQuality) -> CapturePreset {
    use render_core::settings::CaptureQuality;
    match preset {
        CaptureQuality::Draft => CapturePreset::Draft,
        CaptureQuality::Medium => CapturePreset::Medium,
        CaptureQuality::High => CapturePreset::High,
        CaptureQuality::Ultra => CapturePreset::Ultra,
        CaptureQuality::Capture => CapturePreset::Capture,
    }
}

/// Validação síncrona antes de criar a thread do job (usada por [`super::ActiveJob`]).
pub fn preflight(request: &StillRequest, policy: &OutputPolicy) -> Result<OutputTarget, StillError> {
    policy.resolve(&request.output)
}
