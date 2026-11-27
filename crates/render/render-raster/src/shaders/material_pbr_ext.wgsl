// PBR estendido W55: sheen (Charlie + Neubelt), GGX anisotrópico e parallax occlusion mapping.
//
// Espelho WGSL de `material_pbr_ext_cpu.rs`: mesmas fórmulas, mesma ordem de operações e mesmas
// constantes. Este módulo não lê o GBuffer nem o frame graph: o entry point
// `fs_material_pbr_ext` recebe tudo por uniform e devolve a soma de referência. Quem liga o passe
// (sheen/aniso no `fs_direct` e POM na escrita do GBuffer) é o coordenador.

// spec: W55 §1 — π da normalização (mesmo valor do `brdf.rs`/`material_pbr_ext_cpu.rs`).
const PI: f32 = 3.141592653589793;
// spec: W55 §1 — piso de sin²θ no D_Charlie (Filament/glTF, 2⁻⁷).
const SHEEN_SIN2_FLOOR: f32 = 0.0078125;
// spec: W55 §1 — piso de α no eixo menor da anisotropia.
const ANISOTROPY_ALPHA_FLOOR: f32 = 0.0001;
// spec: W55 §1 — força de anisotropia saturada em [0, 1].
const ANISOTROPY_STRENGTH_MAX: f32 = 1.0;
// spec: SPEC-MATERIAIS-PBR §2.1 — piso de roughness do raster (α = r²).
const ROUGHNESS_FLOOR: f32 = 0.0002;
// spec: SPEC-MATERIAIS-PBR §5.6 — N·V mínimo na projeção do raio do POM.
const POM_MIN_NDOTV: f32 = 0.05;
// spec: SPEC-MATERIAIS-PBR §5.6 — passos base do POM (variante barata).
const POM_BASE_LAYERS: f32 = 8.0;
// spec: SPEC-MATERIAIS-PBR §5.6 — teto de passos do POM no raster.
const POM_MAX_LAYERS: f32 = 32.0;
// spec: W55 §1 — passos extras por unidade de UV percorrida (passos adaptativos).
const POM_LAYERS_PER_UV: f32 = 512.0;

struct Uniforms {
    // rgb: cor linear do sheen; a: peso.
    sheen: vec4<f32>,
    // x: rugosidade do sheen; y: força da anisotropia; z: rotação (graus); w: altura do POM (m).
    params: vec4<f32>,
    // xyz: direção da visão; w: rugosidade do base (glTF direto, α = r²).
    geom: vec4<f32>,
    // xyz: direção da luz; w: escala da radiância.
    light: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var height_tex: texture_2d<f32>;
@group(0) @binding(2) var height_sampler: sampler;

fn alpha_from_roughness(roughness: f32) -> f32 {
    let r = max(roughness, ROUGHNESS_FLOOR);
    return r * r;
}

// D_Charlie: retroespalhamento do tecido, com o piso de sin²θ do Filament/glTF.
fn d_charlie(n_dot_h: f32, alpha: f32) -> f32 {
    let a = max(alpha, ANISOTROPY_ALPHA_FLOOR);
    let inv = 1.0 / a;
    let cos2h = n_dot_h * n_dot_h;
    let sin2h = max(1.0 - cos2h, SHEEN_SIN2_FLOOR);
    return (2.0 + inv) * pow(sin2h, inv * 0.5) / (2.0 * PI);
}

fn v_neubelt(n_dot_l: f32, n_dot_v: f32) -> f32 {
    let denominator = 4.0 * (n_dot_l + n_dot_v - n_dot_l * n_dot_v);
    if (denominator <= 0.0) {
        return 0.0;
    }
    return clamp(1.0 / denominator, 0.0, 1.0);
}

fn sheen_lobe(color: vec3<f32>, weight: f32, n_dot_l: f32, n_dot_v: f32, n_dot_h: f32, roughness: f32) -> vec3<f32> {
    let d = d_charlie(n_dot_h, alpha_from_roughness(roughness));
    let v = v_neubelt(max(n_dot_l, 0.0), max(n_dot_v, 0.0));
    return color * (max(weight, 0.0) * d * v * max(n_dot_l, 0.0));
}

fn aniso_alpha(alpha: f32, strength: f32) -> array<f32, 2> {
    let s = clamp(strength, 0.0, ANISOTROPY_STRENGTH_MAX);
    let at = max(alpha * (1.0 + s), ANISOTROPY_ALPHA_FLOOR);
    let ab = max(alpha * (1.0 - s), ANISOTROPY_ALPHA_FLOOR);
    return array<f32, 2>(at, ab);
}

fn d_ggx_anisotropic(at: f32, ab: f32, to_h: f32, bo_h: f32, n_dot_h: f32) -> f32 {
    let a2 = at * ab;
    let d = vec3<f32>(ab * to_h, at * bo_h, a2 * n_dot_h);
    let d2 = dot(d, d);
    if (d2 <= 0.0) {
        return 0.0;
    }
    let b2 = a2 / d2;
    return a2 * b2 * b2 / PI;
}

fn v_smith_ggx_anisotropic(at: f32, ab: f32, to_v: f32, bo_v: f32, to_l: f32, bo_l: f32, n_dot_v: f32, n_dot_l: f32) -> f32 {
    let lambda_v = n_dot_l * length(vec3<f32>(at * to_v, ab * bo_v, n_dot_v));
    let lambda_l = n_dot_v * length(vec3<f32>(at * to_l, ab * bo_l, n_dot_l));
    let denominator = lambda_v + lambda_l;
    if (denominator <= 0.0) {
        return 0.0;
    }
    return 0.5 / denominator;
}

fn tangent_frame(normal: vec3<f32>) -> array<vec3<f32>, 2> {
    let n = normalize(normal);
    let reference = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.z) >= 0.999);
    let tangent = normalize(cross(reference, n));
    let bitangent = cross(n, tangent);
    return array<vec3<f32>, 2>(tangent, bitangent);
}

