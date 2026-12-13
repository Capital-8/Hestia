//! Algoritmos fotográficos em CPU e referência de teste para `G-foto` (`render-post`):
//! - tonemap local (pirâmide/bilateral guiada em log2 da luminância);
//! - balanço de branco automático (gray-world ponderado ignorando céu e emissivos);
//! - curva fílmica AgX (Troy Sobotka, inset + sigmóide + outset);
//! - gerador e amostrador de LUT 3D `16³` para os 5 estilos (`neutral`, `natural`, `architectural`,
//!   `warm`, `cool`);
//! - efeitos sutis de lente (vinheta, grão estável com TAA, aberração cromática, starburst).

use render_core::settings::ColorLook;

/// Tamanho por eixo da LUT 3D de estilo (`16 × 16 × 16` texels RGBA8).
// spec: G-foto §Parte A.3 — LUT 3D pequena embutida (16³ = 16 KiB).
pub const LOOK_LUT_SIZE: usize = 16;

/// Coeficientes de luminância Rec.709 / sRGB linear.
// spec: SPEC-COLOR-MANAGEMENT §7.2 item 1 — primárias Rec.709 / D65.
pub const REC709_LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

/// `log2(0,18)` aproximado como pivô de cinza médio do tonemap local.
// fonte: SPEC-COLOR-MANAGEMENT §7.4 T7 — cinza de 18 % como ponto de referência tonal.
pub const LOCAL_TONEMAP_MID_LOG2: f32 = -2.473_931_2;

/// Fator máximo de compressão do contraste de baixa frequência quando `local_tonemap = 1`.
// spec: G-foto §Parte A.1 — equilibra janelas e sombras sem achatar o contraste global.
pub const LOCAL_TONEMAP_BASE_COMPRESS: f32 = 0.55;

/// Reforço sutil do detalhe de alta frequência durante a fusão local (`1 + 0,12 * k`).
// spec: G-foto §Parte A.1 — preserva microcontraste de materiais sob compressão de faixa.
pub const LOCAL_TONEMAP_DETAIL_BOOST: f32 = 0.12;

/// Sigma de faixa (em EV) do filtro bilateral de separação base/detalhe (evita halos em quinas).
// spec: G-foto §Parte A.1 — bilateral guiada para não gerar halos nas janelas.
pub const LOCAL_TONEMAP_SIGMA_R: f32 = 0.85;

/// Piso e teto multiplicativos do ganho de tonemap local.
// spec: G-foto §Parte A.1 — limites de segurança (2 stops abaixo / 2 stops acima).
pub const LOCAL_TONEMAP_GAIN_MIN: f32 = 0.25;
// spec: G-foto §Parte A.1 — teto multiplicativo de 4× (2 stops).
pub const LOCAL_TONEMAP_GAIN_MAX: f32 = 4.0;

/// Limiares de exclusão do balanço de branco automático (rejeita emissivos/estouro e preto).
// spec: G-foto §Parte A.2 — ignora fontes emissivas acima de 6,0 cd/m² relativos e preto < 0,005.
pub const AWB_LUMA_MIN: f32 = 0.005;
// spec: G-foto §Parte A.2 — rejeição de fontes emissivas e realces extremos no AWB.
pub const AWB_LUMA_MAX: f32 = 6.0;
// spec: G-foto §Parte A.2 — teto de canal individual para rejeitar luzes saturadas artificiais.
pub const AWB_CHANNEL_MAX: f32 = 8.0;
// spec: G-foto §Parte A.2 — limites de ganho por canal para evitar correções extremas em cenas monocromáticas.
pub const AWB_GAIN_MIN: f32 = 0.75;
// spec: G-foto §Parte A.2 — limite superior de ganho por canal do AWB.
pub const AWB_GAIN_MAX: f32 = 1.35;

/// Mínimo e máximo de EV do espaço logarítmico da curva AgX (faixa de 25 stops).
// fonte: calibrado para Blender 4.5 AgX (25 stops em log2 em torno de 0,18; ver `docs/render-agx-licenca.md`).
const AGX_MIN_EV: f32 = -12.473_931;
// fonte: calibrado para Blender 4.5 AgX (+15 stops acima de 0,18; ver `docs/render-agx-licenca.md`).
const AGX_MAX_EV: f32 = 12.526_069;

