//! Desmodulação do albedo antes do denoise e remodulação depois (`SPEC-GI-RT-SOMBRAS §4.5`, F5.5).
//!
//! O filtro espacial deve operar na **irradiância** e não na cor já multiplicada pelo albedo:
//! uma borda de textura (albedo variando) seria borrada pelo filtro. Dividindo pelo albedo, filtrando
//! e multiplicando de volta, a textura sobrevive e só a iluminação é suavizada.
//!
//! Espelho em CPU de `demodulate`/`remodulate` do `shaders/denoise_temporal.wgsl` e
//! `shaders/denoise_atrous.wgsl`.

/// `beauty / max(albedo, piso)`, canal a canal.
#[must_use]
pub fn demodulate(beauty: [f32; 3], albedo: [f32; 3], floor: f32) -> [f32; 3] {
    [0, 1, 2].map(|k| beauty[k] / albedo[k].max(floor))
}

/// `irradiância · albedo`, canal a canal.
#[must_use]
pub fn remodulate(irradiance: [f32; 3], albedo: [f32; 3]) -> [f32; 3] {
    [0, 1, 2].map(|k| irradiance[k] * albedo[k])
}

/// Desmodula a imagem inteira (`beauty[i] / max(albedo[i], piso)`).
#[must_use]
pub fn demodulate_image(beauty: &[[f32; 3]], albedo: &[[f32; 3]], floor: f32) -> Vec<[f32; 3]> {
    assert_eq!(beauty.len(), albedo.len(), "demodulação: tamanhos diferentes");
    beauty.iter().zip(albedo).map(|(b, a)| demodulate(*b, *a, floor)).collect()
}

/// Remodula a imagem inteira (`irradiância[i] · albedo[i]`).
#[must_use]
pub fn remodulate_image(irradiance: &[[f32; 3]], albedo: &[[f32; 3]]) -> Vec<[f32; 3]> {
    assert_eq!(irradiance.len(), albedo.len(), "remodulação: tamanhos diferentes");
    irradiance.iter().zip(albedo).map(|(i, a)| remodulate(*i, *a)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::denoise::atrous::{atrous_filter, AtrousGuide};
    use crate::denoise::GiDenoisePlan;

    const SIDE: usize = 9;

    /// Plano que desliga as guias de cor/profundidade (`variance_floor` gigante): o filtro vira
    /// uma média ponderada linear, o que permite comparar as duas rotas de desmodulação.
    fn linear_plan() -> GiDenoisePlan {
        GiDenoisePlan {
            atrous_iterations: 1,
            variance_floor: 1.0e30,
            ..GiDenoisePlan::high()
        }
    }

    fn flat_guide<'a>(depth: &'a [f32], normal: &'a [[f32; 3]], variance: &'a [[f32; 3]]) -> AtrousGuide<'a> {
        AtrousGuide { depth, normal, variance }
    }

    fn checkerboard(albedo_even: f32, albedo_odd: f32) -> Vec<[f32; 3]> {
        (0..SIDE * SIDE)
            .map(|index| {
                let (x, y) = (index % SIDE, index / SIDE);
                let value = if (x + y) % 2 == 0 { albedo_even } else { albedo_odd };
                [value; 3]
            })
            .collect()
    }

    #[test]
    fn albedo_constante_filtrar_irradiancia_e_igual_a_filtrar_a_cor() {
        // Albedo 0,5 em toda a imagem: linearidade do filtro ⇒ filtrar(irr)·0,5 = filtrar(irr·0,5).
        // Irradiância alterna 1,0 / 0,2; a igualdade vale pixel a pixel (tolerância de f32).
        let irradiance: Vec<[f32; 3]> = (0..SIDE * SIDE)
            .map(|index| {
                let (x, y) = (index % SIDE, index / SIDE);
                [if (x + y) % 2 == 0 { 1.0 } else { 0.2 }; 3]
            })
            .collect();
        let albedo = vec![[0.5_f32; 3]; SIDE * SIDE];
        let depth = vec![2.0_f32; SIDE * SIDE];
        let normal = vec![[0.0_f32, 0.0, 1.0]; SIDE * SIDE];
        let variance = vec![[1.0_f32; 3]; SIDE * SIDE];
        let plan = linear_plan();

        let beauty: Vec<[f32; 3]> = irradiance.iter().map(|c| remodulate(*c, [0.5; 3])).collect();
        let direct = atrous_filter(&beauty, &flat_guide(&depth, &normal, &variance), SIDE, SIDE, &plan);
        let demodulated = demodulate_image(&beauty, &albedo, plan.albedo_floor);
        let filtered = atrous_filter(&demodulated, &flat_guide(&depth, &normal, &variance), SIDE, SIDE, &plan);
        let reapplied = remodulate_image(&filtered, &albedo);
        for (index, (a, b)) in direct.iter().zip(&reapplied).enumerate() {
            assert!((a[0] - b[0]).abs() < 1e-6, "pixel {index}: {a:?} vs {b:?}");
        }
    }

    #[test]
    fn albedo_texturizado_preserva_a_textura_e_o_filtro_direto_borra() {
        // Irradiância constante 1,0 e albedo em xadrez 0,2 / 0,8. O filtro direto devolve a média
        // ponderada do albedo no centro (4,4) par: 0,5·0,2 + 0,5·0,8 = 0,5 (as somas de peso por
        // paridade são iguais no kernel B3 simétrico). A desmodulação devolve 1,0·albedo = 0,2.
        let albedo = checkerboard(0.2, 0.8);
        let irradiance = vec![[1.0_f32; 3]; SIDE * SIDE];
        let depth = vec![2.0_f32; SIDE * SIDE];
        let normal = vec![[0.0_f32, 0.0, 1.0]; SIDE * SIDE];
        let variance = vec![[1.0_f32; 3]; SIDE * SIDE];
        let plan = linear_plan();
        let center = (SIDE / 2) * SIDE + SIDE / 2;

        let beauty: Vec<[f32; 3]> = (0..SIDE * SIDE).map(|i| remodulate(irradiance[i], albedo[i])).collect();
        let direct = atrous_filter(&beauty, &flat_guide(&depth, &normal, &variance), SIDE, SIDE, &plan);
        let demodulated = demodulate_image(&beauty, &albedo, plan.albedo_floor);
        let filtered = atrous_filter(&demodulated, &flat_guide(&depth, &normal, &variance), SIDE, SIDE, &plan);
        let reapplied = remodulate_image(&filtered, &albedo);

        assert!((direct[center][0] - 0.5).abs() < 1e-6, "filtro direto no centro = {}", direct[center][0]);
        assert!((reapplied[center][0] - 0.2).abs() < 1e-6, "desmodulado no centro = {}", reapplied[center][0]);
        assert!(
            (direct[center][0] - reapplied[center][0] - 0.3).abs() < 1e-6,
            "diferença = {}",
            direct[center][0] - reapplied[center][0]
        );
    }
}