fn aniso_axes(normal: vec3<f32>, rotation_deg: f32) -> array<vec3<f32>, 2> {
    let frame = tangent_frame(normal);
    let angle = radians(rotation_deg);
    let s = sin(angle);
    let c = cos(angle);
    let t = frame[0] * c + frame[1] * s;
    let b = -frame[0] * s + frame[1] * c;
    return array<vec3<f32>, 2>(t, b);
}

fn pom_delta_uv(view_tangent: vec3<f32>, height_scale: f32) -> vec2<f32> {
    let z = max(view_tangent.z, POM_MIN_NDOTV);
    return view_tangent.xy / z * height_scale;
}

fn pom_adaptive_layers(delta_uv: vec2<f32>) -> u32 {
    let extra = ceil(length(delta_uv) * POM_LAYERS_PER_UV);
    return u32(clamp(POM_BASE_LAYERS + extra, POM_BASE_LAYERS, POM_MAX_LAYERS));
}

fn pom_uv(uv: vec2<f32>, view_tangent: vec3<f32>, height_scale: f32) -> vec2<f32> {
    let delta = pom_delta_uv(view_tangent, height_scale);
    let layers = pom_adaptive_layers(delta);
    let step = 1.0 / f32(layers);
    var ray_height = 1.0;
    var coord = uv;
    for (var i = 0u; i < u32(POM_MAX_LAYERS); i = i + 1u) {
        if (i >= layers) {
            break;
        }
        ray_height = ray_height - step;
        coord = coord - delta;
        let height = textureSampleLevel(height_tex, height_sampler, coord, 0.0).r;
        if (height >= ray_height) {
            break;
        }
    }
    return coord;
}

@vertex
fn vs_material_pbr_ext(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let x = f32((index << 1u) & 2u);
    let y = f32(index & 2u);
    return vec4<f32>(vec2<f32>(x, y) * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fs_material_pbr_ext() -> @location(0) vec4<f32> {
    let normal = vec3<f32>(0.0, 0.0, 1.0);
    let view = normalize(uniforms.geom.xyz);
    let light = normalize(uniforms.light.xyz);
    let half_vec = normalize(view + light);
    let n_dot_l = max(dot(normal, light), 0.0);
    let n_dot_v = max(dot(normal, view), 0.0001);
    let n_dot_h = max(dot(normal, half_vec), 0.0);

    let sheen = sheen_lobe(uniforms.sheen.rgb, uniforms.sheen.w, n_dot_l, n_dot_v, n_dot_h, uniforms.params.x);

    let axes = aniso_axes(normal, uniforms.params.z);
    let alpha = aniso_alpha(alpha_from_roughness(uniforms.geom.w), uniforms.params.y);
    let d = d_ggx_anisotropic(alpha[0], alpha[1], dot(axes[0], half_vec), dot(axes[1], half_vec), n_dot_h);
    let v = v_smith_ggx_anisotropic(alpha[0], alpha[1], dot(axes[0], view), dot(axes[1], view), dot(axes[0], light), dot(axes[1], light), n_dot_v, n_dot_l);
    let aniso = vec3<f32>(d * v * n_dot_l);

    // O POM (`pom_uv`) desloca o UV na escrita do GBuffer, não entra na radiância; o chamador o usa
    // com o mapa de altura do material (`uses_parallax`).
    return vec4<f32>(sheen + aniso, 1.0);
}
