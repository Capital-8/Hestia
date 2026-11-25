// F5.5 (composição): soma a irradiância indireta do GI ao ambiente difuso do HDR.
//
// O denoiser do GI entrega a irradiância filtrada **sem albedo** (média de radiância dos raios, que
// para amostragem cosseno é `E/π`). A saída difusa de Lambert é `albedo/π · E = albedo · mean(L)`;
// portanto a contribuição é `albedo·(1−metalness)·irradiância`, com o `1/π` aplicado uma única vez
// (na própria definição de irradiância do traço). O passe é aditivo sobre o `hdr` já composto por
// `fs_direct` + `fs_ambient` e só roda com o GI ligado; desligado, não existe passe nem pixel.
//
// Em `medium` a irradiância está em um quarto de resolução e em `high` em meia: o upscale é
// **bilateral guiado pela profundidade e pela normal do GBuffer** (4 taps), para o GI não vazar
// através de silhuetas nem de quinas de faces com a mesma profundidade. A razão de redução sai das
// próprias dimensões (`screen / textura`), sem uniform extra.

struct CompositeParams {
    // x, y: resolução cheia; z, w: 1/largura, 1/altura.
    screen: vec4<f32>,
};

@group(0) @binding(0) var<uniform> p: CompositeParams;
@group(0) @binding(1) var gi_irradiance: texture_2d<f32>;
@group(0) @binding(2) var gbuffer_albedo: texture_2d<f32>;
@group(0) @binding(3) var gbuffer_material: texture_2d<f32>;
@group(0) @binding(4) var gbuffer_depth: texture_depth_2d;
@group(0) @binding(5) var gbuffer_normal: texture_2d<f32>;

// Tolerância relativa da profundidade no peso bilateral: `exp(−|Δraw| / (0,05·raw))`.
// spec: ficha W25d §Objetivo — upscale guiado por profundidade (escolha nossa, 0,05).
const BILATERAL_DEPTH_REL: f32 = 0.05;
// Expoente do peso de normal no upscale: `max(dot(n, n_q), 0)^16`, o mesmo do à-trous.
// spec: ficha W26a §Objetivo — upscale guiado por profundidade **e normal** (escolha nossa, 16).
const BILATERAL_NORMAL_POWER: f32 = 16.0;

@vertex
fn vs_composite(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let corner = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4<f32>(corner * 2.0 - 1.0, 0.0, 1.0);
}

// Irradiância na resolução do traço, com upsample bilateral de 4 taps guiado por profundidade e normal.
fn sample_irradiance(coord: vec2<i32>, raw_center: f32, normal_center: vec3<f32>) -> vec3<f32> {
    let trace_dims = vec2<i32>(textureDimensions(gi_irradiance));
    let screen_dims = vec2<i32>(p.screen.xy);
    let scale = max(vec2<f32>(screen_dims) / vec2<f32>(trace_dims), vec2<f32>(1.0));
    let low = vec2<f32>(coord) + vec2<f32>(0.5);
    let t = low / scale - vec2<f32>(0.5);
    let base = vec2<i32>(floor(t));
    let f = t - vec2<f32>(base);
    var acc = vec3<f32>(0.0);
    var weight_sum = 0.0;
    for (var dy = 0; dy < 2; dy = dy + 1) {
        for (var dx = 0; dx < 2; dx = dx + 1) {
            let q = clamp(base + vec2<i32>(dx, dy), vec2<i32>(0), trace_dims - vec2<i32>(1, 1));
            let full = clamp(vec2<i32>((vec2<f32>(q) + vec2<f32>(0.5)) * scale), vec2<i32>(0), screen_dims - vec2<i32>(1, 1));
            let raw_q = textureLoad(gbuffer_depth, full, 0);
            let rel = abs(raw_q - raw_center) / max(abs(raw_center), 1.0e-4);
            let w_depth = exp(-rel / BILATERAL_DEPTH_REL);
            let normal_q = normalize(textureLoad(gbuffer_normal, full, 0).xyz);
            let w_normal = pow(max(dot(normal_center, normal_q), 0.0), BILATERAL_NORMAL_POWER);
            let wx = select(1.0 - f.x, f.x, dx == 1);
            let wy = select(1.0 - f.y, f.y, dy == 1);
            let w = wx * wy * w_depth * w_normal;
            acc = acc + textureLoad(gi_irradiance, q, 0).rgb * w;
            weight_sum = weight_sum + w;
        }
    }
    if (weight_sum <= 0.0) {
        let q = clamp(base, vec2<i32>(0), trace_dims - vec2<i32>(1, 1));
        return textureLoad(gi_irradiance, q, 0).rgb;
    }
    return acc / weight_sum;
}

@fragment
fn fs_composite(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(position.xy);
    let raw = textureLoad(gbuffer_depth, coord, 0);
    // Fundo (céu) não recebe GI difusa: o nó `gi-trace` devolve confiança 1 e radiância 0 ali.
    if (raw <= 0.0) {
        return vec4<f32>(0.0, 0.0, 0.0, 0.0);
    }
    let normal = normalize(textureLoad(gbuffer_normal, coord, 0).xyz);
    let irradiance = sample_irradiance(coord, raw, normal);
    let albedo = textureLoad(gbuffer_albedo, coord, 0).rgb;
    let metalness = textureLoad(gbuffer_material, coord, 0).r;
    return vec4<f32>(albedo * (1.0 - metalness) * irradiance, 0.0);
}
