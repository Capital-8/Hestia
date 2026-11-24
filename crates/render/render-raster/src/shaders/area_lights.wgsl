// Luzes de área retangulares e em disco (W15, `area_lights.rs` e `docs/render/W15-area_lights.md`).
//
// O módulo não declara bindings: quem liga no frame graph declara, no grupo que escolher, o uniform
// de contagem e o array de luzes:
//
//   @group(N) @binding(0) var<uniform> area_lights_count: AreaLightsCount;
//   @group(N) @binding(1) var<storage, read> area_lights: array<GpuAreaLight>;
//
// `area_light_sample` devolve difuso e especular **sem** sombra: o chamador soma no HDR do passe
// direto e aplica a visibilidade quando a ligação existir. Unidades: radiância em cd/m², cor
// linear, `irradiance` é E/L_e em sr (o fator adimensional que multiplica a radiância).
//
// Sem tabelas LTC (a spec não traz os valores de Heitz et al.): retângulo pela integral exata de
// polígono (Lambert) e disco pelo mesmo polígono com 32 lados, ambos com corte de horizonte. O
// especular usa o ponto mais próximo da área como direção representativa (SPEC §2.2).

struct GpuAreaLight {
    // xyz = posição (m, mundo), w = meia-largura (retângulo) ou raio (disco).
    pos_halfw: vec4<f32>,
    // xyz = eixo unitário de emissão, w = meia-altura (retângulo; 0 no disco).
    dir_halfh: vec4<f32>,
    // rgb = cor linear, a = radiância emitida (cd/m², uma face).
    color_radiance: vec4<f32>,
    // x = forma (0 retângulo, 1 disco), y = flags (bit 0 castShadow), zw = reservado.
    info: vec4<u32>,
};

struct AreaLightsCount {
    // x = luzes válidas no buffer, y = capacidade, zw = 0.
    count: vec4<u32>,
};

struct AreaBasis {
    right: vec3<f32>,
    up: vec3<f32>,
};

struct AreaLightSample {
    // Direção unitária da superfície para o ponto representativo da área.
    l: vec3<f32>,
    // Radiância difusa de saída (cd/m²): albedo/π · L_e · cor · E/L_e.
    diffuse: vec3<f32>,
    // Radiância especular de saída (cd/m²): f_GGX · L_e · cor · E/L_e.
    specular: vec3<f32>,
    // E/L_e em sr (fator de forma); 0 quando a luz não alcança o ponto.
    irradiance: f32,
    // Falso = desligada, atrás do horizonte ou fora da área.
    visible: bool,
};

// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — forma retângulo (`AREA_LIGHT_TYPE_RECT`).
const AREA_LIGHT_SHAPE_RECT: u32 = 0u;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — forma disco (`AREA_LIGHT_TYPE_DISC`).
const AREA_LIGHT_SHAPE_DISC: u32 = 1u;
// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do alvo `Rgba16Float`; espelho de `area_lights.rs`.
const AREA_LIGHT_MAX_RADIANCE: f32 = 65504.0;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.3 — `MIN_AREA_LIGHT_ROUGHNESS` para retângulo.
const AREA_LIGHT_MIN_ROUGHNESS: f32 = 0.0014;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.3 — `MIN_AREA_LIGHT_ROUGHNESS_SPHERE_DISC` para disco.
const AREA_LIGHT_MIN_ROUGHNESS_DISC: f32 = 0.0032;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — disco analítico tessellado em 32 lados (escolha nossa).
const AREA_LIGHT_DISC_SEGMENTS: u32 = 32u;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.3 — corte de horizonte (`z > 0`); margem em metros.
const AREA_LIGHT_FRONT_EPS_M: f32 = 1.0e-5;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — aresta degenerada não contribui.
const AREA_LIGHT_EPS: f32 = 1.0e-6;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.2 — base ortonormal determinística; limiar do eixo.
const AREA_LIGHT_AXIS_Z_EPS: f32 = 0.999;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — π da integral de ângulo sólido e do Lambert.
const AREA_LIGHT_PI: f32 = 3.141592653589793;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — 1/π aplicado uma única vez no difuso.
const AREA_LIGHT_INV_PI: f32 = 0.31830987;

