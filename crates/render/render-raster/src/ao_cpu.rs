//! Espelho CPU da F2.5: integral de visibilidade do GTAO por fatia, irradiância SH9 do céu e
//! oclusão especular de Lagarde (`shaders/ao.wgsl` e `shaders/screen.wgsl`).
//!
//! Serve aos testes à mão (valores literais) e documenta a convenção dos ângulos: todos são medidos
//! a partir do vetor de visada `V`, em direção à fatia `S`; `γ` é o ângulo da normal projetada.
//! `h_neg ≤ 0 ≤ …` são os horizontes limitados ao hemisfério da normal (`PLANO-F2 §2.5`).

use std::f32::consts::PI;

use crate::params::{LAGARDE_SPEC_OCCLUSION_SLOPE, SH_BAND_A0, SH_BAND_A1, SH_BAND_A2, SH_QUAD_BANDS, SH_QUAD_SEGMENTS, SKY_GRADIENT_EXPONENT, SKY_SH_COUNT};

/// Visibilidade cosseno-ponderada de uma fatia do GTAO (Jimenez 2016), sem o fator `|N_proj|`.
///
/// `gamma` é o ângulo da normal projetada na fatia, medido de `V` para `S`. `cos_pos` e `cos_neg`
/// são os maiores cossenos (`dot(H, V)`) dos obstrutores de cada lado; `-1` significa céu aberto.
/// Os horizontes são limitados ao hemisfério da normal (`γ ± π/2`).
#[must_use]
pub fn slice_visibility(gamma: f32, cos_pos: f32, cos_neg: f32) -> f32 {
    let half_pi = PI * 0.5;
    // Horizonte positivo: arco de `V` até `acos(cos_pos)`, limitado a `γ + π/2`.
    let h_pos = gamma + (cos_pos.clamp(-1.0, 1.0).acos() - gamma).min(half_pi);
    // Horizonte negativo: `-acos(cos_neg)`, limitado a `γ - π/2`.
    let h_neg = gamma + (-cos_neg.clamp(-1.0, 1.0).acos() - gamma).max(-half_pi);
    let term = |h: f32| -(2.0 * h - gamma).cos() + gamma.cos() + 2.0 * h * gamma.sin();
    // spec: PLANO-F2 §2.5 — integral cosseno-ponderada de cada lado: 1/4 por lado (identidade GTAO).
    0.25 * (term(h_neg) + term(h_pos))
}

/// Base real de harmônicos esféricos até `l = 2` (9 termos), na ordem
/// `[Y00, Y1-1, Y10, Y11, Y2-2, Y2-1, Y20, Y21, Y22]`.
#[must_use]
pub fn sh9_basis(n: [f32; 3]) -> [f32; SKY_SH_COUNT] {
    let [x, y, z] = n;
    [
        // spec: PLANO-F2 §2.5 — Y00 = 1/(2√π).
        0.282_094_8,
        // spec: PLANO-F2 §2.5 — termos de banda 1 (√(3/4π) · {y, z, x}).
        0.488_602_5 * y,
        0.488_602_5 * z,
        0.488_602_5 * x,
        // spec: PLANO-F2 §2.5 — termos de banda 2 (√(15/4π), √(5/16π), √(15/16π)).
        1.092_548_4 * x * y,
        1.092_548_4 * y * z,
        0.315_391_57 * (3.0 * z * z - 1.0),
        1.092_548_4 * x * z,
        0.546_274_2 * (x * x - y * y),
    ]
}

/// Radiância do céu sem o sol: o gradiente analítico do shader (`sky_radiance_sem_sol`).
#[must_use]
pub fn sky_radiance_sem_sol(dir: [f32; 3], zenith: [f32; 3], horizon: [f32; 3]) -> [f32; 3] {
    let t = (dir[2] * 0.5 + 0.5).clamp(0.0, 1.0);
    let w = t.powf(SKY_GRADIENT_EXPONENT);
    [0, 1, 2].map(|c| horizon[c] + (zenith[c] - horizon[c]) * w)
}