/// Deslocamento radial máximo da aberração cromática na borda da imagem (`0,45 %` da tela em força 1).
// spec: G-foto §Parte A.4 — aberração cromática mínima na borda.
pub const LENS_CA_MAX_OFFSET: f32 = 0.0045;

/// Amplitude máxima do grão de filme sRGB em força 1 (`±3,5 %` nos tons médios).
// spec: G-foto §Parte A.4 — grão de filme sutil e estável.
pub const LENS_GRAIN_AMPLITUDE: f32 = 0.035;

/// Limiar de luminância relativa acima do qual o starburst de lente aparece.
// spec: G-foto §Parte A.4 — reflexo/starburst apenas em fontes muito fortes.
pub const LENS_STARBURST_THRESHOLD: f32 = 2.5;

/// Peso de luminância Rec.709.
#[must_use]
pub fn luma_rec709(rgb: [f32; 3]) -> f32 {
    rgb[0] * REC709_LUMA[0] + rgb[1] * REC709_LUMA[1] + rgb[2] * REC709_LUMA[2]
}

/// Peso gaussiano de faixa do filtro bilateral em EV (`exp(-d^2 / (2 * sigma^2))`).
#[must_use]
pub fn bilateral_range_weight(delta_log_luma: f32, sigma_r: f32) -> f32 {
    let s = sigma_r.max(1e-3);
    (-0.5 * (delta_log_luma * delta_log_luma) / (s * s)).exp()
}

/// Ganho multiplicativo do tonemap local em função da luminância exposta `luma` e da base suavizada
/// `base_log_luma` (`log2`). Em `strength == 0`, devolve exatamente `1,0`.
#[must_use]
pub fn local_tonemap_gain(luma: f32, base_log_luma: f32, strength: f32) -> f32 {
    let k = strength.clamp(0.0, 1.0);
    if k <= 0.0 || !luma.is_finite() || luma <= 1e-6 || !base_log_luma.is_finite() {
        return 1.0;
    }
    let log_l = luma.max(1e-4).log2();
    let detail = log_l - base_log_luma;
    let compress = 1.0 - LOCAL_TONEMAP_BASE_COMPRESS * k;
    let base_out = LOCAL_TONEMAP_MID_LOG2 + (base_log_luma - LOCAL_TONEMAP_MID_LOG2) * compress;
    let detail_out = detail * (1.0 + LOCAL_TONEMAP_DETAIL_BOOST * k);
    let out_log = base_out + detail_out;
    (out_log - log_l).exp2().clamp(LOCAL_TONEMAP_GAIN_MIN, LOCAL_TONEMAP_GAIN_MAX)
}

