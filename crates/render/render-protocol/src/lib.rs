//! Protocolo do renderizador Hestia (perfil 1.2).
//!
//! É a **única** definição Rust do protocolo. Não conhece regra de render, GPU nem caminho de
//! arquivo (`ARQUITETURA-RUST §2.3`). Nenhum tipo de `wgpu` pode aparecer aqui (§2.4 regra 6).
//!
//! - [`envelope`]: envelope, mensagens, decodificação endurecida e serialização canônica;
//! - [`hello`]: `hello`/`welcome`, blocos aditivos `texture`/`web`/`shm` e negociação;
//! - [`scene`]: `scene.snapshot`/`scene.delta`/`scene.resync` com blobs opcionais;
//! - [`render`]: `camera.update`, `render.settings.set`, job still e `render.job.*`;
//! - [`blob`]: cabeçalho binário de 32 B e remontagem BLAKE3;
//! - [`limits`]: limites por perfil validados antes de alocar;
//! - [`errors`]: códigos de `PROTOCOLO §3.13`/`§7.1`.
//!
//! Nada neste crate abre socket, lê arquivo, executa processo ou toca a GPU.

pub mod blob;
pub mod envelope;
pub mod errors;
pub mod hello;
pub mod limits;
pub mod params;
pub mod render;
pub mod scene;

pub use blob::{BlobHeader, BlobKind, BlobManifest, BlobReassembler, FLAG_LAST_CHUNK, HEADER_LEN, HEADER_MAGIC, HEADER_VERSION};
pub use envelope::{decode, decode_str, find_image_payload, AckMsg, ByeMsg, Envelope, ErrorMessage, Message, MessageKind, PingMsg, PongMsg};
pub use errors::{ErrorCode, JobErrorCode, ProtocolError};
pub use hello::{
    check_capability, negotiate_contract, negotiate_protocol, parse_contract, required_capabilities, required_capability, HelloMsg, HelloRender, MachineInfo,
    PreviewChannel, ProtocolRange, ProtocolVersion, WelcomeMsg, WelcomeRender,
};
pub use limits::ProtocolLimits;
pub use render::{
    AtmosphereSettings, Backend, Camera, CameraUpdateMsg, CapturePreset, EdgesSettings, EscolhaNivelMaquina, HighlightMode, IdleRefinementLevel,
    IdleRefinementSettings, JobAcceptedMsg, JobDoneMsg, JobErrorMsg, JobKind, JobProgressMsg, LayerFormat, NivelQualidade, OutputFile, OutputSpec, Phase,
    PickOrigem, PrepareStage, RenderCancelMsg, RenderHighlightSetMsg, RenderJobPauseMsg, RenderJobResumeMsg, RenderJobStopMsg, RenderMaterialPreviewMsg,
    RenderMaterialPreviewResultMsg, RenderPerfSetMsg, RenderPickMsg, RenderPickResultMsg, RenderPrepareStageMsg, RenderPreviewPauseMsg, RenderPreviewResumeMsg,
    RenderSettings, RenderStateMode, RenderStateMsg, RenderStatsMsg, RenderWarmupMsg, SettingsSetMsg, SharpnessSettings, Stats, StillFormat, StillRequest,
    StudioPreset, TextureSettings, TipoGpu, VideoKeyframe, VideoOutputSpec, VideoPath, VideoQualityMode, VideoRequest, VideoTransition, ViewportRectMsg,
    WarmupState, HIGHLIGHT_MAX_MATERIALS,
};
pub use scene::{ResyncReason, SceneDeltaMsg, SceneMaterialsUpdateMsg, SceneResyncMsg, SceneSnapshotMsg};
