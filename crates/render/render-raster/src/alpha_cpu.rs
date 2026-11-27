//! Matemática e ordenação determinística em CPU do passe transparente (`alpha-pass`, W47).
//!
//! Espelho puro de `shaders/alpha.wgsl` (sem GPU/wgpu) para testes unitários de conservação de
//! energia, Fresnel em lâmina fina, fosco por rugosidade, tingimento colorido e ordenação de trás
//! para frente.

use std::cmp::Ordering;

use crate::params::{GLASS_F0_DIELECTRIC, GLASS_FROST_HIGH, GLASS_FROST_LOW, GLASS_FROST_TRANSMIT_CUT, ROUGHNESS_FLOOR};

/// Um draw transparente pronto para ordenação de trás para frente no passe `alpha-pass`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TransparentDrawRef {
    pub entity_index: usize,
    pub draw_index: usize,
    pub material: u32,
    pub double_sided: bool,
    /// Distância quadrada da câmera ao centro do AABB da entidade (m²).
    pub dist2: f32,
}

/// Ordena draws transparentes do mais distante ao mais próximo (`b.dist2` → `a.dist2`).
/// Empates determinísticos por `(entity_index, draw_index)`.
pub fn sort_transparent_draws(draws: &mut [TransparentDrawRef]) {
    draws.sort_by(|a, b| match b.dist2.total_cmp(&a.dist2) {
        Ordering::Equal => a.entity_index.cmp(&b.entity_index).then_with(|| a.draw_index.cmp(&b.draw_index)),
        ord => ord,
    });
}

/// Refletância efetiva de lâmina fina (duas interfaces paralelas ar↔vidro sem absorção múltipla):
/// `F1 = F0 + (1 − F0)·(1 − N·V)^5`, `F_slab = 2·F1 / (1 + F1)`. Espelho de `alpha.wgsl`.
#[must_use]
pub fn thin_slab_fresnel(n_dot_v: f32, f0: f32) -> f32 {
    let f0 = f0.clamp(0.0, 1.0);
    let x = 1.0 - n_dot_v.clamp(0.0, 1.0);
    let f1 = f0 + (1.0 - f0) * x.powi(5);
    let denom = 1.0 + f1;
    if denom <= 0.0 {
        return 0.0;
    }
    (2.0 * f1 / denom).clamp(0.0, 1.0)
}

/// Rugosidade efetiva para amostragem do reflexo ambiental no vidro (`r²` com piso `ROUGHNESS_FLOOR`):
/// vidros polidos (`gloss ≥ 0,65`, `r ≤ 0,35`) mantêm reflexo nítido do céu; vidros jateados borram.
#[must_use]
pub fn glass_reflection_roughness(roughness: f32) -> f32 {
    let r = roughness.clamp(ROUGHNESS_FLOOR, 1.0);
    (r * r).clamp(ROUGHNESS_FLOOR, 1.0)
}