/// Referência CPU do balanço de branco automático gray-world robusto: recebe `(rgb_hdr, depth_raw)`.
/// Ignora céu (`depth_raw <= 0`), pretos extremos e fontes emissivas/estouradas.
#[must_use]
pub fn estimate_awb_gain(samples: &[([f32; 3], f32)]) -> [f32; 3] {
    let mut sum_rgb = [0.0_f64; 3];
    let mut sum_w = 0.0_f64;
    for &(rgb, depth_raw) in samples {
        if depth_raw <= 0.0 {
            continue;
        }
        if !rgb[0].is_finite() || !rgb[1].is_finite() || !rgb[2].is_finite() {
            continue;
        }
        let max_c = rgb[0].max(rgb[1]).max(rgb[2]);
        let luma = luma_rec709(rgb);
        if luma <= AWB_LUMA_MIN || luma >= AWB_LUMA_MAX || max_c >= AWB_CHANNEL_MAX {
            continue;
        }
        // Dá maior peso a superfícies neutras/médias e menos peso a cores hiper-saturadas.
        let min_c = rgb[0].min(rgb[1]).min(rgb[2]).max(0.0);
        let chroma = if max_c > 1e-4 { (max_c - min_c) / max_c } else { 0.0 };
        let neutral_w = (1.0 - 0.65 * chroma).clamp(0.2, 1.0);
        let luma_w = (luma / (luma + 0.15)).clamp(0.05, 1.0);
        let w = f64::from(neutral_w * luma_w);
        sum_rgb[0] += f64::from(rgb[0].max(0.0)) * w;
        sum_rgb[1] += f64::from(rgb[1].max(0.0)) * w;
        sum_rgb[2] += f64::from(rgb[2].max(0.0)) * w;
        sum_w += w;
    }
    if sum_w <= 1e-6 {
        return [1.0, 1.0, 1.0];
    }
    let avg = [(sum_rgb[0] / sum_w) as f32, (sum_rgb[1] / sum_w) as f32, (sum_rgb[2] / sum_w) as f32];
    let avg_luma = luma_rec709(avg);
    if avg_luma <= 1e-5 {
        return [1.0, 1.0, 1.0];
    }
    let mut gain = [
        (avg_luma / avg[0].max(1e-4)).clamp(AWB_GAIN_MIN, AWB_GAIN_MAX),
        (avg_luma / avg[1].max(1e-4)).clamp(AWB_GAIN_MIN, AWB_GAIN_MAX),
        (avg_luma / avg[2].max(1e-4)).clamp(AWB_GAIN_MIN, AWB_GAIN_MAX),
    ];
    // O balanço de branco corrige a temperatura (eixo azul-amarelo), não o matiz (verde-magenta): sem isto, uma
    // dominante vermelho-magenta natural (pôr do sol) era "corrigida" somando VERDE e saía verde-oliva nas nuvens.
    gain[1] = (gain[0] * gain[2]).sqrt();
    let gain_luma = luma_rec709(gain).max(1e-4);
    for c in &mut gain {
        *c /= gain_luma;
    }
    gain
}

/// Sigmóide algébrica monotônica em dois ramos usada na curva AgX (`x ∈ [0, 1]`).
fn agx_default_contrast_approx(x: f32) -> f32 {
    const PIVOT: f32 = 0.390_880_76;
    const SLOPE_LO: f32 = 6.919_575_7;
    const SLOPE_HI: f32 = 5.171_509;
    const P_LO: f32 = 1.419_760_5;
    const P_HI: f32 = 1.645_020_2;
    const OFFSET_Y: f32 = 0.453_206_12;
    const SCALE_LO: f32 = 0.526_270_8;
    const SCALE_HI: f32 = 0.719_190_2;
    let dx = x - PIVOT;
    if dx < 0.0 {
        let t = SLOPE_LO * (-dx);
        let denom = (1.0 + t.max(1.0e-7).powf(P_LO)).powf(1.0 / P_LO);
        OFFSET_Y - SCALE_LO * (t / denom)
    } else {
        let t = SLOPE_HI * dx;
        let denom = (1.0 + t.max(1.0e-7).powf(P_HI)).powf(1.0 / P_HI);
        OFFSET_Y + SCALE_HI * (t / denom)
    }
}

/// Curva fílmica **AgX** clean-room (inset 3×3, log2 `[-12.47, +12.53]`, sigmóide de dois ramos,
/// outset 3×3 e decodificação potência `2.4`), calibrada para Blender 4.5 (`docs/render-agx-licenca.md`).
/// Espelho exato de `agx_tonemap` no WGSL (`tonemap.wgsl`).
#[must_use]
pub fn agx_tonemap(linear_rgb: [f32; 3]) -> [f32; 3] {
    let r = linear_rgb[0].max(0.0);
    let g = linear_rgb[1].max(0.0);
    let b = linear_rgb[2].max(0.0);
    let inset = [
        0.712_532_5 * r + 0.227_431_92 * g + 0.060_035_55 * b,
        0.087_633_2 * r + 0.792_911 * g + 0.119_455_786 * b,
        0.064_306_07 * r + 0.125_718_85 * g + 0.809_975_1 * b,
    ];
    let ev_span = AGX_MAX_EV - AGX_MIN_EV;
    let encoded = inset.map(|v| {
        let log_v = v.max(1e-10).log2().clamp(AGX_MIN_EV, AGX_MAX_EV);
        let norm = (log_v - AGX_MIN_EV) / ev_span;
        agx_default_contrast_approx(norm)
    });
    let outset = [
        1.379_913 * encoded[0] - 0.296_034_24 * encoded[1] - 0.083_878_76 * encoded[2],
        -0.117_001_1 * encoded[0] + 1.161_455_9 * encoded[1] - 0.044_454_814 * encoded[2],
        -0.110_904_456 * encoded[0] - 0.168_186_6 * encoded[1] + 1.279_091_1 * encoded[2],
    ];
    outset.map(|c| {
        let clamped = c.clamp(0.0, 1.0);
        // Decodificação potência 2.4 alinhada ao espaço sRGB linear antes de `encode_srgb_8`.
        clamped.powf(2.4)
    })
}

