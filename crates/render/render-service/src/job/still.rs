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
use render_post::CAPTURE_JITTER_SAMPLES;
use render_protocol::render::{Backend, CapturePreset, JobDoneMsg, OutputFile, Stats, StillFormat};
use render_protocol::{Envelope, JobErrorCode, JobErrorMsg, JobKind, Message, Phase, RenderSettings, StillRequest};

use crate::atmosphere_link::CloudPreviewSnapshot;
use crate::captura_blocos::{coarse_dimensions, PendingTiledOidn, TiledCaptureOptions};
use crate::frame_graph::{CaptureAccumulation, CapturePrepStage, Frame, FrameError, FrameGraph};
use crate::job::output::{write_png_atomic_bytes, write_png_cancellable, OutputPolicy, OutputTarget};
use crate::job::state::{JobPhase, JobState};
use crate::job::{CancelToken, LiveOutput, StillError, StopToken};
use crate::perfil_etapas::RegistrarEtapas;

/// Alvo de amostras da captura (W35a).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CaptureTarget {
    /// N amostras exatas (`1..=65 536`).
    Fixed(u32),
    /// "Até eu parar": acumula até `render.job.stop` (ou o `deadlineMs`).
    UntilStopped,
}

impl CaptureTarget {
    /// `output.samples`/`output.untilStopped` → alvo. `0` (auto legado) usa o padrão do still.
    #[must_use]
    pub fn from_output(samples: u32, until_stopped: bool) -> Self {
        if until_stopped {
            Self::UntilStopped
        } else if samples == 0 {
            Self::Fixed(CAPTURE_JITTER_SAMPLES)
        } else {
            Self::Fixed(samples)
        }
    }

    #[must_use]
    pub const fn total(self) -> Option<u32> {
        match self {
            Self::Fixed(n) => Some(n),
            Self::UntilStopped => None,
        }
    }
}

/// Progresso de uma amostra acumulada (sem pixels; a prévia vai por [`LiveOutput`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CaptureTick {
    pub samples_done: u32,
    pub samples_total: Option<u32>,
}

/// W75: avanço dentro de uma etapa da preparação (0..1 na própria etapa).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CapturePrepTick {
    pub stage: CapturePrepStage,
    /// `0,0` no começo da etapa e `1,0` no fim; valores não finitos viram `0,0`.
    pub progress: f64,
}

/// Tudo que a captura precisa além de cena/câmera/settings (W35a).
pub struct CaptureControl<'a> {
    pub target: CaptureTarget,
    pub cancel: &'a CancelToken,
    pub stop: &'a StopToken,
    pub deadline_at: Option<Instant>,
    pub live: &'a LiveOutput,
    pub on_sample: &'a mut dyn FnMut(CaptureTick),
    /// W75: etapas da preparação (pipelines, nuvens, luz indireta) antes da 1ª amostra.
    pub on_prepare: &'a mut dyn FnMut(CapturePrepTick),
    /// Ficha render-estabilidade item 2: pasta temporária do job para checkpoint dos blocos.
    pub checkpoint: Option<&'a std::path::Path>,
}

/// Faixa da fase `preparing` no still (W75): a preparação ocupa `0,08..0,20` e as amostras
/// continuam de `0,20` a `0,86` como antes.
// spec: ficha W75 (2026-11-28) — preparação termina onde a 1ª amostra começa (PROTOCOLO §5.3).
pub const CAPTURE_PREP_START: f64 = 0.08;
// spec: ficha W75 (2026-11-28) — pipelines (criação/compilação) ocupam 2 pontos percentuais.
pub const CAPTURE_PREP_PIPELINES_END: f64 = 0.10;
// spec: ficha W75 (2026-11-28) — nuvens ocupam 5 pontos percentuais (cache por direção).
pub const CAPTURE_PREP_CLOUDS_END: f64 = 0.15;
// spec: ficha W75 (2026-11-28) — luz indireta fecha a preparação em 0,20 (DDGI).
pub const CAPTURE_PREP_GI_END: f64 = 0.20;

/// Fração global (`JobState`) de um avanço de etapa. Pura: os literais dos testes vêm da tabela
/// acima, não do código que a consome.
#[must_use]
pub fn prep_fraction(stage: CapturePrepStage, progress: f64) -> f64 {
    let progress = if progress.is_finite() { progress.clamp(0.0, 1.0) } else { 0.0 };
    let (start, end) = match stage {
        CapturePrepStage::Pipelines => (CAPTURE_PREP_START, CAPTURE_PREP_PIPELINES_END),
        CapturePrepStage::Clouds => (CAPTURE_PREP_PIPELINES_END, CAPTURE_PREP_CLOUDS_END),
        CapturePrepStage::IndirectLight => (CAPTURE_PREP_CLOUDS_END, CAPTURE_PREP_GI_END),
    };
    start + (end - start) * progress
}

/// Intervalo mínimo entre quadros ao vivo no canal da prévia (≤ ~4 Hz, W35a).
// spec: ficha W35a (2026-11-26) — no máximo ~4 quadros por segundo no canal da prévia.
pub const CAPTURE_PREVIEW_INTERVAL_MS: u64 = 250;
/// Meia-vida da barra em "até eu parar" (sem total): a fração tende a 0,86 sem nunca saltar.
// spec: ficha W35a (2026-11-26) — fração assintótica para a captura sem alvo.
const CAPTURE_PROGRESS_HALF_SAMPLES: f64 = 32.0;

/// Resultado da remoção de ruído (OIDN) da última captura, para o `done` dizer a verdade ao usuário
/// em vez de entregar uma imagem crua em silêncio.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum DenoiseReport {
    /// O usuário desligou a remoção de ruído (ou o renderer não faz esse passo).
    #[default]
    NotRequested,
    /// O filtro rodou na imagem final.
    Applied,
    /// Pedida, mas a biblioteca Intel OIDN não carregou neste computador.
    Unavailable,
    /// Pedida e carregada, mas o filtro falhou na execução.
    Failed,
}

impl DenoiseReport {
    /// `(denoised, denoise_warning)` do `stats` do `done`.
    #[must_use]
    pub const fn wire(self) -> (Option<bool>, Option<&'static str>) {
        match self {
            Self::NotRequested => (None, None),
            Self::Applied => (Some(true), None),
            Self::Unavailable => (Some(false), Some("unavailable")),
            Self::Failed => (Some(false), Some("failed")),
        }
    }
}

/// Renderer abstrato do still: recebe o alvo no tamanho do pedido e devolve o LDR RGBA8 (sRGB).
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

    /// W75: prepara o grafo e os recursos da captura **antes** das amostras, relatando cada
    /// etapa por [`CaptureControl::on_prepare`]. O default não faz nada: os dublês de teste que só
    /// implementam [`Self::render`] continuam funcionando (a 1ª amostra apenas começa antes).
    fn prepare_capture(
        &mut self,
        _width: u32,
        _height: u32,
        _scene: &SceneSnapshot,
        _camera: &CoreCamera,
        _settings: &CoreSettings,
        _control: &mut CaptureControl<'_>,
    ) -> Result<(), StillError> {
        Ok(())
    }

    /// Captura com alvo livre/até parar, prévia ao vivo e progresso por amostra (W35a).
    /// O default preserva os renderers de teste que só implementam [`Self::render`].
    fn render_capture(
        &mut self,
        width: u32,
        height: u32,
        scene: &SceneSnapshot,
        camera: &CoreCamera,
        settings: &CoreSettings,
        control: &mut CaptureControl<'_>,
    ) -> Result<Frame, StillError> {
        self.render(width, height, scene, camera, settings, control.cancel)
    }

    /// Verdadeiro quando o pós-filtro IA (OIDN) vai rodar na fase `denoising` ao fim das amostras.
    fn will_denoise_capture(&self, _settings: &CoreSettings) -> bool {
        false
    }

    /// Executa o filtro IA único sobre o resultado acumulado respeitando `cancel` e `deadline_at`.
    fn denoise_capture(
        &mut self,
        _settings: &CoreSettings,
        _frame: &mut Frame,
        _cancel: &CancelToken,
        _deadline_at: Option<Instant>,
    ) -> Result<bool, StillError> {
        Ok(false)
    }

    /// O que aconteceu com a remoção de ruído na última captura (vai no `stats` do `done`).
    fn denoise_report(&self) -> DenoiseReport {
        DenoiseReport::NotRequested
    }

    /// Junta ao destino o perfil de etapas coletado por este renderer na captura corrente.
    /// Renderers de teste que só implementam `render` herdam o default vazio.
    fn anexar_perfil(&self, _destino: &mut RegistrarEtapas) {}
}

/// Amostras já acumuladas pelo repouso estacionário na mesma resolução do pedido (G-repouso-2).
#[derive(Debug, Clone)]
pub struct CaptureSeed {
    pub width: u32,
    pub height: u32,
    pub samples: u32,
    pub pixels: Vec<u8>,
}

/// Estado quente da prévia emprestado para a captura still (volta ao `PreviewRenderer` no terminal).
pub struct CaptureHandoff {
    pub graph: Option<FrameGraph>,
    pub seed: Option<CaptureSeed>,
    /// Último quadro mostrado pela prévia (fundo do canvas ao vivo da captura em blocos).
    pub base: Option<crate::captura_blocos::QuadroBase>,
}

