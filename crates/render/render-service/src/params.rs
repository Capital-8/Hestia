//! Ciclo de vida, segurança e tempos do serviço.
//!
//! Números de `ARQUITETURA-RUST §3` e `PROTOCOLO §6`: o host nativo da F1.6 consome estes
//! valores em vez de repetir literais. Todo número não estrutural tem `spec:` no comentário
//! imediatamente acima.

// spec: ARQUITETURA-RUST §3.4/§6.2 — heartbeat do controle.
pub const HEARTBEAT_INTERVAL_MS: u64 = 5_000;
// spec: ARQUITETURA-RUST §3.4 — silêncio acima de 2,5× o heartbeat é `heartbeat_timeout`.
pub const HEARTBEAT_TIMEOUT_FACTOR: f32 = 2.5;
// spec: ARQUITETURA-RUST §6.2 — timeout do handshake.
pub const HANDSHAKE_TIMEOUT_MS: u64 = 5_000;
// spec: ARQUITETURA-RUST §3.2 — espera do `bye` antes de terminar o processo.
pub const BYE_GRACE_MS: u64 = 2_000;
// spec: ARQUITETURA-RUST §3.2 — kill depois do terminate.
pub const KILL_AFTER_MS: u64 = 5_000;
// spec: ARQUITETURA-RUST §6.2 — timeout do ack de cena com blobs.
pub const SCENE_ACK_TIMEOUT_MS: u64 = 120_000;
// spec: PROTOCOLO §6.2 — timeout do ack de mensagem numerada (sem ser cena com blobs).
pub const ACK_TIMEOUT_MS: u64 = 5_000;
// spec: PROTOCOLO §6.3 — buffer de deltas durante um job (quantidade).
pub const DELTA_BUFFER_MAX_DELTAS: usize = 8;
// spec: PROTOCOLO §6.3 — buffer de deltas durante um job (bytes).
pub const DELTA_BUFFER_MAX_BYTES: u64 = 64 * 1024 * 1024;
// spec: ARQUITETURA-RUST §3.5 — token de 256 bits.
pub const TOKEN_BYTES: usize = 32;
// spec: ARQUITETURA-RUST §3.5 — token em hexadecimal: 64 caracteres.
pub const TOKEN_HEX_CHARS: usize = 64;
// spec: ARQUITETURA-RUST §3.5 — permissão do arquivo de token em sistemas Unix.
pub const TOKEN_FILE_MODE: u32 = 0o600;
// spec: ARQUITETURA-RUST §3.5 — falhas de autenticação antes do bloqueio.
pub const AUTH_MAX_FAILURES: u32 = 3;
// spec: ARQUITETURA-RUST §3.5 — duração do bloqueio após as falhas.
pub const AUTH_LOCK_SECONDS: u64 = 10;
// spec: ARQUITETURA-RUST §3.6 — rotação do log JSONL por tamanho.
pub const LOG_ROTATE_BYTES: u64 = 10 * 1024 * 1024;
// spec: ARQUITETURA-RUST §3.6 — arquivos de log mantidos na rotação.
pub const LOG_ROTATE_FILES: u8 = 5;
// spec: ARQUITETURA-RUST §3.8 — slots do ring de prévia em memória compartilhada.
pub const PREVIEW_SHM_SLOTS: u32 = 3;
// spec: ARQUITETURA-RUST §3.8 — `stride` da prévia é múltiplo de 256 bytes.
pub const PREVIEW_STRIDE_ALIGNMENT: u32 = 256;
// spec: PROTOCOLO §3.12 — parar de submeter trabalho ao cancelar.
pub const CANCEL_STOP_SUBMIT_MS: u64 = 100;
// spec: PROTOCOLO §3.12 — confirmação terminal do cancelamento.
pub const CANCEL_CONFIRM_MS: u64 = 500;
// spec: SCHEMAS §2.1/§6 — `deadlineMs` default do job.
pub const JOB_DEADLINE_DEFAULT_MS: u64 = 300_000;
// spec: BENCHMARK §5.3 — 5 warm-ups descartados antes dos runs medidos.
pub const BENCH_WARMUP_FRAMES: u32 = 5;
// spec: BENCHMARK §5.3 — 10 runs medidos (mediana/p95, nunca o melhor run).
pub const BENCH_RUNS: u32 = 10;
// spec: CONTRATO-CENA §3.5 — variável de ambiente com as raízes de texturas (lista separada pelo separador
// de caminhos do SO; a primeira é a raiz do projeto para `uri` relativa). O host a define ao iniciar o sidecar.
pub const TEXTURE_ROOTS_ENV: &str = "HESTIA_TEXTURE_ROOTS";
// spec: CONTRATO-CENA §7.1 (linha "Arquivo de textura") — tamanho máximo do arquivo de uma textura: 32 MiB, o mesmo
// teto do `render_gravar_textura` do app (W9). Acima disso: aviso `texture_fallback`, o slot cai no fator de cor.
pub const TEXTURE_FILE_MAX_BYTES: u64 = 32 * 1024 * 1024;
// spec: BENCHMARK §1.4 — resolução do comparativo e da prévia 1080p.
pub const BENCH_DEFAULT_WIDTH: u32 = 1920;
// spec: BENCHMARK §1.4 — resolução do comparativo e da prévia 1080p.
pub const BENCH_DEFAULT_HEIGHT: u32 = 1080;

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn tempos_e_seguranca_batem_com_a_arquitetura() {
        assert_eq!(TOKEN_BYTES * 2, TOKEN_HEX_CHARS);
        assert_eq!(AUTH_MAX_FAILURES, 3);
        assert_eq!(PREVIEW_STRIDE_ALIGNMENT % 256, 0);
        assert!(CANCEL_STOP_SUBMIT_MS < CANCEL_CONFIRM_MS);
        assert!(BYE_GRACE_MS < KILL_AFTER_MS);
        assert_eq!(PREVIEW_SHM_SLOTS, 3);
    }
}
