//! Refino em repouso da prévia ao vivo (ficha G-repouso, estilo Enscape).
//!
//! Módulo **puro**: sem GPU, threads ou relógio do sistema (`now_ms` vem do chamador). Quando câmera,
//! cena e settings permanecem inalterados além dos limiares da escada, a prévia sobe em qualidade
//! por etapas (`0,25 s` → `0,75 s` → `1,5 s` → `3 s`) com jitter sub-pixel e acumulação progressiva
//! até se aproximar de [`QualityPlan::for_capture`]; qualquer mudança zera o estado no mesmo quadro.

use render_core::settings::{IdleRefinementLevel, Quality};
use render_core::Tier;
use render_post::params::TAA_PROGRESSIVE_BB_SIGMA;

use crate::orcamento_quadro::Economia;

/// Atraso após a última interação para sair da escala adaptativa e iniciar a acumulação (ms).
// fonte: ficha G-repouso — repouso mínimo de 0,25 s (mesmo limiar da histerese W33a).
pub const REFINO_ATRASO_INICIAL_MS: u64 = 250;
/// Tempo parado para subir ao estágio 2: SSR/volumétrico cheios + mais taps de PCSS (ms).
// fonte: ficha G-repouso — degrau intermediário em 0,75 s.
pub const REFINO_ESTAGIO_2_MS: u64 = 750;
/// Tempo parado para subir ao estágio 3: plano `High` (CSM 2048², sombras RT, AO/DDGI altos).
// fonte: ficha G-repouso — degrau alto em 1,5 s.
pub const REFINO_ESTAGIO_3_MS: u64 = 1_500;
/// Tempo parado para subir ao estágio 4: aproximação do `QualityPlan::for_capture` (ms).
/// Começa em `2,25 s` para que, ao atingir a marca de `3,0 s`, já existam dezenas de amostras
/// limpas acumuladas no estágio final (convergência monotônica `0,25 s → 1 s → 3 s → 5 s`).
// fonte: ficha G-repouso-2 — entrada antecipada no degrau de captura após Stage 3 aquecer nuvens/DDGI.
pub const REFINO_ESTAGIO_4_MS: u64 = 2_250;
/// Tempo parado para subir ao estágio 5: traceador de caminhos progressivo GPU (ms).
// fonte: ficha G-pathtrace — inicia quando `maxLevel = pathtrace` após Stage 4 estabilizarBVH/cena.
pub const REFINO_ESTAGIO_5_PATHTRACE_MS: u64 = 3_250;

/// Limite de quadros acumulados por estágio intermediário para convergir sem gastar GPU à toa.
// fonte: ficha G-repouso — janelas progressivas de convergência por estágio.
pub const REFINO_MAX_QUADROS_ESTAGIO_1: u32 = 16;
// fonte: ficha G-repouso — janela do estágio 2.
pub const REFINO_MAX_QUADROS_ESTAGIO_2: u32 = 24;
// fonte: ficha G-repouso — janela do estágio 3.
pub const REFINO_MAX_QUADROS_ESTAGIO_3: u32 = 32;
/// Teto padrão de quadros acumulados no estágio final antes de encerrar o `settling`.
// fonte: ficha G-repouso — teto de acumulação estacionária (64 amostras Halton).
pub const REFINO_MAX_QUADROS_PADRAO: u32 = 64;
/// Teto de quadros acumulados no estágio de path tracing progressivo (`128 spp` em repouso).
// fonte: ficha G-pathtrace — convergência progressiva `1 spp/frame` em repouso até 128 amostras.
pub const REFINO_MAX_QUADROS_PATHTRACE: u32 = 128;

/// Taps mínimos do PCSS no estágio 2 (acima dos 8 taps padrão de prévia, rumo aos 16/24 da captura).
// fonte: ficha G-repouso — suavização intermediária de penumbra antes do degrau de captura.
pub const REFINO_PCSS_ESTAGIO_2_BLOCKER_TAPS: u32 = 12;
// fonte: ficha G-repouso — taps de filtro do PCSS no estágio 2.
pub const REFINO_PCSS_ESTAGIO_2_FILTER_TAPS: u32 = 16;

