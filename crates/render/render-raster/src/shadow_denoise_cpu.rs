//! Referência em CPU do denoise da máscara de sombra (`shadow_denoise.rs` + `shaders/shadow_denoise.wgsl`).
//!
//! Mesma matemática, mesma ordem de operações e mesmas constantes do WGSL. O filtro tem duas etapas:
//!
//! 1. **Temporal**: reprojeta o pixel pelo vetor de velocidade (`prev = pixel + 0,5 − velocity`), lê o
//!    histórico no pixel anterior e o aceita só se a profundidade linear e a normal concordarem. Aceito,
//!    mistura `hist · (1 − α) + atual · α`; rejeitado, fica com o valor atual. `α` é configurável.
//! 2. **Espacial à-trous**: `iterations` passes de 5×5 com passo `2^i`, peso B3 (`[1,4,6,4,1]/16` em cada
//!    eixo), peso de profundidade racional `1/(1 + r²)` e peso de normal linear; vizinho com descontinuidade
//!    de profundidade ou normal fora do limiar contribui zero (a borda dura não borra).
//!
//! A saída de cada fase é limitada a `[0, 1]` (a máscara é visibilidade). As texturas são lidas com
//! `textureLoad` (vizinhança replicada nas bordas), então a média de uma máscara constante é exata: o
//! filtro é idempotente em 0 e 1.
//!
//! A cena sintética dos testes usa a mesma convenção do GBuffer: profundidade bruta reverse-Z
//! (`linear = −depth_ab.x / (raw − depth_ab.y)`, `raw ≤ 0` = céu) e normal de mundo.

use crate::shadow_denoise::ShadowDenoiseParams;

/// Pesos B3 do à-trous, por eixo (`1/16, 4/16, 6/16, 4/16, 1/16`); a soma é 1.
pub const B3: [f32; 5] = [1.0 / 16.0, 4.0 / 16.0, 6.0 / 16.0, 4.0 / 16.0, 1.0 / 16.0];

/// Quadro de entrada da referência (mesmas texturas que `ShadowDenoiseInputs`).
pub struct ShadowDenoiseFrame<'a> {
    pub width: u32,
    pub height: u32,
    /// Máscara ruidosa do quadro (`R32Float`, visibilidade em `[0, 1]`).
    pub mask: &'a [f32],
    /// Profundidade bruta reverse-Z do quadro (mesma resolução da máscara).
    pub depth: &'a [f32],
    /// Normal de mundo (`xyz`) por pixel.
    pub normals: &'a [[f32; 3]],
    /// Vetor de velocidade em pixels (`prev = pixel + 0,5 − velocity`).
    pub velocity: &'a [[f32; 2]],
    /// Máscara do quadro anterior (`R32Float`).
    pub history_mask: &'a [f32],
    /// Profundidade bruta do quadro anterior.
    pub history_depth: &'a [f32],
    /// Normal de mundo do quadro anterior.
    pub history_normals: &'a [[f32; 3]],
    /// `(a, b)` da conversão reverse-Z: `linear = −a / (raw − b)`.
    pub depth_ab: [f32; 2],
}

fn index(width: u32, x: u32, y: u32) -> usize {
    (y * width + x) as usize
}

fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let len = dot3(v, v).sqrt();
    if len < 1e-6 {
        return [0.0; 3];
    }
    [v[0] / len, v[1] / len, v[2] / len]
}

/// Profundidade linear a partir da bruta reverse-Z; `raw ≤ 0` (céu) devolve o “longe” do shader.
#[must_use]
pub fn linear_depth(depth_ab: [f32; 2], raw: f32) -> f32 {
    if raw <= 0.0 {
        return crate::params::SHADOW_DENOISE_FAR_M;
    }
    let denominator = raw - depth_ab[1];
    if denominator.abs() < 1e-8 {
        return crate::params::SHADOW_DENOISE_FAR_M;
    }
    -depth_ab[0] / denominator
}

/// Tolerância de profundidade entre os pixels: relativa ao mais distante + piso absoluto.
fn depth_tolerance(params: &ShadowDenoiseParams, z_center: f32, z_neighbor: f32) -> f32 {
    params.depth_rel * z_center.max(z_neighbor) + params.depth_abs
}

/// Peso de profundidade racional (`1` no plano, `1/2` na tolerância).
fn depth_weight(params: &ShadowDenoiseParams, z_center: f32, z_neighbor: f32) -> f32 {
    let scale = (params.depth_rel * z_center.max(z_neighbor)).max(params.depth_abs);
    let r = (z_center - z_neighbor).abs() / scale;
    1.0 / (1.0 + r * r)
}

