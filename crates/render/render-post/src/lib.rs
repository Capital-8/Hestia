//! Pós-processamento do renderizador Hestia.
//!
//! Exposição, tonemap, bloom, grade e encode de imagem. Não conhece céu, cena nem protocolo
//! (`ARQUITETURA-RUST §2.2`). Sem feature de plataforma: só o destino de escrita muda.
//!
//! **Escopo atual (`PLANO-F2` F2.6a/F2.6b):** `exposure` mede o HDR por histograma quando a
//! auto-exposição está ligada (senão a exposição manual vive no uniform do `tonemap`), e `tonemap`
//! executa. `dof`, `bloom-down`, `bloom-up` e `sharpen` existem na ordem canônica como **no-op
//! declarados** (alias de alvo); `encode` roda **fora do frame time** e produz o PNG 8-bit sRGB a
//! partir de `ldr.linear` ([`encode_png`]).

pub mod encode_png;
pub mod exposure;
pub mod exposure_cpu;
pub mod params;
pub mod tonemap;
pub mod tonemap_cpu;

pub use encode_png::{encode_png, encode_png_with_alpha, linear_rgba_to_srgb, linear_to_srgb, write_png_atomic, write_png_atomic_overwriting, EncodeError};
pub use exposure::{ExposureParams, ExposurePass, ExposureReadback, EXPOSURE_SHADER};
pub use params::{ToneParams, TONE_MAP_SCALE_DEFAULT};
pub use tonemap::{TonemapPass, TONEMAP_SHADER};
pub use tonemap_cpu::aces_hill;
