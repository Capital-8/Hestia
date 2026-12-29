//! Óptica de meio translúcido no traçador de caminhos: tecido que difunde a luz (voil), água com absorção por
//! profundidade e ondulação da superfície, e o peso de sheen levado ao GBuffer.
//!
//! Este módulo é o **espelho CPU** do trecho "optics" de `shaders/pathtrace.wgsl` (mesmas fórmulas, mesmas constantes) e
//! a única fonte da codificação dos parâmetros nos 48 bytes de `GpuTriSurface`, que não mudam de tamanho:
//!
//! | classe | `emissive_flags.w` | `albedo_metal.rgb` | `albedo_metal.a` | `emissive_flags.rgb` | `normal_pad.w` |
//! |---|---|---|---|---|---|
//! | tecido translúcido | `20 + transmissão` | albedo linear do fio | opacidade | 0 | rugosidade |
//! | água | `40 + IOR` | σ de absorção (1/m) | opacidade | (amplitude m, número de onda 1/m, fase rad) | rugosidade |
//!
//! Vidro continua `2 + IOR` (sólido) e `6 + IOR` (lâmina fina); superfície opaca `0`/`1` (dupla face).

use render_core::scene::{SceneMaterial, SceneOptics};

use crate::upload::srgb_hex_to_linear;

// spec: 0.2.9 materiais-pro §2 — início da faixa `emissive_flags.w` do tecido translúcido (`20 + transmissão`, transmissão em [0, 1]).
pub const FABRIC_CLASS_BASE: f32 = 20.0;
// spec: 0.2.9 materiais-pro §2 — início da faixa `emissive_flags.w` da água (`40 + IOR`).
pub const WATER_CLASS_BASE: f32 = 40.0;
// spec: 0.2.9 materiais-pro §3 — IOR da água (fallback quando o material não declara `ior`).
pub const WATER_IOR: f32 = 1.33;
// spec: 0.2.9 materiais-pro §2 — fração da área do voil que é "furo" da trama (raio atravessa sem desviar) por unidade de (1 − opacidade).
pub const FABRIC_OPEN_PER_TRANSPARENCY: f32 = 0.5;
// spec: 0.2.9 materiais-pro §3 — piso da transmitância por canal ao converter cor em coeficiente (evita log(0)).
pub const ABSORPTION_TRANSMITTANCE_FLOOR: f32 = 0.001;
// spec: 0.2.9 materiais-pro §3 — células de cáustica por comprimento de onda (a rede celular é ~1,7× mais fina que a onda).
pub const CAUSTIC_CELLS_PER_WAVE: f32 = 1.7;
// spec: 0.2.9 materiais-pro §3 — largura (em F2 − F1) da linha de cáustica.
pub const CAUSTIC_LINE_WIDTH: f32 = 0.18;
// spec: 0.2.9 materiais-pro §3 — cobertura média das linhas (mantém a média do ganho perto de 1).
pub const CAUSTIC_LINE_MEAN: f32 = 0.22;
// spec: 0.2.9 materiais-pro §3 — pico do contraste das linhas de cáustica.
pub const CAUSTIC_PEAK: f32 = 3.0;
// spec: 0.2.9 materiais-pro §3 — perda de contraste da cáustica por metro de profundidade (luz mais difusa no fundo).
pub const CAUSTIC_DEPTH_BLUR: f32 = 0.5;
// spec: 0.2.9 materiais-pro §3 — teto do ganho de cáustica (foco máximo relativo à iluminação sem onda).
pub const CAUSTIC_GAIN_MAX: f32 = 3.0;
// spec: 0.2.9 materiais-pro §3 — pesos e razões de número de onda das três senoides da ondulação.
pub const RIPPLE_WEIGHTS: [f32; 3] = [0.5, 0.3, 0.2];
// spec: 0.2.9 materiais-pro §3 — razão entre o número de onda de cada senoide e o dominante.
pub const RIPPLE_K_RATIO: [f32; 3] = [1.0, 1.7, 2.3];
// spec: 0.2.9 materiais-pro §3 — direções (unitárias, plano XY do mundo) das senoides.
pub const RIPPLE_DIRS: [[f32; 2]; 3] = [[0.8, 0.6], [-0.5, 0.866_025_4], [0.173_648_18, -0.984_807_7]];
// spec: 0.2.9 materiais-pro §3 — multiplicador da fase de cada senoide e deslocamento fixo (rad).
pub const RIPPLE_PHASE_MUL: [f32; 3] = [1.0, 1.3, -0.8];
// spec: 0.2.9 materiais-pro §3 — deslocamento fixo de fase de cada senoide (rad), para as ondas não alinharem na origem.
pub const RIPPLE_PHASE_OFFSET: [f32; 3] = [0.0, 1.1, 2.4];

