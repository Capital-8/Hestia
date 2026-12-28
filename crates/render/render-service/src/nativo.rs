//! Prévia nativa dentro do app (0.2.8, frente F1): ponte entre o apresentador da janela e a
//! sessão do render, sem pixels no fio.
//!
//! O app (Tauri) cria a janela filha onde a prévia desenha e instala um [`NativeLink`]; a sessão
//! do render (a mesma de sempre: cena, câmera e settings pelo protocolo) abre o
//! [`crate::preview_render::PreviewRenderer`] em modo nativo e o último passe do frame graph
//! escreve direto na superfície da janela. Este módulo concentra o que é **puro** e testável em
//! CPU:
//!
//! - [`NativeShared`]: tamanho em pixels físicos, visibilidade e pedido de redesenho (`Expose`),
//!   escritos pela thread da janela e lidos pela thread de renderização, sem bloqueio;
//! - [`LoopMachine`]: a máquina do laço (no máximo um `configure` por quadro e por intervalo,
//!   janela oculta não adquire textura, `Expose` pede reapresentar sem renderizar de novo);
//! - [`StatsMeter`] e [`StateTracker`]: `render.stats` e `render.state` do contrato v2.
//!
//! Nada aqui conhece Xlib nem Tauri: o código de janela fica no app (`desktop/src-tauri`).

use std::any::Any;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

pub use render_core::niveis::NivelQualidade;
pub use render_raster::gpu::SurfaceTarget;
use serde_json::{json, Value};

/// Intervalo mínimo entre dois `configure` da swapchain (≈ 2 quadros a 60 Hz). Recriar a swapchain
/// a cada quadro durante o arrasto de um divisor não é limitado pelo vsync (spike F1a, item 4.3).
pub const CONFIGURE_MIN_INTERVAL_MS: u64 = 33;
/// Janela de agregação do `render.stats`.
pub const STATS_WINDOW_MS: u64 = 500;
/// Intervalo mínimo entre dois `render.state` que só mudam a contagem de amostras.
pub const STATE_MIN_INTERVAL_MS: u64 = 100;

/// Pose de câmera entregue pelo lado nativo do app sem passar pelo WebSocket (Bloco A).
#[derive(Debug, Clone)]
pub struct NativeCameraPose {
    pub revision: u32,
    pub camera: render_protocol::Camera,
    pub published_at: std::time::Instant,
}

/// Estado compartilhado entre a thread da janela e a de renderização.
#[derive(Debug, Default)]
pub struct NativeShared {
    /// `largura << 32 | altura` em pixels físicos da janela filha.
    size: AtomicU64,
    visible: AtomicBool,
    redraw: AtomicBool,
    closed: AtomicBool,
    /// Slot único *latest-wins* da câmera nativa (nunca enfileira poses velhas).
    camera_dirty: AtomicBool,
    camera_last_rev: AtomicU64,
    camera_slot: Mutex<Option<NativeCameraPose>>,
}

impl NativeShared {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Publica a pose mais recente da câmera por canal nativo (prioridade sobre WS, sem fila).
    /// Devolve `false` se `revision` não for estritamente maior que a última aceita.
    pub fn publish_camera(&self, revision: u32, camera: render_protocol::Camera) -> bool {
        let rev_u64 = u64::from(revision);
        let mut slot = self.camera_slot.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let prev = self.camera_last_rev.load(Ordering::Acquire);
        if rev_u64 == 0 || rev_u64 <= prev {
            return false;
        }
        self.camera_last_rev.store(rev_u64, Ordering::Release);
        *slot = Some(NativeCameraPose {
            revision,
            camera,
            published_at: std::time::Instant::now(),
        });
        self.camera_dirty.store(true, Ordering::Release);
        true
    }

    /// Versão JSON para comandos do app desktop sem expor `render-protocol` diretamente.
    pub fn publish_camera_json(&self, revision: u32, value: Value) -> Result<bool, String> {
        let camera: render_protocol::Camera = serde_json::from_value(value).map_err(|e| format!("câmera nativa inválida: {e}"))?;
        Ok(self.publish_camera(revision, camera))
    }

    /// Checagem sem lock para o laço de sessão acordar imediatamente ao chegar pose nativa.
    #[must_use]
    pub fn has_pending_camera(&self) -> bool {
        self.camera_dirty.load(Ordering::Acquire)
    }

