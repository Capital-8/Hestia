//! Envelope 1.2, decodificação endurecida e serialização canônica (`PROTOCOLO §1.1`, `§9.1`).
//!
//! O envelope é `{ "t", "seq"?, "id"?, "re"?, ... }`. A decodificação valida, nesta ordem:
//! tamanho do quadro → JSON → profundidade → tipo conhecido → limite de controle → payload de
//! imagem proibido → forma do payload → correlação. Mensagem inválida vira `bad_request`; o
//! decodificador nunca entra em `panic`.

use std::fmt;
use std::str::FromStr;

use serde::Deserializer as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::errors::{ErrorCode, ProtocolError};
use crate::hello::{HelloMsg, WelcomeMsg};
use crate::limits::{self, ProtocolLimits, MAX_JSON_DEPTH};
use crate::render::{
    CameraUpdateMsg, JobAcceptedMsg, JobDoneMsg, JobErrorMsg, JobProgressMsg, RenderCancelMsg, RenderHighlightSetMsg, RenderJobPauseMsg, RenderJobResumeMsg,
    RenderJobStopMsg, RenderMaterialPreviewMsg, RenderMaterialPreviewResultMsg, RenderPerfSetMsg, RenderPickMsg, RenderPickResultMsg, RenderPrepareStageMsg,
    RenderPreviewPauseMsg, RenderPreviewResumeMsg, RenderSettings, RenderStateMsg, RenderStatsMsg, RenderWarmupMsg, SettingsSetMsg, StillRequest, VideoRequest,
    ViewportRectMsg,
};
use crate::scene::{SceneDeltaMsg, SceneMaterialsUpdateMsg, SceneResyncMsg, SceneSnapshotMsg};

/// Campos de correlação do envelope.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Envelope {
    /// Contador crescente por remetente; ausente nos tipos transientes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seq: Option<u32>,
    /// Correlação de um pedido cancelável.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// `id` da mensagem respondida.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub re: Option<String>,
}

/// Tipo de mensagem do perfil 1.2.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum MessageKind {
    Hello,
    Welcome,
    SceneSnapshot,
    SceneDelta,
    SceneResync,
    SceneMaterialsUpdate,
    CameraUpdate,
    RenderSettingsSet,
    RenderPerfSet,
    RenderHighlightSet,
    RenderStillRequest,
    RenderVideoRequest,
    RenderCancel,
    RenderJobStop,
    RenderJobPause,
    RenderJobResume,
    RenderPreviewPause,
    RenderPreviewResume,
    RenderPick,
    RenderPickResult,
    RenderMaterialPreview,
    RenderMaterialPreviewResult,
    RenderPrepareStage,
    RenderWarmup,
    ViewportRect,
    RenderState,
    RenderStats,
    JobAccepted,
    JobProgress,
    JobDone,
    JobError,
    Ack,
    Ping,
    Pong,
    Bye,
    Error,
}

