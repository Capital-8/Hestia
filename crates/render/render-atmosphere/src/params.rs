//! Orçamentos e amostragem da atmosfera por preset.
//!
//! Valores de `SCHEMAS §3.2`, a tabela única de comportamento por preset. A F1 não
//! implementa a atmosfera física (F3); estes parâmetros existem para o frame graph e o
//! orçamento não nascerem com número solto. Todo número não estrutural tem `spec:` no
//! comentário imediatamente acima (check 4 do CI).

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
