//! Dispatch da thread `control`: numeração/`ack`, janela de 8, câmera 30 Hz, settings,
//! overrides, pins de job e transição para `preview`
//! (`PLANO-F1 F1.7`, `PROTOCOLO §3/§6`, `ARQUITETURA-RUST §3.4/§6.1`).
//!
//! A thread `control` é a única que lê/escreve o WebSocket, faz o handshake, confere `seq`,
//! responde `ack`, emite `ping` e decide o que o backend aplica. Ela **não** desenha nem espera
//! GPU/IO (a cena pesada é da F1.4; jobs/encode são F1.11/F5). Por isso este módulo é puro estado:
//! não abre socket, não bloqueia e recebe o instante (`now_ms`) de quem chama — o que torna as
//! regras de tempo (30 Hz, 5 s, 120 s) testáveis sem dormir.
//!
//! ## Regras que moram aqui
//!
//! - **Janela de 8** (§1.7/§6.2): no máximo 8 mensagens numeradas nossas sem `ack`. O excedente
//!   entra numa fila e só sai quando um `ack` libera espaço — nunca descarta `resync`/terminal.
//! - **Câmera** (§3.4/§6.1): `cameraRev` monotônico; poses dentro de 1/30 s viram uma só
//!   (*latest-wins*). A mais nova é aplicada no próximo tique; a antiga é ignorada, não enfileirada.
//! - **Settings** (§3.5/§6.1): aplica o último `settingsRev` válido; rev menor/igual é ignorado.
//!   Settings inválido não altera o estado (sem clamp).
//! - **Overrides** (§3.14): mapa separado da cena; não toca snapshot, revisão nem hash.
//! - **Preview**: só depois da primeira cena **e** do primeiro settings aplicados.
//! - **Pins** (§3.6/§3.13): `stale_scene`/`stale_camera`/`stale_settings`/`busy` sem enfileirar.

use std::collections::{BTreeMap, VecDeque};

use render_protocol::hello::CameraMode;
use render_protocol::limits::MAX_CONTROL_IN_FLIGHT;
use render_protocol::render::CameraOrigin;
use render_protocol::{Camera, CameraUpdateMsg, EscolhaNivelMaquina, ProtocolError, RenderSettings, ResyncReason};
use serde_json::Value;

use crate::heartbeat::{Heartbeat, HeartbeatAction};
use crate::overrides::{OverrideChange, OverrideStore};
use crate::params::ACK_TIMEOUT_MS;
use crate::scene_channel::{SceneChannel, SceneResponse};
use crate::settings::{SettingsChange, SettingsState};
use crate::state::{JobOutcome, SceneState};

/// Fase interna da sessão. `Preview` não implica canal de prévia pronto (F1.9): significa que o
/// primeiro frame já tem cena **e** settings para desenhar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionPhase {
    AwaitingScene,
    AwaitingSettings,
    Preview,
}

impl SessionPhase {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::AwaitingScene => "awaiting_scene",
            Self::AwaitingSettings => "awaiting_settings",
            Self::Preview => "preview",
        }
    }
}

// ---------------------------------------------------------------------------
// Numeração, ack e janela
// ---------------------------------------------------------------------------

/// Resultado de uma mensagem numerada recebida.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Inbound {
    /// Em ordem; consome `seq` e exige `ack` quando o dispatch terminar.
    Fresh { seq: u32 },
    /// Já vista: reconfirma o `ack` e não reprocessa.
    Duplicate { seq: u32 },
    /// Transiente (sem `seq`/`ack`).
    Transient,
}

/// Contador de `seq`, janela de 8 e timeout de `ack` (`PROTOCOLO §1.1/§1.7/§6.2`).
#[derive(Debug)]
pub struct Sequencer {
    next_seq: u32,
    last_rx: u32,
    in_flight: BTreeMap<u32, u64>,
    queued: VecDeque<Value>,
    window: usize,
}

impl Sequencer {
    #[must_use]
    pub fn new(window: usize) -> Self {
        Self {
            next_seq: 1,
            last_rx: 0,
            in_flight: BTreeMap::new(),
            queued: VecDeque::new(),
            window: window.max(1),
        }
    }

    #[must_use]
    pub fn last_rx(&self) -> u32 {
        self.last_rx
    }

    #[must_use]
    pub fn in_flight(&self) -> usize {
        self.in_flight.len()
    }

    #[must_use]
    pub fn queued(&self) -> usize {
        self.queued.len()
    }

    #[must_use]
    pub fn window(&self) -> usize {
        self.window
    }

    /// Numera e enfileira; devolve o que pode ser escrito agora (o próprio valor ou nada, quando
    /// a janela está cheia). O `seq` é atribuído na ordem de criação, não na de envio.
    pub fn push(&mut self, mut value: Value, now_ms: u64) -> Vec<Value> {
        let seq = self.next_seq;
        self.next_seq = self.next_seq.saturating_add(1);
        value["seq"] = Value::from(seq);
        self.queued.push_back(value);
        self.flush(now_ms)
    }