impl MessageKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Hello => "hello",
            Self::Welcome => "welcome",
            Self::SceneSnapshot => "scene.snapshot",
            Self::SceneDelta => "scene.delta",
            Self::SceneResync => "scene.resync",
            Self::SceneMaterialsUpdate => "scene.materials.update",
            Self::CameraUpdate => "camera.update",
            Self::RenderSettingsSet => "render.settings.set",
            Self::RenderPerfSet => "render.perf.set",
            Self::RenderHighlightSet => "render.highlight.set",
            Self::RenderStillRequest => "render.still.request",
            Self::RenderVideoRequest => "render.video.request",
            Self::RenderCancel => "render.cancel",
            Self::RenderJobStop => "render.job.stop",
            Self::RenderJobPause => "render.job.pause",
            Self::RenderJobResume => "render.job.resume",
            Self::RenderPreviewPause => "render.preview.pause",
            Self::RenderPreviewResume => "render.preview.resume",
            Self::RenderPick => "render.pick",
            Self::RenderPickResult => "render.pick.result",
            Self::RenderMaterialPreview => "render.materialPreview",
            Self::RenderMaterialPreviewResult => "render.materialPreview.result",
            Self::RenderPrepareStage => "render.prepare.stage",
            Self::RenderWarmup => "render.warmup",
            Self::ViewportRect => "viewport.rect",
            Self::RenderState => "render.state",
            Self::RenderStats => "render.stats",
            Self::JobAccepted => "render.job.accepted",
            Self::JobProgress => "render.job.progress",
            Self::JobDone => "render.job.done",
            Self::JobError => "render.job.error",
            Self::Ack => "ack",
            Self::Ping => "ping",
            Self::Pong => "pong",
            Self::Bye => "bye",
            Self::Error => "error",
        }
    }

    /// Mensagens de cena inline podem usar o limite maior de quadro (`PROTOCOLO §1.3`).
    pub fn is_scene(self) -> bool {
        matches!(self, Self::SceneSnapshot | Self::SceneDelta)
    }

    /// `true` quando a mensagem consome `seq` e exige `ack` (`PROTOCOLO §1.1`, `§1.6`).
    pub fn requires_ack(self) -> bool {
        !matches!(
            self,
            Self::JobProgress
                | Self::RenderPrepareStage
                | Self::RenderWarmup
                | Self::RenderState
                | Self::RenderStats
                | Self::Ack
                | Self::Ping
                | Self::Pong
                | Self::Bye
                | Self::Error
        )
    }

    pub fn is_transient(self) -> bool {
        matches!(
            self,
            Self::JobProgress | Self::RenderPrepareStage | Self::RenderWarmup | Self::RenderState | Self::RenderStats
        )
    }
}

impl fmt::Display for MessageKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for MessageKind {
    type Err = ();

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Ok(match value {
            "hello" => Self::Hello,
            "welcome" => Self::Welcome,
            "scene.snapshot" => Self::SceneSnapshot,
            "scene.delta" => Self::SceneDelta,
            "scene.resync" => Self::SceneResync,
            "scene.materials.update" => Self::SceneMaterialsUpdate,
            "camera.update" => Self::CameraUpdate,
            "render.settings.set" => Self::RenderSettingsSet,
            "render.perf.set" => Self::RenderPerfSet,
            "render.highlight.set" => Self::RenderHighlightSet,
            "render.still.request" => Self::RenderStillRequest,
            "render.video.request" => Self::RenderVideoRequest,
            "render.cancel" => Self::RenderCancel,
            "render.job.stop" => Self::RenderJobStop,
            "render.job.pause" => Self::RenderJobPause,
            "render.job.resume" => Self::RenderJobResume,
            "render.preview.pause" => Self::RenderPreviewPause,
            "render.preview.resume" => Self::RenderPreviewResume,
            "render.pick" => Self::RenderPick,
            "render.pick.result" => Self::RenderPickResult,
            "render.materialPreview" => Self::RenderMaterialPreview,
            "render.materialPreview.result" => Self::RenderMaterialPreviewResult,
            "render.prepare.stage" => Self::RenderPrepareStage,
            "render.warmup" => Self::RenderWarmup,
            "viewport.rect" => Self::ViewportRect,
            "render.state" => Self::RenderState,
            "render.stats" => Self::RenderStats,
            "render.job.accepted" => Self::JobAccepted,
            "render.job.progress" => Self::JobProgress,
            "render.job.done" => Self::JobDone,
            "render.job.error" => Self::JobError,
            "ack" => Self::Ack,
            "ping" => Self::Ping,
            "pong" => Self::Pong,
            "bye" => Self::Bye,
            "error" => Self::Error,
            _ => return Err(()),
        })
    }
}

/// `ack` do 1.1 (`{t:"ack", ack:n}`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AckMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub ack: u32,
}

/// `ping` do heartbeat.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PingMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub n: u32,
}

/// `pong` do heartbeat.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PongMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub n: u32,
}

/// `bye` (encerramento limpo).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ByeMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// `error` de protocolo/sessão.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ErrorMessage {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub error: ProtocolError,
}

