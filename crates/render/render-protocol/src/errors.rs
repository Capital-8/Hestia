//! Códigos e erros do perfil 1.2 (`PROTOCOLO §3.13`, `§7.1`).
//!
//! Há duas famílias: erro de protocolo/sessão (mensagem `error`, `fatal` decide se fecha a conexão) e
//! erro de job (`render.job.error`, sempre não fatal). Nenhum caminho desta crate faz `panic`: toda
//! recusa é um valor de erro com `code` + `message` curta.

use std::fmt;
use std::str::FromStr;

use serde::de::{self, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;

/// Código de erro de protocolo/sessão.
///
/// Os códigos do 1.1 continuam válidos (`PROTOCOLO §3.14`). Os específicos do 1.2 entram em
/// `PROTOCOLO §7.1`: `unsupported_contract`, `unsupported_feature`, `bad_blob`, `blob_timeout`,
/// `scene_too_large`, `delta_too_large` e `rate_limited`.
///
/// `invalid_settings` e `unsupported_feature` também nascem no payload de settings/job; quando a
/// recusa acontece na decodificação de uma mensagem de job, o chamador as entrega como
/// `render.job.error` (§7.1, camada de aplicação).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    BadFrame,
    UnknownType,
    UnsupportedVersion,
    BadManifest,
    NotHandshaken,
    PermissionDenied,
    BadRequest,
    OutOfOrder,
    Cancelled,
    AckTimeout,
    HeartbeatTimeout,
    ImagePayloadForbidden,
    Internal,
    AuthFailed,
    UnsupportedContract,
    UnsupportedFeature,
    BadBlob,
    BlobTimeout,
    SceneTooLarge,
    DeltaTooLarge,
    RateLimited,
    InvalidSettings,
    /// Código de nível de job (`render.job.error`) para recusas de resolução/feature que chegam
    /// pela borda de validação, como o `unsupported` de `SCHEMAS §2.3`.
    Unsupported,
    /// Caminho/nome de saída inválido (`SCHEMAS §2.3`, `PROTOCOLO §3.13`). A borda transforma em
    /// `render.job.error{code:"bad_output"}`; nunca é fatal para a sessão.
    BadOutput,
}

impl ErrorCode {
    /// Forma canônica no fio.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::BadFrame => "bad_frame",
            Self::UnknownType => "unknown_type",
            Self::UnsupportedVersion => "unsupported_version",
            Self::BadManifest => "bad_manifest",
            Self::NotHandshaken => "not_handshaken",
            Self::PermissionDenied => "permission_denied",
            Self::BadRequest => "bad_request",
            Self::OutOfOrder => "out_of_order",
            Self::Cancelled => "cancelled",
            Self::AckTimeout => "ack_timeout",
            Self::HeartbeatTimeout => "heartbeat_timeout",
            Self::ImagePayloadForbidden => "image_payload_forbidden",
            Self::Internal => "internal",
            Self::AuthFailed => "auth_failed",
            Self::UnsupportedContract => "unsupported_contract",
            Self::UnsupportedFeature => "unsupported_feature",
            Self::BadBlob => "bad_blob",
            Self::BlobTimeout => "blob_timeout",
            Self::SceneTooLarge => "scene_too_large",
            Self::DeltaTooLarge => "delta_too_large",
            Self::RateLimited => "rate_limited",
            Self::InvalidSettings => "invalid_settings",
            Self::Unsupported => "unsupported",
            Self::BadOutput => "bad_output",
        }
    }

    /// `true` quando o erro encerra a conexão (`PROTOCOLO §7.1`).
    pub fn is_fatal(self) -> bool {
        matches!(self, Self::BadFrame | Self::UnsupportedVersion | Self::OutOfOrder | Self::AuthFailed)
            || matches!(self, Self::SceneTooLarge | Self::DeltaTooLarge)
    }
}

impl fmt::Display for ErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for ErrorCode {
    type Err = ();

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Ok(match s {
            "bad_frame" => Self::BadFrame,
            "unknown_type" => Self::UnknownType,
            "unsupported_version" => Self::UnsupportedVersion,
            "bad_manifest" => Self::BadManifest,
            "not_handshaken" => Self::NotHandshaken,
            "permission_denied" => Self::PermissionDenied,
            "bad_request" => Self::BadRequest,
            "out_of_order" => Self::OutOfOrder,
            "cancelled" => Self::Cancelled,
            "ack_timeout" => Self::AckTimeout,
            "heartbeat_timeout" => Self::HeartbeatTimeout,
            "image_payload_forbidden" => Self::ImagePayloadForbidden,
            "internal" => Self::Internal,
            "auth_failed" => Self::AuthFailed,
            "unsupported_contract" => Self::UnsupportedContract,
            "unsupported_feature" => Self::UnsupportedFeature,
            "bad_blob" => Self::BadBlob,
            "blob_timeout" => Self::BlobTimeout,
            "scene_too_large" => Self::SceneTooLarge,
            "delta_too_large" => Self::DeltaTooLarge,
            "rate_limited" => Self::RateLimited,
            "invalid_settings" => Self::InvalidSettings,
            "unsupported" => Self::Unsupported,
            "bad_output" => Self::BadOutput,
            _ => return Err(()),
        })
    }
}

