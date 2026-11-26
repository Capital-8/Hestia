//! Espelho em CPU do bloom barato (`shaders/bloom.wgsl`, W39): prefilter 2×2 com a média de Karis,
//! kernel de 13 taps a partir da metade, tent 3×3 em quatro buscas bilineares, up final bilinear e a
//! composição aditiva do tonemap.
//!
//! Oráculo dos testes unitários aqui e de `tests/bloom_gpu.rs`. Não entra no caminho de render: o
//! bloom roda na GPU. Qualquer mudança de fórmula aqui exige a mesma mudança no WGSL (mesma ordem
//! de operações). A amostragem bilinear reproduz o `textureSampleLevel` com `ClampToEdge` e filtro
//! linear do shader.

use crate::bloom::{
    BloomPlan, BLOOM_FLOAT_MAX, BLOOM_KARIS_K, BLOOM_OFFSETS, BLOOM_WEIGHT_AXIAL, BLOOM_WEIGHT_CENTER, BLOOM_WEIGHT_CORNER, BLOOM_WEIGHT_DIAGONAL,
    BLOOM_WEIGHT_TENT,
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

    /// Soma de todos os canais (energia total do buffer).
    #[must_use]
    pub fn energy(&self) -> f64 {
        self.pixels.iter().flatten().map(|value| f64::from(*value)).sum()
    }
}

/// Prefilter do primeiro nível: tela cheia → metade em uma busca bilinear (média 2×2), com o limiar
/// suave e a média de Karis uma única vez (`§2.2`/`§2.5`).
#[must_use]
pub fn prefilter(source: &Image, plan: &BloomPlan) -> Image {
    let width = (source.width >> 1).max(1);
    let height = (source.height >> 1).max(1);
    let mut pixels = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            let px = (x as f32 + 0.5) * source.width as f32 / width as f32 - 0.5;
            let py = (y as f32 + 0.5) * source.height as f32 / height as f32 - 0.5;
            let mut color = source.sample(px, py).map(sanitize);
            let weight = threshold_weight(luma(color), plan.threshold, plan.knee);
            color = color.map(|channel| channel * weight);
            pixels.push(karis(color).map(sanitize));
        }
    }
    Image { width, height, pixels }
}

/// Um tap do downsample de 13: sanitiza e aplica a média de Karis (sem limiar; ele já entrou no
/// prefilter).
fn down_tap(image: &Image, px: f32, py: f32) -> [f32; 3] {
    karis(image.sample(px, py).map(sanitize))
}

/// Downsample de 13 taps (`§2.2`): centro 0,125; cantos ±1 0,125; axiais ±2 0,0625; diagonais ±2
/// 0,03125 (soma 1). Os offsets são em texels da fonte, como no WGSL.
#[must_use]
pub fn downsample13(source: &Image) -> Image {
    let width = (source.width >> 1).max(1);
    let height = (source.height >> 1).max(1);
    let mut pixels = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            // Centro do texel de destino em texels da fonte (mesma conta do WGSL: uv · lado da fonte).
            let px = (x as f32 + 0.5) * source.width as f32 / width as f32 - 0.5;
            let py = (y as f32 + 0.5) * source.height as f32 / height as f32 - 0.5;
            let mut acc = down_tap(source, px, py).map(|channel| channel * BLOOM_WEIGHT_CENTER);
            for offset in BLOOM_OFFSETS {
                let weight = match offset {
                    [-1 | 1, -1 | 1] => BLOOM_WEIGHT_CORNER,
                    [0, _] | [_, 0] => BLOOM_WEIGHT_AXIAL,
                    _ => BLOOM_WEIGHT_DIAGONAL,
                };
                let tap = down_tap(source, px + offset[0] as f32, py + offset[1] as f32);
                acc = [0, 1, 2].map(|k| acc[k] + tap[k] * weight);
            }
            pixels.push(acc.map(sanitize));
        }
    }
    Image { width, height, pixels }
}

