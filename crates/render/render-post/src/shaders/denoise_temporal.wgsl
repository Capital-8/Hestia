// F5.4: acumulação temporal do GI (SVGF). Espelho em CPU: `src/denoise/temporal.rs`.
//
// Por pixel: demodula o albedo, reprojeta a posição de mundo no quadro anterior, rejeita o histórico
// por profundidade, normal, material e desvio de luminância, e acumula os momentos de 1ª/2º ordem
// com α = max(1/n, α_min).
//
// Dois alvos de armazenamento por estágio (o teto do dispositivo de produção,
// `max_storage_textures_per_shader_stage` de `Limits::default`, é 4; aqui sobra folga). A geometria
// do quadro (profundidade bruta, normal e material) não é escrita por este shader: são cópias
// exatas das entradas e `gpu.rs` as copia para o histórico com `copy_texture_to_texture`.
// - `out_color`: `(m1.rgb, n)` — média e comprimento efetivo do histórico;
// - `out_moments`: `(m2.rgb, lum(σ²))` — momentos de 2ª ordem e a **luminância** da variância
//   `σ² = max(m2 − m1², 0)` (a única componente usada pelo à-trous).
// A variância é calculada aqui em f32 (sem a perda de subtrair dois 16F já arredondados) e só depois
// gravada em 16F.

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
};

// Pisos do desvio-padrão da luma: absoluto (0,1) e relativo (20 % da luma do histórico). Espelho de
// `GI_DENOISE_LUMA_STD_FLOOR`/`GI_DENOISE_LUMA_REL_STD_FLOOR` em `src/denoise/mod.rs` (teste de naga).
const LUMA_STD_FLOOR: f32 = 0.1;
const LUMA_REL_STD_FLOOR: f32 = 0.2;

@group(0) @binding(0) var<uniform> d: DenoiseFrame;

@group(1) @binding(0) var depth_tex: texture_2d<f32>;
@group(1) @binding(1) var normal_tex: texture_2d<f32>;
@group(1) @binding(2) var material_tex: texture_2d<u32>;
@group(1) @binding(3) var beauty_tex: texture_2d<f32>;
@group(1) @binding(4) var albedo_tex: texture_2d<f32>;
@group(1) @binding(5) var history_color: texture_2d<f32>;
@group(1) @binding(6) var history_moments: texture_2d<f32>;
@group(1) @binding(7) var history_normal: texture_2d<f32>;
@group(1) @binding(8) var history_material: texture_2d<u32>;
@group(1) @binding(9) var history_depth: texture_2d<f32>;
@group(1) @binding(10) var out_color: texture_storage_2d<rgba16float, write>;
@group(1) @binding(11) var out_moments: texture_storage_2d<rgba16float, write>;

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
fn cs_temporal(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<i32>(d.screen.xy);
    let coord = vec2<i32>(id.xy);
    if (any(coord >= size)) {
        return;
    }
    let raw = textureLoad(depth_tex, coord, 0).r;
    let depth = linear_depth(raw);
    let normal = normalize(textureLoad(normal_tex, coord, 0).xyz);
    let material = textureLoad(material_tex, coord, 0).r;
    let albedo = max(textureLoad(albedo_tex, coord, 0).rgb, vec3<f32>(d.flags.w));
    let current = textureLoad(beauty_tex, coord, 0).rgb / albedo;

    // Reprojeção: posição de mundo do pixel atual (sem jitter) projetada no quadro anterior.
    let uv = (vec2<f32>(coord) + vec2<f32>(0.5)) * d.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - d.jitter.xy;
    let world4 = d.inv_view_proj * vec4<f32>(ndc, raw, 1.0);
    let world = world4.xyz / world4.w;
    let prev4 = d.prev_view_proj * vec4<f32>(world, 1.0);
    let prev_ndc = prev4.xy / prev4.w;
    let prev_uv = vec2<f32>(prev_ndc.x * 0.5 + 0.5, 0.5 - prev_ndc.y * 0.5);
    let on_screen = all(prev_uv >= vec2<f32>(0.0)) && all(prev_uv <= vec2<f32>(1.0));
    let q = clamp(vec2<i32>(prev_uv * d.screen.xy), vec2<i32>(0), size - vec2<i32>(1));

    let hc = textureLoad(history_color, q, 0);
    let hm = textureLoad(history_moments, q, 0);
    let hn = normalize(textureLoad(history_normal, q, 0).xyz);
    let hmat = textureLoad(history_material, q, 0).r;
    let hdepth = linear_depth(textureLoad(history_depth, q, 0).r);
    let hmean = hc.rgb;

    var valid = (d.flags.x < 0.5) && on_screen && raw > 0.0;
    let depth_scale = max(abs(hdepth), 1.0e-3);
    valid = valid && abs(hdepth - depth) <= d.temporal.z * depth_scale;
    valid = valid && dot(hn, normal) >= d.temporal.w;
    valid = valid && hmat == material;
    let luma_floor = max(LUMA_STD_FLOOR, LUMA_REL_STD_FLOOR * abs(lum(hmean)));
    let sigma = sqrt(max(hm.a, luma_floor * luma_floor));
    valid = valid && abs(lum(current) - lum(hmean)) <= d.flags.y * sigma + d.flags.z;

    if (!valid) {
        textureStore(out_color, coord, vec4<f32>(current, 1.0));
        textureStore(out_moments, coord, vec4<f32>(current * current, 0.0));
        return;
    }

    let length = min(hc.a + 1.0, d.temporal.y);
    let alpha = max(1.0 / length, d.temporal.x);
    let mean = mix(hmean, current, alpha);
    let mean_sq = mix(hm.rgb, current * current, alpha);
    let variance_out = max(mean_sq - mean * mean, vec3<f32>(0.0));
    textureStore(out_color, coord, vec4<f32>(mean, length));
    textureStore(out_moments, coord, vec4<f32>(mean_sq, lum(variance_out)));
}