    /// Retira a pose nativa mais recente (sem fila). Retorna `None` sem pegar lock se não há nova.
    #[must_use]
    pub fn take_latest_camera(&self) -> Option<NativeCameraPose> {
        if !self.camera_dirty.swap(false, Ordering::AcqRel) {
            return None;
        }
        let mut slot = self.camera_slot.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        slot.take()
    }

    /// Última revisão de câmera nativa aceita.
    #[must_use]
    pub fn camera_rev(&self) -> u32 {
        self.camera_last_rev.load(Ordering::Acquire) as u32
    }

    /// Define o tamanho da janela filha em pixels físicos (a thread da janela chama ao aplicar o rect).
    pub fn set_size(&self, width: u32, height: u32) {
        self.size.store((u64::from(width) << 32) | u64::from(height), Ordering::Release);
    }

    /// Tamanho corrente `(largura, altura)`; `(0, 0)` antes do primeiro rect.
    #[must_use]
    pub fn size(&self) -> (u32, u32) {
        let packed = self.size.load(Ordering::Acquire);
        ((packed >> 32) as u32, (packed & 0xffff_ffff) as u32)
    }

    pub fn set_visible(&self, visible: bool) {
        self.visible.store(visible, Ordering::Release);
    }

    #[must_use]
    pub fn visible(&self) -> bool {
        self.visible.load(Ordering::Acquire)
    }

    /// A janela foi exposta de novo (`Expose`): o conteúdo antigo pode ter sumido.
    pub fn request_redraw(&self) {
        self.redraw.store(true, Ordering::Release);
    }

    /// Consome o pedido de redesenho.
    pub fn take_redraw(&self) -> bool {
        self.redraw.swap(false, Ordering::AcqRel)
    }

    /// O app está fechando: a renderização para de tocar na superfície.
    pub fn close(&self) {
        self.closed.store(true, Ordering::Release);
    }

    #[must_use]
    pub fn is_closed(&self) -> bool {
        self.closed.load(Ordering::Acquire)
    }
}

/// Alvo criado na thread de renderização, com o que precisa viver junto (a conexão de display).
pub struct NativeTargetHandle {
    pub target: SurfaceTarget,
    /// Fechado quando o renderizador solta a superfície (por exemplo, `XCloseDisplay`).
    pub keepalive: Box<dyn Any + Send>,
}

/// Fábrica do alvo. Roda na thread que vai renderizar: o `Display*` da superfície é **próprio**
/// dessa thread, nunca o da thread de janela nem o do GTK.
pub type TargetFactory = dyn Fn() -> Result<NativeTargetHandle, String> + Send + Sync;
/// Destino dos eventos `render.state` / `render.stats` (no app, `emit` do Tauri).
pub type EventSink = dyn Fn(NativeEvent) + Send + Sync;

/// Evento do render para a interface (contrato v2): `name` é `render.state` ou `render.stats`.
#[derive(Debug, Clone, PartialEq)]
pub struct NativeEvent {
    pub name: &'static str,
    pub payload: Value,
}

/// Elo entre o app e a sessão do render.
pub struct NativeLink {
    pub shared: Arc<NativeShared>,
    pub factory: Box<TargetFactory>,
    pub events: Box<EventSink>,
}

fn slot() -> MutexGuard<'static, Option<Arc<NativeLink>>> {
    static SLOT: OnceLock<Mutex<Option<Arc<NativeLink>>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None)).lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Instala o elo nativo (o app chama antes de subir o host do render em processo).
pub fn install(link: Arc<NativeLink>) {
    *slot() = Some(link);
}

/// Remove o elo (fechamento do app).
pub fn uninstall() {
    if let Some(link) = slot().take() {
        link.shared.close();
    }
}

/// Elo instalado, se houver. Sem ele a sessão usa o caminho de sempre.
#[must_use]
pub fn link() -> Option<Arc<NativeLink>> {
    slot().clone()
}

/// Modo do `render.state`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RenderMode {
    Interactive,
    Refining,
    Converged,
}

impl RenderMode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Interactive => "interactive",
            Self::Refining => "refining",
            Self::Converged => "converged",
        }
    }
}

/// Modo a partir do plano de repouso e do estado de convergência do quadro.
///
/// Em movimento é interativo; parado, refinando enquanto acumula ou converge (nuvens, exposição,
/// GI, amostras) e convergido quando nada mais muda.
#[must_use]
pub fn mode_for(moving: bool, accumulating: bool, settling: bool) -> RenderMode {
    if moving {
        RenderMode::Interactive
    } else if accumulating || settling {
        RenderMode::Refining
    } else {
        RenderMode::Converged
    }
}

