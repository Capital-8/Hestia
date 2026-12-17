// Passes de amostragem do mapa HDR equiretangular (fundo da vista, captura octaédrica para IBL e céu visto por vidros).
// Compartilha a mesma convenção Z-up e o mesmo azimute do analisador em CPU (`hdri.rs`).

struct HdriFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    // x = rotacao_rad, y = escala_trabalho * brilho, z = teto_suave_pico (0 = desligado), w = reservado.
    params: vec4<f32>,
    // xy = largura, altura do alvo; zw = 1/largura, 1/altura.
    screen: vec4<f32>,
};

@group(0) @binding(0) var<uniform> hdri: HdriFrame;
@group(1) @binding(0) var hdri_tex: texture_2d<f32>;
@group(1) @binding(1) var hdri_sampler: sampler;

const HDRI_PI: f32 = 3.141592653589793;
const HDRI_TAU: f32 = 6.283185307179586;
const HDRI_F16_MAX: f32 = 65504.0;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_fullscreen(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

fn hdri_ray_dir(pixel: vec2<f32>) -> vec3<f32> {
    let uv = pixel * hdri.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let world = hdri.inv_view_proj * vec4<f32>(ndc, 0.5, 1.0);
    return normalize(world.xyz / world.w - hdri.camera_pos.xyz);
}

fn sample_hdri_dir(dir: vec3<f32>) -> vec3<f32> {
    let d = normalize(dir);
    let phi = atan2(d.y, d.x) - hdri.params.x;
    let u = fract(0.5 + phi / HDRI_TAU);
    let v = clamp(acos(clamp(d.z, -1.0, 1.0)) / HDRI_PI, 0.0005, 0.9995);
    var rad = max(textureSampleLevel(hdri_tex, hdri_sampler, vec2<f32>(u, v), 0.0).rgb, vec3<f32>(0.0)) * hdri.params.y;
    let peak_cap = hdri.params.z;
    if (peak_cap > 0.0) {
        let lum = 0.2126 * rad.r + 0.7152 * rad.g + 0.0722 * rad.b;
        if (lum > peak_cap) {
            rad = rad * (peak_cap / lum);
        }
    }
    return clamp(rad, vec3<f32>(0.0), vec3<f32>(HDRI_F16_MAX));
}

fn hdri_sign_not_zero(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn hdri_oct_decode(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * hdri_sign_not_zero(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

@fragment
fn fs_hdri_background(in: VsOut) -> @location(0) vec4<f32> {
    let dir = hdri_ray_dir(in.position.xy);
    return vec4<f32>(sample_hdri_dir(dir), 1.0);
}

@fragment
fn fs_hdri_ibl_oct(in: VsOut) -> @location(0) vec4<f32> {
    let uv = in.position.xy * hdri.screen.zw;
    let dir = hdri_oct_decode(uv * 2.0 - 1.0);
    return vec4<f32>(sample_hdri_dir(dir), 1.0);
}

@fragment
fn fs_hdri_sky_seen(in: VsOut) -> @location(0) vec4<f32> {
    let uv = in.position.xy * hdri.screen.zw;
    let ab = uv * 2.0 - vec2<f32>(1.0);
    let o = vec2<f32>(0.5 * (ab.x + ab.y), 0.5 * (ab.x - ab.y));
    let dir = normalize(vec3<f32>(o, max(1.0 - abs(o.x) - abs(o.y), 1e-4)));
    return vec4<f32>(sample_hdri_dir(dir), 1.0);
}