/// Mensagem do perfil 1.2.
///
/// A enum carrega os tipos específicos; o `t` é o discriminante do fio. `large_enum_variant` é
/// esperado: o pedido de still é o maior payload e fica inline para que o `serde` preserve a forma
/// canônica sem `Box`/`flatten` extra.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t")]
pub enum Message {
    #[serde(rename = "hello")]
    Hello(HelloMsg),
    #[serde(rename = "welcome")]
    Welcome(WelcomeMsg),
    #[serde(rename = "scene.snapshot")]
    SceneSnapshot(SceneSnapshotMsg),
    #[serde(rename = "scene.delta")]
    SceneDelta(SceneDeltaMsg),
    #[serde(rename = "scene.resync")]
    SceneResync(SceneResyncMsg),
    #[serde(rename = "scene.materials.update")]
    SceneMaterialsUpdate(SceneMaterialsUpdateMsg),
    #[serde(rename = "camera.update")]
    CameraUpdate(CameraUpdateMsg),
    #[serde(rename = "render.settings.set")]
    SettingsSet(SettingsSetMsg),
    #[serde(rename = "render.perf.set")]
    RenderPerfSet(RenderPerfSetMsg),
    #[serde(rename = "render.highlight.set")]
    RenderHighlightSet(RenderHighlightSetMsg),
    #[serde(rename = "render.still.request")]
    StillRequest(StillRequest),
    #[serde(rename = "render.video.request")]
    VideoRequest(VideoRequest),
    #[serde(rename = "render.cancel")]
    RenderCancel(RenderCancelMsg),
    #[serde(rename = "render.job.stop")]
    JobStop(RenderJobStopMsg),
    #[serde(rename = "render.job.pause")]
    JobPause(RenderJobPauseMsg),
    #[serde(rename = "render.job.resume")]
    JobResume(RenderJobResumeMsg),
    #[serde(rename = "render.preview.pause")]
    PreviewPause(RenderPreviewPauseMsg),
    #[serde(rename = "render.preview.resume")]
    PreviewResume(RenderPreviewResumeMsg),
    #[serde(rename = "render.pick")]
    RenderPick(RenderPickMsg),
    #[serde(rename = "render.pick.result")]
    RenderPickResult(RenderPickResultMsg),
    #[serde(rename = "render.materialPreview")]
    RenderMaterialPreview(RenderMaterialPreviewMsg),
    #[serde(rename = "render.materialPreview.result")]
    RenderMaterialPreviewResult(RenderMaterialPreviewResultMsg),
    #[serde(rename = "render.prepare.stage")]
    RenderPrepareStage(RenderPrepareStageMsg),
    #[serde(rename = "render.warmup")]
    RenderWarmup(RenderWarmupMsg),
    #[serde(rename = "viewport.rect")]
    ViewportRect(ViewportRectMsg),
    #[serde(rename = "render.state")]
    RenderState(RenderStateMsg),
    #[serde(rename = "render.stats")]
    RenderStats(RenderStatsMsg),
    #[serde(rename = "render.job.accepted")]
    JobAccepted(JobAcceptedMsg),
    #[serde(rename = "render.job.progress")]
    JobProgress(JobProgressMsg),
    #[serde(rename = "render.job.done")]
    JobDone(JobDoneMsg),
    #[serde(rename = "render.job.error")]
    JobError(JobErrorMsg),
    #[serde(rename = "ack")]
    Ack(AckMsg),
    #[serde(rename = "ping")]
    Ping(PingMsg),
    #[serde(rename = "pong")]
    Pong(PongMsg),
    #[serde(rename = "bye")]
    Bye(ByeMsg),
    #[serde(rename = "error")]
    Error(ErrorMessage),
}