/// `render.state` do contrato v2.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RenderStateMsg {
    pub mode: RenderMode,
    pub samples: u32,
    pub target_samples: u32,
}

impl RenderStateMsg {
    #[must_use]
    pub fn event(&self) -> NativeEvent {
        NativeEvent {
            name: "render.state",
            payload: json!({ "mode": self.mode.as_str(), "samples": self.samples, "targetSamples": self.target_samples }),
        }
    }
}

/// Decide quando publicar `render.state`: sempre que o modo muda; a contagem de amostras só a
/// cada [`STATE_MIN_INTERVAL_MS`] (60 eventos por segundo na interface seriam ruído).
#[derive(Debug, Default)]
pub struct StateTracker {
    last: Option<RenderStateMsg>,
    last_emit_ms: u64,
}

impl StateTracker {
    pub fn observe(&mut self, now_ms: u64, state: RenderStateMsg) -> Option<RenderStateMsg> {
        let mode_changed = self.last.is_none_or(|previous| previous.mode != state.mode);
        let changed = self.last != Some(state);
        let due = now_ms.saturating_sub(self.last_emit_ms) >= STATE_MIN_INTERVAL_MS;
        if mode_changed || (changed && due) {
            self.last = Some(state);
            self.last_emit_ms = now_ms;
            Some(state)
        } else {
            None
        }
    }
}

/// `render.stats` do contrato v2.
#[derive(Debug, Clone, PartialEq)]
pub struct RenderStatsMsg {
    pub fps: f64,
    pub frame_ms: f64,
    pub gpu_ms: Option<f64>,
    pub render_scale: f64,
    pub width: u32,
    pub height: u32,
    /// Nível efetivo da máquina (`basico|medio|alto|referencia`, FP-29).
    pub level: NivelQualidade,
    /// Nível de economia do controlador de orçamento (`0..=3`, FP-29).
    pub economy: u8,
}

impl RenderStatsMsg {
    #[must_use]
    pub fn event(&self) -> NativeEvent {
        NativeEvent {
            name: "render.stats",
            payload: json!({
                "fps": self.fps,
                "frameMs": self.frame_ms,
                "gpuMs": self.gpu_ms,
                "renderScale": self.render_scale,
                "width": self.width,
                "height": self.height,
                "level": self.level,
                "economy": self.economy,
            }),
        }
    }
}

/// Mede fps e intervalo entre quadros apresentados e fecha uma janela a cada [`STATS_WINDOW_MS`].
#[derive(Debug, Default)]
pub struct StatsMeter {
    window_start_ms: Option<u64>,
    frames: u32,
    gpu_ms_sum: f64,
    gpu_samples: u32,
}

impl StatsMeter {
    /// Registra um quadro apresentado. Devolve as estatísticas quando a janela fecha.
    pub fn on_present(
        &mut self,
        now_ms: u64,
        gpu_ms: Option<f64>,
        render_scale: f64,
        size: (u32, u32),
        level: NivelQualidade,
        economy: u8,
    ) -> Option<RenderStatsMsg> {
        let start = *self.window_start_ms.get_or_insert(now_ms);
        self.frames += 1;
        if let Some(ms) = gpu_ms {
            self.gpu_ms_sum += ms;
            self.gpu_samples += 1;
        }
        let elapsed = now_ms.saturating_sub(start);
        if elapsed < STATS_WINDOW_MS {
            return None;
        }
        let seconds = elapsed as f64 / 1_000.0;
        let msg = RenderStatsMsg {
            fps: f64::from(self.frames) / seconds,
            frame_ms: elapsed as f64 / f64::from(self.frames),
            gpu_ms: (self.gpu_samples > 0).then(|| self.gpu_ms_sum / f64::from(self.gpu_samples)),
            render_scale,
            width: size.0,
            height: size.1,
            level,
            economy: economy.min(crate::orcamento_quadro::MAX_NIVEL),
        };
        self.window_start_ms = Some(now_ms);
        self.frames = 0;
        self.gpu_ms_sum = 0.0;
        self.gpu_samples = 0;
        Some(msg)
    }

    /// Janela parada (convergido, nada a desenhar): zera a contagem para o próximo quadro abrir uma
    /// janela nova em vez de calcular fps sobre o tempo ocioso.
    pub fn idle(&mut self) {
        self.window_start_ms = None;
        self.frames = 0;
        self.gpu_ms_sum = 0.0;
        self.gpu_samples = 0;
    }
}

