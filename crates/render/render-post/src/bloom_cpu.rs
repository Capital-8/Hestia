//! Espelho em CPU do bloom (`shaders/bloom.wgsl`): média de Karis, kernel de 13 taps, limiar
//! suave em luminância do primeiro nível, tent de upsample com mistura entre níveis e a composição
//! aditiva do tonemap.
//!
//! Oráculo dos testes unitários aqui e de `tests/bloom_gpu.rs`. Não entra no caminho de render: o
//! bloom roda na GPU. Qualquer mudança de fórmula aqui exige a mesma mudança no WGSL (mesma ordem
//! de operações). A amostragem bilinear reproduz o `textureSampleLevel` com `ClampToEdge` e filtro
//! linear do shader.

use crate::bloom::{
    BloomPlan, BLOOM_BACKGROUND_ATTENUATION, BLOOM_FLOAT_MAX, BLOOM_KARIS_K, BLOOM_OFFSETS, BLOOM_SYNTHETIC_GROUND_WEIGHT, BLOOM_WEIGHT_AXIAL,
    BLOOM_WEIGHT_CENTER, BLOOM_WEIGHT_CORNER, BLOOM_WEIGHT_DIAGONAL,
};

/// Luma Rec.709 (a mesma do WGSL).
#[must_use]
pub fn luma(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Saturação dos não finitos: NaN vira 0 e Inf vira ±65504 (`FIX_INFINITE_FLOATS`, `§2.2`).
#[must_use]
pub fn sanitize(value: f32) -> f32 {
    if value.is_nan() {
        0.0
    } else {
        value.clamp(-BLOOM_FLOAT_MAX, BLOOM_FLOAT_MAX)
    }
}

/// `Karis(c) = c / (1 + luma(c)·1e-4)` — compressão dos fireflies (`§2.2`).
#[must_use]
pub fn karis(rgb: [f32; 3]) -> [f32; 3] {
    let factor = 1.0 + luma(rgb) * BLOOM_KARIS_K;
    rgb.map(|channel| channel / factor)
}

/// Peso do limiar suave: degrau quando `knee = 0`, `smoothstep(limiar, limiar + knee, luma)` senão.
#[must_use]
pub fn threshold_weight(value_luma: f32, threshold: f32, knee: f32) -> f32 {
    if knee <= 0.0 {
        return if value_luma > threshold { 1.0 } else { 0.0 };
    }
    let t = ((value_luma - threshold) / knee).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Imagem HDR simples do oráculo: `pixels` em ordem de linha, `width * height` texels RGB.
#[derive(Debug, Clone, PartialEq)]
pub struct Image {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<[f32; 3]>,
}

impl Image {
    /// Imagem constante (útil para os testes de energia).
    #[must_use]
    pub fn constant(width: u32, height: u32, rgb: [f32; 3]) -> Self {
        Self {
            width,
            height,
            pixels: vec![rgb; (width * height) as usize],
        }
    }

    fn texel(&self, x: i32, y: i32) -> [f32; 3] {
        let xi = x.clamp(0, self.width as i32 - 1) as usize;
        let yi = y.clamp(0, self.height as i32 - 1) as usize;
        self.pixels[yi * self.width as usize + xi]
    }

    /// Amostra bilinear com posição em texels de origem (centros em `i + 0,5`), borda clampada —
    /// a mesma conta do `textureSampleLevel` com filtro linear e `ClampToEdge`.
    fn sample(&self, px: f32, py: f32) -> [f32; 3] {
        let x0 = px.floor();
        let y0 = py.floor();
        let fx = px - x0;
        let fy = py - y0;
        let (x0, y0) = (x0 as i32, y0 as i32);
        let a = self.texel(x0, y0);
        let b = self.texel(x0 + 1, y0);
        let c = self.texel(x0, y0 + 1);
        let d = self.texel(x0 + 1, y0 + 1);
        [0, 1, 2].map(|k| {
            let top = a[k] + (b[k] - a[k]) * fx;
            let bottom = c[k] + (d[k] - c[k]) * fx;
            top + (bottom - top) * fy
        })
    }
}

/// Um tap do downsample: sanitiza e, no primeiro nível, aplica o limiar antes do Karis.
fn down_tap(image: &Image, px: f32, py: f32, plan: &BloomPlan, apply_threshold: bool) -> [f32; 3] {
    let mut color = image.sample(px, py).map(sanitize);
    if apply_threshold {
        let weight = threshold_weight(luma(color), plan.threshold, plan.knee);
        color = color.map(|channel| channel * weight);
    }
    karis(color)
}

/// Downsample de 13 taps (`§2.2`): centro 0,125; cantos ±1 0,125; axiais ±2 0,0625; diagonais ±2
/// 0,03125 (soma 1). Os offsets são em texels da fonte, como no WGSL.
#[must_use]
pub fn downsample(source: &Image, plan: &BloomPlan, apply_threshold: bool) -> Image {
    downsample_with_background(source, plan, apply_threshold, None)
}

/// Peso do fundo do mundo no primeiro downsample (espelho de `background_weight` no WGSL):
/// céu → [`BLOOM_BACKGROUND_ATTENUATION`], chão sintético → [`BLOOM_SYNTHETIC_GROUND_WEIGHT`],
/// projeto → 1.
#[must_use]
pub fn background_weight(is_sky: bool, is_synthetic_ground: bool) -> f32 {
    if is_sky {
        BLOOM_BACKGROUND_ATTENUATION
    } else if is_synthetic_ground {
        BLOOM_SYNTHETIC_GROUND_WEIGHT
    } else {
        1.0
    }
}

/// Como [`downsample`], com o **peso do fundo** por texel da fonte (primeiro nível): 1 = projeto,
/// 0,15 = céu, 0 = chão sintético ([`background_weight`]). Nos níveis seguintes a máscara é `None`
/// (o fundo já foi pesado).
#[must_use]
pub fn downsample_with_background(source: &Image, plan: &BloomPlan, apply_threshold: bool, background: Option<&[f32]>) -> Image {
    let width = (source.width >> 1).max(1);
    let height = (source.height >> 1).max(1);
    let mut pixels = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            // Centro do texel de destino em texels da fonte (mesma conta do WGSL: uv · lado da fonte).
            let px = (x as f32 + 0.5) * source.width as f32 / width as f32 - 0.5;
            let py = (y as f32 + 0.5) * source.height as f32 / height as f32 - 0.5;
            let mut acc = down_tap(source, px, py, plan, apply_threshold).map(|channel| channel * BLOOM_WEIGHT_CENTER);
            for offset in BLOOM_OFFSETS {
                let weight = match offset {
                    [-1 | 1, -1 | 1] => BLOOM_WEIGHT_CORNER,
                    [0, _] | [_, 0] => BLOOM_WEIGHT_AXIAL,
                    _ => BLOOM_WEIGHT_DIAGONAL,
                };
                let tap = down_tap(source, px + offset[0] as f32, py + offset[1] as f32, plan, apply_threshold);
                acc = [0, 1, 2].map(|k| acc[k] + tap[k] * weight);
            }
            // Espelho do WGSL: o texel de origem do nível 0 é `id · 2` (o destino tem metade da fonte).
            if apply_threshold {
                if let Some(weights) = background {
                    let sx = (x * 2).min(source.width - 1);
                    let sy = (y * 2).min(source.height - 1);
                    let weight = weights[(sy * source.width + sx) as usize];
                    if weight != 1.0 {
                        acc = acc.map(|channel| channel * weight);
                    }
                }
            }
            pixels.push(acc.map(sanitize));
        }
    }
    Image { width, height, pixels }
}