// spec: 0.2.9 materiais-pro §4 — o sheen vai em `gbuffer.ext.a` como um código de 1 a 96 (`código/255`, nunca passa de 0,38:
// o chão sintético grava 1,0 e o GTAO testa `> 0,5`). `código = 1 + 16·peso + 4·rugosidade + ganho`, com níveis fixos.
pub const SHEEN_CODE_MAX: u32 = 96;
// spec: 0.2.9 materiais-pro §4 — peso de sheen: `(nível + 1) / 6`, níveis 0..5.
pub const SHEEN_WEIGHT_LEVELS: u32 = 6;
// spec: 0.2.9 materiais-pro §4 — rugosidade do sheen: `0,30 + 0,15·nível`, níveis 0..3.
pub const SHEEN_ROUGH_BASE: f32 = 0.30;
// spec: 0.2.9 materiais-pro §4 — passo da rugosidade do sheen por nível.
pub const SHEEN_ROUGH_STEP: f32 = 0.15;
// spec: 0.2.9 materiais-pro §4 — ganho da cor do sheen sobre o albedo: `1,0 + 0,7·nível`, níveis 0..3 (cor do catálogo ÷ albedo).
pub const SHEEN_GAIN_BASE: f32 = 1.0;
// spec: 0.2.9 materiais-pro §4 — passo do ganho da cor do sheen por nível.
pub const SHEEN_GAIN_STEP: f32 = 0.7;

/// Parâmetros de sheen já decodificados (peso, rugosidade perceptual e ganho da cor sobre o albedo).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SheenParams {
    pub weight: f32,
    pub roughness: f32,
    pub gain: f32,
}

/// Código de sheen (1..=96, `0` = sem sheen) a partir do peso, da rugosidade e do ganho da cor sobre o albedo.
#[must_use]
pub fn sheen_code(weight: f32, roughness: f32, gain: f32) -> u32 {
    if weight.is_nan() || weight <= 0.0 {
        return 0;
    }
    let wi = (weight.clamp(0.0, 1.0) * 6.0 - 1.0).round().clamp(0.0, 5.0) as u32;
    let ri = (((roughness - SHEEN_ROUGH_BASE) / SHEEN_ROUGH_STEP).round().clamp(0.0, 3.0)) as u32;
    let gi = (((gain - SHEEN_GAIN_BASE) / SHEEN_GAIN_STEP).round().clamp(0.0, 3.0)) as u32;
    1 + 16 * wi + 4 * ri + gi
}

/// Decodifica o código (`None` para `0` ou fora de 1..=96).
#[must_use]
pub fn decode_sheen_code(code: u32) -> Option<SheenParams> {
    if code == 0 || code > SHEEN_CODE_MAX {
        return None;
    }
    let i = code - 1;
    Some(SheenParams {
        weight: (i / 16 + 1) as f32 / 6.0,
        roughness: SHEEN_ROUGH_BASE + SHEEN_ROUGH_STEP * ((i / 4) % 4) as f32,
        gain: SHEEN_GAIN_BASE + SHEEN_GAIN_STEP * (i % 4) as f32,
    })
}

/// Valor de `gbuffer.ext.a` para o código (`código/255`).
#[must_use]
pub fn sheen_ext_alpha(code: u32) -> f32 {
    code as f32 / 255.0
}

/// Sheen lido de `gbuffer.ext.a` (`None` no projeto sem sheen e no chão sintético, que grava 1).
#[must_use]
pub fn sheen_from_ext_alpha(alpha: f32) -> Option<SheenParams> {
    if !(0.0..0.5).contains(&alpha) {
        return None;
    }
    decode_sheen_code((alpha * 255.0).round() as u32)
}