/// Avalia a curva de cor do estilo (`ColorLook`) sobre uma cor sRGB `[0, 1]^3`.
#[must_use]
pub fn evaluate_look_srgb(look: ColorLook, srgb: [f32; 3]) -> [f32; 3] {
    let [r, g, b] = srgb.map(|c| c.clamp(0.0, 1.0));
    let luma = luma_rec709([r, g, b]);
    let s_curve = |v: f32, amount: f32| -> f32 {
        let smooth = v * v * (3.0 - 2.0 * v);
        (v + (smooth - v) * amount).clamp(0.0, 1.0)
    };
    let shadow_w = (1.0 - luma).powi(2);
    let mid_w = 4.0 * luma * (1.0 - luma);
    let high_w = luma * luma;

    match look {
        ColorLook::Neutral => [r, g, b],
        ColorLook::Natural => {
            // S-curve leve e equilíbrio orgânico de médios tons.
            let sat = 1.05;
            let sr = luma + (r - luma) * sat;
            let sg = luma + (g - luma) * sat;
            let sb = luma + (b - luma) * sat;
            [s_curve(sr, 0.14), s_curve(sg, 0.14), s_curve(sb, 0.12)]
        }
        ColorLook::Architectural => {
            // Revista de arquitetura: brancos limpos, microcontraste claro, sombras frias sutis.
            let cr = s_curve(r, 0.20) - 0.014 * shadow_w + 0.008 * high_w;
            let cg = s_curve(g, 0.20) - 0.004 * shadow_w + 0.008 * high_w;
            let cb = s_curve(b, 0.18) + 0.016 * shadow_w + 0.010 * high_w;
            let l2 = luma_rec709([cr, cg, cb]);
            // Reduz levemente super-saturação verde/amarela sem apagar detalhes.
            let sat = 0.94;
            [
                (l2 + (cr - l2) * sat).clamp(0.0, 1.0),
                (l2 + (cg - l2) * sat).clamp(0.0, 1.0),
                (l2 + (cb - l2) * sat).clamp(0.0, 1.0),
            ]
        }
        ColorLook::Warm => {
            let wr = s_curve(r, 0.14) + 0.032 * mid_w + 0.018 * high_w + 0.010 * shadow_w;
            let wg = s_curve(g, 0.14) + 0.012 * mid_w + 0.006 * high_w;
            let wb = s_curve(b, 0.12) - 0.026 * mid_w - 0.014 * high_w;
            [wr.clamp(0.0, 1.0), wg.clamp(0.0, 1.0), wb.clamp(0.0, 1.0)]
        }
        ColorLook::Cool => {
            let cr = s_curve(r, 0.14) - 0.024 * shadow_w - 0.016 * mid_w;
            let cg = s_curve(g, 0.14) + 0.004 * mid_w;
            let cb = s_curve(b, 0.16) + 0.032 * shadow_w + 0.018 * mid_w;
            [cr.clamp(0.0, 1.0), cg.clamp(0.0, 1.0), cb.clamp(0.0, 1.0)]
        }
    }
}