/// Tent 3×3 do upsample (`§2.3`) em quatro buscas bilineares a ±0,5·`radius` texel da fonte, peso
/// 0,25 cada (o kernel 4/16, 2/16, 1/16 do W13a); `radius = 1` é o default.
#[must_use]
pub fn tent_upsample(source: &Image, width: u32, height: u32, radius: f32) -> Image {
    let offset = 0.5 * radius;
    let mut pixels = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            let px = (x as f32 + 0.5) * source.width as f32 / width as f32 - 0.5;
            let py = (y as f32 + 0.5) * source.height as f32 / height as f32 - 0.5;
            let mut tent = source.sample(px - offset, py - offset);
            for (dx, dy) in [(1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
                let sample = source.sample(px + dx * offset, py + dy * offset);
                tent = [0, 1, 2].map(|k| tent[k] + sample[k]);
            }
            pixels.push(tent.map(|channel| sanitize(channel * BLOOM_WEIGHT_TENT)));
        }
    }
    Image { width, height, pixels }
}

/// Up final: nível 0 (metade) → resolução cheia em uma busca bilinear.
#[must_use]
pub fn bilinear_upsample(source: &Image, width: u32, height: u32) -> Image {
    let mut pixels = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            let px = (x as f32 + 0.5) * source.width as f32 / width as f32 - 0.5;
            let py = (y as f32 + 0.5) * source.height as f32 / height as f32 - 0.5;
            pixels.push(source.sample(px, py).map(sanitize));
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

/// Cadeia completa: prefilter para a metade, down de 13 taps até o último nível, up com tent e
/// mistura, e up final bilinear à resolução da entrada. Devolve o buffer de bloom (sem o peso da
/// composição).
#[must_use]
pub fn bloom_chain(source: &Image, plan: &BloomPlan) -> Image {
    let levels = plan.levels(source.width, source.height);
    let mut pyramid = Vec::with_capacity(levels as usize);
    let mut current = prefilter(source, plan);
    pyramid.push(current.clone());
    for _ in 1..levels {
        current = downsample13(&current);
        pyramid.push(current.clone());
    }
    // Up encadeado: do nível menor ao 1, com o downsample do nível imediatamente maior.
    let mut current = pyramid[levels as usize - 1].clone();
    for level in (1..levels as usize).rev() {
        let blend_source = &pyramid[level - 1];
        let tent = tent_upsample(&current, blend_source.width, blend_source.height, plan.radius);
        current = blend_levels(&tent, blend_source, plan.blend);
    }
    bilinear_upsample(&current, source.width, source.height)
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
    fn prefilter_e_downsample13_de_imagem_constante_aplicam_karis_uma_vez() {
        // 4×4 de 0,5 uniforme: a média 2×2 do prefilter e o kernel de 13 taps somam 1 ⇒ karis(0,5).
        // Literal (C float independente, fórmulas de §2.2): 0,4999750257.
        let source = Image::constant(4, 4, [0.5, 0.5, 0.5]);
        let down = prefilter(&source, &plan(0.0, 0.0, 0.5));
        assert_eq!((down.width, down.height), (2, 2));
        for pixel in &down.pixels {
            for channel in pixel {
                assert!(close(*channel, 0.499_975_03, 1e-7), "prefilter: {channel}");
            }
        }
        let chain = downsample13(&down);
        assert_eq!((chain.width, chain.height), (1, 1));
        for channel in chain.pixels[0] {
            assert!(close(channel, 0.499_950_05, 1e-7), "down13: {channel}");
        }
    }

    #[test]
    fn cadeia_constante_composta_bate_com_o_literal_do_tent_e_do_blend() {
        // 4×4 de 0,5 uniforme, 2 níveis: prefilter = karis(0,5) (0,49997503); down13 = karis disso
        // (0,49995005); o up mistura os dois com blend 0,5 ⇒ 0,49996254 e o up final bilinear preserva.
        // Literal (C float independente, mesmas fórmulas da spec): 0,4999625385.
        let source = Image::constant(4, 4, [0.5, 0.5, 0.5]);
        let bloom = bloom_chain(&source, &plan(0.0, 0.0, 0.5));
        assert_eq!((bloom.width, bloom.height), (4, 4));
        for pixel in &bloom.pixels {
            for channel in pixel {
                assert!(close(*channel, 0.499_962_54, 1e-7), "cadeia: {channel}");
            }
        }
        // Composição com peso 0,5: 0,5 + 0,5·0,4999625385 = 0,7499812841.
        let out = compose([0.5, 0.5, 0.5], bloom.pixels[0], 0.5);
        assert!(close(out[0], 0.749_981_3, 1e-7), "composto: {}", out[0]);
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
        // Abaixo do limiar o prefilter não contribui: imagem 0,25 inteira ⇒ bloom preto.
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
        // Tent de 4 buscas com pesos 0,25: constante 0,75 atravessa exata.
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
        // Up final bilinear também preserva a constante.
        let final_up = bilinear_upsample(&up, 12, 8);
        for pixel in &final_up.pixels {
            for channel in pixel {
                assert!(close(*channel, 0.75, 1e-7), "final: {channel}");
            }
        }
    }

    #[test]
    fn prefilter_e_downsample13_de_um_hotspot_seguem_os_pesos_do_kernel() {
        // 4×4 com um único texel claro (1,0) em (1,1). O prefilter 2×2 do destino (0,0) cobre
        // exatamente (0,0)-(1,1), então recebe 0,25 do hotspot antes do Karis.
        // Literal (C float independente): 0,2499937415.
        let mut source = Image::constant(4, 4, [0.0, 0.0, 0.0]);
        source.pixels[5] = [1.0, 1.0, 1.0];
        let down = prefilter(&source, &plan(0.0, 0.0, 0.5));
        assert_eq!((down.width, down.height), (2, 2));
        assert!(close(down.pixels[0][0], 0.249_993_74, 1e-7), "prefilter hotspot: {}", down.pixels[0][0]);
        // O 13-tap de 2×2 → 1×1 soma os quatro cantos do bloco: o hotspot entra com 1/4 do centro
        // e 1/4 do canto (+1,+1) do destino, com Karis em cada tap. Literal: 0,0624972098.
        let chain = downsample13(&down);
        assert!(close(chain.pixels[0][0], 0.062_497_21, 1e-7), "down13 hotspot: {}", chain.pixels[0][0]);
    }

    #[test]
    fn ponto_brilhante_espalha_simetrico_e_conserva_energia() {
        // 128×128 com um bloco 4×4 claro no centro (centro no meio do bloco, alinhado à grade de
        // metade): a cadeia de 6 níveis espalha simétrico e conserva a energia de 16,0 dentro de 2 %.
        // Literais (C float independente): centro 0,543522537; energia 15,9218486884 (99,51 %).
        let mut source = Image::constant(128, 128, [0.0, 0.0, 0.0]);
        for y in 62..=65 {
            for x in 62..=65 {
                source.pixels[(y * 128 + x) as usize] = [1.0, 1.0, 1.0];
            }
        }
        let bloom = bloom_chain(&source, &BloomPlan::default());
        assert_eq!((bloom.width, bloom.height), (128, 128));
        let center = 63 * 128 + 63;
        let expected = 0.543_522_54;
        for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
            let value = bloom.pixels[(center + dy * 128 + dx) as usize][0];
            assert!(close(value, expected, 1e-6), "centro ({dx},{dy}): {value} vs {expected}");
        }
        // Simetria de espelho em torno da fronteira central do bloco, com a tolerância do f32.
        for distance in 1..=8_usize {
            let left = bloom.pixels[63 * 128 + (63 + distance)][0];
            let right = bloom.pixels[63 * 128 + (64 - distance)][0];
            assert!(close(left, right, 1e-6), "x a {distance}: {left} vs {right}");
            let up = bloom.pixels[(63 + distance) * 128 + 63][0];
            let down = bloom.pixels[(64 - distance) * 128 + 63][0];
            assert!(close(up, down, 1e-6), "y a {distance}: {up} vs {down}");
            if distance <= 4 {
                let diagonal = bloom.pixels[(63 - distance) * 128 + (63 - distance)][0];
                let opposite = bloom.pixels[(64 + distance) * 128 + (64 + distance)][0];
                assert!(close(diagonal, opposite, 1e-6), "diagonal a {distance}: {diagonal} vs {opposite}");
            }
        }
        // `energy` soma os três canais; como o bloco é branco, a energia por canal é 1/3 disso.
        let energy = bloom.energy();
        assert!(close_f64(energy, 47.765_546_065_2, 1e-5), "energia: {energy}");
        assert!((energy - 48.0).abs() <= 0.02 * 48.0, "energia fora de ±2 %: {energy}");
    }

    fn close_f64(a: f64, b: f64, tolerance: f64) -> bool {
        (a - b).abs() <= tolerance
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
