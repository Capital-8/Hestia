//! Pós-processamento do renderizador Hestia.
//!
//! Exposição, tonemap, TAA (F4.5), bloom, grade e encode de imagem. Não conhece céu, cena nem protocolo
//! (`ARQUITETURA-RUST §2.2`). Sem feature de plataforma: só o destino de escrita muda.
//!
//! **Escopo atual (`PLANO-F2` F2.6a/F2.6b; W14a; W21b):** `exposure` mede o HDR por histograma
//! quando a auto-exposição está ligada (senão a exposição manual vive no uniform do `tonemap`), e
//! `tonemap` executa somando o peso do bloom (`c + bloom·k`, `SPEC-POST-AA-LENTE §2.4`). `bloom`,
//! `dof` (+ foco automático), `motion_blur` e `grade` (nitidez/cor/vinheta) têm módulo próprio e
//! são ligados pelo frame graph sob demanda. `encode` roda **fora do frame time** e produz o PNG
//! 8-bit sRGB. Desde a W36 o `tonemap` já entrega sRGB com dither no `ldr.linear` (o nome do nó é
//! canônico), então o caminho do still usa [`encode_png_srgb`] e só empacota; [`encode_png`]
//! continua aplicando a OETF para pixels lineares construídos fora do grafo.

pub mod autofocus;
pub mod autofocus_cpu;
pub mod awb;
pub mod bloom;
pub mod bloom_cpu;
pub mod denoise;
pub mod dof;
pub mod dof_cpu;
pub mod encode_png;
pub mod exposure;
pub mod exposure_cpu;
pub mod grade;
pub mod grade_cpu;
pub mod hdr_accum;
pub mod local_tonemap;
pub mod motion_blur;
pub mod motion_blur_cpu;
pub mod oidn;
pub mod params;
pub mod photo_cpu;
pub mod sharpen;
pub mod sharpen_cpu;
pub mod svgf;
pub mod svgf_cpu;
pub mod taa;
pub mod taa_cpu;
pub mod tonemap;
pub mod tonemap_cpu;
pub mod upscale_cpu;

pub use denoise::{GiDenoise, GiDenoisePlan};
pub use encode_png::{
    encode_png, encode_png_srgb, encode_png_srgb_with_alpha, encode_png_with_alpha, linear_rgba_to_srgb, linear_to_srgb, write_png_atomic,
    write_png_atomic_overwriting, write_png_atomic_srgb, write_png_atomic_srgb_overwriting, EncodeError,
};
pub use exposure::{ExposureParams, ExposurePass, ExposureReadback, EXPOSURE_SHADER};
pub use local_tonemap::{LocalTonemapPass, LOCAL_TONEMAP_SHADER};
pub use params::{TaaParams, ToneParams, CAPTURE_JITTER_SAMPLES, EXPOSURE_SETTLE_EV, TAA_HALTON_SAMPLES, TONE_MAP_SCALE_DEFAULT};
pub use sharpen::{SharpenInputs, SharpenOutputs, SharpenParams, SharpenPass, SHARPEN_SHADER};
pub use svgf::{SvgfPass, SvgfUniform};
pub use taa::{TaaPass, TAA_SHADER};
pub use tonemap::{TonemapPass, TONEMAP_SHADER};
pub use tonemap_cpu::{aces_hill, dither_lsb, quantize_srgb, srgb_oetf};