/// Estágios da escada de refino em repouso.
#[repr(u8)]
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum EstagioRepouso {
    /// Em interação ou antes de vencer o atraso inicial: prévia normal com orçamento de 60 fps.
    #[default]
    Movendo = 0,
    /// `≥ 0,25 s`: resolução cheia fixa e acumulação sub-pixel com auto-exposição congelada.
    ResolucaoCheia = 1,
    /// `≥ 0,75 s`: SSR e volumétrico cheios + mais taps de PCSS + DDGI/AO elevados.
    RefinoMedio = 2,
    /// `≥ 1,5 s`: plano `Tier::High` (CSM 2048², sombra RT, AO/DDGI altos) + PCSS de captura.
    RefinoAlto = 3,
    /// `≥ 2,25 s`: plano `QualityPlan::for_capture` + SSR/volumétrico/DDGI/AO de captura.
    RefinoCaptura = 4,
    /// `≥ 3,25 s`: traceador de caminhos progressivo multi-bounce em compute GPU (`maxLevel = pathtrace`).
    PathTracing = 5,
}

impl EstagioRepouso {
    /// Índice numérico do estágio (`0..=4`).
    #[must_use]
    pub const fn nivel(self) -> u8 {
        self as u8
    }

    /// Verdadeiro quando o estágio está refinando acima da prévia interativa.
    #[must_use]
    pub const fn em_repouso(self) -> bool {
        !matches!(self, Self::Movendo)
    }
}

/// Configuração da escada de refino (limiares e teto escolhido no painel).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RefinoConfig {
    pub ativo: bool,
    pub nivel_maximo: IdleRefinementLevel,
    pub atraso_inicial_ms: u64,
    pub estagio_2_ms: u64,
    pub estagio_3_ms: u64,
    pub estagio_4_ms: u64,
    pub estagio_5_ms: u64,
    pub max_quadros: u32,
}

impl Default for RefinoConfig {
    fn default() -> Self {
        Self {
            ativo: true,
            nivel_maximo: IdleRefinementLevel::Capture,
            atraso_inicial_ms: REFINO_ATRASO_INICIAL_MS,
            estagio_2_ms: REFINO_ESTAGIO_2_MS,
            estagio_3_ms: REFINO_ESTAGIO_3_MS,
            estagio_4_ms: REFINO_ESTAGIO_4_MS,
            estagio_5_ms: REFINO_ESTAGIO_5_PATHTRACE_MS,
            max_quadros: REFINO_MAX_QUADROS_PADRAO,
        }
    }
}

impl RefinoConfig {
    /// Deriva a configuração a partir de `RenderSettings::quality`.
    #[must_use]
    pub fn from_quality(quality: &Quality) -> Self {
        Self {
            ativo: quality.idle_refinement_enabled(),
            nivel_maximo: quality.idle_refinement_max_level(),
            ..Self::default()
        }
    }

    /// Limiar de tempo mínimo (ms) para o próximo estágio após `estagio`, se ainda não estiver no teto.
    #[must_use]
    pub fn proximo_limiar_ms(&self, estagio: EstagioRepouso) -> Option<u64> {
        let teto = max_estagio_para(self.nivel_maximo);
        if estagio >= teto || !self.ativo {
            return None;
        }
        match estagio {
            EstagioRepouso::Movendo => Some(self.atraso_inicial_ms),
            EstagioRepouso::ResolucaoCheia => Some(self.estagio_2_ms),
            EstagioRepouso::RefinoMedio => Some(self.estagio_3_ms),
            EstagioRepouso::RefinoAlto => Some(self.estagio_4_ms),
            EstagioRepouso::RefinoCaptura => Some(self.estagio_5_ms),
            EstagioRepouso::PathTracing => None,
        }
    }
}

