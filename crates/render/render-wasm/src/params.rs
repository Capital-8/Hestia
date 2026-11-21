//! Parâmetros exclusivos do worker web.
//!
//! O que é limite de saída fica em `render-post`; o que é limite de GPU fica em
//! `render-raster`. Aqui só entra o que a casca web escolhe. Todo número não estrutural tem
//! `spec:` no comentário imediatamente acima.

// spec: ARQUITETURA-RUST §4.5 — canvas da prévia web com DPR fixado em 1,0.
pub const WEB_DEVICE_PIXEL_RATIO: f32 = 1.0;
// spec: ARQUITETURA-RUST §4.5 — no máximo 2 uploads de textura por frame.
pub const WEB_TEXTURE_UPLOADS_PER_FRAME: u32 = 2;

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn dpr_e_uploads_do_contrato_web() {
        assert_eq!(WEB_DEVICE_PIXEL_RATIO, 1.0);
        assert_eq!(WEB_TEXTURE_UPLOADS_PER_FRAME, 2);
    }
}