/// Renderer real. Fontes do grafo, por prioridade: (1) o `FrameGraph` quente emprestado pelo
/// repouso da prévia (BVH, DDGI convergido, cache de nuvens, EV e, se câmera/cena/settings não
/// mudaram, amostras acumuladas: a captura começa dali); (2) o grafo pré-aquecido em segundo
/// plano pela sessão (W75: pipelines, sombra e DDGI alocados, sem convergência); (3) um grafo novo.
/// A preparação (`prepare_capture`) é separada das amostras para o job publicar as etapas.
#[derive(Default)]
pub struct GpuStillRenderer {
    cloud_snapshot: Option<CloudPreviewSnapshot>,
    /// W65: EV da auto-exposição que a prévia aplicava no clique; congelado no still.
    exposure_ev: Option<f32>,
    /// Grafo quente emprestado da prévia (devolvido ao final da captura para reaproveitamento).
    handoff_graph: Option<FrameGraph>,
    /// Amostras acumuladas em repouso na resolução exata do still (mesma câmera/cena/settings).
    seed: Option<CaptureSeed>,
    /// Último quadro da prévia: fundo do canvas ao vivo.
    base_previa: Option<crate::captura_blocos::QuadroBase>,
    /// W75: grafo criado em segundo plano na sessão; consumido uma vez na preparação.
    warm_graph: Option<FrameGraph>,
    /// Grafo em uso pela captura (o emprestado, o pré-aquecido ou um criado aqui).
    graph: Option<FrameGraph>,
    /// Acumulação em andamento entre [`StillRenderer::prepare_capture`] e `render_capture`.
    state: Option<CaptureAccumulation>,
    /// EV congelado da última captura para a fase final `denoising`.
    last_frozen_ev: Option<f32>,
    /// Buffers HDR lineares + guias acumulados na captura em blocos aguardando a Pass 2 de OIDN global.
    pending_oidn: Option<PendingTiledOidn>,
    /// Resultado do OIDN da captura corrente (`done.stats.denoised`).
    denoise_report: DenoiseReport,
    /// Perfil de tempo por etapa da captura corrente (preparação, traçado, ruído, pós).
    perfil: RegistrarEtapas,
}

impl std::fmt::Debug for GpuStillRenderer {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("GpuStillRenderer")
            .field("cloud_snapshot", &self.cloud_snapshot.is_some())
            .field("exposure_ev", &self.exposure_ev)
            .field("has_handoff_graph", &self.handoff_graph.is_some())
            .field("seed_samples", &self.seed.as_ref().map(|s| s.samples))
            .field("warm_graph", &self.warm_graph.is_some())
            .finish_non_exhaustive()
    }
}

impl GpuStillRenderer {
    /// Cria o renderer still opcionalmente alinhado ao instante de nuvens da prévia (W31 item 1).
    #[must_use]
    pub const fn new(cloud_snapshot: Option<CloudPreviewSnapshot>) -> Self {
        Self::new_with_preview_and_graph(cloud_snapshot, None, None)
    }

    /// Como [`Self::new`], herdando também o EV da auto-exposição da prévia no clique (W65).
    #[must_use]
    pub const fn new_with_exposure_ev(cloud_snapshot: Option<CloudPreviewSnapshot>, exposure_ev: Option<f32>) -> Self {
        Self::new_with_preview_and_graph(cloud_snapshot, exposure_ev, None)
    }

    /// W75: como [`Self::new_with_exposure_ev`], recebendo o grafo pré-aquecido da sessão. O grafo
    /// já tem os pipelines compilados e o mapa de sombra/DDGI do plano de captura.
    #[must_use]
    pub const fn new_with_preview_and_graph(cloud_snapshot: Option<CloudPreviewSnapshot>, exposure_ev: Option<f32>, warm_graph: Option<FrameGraph>) -> Self {
        Self {
            cloud_snapshot,
            exposure_ev,
            handoff_graph: None,
            seed: None,
            base_previa: None,
            warm_graph,
            graph: None,
            state: None,
            last_frozen_ev: None,
            pending_oidn: None,
            denoise_report: DenoiseReport::NotRequested,
            perfil: RegistrarEtapas::novo(),
        }
    }

    /// Cria o renderer herdando grafo quente e amostras acumuladas do repouso estacionário; sem
    /// grafo emprestado, usa o pré-aquecido da sessão (`warm_graph`, W75) quando houver.
    #[must_use]
    pub fn new_with_handoff(
        cloud_snapshot: Option<CloudPreviewSnapshot>,
        exposure_ev: Option<f32>,
        handoff: Option<CaptureHandoff>,
        warm_graph: Option<FrameGraph>,
    ) -> Self {
        let (handoff_graph, seed, base_previa) = match handoff {
            Some(h) => (h.graph, h.seed, h.base),
            None => (None, None, None),
        };
        Self {
            cloud_snapshot,
            exposure_ev,
            handoff_graph,
            seed,
            base_previa,
            warm_graph,
            graph: None,
            state: None,
            last_frozen_ev: None,
            pending_oidn: None,
            denoise_report: DenoiseReport::NotRequested,
            perfil: RegistrarEtapas::novo(),
        }
    }

    /// Devolve o grafo (se ainda vivo após a captura) para restaurar a prévia sem rebuild.
    pub fn take_graph(&mut self) -> Option<FrameGraph> {
        self.graph.take().or_else(|| self.handoff_graph.take()).or_else(|| self.warm_graph.take())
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
        let mut on_sample = |_tick: CaptureTick| {};
        let mut on_prepare = |_tick: CapturePrepTick| {};
        let mut control = CaptureControl {
            target: CaptureTarget::Fixed(CAPTURE_JITTER_SAMPLES),
            cancel,
            stop: &StopToken::new(),
            deadline_at: None,
            live: &LiveOutput::default(),
            on_sample: &mut on_sample,
            on_prepare: &mut on_prepare,
            checkpoint: None,
        };
        let mut frame = self.render_capture(width, height, scene, camera, settings, &mut control)?;
        if self.will_denoise_capture(settings) {
            let _ = self.denoise_capture(settings, &mut frame, cancel, None)?;
        }
        Ok(frame)
    }

    fn prepare_capture(
        &mut self,
        width: u32,
        height: u32,
        scene: &SceneSnapshot,
        camera: &CoreCamera,
        settings: &CoreSettings,
        control: &mut CaptureControl<'_>,
    ) -> Result<(), StillError> {
        if self.state.is_some() {
            return Ok(());
        }
        self.perfil = RegistrarEtapas::novo();
        let cancel = control.cancel;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        if control.deadline_at.is_some_and(|at| Instant::now() >= at) {
            return Err(StillError::Timeout);
        }
        self.last_frozen_ev = None;
        (control.on_prepare)(CapturePrepTick {
            stage: CapturePrepStage::Pipelines,
            progress: 0.0,
        });
        let (coarse_w, coarse_h) = coarse_dimensions(width, height);
        // Nunca redimensiona o grafo para 4K: Pass 0 usa resolução `<= 960×540` e Pass 1 roda em blocos 64×64.
        let pipelines_t0 = Instant::now();
        // Reaproveita também o grafo da captura anterior deste renderer: recriá-lo descartava o
        // cache de nuvens/DDGI e a captura seguinte pagava a geração fria de novo.
        let mut graph = match self
            .handoff_graph
            .take()
            .or_else(|| self.warm_graph.take())
            .or_else(|| self.graph.take())
        {
            Some(mut graph) => {
                if graph.dimensions() != (coarse_w, coarse_h) {
                    graph.resize(coarse_w, coarse_h);
                }
                graph
            }
            None => FrameGraph::new(coarse_w, coarse_h).map_err(|error| StillError::from_gpu(error.to_string()))?,
        };
        self.perfil
            .registrar("pipelines", pipelines_t0.elapsed().as_secs_f64() * 1000.0);
        if control.deadline_at.is_some_and(|at| Instant::now() >= at) {
            self.graph = Some(graph);
            return Err(StillError::Timeout);
        }
        self.seed = None;
        self.pending_oidn = None;
        // W31: a captura usa o mesmo tempo/vento das nuvens exibido pela prévia no clique.
        let snapshot = self.cloud_snapshot.or_else(|| graph.cloud_preview_snapshot());
        graph.set_capture_cloud_snapshot(snapshot);
        // W65: o EV vem do pedido (prévia no clique); sem ele, o grafo novo mede a 1ª amostra.
        graph.set_capture_exposure_ev(self.exposure_ev);
        (control.on_prepare)(CapturePrepTick {
            stage: CapturePrepStage::Pipelines,
            progress: 1.0,
        });
        let mut report = |stage: CapturePrepStage, progress: f64| {
            (control.on_prepare)(CapturePrepTick { stage, progress });
        };
        graph.reiniciar_perfil();
        let begun = graph.begin_capture_with_progress_and_deadline(scene, camera, settings, &|| cancel.is_cancelled(), control.deadline_at, &mut report);
        let perfil_grafo = graph.tomar_perfil();
        self.perfil.fundir(&perfil_grafo);
        let state = match begun {
            Ok(state) => state.seeded(self.seed.as_ref().map_or(0, |seed| seed.samples)),
            Err(error) => {
                // O grafo quente volta ao renderer para restaurar a prévia mesmo no erro.
                self.graph = Some(graph);
                return Err(map_frame_error(error));
            }
        };
        if let Some(seed) = self.seed.as_ref() {
            graph.seed_still_hdr_accum(seed.samples, settings);
        }
        self.graph = Some(graph);
        self.state = Some(state);
        Ok(())
    }