// Base (right, up) determinística com `right × up = dir`; troca o eixo de referência perto de ±z.
fn area_light_basis(dir: vec3<f32>) -> AreaBasis {
    var reference = vec3<f32>(0.0, 0.0, 1.0);
    if (abs(dir.z) > AREA_LIGHT_AXIS_Z_EPS) {
        reference = vec3<f32>(0.0, 1.0, 0.0);
    }
    let right = normalize(cross(reference, dir));
    let up = cross(dir, right);
    return AreaBasis(right, up);
}

// Contribuição de uma aresta do polígono para a irradiância (Lambert/ângulo sólido).
fn area_light_edge(a: vec3<f32>, b: vec3<f32>, n: vec3<f32>) -> f32 {
    let c = cross(a, b);
    let c_len = length(c);
    if (!(c_len > AREA_LIGHT_EPS)) {
        return 0.0;
    }
    let a_len = length(a);
    let b_len = length(b);
    if (!(a_len > AREA_LIGHT_EPS) || !(b_len > AREA_LIGHT_EPS)) {
        return 0.0;
    }
    let cosine = clamp(dot(a, b) / (a_len * b_len), -1.0, 1.0);
    let angle = acos(cosine);
    return 0.5 * angle * dot(c / c_len, n);
}

// Fator de forma de um retângulo: integral exata de irradiância de polígono (Lambert).
fn area_light_rect_form_factor(p: vec3<f32>, n: vec3<f32>, light: GpuAreaLight) -> f32 {
    let center = light.pos_halfw.xyz;
    let dir = normalize(light.dir_halfh.xyz);
    if (!(dot(dir, p - center) > AREA_LIGHT_FRONT_EPS_M)) {
        return 0.0;
    }
    let basis = area_light_basis(dir);
    let right = basis.right * light.pos_halfw.w;
    let up = basis.up * light.dir_halfh.w;
    let v0 = center - right - up;
    let v1 = center + right - up;
    let v2 = center + right + up;
    let v3 = center - right + up;
    // Ordem v0→v3→v2→v1: o polígono aparece CCW visto do lado emissivo (p), e os produtos
    // vetoriais das arestas apontam para o lado da normal receptora.
    var form = 0.0;
    form = form + area_light_edge(v0 - p, v3 - p, n);
    form = form + area_light_edge(v3 - p, v2 - p, n);
    form = form + area_light_edge(v2 - p, v1 - p, n);
    form = form + area_light_edge(v1 - p, v0 - p, n);
    if (!(form > 0.0)) {
        return 0.0;
    }
    return form;
}

// Fator de forma de um disco: o mesmo polígono de Lambert com 32 lados inscritos.
fn area_light_disc_form_factor(p: vec3<f32>, n: vec3<f32>, light: GpuAreaLight) -> f32 {
    let center = light.pos_halfw.xyz;
    let dir = normalize(light.dir_halfh.xyz);
    if (!(dot(dir, p - center) > AREA_LIGHT_FRONT_EPS_M)) {
        return 0.0;
    }
    let radius = light.pos_halfw.w;
    let basis = area_light_basis(dir);
    let step = 2.0 * AREA_LIGHT_PI / f32(AREA_LIGHT_DISC_SEGMENTS);
    var previous = center + basis.right * radius;
    var form = 0.0;
    for (var i = 1u; i <= AREA_LIGHT_DISC_SEGMENTS; i = i + 1u) {
        let angle = -step * f32(i);
        let current = center + basis.right * (cos(angle) * radius) + basis.up * (sin(angle) * radius);
        form = form + area_light_edge(previous - p, current - p, n);
        previous = current;
    }
    if (!(form > 0.0)) {
        return 0.0;
    }
    return form;
}

// Fator de forma E/L_e (sr) da luz no ponto, com corte de horizonte; 0 = não alcança.
fn area_light_form_factor(p: vec3<f32>, n: vec3<f32>, light: GpuAreaLight) -> f32 {
    if (!(light.color_radiance.w > 0.0)) {
        return 0.0;
    }
    if (light.info.x == AREA_LIGHT_SHAPE_RECT) {
        return area_light_rect_form_factor(p, n, light);
    }
    if (light.info.x == AREA_LIGHT_SHAPE_DISC) {
        return area_light_disc_form_factor(p, n, light);
    }
    return 0.0;
}

