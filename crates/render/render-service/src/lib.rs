//! Orquestração do renderizador Hestia: frame graph, jobs e hosts.
//!
//! É o único crate que conhece todos os passes e o único que fala com o host
//! (`ARQUITETURA-RUST §2.4` regra 5). A lib é compartilhada pelo sidecar nativo
//! (feature `native`, padrão) e pelo worker web (feature `web`).

pub mod params;