    /// Escreve da fila até a janela encher. Chamado depois de cada `ack`.
    pub fn flush(&mut self, now_ms: u64) -> Vec<Value> {
        let mut out = Vec::new();
        while self.in_flight.len() < self.window {
            let Some(value) = self.queued.pop_front() else {
                break;
            };
            if let Some(seq) = value["seq"].as_u64().and_then(|n| u32::try_from(n).ok()) {
                self.in_flight.insert(seq, now_ms);
                out.push(value);
            }
        }
        out
    }

    /// Remove do voo; `false` quando o `ack` não corresponde a nada pendente.
    pub fn acknowledge(&mut self, ack: u32) -> bool {
        self.in_flight.remove(&ack).is_some()
    }

    /// Primeiro `seq` nosso sem `ack` além do timeout.
    #[must_use]
    pub fn expired(&self, now_ms: u64, timeout_ms: u64) -> Option<u32> {
        self.in_flight
            .iter()
            .find(|(_, sent)| now_ms.saturating_sub(**sent) > timeout_ms)
            .map(|(seq, _)| *seq)
    }

    /// Confere a ordem do `seq` de entrada (`PROTOCOLO §1.1/§6.2`). Salto é fatal; duplicata só
    /// reconfirma. Cena com blobs continua sendo acked pelo canal **depois** dos chunks (§1.5).
    pub fn accept(&mut self, seq: Option<u32>, numbered: bool) -> Result<Inbound, ProtocolError> {
        if !numbered {
            return Ok(Inbound::Transient);
        }
        let Some(seq) = seq else {
            return Err(ProtocolError::bad_request("numbered message without seq"));
        };
        if seq <= self.last_rx {
            return Ok(Inbound::Duplicate { seq });
        }
        if seq != self.last_rx + 1 {
            return Err(ProtocolError::new(
                render_protocol::ErrorCode::OutOfOrder,
                format!("seq {seq} after {}", self.last_rx),
            ));
        }
        self.last_rx = seq;
        Ok(Inbound::Fresh { seq })
    }
}

impl Default for Sequencer {
    fn default() -> Self {
        Self::new(MAX_CONTROL_IN_FLIGHT)
    }
}

// ---------------------------------------------------------------------------
// Câmera 30 Hz
// ---------------------------------------------------------------------------

/// Pose aceita pelo portão de câmera.
#[derive(Debug, Clone, PartialEq)]
pub struct CameraPose {
    pub revision: u32,
    pub camera: Camera,
}

/// O que fazer com um `camera.update` (`PROTOCOLO §3.4`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CameraDecision {
    /// Aplicada agora (respeitando 30 Hz).
    Applied { revision: u32 },
    /// Guardada como a mais nova; aplica no próximo tique (60 Hz → 30 Hz).
    Coalesced { revision: u32 },
    /// `cameraRev ≤` o último aplicado/pendente; ignorada, nunca enfileirada.
    Ignored { revision: u32, applied: u32 },
    /// `origin:"plugin"` em `follow-hestia`: o plugin não dirige a câmera.
    RejectedOrigin,
}

/// Portão *latest-wins* de 30 Hz.
#[derive(Debug)]
pub struct CameraGate {
    interval_us: u64,
    next_apply_us: u64,
    last_rev: u32,
    last: Option<CameraPose>,
    pending: Option<CameraPose>,
    applied: u64,
    coalesced: u64,
    ignored: u64,
}

impl Default for CameraGate {
    fn default() -> Self {
        Self::new(render_protocol::limits::CAMERA_MAX_HZ)
    }
}

impl CameraGate {
    #[must_use]
    pub fn new(max_hz: u32) -> Self {
        let max_hz = max_hz.max(1);
        Self {
            interval_us: 1_000_000 / u64::from(max_hz),
            next_apply_us: 0,
            last_rev: 0,
            last: None,
            pending: None,
            applied: 0,
            coalesced: 0,
            ignored: 0,
        }
    }

    /// Recebe uma pose. Não aplica duas dentro de `1/max_hz`; guarda só a mais nova.
    pub fn offer(&mut self, revision: u32, camera: Camera, now_ms: u64) -> CameraDecision {
        if Some(revision) <= self.last.as_ref().map(|pose| pose.revision) {
            let applied = self.last_rev;
            self.ignored = self.ignored.saturating_add(1);
            return CameraDecision::Ignored { revision, applied };
        }
        if let Some(pending) = &self.pending {
            if revision <= pending.revision {
                let applied = pending.revision;
                self.ignored = self.ignored.saturating_add(1);
                return CameraDecision::Ignored { revision, applied };
            }
        }
        let now_us = now_ms.saturating_mul(1_000);
        if now_us >= self.next_apply_us {
            self.apply(CameraPose { revision, camera }, now_us);
            return CameraDecision::Applied { revision };
        }
        self.pending = Some(CameraPose { revision, camera });
        self.coalesced = self.coalesced.saturating_add(1);
        CameraDecision::Coalesced { revision }
    }

    /// Aplica imediatamente uma pose de prioridade (canal nativo direto), descartando qualquer
    /// pendente anterior. Retorna `false` se a revisão não superar a já aceita.
    pub fn apply_priority(&mut self, revision: u32, camera: Camera, now_ms: u64) -> bool {
        if revision <= self.accepted_revision() {
            self.ignored = self.ignored.saturating_add(1);
            return false;
        }
        self.apply(CameraPose { revision, camera }, now_ms.saturating_mul(1_000));
        true
    }