impl Message {
    pub fn kind(&self) -> MessageKind {
        match self {
            Self::Hello(_) => MessageKind::Hello,
            Self::Welcome(_) => MessageKind::Welcome,
            Self::SceneSnapshot(_) => MessageKind::SceneSnapshot,
            Self::SceneDelta(_) => MessageKind::SceneDelta,
            Self::SceneResync(_) => MessageKind::SceneResync,
            Self::SceneMaterialsUpdate(_) => MessageKind::SceneMaterialsUpdate,
            Self::CameraUpdate(_) => MessageKind::CameraUpdate,
            Self::SettingsSet(_) => MessageKind::RenderSettingsSet,
            Self::RenderPerfSet(_) => MessageKind::RenderPerfSet,
            Self::RenderHighlightSet(_) => MessageKind::RenderHighlightSet,
            Self::StillRequest(_) => MessageKind::RenderStillRequest,
            Self::VideoRequest(_) => MessageKind::RenderVideoRequest,
            Self::RenderCancel(_) => MessageKind::RenderCancel,
            Self::JobStop(_) => MessageKind::RenderJobStop,
            Self::JobPause(_) => MessageKind::RenderJobPause,
            Self::JobResume(_) => MessageKind::RenderJobResume,
            Self::PreviewPause(_) => MessageKind::RenderPreviewPause,
            Self::PreviewResume(_) => MessageKind::RenderPreviewResume,
            Self::RenderPick(_) => MessageKind::RenderPick,
            Self::RenderPickResult(_) => MessageKind::RenderPickResult,
            Self::RenderMaterialPreview(_) => MessageKind::RenderMaterialPreview,
            Self::RenderMaterialPreviewResult(_) => MessageKind::RenderMaterialPreviewResult,
            Self::RenderPrepareStage(_) => MessageKind::RenderPrepareStage,
            Self::RenderWarmup(_) => MessageKind::RenderWarmup,
            Self::ViewportRect(_) => MessageKind::ViewportRect,
            Self::RenderState(_) => MessageKind::RenderState,
            Self::RenderStats(_) => MessageKind::RenderStats,
            Self::JobAccepted(_) => MessageKind::JobAccepted,
            Self::JobProgress(_) => MessageKind::JobProgress,
            Self::JobDone(_) => MessageKind::JobDone,
            Self::JobError(_) => MessageKind::JobError,
            Self::Ack(_) => MessageKind::Ack,
            Self::Ping(_) => MessageKind::Ping,
            Self::Pong(_) => MessageKind::Pong,
            Self::Bye(_) => MessageKind::Bye,
            Self::Error(_) => MessageKind::Error,
        }
    }

    pub fn envelope(&self) -> &Envelope {
        match self {
            Self::Hello(m) => &m.envelope,
            Self::Welcome(m) => &m.envelope,
            Self::SceneSnapshot(m) => &m.envelope,
            Self::SceneDelta(m) => &m.envelope,
            Self::SceneResync(m) => &m.envelope,
            Self::SceneMaterialsUpdate(m) => &m.envelope,
            Self::CameraUpdate(m) => &m.envelope,
            Self::SettingsSet(m) => &m.envelope,
            Self::RenderPerfSet(m) => &m.envelope,
            Self::RenderHighlightSet(m) => &m.envelope,
            Self::StillRequest(m) => &m.envelope,
            Self::VideoRequest(m) => &m.envelope,
            Self::RenderCancel(m) => &m.envelope,
            Self::JobStop(m) => &m.envelope,
            Self::JobPause(m) => &m.envelope,
            Self::JobResume(m) => &m.envelope,
            Self::PreviewPause(m) => &m.envelope,
            Self::PreviewResume(m) => &m.envelope,
            Self::RenderPick(m) => &m.envelope,
            Self::RenderPickResult(m) => &m.envelope,
            Self::RenderMaterialPreview(m) => &m.envelope,
            Self::RenderMaterialPreviewResult(m) => &m.envelope,
            Self::RenderPrepareStage(m) => &m.envelope,
            Self::RenderWarmup(m) => &m.envelope,
            Self::ViewportRect(m) => &m.envelope,
            Self::RenderState(m) => &m.envelope,
            Self::RenderStats(m) => &m.envelope,
            Self::JobAccepted(m) => &m.envelope,
            Self::JobProgress(m) => &m.envelope,
            Self::JobDone(m) => &m.envelope,
            Self::JobError(m) => &m.envelope,
            Self::Ack(m) => &m.envelope,
            Self::Ping(m) => &m.envelope,
            Self::Pong(m) => &m.envelope,
            Self::Bye(m) => &m.envelope,
            Self::Error(m) => &m.envelope,
        }
    }