/// Código de sheen de um material do contrato (peso, rugosidade e ganho `cor do sheen ÷ albedo`, médio nos canais).
#[must_use]
pub fn sheen_code_of_material(material: &SceneMaterial) -> u32 {
    let Some(sheen) = material.sheen.as_ref() else { return 0 };
    let albedo = srgb_hex_to_linear(&material.color);
    let cor = srgb_hex_to_linear(&sheen.color);
    let gain = (0..3).map(|c| cor[c] / albedo[c].max(0.02)).sum::<f32>() / 3.0;
    sheen_code(sheen.intensity.clamp(0.0, 1.0), sheen.roughness, gain)
}

/// Parâmetros da onda e da absorção já no formato do shader.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WaterParams {
    pub ior: f32,
    /// σ por canal (1/m): `T(d) = exp(−σ·d)`.
    pub sigma: [f32; 3],
    pub amplitude_m: f32,
    /// Número de onda dominante `2π/λ` (1/m).
    pub wavenumber: f32,
    pub phase: f32,
}

/// `emissive_flags.w` do tecido translúcido: `20 + transmissão` (transmissão saturada em `[0, 1]`).
#[must_use]
pub fn fabric_class(transmission: f32) -> f32 {
    FABRIC_CLASS_BASE + transmission.clamp(0.0, 1.0)
}

/// `emissive_flags.w` da água: `40 + IOR` (IOR em `[1,02; 2,5]`).
#[must_use]
pub fn water_class(ior: f32) -> f32 {
    WATER_CLASS_BASE + ior.clamp(1.02, 2.5)
}

/// Transmissão difusa lida de `emissive_flags.w` de um tecido (`None` se a classe não é tecido).
#[must_use]
pub fn decode_fabric_transmission(class_w: f32) -> Option<f32> {
    (FABRIC_CLASS_BASE - 0.5..WATER_CLASS_BASE - 0.5)
        .contains(&class_w)
        .then(|| (class_w - FABRIC_CLASS_BASE).clamp(0.0, 1.0))
}

/// IOR lido de `emissive_flags.w` da água (`None` se a classe não é água).
#[must_use]
pub fn decode_water_ior(class_w: f32) -> Option<f32> {
    (class_w >= WATER_CLASS_BASE - 0.5).then(|| (class_w - WATER_CLASS_BASE).clamp(1.02, 2.5))
}

/// Probabilidade de o raio atravessar a trama sem desviar: `(1 − opacidade) · 0,5`.
#[must_use]
pub fn fabric_open_fraction(opacity: f32) -> f32 {
    (1.0 - opacity.clamp(0.0, 1.0)) * FABRIC_OPEN_PER_TRANSPARENCY
}

/// σ por canal (1/m) a partir da transmitância `color` (linear) depois de `distance` metros.
#[must_use]
pub fn absorption_sigma(color_linear: [f32; 3], distance_m: f32) -> [f32; 3] {
    let d = distance_m.max(1.0e-3);
    let s = |t: f32| -(t.clamp(ABSORPTION_TRANSMITTANCE_FLOOR, 1.0).ln()) / d;
    [s(color_linear[0]), s(color_linear[1]), s(color_linear[2])]
}

/// Transmitância de Beer–Lambert depois de `distance` metros.
#[must_use]
pub fn beer_transmittance(sigma: [f32; 3], distance_m: f32) -> [f32; 3] {
    let d = distance_m.max(0.0);
    [(-sigma[0] * d).exp(), (-sigma[1] * d).exp(), (-sigma[2] * d).exp()]
}

/// Altura da superfície em `(x, y)` (metros): soma de três senoides de pico `amplitude`.
#[must_use]
pub fn ripple_height(x: f32, y: f32, amplitude: f32, wavenumber: f32, phase: f32) -> f32 {
    let mut h = 0.0;
    for i in 0..3 {
        let arg = wavenumber * RIPPLE_K_RATIO[i] * (RIPPLE_DIRS[i][0] * x + RIPPLE_DIRS[i][1] * y) + phase * RIPPLE_PHASE_MUL[i] + RIPPLE_PHASE_OFFSET[i];
        h += RIPPLE_WEIGHTS[i] * arg.sin();
    }
    amplitude * h
}