/// Erro de protocolo/sessão.
///
/// Serializa como o objeto de `error.error` (`code`, `message`, `fatal`, `detail?`). `seq`/`id`
/// ficam fora do fio (são correlação local para o receptor consumir o `ack` de uma mensagem
/// numerada que chegou bem formada mas com campos inválidos).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProtocolError {
    pub code: ErrorCode,
    pub message: String,
    pub fatal: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<Value>,
    #[serde(skip)]
    pub seq: Option<u32>,
    #[serde(skip)]
    pub id: Option<String>,
}

impl ProtocolError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            fatal: code.is_fatal(),
            detail: None,
            seq: None,
            id: None,
        }
    }

    pub fn bad_frame(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::BadFrame, message)
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::BadRequest, message)
    }

    pub fn bad_blob(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::BadBlob, message)
    }

    pub fn unknown_type(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::UnknownType, message)
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::PermissionDenied, message)
    }

    pub fn unsupported_version(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::UnsupportedVersion, message)
    }

    pub fn unsupported_contract(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::UnsupportedContract, message)
    }

    pub fn unsupported_feature(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::UnsupportedFeature, message)
    }

    pub fn invalid_settings(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidSettings, message)
    }

    pub fn bad_output(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::BadOutput, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, message)
    }

    pub fn image_payload_forbidden(path: &str) -> Self {
        Self::new(
            ErrorCode::ImagePayloadForbidden,
            format!("image payload is not a synchronization channel ({path})"),
        )
    }

    pub fn scene_too_large(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::SceneTooLarge, message)
    }

    pub fn delta_too_large(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::DeltaTooLarge, message)
    }

    pub fn with_detail(mut self, detail: Value) -> Self {
        self.detail = Some(detail);
        self
    }

    pub fn with_correlation(mut self, seq: Option<u32>, id: Option<String>) -> Self {
        self.seq = seq;
        self.id = id;
        self
    }
}

impl fmt::Display for ProtocolError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for ProtocolError {}

/// Código de `render.job.error` (`PROTOCOLO §3.13`).
///
/// É extensível: código desconhecido vira `other(texto)` e é apresentado como `internal`
/// (`PROTOCOLO §9.1 #6`), sem perder o texto original no fio de resposta.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum JobErrorCode {
    Io,
    OutOfMemory,
    InvalidSettings,
    InvalidScene,
    StaleScene,
    StaleCamera,
    StaleSettings,
    AssetMissing,
    AssetTooLarge,
    Busy,
    Unsupported,
    UnsupportedFeature,
    EncoderUnavailable,
    CodecUnavailable,
    FrameResolutionMismatch,
    PanoramaFailed,
    AudioUnsupported,
    GpuLost,
    Timeout,
    Cancelled,
    UnknownJob,
    BadOutput,
    Internal,
    Other(String),
}

impl JobErrorCode {
    /// Forma canônica no fio.
    pub fn as_str(&self) -> &str {
        match self {
            Self::Io => "io",
            Self::OutOfMemory => "out_of_memory",
            Self::InvalidSettings => "invalid_settings",
            Self::InvalidScene => "invalid_scene",
            Self::StaleScene => "stale_scene",
            Self::StaleCamera => "stale_camera",
            Self::StaleSettings => "stale_settings",
            Self::AssetMissing => "asset_missing",
            Self::AssetTooLarge => "asset_too_large",
            Self::Busy => "busy",
            Self::Unsupported => "unsupported",
            Self::UnsupportedFeature => "unsupported_feature",
            Self::EncoderUnavailable => "encoder_unavailable",
            Self::CodecUnavailable => "codec_unavailable",
            Self::FrameResolutionMismatch => "frame_resolution_mismatch",
            Self::PanoramaFailed => "panorama_failed",
            Self::AudioUnsupported => "audio_unsupported",
            Self::GpuLost => "gpu_lost",
            Self::Timeout => "timeout",
            Self::Cancelled => "cancelled",
            Self::UnknownJob => "unknown_job",
            Self::BadOutput => "bad_output",
            Self::Internal => "internal",
            Self::Other(s) => s,
        }
    }

