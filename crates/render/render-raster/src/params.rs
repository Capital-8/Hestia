//! Limites de GPU do raster.
//!
//! A escolha desktop × web vem das features `desktop`/`web` (`ARQUITETURA-RUST §2.5`); os
//! números abaixo são anunciados/medidos, não inventados. Todo número não estrutural tem
//! `spec:` no comentário imediatamente acima (check 4 do CI).

// spec: CONTRATO-CENA §7.1.1 — limite de cena reexportado; o efetivo é `min(8.192, maxTextureDimension2D)`.
pub use render_core::params::TEXTURE_MAX_DIM_DESKTOP;
// spec: CONTRATO-CENA §7.1.1 — limite de cena reexportado; o efetivo é `min(teto do preset, 4.096, maxTextureDimension2D)`.
pub use render_core::params::TEXTURE_MAX_DIM_WEB;
// spec: ARQUITETURA-RUST §4.5 / BENCHMARK F1-P1 — canvas de prévia.
pub const PREVIEW_WIDTH: u32 = 1_920;
// spec: ARQUITETURA-RUST §4.5 / BENCHMARK F1-P1 — canvas de prévia.
pub const PREVIEW_HEIGHT: u32 = 1_080;
// spec: ARQUITETURA-RUST §4.5 — escala interna mínima da prévia web.
pub const WEB_PREVIEW_SCALE_MIN: f32 = 0.5;
// spec: ARQUITETURA-RUST §4.5 — escala interna máxima da prévia web.
pub const WEB_PREVIEW_SCALE_MAX: f32 = 1.0;
// spec: ARQUITETURA-RUST §4.5 — working set de GPU alvo no web.
pub const WEB_WORKING_SET_TARGET_MIB: u32 = 256;
// spec: ARQUITETURA-RUST §4.5 — working set de GPU no gate do web.
pub const WEB_WORKING_SET_LIMIT_MIB: u32 = 384;
// spec: ARQUITETURA-RUST §8.1 — VRAM alvo da prévia 1080p no desktop.
pub const PREVIEW_VRAM_TARGET_MB: u32 = 512;
// spec: ARQUITETURA-RUST §8.1 — VRAM no pior caso da prévia 1080p no desktop.
pub const PREVIEW_VRAM_LIMIT_MB: u32 = 1_024;
// spec: SPEC-CAMERA-LENTE §4.2/§4.3 — reverse-Z: a profundidade limpa é o far (`d = 0`).
pub const DEPTH_CLEAR_REVERSE_Z: f32 = 0.0;
// spec: SPEC-POST-AA-LENTE §9.2 — triângulo de tela cheia sem buffer de vértices (3 vértices).
pub const FULLSCREEN_TRIANGLE_VERTICES: u32 = 3;
// spec: PLANO-F2 §2.1 — `gbuffer.material.g`: specular dielétrico padrão (F0 = 0,04 ⇔ specular 0,5).
pub const GBUFFER_SPECULAR_DEFAULT: f32 = 0.5;
// spec: SPEC-CAMERA-LENTE §4.1 — seis planos de frustum em espaço de mundo.
pub const FRUSTUM_PLANE_COUNT: usize = 6;
// spec: CONTRATO-CENA §3.7 — oito cantos de um AABB local.
pub const AABB_CORNER_COUNT: usize = 8;
// spec: SPEC-ATMOSFERA §3 — a irradiância da F1 é um valor médio (1×1), não uma LUT (F3).
pub const SKY_IRRADIANCE_SIDE: u32 = 1;

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn limites_web_sao_mais_conservadores() {
        assert!(TEXTURE_MAX_DIM_WEB <= TEXTURE_MAX_DIM_DESKTOP);
        assert!(WEB_PREVIEW_SCALE_MIN <= WEB_PREVIEW_SCALE_MAX);
        assert!(WEB_WORKING_SET_TARGET_MIB <= WEB_WORKING_SET_LIMIT_MIB);
        assert!(PREVIEW_VRAM_TARGET_MB <= PREVIEW_VRAM_LIMIT_MB);
    }
}
