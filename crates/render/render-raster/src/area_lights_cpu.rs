//! Referência em CPU das luzes de área (`area_lights.rs` + `shaders/area_lights.wgsl`).
//!
//! Mesma matemática, mesma ordem de operações e mesmas constantes do WGSL. Serve aos testes de
//! valores literais (abaixo), à comparação com a GPU em `tests/area_lights_gpu.rs` (só na janela de
//! validação) e à documentação exata do comportamento.
//!
//! A spec não traz as tabelas LTC de Heitz et al., então a rota é a analítica do
//! [`SPEC-ILUMINACAO-ARTIFICIAL §2.2`](docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md):
//! irradiância exata de polígono (Lambert) para o retângulo, o mesmo polígono com 32 lados para o
//! disco e o ponto mais próximo como direção representativa do especular. Unidades: radiância em
//! **cd/m²**; [`area_light_irradiance`] devolve lux; [`area_light_sample`] devolve radiância de
//! saída (cd/m²) já multiplicada por cor, radiância e fator de forma.

use crate::area_lights::{
    GpuAreaLight, AREA_LIGHT_AXIS_Z_EPS, AREA_LIGHT_DISC_SEGMENTS, AREA_LIGHT_EPS, AREA_LIGHT_FRONT_EPS_M, AREA_LIGHT_INV_PI, AREA_LIGHT_MAX_RADIANCE,
    AREA_LIGHT_MIN_ROUGHNESS, AREA_LIGHT_MIN_ROUGHNESS_DISC, AREA_LIGHT_PI, AREA_LIGHT_SHAPE_DISC, AREA_LIGHT_SHAPE_RECT,
};

/// Resultado de uma luz de área num ponto: direção representativa, difuso, especular e fator de forma.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AreaLightSample {
    /// Direção unitária da superfície para o ponto representativo da área.
    pub l: [f32; 3],
    /// Radiância difusa de saída (cd/m²).
    pub diffuse: [f32; 3],
    /// Radiância especular de saída (cd/m²).
    pub specular: [f32; 3],
    /// E/L_e em sr (fator de forma); `0` quando a luz não alcança o ponto.
    pub irradiance: f32,
    /// Falso = desligada, atrás do horizonte ou fora da área.
    pub visible: bool,
}

impl AreaLightSample {
    /// Amostra nula: somar no HDR deixa o valor de entrada idêntico.
    pub const ZERO: Self = Self {
        l: [0.0, 0.0, 1.0],
        diffuse: [0.0; 3],
        specular: [0.0; 3],
        irradiance: 0.0,
        visible: false,
    };

