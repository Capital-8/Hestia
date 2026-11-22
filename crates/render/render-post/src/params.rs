//! Parâmetros do `tonemap`.
//!
//! Subconjunto declarado de `ToneParams` (`SPEC-POST-AA-LENTE §9.3`): a F2.6a faz exposição
//! manual, saturação e vinheta (em linear, antes do ACES) e a escala do ACES Hill; não há
//! auto-exposição (F2.6b), bloom, grade de tint nem aberração. A lista completa é F2/F3 e não
//! vira campo morto aqui.
//!
//! Nenhum número estrutural novo: a exposição vem de `settings.atmosphere.exposure` e as matrizes
//! e o fit do ACES ficam no WGSL (espelho em `tonemap_cpu.rs`), não em constante de cena.

use bytemuck::{Pod, Zeroable};

/// Escala de entrada do ACES Hill (`v = toneMapScale · c`): o `2,0` do original, explícito no uniform.
// spec: SPEC-COLOR-MANAGEMENT §7.2 item 6
pub const TONE_MAP_SCALE_DEFAULT: f32 = 2.0;

/// Uniform do passe de tonemap (16 bytes, `std140`-compatível).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ToneParams {
    /// Multiplicador linear: `1/(1,2·2^EV)` (`SPEC-POST §9.3`); EV maior escurece a cena.
    pub exposure: f32,
    /// 0 = cinza, 1 = original. Aplicada em linear, antes do ACES.
    pub saturation: f32,
    /// 0 = sem vinheta, 1 = escurece os cantos. Aplicada em linear, antes do ACES.
    pub vignette: f32,
    /// Escala de entrada do ACES Hill (default [`TONE_MAP_SCALE_DEFAULT`]).
    pub tone_map_scale: f32,
}

impl ToneParams {
    /// Deriva do settings sem clamp (a validação de `SCHEMAS §1` já recusou fora de faixa).
    #[must_use]
    pub fn from_settings(settings: &render_core::settings::RenderSettings) -> Self {
        let ev = settings.atmosphere.exposure.ev as f32;
        Self {
            // spec: SPEC-POST-AA-LENTE §9.3 — multiplicador linear `1/(1,2·2^EV)` (B5).
            exposure: 1.0 / (1.2 * ev.exp2()),
            saturation: settings.atmosphere.grade.saturation as f32,
            vignette: settings.atmosphere.grade.vignette as f32,
            tone_map_scale: TONE_MAP_SCALE_DEFAULT,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniforme_tem_16_bytes_como_o_shader() {
        // spec: SPEC-POST-AA-LENTE §9.3 — uniform de 16 B (4 × f32), mesmo layout de `struct Tone` no WGSL.
        assert_eq!(std::mem::size_of::<ToneParams>(), 16);
    }

    #[test]
    fn ev_zero_aplica_a_escala_de_1_2_da_spec() {
        let mut settings = render_core::settings::RenderSettings::default();
        settings.atmosphere.exposure.ev = 0.0;
        // spec: SPEC-POST-AA-LENTE §9.3 — EV 0 → 1/(1,2·1) = 0,833… (B5).
        assert!((ToneParams::from_settings(&settings).exposure - 1.0 / 1.2).abs() < 1e-6);
        settings.atmosphere.exposure.ev = 1.0;
        // spec: SPEC-POST-AA-LENTE §9.3 — EV maior escurece: 1/(1,2·2).
        let expected = 1.0 / (1.2 * 2.0);
        assert!((ToneParams::from_settings(&settings).exposure - expected).abs() < 1e-6);
        // spec: SPEC-COLOR-MANAGEMENT §7.2 item 6 — escala do ACES Hill default 2,0 (literal).
        assert_eq!(ToneParams::from_settings(&settings).tone_map_scale, 2.0);
    }
}
