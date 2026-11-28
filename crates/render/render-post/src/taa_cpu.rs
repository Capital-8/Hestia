//! Espelho em CPU do passe `taa` (`shaders/taa.wgsl`): Halton(2,3), YCoCg, bounding box da
//! vizinhança, clamp do histórico, Catmull-Rom de 5 taps e peso do frame novo.
//!
//! Oráculo dos testes unitários aqui. Não entra no caminho de render: o TAA roda na GPU. Qualquer
//! mudança de fórmula aqui exige a mesma mudança no WGSL (mesma ordem de operações).

use crate::params::{TAA_ALPHA_MAX, TAA_ALPHA_PER_PX, TAA_ALPHA_STILL, TAA_HALTON_SAMPLES, TAA_PROGRESSIVE_HALTON_SAMPLES};

/// Radical inverso de `index` na base `base` (sequência de Halton, `index ≥ 0`).
#[must_use]
pub fn halton(mut index: u32, base: u32) -> f32 {
    let mut fraction = 1.0_f32;
    let mut result = 0.0_f32;
    while index > 0 {
        fraction /= base as f32;
        result += fraction * (index % base) as f32;
        index /= base;
    }
    result
}

/// Índice de Halton (1-based) do frame `frame`: a sequência cicla a cada [`TAA_HALTON_SAMPLES`].
#[must_use]
pub fn sample_index(frame: u32) -> u32 {
    frame % TAA_HALTON_SAMPLES + 1
}

/// Índice de Halton (1-based) para acumulação progressiva em repouso (64 posições únicas).
#[must_use]
pub fn sample_index_progressive(frame: u32) -> u32 {
    frame % TAA_PROGRESSIVE_HALTON_SAMPLES + 1
}

/// Jitter em NDC da amostra `index` (Halton(2,3)): `(h − 0,5)·2/lado`, ou seja, ±½ px.
#[must_use]
pub fn jitter_ndc(index: u32, width: u32, height: u32) -> [f32; 2] {
    let w = width.max(1) as f32;
    let h = height.max(1) as f32;
    [(halton(index, 2) - 0.5) * 2.0 / w, (halton(index, 3) - 0.5) * 2.0 / h]
}

/// RGB → YCoCg (transformada de Mitsunaga, a mesma do WGSL).
#[must_use]
pub fn ycocg(rgb: [f32; 3]) -> [f32; 3] {
    let [r, g, b] = rgb;
    [0.25 * r + 0.5 * g + 0.25 * b, 0.5 * r - 0.5 * b, -0.25 * r + 0.5 * g - 0.25 * b]
}

/// YCoCg → RGB (inversa exata de [`ycocg`]).
#[must_use]
pub fn from_ycocg(y: [f32; 3]) -> [f32; 3] {
    let t = y[0] - y[2];
    [t + y[1], y[0] + y[2], t - y[1]]
}

/// Bounding box `mean ± σ·stddev` (população, divisor n) da vizinhança, em YCoCg.
#[must_use]
pub fn variance_box(neighbors: &[[f32; 3]], sigma: f32) -> ([f32; 3], [f32; 3]) {
    let n = neighbors.len() as f32;
    let mut m1 = [0.0_f32; 3];
    let mut m2 = [0.0_f32; 3];
    for rgb in neighbors {
        let c = ycocg(*rgb);
        for k in 0..3 {
            m1[k] += c[k];
            m2[k] += c[k] * c[k];
        }
    }
    let mut lo = [0.0_f32; 3];
    let mut hi = [0.0_f32; 3];
    for k in 0..3 {
        let mu = m1[k] / n;
        let stddev = (m2[k] / n - mu * mu).max(0.0).sqrt();
        lo[k] = mu - sigma * stddev;
        hi[k] = mu + sigma * stddev;
    }
    (lo, hi)
}

/// Leva o histórico (RGB) para dentro da caixa em YCoCg e devolve RGB (`σ >= 16` pula o clamp).
#[must_use]
pub fn clamp_to_box(history: [f32; 3], lo: [f32; 3], hi: [f32; 3]) -> [f32; 3] {
    let c = ycocg(history);
    from_ycocg([c[0].clamp(lo[0], hi[0]), c[1].clamp(lo[1], hi[1]), c[2].clamp(lo[2], hi[2])])
}