    fn render_capture(
        &mut self,
        width: u32,
        height: u32,
        scene: &SceneSnapshot,
        camera: &CoreCamera,
        settings: &CoreSettings,
        control: &mut CaptureControl<'_>,
    ) -> Result<Frame, StillError> {
        let cancel = control.cancel;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        if control.deadline_at.is_some_and(|at| Instant::now() >= at) {
            return Err(StillError::Timeout);
        }
        if self.state.is_none() {
            self.prepare_capture(width, height, scene, camera, settings, control)?;
        }
        let mut graph = self.graph.take().ok_or_else(|| StillError::Internal("grafo da captura ausente".to_owned()))?;
        let state = self
            .state
            .take()
            .ok_or_else(|| StillError::Internal("acumulação da captura ausente".to_owned()))?;
        self.last_frozen_ev = state.frozen_ev();
        let explicit_samples = match control.target {
            CaptureTarget::Fixed(n) if n != CAPTURE_JITTER_SAMPLES => Some(n),
            _ => None,
        };
        let on_sample = &mut *control.on_sample;
        // Remoção de ruído pedida (padrão) mas sem a biblioteca: avisa em vez de entregar crua em silêncio.
        self.denoise_report = if settings.quality.ai_denoise_enabled() && !render_post::oidn::is_oidn_available() {
            eprintln!("[hestia-render] aviso: remoção de ruído (Intel OIDN) indisponível; a captura sai sem filtro");
            DenoiseReport::Unavailable
        } else {
            DenoiseReport::NotRequested
        };
        let run_final_oidn = !self.will_denoise_capture(settings);
        graph.set_capture_checkpoint_dir(control.checkpoint.map(std::path::Path::to_path_buf));
        let tiled = {
            let mut progress_cb = |done: u32, total: u32| {
                on_sample(CaptureTick {
                    samples_done: done,
                    samples_total: Some(total),
                });
            };
            let mut opts = TiledCaptureOptions {
                target_w: width,
                target_h: height,
                explicit_samples,
                live: Some(control.live),
                cancel: &|| cancel.is_cancelled(),
                stop: &|| control.stop.is_stopped(),
                deadline_at: control.deadline_at,
                on_progress: &mut progress_cb,
                run_final_oidn,
                base: self.base_previa.as_ref(),
            };
            graph.run_tiled_capture(scene, camera, settings, &mut opts)
        };
        let perfil_grafo = graph.tomar_perfil();
        self.perfil.fundir(&perfil_grafo);
        graph.set_capture_checkpoint_dir(None);
        self.graph = Some(graph);
        let result = tiled.map_err(map_frame_error)?;
        if cancel.is_cancelled() {
            self.pending_oidn = None;
            return Err(StillError::Cancelled);
        }
        self.pending_oidn = result.pending_oidn;
        Ok(result.frame)
    }

    fn will_denoise_capture(&self, settings: &CoreSettings) -> bool {
        settings.quality.ai_denoise_enabled() && render_post::oidn::is_oidn_available()
    }

    fn denoise_report(&self) -> DenoiseReport {
        self.denoise_report
    }

    fn anexar_perfil(&self, destino: &mut RegistrarEtapas) {
        destino.fundir(&self.perfil);
    }

    fn denoise_capture(&mut self, settings: &CoreSettings, frame: &mut Frame, cancel: &CancelToken, deadline_at: Option<Instant>) -> Result<bool, StillError> {
        let Some(mut pending) = self.pending_oidn.take() else {
            if let Some(graph) = self.graph.as_mut() {
                graph.clear_still_hdr_accum();
            }
            return Ok(false);
        };
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        if deadline_at.is_some_and(|at| Instant::now() >= at) {
            return Err(StillError::Timeout);
        }
        let mut graph = self.graph.take().ok_or_else(|| StillError::Internal("grafo da captura ausente".to_owned()))?;
        let oidn_started = Instant::now();
        let denoise_t0 = Instant::now();
        let mut ran_oidn = false;
        let mut fallback_ran = false;
        if pending.already_denoised {
            ran_oidn = true;
            self.denoise_report = DenoiseReport::Applied;
        } else if self.will_denoise_capture(settings) {
            self.denoise_report = DenoiseReport::Failed;
            match render_post::oidn::OidnSession::open(Some(render_post::oidn::oidn_burst_threads_here())) {
                Ok(mut session) => match session.denoise_hdr_cancellable(&mut pending.buffers, &|| cancel.is_cancelled()) {
                    Ok(()) => {
                        ran_oidn = true;
                        self.denoise_report = DenoiseReport::Applied;
                    }
                    Err(render_post::oidn::OidnError::Cancelled) => {
                        graph.clear_still_hdr_accum();
                        self.graph = Some(graph);
                        return Err(StillError::Cancelled);
                    }
                    Err(error) => eprintln!("[hestia-render] aviso: a remoção de ruído (OIDN) falhou ({error}); a captura sai sem filtro"),
                },
                Err(error) => {
                    self.denoise_report = DenoiseReport::Unavailable;
                    eprintln!("[hestia-render] aviso: remoção de ruído (OIDN) indisponível ({error}); a captura sai sem filtro");
                }
            }
        }
        if !ran_oidn && settings.quality.ai_denoise_enabled() && render_post::denoise_simples::denoise_guided_hdr(&mut pending.buffers) {
            fallback_ran = true;
            // Reserva: sem o OIDN (ausente ou com falha) a captura não sai crua; o relatório continua dizendo a verdade.
            eprintln!("[hestia-render] aviso: filtro simples de reserva aplicado no lugar do OIDN");
        }
        if !pending.already_denoised && (ran_oidn || fallback_ran) {
            self.perfil
                .registrar("reducao_ruido", denoise_t0.elapsed().as_secs_f64() * 1000.0);
        }
        let tm_t0 = Instant::now();
        let pixels = graph.tonemap_hdr_rgb32_lightweight(
            pending.width,
            pending.height,
            &pending.buffers.color_rgb,
            settings,
            pending.frozen_ev.or(self.last_frozen_ev),
            pending.awb_bytes.as_ref(),
        );
        self.perfil
            .registrar("pos_processamento", tm_t0.elapsed().as_secs_f64() * 1000.0);
        graph.clear_still_hdr_accum();
        self.graph = Some(graph);
        let pixels = pixels.map_err(map_frame_error)?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        if deadline_at.is_some_and(|at| Instant::now() >= at) {
            return Err(StillError::Timeout);
        }
        frame.pixels = pixels;
        if ran_oidn {
            frame.stats.oidn_ms = pending.denoised_ms.or_else(|| Some(oidn_started.elapsed().as_secs_f64() * 1000.0));
        }
        Ok(ran_oidn)
    }
}

fn map_frame_error(error: FrameError) -> StillError {
    match error {
        FrameError::Cancelled => StillError::Cancelled,
        FrameError::Timeout => StillError::Timeout,
        other => StillError::from_gpu(other.to_string()),
    }
}

/// Soma determinística das amostras em LDR RGBA8 (sRGB já codificado pelo tonemap desde a W36).
///
/// A média é feita nos bytes sRGB (é o que o shader entrega); o dither gira por amostra e a média
/// cancela o ruído. Um alvo que não seja múltiplo do ciclo de 16 do Bayer fica com resíduo < ½ LSB.
pub(crate) struct Accumulator {
    width: u32,
    height: u32,
    sums: Vec<u32>,
    count: u32,
}

impl Accumulator {
    fn new(width: u32, height: u32) -> Self {
        Self {
            width,
            height,
            sums: vec![0; (width as usize) * (height as usize) * 4],
            count: 0,
        }
    }

    fn from_seed(seed: &CaptureSeed) -> Result<Self, StillError> {
        let expected = (seed.width as usize) * (seed.height as usize) * 4;
        if seed.samples == 0 || seed.pixels.len() != expected {
            return Err(StillError::Internal("seed de captura incompatível".to_owned()));
        }
        let sums = seed.pixels.iter().map(|&byte| u32::from(byte).saturating_mul(seed.samples)).collect();
        Ok(Self {
            width: seed.width,
            height: seed.height,
            sums,
            count: seed.samples,
        })
    }

    fn add(&mut self, frame: &Frame) -> Result<(), StillError> {
        if frame.width != self.width || frame.height != self.height || frame.pixels.len() != self.sums.len() {
            return Err(StillError::Internal(format!(
                "amostra {}×{} divergente do alvo {}×{}",
                frame.width, frame.height, self.width, self.height
            )));
        }
        for (sum, value) in self.sums.iter_mut().zip(&frame.pixels) {
            *sum += u32::from(*value);
        }
        self.count = self.count.saturating_add(1);
        Ok(())
    }

