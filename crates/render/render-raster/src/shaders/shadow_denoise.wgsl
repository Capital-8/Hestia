// F4.4: denoise da máscara de sombra RT/PCSS.
//
// Dois pontos de entrada no mesmo módulo (o grupo 1 tem um único esquema de bindings; cada passe usa
// só os que precisa):
//   * `cs_temporal`: reprojeta pelo vetor de velocidade, rejeita o histórico por profundidade/normal e
//     mistura `hist · (1 − α) + atual · α`. Saída = histórico temporal em `R32Float`.
//   * `cs_atrous`: um passo 5×5 à-trous com passo `2^i` e pesos B3 × profundidade × normal. Roda
//     `iterations` vezes em ping-pong; a última escrita vai para a saída do chamador.
//
// Bindings do grupo 1 (mesmo esquema nos dois passes):
//   0 = máscara ruidosa (temporal) ou color intermediária (à-trous), 1 = profundidade bruta do GBuffer,
//   2 = normal de mundo, 3 = velocidade em pixels, 4 = máscara do histórico, 5 = profundidade do
//   histórico, 6 = normal do histórico, 7 = saída `R32Float` (storage write).
// Grupo 0 = `DenoiseParams` (48 B).
//
// spec: docs/render/F4.4-DENOISE-SOMBRA.md §3 — tolerância de profundidade relativa+absoluta, rejeição
// por cosseno da normal e pesos racionais; nada de `exp`/`pow` para a CPU e a GPU arredondarem igual.

struct DenoiseParams {
    // x, y: (a, b) do reverse-Z (linear = −a / (raw − b)); z, w: 0.
    depth_ab: vec4<f32>,
    // x: α do histórico (0 = só histórico, 1 = sem histórico); y: tolerância relativa de profundidade;
    // z: tolerância absoluta (m); w: cosseno mínimo entre as normais.
    tuning: vec4<f32>,
    // x: largura; y: altura; z: índice da iteração à-trous (passo = 1 << z); w: total de iterações.
    sizes: vec4<u32>,
};

@group(0) @binding(0) var<uniform> params: DenoiseParams;
@group(1) @binding(0) var color_in: texture_2d<f32>;
@group(1) @binding(1) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(2) var gbuffer_normal: texture_2d<f32>;
@group(1) @binding(3) var gbuffer_velocity: texture_2d<f32>;
@group(1) @binding(4) var history_mask: texture_2d<f32>;
@group(1) @binding(5) var history_depth: texture_depth_2d;
@group(1) @binding(6) var history_normal: texture_2d<f32>;
@group(1) @binding(7) var denoised_out: texture_storage_2d<r32float, write>;

// spec: docs/render/F4.4-DENOISE-SOMBRA.md §3 — profundidade linear do céu (nunca alcançada).
const SHADOW_DENOISE_FAR_M: f32 = 1.0e30;
// Estrutural (não é orçamento): lado do grupo de trabalho dos dois computes (8×8 pixels).
const SHADOW_DENOISE_LOCAL_SIZE: u32 = 8u;
// spec: docs/render/F4.4-DENOISE-SOMBRA.md §3 — pesos B3 do à-trous, por eixo (soma 1).
const SHADOW_DENOISE_B3: array<f32, 5> = array<f32, 5>(1.0 / 16.0, 4.0 / 16.0, 6.0 / 16.0, 4.0 / 16.0, 1.0 / 16.0);

fn normalize_or_zero(v: vec3<f32>) -> vec3<f32> {
    let len = length(v);
    if (len < 1e-6) {
        return vec3<f32>(0.0);
    }
    return v / len;
}

fn linear_depth(raw: f32) -> f32 {
    if (raw <= 0.0) {
        return SHADOW_DENOISE_FAR_M;
    }
    let denominator = raw - params.depth_ab.y;
    if (abs(denominator) < 1e-8) {
        return SHADOW_DENOISE_FAR_M;
    }
    return -params.depth_ab.x / denominator;
}

fn depth_tolerance(z_center: f32, z_neighbor: f32) -> f32 {
    return params.tuning.y * max(z_center, z_neighbor) + params.tuning.z;
}