/// Gera os `16 × 16 × 16` texels RGBA8 da LUT 3D para `look` na ordem `r + N * (g + N * b)`.
#[must_use]
pub fn generate_look_lut(look: ColorLook) -> Vec<[u8; 4]> {
    let n = LOOK_LUT_SIZE;
    let denom = (n - 1) as f32;
    let mut lut = Vec::with_capacity(n * n * n);
    for bz in 0..n {
        let b = bz as f32 / denom;
        for gy in 0..n {
            let g = gy as f32 / denom;
            for rx in 0..n {
                let r = rx as f32 / denom;
                let out = evaluate_look_srgb(look, [r, g, b]);
                let to_u8 = |v: f32| -> u8 { (v.clamp(0.0, 1.0) * 255.0 + 0.5).floor() as u8 };
                lut.push([to_u8(out[0]), to_u8(out[1]), to_u8(out[2]), 255]);
            }
        }
    }
    lut
}

/// Amostra trilinear em CPU da LUT 3D gerada por [`generate_look_lut`].
#[must_use]
pub fn sample_look_lut_cpu(lut: &[[u8; 4]], size: usize, srgb: [f32; 3]) -> [f32; 3] {
    if size < 2 || lut.len() < size * size * size {
        return srgb;
    }
    let scale = (size - 1) as f32;
    let fx = srgb[0].clamp(0.0, 1.0) * scale;
    let fy = srgb[1].clamp(0.0, 1.0) * scale;
    let fz = srgb[2].clamp(0.0, 1.0) * scale;

    let x0 = (fx.floor() as usize).min(size - 2);
    let y0 = (fy.floor() as usize).min(size - 2);
    let z0 = (fz.floor() as usize).min(size - 2);
    let tx = fx - x0 as f32;
    let ty = fy - y0 as f32;
    let tz = fz - z0 as f32;

    let fetch = |x: usize, y: usize, z: usize| -> [f32; 3] {
        let p = lut[x + size * (y + size * z)];
        [f32::from(p[0]) / 255.0, f32::from(p[1]) / 255.0, f32::from(p[2]) / 255.0]
    };
    let lerp3 = |a: [f32; 3], b: [f32; 3], t: f32| -> [f32; 3] { [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] };

    let c00 = lerp3(fetch(x0, y0, z0), fetch(x0 + 1, y0, z0), tx);
    let c10 = lerp3(fetch(x0, y0 + 1, z0), fetch(x0 + 1, y0 + 1, z0), tx);
    let c01 = lerp3(fetch(x0, y0, z0 + 1), fetch(x0 + 1, y0, z0 + 1), tx);
    let c11 = lerp3(fetch(x0, y0 + 1, z0 + 1), fetch(x0 + 1, y0 + 1, z0 + 1), tx);

    let c0 = lerp3(c00, c10, ty);
    let c1 = lerp3(c01, c11, ty);
    lerp3(c0, c1, tz)
}

/// Coordenadas UV deslocadas para vermelho e azul pela aberração cromática radial.
#[must_use]
pub fn chromatic_aberration_offsets(uv: [f32; 2], strength: f32) -> ([f32; 2], [f32; 2]) {
    let k = strength.clamp(0.0, 1.0);
    if k <= 0.0 {
        return (uv, uv);
    }
    let dx = uv[0] - 0.5;
    let dy = uv[1] - 0.5;
    let r2 = dx * dx + dy * dy;
    let shift = LENS_CA_MAX_OFFSET * k * r2 * 2.0;
    let uv_r = [(uv[0] + dx * shift).clamp(0.0, 1.0), (uv[1] + dy * shift).clamp(0.0, 1.0)];
    let uv_b = [(uv[0] - dx * shift).clamp(0.0, 1.0), (uv[1] - dy * shift).clamp(0.0, 1.0)];
    (uv_r, uv_b)
}

/// Ruído de grão de filme com envoltória de luminância (zero nos pretos/estouros, estável com TAA).
#[must_use]
pub fn film_grain_delta(px: u32, py: u32, frame_seed: u32, luma_srgb: f32, strength: f32) -> f32 {
    let k = strength.clamp(0.0, 1.0);
    if k <= 0.0 {
        return 0.0;
    }
    // Interleaved Gradient Noise (Jorge Jimenez) deslocado por `frame_seed * 5,588238`.
    let fx = px as f32 + 5.588_238 * (frame_seed % 64) as f32;
    let fy = py as f32 + 5.588_238 * (frame_seed % 64) as f32;
    let ign = (52.982_918 * ((0.067_110_56 * fx + 0.005_837_15 * fy).fract())).fract();
    let envelope = (4.0 * luma_srgb.clamp(0.0, 1.0) * (1.0 - luma_srgb.clamp(0.0, 1.0))).clamp(0.15, 1.0);
    (ign - 0.5) * 2.0 * LENS_GRAIN_AMPLITUDE * k * envelope
}