    /// Aplica a pose pendente quando a janela de 30 Hz vence. Chamado a cada tique do controle.
    pub fn poll(&mut self, now_ms: u64) -> Option<CameraPose> {
        let now_us = now_ms.saturating_mul(1_000);
        if now_us < self.next_apply_us {
            return None;
        }
        let pose = self.pending.take()?;
        self.apply(pose.clone(), now_us);
        Some(pose)
    }

    fn apply(&mut self, pose: CameraPose, now_us: u64) {
        let candidate = self.next_apply_us.saturating_add(self.interval_us);
        // Um salto de tempo não pode virar rajada: o próximo só libera depois de um intervalo.
        self.next_apply_us = if candidate < now_us {
            now_us.saturating_add(self.interval_us)
        } else {
            candidate
        };
        // Uma pose aplicada descarta a pendente mais antiga: *latest-wins* também aqui.
        self.pending = None;
        self.last_rev = pose.revision;
        self.last = Some(pose);
        self.applied = self.applied.saturating_add(1);
    }

    #[must_use]
    pub fn last(&self) -> Option<&CameraPose> {
        self.last.as_ref()
    }

    /// Última pose **aplicada** — a que o frame da prévia deve usar.
    ///
    /// A pendente (`poll`) entra no próximo tique de 30 Hz; ler `pending` aqui renderizaria uma
    /// pose que a câmera da sessão ainda não aceitou. Sem pose nenhuma, o chamador usa a câmera do
    /// snapshot (`SceneState::camera`).
    #[must_use]
    pub fn pose(&self) -> Option<&CameraPose> {
        self.last.as_ref()
    }

    /// Pose mais recente já recebida (pendente coalescida ou última aplicada). Usada pela política
    /// sem fila para evitar esperar um ciclo extra do portão quando o renderizador já está livre.
    #[must_use]
    pub fn latest_pose(&self) -> Option<&CameraPose> {
        self.pending.as_ref().or(self.last.as_ref())
    }

    #[must_use]
    pub fn pending(&self) -> Option<&CameraPose> {
        self.pending.as_ref()
    }

    #[must_use]
    pub fn applied_count(&self) -> u64 {
        self.applied
    }

    #[must_use]
    pub fn coalesced_count(&self) -> u64 {
        self.coalesced
    }

    #[must_use]
    pub fn ignored_count(&self) -> u64 {
        self.ignored
    }

    #[must_use]
    pub fn max_hz(&self) -> u32 {
        u32::try_from(1_000_000 / self.interval_us).unwrap_or(30)
    }

    /// Instante (no relógio da conexão corrente) em que a próxima pose pode ser aplicada.
    #[must_use]
    pub fn next_apply_us(&self) -> u64 {
        self.next_apply_us
    }

    /// Descarta a pose pendente de uma conexão que caiu; a última aplicada continua.
    pub fn drop_pending(&mut self) {
        self.pending = None;
    }

    /// Rebasa o relógio do portão na reconexão (`session.rs` recomeça o relógio do `Peer` em 0).
    ///
    /// `next_apply_us` guarda o instante da última aplicação **no relógio da conexão anterior**;
    /// sem rebasar, toda pose da conexão nova cai em [`CameraDecision::Coalesced`] até o uptime
    /// antigo vencer (uma sessão de 10 min congelaria a câmera por 10 min). A pose aplicada
    /// (`last`/`last_rev`) é preservada; a pendente é descartada porque o `cameraRev` dela ainda
    /// pode ser reenviado pelo host.
    pub fn rebase(&mut self, now_ms: u64) {
        self.pending = None;
        self.next_apply_us = now_ms.saturating_mul(1_000);
    }

    /// Revisão aceita mais alta: a aplicada ou a pendente (a pendente já foi aceita pelo portão).
    #[must_use]
    pub fn accepted_revision(&self) -> u32 {
        let applied = self.last.as_ref().map_or(0, |pose| pose.revision);
        self.pending.as_ref().map_or(applied, |pose| pose.revision.max(applied))
    }

    /// `cameraRev` que o portão já aceitou — aplicado **ou** pendente (`M3`: o pin não pode
    /// devolver `stale_camera` para uma pose que o backend aceitou e vai aplicar no próximo tique).
    #[must_use]
    pub fn accepts_revision(&self, revision: u32) -> bool {
        self.last.as_ref().is_some_and(|pose| pose.revision == revision) || self.pending.as_ref().is_some_and(|pose| pose.revision == revision)
    }
}

// ---------------------------------------------------------------------------
// Pins de job
// ---------------------------------------------------------------------------

/// Pins de um `render.*.request` (`PROTOCOLO §3.6`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JobPins<'a> {
    pub scene_revision: u64,
    pub camera_rev: Option<u32>,
    pub settings_rev: Option<u32>,
    pub settings_hash: Option<&'a str>,
}

/// Recusa de pin, mapeada para `render.job.error` sem começar a renderizar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PinError {
    Busy,
    StaleScene {
        applied: u64,
        requested: u64,
    },
    StaleCamera {
        applied: u32,
        requested: u32,
    },
    StaleSettings {
        applied: u32,
        requested: u32,
    },
    /// `settingsHash` não casa com o canônico: `bad_request`, não `stale_settings`.
    SettingsHash,
}