    /// Dica de retry da tabela de `PROTOCOLO §3.13`. Código desconhecido é tratado como
    /// `internal` (retry com diagnóstico).
    pub fn default_retryable(&self) -> bool {
        match self {
            Self::InvalidSettings
            | Self::InvalidScene
            | Self::AssetTooLarge
            | Self::Unsupported
            | Self::UnsupportedFeature
            | Self::EncoderUnavailable
            | Self::FrameResolutionMismatch
            | Self::AudioUnsupported
            | Self::UnknownJob
            | Self::BadOutput => false,
            Self::Other(_) => true,
            _ => true,
        }
    }

    /// Código efetivo para a UI; desconhecido vira `internal` (`PROTOCOLO §9.1 #6`).
    pub fn effective(&self) -> Self {
        match self {
            Self::Other(_) => Self::Internal,
            other => other.clone(),
        }
    }
}

impl fmt::Display for JobErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for JobErrorCode {
    type Err = ();

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Ok(match s {
            "io" => Self::Io,
            "out_of_memory" => Self::OutOfMemory,
            "invalid_settings" => Self::InvalidSettings,
            "invalid_scene" => Self::InvalidScene,
            "stale_scene" => Self::StaleScene,
            "stale_camera" => Self::StaleCamera,
            "stale_settings" => Self::StaleSettings,
            "asset_missing" => Self::AssetMissing,
            "asset_too_large" => Self::AssetTooLarge,
            "busy" => Self::Busy,
            "unsupported" => Self::Unsupported,
            "unsupported_feature" => Self::UnsupportedFeature,
            "encoder_unavailable" => Self::EncoderUnavailable,
            "codec_unavailable" => Self::CodecUnavailable,
            "frame_resolution_mismatch" => Self::FrameResolutionMismatch,
            "panorama_failed" => Self::PanoramaFailed,
            "audio_unsupported" => Self::AudioUnsupported,
            "gpu_lost" => Self::GpuLost,
            "timeout" => Self::Timeout,
            "cancelled" => Self::Cancelled,
            "unknown_job" => Self::UnknownJob,
            "bad_output" => Self::BadOutput,
            "internal" => Self::Internal,
            other => Self::Other(other.to_owned()),
        })
    }
}

impl Serialize for JobErrorCode {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for JobErrorCode {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct CodeVisitor;

        impl Visitor<'_> for CodeVisitor {
            type Value = JobErrorCode;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("um código de render.job.error")
            }

            fn visit_str<E: de::Error>(self, value: &str) -> Result<Self::Value, E> {
                value.parse().map_err(|_| E::custom("código de erro inválido"))
            }
        }

        deserializer.deserialize_str(CodeVisitor)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codigos_de_job_batem_com_a_tabela() {
        for code in [
            JobErrorCode::Io,
            JobErrorCode::OutOfMemory,
            JobErrorCode::InvalidSettings,
            JobErrorCode::InvalidScene,
            JobErrorCode::StaleScene,
            JobErrorCode::StaleCamera,
            JobErrorCode::StaleSettings,
            JobErrorCode::AssetMissing,
            JobErrorCode::AssetTooLarge,
            JobErrorCode::Busy,
            JobErrorCode::Unsupported,
            JobErrorCode::UnsupportedFeature,
            JobErrorCode::EncoderUnavailable,
            JobErrorCode::CodecUnavailable,
            JobErrorCode::FrameResolutionMismatch,
            JobErrorCode::PanoramaFailed,
            JobErrorCode::AudioUnsupported,
            JobErrorCode::GpuLost,
            JobErrorCode::Timeout,
            JobErrorCode::Cancelled,
            JobErrorCode::UnknownJob,
            JobErrorCode::BadOutput,
            JobErrorCode::Internal,
        ] {
            let wire = code.as_str();
            let back: JobErrorCode = wire.parse().expect("código da tabela precisa voltar");
            assert_eq!(back, code);
        }
    }

    #[test]
    fn retryable_segue_a_tabela() {
        assert!(!JobErrorCode::InvalidSettings.default_retryable());
        assert!(!JobErrorCode::UnsupportedFeature.default_retryable());
        assert!(!JobErrorCode::BadOutput.default_retryable());
        assert!(JobErrorCode::Busy.default_retryable());
        assert!(JobErrorCode::Timeout.default_retryable());
        assert!(JobErrorCode::Cancelled.default_retryable());
    }

    #[test]
    fn codigo_desconhecido_preserva_o_texto() {
        let code: JobErrorCode = serde_json::from_str("\"future_code\"").expect("extensível");
        assert_eq!(code, JobErrorCode::Other("future_code".to_owned()));
        assert_eq!(serde_json::to_string(&code).unwrap(), "\"future_code\"");
    }
}
