//! Job de captura do sidecar nativo (`PLANO-F1` F1.11).
//!
//! Um job por instância (`PROTOCOLO §5.2` regra 1). A máquina de estados fica em
//! [`state`], o cancelamento idempotente em [`cancel`], a allowlist/escrita atômica em
//! [`output`] e a orquestração do still em [`still`]. A thread `control` só admite, acompanha
//! progresso e emite o terminal: GPU/encode/IO rodam numa thread própria, com o heartbeat
//! independente (`PROTOCOLO §6.2`).

pub mod cancel;
pub mod checkpoint;
pub mod output;
pub mod state;
pub mod still;
pub mod video;
pub mod video_pipeline;

use std::sync::mpsc::Receiver;
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;

use render_core::scene::SceneSnapshot;
use render_protocol::{Envelope, JobErrorCode, JobErrorMsg, Phase, StillRequest, VideoRequest};

use crate::atmosphere_link::CloudPreviewSnapshot;

pub use cancel::{CancelToken, PauseToken, StopToken};
pub use output::{remove_part, video_frame_filename, write_png_cancellable, OutputPolicy, OutputTarget};
pub use state::{JobPhase, JobState, StateError};
pub use still::{
    preflight, prep_fraction, run_still, run_still_with, CaptureHandoff, CapturePrepTick, CaptureSeed, CaptureTarget, GpuStillRenderer, StillOutcome,
    StillRenderer,
};
pub use video::{apply_easing, frame_count, interpolate_hour, interpolate_video_frame, preflight_video, run_video_with, GpuVideoRenderer, VideoFrameRenderer};
pub use video_pipeline::{run_video_with_mode, OidnCpuDenoiser, VideoExecutionMode, VideoFrameDenoiser, VIDEO_PIPELINE_QUEUE_CAPACITY};

/// Tentativas totais de um job de captura quando a GPU se perde no meio: a primeira mais uma
/// retomada a partir do checkpoint em disco (ficha render-estabilidade item 2).
pub const MAX_TENTATIVAS_GPU_CAPTURA: u32 = 2;

/// Quadro ao vivo da captura (W35a): acumulado até agora, já reduzido à resolução da prévia.
/// Trafega **só** no canal da prévia; nunca no protocolo de controle.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveFrame {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

/// Caixa de profundidade 1 com o quadro ao vivo mais recente (o laço de controle publica).
#[derive(Debug, Clone, Default)]
pub struct LiveOutput(Arc<Mutex<Option<LiveFrame>>>);

impl LiveOutput {
    /// Guarda o quadro mais novo; um quadro antigo não publicado é descartado (último vence).
    pub fn store(&self, frame: LiveFrame) {
        if let Ok(mut slot) = self.0.lock() {
            *slot = Some(frame);
        }
    }

    #[must_use]
    pub fn take(&self) -> Option<LiveFrame> {
        self.0.lock().ok().and_then(|mut slot| slot.take())
    }
}

/// Falha de job traduzida para `render.job.error` (`PROTOCOLO §3.13`).
#[derive(Debug, Clone, PartialEq)]
pub enum StillError {
    BadOutput(String),
    UnsupportedFeature(String),
    InvalidSettings(String),
    InvalidScene(String),
    Io(String),
    Png(String),
    Gpu(String),
    /// Alocação recusada pela GPU/VRAM (`out_of_memory`, retryável com resolução menor).
    OutOfMemory(String),
    Timeout,
    Cancelled,
    Internal(String),
    State(StateError),
}

impl StillError {
    /// Classifica uma falha de GPU pelo diagnóstico do `wgpu` (M6).
    ///
    /// `wgpu` só devolve texto; alocação recusada vira `out_of_memory` (retry com resolução
    /// menor) e device/adapter indisponível continua `gpu_lost` (uma tentativa). O resto é
    /// `gpu_lost` porque sem device não há o que repetir.
    #[must_use]
    pub fn from_gpu(message: impl Into<String>) -> Self {
        let message = message.into();
        let lower = message.to_ascii_lowercase();
        if ["out of memory", "outofmemory", "out_of_memory", "memory allocation", "vram"]
            .iter()
            .any(|needle| lower.contains(needle))
        {
            Self::OutOfMemory(message)
        } else {
            Self::Gpu(message)
        }
    }