impl PinError {
    /// Código de `PROTOCOLO §3.13`.
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Busy => "busy",
            Self::StaleScene { .. } => "stale_scene",
            Self::StaleCamera { .. } => "stale_camera",
            Self::StaleSettings { .. } => "stale_settings",
            Self::SettingsHash => "bad_request",
        }
    }

    #[must_use]
    pub const fn retryable(&self) -> bool {
        !matches!(self, Self::SettingsHash)
    }

    #[must_use]
    pub fn detail(&self) -> Value {
        match self {
            Self::Busy => serde_json::json!({ "jobActive": true }),
            Self::StaleScene { applied, requested } => serde_json::json!({ "applied": applied, "requested": requested }),
            Self::StaleCamera { applied, requested } | Self::StaleSettings { applied, requested } => {
                serde_json::json!({ "applied": applied, "requested": requested })
            }
            Self::SettingsHash => serde_json::json!({ "reason": "settingsHash mismatch" }),
        }
    }
}

// ---------------------------------------------------------------------------
// Mensagens 1.1 reaproveitadas
// ---------------------------------------------------------------------------

/// Tipos do 1.1 que o perfil 1.2 reaproveita (`PROTOCOLO §3.14`). Eles não estão no enum de
/// mensagens do 1.2 e são despachados a partir do JSON cru.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LegacyKind {
    OverridesSet,
    OverridesClear,
    OverridesState,
    CameraModeSet,
    CameraMode,
    CameraSet,
    Cancel,
    EventConnection,
    Other,
}

impl LegacyKind {
    #[must_use]
    pub fn parse(type_name: &str) -> Self {
        match type_name {
            "overrides.set" => Self::OverridesSet,
            "overrides.clear" => Self::OverridesClear,
            "overrides.state" => Self::OverridesState,
            "camera.mode.set" => Self::CameraModeSet,
            "camera.mode" => Self::CameraMode,
            "camera.set" => Self::CameraSet,
            "cancel" => Self::Cancel,
            "event.connection" => Self::EventConnection,
            _ => Self::Other,
        }
    }

    /// Todos os tipos desta enum, exceto `Other`, são numerados no 1.1. `camera.mode` e
    /// `event.connection` são notificações: se trouxerem `seq`, ele é consumido, mas **não**
    /// geram `ack` (`L4`).
    #[must_use]
    pub fn is_legacy(self) -> bool {
        self != Self::Other
    }

    /// Pedidos numerados que o receptor precisa confirmar com `ack`.
    #[must_use]
    pub fn requires_ack(self) -> bool {
        matches!(
            self,
            Self::OverridesSet | Self::OverridesClear | Self::OverridesState | Self::CameraModeSet | Self::CameraSet | Self::Cancel
        )
    }
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

/// Contadores observáveis (log/teste); não são contrato de fio.
#[derive(Debug, Default, Clone, Copy)]
pub struct DispatchStats {
    pub scenes_applied: u64,
    pub scenes_buffered: u64,
    pub settings_applied: u64,
    pub settings_ignored: u64,
    /// W72: mudanças aplicadas que só trocaram uniformes (sem rebuild).
    pub settings_uniform: u64,
    /// W72: mudanças aplicadas que pediram rebuild (atmosfera, sombra, preset…).
    pub settings_rebuild: u64,
    pub overrides_applied: u64,
    pub overrides_rejected: u64,
    pub camera_applied: u64,
    pub camera_coalesced: u64,
    pub camera_ignored: u64,
    /// Avisos de cena da última aplicação (op ignorada, terreno ausente, AABB recomputado).
    pub scene_warnings: u64,
}

/// Um tique do controle.
#[derive(Debug)]
pub struct Tick {
    pub heartbeat: Option<HeartbeatAction>,
    pub scene: Option<SceneResponse>,
    pub camera: Option<CameraPose>,
    pub ack_timeout: Option<u32>,
}

/// Destaque de material pedido pelo conta-gotas (`render.highlight.set`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HighlightState {
    pub ids: std::collections::HashSet<String>,
    pub mode: render_raster::highlight_cpu::Mode,
    pub start_ms: u64,
    pub revision: u32,
}

/// Estado da thread `control`.
#[derive(Debug)]
pub struct Dispatch {
    pub sequencer: Sequencer,
    pub heartbeat: Heartbeat,
    pub camera: CameraGate,
    pub settings: SettingsState,
    pub overrides: OverrideStore,
    phase: SessionPhase,
    first_scene: bool,
    camera_mode: CameraMode,
    perf_override: Option<(Option<EscolhaNivelMaquina>, Option<u32>)>,
    highlight: Option<HighlightState>,
    highlight_rev: u32,
    job: Option<String>,
    preview_paused: bool,
    resync_id: u64,
    stats: DispatchStats,
    /// Chegada das revisões de câmera (medição de atraso).
    pub chegadas_camera: crate::medida_quadro::ChegadasCamera,
}

