//! Pré-aquecimento da captura em segundo plano (W75 e render-aquecimento).
//!
//! A sessão de render prepara, **logo após a 1ª prévia publicada**, um grafo pronto para a captura:
//! pipelines da captura compilados por um quadro mínimo descartado (inclusive o passe 0 e o traçado
//! em blocos), mapa de sombra e volume DDGI do plano `for_capture`, cache de nuvens com as
//! configurações atuais e a inicialização do redutor de ruído. O trabalho roda numa thread própria
//! e é cancelável: o laço da prévia nunca espera por ele e nenhum quadro da prévia é lido ou
//! reaproveitado.
//!
//! Mudanças nas configurações que invalidam o aquecimento (hora, nuvens, qualidade) cancelam o
//! trabalho em andamento e reagendam depois de um atraso de 1,5 s, para não refazer a cada ajuste
//! de controle deslizante. O resultado é consumido por `take` uma única vez quando o usuário clica
//! em Capturar. Se ainda não estiver pronto, o job cria o grafo no caminho antigo — o aquecimento
//! é uma otimização, nunca um pré-requisito. Falha (sem GPU, OOM, thread que não sobe) devolve
//! `None` e a captura continua.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, TryRecvError};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

/// Atraso depois da última alteração de configuração que invalida o aquecimento.
///
/// Evita disparar um aquecimento por passo de controle deslizante; 1,5 s é a ficha desta frente.
// spec: ficha render-aquecimento — atraso de 1,5 s depois da última alteração.
pub const ATRASO_INVALIDACAO_MS: u64 = 1_500;

/// Subconjunto dos settings que invalida o aquecimento (hora/atmosfera, nuvens e qualidade).
///
/// Exposição, grade, lente e demais ajustes uniformes ficam de fora de propósito: não mudam os
/// pipelines, o cache de nuvens nem o volume de luz indireta.
#[derive(Debug, Clone, PartialEq)]
pub struct ConfigAquecimento {
    pub time_of_day: f64,
    pub date: String,
    pub time_zone: i32,
    pub latitude: f64,
    pub longitude: f64,
    pub true_north_offset: f64,
    pub sun: render_core::settings::Sun,
    pub clouds: render_core::settings::Clouds,
    pub wind: render_core::settings::Wind,
    pub fog: render_core::settings::Fog,
    pub sky: render_core::settings::Sky,
    pub volumetric: Option<render_core::settings::VolumetricSettings>,
    pub capture: render_core::settings::CaptureQuality,
    pub quality_shadows: render_core::settings::QualityLevel,
    pub quality_atmosphere: render_core::settings::QualityLevel,
    pub quality_textures: render_core::settings::TextureQuality,
    pub ai_denoise: bool,
    pub pathtrace: bool,
    pub shadows_enabled: bool,
    pub shadows_quality: render_core::settings::QualityLevel,
}

impl ConfigAquecimento {
    #[must_use]
    pub fn de_settings(settings: &render_core::settings::RenderSettings) -> Self {
        Self {
            time_of_day: settings.atmosphere.time_of_day,
            date: settings.atmosphere.date.clone(),
            time_zone: settings.atmosphere.time_zone,
            latitude: settings.atmosphere.latitude,
            longitude: settings.atmosphere.longitude,
            true_north_offset: settings.atmosphere.true_north_offset,
            sun: settings.atmosphere.sun.clone(),
            clouds: settings.atmosphere.clouds.clone(),
            wind: settings.atmosphere.wind.clone(),
            fog: settings.atmosphere.fog.clone(),
            sky: settings.atmosphere.sky.clone(),
            volumetric: settings.atmosphere.volumetric.clone(),
            capture: settings.quality.capture,
            quality_shadows: settings.quality.shadows,
            quality_atmosphere: settings.quality.atmosphere,
            quality_textures: settings.quality.textures,
            ai_denoise: settings.quality.ai_denoise_enabled(),
            pathtrace: settings.quality.pathtrace_enabled(),
            shadows_enabled: settings.shadows.enabled,
            shadows_quality: settings.shadows.quality,
        }
    }
}

/// `true` quando a mudança de settings invalida o aquecimento da captura.
#[must_use]
pub fn invalida_aquecimento(antes: &render_core::settings::RenderSettings, depois: &render_core::settings::RenderSettings) -> bool {
    ConfigAquecimento::de_settings(antes) != ConfigAquecimento::de_settings(depois)
}

