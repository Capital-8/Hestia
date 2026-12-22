//! Referência em CPU do clearcoat e da translucidez/subsurface (`material_ext.rs` + `shaders/material_ext.wgsl`).
//!
//! Mesma matemática, mesma ordem de operações e mesmas constantes do WGSL. Este módulo é o oráculo
//! dos testes literais abaixo; o shader replica as funções [`clearcoat_fresnel`],
//! [`subsurface_transmission`], [`wrap_diffuse`] e [`shade`].
//!
//! ## Unidades e convenções
//! - `diffuse` e `specular` são as parcelas do BRDF base **já multiplicadas pela radiância da luz**;
//!   a difusa ainda **não** leva o cosseno `N·L` (o `shade` aplica).
//! - Os cossenos são de vetores unitários (`N·L`, `N·V`, `N·H`, `V·H`).
//! - `thickness` é a espessura normalizada `t ∈ [0, 1]` da fórmula de `SPEC-MATERIAIS-PBR §5.5`
//!   (0 = sem transmissão, 1 = opaca); a espessura física em metros é convertida pelo chamador.
//! - Saída em radiância linear; nenhum tonemap ou encode aqui.

use crate::brdf::{alpha_from_roughness, f_schlick, v_smith_ggx_correlated};
use crate::material_ext::{CLEARCOAT_ATTENUATION_MIN, CLEARCOAT_F0, SUBSURFACE_NDOTV_EPS};

/// π da normalização de GGX (mesmo valor do WGSL; `std::f32::consts::PI`).
const PI: f32 = std::f32::consts::PI;

/// `D_GGX(N·H, α)` na forma estável `N·H²·α² + (1 − N·H²)`.
///
/// É algebricamente igual a `N·H²·(α²−1)+1`, mas não perde a precisão no polo (`N·H = 1`):
/// com a roughness do clearcoat (`0,005`), a forma clássica arredonda `α² − 1` para `−1` em `f32`
/// e divide por zero. A do lóbulo base (`brdf::d_ggx`) fica como está (mesma matemática, sem o pólo).
#[must_use]
pub fn d_ggx(n_dot_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let n_dot_h2 = n_dot_h * n_dot_h;
    let d = n_dot_h2 * a2 + (1.0 - n_dot_h2);
    a2 / (PI * d * d)
}

/// Amostra de uma luz sobre o material (entradas do `shade`, iguais às do WGSL).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ExtSample {
    /// BRDF difuso do base já iluminado (sem `N·L`), por canal linear.
    pub diffuse: [f32; 3],
    /// BRDF especular GGX do base já iluminado, por canal linear.
    pub specular: [f32; 3],
    /// Radiância da luz, por canal linear (a mesma que já está em `specular`).
    pub light: [f32; 3],
    /// Cosseno entre a normal e a luz.
    pub n_dot_l: f32,
    /// Cosseno entre a normal e a visão.
    pub n_dot_v: f32,
    /// Cosseno entre a normal e o meio-vetor.
    pub n_dot_h: f32,
    /// Cosseno entre a visão e o meio-vetor.
    pub v_dot_h: f32,
}

/// Fresnel do clearcoat: `F_Schlick(V·H, 0,04)` com `V·H` limitado a `[0, 1]`.
#[must_use]
pub fn clearcoat_fresnel(v_dot_h: f32) -> f32 {
    f_schlick(v_dot_h.clamp(0.0, 1.0), CLEARCOAT_F0)
}

/// *Wrap* da difusa de subsurface: `(2 + N·L)/3` limitado a `[0, 1]` (`§5.5`).
#[must_use]
pub fn wrap_diffuse(n_dot_l: f32) -> f32 {
    ((2.0 + n_dot_l) / 3.0).clamp(0.0, 1.0)
}

