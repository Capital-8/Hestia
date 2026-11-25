// F5.4: à-trous guiado (SVGF) e remodulação do albedo. Espelho em CPU: `src/denoise/atrous.rs`
// e `src/denoise/demodulate.rs`.
//
// `cs_atrous`: 5 iterações com kernel B3 separável de 5 taps e passo 2^i. Os pesos de borda
// multiplicam o kernel: profundidade (relativa), normal (potência `spatial.y`) e luminância
// normalizada pela variância, com dois pisos no denominador — a variância do temporal
// (`spatial.z · σ`) e um piso **relativo** à luma do centro (`guide.x · |luma|`), que impede a guia
// de congelar numa face plana convergida (σ → 0) e deixar a mancha de baixa frequência presa. Ver
// `GI_DENOISE_LUMA_FLOOR_REL`. A variância vem do alpha dos momentos temporais (só a luminância de
// `max(m2 − m1², 0)` é usada no peso) — ver `denoise_temporal.wgsl`.
// `cs_remodulate`: reaplica o albedo na irradiância filtrada (F5.5).

const K0: f32 = 0.0625;
const K1: f32 = 0.25;
const K2: f32 = 0.375;
// spec: GI_DENOISE_LUMA_FLOOR_REL (denoise/mod.rs) — piso relativo da guia de luma (20 % do centro).
const LUMA_GUIDE_FLOOR_REL: f32 = 0.2;

struct DenoiseFrame {
    prev_view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    screen: vec4<f32>,
    depth_ab: vec4<f32>,
    temporal: vec4<f32>,
    spatial: vec4<f32>,
    pass_data: vec4<u32>,
    flags: vec4<f32>,
    jitter: vec4<f32>,
    guide: vec4<f32>,
};

@group(0) @binding(0) var<uniform> d: DenoiseFrame;

@group(1) @binding(0) var color_tex: texture_2d<f32>;
@group(1) @binding(1) var moments_tex: texture_2d<f32>;
@group(1) @binding(2) var depth_tex: texture_2d<f32>;
@group(1) @binding(3) var normal_tex: texture_2d<f32>;
@group(1) @binding(4) var out_color: texture_storage_2d<rgba16float, write>;
@group(1) @binding(5) var albedo_tex: texture_2d<f32>;
@group(1) @binding(6) var out_beauty: texture_storage_2d<rgba16float, write>;

fn lum(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn linear_depth(raw: f32) -> f32 {
    if (raw <= 0.0) {
        return 0.0;
    }
    return -d.depth_ab.x / (raw - d.depth_ab.y);
}

@compute @workgroup_size(8, 8)
fn cs_atrous(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<i32>(d.screen.xy);
    let coord = vec2<i32>(id.xy);
    if (any(coord >= size)) {
        return;
    }
    let weights = array<f32, 5>(K0, K1, K2, K1, K0);
    let step = i32(d.pass_data.x);
    let center = textureLoad(color_tex, coord, 0).rgb;
    let center_luma = lum(center);
    // A variância do histórico temporal vem no alpha dos momentos (a luminância de
    // `max(m2 − m1², 0)`, a única componente que o peso da guia usa).
    let center_var = max(textureLoad(moments_tex, coord, 0).a, 0.0);
    let center_depth = linear_depth(textureLoad(depth_tex, coord, 0).r);
    let center_normal = normalize(textureLoad(normal_tex, coord, 0).xyz);
    var sum = vec3<f32>(0.0);
    var weight_sum = 0.0;
    for (var ky = -2; ky <= 2; ky++) {
        for (var kx = -2; kx <= 2; kx++) {
            let q = clamp(coord + vec2<i32>(kx, ky) * step, vec2<i32>(0), size - vec2<i32>(1));
            let c = textureLoad(color_tex, q, 0).rgb;
            let q_depth = linear_depth(textureLoad(depth_tex, q, 0).r);
            let q_normal = normalize(textureLoad(normal_tex, q, 0).xyz);
            let depth_scale = max(d.spatial.x * abs(center_depth), 1.0e-3);
            let w_depth = exp(-abs(q_depth - center_depth) / depth_scale);
            let w_normal = pow(max(dot(center_normal, q_normal), 0.0), d.spatial.y);
            let luma_floor = max(LUMA_GUIDE_FLOOR_REL * abs(center_luma), d.spatial.w);
            let w_luma = exp(-abs(lum(c) - center_luma) / (d.spatial.z * sqrt(center_var) + luma_floor));
            let w = weights[u32(kx + 2)] * weights[u32(ky + 2)] * w_depth * w_normal * w_luma;
            sum += c * w;
            weight_sum += w;
        }
    }
    let filtered = select(center, sum / weight_sum, weight_sum > 0.0);
    textureStore(out_color, coord, vec4<f32>(filtered, 1.0));
}

@compute @workgroup_size(8, 8)
fn cs_remodulate(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<i32>(d.screen.xy);
    let coord = vec2<i32>(id.xy);
    if (any(coord >= size)) {
        return;
    }
    let irradiance = textureLoad(color_tex, coord, 0).rgb;
    let albedo = textureLoad(albedo_tex, coord, 0).rgb;
    textureStore(out_beauty, coord, vec4<f32>(irradiance * albedo, 1.0));
}
