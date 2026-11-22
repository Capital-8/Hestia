//! Espelho CPU do BRDF direto e ambiente da F2.3 (`shaders/screen.wgsl`): GGX + Smith + Schlick,
//! F0 dielétrico/metálico e a aproximação analítica de Karis para o termo ambiente.
//!
//! Sem GPU e sem dependência: é o oráculo dos testes de `tests/pbr.rs` (mesma fórmula, mesma ordem
//! de operações). Convenções (decididas): `roughness` perceptual `r` com piso `ROUGHNESS_FLOOR`,
//! `α = r²`, 1/π aplicado uma única vez (o `D` abaixo já tem o `1/π` da normalização de GGX; a
//! radiância do sol é multiplicada por π no shader).

use crate::params::{DIELECTRIC_F0_SCALE, ENV_BRDF_KARIS_AB, ENV_BRDF_KARIS_C0, ENV_BRDF_KARIS_C1, ENV_BRDF_KARIS_EXP, ROUGHNESS_FLOOR};

/// `α = r²` com o piso de roughness: `r = max(r, 2e-4)` antes de elevar ao quadrado.
#[must_use]
pub fn alpha_from_roughness(roughness: f32) -> f32 {
    let r = roughness.max(ROUGHNESS_FLOOR);
    r * r
}

/// `D_GGX(NdotH, α) = α² / (π · (NdotH²·(α²−1)+1)²)`, com `α` já sendo `r²`.
#[must_use]
pub fn d_ggx(n_dot_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let d = n_dot_h * n_dot_h * (a2 - 1.0) + 1.0;
    a2 / (std::f32::consts::PI * d * d)
}

/// `V_SmithGGXCorrelated = 0,5 / (λV + λH)`: já inclui o 1/4 do denominador do BRDF.
#[must_use]
pub fn v_smith_ggx_correlated(n_dot_l: f32, n_dot_v: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let lambda_v = n_dot_l * (n_dot_v * n_dot_v * (1.0 - a2) + a2).sqrt();
    let lambda_h = n_dot_v * (n_dot_l * n_dot_l * (1.0 - a2) + a2).sqrt();
    0.5 / (lambda_v + lambda_h)
}

/// `F_Schlick(VdotH, F0) = F0 + (1 − F0)·(1 − VdotH)⁵`.
#[must_use]
pub fn f_schlick(v_dot_h: f32, f0: f32) -> f32 {
    let x = 1.0 - v_dot_h;
    let x2 = x * x;
    f0 + (1.0 - f0) * x2 * x2 * x
}

/// `F0 = mix(0,08·specular, albedo, metalness)`: specular 0,5 ⇒ 0,04; metal 1 ⇒ o próprio albedo.
#[must_use]
pub fn f0_de(albedo: [f32; 3], metalness: f32, specular: f32) -> [f32; 3] {
    let dielectric = DIELECTRIC_F0_SCALE * specular;
    let mut out = [0.0; 3];
    for (channel, value) in out.iter_mut().enumerate() {
        *value = dielectric + (albedo[channel] - dielectric) * metalness;
    }
    out
}