impl Dispatch {
    #[must_use]
    pub fn new(now_ms: u64) -> Self {
        Self {
            sequencer: Sequencer::default(),
            heartbeat: Heartbeat::new(now_ms),
            camera: CameraGate::default(),
            settings: SettingsState::new(),
            overrides: OverrideStore::new(),
            phase: SessionPhase::AwaitingScene,
            first_scene: false,
            camera_mode: CameraMode::FollowHestia,
            perf_override: None,
            highlight: None,
            highlight_rev: 0,
            job: None,
            preview_paused: false,
            resync_id: 0,
            stats: DispatchStats::default(),
            chegadas_camera: Default::default(),
        }
    }

    /// Reinicia o que é **por conexão** (numeração, janela, heartbeat e pose pendente), mantendo
    /// settings, overrides, câmera aplicada e fase: reconectar não perde o estado de sessão
    /// (`CONTRATO-CENA §4.5`). O relógio do portão de câmera também é rebasado: o `Peer` novo
    /// começa em `now_ms` (na prática 0), então `next_apply_us` da conexão anterior não vale mais.
    ///
    /// Um job ativo **não** sobrevive à conexão (`A1-RR`): se a queda do socket não passou pelo
    /// terminal, ele é encerrado aqui (buffer acked aplicado) para a sessão nova não herdar
    /// `busy` nem recusar o snapshot do `hello.resume` com `JobActive`. Devolve o terminal para
    /// o chamador logar/decidir o resync.
    pub fn begin_connection(&mut self, scene: &mut SceneState, now_ms: u64) -> Option<JobOutcome> {
        let outcome = self.abort_job(scene);
        self.sequencer = Sequencer::default();
        self.heartbeat = Heartbeat::new(now_ms);
        self.camera.rebase(now_ms);
        self.preview_paused = false;
        outcome
    }

    /// Sessão NOVA na mesma conexão (`welcome` com `resumed: false`, ex.: o app trocou de projeto e
    /// reabriu o Render sem reconectar). Zera o que é por sessão: a câmera (senão as revisões novas,
    /// que recomeçam em 1, são ignoradas como antigas), os settings, os overrides e a fase — a cena
    /// e os settings novos chegam em seguida. Bug do teste no app (2026-11-26): o 1º quadro nunca vinha.
    pub fn begin_session(&mut self, now_ms: u64) {
        self.camera = CameraGate::default();
        self.camera.rebase(now_ms);
        self.settings = SettingsState::new();
        self.overrides = OverrideStore::new();
        self.perf_override = None;
        self.highlight = None;
        self.preview_paused = false;
        self.phase = SessionPhase::AwaitingScene;
        self.first_scene = false;
    }

    /// Encerra o job quando a conexão cai (`A1-RR`). Mesmo terminal de [`Self::finish_job`]: os
    /// deltas já acked são aplicados; sem peer, um `resync` fica para o próximo `scene.resync`
    /// disparado pela cena (`base_revision_mismatch`), nunca para um job preso.
    pub fn abort_job(&mut self, scene: &mut SceneState) -> Option<JobOutcome> {
        self.finish_job(scene)
    }

    #[must_use]
    pub fn phase(&self) -> SessionPhase {
        self.phase
    }

    #[must_use]
    pub fn camera_mode(&self) -> CameraMode {
        self.camera_mode
    }

    /// `welcome.cameraMode`: no render é `follow-hestia`.
    pub fn set_camera_mode(&mut self, mode: CameraMode) {
        self.camera_mode = mode;
    }

    #[must_use]
    pub fn job_id(&self) -> Option<&str> {
        self.job.as_deref()
    }

    #[must_use]
    pub fn job_active(&self) -> bool {
        self.job.is_some()
    }

    pub fn set_preview_paused(&mut self, paused: bool) {
        self.preview_paused = paused;
    }

    #[must_use]
    pub const fn preview_paused(&self) -> bool {
        self.preview_paused
    }

    #[must_use]
    pub fn stats(&self) -> DispatchStats {
        self.stats
    }

    /// Um snapshot/delta foi **aplicado** (não bufferizado). Só a primeira cena conta para a
    /// transição de fase; um delta durante o job não antecipa a prévia.
    pub fn note_scene_applied(&mut self, state: &SceneState) -> Option<SessionPhase> {
        if state.has_snapshot() {
            self.first_scene = true;
            self.stats.scenes_applied = self.stats.scenes_applied.saturating_add(1);
        }
        self.refresh_phase()
    }

    /// Delta/snapshot acked e adiado durante o job.
    pub fn note_scene_buffered(&mut self) {
        self.stats.scenes_buffered = self.stats.scenes_buffered.saturating_add(1);
    }

    /// Conta os avisos devolvidos pela aplicação de cena (`CONTRATO-CENA §4.1`).
    pub fn note_scene_warnings(&mut self, warnings: usize) {
        self.stats.scene_warnings = self.stats.scene_warnings.saturating_add(warnings as u64);
    }

    /// Marca o começo do job. `false` = já existe job ativo (`busy`).
    pub fn begin_job(&mut self, job_id: impl Into<String>, state: &mut SceneState) -> bool {
        if self.job.is_some() {
            return false;
        }
        self.job = Some(job_id.into());
        state.begin_job();
        true
    }