/// Irradiância SH9 do céu: coeficientes `E_k = A_l · c_k`, com `c_k` a projeção de `L` em `Y_k`.
///
/// Para um céu constante `L`, o único coeficiente não nulo é `E_0 = π · 2√π · L`, e a irradiância
/// vale `π · L` em qualquer normal. A projeção usa quadratura determinística (ponto médio em
/// `cos θ` e em `φ`), sem aleatoriedade.
#[must_use]
pub fn sh9_sky_coefficients(zenith: [f32; 3], horizon: [f32; 3]) -> [[f32; 3]; SKY_SH_COUNT] {
    let mut coefficients = [[0.0_f32; 3]; SKY_SH_COUNT];
    let bands = SH_QUAD_BANDS as usize;
    let segments = SH_QUAD_SEGMENTS as usize;
    let d_omega = (2.0 / bands as f32) * (2.0 * PI / segments as f32);
    for i in 0..bands {
        let z = -1.0 + (2.0 * i as f32 + 1.0) / bands as f32;
        let sin_theta = (1.0 - z * z).max(0.0).sqrt();
        for j in 0..segments {
            let phi = 2.0 * PI * (j as f32 + 0.5) / segments as f32;
            let dir = [sin_theta * phi.cos(), sin_theta * phi.sin(), z];
            let radiance = sky_radiance_sem_sol(dir, zenith, horizon);
            let basis = sh9_basis(dir);
            for (coefficient, basis_k) in coefficients.iter_mut().zip(basis.iter()) {
                for (value, radiance_c) in coefficient.iter_mut().zip(radiance.iter()) {
                    *value += radiance_c * basis_k * d_omega;
                }
            }
        }
    }
    // Convolução cosseno (Ramamoorthi & Hanrahan): A_0 = π, A_1 = 2π/3, A_2 = π/4 por banda.
    for (k, coefficient) in coefficients.iter_mut().enumerate() {
        let a = match k {
            0 => SH_BAND_A0,
            1..=3 => SH_BAND_A1,
            _ => SH_BAND_A2,
        };
        for value in coefficient.iter_mut() {
            *value *= a;
        }
    }
    coefficients
}

/// Irradiância hemisférica `E(n)` a partir dos coeficientes de [`sh9_sky_coefficients`].
#[must_use]
pub fn sh9_irradiance(coefficients: &[[f32; 3]; SKY_SH_COUNT], n: [f32; 3]) -> [f32; 3] {
    let basis = sh9_basis(n);
    let mut out = [0.0_f32; 3];
    for (coefficient, basis_k) in coefficients.iter().zip(basis.iter()) {
        for (sum, value) in out.iter_mut().zip(coefficient.iter()) {
            *sum += value * basis_k;
        }
    }
    out
}

/// Oclusão especular (Lagarde): `saturate(pow(NdotV + ao, exp2(-16·r − 1)) − 1 + ao)`.
#[must_use]
pub fn specular_occlusion(n_dot_v: f32, ao: f32, roughness: f32) -> f32 {
    let exponent = (-LAGARDE_SPEC_OCCLUSION_SLOPE * roughness - 1.0).exp2();
    ((n_dot_v + ao).powf(exponent) - 1.0 + ao).clamp(0.0, 1.0)
}

