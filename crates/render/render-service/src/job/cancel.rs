//! Cancelamento idempotente do job (`PROTOCOLO §5.2` regra 4).
//!
//! O token é um `AtomicBool` compartilhado entre a thread `control` (que recebe `render.cancel`)
//! e a thread do job (que confere nos pontos seguros: antes/depois do render, antes do encode e
//! antes do `rename`). `cancel()` devolve `true` só na primeira chamada, para o terminal poder
//! distinguir "cancelei agora" de "já estava cancelado" — mas as duas são sucesso idempotente.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// Sinal de cancelamento compartilhado.
#[derive(Debug, Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);

impl CancelToken {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Marca o job como cancelado. `true` na primeira chamada; `false` nas seguintes.
    pub fn cancel(&self) -> bool {
        !self.0.swap(true, Ordering::SeqCst)
    }

    #[must_use]
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// Sinal de "parar e salvar" (W35a): encerra a acumulação no próximo ponto seguro e grava o
/// still com as amostras já feitas. Separado do [`CancelToken`] porque o terminal é `done`.
#[derive(Debug, Clone, Default)]
pub struct StopToken(Arc<AtomicBool>);

impl StopToken {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Marca "parar e salvar". `true` na primeira chamada; `false` nas seguintes (idempotente).
    pub fn stop(&self) -> bool {
        !self.0.swap(true, Ordering::SeqCst)
    }

    #[must_use]
    pub fn is_stopped(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// Sinal de pausa entre quadros para jobs longos (vídeo offline, `G-video`). Idempotente.
#[derive(Debug, Clone, Default)]
pub struct PauseToken(Arc<AtomicBool>);

// spec: G-video — intervalo curto de verificação do token de pausa entre quadros.
const PAUSE_POLL_MS: u64 = 50;

impl PauseToken {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn pause(&self) -> bool {
        !self.0.swap(true, Ordering::SeqCst)
    }

    pub fn resume(&self) -> bool {
        self.0.swap(false, Ordering::SeqCst)
    }

    #[must_use]
    pub fn is_paused(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }

    /// Bloqueia entre quadros enquanto pausado; devolve `false` se cancelado durante a pausa.
    pub fn wait_while_paused(&self, cancel: &CancelToken) -> bool {
        while self.is_paused() {
            if cancel.is_cancelled() {
                return false;
            }
            std::thread::sleep(std::time::Duration::from_millis(PAUSE_POLL_MS));
        }
        !cancel.is_cancelled()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancelar_e_idempotente() {
        let token = CancelToken::new();
        assert!(!token.is_cancelled());
        assert!(token.cancel());
        assert!(!token.cancel());
        assert!(token.is_cancelled());
        let clone = token.clone();
        assert!(!clone.cancel(), "o clone vê o mesmo estado");
    }

    #[test]
    fn parar_e_salvar_e_idempotente() {
        let token = StopToken::new();
        assert!(!token.is_stopped());
        assert!(token.stop());
        assert!(!token.stop());
        assert!(token.clone().is_stopped());
    }

    #[test]
    fn pausa_e_retoma_sao_idempotentes_e_respeitam_cancel() {
        let pause = PauseToken::new();
        let cancel = CancelToken::new();
        assert!(!pause.is_paused());
        assert!(pause.wait_while_paused(&cancel));
        assert!(pause.pause());
        assert!(!pause.pause());
        assert!(pause.is_paused());
        cancel.cancel();
        assert!(!pause.wait_while_paused(&cancel));
        assert!(pause.resume());
        assert!(!pause.resume());
        assert!(!pause.is_paused());
    }
}