/// Peso de normal linear: `1` na normal igual, `0` no limiar.
fn normal_weight(params: &ShadowDenoiseParams, n_center: [f32; 3], n_neighbor: [f32; 3]) -> f32 {
    let denominator = (1.0 - params.normal_cos).max(1e-4);
    ((dot3(n_center, n_neighbor) - params.normal_cos) / denominator).max(0.0)
}

/// Etapa temporal de um pixel: valor misturado com o histórico (ou o atual, se rejeitado).
#[must_use]
pub fn temporal_pixel(frame: &ShadowDenoiseFrame<'_>, params: &ShadowDenoiseParams, x: u32, y: u32) -> f32 {
    let idx = index(frame.width, x, y);
    let current = frame.mask[idx];
    let velocity = frame.velocity[idx];
    let prev_x = x as f32 + 0.5 - velocity[0];
    let prev_y = y as f32 + 0.5 - velocity[1];
    let mut merged = current;
    if prev_x >= 0.0 && prev_y >= 0.0 && prev_x < frame.width as f32 && prev_y < frame.height as f32 {
        let qx = prev_x.floor() as u32;
        let qy = prev_y.floor() as u32;
        let hidx = index(frame.width, qx, qy);
        let z_current = linear_depth(frame.depth_ab, frame.depth[idx]);
        let z_history = linear_depth(frame.depth_ab, frame.history_depth[hidx]);
        let n_current = normalize(frame.normals[idx]);
        let n_history = normalize(frame.history_normals[hidx]);
        let tolerance = depth_tolerance(params, z_current, z_history);
        if (z_current - z_history).abs() <= tolerance && dot3(n_current, n_history) >= params.normal_cos {
            let history = frame.history_mask[hidx];
            merged = history * (1.0 - params.alpha) + current * params.alpha;
        }
    }
    merged.clamp(0.0, 1.0)
}

/// Um passo espacial à-trous com passo `step` pixels, lendo `src` e escrevendo em `dst`.
pub fn atrous_pixel(frame: &ShadowDenoiseFrame<'_>, params: &ShadowDenoiseParams, src: &[f32], dst: &mut [f32], step: u32, x: u32, y: u32) {
    let center = index(frame.width, x, y);
    let z_center = linear_depth(frame.depth_ab, frame.depth[center]);
    let n_center = normalize(frame.normals[center]);
    let mut acc = 0.0_f32;
    let mut w_sum = 0.0_f32;
    for dy in -2_i32..=2 {
        for dx in -2_i32..=2 {
            let qx = (x as i32 + dx * step as i32).clamp(0, frame.width as i32 - 1) as u32;
            let qy = (y as i32 + dy * step as i32).clamp(0, frame.height as i32 - 1) as u32;
            let neighbor = index(frame.width, qx, qy);
            let z_neighbor = linear_depth(frame.depth_ab, frame.depth[neighbor]);
            if (z_center - z_neighbor).abs() > depth_tolerance(params, z_center, z_neighbor) {
                continue;
            }
            let n_neighbor = normalize(frame.normals[neighbor]);
            if dot3(n_center, n_neighbor) < params.normal_cos {
                continue;
            }
            let spatial = B3[(dx + 2) as usize] * B3[(dy + 2) as usize];
            let weight = spatial * depth_weight(params, z_center, z_neighbor) * normal_weight(params, n_center, n_neighbor);
            acc += weight * src[neighbor];
            w_sum += weight;
        }
    }
    let value = if w_sum > 1e-6 { acc / w_sum } else { src[center] };
    dst[center] = value.clamp(0.0, 1.0);
}

