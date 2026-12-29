//! Orquestração do renderizador Hestia: frame graph, jobs e hosts.
//!
//! É o único crate que conhece todos os passes e o único que fala com o host
//! (`ARQUITETURA-RUST §2.4` regra 5). A lib é compartilhada pelo sidecar nativo
//! (feature `native`, padrão) e pelo worker web (feature `web`).
//!
//! - [`scene_channel`] — `scene.snapshot`/`scene.delta` como unidade lógica com blobs (`PROTOCOLO §1.5`);
//! - [`state`] — cena aplicada, cache por `mesh.hash` e deltas adiados durante job;
//! - [`buffer`] — fila limitada de deltas durante o job (8 / 64 MiB);
//! - [`dispatch`] — thread `control`: `seq`/`ack`, janela de 8, câmera 30 Hz, pins e fases;
//! - [`settings`] — settings sem clamp, `settingsHash` canônico e *last-wins*;
//! - [`overrides`] — overrides read-only, fora do snapshot e do hash;
//! - [`heartbeat`] — `ping` de 5 s independente de job.

pub mod atmosphere_link;
pub mod banco_fluidez_medidas;
pub mod banco_previa_medidas;
pub mod buffer;
pub mod caixas_mudanca;
#[cfg(feature = "native")]
pub mod captura_blocos;
pub mod captura_camadas;
#[cfg(feature = "native")]
pub mod capture_warmup;
pub mod cloud_occlusion;
pub mod ddgi_link;
pub mod dirty_scene;
pub mod dispatch;
#[cfg(feature = "native")]
pub mod fila_quadro;
#[cfg(feature = "native")]
pub mod fluidez_chaves;
pub mod frame_graph;
#[cfg(test)]
mod gi_cpu;
pub mod gi_link;
pub mod gi_plan;
pub mod ground;
pub mod hdri_env;
pub mod heartbeat;
pub mod ies_loader;
pub mod lamp_mesh;
#[cfg(feature = "native")]
pub mod nativo;
pub mod orcamento;
pub mod orcamento_quadro;
pub mod overrides;
pub mod params;
pub mod perfil_edicao;
pub mod perfil_etapas;
pub use render_core::parede_malha;
pub mod pick;
pub mod post_plan;
pub mod present;
pub mod recuperacao_gpu;
pub mod repouso;
pub mod rt_bvh_async;
pub mod scene_channel;
pub mod settings;
pub mod settings_class;
pub mod shadow_denoise_link;
pub mod sky_seen;
pub mod state;
mod state_malha;
pub mod video_reuse;
pub mod video_temporal;

#[cfg(feature = "native")]
pub mod textures;

#[cfg(feature = "native")]
pub mod auth;
#[cfg(feature = "native")]
pub mod bench;
#[cfg(feature = "native")]
pub mod embutido;
#[cfg(feature = "native")]
pub mod host;
#[cfg(feature = "native")]
pub mod job;
#[cfg(feature = "native")]
pub mod lifecycle;
#[cfg(feature = "native")]
pub mod log;
#[cfg(feature = "native")]
pub mod material_preview;
pub mod medida_quadro;
pub mod memoria_gpu;
pub mod movimento_leve;
#[cfg(feature = "native")]
pub mod preview;
#[cfg(feature = "native")]
pub mod preview_render;
#[cfg(feature = "native")]
pub mod security;
#[cfg(feature = "native")]
pub mod session;

#[cfg(feature = "native")]
pub use auth::AuthMode;
pub use buffer::{BufferPush, DeltaBuffer};
pub use dispatch::{CameraDecision, CameraGate, CameraPose, Dispatch, DispatchStats, Inbound, JobPins, LegacyKind, PinError, Sequencer, SessionPhase, Tick};
pub use heartbeat::{Heartbeat, HeartbeatAction};
pub use overrides::{parse_override, OverrideChange, OverrideStore};
pub use scene_channel::{resync_message, SceneChannel, SceneResponse};
pub use settings::{AppliedSettings, HostSettingsPacer, SettingsChange, SettingsState};
pub use settings_class::{classificar_settings, SettingsClass, SettingsRebuildReason};
pub use state::{mesh_bytes, used_hashes, web_state, ApplyError, ApplyOutcome, BlobSet, JobOutcome, SceneState};