/// Tent 3×3 do upsample (`§2.3`): centro 4/16, arestas 2/16, diagonais 1/16; raio em texels da fonte.
#[must_use]
pub fn tent_upsample(source: &Image, width: u32, height: u32, radius: f32) -> Image {
    let mut pixels = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            let px = (x as f32 + 0.5) * source.width as f32 / width as f32 - 0.5;
            let py = (y as f32 + 0.5) * source.height as f32 / height as f32 - 0.5;
            let mut tent = source.sample(px, py).map(|channel| channel * 2.0);
            for (dx, dy) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)] {
                let s = source.sample(px + dx * radius, py + dy * radius);
                tent = [0, 1, 2].map(|k| tent[k] + s[k]);
            }
            tent = tent.map(|channel| channel * 2.0);
            for (dx, dy) in [(1.0, 1.0), (-1.0, -1.0), (-1.0, 1.0), (1.0, -1.0)] {
                let s = source.sample(px + dx * radius, py + dy * radius);
                tent = [0, 1, 2].map(|k| tent[k] + s[k]);
            }
            pixels.push(tent.map(|channel| sanitize(channel / 16.0)));
        }
    }
    Image { width, height, pixels }
}

/// Um passo do up: tent do nível menor misturado com o downsample do nível maior (`mix(tent, blend_src, blend)`).
#[must_use]
pub fn blend_levels(tent: &Image, blend_source: &Image, blend: f32) -> Image {
    let pixels = tent
        .pixels
        .iter()
        .zip(&blend_source.pixels)
        .map(|(t, s)| [0, 1, 2].map(|k| sanitize(t[k] + (sanitize(s[k]) - t[k]) * blend)))
        .collect();
    Image {
        width: tent.width,
        height: tent.height,
        pixels,
    }
}