/// Estágio máximo permitido pelo patamar escolhido na UI (`Prévia | Alto | Captura | Traçado`).
#[must_use]
pub const fn max_estagio_para(nivel: IdleRefinementLevel) -> EstagioRepouso {
    match nivel {
        IdleRefinementLevel::Preview => EstagioRepouso::ResolucaoCheia,
        IdleRefinementLevel::High => EstagioRepouso::RefinoAlto,
        IdleRefinementLevel::Capture => EstagioRepouso::RefinoCaptura,
        IdleRefinementLevel::Pathtrace => EstagioRepouso::PathTracing,
    }
}

/// Determina o estágio alvo dado o tempo contínuo em repouso (`parado_ms`) e a configuração.
#[must_use]
pub fn estagio_para_tempo(parado_ms: u64, config: &RefinoConfig) -> EstagioRepouso {
    if !config.ativo {
        return EstagioRepouso::Movendo;
    }
    let bruto = if parado_ms >= config.estagio_5_ms {
        EstagioRepouso::PathTracing
    } else if parado_ms >= config.estagio_4_ms {
        EstagioRepouso::RefinoCaptura
    } else if parado_ms >= config.estagio_3_ms {
        EstagioRepouso::RefinoAlto
    } else if parado_ms >= config.estagio_2_ms {
        EstagioRepouso::RefinoMedio
    } else if parado_ms >= config.atraso_inicial_ms {
        EstagioRepouso::ResolucaoCheia
    } else {
        EstagioRepouso::Movendo
    };
    let teto = max_estagio_para(config.nivel_maximo);
    if bruto > teto {
        teto
    } else {
        bruto
    }
}

/// Teto de quadros acumulados dentro de um estágio específico.
#[must_use]
pub fn limite_quadros_estagio(estagio: EstagioRepouso, max_quadros: u32) -> u32 {
    let teto = max_quadros.max(1);
    match estagio {
        EstagioRepouso::Movendo => 0,
        EstagioRepouso::ResolucaoCheia => teto.min(REFINO_MAX_QUADROS_ESTAGIO_1),
        EstagioRepouso::RefinoMedio => teto.min(REFINO_MAX_QUADROS_ESTAGIO_2),
        EstagioRepouso::RefinoAlto => teto.min(REFINO_MAX_QUADROS_ESTAGIO_3),
        EstagioRepouso::RefinoCaptura => teto,
        EstagioRepouso::PathTracing => teto.max(REFINO_MAX_QUADROS_PATHTRACE),
    }
}

/// Peso do quadro atual (`alpha`) na média progressiva em repouso.
///
/// No quadro `0` de um estágio (acompanhado de `limpar_acumulacao = true`), vale `1.0`; a seguir
/// usa a média aritmética exata `1/(k + 1)` até o piso `1/limite_estagio`, evitando mistura de
/// histórico de estágios inferiores e mantendo paridade exata com a acumulação still.
#[must_use]
pub fn peso_acumulacao(quadro_no_estagio: u32, limite_estagio: u32) -> f32 {
    let denom = quadro_no_estagio.saturating_add(1).min(limite_estagio.max(1)) as f32;
    (1.0 / denom).clamp(0.0, 1.0)
}

/// Parâmetros aplicados ao [`crate::frame_graph::FrameGraph`] no quadro atual.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlanoRepouso {
    pub estagio: EstagioRepouso,
    pub forca_resolucao_cheia: bool,
    pub economia_override: Option<Economia>,
    pub acumulando: bool,
    pub limpar_acumulacao: bool,
    pub taa_alpha_still: f32,
    pub taa_bb_sigma: f32,
    pub congelar_exposicao: bool,
    pub tier_override: Option<Tier>,
    pub use_capture_plan: bool,
    pub pcss_blocker_min: u32,
    pub pcss_filter_min: u32,
    pub ssr_full_res: bool,
    pub volumetric_downscale: Option<u32>,
    pub ddgi_boost_tier: Option<Tier>,
    pub ao_boost_tier: Option<Tier>,
    pub use_path_tracer: bool,
    pub amostra_indice: u32,
    pub concluido: bool,
    pub continuar_acumulando: bool,
}

