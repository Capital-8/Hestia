//! Espelho em CPU do DOF (`shaders/dof.wgsl`): mesmo CoC de lente fina, mesmos tiles de 16 px, mesmo
//! presort near/far, mesmo gather de 33 taps, mesma mediana e mesmo upsample.
//!
//! Oráculo dos testes unitários (valores literais da spec) e do teste de GPU ignorado. Não entra no
//! caminho de render: o DOF roda na GPU. Qualquer mudança de fórmula aqui exige a mesma mudança no
//! WGSL (mesma ordem de operações e mesmos arredondamentos).

use crate::dof::{
    DofParams, DOF_CLAMP_SIGMA, DOF_COVERAGE_SCALE, DOF_DENOM_EPS, DOF_FAR_M, DOF_GATHER_TAPS, DOF_GATHER_TAPS_V1, DOF_HALF_RES_SCALE, DOF_MIN_BLUR_PX,
    DOF_MIN_FOCUS_MULT, DOF_NEAR_FAR_BAND_CAP_M, DOF_PI, DOF_PSF_CAP, DOF_PSF_RADIUS_CLAMP, DOF_R2_X, DOF_R2_Y, DOF_TILE_SIZE, DOF_WEIGHT_EPS,
};

/// Entrada da referência em CPU: cor HDR linear, profundidade bruta reverse-Z e o par `(a, b)` da
/// reconstrução (`linear = −a/(raw − b)`, o mesmo da câmera).
#[derive(Debug, Clone, PartialEq)]
pub struct DofFrame {
    pub width: u32,
    pub height: u32,
    /// Cor linear, linha a linha (`width·height` texels).
    pub color: Vec<[f32; 3]>,
    /// Profundidade bruta reverse-Z (`0` = céu), linha a linha.
    pub depth: Vec<f32>,
}

/// Profundidade linear da bruta reverse-Z; `raw ≤ 0` ou denominador nulo devolve "sem geometria".
#[must_use]
pub fn linear_depth(depth_ab: [f32; 2], raw: f32) -> f32 {
    if raw <= 0.0 {
        return DOF_FAR_M;
    }
    let denominator = raw - depth_ab[1];
    if denominator.abs() < DOF_DENOM_EPS {
        return DOF_FAR_M;
    }
    -depth_ab[0] / denominator
}

/// CoC com sinal em pixels da resolução cheia: positivo atrás do foco (far), negativo à frente (near).
#[must_use]
pub fn signed_coc_px(params: &DofParams, width: u32, height: u32, z: f32) -> f32 {
    let strength = params.coc_strength_px(height);
    let max_radius = params.max_radius_px(width);
    if strength <= 0.0 || max_radius <= 0.0 || z.is_nan() || z <= 0.0 || z >= DOF_FAR_M {
        return 0.0;
    }
    let denominator = z * (params.focus_m - params.focal_length_m);
    if denominator.abs() < DOF_DENOM_EPS {
        return 0.0;
    }
    (strength * (z - params.focus_m) / denominator).clamp(-max_radius, max_radius)
}

/// CoC sem sinal (raio do disco) em pixels da resolução cheia.
#[must_use]
pub fn coc_px(params: &DofParams, width: u32, height: u32, z: f32) -> f32 {
    signed_coc_px(params, width, height, z).abs()
}

/// Energia do disco de bokeh: `min(1/(π·r²), 2/π)`.
#[must_use]
pub fn psf(radius_px: f32) -> f32 {
    let radius = radius_px.max(DOF_PSF_RADIUS_CLAMP);
    (1.0 / (DOF_PI * radius * radius)).min(DOF_PSF_CAP)
}