/// Filtro completo (temporal + `iterations` passos à-trous) sobre um quadro; uma linha por pixel.
#[must_use]
pub fn denoise_frame(frame: &ShadowDenoiseFrame<'_>, params: &ShadowDenoiseParams) -> Vec<f32> {
    let count = (frame.width * frame.height) as usize;
    let mut current: Vec<f32> = (0..count)
        .map(|i| temporal_pixel(frame, params, i as u32 % frame.width, i as u32 / frame.width))
        .collect();
    let mut next = vec![0.0_f32; count];
    for iteration in 0..params.iterations {
        let step = 1_u32 << iteration;
        for y in 0..frame.height {
            for x in 0..frame.width {
                atrous_pixel(frame, params, &current, &mut next, step, x, y);
            }
        }
        std::mem::swap(&mut current, &mut next);
    }
    current
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::{
        SHADOW_DENOISE_DEFAULT_ALPHA, SHADOW_DENOISE_DEPTH_ABS, SHADOW_DENOISE_DEPTH_REL, SHADOW_DENOISE_ITERATIONS, SHADOW_DENOISE_NORMAL_COS,
    };

    fn params() -> ShadowDenoiseParams {
        ShadowDenoiseParams::default()
    }

    fn ruido01(x: u32, y: u32) -> f32 {
        // Mesmo hash de `pixel_hash` do shader de sombra RT: determinístico e sem estado.
        let mut h = x.wrapping_mul(374_761_393).wrapping_add(y.wrapping_mul(668_265_263));
        h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
        h ^= h >> 16;
        h as f32 * (1.0 / 4_294_967_296.0)
    }

    fn media_e_variancia(values: impl Iterator<Item = f32>) -> (f32, f32) {
        let mut n = 0_u32;
        let mut sum = 0.0_f32;
        let mut sum2 = 0.0_f32;
        for value in values {
            n += 1;
            sum += value;
            sum2 += value * value;
        }
        let mean = sum / n as f32;
        (mean, sum2 / n as f32 - mean * mean)
    }

    #[test]
    fn profundidade_linear_reverse_z_e_literal() {
        // near = 0,1 (depth_ab = [−0,1; 0]), raw = 0,02 ⇒ linear = 0,1 / 0,02 = 5,0 m exatos.
        let z = linear_depth([-0.1, 0.0], 0.02);
        assert!((z - 5.0).abs() < 1e-6, "z = {z}");
        assert_eq!(linear_depth([-0.1, 0.0], 0.0), crate::params::SHADOW_DENOISE_FAR_M);
    }

    #[test]
    fn variancia_cai_por_4_e_media_muda_menos_de_2_por_cento() {
        // Penumbra suave (0,4 → 0,6 em x) + ruído uniforme determinístico em [−0,2, +0,2].
        // Plano de profundidade 5 m e normal constante: só o ruído é filtrado.
        let (w, h) = (64_u32, 64_u32);
        let near = 0.1_f32;
        let raw = near / 5.0;
        let count = (w * h) as usize;
        let depth = vec![raw; count];
        let normals = vec![[0.0, 0.0, 1.0]; count];
        let velocity = vec![[0.0, 0.0]; count];
        let mut mask = vec![0.0_f32; count];
        for y in 0..h {
            for x in 0..w {
                let base = 0.4 + 0.2 * (x as f32) / (w as f32 - 1.0);
                mask[index(w, x, y)] = base + 0.2 * (2.0 * ruido01(x, y) - 1.0);
            }
        }
        let frame = ShadowDenoiseFrame {
            width: w,
            height: h,
            mask: &mask,
            depth: &depth,
            normals: &normals,
            velocity: &velocity,
            history_mask: &mask,
            history_depth: &depth,
            history_normals: &normals,
            depth_ab: [-near, 0.0],
        };
        let out = denoise_frame(&frame, &params());
        // Região interna (16..48 em x e y): longe das bordas replicadas do kernel de passo 4.
        let inside = |values: &[f32]| {
            let mut v = Vec::new();
            for y in 16..48 {
                for x in 16..48 {
                    v.push(values[index(w, x, y)]);
                }
            }
            v
        };
        let (mean_in, var_in) = media_e_variancia(inside(&mask).into_iter());
        let (mean_out, var_out) = media_e_variancia(inside(&out).into_iter());
        assert!(var_in > 0.0, "o ruído de entrada precisa ter variância: {var_in}");
        assert!(var_out * 4.0 <= var_in, "variância caiu de {var_in} para {var_out} (exige 4×)");
        assert!((mean_out - mean_in).abs() <= 0.02 * mean_in, "média {mean_in} → {mean_out} (exige < 2 %)");
    }

    #[test]
    fn borda_dura_sobre_descontinuidade_de_profundidade_nao_borra() {
        // Esquerda (x < 16) a 2 m com máscara 0; direita a 8 m com máscara 1. O salto de profundidade
        // rejeita toda contribuição do outro lado: a coluna da borda mantém o valor de entrada.
        let (w, h) = (32_u32, 16_u32);
        let near = 0.1_f32;
        let count = (w * h) as usize;
        let mut depth = vec![0.0_f32; count];
        let mut mask = vec![0.0_f32; count];
        for y in 0..h {
            for x in 0..w {
                let (z, value) = if x < 16 { (2.0, 0.0) } else { (8.0, 1.0) };
                depth[index(w, x, y)] = near / z;
                mask[index(w, x, y)] = value;
            }
        }
        let normals = vec![[0.0, 0.0, 1.0]; count];
        let velocity = vec![[0.0, 0.0]; count];
        let frame = ShadowDenoiseFrame {
            width: w,
            height: h,
            mask: &mask,
            depth: &depth,
            normals: &normals,
            velocity: &velocity,
            history_mask: &mask,
            history_depth: &depth,
            history_normals: &normals,
            depth_ab: [-near, 0.0],
        };
        let out = denoise_frame(&frame, &params());
        for y in 0..h {
            // Coluna 15 é o último pixel do lado claro (0); coluna 16, o primeiro do lado escuro (1).
            assert!((out[index(w, 15, y)] - 0.0).abs() <= 0.02, "borda clara em y = {y}: {}", out[index(w, 15, y)]);
            assert!((out[index(w, 16, y)] - 1.0).abs() <= 0.02, "borda escura em y = {y}: {}", out[index(w, 16, y)]);
        }
        // Longe da borda nada muda.
        assert!((out[index(w, 0, 0)] - 0.0).abs() <= 0.02);
        assert!((out[index(w, 31, 15)] - 1.0).abs() <= 0.02);
    }

    #[test]
    fn historico_e_rejeitado_quando_a_normal_gira_alem_do_limiar() {
        // Um pixel: histórico 0, atual 1, α = 0,1, profundidade igual. Normal do histórico em 45°
        // (dot = 0,7071… < 0,9) ⇒ histórico rejeitado, fica 1,0. Em 25° (dot = 0,9063… > 0,9) aceita,
        // mistura 0,9·0 + 0,1·1 = 0,1.
        let (sin45, cos45) = (0.707_106_77_f32, 0.707_106_77_f32);
        let (sin25, cos25) = (0.422_618_26_f32, 0.906_307_66_f32);
        let depth = [0.02_f32];
        let mask = [1.0_f32];
        let history_mask = [0.0_f32];
        let velocity = [[0.0_f32, 0.0_f32]];
        let current_normals = [[0.0_f32, 0.0, 1.0]];
        let rotated45 = [[sin45, 0.0, cos45]];
        let rotated25 = [[sin25, 0.0, cos25]];
        let rejection = ShadowDenoiseFrame {
            width: 1,
            height: 1,
            mask: &mask,
            depth: &depth,
            normals: &current_normals,
            velocity: &velocity,
            history_mask: &history_mask,
            history_depth: &depth,
            history_normals: &rotated45,
            depth_ab: [-0.1, 0.0],
        };
        assert_eq!(temporal_pixel(&rejection, &params(), 0, 0), 1.0, "45° precisa rejeitar");
        let acceptance = ShadowDenoiseFrame {
            history_normals: &rotated25,
            ..rejection
        };
        let merged = temporal_pixel(&acceptance, &params(), 0, 0);
        assert!((merged - 0.1).abs() < 1e-6, "25° precisa aceitar: {merged}");
    }

    #[test]
    fn idempotente_em_mascara_constante_zero_e_um() {
        let (w, h) = (8_u32, 8_u32);
        let count = (w * h) as usize;
        for value in [0.0_f32, 1.0] {
            let mask = vec![value; count];
            let depth = vec![0.1 / 3.0; count];
            let normals = vec![[0.0, 0.0, 1.0]; count];
            let velocity = vec![[0.0, 0.0]; count];
            let frame = ShadowDenoiseFrame {
                width: w,
                height: h,
                mask: &mask,
                depth: &depth,
                normals: &normals,
                velocity: &velocity,
                history_mask: &mask,
                history_depth: &depth,
                history_normals: &normals,
                depth_ab: [-0.1, 0.0],
            };
            let out = denoise_frame(&frame, &params());
            for got in out {
                assert_eq!(got, value, "máscara constante {value} deve sair exata");
            }
        }
    }

    #[test]
    fn pesos_b3_sao_os_literais_da_spec() {
        assert_eq!(B3, [0.0625, 0.25, 0.375, 0.25, 0.0625]);
        assert_eq!(B3.iter().sum::<f32>(), 1.0);
    }

    #[test]
    fn parametros_padrao_sao_os_da_spec() {
        let p = params();
        assert_eq!(p.iterations, SHADOW_DENOISE_ITERATIONS);
        assert_eq!(p.alpha, SHADOW_DENOISE_DEFAULT_ALPHA);
        assert_eq!(p.depth_rel, SHADOW_DENOISE_DEPTH_REL);
        assert_eq!(p.depth_abs, SHADOW_DENOISE_DEPTH_ABS);
        assert_eq!(p.normal_cos, SHADOW_DENOISE_NORMAL_COS);
        assert!((3..=5).contains(&p.iterations), "plano exige 3–5 iterações à-trous");
    }
}