    /// Média por inteiro, arredondada para a metade para cima: exata e determinística.
    fn average(&self) -> Vec<u8> {
        let count = self.count.max(1);
        self.sums.iter().map(|sum| ((sum * 2 + count) / (2 * count)) as u8).collect()
    }

    /// Média por inteiro sem viés sistemático (arredondamento metade-para-par / banker's rounding).
    /// Com `count == 2`, evita o viés positivo de `+0.25/255` do metade-para-cima.
    fn average_unbiased(&self) -> Vec<u8> {
        let count = self.count.max(1);
        self.sums
            .iter()
            .map(|&sum| {
                let q = sum / count;
                let rem2 = (sum % count) * 2;
                let round_up = rem2 > count || (rem2 == count && (q & 1) == 1);
                (q + u32::from(round_up)).min(255) as u8
            })
            .collect()
    }

    /// Reduz a média acumulada para `dst_w × dst_h` por caixa (média de área, sem amostragem
    /// aleatória): o quadro da prévia é o mesmo ainda que a captura continue.
    pub(super) fn downsample(&self, dst_w: u32, dst_h: u32) -> Vec<u8> {
        let mut out = vec![0u8; (dst_w as usize) * (dst_h as usize) * 4];
        let count = u64::from(self.count.max(1));
        for y in 0..dst_h {
            let y0 = (u64::from(y) * u64::from(self.height) / u64::from(dst_h)) as u32;
            let y1 = (((u64::from(y) + 1) * u64::from(self.height) / u64::from(dst_h)) as u32).max(y0 + 1);
            for x in 0..dst_w {
                let x0 = (u64::from(x) * u64::from(self.width) / u64::from(dst_w)) as u32;
                let x1 = (((u64::from(x) + 1) * u64::from(self.width) / u64::from(dst_w)) as u32).max(x0 + 1);
                let pixels = u64::from(x1 - x0) * u64::from(y1 - y0);
                let denom = count * pixels;
                for channel in 0..4_usize {
                    let mut total: u64 = 0;
                    for sy in y0..y1.min(self.height) {
                        let row = (sy as usize) * (self.width as usize) * 4;
                        for sx in x0..x1.min(self.width) {
                            total += u64::from(self.sums[row + (sx as usize) * 4 + channel]);
                        }
                    }
                    let value = ((total * 2 + denom) / (2 * denom)) as u8;
                    let index = ((y as usize) * (dst_w as usize) + (x as usize)) * 4 + channel;
                    out[index] = value;
                }
            }
        }
        out
    }
}

/// Laço de acumulação do still, independente de GPU (unit testável): pede N quadros (ou até o
/// stop), soma em LDR e devolve a média. Consulta `cancel`/`stop` **entre** amostras.
#[cfg(test)]
pub(crate) fn accumulate_capture(
    target: CaptureTarget,
    cancel: &CancelToken,
    stop: &StopToken,
    deadline_at: Option<Instant>,
    sample: impl FnMut(u32) -> Result<Frame, StillError>,
    tick: impl FnMut(&Accumulator, CaptureTick) -> Result<(), StillError>,
) -> Result<Frame, StillError> {
    accumulate_capture_with_seed(target, cancel, stop, deadline_at, None, sample, tick)
}

/// Igual a [`accumulate_capture`], podendo continuar de uma média prévia acumulada no repouso.
#[cfg(test)]
pub(crate) fn accumulate_capture_with_seed(
    target: CaptureTarget,
    cancel: &CancelToken,
    stop: &StopToken,
    deadline_at: Option<Instant>,
    seed: Option<&CaptureSeed>,
    sample: impl FnMut(u32) -> Result<Frame, StillError>,
    tick: impl FnMut(&Accumulator, CaptureTick) -> Result<(), StillError>,
) -> Result<Frame, StillError> {
    accumulate_capture_with_options(
        AccumulateOptions {
            target,
            cancel,
            stop,
            deadline_at,
            seed,
            progressive_latest: false,
            unbiased_rounding: false,
        },
        sample,
        tick,
    )
}

pub(crate) struct AccumulateOptions<'a> {
    pub(crate) target: CaptureTarget,
    pub(crate) cancel: &'a CancelToken,
    pub(crate) stop: &'a StopToken,
    pub(crate) deadline_at: Option<Instant>,
    pub(crate) seed: Option<&'a CaptureSeed>,
    pub(crate) progressive_latest: bool,
    pub(crate) unbiased_rounding: bool,
}

/// Executa a acumulação do still; quando `progressive_latest` está ligado (`G-pathtrace`), cada
/// amostra já traz a média linear acumulada na GPU, portanto o último quadro é o mais convergido.
pub(crate) fn accumulate_capture_with_options(
    opts: AccumulateOptions<'_>,
    mut sample: impl FnMut(u32) -> Result<Frame, StillError>,
    mut tick: impl FnMut(&Accumulator, CaptureTick) -> Result<(), StillError>,
) -> Result<Frame, StillError> {
    let AccumulateOptions {
        target,
        cancel,
        stop,
        deadline_at,
        seed,
        progressive_latest,
        unbiased_rounding,
    } = opts;
    let mut accumulated: Option<Accumulator> = match seed {
        Some(seed) if seed.samples > 0 => Some(Accumulator::from_seed(seed)?),
        _ => None,
    };
    let mut last: Option<Frame> = None;
    let mut done = accumulated.as_ref().map_or(0, |acc| acc.count);
    loop {
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }
        if deadline_at.is_some_and(|at| Instant::now() > at) {
            return Err(StillError::Timeout);
        }
        if done > 0 {
            if stop.is_stopped() {
                break;
            }
            if let CaptureTarget::Fixed(total) = target {
                if done >= total {
                    if let (None, Some(acc)) = (&last, accumulated.as_ref()) {
                        let report = CaptureTick {
                            samples_done: done.min(total),
                            samples_total: Some(total),
                        };
                        tick(acc, report)?;
                    }
                    break;
                }
            }
        }
        let frame = sample(done)?;
        if accumulated.is_none() {
            accumulated = Some(Accumulator::new(frame.width, frame.height));
        }
        if progressive_latest {
            accumulated = Some(Accumulator::new(frame.width, frame.height));
        }
        let Some(acc) = accumulated.as_mut() else {
            return Err(StillError::Internal("acumulador ausente".to_owned()));
        };
        acc.add(&frame)?;
        last = Some(frame);
        done = done.saturating_add(1);
        let report = CaptureTick {
            samples_done: done,
            samples_total: target.total(),
        };
        tick(acc, report)?;
    }
    let acc = accumulated.ok_or(FrameError::EmptyFrame).map_err(map_frame_error)?;
    let average = || if unbiased_rounding { acc.average_unbiased() } else { acc.average() };
    let mut frame = match last {
        Some(frame) => {
            let mut f = frame;
            if !progressive_latest {
                f.pixels = average();
            }
            f
        }
        None => Frame::from_accumulated(acc.width, acc.height, average(), None),
    };
    frame.stats.samples = done;
    Ok(frame)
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
    run_still_with(request, scene, policy, renderer, cancel, &StopToken::new(), &LiveOutput::default(), progress)
}

