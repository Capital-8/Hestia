//! Pós-processamento do renderizador Hestia.
//!
//! Exposição, tonemap, bloom, grade e encode de imagem. Não conhece céu, cena nem protocolo
//! (`ARQUITETURA-RUST §2.2`). Sem feature de plataforma: só o destino de escrita muda.
//!
//! **Escopo da F1 (`PLANO-F1` F1.10/F1.11):** só `tonemap` executa. `dof`, `bloom-down`,
//! `bloom-up` e `sharpen` existem na ordem canônica como **no-op declarados** (alias de alvo);
//! `encode` roda **fora do frame time** e produz o PNG 8-bit sRGB a partir de `ldr.linear`
//! ([`encode_png`]).

pub mod encode_png;
pub mod params;
pub mod tonemap;
pub mod tonemap_cpu;

pub use encode_png::{encode_png, encode_png_with_alpha, linear_rgba_to_srgb, linear_to_srgb, write_png_atomic, write_png_atomic_overwriting, EncodeError};
pub use params::{ToneParams, TONE_MAP_SCALE_DEFAULT};
pub use tonemap::{TonemapPass, TONEMAP_SHADER};
pub use tonemap_cpu::aces_hill;