/// Intensidade do starburst de 6 pontas sobre fonte muito brilhante (`luma > threshold`).
#[must_use]
pub fn starburst_intensity(luma: f32, strength: f32) -> f32 {
    let k = strength.clamp(0.0, 1.0);
    if k <= 0.0 || !luma.is_finite() || luma <= LENS_STARBURST_THRESHOLD {
        return 0.0;
    }
    let excess = (luma - LENS_STARBURST_THRESHOLD).min(12.0);
    excess * 0.065 * k
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_tonemap_neutro_e_compressao_sem_halos() {
        assert_eq!(local_tonemap_gain(0.18, -2.0, 0.0), 1.0);
        // Interior escuro perto de janela clara é trazido para cima; janela clara é comprimida.
        let boost_dark = local_tonemap_gain(0.04, 0.04_f32.log2(), 0.5);
        let compress_bright = local_tonemap_gain(2.0, 2.0_f32.log2(), 0.5);
        assert!(boost_dark > 1.0, "interior deve clarear: {boost_dark}");
        assert!(compress_bright < 1.0, "janela deve comprimir: {compress_bright}");
        // Bilateral rejeita bordas com grande salto de EV (prevenção de halo).
        let same = bilateral_range_weight(0.1, LOCAL_TONEMAP_SIGMA_R);
        let edge = bilateral_range_weight(3.5, LOCAL_TONEMAP_SIGMA_R);
        assert!(same > 0.9 && edge < 0.01, "same={same}, edge={edge}");
    }

    #[test]
    fn awb_ignora_ceu_e_emissivos_e_neutraliza_dominante() {
        // Cena neutra devolve ganho unitário.
        let neutral = estimate_awb_gain(&[([0.5, 0.5, 0.5], 0.5); 8]);
        for c in neutral {
            assert!((c - 1.0).abs() < 1e-4, "{neutral:?}");
        }
        // Dominante quente + céu azul forte (depth 0) + fonte emissiva laranja (luma > 6):
        // só os pixels sólidos não-emissivos comandam a correção.
        let mut scene = vec![([0.60, 0.44, 0.28], 0.4); 16];
        scene.extend(vec![([0.05, 0.20, 4.0], 0.0); 32]); // céu azul (depth 0)
        scene.extend(vec![([25.0, 10.0, 2.0], 0.3); 8]); // lâmpada emissiva (luma > 6)
        let gain = estimate_awb_gain(&scene);
        assert!(gain[2] > gain[0], "AWB deve subir o azul e baixar o vermelho em cena quente: {gain:?}");
        assert!((luma_rec709(gain) - 1.0).abs() < 1e-4, "luma preservada: {gain:?}");
    }

    #[test]
    fn awb_nao_soma_verde_para_corrigir_dominante_magenta_do_poente() {
        // Parede iluminada pelo poente: muito vermelho, pouco verde, azul médio (dominante vermelho-magenta).
        let cena = vec![([0.60, 0.16, 0.30], 0.4); 32];
        let gain = estimate_awb_gain(&cena);
        // O ganho do verde fica entre o do vermelho e o do azul (média geométrica): só temperatura, sem deslocar o matiz.
        assert!((gain[1] * gain[1] - gain[0] * gain[2]).abs() < 1e-4, "{gain:?}");
        assert!(gain[1] <= gain[0].max(gain[2]) && gain[1] >= gain[0].min(gain[2]), "{gain:?}");
        assert!((luma_rec709(gain) - 1.0).abs() < 1e-4, "{gain:?}");
    }

    #[test]
    fn agx_e_monotonica_e_dessatura_altas_luzes() {
        let black = agx_tonemap([0.0, 0.0, 0.0]);
        let dark = agx_tonemap([0.02, 0.02, 0.02]);
        let mid = agx_tonemap([0.18, 0.18, 0.18]);
        let bright = agx_tonemap([4.0, 4.0, 4.0]);
        assert!(black[0] < 1.0e-5, "preto deve seguir preto: {black:?}");
        assert!(dark[0] < mid[0] && mid[0] < bright[0], "{dark:?} {mid:?} {bright:?}");
        // Valor de referência do cinza 18 % calibrado contra Blender 4.5 (`docs/render-agx-licenca.md`).
        assert!((mid[0] - 0.1778).abs() < 0.015, "mid-gray linear AgX: {mid:?}");
        // Vermelho muito intenso converge para branco suave sem clipping duro em um canal só.
        let intense_red = agx_tonemap([16.0, 0.0, 0.0]);
        assert!(intense_red[1] > 0.2 && intense_red[2] > 0.2, "AgX inset dessatura realce: {intense_red:?}");
        // Monotonicidade estrita em rampa ampla (-9 a +10 EV).
        let mut prev = -1.0_f32;
        for i in 0..=400 {
            let v = 0.18 * (2.0_f32).powf(-9.0 + 19.0 * (i as f32 / 400.0));
            let y = agx_tonemap([v, v, v])[0];
            assert!(y >= prev, "nao monotonico em {v}: {y} < {prev}");
            prev = y;
        }
    }

    #[test]
    fn lut_3d_neutral_e_identidade_e_looks_distinguem_temperatura() {
        let neutral = generate_look_lut(ColorLook::Neutral);
        assert_eq!(neutral.len(), LOOK_LUT_SIZE * LOOK_LUT_SIZE * LOOK_LUT_SIZE);
        for sample in [[0.1, 0.2, 0.3], [0.5, 0.5, 0.5], [0.85, 0.62, 0.41]] {
            let out = sample_look_lut_cpu(&neutral, LOOK_LUT_SIZE, sample);
            for i in 0..3 {
                assert!((out[i] - sample[i]).abs() <= 1.0 / 255.0 + 1e-4, "sample={sample:?} out={out:?}");
            }
        }
        let warm = sample_look_lut_cpu(&generate_look_lut(ColorLook::Warm), LOOK_LUT_SIZE, [0.5, 0.5, 0.5]);
        let cool = sample_look_lut_cpu(&generate_look_lut(ColorLook::Cool), LOOK_LUT_SIZE, [0.5, 0.5, 0.5]);
        assert!(warm[0] > warm[2] && cool[2] > cool[0], "warm={warm:?} cool={cool:?}");

        let arch = generate_look_lut(ColorLook::Architectural);
        let a_low = sample_look_lut_cpu(&arch, LOOK_LUT_SIZE, [0.2, 0.2, 0.2]);
        let a_high = sample_look_lut_cpu(&arch, LOOK_LUT_SIZE, [0.8, 0.8, 0.8]);
        assert!(a_low[1] < a_high[1], "curva arquitetônica monotônica");
    }

    #[test]
    fn efeitos_de_lente_zeram_em_forca_zero_e_sao_simetricos() {
        assert_eq!(chromatic_aberration_offsets([0.1, 0.9], 0.0), ([0.1, 0.9], [0.1, 0.9]));
        assert_eq!(chromatic_aberration_offsets([0.5, 0.5], 1.0), ([0.5, 0.5], [0.5, 0.5]));
        let (r_edge, b_edge) = chromatic_aberration_offsets([0.9, 0.5], 1.0);
        assert!(r_edge[0] > 0.9 && b_edge[0] < 0.9);

        assert_eq!(film_grain_delta(10, 20, 0, 0.5, 0.0), 0.0);
        let grain = film_grain_delta(10, 20, 3, 0.5, 1.0);
        assert!(grain.abs() <= LENS_GRAIN_AMPLITUDE + 1e-6);

        assert_eq!(starburst_intensity(5.0, 0.0), 0.0);
        assert_eq!(starburst_intensity(1.5, 1.0), 0.0);
        assert!(starburst_intensity(6.0, 1.0) > 0.0);
    }
}