/// Fator de BRDF ambiental pela aproximação analítica de Karis (UE4 mobile): devolve
/// `F0·AB.x + AB.y`, com os coeficientes de `params.rs`.
#[must_use]
pub fn env_brdf_karis(f0: f32, roughness: f32, ndotv: f32) -> f32 {
    let mut r4 = [0.0_f32; 4];
    for (i, value) in r4.iter_mut().enumerate() {
        *value = roughness * ENV_BRDF_KARIS_C0[i] + ENV_BRDF_KARIS_C1[i];
    }
    let a004 = (r4[0] * r4[0]).min((-ENV_BRDF_KARIS_EXP * ndotv).exp2()) * r4[0] + r4[1];
    let ab_x = ENV_BRDF_KARIS_AB[0] * a004 + r4[2];
    let ab_y = ENV_BRDF_KARIS_AB[1] * a004 + r4[3];
    f0 * ab_x + ab_y
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Igualdade dentro de `tol`, com mensagem de valores.
    fn close(actual: f32, expected: f32, tol: f32) {
        assert!((actual - expected).abs() <= tol, "{actual} ≠ {expected} (±{tol})");
    }

    #[test]
    fn d_ggx_no_normal_com_alpha_quarto_bate_o_valor_a_mao() {
        // α = 0,25: α² = 0,0625; D = 0,0625 / (π · 0,0625²) = 16/π = 5,0930.
        close(d_ggx(1.0, 0.25), 5.0930, 1e-3);
    }

    #[test]
    fn v_smith_no_normal_com_alpha_quarto_e_um_quarto() {
        // λV = λH = 1 ⇒ V = 0,5 / 2 = 0,25.
        close(v_smith_ggx_correlated(1.0, 1.0, 0.25), 0.25, 1e-6);
    }

    #[test]
    fn schlick_nos_casos_de_referencia() {
        close(f_schlick(1.0, 0.04), 0.04, 1e-6);
        close(f_schlick(0.0, 0.04), 1.0, 1e-6);
        // (1 − 0,5)⁵ = 0,03125; 0,04 + 0,96 · 0,03125 = 0,07.
        close(f_schlick(0.5, 0.04), 0.07, 1e-6);
    }

    #[test]
    fn produto_d_v_f_no_normal_com_r_meio_e_f0_quatro_centesimos() {
        // r = 0,5 ⇒ α = 0,25; D = 5,0930; V = 0,25; F = 0,04 ⇒ 0,05093.
        let alpha = alpha_from_roughness(0.5);
        let product = d_ggx(1.0, alpha) * v_smith_ggx_correlated(1.0, 1.0, alpha) * f_schlick(1.0, 0.04);
        close(product, 0.05093, 1e-4);
    }

    #[test]
    fn f0_dielétrico_e_metal() {
        let albedo = [0.5, 0.5, 0.5];
        let dielectric = f0_de(albedo, 0.0, 0.5);
        for value in dielectric {
            close(value, 0.04, 1e-6);
        }
        let metal = f0_de(albedo, 1.0, 0.5);
        for (value, expected) in metal.iter().zip(albedo) {
            close(*value, expected, 1e-6);
        }
    }

    #[test]
    fn piso_de_roughness_evita_alpha_zero() {
        // r = 0 cai no piso 2e-4 ⇒ α = 4e-8 (não zero).
        close(alpha_from_roughness(0.0), 4.0e-8, 1e-12);
    }

    #[test]
    fn env_brdf_karis_fica_em_zero_um_e_cresce_com_f0() {
        let low = env_brdf_karis(0.04, 1.0, 1.0);
        let high = env_brdf_karis(1.0, 0.0, 1.0);
        assert!((0.0..=1.0).contains(&low), "F0 0,04 fora de [0,1]: {low}");
        assert!((0.0..=1.0).contains(&high), "F0 1 com r 0 fora de [0,1]: {high}");
        assert!(env_brdf_karis(0.04, 1.0, 1.0) < env_brdf_karis(1.0, 1.0, 1.0), "não cresce com F0");
    }

    #[test]
    fn env_brdf_karis_com_f0_um_e_r_quarto_bate_a_mao() {
        // Coeficientes de Karis em r = 0,25: r4 = (0,75; 0,035625; 0,897; −0,0345);
        // a004 = min(0,5625; 2^−9,28)·0,75 + 0,035625 = 0,036845; AB = (0,85868; 0,00382).
        // Soma = 0,8625. (A ficha dizia ≈ 0,98; a fórmula prescrita dá 0,8625, ver relatório.)
        close(env_brdf_karis(1.0, 0.25, 1.0), 0.8625, 2e-3);
    }
}
