//! Produtor do canal de prévia (`ARQUITETURA-RUST §3.8`, `F1.10`).
//!
//! Até aqui o [`crate::preview::Sink`] existia mas ninguém publicava: a view Render conectava,
//! passava por `hello`/`welcome` e ficava em “Preparando o renderizador…” com o canvas preto. Este
//! módulo é o elo que faltava — dono do [`FrameGraph`] 1920×1080 da prévia e do `Sink` do canal.
//!
//! Regras:
//! - um frame só é produzido em [`crate::dispatch::SessionPhase::Preview`], com cena, câmera e
//!   settings aplicados (o laço de controle decide; aqui não se inventa estado);
//! - o pacing é de 30 Hz (`PREVIEW_INTERVAL_MS`) com **último vence**: mudanças dentro da janela
//!   colapsam numa única renderização da pose/settings/revisão mais recentes, nunca numa fila;
//! - cena e settings são cacheados por revisão (`SceneSnapshot` é caro: entidades, materiais,
//!   texturas e malhas). Overrides não mexem na revisão de cena, então a chave inclui o contador
//!   do [`crate::overrides::OverrideStore`];
//! - o frame é publicado no `Sink` (shm escreve no ring e **nada** vai pelo WebSocket) e o
//!   fallback WS é retirado com `take_ws_frame` para o laço de controle enviar como binário.
//!
//! `Sink::init` decide o canal pelo ambiente (`HESTIA_PREVIEW`/`HESTIA_PREVIEW_SHM`), exatamente
//! como o `hello` já anunciou — este módulo não cria um segmento que o app não conheça.

use std::time::Duration;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::Camera as CoreCamera;
use render_protocol::{PreviewChannel, RenderSettings as WireSettings};

use crate::frame_graph::{Frame, FrameGraph};
use crate::host::PREVIEW_SHM_ENV;
use crate::preview::header::Geometry;
use crate::preview::{Frame as PreviewFrame, Sink};
use crate::state::SceneState;

/// Intervalo do pacing: 30 Hz (`PROTOCOLO §3.4` usa a mesma cadência para a câmera).
pub const PREVIEW_INTERVAL_MS: u64 = 1_000 / 30;
/// Teto de segurança de quadros **seguidos com a mesma chave** para convergir a prévia (W32).
/// Uma geração de nuvens gasta 64 quadros; 180 cobre nuvens + exposição + histórico com folga e
/// impede que uma condição de convergência teimosa mantenha a GPU ocupada com a cena parada.
// fonte: ficha W32 (2026-11-26) — limite de ~180 quadros (~6 s a 30 Hz).
pub const PREVIEW_SETTLE_MAX_FRAMES: u32 = 180;
/// Largura do canvas da prévia na v1 (`ARQUITETURA-RUST §3.8`).
pub const PREVIEW_WIDTH: u32 = 1_920;
/// Altura do canvas da prévia na v1 (`ARQUITETURA-RUST §3.8`).
pub const PREVIEW_HEIGHT: u32 = 1_080;

/// Identidade do estado já renderizado. Qualquer campo diferente significa frame novo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PreviewKey {
    pub scene_revision: u64,
    pub camera_revision: u32,
    pub settings_revision: u32,
    /// `OverrideStore::applied_count`: override não muda a revisão da cena, mas muda os pixels.
    pub overrides: u64,
}

/// Pacing de 30 Hz com *latest-wins*: testável sem GPU nem `sleep`.
#[derive(Debug, Clone)]
pub struct PreviewGate {
    interval_ms: u64,
    next_ms: u64,
    last: Option<PreviewKey>,
    /// O último quadro publicado voltou com `FrameStats::settling = true` (W32).
    settling: bool,
    /// Quadros seguidos admitidos com a **mesma chave** para convergir; zera quando a chave muda.
    settle_frames: u32,
}

impl PreviewGate {
    #[must_use]
    pub fn new(interval_ms: u64) -> Self {
        Self {
            interval_ms: interval_ms.max(1),
            next_ms: 0,
            last: None,
            settling: false,
            settle_frames: 0,
        }
    }

    /// `true` quando a janela venceu **e** há motivo para renderizar: a chave mudou ou o último
    /// quadro ainda estava convergindo (`settling`) e o teto de `PREVIEW_SETTLE_MAX_FRAMES` não
    /// foi atingido.
    ///
    /// Quando admite, agenda o próximo instante e memoriza a chave: mudanças que chegarem entre
    /// dois tiques são substituídas pela mais nova (o chamador sempre passa a chave corrente).
    pub fn admit(&mut self, now_ms: u64, key: PreviewKey) -> bool {
        if now_ms < self.next_ms {
            return false;
        }
        let same = self.last == Some(key);
        if same && !(self.settling && self.settle_frames < PREVIEW_SETTLE_MAX_FRAMES) {
            return false;
        }
        if same {
            self.settle_frames = self.settle_frames.saturating_add(1);
        } else {
            self.settle_frames = 0;
        }
        // O sinal vale para o quadro recém-admitido; o chamador o atualiza em `settle`.
        self.settling = false;
        self.next_ms = now_ms.saturating_add(self.interval_ms);
        self.last = Some(key);
        true
    }

