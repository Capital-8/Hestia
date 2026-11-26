//! Nomes históricos de enquadramento/limites (F1.1) — agora **re-exportados**.
//!
//! A fonte única é [`crate::limits`] e [`crate::blob`]; este módulo só mantém os nomes usados
//! pelos primeiros consumidores e pelos testes de contrato. Nenhum valor é definido duas vezes.

// Fonte única: módulo `limits`.
pub use crate::limits::{
    ACK_TIMEOUT_MS, BLOB_ACK_TIMEOUT_MS, CAMERA_MAX_HZ, JOB_PROGRESS_MAX_HZ, MAX_BINARY_FRAME_BYTES, MAX_CONTROL_FRAME_BYTES, MAX_SCENE_FRAME_BYTES,
    SETTINGS_DEBOUNCE_MS, SETTINGS_MAX_PER_SECOND,
};
pub use crate::limits::{
    MAX_CONTROL_FRAME_BYTES as CONTROL_FRAME_MAX_BYTES, MAX_JSON_DEPTH as JSON_MAX_DEPTH, MAX_SCENE_FRAME_BYTES as INLINE_SCENE_FRAME_MAX_BYTES,
};
// Fonte única: módulo `blob`.
pub use crate::blob::{
    HEADER_LEN as BLOB_HEADER_BYTES, HEADER_MAGIC as BLOB_MAGIC, HEADER_VERSION as BLOB_VERSION, KIND_PREVIEW as BLOB_KIND_PREVIEW,
    KIND_SCENE as BLOB_KIND_SCENE,
};

/// Janela de mensagens numeradas em voo.
// spec: PROTOCOLO §1.7/§6.2 — 8 mensagens.
pub const NUMBERED_WINDOW: u8 = crate::limits::MAX_CONTROL_IN_FLIGHT as u8;

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn cabecalho_binario_tem_32_bytes_e_magic_do_contrato() {
        assert_eq!(BLOB_HEADER_BYTES, 32);
        assert_eq!(&BLOB_MAGIC, b"HSR1");
        assert_eq!(BLOB_VERSION, 1);
        assert_eq!(BLOB_KIND_SCENE, 1);
        assert_eq!(BLOB_KIND_PREVIEW, 2);
    }

    #[test]
    fn janela_e_timeout_batem_com_o_protocolo() {
        assert_eq!(NUMBERED_WINDOW, 8);
        assert_eq!(BLOB_ACK_TIMEOUT_MS, 120_000);
        // DV-80: a câmera é aplicada a 60 Hz (meta de fluidez); os settings seguem 20/s.
        assert_eq!(CAMERA_MAX_HZ, 60);
        assert_eq!(SETTINGS_MAX_PER_SECOND, 20);
    }
}
