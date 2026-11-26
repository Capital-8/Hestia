//! Espelho em CPU do ACES Hill e do fim sRGB de `shaders/tonemap.wgsl` (mesmas matrizes, mesmo fit,
//! mesma ordem, mesma OETF e mesmo dither Bayer).
//!
//! Oráculo para os testes (unitários aqui e `tests/tonemap_gpu.rs`). Não entra no caminho de render:
//! o tonemap roda na GPU. Qualquer mudança de número aqui exige a mesma mudança no WGSL.

// spec: SPEC-COLOR-MANAGEMENT §4.1 item 10 — `M_in` (sRGB→ACEScg de Hill), linhas.
pub const ACES_INPUT: [[f32; 3]; 3] = [[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]];

// spec: SPEC-COLOR-MANAGEMENT §4.1 item 10 — `M_out` (inversa publicada de Hill), linhas.
pub const ACES_OUTPUT: [[f32; 3]; 3] = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];

fn mat_mul(m: &[[f32; 3]; 3], v: [f32; 3]) -> [f32; 3] {
    [0, 1, 2].map(|row| m[row][0] * v[0] + m[row][1] * v[1] + m[row][2] * v[2])
}

/// Fit RRT+ODT de Hill por canal.
// spec: SPEC-COLOR-MANAGEMENT §4.1 item 10 — f(v) = (v(v+0,0245786)−0,000090537)/(v(0,983729v+0,432951)+0,238081).
fn aces_fit(v: f32) -> f32 {
    (v * (v + 0.024_578_6) - 0.000_090_537) / (v * (0.983_729 * v + 0.432_951) + 0.238_081)
}

/// ACES Hill com escala de entrada `scale` (`v = scale · c`), saída saturada em [0, 1].
#[must_use]
pub fn aces_hill(rgb: [f32; 3], scale: f32) -> [f32; 3] {
    let v = mat_mul(&ACES_INPUT, rgb.map(|c| c * scale));
    mat_mul(&ACES_OUTPUT, v.map(aces_fit)).map(|c| c.clamp(0.0, 1.0))
}

/// OETF sRGB exata do fim de `tonemap.wgsl` (W36): `c <= 0,0031308 → 12,92·c`, senão
/// `1,055·c^(1/2,4) − 0,055`. Implementada aqui de forma independente de `encode_png` para servir
/// de oráculo ao shader; o teste compara as duas.
// spec: SPEC-COLOR-MANAGEMENT §7.3 item 10 — OETF sRGB exata, a inversa da EOTF do upload.
#[must_use]
pub fn srgb_oetf(value: f32) -> f32 {
    if value <= 0.003_130_8 {
        12.92 * value
    } else {
        1.055 * value.powf(1.0 / 2.4) - 0.055
    }
}

/// Matriz Bayer 4×4 (0…15) do dither de ½ LSB do WGSL (mesmos valores de `encode_png`).
// fonte: ficha W36 (2026-11-26) — Bayer 4×4 determinístico.
pub const BAYER_4X4: [[u8; 4]; 4] = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

/// Deslocamento de dither em LSB, no intervalo `[-0,5, +0,4375]`; média 0 nas 16 posições.
///
/// O padrão gira com `sample` (índice da amostra do still) deslocando a linha do Bayer. As quatro
/// colunas do Bayer somam o mesmo total (30 cada), então 4 amostras já dão média 0 por pixel; o
/// jitter (8 amostras de Halton) e o still padrão (16) são múltiplos do ciclo.
// fonte: ficha W36 (2026-11-26) — ½ LSB antes da quantização, rotação por amostra.
#[must_use]
pub fn dither_lsb(x: u32, y: u32, sample: u32) -> f32 {
    let value = BAYER_4X4[((y + sample) % 4) as usize][(x % 4) as usize];
    (f32::from(value) + 0.5) / 16.0 - 0.5
}