    pub fn envelope_mut(&mut self) -> &mut Envelope {
        match self {
            Self::Hello(m) => &mut m.envelope,
            Self::Welcome(m) => &mut m.envelope,
            Self::SceneSnapshot(m) => &mut m.envelope,
            Self::SceneDelta(m) => &mut m.envelope,
            Self::SceneResync(m) => &mut m.envelope,
            Self::SceneMaterialsUpdate(m) => &mut m.envelope,
            Self::CameraUpdate(m) => &mut m.envelope,
            Self::SettingsSet(m) => &mut m.envelope,
            Self::RenderPerfSet(m) => &mut m.envelope,
            Self::RenderHighlightSet(m) => &mut m.envelope,
            Self::StillRequest(m) => &mut m.envelope,
            Self::VideoRequest(m) => &mut m.envelope,
            Self::RenderCancel(m) => &mut m.envelope,
            Self::JobStop(m) => &mut m.envelope,
            Self::JobPause(m) => &mut m.envelope,
            Self::JobResume(m) => &mut m.envelope,
            Self::PreviewPause(m) => &mut m.envelope,
            Self::PreviewResume(m) => &mut m.envelope,
            Self::RenderPick(m) => &mut m.envelope,
            Self::RenderPickResult(m) => &mut m.envelope,
            Self::RenderMaterialPreview(m) => &mut m.envelope,
            Self::RenderMaterialPreviewResult(m) => &mut m.envelope,
            Self::RenderPrepareStage(m) => &mut m.envelope,
            Self::RenderWarmup(m) => &mut m.envelope,
            Self::ViewportRect(m) => &mut m.envelope,
            Self::RenderState(m) => &mut m.envelope,
            Self::RenderStats(m) => &mut m.envelope,
            Self::JobAccepted(m) => &mut m.envelope,
            Self::JobProgress(m) => &mut m.envelope,
            Self::JobDone(m) => &mut m.envelope,
            Self::JobError(m) => &mut m.envelope,
            Self::Ack(m) => &mut m.envelope,
            Self::Ping(m) => &mut m.envelope,
            Self::Pong(m) => &mut m.envelope,
            Self::Bye(m) => &mut m.envelope,
            Self::Error(m) => &mut m.envelope,
        }
    }

    pub fn seq(&self) -> Option<u32> {
        self.envelope().seq
    }

    pub fn id(&self) -> Option<&str> {
        self.envelope().id.as_deref()
    }

    /// Serializa de forma canônica: compacto, ordem de campos estável, sem `$schema`.
    pub fn encode_canonical(&self) -> Result<Vec<u8>, ProtocolError> {
        serde_json::to_vec(self).map_err(|err| ProtocolError::internal(format!("encode failed: {err}")))
    }

    /// Igual a [`Message::encode_canonical`] mas em texto.
    pub fn encode_canonical_string(&self) -> Result<String, ProtocolError> {
        serde_json::to_string(self).map_err(|err| ProtocolError::internal(format!("encode failed: {err}")))
    }

    /// Total de bytes de blob declarado pela mensagem de cena (0 fora de cena).
    pub fn scene_blob_bytes(&self) -> Option<(u64, bool)> {
        match self {
            Self::SceneSnapshot(msg) => Some((msg.blobs.as_deref().unwrap_or_default().iter().map(|b| b.byte_length).sum(), false)),
            Self::SceneDelta(msg) => Some((msg.blobs.as_deref().unwrap_or_default().iter().map(|b| b.byte_length).sum(), true)),
            _ => None,
        }
    }

    /// Valida capacidade contra a concessão do `welcome` (`PROTOCOLO §2.3`).
    pub fn check_capability(&self, granted: &[String]) -> Result<(), ProtocolError> {
        crate::hello::check_capability(self.kind(), granted)
    }