/// Transmissão dependente de espessura: `T = 1 − exp(ln(1 − t)/max(N·V, ε))` (`§5.5`).
///
/// `t = 0` devolve 0 (sem transmissão), `t = 1` devolve 1 (opaco) sem avaliar `ln(0)`.
#[must_use]
pub fn subsurface_transmission(thickness: f32, n_dot_v: f32) -> f32 {
    let t = thickness.clamp(0.0, 1.0);
    if t <= 0.0 {
        return 0.0;
    }
    if t >= 1.0 {
        return 1.0;
    }
    let nv = n_dot_v.max(SUBSURFACE_NDOTV_EPS);
    1.0 - ((1.0 - t).ln() / nv).exp()
}

/// Avalia o material estendido: BRDF base + clearcoat + subsurface, na ordem do WGSL.
///
/// Com `clearcoat = 0` e `subsurface = 0` devolve `diffuse·max(N·L, 0) + specular` bit a bit
/// (caminho neutro com `return` antecipado, sem tocar nos lóbulos novos).
#[must_use]
pub fn shade(sample: &ExtSample, params: &crate::material_ext::ExtParams) -> [f32; 3] {
    let n_dot_l = sample.n_dot_l;
    let n_dot_v = sample.n_dot_v.max(0.0);
    let clearcoat = params.clearcoat.clamp(0.0, 1.0);
    let subsurface = params.subsurface.clamp(0.0, 1.0);

    let n_dot_l_pos = n_dot_l.max(0.0);
    let mut base = [0.0; 3];
    for (channel, value) in base.iter_mut().enumerate() {
        *value = sample.diffuse[channel] * n_dot_l_pos + sample.specular[channel];
    }
    if clearcoat == 0.0 && subsurface == 0.0 {
        return base;
    }

    // Subsurface: wrap da difusa + transmissão nas faces traseiras; especular zerado atrás.
    let mut diffuse_weight = n_dot_l_pos;
    let mut specular = sample.specular;
    if subsurface > 0.0 {
        let wrap = wrap_diffuse(n_dot_l);
        let transmission = subsurface_transmission(params.thickness, n_dot_v);
        let back = subsurface * transmission * (-n_dot_l).max(0.0);
        diffuse_weight = (n_dot_l_pos + (wrap - n_dot_l_pos) * subsurface + back).min(1.0);
        if n_dot_l < 0.0 {
            specular = [0.0; 3];
        }
    }

    let mut out = [0.0; 3];
    for (channel, value) in out.iter_mut().enumerate() {
        *value = sample.diffuse[channel] * diffuse_weight + specular[channel];
    }

    // Clearcoat: segundo lóbulo GGX somado, base atenuado pela energia que o coat transmite.
    if clearcoat > 0.0 {
        let alpha = alpha_from_roughness(params.clearcoat_roughness);
        let fresnel = clearcoat_fresnel(sample.v_dot_h);
        // Só há lóbulo na face frontal; atrás, o coat não soma (e evita 0/0 em `N·V = 0`).
        let coat = if n_dot_l > 0.0 {
            d_ggx(sample.n_dot_h, alpha) * v_smith_ggx_correlated(n_dot_l_pos, n_dot_v, alpha) * fresnel
        } else {
            0.0
        };
        let attenuation = (1.0 - clearcoat * fresnel).clamp(CLEARCOAT_ATTENUATION_MIN, 1.0);
        for (channel, value) in out.iter_mut().enumerate() {
            *value = *value * attenuation + clearcoat * coat * sample.light[channel];
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::material_ext::{ExtParams, CLEARCOAT_ROUGHNESS_DEFAULT};

    fn close(actual: f32, expected: f32, tol: f32) {
        assert!((actual - expected).abs() <= tol, "{actual} ≠ {expected} (±{tol})");
    }

    fn close3(actual: [f32; 3], expected: [f32; 3], tol: f32) {
        for channel in 0..3 {
            close(actual[channel], expected[channel], tol);
        }
    }

    /// FNV-1a dos bits dos canais (determinismo sem aleatoriedade).
    fn hash3(value: [f32; 3]) -> u64 {
        let mut hash = 0xcbf2_9ce4_8422_2325_u64;
        for channel in value {
            for byte in channel.to_bits().to_le_bytes() {
                hash ^= u64::from(byte);
                hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
            }
        }
        hash
    }

    #[test]
    fn neutro_desligado_devolve_o_brdf_base_bit_a_bit() {
        // difusa 0,25/0,5/0,75 × N·L 0,5 = 0,125/0,25/0,375; + especular 0,125/0/0.
        let sample = ExtSample {
            diffuse: [0.25, 0.5, 0.75],
            specular: [0.125, 0.0, 0.0],
            light: [1.0, 1.0, 1.0],
            n_dot_l: 0.5,
            n_dot_v: 1.0,
            n_dot_h: 1.0,
            v_dot_h: 1.0,
        };
        let params = ExtParams {
            clearcoat: 0.0,
            subsurface: 0.0,
            thickness: 0.0,
            ..ExtParams::default()
        };
        let out = shade(&sample, &params);
        let expected: [f32; 3] = [0.25, 0.25, 0.375];
        for channel in 0..3 {
            assert_eq!(out[channel].to_bits(), expected[channel].to_bits(), "canal {channel}: {out:?}");
        }
    }

    #[test]
    fn fresnel_do_coat_nos_tres_pontos_da_spec() {
        // F0 = 0,04; V·H = 0,5 ⇒ (1−0,5)⁵ = 0,03125 ⇒ 0,04 + 0,96·0,03125 = 0,07.
        close(clearcoat_fresnel(1.0), 0.04, 1e-6);
        close(clearcoat_fresnel(0.5), 0.07, 1e-6);
        close(clearcoat_fresnel(0.0), 1.0, 1e-6);
    }

    #[test]
    fn coat_no_normal_com_roughness_meio_bate_o_valor_a_mao() {
        // r = 0,5 ⇒ α = 0,25; D = 16/π = 5,092958; V = 0,25; F = 0,04 ⇒ lóbulo = 0,05092958.
        let sample = ExtSample {
            diffuse: [0.0; 3],
            specular: [0.0; 3],
            light: [1.0, 1.0, 1.0],
            n_dot_l: 1.0,
            n_dot_v: 1.0,
            n_dot_h: 1.0,
            v_dot_h: 1.0,
        };
        let params = ExtParams {
            clearcoat: 1.0,
            clearcoat_roughness: 0.5,
            ..ExtParams::default()
        };
        close3(shade(&sample, &params), [0.05092958; 3], 1e-6);
    }

    #[test]
    fn atenuacao_do_base_pela_energia_do_coat() {
        // F(0,5) = 0,07 ⇒ base 1 · (1 − 1·0,07) = 0,93; luz nula isola a atenuação.
        let sample = ExtSample {
            diffuse: [0.0; 3],
            specular: [1.0, 1.0, 1.0],
            light: [0.0; 3],
            n_dot_l: 1.0,
            n_dot_v: 1.0,
            n_dot_h: 1.0,
            v_dot_h: 0.5,
        };
        let params = ExtParams {
            clearcoat: 1.0,
            clearcoat_roughness: CLEARCOAT_ROUGHNESS_DEFAULT,
            ..ExtParams::default()
        };
        let out = shade(&sample, &params);
        close3(out, [0.93; 3], 1e-6);
        assert!(out[0] <= 1.0 && out[1] <= 1.0 && out[2] <= 1.0, "coat ampliou o base: {out:?}");
    }

    #[test]
    fn transmissao_subsurface_literais_e_monotona() {
        // N·V = 1 ⇒ T = t; N·V = 0,5 e t = 0,5 ⇒ 1 − exp(2·ln 0,5) = 1 − 0,25 = 0,75.
        close(subsurface_transmission(0.5, 1.0), 0.5, 1e-6);
        close(subsurface_transmission(0.5, 0.5), 0.75, 1e-6);
        close(subsurface_transmission(0.25, 1.0), 0.25, 1e-6);
        close(subsurface_transmission(0.0, 1.0), 0.0, 1e-6);
        close(subsurface_transmission(1.0, 1.0), 1.0, 1e-6);
        assert!(
            subsurface_transmission(0.25, 1.0) < subsurface_transmission(0.5, 1.0),
            "T não cresce com a espessura"
        );
    }

    #[test]
    fn subsurface_wrap_e_transmissao_em_face_traseira() {
        // N·L = −0,5: wrap = 0,5; back = 1 · 0,5 · 0,5 = 0,25; peso = min(0 + 0,5 + 0,25; 1) = 0,75.
        let sample = ExtSample {
            diffuse: [1.0, 1.0, 1.0],
            specular: [0.5, 0.5, 0.5],
            light: [1.0, 1.0, 1.0],
            n_dot_l: -0.5,
            n_dot_v: 1.0,
            n_dot_h: 0.5,
            v_dot_h: 0.5,
        };
        let params = ExtParams {
            clearcoat: 0.0,
            subsurface: 1.0,
            thickness: 0.5,
            ..ExtParams::default()
        };
        close3(shade(&sample, &params), [0.75; 3], 1e-6);
        close(wrap_diffuse(-1.0), 1.0 / 3.0, 1e-6);
        close(wrap_diffuse(0.0), 2.0 / 3.0, 1e-6);
        close(wrap_diffuse(1.0), 1.0, 1e-6);
    }

    #[test]
    fn limites_numericos_e_determinismo() {
        // Bordas: N·V = 0 usa o piso ε (T → 1); N·L = 0 não gera lóbulo de coat.
        close(subsurface_transmission(0.5, 0.0), 1.0, 1e-4);
        // Polo do GGX: α = 0,005² = 2,5e-5 ⇒ D(1) = 1/(π·α²) = 5,092958e8 (finito, não 0/0).
        let alpha = alpha_from_roughness(CLEARCOAT_ROUGHNESS_DEFAULT);
        let d = d_ggx(1.0, alpha);
        assert!(d.is_finite(), "D_GGX no polo virou {d}");
        close(d, 5.092_958e8, 100.0);
        let edge = ExtSample {
            diffuse: [0.0; 3],
            specular: [1.0, 1.0, 1.0],
            light: [1.0, 1.0, 1.0],
            n_dot_l: 0.0,
            n_dot_v: 0.0,
            n_dot_h: 1.0,
            v_dot_h: 1.0,
        };
        let params = ExtParams {
            clearcoat: 1.0,
            clearcoat_roughness: CLEARCOAT_ROUGHNESS_DEFAULT,
            ..ExtParams::default()
        };
        let out = shade(&edge, &params);
        close3(out, [0.96; 3], 1e-6);

        // Determinismo: 3 execuções do mesmo caso dão o mesmo resultado e o mesmo hash.
        let sample = ExtSample {
            diffuse: [0.3, 0.5, 0.7],
            specular: [0.2, 0.1, 0.05],
            light: [2.0, 1.5, 1.0],
            n_dot_l: 0.8,
            n_dot_v: 0.7,
            n_dot_h: 0.9,
            v_dot_h: 0.85,
        };
        let params = ExtParams {
            clearcoat: 0.6,
            clearcoat_roughness: 0.2,
            subsurface: 0.4,
            thickness: 0.3,
        };
        let first = shade(&sample, &params);
        for _ in 0..2 {
            let again = shade(&sample, &params);
            assert_eq!(hash3(again), hash3(first), "hash instável entre execuções");
            for channel in 0..3 {
                assert_eq!(again[channel].to_bits(), first[channel].to_bits(), "canal {channel} instável");
            }
        }
        assert!(
            first.iter().all(|value| value.is_finite() && *value >= 0.0),
            "saída fora dos limites: {first:?}"
        );
    }

    #[test]
    fn screen_wgsl_passa_irradiancia_no_shade_ext_sem_autoiluminacao_noturna() {
        let src = include_str!("shaders/screen.wgsl");
        assert!(
            src.contains("shade_ext(\n            diffuse * sun_light_no_ndotl,"),
            "sol deve multiplicar diffuse por sun_light_no_ndotl antes de shade_ext"
        );
        assert!(
            src.contains("shade_ext(\n                                diffuse * incident_no_ndotl,"),
            "luz artificial deve multiplicar diffuse por incident_no_ndotl antes de shade_ext"
        );
    }
}