/// Cadeia completa: down de todos os níveis, up com mistura e up final à resolução da entrada.
/// Devolve o buffer de bloom (sem o peso da composição).
#[must_use]
pub fn bloom_chain(source: &Image, plan: &BloomPlan) -> Image {
    bloom_chain_with_background(source, plan, None)
}

/// Como [`bloom_chain`], pesando o fundo do mundo no primeiro nível (`background` na resolução da
/// fonte, por texel: 1 = projeto, 0,15 = céu, 0 = chão sintético). Espelho de `cs_down` no WGSL.
#[must_use]
pub fn bloom_chain_with_background(source: &Image, plan: &BloomPlan, background: Option<&[f32]>) -> Image {
    let levels = plan.levels(source.width, source.height);
    let mut pyramid = Vec::with_capacity(levels as usize);
    let mut current = source.clone();
    for level in 0..levels {
        let mask = if level == 0 { background } else { None };
        let next = downsample_with_background(&current, plan, level == 0, mask);
        pyramid.push(next.clone());
        current = next;
    }
    // Up encadeado: do nível menor ao 1, com o downsample do nível imediatamente maior.
    let mut current = pyramid[levels as usize - 1].clone();
    for level in (1..levels as usize).rev() {
        let blend_source = &pyramid[level - 1];
        let tent = tent_upsample(&current, blend_source.width, blend_source.height, plan.radius);
        current = blend_levels(&tent, blend_source, plan.blend);
    }
    tent_upsample(&current, source.width, source.height, plan.radius)
}

