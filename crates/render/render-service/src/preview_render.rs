//! Produtor do canal de prévia (`ARQUITETURA-RUST §3.8`, `F1.10`).
//!
//! Até aqui o [`crate::preview::Sink`] existia mas ninguém publicava: a view Render conectava,
//! passava por `hello`/`welcome` e ficava em “Preparando o renderizador…” com o canvas preto. Este
//! módulo é o elo que faltava — dono do [`FrameGraph`] da prévia (até 1920×1080, na geometria do
//! canal) e do `Sink` do canal.
//!
//! Resolução adaptativa (W33a): enquanto a chave de estado muda (câmera/controle) o quadro sai em
//! 0,5 por eixo (¼ dos pixels); `PREVIEW_FULL_AFTER_MS` depois da última mudança volta a 1,0. A
//! troca usa [`FrameGraph::resize`] (mesmos pipelines/device; W33c preserva atmosfera, IBL e
//! exposição) e reinicia o gate para publicar o quadro da nova escala sem recriar a sessão.
//!
//! Leitura em anel (W33c): o quadro N é submetido e os pixels do N−1 (já mapeados) são publicados
//! no tique seguinte, sem `poll(wait)` no caminho da prévia. A captura continua síncrona.
//!
//! Regras:
//! - um frame só é produzido em [`crate::dispatch::SessionPhase::Preview`], com cena, câmera e
//!   settings aplicados (o laço de controle decide; aqui não se inventa estado);
//! - o pacing é de 60 Hz (`PREVIEW_INTERVAL_MS`) com **último vence**: mudanças dentro da janela
//!   colapsam numa única renderização da pose/settings/revisão mais recentes, nunca numa fila;
//! - cena e settings são cacheados por revisão (`SceneSnapshot` é caro: entidades, materiais,
//!   texturas e malhas). Overrides não mexem na revisão de cena, então a chave inclui o contador
//!   do [`crate::overrides::OverrideStore`];
//! - o frame é publicado no `Sink` (shm escreve no ring e **nada** vai pelo WebSocket) e o
//!   fallback WS é retirado com `take_ws_frame` para o laço de controle enviar como binário.
//!
//! `Sink::init` decide o canal pelo ambiente (`HESTIA_PREVIEW`/`HESTIA_PREVIEW_SHM`), exatamente
//! como o `hello` já anunciou — este módulo não cria um segmento que o app não conheça.

use std::collections::VecDeque;
use std::time::Duration;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::Camera as CoreCamera;
use render_protocol::{PreviewChannel, RenderSettings as WireSettings};

use crate::capture_warmup::Aquecimento;
use crate::frame_graph::{Frame, FrameGraph, ReadbackFrame};
use crate::host::PREVIEW_SHM_ENV;
use crate::job::{CaptureHandoff, CaptureSeed};
use crate::orcamento_quadro::ControladorOrcamento;
use crate::preview::header::Geometry;
use crate::preview::{Frame as PreviewFrame, Sink};
use crate::repouso::{EstagioRepouso, RefinoConfig, RefinoRepouso};
use crate::state::SceneState;

/// Intervalo do pacing: 60 Hz, a mesma cadência com que a câmera é aplicada (`CAMERA_MAX_HZ`,
/// desvio DV-80). Com 30 Hz a prévia nunca passava de 30 fps (banco de prova W38, 2026-11-26).
pub const PREVIEW_INTERVAL_MS: u64 = 1_000 / 60;
/// Teto de segurança de quadros **seguidos com a mesma chave** para convergir a prévia (W32).
/// Uma geração de nuvens gasta 64 quadros; 300 cobre nuvens + exposição + histórico com folga e
/// impede que uma condição de convergência teimosa mantenha a GPU ocupada com a cena parada.
// fonte: ficha W32 (2026-11-26) — limite original de ~180 quadros (~6 s a 30 Hz).
// fonte: ficha W41 (2026-11-26) — a geração do ruído saiu do 1º quadro e roda em paralelo; o teto
// sobe para 300 (~5 s a 60 Hz) para cobrir ruído + cache + fade de 0,5 s no arranque frio.
pub const PREVIEW_SETTLE_MAX_FRAMES: u32 = 300;
/// Largura do canvas da prévia na v1 (`ARQUITETURA-RUST §3.8`).
pub const PREVIEW_WIDTH: u32 = 1_920;
/// Altura do canvas da prévia na v1 (`ARQUITETURA-RUST §3.8`).
pub const PREVIEW_HEIGHT: u32 = 1_080;
/// Fração por eixo enquanto há interação (¼ dos pixels), como Enscape/Unreal (ficha W33a).
pub const PREVIEW_INTERACTION_SCALE: f64 = 0.5;
/// Resolução cheia da prévia parada (ficha W33a).
pub const PREVIEW_FULL_SCALE: f64 = 1.0;
/// Histerese para voltar à resolução cheia depois da última interação (ficha W33a).
pub const PREVIEW_FULL_AFTER_MS: u64 = 250;
/// Liga a troca de resolução durante a interação. **Ligada** (2026-11-26, banco de prova W38 no
/// projeto real, sem nuvens): andar 35→81 fps, orbitar 41→55, latência p50 66→31 ms, maior intervalo
/// 68→42 ms, e a série de luminância do céu não oscila entre resoluções. As travadas que restam são do
/// cache das nuvens com a câmera em movimento (frente própria).
pub const PREVIEW_ADAPTIVE_RESOLUTION: bool = true;

/// Chave de teste do banco de prova (W38): `0`/`1` sobrepõe [`PREVIEW_ADAPTIVE_RESOLUTION`] sem
/// recompilar. Lida uma única vez na abertura do [`PreviewRenderer`].
// fonte: ficha W38 (2026-11-26) — A/B da resolução adaptativa no banco de prova.
pub const ADAPTIVE_ENV: &str = "HESTIA_PREVIEW_ADAPTIVE";