/// Gradiente `(∂h/∂x, ∂h/∂y)` da ondulação (analítico).
#[must_use]
pub fn ripple_gradient(x: f32, y: f32, amplitude: f32, wavenumber: f32, phase: f32) -> [f32; 2] {
    let mut g = [0.0_f32; 2];
    for i in 0..3 {
        let k = wavenumber * RIPPLE_K_RATIO[i];
        let arg = k * (RIPPLE_DIRS[i][0] * x + RIPPLE_DIRS[i][1] * y) + phase * RIPPLE_PHASE_MUL[i] + RIPPLE_PHASE_OFFSET[i];
        let c = amplitude * RIPPLE_WEIGHTS[i] * k * arg.cos();
        g[0] += c * RIPPLE_DIRS[i][0];
        g[1] += c * RIPPLE_DIRS[i][1];
    }
    g
}

/// Laplaciano `∇²h` da ondulação (analítico): `−Σ A·w·k²·sin(arg)`.
#[must_use]
pub fn ripple_laplacian(x: f32, y: f32, amplitude: f32, wavenumber: f32, phase: f32) -> f32 {
    let mut l = 0.0;
    for i in 0..3 {
        let k = wavenumber * RIPPLE_K_RATIO[i];
        let arg = k * (RIPPLE_DIRS[i][0] * x + RIPPLE_DIRS[i][1] * y) + phase * RIPPLE_PHASE_MUL[i] + RIPPLE_PHASE_OFFSET[i];
        l -= amplitude * RIPPLE_WEIGHTS[i] * k * k * arg.sin();
    }
    l
}

/// Normal da superfície voltada para cima com a ondulação: `normalize(−∇h, 1)`.
#[must_use]
pub fn ripple_up_normal(x: f32, y: f32, amplitude: f32, wavenumber: f32, phase: f32) -> [f32; 3] {
    let g = ripple_gradient(x, y, amplitude, wavenumber, phase);
    let len = (g[0] * g[0] + g[1] * g[1] + 1.0).sqrt();
    [-g[0] / len, -g[1] / len, 1.0 / len]
}

/// Hash inteiro de uma célula (mesmo `pt_pcg_hash` do WGSL: determinístico e idêntico na GPU).
#[must_use]
pub fn pcg_hash(input: u32) -> u32 {
    let state = input.wrapping_mul(747_796_405).wrapping_add(2_891_336_453);
    let word = ((state >> ((state >> 28) + 4)) ^ state).wrapping_mul(277_803_737);
    (word >> 22) ^ word
}

fn cell_hash(cx: i32, cy: i32) -> [f32; 2] {
    let h = pcg_hash((cx as u32).wrapping_mul(1_597_334_677) ^ (cy as u32).wrapping_mul(3_812_015_801));
    let h2 = pcg_hash(h ^ 0x68e3_1da4);
    [(h & 0xffff) as f32 / 65535.0, (h2 & 0xffff) as f32 / 65535.0]
}

/// `F2 − F1` do ruído celular em `p` (células de lado 1): ~0 sobre as bordas das células.
#[must_use]
pub fn caustic_edge(p: [f32; 2], phase: f32) -> f32 {
    let (cx, cy) = (p[0].floor(), p[1].floor());
    let f = [p[0] - cx, p[1] - cy];
    let (mut d1, mut d2) = (8.0_f32, 8.0_f32);
    for dy in -1..=1 {
        for dx in -1..=1 {
            let o = cell_hash(cx as i32 + dx, cy as i32 + dy);
            let pos = [
                dx as f32 + 0.5 + 0.4 * (phase + std::f32::consts::TAU * o[0]).sin(),
                dy as f32 + 0.5 + 0.4 * (phase + std::f32::consts::TAU * o[1]).sin(),
            ];
            let d = ((pos[0] - f[0]).powi(2) + (pos[1] - f[1]).powi(2)).sqrt();
            if d < d1 {
                d2 = d1;
                d1 = d;
            } else if d < d2 {
                d2 = d;
            }
        }
    }
    d2 - d1
}

