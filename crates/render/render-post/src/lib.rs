//! Pós-processamento do renderizador Hestia.
//!
//! Exposição, tonemap, bloom, grade e encode de imagem. Não conhece céu, cena nem protocolo
//! (`ARQUITETURA-RUST §2.2`). Sem feature de plataforma: só o destino da escrita muda.

pub mod params;
