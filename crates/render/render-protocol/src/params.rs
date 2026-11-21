//! Enquadramento e limites do fio (perfil 1.2).
//!
//! Os limites são aplicados **antes** do parse/alocação (`PROTOCOLO §1.7`). Todo número
//! não estrutural tem `spec:` no comentário imediatamente acima (check 4 do CI).

// spec: PROTOCOLO §1.3/§1.7 — quadro de controle em texto JSON.
pub const CONTROL_FRAME_MAX_BYTES: usize = 1024 * 1024;
// spec: PROTOCOLO §1.3/§1.7 — cena inline em texto JSON (exceção do 1.1).
pub const INLINE_SCENE_FRAME_MAX_BYTES: usize = 64 * 1024 * 1024;
// spec: PROTOCOLO §1.3/§1.7 — quadro binário (blob de cena ou prévia de fallback).
pub const BINARY_FRAME_MAX_BYTES: usize = 16 * 1024 * 1024;
// spec: PROTOCOLO §1.7 — profundidade máxima do JSON.
pub const JSON_MAX_DEPTH: u8 = 32;
// spec: PROTOCOLO §1.7/§6.2 — mensagens numeradas em voo.
pub const NUMBERED_WINDOW: u8 = 8;
// spec: PROTOCOLO §1.4 — cabeçalho binário little-endian.
pub const BLOB_HEADER_BYTES: usize = 32;
// spec: PROTOCOLO §1.4 — `magic` do cabeçalho binário: bytes `H S R 1`.
pub const BLOB_MAGIC: [u8; 4] = *b"HSR1";
// spec: PROTOCOLO §1.4 — `version` do cabeçalho binário.
pub const BLOB_VERSION: u8 = 1;
// spec: PROTOCOLO §1.4 — `kind` de blob de cena.
pub const BLOB_KIND_SCENE: u8 = 1;
// spec: PROTOCOLO §1.4 — `kind` de prévia de fallback.
pub const BLOB_KIND_PREVIEW: u8 = 2;
// spec: PROTOCOLO §1.5 — ack de cena com blobs tem timeout maior que o ack comum.
pub const BLOB_ACK_TIMEOUT_MS: u64 = 120_000;
// spec: PROTOCOLO §6.1 — `camera.update` no máximo 30 Hz.
pub const CAMERA_MAX_HZ: u32 = 30;
// spec: PROTOCOLO §6.1 — `render.settings.set` no máximo 20/s.
pub const SETTINGS_MAX_PER_SECOND: u32 = 20;
// spec: PROTOCOLO §6.1 — debounce de settings.
pub const SETTINGS_DEBOUNCE_MS: u64 = 80;
// spec: PROTOCOLO §6.1/§3.10 — `render.job.progress` no máximo 10 Hz.
pub const JOB_PROGRESS_MAX_HZ: u32 = 10;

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
        assert!(CAMERA_MAX_HZ <= SETTINGS_MAX_PER_SECOND * 2);
    }
}