/// Translação/rotação mínima da câmera entre tiques para contá-la como em movimento (W60).
// fonte: ficha W60 (2026-11-27) — mesmo limiar sub-milimétrico da W37/W58.
pub const CAMERA_MOVE_EPS_M: f32 = 1e-3;

/// Resolução adaptativa efetiva: `Some("0")` desliga, `Some("1")` liga e qualquer outro valor
/// (ausente, vazio, lixo) mantém a constante. Pura: o teste cobre a leitura sem ambiente.
#[must_use]
pub fn adaptive_resolution_override(valor: Option<&str>) -> bool {
    match valor.map(str::trim) {
        Some("0") => false,
        Some("1") => true,
        _ => PREVIEW_ADAPTIVE_RESOLUTION,
    }
}

/// Resolução adaptativa da prévia: meia durante a interação, cheia `PREVIEW_FULL_AFTER_MS`
/// depois do último quadro diferente (câmera/arrasto de controle/cena/settings).
///
/// O relógio vem do chamador (`PreviewInput::now_ms`) e a decisão é pura: mesma sequência de
/// `(now_ms, key)` produz sempre a mesma escala, sem `HashMap`, `Instant` ou aleatoriedade.
#[derive(Debug, Clone)]
pub struct AdaptivePreview {
    base: Geometry,
    scale: f64,
    /// Escala de repouso: 1,0, ou 0,75 no nível 3 do orçamento W60.
    escala_cheia: f64,
    last_key: Option<PreviewKey>,
    last_interaction_ms: u64,
}

impl AdaptivePreview {
    #[must_use]
    pub fn new(base: Geometry) -> Self {
        Self {
            base,
            scale: PREVIEW_FULL_SCALE,
            escala_cheia: PREVIEW_FULL_SCALE,
            last_key: None,
            last_interaction_ms: 0,
        }
    }

    #[must_use]
    pub fn scale(&self) -> f64 {
        self.scale
    }

    /// Escala de repouso pedida pelo orçamento W60 (1,0 ou 0,75). Se a prévia já está em repouso,
    /// a troca vale no próximo `observe` sem esperar a histerese de 250 ms.
    pub fn set_escala_cheia(&mut self, escala: f64) {
        let anterior = self.escala_cheia;
        self.escala_cheia = escala.clamp(PREVIEW_INTERACTION_SCALE, PREVIEW_FULL_SCALE);
        if (self.scale - anterior).abs() <= f64::EPSILON {
            self.scale = self.escala_cheia;
        }
    }

    /// Observa o estado corrente e devolve a geometria que deve ser publicada.
    ///
    /// O primeiro quadro sai cheio (abertura nítida); a partir daí, qualquer chave diferente da
    /// anterior conta como interação e mantém `0,5`. Sem mudanças por `PREVIEW_FULL_AFTER_MS`, a
    /// escala volta a `1,0`.
    pub fn observe(&mut self, now_ms: u64, key: PreviewKey) -> Geometry {
        match self.last_key {
            None => {
                // Abertura: não há gesto anterior; o primeiro frame não é "interação".
                self.last_interaction_ms = now_ms;
            }
            Some(previous) if previous != key => {
                self.last_interaction_ms = now_ms;
                self.scale = PREVIEW_INTERACTION_SCALE;
            }
            Some(_) => {}
        }
        if now_ms.saturating_sub(self.last_interaction_ms) >= PREVIEW_FULL_AFTER_MS {
            self.scale = self.escala_cheia;
        }
        self.last_key = Some(key);
        self.geometry()
    }

    /// Geometria da escala corrente, limitada à base do canal.
    #[must_use]
    pub fn geometry(&self) -> Geometry {
        if (self.scale - PREVIEW_FULL_SCALE).abs() <= f64::EPSILON {
            return self.base;
        }
        let width = scaled_side(self.base.width, self.scale);
        let height = scaled_side(self.base.height, self.scale);
        Geometry::with_format(width, height, self.base.format, self.base.color_space).unwrap_or(self.base)
    }
}

/// Lado arredondado (metade para cima) e nunca zero: 1920→960, 1365→683, 1→1.
#[must_use]
pub fn scaled_side(side: u32, scale: f64) -> u32 {
    ((f64::from(side) * scale).round() as u32).max(1)
}

/// Geometria a publicar no canal corrente.
///
/// No `ws` o quadro de fallback carrega só os pixels e o app deduz a escala pelo `payloadLen`
/// (`§6.5`), então a adaptativa vale. No `shm` o segmento tem geometria fixa por sessão
/// (`§3.5` #1): publicar a meia resolução ali viraria `geometry_mismatch` e derrubaria o canal, por
/// isso o quadro continua na base (o app dimensiona o segmento e lê a geometria do cabeçalho HSPV).
#[must_use]
pub fn published_geometry(channel: PreviewChannel, base: Geometry, adaptive: Geometry) -> Geometry {
    if channel == PreviewChannel::Ws {
        adaptive
    } else {
        base
    }
}

/// Identidade do estado já renderizado. Qualquer campo diferente significa frame novo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PreviewKey {
    pub scene_revision: u64,
    pub materials_revision: u64,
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
    /// W72: classificação da mudança de settings (uniforme × rebuild). `None` antes do primeiro.
    pub settings_class: Option<&'a crate::settings_class::SettingsClass>,
    pub overrides: u64,
}

/// Dono do frame graph e do canal de prévia de uma conexão.
/// Perfil do último quadro submetido (só leitura; usado com `HESTIA_PREVIEW_PERFIL=1`).
#[derive(Debug, Clone)]
pub struct PreviewProfile {
    pub render_ms: f64,
    pub settling: bool,
    pub passes: String,
}