/// Chave do trabalho aquecido: configuração relevante + revisão da cena.
#[derive(Debug, Clone, PartialEq)]
pub struct ChaveAquecimento {
    pub config: ConfigAquecimento,
    pub cena_revisao: u64,
}

impl ChaveAquecimento {
    #[must_use]
    pub fn nova(settings: &render_core::settings::RenderSettings, cena_revisao: u64) -> Self {
        Self {
            config: ConfigAquecimento::de_settings(settings),
            cena_revisao,
        }
    }
}

/// Estado publicado do aquecimento (log e evento de protocolo).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EstadoAquecimento {
    Pendente,
    Pronto,
    Falhou,
}

impl EstadoAquecimento {
    #[must_use]
    pub const fn como_str(self) -> &'static str {
        match self {
            Self::Pendente => "pendente",
            Self::Pronto => "pronto",
            Self::Falhou => "falhou",
        }
    }
}

/// Fase interna da máquina de estados do aquecimento.
#[derive(Debug, Clone, PartialEq)]
pub enum FaseAquecimento {
    Desligado,
    Aguardando { chave: ChaveAquecimento, prazo_ms: u64 },
    EmAndamento { chave: ChaveAquecimento },
    Pronto { chave: ChaveAquecimento },
    Falhou { chave: ChaveAquecimento },
}

/// Máquina de estados pura do aquecimento: atraso de 1,5 s, cancelamento por mudança e falha segura.
#[derive(Debug, Clone, PartialEq)]
pub struct MaquinaAquecimento {
    fase: FaseAquecimento,
}

impl MaquinaAquecimento {
    #[must_use]
    pub const fn nova() -> Self {
        Self {
            fase: FaseAquecimento::Desligado,
        }
    }

    #[must_use]
    pub const fn fase(&self) -> &FaseAquecimento {
        &self.fase
    }

    #[must_use]
    pub fn chave(&self) -> Option<&ChaveAquecimento> {
        match &self.fase {
            FaseAquecimento::Desligado => None,
            FaseAquecimento::Aguardando { chave, .. }
            | FaseAquecimento::EmAndamento { chave }
            | FaseAquecimento::Pronto { chave }
            | FaseAquecimento::Falhou { chave } => Some(chave),
        }
    }

    #[must_use]
    pub const fn estado(&self) -> Option<EstadoAquecimento> {
        match self.fase {
            FaseAquecimento::Desligado => None,
            FaseAquecimento::Aguardando { .. } | FaseAquecimento::EmAndamento { .. } => Some(EstadoAquecimento::Pendente),
            FaseAquecimento::Pronto { .. } => Some(EstadoAquecimento::Pronto),
            FaseAquecimento::Falhou { .. } => Some(EstadoAquecimento::Falhou),
        }
    }

    /// Observa a configuração corrente. Trabalho em andamento ou pronto sobrevive a uma edição que só
    /// muda a revisão da cena: a captura reenvia a cena ao grafo aquecido, e refazê-lo a cada edição
    /// disputava a GPU com a prévia. Devolve `true` quando havia trabalho em andamento que precisa
    /// ser cancelado. Uma chave nova reagenda o prazo a partir de `agora_ms`.
    pub fn observar(&mut self, chave: &ChaveAquecimento, agora_ms: u64) -> bool {
        let prazo_ms = agora_ms.saturating_add(ATRASO_INVALIDACAO_MS);
        match &self.fase {
            FaseAquecimento::Desligado => {
                self.fase = FaseAquecimento::Aguardando {
                    chave: chave.clone(),
                    prazo_ms,
                };
                false
            }
            FaseAquecimento::Aguardando { chave: atual, .. } if atual.config == chave.config => false,
            FaseAquecimento::Aguardando { .. } => {
                self.fase = FaseAquecimento::Aguardando {
                    chave: chave.clone(),
                    prazo_ms,
                };
                false
            }
            FaseAquecimento::EmAndamento { chave: atual } if atual.config == chave.config => false,
            FaseAquecimento::EmAndamento { .. } => {
                self.fase = FaseAquecimento::Aguardando {
                    chave: chave.clone(),
                    prazo_ms,
                };
                true
            }
            FaseAquecimento::Pronto { chave: atual } if atual.config == chave.config => false,
            FaseAquecimento::Pronto { .. } => {
                self.fase = FaseAquecimento::Aguardando {
                    chave: chave.clone(),
                    prazo_ms,
                };
                false
            }
            FaseAquecimento::Falhou { chave: atual } if atual == chave => false,
            FaseAquecimento::Falhou { .. } => {
                self.fase = FaseAquecimento::Aguardando {
                    chave: chave.clone(),
                    prazo_ms,
                };
                false
            }
        }
    }

