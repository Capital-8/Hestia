//! Espelho em CPU do passe `grade` (`shaders/grade.wgsl`): nitidez de 5 taps, balanço de branco,
//! lift/gamma/gain, contraste no pivô de 18 %, saturação Rec.709, vibrance e vinheta.
//!
//! Oráculo dos testes (unitários aqui e `tests/nitidez-vinheta-grade_gpu.rs`). Não entra no caminho
//! de render: o `grade` roda na GPU. Qualquer mudança de fórmula aqui exige a mesma mudança no
//! WGSL, na mesma ordem de operações (e vice-versa). O alfa é transportado sem alteração pelo
//! shader e não aparece nesta referência, que trabalha só com RGB.

use crate::grade::{GradeParams, GRADE_CONTRAST_PIVOT, GRADE_REC709_LUMA};

/// Nitidez unsharp de 5 taps (`SPEC-POST-AA-LENTE §5.5`): `max(0, c·(1+k) − k·blur4)`; `k = 0`
/// devolve o centro sem tocar nos valores (inclusive negativos).
#[must_use]
pub fn sharpen_pixel(center: [f32; 3], up: [f32; 3], down: [f32; 3], left: [f32; 3], right: [f32; 3], amount: f32) -> [f32; 3] {
    if amount <= 0.0 {
        return center;
    }
    let blur4 = [0, 1, 2].map(|k| 0.25 * (up[k] + down[k] + left[k] + right[k]));
    [0, 1, 2].map(|k| (center[k] * (1.0 + amount) - amount * blur4[k]).max(0.0))
}

/// Nitidez da imagem inteira, com borda replicada como o `load_clamped` do WGSL.
#[must_use]
pub fn sharpen_image(image: &[[f32; 3]], width: u32, height: u32, amount: f32) -> Vec<[f32; 3]> {
    assert!(width > 0 && height > 0);
    let (w, h) = (width as i32, height as i32);
    let at = |x: i32, y: i32| image[(y.clamp(0, h - 1) * w + x.clamp(0, w - 1)) as usize];
    (0..h)
        .flat_map(|y| (0..w).map(move |x| (x, y)))
        .map(|(x, y)| sharpen_pixel(at(x, y), at(x, y - 1), at(x, y + 1), at(x - 1, y), at(x + 1, y), amount))
        .collect()
}

/// Luma Rec.709 de uma cor linear.
#[must_use]
pub fn luma(c: [f32; 3]) -> f32 {
    GRADE_REC709_LUMA[0] * c[0] + GRADE_REC709_LUMA[1] * c[1] + GRADE_REC709_LUMA[2] * c[2]
}

/// Correção de cor em linear, na ordem do WGSL: balanço de branco → lift/gamma/gain → contraste →
/// saturação → vibrance. Cada etapa neutra é pulada, garantindo identidade bit a bit no neutro.
#[must_use]
pub fn color_grade(c: [f32; 3], params: &GradeParams) -> [f32; 3] {
    let mut x = c;
    let white = [params.sharpen_white[1], params.sharpen_white[2], params.sharpen_white[3]];
    if white != [1.0; 3] {
        x = [0, 1, 2].map(|k| x[k] * white[k]);
    }
    let lift = [params.lift[0], params.lift[1], params.lift[2]];
    let gamma = [params.gamma[0], params.gamma[1], params.gamma[2]];
    let gain = [params.gain[0], params.gain[1], params.gain[2]];
    if lift != [0.0; 3] || gain != [1.0; 3] || gamma != [1.0; 3] {
        x = [0, 1, 2].map(|k| (x[k] * gain[k] + lift[k]).max(0.0));
        if gamma != [1.0; 3] {
            x = [0, 1, 2].map(|k| x[k].powf(1.0 / gamma[k]));
        }
    }
    if params.look[0] != 1.0 {
        x = [0, 1, 2].map(|k| GRADE_CONTRAST_PIVOT * (x[k].max(0.0) / GRADE_CONTRAST_PIVOT).powf(params.look[0]));
    }
    if params.look[1] != 1.0 {
        let l = luma(x);
        x = [0, 1, 2].map(|k| l + (x[k] - l) * params.look[1]);
    }
    if params.look[2] != 0.0 {
        let l = luma(x);
        let hi = x[0].max(x[1]).max(x[2]);
        let lo = x[0].min(x[1]).min(x[2]);
        let sat = if hi > 0.0 { (hi - lo) / hi } else { 0.0 };
        let factor = 1.0 + params.look[2] * (1.0 - sat);
        x = [0, 1, 2].map(|k| l + (x[k] - l) * factor);
    }
    x
}