    /// Confere campos que dependem do `hello.render` anunciado (T-V1-051, metade Rust).
    pub fn validate_against_hello(&self, hello: &crate::hello::HelloRender) -> Result<(), ProtocolError> {
        match self {
            Self::StillRequest(request) => {
                if !request.output.layers.is_empty() {
                    crate::hello::require_feature(hello, "layers", "output.layers")?;
                }
                if request.output.object_id_map {
                    crate::hello::require_feature(hello, "objectIdMap", "output.objectIdMap")?;
                }
                if request.settings.quality.denoise {
                    crate::hello::require_feature(hello, "quality.denoise", "quality.denoise")?;
                }
                if let Some(web) = &hello.web {
                    let pixels = u64::from(request.output.width) * u64::from(request.output.height);
                    if request.output.width > web.max_still_dim || request.output.height > web.max_still_dim || pixels > u64::from(web.max_still_mp) * 1_000_000
                    {
                        return Err(ProtocolError::new(
                            ErrorCode::Unsupported,
                            "still resolution is above hello.render.web.maxStillDim/maxStillMp",
                        ));
                    }
                }
                Ok(())
            }
            Self::VideoRequest(request) => {
                crate::hello::require_feature(hello, "video", "render.video.request")?;
                if request.settings.quality.denoise {
                    crate::hello::require_feature(hello, "quality.denoise", "quality.denoise")?;
                }
                if let Some(web) = &hello.web {
                    let pixels = u64::from(request.output.width) * u64::from(request.output.height);
                    if request.output.width > web.max_still_dim || request.output.height > web.max_still_dim || pixels > u64::from(web.max_still_mp) * 1_000_000
                    {
                        return Err(ProtocolError::new(
                            ErrorCode::Unsupported,
                            "video resolution is above hello.render.web.maxStillDim/maxStillMp",
                        ));
                    }
                }
                Ok(())
            }
            _ => Ok(()),
        }
    }

    fn validate(&self, limits: &ProtocolLimits) -> Result<(), ProtocolError> {
        match self {
            Self::Hello(m) => m.validate(limits),
            Self::Welcome(m) => m.validate(),
            Self::SceneSnapshot(m) => m.validate(limits).map(|_| ()),
            Self::SceneDelta(m) => m.validate(limits).map(|_| ()),
            Self::SceneResync(m) => m.validate(),
            Self::SceneMaterialsUpdate(m) => m.validate(),
            Self::CameraUpdate(m) => m.validate(),
            Self::SettingsSet(m) => m.validate(),
            Self::RenderPerfSet(m) => m.validate(),
            Self::RenderHighlightSet(m) => m.validate(),
            Self::StillRequest(m) => m.validate(limits),
            Self::VideoRequest(m) => m.validate(limits),
            Self::RenderCancel(m) => m.validate(),
            Self::JobStop(m) => m.validate(),
            Self::JobPause(m) => m.validate(),
            Self::JobResume(m) => m.validate(),
            Self::PreviewPause(m) => m.validate(),
            Self::PreviewResume(m) => m.validate(),
            Self::RenderPick(m) => m.validate(),
            Self::RenderPickResult(m) => m.validate(),
            Self::RenderMaterialPreview(m) => m.validate(),
            Self::RenderMaterialPreviewResult(m) => m.validate(),
            Self::RenderPrepareStage(m) => m.validate(),
            Self::RenderWarmup(m) => m.validate(),
            Self::ViewportRect(m) => m.validate(),
            Self::RenderState(m) => m.validate(),
            Self::RenderStats(m) => m.validate(),
            Self::JobAccepted(m) => m.validate(),
            Self::JobProgress(m) => m.validate(),
            Self::JobDone(m) => m.validate(),
            Self::JobError(m) => m.validate(),
            Self::Ack(m) => {
                if m.ack == 0 {
                    Err(ProtocolError::bad_request("ack value is zero"))
                } else {
                    Ok(())
                }
            }
            Self::Ping(_) | Self::Pong(_) => Ok(()),
            Self::Bye(m) => {
                if m.reason.as_deref().is_some_and(|reason| reason.len() > 512) {
                    Err(ProtocolError::bad_request("bye.reason is too long"))
                } else {
                    Ok(())
                }
            }
            Self::Error(m) => {
                if m.error.message.is_empty() || m.error.message.len() > 4_096 {
                    Err(ProtocolError::bad_request("error.message is empty or too long"))
                } else {
                    Ok(())
                }
            }
        }
    }
}