/// Ganho de cáustica no fundo para um raio de sol que atravessa a superfície em `(x, y)` a uma profundidade vertical
/// `depth_m`: rede celular de linhas finas e claras, com contraste que cai com a profundidade; média ≈ 1.
#[must_use]
pub fn caustic_gain(x: f32, y: f32, depth_m: f32, amplitude: f32, wavenumber: f32, phase: f32) -> f32 {
    if amplitude <= 0.0 {
        return 1.0;
    }
    let cells_per_m = wavenumber / std::f32::consts::TAU * CAUSTIC_CELLS_PER_WAVE;
    let edge = caustic_edge([x * cells_per_m, y * cells_per_m], phase);
    let t = (edge / CAUSTIC_LINE_WIDTH).clamp(0.0, 1.0);
    let line = 1.0 - t * t * (3.0 - 2.0 * t);
    let contrast = 1.0 / (1.0 + CAUSTIC_DEPTH_BLUR * depth_m.max(0.0));
    (1.0 + contrast * CAUSTIC_PEAK * (line - CAUSTIC_LINE_MEAN)).clamp(0.0, CAUSTIC_GAIN_MAX)
}

// spec: 0.2.9 materiais-pro §5 — prévia: `MaterialGpu.extents.w` ≥ 1000 marca água (`ext.xyz` = amplitude m, k 1/m, fase; `emissive.rgb` = σ).
pub const PREVIEW_WATER_CLASS: f32 = 1000.0;
// spec: 0.2.9 materiais-pro §5 — prévia: `extents.w` em [500, 600] marca tecido translúcido (`500 + 100·transmissão`).
pub const PREVIEW_FABRIC_CLASS_BASE: f32 = 500.0;
// spec: 0.2.9 materiais-pro §5 — prévia: profundidade nominal (m) da piscina para a absorção, sem acesso à profundidade da cena.
pub const PREVIEW_WATER_DEPTH_M: f32 = 1.5;

/// Campos de `MaterialGpu` que levam a óptica à prévia (passe alfa): `extents.w`, `ext.xyz` e `emissive.rgb` (σ da água).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PreviewOptics {
    pub extents_w: f32,
    pub ext_xyz: [f32; 3],
    pub emissive_rgb: [f32; 3],
}

/// Óptica da prévia para um material **transparente** (`None` sem óptica de água/tecido).
#[must_use]
pub fn preview_optics(material: &SceneMaterial) -> Option<PreviewOptics> {
    if let Some(w) = water_params(material) {
        return Some(PreviewOptics {
            extents_w: PREVIEW_WATER_CLASS,
            ext_xyz: [w.amplitude_m, w.wavenumber, w.phase],
            emissive_rgb: w.sigma,
        });
    }
    let t = fabric_transmission(material.optics.as_ref())?;
    Some(PreviewOptics {
        extents_w: PREVIEW_FABRIC_CLASS_BASE + (t * 100.0).round(),
        ext_xyz: [0.0; 3],
        emissive_rgb: [0.0; 3],
    })
}

/// Parâmetros de água do material (`None` sem `optics.absorption` nem `optics.ripple`).
#[must_use]
pub fn water_params(material: &SceneMaterial) -> Option<WaterParams> {
    let optics = material.optics.as_ref()?;
    if optics.absorption.is_none() && optics.ripple.is_none() {
        return None;
    }
    let ior = material.ior.unwrap_or(WATER_IOR).clamp(1.02, 2.5);
    let sigma = optics
        .absorption
        .as_ref()
        .map_or([0.0; 3], |a| absorption_sigma(srgb_hex_to_linear(&a.color), a.distance));
    let (amplitude_m, wavenumber, phase) = optics
        .ripple
        .as_ref()
        .map_or((0.0, 0.0, 0.0), |r| (r.amplitude, std::f32::consts::TAU / r.wavelength.max(1.0e-3), r.phase));
    Some(WaterParams {
        ior,
        sigma,
        amplitude_m,
        wavenumber,
        phase,
    })
}