pub struct PreviewRenderer {
    last_profile: Option<PreviewProfile>,
    graph: Option<FrameGraph>,
    sink: Sink,
    /// Geometria cheia do canal (segmento `shm` ou teto do `ws`).
    base: Geometry,
    /// Geometria do quadro corrente (base em repouso; meia durante a interação no `ws`).
    geometry: Geometry,
    /// Liga a troca de resolução nesta sessão (`HESTIA_PREVIEW_ADAPTIVE` vence a constante).
    adaptativa: bool,
    adaptive: AdaptivePreview,
    /// Orçamento W60: nível 0..3 decidido pelo tempo de GPU dos quadros publicados.
    orcamento: ControladorOrcamento,
    /// Escada de refino em repouso (ficha G-repouso).
    repouso: RefinoRepouso,
    /// `(seq, now_ms, estagio, amostras_estagio)` das submissões ainda não publicadas.
    submissoes: VecDeque<(u64, u64, EstagioRepouso, u32)>,
    /// Sequência que o anel de leitura vai atribuir à próxima submissão.
    proxima_seq: u64,
    /// Quadros de repouso com `seq < descartar_antes_seq` serão descartados se uma interação já começou.
    descartar_antes_seq: u64,
    /// Último quadro de estágio 4 pronto e válido para continuação direta na captura still.
    idle_capture_seed: Option<(PreviewKey, CaptureSeed)>,
    /// Chave do tique anterior para detectar no mesmo quadro qualquer mudança de cena/câmera/settings.
    ultima_chave: Option<PreviewKey>,
    /// Pose da câmera do tique anterior `(posição, alvo)`; parada > 0,5 s volta ao nível 0.
    ultima_pose: Option<([f32; 3], [f32; 3])>,
    gate: PreviewGate,
    scene_cache: Option<(u64, u64, u64, SceneSnapshot)>,
    settings_cache: Option<(u32, CoreSettings)>,
    /// W72: mudanças de settings classificadas como rebuild recebidas nesta sessão.
    rebuilds: u64,
    rendered: u64,
    failed: u64,
    /// W75: grafo da captura criado em segundo plano após a 1ª prévia (não bloqueia o laço).
    aquecimento: Aquecimento<FrameGraph>,
    /// W75: o próximo quadro publicado pode armar um novo aquecimento (fica `false` depois de
    /// armar e volta a `true` quando a captura termina).
    aquecimento_armado: bool,
    /// `true` quando a abertura reutilizou um `FrameGraph` pré-compilado na subida do sidecar.
    warmup_hit: bool,
}

impl PreviewRenderer {
    /// Estado das nuvens exibido pela prévia no último quadro (W31 item 1).
    #[must_use]
    pub fn cloud_snapshot(&self) -> Option<crate::atmosphere_link::CloudPreviewSnapshot> {
        self.graph.as_ref().and_then(FrameGraph::cloud_preview_snapshot)
    }

    /// EV da auto-exposição que a prévia estava aplicando no último quadro (W65). Vai no pedido do
    /// still para a captura reproduzir a tonelagem exibida no clique.
    #[must_use]
    pub fn exposure_ev(&self) -> Option<f32> {
        self.graph.as_ref().and_then(FrameGraph::preview_exposure_ev)
    }

    /// Empresta o `FrameGraph` quente da prévia (e as amostras acumuladas do estágio 4 quando
    /// câmera/cena/settings não mudaram e a resolução bate) para captura instantânea (G-repouso-2).
    pub fn take_capture_handoff(&mut self, output_width: u32, output_height: u32) -> Option<CaptureHandoff> {
        let graph = self.graph.take()?;
        let seed = self
            .idle_capture_seed
            .as_ref()
            .filter(|(key, seed)| {
                self.ultima_chave == Some(*key)
                    && self.repouso.estagio() == EstagioRepouso::RefinoCaptura
                    && seed.width == output_width
                    && seed.height == output_height
                    && seed.samples > 0
            })
            .map(|(_, seed)| seed.clone());
        Some(CaptureHandoff { graph: Some(graph), seed })
    }

    /// Recebe o `FrameGraph` de volta ao fim da captura still para reutilizar BVH, texturas e cache.
    pub fn restore_capture_graph(&mut self, graph: FrameGraph) {
        self.graph = Some(graph);
        self.resume_after_capture();
    }

    /// Abre o mesmo canal que o `hello` anunciou e cria o frame graph na geometria do canal.
    ///
    /// Falha aqui (sem GPU, sem `/dev/shm` para o segmento pedido) **não** derruba a sessão: o
    /// chamador loga e segue sem prévia. O `Sink` já cai para `ws` com motivo quando o segmento é
    /// inválido.
    pub fn open() -> Result<Self, String> {
        Self::open_with_warmup(None)
    }

    /// Abre o canal de prévia reaproveitando um `FrameGraph` pré-compilado em segundo plano quando existir.
    pub fn open_with_warmup(warmup: Option<&mut Aquecimento<FrameGraph>>) -> Result<Self, String> {
        Self::open_with_graph(None, warmup)
    }