    /// Quando o prazo venceu, passa para `EmAndamento` e devolve a chave que deve ser gerada.
    pub fn iniciar_se_devido(&mut self, agora_ms: u64) -> Option<ChaveAquecimento> {
        let FaseAquecimento::Aguardando { chave, prazo_ms } = &self.fase else {
            return None;
        };
        if agora_ms < *prazo_ms {
            return None;
        }
        let chave = chave.clone();
        self.fase = FaseAquecimento::EmAndamento { chave: chave.clone() };
        Some(chave)
    }

    /// Registra o terminal do trabalho em andamento. Resultado de chave antiga é ignorado.
    pub fn concluir(&mut self, chave: &ChaveAquecimento, sucesso: bool) -> bool {
        let FaseAquecimento::EmAndamento { chave: atual } = &self.fase else {
            return false;
        };
        if atual != chave {
            return false;
        }
        self.fase = if sucesso {
            FaseAquecimento::Pronto { chave: chave.clone() }
        } else {
            FaseAquecimento::Falhou { chave: chave.clone() }
        };
        true
    }

    /// Consome o resultado pronto; o próximo ciclo só começa depois de um novo `observar`.
    pub fn consumir(&mut self) {
        if matches!(self.fase, FaseAquecimento::Pronto { .. }) {
            self.fase = FaseAquecimento::Desligado;
        }
    }

    /// Volta ao estado inicial (nova sessão ou depois de uma captura).
    pub fn reiniciar(&mut self) {
        self.fase = FaseAquecimento::Desligado;
    }
}

impl Default for MaquinaAquecimento {
    fn default() -> Self {
        Self::nova()
    }
}

/// Evento de mudança de estado do aquecimento, para log e protocolo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EventoAquecimento {
    pub estado: EstadoAquecimento,
    pub decorrido_ms: u64,
}

struct Trabalho<T> {
    chave: ChaveAquecimento,
    cancelar: Arc<AtomicBool>,
    receptor: Receiver<Option<T>>,
    inicio_ms: u64,
}

/// Trabalho de aquecimento com thread própria, cancelamento, atraso e resultado de uso único.
pub struct AquecimentoCaptura<T> {
    maquina: MaquinaAquecimento,
    trabalho: Option<Trabalho<T>>,
    pronto: Option<(ChaveAquecimento, T)>,
    publicado: Option<EstadoAquecimento>,
    eventos: Vec<EventoAquecimento>,
}

impl<T> Default for AquecimentoCaptura<T> {
    fn default() -> Self {
        Self::novo()
    }
}

impl<T> AquecimentoCaptura<T> {
    #[must_use]
    pub const fn novo() -> Self {
        Self {
            maquina: MaquinaAquecimento::nova(),
            trabalho: None,
            pronto: None,
            publicado: None,
            eventos: Vec::new(),
        }
    }

    #[must_use]
    pub const fn fase(&self) -> &FaseAquecimento {
        self.maquina.fase()
    }

    #[must_use]
    pub const fn estado(&self) -> Option<EstadoAquecimento> {
        self.maquina.estado()
    }

    #[must_use]
    pub fn tem_resultado(&self) -> bool {
        self.pronto.is_some()
    }

    /// Observa a configuração; muda o prazo e cancela o trabalho de chave antiga.
    pub fn observar(&mut self, chave: &ChaveAquecimento, agora_ms: u64) -> bool {
        let antes = self.maquina.chave().cloned();
        let cancelar = self.maquina.observar(chave, agora_ms);
        if self.maquina.chave() != antes.as_ref() {
            self.pronto = None;
        }
        if cancelar {
            self.cancelar_trabalho();
        }
        self.sincronizar_evento(0);
        cancelar
    }

    fn cancelar_trabalho(&mut self) {
        if let Some(trabalho) = self.trabalho.take() {
            trabalho.cancelar.store(true, Ordering::Relaxed);
        }
    }

    fn sincronizar_evento(&mut self, decorrido_ms: u64) {
        let estado = self.maquina.estado();
        if estado.is_some() && estado != self.publicado {
            self.publicado = estado;
            if let Some(estado) = estado {
                self.eventos.push(EventoAquecimento { estado, decorrido_ms });
            }
        }
    }

    /// Retira eventos de mudança de estado acumulados desde a última chamada.
    pub fn drenar_eventos(&mut self) -> Vec<EventoAquecimento> {
        std::mem::take(&mut self.eventos)
    }

