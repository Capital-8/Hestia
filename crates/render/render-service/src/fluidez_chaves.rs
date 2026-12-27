//! Chaves de ambiente para ligar ou desligar cada etapa de fluidez da prévia em A/B.
//!
//! Todas as chaves são lidas uma única vez na abertura do [`crate::preview_render::PreviewRenderer`].
//! Nenhuma opção nova é exposta na interface do usuário.

/// Liga/desliga a política "1 quadro em voo + 1 esperando, mais novo vence" na prévia.
pub const ENV_SEM_FILA: &str = "HESTIA_FLUIDEZ_SEM_FILA";
/// Liga/desliga o controle unificado de qualidade em movimento com meta de 30 quadros por segundo.
pub const ENV_ORCAMENTO: &str = "HESTIA_FLUIDEZ_ORCAMENTO";
/// Liga/desliga o retorno suave ao refino completo sem realocar recursos.
pub const ENV_REFINO_SUAVE: &str = "HESTIA_FLUIDEZ_REFINO_SUAVE";

/// Conjunto de chaves efetivas de fluidez da sessão de prévia.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChavesFluidez {
    pub sem_fila: bool,
    pub orcamento_movimento: bool,
    pub refino_suave: bool,
}

impl Default for ChavesFluidez {
    fn default() -> Self {
        Self {
            sem_fila: true,
            orcamento_movimento: true,
            refino_suave: true,
        }
    }
}

impl ChavesFluidez {
    /// Lê as chaves do ambiente do processo; valores ausentes ou inválidos mantêm o padrão (`true`).
    #[must_use]
    pub fn from_env() -> Self {
        let padrao = Self::default();
        Self {
            sem_fila: parse_flag(std::env::var(ENV_SEM_FILA).ok().as_deref(), padrao.sem_fila),
            orcamento_movimento: parse_flag(std::env::var(ENV_ORCAMENTO).ok().as_deref(), padrao.orcamento_movimento),
            refino_suave: parse_flag(std::env::var(ENV_REFINO_SUAVE).ok().as_deref(), padrao.refino_suave),
        }
    }

    /// Todas as otimizações desligadas (usado para comparação A/B e validação de paridade).
    #[must_use]
    pub const fn todas_desligadas() -> Self {
        Self {
            sem_fila: false,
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
    fn padrao_liga_todas_as_chaves_e_desligadas_zera_todas() {
        let p = ChavesFluidez::default();
        assert!(p.sem_fila && p.orcamento_movimento && p.refino_suave);
        let d = ChavesFluidez::todas_desligadas();
        assert!(!d.sem_fila && !d.orcamento_movimento && !d.refino_suave);
    }
}
