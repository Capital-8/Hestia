//! Parâmetros do `tonemap`.
//!
//! Subconjunto declarado de `ToneParams` (`SPEC-POST-AA-LENTE §9.3`): exposição (manual ou a
//! medida pelo passe `exposure`, F2.6b), saturação e vinheta (em linear, antes do ACES) e a escala
//! do ACES Hill; não há bloom, grade de tint nem aberração. A lista completa é F2/F3 e não vira
//! campo morto aqui.
//!
//! Nenhum número estrutural novo: a exposição vem de `settings.atmosphere.exposure` e as matrizes
//! e o fit do ACES ficam no WGSL (espelho em `tonemap_cpu.rs`), não em constante de cena.

use bytemuck::{Pod, Zeroable};

/// Escala de entrada do ACES Hill (`v = toneMapScale · c`): o `2,0` do original, explícito no uniform.
// spec: SPEC-COLOR-MANAGEMENT §7.2 item 6
pub const TONE_MAP_SCALE_DEFAULT: f32 = 2.0;

/// Calibração da exposição `1/(1,2·2^EV)` (manual e automática).
// spec: SPEC-POST-AA-LENTE §9.3 — fator 1,2 (B5); SPEC-ATMOSFERA-V2 §5.2 — mesma `1/(1,2·2^EV)`.
pub const EXPOSURE_CALIBRATION: f32 = 1.2;

/// Bins do histograma de luminância do passe `exposure`.
// spec: SPEC-ATMOSFERA-V2 §5.2 — histograma de 64 bins (0,52 stop por bin).
pub const HIST_BINS: usize = 64;

/// Escala de `bin(u)`: `u = log2(L)·0,03 + 0,556`; `bin = floor(64·u)`, com faixa 2^-18,5 … 2^14,8.
// spec: SPEC-ATMOSFERA-V2 §5.2 — `bin(u)`: u = log2(L)·0,03 + 0,556.
pub const HIST_LOG2_SCALE: f32 = 0.03;

/// Deslocamento de `bin(u)` (ver [`HIST_LOG2_SCALE`]).
// spec: SPEC-ATMOSFERA-V2 §5.2 — `bin(u)`: offset 0,556.
pub const HIST_LOG2_OFFSET: f32 = 0.556;

/// Percentil baixo da média log: a média é entre P40 e P99,5 (ficha F2.6b).
// spec: SPEC-ATMOSFERA-V2 §5.2 — média entre os percentis 0,40 e 0,995 (baixo).
pub const EXPOSURE_PCT_LOW: f32 = 0.40;

/// Percentil alto da média log (ver [`EXPOSURE_PCT_LOW`]).
// spec: SPEC-ATMOSFERA-V2 §5.2 — média entre os percentis 0,40 e 0,995 (alto).
pub const EXPOSURE_PCT_HIGH: f32 = 0.995;

/// Assimetria da adaptação: se a cena clareia (exposição-alvo menor), a retenção vira `a^3,75`.
// spec: SPEC-ATMOSFERA-V2 §5.2 — `a ← a^3,75` quando o alvo escurece a exposição (olho mais lento ao clarear).
pub const EXPOSURE_ASYMMETRY: f32 = 3.75;

/// Passo de tempo da adaptação: 60 fps fixos, sem relógio (determinismo, rule 10).
// spec: PLANO-F2 §2.6 — EV converge em ≤ 60 frames a 60 fps (alvo da prévia).
pub const EXPOSURE_FRAME_DT_S: f32 = 1.0 / 60.0;

/// Desvio de calibração do alvo automático, em stops: o alvo efetivo é `target·2^(offset)`.
/// Fonte: calibração contra a exposição manual EV 0 nas cenas REF-praca sol-baixo (17h30) e sol-alto
/// (12h), ficha F2.6b. A spec pede alvo 18 % cinza (`SPEC-ATMOSFERA-V2 §5.2`, `SCHEMAS`), que mede a
/// média log com o chão ao sol e dá exposição ~1,9 stop abaixo da manual nessa cena. O céu não é a
/// causa (medido: excluí-lo deixa a cena ensolarada ainda mais clara na medição).
// fonte: calibração F2.6b (relatório) — desvio de SPEC-ATMOSFERA-V2 §5.2 (alvo 18 %), justificado pela medição.
pub const EXPOSURE_KEY_OFFSET_STOPS: f32 = 1.34;

/// Limite de EV da compensação e do teto do multiplicador (faixa de `atmosphere.exposure.ev`).
// spec: SCHEMAS (tabela `atmosphere.exposure`): ev em −5…+5.
pub const EXPOSURE_EV_LIMIT: f32 = 5.0;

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
            exposure: 1.0 / (EXPOSURE_CALIBRATION * ev.exp2()),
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