/// Composição aditiva do tonemap (`§9.6`): `c + bloom · intensity`. Com `intensity = 0` a saída é a
/// entrada, bit a bit (caso neutro).
#[must_use]
pub fn compose(color: [f32; 3], bloom: [f32; 3], intensity: f32) -> [f32; 3] {
    if intensity == 0.0 {
        return color;
    }
    [0, 1, 2].map(|k| color[k] + bloom[k] * intensity)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f32, b: f32, tolerance: f32) -> bool {
        (a - b).abs() <= tolerance
    }

    fn plan(threshold: f32, knee: f32, blend: f32) -> BloomPlan {
        BloomPlan {
            threshold,
            knee,
            blend,
            ..BloomPlan::default()
        }
    }

    #[test]
    fn caso_neutro_peso_zero_devolve_a_entrada_bit_a_bit() {
        // Qualquer HDR, inclusive valores grandes e negativos: `intensity = 0` não toca na cor.
        for rgb in [[0.0, 0.0, 0.0], [0.18, 0.5, 12.5], [1.0e4, -3.5, 65504.0]] {
            let out = compose(rgb, [9.0, 8.0, 7.0], 0.0);
            for k in 0..3 {
                assert_eq!(out[k].to_bits(), rgb[k].to_bits(), "canal {k} de {rgb:?}");
            }
        }
    }

    #[test]
    fn karis_comprime_luma_um_e_um_firefly_de_1e6() {
        // Python independente (fórmula de §2.2): 1/(1 + 1·1e-4) = 0,9999000099990001.
        assert!(close(karis([1.0, 1.0, 1.0])[0], 0.999_9, 1e-6));
        // 1e6/(1 + 1e6·1e-4) = 1e6/101 = 9900,990099009901.
        let firefly = karis([1.0e6; 3]);
        for channel in firefly {
            assert!(close(channel, 9900.99, 1e-2), "firefly: {channel}");
        }
        // O verde pesa mais na luma: (0,25; 0,75; 0) tem luma 0,58955 e fator 1,000058955.
        let green = karis([0.25, 0.75, 0.0]);
        assert!(close(green[1], 0.749_955_8, 1e-7), "verde: {}", green[1]);
    }

    #[test]
    fn downsample_de_imagem_constante_aplica_karis_uma_vez() {
        // 4×4 de 0,5 uniforme, pesos do kernel somando 1 ⇒ saída = karis(0,5).
        // Literal de Python float32 independente (fórmulas de §2.2): 0,4999750852584839; a conta
        // exata 0,5/(1 + 0,5·1e-4) = 0,49997500125 fica a menos de 1e-7.
        let source = Image::constant(4, 4, [0.5, 0.5, 0.5]);
        let down = downsample(&source, &plan(0.0, 0.0, 0.5), true);
        assert_eq!((down.width, down.height), (2, 2));
        for pixel in &down.pixels {
            for channel in pixel {
                assert!(close(*channel, 0.499_975, 1e-6), "constante: {channel}");
            }
        }
    }

    #[test]
    fn cadeia_constante_composta_bate_com_o_literal_do_tent_e_do_blend() {
        // 4×4 de 0,5 uniforme: nível 0 = karis(0,5) (0,49997509); nível 1 = karis(karis(0,5))
        // (0,49995011); o up mistura os dois com blend 0,5 ⇒ 0,49996260 e o tent final preserva.
        // Literais de Python float32 independente (mesmas fórmulas da spec): 0,4999626576900482.
        let source = Image::constant(4, 4, [0.5, 0.5, 0.5]);
        let bloom = bloom_chain(&source, &plan(0.0, 0.0, 0.5));
        assert_eq!((bloom.width, bloom.height), (4, 4));
        for pixel in &bloom.pixels {
            for channel in pixel {
                assert!(close(*channel, 0.499_962_66, 1e-7), "cadeia: {channel}");
            }
        }
        // Composição com peso 0,5: 0,5 + 0,5·0,49996265769 = 0,7499813288450241.
        let out = compose([0.5, 0.5, 0.5], bloom.pixels[0], 0.5);
        assert!(close(out[0], 0.749_981_34, 1e-7), "composto: {}", out[0]);
    }

    #[test]
    fn limiar_suave_degrau_e_janela_tem_valores_literais() {
        // knee = 0: degrau no limiar (sem divisão por zero).
        assert_eq!(threshold_weight(0.4, 0.5, 0.0), 0.0);
        assert_eq!(threshold_weight(0.5, 0.5, 0.0), 0.0);
        assert_eq!(threshold_weight(0.6, 0.5, 0.0), 1.0);
        // knee = 1: smoothstep(0,5; 1,5; 1,0) com t = 0,5 ⇒ 3t² − 2t³ = 0,5.
        assert!(close(threshold_weight(1.0, 0.5, 1.0), 0.5, 1e-7));
        assert_eq!(threshold_weight(1.5, 0.5, 1.0), 1.0);
        assert_eq!(threshold_weight(0.25, 0.5, 1.0), 0.0);
        // Abaixo do limiar o primeiro downsample não contribui: imagem 0,25 inteira ⇒ bloom preto.
        let source = Image::constant(2, 2, [0.25, 0.25, 0.25]);
        let bloom = bloom_chain(&source, &plan(0.5, 0.0, 0.5));
        assert!(bloom.pixels.iter().flatten().all(|value| *value == 0.0));
    }

    #[test]
    fn borda_numerica_nan_inf_e_firefly_ficam_finitos() {
        // NaN vira 0; ±Inf e 1e30 saturam em ±65504; o valor finito dentro da faixa passa.
        assert_eq!(sanitize(f32::NAN), 0.0);
        assert_eq!(sanitize(f32::INFINITY), 65504.0);
        assert_eq!(sanitize(f32::NEG_INFINITY), -65504.0);
        assert_eq!(sanitize(1.0e30), 65504.0);
        assert_eq!(sanitize(-1.0e30), -65504.0);
        assert_eq!(sanitize(0.25), 0.25);
        // Uma imagem com Inf e NaN atravessa a cadeia com saída finita e limitada.
        let mut source = Image::constant(8, 8, [0.5, 0.5, 0.5]);
        source.pixels[0] = [f32::INFINITY, f32::NAN, -f32::INFINITY];
        source.pixels[9] = [1.0e30, 1.0e30, 1.0e30];
        let bloom = bloom_chain(&source, &plan(0.0, 0.0, 0.5));
        for pixel in &bloom.pixels {
            for channel in pixel {
                assert!(channel.is_finite(), "não finito: {channel}");
                assert!(channel.abs() <= BLOOM_FLOAT_MAX, "fora da faixa: {channel}");
            }
        }
    }

    #[test]
    fn upsampling_de_constante_preserva_o_valor() {
        // Tent com pesos 4/16 + 4·2/16 + 4·1/16 = 16/16: constante 0,75 atravessa exata.
        let source = Image::constant(3, 2, [0.75, 0.75, 0.75]);
        let up = tent_upsample(&source, 6, 4, 1.0);
        for pixel in &up.pixels {
            for channel in pixel {
                assert!(close(*channel, 0.75, 1e-7), "tent: {channel}");
            }
        }
        // Mistura entre níveis: tent 0,75 e downsample 0,25 com blend 0,5 ⇒ 0,5.
        let blend = blend_levels(&up, &Image::constant(6, 4, [0.25, 0.25, 0.25]), 0.5);
        for pixel in &blend.pixels {
            for channel in pixel {
                assert!(close(*channel, 0.5, 1e-7), "blend: {channel}");
            }
        }
    }

    #[test]
    fn downsample_de_um_hotspot_segue_os_pesos_do_kernel() {
        // 4×4 com um único texel claro (1,0) em (1,1). O destino 2×2 recebe o kernel: o centro de
        // cada texel de destino cai na fronteira de um bloco 2×2 da fonte, então o hotspot entra
        // com 1/4 no tap central e 1/4 no canto +1 do destino (0,0) (e no canto −1 do (1,1)).
        let mut source = Image::constant(4, 4, [0.0, 0.0, 0.0]);
        source.pixels[5] = [1.0, 1.0, 1.0];
        let down = downsample(&source, &plan(0.0, 0.0, 0.5), true);
        assert_eq!((down.width, down.height), (2, 2));
        // Ponto de amostragem do centro do destino (0,0): (0,5; 0,5) em texels da fonte; o hotspot
        // em (1,5; 1,5) entra no bilinear com peso 0,25; o canto (+1,+1) amostra (1,5; 1,5) com peso
        // 0,25 do hotspot. Os demais 10 taps não o veem.
        // Literal (Python float32 independente): 0,062498435378074646.
        let expected = 0.062_498_435;
        assert!(close(down.pixels[0][0], expected, 1e-7), "hotspot: {} vs {expected}", down.pixels[0][0]);
        // O texel oposto (1,1) vê o hotspot pelo canto (−1,−1) com peso 0,125 (0,25 de bilinear) e
        // pela diagonal (−2,−2) com peso 0,03125: 0,15625·karis(0,25) = 0,0390615239739418.
        assert!(close(down.pixels[3][0], 0.039_061_524, 1e-7), "oposto: {}", down.pixels[3][0]);
    }

    #[test]
    fn determinismo_tres_execucoes_mesmo_hash() {
        // LCG com semente fixa: mesma imagem, três cadeias, mesmo hash FNV-1a dos bits.
        let mut state = 0x1234_5678_u32;
        let mut pixels = Vec::with_capacity(16 * 16);
        for _ in 0..16 * 16 {
            let mut channel = || {
                state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (state >> 8) as f32 / 16_777_216.0 * 4.0
            };
            let (r, g, b) = (channel(), channel(), channel());
            pixels.push([r, g, b]);
        }
        let source = Image { width: 16, height: 16, pixels };
        let plan = plan(0.0, 0.0, 0.5);
        let hash = |image: &Image| {
            let mut hash = 0xcbf2_9ce4_8422_2325_u64;
            for value in image.pixels.iter().flatten() {
                for byte in value.to_bits().to_le_bytes() {
                    hash ^= u64::from(byte);
                    hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
                }
            }
            hash
        };
        let first = hash(&bloom_chain(&source, &plan));
        for _ in 0..2 {
            assert_eq!(hash(&bloom_chain(&source, &plan)), first);
        }
    }
}