/// Decodifica um quadro de texto (bytes UTF-8) do perfil 1.2.
///
/// Nenhum caminho faz `panic`; o frame é limitado antes do parse e a profundidade antes de
/// desserializar os tipos.
pub fn decode(frame: &[u8], limits: &ProtocolLimits) -> Result<Message, ProtocolError> {
    limits::check_text_frame(frame.len(), limits)?;
    // Acima do limite de controle, o tipo é lido por um scanner que descarta os valores sem
    // alocar o JSON inteiro; só cena inline pode chegar ao `Value` (`PROTOCOLO §1.7`).
    if frame.len() > limits.max_control_frame_bytes {
        match scan_message_type(frame)? {
            Some(type_name) if type_name == MessageKind::SceneSnapshot.as_str() || type_name == MessageKind::SceneDelta.as_str() => {}
            Some(_) | None => {
                return Err(ProtocolError::bad_frame(format!(
                    "control frame has {} bytes, above {}",
                    frame.len(),
                    limits.max_control_frame_bytes
                )));
            }
        }
    }
    let value: Value = serde_json::from_slice(frame).map_err(|err| ProtocolError::bad_frame(format!("invalid JSON: {err}")))?;
    decode_value(value, frame.len(), limits)
}

/// Lê só `t` do topo do objeto, descartando os demais valores sem materializar o JSON.
fn scan_message_type(frame: &[u8]) -> Result<Option<String>, ProtocolError> {
    struct TypeVisitor;

    impl<'de> serde::de::Visitor<'de> for TypeVisitor {
        type Value = Option<String>;

        fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            formatter.write_str("um objeto de envelope")
        }

        fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
            let mut found = None;
            while let Some(key) = map.next_key::<String>()? {
                if key == "t" && found.is_none() {
                    found = Some(map.next_value::<String>()?);
                } else {
                    map.next_value::<serde::de::IgnoredAny>()?;
                }
            }
            Ok(found)
        }
    }

    let mut deserializer = serde_json::Deserializer::from_slice(frame);
    match deserializer.deserialize_map(TypeVisitor) {
        Ok(value) => Ok(value),
        Err(err) => Err(ProtocolError::bad_frame(format!("invalid JSON: {err}"))),
    }
}

/// Conveniência para quadros `&str`.
pub fn decode_str(frame: &str, limits: &ProtocolLimits) -> Result<Message, ProtocolError> {
    decode(frame.as_bytes(), limits)
}

fn decode_value(value: Value, json_len: usize, limits: &ProtocolLimits) -> Result<Message, ProtocolError> {
    if limits::json_depth_exceeds(&value, limits.max_json_depth) {
        return Err(ProtocolError::bad_frame(format!("JSON depth above {}", limits.max_json_depth)));
    }
    let object = value.as_object().ok_or_else(|| ProtocolError::bad_frame("frame is not a JSON object"))?;
    let type_name = object
        .get("t")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| ProtocolError::bad_frame("envelope has no string 't'"))?;
    let kind = MessageKind::from_str(&type_name).map_err(|_| ProtocolError::unknown_type(format!("unknown message type {}", preview(&type_name))))?;

    let seq = object.get("seq").and_then(Value::as_u64).and_then(|n| u32::try_from(n).ok());
    let id = object.get("id").and_then(Value::as_str).map(str::to_owned);
    let correlate = |err: ProtocolError| err.with_correlation(seq, id.clone());

    if !kind.is_scene() {
        limits::check_control_frame(json_len, limits).map_err(correlate)?;
    }

    if let Some(path) = find_image_payload_for_kind(kind, &value) {
        return Err(correlate(ProtocolError::image_payload_forbidden(&path)));
    }

    // T-V1-006: `output` só no pedido, `outputs[]` só no resultado.
    if matches!(kind, MessageKind::RenderStillRequest | MessageKind::RenderVideoRequest) && object.contains_key("outputs") {
        return Err(correlate(ProtocolError::bad_request(format!("{type_name} must not carry outputs[]"))));
    }
    if kind == MessageKind::JobDone && object.contains_key("output") {
        return Err(correlate(ProtocolError::bad_request("render.job.done must not carry output")));
    }
    // `jpeg`/`webp` são formatos v2: recusa explícita, nunca fallback silencioso.
    if kind == MessageKind::RenderStillRequest {
        if let Some(formats) = object.get("output").and_then(|output| output.get("formats")).and_then(Value::as_array) {
            if formats.iter().any(|format| matches!(format.as_str(), Some("jpeg" | "webp"))) {
                return Err(correlate(ProtocolError::new(ErrorCode::Unsupported, "output.formats jpeg/webp are v2")));
            }
        }
    }

    // Settings são validados como objeto próprio: tipo/faixa/NaN⇒ invalid_settings (T-V1-009),
    // sem contaminar o erro de outros campos do pedido.
    if matches!(
        kind,
        MessageKind::RenderSettingsSet | MessageKind::RenderStillRequest | MessageKind::RenderVideoRequest
    ) {
        let Some(settings) = object.get("settings") else {
            return Err(correlate(ProtocolError::bad_request(format!("{type_name} requires settings"))));
        };
        let settings: RenderSettings =
            serde_json::from_value(settings.clone()).map_err(|err| correlate(ProtocolError::invalid_settings(format!("settings: {err}"))))?;
        settings.validate().map_err(correlate)?;
    }

    let message: Message = serde_json::from_value(value).map_err(|err| correlate(ProtocolError::bad_request(format!("{type_name}: {err}"))))?;
    message.validate(limits).map_err(correlate)?;

    let envelope = message.envelope();
    if let Some(seq) = envelope.seq {
        if seq == 0 {
            return Err(correlate(ProtocolError::bad_request("seq must be >= 1")));
        }
    }
    if message.kind().requires_ack() && envelope.seq.is_none() {
        return Err(correlate(ProtocolError::bad_request(format!("{} requires seq", message.kind()))));
    }
    if let Some(id) = &envelope.id {
        if id.is_empty() || id.chars().count() > 64 {
            return Err(correlate(ProtocolError::bad_request("id must be 1..=64 characters")));
        }
    }
    if let Some((blob_bytes, is_delta)) = message.scene_blob_bytes() {
        limits::check_scene_total(json_len, blob_bytes, is_delta, limits).map_err(correlate)?;
    }
    Ok(message)
}

