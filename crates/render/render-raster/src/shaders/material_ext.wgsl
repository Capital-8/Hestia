// Lóbulo de clearcoat e translucidez/subsurface barata (W15d) — SPEC-MATERIAIS-PBR §5.4 e §5.5.
//
// Espelho WGSL de `material_ext_cpu.rs`: mesmas fórmulas, mesma ordem de operações e mesmas
// constantes. Este módulo não lê o GBuffer nem o frame graph: o entry point `fs_material_ext`
// recebe tudo por uniform e devolve a radiância linear. Quem liga o passe é o coordenador.

// spec: SPEC-MATERIAIS-PBR §5.4 — F0 fixo do lóbulo de clearcoat (BRDFlib.glsl:225).
const CLEARCOAT_F0: f32 = 0.04;
// spec: SPEC-MATERIAIS-PBR §5.4 — a transmissão do base nunca fica negativa (limite físico).
const CLEARCOAT_ATTENUATION_MIN: f32 = 0.0;
// spec: SPEC-MATERIAIS-PBR §5.5 — piso de N·V no expoente da transmissão (evita divisão por zero).
const SUBSURFACE_NDOTV_EPS: f32 = 0.0001;
// spec: SPEC-MATERIAIS-PBR §5.4 — π da normalização de GGX (mesmo valor do `brdf.rs`).
const PI: f32 = 3.141592653589793;

// spec: SPEC-MATERIAIS-PBR §2.1 — piso de roughness do `alpha_from_roughness` (BRDF base).
const ROUGHNESS_FLOOR: f32 = 0.0002;

struct ExtSample {
    diffuse: vec3<f32>,
    specular: vec3<f32>,
    light: vec3<f32>,
    n_dot_l: f32,
    n_dot_v: f32,
    n_dot_h: f32,
    v_dot_h: f32,
}

struct ExtParams {
    clearcoat: f32,
    clearcoat_roughness: f32,
    subsurface: f32,
    thickness: f32,
}

struct Uniforms {
    diffuse: vec4<f32>,
    specular: vec4<f32>,
    light: vec4<f32>,
    geom: vec4<f32>,
    params: vec4<f32>,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;

fn alpha_from_roughness(roughness: f32) -> f32 {
    let r = max(roughness, ROUGHNESS_FLOOR);
    return r * r;
}

fn d_ggx(n_dot_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let n_dot_h2 = n_dot_h * n_dot_h;
    let d = n_dot_h2 * a2 + (1.0 - n_dot_h2);
    return a2 / (PI * d * d);
}

fn v_smith_ggx_correlated(n_dot_l: f32, n_dot_v: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let lambda_v = n_dot_l * sqrt(n_dot_v * n_dot_v * (1.0 - a2) + a2);
    let lambda_h = n_dot_v * sqrt(n_dot_l * n_dot_l * (1.0 - a2) + a2);
    return 0.5 / (lambda_v + lambda_h);
}

fn f_schlick(v_dot_h: f32, f0: f32) -> f32 {
    let x = 1.0 - v_dot_h;
    let x2 = x * x;
    return f0 + (1.0 - f0) * x2 * x2 * x;
}

fn clearcoat_fresnel(v_dot_h: f32) -> f32 {
    return f_schlick(clamp(v_dot_h, 0.0, 1.0), CLEARCOAT_F0);
}

fn wrap_diffuse(n_dot_l: f32) -> f32 {
    return clamp((2.0 + n_dot_l) / 3.0, 0.0, 1.0);
}

fn subsurface_transmission(thickness: f32, n_dot_v: f32) -> f32 {
    let t = clamp(thickness, 0.0, 1.0);
    if (t <= 0.0) {
        return 0.0;
    }
    if (t >= 1.0) {
        return 1.0;
    }
    let nv = max(n_dot_v, SUBSURFACE_NDOTV_EPS);
    return 1.0 - exp(log(1.0 - t) / nv);
}

fn shade(sample: ExtSample, params: ExtParams) -> vec3<f32> {
    let n_dot_l = sample.n_dot_l;
    let n_dot_v = max(sample.n_dot_v, 0.0);
    let clearcoat = clamp(params.clearcoat, 0.0, 1.0);
    let subsurface = clamp(params.subsurface, 0.0, 1.0);

    let n_dot_l_pos = max(n_dot_l, 0.0);
    let base = sample.diffuse * n_dot_l_pos + sample.specular;
    if (clearcoat == 0.0 && subsurface == 0.0) {
        return base;
    }

    // Subsurface: wrap da difusa + transmissão nas faces traseiras; especular zerado atrás.
    var diffuse_weight = n_dot_l_pos;
    var specular = sample.specular;
    if (subsurface > 0.0) {
        let wrap = wrap_diffuse(n_dot_l);
        let transmission = subsurface_transmission(params.thickness, n_dot_v);
        let back = subsurface * transmission * max(-n_dot_l, 0.0);
        diffuse_weight = min(n_dot_l_pos + (wrap - n_dot_l_pos) * subsurface + back, 1.0);
        if (n_dot_l < 0.0) {
            specular = vec3<f32>(0.0);
        }
    }

    var out = sample.diffuse * diffuse_weight + specular;

    // Clearcoat: segundo lóbulo GGX somado, base atenuado pela energia que o coat transmite.
    if (clearcoat > 0.0) {
        let alpha = alpha_from_roughness(params.clearcoat_roughness);
        let fresnel = clearcoat_fresnel(sample.v_dot_h);
        let attenuation = clamp(1.0 - clearcoat * fresnel, CLEARCOAT_ATTENUATION_MIN, 1.0);
        // Só há lóbulo na face frontal; atrás, o coat não soma (e evita 0/0 em `N·V = 0`).
        if (n_dot_l > 0.0) {
            let coat = d_ggx(sample.n_dot_h, alpha) * v_smith_ggx_correlated(n_dot_l_pos, n_dot_v, alpha) * fresnel;
            out = out * attenuation + clearcoat * coat * sample.light;
        } else {
            out = out * attenuation;
        }
    }

    return out;
}

@vertex
fn vs_material_ext(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let x = f32((index << 1u) & 2u);
    let y = f32(index & 2u);
    return vec4<f32>(vec2<f32>(x, y) * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fs_material_ext() -> @location(0) vec4<f32> {
    let sample = ExtSample(
        uniforms.diffuse.xyz,
        uniforms.specular.xyz,
        uniforms.light.xyz,
        uniforms.geom.x,
        uniforms.geom.y,
        uniforms.geom.z,
        uniforms.geom.w,
    );
    let params = ExtParams(uniforms.params.x, uniforms.params.y, uniforms.params.z, uniforms.params.w);
    return vec4<f32>(shade(sample, params), 1.0);
}