fn depth_weight(z_center: f32, z_neighbor: f32) -> f32 {
    let scale = max(params.tuning.y * max(z_center, z_neighbor), params.tuning.z);
    let r = abs(z_center - z_neighbor) / scale;
    return 1.0 / (1.0 + r * r);
}

fn normal_weight(n_center: vec3<f32>, n_neighbor: vec3<f32>) -> f32 {
    let denominator = max(1.0 - params.tuning.w, 1e-4);
    return max((dot(n_center, n_neighbor) - params.tuning.w) / denominator, 0.0);
}

@compute @workgroup_size(SHADOW_DENOISE_LOCAL_SIZE, SHADOW_DENOISE_LOCAL_SIZE)
fn cs_temporal(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= params.sizes.x || gid.y >= params.sizes.y) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let current = textureLoad(color_in, coord, 0).r;
    let velocity = textureLoad(gbuffer_velocity, coord, 0).xy;
    let prev = vec2<f32>(gid.xy) + vec2<f32>(0.5) - velocity;
    var merged = current;
    if (prev.x >= 0.0 && prev.y >= 0.0 && prev.x < f32(params.sizes.x) && prev.y < f32(params.sizes.y)) {
        let q = vec2<i32>(floor(prev));
        let z_current = linear_depth(textureLoad(gbuffer_depth, coord, 0));
        let z_history = linear_depth(textureLoad(history_depth, q, 0));
        let n_current = normalize_or_zero(textureLoad(gbuffer_normal, coord, 0).xyz);
        let n_history = normalize_or_zero(textureLoad(history_normal, q, 0).xyz);
        if (abs(z_current - z_history) <= depth_tolerance(z_current, z_history) && dot(n_current, n_history) >= params.tuning.w) {
            let history = textureLoad(history_mask, q, 0).r;
            merged = history * (1.0 - params.tuning.x) + current * params.tuning.x;
        }
    }
    textureStore(denoised_out, coord, vec4<f32>(clamp(merged, 0.0, 1.0), 0.0, 0.0, 0.0));
}

@compute @workgroup_size(SHADOW_DENOISE_LOCAL_SIZE, SHADOW_DENOISE_LOCAL_SIZE)
fn cs_atrous(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= params.sizes.x || gid.y >= params.sizes.y) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let z_center = linear_depth(textureLoad(gbuffer_depth, coord, 0));
    let n_center = normalize_or_zero(textureLoad(gbuffer_normal, coord, 0).xyz);
    let step = i32(1u << params.sizes.z);
    let max_coord = vec2<i32>(i32(params.sizes.x) - 1, i32(params.sizes.y) - 1);
    var acc = 0.0;
    var w_sum = 0.0;
    for (var dy = -2; dy <= 2; dy = dy + 1) {
        for (var dx = -2; dx <= 2; dx = dx + 1) {
            let q = clamp(coord + vec2<i32>(dx, dy) * step, vec2<i32>(0, 0), max_coord);
            let z_neighbor = linear_depth(textureLoad(gbuffer_depth, q, 0));
            if (abs(z_center - z_neighbor) > depth_tolerance(z_center, z_neighbor)) {
                continue;
            }
            let n_neighbor = normalize_or_zero(textureLoad(gbuffer_normal, q, 0).xyz);
            if (dot(n_center, n_neighbor) < params.tuning.w) {
                continue;
            }
            let spatial = SHADOW_DENOISE_B3[u32(dx + 2)] * SHADOW_DENOISE_B3[u32(dy + 2)];
            let weight = spatial * depth_weight(z_center, z_neighbor) * normal_weight(n_center, n_neighbor);
            acc = acc + weight * textureLoad(color_in, q, 0).r;
            w_sum = w_sum + weight;
        }
    }
    var value = textureLoad(color_in, coord, 0).r;
    if (w_sum > 1e-6) {
        value = acc / w_sum;
    }
    textureStore(denoised_out, coord, vec4<f32>(clamp(value, 0.0, 1.0), 0.0, 0.0, 0.0));
}