impl PlanoRepouso {
    /// Plano neutro (movendo ou desligado): zero alteração sobre a prévia padrão W60.
    #[must_use]
    pub const fn inativo() -> Self {
        Self {
            estagio: EstagioRepouso::Movendo,
            forca_resolucao_cheia: false,
            economia_override: None,
            acumulando: false,
            limpar_acumulacao: false,
            taa_alpha_still: render_post::params::TAA_ALPHA_STILL,
            taa_bb_sigma: render_post::params::TAA_BB_SIGMA,
            congelar_exposicao: false,
            tier_override: None,
            use_capture_plan: false,
            pcss_blocker_min: 0,
            pcss_filter_min: 0,
            ssr_full_res: false,
            volumetric_downscale: None,
            ddgi_boost_tier: None,
            ao_boost_tier: None,
            use_path_tracer: false,
            amostra_indice: 0,
            concluido: true,
            continuar_acumulando: false,
        }
    }

    /// Monta o plano para o estágio e os contadores atuais.
    #[must_use]
    pub fn para_estado(estagio: EstagioRepouso, quadros_no_estagio: u32, _amostras_totais: u32, config: &RefinoConfig) -> Self {
        if estagio == EstagioRepouso::Movendo || !config.ativo {
            return Self::inativo();
        }
        let limite = limite_quadros_estagio(estagio, config.max_quadros);
        let teto = max_estagio_para(config.nivel_maximo);
        let concluido = estagio >= teto && quadros_no_estagio >= limite;
        let alpha = peso_acumulacao(quadros_no_estagio, limite);
        let vol_capture = render_raster::volumetric::VOLUMETRIC_DOWNSCALE;
        let use_path_tracer = matches!(estagio, EstagioRepouso::PathTracing);
        let (tier_override, use_capture_plan, pcss_blocker_min, pcss_filter_min, ssr_full_res, volumetric_downscale, ddgi_boost_tier, ao_boost_tier) =
            match estagio {
                EstagioRepouso::Movendo => unreachable!(),
                EstagioRepouso::ResolucaoCheia => (None, false, 0, 0, false, Some(vol_capture), None, None),
                EstagioRepouso::RefinoMedio => (
                    None,
                    false,
                    REFINO_PCSS_ESTAGIO_2_BLOCKER_TAPS,
                    REFINO_PCSS_ESTAGIO_2_FILTER_TAPS,
                    true,
                    Some(vol_capture),
                    Some(Tier::High),
                    Some(Tier::High),
                ),
                EstagioRepouso::RefinoAlto => (
                    Some(Tier::High),
                    false,
                    render_raster::params::SHADOW_PCSS_CAPTURE_BLOCKER_TAPS,
                    render_raster::params::SHADOW_PCSS_CAPTURE_FILTER_TAPS,
                    true,
                    Some(vol_capture),
                    Some(Tier::High),
                    Some(Tier::High),
                ),
                EstagioRepouso::RefinoCaptura | EstagioRepouso::PathTracing => (
                    Some(Tier::Capture),
                    true,
                    render_raster::params::SHADOW_PCSS_CAPTURE_BLOCKER_TAPS,
                    render_raster::params::SHADOW_PCSS_CAPTURE_FILTER_TAPS,
                    true,
                    Some(vol_capture),
                    None,
                    None,
                ),
            };
        Self {
            estagio,
            forca_resolucao_cheia: true,
            economia_override: Some(Economia::CHEIO),
            acumulando: true,
            limpar_acumulacao: quadros_no_estagio == 0,
            taa_alpha_still: alpha,
            taa_bb_sigma: TAA_PROGRESSIVE_BB_SIGMA,
            congelar_exposicao: true,
            tier_override,
            use_capture_plan,
            pcss_blocker_min,
            pcss_filter_min,
            ssr_full_res,
            volumetric_downscale,
            ddgi_boost_tier,
            ao_boost_tier,
            use_path_tracer,
            amostra_indice: quadros_no_estagio,
            concluido,
            // Enquanto não atingiu o estágio máximo, espera também o tique do próximo limiar.
            continuar_acumulando: !concluido && quadros_no_estagio < limite,
        }
    }