    #[must_use]
    pub fn code(&self) -> JobErrorCode {
        match self {
            Self::BadOutput(_) => JobErrorCode::BadOutput,
            Self::UnsupportedFeature(_) => JobErrorCode::UnsupportedFeature,
            Self::InvalidSettings(_) => JobErrorCode::InvalidSettings,
            Self::InvalidScene(_) => JobErrorCode::InvalidScene,
            Self::Io(_) => JobErrorCode::Io,
            Self::Png(_) => JobErrorCode::Internal,
            Self::Gpu(_) => JobErrorCode::GpuLost,
            Self::OutOfMemory(_) => JobErrorCode::OutOfMemory,
            Self::Timeout => JobErrorCode::Timeout,
            Self::Cancelled => JobErrorCode::Cancelled,
            Self::Internal(_) => JobErrorCode::Internal,
            Self::State(_) => JobErrorCode::Internal,
        }
    }

    /// Diagnóstico extra (sem pixels e sem conteúdo de cena).
    #[must_use]
    pub fn detail(&self) -> Option<serde_json::Value> {
        match self {
            Self::BadOutput(_) | Self::UnsupportedFeature(_) => Some(serde_json::json!({ "feature": "output" })),
            Self::Cancelled => Some(serde_json::json!({ "removedPart": true })),
            _ => None,
        }
    }
}