    /// Consome o resultado pronto uma única vez.
    pub fn take(&mut self) -> Option<T> {
        let (_, valor) = self.pronto.take()?;
        self.maquina.consumir();
        self.publicado = None;
        Some(valor)
    }

    /// Cancela qualquer trabalho ativo e volta ao estado inicial.
    pub fn reiniciar(&mut self) {
        self.cancelar_trabalho();
        self.pronto = None;
        self.maquina.reiniciar();
        self.publicado = None;
    }
}

impl<T: Send + 'static> AquecimentoCaptura<T> {
    /// Sonda o trabalho em andamento sem esperar e registra sucesso/falha.
    pub fn sondar(&mut self, agora_ms: u64) -> bool {
        let Some(trabalho) = self.trabalho.as_ref() else {
            return false;
        };
        let resultado = match trabalho.receptor.try_recv() {
            Err(TryRecvError::Empty) => return false,
            Ok(valor) => valor,
            Err(TryRecvError::Disconnected) => None,
        };
        let trabalho = self.trabalho.take().expect("trabalho sondado existe");
        if trabalho.cancelar.load(Ordering::Relaxed) {
            return false;
        }
        let decorrido_ms = agora_ms.saturating_sub(trabalho.inicio_ms);
        match resultado {
            Some(valor) if self.maquina.concluir(&trabalho.chave, true) => {
                self.pronto = Some((trabalho.chave, valor));
                self.sincronizar_evento(decorrido_ms);
                true
            }
            _ => {
                if self.maquina.concluir(&trabalho.chave, false) {
                    self.sincronizar_evento(decorrido_ms);
                    true
                } else {
                    false
                }
            }
        }
    }

    /// Sobe a thread quando o atraso venceu; nunca bloqueia o chamador.
    pub fn iniciar_se_devido(&mut self, agora_ms: u64, gerar: impl FnOnce(Arc<AtomicBool>) -> Option<T> + Send + 'static) -> bool {
        if self.trabalho.is_some() {
            return false;
        }
        let Some(chave) = self.maquina.iniciar_se_devido(agora_ms) else {
            return false;
        };
        let cancelar = Arc::new(AtomicBool::new(false));
        let cancelar_thread = Arc::clone(&cancelar);
        let (envio, receptor) = mpsc::channel();
        let subiu = thread::Builder::new().name("hestia-aquecimento-captura".to_owned()).spawn(move || {
            let valor = if cancelar_thread.load(Ordering::Relaxed) {
                None
            } else {
                gerar(Arc::clone(&cancelar_thread))
            };
            let _ = envio.send(valor);
        });
        if subiu.is_err() {
            if self.maquina.concluir(&chave, false) {
                self.sincronizar_evento(0);
            }
            return false;
        }
        self.trabalho = Some(Trabalho {
            chave,
            cancelar,
            receptor,
            inicio_ms: agora_ms,
        });
        self.sincronizar_evento(0);
        true
    }
}

impl<T> Drop for AquecimentoCaptura<T> {
    fn drop(&mut self) {
        if let Some(trabalho) = self.trabalho.take() {
            trabalho.cancelar.store(true, Ordering::Relaxed);
        }
    }
}

/// Pedido completo para gerar o grafo aquecido da captura.
pub struct PedidoAquecimento {
    pub largura: u32,
    pub altura: u32,
    pub cena: Arc<render_core::scene::SceneSnapshot>,
    pub camera: render_core::Camera,
    pub settings: render_core::settings::RenderSettings,
    pub nuvens: Option<crate::atmosphere_link::CloudPreviewSnapshot>,
}

/// Inicializa o redutor de ruído (biblioteca e pesos) uma vez, fora do laço da prévia.
fn inicializar_redutor_ruido(settings: &render_core::settings::RenderSettings, cancelar: &dyn Fn() -> bool) {
    if !settings.quality.ai_denoise_enabled() || cancelar() {
        return;
    }
    if !render_post::oidn::is_oidn_available() || cancelar() {
        return;
    }
    let cores = thread::available_parallelism().map(std::num::NonZeroUsize::get).unwrap_or(2);
    // No aquecimento em segundo plano limita as threads para não roubar CPU da prévia ao vivo.
    let cores_bg = (cores / 2).clamp(1, 2);
    let threads = render_post::oidn::oidn_thread_limit(cores_bg, std::env::var(render_post::oidn::OIDN_THREADS_ENV).ok().as_deref());
    let Ok(mut sessao) = render_post::oidn::OidnSession::open(Some(threads)) else {
        return;
    };
    if cancelar() {
        return;
    }
    let mut buf = render_post::oidn::OidnBuffers {
        width: 8,
        height: 8,
        color_rgb: vec![0.18; 8 * 8 * 3],
        albedo_rgb: Some(vec![0.5; 8 * 8 * 3]),
        normal_rgb: Some([0.0, 0.0, 1.0].repeat(8 * 8)),
    };
    let _ = sessao.denoise_hdr(&mut buf);
}

