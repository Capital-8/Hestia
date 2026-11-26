// F5.5 (composição): soma a irradiância indireta do GI ao ambiente difuso do HDR.
//
// O denoiser do GI entrega a irradiância filtrada **sem albedo** (média de radiância dos raios, que
// para amostragem cosseno é `E/π`). A saída difusa de Lambert é `albedo/π · E = albedo · mean(L)`;
// portanto a contribuição é `albedo·(1−metalness)·irradiância`, com o `1/π` aplicado uma única vez
// (na própria definição de irradiância do traço). O passe é aditivo sobre o `hdr` já composto por
// `fs_direct` + `fs_ambient` e só roda com o GI ligado; desligado, não existe passe nem pixel.
//
// ## Upscale (W29)
//
// Em `medium` a irradiância está em um quarto de resolução e em `high` em meia. O upscale é o
// **conjunto bilateral** de `3 × 3` amostras: peso espacial gaussiano (nunca vizinho mais próximo)
// × peso de profundidade × peso de normal. As guias saem das texturas **empacotadas** do traço
// (`probe_depth`/`probe_normal`), que descrevem a superfície de onde o raio realmente partiu — e não
// do centro geométrico do bloco. É isso que evita o degrau retangular na borda curva: o texel de
// GI só pesa no pixel de resolução cheia cuja profundidade e normal ele representa.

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
@group(0) @binding(6) var probe_depth: texture_2d<f32>;
@group(0) @binding(7) var probe_normal: texture_2d<f32>;

// Tolerância relativa da profundidade no peso bilateral: `exp(−|Δraw| / (0,05·raw))`.
// spec: ficha W25d §Objetivo — upscale guiado por profundidade (escolha nossa, 0,05).
const BILATERAL_DEPTH_REL: f32 = 0.05;
// Expoente do peso de normal no upscale: `max(dot(n, n_q), 0)^16`, o mesmo do à-trous.
// spec: ficha W26a §Objetivo — upscale guiado por profundidade **e normal** (escolha nossa, 16).
const BILATERAL_NORMAL_POWER: f32 = 16.0;
// Sigma do peso espacial gaussiano, em texels do traço: garante que nenhum pixel caia em vizinho
// mais próximo e que a mistura atravesse o bloco reduzido na borda.
// spec: ficha W29 §Objetivo — upscale bilateral conjunto sem vizinho mais próximo (escolha nossa, 1,0).
const BILATERAL_SPATIAL_SIGMA: f32 = 1.0;

@vertex
fn vs_composite(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let corner = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4<f32>(corner * 2.0 - 1.0, 0.0, 1.0);
}

// Bilinear sem rejeição de geometria, só para o caso degenerado de todos os pesos zerarem.
fn bilinear_irradiance(t: vec2<f32>, trace_dims: vec2<i32>) -> vec3<f32> {
    let base = vec2<i32>(floor(t));
    let f = t - vec2<f32>(base);
    var acc = vec3<f32>(0.0);
    var weight_sum = 0.0;
    for (var dy = 0; dy < 2; dy = dy + 1) {
        for (var dx = 0; dx < 2; dx = dx + 1) {
            let q = clamp(base + vec2<i32>(dx, dy), vec2<i32>(0), trace_dims - vec2<i32>(1, 1));
            let wx = select(1.0 - f.x, f.x, dx == 1);
            let wy = select(1.0 - f.y, f.y, dy == 1);
            let w = wx * wy;
            acc = acc + textureLoad(gi_irradiance, q, 0).rgb * w;
            weight_sum = weight_sum + w;
        }
    }
    return acc / max(weight_sum, 1.0e-6);
}

// Irradiância na resolução do traço, upsample bilateral conjunto (3 × 3) guiado pela superfície
// empacotada de cada amostra.
fn sample_irradiance(coord: vec2<i32>, raw_center: f32, normal_center: vec3<f32>) -> vec3<f32> {
    let trace_dims = vec2<i32>(textureDimensions(gi_irradiance));
    let screen_dims = vec2<i32>(p.screen.xy);
    let scale = max(vec2<f32>(screen_dims) / vec2<f32>(trace_dims), vec2<f32>(1.0));
    let low = vec2<f32>(coord) + vec2<f32>(0.5);
    let t = low / scale - vec2<f32>(0.5);
    let base = vec2<i32>(floor(t));
    let inv_sigma2 = 1.0 / (BILATERAL_SPATIAL_SIGMA * BILATERAL_SPATIAL_SIGMA);
    var acc = vec3<f32>(0.0);
    var weight_sum = 0.0;
    for (var dy = -1; dy < 2; dy = dy + 1) {
        for (var dx = -1; dx < 2; dx = dx + 1) {
            let q = clamp(base + vec2<i32>(dx, dy), vec2<i32>(0), trace_dims - vec2<i32>(1, 1));
            let d = vec2<f32>(q) - t;
            let w_spatial = exp(-0.5 * dot(d, d) * inv_sigma2);
            let raw_q = textureLoad(probe_depth, q, 0).r;
            let rel = abs(raw_q - raw_center) / max(abs(raw_center), 1.0e-4);
            let w_depth = exp(-rel / BILATERAL_DEPTH_REL);
            let pn = textureLoad(probe_normal, q, 0).xyz;
            let pn_len = length(pn);
            var w_normal = 0.0;
            if (pn_len > 1e-6) {
                w_normal = pow(max(dot(normal_center, pn / pn_len), 0.0), BILATERAL_NORMAL_POWER);
            }
            let w = w_spatial * w_depth * w_normal;
            acc = acc + textureLoad(gi_irradiance, q, 0).rgb * w;
            weight_sum = weight_sum + w;
        }
    }
    if (weight_sum <= 0.0) {
        return bilinear_irradiance(t, trace_dims);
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
