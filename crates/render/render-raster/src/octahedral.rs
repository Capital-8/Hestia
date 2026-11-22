//! Codificação octaédrica de normais unitárias em `[-1,1]²` (espelho de `oct_encode`/`oct_decode`
//! em `shaders/gbuffer.wgsl`).
//!
//! Convenção: o hemisfério `z >= 0` projeta em `(x, y) / (|x|+|y|+|z|)`; o hemisfério `z < 0` é
//! dobrado para os cantos. Logo `(0,0,1) → (0,0)`, `(1,0,0) → (1,0)`, `(0,1,0) → (0,1)` e
//! `(0,0,−1) → (1,1)` (o canto `(+1,+1)`, pois `sign_not_zero(0) = +1`).

/// `+1` para `v >= 0` (inclui `-0,0`), `-1` caso contrário.
#[must_use]
fn sign_not_zero(value: f32) -> f32 {
    if value >= 0.0 {
        1.0
    } else {
        -1.0
    }
}

/// Normal unitária → ponto octaédrico em `[-1,1]²`.
#[must_use]
pub fn oct_encode(n: [f32; 3]) -> [f32; 2] {
    let sum = n[0].abs() + n[1].abs() + n[2].abs();
    let mut p = [n[0] / sum, n[1] / sum];
    if n[2] < 0.0 {
        let folded = [(1.0 - p[1].abs()) * sign_not_zero(p[0]), (1.0 - p[0].abs()) * sign_not_zero(p[1])];
        p = folded;
    }
    p
}

/// Ponto octaédrico → normal unitária.
#[must_use]
pub fn oct_decode(e: [f32; 2]) -> [f32; 3] {
    let mut n = [e[0], e[1], 1.0 - e[0].abs() - e[1].abs()];
    if n[2] < 0.0 {
        let folded = [(1.0 - n[1].abs()) * sign_not_zero(n[0]), (1.0 - n[0].abs()) * sign_not_zero(n[1])];
        n[0] = folded[0];
        n[1] = folded[1];
    }
    let length = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    [n[0] / length, n[1] / length, n[2] / length]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: [f32; 2], b: [f32; 2]) -> bool {
        (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6
    }

    #[test]
    fn eixos_caem_nos_pontos_da_convencao() {
        assert!(close(oct_encode([0.0, 0.0, 1.0]), [0.0, 0.0]));
        assert!(close(oct_encode([1.0, 0.0, 0.0]), [1.0, 0.0]));
        assert!(close(oct_encode([0.0, 1.0, 0.0]), [0.0, 1.0]));
        assert!(close(oct_encode([0.0, 0.0, -1.0]), [1.0, 1.0]));
        assert!(close(oct_encode([-1.0, 0.0, 0.0]), [-1.0, 0.0]));
    }

    #[test]
    fn ida_e_volta_de_cardeais_e_diagonais_tem_erro_menor_que_1e_3() {
        let d = 1.0_f32 / 3.0_f32.sqrt();
        let directions = [
            [1.0, 0.0, 0.0],
            [-1.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.0, -1.0, 0.0],
            [0.0, 0.0, 1.0],
            [0.0, 0.0, -1.0],
            [d, d, d],
            [-d, d, -d],
            [d, -d, -d],
            [-d, -d, d],
        ];
        for n in directions {
            let back = oct_decode(oct_encode(n));
            for axis in 0..3 {
                assert!((back[axis] - n[axis]).abs() < 1e-3, "{n:?} → {back:?}");
            }
        }
    }
}
