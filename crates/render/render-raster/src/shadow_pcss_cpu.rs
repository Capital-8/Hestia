//! Espelho em CPU e funções puras do PCSS das sombras do sol (`screen.wgsl::cascade_visibility`).
//!
//! Mantém o modelo físico de penumbra por bloqueador ponderado (`contact hardening`), tamanho
//! angular do disco solar, seleção de passos do filtro e rotação temporal por quadro para o TAA.

use std::f32::consts::{PI, TAU};

use crate::params::{SHADOW_BLOCKER_DIST_WEIGHT, SHADOW_CONTACT_FAST_TEXELS, SHADOW_PCSS_MAX_FILTER_TAPS};

/// Razão áurea em `[0, 1)` para avançar a rotação do disco de Vogel entre quadros consecutivos.
pub const SHADOW_TEMPORAL_PHI_FRAC: f32 = 0.618_034;

/// `tan(θ/2)` para um disco solar de diâmetro angular `angular_diameter_deg` (ex.: ~0,53° ≈ 0,004625).
#[must_use]
pub fn sun_angular_tan(angular_diameter_deg: f32) -> f32 {
    if !angular_diameter_deg.is_finite() || angular_diameter_deg <= 0.0 {
        return 0.0;
    }
    let half_rad = angular_diameter_deg.clamp(0.0, 89.0) * (PI / 360.0);
    half_rad.tan()
}

/// Peso radial de uma amostra bloqueadora a distância normalizada `u_norm` ∈ `[0, 1]` na busca PCSS.
///
/// Amostras próximas do centro prevalecem sobre oclusores distantes para manter contato nítido.
#[must_use]
pub fn blocker_tap_weight(u_norm: f32) -> f32 {
    if !u_norm.is_finite() {
        return 0.0;
    }
    let u = u_norm.clamp(0.0, 1.0);
    1.0 / (1.0 + SHADOW_BLOCKER_DIST_WEIGHT * u * u)
}

/// Raio físico da penumbra (m) a partir da separação média bloqueador–receptor e de `tan θ` do sol.
#[must_use]
pub fn pcss_penumbra_m(mean_gap_m: f32, light_tan: f32, contact_hardening: f32) -> f32 {
    if !mean_gap_m.is_finite() || !light_tan.is_finite() || !contact_hardening.is_finite() {
        return 0.0;
    }
    mean_gap_m.max(0.0) * light_tan.max(0.0) * contact_hardening.max(0.0)
}

/// Raio da penumbra em texels da cascata, limitado a `[min_texels, max_texels]`.
#[must_use]
pub fn pcss_penumbra_texels(penumbra_m: f32, texel_world: f32, min_texels: f32, max_texels: f32) -> f32 {
    let lo = min_texels.max(0.0);
    let hi = max_texels.max(lo);
    if !penumbra_m.is_finite() || !texel_world.is_finite() || texel_world <= 0.0 {
        return lo;
    }
    (penumbra_m.max(0.0) / texel_world).clamp(lo, hi)
}

/// Número efetivo de amostras na busca de bloqueadores do PCSS conforme o raio de busca.
#[must_use]
pub fn pcss_blocker_steps(base_taps: u32, search_texels: f32) -> u32 {
    if base_taps == 0 {
        return 0;
    }
    if search_texels > 6.0 {
        base_taps.saturating_add(4).min(16)
    } else {
        base_taps
    }
}

/// Número efetivo de amostras no filtro PCSS; colapsa para 1 tap no contato nítido e evita explosão.
#[must_use]
pub fn pcss_filter_steps(base_taps: u32, penumbra_texels: f32) -> u32 {
    if base_taps == 0 {
        return 0;
    }
    if penumbra_texels <= SHADOW_CONTACT_FAST_TEXELS {
        return 1;
    }
    if penumbra_texels <= 1.5 {
        return base_taps.min(SHADOW_PCSS_MAX_FILTER_TAPS);
    }
    if penumbra_texels <= 6.0 {
        return base_taps.saturating_add(4).min(SHADOW_PCSS_MAX_FILTER_TAPS);
    }
    base_taps.saturating_add(8).min(SHADOW_PCSS_MAX_FILTER_TAPS)
}