    /// Registra, depois de publicar, se o quadro ainda tinha trabalho para convergir (W32).
    /// Ao convergir, o contador do teto zera: um próximo ciclo (ex.: rebase do vento) tem o
    /// orçamento inteiro de novo.
    pub const fn settle(&mut self, settling: bool) {
        self.settling = settling;
        if !settling {
            self.settle_frames = 0;
        }
    }

    /// Força um novo frame mesmo com a mesma chave (ex.: depois de uma falha transitória).
    pub fn rearm(&mut self) {
        self.last = None;
        self.settle_frames = 0;
    }

    #[must_use]
    pub fn last(&self) -> Option<PreviewKey> {
        self.last
    }

    #[must_use]
    pub fn next_ms(&self) -> u64 {
        self.next_ms
    }

    #[must_use]
    pub fn interval(&self) -> Duration {
        Duration::from_millis(self.interval_ms)
    }
}

impl Default for PreviewGate {
    fn default() -> Self {
        Self::new(PREVIEW_INTERVAL_MS)
    }
}

/// Uma tentativa de frame da prévia. Agrupa o estado para o método não virar uma chamada de 9
/// argumentos (e para deixar explícito o que é lido de quem).
pub struct PreviewInput<'a> {
    /// Relógio da conexão, em milissegundos (pacing).
    pub now_ms: u64,
    /// `timestampNs` do slot shm.
    pub timestamp_ns: u64,
    pub scene: &'a SceneState,
    pub camera: &'a CoreCamera,
    pub camera_revision: u32,
    pub settings: &'a WireSettings,
    pub settings_revision: u32,
    pub overrides: u64,
}

/// Dono do frame graph e do canal de prévia de uma conexão.
pub struct PreviewRenderer {
    graph: FrameGraph,
    sink: Sink,
    geometry: Geometry,
    gate: PreviewGate,
    scene_cache: Option<(u64, u64, SceneSnapshot)>,
    settings_cache: Option<(u32, CoreSettings)>,
    rendered: u64,
    failed: u64,
}

impl PreviewRenderer {
    /// Estado das nuvens exibido pela prévia no último quadro (W31 item 1).
    #[must_use]
    pub fn cloud_snapshot(&self) -> Option<crate::atmosphere_link::CloudPreviewSnapshot> {
        self.graph.cloud_preview_snapshot()
    }

    /// Abre o mesmo canal que o `hello` anunciou e cria o frame graph 1920×1080.
    ///
    /// Falha aqui (sem GPU, sem `/dev/shm` para o segmento pedido) **não** derruba a sessão: o
    /// chamador loga e segue sem prévia. O `Sink` já cai para `ws` com motivo quando o segmento é
    /// inválido.
    pub fn open() -> Result<Self, String> {
        let geometry = Geometry::preview_1080p();
        debug_assert_eq!((geometry.width, geometry.height), (PREVIEW_WIDTH, PREVIEW_HEIGHT));
        let name = std::env::var(PREVIEW_SHM_ENV).ok();
        let sink = Sink::init(false, name.as_deref(), geometry);
        if sink.channel() == PreviewChannel::None {
            return Err("canal de prévia desligado (headless ou HESTIA_PREVIEW=none)".to_owned());
        }
        let graph = FrameGraph::new(geometry.width, geometry.height).map_err(|error| format!("frame graph da prévia: {error}"))?;
        Ok(Self {
            graph,
            sink,
            geometry,
            gate: PreviewGate::default(),
            scene_cache: None,
            settings_cache: None,
            rendered: 0,
            failed: 0,
        })
    }

    #[must_use]
    pub fn channel(&self) -> PreviewChannel {
        self.sink.channel()
    }

    #[must_use]
    pub fn rendered(&self) -> u64 {
        self.rendered
    }

    #[must_use]
    pub fn failed(&self) -> u64 {
        self.failed
    }

