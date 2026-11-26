//! Job de captura do sidecar nativo (`PLANO-F1` F1.11).
//!
//! Um job por instância (`PROTOCOLO §5.2` regra 1). A máquina de estados fica em
//! [`state`], o cancelamento idempotente em [`cancel`], a allowlist/escrita atômica em
//! [`output`] e a orquestração do still em [`still`]. A thread `control` só admite, acompanha
//! progresso e emite o terminal: GPU/encode/IO rodam numa thread própria, com o heartbeat
//! independente (`PROTOCOLO §6.2`).

pub mod cancel;
pub mod output;
pub mod state;
pub mod still;

use std::sync::mpsc::{self, Receiver};
use std::thread::JoinHandle;

use render_core::scene::SceneSnapshot;
use render_protocol::{Envelope, JobErrorCode, JobErrorMsg, Phase, StillRequest};

use crate::atmosphere_link::CloudPreviewSnapshot;

pub use cancel::CancelToken;
pub use output::{remove_part, write_png_cancellable, OutputPolicy, OutputTarget};
pub use state::{JobPhase, JobState, StateError};
pub use still::{preflight, run_still, GpuStillRenderer, StillOutcome, StillRenderer};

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
}

/// Job em execução (thread própria) e canal de progresso.
pub struct ActiveJob {
    job_id: String,
    re: Option<String>,
    cancel: CancelToken,
    progress: Receiver<JobProgressEvent>,
    handle: Option<JoinHandle<StillOutcome>>,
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
        preflight(&request, &policy)?;
        let job_id = request.job_id.clone();
        let re = request.envelope.id.clone();
        let cancel = CancelToken::new();
        let (sender, progress) = mpsc::channel();
        let worker_cancel = cancel.clone();
        let worker_job = job_id.clone();
        let handle = std::thread::Builder::new()
            .name(format!("hestia-still-{worker_job}"))
            .spawn(move || {
                let mut renderer = GpuStillRenderer::new(cloud_snapshot);
                run_still(&request, &scene, &policy, &mut renderer, &worker_cancel, &mut |state| {
                    let _ = sender.send(JobProgressEvent {
                        job_id: state.job_id().to_owned(),
                        phase: state.phase().as_str(),
                        fraction: state.fraction(),
                    });
                })
            })
            .map_err(|error| StillError::Internal(format!("não foi possível iniciar a thread do job: {error}")))?;
        Ok(Self {
            job_id,
            re,
            cancel,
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

    /// Aguarda o terminal natural.
    #[must_use]
    pub fn finish(mut self) -> StillOutcome {
        self.join()
    }

    /// Cancela e aguarda a thread (idempotente: cancelar de novo é sucesso).
    #[must_use]
    pub fn cancel(mut self) -> StillOutcome {
        self.cancel.cancel();
        self.join()
    }

    fn join(&mut self) -> StillOutcome {
        let Some(handle) = self.handle.take() else {
            return internal_failure(&self.job_id, self.re.as_deref(), "job sem thread");
        };
        match handle.join() {
            Ok(outcome) => outcome,
            Err(_) => internal_failure(&self.job_id, self.re.as_deref(), "a thread do job terminou com panic"),
        }
    }
}

impl Drop for ActiveJob {
    fn drop(&mut self) {
        if self.handle.is_some() {
            self.cancel.cancel();
            let _ = self.join();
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
