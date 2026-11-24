//! Referência em CPU das luzes artificiais pontuais e spot (`lights.rs` + `shaders/lights.wgsl`).
//!
//! Mesma matemática, mesma ordem de operações e mesmas constantes do WGSL. Serve aos testes de
//! valores literais (abaixo), à comparação com a GPU em `tests/lights_gpu.rs` (só na janela de
//! validação) e à documentação exata do comportamento.
//!
//! Unidades: intensidade em **cd**; [`light_incident`] devolve a incidência por canal em **lux**
//! antes do cosseno da normal (`I/d² · janela · cone · cor`); [`illuminance_at`] aplica o cosseno
//! e devolve `E = I·cosθ/d² · janela · cone · cor` em lux. O BRDF e a sombra ficam com o chamador.

use crate::lights::{derived_range, GpuLight, LIGHT_FLAG_SPOT};
use crate::params::{LIGHT_CONE_HARD_EDGE_EPS, LIGHT_MAX_INCIDENT_LUX};

/// Resultado de uma luz num ponto: direção para a luz, incidência e se a luz alcança o ponto.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LightSample {
    /// Direção unitária da superfície para a luz.
    pub l: [f32; 3],
    /// Incidência por canal (lux, antes do cosseno da normal).
    pub radiance: [f32; 3],
    /// Falso = fora do alcance/cone, inválida ou sem intensidade.
    pub visible: bool,
}

