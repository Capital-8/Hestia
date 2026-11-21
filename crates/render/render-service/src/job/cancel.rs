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
}