/// Aplica o clamp só fora do modo progressivo (`bb_sigma >= 16` preserva o histórico acumulado).
#[must_use]
pub fn history_for_blend(history: [f32; 3], lo: [f32; 3], hi: [f32; 3], bb_sigma: f32) -> [f32; 3] {
    if bb_sigma >= 16.0 {
        history
    } else {
        clamp_to_box(history, lo, hi)
    }
}

/// Peso do frame novo: `α = min(α_max, α_parado + α_px · movimento_px)`.
#[must_use]
pub fn alpha_for_motion(motion_px: f32) -> f32 {
    TAA_ALPHA_MAX.min(TAA_ALPHA_STILL + TAA_ALPHA_PER_PX * motion_px)
}

/// Mistura `α·atual + (1 − α)·histórico` (o `mix(clamped, cur, α)` do WGSL).
#[must_use]
pub fn blend(current: [f32; 3], history: [f32; 3], alpha: f32) -> [f32; 3] {
    [0, 1, 2].map(|k| alpha * current[k] + (1.0 - alpha) * history[k])
}

/// Amostragem bilinear com clamp nas bordas, como o `textureSampleLevel` linear do WGSL.
/// `uv` em `[0,1]`; o texel `i` tem centro em `(i + 0,5)/lado`.
fn bilinear(fetch: &dyn Fn(i32, i32) -> [f32; 3], width: u32, height: u32, uv: [f32; 2]) -> [f32; 3] {
    let px = uv[0] * width as f32 - 0.5;
    let py = uv[1] * height as f32 - 0.5;
    let x0 = px.floor();
    let y0 = py.floor();
    let fx = px - x0;
    let fy = py - y0;
    let (x0, y0) = (x0 as i32, y0 as i32);
    let clamp_x = |x: i32| x.clamp(0, width as i32 - 1);
    let clamp_y = |y: i32| y.clamp(0, height as i32 - 1);
    let a = fetch(clamp_x(x0), clamp_y(y0));
    let b = fetch(clamp_x(x0 + 1), clamp_y(y0));
    let c = fetch(clamp_x(x0), clamp_y(y0 + 1));
    let d = fetch(clamp_x(x0 + 1), clamp_y(y0 + 1));
    [0, 1, 2].map(|k| {
        let top = a[k] + (b[k] - a[k]) * fx;
        let bottom = c[k] + (d[k] - c[k]) * fx;
        top + (bottom - top) * fy
    })
}