impl LightSample {
    const NONE: Self = Self {
        l: [0.0, 0.0, 1.0],
        radiance: [0.0, 0.0, 0.0],
        visible: false,
    };
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Janela `(1 − (d/R)⁴)²` de `SPEC-ILUMINACAO §8.3`: `1` no centro, `0` em `d = R`, derivada 0 na borda.
#[must_use]
pub fn range_window(dist: f32, range_m: f32) -> f32 {
    if !range_m.is_finite() || range_m <= 0.0 || !dist.is_finite() || dist >= range_m {
        return 0.0;
    }
    let t = dist / range_m;
    let t4 = t * t * t * t;
    let w = 1.0 - t4;
    w * w
}

/// `smoothstep` entre os cossenos dos cones; `inner == outer` dá borda dura (`SPEC-ILUMINACAO §8.10`).
#[must_use]
pub fn spot_factor(cos_angle: f32, cos_inner: f32, cos_outer: f32) -> f32 {
    if !cos_angle.is_finite() || cos_angle <= cos_outer {
        return 0.0;
    }
    let span = cos_inner - cos_outer;
    if !span.is_finite() || span <= LIGHT_CONE_HARD_EDGE_EPS {
        return 1.0;
    }
    let t = ((cos_angle - cos_outer) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Incidência de uma pontual/spot num ponto de mundo, espelho de `light_incident` do WGSL.
#[must_use]
pub fn light_incident(world_pos: [f32; 3], light: &GpuLight) -> LightSample {
    let mut sample = LightSample::NONE;
    let to_light = [
        light.pos_range[0] - world_pos[0],
        light.pos_range[1] - world_pos[1],
        light.pos_range[2] - world_pos[2],
    ];
    let dist2 = dot(to_light, to_light);
    if !dist2.is_finite() || dist2 <= 0.0 {
        return sample;
    }
    let dist = dist2.sqrt();
    let intensity = light.color_int[3];
    if !intensity.is_finite() || intensity <= 0.0 {
        return sample;
    }
    let range_m = if light.pos_range[3] > 0.0 {
        light.pos_range[3]
    } else {
        derived_range(intensity)
    };
    let window = range_window(dist, range_m);
    if !window.is_finite() || window <= 0.0 {
        return sample;
    }
    let l = [to_light[0] / dist, to_light[1] / dist, to_light[2] / dist];
    let mut cone = 1.0;
    if light.info[0] & LIGHT_FLAG_SPOT != 0 {
        let axis = [light.dir_cone[0], light.dir_cone[1], light.dir_cone[2]];
        let cos_angle = -dot(axis, l);
        let cos_inner = f32::from_bits(light.info[2]);
        cone = spot_factor(cos_angle, cos_inner, light.dir_cone[3]);
        if !cone.is_finite() || cone <= 0.0 {
            return sample;
        }
    }
    let incident = (intensity * window * cone / dist2).min(LIGHT_MAX_INCIDENT_LUX);
    sample.l = l;
    sample.radiance = [light.color_int[0] * incident, light.color_int[1] * incident, light.color_int[2] * incident];
    sample.visible = true;
    sample
}

/// Iluminância `E = I·cosθ/d² · janela · cone · cor` no ponto, com a normal dada. Zero quando a
/// luz está atrás da superfície (`n·l ≤ 0`), fora do alcance/cone ou é inválida.
#[must_use]
pub fn illuminance_at(world_pos: [f32; 3], normal: [f32; 3], light: &GpuLight) -> [f32; 3] {
    let sample = light_incident(world_pos, light);
    if !sample.visible {
        return [0.0; 3];
    }
    let cos_theta = dot(normal, sample.l);
    if !cos_theta.is_finite() || cos_theta <= 0.0 {
        return [0.0; 3];
    }
    [sample.radiance[0] * cos_theta, sample.radiance[1] * cos_theta, sample.radiance[2] * cos_theta]
}

#[cfg(test)]
mod tests {
    use render_core::params::LIGHT_RANGE_MAX_M;
    use render_core::scene::{LightKind, SceneLight};
    use render_core::Vec3;

    use super::*;
    use crate::lights::{
        resolve_lights, LIGHT_FLAG_CAST_SHADOW, LIGHT_IES_NOT_RENDERED, LIGHT_INVALID_IGNORED, LIGHT_KIND_NOT_RENDERED, LIGHT_LIMIT_REACHED, SHADOW_MASK_NONE,
    };
    use crate::params::LIGHT_DERIVED_RANGE_MIN_LUX;

    fn point(id: &str, position: [f32; 3], intensity: f32, range: Option<f32>) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Point,
            position: Vec3::new(position[0], position[1], position[2]),
            color: "#ffffff".to_owned(),
            intensity,
            unit: "cd".to_owned(),
            range,
            ..SceneLight::default()
        }
    }

    fn spot(id: &str, position: [f32; 3], direction: [f32; 3], inner_deg: f32, outer_deg: f32) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Spot,
            position: Vec3::new(position[0], position[1], position[2]),
            direction: Some(Vec3::new(direction[0], direction[1], direction[2])),
            color: "#ffffff".to_owned(),
            intensity: 1000.0,
            unit: "cd".to_owned(),
            range: Some(1000.0),
            inner_cone_deg: Some(inner_deg),
            outer_cone_deg: Some(outer_deg),
            ..SceneLight::default()
        }
    }

    fn packed_one(light: &SceneLight) -> GpuLight {
        let pack = resolve_lights(std::slice::from_ref(light), 8);
        assert_eq!(pack.lights.len(), 1, "luz não empacotada: {:?}", pack.warnings);
        pack.lights[0]
    }

    #[test]
    fn pontual_1000_cd_a_2_m_com_incidencia_normal_da_250_lx() {
        // 1000 cd / (2 m)² = 250 lx. Alcance 1.000 m ⇒ janela 1,0 (t⁴ = 1,6e-11 some no f32).
        let light = packed_one(&point("l", [0.0, 0.0, 2.0], 1000.0, Some(1000.0)));
        let e = illuminance_at([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &light);
        assert_eq!(e, [250.0, 250.0, 250.0]);
    }

    #[test]
    fn pontual_a_45_graus_da_250_vezes_cos_45() {
        let light = packed_one(&point("l", [0.0, 0.0, 2.0], 1000.0, Some(1000.0)));
        let normal = [std::f32::consts::FRAC_1_SQRT_2, 0.0, std::f32::consts::FRAC_1_SQRT_2];
        let e = illuminance_at([0.0, 0.0, 0.0], normal, &light);
        // 250 · cos 45° = 176,77669… (branco: os três canais têm o mesmo valor).
        assert!((e[0] - 176.776_7).abs() < 1e-3, "E = {:?}", e[0]);
        assert_eq!(e, [e[0], e[0], e[0]]);
    }

    #[test]
    fn spot_cone_cheio_no_eixo_zera_alem_do_externo() {
        // Abertura total 30°/45° (contrato): metade 15°/22,5°.
        let light = packed_one(&spot("s", [0.0, 0.0, 2.0], [0.0, 0.0, -1.0], 30.0, 45.0));
        let on_axis = illuminance_at([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &light);
        assert_eq!(on_axis, [250.0, 250.0, 250.0], "100 % no eixo");

        // 60° do eixo: cos 60° = 0,5 < cos 22,5° ≈ 0,92388 ⇒ fora do cone externo.
        let l = [0.866_025_4, 0.0, 0.5];
        let world = [0.0 - 2.0 * l[0], 0.0, 2.0 - 2.0 * l[2]];
        let outside = illuminance_at(world, l, &light);
        assert_eq!(outside, [0.0, 0.0, 0.0], "0 % além do externo");
    }

    #[test]
    fn spot_no_meio_da_transicao_vale_o_smoothstep_literal() {
        // cos(22,5°) = 0,92387953 e cos(15°) = 0,96592583; t = 0,25 ⇒ smoothstep = 0,15625.
        assert!((spot_factor(0.934_391_1, 0.965_925_8, 0.923_879_5) - 0.156_25).abs() < 1e-6);
        // 250 lx · 0,15625 = 39,0625 lx.
        let light = packed_one(&spot("s", [0.0, 0.0, 2.0], [0.0, 0.0, -1.0], 30.0, 45.0));
        // l = (0,35624888; 0; 0,93439111): ponto = luz − 2·l.
        let l = [0.356_248_9, 0.0, 0.934_391_1];
        let world = [0.0 - 2.0 * l[0], 0.0, 2.0 - 2.0 * l[2]];
        let e = illuminance_at(world, l, &light);
        assert!((e[0] - 39.062_5).abs() < 1e-2, "E = {:?}", e[0]);
    }

    #[test]
    fn cone_com_inner_igual_ao_outer_e_borda_dura() {
        // SPEC-ILUMINACAO §8.10: inner == outer dá degrau (sem transição).
        assert_eq!(spot_factor(0.5, std::f32::consts::FRAC_1_SQRT_2, std::f32::consts::FRAC_1_SQRT_2), 0.0);
        assert_eq!(spot_factor(0.9, std::f32::consts::FRAC_1_SQRT_2, std::f32::consts::FRAC_1_SQRT_2), 1.0);
    }

    #[test]
    fn alcance_zera_na_borda_e_e_continuo_ate_la() {
        // R = 4 m: em d = 2 m a janela é (1 − 1/16)² = 225/256.
        let light = packed_one(&point("l", [0.0, 0.0, 2.0], 1000.0, Some(4.0)));
        let e = illuminance_at([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &light);
        assert!((e[0] - 219.726_56).abs() < 1e-4, "E = {:?}", e[0]);

        let at_edge = illuminance_at(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            &packed_one(&point("edge", [0.0, 0.0, 4.0], 1000.0, Some(4.0))),
        );
        assert_eq!(at_edge, [0.0, 0.0, 0.0], "em d = R a janela é 0");
        let beyond = illuminance_at(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            &packed_one(&point("fora", [0.0, 0.0, 4.01], 1000.0, Some(4.0))),
        );
        assert_eq!(beyond, [0.0, 0.0, 0.0], "além de R continua 0");
        // Continuidade: a 1 mm da borda o valor já é ~6,25e-5 lx (tende a 0 sem degrau).
        let near_edge = illuminance_at(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            &packed_one(&point("quase", [0.0, 0.0, 3.999], 1000.0, Some(4.0))),
        );
        assert!(near_edge[0] > 0.0 && near_edge[0] < 1e-3, "E = {:?}", near_edge[0]);
    }

    #[test]
    fn luz_atras_da_superficie_da_zero() {
        let light = packed_one(&point("l", [0.0, 0.0, 2.0], 1000.0, Some(1000.0)));
        let e = illuminance_at([0.0, 0.0, 0.0], [0.0, 0.0, -1.0], &light);
        assert_eq!(e, [0.0, 0.0, 0.0]);
    }

    #[test]
    fn luz_invalida_e_ignorada_sem_erro() {
        let nan_intensity = packed_or_warnings(point("a", [0.0, 0.0, 2.0], f32::NAN, Some(8.0)));
        assert_invalid(&nan_intensity);
        let negative = packed_or_warnings(point("b", [0.0, 0.0, 2.0], -1.0, Some(8.0)));
        assert_invalid(&negative);
        let nan_position = packed_or_warnings(point("c", [f32::NAN, 0.0, 2.0], 1000.0, Some(8.0)));
        assert_invalid(&nan_position);

        let mut no_direction = spot("d", [0.0, 0.0, 2.0], [0.0, 0.0, -1.0], 30.0, 45.0);
        no_direction.direction = None;
        assert_invalid(&packed_or_warnings(no_direction));

        let inverted = spot("e", [0.0, 0.0, 2.0], [0.0, 0.0, -1.0], 60.0, 45.0);
        assert_invalid(&packed_or_warnings(inverted));
    }

    fn packed_or_warnings(light: SceneLight) -> crate::lights::LightPack {
        resolve_lights(&[light], 8)
    }

    fn assert_invalid(pack: &crate::lights::LightPack) {
        assert!(pack.lights.is_empty(), "luz inválida empacotada: {:?}", pack.ids);
        assert_eq!(pack.warnings.len(), 1, "{:?}", pack.warnings);
        assert_eq!(pack.warnings[0].code, LIGHT_INVALID_IGNORED);
    }

    #[test]
    fn kind_nao_suportado_vira_aviso_nunca_erro() {
        let area = SceneLight {
            id: "area".to_owned(),
            kind: LightKind::Area,
            position: Vec3::new(0.0, 0.0, 2.0),
            color: "#ffffff".to_owned(),
            intensity: 100.0,
            unit: "cd/m2".to_owned(),
            ..SceneLight::default()
        };
        let pack = resolve_lights(&[area], 8);
        assert!(pack.lights.is_empty());
        assert_eq!(pack.warnings.len(), 1);
        assert_eq!(pack.warnings[0].code, LIGHT_KIND_NOT_RENDERED);
        assert_eq!(pack.warnings[0].light_id, "area");

        let unsupported = SceneLight {
            id: "misterio".to_owned(),
            kind: LightKind::Unsupported,
            ..SceneLight::default()
        };
        let pack = resolve_lights(&[unsupported], 8);
        assert_eq!(pack.warnings[0].code, LIGHT_KIND_NOT_RENDERED);
    }

    #[test]
    fn ies_aceito_e_ignorado_com_aviso() {
        let mut light = point("l", [0.0, 0.0, 2.0], 1000.0, Some(8.0));
        light.ies = Some("perfis/luminaria.ies".to_owned());
        let pack = resolve_lights(&[light], 8);
        assert_eq!(pack.lights.len(), 1, "a luz continua no quadro");
        assert_eq!(pack.warnings.len(), 1);
        assert_eq!(pack.warnings[0].code, LIGHT_IES_NOT_RENDERED);
    }

    #[test]
    fn alcance_ausente_e_derivado_do_piso_de_1_lx() {
        // sqrt(1000 cd / 1 lx) = 31,6227766 m (< teto de 1.000 m).
        let light = packed_one(&point("l", [0.0, 0.0, 2.0], 1000.0, None));
        assert!((light.pos_range[3] - 31.622_777).abs() < 1e-4, "R = {:?}", light.pos_range[3]);
        let zero = packed_one(&point("z", [0.0, 0.0, 2.0], 0.0, None));
        assert_eq!(zero.pos_range[3], 0.0);
        assert_eq!(LIGHT_DERIVED_RANGE_MIN_LUX, 1.0);
    }

    #[test]
    fn incidencia_muito_alta_e_limitada_ao_teto_do_hdr_f16() {
        // 1e9 cd a 1 m = 1e9 lx; o alvo Rgba16Float não aceita inf, então o módulo limita a 65.504.
        let light = packed_one(&point("l", [0.0, 0.0, 1.0], 1_000_000_000.0, Some(1000.0)));
        let e = illuminance_at([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &light);
        assert_eq!(e, [65_504.0, 65_504.0, 65_504.0]);
    }

    #[test]
    fn luzes_4096_empacotam_no_tamanho_do_buffer() {
        let lights: Vec<SceneLight> = (0..4096).map(|i| point(&format!("l{i:04}"), [0.0, 0.0, 2.0], 1000.0, Some(8.0))).collect();
        let pack = resolve_lights(&lights, 4096);
        assert_eq!(pack.count(), 4096);
        assert_eq!(pack.ids.len(), 4096);
        assert_eq!(pack.bytes(), 262_144, "4.096 × 64 B");
        assert_eq!(pack.counts().count[0], 4096);
        assert_eq!(pack.counts().count[1], 4096);
        assert!(pack.warnings.is_empty(), "{:?}", pack.warnings);
        assert_eq!(pack.truncated, 0);

        // 4.097: o maior id (ordem estável) fica de fora, com um aviso.
        let mut more = lights.clone();
        more.push(point("l4096", [0.0, 0.0, 2.0], 1000.0, Some(8.0)));
        let pack = resolve_lights(&more, 4096);
        assert_eq!(pack.count(), 4096);
        assert_eq!(pack.truncated, 1);
        assert_eq!(pack.ids.last().map(String::as_str), Some("l4095"));
        assert_eq!(pack.warnings.len(), 1);
        assert_eq!(pack.warnings[0].code, LIGHT_LIMIT_REACHED);
    }

    #[test]
    fn ordem_e_estavel_por_id_e_repetivel() {
        let lights = vec![
            point("l_c", [0.0, 0.0, 2.0], 1000.0, Some(8.0)),
            point("l_a", [0.0, 0.0, 2.0], 1000.0, Some(8.0)),
            point("l_b", [0.0, 0.0, 2.0], 1000.0, Some(8.0)),
        ];
        let pack = resolve_lights(&lights, 8);
        assert_eq!(pack.ids, vec!["l_a".to_owned(), "l_b".to_owned(), "l_c".to_owned()]);
        // Três execuções dão os mesmos bytes (determinismo do upload).
        let first = bytemuck::cast_slice::<GpuLight, u8>(&pack.lights).to_vec();
        for _ in 0..2 {
            let again = resolve_lights(&lights, 8);
            assert_eq!(bytemuck::cast_slice::<GpuLight, u8>(&again.lights), first.as_slice());
        }
    }

    #[test]
    fn cast_shadow_ganha_indice_de_mascara_sequencial() {
        let mut a = point("a", [0.0, 0.0, 2.0], 1000.0, Some(8.0));
        a.cast_shadow = true;
        let b = point("b", [0.0, 0.0, 2.0], 1000.0, Some(8.0));
        let mut c = point("c", [0.0, 0.0, 2.0], 1000.0, Some(8.0));
        c.cast_shadow = true;
        let pack = resolve_lights(&[c, a, b], 8);
        assert_eq!(pack.ids, vec!["a".to_owned(), "b".to_owned(), "c".to_owned()]);
        assert_eq!(pack.lights[0].info[1], 0);
        assert_eq!(pack.lights[1].info[1], SHADOW_MASK_NONE);
        assert_eq!(pack.lights[2].info[1], 1);
        assert_eq!(pack.lights[0].info[0] & LIGHT_FLAG_CAST_SHADOW, LIGHT_FLAG_CAST_SHADOW);
        assert_eq!(pack.lights[1].info[0] & LIGHT_FLAG_CAST_SHADOW, 0);
    }

    #[test]
    fn buffer_do_contrato_cabe_no_teto_de_luzes() {
        // `Limits::desktop().max_lights` = 4.096 e o storage buffer de 64 B/luz = 256 KiB.
        assert_eq!(render_core::limits::Limits::desktop().max_lights, 4096);
        assert_eq!(
            render_core::limits::Limits::desktop().max_lights as u64 * crate::lights::GPU_LIGHT_BYTES as u64,
            262_144
        );
        assert_eq!(LIGHT_RANGE_MAX_M, 1000.0);
    }
}