/// Gera o grafo aquecido da captura pelo mesmo caminho usado pela sessão e pelo exemplo de perfil.
///
/// Compila todos os pipelines da captura com um quadro mínimo descartado, prepara o cache de
/// nuvens com os settings/câmera correntes, aloca sombra/volume de luz indireta e inicializa o
/// redutor de ruído. Cancela entre etapas; qualquer erro vira `None` (caminho antigo).
pub fn executar_aquecimento(pedido: &PedidoAquecimento, cancelar: &dyn Fn() -> bool) -> Option<crate::frame_graph::FrameGraph> {
    if cancelar() {
        return None;
    }
    let profile = std::env::var_os("HESTIA_WARMUP_PROFILE").is_some();
    let t_all = std::time::Instant::now();
    // Tamanho mínimo: o job redimensiona para `(coarse_w, coarse_h)` ao capturar; evita alocar um
    // segundo canvas cheio em VRAM enquanto o usuário edita a prévia.
    let t = std::time::Instant::now();
    let mut graph = crate::frame_graph::FrameGraph::new(64, 36).ok()?;
    let ms_new = t.elapsed().as_secs_f64() * 1e3;
    if cancelar() {
        return None;
    }
    graph.set_capture_cloud_snapshot(pedido.nuvens);
    let t = std::time::Instant::now();
    graph.warm_capture_resources(&pedido.settings);
    let ms_res = t.elapsed().as_secs_f64() * 1e3;
    if cancelar() {
        return None;
    }
    let t = std::time::Instant::now();
    graph.aquecer_nuvens_da_captura(&pedido.cena, &pedido.camera, &pedido.settings, cancelar).ok()?;
    let ms_clouds = t.elapsed().as_secs_f64() * 1e3;
    if cancelar() {
        return None;
    }
    let t = std::time::Instant::now();
    inicializar_redutor_ruido(&pedido.settings, cancelar);
    let ms_oidn = t.elapsed().as_secs_f64() * 1e3;
    if cancelar() {
        return None;
    }
    let t = std::time::Instant::now();
    graph
        .aquecer_pipelines_da_captura(&pedido.cena, &pedido.camera, &pedido.settings, cancelar)
        .ok()?;
    let ms_pipe = t.elapsed().as_secs_f64() * 1e3;
    if profile {
        eprintln!(
            "WARMUP_PROFILE new={ms_new:.0}ms res={ms_res:.0}ms clouds={ms_clouds:.0}ms oidn={ms_oidn:.0}ms pipe={ms_pipe:.0}ms total={:.0}ms",
            t_all.elapsed().as_secs_f64() * 1e3
        );
    }
    if cancelar() {
        return None;
    }
    Some(graph)
}

/// Um trabalho opcional em segundo plano com resultado de profundidade 1.
///
/// A API é pequena de propósito: `iniciar` nunca bloqueia, `pendente` responde pelo estado e
/// `try_take` só retira o resultado quando ele já chegou (`try_recv`, sem espera).
#[derive(Debug)]
pub struct Aquecimento<T> {
    nome: &'static str,
    receptor: Option<Receiver<Option<T>>>,
}

impl<T> Aquecimento<T> {
    /// Cria o aquecimento desligado; `iniciar` arma o trabalho quando o chamador quiser.
    #[must_use]
    pub const fn novo(nome: &'static str) -> Self {
        Self { nome, receptor: None }
    }

    /// Há um trabalho em andamento (o resultado ainda pode chegar neste tique).
    #[must_use]
    pub const fn pendente(&self) -> bool {
        self.receptor.is_some()
    }
}