/// Multi-bounce do GTAO (Jimenez 2016, "Practical Strategies for High-Performance SSAO"): corrige a
/// visibilidade do ambiente pelo albedo do receptor, devolvendo a luz que volta do segundo rebote.
///
/// O sombreamento ambiente de uma cavidade não é `AO` puro: parte do raio que volta do piso/parede
/// chega ao receptor. A aproximação analítica (`a·v³ + b·v² + c·v`) é limitada por `v` para nunca
/// escurecer além do GTAO e por 1 (conservação de energia). Espelho de `gtao_multi_bounce` do
/// `ao.wgsl`; `albedo` é a luminância linear (Rec.709) do albedo.
#[must_use]
pub fn gtao_multi_bounce(visibility: f32, albedo: f32) -> f32 {
    let a = 2.0404 * albedo - 0.3324;
    let b = -4.7951 * albedo + 0.6417;
    let c = 2.7552 * albedo + 0.6903;
    visibility.max(((visibility * a + b) * visibility + c) * visibility).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const EPS: f32 = 1e-6;

    #[test]
    fn plano_aberto_integra_para_1_0() {
        // Sem obstrução nenhuma (cos = −1 nos dois lados) e normal = visada (γ = 0): integral 1,0.
        let vis = slice_visibility(0.0, -1.0, -1.0);
        assert!((vis - 1.0).abs() < EPS, "plano aberto = {vis}");
    }

    #[test]
    fn canto_de_90_graus_vale_0_5_na_fatia_analitica() {
        // Parede infinita a 90° do piso, vista de frente (γ = 0): o lado da parede tem horizonte em
        // V (cos = 1); o lado livre fica aberto (cos = −1). Integral = 0,25·(0 + 2) = 0,5 literal.
        let vis = slice_visibility(0.0, -1.0, 1.0);
        assert!((vis - 0.5).abs() < EPS, "canto 90° = {vis}");
    }

    #[test]
    fn canto_de_90_graus_com_oito_fatias_vale_0_5_com_rotacao_do_pixel() {
        // Parede em x = 0 (bloqueia x < 0), ponto no piso, V = N. Fatias com azimute ψ_k =
        // π·(k + 0,5)/8 (rotação de pixel): nenhuma é paralela à parede, então cada fatia vale 0,5.
        let mut sum = 0.0;
        for k in 0..8 {
            let psi = PI * (k as f32 + 0.5) / 8.0;
            let cos_psi = psi.cos();
            // O lado do vetor S com x < 0 entra na parede (cos = 1, horizonte em V); o outro fica livre.
            let (cos_pos, cos_neg) = if cos_psi < 0.0 { (1.0, -1.0) } else { (-1.0, 1.0) };
            sum += slice_visibility(0.0, cos_pos, cos_neg);
        }
        let mean = sum / 8.0;
        assert!((mean - 0.5).abs() < 0.05, "média de 8 fatias = {mean}");
        assert!((mean - 0.5).abs() < EPS, "por construção as fatias valem 0,5 exatos: {mean}");
    }

    #[test]
    fn coeficiente_dc_de_sky_constante_e_2_raiz_pi() {
        // Céu constante L = 1: c_0 = ∫ Y00 dω = 4π/(2√π) = 2√π = 3,5449077018…
        let e = sh9_sky_coefficients([1.0; 3], [1.0; 3]);
        // E_0 = A_0 · c_0 = π · 2√π ≈ 11,1361…; a irradiância de uma normal vale π (teste abaixo).
        let expected_e0 = PI * 3.544_907_7;
        assert!((e[0][0] - expected_e0).abs() < 1e-3, "E_0 = {}", e[0][0]);
        assert!((sh9_basis([0.0, 0.0, 1.0])[0] - 0.282_094_8).abs() < 1e-7, "Y00 = 1/(2√π)");
    }

    #[test]
    fn irradiancia_de_sky_constante_e_pi_em_qualquer_normal() {
        let e = sh9_sky_coefficients([1.0; 3], [1.0; 3]);
        for n in [[0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.6, 0.8, 0.0], [-0.577_350_3, 0.577_350_3, 0.577_350_3]] {
            let irr = sh9_irradiance(&e, n);
            for c in irr {
                assert!((c - PI).abs() < 1e-3, "E({n:?}) = {c}, esperado π");
            }
        }
    }

    #[test]
    fn oclusao_especular_sem_oclusao_e_identidade() {
        // ao = 1 não atenua: pow(NdotV + 1, e) − 1 + 1 ≥ 1, saturado em 1 (exato para NdotV ≥ 0).
        assert!((specular_occlusion(0.7, 1.0, 0.5) - 1.0).abs() < 1e-6);
        // ao = 0 em superfície lisa (r = 0): pow(NdotV, 2^-1) − 1 = √0,7 − 1 < 0 ⇒ 0.
        assert!(specular_occlusion(0.49, 0.0, 0.0) < 1e-6);
    }

    #[test]
    fn multi_bounce_tem_os_literais_de_jimenez() {
        // Fórmula literal (a = 2,0404·albedo − 0,3324; b = −4,7951·albedo + 0,6417;
        // c = 2,7552·albedo + 0,6903), com albedo 0,5 e visibilidade 0,5:
        // a = 0,6878, b = −1,75585, c = 2,0679 → ((0,5·a + b)·0,5 + c)·0,5 = 0,6809625.
        assert!((gtao_multi_bounce(0.5, 0.5) - 0.680_962_5).abs() < 1e-6);
        // Albedo preto (0,0): a = −0,3324, b = 0,6417, c = 0,6903 → 0,464025, que o `max` com a
        // visibilidade (0,5) mantém em 0,5 (sem luz que volte, o AO puro já é o teto).
        assert!((gtao_multi_bounce(0.5, 0.0) - 0.5).abs() < 1e-6);
        // Albedo branco (1,0): a = 1,708, b = −4,1534, c = 3,4455 → 0,8979.
        assert!((gtao_multi_bounce(0.5, 1.0) - 0.897_9).abs() < 1e-6);
        // Extremos: sem oclusão devolve 1 (≈ a+b+c 0,9996 arredondado para 1 pelo max com v);
        // com oclusão total devolve 0 (a curva passa pela origem).
        assert!((gtao_multi_bounce(1.0, 0.5) - 1.0).abs() < 1e-6);
        assert!((gtao_multi_bounce(0.0, 0.5) - 0.0).abs() < 1e-6);
    }

    #[test]
    fn multi_bounce_so_clareia_e_respeita_a_conservacao() {
        for albedo in [0.0_f32, 0.05, 0.2, 0.5, 0.8, 1.0] {
            let mut previous = 0.0_f32;
            for step in 0..=100 {
                let visibility = step as f32 / 100.0;
                let value = gtao_multi_bounce(visibility, albedo);
                assert!(value >= visibility - 1e-6, "albedo {albedo}, vis {visibility}: {value} escureceu o GTAO");
                assert!(value <= 1.0 + 1e-6, "albedo {albedo}, vis {visibility}: {value} passou de 1");
                assert!(value >= previous - 1e-6, "albedo {albedo}: multi-bounce não é monótono em {visibility}");
                previous = value;
            }
        }
    }
}