    /// Verdadeiro quando o quadro roda em qualquer estágio de refino acima da prévia interativa.
    #[must_use]
    pub const fn em_repouso(&self) -> bool {
        self.estagio.em_repouso()
    }
}

/// Taps de filtro espiral do PCSS em movimento com upscale (1 degrau acima dos 8 taps padrão).
// spec: ficha G-upscale (2026-11-28) — penumbra mais suave mantendo >= 60 fps a 720p.
pub const UPSCALE_PCSS_BLOCKER_TAPS: u32 = 8;
// spec: ficha G-upscale (2026-11-28) — 12 taps de filtro PCSS suavizam a penumbra sem estourar o orçamento.
pub const UPSCALE_PCSS_FILTER_TAPS: u32 = 12;
/// Direções extras de GTAO em movimento com upscale (10 vs 8 padrão, em meia resolução).
// spec: ficha G-upscale (2026-11-28) — oclusão de contato mais limpa sem custo de full-res.
pub const UPSCALE_AO_DIRECTIONS: u32 = 10;

/// Eleva o plano de sombreamento/AO em 1 degrau quando o upscale temporal em movimento está
/// ativo (`render < display`), reinvestindo parte da economia dos pixels em sombras PCSS mais
/// suaves e oclusão de maior qualidade sem comprometer os 60 fps (`720p`) / 45 fps (`1080p`).
#[must_use]
pub fn plan_para_upscale_em_movimento(mut plan: render_core::QualityPlan, upscaling_moving: bool) -> render_core::QualityPlan {
    if !upscaling_moving {
        return plan;
    }
    if plan.shadow.cascades > 0 {
        plan.shadow.pcss_blocker_taps = plan.shadow.pcss_blocker_taps.max(UPSCALE_PCSS_BLOCKER_TAPS);
        plan.shadow.pcss_filter_taps = plan.shadow.pcss_filter_taps.max(UPSCALE_PCSS_FILTER_TAPS);
    }
    if plan.tier == Tier::Medium {
        plan.ao.directions = plan.ao.directions.max(UPSCALE_AO_DIRECTIONS);
    }
    plan
}

/// Resultado de [`RefinoRepouso::observar`] para o loop da prévia.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AcaoRepouso {
    pub estagio: EstagioRepouso,
    pub estagio_anterior: EstagioRepouso,
    pub estagio_mudou: bool,
    pub saiu_do_repouso: bool,
    pub plano: PlanoRepouso,
}

/// Máquina de estados pura do refino em repouso (sem relógio do sistema).
#[derive(Debug, Clone, Default)]
pub struct RefinoRepouso {
    ultimo_movimento_ms: Option<u64>,
    estagio_atual: EstagioRepouso,
    quadros_no_estagio: u32,
    amostras_totais: u32,
}

impl RefinoRepouso {
    /// Cria a máquina de estados no estágio inicial (`Movendo`).
    #[must_use]
    pub const fn novo() -> Self {
        Self {
            ultimo_movimento_ms: None,
            estagio_atual: EstagioRepouso::Movendo,
            quadros_no_estagio: 0,
            amostras_totais: 0,
        }
    }

    /// Estágio atual sem avançar o relógio.
    #[must_use]
    pub const fn estagio(&self) -> EstagioRepouso {
        self.estagio_atual
    }

