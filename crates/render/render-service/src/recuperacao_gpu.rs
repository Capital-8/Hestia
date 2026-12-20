//! Política pura de recuperação da prévia quando o dispositivo/contexto de GPU se perde.
//!
//! O chamador informa `agora_ms` e a política decide entre aguardar um recuo antes de reabrir,
//! reabrir imediatamente (quando o prazo já venceu) ou cair para a prévia simples depois de
//! [`MAX_TENTATIVAS_PREVIA`] falhas consecutivas. Sem `Instant`, sem sono e sem ambiente: o teste
//! exercita os prazos com relógio falso.

/// Falhas consecutivas antes de desistir da prévia nativa e avisar o app para usar a simples.
// spec: ficha render-estabilidade — limite de tentativas com recuo antes do fallback.
pub const MAX_TENTATIVAS_PREVIA: u32 = 3;
/// Recuo da primeira tentativa (ms).
// spec: ficha render-estabilidade — 250 ms.
pub const RECUO_INICIAL_MS: u64 = 250;
/// Teto do recuo exponencial (ms).
// spec: ficha render-estabilidade — 4 s.
pub const RECUO_MAX_MS: u64 = 4_000;

/// Ação decidida depois de uma falha de GPU na prévia.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AcaoRecuperacao {
    /// Abrir/recriar já é permitido (o prazo de recuo venceu ou não há recuo pendente).
    Reabrir,
    /// Ainda dentro do recuo: reagendar para `ate_ms` sem tocar na GPU.
    Aguardar { ate_ms: u64 },
    /// Limite de tentativas esgotado: cair para a prévia simples do app e avisar.
    CairParaPreviaSimples,
}

/// Recuo exponencial em ms para a `tentativa` (1 = primeira reabertura).
#[must_use]
pub fn recuo_ms(tentativa: u32) -> u64 {
    let exp = tentativa.saturating_sub(1).min(16);
    RECUO_INICIAL_MS
        .saturating_mul(1_u64 << exp)
        .min(RECUO_MAX_MS)
}

/// Máquina pura de recuperação da prévia nativa.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RecuperacaoGpu {
    falhas_consecutivas: u32,
    total_falhas: u64,
    cair: bool,
    proxima_tentativa_ms: Option<u64>,
    tentativas_reabertura: u32,
}

impl RecuperacaoGpu {
    #[must_use]
    pub fn nova() -> Self {
        Self::default()
    }

    /// `true` enquanto a prévia nativa ainda pode ser tentada (não caiu para a simples).
    #[must_use]
    pub const fn ativa(&self) -> bool {
        !self.cair
    }

    #[must_use]
    pub const fn falhas_consecutivas(&self) -> u32 {
        self.falhas_consecutivas
    }

    #[must_use]
    pub const fn total_falhas(&self) -> u64 {
        self.total_falhas
    }

    #[must_use]
    pub const fn tentativas_reabertura(&self) -> u32 {
        self.tentativas_reabertura
    }

    #[must_use]
    pub const fn proxima_tentativa_ms(&self) -> Option<u64> {
        self.proxima_tentativa_ms
    }

    /// Deve ser chamada quando a GPU falha ou a abertura da prévia retorna erro.
    pub fn registrar_falha(&mut self, agora_ms: u64) -> AcaoRecuperacao {
        self.total_falhas = self.total_falhas.saturating_add(1);
        self.falhas_consecutivas = self.falhas_consecutivas.saturating_add(1);
        if self.falhas_consecutivas >= MAX_TENTATIVAS_PREVIA {
            self.cair = true;
            self.proxima_tentativa_ms = None;
            return AcaoRecuperacao::CairParaPreviaSimples;
        }
        self.cair = false;
        let ate_ms = agora_ms.saturating_add(recuo_ms(self.falhas_consecutivas));
        self.proxima_tentativa_ms = Some(ate_ms);
        self.tentativas_reabertura = self.tentativas_reabertura.saturating_add(1);
        AcaoRecuperacao::Aguardar { ate_ms }
    }