    /// Renderiza (quando a janela vence e o estado mudou) e publica.
    ///
    /// Devolve o quadro de fallback WS, já codificado como `HSR1 kind=2`, para o controle enviar
    /// como `WsMessage::Binary` e contabilizar com [`Self::note_ws_sent`]. No canal shm devolve
    /// `None`: os pixels já estão no ring.
    pub fn tick(&mut self, input: PreviewInput<'_>) -> Result<Option<Vec<u8>>, String> {
        let key = PreviewKey {
            scene_revision: input.scene.revision(),
            camera_revision: input.camera_revision,
            settings_revision: input.settings_revision,
            overrides: input.overrides,
        };
        if !self.gate.admit(input.now_ms, key) {
            return Ok(None);
        }

        let scene_key = (input.scene.revision(), input.overrides);
        if self.scene_cache.as_ref().map(|(revision, overrides, _)| (*revision, *overrides)) != Some(scene_key) {
            let Some(snapshot) = input.scene.render_snapshot() else {
                // Sem snapshot não há o que desenhar; o próximo tique com cena nova tenta de novo.
                self.gate.rearm();
                return Ok(None);
            };
            self.scene_cache = Some((scene_key.0, scene_key.1, snapshot));
        }
        if self.settings_cache.as_ref().map(|(revision, _)| *revision) != Some(input.settings_revision) {
            let core = to_core_settings(input.settings)?;
            self.settings_cache = Some((input.settings_revision, core));
        }

        // Borrows disjuntos: o grafo é `&mut`, os caches são `&`, e o frame é emprestado do cache
        // até o `publish` — nenhum clone de cena por frame.
        let geometry = self.geometry;
        let Self {
            graph,
            sink,
            scene_cache,
            settings_cache,
            ..
        } = self;
        let Some((_, _, scene)) = scene_cache.as_ref() else {
            return Ok(None);
        };
        let Some((_, settings)) = settings_cache.as_ref() else {
            return Ok(None);
        };

        let frame: Frame = graph.run_frame(scene, input.camera, settings).map_err(|error| error.to_string())?;
        // W32: se o quadro ainda tinha trabalho para convergir (nuvens/exposição/histórico),
        // o gate volta a admitir a **mesma** chave no próximo tique de 30 Hz até `settling = false`
        // ou o teto de `PREVIEW_SETTLE_MAX_FRAMES`.
        self.gate.settle(frame.stats.settling);
        let preview = PreviewFrame::new(geometry, &frame.pixels).map_err(|error| format!("frame {}×{}: {}", frame.width, frame.height, error.detail()))?;
        let _ = sink.publish(&preview, input.timestamp_ns);
        self.rendered = self.rendered.saturating_add(1);
        Ok(sink.take_ws_frame())
    }

    /// Publica um quadro acumulado da captura no canal da prévia (W35a), na geometria fixa do
    /// segmento. Devolve o fallback WS quando o canal é `ws`; no `shm` devolve `None`.
    pub fn publish_capture(&self, width: u32, height: u32, pixels: &[u8], timestamp_ns: u64) -> Result<Option<Vec<u8>>, String> {
        let geometry = self.geometry;
        if (width, height) != (geometry.width, geometry.height) {
            return Err(format!("quadro {width}×{height} fora da prévia {}×{}", geometry.width, geometry.height));
        }
        let frame = PreviewFrame::new(geometry, pixels).map_err(|error| error.detail().to_owned())?;
        let _ = self.sink.publish(&frame, timestamp_ns);
        Ok(self.sink.take_ws_frame())
    }

    /// Depois do terminal do still, o próximo tique de 30 Hz precisa publicar a prévia normal
    /// mesmo com a chave inalterada (o gate rejeitaria a mesma pose/settings).
    pub fn resume_after_capture(&mut self) {
        self.gate.settle(false);
        self.gate.rearm();
    }

    /// Registra os bytes de prévia efetivamente escritos no WebSocket (`ws_preview_bytes`).
    pub fn note_ws_sent(&self, bytes: usize) {
        self.sink.note_ws_sent(bytes);
    }

    /// Conta a falha sem apagar o pacing (o controle decide se loga; a próxima mudança tenta de
    /// novo).
    pub fn note_failure(&mut self) {
        self.failed = self.failed.saturating_add(1);
        self.gate.rearm();
    }
}

fn to_core_settings(settings: &WireSettings) -> Result<CoreSettings, String> {
    let value = serde_json::to_value(settings).map_err(|error| format!("settings: {error}"))?;
    serde_json::from_value(value).map_err(|error| format!("settings: {error}"))
}

fn to_core_camera(camera: &render_protocol::Camera) -> Result<CoreCamera, String> {
    let value = serde_json::to_value(camera).map_err(|error| format!("câmera: {error}"))?;
    serde_json::from_value(value).map_err(|error| format!("câmera: {error}"))
}