    /// Zera todo o histórico de repouso (ex.: após voltar da captura still).
    pub fn reiniciar(&mut self) {
        self.ultimo_movimento_ms = None;
        self.estagio_atual = EstagioRepouso::Movendo;
        self.quadros_no_estagio = 0;
        self.amostras_totais = 0;
    }

    /// Atualiza o estado para o instante `now_ms`. Qualquer mudança (`houve_mudanca = true`)
    /// derruba o refino para `Movendo` no mesmo quadro.
    pub fn observar(&mut self, now_ms: u64, houve_mudanca: bool, config: &RefinoConfig) -> AcaoRepouso {
        let anterior = self.estagio_atual;
        if !config.ativo {
            self.estagio_atual = EstagioRepouso::Movendo;
            self.quadros_no_estagio = 0;
            self.amostras_totais = 0;
            if houve_mudanca || self.ultimo_movimento_ms.is_none() {
                self.ultimo_movimento_ms = Some(now_ms);
            }
            return AcaoRepouso {
                estagio: EstagioRepouso::Movendo,
                estagio_anterior: anterior,
                estagio_mudou: anterior != EstagioRepouso::Movendo,
                saiu_do_repouso: anterior.em_repouso(),
                plano: PlanoRepouso::inativo(),
            };
        }

        if houve_mudanca || self.ultimo_movimento_ms.is_none() {
            self.ultimo_movimento_ms = Some(now_ms);
            self.estagio_atual = EstagioRepouso::Movendo;
            self.quadros_no_estagio = 0;
            self.amostras_totais = 0;
            return AcaoRepouso {
                estagio: EstagioRepouso::Movendo,
                estagio_anterior: anterior,
                estagio_mudou: anterior != EstagioRepouso::Movendo,
                saiu_do_repouso: anterior.em_repouso(),
                plano: PlanoRepouso::inativo(),
            };
        }

        let parado_ms = now_ms.saturating_sub(self.ultimo_movimento_ms.unwrap_or(now_ms));
        let alvo = estagio_para_tempo(parado_ms, config);
        let mudou = alvo != anterior;
        if mudou {
            self.estagio_atual = alvo;
            self.quadros_no_estagio = 0;
        }
        let plano = PlanoRepouso::para_estado(self.estagio_atual, self.quadros_no_estagio, self.amostras_totais, config);
        AcaoRepouso {
            estagio: self.estagio_atual,
            estagio_anterior: anterior,
            estagio_mudou: mudou,
            saiu_do_repouso: false,
            plano,
        }
    }

    /// Registra um quadro efetivamente submetido no estágio corrente para avançar o divisor `1/N`.
    pub fn registrar_quadro_submetido(&mut self) {
        if self.estagio_atual.em_repouso() {
            self.quadros_no_estagio = self.quadros_no_estagio.saturating_add(1);
            self.amostras_totais = self.amostras_totais.saturating_add(1);
        }
    }