/// Rotação angular (rad) da espiral de Vogel por pixel e quadro temporal (`0` = determinístico).
#[must_use]
pub fn temporal_rotation_rad(pixel_ign: f32, frame_index: u32) -> f32 {
    let base = if pixel_ign.is_finite() { pixel_ign.rem_euclid(1.0) } else { 0.0 };
    if frame_index == 0 {
        return base * TAU;
    }
    let temporal = (frame_index as f32 * SHADOW_TEMPORAL_PHI_FRAC).fract();
    (base + temporal).fract() * TAU
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::{SHADOW_PENUMBRA_MAX_TEXELS, SHADOW_PENUMBRA_MIN_TEXELS};

    #[test]
    fn tamanho_angular_do_sol_bate_com_meio_grau() {
        let tan_053 = sun_angular_tan(0.53);
        assert!((tan_053 - 0.004_625).abs() < 1e-4, "tan(0,53°/2) = {tan_053}");
        assert!(sun_angular_tan(0.53) < sun_angular_tan(2.0));
        assert!(sun_angular_tan(0.0) == 0.0);
        assert!(sun_angular_tan(f32::NAN) == 0.0);
    }

    #[test]
    fn peso_de_bloqueador_favorece_centro_e_decai_monotonicamente() {
        let center = blocker_tap_weight(0.0);
        let mid = blocker_tap_weight(0.5);
        let edge = blocker_tap_weight(1.0);
        assert!((center - 1.0).abs() < 1e-6);
        assert!(mid > edge && edge > 0.0);
        assert!((edge - 0.25).abs() < 1e-6);
    }

    #[test]
    fn contact_hardening_cresce_do_contato_nitido_ate_penumbra_suave() {
        let tan_sun = 0.0275; // light_tan(sharpness = 0.5)
        let texel = 0.02;
        let gap_contato = 0.0;
        let gap_proximo = 0.5;
        let gap_distante = 4.0;

        let p0 = pcss_penumbra_texels(
            pcss_penumbra_m(gap_contato, tan_sun, 1.0),
            texel,
            SHADOW_PENUMBRA_MIN_TEXELS,
            SHADOW_PENUMBRA_MAX_TEXELS,
        );
        let p1 = pcss_penumbra_texels(
            pcss_penumbra_m(gap_proximo, tan_sun, 1.0),
            texel,
            SHADOW_PENUMBRA_MIN_TEXELS,
            SHADOW_PENUMBRA_MAX_TEXELS,
        );
        let p2 = pcss_penumbra_texels(
            pcss_penumbra_m(gap_distante, tan_sun, 1.0),
            texel,
            SHADOW_PENUMBRA_MIN_TEXELS,
            SHADOW_PENUMBRA_MAX_TEXELS,
        );

        assert!((p0 - SHADOW_PENUMBRA_MIN_TEXELS).abs() < 1e-6);
        assert!(p0 < p1 && p1 < p2, "p0={p0}, p1={p1}, p2={p2}");
        assert_eq!(pcss_filter_steps(8, p0), 1, "contato nítido colapsa para 1 bilinear");
        assert!(pcss_filter_steps(8, p2) >= 8);
    }

    #[test]
    fn passos_do_filtro_escalam_sem_explodir_e_captura_usa_mais() {
        assert_eq!(pcss_filter_steps(0, 5.0), 0);
        assert_eq!(pcss_filter_steps(8, 0.25), 1);
        assert_eq!(pcss_filter_steps(8, 1.2), 8);
        assert_eq!(pcss_filter_steps(8, 4.0), 12);
        assert_eq!(pcss_filter_steps(8, 12.0), 16);
        assert_eq!(pcss_filter_steps(24, 12.0), 32);
        assert_eq!(pcss_blocker_steps(8, 4.0), 8);
        assert_eq!(pcss_blocker_steps(8, 10.0), 12);
    }

    #[test]
    fn rotacao_temporal_varia_entre_quadros_e_mantem_determinismo_em_zero() {
        let ign = 0.37;
        assert!((temporal_rotation_rad(ign, 0) - ign * TAU).abs() < 1e-6);
        let r1 = temporal_rotation_rad(ign, 1);
        let r2 = temporal_rotation_rad(ign, 2);
        let r3 = temporal_rotation_rad(ign, 3);
        assert!((r1 - r2).abs() > 0.1 && (r2 - r3).abs() > 0.1 && (r1 - r3).abs() > 0.1);
        assert!((0.0..TAU).contains(&r1));
        assert!((0.0..TAU).contains(&r2));
    }
}