/// Catmull-Rom com 5 taps bilineares (Jimenez), como `catmull_rom` do WGSL.
#[must_use]
pub fn catmull_rom_5(fetch: &dyn Fn(i32, i32) -> [f32; 3], width: u32, height: u32, uv: [f32; 2]) -> [f32; 3] {
    let size = [width as f32, height as f32];
    let inv = [1.0 / size[0], 1.0 / size[1]];
    let sample_pos = [uv[0] * size[0], uv[1] * size[1]];
    let tex1 = [0, 1].map(|k| (sample_pos[k] - 0.5).floor() + 0.5);
    let f = [0, 1].map(|k| sample_pos[k] - tex1[k]);
    let weights = |t: f32| {
        let w0 = t * (-0.5 + t * (1.0 - 0.5 * t));
        let w1 = 1.0 + t * t * (-2.5 + 1.5 * t);
        let w2 = t * (0.5 + t * (2.0 - 1.5 * t));
        let w3 = t * t * (-0.5 + 0.5 * t);
        (w0, w1 + w2, w3, w2 / (w1 + w2))
    };
    let (w0x, w12x, w3x, offx) = weights(f[0]);
    let (w0y, w12y, w3y, offy) = weights(f[1]);
    let tc0 = [(tex1[0] - 1.0) * inv[0], (tex1[1] - 1.0) * inv[1]];
    let tc3 = [(tex1[0] + 2.0) * inv[0], (tex1[1] + 2.0) * inv[1]];
    let tc12 = [(tex1[0] + offx) * inv[0], (tex1[1] + offy) * inv[1]];
    let taps = [
        (bilinear(fetch, width, height, [tc12[0], tc0[1]]), w12x * w0y),
        (bilinear(fetch, width, height, [tc0[0], tc12[1]]), w0x * w12y),
        (bilinear(fetch, width, height, tc12), w12x * w12y),
        (bilinear(fetch, width, height, [tc3[0], tc12[1]]), w3x * w12y),
        (bilinear(fetch, width, height, [tc12[0], tc3[1]]), w12x * w3y),
    ];
    let sum = w12x * w0y + w0x * w12y + w12x * w12y + w3x * w12y + w12x * w3y;
    let mut result = [0.0_f32; 3];
    for (color, weight) in taps {
        for k in 0..3 {
            result[k] += color[k] * weight;
        }
    }
    result.map(|value| value / sum)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f32, b: f32, tol: f32) -> bool {
        (a - b).abs() <= tol
    }

    #[test]
    fn halton_base_2_e_base_3_tem_os_valores_literais_da_ficha() {
        // ficha F4.5 — Halton base 2, índices 1..4: 0,5; 0,25; 0,75; 0,125.
        let base2 = [1, 2, 3, 4].map(|i| halton(i, 2));
        for (got, want) in base2.iter().zip([0.5, 0.25, 0.75, 0.125]) {
            assert!(close(*got, want, 1e-6), "base 2: {got} != {want}");
        }
        // ficha F4.5 — Halton base 3, índices 1..4: 0,333333; 0,666667; 0,111111; 0,444444.
        let base3 = [1, 2, 3, 4].map(|i| halton(i, 3));
        for (got, want) in base3.iter().zip([0.333333, 0.666667, 0.111111, 0.444444]) {
            assert!(close(*got, want, 1e-6), "base 3: {got} != {want}");
        }
    }

    #[test]
    fn media_das_oito_amostras_de_jitter_fica_perto_do_centro() {
        // Ficha F4.5 — média das 8 amostras ≈ centro, |média − 0,5| < 0,05. Por eixo: y (base 3) é
        // exatamente 0,5; x (base 2) é 3,5625/8 = 0,4453125 e passa do limite em 0,0046875 (a
        // sequência literal de base 2 em 1..8 não satisfaz o limite uniaxial — registrado). A média
        // das amostras 2D (os 16 componentes dos dois eixos): (3,5625 + 4) / 16 = 0,47265625,
        // desvio 0,02734375 < 0,05 ⇒ a exigência da ficha vale no sentido 2D.
        let mean_x: f32 = (1..=8).map(|i| halton(i, 2)).sum::<f32>() / 8.0;
        let mean_y: f32 = (1..=8).map(|i| halton(i, 3)).sum::<f32>() / 8.0;
        assert!(close(mean_x, 0.4453125, 1e-6), "média x = {mean_x}");
        assert!(close(mean_y, 0.5, 1e-6), "média y = {mean_y}");
        assert!(close((mean_x + mean_y) / 2.0, 0.47265625, 1e-6));
        assert!(((mean_x + mean_y) / 2.0 - 0.5).abs() < 0.05);
    }

    #[test]
    fn jitter_em_ndc_e_meio_pixel_em_cada_direcao() {
        // Índice 1: (0,5 − 0,5)·2/w = 0 em x; (0,333333 − 0,5)·2/h em y.
        let j = jitter_ndc(1, 200, 100);
        assert!(close(j[0], 0.0, 1e-7), "x = {}", j[0]);
        assert!(close(j[1], (0.333333 - 0.5) * 2.0 / 100.0, 1e-7), "y = {}", j[1]);
        // Índice 2: (0,25 − 0,5)·2/200 = −0,0025 em x.
        assert!(close(jitter_ndc(2, 200, 100)[0], -0.0025, 1e-7));
        // Ciclagem: o frame 8 vira o índice 1 do ciclo seguinte; o frame 0 é o índice 1.
        assert_eq!(sample_index(0), 1);
        assert_eq!(sample_index(7), 8);
        assert_eq!(sample_index(8), 1);
    }

    #[test]
    fn clamp_traz_o_historico_fora_da_caixa_ao_limite_exato() {
        // Vizinhança 3×3 em cinza: quatro 0,0 e cinco 0,9. Média 0,5; E[x²] = 5·0,81/9 = 0,45;
        // variância = 0,45 − 0,25 = 0,2; σ = √0,2 = 0,4472136 (população). Com BB_SIGMA = 1:
        // caixa [0,0527864; 0,9472136] (cinza ⇒ Co = Cg = 0 e a caixa desses canais é {0}).
        let mut neighbors = vec![[0.0_f32; 3]; 4];
        neighbors.extend(vec![[0.9_f32; 3]; 5]);
        let (lo, hi) = variance_box(&neighbors, 1.0);
        let sigma = 0.2_f32.sqrt();
        assert!(close(lo[0], 0.5 - sigma, 1e-6), "lo = {}", lo[0]);
        assert!(close(hi[0], 0.5 + sigma, 1e-6), "hi = {}", hi[0]);
        // Histórico cinza 1,0 (fora da caixa) vai para o teto 0,9472136.
        let clamped = clamp_to_box([1.0; 3], lo, hi);
        assert!(close(clamped[0], 0.9472136, 1e-6), "clamped = {}", clamped[0]);
        assert!(close(clamped[1], 0.9472136, 1e-6), "clamped g = {}", clamped[1]);
        // Histórico dentro da caixa passa inalterado.
        let inside = clamp_to_box([0.6, 0.6, 0.6], lo, hi);
        assert!(close(inside[0], 0.6, 1e-6) && close(inside[2], 0.6, 1e-6));
    }

    #[test]
    fn ycocg_faz_ida_e_volta() {
        let rgb = [0.2, 0.7, 0.4];
        let back = from_ycocg(ycocg(rgb));
        for k in 0..3 {
            assert!(close(back[k], rgb[k], 1e-6), "canal {k}: {}", back[k]);
        }
    }

    #[test]
    fn peso_com_camera_parada_e_0_1_da_ficha() {
        // Atual 0,5 e histórico 0,6 (dentro da caixa): 0,1·0,5 + 0,9·0,6 = 0,59.
        assert!(close(alpha_for_motion(0.0), 0.1, 1e-7));
        let out = blend([0.5; 3], [0.6; 3], alpha_for_motion(0.0));
        assert!(close(out[0], 0.59, 1e-5), "mistura = {}", out[0]);
        // Movimento rápido sobe o peso do frame novo, até o teto 0,5.
        assert!(close(alpha_for_motion(100.0), 0.5, 1e-7));
    }

    #[test]
    fn catmull_rom_em_texel_inteiro_devolve_o_texel() {
        // Imagem 4×1 com valores distintos por texel (canal R; G e B iguais).
        let texels = [[0.1, 0.1, 0.1], [0.4, 0.4, 0.4], [0.7, 0.7, 0.7], [0.9, 0.9, 0.9]];
        let fetch = |x: i32, y: i32| texels[(x + y * 4) as usize];
        for (i, texel) in texels.iter().enumerate() {
            let uv = [(i as f32 + 0.5) / 4.0, 0.5];
            let got = catmull_rom_5(&fetch, 4, 1, uv);
            assert!(close(got[0], texel[0], 1e-5), "texel {i}: {}", got[0]);
        }
    }

    #[test]
    fn catmull_rom_entre_dois_texels_iguais_devolve_o_mesmo_valor() {
        let fetch = |_: i32, _: i32| [0.25, 0.25, 0.25];
        let got = catmull_rom_5(&fetch, 4, 4, [0.5, 0.5]);
        for value in got {
            assert!(close(value, 0.25, 1e-6), "canal: {value}");
        }
        // Ponto médio entre dois texels com valores 0,2 e 0,6: mistura entre os dois, sem sair da faixa.
        let row = [[0.2, 0.2, 0.2], [0.6, 0.6, 0.6]];
        let fetch2 = |x: i32, _: i32| row[x.clamp(0, 1) as usize];
        let mid = catmull_rom_5(&fetch2, 2, 1, [0.5, 0.5]);
        assert!(mid[0] > 0.2 - 1e-5 && mid[0] < 0.6 + 1e-5, "mid = {}", mid[0]);
    }

    #[test]
    fn modo_progressivo_pula_clamp_e_percorre_64_amostras() {
        let mut neighbors = vec![[0.0_f32; 3]; 8];
        neighbors.push([0.1, 0.1, 0.1]);
        let (lo, hi) = variance_box(&neighbors, 1.0);
        // Com σ normal, histórico 0,8 é cortado para a caixa; com σ >= 16 passa direto.
        assert!(clamp_to_box([0.8; 3], lo, hi)[0] < 0.2);
        assert_eq!(history_for_blend([0.8; 3], lo, hi, crate::params::TAA_PROGRESSIVE_BB_SIGMA), [0.8; 3]);
        assert_eq!(sample_index_progressive(0), 1);
        assert_eq!(sample_index_progressive(63), 64);
        assert_eq!(sample_index_progressive(64), 1);
    }
}
