// TAA próprio da F4.5 (`SPEC-POST-AA-LENTE §5.2`, ficha F4.5 §2). Passe de tela cheia: lê a cor HDR
// atual, a velocidade e a profundidade do GBuffer, e o histórico (ping-pong, RGB + profundidade linear
// em alpha); escreve o novo histórico. Espelho em CPU: `src/taa_cpu.rs` (mesma ordem de operações).
//
// Fórmula: reprojeção por velocidade (céu sem velocidade usa `reproj`); histórico em Catmull-Rom de
// 5 taps; rejeição por mudança de profundidade; clamp do histórico na caixa `média ± σ·desvio` da
// vizinhança 3×3 em YCoCg; mistura `α·atual + (1−α)·histórico`, com α crescendo com o movimento.

struct Taa {
    size: vec4<f32>,
    alpha: vec4<f32>,
    depth: vec4<f32>,
    reproj: mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> taa: Taa;
@group(1) @binding(0) var current: texture_2d<f32>;
@group(1) @binding(1) var history: texture_2d<f32>;
@group(1) @binding(2) var velocity: texture_2d<f32>;
@group(1) @binding(3) var depth_tex: texture_depth_2d;
@group(1) @binding(4) var history_sampler: sampler;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_taa(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

fn ycocg(c: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(
        0.25 * c.r + 0.5 * c.g + 0.25 * c.b,
        0.5 * c.r - 0.5 * c.b,
        -0.25 * c.r + 0.5 * c.g - 0.25 * c.b,
    );
}

fn from_ycocg(y: vec3<f32>) -> vec3<f32> {
    let t = y.x - y.z;
    return vec3<f32>(t + y.y, y.x + y.z, t - y.y);
}

// Profundidade linear de reverse-Z: mesma fórmula de `screen.wgsl` (`-a / (d - b)`).
fn linear_depth(d: f32) -> f32 {
    return -taa.depth.x / (d - taa.depth.y);
}

// Catmull-Rom com 5 taps bilineares (Jimenez). `uv` em [0,1] sobre o histórico.
fn catmull_rom(uv: vec2<f32>) -> vec4<f32> {
    let size = taa.size.xy;
    let sample_pos = uv * size;
    let tex_pos1 = floor(sample_pos - 0.5) + 0.5;
    let f = sample_pos - tex_pos1;
    let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    let w3 = f * f * (-0.5 + 0.5 * f);
    let w12 = w1 + w2;
    let tc0 = (tex_pos1 - 1.0) * taa.size.zw;
    let tc3 = (tex_pos1 + 2.0) * taa.size.zw;
    let tc12 = (tex_pos1 + w2 / w12) * taa.size.zw;
    var result = vec4<f32>(0.0);
    result += textureSampleLevel(history, history_sampler, vec2<f32>(tc12.x, tc0.y), 0.0) * (w12.x * w0.y);
    result += textureSampleLevel(history, history_sampler, vec2<f32>(tc0.x, tc12.y), 0.0) * (w0.x * w12.y);
    result += textureSampleLevel(history, history_sampler, tc12, 0.0) * (w12.x * w12.y);
    result += textureSampleLevel(history, history_sampler, vec2<f32>(tc3.x, tc12.y), 0.0) * (w3.x * w12.y);
    result += textureSampleLevel(history, history_sampler, vec2<f32>(tc12.x, tc3.y), 0.0) * (w12.x * w3.y);
    let sum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
    return result / sum;
}

@fragment
fn fs_taa(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    let size_i = vec2<i32>(taa.size.xy);
    let cur = textureLoad(current, coord, 0).rgb;
    let d_now = textureLoad(depth_tex, coord, 0);
    let depth_now = linear_depth(d_now);

    // Bounding box da vizinhança 3×3 do frame atual, em YCoCg: média ± σ·desvio. A faixa de
    // profundidade da mesma vizinhança serve à rejeição: numa silhueta o texel alterna entre o
    // primeiro plano e o céu conforme o jitter, e a faixa cobre os dois lados.
    var m1 = vec3<f32>(0.0);
    var m2 = vec3<f32>(0.0);
    var d_min = depth_now;
    var d_max = depth_now;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let q = clamp(coord + vec2<i32>(dx, dy), vec2<i32>(0), size_i - 1);
            let c = ycocg(textureLoad(current, q, 0).rgb);
            m1 += c;
            m2 += c * c;
            let dq = linear_depth(textureLoad(depth_tex, q, 0));
            d_min = min(d_min, dq);
            d_max = max(d_max, dq);
        }
    }
    let mu = m1 / 9.0;
    let stddev = sqrt(max(m2 / 9.0 - mu * mu, vec3<f32>(0.0)));
    let box_lo = mu - taa.alpha.w * stddev;
    let box_hi = mu + taa.alpha.w * stddev;

    // Velocidade: do GBuffer; onde não há geometria (profundidade far, velocidade zero), a câmera
    // reprojeta o céu com `reproj = prev · inv(cur)`.
    let uv = (vec2<f32>(coord) + 0.5) * taa.size.zw;
    var v = textureLoad(velocity, coord, 0).xy;
    if (d_now <= 0.0) {
        let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
        let p = taa.reproj * vec4<f32>(ndc, d_now, 1.0);
        let ndc_prev = p.xy / p.w;
        let uv_prev = vec2<f32>(ndc_prev.x * 0.5 + 0.5, 0.5 - ndc_prev.y * 0.5);
        v = uv - uv_prev;
    }
    let uv_hist = uv - v;
    let motion_px = length(v * taa.size.xy);
    let alpha = min(taa.alpha.z, taa.alpha.x + taa.alpha.y * motion_px);
    let inside = all(uv_hist >= vec2<f32>(0.0)) && all(uv_hist <= vec2<f32>(1.0));
    if (taa.depth.w > 0.5 || !inside) {
        return vec4<f32>(cur, depth_now);
    }

    // Rejeição por profundidade: a profundidade guardada no histórico, no texel reprojetado, tem
    // de cair na faixa da vizinhança atual (com tolerância relativa `taa.depth.z`).
    let hc = clamp(vec2<i32>(uv_hist * taa.size.xy), vec2<i32>(0), size_i - 1);
    let hist_depth = textureLoad(history, hc, 0).a;
    let tolerance = taa.depth.z * abs(depth_now);
    if (hist_depth < d_min - tolerance || hist_depth > d_max + tolerance) {
        return vec4<f32>(cur, depth_now);
    }

    let hist_rgb = catmull_rom(uv_hist).rgb;
    let clamped = select(from_ycocg(clamp(ycocg(hist_rgb), box_lo, box_hi)), hist_rgb, taa.alpha.w >= 16.0);
    return vec4<f32>(mix(clamped, cur, alpha), depth_now);
}
