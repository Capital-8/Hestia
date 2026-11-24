//! Orçamentos e amostragem da atmosfera por preset.
//!
//! Valores de `SCHEMAS §3.2`, a tabela única de comportamento por preset. A F1 não
//! implementa a atmosfera física (F3); estes parâmetros existem para o frame graph e o
//! orçamento não nascerem com número solto. Todo número não estrutural tem `spec:` no
//! comentário imediatamente acima (check 4 do CI).
//!
//! A E6b traz também as constantes físicas do céu em GPU para cá (mesmos literais de
//! `bruneton_cpu`); `gpu_params.rs` as reexporta e o teste de naga confere os literais do WGSL
//! contra elas.

// spec: SPEC-ATMOSFERA-V2 §2.1 — raio do planeta (km).
pub const R_BOTTOM_KM: f32 = 6360.0;
// spec: SPEC-ATMOSFERA-V2 §2.1 — raio do topo da atmosfera (km), 60 km de altitude.
pub const R_TOP_KM: f32 = 6420.0;
// spec: SPEC-ATMOSFERA-V2 §1.2 — altitude dos olhos usada no céu (km).
pub const EYE_ALTITUDE_KM: f32 = 0.05;
// spec: SPEC-ATMOSFERA-V2 §2.1 — espalhamento Rayleigh por canal R, G, B (km⁻¹).
pub const BETA_RAYLEIGH_KM: [f32; 3] = [0.005_802, 0.013_558, 0.033_100];
// spec: SPEC-ATMOSFERA-V2 §2.1 — escala de altura Rayleigh (km).
pub const H_RAYLEIGH_KM: f32 = 8.0;
// spec: SPEC-ATMOSFERA-V2 §2.1 — espalhamento Mie, cinza (km⁻¹).
pub const BETA_MIE_SCATTER_KM: f32 = 0.003_996;
// spec: SPEC-ATMOSFERA-V2 §2.1 — extinção Mie = espalhamento + absorção, cinza (km⁻¹).
pub const BETA_MIE_EXTINCTION_KM: f32 = 0.004_440;
// spec: SPEC-ATMOSFERA-V2 §2.1 — escala de altura Mie (km).
pub const H_MIE_KM: f32 = 1.2;
// spec: SPEC-ATMOSFERA-V2 §2.2 — anisotropia Mie (Cornette–Shanks).
pub const G_MIE: f32 = 0.8;
// spec: SPEC-ATMOSFERA-V2 §2.1 — absorção do ozônio no pico da tenda, por canal (km⁻¹).
pub const BETA_OZONE_KM: [f32; 3] = [0.000_650, 0.001_881, 0.000_085];
// spec: SPEC-ATMOSFERA-V2 §2.1 — irradiância solar RGB relativa (`I_sol`).
pub const SOLAR_IRRADIANCE_RGB: [f32; 3] = [1.474, 1.8504, 1.91198];
// fonte: iluminância fotópica do sol no topo da atmosfera, ≈ 127 500 lx (ficha E6a; ASTM E490).
pub const SUN_TOA_ILLUMINANCE_LUX: f32 = 127_500.0;
// ficha E6a §4 — raio angular do disco solar (graus).
pub const SUN_RADIUS_DEG: f32 = 0.2665;
// spec: SPEC-ATMOSFERA-V2 §2.1 — raio angular do sol usado no terminador (rad).
pub const SUN_RADIUS_TERMINATOR_RAD: f32 = 0.004_675;
// spec: SPEC-ATMOSFERA-V2 §2.1 — limite inferior de μ_s da LUT de espalhamento.
pub const MU_S_MIN: f32 = -0.207_912;
// spec: SPEC-ATMOSFERA-V2 §2.1 — albedo do solo (cinza).
pub const ALBEDO_SOLO: f32 = 0.1;

// spec: SCHEMAS §3.2 — orçamento de atmosfera @1080p no preset `draft`.
pub const ATMOSPHERE_BUDGET_DRAFT_MS: f32 = 3.0;
// spec: SCHEMAS §3.2 — orçamento de atmosfera @1080p no preset `medium`.
pub const ATMOSPHERE_BUDGET_MEDIUM_MS: f32 = 5.0;
// spec: SCHEMAS §3.2 — orçamento de atmosfera @1080p no preset `high` (gate da F3).
pub const ATMOSPHERE_BUDGET_HIGH_MS: f32 = 6.0;
// spec: SCHEMAS §3.2 — orçamento de atmosfera @1080p no preset `ultra`.
pub const ATMOSPHERE_BUDGET_ULTRA_MS: f32 = 6.0;
// spec: SCHEMAS §3.2 — orçamento de atmosfera @1080p no preset `capture` (still).
pub const ATMOSPHERE_BUDGET_CAPTURE_MS: f32 = 7.0;
// spec: SCHEMAS §3.2 — passos de nuvem no preset `draft`.
pub const CLOUD_STEPS_DRAFT: u32 = 24;
// spec: SCHEMAS §3.2 — passos de nuvem no preset `medium`.
pub const CLOUD_STEPS_MEDIUM: u32 = 48;
// spec: SCHEMAS §3.2 — passos de nuvem no preset `high`.
pub const CLOUD_STEPS_HIGH: u32 = 96;
// spec: SCHEMAS §3.2 — passos de nuvem nos presets `ultra` e `capture`.
pub const CLOUD_STEPS_MAX: u32 = 160;
// spec: SCHEMAS §3.2 — passos de luz no preset `draft`.
pub const LIGHT_STEPS_DRAFT: u32 = 4;
// spec: SCHEMAS §3.2 — passos de luz no preset `medium`.
pub const LIGHT_STEPS_MEDIUM: u32 = 8;
// spec: SCHEMAS §3.2 — passos de luz no preset `high`.
pub const LIGHT_STEPS_HIGH: u32 = 12;
// spec: SCHEMAS §3.2 — passos de luz nos presets `ultra` e `capture`.
pub const LIGHT_STEPS_MAX: u32 = 16;
// spec: SCHEMAS §3.2 — passos de névoa no preset `draft`.
pub const FOG_STEPS_DRAFT: u32 = 8;
// spec: SCHEMAS §3.2 — passos de névoa no preset `medium`.
pub const FOG_STEPS_MEDIUM: u32 = 16;
// spec: SCHEMAS §3.2 — passos de névoa no preset `high`.
pub const FOG_STEPS_HIGH: u32 = 32;
// spec: SCHEMAS §3.2 — passos de névoa nos presets `ultra` e `capture`.
pub const FOG_STEPS_MAX: u32 = 64;

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn passos_crescem_com_o_preset() {
        assert!(CLOUD_STEPS_DRAFT < CLOUD_STEPS_MEDIUM);
        assert!(CLOUD_STEPS_MEDIUM < CLOUD_STEPS_HIGH);
        assert!(CLOUD_STEPS_HIGH <= CLOUD_STEPS_MAX);
        assert!(LIGHT_STEPS_DRAFT < LIGHT_STEPS_MEDIUM);
        assert!(LIGHT_STEPS_MEDIUM < LIGHT_STEPS_HIGH);
        assert!(LIGHT_STEPS_HIGH <= LIGHT_STEPS_MAX);
        assert!(FOG_STEPS_DRAFT < FOG_STEPS_MEDIUM);
        assert!(FOG_STEPS_MEDIUM < FOG_STEPS_HIGH);
        assert!(FOG_STEPS_HIGH <= FOG_STEPS_MAX);
    }
}
