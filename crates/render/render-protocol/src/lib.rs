//! Protocolo do renderizador Hestia (perfil 1.2).
//!
//! É a **única** definição Rust do protocolo. Não conhece regra de render, GPU nem caminho
//! de arquivo (`ARQUITETURA-RUST §2.3`). Nenhum tipo de `wgpu` pode aparecer aqui (§2.4 regra 6).

pub mod params;