impl<T: Send + 'static> Aquecimento<T> {
    /// Sobe a thread que executa `gerar`. Devolve `true` quando ela subiu; `false` se já havia um
    /// trabalho em andamento ou se o sistema recusou a thread. **Não bloqueia**: `gerar` roda fora
    /// do laço da prévia.
    pub fn iniciar(&mut self, gerar: impl FnOnce() -> Option<T> + Send + 'static) -> bool {
        if self.receptor.is_some() {
            return false;
        }
        let (envio, receptor) = mpsc::channel();
        let nome = self.nome;
        let subiu = thread::Builder::new().name(format!("hestia-aquecimento-{nome}")).spawn(move || {
            // `None` (sem GPU/OOM/erro) é entregue como ausência de resultado.
            let _ = envio.send(gerar());
        });
        if subiu.is_err() {
            return false;
        }
        self.receptor = Some(receptor);
        true
    }

    /// Retira o resultado **se já estiver pronto**; nunca espera. Um gerador que falhou deixa o
    /// aquecimento livre (`pendente() == false`) e devolve `None`.
    pub fn try_take(&mut self) -> Option<T> {
        let receptor = self.receptor.as_ref()?;
        match receptor.try_recv() {
            Ok(Some(valor)) => {
                self.receptor = None;
                Some(valor)
            }
            Ok(None) | Err(TryRecvError::Disconnected) => {
                self.receptor = None;
                None
            }
            Err(TryRecvError::Empty) => None,
        }
    }

    /// Consome o resultado esperando no máximo `timeout` se já houver um trabalho em andamento,
    /// evitando compilar um segundo `FrameGraph` duplicado quando o pré-aquecimento quase terminou.
    pub fn take_or_wait(&mut self, timeout: Duration) -> Option<T> {
        let receptor = self.receptor.take()?;
        match receptor.recv_timeout(timeout) {
            Ok(Some(valor)) => Some(valor),
            Ok(None) | Err(RecvTimeoutError::Disconnected | RecvTimeoutError::Timeout) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    use render_core::settings::{CaptureQuality, QualityLevel, RenderSettings};

    use super::*;

    /// Espera o aquecimento ficar pronto com teto de tempo (teste nunca trava).
    fn esperar<T: Send + 'static>(aquecimento: &mut Aquecimento<T>, teto: Duration) -> Option<T> {
        let inicio = Instant::now();
        loop {
            if let Some(valor) = aquecimento.try_take() {
                return Some(valor);
            }
            if !aquecimento.pendente() || inicio.elapsed() > teto {
                return None;
            }
            thread::sleep(Duration::from_millis(1));
        }
    }

    #[test]
    fn iniciar_nao_bloqueia_e_entrega_o_resultado() {
        let (liberar, bloqueio) = mpsc::channel::<()>();
        let mut aquecimento = Aquecimento::novo("teste");
        let inicio = Instant::now();
        assert!(aquecimento.iniciar(move || {
            // Só termina quando o teste mandar: prova que `iniciar` não esperou o trabalho.
            let _ = bloqueio.recv_timeout(Duration::from_secs(2));
            Some(7_u32)
        }));
        assert!(inicio.elapsed() < Duration::from_millis(200), "iniciar esperou o gerador");
        assert!(aquecimento.pendente());
        assert_eq!(aquecimento.try_take(), None, "ainda não há resultado");
        liberar.send(()).expect("sinaliza o gerador");
        assert_eq!(esperar(&mut aquecimento, Duration::from_secs(2)), Some(7));
        assert!(!aquecimento.pendente());
    }

    #[test]
    fn gerador_sem_resultado_libera_o_aquecimento() {
        let mut aquecimento = Aquecimento::novo("falha");
        assert!(aquecimento.iniciar(|| None::<u32>));
        assert_eq!(esperar(&mut aquecimento, Duration::from_secs(2)), None);
        assert!(!aquecimento.pendente(), "falha não deixa o aquecimento preso");
    }

    #[test]
    fn nao_inicia_dois_trabalhos_ao_mesmo_tempo() {
        let (liberar, bloqueio) = mpsc::channel::<()>();
        let mut aquecimento = Aquecimento::novo("unico");
        assert!(aquecimento.iniciar(move || {
            let _ = bloqueio.recv_timeout(Duration::from_secs(2));
            Some(1_u8)
        }));
        assert!(!aquecimento.iniciar(|| Some(2_u8)), "já havia um trabalho");
        liberar.send(()).expect("sinaliza o gerador");
        assert_eq!(esperar(&mut aquecimento, Duration::from_secs(2)), Some(1));
    }

    #[test]
    fn take_or_wait_reaproveita_trabalho_em_andamento_sem_duplicar() {
        let (tx, rx) = mpsc::channel::<()>();
        let mut aquecimento = Aquecimento::novo("espera");
        assert!(aquecimento.iniciar(move || {
            let _ = rx.recv_timeout(Duration::from_secs(1));
            Some(99_u32)
        }));
        tx.send(()).expect("sinaliza");
        assert_eq!(aquecimento.take_or_wait(Duration::from_secs(2)), Some(99));
        assert!(!aquecimento.pendente());
        assert_eq!(aquecimento.take_or_wait(Duration::from_millis(10)), None);
    }

    fn chave(settings: &RenderSettings, cena: u64) -> ChaveAquecimento {
        ChaveAquecimento::nova(settings, cena)
    }

    #[test]
    fn maquina_dispara_somente_depois_de_1500_ms() {
        let chave = chave(&RenderSettings::default(), 1);
        let mut maquina = MaquinaAquecimento::nova();
        assert!(!maquina.observar(&chave, 0));
        assert_eq!(maquina.estado(), Some(EstadoAquecimento::Pendente));
        assert_eq!(maquina.iniciar_se_devido(1_499), None);
        assert_eq!(maquina.iniciar_se_devido(1_500), Some(chave.clone()));
        assert_eq!(maquina.fase(), &FaseAquecimento::EmAndamento { chave: chave.clone() });
        assert_eq!(maquina.iniciar_se_devido(2_000), None, "não dispara duas vezes");
        assert!(maquina.concluir(&chave, true));
        assert_eq!(maquina.estado(), Some(EstadoAquecimento::Pronto));
    }

    #[test]
    fn mudanca_de_configuracao_cancela_e_reagenda_com_atraso() {
        let base = RenderSettings::default();
        let k1 = chave(&base, 1);
        let mut segunda = base.clone();
        segunda.atmosphere.time_of_day = 16.0;
        let k2 = chave(&segunda, 1);
        let mut terceira = segunda.clone();
        terceira.quality.capture = CaptureQuality::Draft;
        let k3 = chave(&terceira, 1);

        let mut maquina = MaquinaAquecimento::nova();
        maquina.observar(&k1, 0);
        assert_eq!(maquina.iniciar_se_devido(1_500), Some(k1));
        assert!(maquina.observar(&k2, 2_000), "trabalho em andamento precisa ser cancelado");
        assert_eq!(maquina.iniciar_se_devido(3_499), None);
        assert!(!maquina.observar(&k3, 3_000), "aguardando não tem thread para cancelar");
        assert_eq!(maquina.iniciar_se_devido(4_499), None, "o prazo reinicia na última alteração");
        assert_eq!(maquina.iniciar_se_devido(4_500), Some(k3));
    }

    #[test]
    fn edicao_de_cena_nao_refaz_o_aquecimento_em_andamento_nem_o_pronto() {
        let base = RenderSettings::default();
        let k1 = chave(&base, 1);
        let k2 = chave(&base, 2);
        let mut aquecimento = AquecimentoCaptura::<u32>::novo();
        aquecimento.observar(&k1, 0);
        assert!(aquecimento.iniciar_se_devido(1_500, |_| Some(42)));
        assert!(!aquecimento.observar(&k2, 1_600), "editar a cena não cancela");
        let inicio = Instant::now();
        while !aquecimento.sondar(1_700) && inicio.elapsed() < Duration::from_secs(2) {
            thread::sleep(Duration::from_millis(1));
        }
        assert!(!aquecimento.observar(&chave(&base, 3), 1_800));
        assert_eq!(aquecimento.estado(), Some(EstadoAquecimento::Pronto));
        assert_eq!(aquecimento.take(), Some(42));
    }

    #[test]
    fn edicao_de_cena_nao_adia_aquecimento_aguardando() {
        let base = RenderSettings::default();
        let mut maquina = MaquinaAquecimento::nova();
        let k1 = chave(&base, 1);
        let k2 = chave(&base, 2);
        maquina.observar(&k1, 100);
        // Edições frequentes (< 1500 ms) não devem empurrar o prazo quando a config é a mesma.
        assert!(!maquina.observar(&k2, 1_000));
        assert_eq!(maquina.iniciar_se_devido(1_599), None);
        assert_eq!(maquina.iniciar_se_devido(1_600), Some(k1));
    }

    #[test]
    fn falha_e_segura_e_nao_repete_sozinha() {
        let base = RenderSettings::default();
        let k1 = chave(&base, 1);
        let mut maquina = MaquinaAquecimento::nova();
        maquina.observar(&k1, 0);
        assert_eq!(maquina.iniciar_se_devido(1_500), Some(k1.clone()));
        assert!(maquina.concluir(&k1, false));
        assert_eq!(maquina.estado(), Some(EstadoAquecimento::Falhou));
        assert!(!maquina.observar(&k1, 5_000));
        assert_eq!(maquina.iniciar_se_devido(10_000), None, "configuração igual não repete a falha");
        let mut outra = base.clone();
        outra.atmosphere.clouds.density = 0.8;
        let k2 = chave(&outra, 1);
        assert!(!maquina.observar(&k2, 10_000));
        assert_eq!(maquina.iniciar_se_devido(11_500), Some(k2));
    }

    #[test]
    fn take_uma_unica_vez_e_falha_entrega_none() {
        let chave_ok = chave(&RenderSettings::default(), 1);
        let mut aquecimento = AquecimentoCaptura::<u32>::novo();
        aquecimento.observar(&chave_ok, 0);
        assert!(aquecimento.iniciar_se_devido(1_500, |_| Some(42)));
        let inicio = Instant::now();
        while !aquecimento.sondar(1_600) && inicio.elapsed() < Duration::from_secs(2) {
            thread::sleep(Duration::from_millis(1));
        }
        assert_eq!(aquecimento.estado(), Some(EstadoAquecimento::Pronto));
        assert_eq!(aquecimento.take(), Some(42));
        assert_eq!(aquecimento.take(), None, "take consome uma única vez");
        assert_eq!(aquecimento.estado(), None);

        let mut falha = AquecimentoCaptura::<u32>::novo();
        let k = chave(&RenderSettings::default(), 2);
        falha.observar(&k, 0);
        assert!(falha.iniciar_se_devido(1_500, |_| None));
        let inicio = Instant::now();
        while !falha.sondar(1_600) && inicio.elapsed() < Duration::from_secs(2) {
            thread::sleep(Duration::from_millis(1));
        }
        assert_eq!(falha.estado(), Some(EstadoAquecimento::Falhou));
        assert_eq!(falha.take(), None, "falha nunca deixa grafo pronto");
        let eventos = falha.drenar_eventos();
        assert_eq!(eventos.last().map(|e| e.estado), Some(EstadoAquecimento::Falhou));
    }

    #[test]
    fn cancelar_descarta_resultado_antigo() {
        let (liberar, bloqueio) = mpsc::channel::<()>();
        let base = RenderSettings::default();
        let k1 = chave(&base, 1);
        let mut segunda = base;
        segunda.atmosphere.clouds.cirrus = 0.9;
        let k2 = chave(&segunda, 1);
        let mut aquecimento = AquecimentoCaptura::<u32>::novo();
        aquecimento.observar(&k1, 0);
        assert!(aquecimento.iniciar_se_devido(1_500, move |cancelar| {
            let _ = bloqueio.recv_timeout(Duration::from_secs(2));
            if cancelar.load(Ordering::Relaxed) {
                None
            } else {
                Some(7)
            }
        }));
        assert!(aquecimento.observar(&k2, 1_600), "cancelou o trabalho anterior");
        liberar.send(()).expect("libera o gerador antigo");
        thread::sleep(Duration::from_millis(20));
        assert!(!aquecimento.sondar(2_000));
        assert_eq!(aquecimento.take(), None);
        assert_eq!(aquecimento.fase(), &FaseAquecimento::Aguardando { chave: k2, prazo_ms: 3_100 });
    }

    #[test]
    fn decisao_de_invalidacao_por_configuracao() {
        let base = RenderSettings::default();
        assert!(!invalida_aquecimento(&base, &base));

        let mut hora = base.clone();
        hora.atmosphere.time_of_day = 18.0;
        assert!(invalida_aquecimento(&base, &hora), "hora invalida");

        let mut nuvens = base.clone();
        nuvens.atmosphere.clouds.density = 0.9;
        assert!(invalida_aquecimento(&base, &nuvens), "nuvens invalidam");

        let mut qualidade = base.clone();
        qualidade.quality.capture = CaptureQuality::Draft;
        assert!(invalida_aquecimento(&base, &qualidade), "preset de captura invalida");

        let mut sombras = base.clone();
        sombras.quality.shadows = QualityLevel::Medium;
        assert!(invalida_aquecimento(&base, &sombras), "qualidade de sombra invalida");

        let mut exposicao = base.clone();
        exposicao.atmosphere.exposure.ev = 1.5;
        assert!(!invalida_aquecimento(&base, &exposicao), "exposição é uniforme");

        let mut brilho = base.clone();
        brilho.atmosphere.grade.bloom = 0.7;
        assert!(!invalida_aquecimento(&base, &brilho), "grade é uniforme");
    }
}