    /// Abre o canal de prévia reaproveitando primeiro um `FrameGraph` retido (reconexão) ou,
    /// caso contrário, o pré-aquecido na subida do sidecar.
    pub fn open_with_graph(reused: Option<FrameGraph>, warmup: Option<&mut Aquecimento<FrameGraph>>) -> Result<Self, String> {
        // Teto do perfil; no `shm` o segmento anexado manda e pode ter o tamanho real da
        // exibição (o app o cria antes do spawn — `§3.5` #1). O `ws` usa este teto porque o
        // quadro do fallback não carrega `width`/`height` no fio (`§6.5`).
        let requested = Geometry::preview_1080p();
        let name = std::env::var(PREVIEW_SHM_ENV).ok();
        let sink = Sink::init(false, name.as_deref(), requested);
        if sink.channel() == PreviewChannel::None {
            return Err("canal de prévia desligado (headless ou HESTIA_PREVIEW=none)".to_owned());
        }
        let base = sink.geometry();
        let mut warmup_hit = false;
        let graph = if let Some(prev) = reused.filter(|g| g.width() == base.width && g.height() == base.height) {
            warmup_hit = true;
            prev
        } else if let Some(prewarm) = warmup.and_then(|w| w.take_or_wait(std::time::Duration::from_secs(6))) {
            if prewarm.width() == base.width && prewarm.height() == base.height {
                warmup_hit = true;
                prewarm
            } else {
                FrameGraph::new(base.width, base.height).map_err(|error| format!("frame graph da prévia: {error}"))?
            }
        } else {
            FrameGraph::new(base.width, base.height).map_err(|error| format!("frame graph da prévia: {error}"))?
        };
        // W38: a chave de A/B é lida uma vez, na abertura — trocar o ambiente não muda a sessão viva.
        let adaptativa = adaptive_resolution_override(std::env::var(ADAPTIVE_ENV).ok().as_deref());
        Ok(Self {
            last_profile: None,
            graph: Some(graph),
            sink,
            base,
            geometry: base,
            adaptativa,
            adaptive: AdaptivePreview::new(base),
            orcamento: ControladorOrcamento::novo(),
            repouso: RefinoRepouso::novo(),
            submissoes: VecDeque::new(),
            proxima_seq: 0,
            descartar_antes_seq: 0,
            idle_capture_seed: None,
            ultima_chave: None,
            ultima_pose: None,
            gate: PreviewGate::default(),
            scene_cache: None,
            settings_cache: None,
            rebuilds: 0,
            rendered: 0,
            failed: 0,
            aquecimento: Aquecimento::novo("captura"),
            aquecimento_armado: true,
            warmup_hit,
        })
    }

    #[must_use]
    pub const fn warmup_hit(&self) -> bool {
        self.warmup_hit
    }

    /// Reinicia o estado de sessão da prévia quando uma nova sessão (`welcome` com `resumed: false`)
    /// começa na mesma conexão WebSocket, mantendo o `FrameGraph` quente e o canal abertos.
    pub fn begin_session(&mut self) {
        self.last_profile = None;
        self.adaptive = AdaptivePreview::new(self.base);
        self.orcamento.reiniciar();
        self.repouso.reiniciar();
        self.submissoes.clear();
        self.descartar_antes_seq = self.proxima_seq;
        self.idle_capture_seed = None;
        self.ultima_chave = None;
        self.ultima_pose = None;
        self.gate = PreviewGate::default();
        self.scene_cache = None;
        self.settings_cache = None;
        self.rendered = 0;
        self.warmup_hit = true;
    }

    /// Extrai o `FrameGraph` quente ao encerrar uma conexão temporária para reutilizá-lo na reconexão.
    #[must_use]
    pub fn into_graph(mut self) -> Option<FrameGraph> {
        self.graph.take()
    }

    /// W75: grafo da captura já pré-aquecido (pipelines + mapa de sombra + DDGI), se a thread de
    /// segundo plano terminou. `None` não é erro: o job cria o grafo no caminho antigo.
    pub fn take_capture_warmup(&mut self) -> Option<FrameGraph> {
        self.aquecimento.try_take()
    }

    /// W75: arma o aquecimento no fim do tique, depois de a 1ª prévia já ter sido publicada. O
    /// trabalho roda numa thread própria; o laço da prévia nunca espera por ele.
    fn agendar_aquecimento(&mut self) {
        if !self.aquecimento_armado || self.rendered == 0 || self.aquecimento.pendente() {
            return;
        }
        let Some(settings) = self.settings_cache.as_ref().map(|(_, settings)| settings.clone()) else {
            return;
        };
        let (width, height) = (self.base.width, self.base.height);
        let subiu = self.aquecimento.iniciar(move || {
            let mut graph = FrameGraph::new(width, height).ok()?;
            // Só recursos: nenhuma amostra da prévia é lida nem o DDGI da prévia é reaproveitado
            // (reaproveitamento do repouso é outra frente).
            graph.warm_capture_resources(&settings);
            Some(graph)
        });
        if subiu {
            self.aquecimento_armado = false;
        }
    }

    /// Perfil do último quadro submetido, consumido pelo laço de controle.
    pub fn take_profile(&mut self) -> Option<PreviewProfile> {
        self.last_profile.take()
    }

