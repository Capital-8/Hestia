// Luzes artificiais pontuais e spot (E9/F6.1, `lights.rs` e `docs/render/E9-LUZES.md`).
//
// O módulo não declara bindings: quem liga no frame graph declara, no grupo que escolher, o uniform
// de contagem e o array de luzes:
//
//   @group(N) @binding(0) var<uniform> lights_count: LightsCount;
//   @group(N) @binding(1) var<storage, read> lights: array<GpuLight>;
//
// `light_incident` devolve a incidência **sem** BRDF, sem o cosseno da normal e sem sombra: o
// chamador aplica o mesmo GGX/Lambert do sol (`screen.wgsl`) e, quando houver, a visibilidade.
// Unidades: intensidade em cd, incidência devolvida em lux por canal (cd/m² em superfície normal).

struct GpuLight {
    // xyz = posição (m, mundo), w = alcance (m); 0 = derivar de `derived_range`.
    pos_range: vec4<f32>,
    // xyz = eixo unitário do spot (pontual: (0,0,-1)), w = cos(metade do cone externo).
    dir_cone: vec4<f32>,
    // rgb = cor linear, a = intensidade luminosa (cd) de pontual/spot.
    color_int: vec4<f32>,
    // x = flags (bit 0 spot, bit 1 castShadow), y = índice da máscara de sombra (0xFFFF_FFFF = nenhuma),
    // z = bits de cos(metade do cone interno), w = reservado (0).
    info: vec4<u32>,
};

struct LightsCount {
    // x = luzes válidas no buffer, y = capacidade do buffer, zw = 0.
    count: vec4<u32>,
};

struct LightSample {
    // Direção unitária da superfície para a luz.
    l: vec3<f32>,
    // Incidência por canal (lux, antes do cosseno da normal): I/d² · janela · cone · cor.
    radiance: vec3<f32>,
    // Falso = fora do alcance/cone, inválida ou sem intensidade; o chamador soma zero.
    visible: bool,
};

const LIGHT_FLAG_SPOT: u32 = 1u;
const LIGHT_FLAG_CAST_SHADOW: u32 = 2u;
// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do alvo `Rgba16Float`; espelho de `params.rs`.
const LIGHT_MAX_INCIDENT_LUX: f32 = 65504.0;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §1.4 — piso de iluminância do alcance derivado; espelho de `params.rs`.
const LIGHT_DERIVED_RANGE_MIN_LUX: f32 = 1.0;
// spec: CONTRATO-CENA §3.6 — alcance máximo do contrato (m); espelho de `render-core`.
const LIGHT_RANGE_MAX_M: f32 = 1000.0;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.10 — `inner == outer` dá borda dura; espelho de `params.rs`.
const LIGHT_CONE_HARD_EDGE_EPS: f32 = 1.0e-6;

// Alcance derivado quando o campo está zerado: raio em que a luz cai ao piso de iluminância.
fn derived_range(intensity: f32) -> f32 {
    if (!(intensity > 0.0)) {
        return 0.0;
    }
    return min(sqrt(intensity / LIGHT_DERIVED_RANGE_MIN_LUX), LIGHT_RANGE_MAX_M);
}

// Janela (1 − (d/R)⁴)² (SPEC-ILUMINACAO §8.3): 1 no centro, 0 em d = R, derivada 0 na borda.
fn range_window(dist: f32, range_m: f32) -> f32 {
    if (!(range_m > 0.0) || !(dist < range_m)) {
        return 0.0;
    }
    let t = dist / range_m;
    let t4 = t * t * t * t;
    let w = 1.0 - t4;
    return w * w;
}

// smoothstep entre os cossenos dos cones; span 0 = borda dura (SPEC-ILUMINACAO §8.10).
fn spot_factor(cos_angle: f32, cos_inner: f32, cos_outer: f32) -> f32 {
    if (!(cos_angle > cos_outer)) {
        return 0.0;
    }
    let span = cos_inner - cos_outer;
    if (!(span > LIGHT_CONE_HARD_EDGE_EPS)) {
        return 1.0;
    }
    let t = clamp((cos_angle - cos_outer) / span, 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

// Incidência de uma pontual/spot num ponto de mundo. Sem BRDF, sem N·L e sem sombra.
fn light_incident(world_pos: vec3<f32>, light: GpuLight) -> LightSample {
    var sample = LightSample(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(0.0), false);
    let to_light = light.pos_range.xyz - world_pos;
    let dist2 = dot(to_light, to_light);
    if (!(dist2 > 0.0)) {
        return sample;
    }
    let dist = sqrt(dist2);
    let intensity = light.color_int.w;
    if (!(intensity > 0.0)) {
        return sample;
    }
    let range_m = select(derived_range(intensity), light.pos_range.w, light.pos_range.w > 0.0);
    let window = range_window(dist, range_m);
    if (!(window > 0.0)) {
        return sample;
    }
    let l = to_light / dist;
    var cone = 1.0;
    if ((light.info.x & LIGHT_FLAG_SPOT) != 0u && light.info.w == 0u) {
        let cos_angle = dot(light.dir_cone.xyz, -l);
        cone = spot_factor(cos_angle, bitcast<f32>(light.info.z), light.dir_cone.w);
        if (!(cone > 0.0)) {
            return sample;
        }
    }
    let incident = min(intensity * window * cone / dist2, LIGHT_MAX_INCIDENT_LUX);
    sample.l = l;
    sample.radiance = light.color_int.rgb * incident;
    sample.visible = true;
    return sample;
}