/// Fator da vinheta para uma posição de pixel `(x + 0,5; y + 0,5)` numa tela `size`:
/// `1 − smoothstep(inner, outer, |2·(uv−0,5)·aspecto|)` (`SPEC-POST-AA-LENTE §6.1`).
#[must_use]
pub fn vignette_factor(position: [f32; 2], size: [f32; 2], inner: f32, outer: f32) -> f32 {
    let uv = [position[0] / size[0] * 2.0 - 1.0, position[1] / size[1] * 2.0 - 1.0];
    let d = ((uv[0] * (size[0] / size[1])).powi(2) + uv[1].powi(2)).sqrt();
    1.0 - smoothstep(inner, outer, d)
}

/// `smoothstep` da WGSL (Hermite cúbica) com `edge0 < edge1`.
#[must_use]
pub fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Fluxo completo do passe (nitidez → cor → vinheta) para uma imagem RGB, na ordem do `encode`.
#[must_use]
pub fn process_image(image: &[[f32; 3]], width: u32, height: u32, params: &GradeParams) -> Vec<[f32; 3]> {
    assert!(width > 0 && height > 0);
    let sharpened = if params.sharpen_enabled() {
        sharpen_image(image, width, height, params.sharpen_white[0])
    } else {
        image.to_vec()
    };
    let graded: Vec<[f32; 3]> = sharpened.iter().map(|c| color_grade(*c, params)).collect();
    if !params.vignette_enabled() {
        return graded;
    }
    let size = [width as f32, height as f32];
    graded
        .iter()
        .enumerate()
        .map(|(index, c)| {
            let position = [(index as u32 % width) as f32 + 0.5, (index as u32 / width) as f32 + 0.5];
            let v = vignette_factor(position, size, params.vignette[0], params.vignette[1]);
            let weight = params.vignette[2];
            let factor = 1.0 + (v - 1.0) * weight;
            [0, 1, 2].map(|k| c[k] * factor)
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::approx_constant, clippy::excessive_precision)]
mod tests {
    use super::*;

    fn close(a: f32, b: f32, tolerance: f32) -> bool {
        (a - b).abs() <= tolerance
    }

    fn assert_close(got: [f32; 3], want: [f32; 3], tolerance: f32) {
        for k in 0..3 {
            assert!(close(got[k], want[k], tolerance), "canal {k}: {} != {}", got[k], want[k]);
        }
    }

    #[test]
    fn neutro_devolve_a_entrada_bit_a_bit() {
        // Valores variados, inclusive 0 e negativo: o neutro não toca em nada (nem no clamp).
        let image = vec![[0.18, 0.5, 0.0], [3.0, 0.25, 1.5], [-0.5, 0.1, 0.9]];
        let out = process_image(&image, 3, 1, &GradeParams::neutral());
        for (got, want) in out.iter().zip(image.iter()) {
            for k in 0..3 {
                assert_eq!(got[k].to_bits(), want[k].to_bits(), "canal {k}: {got:?} != {want:?}");
            }
        }
    }

    #[test]
    fn nitidez_unsharp_bate_com_os_literais_da_spec() {
        // center 0,5 com quatro vizinhos 0,25: k = 1 → 0,5·2 − 0,25 = 0,75; k = 0,5 → 0,75 − 0,125 = 0,625.
        let out = sharpen_pixel([0.5; 3], [0.25; 3], [0.25; 3], [0.25; 3], [0.25; 3], 1.0);
        assert_close(out, [0.75; 3], 1e-6);
        let out = sharpen_pixel([0.5; 3], [0.25; 3], [0.25; 3], [0.25; 3], [0.25; 3], 0.5);
        assert_close(out, [0.625; 3], 1e-6);
    }

    #[test]
    fn nitidez_conserva_imagem_uniforme_e_satura_no_zero() {
        // Energia: campo constante não muda com k = 1 (0,7·2 − 0,7 = 0,7).
        let out = sharpen_pixel([0.7; 3], [0.7; 3], [0.7; 3], [0.7; 3], [0.7; 3], 1.0);
        assert_close(out, [0.7; 3], 1e-6);
        // Limite: 0,01 cercado de 1,0 com k = 1 dá 0,02 − 1,0 = −0,98, saturado em 0.
        let out = sharpen_pixel([0.01; 3], [1.0; 3], [1.0; 3], [1.0; 3], [1.0; 3], 1.0);
        assert_close(out, [0.0; 3], 1e-6);
        // Borda replicada: imagem 2×2 uniforme continua uniforme.
        let image = vec![[0.4; 3]; 4];
        let out = sharpen_image(&image, 2, 2, 1.0);
        for c in out {
            assert_close(c, [0.4; 3], 1e-6);
        }
    }

    #[test]
    fn balanco_de_branco_e_gamma_batem_com_os_literais() {
        // WB (2, 1, 0,5) sobre (0,2; 0,4; 0,8) = (0,4; 0,4; 0,4).
        let mut params = GradeParams::neutral();
        params.sharpen_white = [0.0, 2.0, 1.0, 0.5];
        assert_close(color_grade([0.2, 0.4, 0.8], &params), [0.4; 3], 1e-6);
        // Gama 2: raiz de (0,25; 0,36; 0,64) = (0,5; 0,6; 0,8).
        let mut params = GradeParams::neutral();
        params.gamma = [2.0, 2.0, 2.0, 1.0];
        assert_close(color_grade([0.25, 0.36, 0.64], &params), [0.5, 0.6, 0.8], 1e-6);
        // Gain 2 e lift (0,1; 0; 0) com gama 2 sobre (0,2)³ = (√0,5; √0,4; √0,4).
        let mut params = GradeParams::neutral();
        params.gain = [2.0, 2.0, 2.0, 1.0];
        params.lift = [0.1, 0.0, 0.0, 0.0];
        params.gamma = [2.0, 2.0, 2.0, 1.0];
        assert_close(color_grade([0.2, 0.2, 0.2], &params), [0.707_106_78, 0.632_455_53, 0.632_455_53], 1e-6);
    }

    #[test]
    fn contraste_tem_o_cinza_de_18_por_cento_como_ponto_fixo() {
        // 0,18 fica em 0,18; 0,72 = 0,18·(4)^0,5 = 0,36; 0,045 = 0,18·(0,25)^0,5 = 0,09.
        let mut params = GradeParams::neutral();
        params.look[0] = 0.5;
        assert_close(color_grade([0.18, 0.72, 0.045], &params), [0.18, 0.36, 0.09], 1e-6);
        // Contraste 2 em 1,0 dobra o desvio em stops: 0,18·(1/0,18)² = 1/0,18 = 5,5555556.
        params.look[0] = 2.0;
        assert_close(color_grade([1.0; 3], &params), [5.555_555_6; 3], 1e-5);
    }

    #[test]
    fn saturacao_zero_vira_o_cinza_rec709() {
        // Luma de (0,6; 0,3; 0,1) = 0,12756 + 0,21456 + 0,00722 = 0,34934.
        let mut params = GradeParams::neutral();
        params.look[1] = 0.0;
        assert_close(color_grade([0.6, 0.3, 0.1], &params), [0.349_34; 3], 1e-6);
    }

    #[test]
    fn vibrance_poupa_cores_saturadas_e_realca_as_medias() {
        // (0,8; 0,2; 0,2): saturação (máx−mín)/máx = 0,75; fator = 1 + 0,5·0,25 = 1,125;
        // luma = 0,32756 ⇒ R = 0,32756 + 0,47244·1,125 = 0,859055 e G = B = 0,184055.
        let mut params = GradeParams::neutral();
        params.look[2] = 0.5;
        assert_close(color_grade([0.8, 0.2, 0.2], &params), [0.859_055, 0.184_055, 0.184_055], 1e-6);
        // Cinza não ganha saturação (saturação 0 ⇒ fator 1,5, mas a cor já é a luma).
        assert_close(color_grade([0.5; 3], &params), [0.5; 3], 1e-6);
    }

    #[test]
    fn vinheta_um_escurece_o_canto_e_preserva_o_centro() {
        // Tela 4×4, inner 0,5 e outer 1,0: centro (2,2) em d = 0,35355 ⇒ fator 1;
        // canto (0,0) em d = 1,06066 > outer ⇒ fator 0.
        let mut params = GradeParams::neutral();
        params.vignette = [0.5, 1.0, 1.0, 0.0];
        let out = process_image(&[[1.0_f32; 3]; 16], 4, 4, &params);
        assert_close(out[2 * 4 + 2], [1.0; 3], 1e-6);
        assert_close(out[0], [0.0; 3], 1e-6);
        // Meio da rampa: d = 0,75 dá smoothstep = 0,5 (Hermite no ponto médio) ⇒ fator 0,5.
        assert!(close(vignette_factor([0.875, 0.5], [1.0, 1.0], 0.5, 1.0), 0.5, 1e-6));
    }

    #[test]
    fn caso_de_borda_negativo_satura_antes_da_potencia() {
        // Gama 2 com entrada (−0,5; 0,5; 1,0): o CDL satura o negativo em 0 antes da raiz.
        let mut params = GradeParams::neutral();
        params.gamma = [2.0, 2.0, 2.0, 1.0];
        assert_close(color_grade([-0.5, 0.5, 1.0], &params), [0.0, 0.707_106_78, 1.0], 1e-6);
        // Neutro não satura: o negativo atravessa intacto (coberto no teste do neutro).
        assert_eq!(color_grade([-0.5, 0.5, 1.0], &GradeParams::neutral()), [-0.5, 0.5, 1.0]);
    }

    #[test]
    fn tres_execucoes_dao_o_mesmo_hash() {
        // Hash FNV-1a sobre os bits de todas as saídas: o passe não tem tempo nem aleatoriedade.
        fn hash(image: &[[f32; 3]]) -> u64 {
            let mut h = 0xcbf2_9ce4_8422_2325_u64;
            for c in image {
                for channel in c {
                    h ^= u64::from(channel.to_bits());
                    h = h.wrapping_mul(0x0000_0100_0000_01b3);
                }
            }
            h
        }
        let image: Vec<[f32; 3]> = (0..16).map(|i| [0.05 * i as f32, 0.2, 1.0 - 0.05 * i as f32]).collect();
        let mut params = GradeParams::neutral();
        params.sharpen_white = [0.8, 1.1, 0.9, 1.0];
        params.look = [1.2, 0.8, 0.3, 0.0];
        params.vignette = [0.5, 1.0, 0.7, 0.0];
        let runs = [0, 1, 2].map(|_| hash(&process_image(&image, 4, 4, &params)));
        assert_eq!(runs[0], runs[1]);
        assert_eq!(runs[1], runs[2]);
    }
}
