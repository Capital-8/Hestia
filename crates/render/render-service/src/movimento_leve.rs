//! O que a prévia dispensa enquanto a câmera anda.
//!
//! Só vale para o quadro da prévia em movimento: parada, a escada de refino volta com tudo; a captura nunca passa por aqui.

/// Parada da câmera antes de a imagem completa voltar (ms): pausas curtas não disparam o refino pesado.
pub const VOLTA_APOS_PARAR_MS: u64 = 2_000;

/// Desliga o modo leve em ensaios (`HESTIA_MOVIMENTO_LEVE=0`).
pub const ENV_MOVIMENTO_LEVE: &str = "HESTIA_MOVIMENTO_LEVE";

/// Conjunto de etapas dispensadas em movimento.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct CortesMovimento(u32);

impl CortesMovimento {
    pub const NENHUM: Self = Self(0);
    /// Reflexos da cena (espelho plano e reflexo por tela).
    pub const REFLEXOS: Self = Self(1);
    /// Cascatas distantes da sombra do sol redesenhadas a cada quatro quadros, ou quando deixam de cobrir a vista.
    pub const SOMBRA_SOL: Self = Self(1 << 1);
    /// Borda da sombra do sol com o mínimo de amostras.
    pub const FILTRO_SOMBRA: Self = Self(1 << 2);
    /// Sombra por raio das luminárias.
    pub const SOMBRA_LAMPADAS: Self = Self(1 << 3);
    /// Oclusão de contato com o mínimo de amostras.
    pub const OCLUSAO: Self = Self(1 << 4);
    /// Atualização da luz indireta (a já calculada continua valendo).
    pub const LUZ_INDIRETA: Self = Self(1 << 5);
    /// Névoa e raios de sol.
    pub const NEVOA: Self = Self(1 << 6);
    /// Nuvens com metade dos passos.
    pub const NUVENS: Self = Self(1 << 7);
    /// Brilho em volta das luzes.
    pub const BRILHO: Self = Self(1 << 8);

    /// O que a prévia dispensa com a câmera andando.
    pub const LEVE: Self = Self::REFLEXOS
        .com(Self::SOMBRA_SOL)
        .com(Self::FILTRO_SOMBRA)
        .com(Self::SOMBRA_LAMPADAS)
        .com(Self::OCLUSAO)
        .com(Self::LUZ_INDIRETA)
        .com(Self::NEVOA)
        .com(Self::NUVENS)
        .com(Self::BRILHO);

    #[must_use]
    pub const fn tem(self, etapa: Self) -> bool {
        self.0 & etapa.0 != 0
    }

    #[must_use]
    pub const fn com(self, etapa: Self) -> Self {
        Self(self.0 | etapa.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn modo_leve_dispensa_reflexos_e_sombras_finas_e_o_vazio_nao_dispensa_nada() {
        for etapa in [
            CortesMovimento::REFLEXOS,
            CortesMovimento::SOMBRA_LAMPADAS,
            CortesMovimento::NEVOA,
            CortesMovimento::BRILHO,
        ] {
            assert!(CortesMovimento::LEVE.tem(etapa));
            assert!(!CortesMovimento::NENHUM.tem(etapa));
        }
        assert!(!CortesMovimento::REFLEXOS.tem(CortesMovimento::NEVOA));
    }
}