impl std::fmt::Display for StillError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::BadOutput(message) => write!(f, "bad output: {message}"),
            Self::UnsupportedFeature(message) => write!(f, "unsupported feature: {message}"),
            Self::InvalidSettings(message) => write!(f, "invalid settings: {message}"),
            Self::InvalidScene(message) => write!(f, "invalid scene: {message}"),
            Self::Io(message) => write!(f, "io: {message}"),
            Self::Png(message) => write!(f, "png: {message}"),
            Self::Gpu(message) => write!(f, "gpu: {message}"),
            Self::OutOfMemory(message) => write!(f, "gpu out of memory: {message}"),
            Self::Timeout => write!(f, "the job exceeded deadlineMs"),
            Self::Cancelled => write!(f, "job cancelled"),
            Self::Internal(message) => write!(f, "internal: {message}"),
            Self::State(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for StillError {}

/// Progresso observado pela thread `control`; a UI nunca vê a cena.
#[derive(Debug, Clone, PartialEq)]
pub struct JobProgressEvent {
    pub job_id: String,
    pub phase: &'static str,
    pub fraction: f64,
    pub done: Option<u64>,
    pub total: Option<u64>,
    pub eta_ms: Option<u64>,
    pub samples_done: Option<u64>,
    /// W75: etapa da preparação (`pipelines`/`clouds`/`gi`); `None` durante as amostras.
    pub stage: Option<&'static str>,
    /// G-video: quadro atual (base 1) e total de quadros quando em vídeo.
    pub frame: Option<u64>,
    pub total_frames: Option<u64>,
}

/// Job em execução (thread própria) e canal de progresso.
pub struct ActiveJob {
    job_id: String,
    re: Option<String>,
    cancel: CancelToken,
    stop: StopToken,
    pause: PauseToken,
    live: LiveOutput,
    progress: Receiver<JobProgressEvent>,
    handle: Option<JoinHandle<(StillOutcome, Option<crate::frame_graph::FrameGraph>)>>,
}

impl ActiveJob {
    /// Valida o caminho **antes** de criar a thread (erro de allowlist não vira job ativo).
    pub fn start(request: StillRequest, scene: SceneSnapshot, policy: OutputPolicy) -> Result<Self, StillError> {
        Self::start_with_clouds(request, scene, policy, None)
    }

    /// Igual a [`Self::start`], herdando o instantâneo exato das nuvens exibido pela prévia (W31 item 1).
    pub fn start_with_clouds(
        request: StillRequest,
        scene: SceneSnapshot,
        policy: OutputPolicy,
        cloud_snapshot: Option<CloudPreviewSnapshot>,
    ) -> Result<Self, StillError> {
        Self::start_with_preview(request, scene, policy, cloud_snapshot, None)
    }

    /// Igual a [`Self::start_with_clouds`], herdando também o EV da auto-exposição que a prévia
    /// aplicava no clique (W65). A captura congela esse EV e reproduz a tonelagem exibida.
    pub fn start_with_preview(
        request: StillRequest,
        scene: SceneSnapshot,
        policy: OutputPolicy,
        cloud_snapshot: Option<CloudPreviewSnapshot>,
        exposure_ev: Option<f32>,
    ) -> Result<Self, StillError> {
        Self::start_with_handoff(request, scene, policy, cloud_snapshot, exposure_ev, None, None).map_err(|boxed| boxed.0)
    }

    /// W75: como [`Self::start_with_preview`], recebendo o grafo pré-aquecido pela sessão (logo
    /// após a 1ª prévia). `None` mantém o caminho antigo: o job cria o grafo na preparação.
    pub fn start_with_preview_graph(
        request: StillRequest,
        scene: SceneSnapshot,
        policy: OutputPolicy,
        cloud_snapshot: Option<CloudPreviewSnapshot>,
        exposure_ev: Option<f32>,
        warm_graph: Option<crate::frame_graph::FrameGraph>,
    ) -> Result<Self, StillError> {
        Self::start_with_handoff(request, scene, policy, cloud_snapshot, exposure_ev, None, warm_graph).map_err(|boxed| boxed.0)
    }

    /// Como [`Self::start_with_preview`], podendo emprestar o `FrameGraph` quente da prévia e o
    /// acumulado de repouso (`handoff`) e/ou o grafo pré-aquecido da sessão (`warm_graph`, W75; só
    /// vale sem `handoff.graph`). Em caso de falha prévia ao spawn, devolve um grafo intacto no erro.
    pub fn start_with_handoff(
        request: StillRequest,
        scene: SceneSnapshot,
        policy: OutputPolicy,
        cloud_snapshot: Option<CloudPreviewSnapshot>,
        exposure_ev: Option<f32>,
        mut handoff: Option<CaptureHandoff>,
        warm_graph: Option<crate::frame_graph::FrameGraph>,
    ) -> Result<Self, Box<(StillError, Option<crate::frame_graph::FrameGraph>)>> {
        if let Err(error) = preflight(&request, &policy) {
            return Err(Box::new((error, handoff.and_then(|h| h.graph).or(warm_graph))));
        }
        let job_id = request.job_id.clone();
        let re = request.envelope.id.clone();
        let cancel = CancelToken::new();
        let stop = StopToken::new();
        let pause = PauseToken::new();
        let live = LiveOutput::default();
        let (sender, progress) = mpsc::channel();
        let worker_cancel = cancel.clone();
        let worker_stop = stop.clone();
        let worker_live = live.clone();
        let worker_job = job_id.clone();
        let spawn_handoff = handoff.take();
        let spawned = std::thread::Builder::new().name(format!("hestia-still-{worker_job}")).spawn(move || {
            let mut handoff_atual = Some(spawn_handoff);
            let mut warm_atual = warm_graph;
            let mut tentativa = 0_u32;
            loop {
                tentativa = tentativa.saturating_add(1);
                let mut renderer = GpuStillRenderer::new_with_handoff(
                    cloud_snapshot,
                    exposure_ev,
                    if tentativa == 1 { handoff_atual.take().flatten() } else { None },
                    if tentativa == 1 { warm_atual.take() } else { None },
                );
                let outcome = run_still_with(
                    &request,
                    &scene,
                    &policy,
                    &mut renderer,
                    &worker_cancel,
                    &worker_stop,
                    &worker_live,
                    &mut |state| {
                        let _ = sender.send(JobProgressEvent {
                            job_id: state.job_id().to_owned(),
                            phase: state.phase().as_str(),
                            fraction: state.fraction(),
                            done: state.samples_done(),
                            total: state.samples_total(),
                            eta_ms: state.eta_ms(),
                            samples_done: state.samples_done(),
                            stage: state.stage(),
                            frame: None,
                            total_frames: None,
                        });
                    },
                );
                let pode_retomar = matches!(
                    &outcome,
                    StillOutcome::Failed(error) if error.code == JobErrorCode::GpuLost || error.code == JobErrorCode::OutOfMemory
                ) && tentativa < MAX_TENTATIVAS_GPU_CAPTURA
                    && !worker_cancel.is_cancelled();
                if pode_retomar {
                    std::thread::sleep(std::time::Duration::from_millis(crate::recuperacao_gpu::recuo_ms(tentativa)));
                    continue;
                }
                if matches!(
                    &outcome,
                    StillOutcome::Failed(error) if error.code == JobErrorCode::GpuLost || error.code == JobErrorCode::OutOfMemory
                ) {
                    crate::job::checkpoint::JobCheckpoint::limpar_job(&request.job_id, "still");
                }
                return (outcome, renderer.take_graph());
            }
        });
        let handle = match spawned {
            Ok(h) => h,
            Err(error) => {
                return Err(Box::new((
                    StillError::Internal(format!("não foi possível iniciar a thread do job: {error}")),
                    None,
                )));
            }
        };
        Ok(Self {
            job_id,
            re,
            cancel,
            stop,
            pause,
            live,
            progress,
            handle: Some(handle),
        })
    }

    /// Inicia um job offline de vídeo (`render.video.request`, `G-video`).
    pub fn start_video(
        request: VideoRequest,
        scene: SceneSnapshot,
        policy: OutputPolicy,
        cloud_snapshot: Option<CloudPreviewSnapshot>,
        exposure_ev: Option<f32>,
        handoff_graph: Option<crate::frame_graph::FrameGraph>,
    ) -> Result<Self, Box<(StillError, Option<crate::frame_graph::FrameGraph>)>> {
        if let Err(error) = preflight_video(&request, &policy) {
            return Err(Box::new((error, handoff_graph)));
        }
        let job_id = request.job_id.clone();
        let re = request.envelope.id.clone();
        let cancel = CancelToken::new();
        let stop = StopToken::new();
        let pause = PauseToken::new();
        let live = LiveOutput::default();
        let (sender, progress) = mpsc::channel();
        let worker_cancel = cancel.clone();
        let worker_pause = pause.clone();
        let worker_live = live.clone();
        let worker_job = job_id.clone();
        let spawned = std::thread::Builder::new().name(format!("hestia-video-{worker_job}")).spawn(move || {
            let mut graph_atual = handoff_graph;
            let mut tentativa = 0_u32;
            loop {
                tentativa = tentativa.saturating_add(1);
                let mut renderer = GpuVideoRenderer::new(
                    cloud_snapshot,
                    exposure_ev,
                    if tentativa == 1 { graph_atual.take() } else { None },
                );
                let outcome = run_video_with(
                    &request,
                    &scene,
                    &policy,
                    &mut renderer,
                    &worker_cancel,
                    &worker_pause,
                    &worker_live,
                    &mut |state| {
                        let _ = sender.send(JobProgressEvent {
                            job_id: state.job_id().to_owned(),
                            phase: state.phase().as_str(),
                            fraction: state.fraction(),
                            done: state.frame(),
                            total: state.total_frames(),
                            eta_ms: state.eta_ms(),
                            samples_done: None,
                            stage: state.stage(),
                            frame: state.frame(),
                            total_frames: state.total_frames(),
                        });
                    },
                );
                let pode_retomar = matches!(
                    &outcome,
                    StillOutcome::Failed(error) if error.code == JobErrorCode::GpuLost || error.code == JobErrorCode::OutOfMemory
                ) && tentativa < MAX_TENTATIVAS_GPU_CAPTURA
                    && !worker_cancel.is_cancelled();
                if pode_retomar {
                    std::thread::sleep(std::time::Duration::from_millis(crate::recuperacao_gpu::recuo_ms(tentativa)));
                    continue;
                }
                if matches!(
                    &outcome,
                    StillOutcome::Failed(error) if error.code == JobErrorCode::GpuLost || error.code == JobErrorCode::OutOfMemory
                ) {
                    crate::job::checkpoint::JobCheckpoint::limpar_job(&request.job_id, "video");
                }
                return (outcome, renderer.take_graph());
            }
        });
        let handle = match spawned {
            Ok(h) => h,
            Err(error) => {
                return Err(Box::new((
                    StillError::Internal(format!("não foi possível iniciar a thread de vídeo: {error}")),
                    None,
                )));
            }
        };
        Ok(Self {
            job_id,
            re,
            cancel,
            stop,
            pause,
            live,
            progress,
            handle: Some(handle),
        })
    }

    #[must_use]
    pub fn job_id(&self) -> &str {
        &self.job_id
    }

    /// Progresso pendente (≤ 10 Hz na UI; a thread do job emite só nas transições).
    #[must_use]
    pub fn drain_progress(&self) -> Vec<JobProgressEvent> {
        self.progress.try_iter().collect()
    }

    #[must_use]
    pub fn is_finished(&self) -> bool {
        self.handle.as_ref().is_none_or(JoinHandle::is_finished)
    }

    /// "Parar e salvar" (W35a): encerra a acumulação no próximo ponto seguro; o terminal é `done`.
    pub fn request_stop_and_save(&self) {
        self.stop.stop();
    }

    /// G-video: pausa ou retoma entre quadros do job de vídeo.
    pub fn request_pause(&self) {
        self.pause.pause();
    }

    pub fn request_resume(&self) {
        self.pause.resume();
    }

    /// Retira o quadro acumulado mais recente para o canal da prévia (profundidade 1).
    #[must_use]
    pub fn take_live_frame(&self) -> Option<LiveFrame> {
        self.live.take()
    }

    /// Aguarda o terminal natural e devolve também o `FrameGraph` quente (se houve handoff).
    #[must_use]
    pub fn finish_with_graph(mut self) -> (StillOutcome, Option<crate::frame_graph::FrameGraph>) {
        self.join_with_graph()
    }

    /// Aguarda o terminal natural.
    #[must_use]
    pub fn finish(mut self) -> StillOutcome {
        self.join_with_graph().0
    }

    /// Cancela e aguarda a thread (idempotente: cancelar de novo é sucesso).
    #[must_use]
    pub fn cancel(mut self) -> StillOutcome {
        self.cancel.cancel();
        self.join_with_graph().0
    }

    /// Como [`Self::cancel`], devolvendo também o `FrameGraph` quente. A prévia emprestou o grafo ao
    /// job; sem devolvê-lo ao cancelar a prévia ficava sem GPU para sempre (vista congelada).
    #[must_use]
    pub fn cancel_with_graph(mut self) -> (StillOutcome, Option<crate::frame_graph::FrameGraph>) {
        self.cancel.cancel();
        self.join_with_graph()
    }

    fn join_with_graph(&mut self) -> (StillOutcome, Option<crate::frame_graph::FrameGraph>) {
        let Some(handle) = self.handle.take() else {
            return (internal_failure(&self.job_id, self.re.as_deref(), "job sem thread"), None);
        };
        match handle.join() {
            Ok((outcome, graph)) => (outcome, graph),
            Err(_) => (internal_failure(&self.job_id, self.re.as_deref(), "a thread do job terminou com panic"), None),
        }
    }
}

impl Drop for ActiveJob {
    fn drop(&mut self) {
        if self.handle.is_some() {
            self.cancel.cancel();
            let _ = self.join_with_graph();
        }
    }
}

fn internal_failure(job_id: &str, re: Option<&str>, message: &str) -> StillOutcome {
    StillOutcome::Failed(Box::new(JobErrorMsg {
        envelope: Envelope {
            seq: None,
            id: Some(job_id.to_owned()),
            re: re.map(str::to_owned),
        },
        job_id: Some(job_id.to_owned()),
        phase: Some(Phase::new("error")),
        code: JobErrorCode::Internal,
        message: message.to_owned(),
        retryable: true,
        detail: None,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// M6: alocação recusada pela GPU é `out_of_memory` (retry com resolução menor), não
    /// `gpu_lost`; device perdido continua `gpu_lost`.
    #[test]
    fn falha_de_alocacao_vira_out_of_memory() {
        for message in [
            "wgpu error: Out of memory while allocating a 512 MiB buffer",
            "Device::create_buffer failed: OutOfMemory",
            "vram exhausted",
        ] {
            let error = StillError::from_gpu(message);
            assert_eq!(error.code(), JobErrorCode::OutOfMemory, "{message}");
            assert!(matches!(error, StillError::OutOfMemory(_)));
        }
        let lost = StillError::from_gpu("wgpu error: Device lost");
        assert_eq!(lost.code(), JobErrorCode::GpuLost);
        assert_eq!(StillError::from_gpu("sem adaptador wgpu").code(), JobErrorCode::GpuLost);
        // O `retryable` do wire segue a tabela; a distinção OOM × gpu_lost é o `code`.
        assert!(JobErrorCode::OutOfMemory.default_retryable(), "OOM aceita retry menor");
    }
}
