//! Referência em CPU do PBR estendido (`material_pbr_ext.rs` + `shaders/material_pbr_ext.wgsl`).
//!
//! Mesma matemática, mesma ordem de operações e mesmas constantes do WGSL:
//! - **sheen** Charlie (Estevez & Kulla 2017) + visibilidade de Neubelt, com `α = r²`;
//! - **anisotropia** GGX anisotrópico de Burley/Filament (`at = α(1+s)`, `ab = α(1−s)`);
//! - **parallax** por passos adaptativos no plano tangente (o POM do `SPEC-MATERIAIS-PBR §5.6`).
//!
//! Saída em radiância linear; nenhum tonemap ou encode aqui. `sheen_lobe` já inclui `N·L`, como o
//! termo especular do `screen.wgsl`.

use crate::params::{ANISOTROPY_ALPHA_FLOOR, POM_MIN_NDOTV, ROUGHNESS_FLOOR, SHEEN_SIN2_FLOOR};

/// π da normalização (mesmo valor do WGSL; `std::f32::consts::PI`).
const PI: f32 = std::f32::consts::PI;

/// `α = r²` com o piso de roughness do raster (`brdf::alpha_from_roughness`).
#[must_use]
pub fn sheen_alpha(roughness: f32) -> f32 {
    let r = roughness.max(ROUGHNESS_FLOOR);
    r * r
}

/// `D_Charlie(N·H, α) = (2 + 1/α)·sin²θ^(α/2) / (2π)`, com `sin²θ` limitado a `2⁻⁷`.
///
/// O piso de `sin²θ` é o de Filament/glTF: sem ele o polo (`N·H = 1`) vira `0^∞` e o `f32` perde
/// a característica de retroespalhamento do Charlie.
#[must_use]
pub fn d_charlie(n_dot_h: f32, alpha: f32) -> f32 {
    let a = alpha.max(ANISOTROPY_ALPHA_FLOOR);
    let inv = 1.0 / a;
    let cos2h = n_dot_h * n_dot_h;
    let sin2h = (1.0 - cos2h).max(SHEEN_SIN2_FLOOR);
    (2.0 + inv) * sin2h.powf(inv * 0.5) / (2.0 * PI)
}

/// Visibilidade de Neubelt: `V = 1 / (4·(N·L + N·V − N·L·N·V))`, em `[0, 1]`.
#[must_use]
pub fn v_neubelt(n_dot_l: f32, n_dot_v: f32) -> f32 {
    let denominator = 4.0 * (n_dot_l + n_dot_v - n_dot_l * n_dot_v);
    if denominator <= 0.0 {
        return 0.0;
    }
    (1.0 / denominator).clamp(0.0, 1.0)
}

/// Lóbulo de sheen já iluminado: `cor · peso · D · V · max(N·L, 0)`.
#[must_use]
pub fn sheen_lobe(color: [f32; 3], weight: f32, n_dot_l: f32, n_dot_v: f32, n_dot_h: f32, roughness: f32) -> [f32; 3] {
    let d = d_charlie(n_dot_h, sheen_alpha(roughness));
    let v = v_neubelt(n_dot_l.max(0.0), n_dot_v.max(0.0));
    let scale = weight.max(0.0) * d * v * n_dot_l.max(0.0);
    [color[0] * scale, color[1] * scale, color[2] * scale]
}

/// Eixos `α` do GGX anisotrópico: `at = α(1 + força)`, `ab = α(1 − força)`, com piso.
#[must_use]
pub fn aniso_alpha(alpha: f32, strength: f32) -> (f32, f32) {
    let s = strength.clamp(0.0, 1.0);
    let at = (alpha * (1.0 + s)).max(ANISOTROPY_ALPHA_FLOOR);
    let ab = (alpha * (1.0 - s)).max(ANISOTROPY_ALPHA_FLOOR);
    (at, ab)
}

/// `D_GGX` anisotrópico (Burley 2012 / Filament): mesma normalização 1/π do `d_ggx` isotrópico.
#[must_use]
pub fn d_ggx_anisotropic(at: f32, ab: f32, to_h: f32, bo_h: f32, n_dot_h: f32) -> f32 {
    let a2 = at * ab;
    let dx = ab * to_h;
    let dy = at * bo_h;
    let dz = a2 * n_dot_h;
    let d2 = dx * dx + dy * dy + dz * dz;
    if d2 <= 0.0 {
        return 0.0;
    }
    let b2 = a2 / d2;
    a2 * b2 * b2 / PI
}

