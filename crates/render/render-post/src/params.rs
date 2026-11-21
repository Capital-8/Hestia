//! Formato e limites de saída da imagem.
//!
//! Números de `ARQUITETURA-RUST §4.3`/§9 #7 e `PLANO-F1 §1.2`: a captura re-renderiza na
//! resolução pedida e o still de fumaça da F1 é 1920×1080 com 32 amostras. Todo número não
//! estrutural tem `spec:` no comentário imediatamente acima (check 4 do CI).

// spec: ARQUITETURA-RUST §4.3 — lado máximo do still no desktop.
pub const STILL_MAX_SIDE_DESKTOP: u32 = 8_192;
// spec: ARQUITETURA-RUST §4.3 — lado máximo do still no web v1.
pub const STILL_MAX_SIDE_WEB: u32 = 4_096;
// spec: ARQUITETURA-RUST §4.3 — teto de pixels do still no desktop.
pub const STILL_MAX_PIXELS_DESKTOP: u64 = 64_000_000;
// spec: ARQUITETURA-RUST §4.3/§4.4 — teto de pixels do still no web v1.
pub const STILL_MAX_PIXELS_WEB: u64 = 32_000_000;
// spec: ARQUITETURA-RUST §9 #7 / PLANO-F1 §1.2 — resolução do still de fumaça da F1.
pub const STILL_SMOKE_WIDTH: u32 = 1_920;
// spec: ARQUITETURA-RUST §9 #7 / PLANO-F1 §1.2 — resolução do still de fumaça da F1.
pub const STILL_SMOKE_HEIGHT: u32 = 1_080;
// spec: ARQUITETURA-RUST §9 #7 — amostras do still de fumaça (`1` não é valor válido, C21).
pub const STILL_SMOKE_SAMPLES: u32 = 32;
// spec: ARQUITETURA-RUST §3.9 / PROTOCOLO §3.11 — PNG do still é 8-bit sRGB.
pub const PNG_BIT_DEPTH: u8 = 8;

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn fumaca_cabe_no_teto_web_e_no_desktop() {
        let pixels = u64::from(STILL_SMOKE_WIDTH) * u64::from(STILL_SMOKE_HEIGHT);
        assert!(pixels <= STILL_MAX_PIXELS_WEB);
        assert!(STILL_MAX_PIXELS_WEB <= STILL_MAX_PIXELS_DESKTOP);
        assert!(STILL_SMOKE_WIDTH <= STILL_MAX_SIDE_WEB);
        assert_eq!(PNG_BIT_DEPTH, 8);
    }
}