    /// Geometria cheia do canal (para o log de abertura e diagnóstico).
    #[must_use]
    pub fn base_dimensions(&self) -> (u32, u32) {
        (self.base.width, self.base.height)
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

    /// W72: mudanças de settings classificadas como rebuild já recebidas (diagnóstico/teste).
    #[must_use]
    pub fn rebuilds(&self) -> u64 {
        self.rebuilds
    }

    /// Há quadro submetido aguardando leitura pronta. O laço deve acordar em 1 ms para medir o
    /// tempo de GPU do orçamento W60 sem a quantização do timeout ocioso de 30 ms.
    #[must_use]
    pub fn aguardando_leitura(&self) -> bool {
        !self.submissoes.is_empty()
    }

    /// `true` enquanto câmera/cena acabou de se mover (< 0,25 s do último repouso).
    #[must_use]
    pub fn is_camera_moving(&self) -> bool {
        self.repouso.estagio() == EstagioRepouso::Movendo
    }

    /// Renderiza (quando a janela vence e o estado mudou) e publica.
    ///
    /// Devolve o quadro de fallback WS, já codificado como `HSR1 kind=2`, para o controle enviar
    /// como `WsMessage::Binary` e contabilizar com [`Self::note_ws_sent`]. No canal shm devolve
    /// `None`: os pixels já estão no ring.
    ///
    /// W33c: a leitura é assíncrona. Primeiro publica o quadro N−1 que já ficou pronto no anel;
    /// depois, se a janela admitir, submete o quadro N e volta. Nenhum tique espera o `map_async` do
    /// frame que acabou de ser enviado (latência de +1 quadro).
    pub fn tick(&mut self, input: PreviewInput<'_>) -> Result<Option<Vec<u8>>, String> {
        let Some(ref mut graph_poll) = self.graph else {
            return Ok(self.sink.take_ws_frame());
        };
        // W33c: o quadro anterior já lido sai antes de qualquer espera/troca de resolução. Ele
        // viaja com a própria geometria (no `ws` o `payloadLen` carrega a escala).
        let mut pronto: Option<(u64, u32, u32, Vec<u8>)> = None;
        if let Some(ready) = graph_poll.poll_preview_readback().map_err(|error| error.to_string())? {
            let seq = ready.seq;
            if seq >= self.descartar_antes_seq {
                let captured = (seq, ready.width, ready.height, ready.pixels.clone());
                self.publish_ready(ready, input.timestamp_ns)?;
                pronto = Some(captured);
            } else {
                // Descarta amostra antiga da fila sem publicar frame obsoleto após retomar movimento.
                let _ = self.amostra_quadro(seq, input.now_ms);
            }
        }
        // W75: a 1ª prévia já saiu; o grafo da captura começa a ser preparado fora do laço.
        if self.rendered > 0 {
            self.agendar_aquecimento();
        }
        let key = PreviewKey {
            scene_revision: input.scene.revision(),
            materials_revision: input.scene.material_revision(),
            camera_revision: input.camera_revision,
            settings_revision: input.settings_revision,
            overrides: input.overrides,
        };
        if self.settings_cache.as_ref().map(|(revision, _)| *revision) != Some(input.settings_revision) {
            let core = to_core_settings(input.settings)?;
            self.settings_cache = Some((input.settings_revision, core));
            // W72: mudança "rebuild" é contada, mas não vira trabalho síncrono aqui: tabelas do céu
            // (thread), nuvens (job em thread) e DDGI (fatias por quadro) continuam amortizados e o
            // quadro anterior segue publicado até o próximo. Mudança uniforme só troca uniformes.
            if input.settings_class.is_some_and(crate::settings_class::SettingsClass::is_rebuild) {
                self.rebuilds = self.rebuilds.saturating_add(1);
            }
        }
        let config_repouso = self
            .settings_cache
            .as_ref()
            .map_or_else(RefinoConfig::default, |(_, s)| RefinoConfig::from_quality(&s.quality));

        // G-repouso + W60 + W72: qualquer mudança (câmera, cena, material, settings ou overrides) zera
        // o repouso no mesmo quadro e descarta leituras de estágio alto que ainda estejam em voo.
        let camera_movel = self.camera_movel(input.camera);
        let mudanca_chave = self.ultima_chave.is_some_and(|anterior| anterior != key);
        let settings_mudou_apenas = self.ultima_chave.is_some_and(|anterior| {
            anterior.scene_revision == key.scene_revision
                && anterior.materials_revision == key.materials_revision
                && anterior.camera_revision == key.camera_revision
                && anterior.overrides == key.overrides
                && anterior.settings_revision != key.settings_revision
        });
        // Mudança só de settings, classificada como uniforme (exposição, nitidez, grade…): a imagem
        // pode mudar, então a acumulação do repouso e a semente da captura recomeçam; mas a escala
        // interna e os alvos de tela **não** se mexem (nada de rebuild por arrastar um controle).
        let settings_uniforme = settings_mudou_apenas && !camera_movel && input.settings_class.is_some_and(|c| !c.is_rebuild());
        if camera_movel || mudanca_chave {
            self.idle_capture_seed = None;
        }
        self.ultima_chave = Some(key);
        let acao_repouso = self.repouso.observar(input.now_ms, camera_movel || mudanca_chave, &config_repouso);
        let plano_repouso = acao_repouso.plano;
        if acao_repouso.saiu_do_repouso {
            self.descartar_antes_seq = self.proxima_seq;
            self.gate.rearm();
        } else if acao_repouso.estagio_mudou {
            self.gate.rearm();
        }

        let pronto_seq = pronto.as_ref().map(|(seq, _, _, _)| *seq);
        let amostra = pronto_seq.and_then(|seq| self.amostra_quadro(seq, input.now_ms));
        let pathtrace_mode = self.settings_cache.as_ref().is_some_and(|(_, s)| s.quality.pathtrace_enabled());
        if let (Some((_, rw, rh, pixels)), Some((_, _, EstagioRepouso::RefinoCaptura, amostras))) = (pronto, amostra) {
            if !pathtrace_mode && !(camera_movel || mudanca_chave) && self.repouso.estagio() == EstagioRepouso::RefinoCaptura && amostras > 0 {
                self.idle_capture_seed = Some((
                    key,
                    CaptureSeed {
                        width: rw,
                        height: rh,
                        samples: amostras,
                        pixels,
                    },
                ));
            }
        }
        let amostra_movel = amostra.and_then(|(ms, em_repouso, _, _)| (!em_repouso).then_some(ms));
        let nivel_anterior = self.orcamento.nivel();
        let nivel = self.orcamento.observar(input.now_ms, amostra_movel, camera_movel);
        let economia = if plano_repouso.forca_resolucao_cheia {
            plano_repouso.economia_override.unwrap_or_else(|| self.orcamento.economia())
        } else {
            self.orcamento.economia()
        };
        if nivel != nivel_anterior {
            // O nível muda parâmetros que não mexem na chave (SSR/volumétrico/nuvens/GI): força um
            // quadro para aplicar o novo orçamento mesmo com a pose parada.
            self.gate.rearm();
        }
        // Resolução adaptativa (W33a) + upscale temporal (G-upscale): em movimento mantém o canvas
        // publicado sempre na resolução cheia (`self.base`) e reduz somente a escala interna do
        // FrameGraph (`quality.movingRenderScale`, padrão 67 %) quando o TAA temporal está ativo e
        // o preset não é `draft`; no repouso volta para 100 % nativo.
        let _ = economia.escala_adaptativa();
        self.adaptive.set_escala_cheia(economia.escala_adaptativa());
        let _ = self.adaptive.observe(input.now_ms, PreviewKey { settings_revision: 0, ..key });
        let alvo = published_geometry(self.sink.channel(), self.base, self.base);
        let quality = &self.settings_cache.as_ref().expect("settings cacheados").1.quality;
        let render_scale_pct = if plano_repouso.forca_resolucao_cheia
            || !self.adaptativa
            || !quality.temporal_aa
            || matches!(quality.preview, render_core::settings::PreviewQuality::Draft)
        {
            render_post::upscale_cpu::MOVING_RENDER_SCALE_MAX_PCT
        } else {
            let base_pct = quality.moving_render_scale_pct();
            let scaled = (f64::from(base_pct) * economia.escala_adaptativa()).round() as u32;
            scaled.clamp(
                render_post::upscale_cpu::MOVING_RENDER_SCALE_MIN_PCT,
                render_post::upscale_cpu::MOVING_RENDER_SCALE_MAX_PCT,
            )
        };
        let desired_render_dims = render_post::upscale_cpu::scaled_dimensions(alvo.width, alvo.height, render_scale_pct);
        if !settings_uniforme && (alvo != self.geometry || self.graph.as_ref().is_some_and(|graph| graph.render_dimensions() != desired_render_dims)) {
            if let Some(ref mut graph) = self.graph {
                graph.resize_with_render_scale(alvo.width, alvo.height, render_scale_pct);
            }
            self.geometry = alvo;
            self.gate.rearm();
        }
        // Durante refino em repouso mantém no máximo 1 quadro caro em voo: sobram ≥ 2 slots livres
        // no anel para que retomar movimento nunca bloqueie esperando GPU.
        if plano_repouso.em_repouso() && !self.submissoes.is_empty() {
            self.gate.rearm();
            return Ok(self.sink.take_ws_frame());
        }
        if !self.gate.admit(input.now_ms, key) {
            return Ok(self.sink.take_ws_frame());
        }

        let scene_key = (input.scene.revision(), input.overrides, input.scene.material_revision());
        if self
            .scene_cache
            .as_ref()
            .map(|(revision, overrides, mat_rev, _)| (*revision, *overrides, *mat_rev))
            != Some(scene_key)
        {
            let Some(snapshot) = input.scene.render_snapshot() else {
                // Sem snapshot não há o que desenhar; o próximo tique com cena nova tenta de novo.
                self.gate.rearm();
                return Ok(self.sink.take_ws_frame());
            };
            self.scene_cache = Some((scene_key.0, scene_key.1, scene_key.2, snapshot));
        }

        // Borrows disjuntos: o grafo é `&mut` e os caches são `&`; nenhum clone de cena por frame.
        let Self {
            graph,
            sink,
            scene_cache,
            settings_cache,
            ..
        } = self;
        let Some(graph) = graph.as_mut() else {
            return Ok(sink.take_ws_frame());
        };
        let Some((_, _, _, scene)) = scene_cache.as_ref() else {
            return Ok(sink.take_ws_frame());
        };
        let Some((_, settings)) = settings_cache.as_ref() else {
            return Ok(sink.take_ws_frame());
        };

        let render_started = std::time::Instant::now();
        let seq = self.proxima_seq;
        let frame: Frame = graph
            .run_preview_frame_com_repouso(scene, input.camera, settings, economia, &plano_repouso)
            .map_err(|error| error.to_string())?;
        self.repouso.registrar_quadro_submetido();
        self.proxima_seq = self.proxima_seq.wrapping_add(1);
        let amostras_submetidas = plano_repouso.amostra_indice.saturating_add(1);
        self.submissoes.push_back((seq, input.now_ms, plano_repouso.estagio, amostras_submetidas));
        // Perfil (banco de prova W38): tempo de CPU para gravar/submeter o quadro e os passes que rodaram.
        self.last_profile = Some(PreviewProfile {
            render_ms: render_started.elapsed().as_secs_f64() * 1_000.0,
            settling: frame.stats.settling,
            passes: frame
                .stats
                .passes
                .iter()
                .filter(|pass| matches!(pass.status, crate::frame_graph::PassStatus::Executed))
                .map(|pass| pass.id)
                .collect::<Vec<_>>()
                .join(","),
        });
        // W32 + G-repouso: continua admitindo a mesma chave até convergir nuvens/exposição/GI e amostras em repouso.
        self.gate.settle(frame.stats.settling || plano_repouso.continuar_acumulando);
        // Os pixels só existem no próximo poll (W33c): o quadro N sai no tique seguinte.
        Ok(sink.take_ws_frame())
    }

    /// Detecta translação/rotação acima do epsilon e guarda a pose para o próximo tique.
    fn camera_movel(&mut self, camera: &CoreCamera) -> bool {
        let pose = (
            [camera.position.x, camera.position.y, camera.position.z],
            [camera.target.x, camera.target.y, camera.target.z],
        );
        let moved = self.ultima_pose.is_some_and(|(posicao, alvo)| {
            let dp = [pose.0[0] - posicao[0], pose.0[1] - posicao[1], pose.0[2] - posicao[2]];
            let dt = [pose.1[0] - alvo[0], pose.1[1] - alvo[1], pose.1[2] - alvo[2]];
            dp[0] * dp[0] + dp[1] * dp[1] + dp[2] * dp[2] > CAMERA_MOVE_EPS_M * CAMERA_MOVE_EPS_M
                || dt[0] * dt[0] + dt[1] * dt[1] + dt[2] * dt[2] > CAMERA_MOVE_EPS_M * CAMERA_MOVE_EPS_M
        });
        self.ultima_pose = Some(pose);
        moved
    }

    /// Tempo de GPU do quadro `seq` (submissão → leitura pronta). Descarta submissões que o anel
    /// já jogou fora (latest-wins) e não inventa amostra quando a sequência não casa.
    fn amostra_quadro(&mut self, seq: u64, agora_ms: u64) -> Option<(f64, bool, EstagioRepouso, u32)> {
        while self.submissoes.front().is_some_and(|(submetida, _, _, _)| *submetida < seq) {
            self.submissoes.pop_front();
        }
        let (submetida, inicio_ms, estagio, amostras) = *self.submissoes.front()?;
        if submetida != seq {
            return None;
        }
        self.submissoes.pop_front();
        Some((agora_ms.saturating_sub(inicio_ms) as f64, estagio.em_repouso(), estagio, amostras))
    }

    /// Publica um quadro do anel já lido, na geometria em que ele foi renderizado. No `ws` o
    /// `payloadLen` carrega a escala (o app deduz o tamanho); no `shm` a geometria é fixa por
    /// sessão, então ela sempre coincide.
    fn publish_ready(&mut self, ready: ReadbackFrame, timestamp_ns: u64) -> Result<(), String> {
        let geometry = Geometry::with_format(ready.width, ready.height, self.base.format, self.base.color_space).map_err(|error| error.detail().to_owned())?;
        let preview = PreviewFrame::new(geometry, &ready.pixels).map_err(|error| format!("frame {}×{}: {}", ready.width, ready.height, error.detail()))?;
        let _ = self.sink.publish(&preview, timestamp_ns);
        self.rendered = self.rendered.saturating_add(1);
        Ok(())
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
        // A captura é sempre nível 0 e não deve deixar a prévia economizando ao voltar.
        self.orcamento.reiniciar();
        self.repouso.reiniciar();
        self.submissoes.clear();
        self.idle_capture_seed = None;
        self.descartar_antes_seq = self.proxima_seq;
        self.ultima_chave = None;
        self.ultima_pose = None;
        self.gate.settle(false);
        self.gate.rearm();
        // W75: o grafo pré-aquecido foi consumido pela captura; arma outro para a próxima.
        self.aquecimento_armado = true;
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
    /// Janela fixa dos testes do portão (os literais abaixo foram escritos para 33 ms); a constante
    /// de produção tem o próprio teste.
    const JANELA_DOS_TESTES_MS: u64 = 33;

    #[test]
    fn pacing_de_producao_e_60_hz() {
        assert_eq!(super::PREVIEW_INTERVAL_MS, 16);
    }

    use super::*;

    fn key(scene: u64, camera: u32, settings: u32) -> PreviewKey {
        PreviewKey {
            scene_revision: scene,
            materials_revision: 0,
            camera_revision: camera,
            settings_revision: settings,
            overrides: 0,
        }
    }

    #[test]
    fn pacing_respeita_33ms_e_nao_duplica_o_mesmo_estado() {
        let mut gate = PreviewGate::new(JANELA_DOS_TESTES_MS);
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
        let mut gate = PreviewGate::new(JANELA_DOS_TESTES_MS);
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
        let mut gate = PreviewGate::new(JANELA_DOS_TESTES_MS);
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
        let mut gate = PreviewGate::new(JANELA_DOS_TESTES_MS);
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
    fn cinquenta_passos_de_settings_nao_recriam_os_alvos_da_previa() {
        // W72: a geometria não depende de settings. Com a chave de geometria (settings zerados), um
        // arraste de 50 passos a 16 ms não troca a resolução nenhuma vez.
        let base = Geometry::preview_1080p();
        let mut adaptive = AdaptivePreview::new(base);
        assert_eq!(adaptive.observe(0, key(1, 1, 0)), base, "abertura em 1,0");
        let mut trocas = 0;
        let mut geometria = base;
        for passo in 1..=50_u64 {
            let atual = adaptive.observe(passo * 16, key(1, 1, 0));
            if atual != geometria {
                trocas += 1;
                geometria = atual;
            }
        }
        assert_eq!(trocas, 0, "50 passos de settings com a chave sem settings: 0 resizes");

        // Comportamento anterior (settingsRev na chave): ½ durante a interação e 1,0 após 250 ms —
        // dois `FrameGraph::resize` por arraste, cada um recriando alvos, TAA e denoise da sombra.
        let mut antigo = AdaptivePreview::new(base);
        assert_eq!(antigo.observe(0, key(1, 1, 0)), base);
        let mut resizes = 0;
        let mut geo = base;
        for passo in 1..=50_u32 {
            let atual = antigo.observe(u64::from(passo) * 16, key(1, 1, passo));
            if atual != geo {
                resizes += 1;
                geo = atual;
            }
        }
        let voltou = antigo.observe(1_050, key(1, 1, 50));
        if voltou != geo {
            resizes += 1;
        }
        assert_eq!(resizes, 2, "antes da W72: ½ em 16 ms e 1,0 em 1 050 ms");
        assert_eq!(voltou, base);
    }

    #[test]
    fn primeiro_quadro_sai_cheio_e_a_interacao_vira_meia_resolucao() {
        let base = Geometry::preview_1080p();
        let mut adaptive = AdaptivePreview::new(base);
        assert_eq!(adaptive.observe(0, key(1, 1, 1)), base, "abertura nítida em 1,0");
        assert_eq!(adaptive.scale(), 1.0);

        // 1365×767 (lado ímpar) documenta o arredondamento literal da metade.
        let impar = Geometry::new(1_365, 767).unwrap();
        let mut adaptive_impar = AdaptivePreview::new(impar);
        assert_eq!(adaptive_impar.observe(0, key(1, 1, 1)), impar);
        let meia = adaptive_impar.observe(33, key(1, 2, 1));
        assert_eq!((meia.width, meia.height), (683, 384), "metade arredonda 682,5→683 e 383,5→384");
        assert_eq!(adaptive_impar.scale(), 0.5);
    }

    #[test]
    fn volta_a_resolucao_cheia_250ms_depois_da_ultima_interacao() {
        let base = Geometry::preview_1080p();
        let mut adaptive = AdaptivePreview::new(base);
        let k1 = key(1, 1, 1);
        let k2 = key(1, 2, 1);
        assert_eq!(adaptive.observe(0, k1), base);
        assert_eq!(adaptive.observe(33, k2), Geometry::new(960, 540).unwrap());
        assert_eq!(adaptive.observe(66, k2), Geometry::new(960, 540).unwrap());
        // A última interação foi em 33 (a chave não mudou em 66): 33 + 249 = 282 ainda é meia.
        assert_eq!(adaptive.observe(282, k2), Geometry::new(960, 540).unwrap());
        // 33 + 250 = 283: volta a 1,0.
        assert_eq!(adaptive.observe(283, k2), base);
        assert_eq!(adaptive.scale(), 1.0);
        // Parado depois disso não volta a piscar meia.
        assert_eq!(adaptive.observe(1_000, k2), base);
    }

    #[test]
    fn nivel_3_para_a_escala_de_repouso_em_075() {
        let base = Geometry::preview_1080p();
        let mut adaptive = AdaptivePreview::new(base);
        assert_eq!(adaptive.observe(0, key(1, 1, 1)), base);
        adaptive.set_escala_cheia(0.75);
        // 300 ms parado (> 250 ms da histerese): repouso do nível 3.
        assert_eq!(adaptive.observe(300, key(1, 1, 1)), Geometry::new(1_440, 810).unwrap());
        assert_eq!(adaptive.scale(), 0.75);
        // A interação continua em 0,5; ao parar, volta a 0,75 (não a 1,0).
        assert_eq!(adaptive.observe(350, key(1, 2, 1)), Geometry::new(960, 540).unwrap());
        assert_eq!(adaptive.observe(600, key(1, 2, 1)), Geometry::new(1_440, 810).unwrap());
        // Nível 0 devolve a escala cheia de 1,0.
        adaptive.set_escala_cheia(1.0);
        assert_eq!(adaptive.observe(601, key(1, 2, 1)), base);
    }

    #[test]
    fn interacao_continua_renova_a_histerese() {
        let base = Geometry::preview_1080p();
        let mut adaptive = AdaptivePreview::new(base);
        assert_eq!(adaptive.observe(0, key(1, 1, 1)), base);
        // Câmera muda a cada 100 ms: 0,5 indefinidamente.
        for (indice, now) in (100_u64..=500).step_by(100).enumerate() {
            let revisao = u32::try_from(indice + 2).unwrap();
            assert_eq!(adaptive.observe(now, key(1, revisao, 1)), Geometry::new(960, 540).unwrap());
        }
        // Última interação em 500; 749 ainda meia, 750 cheia.
        assert_eq!(adaptive.observe(749, key(1, 6, 1)), Geometry::new(960, 540).unwrap());
        assert_eq!(adaptive.observe(750, key(1, 6, 1)), base);
    }

    #[test]
    fn escala_literal_da_ficha_e_meia_com_um_pixel_nunca_zera() {
        assert_eq!(PREVIEW_INTERACTION_SCALE, 0.5);
        assert_eq!(PREVIEW_FULL_SCALE, 1.0);
        assert_eq!(PREVIEW_FULL_AFTER_MS, 250);
        assert_eq!(scaled_side(1_920, 0.5), 960);
        assert_eq!(scaled_side(1_080, 0.5), 540);
        assert_eq!(scaled_side(1, 0.5), 1);
        // Ligada: o banco de prova (W38) passou com ela (andar 81 fps, latência p50 31 ms).
        let adaptativa = PREVIEW_ADAPTIVE_RESOLUTION;
        assert!(adaptativa);
    }

    #[test]
    fn so_o_canal_ws_publica_a_meia_resolucao() {
        let base = Geometry::preview_1080p();
        let meia = Geometry::new(960, 540).unwrap();
        assert_eq!(
            published_geometry(PreviewChannel::Ws, base, meia),
            meia,
            "o payloadLen do fallback carrega a escala"
        );
        assert_eq!(
            published_geometry(PreviewChannel::Shm, base, meia),
            base,
            "segmento shm tem geometria fixa; meia resolução viraria geometry_mismatch"
        );
        assert_eq!(published_geometry(PreviewChannel::None, base, meia), base);
    }

    #[test]
    fn settling_tem_teto_de_300_quadros_seguidos_com_a_mesma_chave() {
        let mut gate = PreviewGate::new(JANELA_DOS_TESTES_MS);
        let k = key(1, 1, 1);
        assert!(gate.admit(0, k));
        gate.settle(true);
        let mut same_key_frames = 0_u32;
        let mut now = 0_u64;
        // 360 tiques de 33 ms: os 300 primeiros com a mesma chave são admitidos; o 301º não.
        for _ in 0..360 {
            now += 33;
            if gate.admit(now, k) {
                same_key_frames += 1;
                gate.settle(true);
            }
        }
        assert_eq!(same_key_frames, PREVIEW_SETTLE_MAX_FRAMES, "teto literal das fichas W32 + W41");
        assert_eq!(PREVIEW_SETTLE_MAX_FRAMES, 300);
        assert!(!gate.admit(now + 33, k), "o teto segura a prévia com a cena parada");
    }

    #[test]
    fn chave_de_ab_sobrepoe_a_constante_sem_ambiguidade() {
        assert!(adaptive_resolution_override(Some("1")));
        assert!(!adaptive_resolution_override(Some("0")));
        assert!(adaptive_resolution_override(Some(" 1 ")), "espaços em volta não mudam o valor");
        // Sem a variável (ou com valor que não é 0/1) vale a constante de produção.
        assert_eq!(adaptive_resolution_override(None), PREVIEW_ADAPTIVE_RESOLUTION);
        assert_eq!(adaptive_resolution_override(Some("")), PREVIEW_ADAPTIVE_RESOLUTION);
        assert_eq!(adaptive_resolution_override(Some("ligado")), PREVIEW_ADAPTIVE_RESOLUTION);
    }
}