    /// Soma a contribuição da luz no HDR de entrada (o composite do passe direto).
    #[must_use]
    pub fn add_to(&self, hdr: [f32; 3]) -> [f32; 3] {
        [
            hdr[0] + self.diffuse[0] + self.specular[0],
            hdr[1] + self.diffuse[1] + self.specular[1],
            hdr[2] + self.diffuse[2] + self.specular[2],
        ]
    }
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn length(a: [f32; 3]) -> f32 {
    dot(a, a).sqrt()
}

/// `value` é estritamente maior que `threshold`; NaN devolve `false` (mesma guarda do WGSL).
fn above(value: f32, threshold: f32) -> bool {
    value > threshold
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn add(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

fn scale(a: [f32; 3], s: f32) -> [f32; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

fn normalize(a: [f32; 3]) -> [f32; 3] {
    let len = length(a);
    if !above(len, AREA_LIGHT_EPS) {
        return [0.0, 0.0, 0.0];
    }
    [a[0] / len, a[1] / len, a[2] / len]
}

pub(crate) struct Basis {
    pub(crate) right: [f32; 3],
    pub(crate) up: [f32; 3],
}

/// Base `(right, up)` determinística com `right × up = dir`; espelho de `area_light_basis`.
pub(crate) fn area_light_basis(dir: [f32; 3]) -> Basis {
    let reference = if dir[2].abs() > AREA_LIGHT_AXIS_Z_EPS {
        [0.0, 1.0, 0.0]
    } else {
        [0.0, 0.0, 1.0]
    };
    let right = normalize(cross(reference, dir));
    let up = cross(dir, right);
    Basis { right, up }
}

/// Contribuição de uma aresta do polígono para a irradiância; espelho de `area_light_edge`.
fn area_light_edge(a: [f32; 3], b: [f32; 3], n: [f32; 3]) -> f32 {
    let c = cross(a, b);
    let c_len = length(c);
    if !above(c_len, AREA_LIGHT_EPS) {
        return 0.0;
    }
    let a_len = length(a);
    let b_len = length(b);
    if !above(a_len, AREA_LIGHT_EPS) || !above(b_len, AREA_LIGHT_EPS) {
        return 0.0;
    }
    let cosine = (dot(a, b) / (a_len * b_len)).clamp(-1.0, 1.0);
    let angle = cosine.acos();
    0.5 * angle * dot(scale(c, 1.0 / c_len), n)
}

fn area_light_rect_form_factor(p: [f32; 3], n: [f32; 3], light: &GpuAreaLight) -> f32 {
    let center = [light.pos_halfw[0], light.pos_halfw[1], light.pos_halfw[2]];
    let dir = normalize([light.dir_halfh[0], light.dir_halfh[1], light.dir_halfh[2]]);
    if !above(dot(dir, sub(p, center)), AREA_LIGHT_FRONT_EPS_M) {
        return 0.0;
    }
    let basis = area_light_basis(dir);
    let right = scale(basis.right, light.pos_halfw[3]);
    let up = scale(basis.up, light.dir_halfh[3]);
    let v0 = sub(sub(center, right), up);
    let v1 = sub(add(center, right), up);
    let v2 = add(add(center, right), up);
    let v3 = add(sub(center, right), up);
    // Ordem v0→v3→v2→v1: o polígono aparece CCW visto do lado emissivo (p), e os produtos
    // vetoriais das arestas apontam para o lado da normal receptora.
    let form = area_light_edge(sub(v0, p), sub(v3, p), n)
        + area_light_edge(sub(v3, p), sub(v2, p), n)
        + area_light_edge(sub(v2, p), sub(v1, p), n)
        + area_light_edge(sub(v1, p), sub(v0, p), n);
    if !above(form, 0.0) {
        return 0.0;
    }
    form
}

fn area_light_disc_form_factor(p: [f32; 3], n: [f32; 3], light: &GpuAreaLight) -> f32 {
    let center = [light.pos_halfw[0], light.pos_halfw[1], light.pos_halfw[2]];
    let dir = normalize([light.dir_halfh[0], light.dir_halfh[1], light.dir_halfh[2]]);
    if !above(dot(dir, sub(p, center)), AREA_LIGHT_FRONT_EPS_M) {
        return 0.0;
    }
    let radius = light.pos_halfw[3];
    let basis = area_light_basis(dir);
    let step = 2.0 * AREA_LIGHT_PI / AREA_LIGHT_DISC_SEGMENTS as f32;
    let mut previous = add(center, scale(basis.right, radius));
    let mut form = 0.0;
    for i in 1..=AREA_LIGHT_DISC_SEGMENTS {
        let angle = -step * i as f32;
        let current = add(add(center, scale(basis.right, angle.cos() * radius)), scale(basis.up, angle.sin() * radius));
        form += area_light_edge(sub(previous, p), sub(current, p), n);
        previous = current;
    }
    if !above(form, 0.0) {
        return 0.0;
    }
    form
}

/// Fator de forma `E/L_e` (sr) da luz no ponto, com corte de horizonte; `0` = não alcança.
#[must_use]
pub fn area_light_form_factor(p: [f32; 3], n: [f32; 3], light: &GpuAreaLight) -> f32 {
    if !above(light.color_radiance[3], 0.0) {
        return 0.0;
    }
    match light.info[0] {
        AREA_LIGHT_SHAPE_RECT => area_light_rect_form_factor(p, n, light),
        AREA_LIGHT_SHAPE_DISC => area_light_disc_form_factor(p, n, light),
        _ => 0.0,
    }
}

/// Iluminância da luz de área no ponto (lux), já com a cor: `L_e · cor · E/L_e`.
#[must_use]
pub fn area_light_irradiance(p: [f32; 3], n: [f32; 3], light: &GpuAreaLight) -> [f32; 3] {
    let e = light.color_radiance[3] * area_light_form_factor(p, n, light);
    [light.color_radiance[0] * e, light.color_radiance[1] * e, light.color_radiance[2] * e]
}

fn area_light_closest_point(p: [f32; 3], light: &GpuAreaLight) -> [f32; 3] {
    let center = [light.pos_halfw[0], light.pos_halfw[1], light.pos_halfw[2]];
    let dir = normalize([light.dir_halfh[0], light.dir_halfh[1], light.dir_halfh[2]]);
    let rel = sub(p, center);
    if light.info[0] == AREA_LIGHT_SHAPE_DISC {
        let planar = sub(rel, scale(dir, dot(rel, dir)));
        let planar_len = length(planar);
        let radius = light.pos_halfw[3];
        if planar_len > radius {
            return add(center, scale(planar, radius / planar_len));
        }
        return add(center, planar);
    }
    let basis = area_light_basis(dir);
    let x = dot(rel, basis.right).clamp(-light.pos_halfw[3], light.pos_halfw[3]);
    let y = dot(rel, basis.up).clamp(-light.dir_halfh[3], light.dir_halfh[3]);
    add(add(center, scale(basis.right, x)), scale(basis.up, y))
}

fn area_light_brdf(n: [f32; 3], v: [f32; 3], l: [f32; 3], f0: [f32; 3], roughness: f32, min_roughness: f32) -> [f32; 3] {
    let n_dot_l = dot(n, l);
    let n_dot_v = dot(n, v);
    if !above(n_dot_l, 0.0) || !above(n_dot_v, 0.0) {
        return [0.0; 3];
    }
    let summed = add(v, l);
    let summed_len = length(summed);
    if !above(summed_len, AREA_LIGHT_EPS) {
        return [0.0; 3];
    }
    let r = roughness.max(min_roughness);
    let alpha = r * r;
    let alpha2 = alpha * alpha;
    let h = scale(summed, 1.0 / summed_len);
    let n_dot_h = dot(n, h).max(0.0);
    let v_dot_h = dot(v, h).clamp(0.0, 1.0);
    let d_den = n_dot_h * n_dot_h * (alpha2 - 1.0) + 1.0;
    let d = alpha2 / (AREA_LIGHT_PI * d_den * d_den);
    let vis = 0.5 / (n_dot_l * (n_dot_v * n_dot_v * (1.0 - alpha2) + alpha2).sqrt() + n_dot_v * (n_dot_l * n_dot_l * (1.0 - alpha2) + alpha2).sqrt());
    let one_minus = 1.0 - v_dot_h;
    let one_minus2 = one_minus * one_minus;
    let fresnel_weight = one_minus2 * one_minus2 * one_minus;
    [
        d * vis * (f0[0] + (1.0 - f0[0]) * fresnel_weight),
        d * vis * (f0[1] + (1.0 - f0[1]) * fresnel_weight),
        d * vis * (f0[2] + (1.0 - f0[2]) * fresnel_weight),
    ]
}

/// Amostra completa de uma luz de área num ponto; espelho de `area_light_sample` do WGSL.
#[must_use]
pub fn area_light_sample(p: [f32; 3], n: [f32; 3], v: [f32; 3], albedo: [f32; 3], f0: [f32; 3], roughness: f32, light: &GpuAreaLight) -> AreaLightSample {
    let radiance = light.color_radiance[3];
    if !above(radiance, 0.0) {
        return AreaLightSample::ZERO;
    }
    let form = area_light_form_factor(p, n, light);
    if !above(form, 0.0) {
        return AreaLightSample::ZERO;
    }
    let toward = sub(area_light_closest_point(p, light), p);
    let toward_len = length(toward);
    if !above(toward_len, AREA_LIGHT_EPS) {
        return AreaLightSample::ZERO;
    }
    let l = scale(toward, 1.0 / toward_len);
    let v_len = length(v);
    if !above(v_len, AREA_LIGHT_EPS) {
        return AreaLightSample::ZERO;
    }
    let color = [light.color_radiance[0], light.color_radiance[1], light.color_radiance[2]];
    let e = radiance * form;
    let diffuse = [
        (albedo[0] * (color[0] * (e * AREA_LIGHT_INV_PI))).min(AREA_LIGHT_MAX_RADIANCE),
        (albedo[1] * (color[1] * (e * AREA_LIGHT_INV_PI))).min(AREA_LIGHT_MAX_RADIANCE),
        (albedo[2] * (color[2] * (e * AREA_LIGHT_INV_PI))).min(AREA_LIGHT_MAX_RADIANCE),
    ];
    let min_roughness = if light.info[0] == AREA_LIGHT_SHAPE_DISC {
        AREA_LIGHT_MIN_ROUGHNESS_DISC
    } else {
        AREA_LIGHT_MIN_ROUGHNESS
    };
    let brdf = area_light_brdf(n, scale(v, 1.0 / v_len), l, f0, roughness, min_roughness);
    let specular = [
        (color[0] * (e * brdf[0])).min(AREA_LIGHT_MAX_RADIANCE),
        (color[1] * (e * brdf[1])).min(AREA_LIGHT_MAX_RADIANCE),
        (color[2] * (e * brdf[2])).min(AREA_LIGHT_MAX_RADIANCE),
    ];
    AreaLightSample {
        l,
        diffuse,
        specular,
        irradiance: form,
        visible: true,
    }
}

#[cfg(test)]
mod tests {
    use std::hash::{Hash, Hasher};

    use super::*;
    use crate::area_lights::resolve_area_lights;
    use render_core::scene::{LightKind, SceneLight};
    use render_core::Vec3;

    // Valores literais calculados à mão/independentes (integração numérica em Python, fora deste
    // código) para o retângulo 2×2 m a 2 m e o disco de raio 1 m a 2 m, no eixo, normal +z.
    const RETANGULO_2M_FF: f32 = 0.752_274_7; // ≈ E/L_e em sr
    const RETANGULO_2M_DIFUSO: f32 = 0.239_456_47; // FF / π
    const RETANGULO_2M_ESPELHO: f32 = 0.059_864_12; // FF / (4π) com f0 = 1 e rugosidade 1
    const DISCO_32_LADOS_FF: f32 = 0.625_089_96; // 32-gono inscrito; exato π/5 = 0,62831853
    const RETANGULO_PEQUENO_FF: f32 = 0.230_836_8; // meia-largura 0,5 m a 2 m
    const RETANGULO_GRANDE_FF: f32 = 1.740_839_5; // meia-largura 2 m a 2 m

    // O valor é a integral numérica independente, não a constante π; o `allow` é só do lint.
    #[allow(clippy::approx_constant)]
    const RETANGULO_ENORME_FF: f32 = 3.141_59; // meia-largura 1.000 m a 1 m; limite π

    fn retangulo(half_w: f32, half_h: f32, radiance: f32) -> GpuAreaLight {
        GpuAreaLight::rect([0.0, 0.0, 2.0], [0.0, 0.0, -1.0], half_w, half_h, [1.0, 1.0, 1.0], radiance).unwrap()
    }

    fn cena_area(id: &str, width: f32, height: f32) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Area,
            position: Vec3::new(0.0, 0.0, 2.0),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffffff".to_owned(),
            intensity: 1.0,
            unit: "cd/m2".to_owned(),
            width: Some(width),
            height: Some(height),
            ..SceneLight::default()
        }
    }

    #[test]
    fn desligada_devolve_saida_identica_a_entrada() {
        let light = retangulo(1.0, 1.0, 0.0);
        let sample = area_light_sample([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, 1.0], [1.0; 3], [0.04; 3], 0.5, &light);
        assert_eq!(sample, AreaLightSample::ZERO);
        let hdr = [0.1, 0.2, 0.3];
        assert_eq!(sample.add_to(hdr), hdr, "somar luz desligada não muda um bit da entrada");
        assert_eq!(sample.diffuse, [0.0; 3]);
        assert_eq!(sample.specular, [0.0; 3]);
    }

    #[test]
    fn retangulo_2x2_a_2m_tem_os_valores_literais() {
        let light = retangulo(1.0, 1.0, 1.0);
        let form = area_light_form_factor([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &light);
        assert!((form - RETANGULO_2M_FF).abs() < 1e-5, "FF = {form}");

        let e = area_light_irradiance([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &light);
        assert!((e[0] - RETANGULO_2M_FF).abs() < 1e-5, "E = {e:?}");
        assert_eq!(e, [e[0], e[0], e[0]], "branco linear: canais iguais");

        let sample = area_light_sample([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, 1.0], [1.0; 3], [1.0; 3], 1.0, &light);
        assert!((sample.diffuse[0] - RETANGULO_2M_DIFUSO).abs() < 1e-5, "difuso = {:?}", sample.diffuse);
        assert!((sample.specular[0] - RETANGULO_2M_ESPELHO).abs() < 1e-5, "especular = {:?}", sample.specular);
    }

    #[test]
    fn disco_de_raio_1_a_2m_aproxima_pi_sobre_5() {
        let light = GpuAreaLight::disc([0.0, 0.0, 2.0], [0.0, 0.0, -1.0], 1.0, [1.0; 3], 1.0).unwrap();
        let form = area_light_form_factor([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &light);
        assert!((form - DISCO_32_LADOS_FF).abs() < 1e-5, "32-gono = {form}");
        let exato = AREA_LIGHT_PI / 5.0; // π·r²/(r²+h²)
        assert!((form - exato).abs() < 0.01, "disco exato = {exato}, 32-gono = {form}");
    }

    #[test]
    fn forma_cresce_com_o_tamanho_e_cai_com_a_distancia() {
        let pequeno = area_light_form_factor([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &retangulo(0.5, 0.5, 1.0));
        let medio = area_light_form_factor([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &retangulo(1.0, 1.0, 1.0));
        let grande = area_light_form_factor([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &retangulo(2.0, 2.0, 1.0));
        assert!((pequeno - RETANGULO_PEQUENO_FF).abs() < 1e-5);
        assert!((medio - RETANGULO_2M_FF).abs() < 1e-5);
        assert!((grande - RETANGULO_GRANDE_FF).abs() < 1e-5);
        assert!(pequeno < medio && medio < grande, "monotonia no tamanho");

        // Mesma meia-largura 1 m em z = 1, 2 e 4 m (os valores de 1 m e 4 m são simétricos).
        let d1 = area_light_form_factor(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            &GpuAreaLight::rect([0.0, 0.0, 1.0], [0.0, 0.0, -1.0], 1.0, 1.0, [1.0; 3], 1.0).unwrap(),
        );
        let d2 = area_light_form_factor([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &retangulo(1.0, 1.0, 1.0));
        let d4 = area_light_form_factor(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            &GpuAreaLight::rect([0.0, 0.0, 4.0], [0.0, 0.0, -1.0], 1.0, 1.0, [1.0; 3], 1.0).unwrap(),
        );
        assert!((d1 - RETANGULO_GRANDE_FF).abs() < 1e-5);
        assert!((d2 - RETANGULO_2M_FF).abs() < 1e-5);
        assert!((d4 - RETANGULO_PEQUENO_FF).abs() < 1e-5);
        assert!(d1 > d2 && d2 > d4, "monotonia na distância");
    }

    #[test]
    fn limite_de_energia_fica_abaixo_de_pi_e_do_albedo() {
        let enorme = area_light_form_factor(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            &GpuAreaLight::rect([0.0, 0.0, 1.0], [0.0, 0.0, -1.0], 1000.0, 1000.0, [1.0; 3], 1.0).unwrap(),
        );
        assert!((enorme - RETANGULO_ENORME_FF).abs() < 1e-4, "FF = {enorme}");
        assert!(enorme <= AREA_LIGHT_PI, "projeção não passa do hemisfério");

        let sample = area_light_sample(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            [0.0, 0.0, 1.0],
            [1.0; 3],
            [0.0; 3],
            1.0,
            &GpuAreaLight::rect([0.0, 0.0, 1.0], [0.0, 0.0, -1.0], 1000.0, 1000.0, [1.0; 3], 1.0).unwrap(),
        );
        assert!(
            sample.diffuse[0] <= 1.0,
            "albedo 1 não devolve mais que a radiância emitida: {}",
            sample.diffuse[0]
        );
        assert!(sample.diffuse[0] > 0.999, "convergiu para o limite: {}", sample.diffuse[0]);
    }

    #[test]
    fn deterministico_em_tres_execucoes() {
        let light = retangulo(1.0, 1.0, 1.0);
        let hash = || {
            let sample = area_light_sample([0.3, -0.2, 0.0], [0.0, 0.0, 1.0], [0.2, 0.1, 0.97], [0.8, 0.7, 0.6], [0.04; 3], 0.35, &light);
            let mut hasher = std::collections::hash_map::DefaultHasher::new();
            for value in sample
                .l
                .iter()
                .chain(sample.diffuse.iter())
                .chain(sample.specular.iter())
                .chain(std::iter::once(&sample.irradiance))
            {
                value.to_bits().hash(&mut hasher);
            }
            sample.visible.hash(&mut hasher);
            hasher.finish()
        };
        let first = hash();
        assert_eq!(hash(), first);
        assert_eq!(hash(), first);
        // Sem aleatoriedade: o empacotamento também repete os bytes.
        let pack = resolve_area_lights(&[cena_area("a", 2.0, 1.0)], 4);
        let bytes = bytemuck::cast_slice::<GpuAreaLight, u8>(&pack.lights).to_vec();
        for _ in 0..2 {
            let again = resolve_area_lights(&[cena_area("a", 2.0, 1.0)], 4);
            assert_eq!(bytemuck::cast_slice::<GpuAreaLight, u8>(&again.lights), bytes.as_slice());
        }
    }

    #[test]
    fn especular_zero_com_fresnel_zero_e_limite_de_rugosidade() {
        let light = retangulo(1.0, 1.0, 1.0);
        let zero = area_light_sample([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, 1.0], [1.0; 3], [0.0; 3], 0.5, &light);
        assert_eq!(zero.specular, [0.0; 3], "f0 = 0 ⇒ Fresnel 0 ⇒ especular 0");

        let smooth = area_light_sample([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, 1.0], [1.0; 3], [1.0; 3], 0.0, &light);
        assert!(smooth.visible);
        assert!(smooth.specular.iter().all(|value| value.is_finite()), "rugosidade 0 é clampada, sem NaN");
        assert!(smooth.specular[0] > 0.0);
    }

    #[test]
    fn borda_numerica_horizonte_centro_nan_e_teto_do_hdr() {
        let light = retangulo(1.0, 1.0, 1.0);
        // Ponto no plano da luz (z = 2): corte de horizonte ⇒ zero.
        assert_eq!(area_light_form_factor([0.0, 0.0, 2.0], [0.0, 0.0, 1.0], &light), 0.0);
        // Atrás da face emissiva (z = 3, eixo aponta para −z) ⇒ zero.
        assert_eq!(area_light_form_factor([0.0, 0.0, 3.0], [0.0, 0.0, 1.0], &light), 0.0);
        // NaN em posição e normal não vaza: a guarda `!(x > 0)` devolve zero.
        assert_eq!(area_light_form_factor([f32::NAN, 0.0, 0.0], [0.0, 0.0, 1.0], &light), 0.0);
        assert_eq!(area_light_form_factor([0.0, 0.0, 0.0], [f32::NAN, 0.0, 1.0], &light), 0.0);

        // Radiância máxima do contrato (1e9 cd/m²) não estoura o alvo Rgba16Float.
        let intensa = area_light_sample(
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            [0.0, 0.0, 1.0],
            [1.0; 3],
            [1.0; 3],
            0.5,
            &retangulo(1.0, 1.0, 1.0e9),
        );
        assert!(intensa.diffuse.iter().all(|value| *value <= AREA_LIGHT_MAX_RADIANCE && value.is_finite()));
        assert!(intensa.specular.iter().all(|value| *value <= AREA_LIGHT_MAX_RADIANCE && value.is_finite()));
    }
}