fn preview(value: &str) -> String {
    value.chars().take(40).collect()
}

const IMAGE_KEY_HINT: &[&str] = &["png", "jpeg", "jpg", "webp", "image", "frame", "pixels", "bitmap", "screenshot"];

/// Procura chave/valor de imagem em qualquer ponto do JSON (`PROTOCOLO §1.1`, T-V1-010).
///
/// Não abandona arrays (nem os que começam com número): só os escalares numéricos são pulados,
/// sem alocar caminho, porque geometria não carrega payload de imagem. Objetos e arrays são
/// varridos em qualquer profundidade; a profundidade já foi limitada a 32.
pub fn find_image_payload(value: &Value) -> Option<String> {
    find_image_payload_inner(value, false)
}

/// Igual a [`find_image_payload`], mas permite `frame`/`totalFrames` **numéricos** no progresso
/// de vídeo (`PROTOCOLO §3.10`); `data:image/*` e `frame` textual continuam proibidos.
fn find_image_payload_for_kind(kind: MessageKind, value: &Value) -> Option<String> {
    find_image_payload_inner(value, kind == MessageKind::JobProgress)
}

fn find_image_payload_inner(value: &Value, allow_progress_frame: bool) -> Option<String> {
    fn walk(value: &Value, path: &str, depth: usize, allow_progress_frame: bool) -> Option<String> {
        if depth > MAX_JSON_DEPTH {
            return None;
        }
        match value {
            Value::String(text) => {
                if text.as_bytes().get(..11).is_some_and(|prefix| prefix.eq_ignore_ascii_case(b"data:image/")) {
                    Some(path.to_owned())
                } else {
                    None
                }
            }
            Value::Array(items) => items.iter().enumerate().find_map(|(index, item)| {
                // Escalar numérico (geometria) não pode esconder um objeto irmão.
                if item.is_number() {
                    return None;
                }
                walk(item, &format!("{path}[{index}]"), depth + 1, allow_progress_frame)
            }),
            Value::Object(map) => {
                for (key, item) in map {
                    let is_image_key = IMAGE_KEY_HINT.iter().any(|hint| key.eq_ignore_ascii_case(hint));
                    let is_progress_frame = allow_progress_frame && key.eq_ignore_ascii_case("frame") && item.is_number();
                    if is_image_key && !is_progress_frame {
                        return Some(format!("{path}.{key}"));
                    }
                    if let Some(found) = walk(item, &format!("{path}.{key}"), depth + 1, allow_progress_frame) {
                        return Some(found);
                    }
                }
                None
            }
            _ => None,
        }
    }
    walk(value, "$", 1, allow_progress_frame)
}