    /// Terminal do job (`done`/`error`/`cancel`): aplica a cena adiada e libera a sessão
    /// (`PROTOCOLO §6.3`, `CONTRATO-CENA §4.6`). O chamador envia o `scene.resync` do resultado.
    pub fn finish_job(&mut self, state: &mut SceneState) -> Option<JobOutcome> {
        self.job.take()?;
        let outcome = state.finish_job();
        if state.has_snapshot() {
            self.first_scene = true;
        }
        self.refresh_phase();
        Some(outcome)
    }

    /// Aplica um `render.settings.set` já decodificado. Erro não altera o último settings.
    pub fn apply_settings(&mut self, revision: u32, settings: RenderSettings, now_ms: u64) -> Result<SettingsChange, ProtocolError> {
        let change = self.settings.apply(revision, settings, now_ms)?;
        match &change {
            SettingsChange::Applied { .. } => {
                self.stats.settings_applied = self.stats.settings_applied.saturating_add(1);
                // W72: uniforme × rebuild é contado para o diagnóstico; os dois caminhos são
                // não-bloqueantes (o trabalho caro segue amortizado/interno).
                if let Some(class) = self.settings.class() {
                    if class.is_rebuild() {
                        self.stats.settings_rebuild = self.stats.settings_rebuild.saturating_add(1);
                    } else {
                        self.stats.settings_uniform = self.stats.settings_uniform.saturating_add(1);
                    }
                }
            }
            SettingsChange::IgnoredOlder { .. } => self.stats.settings_ignored = self.stats.settings_ignored.saturating_add(1),
        }
        self.refresh_phase();
        Ok(change)
    }

    /// `render.highlight.set`: liga o destaque de material (lista vazia desliga). Fora do settings/hash.
    pub fn set_highlight(&mut self, material_ids: &[String], mode: render_raster::highlight_cpu::Mode, now_ms: u64) {
        if material_ids.is_empty() {
            self.highlight = None;
            return;
        }
        self.highlight_rev = self.highlight_rev.wrapping_add(1);
        self.highlight = Some(HighlightState {
            ids: render_raster::highlight_cpu::id_set(material_ids),
            mode,
            start_ms: now_ms,
            revision: self.highlight_rev,
        });
    }

    #[must_use]
    pub const fn highlight(&self) -> Option<&HighlightState> {
        self.highlight.as_ref()
    }

    /// Aplica preferência manual de desempenho (`render.perf.set`), fora do settings/hash.
    pub fn set_perf_override(&mut self, level: Option<EscolhaNivelMaquina>, min_scale_pct: Option<u32>) {
        self.perf_override = Some((level, min_scale_pct));
    }

    #[must_use]
    pub const fn perf_override(&self) -> Option<(Option<EscolhaNivelMaquina>, Option<u32>)> {
        self.perf_override
    }

    /// `overrides.set` (`PROTOCOLO §3.14`). O [`OverrideStore`] é o **dono único**; o espelho de
    /// [`SceneState::overrides`] é atualizado aqui para que um leitor de cena (F1.10) veja o
    /// mesmo mapa sem existir uma segunda verdade (`M2`).
    pub fn set_override(&mut self, state: &mut SceneState, material_id: &str, raw: &Value) -> Result<OverrideChange, ProtocolError> {
        match self.overrides.set(material_id, raw) {
            Ok(change) => {
                self.stats.overrides_applied = self.stats.overrides_applied.saturating_add(1);
                self.sync_overrides(state);
                Ok(change)
            }
            Err(error) => {
                self.stats.overrides_rejected = self.stats.overrides_rejected.saturating_add(1);
                Err(error)
            }
        }
    }

    /// `overrides.clear`; idempotente e sem tocar em snapshot/revisão/hash.
    pub fn clear_override(&mut self, state: &mut SceneState, material_id: &str) -> Result<OverrideChange, ProtocolError> {
        let change = self.overrides.clear(material_id)?;
        self.stats.overrides_applied = self.stats.overrides_applied.saturating_add(1);
        self.sync_overrides(state);
        Ok(change)
    }

    /// `overrides.state` recebido do host: substitui o mapa inteiro e espelha na cena.
    pub fn replace_overrides(&mut self, state: &mut SceneState, raw: &Value) -> Result<(), ProtocolError> {
        self.overrides.replace_state(raw)?;
        self.stats.overrides_applied = self.stats.overrides_applied.saturating_add(1);
        self.sync_overrides(state);
        Ok(())
    }

    /// Reespelha o `OverrideStore` na cena. Um snapshot novo **não** apaga overrides: eles não
    /// são cena (`CONTRATO-CENA §5.3`).
    pub fn sync_overrides(&mut self, state: &mut SceneState) {
        state.set_overrides(self.overrides.snapshot_map());
    }

    /// Semeia o [`OverrideStore`] com os overrides do snapshot do projeto (`L7`). O store é o
    /// dono único (`M2`): um override que o host já aplicou vence o do snapshot. Devolve quantas
    /// entradas novas entraram e reespelha a cena.
    pub fn adopt_snapshot_overrides(&mut self, state: &mut SceneState) -> usize {
        let incoming = state.take_snapshot_overrides();
        let added = self.overrides.adopt(&incoming);
        self.sync_overrides(state);
        added
    }

