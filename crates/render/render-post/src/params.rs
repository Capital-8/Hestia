//! Parâmetros do `tonemap`.
//!
//! Subconjunto declarado de `ToneParams` (`SPEC-POST-AA-LENTE §9.3`): a F1 não faz exposição
//! automática, bloom, grade nem aberração; só exposição manual, saturação e vinheta. A lista
//! completa é F2/F3 e não vira campo morto aqui.
//!
//! Nenhum número estrutural novo: a exposição vem de `settings.atmosphere.exposure` e os pesos
//! do ACES ficam no WGSL, não em constante Rust.

use bytemuck::{Pod, Zeroable};

/// Uniform do passe de tonemap (16 bytes, `std140`-compatível).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ToneParams {
    /// Multiplicador linear: `1/(1,2·2^EV)` (`SPEC-POST §9.3`); EV maior escurece a cena.
    pub exposure: f32,
    /// 0 = cinza, 1 = original.
    pub saturation: f32,
    /// 0 = sem vinheta, 1 = escurece os cantos.
    pub vignette: f32,
    pub _pad: f32,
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
            _pad: 0.0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
    }
}
