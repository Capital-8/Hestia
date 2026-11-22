//! Espelho em CPU do ACES Hill de `shaders/tonemap.wgsl` (mesmas matrizes, mesmo fit, mesma ordem).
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
}