// Ponto mais próximo da área (usado só para escolher a direção representativa do especular).
fn area_light_closest_point(p: vec3<f32>, light: GpuAreaLight) -> vec3<f32> {
    let center = light.pos_halfw.xyz;
    let dir = normalize(light.dir_halfh.xyz);
    let rel = p - center;
    if (light.info.x == AREA_LIGHT_SHAPE_DISC) {
        let planar = rel - dir * dot(rel, dir);
        let planar_len = length(planar);
        let radius = light.pos_halfw.w;
        if (planar_len > radius) {
            return center + planar * (radius / planar_len);
        }
        return center + planar;
    }
    let basis = area_light_basis(dir);
    let x = clamp(dot(rel, basis.right), -light.pos_halfw.w, light.pos_halfw.w);
    let y = clamp(dot(rel, basis.up), -light.dir_halfh.w, light.dir_halfh.w);
    return center + basis.right * x + basis.up * y;
}

// BRDF especular GGX (D·V·F com Smith correlacionado), avaliação pontual na direção representativa.
fn area_light_brdf(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, f0: vec3<f32>, roughness: f32, min_roughness: f32) -> vec3<f32> {
    let n_dot_l = dot(n, l);
    let n_dot_v = dot(n, v);
    if (!(n_dot_l > 0.0) || !(n_dot_v > 0.0)) {
        return vec3<f32>(0.0);
    }
    let summed = v + l;
    let summed_len = length(summed);
    if (!(summed_len > AREA_LIGHT_EPS)) {
        return vec3<f32>(0.0);
    }
    let r = max(roughness, min_roughness);
    let alpha = r * r;
    let alpha2 = alpha * alpha;
    let h = summed / summed_len;
    let n_dot_h = max(dot(n, h), 0.0);
    let v_dot_h = clamp(dot(v, h), 0.0, 1.0);
    let d_den = n_dot_h * n_dot_h * (alpha2 - 1.0) + 1.0;
    let d = alpha2 / (AREA_LIGHT_PI * d_den * d_den);
    let vis = 0.5 / (n_dot_l * sqrt(n_dot_v * n_dot_v * (1.0 - alpha2) + alpha2) + n_dot_v * sqrt(n_dot_l * n_dot_l * (1.0 - alpha2) + alpha2));
    let one_minus = 1.0 - v_dot_h;
    let one_minus2 = one_minus * one_minus;
    let fresnel = f0 + (vec3<f32>(1.0) - f0) * (one_minus2 * one_minus2 * one_minus);
    return d * vis * fresnel;
}

// Amostra completa de uma luz de área num ponto: difuso, especular, direção e fator de forma.
fn area_light_sample(
    p: vec3<f32>,
    n: vec3<f32>,
    v: vec3<f32>,
    albedo: vec3<f32>,
    f0: vec3<f32>,
    roughness: f32,
    light: GpuAreaLight,
) -> AreaLightSample {
    var out = AreaLightSample(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(0.0), vec3<f32>(0.0), 0.0, false);
    let radiance = light.color_radiance.w;
    if (!(radiance > 0.0)) {
        return out;
    }
    let form = area_light_form_factor(p, n, light);
    if (!(form > 0.0)) {
        return out;
    }
    let toward = area_light_closest_point(p, light) - p;
    let toward_len = length(toward);
    if (!(toward_len > AREA_LIGHT_EPS)) {
        return out;
    }
    let l = toward / toward_len;
    let v_len = length(v);
    if (!(v_len > AREA_LIGHT_EPS)) {
        return out;
    }
    let color = light.color_radiance.rgb;
    let e = radiance * form;
    let diffuse = min(albedo * (color * (e * AREA_LIGHT_INV_PI)), vec3<f32>(AREA_LIGHT_MAX_RADIANCE));
    let min_roughness = select(AREA_LIGHT_MIN_ROUGHNESS, AREA_LIGHT_MIN_ROUGHNESS_DISC, light.info.x == AREA_LIGHT_SHAPE_DISC);
    let brdf = area_light_brdf(n, v / v_len, l, f0, roughness, min_roughness);
    let specular = min(color * (e * brdf), vec3<f32>(AREA_LIGHT_MAX_RADIANCE));
    out.l = l;
    out.diffuse = diffuse;
    out.specular = specular;
    out.irradiance = form;
    out.visible = true;
    return out;
}