/// Entrada de um quadro da máquina do laço.
#[derive(Debug, Clone, Copy)]
pub struct LoopInput {
    pub now_ms: u64,
    /// Tamanho pedido pela janela, em pixels físicos.
    pub want_size: (u32, u32),
    pub visible: bool,
    /// A janela foi exposta de novo.
    pub expose: bool,
}

/// Decisão da máquina do laço para um quadro.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct LoopStep {
    /// Janela oculta: não adquire textura nem renderiza.
    pub hidden: bool,
    /// Novo tamanho de apresentação (um único `configure` neste quadro).
    pub resize: Option<(u32, u32)>,
    /// Reapresentar o último quadro sem renderizar de novo (`Expose`, volta a ficar visível).
    pub represent: bool,
}

/// Máquina do laço guiado por evento: só decide; quem executa é o renderizador.
#[derive(Debug, Default)]
pub struct LoopMachine {
    applied: Option<(u32, u32)>,
    last_configure_ms: Option<u64>,
    was_visible: bool,
    represent_pending: bool,
}

impl LoopMachine {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Tamanho já aplicado à superfície.
    #[must_use]
    pub fn applied(&self) -> Option<(u32, u32)> {
        self.applied
    }

    /// Um quadro. No máximo um `resize` por chamada e no mínimo [`CONFIGURE_MIN_INTERVAL_MS`] entre
    /// dois; tamanho com lado zero é ignorado (janela ainda sem rect).
    pub fn step(&mut self, input: LoopInput) -> LoopStep {
        if input.expose {
            self.represent_pending = true;
        }
        if !input.visible {
            self.was_visible = false;
            return LoopStep {
                hidden: true,
                ..LoopStep::default()
            };
        }
        if !self.was_visible {
            // Voltou a ficar visível: o conteúdo pode ter sumido enquanto estava oculto.
            self.was_visible = true;
            self.represent_pending = true;
        }
        let mut step = LoopStep::default();
        let (width, height) = input.want_size;
        if width > 0 && height > 0 && self.applied != Some(input.want_size) {
            let due = self
                .last_configure_ms
                .is_none_or(|last| input.now_ms.saturating_sub(last) >= CONFIGURE_MIN_INTERVAL_MS);
            if due {
                self.applied = Some(input.want_size);
                self.last_configure_ms = Some(input.now_ms);
                step.resize = Some(input.want_size);
                // Quadro novo no tamanho novo vem do próprio gate (a chave de tamanho mudou).
                self.represent_pending = false;
            }
        }
        if self.represent_pending && step.resize.is_none() && self.applied.is_some() {
            self.represent_pending = false;
            step.represent = true;
        }
        step
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(now_ms: u64, size: (u32, u32), visible: bool, expose: bool) -> LoopInput {
        LoopInput {
            now_ms,
            want_size: size,
            visible,
            expose,
        }
    }

    #[test]
    fn compartilhado_empacota_o_tamanho_e_consome_o_redesenho() {
        let shared = NativeShared::new();
        assert_eq!(shared.size(), (0, 0));
        shared.set_size(2_560, 1_300);
        assert_eq!(shared.size(), (2_560, 1_300));
        assert!(!shared.visible());
        shared.set_visible(true);
        assert!(shared.visible());
        assert!(!shared.take_redraw());
        shared.request_redraw();
        assert!(shared.take_redraw());
        assert!(!shared.take_redraw());
        assert!(!shared.is_closed());
        shared.close();
        assert!(shared.is_closed());
    }

    #[test]
    fn camera_nativa_usa_ultimo_vence_sem_fila_e_rejeita_revisao_velha() {
        let shared = NativeShared::new();
        let cam = |x: f64| -> render_protocol::Camera {
            serde_json::from_value(json!({
                "projection": "perspective",
                "position": { "x": x, "y": -5.0, "z": 2.0 },
                "target": { "x": 0.0, "y": 0.0, "z": 1.0 },
                "up": { "x": 0.0, "y": 0.0, "z": 1.0 },
                "fovY": 1.0,
                "near": 0.1,
                "far": 1000.0
            }))
            .expect("câmera válida")
        };

        assert!(!shared.has_pending_camera());
        assert!(shared.take_latest_camera().is_none());
        assert!(!shared.publish_camera(0, cam(1.0)), "revisão 0 deve ser recusada");

        assert!(shared.publish_camera(1, cam(1.0)));
        assert!(shared.publish_camera(2, cam(2.0)));
        assert!(shared.publish_camera(3, cam(3.0)));
        assert!(!shared.publish_camera(2, cam(9.0)), "revisão menor deve ser descartada");
        assert!(!shared.publish_camera(3, cam(9.0)), "revisão igual deve ser descartada");

        assert!(shared.has_pending_camera());
        assert_eq!(shared.camera_rev(), 3);
        let latest = shared.take_latest_camera().expect("pose mais recente disponível");
        assert_eq!(latest.revision, 3);
        assert_eq!(latest.camera.position.x, 3.0);
        assert!(!shared.has_pending_camera());
        assert!(shared.take_latest_camera().is_none(), "nunca pode enfileirar poses antigas");
    }

    #[test]
    fn primeiro_quadro_configura_uma_vez_e_depois_nada() {
        let mut machine = LoopMachine::new();
        let first = machine.step(input(0, (800, 600), true, false));
        assert_eq!(first.resize, Some((800, 600)));
        assert!(!first.hidden);
        // O mesmo tamanho nos quadros seguintes não reconfigura.
        for t in [16, 33, 50, 100] {
            assert_eq!(machine.step(input(t, (800, 600), true, false)).resize, None);
        }
    }

    #[test]
    fn arrasto_do_divisor_reconfigura_no_maximo_a_cada_33_ms() {
        let mut machine = LoopMachine::new();
        assert!(machine.step(input(0, (800, 600), true, false)).resize.is_some());
        let mut configures = 0;
        // Tamanho novo a cada quadro de 16 ms, por 320 ms.
        for i in 1..=20_u32 {
            let step = machine.step(input(u64::from(i) * 16, (800 + i * 4, 600), true, false));
            if step.resize.is_some() {
                configures += 1;
            }
        }
        // Quadros de 16 ms: o intervalo de 33 ms vira um configure a cada 3 quadros (48 ms), nunca um por quadro (20).
        assert!((5..=7).contains(&configures), "configures = {configures}");
        // O último tamanho acaba aplicado quando o arrasto para.
        let settled = machine.step(input(1_000, (880, 600), true, false));
        assert_eq!(settled.resize.or(machine.applied()), Some((880, 600)));
    }

    #[test]
    fn nunca_dois_resizes_no_mesmo_quadro() {
        let mut machine = LoopMachine::new();
        let a = machine.step(input(100, (640, 480), true, false));
        let b = machine.step(input(100, (700, 480), true, false));
        assert!(a.resize.is_some());
        assert_eq!(b.resize, None, "o segundo resize no mesmo instante espera o intervalo");
    }

    #[test]
    fn tamanho_zero_e_ignorado() {
        let mut machine = LoopMachine::new();
        assert_eq!(machine.step(input(0, (0, 0), true, false)), LoopStep::default());
        assert_eq!(machine.step(input(40, (0, 300), true, false)).resize, None);
        assert_eq!(machine.applied(), None);
    }

    #[test]
    fn oculta_nao_desenha_e_ao_voltar_reapresenta() {
        let mut machine = LoopMachine::new();
        assert!(machine.step(input(0, (800, 600), true, false)).resize.is_some());
        let hidden = machine.step(input(50, (800, 600), false, false));
        assert!(hidden.hidden);
        assert_eq!(hidden.resize, None);
        let back = machine.step(input(100, (800, 600), true, false));
        assert!(!back.hidden);
        assert!(back.represent, "ao voltar a ficar visível o último quadro é reapresentado");
        assert!(!machine.step(input(116, (800, 600), true, false)).represent);
    }

    #[test]
    fn expose_pede_reapresentar_uma_vez() {
        let mut machine = LoopMachine::new();
        assert!(machine.step(input(0, (800, 600), true, false)).resize.is_some());
        let step = machine.step(input(20, (800, 600), true, true));
        assert!(step.represent);
        assert!(!machine.step(input(36, (800, 600), true, false)).represent);
    }

    #[test]
    fn expose_junto_de_resize_deixa_o_quadro_novo_cobrir() {
        let mut machine = LoopMachine::new();
        assert!(machine.step(input(0, (800, 600), true, false)).resize.is_some());
        let step = machine.step(input(100, (900, 600), true, true));
        assert_eq!(step.resize, Some((900, 600)));
        assert!(!step.represent, "o quadro renderizado no tamanho novo substitui o antigo");
    }

    #[test]
    fn modo_segue_movimento_e_convergencia() {
        assert_eq!(mode_for(true, true, true), RenderMode::Interactive);
        assert_eq!(mode_for(false, true, false), RenderMode::Refining);
        assert_eq!(mode_for(false, false, true), RenderMode::Refining);
        assert_eq!(mode_for(false, false, false), RenderMode::Converged);
        assert_eq!(RenderMode::Converged.as_str(), "converged");
    }

    #[test]
    fn estado_so_sai_na_mudanca_de_modo_ou_a_cada_100_ms() {
        let mut tracker = StateTracker::default();
        let state = |mode, samples| RenderStateMsg {
            mode,
            samples,
            target_samples: 300,
        };
        assert!(tracker.observe(0, state(RenderMode::Interactive, 1)).is_some());
        // Mesmo modo, amostras mudando dentro de 100 ms: calado.
        assert!(tracker.observe(16, state(RenderMode::Interactive, 2)).is_none());
        // Mudança de modo sai na hora.
        assert!(tracker.observe(20, state(RenderMode::Refining, 3)).is_some());
        assert!(tracker.observe(40, state(RenderMode::Refining, 4)).is_none());
        // Passou 100 ms: a contagem nova sai.
        assert_eq!(tracker.observe(130, state(RenderMode::Refining, 9)).map(|s| s.samples), Some(9));
        // Igual ao último: nada.
        assert!(tracker.observe(400, state(RenderMode::Refining, 9)).is_none());
        let converged = tracker.observe(410, state(RenderMode::Converged, 9)).unwrap();
        assert_eq!(converged.event().payload["mode"], "converged");
        assert_eq!(converged.event().payload["targetSamples"], 300);
    }

    #[test]
    fn estatisticas_fecham_a_cada_meio_segundo() {
        let mut meter = StatsMeter::default();
        let mut out = None;
        // 60 fps: um quadro a cada ~16,67 ms.
        for i in 0..=30_u64 {
            if let Some(stats) = meter.on_present(i * 1_000 / 60, Some(4.0), 0.75, (1_920, 1_080), NivelQualidade::Alto, 2) {
                out = Some(stats);
            }
        }
        let stats = out.expect("uma janela fechou");
        assert!((stats.fps - 60.0).abs() < 4.0, "fps = {}", stats.fps);
        assert!((stats.frame_ms - 16.7).abs() < 1.5, "frame_ms = {}", stats.frame_ms);
        assert_eq!(stats.gpu_ms, Some(4.0));
        assert_eq!((stats.width, stats.height), (1_920, 1_080));
        assert_eq!(stats.level, NivelQualidade::Alto);
        assert_eq!(stats.economy, 2);
        let event = stats.event();
        assert_eq!(event.name, "render.stats");
        assert_eq!(event.payload["renderScale"], 0.75);
        assert_eq!(event.payload["level"], "alto");
        assert_eq!(event.payload["economy"], 2);
        // Sem tempo de GPU, o campo vai nulo; economia fora da faixa é presa em 3.
        let mut meter = StatsMeter::default();
        let stats = (0..40_u64)
            .find_map(|i| meter.on_present(i * 20, None, 1.0, (10, 10), NivelQualidade::Referencia, 9))
            .expect("fecha");
        assert!(stats.event().payload["gpuMs"].is_null());
        assert_eq!(stats.event().payload["level"], "referencia");
        assert_eq!(stats.event().payload["economy"], 3);
    }

    #[test]
    fn ocioso_reinicia_a_janela_sem_inflar_o_fps() {
        let mut meter = StatsMeter::default();
        assert!(meter.on_present(0, None, 1.0, (1, 1), NivelQualidade::Basico, 0).is_none());
        meter.idle();
        // Cinco segundos depois, um quadro novo abre janela nova em vez de fechar a antiga com fps 0,2.
        assert!(meter.on_present(5_000, None, 1.0, (1, 1), NivelQualidade::Basico, 0).is_none());
    }

    #[test]
    fn elo_instala_e_remove() {
        let shared = Arc::new(NativeShared::new());
        let link = Arc::new(NativeLink {
            shared: Arc::clone(&shared),
            factory: Box::new(|| Err("teste".to_owned())),
            events: Box::new(|_| {}),
        });
        install(link);
        assert!(self::link().is_some());
        uninstall();
        assert!(self::link().is_none());
        assert!(shared.is_closed());
    }
}