/// Fator de jateamento/fosco `[0, 1]` derivado da rugosidade (`smoothstep` entre
/// `GLASS_FROST_LOW` e `GLASS_FROST_HIGH`). Espelho de `alpha.wgsl`.
#[must_use]
pub fn glass_frost(roughness: f32) -> f32 {
    let span = (GLASS_FROST_HIGH - GLASS_FROST_LOW).max(1e-5);
    let t = ((roughness - GLASS_FROST_LOW) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Transmitância espectral (RGB em `[0, 1]`): conserva energia `(1 − F_slab)`, atenua pelo
/// fosco (`1 − frost·0,85`) e aplica tingimento proporcional à `opacity`:
/// `T = (1 − F_slab)·(1 − frost·CUT)·mix(1, albedo, opacity)`.
#[must_use]
pub fn glass_transmittance(albedo: [f32; 3], opacity: f32, frost: f32, f_slab: f32) -> [f32; 3] {
    let op = opacity.clamp(0.0, 1.0);
    let frost = frost.clamp(0.0, 1.0);
    let f_slab = f_slab.clamp(0.0, 1.0);
    let pass = (1.0 - f_slab) * (1.0 - frost * GLASS_FROST_TRANSMIT_CUT);
    [
        (pass * (1.0 - op + op * albedo[0].clamp(0.0, 1.0))).clamp(0.0, 1.0),
        (pass * (1.0 - op + op * albedo[1].clamp(0.0, 1.0))).clamp(0.0, 1.0),
        (pass * (1.0 - op + op * albedo[2].clamp(0.0, 1.0))).clamp(0.0, 1.0),
    ]
}

/// Refletância normal padrão de vidro arquitetônico dielétrico em lâmina fina (`F0 = 0,04`).
#[must_use]
pub fn default_glass_normal_fresnel() -> f32 {
    thin_slab_fresnel(1.0, GLASS_F0_DIELECTRIC)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresnel_lamina_fina_respeita_incidencia_normal_e_rasante() {
        let f_normal = thin_slab_fresnel(1.0, GLASS_F0_DIELECTRIC);
        // 2 * 0.04 / 1.04 = 0.076923
        assert!((f_normal - 0.076_923).abs() < 1e-5, "normal = {f_normal}");
        let f_grazing = thin_slab_fresnel(0.0, GLASS_F0_DIELECTRIC);
        assert!((f_grazing - 1.0).abs() < 1e-6, "rasante = {f_grazing}");
        let f_mid = thin_slab_fresnel(0.3, GLASS_F0_DIELECTRIC);
        assert!(f_mid > f_normal && f_mid < f_grazing);
    }

    #[test]
    fn transmitancia_conserva_energia_e_tinge_canais() {
        let f_slab = thin_slab_fresnel(1.0, GLASS_F0_DIELECTRIC);
        // Vidro azulado claro (`#a9d6e5` aprox. linear [0.40, 0.67, 0.78], opacity 0.35).
        let t_blue = glass_transmittance([0.40, 0.67, 0.78], 0.35, 0.0, f_slab);
        assert!(t_blue[2] > t_blue[1] && t_blue[1] > t_blue[0], "tingimento azulado: {t_blue:?}");
        for c in t_blue {
            assert!(c > 0.0 && c + f_slab <= 1.0 + 1e-5, "conservação violada: {c} + {f_slab}");
        }
        // Vidro fumê mais opaco transmite bem menos que o claro.
        let t_smoke = glass_transmittance([0.08, 0.09, 0.10], 0.75, 0.0, f_slab);
        assert!(t_smoke[0] < t_blue[0] * 0.5, "fumê={t_smoke:?} vs claro={t_blue:?}");
        // Vidro jateado reduz fortemente a transmissão direta.
        let frost = glass_frost(0.95);
        assert!((frost - 1.0).abs() < 1e-6);
        let t_frosted = glass_transmittance([0.9, 0.9, 0.9], 0.35, frost, f_slab);
        assert!(t_frosted[0] < 0.2, "fosco deve atenuar imagem atrás: {t_frosted:?}");
    }

    #[test]
    fn ordenacao_tras_para_frente_e_deterministica_em_empates() {
        let mut list = vec![
            TransparentDrawRef {
                entity_index: 2,
                draw_index: 0,
                material: 1,
                double_sided: false,
                dist2: 10.0,
            },
            TransparentDrawRef {
                entity_index: 0,
                draw_index: 1,
                material: 2,
                double_sided: false,
                dist2: 10.0,
            },
            TransparentDrawRef {
                entity_index: 1,
                draw_index: 0,
                material: 3,
                double_sided: true,
                dist2: 50.0,
            },
            TransparentDrawRef {
                entity_index: 3,
                draw_index: 0,
                material: 4,
                double_sided: false,
                dist2: 2.0,
            },
        ];
        sort_transparent_draws(&mut list);
        let ids: Vec<(usize, usize)> = list.iter().map(|d| (d.entity_index, d.draw_index)).collect();
        assert_eq!(ids, vec![(1, 0), (0, 1), (2, 0), (3, 0)]);
    }
}