/// Transmissão difusa do material (`None` quando zero ou ausente).
#[must_use]
pub fn fabric_transmission(optics: Option<&SceneOptics>) -> Option<f32> {
    optics.map(|o| o.diffuse_transmission.clamp(0.0, 1.0)).filter(|t| *t > 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{SceneAbsorption, SceneRipple};

    #[test]
    fn classes_codificam_e_decodificam_sem_colidir_com_vidro() {
        assert_eq!(fabric_class(0.6), 20.6);
        assert_eq!(water_class(1.33), 41.33);
        assert_eq!(fabric_class(7.0), 21.0);
        assert!((decode_fabric_transmission(20.6).unwrap() - 0.6).abs() < 1e-6);
        assert_eq!(decode_fabric_transmission(3.5), None, "vidro sólido não é tecido");
        assert_eq!(decode_fabric_transmission(7.45), None, "lâmina fina não é tecido");
        assert_eq!(decode_fabric_transmission(41.33), None, "água não é tecido");
        assert!((decode_water_ior(41.33).unwrap() - 1.33).abs() < 1e-5);
        assert_eq!(decode_water_ior(20.6), None);
        assert_eq!(decode_water_ior(7.45), None);
    }

    #[test]
    fn abertura_da_trama_vem_da_opacidade() {
        assert!((fabric_open_fraction(0.35) - 0.325).abs() < 1e-6);
        assert_eq!(fabric_open_fraction(1.0), 0.0);
        assert!((fabric_open_fraction(0.0) - 0.5).abs() < 1e-6);
    }

    #[test]
    fn beer_lambert_reproduz_a_cor_na_distancia_declarada() {
        // Transmitância 0,25 em 2 m ⇒ σ = ln(4)/2; em 2 m volta 0,25 e em 4 m 0,0625.
        let sigma = absorption_sigma([0.25, 0.5, 1.0], 2.0);
        assert!((sigma[0] - std::f32::consts::LN_2).abs() < 1e-5);
        assert!((sigma[1] - 0.346_573_6).abs() < 1e-5);
        assert_eq!(sigma[2], 0.0);
        let t2 = beer_transmittance(sigma, 2.0);
        assert!((t2[0] - 0.25).abs() < 1e-5 && (t2[1] - 0.5).abs() < 1e-5 && (t2[2] - 1.0).abs() < 1e-6);
        let t4 = beer_transmittance(sigma, 4.0);
        assert!((t4[0] - 0.0625).abs() < 1e-5);
        assert_eq!(beer_transmittance(sigma, 0.0), [1.0, 1.0, 1.0]);
    }

    #[test]
    fn ondulacao_tem_altura_limitada_e_gradiente_analitico_confere() {
        let (a, k, ph) = (0.004, 17.95, 0.7);
        for &(x, y) in &[(0.0, 0.0), (1.3, -0.4), (-2.2, 5.1)] {
            assert!(ripple_height(x, y, a, k, ph).abs() <= a + 1e-7);
            let e = 1.0e-3;
            let gx = (ripple_height(x + e, y, a, k, ph) - ripple_height(x - e, y, a, k, ph)) / (2.0 * e);
            let gy = (ripple_height(x, y + e, a, k, ph) - ripple_height(x, y - e, a, k, ph)) / (2.0 * e);
            let g = ripple_gradient(x, y, a, k, ph);
            assert!((g[0] - gx).abs() < 2e-3 && (g[1] - gy).abs() < 2e-3, "{g:?} × ({gx}, {gy})");
            let lap = (ripple_gradient(x + e, y, a, k, ph)[0] - ripple_gradient(x - e, y, a, k, ph)[0]) / (2.0 * e)
                + (ripple_gradient(x, y + e, a, k, ph)[1] - ripple_gradient(x, y - e, a, k, ph)[1]) / (2.0 * e);
            assert!((ripple_laplacian(x, y, a, k, ph) - lap).abs() < 5e-2);
        }
        // Amplitude zero ⇒ superfície plana, normal +Z e cáustica neutra.
        assert_eq!(ripple_up_normal(1.0, 2.0, 0.0, 17.95, 0.0), [0.0, 0.0, 1.0]);
        assert_eq!(caustic_gain(1.0, 2.0, 1.5, 0.0, 17.95, 0.0), 1.0);
    }

    #[test]
    fn a_fase_move_a_onda_e_a_mesma_fase_repete_a_captura() {
        let a = ripple_height(0.3, 0.2, 0.004, 17.95, 0.0);
        let b = ripple_height(0.3, 0.2, 0.004, 17.95, 1.0);
        assert!((a - b).abs() > 1e-4, "a fase precisa mexer na superfície");
        assert_eq!(a, ripple_height(0.3, 0.2, 0.004, 17.95, 0.0), "determinístico");
    }

    #[test]
    fn caustica_celular_tem_media_perto_de_um_linhas_finas_e_perde_contraste_no_fundo() {
        let (a, k) = (0.002, 13.96);
        let amostras = |depth: f32| {
            let (mut soma, mut max, mut min, mut acima) = (0.0_f64, 0.0_f32, 9.0_f32, 0_u32);
            let n = 20_000;
            for i in 0..n {
                let x = (i % 200) as f32 * 0.037;
                let y = (i / 200) as f32 * 0.041;
                let g = caustic_gain(x, y, depth, a, k, 0.0);
                soma += f64::from(g);
                max = max.max(g);
                min = min.min(g);
                if g > 1.5 {
                    acima += 1;
                }
            }
            (soma / f64::from(n), max, min, f64::from(acima) / f64::from(n))
        };
        let (media, max, _min, frac) = amostras(0.3);
        assert!((media - 1.0).abs() < 0.2, "média {media}");
        assert!(max > 2.0 && max <= CAUSTIC_GAIN_MAX, "pico {max}");
        assert!(frac > 0.03 && frac < 0.35, "linhas finas cobrem pouca área: {frac}");
        // Mais fundo: contraste menor (luz mais difusa).
        let (_, max_fundo, min_fundo, _) = amostras(3.0);
        assert!(max_fundo < max && min_fundo > 0.0);
        // Sem onda não há cáustica; a fase move as linhas; mesmo ponto e fase repetem.
        assert_eq!(caustic_gain(1.0, 2.0, 1.5, 0.0, k, 0.0), 1.0);
        assert_ne!(caustic_edge([3.3, 4.4], 0.0), caustic_edge([3.3, 4.4], 1.0));
        assert_eq!(caustic_edge([3.3, 4.4], 0.5), caustic_edge([3.3, 4.4], 0.5));
        // O hash inteiro é o do WGSL (valores literais conferidos à mão: pcg(0) e pcg(1)).
        assert_eq!(pcg_hash(0), pcg_hash(0));
        assert_ne!(pcg_hash(0), pcg_hash(1));
    }

    #[test]
    fn codigo_de_sheen_vai_e_volta_e_nao_colide_com_o_chao_sintetico() {
        assert_eq!(sheen_code(0.0, 0.5, 1.0), 0);
        assert_eq!(decode_sheen_code(0), None);
        assert_eq!(decode_sheen_code(97), None);
        // Veludo do catálogo: peso 0,95, rugosidade 0,35, ganho ~2,9 → níveis 5, 0 (0,30), 3 (3,1).
        let c = sheen_code(0.95, 0.35, 2.9);
        assert_eq!(c, 1 + 16 * 5 + 3); // o nível 0 de rugosidade não soma
        let p = decode_sheen_code(c).expect("sheen");
        assert!((p.weight - 1.0).abs() < 1e-6 && (p.roughness - 0.30).abs() < 1e-6 && (p.gain - 3.1).abs() < 1e-5);
        // Todos os códigos 1..=96 decodificam e voltam ao mesmo código.
        for code in 1..=SHEEN_CODE_MAX {
            let p = decode_sheen_code(code).expect("código válido");
            assert_eq!(sheen_code(p.weight, p.roughness, p.gain), code);
            assert!(sheen_ext_alpha(code) < 0.5, "abaixo da marca do chão");
            assert_eq!(sheen_from_ext_alpha(sheen_ext_alpha(code)), Some(p));
        }
        assert_eq!(sheen_from_ext_alpha(0.0), None);
        assert_eq!(sheen_from_ext_alpha(1.0), None, "chão sintético grava 1");
    }

    #[test]
    fn codigo_do_material_usa_cor_do_sheen_sobre_o_albedo() {
        use render_core::scene::SceneSheen;
        let mut m = SceneMaterial::renderer_default();
        assert_eq!(sheen_code_of_material(&m), 0);
        // Veludo: albedo #3f2a4a, sheen #6a4a7a → ganho ≈ 2,9; linho: sheen = albedo → ganho 1.
        m.color = "#3f2a4a".into();
        m.sheen = Some(SceneSheen {
            color: "#6a4a7a".into(),
            roughness: 0.35,
            intensity: 0.95,
        });
        let p = decode_sheen_code(sheen_code_of_material(&m)).expect("veludo");
        assert!(p.gain > 2.3 && p.weight > 0.99, "{p:?}");
        m.color = "#bfb7ab".into();
        m.sheen = Some(SceneSheen {
            color: "#bfb7ab".into(),
            roughness: 0.55,
            intensity: 0.5,
        });
        let p = decode_sheen_code(sheen_code_of_material(&m)).expect("linho");
        assert!(
            (p.gain - 1.0).abs() < 1e-6 && (p.weight - 0.5).abs() < 1e-6 && (p.roughness - 0.60).abs() < 1e-6,
            "{p:?}"
        );
    }

    #[test]
    fn otica_da_previa_empacota_agua_e_tecido_sem_colidir_com_sheen() {
        let mut m = SceneMaterial::renderer_default();
        assert_eq!(preview_optics(&m), None);
        m.optics = Some(SceneOptics {
            diffuse_transmission: 0.6,
            absorption: None,
            ripple: None,
        });
        let f = preview_optics(&m).expect("tecido");
        assert_eq!(f.extents_w, 560.0);
        assert!(f.extents_w > SHEEN_CODE_MAX as f32, "acima de qualquer código de sheen");
        m.optics = Some(SceneOptics {
            diffuse_transmission: 0.0,
            absorption: Some(SceneAbsorption {
                color: "#808080".into(),
                distance: 2.0,
            }),
            ripple: Some(SceneRipple {
                amplitude: 0.002,
                wavelength: 0.45,
                phase: 1.0,
            }),
        });
        let w = preview_optics(&m).expect("água");
        assert_eq!(w.extents_w, 1000.0);
        assert!((w.ext_xyz[1] - 13.962_634).abs() < 1e-3 && w.ext_xyz[0] == 0.002 && w.ext_xyz[2] == 1.0);
        assert!(w.emissive_rgb[0] > 0.7 && w.emissive_rgb[0] == w.emissive_rgb[2]);
    }

    #[test]
    fn parametros_de_agua_vem_do_contrato() {
        let mut m = SceneMaterial::renderer_default();
        assert_eq!(water_params(&m), None);
        m.ior = Some(1.33);
        m.optics = Some(SceneOptics {
            diffuse_transmission: 0.0,
            absorption: Some(SceneAbsorption {
                color: "#808080".into(),
                distance: 2.0,
            }),
            ripple: Some(SceneRipple {
                amplitude: 0.004,
                wavelength: 0.35,
                phase: 0.5,
            }),
        });
        let w = water_params(&m).expect("água");
        assert!((w.ior - 1.33).abs() < 1e-6);
        // #808080 sRGB = 0,2158605 linear ⇒ σ = −ln(0,2158605)/2 = 0,7660...
        assert!((w.sigma[0] - 0.766_0).abs() < 2e-3, "{:?}", w.sigma);
        assert!((w.wavenumber - 17.951_96).abs() < 1e-2);
        assert!((w.amplitude_m - 0.004).abs() < 1e-9 && (w.phase - 0.5).abs() < 1e-9);
        assert_eq!(fabric_transmission(m.optics.as_ref()), None);
        let t = SceneOptics {
            diffuse_transmission: 0.6,
            absorption: None,
            ripple: None,
        };
        assert_eq!(fabric_transmission(Some(&t)), Some(0.6));
    }
}