/// Espelho exato da quantização do shader: OETF → dither → `floor(·255 + ½)` → `u8`.
#[must_use]
pub fn quantize_srgb(linear: [f32; 3], x: u32, y: u32, sample: u32) -> [u8; 3] {
    let dither = dither_lsb(x, y, sample);
    linear.map(|channel| {
        let level = (srgb_oetf(channel.clamp(0.0, 1.0)) * 255.0 + dither + 0.5).floor();
        level.clamp(0.0, 255.0) as u8
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_close(actual: [f32; 3], expected: [f32; 3], tolerance: f32) {
        for channel in 0..3 {
            assert!(
                (actual[channel] - expected[channel]).abs() <= tolerance,
                "canal {channel}: {} vs {}",
                actual[channel],
                expected[channel]
            );
        }
    }

    #[test]
    fn preto_fica_preto_apos_saturar() {
        // f(0) é negativo (−0,00038); a saída saturada é exatamente 0.
        assert_close(aces_hill([0.0, 0.0, 0.0], 2.0), [0.0, 0.0, 0.0], 1e-6);
    }

    #[test]
    fn branco_um_com_escala_dois() {
        // Python independente (fórmulas da spec, sem o código testado): 0,8035617826.
        assert_close(aces_hill([1.0, 1.0, 1.0], 2.0), [0.803_561_8, 0.803_561_8, 0.803_553_7], 1e-5);
    }

    #[test]
    fn cinza_dezoito_por_cento_com_escala_dois() {
        // Python independente: [0,26534056, 0,26534056, 0,26533791] (SPEC-COLOR T7).
        assert_close(aces_hill([0.18, 0.18, 0.18], 2.0), [0.265_340_56, 0.265_340_56, 0.265_337_9], 1e-5);
    }

    #[test]
    fn saida_fica_em_zero_um_ate_1e4() {
        let mut value = 0.0_f32;
        while value <= 1.0e4 {
            for channel in aces_hill([value, value * 0.5, value * 0.25], 2.0) {
                assert!((0.0..=1.0).contains(&channel), "entrada {value}: saída {channel}");
            }
            value = value * 1.02 + 1.0e-4;
        }
    }

    #[test]
    fn monotonico_em_cinza_com_mil_pontos() {
        let mut previous = -1.0_f32;
        for index in 1..=1000 {
            let x = index as f32 * 0.01;
            let out = aces_hill([x, x, x], 2.0)[0];
            assert!(out > previous, "x = {x}: {out} não cresce a partir de {previous}");
            previous = out;
        }
    }

    /// W36: a OETF do shader (espelhada aqui) tem de ser a mesma de `linear_to_srgb`.
    #[test]
    fn oetf_srgb_espelha_o_encode_com_literais() {
        // Python independente (fórmulas da spec): 12,92·0,0031308 = 0,040449936;
        // 1,055·0,18^(1/2,4) − 0,055 = 0,4613561295.
        assert_eq!(srgb_oetf(0.0), 0.0);
        assert!((srgb_oetf(0.000_5) - 0.006_46).abs() < 1e-6);
        assert!((srgb_oetf(0.003_130_8) - 0.040_449_936).abs() < 1e-7);
        assert!((srgb_oetf(0.18) - 0.461_356_13).abs() < 1e-6);
        assert!((srgb_oetf(1.0) - 1.0).abs() < 1e-6);
        for value in [0.0_f32, 0.003_130_8, 0.01, 0.18, 0.5, 1.0] {
            let mirror = srgb_oetf(value);
            let reference = crate::encode_png::linear_to_srgb(value);
            assert!((mirror - reference).abs() < 1e-6, "{value}: espelho {mirror} vs encode {reference}");
        }
        // Quantizado no shader: 0,18 → 117,6458·LSB; em (1,0) o dither +0,03125 faz 118/255 (literal).
        assert_eq!(quantize_srgb([0.18; 3], 1, 0, 0), [118, 118, 118]);
        assert_eq!(quantize_srgb([0.0; 3], 0, 0, 0), [0, 0, 0]);
        assert_eq!(quantize_srgb([1.0; 3], 0, 0, 0), [255, 255, 255]);
    }

    /// W36: a rampa escura ganha níveis no caminho sRGB. Literais medidos com a fórmula da spec:
    /// novo = 0…63 (64 níveis, com dither); antigo = 0…13 (14 níveis, `round(0,05·255) = 13`).
    #[test]
    fn rampa_escura_tem_mais_de_trinta_niveis_no_caminho_srgb() {
        const WIDTH: usize = 1920;
        const MAX_LINEAR: f32 = 0.05;
        let mut novo = std::collections::BTreeSet::new();
        let mut antigo = std::collections::BTreeSet::new();
        for x in 0..WIDTH {
            let linear = MAX_LINEAR * (x as f32) / ((WIDTH - 1) as f32);
            novo.insert(quantize_srgb([linear; 3], x as u32, 0, 0)[0]);
            antigo.insert((linear * 255.0).round() as u8);
        }
        assert!(novo.len() >= 30, "o caminho sRGB precisa de ≥ 30 níveis; tem {}", novo.len());
        assert_eq!(novo.len(), 64, "literal do caminho novo (0…63)");
        assert!(antigo.len() <= 14, "o caminho linear antigo tinha 0…13 = 14 níveis; tem {}", antigo.len());
        assert_eq!(*antigo.last().expect("topo"), 13, "literal do caminho antigo");
    }

    /// W36: dither de ½ LSB, média 0 no bloco 4×4 e cancelamento na rotação por amostra.
    #[test]
    fn dither_de_meio_lsb_tem_media_zero_e_cancela_na_captura() {
        let mut offsets = Vec::new();
        for y in 0..4 {
            for x in 0..4 {
                offsets.push(dither_lsb(x, y, 0));
            }
        }
        assert!(offsets.iter().all(|offset| offset.abs() <= 0.5), "{offsets:?}");
        let mean: f32 = offsets.iter().sum::<f32>() / 16.0;
        assert!(mean.abs() < 1e-6, "média do bloco 4×4 = {mean}");

        // Captura: o índice desloca a linha do Bayer. As colunas somam o mesmo total, então 4
        // amostras (uma volta) e múltiplos (o jitter usa 8, o still padrão 16) dão média exata 0.
        for y in 0..4 {
            for x in 0..4 {
                for amostras in [4_u32, 8, 16] {
                    let mean = (0..amostras).map(|sample| dither_lsb(x, y, sample)).sum::<f32>() / amostras as f32;
                    assert!(mean.abs() < 1e-6, "pixel ({x},{y}) com {amostras} amostras: média {mean}");
                }
                // Quatro amostras visitam as quatro linhas da coluna `x` (a mesma coluna do padrão).
                let mut amostras: Vec<f32> = (0..4).map(|sample| dither_lsb(x, y, sample)).collect();
                let mut coluna: Vec<f32> = (0..4).map(|linha| dither_lsb(x, linha, 0)).collect();
                amostras.sort_by(f32::total_cmp);
                coluna.sort_by(f32::total_cmp);
                assert_eq!(amostras, coluna, "a rotação precisa cobrir a coluna do pixel ({x},{y})");
            }
        }
    }
}
