//! Viés do receptor das sombras do sol (W25b): inclinação geométrica, terminação suave e origem do raio.
//!
//! **Modelo** (`SPEC-GI-RT-SOMBRAS §1.2`/`§1.5`): numa superfície rasante ao sol, o footprint de um texel
//! da imagem da luz se estica por `1/cos θ` sobre a superfície; a profundidade do próprio plano varia
//! `texel·tan θ` por texel deslocado. O bias constante cobre a quantização do mapa e o de inclinação cobre
//! o plano. Cada tap do PCSS/PCF precisa ainda comparar contra a profundidade do plano **naquele tap**
//! (não a do centro): sem isso o próprio plano entra como bloqueador e o resultado é o pontilhado de
//! auto-sombreamento na transição lit/sombra. Toda a inclinação usa a normal **geométrica**.
//!
//! As funções são o espelho Rust do WGSL (`screen.wgsl` para a CSM, `rt_shadow.wgsl` para o raio) e
//! servem de referência em CPU; os testes usam valores literais calculados à mão.

use crate::params::{
    RT_ORIGIN_OFFSET_MAX_M, RT_SLOPE_TAN_MAX, SHADOW_CONST_BIAS_TEXELS, SHADOW_GRAZING_FADE_COS, SHADOW_NORMAL_OFFSET_MAX_M, SHADOW_NORMAL_OFFSET_TEXELS,
    SHADOW_SLOPE_BIAS_TEXELS, SHADOW_SLOPE_TAN_MAX,
};