/// Converte a pose de fio (`camera.update`) para o modelo do `render-core`.
pub fn camera_to_core(camera: &render_protocol::Camera) -> Result<CoreCamera, String> {
    to_core_camera(camera)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(scene: u64, camera: u32, settings: u32) -> PreviewKey {
        PreviewKey {
            scene_revision: scene,
            camera_revision: camera,
            settings_revision: settings,
            overrides: 0,
        }
    }

    #[test]
    fn pacing_respeita_33ms_e_nao_duplica_o_mesmo_estado() {
        let mut gate = PreviewGate::new(PREVIEW_INTERVAL_MS);
        assert_eq!(gate.interval(), Duration::from_millis(33));
        assert!(gate.admit(0, key(1, 1, 1)), "primeiro frame sai na hora");
        assert!(!gate.admit(0, key(1, 1, 1)), "mesma chave não re-renderiza");
        assert!(!gate.admit(32, key(2, 1, 1)), "antes dos 33 ms não sai frame");
        assert!(gate.admit(33, key(2, 1, 1)), "a janela de 33 ms venceu");
        assert!(!gate.admit(33, key(2, 1, 1)), "mesma chave depois do pacing");
        assert_eq!(gate.next_ms(), 66);
    }

    #[test]
    fn latest_wins_colapsa_mudancas_da_janela_no_estado_mais_novo() {
        let mut gate = PreviewGate::new(PREVIEW_INTERVAL_MS);
        assert!(gate.admit(0, key(1, 1, 1)));

        // 60 Hz chegando: A/B/C dentro da mesma janela. Nenhum é renderizado.
        assert!(!gate.admit(10, key(2, 2, 1)));
        assert!(!gate.admit(20, key(3, 3, 1)));
        assert!(!gate.admit(32, key(4, 4, 1)));

        // No tique seguinte o chamador passa a chave corrente (a mais nova): só ela rende frame.
        assert!(gate.admit(33, key(4, 4, 1)));
        assert_eq!(gate.last(), Some(key(4, 4, 1)), "a pose/settings antigos foram descartados, não enfileirados");
        assert!(!gate.admit(40, key(4, 4, 1)));
    }

    #[test]
    fn salto_de_relogio_nao_vira_rajada() {
        let mut gate = PreviewGate::new(PREVIEW_INTERVAL_MS);
        assert!(gate.admit(0, key(1, 0, 0)));
        // Um bloqueio de 1 s não deve renderizar 30 frames “atrasados”; o próximo instante é
        // ancorado no relógio corrente, não na dívida acumulada.
        assert!(!gate.admit(500, key(1, 0, 0)), "sem mudança não há frame mesmo com o tempo passando");
        assert!(gate.admit(1_000, key(2, 0, 0)));
        assert_eq!(gate.next_ms(), 1_033);
        assert!(!gate.admit(1_010, key(3, 0, 0)));
        assert!(gate.admit(1_033, key(3, 0, 0)));
    }

    #[test]
    fn settling_continua_admitindo_a_cada_intervalo_e_para_ao_convergir() {
        let mut gate = PreviewGate::new(PREVIEW_INTERVAL_MS);
        let k = key(1, 1, 1);
        assert!(gate.admit(0, k), "primeiro frame sai na hora");
        gate.settle(true);
        // A mesma chave volta a ser admitida a cada 33 ms enquanto `settling` for verdadeiro.
        for tick in 1..=4_u64 {
            let now = tick * 33;
            assert!(!gate.admit(now - 1, k), "antes dos 33 ms não sai frame (tique {tick})");
            assert!(gate.admit(now, k), "settling re-arma o gate no tique {tick}");
            gate.settle(true);
        }
        gate.settle(false);
        assert!(!gate.admit(1_000, k), "convergiu: a mesma chave não re-renderiza");
        assert!(!gate.admit(1_033, k));
    }

    #[test]
    fn settling_tem_teto_de_180_quadros_seguidos_com_a_mesma_chave() {
        let mut gate = PreviewGate::new(PREVIEW_INTERVAL_MS);
        let k = key(1, 1, 1);
        assert!(gate.admit(0, k));
        gate.settle(true);
        let mut same_key_frames = 0_u32;
        let mut now = 0_u64;
        // 240 tiques de 33 ms: os 180 primeiros com a mesma chave são admitidos; o 181º não.
        for _ in 0..240 {
            now += 33;
            if gate.admit(now, k) {
                same_key_frames += 1;
                gate.settle(true);
            }
        }
        assert_eq!(same_key_frames, PREVIEW_SETTLE_MAX_FRAMES, "teto literal da ficha W32");
        assert_eq!(PREVIEW_SETTLE_MAX_FRAMES, 180);
        assert!(!gate.admit(now + 33, k), "o teto segura a prévia com a cena parada");
    }
}