    /// Fase **só** muda quando a primeira cena e o primeiro settings estão aplicados.
    pub fn refresh_phase(&mut self) -> Option<SessionPhase> {
        let next = if !self.first_scene {
            SessionPhase::AwaitingScene
        } else if self.settings.current().is_none() {
            SessionPhase::AwaitingSettings
        } else {
            SessionPhase::Preview
        };
        if next == self.phase {
            return None;
        }
        self.phase = next;
        Some(next)
    }

    /// `camera.update` do host. `origin:"plugin"` em `follow-hestia` é recusado.
    pub fn on_camera(&mut self, update: CameraUpdateMsg, now_ms: u64) -> CameraDecision {
        if update.origin == CameraOrigin::Plugin && self.camera_mode == CameraMode::FollowHestia {
            self.stats.camera_ignored = self.stats.camera_ignored.saturating_add(1);
            return CameraDecision::RejectedOrigin;
        }
        if crate::medida_quadro::ATIVA {
            self.chegadas_camera.anotar(update.camera_rev, std::time::Instant::now());
        }
        let decision = self.camera.offer(update.camera_rev, update.camera, now_ms);
        match &decision {
            CameraDecision::Applied { .. } => self.stats.camera_applied = self.stats.camera_applied.saturating_add(1),
            CameraDecision::Coalesced { .. } => self.stats.camera_coalesced = self.stats.camera_coalesced.saturating_add(1),
            CameraDecision::Ignored { .. } | CameraDecision::RejectedOrigin => {
                self.stats.camera_ignored = self.stats.camera_ignored.saturating_add(1);
            }
        }
        decision
    }

    /// `camera.set` (plugin→host no 1.1). Recusado em `follow-hestia`; em `plugin-drives` entra
    /// pelo mesmo portão de 30 Hz.
    pub fn apply_camera_set(&mut self, camera: Camera, revision: u32, now_ms: u64) -> Result<CameraDecision, ProtocolError> {
        if self.camera_mode == CameraMode::FollowHestia {
            return Err(ProtocolError::bad_request(
                "camera.set is not accepted in follow-hestia; the host drives the camera",
            ));
        }
        camera.validate()?;
        Ok(self.camera.offer(revision, camera, now_ms))
    }

    /// Pins do job antes de aceitar qualquer trabalho.
    pub fn check_pins(&self, state: &SceneState, pins: JobPins<'_>) -> Result<(), PinError> {
        if self.job.is_some() {
            return Err(PinError::Busy);
        }
        let applied_scene = state.revision();
        if !state.has_snapshot() || pins.scene_revision != applied_scene {
            return Err(PinError::StaleScene {
                applied: applied_scene,
                requested: pins.scene_revision,
            });
        }
        if let Some(requested) = pins.camera_rev {
            // `M3`: o portão aceita a pose pendente (já validada, aplica no próximo tique);
            // exigir só `last` daria `stale_camera` falso para um still pedido logo após a pose.
            if !self.camera.accepts_revision(requested) {
                return Err(PinError::StaleCamera {
                    applied: self.camera.accepted_revision(),
                    requested,
                });
            }
        }
        if let Some(requested) = pins.settings_rev {
            let applied = self.settings.revision().unwrap_or(0);
            if requested != applied {
                return Err(PinError::StaleSettings { applied, requested });
            }
        }
        if let Some(requested) = pins.settings_hash {
            match self.settings.hash() {
                Some(applied) if applied == requested => {}
                _ => return Err(PinError::SettingsHash),
            }
        }
        Ok(())
    }

    /// `hello.resume` recusado pelo host: o backend pede snapshot em vez de remendar delta.
    #[must_use]
    pub fn resume_mismatch(requested: bool, resumed: bool) -> Option<ResyncReason> {
        (requested && !resumed).then_some(ResyncReason::ResumeMismatch)
    }

    /// `id` monotônico de `scene.resync` (`PROTOCOLO §3.3`: permite cancelar um resync pendente).
    pub fn next_resync_id(&mut self) -> String {
        self.resync_id = self.resync_id.saturating_add(1);
        format!("rs_{}", self.resync_id)
    }

    /// Tique do controle: heartbeat, timeout de blobs (120 s), câmera pendente e `ack` vencido.
    /// Nenhum ramo olha para o job — o heartbeat não silencia durante uma captura.
    pub fn tick(&mut self, channel: &mut SceneChannel, state: &SceneState, now_ms: u64) -> Tick {
        let heartbeat = self.heartbeat.poll(now_ms);
        let scene = channel.poll_timeout(now_ms, state);
        let camera = self.camera.poll(now_ms);
        // `ACK_TIMEOUT_MS` = 5 s (`PROTOCOLO §6.2`), não 4× o heartbeat: o `welcome` pode
        // ajustar o intervalo do ping para 1 s e o ack não pode encolher junto. Cena com blobs
        // tem o timeout próprio de 120 s no canal, não na janela de numeração.
        let ack_timeout = self.sequencer.expired(now_ms, ACK_TIMEOUT_MS);
        Tick {
            heartbeat: Some(heartbeat),
            scene,
            camera,
            ack_timeout,
        }
    }
}