#[cfg(test)]
mod fundo {
    use super::*;
    use crate::encode_png::linear_to_srgb;
    use crate::params::TONE_MAP_SCALE_DEFAULT;
    use crate::tonemap_cpu::aces_hill;

    /// Radiances do espaço de trabalho (1,0 = 1 cd/m²) do modelo do V28 (rampa a 1 cm do chão):
    /// chão sintético `#9d9c96` ao sol, rampa `#3f7a2a` e céu físico visto de perto.
    const CEU: [f32; 3] = [0.30, 0.38, 0.55];
    const CHAO: [f32; 3] = [0.82, 0.78, 0.70];
    const RAMPA: [f32; 3] = [0.08, 0.30, 0.04];
    /// Linha da tela em que o chão sintético cobre a rampa (o ponto medido fica 4 px acima).
    const FRONTEIRA_Y: u32 = 120;
    /// Ponto medido: a rampa coplanar, a 4 px da fronteira com o chão.
    const AMOSTRA_Y: u32 = 116;

    fn plano() -> BloomPlan {
        BloomPlan {
            intensity: 0.1,
            ..BloomPlan::default()
        }
    }

    /// Quadro da câmera `close` do V28: céu nas 20 linhas de cima, rampa no resto; no quadro com o
    /// chão (`com_chao`) as linhas a partir da fronteira são o chão sintético. Devolve a imagem e o
    /// peso do fundo por texel (1 = projeto, 0,15 = céu, 0 = chão sintético).
    fn quadro(com_chao: bool) -> (Image, Vec<f32>) {
        let (width, height) = (320u32, 180u32);
        let mut pixels = Vec::with_capacity((width * height) as usize);
        let mut weights = Vec::with_capacity((width * height) as usize);
        for y in 0..height {
            for _ in 0..width {
                let (color, weight) = if y < 20 {
                    (CEU, BLOOM_BACKGROUND_ATTENUATION)
                } else if com_chao && y >= FRONTEIRA_Y {
                    (CHAO, BLOOM_SYNTHETIC_GROUND_WEIGHT)
                } else {
                    (RAMPA, 1.0)
                };
                pixels.push(color);
                weights.push(weight);
            }
        }
        (Image { width, height, pixels }, weights)
    }

