//! Heartbeat da thread `control` (`ARQUITETURA-RUST §3.4/§6.1`, `PROTOCOLO §6.2`).
//!
//! O `ping` de 5 s é responsabilidade exclusiva do controle: ele não depende de job, de GPU
//! nem de cena. Um still de 5 minutos continua recebendo `ping` porque o laço chama
//! [`Heartbeat::poll`] a cada volta, independentemente do estado do job.
//!
//! Silêncio acima de **2,5×** o intervalo é `heartbeat_timeout` (fatal no 1.1). Qualquer
//! mensagem recebida (inclusive `ack`/`pong`/progresso) conta como sinal de vida; o `ping`
//! enviado não conta — quem precisa provar vida é o outro lado.

use crate::params::{HEARTBEAT_INTERVAL_MS, HEARTBEAT_TIMEOUT_FACTOR};

/// O que o controle deve fazer depois de um tique.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeartbeatAction {
    /// Nada venceu neste tique.
    Idle,
    /// Envia `ping {n}`; `n` é monotônico por conexão.
    Ping { n: u32 },
    /// O outro lado ficou em silêncio além de `2,5 ×` o intervalo.
    Timeout { silent_ms: u64 },
}

/// Relógio de heartbeat de uma conexão. Não conhece job, cena nem socket.
#[derive(Debug, Clone)]
pub struct Heartbeat {
    interval_ms: u64,
    last_seen_ms: u64,
    last_ping_ms: u64,
    ping_n: u32,
    received: u64,
}

impl Heartbeat {
    /// Começa contando a partir de `now_ms` (o instante da conexão).
    #[must_use]
    pub fn new(now_ms: u64) -> Self {
        Self {
            interval_ms: HEARTBEAT_INTERVAL_MS,
            last_seen_ms: now_ms,
            last_ping_ms: now_ms,
            ping_n: 0,
            received: 0,
        }
    }

    #[must_use]
    pub fn interval_ms(&self) -> u64 {
        self.interval_ms
    }

    /// `welcome.heartbeatMs` pode ajustar o intervalo; fora de `1..=120000` é ignorado.
    pub fn set_interval_ms(&mut self, interval_ms: u64) -> bool {
        if interval_ms == 0 || interval_ms > 120_000 {
            return false;
        }
        self.interval_ms = interval_ms;
        true
    }

    /// Registra tráfego recebido do host. Duplicatas também contam: o socket está vivo.
    pub fn note_seen(&mut self, now_ms: u64) {
        self.last_seen_ms = self.last_seen_ms.max(now_ms);
        self.received = self.received.saturating_add(1);
    }

    #[must_use]
    pub fn received(&self) -> u64 {
        self.received
    }

    #[must_use]
    pub fn pings(&self) -> u32 {
        self.ping_n
    }

    #[must_use]
    pub fn silent_ms(&self, now_ms: u64) -> u64 {
        now_ms.saturating_sub(self.last_seen_ms)
    }

    /// Limite de silêncio (`2,5 ×` intervalo), em ms.
    #[must_use]
    pub fn timeout_ms(&self) -> u64 {
        (self.interval_ms as f64 * f64::from(HEARTBEAT_TIMEOUT_FACTOR)) as u64
    }

    /// Um tique do controle. O chamador não passa estado de job: o heartbeat é o mesmo com a
    /// sessão ociosa ou renderizando (`PROTOCOLO §6.2`).
    pub fn poll(&mut self, now_ms: u64) -> HeartbeatAction {
        let silent_ms = self.silent_ms(now_ms);
        if silent_ms > self.timeout_ms() {
            return HeartbeatAction::Timeout { silent_ms };
        }
        if now_ms.saturating_sub(self.last_ping_ms) >= self.interval_ms {
            self.last_ping_ms = now_ms;
            self.ping_n = self.ping_n.saturating_add(1);
            return HeartbeatAction::Ping { n: self.ping_n };
        }
        HeartbeatAction::Idle
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ping_a_cada_intervalo_e_timeout_em_25x() {
        let mut heartbeat = Heartbeat::new(0);
        assert_eq!(heartbeat.poll(4_999), HeartbeatAction::Idle);
        assert_eq!(heartbeat.poll(5_000), HeartbeatAction::Ping { n: 1 });
        assert_eq!(heartbeat.poll(10_000), HeartbeatAction::Ping { n: 2 });
        assert_eq!(heartbeat.timeout_ms(), 12_500);
    }

    #[test]
    fn trafego_recebido_adia_o_timeout() {
        let mut heartbeat = Heartbeat::new(0);
        heartbeat.note_seen(10_000);
        assert_eq!(heartbeat.poll(20_000), HeartbeatAction::Ping { n: 1 });
        assert!(matches!(heartbeat.poll(22_500), HeartbeatAction::Idle));
        assert!(matches!(heartbeat.poll(22_501), HeartbeatAction::Timeout { .. }));
    }

    #[test]
    fn intervalo_do_welcome_vale_e_fora_da_faixa_e_ignorado() {
        let mut heartbeat = Heartbeat::new(0);
        assert!(heartbeat.set_interval_ms(1_000));
        assert_eq!(heartbeat.interval_ms(), 1_000);
        assert_eq!(heartbeat.poll(1_000), HeartbeatAction::Ping { n: 1 });
        assert!(!heartbeat.set_interval_ms(0));
        assert!(!heartbeat.set_interval_ms(120_001));
        assert_eq!(heartbeat.interval_ms(), 1_000);
    }
}