    /// Consulta se a reabertura pode acontecer em `agora_ms`; consome o recuo quando vence.
    pub fn pode_reabrir(&mut self, agora_ms: u64) -> AcaoRecuperacao {
        if self.cair {
            return AcaoRecuperacao::CairParaPreviaSimples;
        }
        match self.proxima_tentativa_ms {
            Some(ate) if agora_ms < ate => AcaoRecuperacao::Aguardar { ate_ms: ate },
            _ => {
                self.proxima_tentativa_ms = None;
                AcaoRecuperacao::Reabrir
            }
        }
    }

    /// Sucesso de um quadro/abertura zera as falhas consecutivas (mantém o total histórico).
    pub fn registrar_sucesso(&mut self) {
        self.falhas_consecutivas = 0;
        self.cair = false;
        self.proxima_tentativa_ms = None;
    }

    /// Nova sessão/troca de projeto: permite tentar a prévia nativa de novo.
    pub fn reiniciar(&mut self) {
        *self = Self::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recuos_sao_exponenciais_com_teto() {
        assert_eq!(recuo_ms(1), 250);
        assert_eq!(recuo_ms(2), 500);
        assert_eq!(recuo_ms(3), 1_000);
        assert_eq!(recuo_ms(4), 2_000);
        assert_eq!(recuo_ms(5), 4_000);
        assert_eq!(recuo_ms(9), 4_000, "o recuo para no teto de 4 s");
        assert_eq!(recuo_ms(0), 250, "tentativa zero é tratada como a primeira");
    }

    #[test]
    fn primeira_falha_agenda_reabertura_em_250ms() {
        let mut r = RecuperacaoGpu::nova();
        assert_eq!(r.registrar_falha(1_000), AcaoRecuperacao::Aguardar { ate_ms: 1_250 });
        assert_eq!(r.registrar_falha(1_001), AcaoRecuperacao::Aguardar { ate_ms: 1_501 });
        assert_eq!(r.falhas_consecutivas(), 2);
        assert_eq!(r.tentativas_reabertura(), 2);
        assert_eq!(r.pode_reabrir(1_250), AcaoRecuperacao::Aguardar { ate_ms: 1_501 });
    }

    #[test]
    fn aguarda_o_recuo_e_depois_permite_reabrir() {
        let mut r = RecuperacaoGpu::nova();
        assert_eq!(r.registrar_falha(1_000), AcaoRecuperacao::Aguardar { ate_ms: 1_250 });
        assert_eq!(r.pode_reabrir(1_249), AcaoRecuperacao::Aguardar { ate_ms: 1_250 });
        assert_eq!(r.pode_reabrir(1_250), AcaoRecuperacao::Reabrir);
        assert_eq!(r.pode_reabrir(1_251), AcaoRecuperacao::Reabrir, "já reaberto não repete");
    }

    #[test]
    fn terceira_falha_consecutiva_cai_para_a_previa_simples() {
        let mut r = RecuperacaoGpu::nova();
        assert!(matches!(r.registrar_falha(0), AcaoRecuperacao::Aguardar { .. }));
        assert_eq!(r.pode_reabrir(250), AcaoRecuperacao::Reabrir);
        assert!(matches!(r.registrar_falha(300), AcaoRecuperacao::Aguardar { .. }));
        assert_eq!(r.pode_reabrir(800), AcaoRecuperacao::Reabrir);
        assert_eq!(r.registrar_falha(900), AcaoRecuperacao::CairParaPreviaSimples);
        assert!(!r.ativa());
        assert_eq!(r.pode_reabrir(10_000), AcaoRecuperacao::CairParaPreviaSimples);
        assert_eq!(r.total_falhas(), 3);
    }

    #[test]
    fn sucesso_zera_falhas_consecutivas_e_reiniciar_volta_ao_plano_cheio() {
        let mut r = RecuperacaoGpu::nova();
        let _ = r.registrar_falha(0);
        let _ = r.registrar_falha(100);
        assert_eq!(r.falhas_consecutivas(), 2);
        r.registrar_sucesso();
        assert_eq!(r.falhas_consecutivas(), 0);
        assert_eq!(r.total_falhas(), 2);
        assert!(r.ativa());
        let _ = r.registrar_falha(0);
        let _ = r.registrar_falha(100);
        assert_eq!(r.registrar_falha(200), AcaoRecuperacao::CairParaPreviaSimples);
        r.reiniciar();
        assert!(r.ativa());
        assert_eq!(r.falhas_consecutivas(), 0);
        assert_eq!(r.total_falhas(), 0);
    }
}