/// Como [`run_still`], com "parar e salvar" (`stop`) e a prévia ao vivo (`live`) da W35a.
#[allow(clippy::too_many_arguments)]
pub fn run_still_with(
    request: &StillRequest,
    scene: &SceneSnapshot,
    policy: &OutputPolicy,
    renderer: &mut dyn StillRenderer,
    cancel: &CancelToken,
    stop: &StopToken,
    live: &LiveOutput,
    progress: &mut dyn FnMut(&JobState),
) -> StillOutcome {
    let started = Instant::now();
    let mut state = JobState::new(request.job_id.clone());
    progress(&state);
    let deadline = Duration::from_millis(u64::from(request.deadline_ms));
    let mut target: Option<OutputTarget> = None;
    let checkpoint = crate::job::checkpoint::JobCheckpoint::novo(&request.job_id, "still");

    let result = (|| -> Result<JobDoneMsg, StillError> {
        let mut perfil = RegistrarEtapas::novo();
        // 1. `preparing`: valida forma/paths antes de tocar em GPU.
        let cena_t0 = Instant::now();
        target = Some(policy.resolve(&request.output)?);
        let settings = to_core_settings(&request.settings)?;
        let camera = to_core_camera(&request.camera)?;
        if let Some(issue) = settings.validate().into_iter().next() {
            return Err(StillError::InvalidSettings(format!("{}: {}", issue.field, issue.message)));
        }
        camera.validate().map_err(|error| StillError::InvalidScene(format!("camera: {error}")))?;
        perfil
            .registrar("cena", cena_t0.elapsed().as_secs_f64() * 1000.0);
        check_deadline(started, deadline)?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }

        // 2. `preparing` (W75): nuvens, luz indireta e pipelines rodam **antes** das amostras e
        // relatam a própria fração. O 1º evento já saiu no início de `run_still_with`; a barra
        // avança dentro de `0,08..0,20` em vez de ficar parada até a 1ª amostra.
        enter(&mut state, JobPhase::Preparing, CAPTURE_PREP_START, progress)?;
        let capture_target = CaptureTarget::from_output(request.output.samples, request.output.until_stopped);
        let deadline_at = started.checked_add(deadline);
        {
            let mut on_prepare = |tick: CapturePrepTick| {
                let fraction = prep_fraction(tick.stage, tick.progress);
                let changed = fraction > state.fraction() || state.stage() != Some(tick.stage.as_str());
                let _ = state.set_fraction(fraction);
                state.set_stage(Some(tick.stage.as_str()));
                if changed {
                    progress(&state);
                }
            };
            let mut nenhuma_amostra = |_tick: CaptureTick| {};
            let mut control_prep = CaptureControl {
                target: capture_target,
                cancel,
                stop,
                deadline_at,
                live,
                on_sample: &mut nenhuma_amostra,
                on_prepare: &mut on_prepare,
                checkpoint: Some(checkpoint.dir()),
            };
            renderer.prepare_capture(request.output.width, request.output.height, scene, &camera, &settings, &mut control_prep)?;
        }
        state.set_stage(None);
        check_deadline(started, deadline)?;
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }

        // 3. `rendering`: alvo no tamanho do request (nunca o canvas da prévia). O número vem do
        // pedido (`output.samples`/`untilStopped`); `CAPTURE_JITTER_SAMPLES` é só o default do auto.
        enter(&mut state, JobPhase::Rendering, CAPTURE_PREP_GI_END, progress)?;
        let render_started = Instant::now();
        let mut seed_base_done: Option<u32> = None;
        let mut on_sample = |tick: CaptureTick| {
            let base = *seed_base_done.get_or_insert_with(|| tick.samples_done.saturating_sub(1));
            let new_done = tick.samples_done.saturating_sub(base);
            let elapsed_ms = render_started.elapsed().as_secs_f64() * 1000.0;
            let eta_ms = tick.samples_total.filter(|_| new_done > 0).map(|total| {
                let remaining = total.saturating_sub(tick.samples_done);
                (elapsed_ms * f64::from(remaining) / f64::from(new_done)).round() as u64
            });
            state.set_samples(tick.samples_done, tick.samples_total, eta_ms);
            let fraction = match tick.samples_total {
                Some(total) if total > 0 => 0.20 + 0.66 * f64::from(tick.samples_done.min(total)) / f64::from(total),
                _ => 0.20 + 0.66 * f64::from(tick.samples_done) / (f64::from(tick.samples_done) + CAPTURE_PROGRESS_HALF_SAMPLES),
            };
            let _ = state.set_fraction(fraction.min(0.86));
            progress(&state);
        };
        let mut ignora_preparo = |_tick: CapturePrepTick| {};
        let mut control = CaptureControl {
            target: capture_target,
            cancel,
            stop,
            deadline_at,
            live,
            on_sample: &mut on_sample,
            on_prepare: &mut ignora_preparo,
            checkpoint: Some(checkpoint.dir()),
        };
        let mut frame = renderer.render_capture(request.output.width, request.output.height, scene, &camera, &settings, &mut control)?;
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

        // 3b. `denoising`: pós-filtro IA (OIDN) uma única vez sobre a imagem acumulada.
        if renderer.will_denoise_capture(&settings) {
            enter(&mut state, JobPhase::Denoising, 0.86, progress)?;
            let _ = renderer.denoise_capture(&settings, &mut frame, cancel, deadline_at)?;
            check_deadline(started, deadline)?;
            if cancel.is_cancelled() {
                return Err(StillError::Cancelled);
            }
            enter(&mut state, JobPhase::Denoising, 0.91, progress)?;
        }

        renderer.anexar_perfil(&mut perfil);

        // 3. `encoding`: PNG 8-bit sRGB fora do frame time. O tonemap já entregou sRGB com dither
        // (W36); o encode só empacota — nada de OETF aplicada duas vezes.
        enter(&mut state, JobPhase::Encoding, 0.92, progress)?;
        let encode_started = Instant::now();
        let png = render_post::encode_png_srgb_with_alpha(frame.width, frame.height, &frame.pixels, request.output.alpha)
            .map_err(|error| StillError::Png(error.to_string()))?;
        let encode_ms = encode_started.elapsed().as_secs_f64() * 1000.0;
        perfil.registrar("codificacao", encode_ms);
        if cancel.is_cancelled() {
            return Err(StillError::Cancelled);
        }

        // 4. `writing`: `.part` → fsync → rename; hash do arquivo final e miniatura ≤ 256 px.
        enter(&mut state, JobPhase::Writing, 0.97, progress)?;
        check_deadline(started, deadline)?;
        let target = target.as_ref().expect("alvo resolvido na preparação");
        let write_started = Instant::now();
        let bytes = write_png_cancellable(target, &png, cancel)?;
        let hash = blake3_tagged(&png);
        let write_ms = write_started.elapsed().as_secs_f64() * 1000.0;
        perfil.registrar("gravacao", write_ms);

        let thumb_started = Instant::now();
        let thumbnail = write_still_thumbnail(target, &frame, request.output.alpha, cancel);
        let thumbnail_ms = thumb_started.elapsed().as_secs_f64() * 1000.0;
        perfil.registrar("miniatura", thumbnail_ms);
        let wall_ms = started.elapsed().as_secs_f64() * 1000.0;
        eprintln!("[hestia-render] perfil da captura:\n{}", perfil.tabela());
        let perfil_json = perfil.json();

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
            thumbnail,
            stats: Stats {
                ms: wall_ms,
                wall_ms: Some(wall_ms),
                gpu_ms: None,
                oidn_ms: frame.stats.oidn_ms,
                denoised: renderer.denoise_report().wire().0,
                denoise_warning: renderer.denoise_report().wire().1.map(str::to_owned),
                encode_ms: Some(encode_ms),
                write_ms: Some(write_ms),
                thumbnail_ms: Some(thumbnail_ms),
                // F4.5: o still acumula N frames jitterados (média em LDR). O campo reporta o
                // valor efetivo (N), não o pedido.
                samples: Some(u64::from(frame.stats.samples)),
                triangles: Some(frame.stats.vertices / 3),
                draw_calls: Some(u64::from(frame.stats.draw_calls)),
                peak_vram_mb: Some(frame.stats.working_set_mib as f64),
                backend: map_backend(&frame.stats.adapter.backend),
                preset: Some(map_preset(settings.quality.capture)),
                perfil_etapas: Some(perfil_json),
            },
        })
    })();

    match result {
        Ok(done) => {
            checkpoint.limpar();
            StillOutcome::Done(Box::new(done))
        }
        Err(error) => {
            if let Some(target) = &target {
                crate::job::output::remove_part(&target.part);
            }
            // Perda de GPU/OOM no meio mantém o checkpoint para a retomada; o terminal limpa.
            if !matches!(&error, StillError::Gpu(_) | StillError::OutOfMemory(_)) {
                checkpoint.limpar();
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

pub(crate) fn enter(state: &mut JobState, phase: JobPhase, fraction: f64, progress: &mut dyn FnMut(&JobState)) -> Result<(), StillError> {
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

pub(crate) fn check_deadline(started: Instant, deadline: Duration) -> Result<(), StillError> {
    if started.elapsed() > deadline {
        return Err(StillError::Timeout);
    }
    Ok(())
}

pub(crate) fn to_core_settings(settings: &RenderSettings) -> Result<CoreSettings, StillError> {
    let value = serde_json::to_value(settings).map_err(|error| StillError::InvalidSettings(format!("settings: {error}")))?;
    serde_json::from_value(value).map_err(|error| StillError::InvalidSettings(format!("settings: {error}")))
}

pub(crate) fn to_core_camera(camera: &render_protocol::render::Camera) -> Result<CoreCamera, StillError> {
    let value = serde_json::to_value(camera).map_err(|error| StillError::InvalidScene(format!("camera: {error}")))?;
    serde_json::from_value(value).map_err(|error| StillError::InvalidScene(format!("camera: {error}")))
}

fn format_still(format: StillFormat) -> String {
    match format {
        StillFormat::Png => "png".to_owned(),
        StillFormat::Exr => "exr".to_owned(),
    }
}

/// Lado máximo (px) da miniatura gerada junto à captura pelo sidecar (G-estabilidade).
pub const STILL_THUMB_MAX_SIDE: u32 = 256;
const STILL_THUMB_DIR: &str = ".thumbs";

/// Reduz RGBA8 sRGB por filtro de caixa preservando a proporção com o maior lado em `max_side`.
#[must_use]
pub fn downsample_rgba_max_side(pixels: &[u8], width: u32, height: u32, max_side: u32) -> (u32, u32, Vec<u8>) {
    let w = width.max(1);
    let h = height.max(1);
    let max_side = max_side.max(1);
    if w <= max_side && h <= max_side && pixels.len() == (w as usize) * (h as usize) * 4 {
        return (w, h, pixels.to_vec());
    }
    let (tw, th) = if w >= h {
        let th = ((u64::from(h) * u64::from(max_side) + u64::from(w) / 2) / u64::from(w)).max(1) as u32;
        (max_side, th)
    } else {
        let tw = ((u64::from(w) * u64::from(max_side) + u64::from(h) / 2) / u64::from(h)).max(1) as u32;
        (tw, max_side)
    };
    let mut out = vec![0_u8; (tw as usize) * (th as usize) * 4];
    for y in 0..th {
        let y0 = (u64::from(y) * u64::from(h) / u64::from(th)) as u32;
        let y1 = (((u64::from(y) + 1) * u64::from(h) / u64::from(th)) as u32).max(y0 + 1).min(h);
        for x in 0..tw {
            let x0 = (u64::from(x) * u64::from(w) / u64::from(tw)) as u32;
            let x1 = (((u64::from(x) + 1) * u64::from(w) / u64::from(tw)) as u32).max(x0 + 1).min(w);
            let count = u64::from(x1 - x0) * u64::from(y1 - y0);
            let mut sum = [0_u64; 4];
            for sy in y0..y1 {
                let row = (sy as usize) * (w as usize) * 4;
                for sx in x0..x1 {
                    let base = row + (sx as usize) * 4;
                    if base + 3 < pixels.len() {
                        for c in 0..4 {
                            sum[c] += u64::from(pixels[base + c]);
                        }
                    }
                }
            }
            let dst = ((y as usize) * (tw as usize) + (x as usize)) * 4;
            for c in 0..4 {
                out[dst + c] = ((sum[c] * 2 + count) / (2 * count.max(1))) as u8;
            }
        }
    }
    (tw, th, out)
}

fn write_still_thumbnail(target: &OutputTarget, frame: &Frame, alpha: bool, cancel: &CancelToken) -> Option<OutputFile> {
    if cancel.is_cancelled() {
        return None;
    }
    let file_name = target.path.file_name()?.to_str()?;
    let thumb_dir = target.dir.join(STILL_THUMB_DIR);
    if std::fs::create_dir_all(&thumb_dir).is_err() {
        return None;
    }
    let thumb_path = thumb_dir.join(file_name);
    let thumb_part = thumb_dir.join(format!(".{file_name}.part"));
    let (tw, th, thumb_pixels) = downsample_rgba_max_side(&frame.pixels, frame.width, frame.height, STILL_THUMB_MAX_SIDE);
    let thumb_png = render_post::encode_png_srgb_with_alpha(tw, th, &thumb_pixels, alpha).ok()?;
    let bytes = write_png_atomic_bytes(&thumb_dir, &thumb_path, &thumb_part, &thumb_png, cancel, true).ok()?;
    Some(OutputFile {
        kind: "thumbnail".to_owned(),
        format: format_still(StillFormat::Png),
        path: Some(thumb_path.display().to_string()),
        handle: None,
        mime: Some("image/png".to_owned()),
        width: tw,
        height: th,
        bytes,
        hash: blake3_tagged(&thumb_png),
        color_space: Some("srgb".to_owned()),
        icc: Some("sRGB2014".to_owned()),
        fps: None,
        frames: None,
        duration_ms: None,
    })
}

pub(crate) fn map_backend(backend: &str) -> Backend {
    match backend {
        "vulkan" => Backend::Vulkan,
        "metal" => Backend::Metal,
        "dx12" => Backend::Dx12,
        "webgpu" => Backend::Webgpu,
        // GLES/GL não têm variante no perfil 1.2; o desktop de referência é Vulkan.
        _ => Backend::Vulkan,
    }
}

pub(crate) fn map_preset(preset: render_core::settings::CaptureQuality) -> CapturePreset {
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

#[cfg(test)]
mod tests {
    use super::*;
    use render_protocol::render::{OutputSpec, StillFormat};
    use render_protocol::{Camera as WireCamera, Envelope};
    use std::path::PathBuf;

    fn root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
    }

    fn reference() -> (SceneSnapshot, WireCamera, RenderSettings) {
        let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena");
        let value: serde_json::Value = serde_json::from_str(&raw).expect("JSON");
        let snapshot: SceneSnapshot = serde_json::from_value(value["snapshot"].clone()).expect("snapshot");
        let camera: WireCamera = serde_json::from_value(serde_json::to_value(snapshot.camera).expect("câmera")).expect("câmera de fio");
        let raw = std::fs::read_to_string(root().join("tests/render/contract/fixtures/settings.default.json")).expect("settings");
        let settings: RenderSettings = serde_json::from_str(&raw).expect("settings de fio");
        (snapshot, camera, settings)
    }

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("relógio").as_nanos();
        let dir = std::env::temp_dir().join(format!("hestia-w35a-{name}-{}-{stamp}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("diretório temporário");
        dir
    }

    fn pixel(value: u8) -> Frame {
        Frame::test(1, 1, vec![value, value / 2, 0, 255])
    }

    #[test]
    fn alvo_fixo_pede_n_quadros_e_media_e_literal() {
        let mut values = [10_u8, 20, 30, 40].into_iter();
        let mut pedidos = 0_u32;
        let mut ticks = Vec::new();
        let frame = accumulate_capture(
            CaptureTarget::Fixed(4),
            &CancelToken::new(),
            &StopToken::new(),
            None,
            |_| {
                pedidos += 1;
                Ok(pixel(values.next().expect("4 amostras")))
            },
            |_, tick| {
                ticks.push((tick.samples_done, tick.samples_total));
                Ok(())
            },
        )
        .expect("captura");
        assert_eq!(pedidos, 4, "N pedido = N quadros");
        assert_eq!(ticks, vec![(1, Some(4)), (2, Some(4)), (3, Some(4)), (4, Some(4))]);
        // Média literal: (10+20+30+40)/4 = 25; (5+10+15+20)/4 = 12,5 → 13 (metade para cima).
        assert_eq!(&frame.pixels, &[25, 13, 0, 255]);
        assert_eq!(frame.stats.samples, 4);
    }

    #[test]
    fn parar_encerra_no_proximo_quadro_e_salva_as_amostras_feitas() {
        let stop = StopToken::new();
        let mut pedidos = 0_u32;
        let frame = accumulate_capture(
            CaptureTarget::Fixed(10),
            &CancelToken::new(),
            &stop,
            None,
            |index| {
                pedidos += 1;
                if index == 2 {
                    assert!(stop.stop(), "clique em Parar e salvar");
                }
                Ok(pixel((index as u8 + 1) * 10))
            },
            |_, _| Ok(()),
        )
        .expect("captura parada");
        assert_eq!(pedidos, 3, "o quadro em andamento termina; o próximo não começa");
        assert_eq!(frame.stats.samples, 3);
        // (10+20+30)/3 = 20, sem incluir uma 4ª amostra.
        assert_eq!(frame.pixels[0], 20);
    }

    /// W75: a preparação ocupa a faixa literal `0,08..0,20`, antes da 1ª amostra.
    #[test]
    fn faixas_da_preparacao_sao_literais_e_monotonas() {
        assert!((prep_fraction(CapturePrepStage::Pipelines, 0.0) - 0.08).abs() < 1e-12);
        assert!((prep_fraction(CapturePrepStage::Pipelines, 1.0) - 0.10).abs() < 1e-12);
        assert!((prep_fraction(CapturePrepStage::Clouds, 0.0) - 0.10).abs() < 1e-12);
        assert!((prep_fraction(CapturePrepStage::Clouds, 0.5) - 0.125).abs() < 1e-12);
        assert!((prep_fraction(CapturePrepStage::Clouds, 1.0) - 0.15).abs() < 1e-12);
        assert!((prep_fraction(CapturePrepStage::IndirectLight, 0.5) - 0.175).abs() < 1e-12);
        assert!((prep_fraction(CapturePrepStage::IndirectLight, 1.0) - 0.20).abs() < 1e-12);
        // Fora de faixa e não finito não inventam fração acima da etapa.
        assert!((prep_fraction(CapturePrepStage::Clouds, 2.0) - 0.15).abs() < 1e-12);
        assert!((prep_fraction(CapturePrepStage::Clouds, f64::NAN) - 0.10).abs() < 1e-12);
        assert_eq!(CAPTURE_PREP_START, 0.08);
        assert_eq!(CAPTURE_PREP_GI_END, 0.20);
    }

    /// W75: com um preparo lento (300 ms) o 1º evento de progresso sai em ≤ 200 ms — antes do
    /// trabalho pesado — e as etapas aparecem em ordem até a barra entrar nas amostras.
    struct PreparoLento {
        atraso: Duration,
    }

    impl StillRenderer for PreparoLento {
        fn render(
            &mut self,
            _width: u32,
            _height: u32,
            _scene: &SceneSnapshot,
            _camera: &CoreCamera,
            _settings: &CoreSettings,
            _cancel: &CancelToken,
        ) -> Result<Frame, StillError> {
            unreachable!("o teste usa prepare_capture/render_capture")
        }

        fn prepare_capture(
            &mut self,
            _width: u32,
            _height: u32,
            _scene: &SceneSnapshot,
            _camera: &CoreCamera,
            _settings: &CoreSettings,
            control: &mut CaptureControl<'_>,
        ) -> Result<(), StillError> {
            std::thread::sleep(self.atraso);
            for (stage, progress) in [
                (CapturePrepStage::Pipelines, 0.0),
                (CapturePrepStage::Pipelines, 1.0),
                (CapturePrepStage::Clouds, 0.0),
                (CapturePrepStage::Clouds, 0.5),
                (CapturePrepStage::IndirectLight, 0.0),
                (CapturePrepStage::IndirectLight, 1.0),
            ] {
                (control.on_prepare)(CapturePrepTick { stage, progress });
            }
            Ok(())
        }

        fn render_capture(
            &mut self,
            width: u32,
            height: u32,
            _scene: &SceneSnapshot,
            _camera: &CoreCamera,
            _settings: &CoreSettings,
            control: &mut CaptureControl<'_>,
        ) -> Result<Frame, StillError> {
            for done in 1..=2 {
                (control.on_sample)(CaptureTick {
                    samples_done: done,
                    samples_total: Some(2),
                });
            }
            Ok(Frame::test(width, height, vec![9; (width as usize) * (height as usize) * 4]))
        }
    }

    #[test]
    fn primeiro_progresso_sai_antes_do_preparo_pesado_e_etapas_avancam() {
        let (snapshot, _, _) = reference();
        let dir = temp_dir("primeiro-progresso");
        let request = request(&dir.display().to_string(), 2, false);
        let policy = OutputPolicy::new([dir.clone()]);
        let mut renderer = PreparoLento {
            atraso: Duration::from_millis(300),
        };
        let inicio = Instant::now();
        let mut primeiro: Option<Duration> = None;
        let mut eventos: Vec<(String, f64, Option<&'static str>, Option<u64>)> = Vec::new();
        let outcome = run_still_with(
            &request,
            &snapshot,
            &policy,
            &mut renderer,
            &CancelToken::new(),
            &StopToken::new(),
            &LiveOutput::default(),
            &mut |state| {
                if primeiro.is_none() {
                    primeiro = Some(inicio.elapsed());
                }
                eventos.push((state.phase().as_str().to_owned(), state.fraction(), state.stage(), state.samples_done()));
            },
        );
        assert!(outcome.is_done(), "still grava normalmente");
        let primeiro = primeiro.expect("ao menos um evento");
        assert!(
            primeiro <= Duration::from_millis(200),
            "o 1º evento saiu em {primeiro:?}, depois do preparo pesado"
        );
        let etapas: Vec<&str> = eventos.iter().filter_map(|(_, _, stage, _)| *stage).collect();
        assert_eq!(etapas, vec!["pipelines", "pipelines", "clouds", "clouds", "gi", "gi"]);
        // Literais da tabela de faixas: o 1º evento de etapa é 0,08; o fim da preparação é 0,20.
        let primeiro_stage = eventos.iter().find(|(_, _, stage, _)| stage.is_some()).expect("etapa");
        assert!((primeiro_stage.1 - 0.08).abs() < 1e-12, "fração inicial da etapa: {}", primeiro_stage.1);
        let ultimo_preparo = eventos.iter().rev().find(|(phase, _, _, _)| phase == "preparing").expect("preparo");
        assert!((ultimo_preparo.1 - 0.20).abs() < 1e-12, "fim da preparação: {}", ultimo_preparo.1);
        let primeira_amostra = eventos.iter().find(|(_, _, _, done)| *done == Some(1)).expect("amostra 1");
        assert_eq!(primeira_amostra.0, "rendering");
        assert_eq!(primeira_amostra.2, None, "amostras não carregam etapa");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn ate_parar_nao_tem_total_e_termina_no_stop() {
        let stop = StopToken::new();
        let mut ticks = Vec::new();
        let frame = accumulate_capture(
            CaptureTarget::UntilStopped,
            &CancelToken::new(),
            &stop,
            None,
            |index| {
                if index == 1 {
                    stop.stop();
                }
                Ok(pixel(30))
            },
            |_, tick| {
                ticks.push((tick.samples_done, tick.samples_total));
                Ok(())
            },
        )
        .expect("captura até parar");
        assert_eq!(ticks, vec![(1, None), (2, None)]);
        assert_eq!(frame.stats.samples, 2);
        assert_eq!(CaptureTarget::UntilStopped.total(), None);
        assert_eq!(CaptureTarget::from_output(0, false), CaptureTarget::Fixed(CAPTURE_JITTER_SAMPLES));
        assert_eq!(CAPTURE_JITTER_SAMPLES, 16, "o padrão antigo virou só default");
    }

    struct TargetRecorder {
        alvo: Option<CaptureTarget>,
        amostras: u32,
        progresso: Vec<(u32, Option<u32>)>,
    }

    impl StillRenderer for TargetRecorder {
        fn render(
            &mut self,
            _width: u32,
            _height: u32,
            _scene: &SceneSnapshot,
            _camera: &CoreCamera,
            _settings: &CoreSettings,
            _cancel: &CancelToken,
        ) -> Result<Frame, StillError> {
            unreachable!("o teste usa render_capture")
        }

        fn render_capture(
            &mut self,
            width: u32,
            height: u32,
            _scene: &SceneSnapshot,
            _camera: &CoreCamera,
            _settings: &CoreSettings,
            control: &mut CaptureControl<'_>,
        ) -> Result<Frame, StillError> {
            let target = control.target;
            self.alvo = Some(target);
            let total = target.total().unwrap_or(2);
            for done in 1..=total {
                self.amostras += 1;
                self.progresso.push((done, target.total()));
                (control.on_sample)(CaptureTick {
                    samples_done: done,
                    samples_total: target.total(),
                });
            }
            Ok(Frame::test(width, height, vec![7; (width as usize) * (height as usize) * 4]))
        }
    }

    fn request(dir: &str, samples: u32, until_stopped: bool) -> StillRequest {
        let (_, camera, settings) = reference();
        StillRequest {
            envelope: Envelope {
                seq: None,
                id: Some("job_w35a".to_owned()),
                re: None,
            },
            job_id: "job_w35a".to_owned(),
            scene_revision: 0,
            camera_rev: None,
            camera,
            settings_rev: None,
            settings,
            settings_hash: None,
            output: OutputSpec {
                dir: Some(dir.to_owned()),
                basename: "captura".to_owned(),
                width: 320,
                height: 180,
                formats: vec![StillFormat::Png],
                samples,
                until_stopped,
                alpha: false,
                layers: Vec::new(),
                layer_format: render_protocol::LayerFormat::Exr,
                object_id_map: false,
            },
            deterministic: true,
            seed: 42,
            deadline_ms: 300_000,
        }
    }

    #[test]
    fn still_usa_o_numero_pedido_e_repassa_progresso_literal() {
        let (snapshot, _, _) = reference();
        let dir = temp_dir("pedido");
        let request = request(&dir.display().to_string(), 5, false);
        let policy = OutputPolicy::new([dir.clone()]);
        let mut renderer = TargetRecorder {
            alvo: None,
            amostras: 0,
            progresso: Vec::new(),
        };
        let mut eventos = Vec::new();
        let outcome = run_still_with(
            &request,
            &snapshot,
            &policy,
            &mut renderer,
            &CancelToken::new(),
            &StopToken::new(),
            &LiveOutput::default(),
            &mut |state| {
                if let Some(done) = state.samples_done() {
                    eventos.push((done, state.samples_total(), state.eta_ms().is_some()));
                }
            },
        );
        assert!(outcome.is_done(), "still grava normalmente");
        assert_eq!(renderer.alvo, Some(CaptureTarget::Fixed(5)), "fim do 16 fixo");
        assert_eq!(renderer.amostras, 5);
        assert_eq!(renderer.progresso, vec![(1, Some(5)), (2, Some(5)), (3, Some(5)), (4, Some(5)), (5, Some(5))]);
        assert!(eventos.contains(&(5, Some(5), true)), "progresso final com total e ETA: {eventos:?}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn seed_de_repouso_continua_acumulacao_sem_recalcular_amostras_prontas() {
        let seed = CaptureSeed {
            width: 1,
            height: 1,
            samples: 2,
            pixels: vec![15, 0, 0, 255],
        };
        let mut pedidos = Vec::new();
        let frame = accumulate_capture_with_seed(
            CaptureTarget::Fixed(4),
            &CancelToken::new(),
            &StopToken::new(),
            None,
            Some(&seed),
            |index| {
                pedidos.push(index);
                Ok(pixel(if index == 2 { 30 } else { 40 }))
            },
            |_, _| Ok(()),
        )
        .expect("captura com seed");
        assert_eq!(pedidos, vec![2, 3], "retoma apenas as amostras restantes");
        assert_eq!(frame.stats.samples, 4);
        // (15*2 + 30 + 40) / 4 = 25.
        assert_eq!(frame.pixels[0], 25);

        // Quando o seed já atende o total pedido, termina imediato sem nova amostra na GPU.
        let full_seed = CaptureSeed {
            width: 1,
            height: 1,
            samples: 4,
            pixels: vec![42, 0, 0, 255],
        };
        let mut called = false;
        let instant = accumulate_capture_with_seed(
            CaptureTarget::Fixed(4),
            &CancelToken::new(),
            &StopToken::new(),
            None,
            Some(&full_seed),
            |_| {
                called = true;
                Ok(pixel(0))
            },
            |_, _| Ok(()),
        )
        .expect("captura instantânea");
        assert!(!called);
        assert_eq!(instant.pixels[0], 42);
    }

    #[test]
    fn still_ate_parar_manda_until_stopped_ao_renderer() {
        let (snapshot, _, _) = reference();
        let dir = temp_dir("ate-parar");
        let request = request(&dir.display().to_string(), 64, true);
        let policy = OutputPolicy::new([dir.clone()]);
        let mut renderer = TargetRecorder {
            alvo: None,
            amostras: 0,
            progresso: Vec::new(),
        };
        let outcome = run_still_with(
            &request,
            &snapshot,
            &policy,
            &mut renderer,
            &CancelToken::new(),
            &StopToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        assert!(outcome.is_done());
        assert_eq!(renderer.alvo, Some(CaptureTarget::UntilStopped));
        // Sem alvo, o mock para em 2 amostras e o progresso não inventa total.
        assert_eq!(renderer.progresso, vec![(1, None), (2, None)]);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn still_gera_miniatura_256px_e_tempos_sem_pixels_no_fio() {
        struct HiResStub;
        impl StillRenderer for HiResStub {
            fn render(
                &mut self,
                width: u32,
                height: u32,
                _scene: &SceneSnapshot,
                _camera: &CoreCamera,
                _settings: &CoreSettings,
                _cancel: &CancelToken,
            ) -> Result<Frame, StillError> {
                Ok(Frame::test(width, height, vec![140_u8; (width as usize) * (height as usize) * 4]))
            }
        }

        let (snapshot, _, _) = reference();
        let dir = temp_dir("thumb-stats");
        let mut req = request(&dir.display().to_string(), 1, false);
        req.output.width = 1024;
        req.output.height = 512;
        let policy = OutputPolicy::new([dir.clone()]);
        let outcome = run_still_with(
            &req,
            &snapshot,
            &policy,
            &mut HiResStub,
            &CancelToken::new(),
            &StopToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        let StillOutcome::Done(done) = outcome else {
            panic!("esperava done: {:?}", outcome.to_value());
        };
        assert_eq!(done.outputs.len(), 1);
        let thumb = done.thumbnail.as_ref().expect("miniatura gravada no done");
        assert_eq!(thumb.kind, "thumbnail");
        assert_eq!((thumb.width, thumb.height), (256, 128));
        let thumb_path = std::path::Path::new(thumb.path.as_deref().expect("caminho da miniatura"));
        assert!(thumb_path.is_file());
        let thumb_bytes = std::fs::read(thumb_path).expect("bytes da miniatura");
        assert_eq!(thumb.hash, blake3_tagged(&thumb_bytes));
        assert!(done.stats.encode_ms.is_some());
        assert!(done.stats.write_ms.is_some());
        assert!(done.stats.thumbnail_ms.is_some());
        let wire = serde_json::to_string(&*done).expect("serializa done");
        for forbidden in ["pixels", "data:image", "base64"] {
            assert!(!wire.contains(forbidden), "nao pode vazar {forbidden}");
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn still_inclui_perfil_de_etapas_no_done_e_no_json() {
        struct PerfilStub;
        impl StillRenderer for PerfilStub {
            fn render(
                &mut self,
                width: u32,
                height: u32,
                _scene: &SceneSnapshot,
                _camera: &CoreCamera,
                _settings: &CoreSettings,
                _cancel: &CancelToken,
            ) -> Result<Frame, StillError> {
                Ok(Frame::test(width, height, vec![100_u8; (width as usize) * (height as usize) * 4]))
            }

            fn anexar_perfil(&self, destino: &mut RegistrarEtapas) {
                destino.registrar("traçado", 12.5);
                destino.registrar("traçado", 7.5);
            }
        }

        let (snapshot, _, _) = reference();
        let dir = temp_dir("perfil-etapas");
        let req = request(&dir.display().to_string(), 1, false);
        let policy = OutputPolicy::new([dir.clone()]);
        let outcome = run_still_with(
            &req,
            &snapshot,
            &policy,
            &mut PerfilStub,
            &CancelToken::new(),
            &StopToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        let StillOutcome::Done(done) = outcome else {
            panic!("esperava done: {:?}", outcome.to_value());
        };
        let perfil = done.stats.perfil_etapas.as_ref().expect("perfilEtapas no done");
        assert_eq!(perfil["schema"], "hestia.perfil-etapas/1");
        let etapas = perfil["etapas"].as_array().expect("lista de etapas");
        let nomes: Vec<&str> = etapas.iter().filter_map(|etapa| etapa["nome"].as_str()).collect();
        for esperado in ["cena", "traçado", "codificacao", "gravacao", "miniatura"] {
            assert!(nomes.contains(&esperado), "faltou {esperado} em {nomes:?}");
        }
        let tracado = etapas
            .iter()
            .find(|etapa| etapa["nome"] == "traçado")
            .expect("etapa traçado");
        assert_eq!(tracado["vezes"], 2);
        assert_eq!(tracado["totalMs"], 20.0);
        assert_eq!(tracado["maiorMs"], 12.5);
        let wire = serde_json::to_string(&*done).expect("serializa done");
        assert!(wire.contains("\"perfilEtapas\""), "campo aditivo no fio: {wire}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn still_emite_fase_denoising_uma_vez_e_respeita_deadline_no_denoise() {
        struct DenoisingStub {
            denoise_calls: u32,
            sleep_ms: u64,
        }
        impl StillRenderer for DenoisingStub {
            fn render(
                &mut self,
                width: u32,
                height: u32,
                _scene: &SceneSnapshot,
                _camera: &CoreCamera,
                _settings: &CoreSettings,
                _cancel: &CancelToken,
            ) -> Result<Frame, StillError> {
                Ok(Frame::test(width, height, vec![128_u8; (width as usize) * (height as usize) * 4]))
            }
            fn will_denoise_capture(&self, _settings: &CoreSettings) -> bool {
                true
            }
            fn denoise_capture(
                &mut self,
                _settings: &CoreSettings,
                frame: &mut Frame,
                _cancel: &CancelToken,
                deadline_at: Option<Instant>,
            ) -> Result<bool, StillError> {
                self.denoise_calls += 1;
                if self.sleep_ms > 0 {
                    std::thread::sleep(Duration::from_millis(self.sleep_ms));
                }
                if deadline_at.is_some_and(|at| Instant::now() >= at) {
                    return Err(StillError::Timeout);
                }
                frame.stats.oidn_ms = Some(12.5);
                Ok(true)
            }
        }

        let (snapshot, _, _) = reference();
        let dir = temp_dir("denoising-phase");
        let req = request(&dir.display().to_string(), 2, false);
        let policy = OutputPolicy::new([dir.clone()]);
        let mut phases = Vec::new();
        let mut renderer = DenoisingStub { denoise_calls: 0, sleep_ms: 0 };
        let outcome = run_still_with(
            &req,
            &snapshot,
            &policy,
            &mut renderer,
            &CancelToken::new(),
            &StopToken::new(),
            &LiveOutput::default(),
            &mut |state| {
                phases.push(state.phase().as_str());
            },
        );
        assert_eq!(renderer.denoise_calls, 1, "OIDN roda uma única vez no fim");
        let StillOutcome::Done(done) = outcome else {
            panic!("esperava done: {:?}", outcome.to_value());
        };
        assert_eq!(done.stats.oidn_ms, Some(12.5));
        assert!(phases.contains(&"denoising"), "fases={phases:?}");

        // Deadline expirado durante denoise retorna Timeout limpo.
        let mut slow = DenoisingStub {
            denoise_calls: 0,
            sleep_ms: 40,
        };
        let mut short_req = request(&dir.display().to_string(), 1, false);
        short_req.deadline_ms = 20;
        let timeout_out = run_still_with(
            &short_req,
            &snapshot,
            &policy,
            &mut slow,
            &CancelToken::new(),
            &StopToken::new(),
            &LiveOutput::default(),
            &mut |_| {},
        );
        let StillOutcome::Failed(err) = timeout_out else {
            panic!("esperava timeout");
        };
        assert_eq!(err.code, JobErrorCode::Timeout);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn average_unbiased_elimina_vies_de_duas_amostras() {
        let p = pixel(137);
        let mut acc_1 = Accumulator::new(1, 1);
        acc_1.add(&p).expect("add 1");
        assert_eq!(acc_1.average_unbiased(), p.pixels);

        let mut err_biased: i64 = 0;
        let mut err_unbiased: i64 = 0;
        let mut total: i64 = 0;
        for a in 0..=255_u8 {
            for b in 0..=255_u8 {
                let mut acc = Accumulator::new(1, 1);
                acc.sums[0] = u32::from(a) + u32::from(b);
                acc.count = 2;
                let exact_x2 = i64::from(a) + i64::from(b);
                err_biased += i64::from(acc.average()[0]) * 2 - exact_x2;
                err_unbiased += i64::from(acc.average_unbiased()[0]) * 2 - exact_x2;
                total += 1;
            }
        }
        // half-up soma +0.25 por par (+0.5 em escala ×2); banker's rounding soma exatamente 0.
        assert_eq!(err_biased, total / 2);
        assert_eq!(err_unbiased, 0);
    }
}