/// `smoothstep(0, 1, t)` com `t` já recortado em `[0, 1]` (o mesmo do WGSL).
fn smoothstep01(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Peso do lado near do tile: `smoothstep((maxZ − z)/banda)` (1 no mais próximo); sem banda
/// (`< 1e-6`) devolve 0,5 (o tile não separa lados).
#[must_use]
pub fn near_weight(tile: [f32; 4], z: f32) -> f32 {
    let span = (tile[0] - tile[2]).max(0.0);
    let band = span * 0.5;
    let band = if band < DOF_NEAR_FAR_BAND_CAP_M { band } else { DOF_NEAR_FAR_BAND_CAP_M };
    if band <= DOF_DENOM_EPS {
        return 0.5;
    }
    smoothstep01((tile[0] - z) / band)
}

/// Rotação do kernel de bokeh (a mesma matriz vinda da CPU no WGSL).
fn rotate(v: [f32; 2], params: &DofParams) -> [f32; 2] {
    let (sin, cos) = params.kernel_angle_rad.sin_cos();
    [cos * v[0] - sin * v[1], sin * v[0] + cos * v[1]]
}

fn index(x: u32, y: u32, width: u32) -> usize {
    (y * width + x) as usize
}

/// Classificação por tiles de 16×16 com 20 amostras R2; devolve `[maxZ, maxCoC, minZ, 1]` por tile.
#[must_use]
pub fn classify_tiles(params: &DofParams, frame: &DofFrame) -> Vec<[f32; 4]> {
    let width = frame.width.max(1);
    let height = frame.height.max(1);
    let tiles_x = width.div_ceil(DOF_TILE_SIZE);
    let tiles_y = height.div_ceil(DOF_TILE_SIZE);
    let mut tiles = vec![[0.0_f32; 4]; (tiles_x * tiles_y) as usize];
    for ty in 0..tiles_y {
        for tx in 0..tiles_x {
            let mut max_z = 0.0_f32;
            let mut max_coc = 0.0_f32;
            let mut min_z = DOF_FAR_M;
            for sample in 0..crate::dof::DOF_CLASSIFY_SAMPLES {
                let i = sample as f32;
                let r2 = [fract(i * DOF_R2_X), fract(i * DOF_R2_Y)];
                let offset = [((r2[0] * DOF_TILE_SIZE as f32).floor()) as i32, ((r2[1] * DOF_TILE_SIZE as f32).floor()) as i32];
                let x = (tx * DOF_TILE_SIZE) as i32 + offset[0];
                let y = (ty * DOF_TILE_SIZE) as i32 + offset[1];
                let x = x.clamp(0, width as i32 - 1) as u32;
                let y = y.clamp(0, height as i32 - 1) as u32;
                let z = linear_depth(params.depth_ab, frame.depth[index(x, y, width)]);
                let coc = coc_px(params, width, height, z);
                max_z = max_z.max(z);
                max_coc = max_coc.max(coc);
                min_z = min_z.min(z);
            }
            min_z = min_z.max(params.focus_m * DOF_MIN_FOCUS_MULT);
            tiles[(ty * tiles_x + tx) as usize] = [max_z, max_coc, min_z, 1.0];
        }
    }
    tiles
}

fn fract(value: f32) -> f32 {
    value - value.floor()
}

fn tile_of(x: u32, y: u32, tiles: &[[f32; 4]], width: u32) -> [f32; 4] {
    let tiles_x = width.div_ceil(DOF_TILE_SIZE);
    let tx = (x / DOF_TILE_SIZE).min(tiles_x - 1);
    let ty = (y / DOF_TILE_SIZE).min(tiles.len() as u32 / tiles_x - 1);
    tiles[(ty * tiles_x + tx) as usize]
}

/// Presort em meia resolução: devolve `(downsampled, presort)`, ambos com `half_w·half_h`.
fn presort(params: &DofParams, frame: &DofFrame, tiles: &[[f32; 4]]) -> (Vec<[f32; 3]>, Vec<[f32; 4]>) {
    let width = frame.width.max(1);
    let height = frame.height.max(1);
    let half_w = width.div_ceil(2);
    let half_h = height.div_ceil(2);
    let mut down = vec![[0.0_f32; 3]; (half_w * half_h) as usize];
    let mut presort = vec![[0.0_f32; 4]; (half_w * half_h) as usize];
    for hy in 0..half_h {
        for hx in 0..half_w {
            let fx = (hx * 2).min(width - 1);
            let fy = (hy * 2).min(height - 1);
            let z0 = linear_depth(params.depth_ab, frame.depth[index(fx, fy, width)]);
            let tile = tile_of(fx, fy, tiles, width);
            let w_near0 = near_weight(tile, z0);
            let w_far0 = 1.0 - w_near0;
            let c0 = signed_coc_px(params, width, height, z0);
            let psf0 = psf(c0.abs());
            let center = frame.color[index(fx, fy, width)];
            let step = (c0.abs() * DOF_HALF_RES_SCALE / DOF_COVERAGE_SCALE).max(1.0);
            let mut far_c = [0.0_f32; 3];
            let mut far_w = 0.0_f32;
            let mut near_c = [0.0_f32; 3];
            let mut near_w = 0.0_f32;
            for tap_index in 0..crate::dof::DOF_PRESORT_TAPS {
                let angle = tap_index as f32 * (DOF_PI / 4.0);
                let direction = rotate([angle.cos(), angle.sin()], params);
                let offset = [(direction[0] * step) as i32, (direction[1] * step) as i32];
                let x = (fx as i32 + offset[0]).clamp(0, width as i32 - 1) as u32;
                let y = (fy as i32 + offset[1]).clamp(0, height as i32 - 1) as u32;
                let z = linear_depth(params.depth_ab, frame.depth[index(x, y, width)]);
                let w = near_weight(tile, z);
                let energy = psf(signed_coc_px(params, width, height, z).abs());
                let color = frame.color[index(x, y, width)];
                for k in 0..3 {
                    far_c[k] += color[k] * (energy * (1.0 - w));
                    near_c[k] += color[k] * (energy * w);
                }
                far_w += energy * (1.0 - w);
                near_w += energy * w;
            }
            let far_avg = if far_w > DOF_WEIGHT_EPS {
                [far_c[0] / far_w, far_c[1] / far_w, far_c[2] / far_w]
            } else {
                center
            };
            let near_avg = if near_w > DOF_WEIGHT_EPS {
                [near_c[0] / near_w, near_c[1] / near_w, near_c[2] / near_w]
            } else {
                center
            };
            let down_color = [0, 1, 2].map(|k| far_avg[k] + (near_avg[k] - far_avg[k]) * w_near0);
            let slot = index(hx, hy, half_w);
            down[slot] = down_color;
            presort[slot] = [c0, psf0 * w_far0, psf0 * w_near0, 1.0];
        }
    }
    (down, presort)
}

/// Gather de bokeh com 33 taps, separação near/far e alfa de cobertura.
fn gather(params: &DofParams, frame: &DofFrame, down: &[[f32; 3]], presort: &[[f32; 4]]) -> Vec<[f32; 3]> {
    let width = frame.width.max(1);
    let height = frame.height.max(1);
    let half_w = width.div_ceil(2);
    let half_h = height.div_ceil(2);
    let taps = &DOF_GATHER_TAPS[..DOF_GATHER_TAPS_V1 as usize];
    let mut filtered = vec![[0.0_f32; 3]; (half_w * half_h) as usize];
    for hy in 0..half_h {
        for hx in 0..half_w {
            let p = index(hx, hy, half_w);
            let c0 = presort[p][0];
            let center = down[p];
            let min_blur = if params.min_blur_px.is_finite() { params.min_blur_px.max(0.0) } else { 0.0 };
            if c0.abs() < min_blur {
                filtered[p] = center;
                continue;
            }
            let step_norm = DOF_COVERAGE_SCALE / c0.abs().max(DOF_DENOM_EPS);
            let mut far_c = [0.0_f32; 3];
            let mut far_a = 0.0_f32;
            let mut near_c = [0.0_f32; 3];
            let mut near_a = 0.0_f32;
            for tap in taps {
                let direction = rotate([tap[0], tap[1]], params);
                let offset = [
                    (direction[0] * (c0.abs() * DOF_HALF_RES_SCALE)) as i32,
                    (direction[1] * (c0.abs() * DOF_HALF_RES_SCALE)) as i32,
                ];
                let x = hx as i32 + offset[0];
                let y = hy as i32 + offset[1];
                if x < 0 || y < 0 || x >= half_w as i32 || y >= half_h as i32 {
                    continue;
                }
                let q = index(x as u32, y as u32, half_w);
                let pre = presort[q];
                let coverage = (pre[0].abs() * step_norm - tap[2] + 1.0).clamp(0.0, 1.0);
                let w_far = pre[1] * coverage;
                let w_near = pre[2] * coverage;
                let color = down[q];
                for k in 0..3 {
                    far_c[k] += color[k] * w_far;
                    near_c[k] += color[k] * w_near;
                }
                far_a += w_far;
                near_a += w_near;
            }
            let far_avg = if far_a > DOF_WEIGHT_EPS {
                [far_c[0] / far_a, far_c[1] / far_a, far_c[2] / far_a]
            } else {
                center
            };
            let near_avg = if near_a > DOF_WEIGHT_EPS {
                [near_c[0] / near_a, near_c[1] / near_a, near_c[2] / near_a]
            } else {
                center
            };
            let alpha = (near_a / (psf(c0.abs()) * DOF_GATHER_TAPS_V1 as f32).max(DOF_WEIGHT_EPS)).clamp(0.0, 1.0);
            filtered[p] = [0, 1, 2].map(|k| far_avg[k] + (near_avg[k] - far_avg[k]) * alpha);
        }
    }
    filtered
}

/// Mediana exata de 9 valores (ordenação por inserção), a mesma rede do WGSL.
#[must_use]
pub fn median9(mut values: [f32; 9]) -> f32 {
    for i in 1..9 {
        let x = values[i];
        let mut j = i;
        while j > 0 && values[j - 1] > x {
            values[j] = values[j - 1];
            j -= 1;
        }
        values[j] = x;
    }
    values[4]
}

/// Mediana 3×3 em meia resolução quando o tile tem CoC ≥ mínimo; senão passa o filtrado.
fn median_pass(params: &DofParams, frame: &DofFrame, tiles: &[[f32; 4]], filtered: &[[f32; 3]]) -> Vec<[f32; 3]> {
    let width = frame.width.max(1);
    let height = frame.height.max(1);
    let half_w = width.div_ceil(2);
    let half_h = height.div_ceil(2);
    let mut median = vec![[0.0_f32; 3]; (half_w * half_h) as usize];
    for hy in 0..half_h {
        for hx in 0..half_w {
            let p = index(hx, hy, half_w);
            let tile = tile_of((hx * 2).min(width - 1), (hy * 2).min(height - 1), tiles, width);
            let min_blur = if params.min_blur_px.is_finite() { params.min_blur_px.max(0.0) } else { 0.0 };
            if tile[1] < min_blur {
                median[p] = filtered[p];
                continue;
            }
            let mut values = [[0.0_f32; 9]; 3];
            let mut next = [0_usize; 3];
            for dy in -1_i32..=1 {
                for dx in -1_i32..=1 {
                    let x = (hx as i32 + dx).clamp(0, half_w as i32 - 1) as u32;
                    let y = (hy as i32 + dy).clamp(0, half_h as i32 - 1) as u32;
                    let color = filtered[index(x, y, half_w)];
                    for k in 0..3 {
                        values[k][next[k]] = color[k];
                        next[k] += 1;
                    }
                }
            }
            median[p] = [median9(values[0]), median9(values[1]), median9(values[2])];
        }
    }
    median
}

fn clamp_perceptual(median: &[[f32; 3]], hx: u32, hy: u32, half_w: u32, half_h: u32, sigma: f32) -> [f32; 3] {
    let center = median[index(hx, hy, half_w)];
    if sigma <= 0.0 {
        return center;
    }
    let mut m1 = [0.0_f32; 3];
    let mut m2 = [0.0_f32; 3];
    for dy in -1_i32..=1 {
        for dx in -1_i32..=1 {
            let x = (hx as i32 + dx).clamp(0, half_w as i32 - 1) as u32;
            let y = (hy as i32 + dy).clamp(0, half_h as i32 - 1) as u32;
            let color = median[index(x, y, half_w)];
            for k in 0..3 {
                m1[k] += color[k];
                m2[k] += color[k] * color[k];
            }
        }
    }
    let mut out = [0.0_f32; 3];
    for k in 0..3 {
        let mean = m1[k] / 9.0;
        let deviation = (m2[k] / 9.0 - mean * mean).max(0.0).sqrt();
        out[k] = center[k].clamp(mean - sigma * deviation, mean + sigma * deviation);
    }
    out
}

/// Upsample: `mix(nítido, filtrado, smoothstep(1, 2, CoC do tile))`, com o clamp perceptual.
fn upsample(params: &DofParams, frame: &DofFrame, tiles: &[[f32; 4]], median: &[[f32; 3]]) -> Vec<[f32; 3]> {
    let width = frame.width.max(1);
    let height = frame.height.max(1);
    let half_w = width.div_ceil(2);
    let half_h = height.div_ceil(2);
    let mut out = vec![[0.0_f32; 3]; (width * height) as usize];
    let sigma = if params.clamp_sigma.is_finite() { params.clamp_sigma.max(0.0) } else { 0.0 };
    for y in 0..height {
        for x in 0..width {
            let sharp = frame.color[index(x, y, width)];
            let hx = (x / 2).min(half_w - 1);
            let hy = (y / 2).min(half_h - 1);
            let filtered = clamp_perceptual(median, hx, hy, half_w, half_h, sigma);
            let tile = tile_of(x, y, tiles, width);
            let blend = (tile[1] - 1.0).clamp(0.0, 1.0);
            let smooth = blend * blend * (3.0 - 2.0 * blend);
            out[index(x, y, width)] = [0, 1, 2].map(|k| sharp[k] + (filtered[k] - sharp[k]) * smooth);
        }
    }
    out
}

/// Referência completa do frame: classificação → presort → gather → mediana → upsample.
///
/// Desligado (`!params.is_enabled`) devolve a cor de entrada **bit a bit**.
#[must_use]
pub fn process(params: &DofParams, frame: &DofFrame) -> Vec<[f32; 3]> {
    let width = frame.width.max(1);
    let height = frame.height.max(1);
    assert_eq!(frame.color.len(), (width * height) as usize, "dof_cpu: cor com tamanho errado");
    assert_eq!(frame.depth.len(), (width * height) as usize, "dof_cpu: profundidade com tamanho errado");
    if !params.is_enabled(width, height) {
        return frame.color.clone();
    }
    let tiles = classify_tiles(params, frame);
    let (down, presort) = presort(params, frame, &tiles);
    let filtered = gather(params, frame, &down, &presort);
    let median = median_pass(params, frame, &tiles, &filtered);
    upsample(params, frame, &tiles, &median)
}

/// Sigma padrão do clamp perceptual (reexportado para os testes e para o relatório).
#[must_use]
pub const fn default_clamp_sigma() -> f32 {
    DOF_CLAMP_SIGMA
}

/// CoC mínimo padrão do gather (reexportado para os testes).
#[must_use]
pub const fn default_min_blur_px() -> f32 {
    DOF_MIN_BLUR_PX
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params_ligados() -> DofParams {
        DofParams {
            enabled: true,
            focus_m: 5.0,
            focal_length_m: 0.05,
            f_number: 2.8,
            sensor_height_m: 0.024,
            depth_ab: [-0.1, 0.0],
            ..DofParams::default()
        }
    }

    /// Frame 6×4 com valores "feios" (bits não redondos) para o teste bit a bit.
    fn frame_pequeno() -> DofFrame {
        let width = 6;
        let height = 4;
        let color = (0..width * height)
            .map(|i| [0.1 + i as f32 * 0.013, 0.7 - i as f32 * 0.007, 0.3 + i as f32 * 0.011])
            .collect();
        let depth = (0..width * height).map(|i| 0.9 - i as f32 * 0.01).collect();
        DofFrame { width, height, color, depth }
    }

    #[test]
    fn desligado_devolve_a_entrada_bit_a_bit() {
        let frame = frame_pequeno();
        let desligado = DofParams {
            enabled: false,
            ..params_ligados()
        };
        let out = process(&desligado, &frame);
        assert_eq!(out.len(), frame.color.len());
        for (got, want) in out.iter().zip(frame.color.iter()) {
            for k in 0..3 {
                assert_eq!(got[k].to_bits(), want[k].to_bits(), "canal {k} mudou desligado");
            }
        }
        // `coc_scale = 0` também desliga (a força do CoC é zero).
        let sem_forca = DofParams {
            coc_scale: 0.0,
            ..params_ligados()
        };
        let out = process(&sem_forca, &frame);
        for (got, want) in out.iter().zip(frame.color.iter()) {
            for k in 0..3 {
                assert_eq!(got[k].to_bits(), want[k].to_bits(), "canal {k} mudou com escala zero");
            }
        }
    }

    #[test]
    #[allow(clippy::excessive_precision)]
    fn coc_de_lente_fina_tem_valores_literais() {
        // Cálculo independente (Python, fórmula de lente fina da SPEC §3.2): f = 50 mm, N = 2,8,
        // sensor 24 mm, 1080 px ⇒ força 40,17857142857144 px·m; foco 5 m.
        let params = params_ligados();
        let width = 1920;
        let height = 1080;
        let strength = params.coc_strength_px(height);
        assert!((strength - 40.178_571).abs() < 1e-4, "força = {strength}");
        let cases = [(10.0, 4.058_441_6), (100.0, 7.711_039), (2.0, 12.175_325)];
        for (z, expected) in cases {
            let got = coc_px(&params, width, height, z);
            assert!((got - expected).abs() < 1e-5, "z = {z}: {got} != {expected}");
        }
        // No plano de foco o CoC é exatamente zero e o sinal marca o lado do plano.
        assert_eq!(coc_px(&params, width, height, 5.0), 0.0);
        assert!(signed_coc_px(&params, width, height, 10.0) > 0.0);
        assert!(signed_coc_px(&params, width, height, 2.0) < 0.0);
    }

    #[test]
    fn coc_nos_limites_e_bordas_numericas() {
        let params = params_ligados();
        let width = 1920;
        let height = 1080;
        // Sem geometria, profundidade inválida e denominador degenerado: zero, nunca NaN/infinito.
        for z in [0.0, -1.0, f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
            let got = coc_px(&params, width, height, z);
            assert_eq!(got, 0.0, "z = {z}: {got}");
        }
        // Profundidade minúscula continua finita e limitada pelo raio máximo.
        let tiny = coc_px(&params, width, height, 1.0e-9);
        assert!(tiny.is_finite() && (0.0..=params.max_radius_px(width)).contains(&tiny), "tiny = {tiny}");
        // Raio máximo pequeno: o CoC satura exatamente no limite (1920 × 0,0005 = 0,96 px).
        let clampado = DofParams {
            max_radius_fraction: 0.0005,
            ..params_ligados()
        };
        assert!((coc_px(&clampado, width, height, 100.0) - 0.96).abs() < 1e-5);
        // Foco antes do comprimento focal e abertura inválida: finito e zero, respectivamente.
        let foco_curto = DofParams {
            focus_m: 0.04,
            ..params_ligados()
        };
        assert!(coc_px(&foco_curto, width, height, 10.0).is_finite());
        let sem_abertura = DofParams {
            f_number: 0.0,
            ..params_ligados()
        };
        assert_eq!(coc_px(&sem_abertura, width, height, 10.0), 0.0);
    }

    #[test]
    #[allow(clippy::approx_constant)]
    fn psf_do_disco_capa_em_dois_sobre_pi() {
        // 2/π = 0,63661977; 1/(π·4) = 0,07957747; 1/(π·576) = 0,0005526216.
        assert!((psf(0.0) - 0.636_619_8).abs() < 1e-7);
        assert!((psf(0.5) - 0.636_619_8).abs() < 1e-7);
        assert!((psf(2.0) - 0.079_577_47).abs() < 1e-8);
        assert!((psf(24.0) - 0.000_552_621_6).abs() < 1e-9);
        // Nunca negativo nem acima do cap.
        for r in [0.0, 0.1, 1.0, 10.0, 1.0e4] {
            let p = psf(r);
            assert!((0.0..=DOF_PSF_CAP).contains(&p), "r = {r}: {p}");
        }
    }

    #[test]
    fn cor_constante_preserva_a_energia_em_todas_as_etapas() {
        let width = 24;
        let height = 24;
        let color = [0.25, 0.5, 0.75];
        // Profundidades de 1 m a 24 m (raw = 0,1/z com depth_ab = (−0,1; 0)): todas as etapas ligadas.
        let depth = (0..width * height).map(|i| 0.1 / (1.0 + (i % 24) as f32)).collect();
        let frame = DofFrame {
            width,
            height,
            color: vec![color; (width * height) as usize],
            depth,
        };
        let params = DofParams {
            max_radius_fraction: 0.5,
            clamp_sigma: 0.0,
            ..params_ligados()
        };
        let out = process(&params, &frame);
        for (i, pixel) in out.iter().enumerate() {
            for (k, got) in pixel.iter().enumerate() {
                assert!(got.is_finite(), "pixel {i} canal {k} não finito");
                assert!((got - color[k]).abs() < 1e-6, "pixel {i} canal {k}: {got} != {}", color[k]);
            }
        }
    }

    #[test]
    fn gradiente_nao_cria_energia_nem_nan() {
        let width = 32;
        let height = 16;
        let color: Vec<[f32; 3]> = (0..width * height)
            .map(|i| {
                let x = (i % width) as f32 / (width - 1) as f32;
                let y = (i / width) as f32 / (height - 1) as f32;
                [x, y, 0.5 * (x + y)]
            })
            .collect();
        let depth = (0..width * height).map(|i| 0.1 / (2.0 + (i / width) as f32 * 3.0)).collect();
        let frame = DofFrame {
            width,
            height,
            color: color.clone(),
            depth,
        };
        let params = DofParams {
            max_radius_fraction: 0.5,
            ..params_ligados()
        };
        let out = process(&params, &frame);
        let (mut lo, mut hi) = (f32::INFINITY, f32::NEG_INFINITY);
        for pixel in &color {
            for c in pixel {
                lo = lo.min(*c);
                hi = hi.max(*c);
            }
        }
        for (i, pixel) in out.iter().enumerate() {
            for (k, got) in pixel.iter().enumerate() {
                assert!(got.is_finite(), "pixel {i} canal {k} não finito");
                assert!(*got >= lo - 1e-6 && *got <= hi + 1e-6, "pixel {i} canal {k}: {got} fora de [{lo}, {hi}]");
            }
        }
    }

    #[test]
    fn determinismo_tres_execucoes_mesmo_hash() {
        let width = 20;
        let height = 12;
        let color: Vec<[f32; 3]> = (0..width * height).map(|i| [0.1 + i as f32 * 0.001, 0.2, 0.9 - i as f32 * 0.002]).collect();
        let depth = (0..width * height).map(|i| 0.1 / (2.0 + (i % 11) as f32 * 1.7)).collect();
        let frame = DofFrame { width, height, color, depth };
        let params = params_ligados();
        let hash = |values: &[[f32; 3]]| {
            let mut h = 0xcbf2_9ce4_8422_2325_u64;
            for value in values {
                for channel in value {
                    for byte in channel.to_bits().to_le_bytes() {
                        h ^= u64::from(byte);
                        h = h.wrapping_mul(0x100_0000_01b3);
                    }
                }
            }
            h
        };
        let first = process(&params, &frame);
        let second = process(&params, &frame);
        let third = process(&params, &frame);
        assert_eq!(hash(&first), hash(&second));
        assert_eq!(hash(&second), hash(&third));
        assert_ne!(hash(&first), 0);
    }

    #[test]
    fn mediana_de_nove_e_a_quinta_estatistica() {
        // Valores 0,1…0,9 embaralhados; a mediana independente é 0,5.
        assert_eq!(median9([0.9, 0.1, 0.5, 0.3, 0.8, 0.2, 0.7, 0.4, 0.6]), 0.5);
        // Com repetição: 0,0 0,0 0,0 0,4 0,4 0,4 1,0 1,0 1,0 ⇒ mediana 0,4.
        assert_eq!(median9([1.0, 0.0, 0.4, 1.0, 0.4, 0.0, 0.4, 1.0, 0.0]), 0.4);
        // Monotônico não muda a ordem.
        assert_eq!(median9([0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]), 0.4);
    }

    #[test]
    fn tile_de_profundidade_uniforme_aplica_o_piso_de_cinco_focos() {
        let width = 16;
        let height = 16;
        // depth_ab = (−1; 0) e raw = 0,25 ⇒ z = 4,0 m; foco 4 m ⇒ CoC = 0.
        let params = DofParams {
            focus_m: 4.0,
            depth_ab: [-1.0, 0.0],
            ..params_ligados()
        };
        let frame = DofFrame {
            width,
            height,
            color: vec![[0.5; 3]; (width * height) as usize],
            depth: vec![0.25; (width * height) as usize],
        };
        let tiles = classify_tiles(&params, &frame);
        assert_eq!(tiles.len(), 1);
        // max_z = 4; max_coc = 0; min_z = max(4, 5·4 = 20) = 20 (piso da SPEC §3.3).
        assert_eq!(tiles[0], [4.0, 0.0, 20.0, 1.0]);
    }

    #[test]
    fn peso_near_e_um_no_mais_proximo_e_zero_no_mais_distante() {
        // Tile com maxZ = 10 m e minZ = 2 m: banda = min(2,5; 4) = 2,5 m.
        let tile = [10.0, 0.0, 2.0, 1.0];
        assert_eq!(near_weight(tile, 2.0), 1.0);
        assert_eq!(near_weight(tile, 10.0), 0.0);
        // t = (10 − 8)/2,5 = 0,8 ⇒ 0,8²·(3 − 1,6) = 0,896; t = 0,4 ⇒ 0,16·2,2 = 0,352.
        assert!((near_weight(tile, 8.0) - 0.896).abs() < 1e-6);
        assert!((near_weight(tile, 9.0) - 0.352).abs() < 1e-6);
        // Sem banda (tile plano) os dois lados pesam igual.
        assert_eq!(near_weight([4.0, 0.0, 4.0, 1.0], 4.0), 0.5);
    }

    #[test]
    fn constantes_reexportadas_batem_com_a_spec() {
        assert!((default_clamp_sigma() - 0.85).abs() < 1e-7);
        assert!((default_min_blur_px() - 2.0).abs() < 1e-7);
    }
}