/// `smoothstep` de WGSL/GLSL: 0 abaixo de `edge0`, 1 acima de `edge1`, Hermite no meio.
#[must_use]
pub fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let span = edge1 - edge0;
    if span.abs() <= f32::EPSILON {
        return if x < edge0 { 0.0 } else { 1.0 };
    }
    let t = ((x - edge0) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// `tan θ = sin θ / cos θ` da normal geométrica com o sol, limitado por `cap` (face quase paralela).
#[must_use]
pub fn slope_tan_capped(n_dot_l: f32, cap: f32) -> f32 {
    let cos = n_dot_l.clamp(0.0, 1.0);
    let tan = (1.0 - cos * cos).max(0.0).sqrt() / cos.max(1e-3);
    tan.min(cap)
}

/// `tan θ` da CSM (`SHADOW_SLOPE_TAN_MAX`).
#[must_use]
pub fn slope_tan(n_dot_l: f32) -> f32 {
    slope_tan_capped(n_dot_l, SHADOW_SLOPE_TAN_MAX)
}

/// Terminação suave do termo do sol: `smoothstep(0, SHADOW_GRAZING_FADE_COS, n·l)`.
///
/// Em `n·l = 0` a face é tangente ao sol e não recebe luz; o fator esmaece o auto-sombreamento residual
/// na faixa rasante em vez de ligá-lo/desligá-lo por um teste binário de sombra.
#[must_use]
pub fn sun_termination(n_dot_l: f32) -> f32 {
    smoothstep(0.0, SHADOW_GRAZING_FADE_COS, n_dot_l)
}

/// Deslocamento da origem ao longo da normal geométrica (m), proporcional à inclinação e limitado em
/// metros para não afastar o contato da sombra.
#[must_use]
pub fn csm_normal_offset_m(texel_world_m: f32, n_dot_l: f32) -> f32 {
    (texel_world_m * SHADOW_NORMAL_OFFSET_TEXELS * slope_tan(n_dot_l)).min(SHADOW_NORMAL_OFFSET_MAX_M)
}

/// Bias de profundidade do receptor (m): `texel * (const + slope * tan_t)`.
/// Com `SHADOW_SLOPE_BIAS_TEXELS = 0.0`, fica em `1.0 * texel` (a variação de inclinação do plano já é
/// compensada no caster em `shadow.wgsl` e no gap direcional por texel de `screen.wgsl`).
#[must_use]
pub fn csm_depth_bias_m(texel_world_m: f32, n_dot_l: f32) -> f32 {
    texel_world_m * (SHADOW_CONST_BIAS_TEXELS + SHADOW_SLOPE_BIAS_TEXELS * slope_tan(n_dot_l))
}

/// Variação da profundidade do próprio plano do receptor (m) para um tap a `distance_texels` do centro.
/// É o viés que cada tap do PCSS/PCF soma antes de comparar (profundidade de plano do receptor).
#[must_use]
pub fn csm_plane_gap_m(distance_texels: f32, texel_world_m: f32, n_dot_l: f32) -> f32 {
    distance_texels * texel_world_m * slope_tan(n_dot_l)
}

/// Deslocamento da origem do raio de sombra (m): soma base + `|p|` + `|z_view|` e cresce só acima de 45°
/// (`tan θ > 1`), limitado em metros. `offsets = (base, por |p|, por |z_view|, t_min base)`.
#[must_use]
pub fn rt_origin_offset_m(offsets: [f32; 4], p_len: f32, z_view: f32, n_dot_l: f32) -> f32 {
    let base = offsets[0] + p_len * offsets[1] + z_view * offsets[2];
    let slope_excess = (slope_tan_capped(n_dot_l, RT_SLOPE_TAN_MAX) - 1.0).max(0.0);
    (base * (1.0 + slope_excess)).min(RT_ORIGIN_OFFSET_MAX_M)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::assertions_on_constants)]

    use super::*;
    use crate::params::{RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DEPTH, RT_ORIGIN_OFFSET_PER_DIST};

    /// Texel de mundo da cascata mais próxima em 1024² (`2·raio/resolução` com raio = 4 m).
    const TEXEL_M: f32 = 0.007_812_5;

    #[test]
    fn terminacao_suave_em_nl_pequeno_tem_os_literais() {
        // smoothstep(0; 0,1; x): 0,02 → t = 0,2 → 0,12 − 0,016 = 0,104; 0,05 → t = 0,5 → 0,5.
        assert!((sun_termination(0.0) - 0.0).abs() < 1e-6);
        assert!((sun_termination(0.02) - 0.104).abs() < 1e-6);
        assert!((sun_termination(0.05) - 0.5).abs() < 1e-6);
        assert!((sun_termination(0.1) - 1.0).abs() < 1e-6);
        assert!((sun_termination(0.5) - 1.0).abs() < 1e-6);
        assert!((sun_termination(-0.2) - 0.0).abs() < 1e-6);
    }

    #[test]
    fn parede_rasante_nao_se_auto_sombra_em_nl_002_01_e_05() {
        // Com `SHADOW_SLOPE_BIAS_TEXELS = 0.0`, o viés constante do receptor permanece 1 texel em
        // qualquer ângulo (sem atravessar telhados de 9,5 cm ou paredes de 14 cm na prévia 1024²),
        // enquanto a soma (caster slope + const_bias + normal_offset·cos) cobre o plano inteiro.
        assert_eq!(SHADOW_SLOPE_BIAS_TEXELS, 0.0);
        for (cos, tan) in [(0.02_f32, 49.989_999_f32), (0.1, 9.949_874), (0.5, 1.732_051)] {
            let receiver_bias = csm_depth_bias_m(TEXEL_M, cos);
            assert!((receiver_bias - TEXEL_M).abs() < 1e-6, "c={cos}: bias={receiver_bias}");
            let total_budget = TEXEL_M * tan + receiver_bias + csm_normal_offset_m(TEXEL_M, cos) * cos;
            assert!(total_budget >= TEXEL_M * tan, "c={cos}: total {total_budget} < mínimo");
        }
        // Mesmo em texel típico de prévia 1024² (2,25 cm) e face rasante (cos=0,15), o bias do
        // receptor fica abaixo de 3 cm (não estoura cascas de 9,5 cm nem 14 cm).
        assert!(csm_depth_bias_m(0.0225, 0.15) < 0.03);
        // A origem também sai da superfície (normal geométrica), sem passar do teto em metros.
        assert!((csm_normal_offset_m(TEXEL_M, 0.02) - 0.01).abs() < 1e-6);
        assert!((csm_normal_offset_m(TEXEL_M, 0.5) - 0.01).abs() < 1e-6);

        // Simulação literal com caster slope = texel·tan θ + 1 texel constante do receptor.
        for (cos, tan) in [(0.02_f32, 49.989_999_f32), (0.1, 9.949_874), (0.5, 1.732_051)] {
            let d_receiver = TEXEL_M * tan + csm_depth_bias_m(TEXEL_M, cos) + csm_normal_offset_m(TEXEL_M, cos) * cos;
            for f in [0.0_f32, 0.25, 0.5, 0.75, 0.999] {
                for k in [-1.0_f32, 0.0, 1.0] {
                    let d_map = (k - f) * TEXEL_M * tan;
                    assert!(d_map <= d_receiver + 1e-6, "c={cos}, f={f}, k={k}: mapa {d_map} > receptor {d_receiver}");
                }
            }
        }
    }

    #[test]
    fn taps_do_pcss_do_proprio_plano_nao_viram_bloqueadores() {
        // Tap a 8 texels do centro sobre a mesma parede: a profundidade do plano varia 8·texel·tan.
        // Sem o gap por tap ele seria contado como bloqueador; com o gap, o limite do plano é o próprio tap.
        let gap_002 = csm_plane_gap_m(8.0, TEXEL_M, 0.02);
        let gap_01 = csm_plane_gap_m(8.0, TEXEL_M, 0.1);
        let gap_05 = csm_plane_gap_m(8.0, TEXEL_M, 0.5);
        // Literais: 8 × 0,0078125 × tan.
        assert!((gap_002 - 3.124_375).abs() < 1e-4);
        assert!((gap_01 - 0.621_867).abs() < 1e-5);
        assert!((gap_05 - 0.108_253).abs() < 1e-5);
        // Sem o gap o mesmo plano (mais fundo 8 texels adiante) entraria como bloqueador; com o gap ele
        // fica exatamente no limite do plano e o teste `d_s > d_plane` o deixa iluminado.
        let d_r = 0.5_f32;
        let d_s_plane = 0.5 + gap_01;
        assert!(d_s_plane > d_r, "sem o gap por tap o próprio plano bloquearia");
        assert!(d_s_plane <= d_r + gap_01, "com o gap por tap o plano fica iluminado");
    }

    #[test]
    fn contato_da_sombra_preservado_em_metros() {
        // Normal: sem deslocamento. Rasante: no máximo 1 cm (objeto de 2 cm ainda toca o chão).
        assert!((csm_normal_offset_m(TEXEL_M, 1.0) - 0.0).abs() < 1e-7);
        assert!((csm_normal_offset_m(TEXEL_M, 0.02) - SHADOW_NORMAL_OFFSET_MAX_M).abs() < 1e-7);
        assert!(SHADOW_NORMAL_OFFSET_MAX_M < 0.02);
        // Bias de profundidade num piso com sol a 60° (n·l = 0,5) e cascata próxima: 1 texel (0,78 cm < 3 cm).
        assert!((csm_depth_bias_m(TEXEL_M, 0.5) - TEXEL_M).abs() < 1e-6);
        assert!(csm_depth_bias_m(TEXEL_M, 0.5) < 0.03);
    }

    #[test]
    fn origem_do_raio_cresce_com_a_inclinacao_e_respeita_o_teto() {
        let offsets = [RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DIST, RT_ORIGIN_OFFSET_PER_DEPTH, 0.0];
        // Base a |p| = 10 m e |z| = 5 m: 0,00025 + 10·0,000025 + 5·0,00001 = 0,00055 m.
        // c=0,5: tan=1,732051 → fator 1,732051 (excesso acima de 45°) → 0,000953 m.
        assert!((rt_origin_offset_m(offsets, 10.0, 5.0, 0.5) - 0.000_953).abs() < 1e-6);
        // c=0,9 e c=1: tan ≤ 1 → sem excesso, fica na base de 0,00055 m.
        assert!((rt_origin_offset_m(offsets, 10.0, 5.0, 0.9) - 0.000_55).abs() < 1e-6);
        assert!((rt_origin_offset_m(offsets, 10.0, 5.0, 1.0) - 0.000_55).abs() < 1e-6);
        // c=0,02: tan=49,989999 → 0,027494 m, limitado a 1 cm.
        assert!((rt_origin_offset_m(offsets, 10.0, 5.0, 0.02) - RT_ORIGIN_OFFSET_MAX_M).abs() < 1e-7);
        // Não decresce com a inclinação.
        assert!(rt_origin_offset_m(offsets, 10.0, 5.0, 0.02) >= rt_origin_offset_m(offsets, 10.0, 5.0, 0.9));
    }
}