    /// Deve forçar o despertar do gate quando o próximo limiar de tempo vencer mesmo após o
    /// estágio atual já ter atingido o próprio sub-limite de quadros?
    #[must_use]
    pub fn aguardando_proximo_limiar(&self, now_ms: u64, config: &RefinoConfig) -> bool {
        let Some(limiar) = config.proximo_limiar_ms(self.estagio_atual) else {
            return false;
        };
        let Some(inicio) = self.ultimo_movimento_ms else {
            return false;
        };
        now_ms.saturating_sub(inicio) >= limiar
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transicoes_temporizadas_da_escada_com_max_capture() {
        let cfg = RefinoConfig::default();
        let mut r = RefinoRepouso::novo();

        // t=0: abertura conta como referência; antes de 250 ms segue em prévia normal.
        assert_eq!(r.observar(0, false, &cfg).estagio, EstagioRepouso::Movendo);
        assert_eq!(r.observar(249, false, &cfg).estagio, EstagioRepouso::Movendo);

        // 0,25 s -> estágio 1 (resolução cheia + acumulação progressiva + exposição congelada).
        let a1 = r.observar(250, false, &cfg);
        assert_eq!(a1.estagio, EstagioRepouso::ResolucaoCheia);
        assert!(a1.estagio_mudou);
        assert!(a1.plano.forca_resolucao_cheia);
        assert!(a1.plano.congelar_exposicao);
        assert!(a1.plano.acumulando);
        assert!(!a1.plano.ssr_full_res);

        // 0,75 s -> estágio 2 (SSR cheio + volumétrico de captura + mais PCSS).
        let a2 = r.observar(750, false, &cfg);
        assert_eq!(a2.estagio, EstagioRepouso::RefinoMedio);
        assert!(a2.estagio_mudou);
        assert!(a2.plano.ssr_full_res);
        assert!(a2.plano.limpar_acumulacao);
        assert_eq!(a2.plano.volumetric_downscale, Some(render_raster::volumetric::VOLUMETRIC_DOWNSCALE));
        assert_eq!(a2.plano.pcss_blocker_min, REFINO_PCSS_ESTAGIO_2_BLOCKER_TAPS);

        // 1,5 s -> estágio 3 (High).
        let a3 = r.observar(1_500, false, &cfg);
        assert_eq!(a3.estagio, EstagioRepouso::RefinoAlto);
        assert_eq!(a3.plano.tier_override, Some(Tier::High));
        assert!(!a3.plano.use_capture_plan);

        // 3,0 s -> estágio 4 (Capture).
        let a4 = r.observar(3_000, false, &cfg);
        assert_eq!(a4.estagio, EstagioRepouso::RefinoCaptura);
        assert_eq!(a4.plano.tier_override, Some(Tier::Capture));
        assert!(a4.plano.use_capture_plan);
        assert!(a4.plano.limpar_acumulacao);
        assert!(a4.plano.ddgi_boost_tier.is_none());
        assert!(a4.plano.ao_boost_tier.is_none());
    }

    #[test]
    fn teto_de_nivel_limita_a_escada_e_encerra_apos_max_quadros() {
        let preview_cfg = RefinoConfig {
            nivel_maximo: IdleRefinementLevel::Preview,
            ..RefinoConfig::default()
        };
        let high_cfg = RefinoConfig {
            nivel_maximo: IdleRefinementLevel::High,
            ..RefinoConfig::default()
        };
        assert_eq!(estagio_para_tempo(10_000, &preview_cfg), EstagioRepouso::ResolucaoCheia);
        assert_eq!(estagio_para_tempo(10_000, &high_cfg), EstagioRepouso::RefinoAlto);

        let mut r = RefinoRepouso::novo();
        assert_eq!(r.observar(0, false, &preview_cfg).estagio, EstagioRepouso::Movendo);
        for step in 0..REFINO_MAX_QUADROS_ESTAGIO_1 {
            let acao = r.observar(300 + u64::from(step) * 16, false, &preview_cfg);
            assert!(!acao.plano.concluido);
            assert!(acao.plano.continuar_acumulando);
            r.registrar_quadro_submetido();
        }
        let fim = r.observar(1_000, false, &preview_cfg);
        assert!(fim.plano.concluido);
        assert!(!fim.plano.continuar_acumulando);
    }

    #[test]
    fn movimento_zera_repouso_e_pesos_convergem_suavemente() {
        let cfg = RefinoConfig::default();
        let mut r = RefinoRepouso::novo();
        r.observar(0, false, &cfg);
        let a = r.observar(3_200, false, &cfg);
        assert_eq!(a.estagio, EstagioRepouso::RefinoCaptura);
        assert!(a.plano.limpar_acumulacao);
        assert!((a.plano.taa_alpha_still - 1.0).abs() < 1e-6);

        r.registrar_quadro_submetido();
        let b = r.observar(3_216, false, &cfg);
        assert!(!b.plano.limpar_acumulacao);
        assert!((b.plano.taa_alpha_still - 0.5).abs() < 1e-6);

        r.registrar_quadro_submetido();
        let c = r.observar(3_232, false, &cfg);
        assert!((c.plano.taa_alpha_still - (1.0 / 3.0)).abs() < 1e-6);

        // Piso 1/64 no final da convergência.
        assert!((peso_acumulacao(100, 64) - (1.0 / 64.0)).abs() < 1e-6);

        // Qualquer mudança zera no mesmo quadro, descongelando exposição e voltando ao orçamento.
        let reset = r.observar(3_232, true, &cfg);
        assert_eq!(reset.estagio, EstagioRepouso::Movendo);
        assert!(reset.saiu_do_repouso);
        assert!(!reset.plano.forca_resolucao_cheia);
        assert!(!reset.plano.congelar_exposicao);
        assert!(!reset.plano.acumulando);
    }

    #[test]
    fn desligado_nunca_sai_do_estagio_movendo() {
        let cfg = RefinoConfig {
            ativo: false,
            ..RefinoConfig::default()
        };
        let mut r = RefinoRepouso::novo();
        assert_eq!(r.observar(0, false, &cfg).estagio, EstagioRepouso::Movendo);
        let parado = r.observar(10_000, false, &cfg);
        assert_eq!(parado.estagio, EstagioRepouso::Movendo);
        assert!(!parado.plano.forca_resolucao_cheia);
    }

    #[test]
    fn upscale_em_movimento_promove_pcss_e_ao_em_um_degrau() {
        let base = render_core::QualityPlan::for_tier(Tier::Medium);
        let unchanged = plan_para_upscale_em_movimento(base, false);
        assert_eq!(unchanged.shadow.pcss_blocker_taps, base.shadow.pcss_blocker_taps);
        assert_eq!(unchanged.ao.directions, base.ao.directions);

        let boosted = plan_para_upscale_em_movimento(base, true);
        assert!(boosted.shadow.pcss_blocker_taps >= UPSCALE_PCSS_BLOCKER_TAPS);
        assert!(boosted.shadow.pcss_filter_taps >= UPSCALE_PCSS_FILTER_TAPS);
        assert!(boosted.ao.directions >= UPSCALE_AO_DIRECTIONS);
    }

    #[test]
    fn pathtrace_entra_no_estagio_5_e_zera_no_mesmo_quadro_ao_mover() {
        let cfg = RefinoConfig {
            nivel_maximo: IdleRefinementLevel::Pathtrace,
            ..RefinoConfig::default()
        };
        let mut r = RefinoRepouso::novo();
        assert_eq!(r.observar(0, false, &cfg).estagio, EstagioRepouso::Movendo);
        let a4 = r.observar(REFINO_ESTAGIO_4_MS, false, &cfg);
        assert_eq!(a4.estagio, EstagioRepouso::RefinoCaptura);
        assert!(!a4.plano.use_path_tracer);

        let a5 = r.observar(REFINO_ESTAGIO_5_PATHTRACE_MS, false, &cfg);
        assert_eq!(a5.estagio, EstagioRepouso::PathTracing);
        assert!(a5.plano.use_path_tracer);
        assert!(a5.plano.limpar_acumulacao);
        assert!(a5.plano.forca_resolucao_cheia);
        assert!(a5.plano.congelar_exposicao);

        // Movimento zera para Movendo imediatamente sem passar pelos estágios anteriores.
        let reset = r.observar(REFINO_ESTAGIO_5_PATHTRACE_MS + 16, true, &cfg);
        assert_eq!(reset.estagio, EstagioRepouso::Movendo);
        assert!(reset.saiu_do_repouso);
        assert!(!reset.plano.use_path_tracer);
    }
}