/// `V_SmithGGXCorrelated` anisotrópico (já inclui o 1/4 do denominador do BRDF).
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn v_smith_ggx_anisotropic(at: f32, ab: f32, to_v: f32, bo_v: f32, to_l: f32, bo_l: f32, n_dot_v: f32, n_dot_l: f32) -> f32 {
    let lambda_v = n_dot_l * ((at * to_v).powi(2) + (ab * bo_v).powi(2) + n_dot_v * n_dot_v).sqrt();
    let lambda_l = n_dot_v * ((at * to_l).powi(2) + (ab * bo_l).powi(2) + n_dot_l * n_dot_l).sqrt();
    let denominator = lambda_v + lambda_l;
    if denominator <= 0.0 {
        return 0.0;
    }
    0.5 / denominator
}

/// Frame tangente determinístico a partir da normal (sem `HashMap` nem aleatoriedade).
#[must_use]
pub fn tangent_frame(normal: [f32; 3]) -> ([f32; 3], [f32; 3]) {
    let n = normalize(normal);
    let reference = if n[2].abs() < 0.999 { [0.0, 0.0, 1.0] } else { [1.0, 0.0, 0.0] };
    let tangent = normalize(cross(reference, n));
    let bitangent = cross(n, tangent);
    (tangent, bitangent)
}

/// Eixos de anisotropia girados `rotation_deg` no plano tangente (0° = tangente da textura).
#[must_use]
pub fn aniso_axes(normal: [f32; 3], rotation_deg: f32) -> ([f32; 3], [f32; 3]) {
    let (tangent, bitangent) = tangent_frame(normal);
    let (sin, cos) = rotation_deg.to_radians().sin_cos();
    let t = [
        tangent[0] * cos + bitangent[0] * sin,
        tangent[1] * cos + bitangent[1] * sin,
        tangent[2] * cos + bitangent[2] * sin,
    ];
    let b = [
        -tangent[0] * sin + bitangent[0] * cos,
        -tangent[1] * sin + bitangent[1] * cos,
        -tangent[2] * sin + bitangent[2] * cos,
    ];
    (t, b)
}

/// Deslocamento total do UV no POM: `view.xy / max(view.z, N·V mínimo) · altura`.
#[must_use]
pub fn pom_delta_uv(view_tangent: [f32; 3], height_scale: f32) -> [f32; 2] {
    let z = view_tangent[2].max(POM_MIN_NDOTV);
    [view_tangent[0] / z * height_scale, view_tangent[1] / z * height_scale]
}

/// POM com um número fixo de passos (o adaptativo é [`crate::material_pbr_ext::pom_adaptive_layers`]).
///
/// `height_sample` devolve a altura em `[0, 1]` da UV já deslocada. O raio começa em 1 (topo) e
/// desce um passo por iteração; para no primeiro texel cuja altura alcança o raio.
#[must_use]
pub fn pom_uv_with_layers(uv: [f32; 2], delta_uv: [f32; 2], layers: u32, height_sample: impl Fn([f32; 2]) -> f32) -> [f32; 2] {
    let layers = layers.max(1);
    let step = 1.0 / layers as f32;
    let mut ray_height = 1.0;
    let mut coord = uv;
    for _ in 0..layers {
        ray_height -= step;
        coord = [coord[0] - delta_uv[0], coord[1] - delta_uv[1]];
        if height_sample(coord) >= ray_height {
            break;
        }
    }
    coord
}