impl Default for Dispatch {
    fn default() -> Self {
        Self::new(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_protocol::render::{Projection, Vec3};
    use render_protocol::Camera;

    fn camera(x: f64) -> Camera {
        Camera {
            projection: Projection::Perspective,
            position: Vec3 { x, y: -10.0, z: 2.0 },
            target: Vec3 { x: 0.0, y: 0.0, z: 2.0 },
            up: Vec3 { x: 0.0, y: 0.0, z: 1.0 },
            fov_y: 1.0,
            ortho_height: 0.0,
            near: 0.1,
            far: 1_000.0,
        }
    }

    #[test]
    fn janela_de_8_segura_a_fila_ate_o_ack() {
        let mut sequencer = Sequencer::new(8);
        let mut sent = 0;
        for _ in 0..12 {
            sent += sequencer.push(serde_json::json!({"t": "scene.resync", "reason": "cache_lost"}), 0).len();
        }
        assert_eq!(sent, 8, "só 8 numeradas em voo");
        assert_eq!(sequencer.in_flight(), 8);
        assert_eq!(sequencer.queued(), 4);
        assert!(sequencer.acknowledge(1));
        assert_eq!(sequencer.flush(1).len(), 1);
        assert_eq!(sequencer.in_flight(), 8);
    }

    #[test]
    fn seq_em_ordem_duplicata_e_salto() {
        let mut sequencer = Sequencer::new(8);
        assert_eq!(sequencer.accept(Some(1), true), Ok(Inbound::Fresh { seq: 1 }));
        assert_eq!(sequencer.accept(Some(1), true), Ok(Inbound::Duplicate { seq: 1 }));
        let error = sequencer.accept(Some(3), true).expect_err("salto é fatal");
        assert_eq!(error.code, render_protocol::ErrorCode::OutOfOrder);
        assert_eq!(sequencer.accept(None, false), Ok(Inbound::Transient));
    }

    #[test]
    fn camera_60hz_coalesce_para_30hz() {
        let mut gate = CameraGate::new(30);
        for step in 0..60_u32 {
            let now = u64::from(step) * 16;
            let decision = gate.offer(step + 1, camera(f64::from(step)), now);
            if matches!(decision, CameraDecision::Coalesced { .. }) {
                let _ = gate.poll(now);
            }
        }
        // O último pendente só entra no tique seguinte.
        let _ = gate.poll(1_000);
        assert!(gate.applied_count() <= 30, "não passa de 30 Hz: {}", gate.applied_count());
        assert!(gate.applied_count() >= 28, "não perde a cadência: {}", gate.applied_count());
        assert_eq!(gate.last().unwrap().revision, 60, "a última pose é a que fica");
        assert_eq!(gate.ignored_count(), 0, "nenhuma pose foi descartada por revisão");
        assert!(gate.coalesced_count() >= 25, "60 Hz passou pelo coalescedor: {}", gate.coalesced_count());
    }

    #[test]
    fn camera_rev_antigo_e_ignorado() {
        let mut gate = CameraGate::new(30);
        assert!(matches!(gate.offer(10, camera(1.0), 0), CameraDecision::Applied { .. }));
        assert!(matches!(gate.offer(9, camera(2.0), 50), CameraDecision::Ignored { applied: 10, .. }));
        assert_eq!(gate.last().unwrap().camera.position.x, 1.0);
    }

    #[test]
    fn camera_set_e_recusada_em_follow_hestia() {
        let mut dispatch = Dispatch::new(0);
        let error = dispatch.apply_camera_set(camera(3.0), 1, 0).expect_err("câmera é do host");
        assert_eq!(error.code, render_protocol::ErrorCode::BadRequest);
        dispatch.set_camera_mode(CameraMode::PluginDrives);
        assert!(dispatch.apply_camera_set(camera(3.0), 1, 0).is_ok());
    }

    #[test]
    fn pins_stale_e_busy_sem_renderizar() {
        let mut dispatch = Dispatch::new(0);
        let state = SceneState::default();
        let pins = JobPins {
            scene_revision: 0,
            camera_rev: None,
            settings_rev: None,
            settings_hash: None,
        };
        assert_eq!(dispatch.check_pins(&state, pins), Err(PinError::StaleScene { applied: 0, requested: 0 }));
        let mut state = state;
        dispatch.begin_job("job_1", &mut state);
        let pins = JobPins {
            scene_revision: 0,
            camera_rev: None,
            settings_rev: None,
            settings_hash: None,
        };
        assert_eq!(dispatch.check_pins(&state, pins), Err(PinError::Busy));
        assert_eq!(PinError::Busy.code(), "busy");
        assert!(PinError::Busy.retryable());
    }

    #[test]
    fn preview_pause_reseta_em_nova_sessao_e_nao_bloqueia_job() {
        let mut dispatch = Dispatch::new(0);
        assert!(!dispatch.preview_paused());
        dispatch.set_preview_paused(true);
        assert!(dispatch.preview_paused());
        assert!(!dispatch.job_active());

        dispatch.begin_session(100);
        assert!(!dispatch.preview_paused());

        dispatch.set_preview_paused(true);
        let mut state = SceneState::default();
        assert_eq!(dispatch.begin_connection(&mut state, 200), None);
        assert!(!dispatch.preview_paused());
    }
}
