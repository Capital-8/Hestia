//! Validação do aperto de mãos HTTP/WebSocket do sidecar (`ARQUITETURA-RUST §3.4/§7`).
//!
//! O token é a autenticação; o `Origin`/`Host` é o que impede que **qualquer página** aberta no
//! navegador converse com o processo: (1) escuta só em loopback, (2) confere o `Origin` contra uma
//! lista explícita e (3) confere o `Host` contra o endereço local (defesa contra DNS rebinding).
//! Cliente sem `Origin` (processo nativo, não navegador) só entra com `--allow-no-origin`.
//!
//! A checagem acontece no callback do handshake, **antes** do `hello`: uma origem desconhecida
//! recebe `403` e nunca vê uma mensagem do protocolo.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};

/// Origens do Hestia aceitas por padrão: o app desktop (Tauri) e o servidor de desenvolvimento do Vite.
pub const DEFAULT_ORIGINS: &[&str] = &[
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
];

/// Endereço de bind: sempre IPv4 loopback. `0.0.0.0` e interfaces externas são proibidos.
pub const LOOPBACK: Ipv4Addr = Ipv4Addr::LOCALHOST;

/// Endereço de escuta para uma porta (inclusive `0`, efêmera).
#[must_use]
pub fn bind_addr(port: u16) -> SocketAddr {
    SocketAddr::new(IpAddr::V4(LOOPBACK), port)
}

/// `true` quando o endereço é loopback (IPv4 `127.0.0.0/8`, IPv6 `::1`).
#[must_use]
pub fn is_loopback(addr: IpAddr) -> bool {
    addr.is_loopback()
}

#[derive(Debug, Clone)]
pub struct Policy {
    pub port: u16,
    pub origins: Vec<String>,
    pub allow_no_origin: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    BadHost,
    NoOrigin,
    BadOrigin,
}

impl Refusal {
    #[must_use]
    pub fn message(&self) -> &'static str {
        match self {
            Refusal::BadHost => "Host fora do loopback",
            Refusal::NoOrigin => "Origin ausente",
            Refusal::BadOrigin => "Origin não permitida",
        }
    }
}

impl Policy {
    #[must_use]
    pub fn new(port: u16, origins: Vec<String>, allow_no_origin: bool) -> Self {
        Self {
            port,
            origins,
            allow_no_origin,
        }
    }

    /// Política com a allowlist padrão do desktop.
    #[must_use]
    pub fn desktop(port: u16, allow_no_origin: bool) -> Self {
        Self::new(port, DEFAULT_ORIGINS.iter().map(|s| (*s).to_owned()).collect(), allow_no_origin)
    }

    /// Confere `Host` e `Origin` do handshake.
    ///
    /// O `Host` precisa ser exatamente `127.0.0.1:<porta>`, `localhost:<porta>` ou `[::1]:<porta>`;
    /// aceitar qualquer host deixaria um site público usar a porta após rebinding.
    pub fn check(&self, host: Option<&str>, origin: Option<&str>) -> Result<(), Refusal> {
        let host_ok = host.is_some_and(|h| {
            [
                format!("127.0.0.1:{}", self.port),
                format!("localhost:{}", self.port),
                format!("[::1]:{}", self.port),
            ]
            .iter()
            .any(|ok| ok.eq_ignore_ascii_case(h))
        });
        if !host_ok {
            return Err(Refusal::BadHost);
        }
        match origin {
            None => {
                if self.allow_no_origin {
                    Ok(())
                } else {
                    Err(Refusal::NoOrigin)
                }
            }
            Some(o) if self.origins.iter().any(|a| a == o) => Ok(()),
            Some(_) => Err(Refusal::BadOrigin),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy(no_origin: bool) -> Policy {
        Policy::desktop(47800, no_origin)
    }

    #[test]
    fn bind_e_sempre_loopback() {
        assert_eq!(bind_addr(0).ip(), IpAddr::V4(Ipv4Addr::LOCALHOST));
        assert!(is_loopback(IpAddr::V4(Ipv4Addr::LOCALHOST)));
        assert!(is_loopback("::1".parse().unwrap()));
        assert!(!is_loopback("0.0.0.0".parse().unwrap()));
        assert!(!is_loopback("192.168.1.10".parse().unwrap()));
    }

    #[test]
    fn aceita_origem_do_hestia_e_host_local() {
        assert_eq!(policy(false).check(Some("127.0.0.1:47800"), Some("tauri://localhost")), Ok(()));
        assert_eq!(policy(false).check(Some("localhost:47800"), Some("http://localhost:5173")), Ok(()));
        assert_eq!(policy(false).check(Some("[::1]:47800"), Some("https://tauri.localhost")), Ok(()));
    }

    #[test]
    fn recusa_origem_estranha_nula_e_ausente() {
        assert_eq!(
            policy(false).check(Some("127.0.0.1:47800"), Some("https://evil.example")),
            Err(Refusal::BadOrigin)
        );
        assert_eq!(policy(false).check(Some("127.0.0.1:47800"), Some("null")), Err(Refusal::BadOrigin));
        assert_eq!(policy(false).check(Some("127.0.0.1:47800"), None), Err(Refusal::NoOrigin));
        assert_eq!(policy(true).check(Some("127.0.0.1:47800"), None), Ok(()));
    }

    #[test]
    fn recusa_host_que_nao_e_loopback_mesmo_com_origem_boa() {
        assert_eq!(policy(true).check(Some("evil.example:47800"), Some("tauri://localhost")), Err(Refusal::BadHost));
        assert_eq!(policy(true).check(Some("127.0.0.1:9999"), None), Err(Refusal::BadHost));
        assert_eq!(policy(true).check(None, None), Err(Refusal::BadHost));
    }

    #[test]
    fn allowlist_extra_entra_sem_abrir_a_padrao() {
        let mut p = policy(false);
        p.origins.push("https://hestia.example".to_owned());
        assert_eq!(p.check(Some("127.0.0.1:47800"), Some("https://hestia.example")), Ok(()));
        assert_eq!(p.check(Some("127.0.0.1:47800"), Some("https://outra.example")), Err(Refusal::BadOrigin));
    }
}