/// POM com os passos adaptativos do contrato (`pom_adaptive_layers`).
#[must_use]
pub fn pom_uv(uv: [f32; 2], view_tangent: [f32; 3], height_scale: f32, height_sample: impl Fn([f32; 2]) -> f32) -> [f32; 2] {
    let delta = pom_delta_uv(view_tangent, height_scale);
    pom_uv_with_layers(uv, delta, crate::material_pbr_ext::pom_adaptive_layers(delta), height_sample)
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let length = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if length <= 0.0 {
        return [0.0, 0.0, 1.0];
    }
    [v[0] / length, v[1] / length, v[2] / length]
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(actual: f32, expected: f32, tolerance: f32) {
        assert!((actual - expected).abs() <= tolerance, "{actual} ≠ {expected} (±{tolerance})");
    }

    fn close3(actual: [f32; 3], expected: [f32; 3], tolerance: f32) {
        for channel in 0..3 {
            close(actual[channel], expected[channel], tolerance);
        }
    }

    #[test]
    fn d_charlie_bate_nos_valores_literais() {
        // α = 0,25, N·H = 0: sin² = 1 ⇒ (2 + 4)/(2π) = 6/6,283185 = 0,9549297.
        close(d_charlie(0.0, 0.25), 0.954_929_7, 1e-6);
        // N·H = 1 cai no piso 2⁻⁷ = 0,0078125: 6·0,0078125²/(2π) = 5,829e-5.
        close(d_charlie(1.0, 0.25), 5.829_0e-5, 1e-8);
        // α = 1: (2+1)/(2π) = 0,4774648.
        close(d_charlie(0.0, 1.0), 0.477_464_8, 1e-6);
        // α nulo usa o piso 1e-4 (finito, sem divisão por zero).
        assert!(d_charlie(0.0, 0.0).is_finite());
    }

    #[test]
    fn visibilidade_de_neubelt_nos_pontos_literais() {
        close(v_neubelt(1.0, 1.0), 0.25, 1e-6);
        close(v_neubelt(1.0, 0.5), 0.25, 1e-6);
        // 1/(4·(0,5 + 0,5 − 0,25)) = 1/3.
        close(v_neubelt(0.5, 0.5), 1.0 / 3.0, 1e-6);
        assert_eq!(v_neubelt(0.0, 0.0), 0.0, "denominador nulo devolve 0, nunca inf");
        assert!((0.0..=1.0).contains(&v_neubelt(0.3, 0.7)));
    }

    #[test]
    fn lobulo_de_sheen_literal_e_cor_proporcional() {
        // D(0; 0,25) = 0,9549297; V(0,5; 0,5) = 1/3; N·L = 0,5 ⇒ 0,159155.
        let lobe = sheen_lobe([1.0, 1.0, 1.0], 1.0, 0.5, 0.5, 0.0, 0.5);
        close3(lobe, [0.159_155; 3], 1e-5);
        // Cor do sheen multiplica por canal; N·L = 0 zera.
        let color = sheen_lobe([0.5, 0.25, 0.0], 1.0, 0.5, 0.5, 0.0, 0.5);
        close3(color, [0.079_577_5, 0.039_788_8, 0.0], 1e-5);
        close3(sheen_lobe([1.0; 3], 1.0, 0.0, 1.0, 0.0, 0.5), [0.0; 3], 1e-9);
    }

    #[test]
    fn energia_do_sheen_fica_ate_um() {
        // Integral direcional-hemisférica com a visão na normal: ∫ D·V·N·L dω ≤ 1.
        let theta_steps = 512;
        let phi_steps = 256;
        for roughness in [0.2_f32, 0.5, 0.8, 1.0] {
            let mut sum = 0.0_f64;
            for i in 0..theta_steps {
                let theta = (f64::from(i) + 0.5) / f64::from(theta_steps) * std::f64::consts::FRAC_PI_2;
                let n_dot_l = theta.cos() as f32;
                let n_dot_h = ((1.0 + n_dot_l) * 0.5).sqrt();
                let d = d_charlie(n_dot_h, sheen_alpha(roughness));
                let v = v_neubelt(n_dot_l, 1.0);
                let d_omega = theta.sin() * (std::f64::consts::FRAC_PI_2 / f64::from(theta_steps)) * (std::f64::consts::TAU / f64::from(phi_steps));
                sum += f64::from(d * v * n_dot_l) * d_omega;
            }
            assert!(sum <= 1.0 + 1e-3, "energia do sheen {sum} > 1 (r = {roughness})");
            assert!(sum >= 0.0);
        }
    }

    #[test]
    fn anisotropia_isotropica_bate_no_ggx_existente() {
        // at = ab = 0,25 (força 0) é o GGX isotrópico: D(N·H = 1) = 1/(π·0,25²) = 5,092958.
        let (at, ab) = aniso_alpha(0.25, 0.0);
        close(at, 0.25, 1e-9);
        close(ab, 0.25, 1e-9);
        close(d_ggx_anisotropic(at, ab, 0.0, 0.0, 1.0), 5.092_958, 1e-5);
        close(v_smith_ggx_anisotropic(at, ab, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0), 0.25, 1e-6);
    }

    #[test]
    fn d_e_v_anisotropicos_batem_no_valor_a_mao() {
        // at = 0,5; ab = 0,25; ToH = 0,6; NoH = 0,8: a2 = 0,125; d² = 0,0325;
        // D = 0,125·(0,125/0,0325)²/π = 0,588569.
        close(d_ggx_anisotropic(0.5, 0.25, 0.6, 0.0, 0.8), 0.588_591, 1e-5);
        // V: λV = 0,8·√0,52 = 0,576888; λL = 0,6·√0,73 = 0,512640; V = 0,5/1,089528 = 0,458913.
        close(v_smith_ggx_anisotropic(0.5, 0.25, 0.8, 0.0, 0.6, 0.0, 0.6, 0.8), 0.458_913, 1e-5);
        // Força 1 no eixo menor não divide por zero (piso 1e-4).
        let (at, ab) = aniso_alpha(sheen_alpha(0.0), 1.0);
        assert!(at >= ANISOTROPY_ALPHA_FLOOR && ab >= ANISOTROPY_ALPHA_FLOOR);
    }

    #[test]
    fn eixos_de_anisotropia_giram_no_plano_tangente() {
        // Normal +Z: referência X ⇒ tangente (0,−1,0) e bitangente (1,0,0).
        let (t0, b0) = aniso_axes([0.0, 0.0, 1.0], 0.0);
        close3(t0, [0.0, -1.0, 0.0], 1e-6);
        close3(b0, [1.0, 0.0, 0.0], 1e-6);
        // 90°: t = bitangente e b = −tangente.
        let (t90, b90) = aniso_axes([0.0, 0.0, 1.0], 90.0);
        close3(t90, [1.0, 0.0, 0.0], 1e-6);
        close3(b90, [0.0, 1.0, 0.0], 1e-6);
    }

    #[test]
    fn deslocamento_do_pom_bate_nos_literais() {
        // view tangente (0,5; 0; 0,5), altura 0,02 ⇒ 0,5/0,5·0,02 = 0,02.
        close(pom_delta_uv([0.5, 0.0, 0.5], 0.02)[0], 0.02, 1e-7);
        assert_eq!(pom_delta_uv([0.0, 0.0, 1.0], 0.02), [0.0, 0.0]);
        // Face rasante (z = 0) usa o piso 0,05 ⇒ 0,5/0,05·0,02 = 0,2.
        close(pom_delta_uv([0.5, 0.0, 0.0], 0.02)[0], 0.2, 1e-6);
    }

    #[test]
    fn pom_de_dois_passos_com_altura_linear_bate_no_literal() {
        // h(u) = u, uv 0,5, delta 0,25, 2 passos: (0,5→0,25, h 0,25 < 0,5) e (→0, h 0 ≥ 0): (0,0).
        let linear = |uv: [f32; 2]| uv[0];
        assert_eq!(pom_uv_with_layers([0.5, 0.0], [0.25, 0.0], 2, linear), [0.0, 0.0]);
        // Altura 1 em todo lugar: para no primeiro passo ⇒ uv 0,25.
        assert_eq!(pom_uv_with_layers([0.5, 0.0], [0.25, 0.0], 2, |_| 1.0), [0.25, 0.0]);
        // Altura 0: percorre os dois passos ⇒ uv 0,0.
        assert_eq!(pom_uv_with_layers([0.5, 0.0], [0.25, 0.0], 2, |_| 0.0), [0.0, 0.0]);
        // O adaptativo com delta 0,02 usa 19 passos (passo 1/19): altura 0,75 para no 5º
        // (ray = 1 − 5/19 = 0,7368 ≤ 0,75) ⇒ uv 0,5 − 5·0,02 = 0,4.
        let uv = pom_uv([0.5, 0.0], [0.5, 0.0, 0.5], 0.02, |_| 0.75);
        close(uv[0], 0.4, 1e-6);
    }

    #[test]
    fn determinismo_e_limites_do_pbr_estendido() {
        let sheen = sheen_lobe([0.6, 0.4, 0.2], 0.8, 0.7, 0.9, 0.8, 0.3);
        let (at, ab) = aniso_alpha(sheen_alpha(0.3), 0.6);
        let d = d_ggx_anisotropic(at, ab, 0.5, 0.2, 0.84);
        let v = v_smith_ggx_anisotropic(at, ab, 0.1, 0.9, 0.8, 0.1, 0.9, 0.5);
        for _ in 0..2 {
            assert_eq!(sheen.map(f32::to_bits), sheen_lobe([0.6, 0.4, 0.2], 0.8, 0.7, 0.9, 0.8, 0.3).map(f32::to_bits));
            assert_eq!(d.to_bits(), d_ggx_anisotropic(at, ab, 0.5, 0.2, 0.84).to_bits());
            assert_eq!(v.to_bits(), v_smith_ggx_anisotropic(at, ab, 0.1, 0.9, 0.8, 0.1, 0.9, 0.5).to_bits());
        }
        assert!(sheen.iter().all(|value| value.is_finite() && *value >= 0.0));
        assert!(d.is_finite() && d >= 0.0 && v.is_finite() && v >= 0.0);
    }
}