    /// Compõe o bloom e aplica o tonemap do frame graph (exposição 1/(1,2·2^EV) com EV 0, ACES Hill
    /// a 2,0 e OETF sRGB): o mesmo caminho do `fs_tonemap` + `encode` 8 bits.
    fn tonemap_8bit(color: [f32; 3], bloom: [f32; 3]) -> [u8; 3] {
        let lit = compose(color, bloom, 0.1);
        let toned = aces_hill(lit.map(|value| value / 1.2), TONE_MAP_SCALE_DEFAULT);
        toned.map(|value| (linear_to_srgb(value) * 255.0).round() as u8)
    }

    fn pixel(img: &Image, bloom: &Image) -> [u8; 3] {
        let index = (AMOSTRA_Y * img.width + 160) as usize;
        tonemap_8bit(img.pixels[index], bloom.pixels[index])
    }

    fn delta(a: [u8; 3], b: [u8; 3]) -> [i32; 3] {
        [0, 1, 2].map(|channel| i32::from(b[channel]) - i32::from(a[channel]))
    }

    #[test]
    fn peso_do_fundo_vale_015_no_ceu_e_zero_no_chao_sintetico() {
        assert_eq!(background_weight(true, false), 0.15);
        assert_eq!(background_weight(false, true), 0.0);
        assert_eq!(background_weight(false, false), 1.0);
        assert_eq!(BLOOM_BACKGROUND_ATTENUATION, 0.15);
        assert_eq!(BLOOM_SYNTHETIC_GROUND_WEIGHT, 0.0);
        // O terreno do projeto não é chão sintético: pesa 1 (a decisão fica no frame graph, que só
        // marca `ext.a = 1` no plano sintético).
        assert_eq!(background_weight(false, false), 1.0);
    }

    #[test]
    fn chao_sintetico_fora_do_bloom_nao_lava_o_piso_coplanar() {
        let plan = plano();
        let (sem_chao, _) = quadro(false);
        let (com_chao, pesos) = quadro(true);
        let referencia = bloom_chain(&sem_chao, &plan);
        let esperado = pixel(&sem_chao, &referencia);

        // Sem a regra: o chão entra na pirâmide com o brilho cheio e clareia o ponto coplanar.
        let sem_regra = bloom_chain(&com_chao, &plan);
        let vazado = delta(esperado, pixel(&com_chao, &sem_regra));
        assert!(
            vazado.iter().any(|channel| channel.abs() > 2),
            "o bloom do chão deveria vazar > 2/255 antes da regra: {vazado:?}"
        );

        // Com a regra (céu a 0,15, chão sintético a 0): o ponto coplanar volta à referência.
        let com_regra = bloom_chain_with_background(&com_chao, &plan, Some(&pesos));
        let de_volta = delta(esperado, pixel(&com_chao, &com_regra));
        assert!(
            de_volta.iter().all(|channel| channel.abs() <= 2),
            "o chão sintético não pode mudar o piso coplanar em mais de 2/255: {de_volta:?} (bare {esperado:?})"
        );
    }
}
