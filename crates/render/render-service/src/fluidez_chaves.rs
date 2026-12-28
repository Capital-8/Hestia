//! Chaves de ambiente para ligar ou desligar cada etapa de fluidez da prévia em A/B.
//!
//! Todas as chaves são lidas uma única vez na abertura do [`crate::preview_render::PreviewRenderer`].
//! Nenhuma opção nova é exposta na interface do usuário.

/// Liga/desliga a política de fila limitada (*mais novo vence*) na prévia.
pub const ENV_SEM_FILA: &str = "HESTIA_FLUIDEZ_SEM_FILA";
/// Define quantos quadros podem ficar em voo simultaneamente (`1`, `2` ou `auto`).
pub const ENV_EM_VOO: &str = "HESTIA_FLUIDEZ_EM_VOO";
/// Liga/desliga o controle unificado de qualidade em movimento com meta de 30 quadros por segundo.
pub const ENV_ORCAMENTO: &str = "HESTIA_FLUIDEZ_ORCAMENTO";
/// Liga/desliga o retorno suave ao refino completo sem realocar recursos.
pub const ENV_REFINO_SUAVE: &str = "HESTIA_FLUIDEZ_REFINO_SUAVE";

/// Política de sobreposição de quadros em voo na fila limitada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModoEmVoo {
    /// Estritamente 1 quadro em voo por vez (menor latência em placas lentas).
    Um,
    /// Até 2 quadros em voo simultâneos (mantém draw/readback/encode sobrepostos em placas rápidas).
    Dois,
    /// Começa em 1; sobe para 2 quando a média recente fica abaixo de 18 ms e volta a 1 em >= 22 ms.
    Auto,
}

/// Conjunto de chaves efetivas de fluidez da sessão de prévia.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChavesFluidez {
    pub sem_fila: bool,
    pub modo_em_voo: ModoEmVoo,
    pub orcamento_movimento: bool,
    pub refino_suave: bool,
}

impl Default for ChavesFluidez {
    fn default() -> Self {
        Self {
            sem_fila: true,
            // fonte: A/B de 27/12 na casa-vitrine (placa a ~40 ms por quadro): com 1 em voo a placa ficava parada
            // enquanto o quadro era copiado e enviado, e os quadros por segundo caíam ~30 % (`Auto` só sobe a 2 abaixo de 18 ms).
            modo_em_voo: ModoEmVoo::Dois,
            orcamento_movimento: true,
            refino_suave: true,
        }
    }
}

impl ChavesFluidez {
    /// Lê as chaves do ambiente do processo; valores ausentes ou inválidos mantêm o padrão.
    #[must_use]
    pub fn from_env() -> Self {
        let padrao = Self::default();
        Self {
            sem_fila: parse_flag(std::env::var(ENV_SEM_FILA).ok().as_deref(), padrao.sem_fila),
            modo_em_voo: parse_modo_em_voo(std::env::var(ENV_EM_VOO).ok().as_deref(), padrao.modo_em_voo),
            orcamento_movimento: parse_flag(std::env::var(ENV_ORCAMENTO).ok().as_deref(), padrao.orcamento_movimento),
            refino_suave: parse_flag(std::env::var(ENV_REFINO_SUAVE).ok().as_deref(), padrao.refino_suave),
        }
    }

    /// Todas as otimizações desligadas (usado para comparação A/B e validação de paridade).
    #[must_use]
    pub const fn todas_desligadas() -> Self {
        Self {
            sem_fila: false,
            modo_em_voo: ModoEmVoo::Um,
            orcamento_movimento: false,
            refino_suave: false,
        }
    }
}

/// Interpreta uma flag booleana de ambiente de forma pura e determinística.
#[must_use]
pub fn parse_flag(valor: Option<&str>, padrao: bool) -> bool {
    match valor.map(|v| v.trim().to_ascii_lowercase()).as_deref() {
        Some("0" | "false" | "off" | "nao" | "não") => false,
        Some("1" | "true" | "on" | "sim") => true,
        _ => padrao,
    }
}

/// Interpreta a política de quadros em voo (`1`, `2` ou `auto`).
#[must_use]
pub fn parse_modo_em_voo(valor: Option<&str>, padrao: ModoEmVoo) -> ModoEmVoo {
    match valor.map(|v| v.trim().to_ascii_lowercase()).as_deref() {
        Some("1" | "um") => ModoEmVoo::Um,
        Some("2" | "dois") => ModoEmVoo::Dois,
        Some("auto" | "automatico" | "automático") => ModoEmVoo::Auto,
        _ => padrao,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_flag_reconhece_ligado_desligado_e_padrao() {
        assert!(!parse_flag(Some("0"), true));
        assert!(!parse_flag(Some(" false "), true));
        assert!(!parse_flag(Some("OFF"), true));
        assert!(!parse_flag(Some("nao"), true));
        assert!(!parse_flag(Some("não"), true));

        assert!(parse_flag(Some("1"), false));
        assert!(parse_flag(Some(" TRUE "), false));
        assert!(parse_flag(Some("on"), false));
        assert!(parse_flag(Some("sim"), false));

        assert!(parse_flag(None, true));
        assert!(!parse_flag(None, false));
        assert!(parse_flag(Some(""), true));
        assert!(!parse_flag(Some("talvez"), false));
    }

    #[test]
    fn parse_modo_em_voo_reconhece_um_dois_auto_e_padrao() {
        assert_eq!(parse_modo_em_voo(Some("1"), ModoEmVoo::Auto), ModoEmVoo::Um);
        assert_eq!(parse_modo_em_voo(Some(" um "), ModoEmVoo::Auto), ModoEmVoo::Um);
        assert_eq!(parse_modo_em_voo(Some("2"), ModoEmVoo::Um), ModoEmVoo::Dois);
        assert_eq!(parse_modo_em_voo(Some("DOIS"), ModoEmVoo::Um), ModoEmVoo::Dois);
        assert_eq!(parse_modo_em_voo(Some("auto"), ModoEmVoo::Um), ModoEmVoo::Auto);
        assert_eq!(parse_modo_em_voo(Some("automático"), ModoEmVoo::Um), ModoEmVoo::Auto);
        assert_eq!(parse_modo_em_voo(None, ModoEmVoo::Auto), ModoEmVoo::Auto);
        assert_eq!(parse_modo_em_voo(Some("3"), ModoEmVoo::Um), ModoEmVoo::Um);
    }

    #[test]
    fn padrao_liga_todas_as_chaves_e_desligadas_zera_todas() {
        let p = ChavesFluidez::default();
        assert!(p.sem_fila && p.orcamento_movimento && p.refino_suave);
        assert_eq!(p.modo_em_voo, ModoEmVoo::Dois);
        let d = ChavesFluidez::todas_desligadas();
        assert!(!d.sem_fila && !d.orcamento_movimento && !d.refino_suave);
        assert_eq!(d.modo_em_voo, ModoEmVoo::Um);
    }
}
