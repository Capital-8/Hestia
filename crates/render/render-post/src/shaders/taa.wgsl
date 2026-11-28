// TAA próprio da F4.5 + reconstrução temporal estilo FSR 2 (`G-upscale`).
//
// Quando `upscale.x == 0` (escala 1:1), executa o TAA nativo original bit-a-bit. Quando `upscale.x > 0.5`
// (renderização em escala reduzida `src_size` durante navegação), dilata a velocidade pelo texel de
// menor profundidade na vizinhança 3×3, reconstrói a amostra atual por kernel Lanczos-2 ajustado ao
// jitter sub-pixel, rejeita desoclusões comparando com a profundidade reprojetada do histórico e
// aplica clamp de variância 3×3 em YCoCg antes de misturar com o histórico na resolução de saída.

struct Taa {
    size: vec4<f32>,
    src_size: vec4<f32>,
    alpha: vec4<f32>,
    depth: vec4<f32>,
    upscale: vec4<f32>,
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

fn lanczos_weight(delta: vec2<f32>) -> f32 {
    // Aproximação polinomial rápida do lobo principal do Lanczos-2 (sem sin/sqrt no laço 3×3).
    let d2 = dot(delta, delta);
    let t = max(0.0, 1.0 - 0.65 * d2);
    return t * t;
}

fn disocclusion_confidence(depth_now: f32, depth_prev: f32, rel_tol: f32) -> f32 {
    let denom = max(max(abs(depth_now), abs(depth_prev)), 1e-4);
    let rel_diff = abs(depth_now - depth_prev) / denom;
    let tol = max(rel_tol, 1e-4);
    if (rel_diff <= tol) {
        return 1.0;
    }
    if (rel_diff >= tol * 2.5) {
        return 0.0;
    }
    return clamp(1.0 - (rel_diff - tol) / (tol * 1.5), 0.0, 1.0);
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
    let uv = (vec2<f32>(coord) + 0.5) * taa.size.zw;

    // Modo 1:1 (repouso e 100 %): caminho exato original da F4.5/G-repouso.
    if (taa.upscale.x < 0.5) {
        let cur = textureLoad(current, coord, 0).rgb;
        let d_now = textureLoad(depth_tex, coord, 0);
        let depth_now = linear_depth(d_now);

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

    // Modo upscale temporal estilo FSR 2 (escala interna < saída):
    // 1. Cruz 5-taps (+ centro/N/S/L/O) da entrada com peso sub-pixel ajustado ao jitter e
    //    busca do texel mais próximo em reverse-Z para dilatação de velocidade (silhuetas limpas).
    let src_i = vec2<i32>(taa.src_size.xy);
    let src_pos = uv * taa.src_size.xy - 0.5;
    let base_src = vec2<i32>(round(src_pos));
    let target_unjittered = src_pos - taa.upscale.zw;

    var cur_sum = vec3<f32>(0.0);
    var cur_w = 0.0;
    var m1 = vec3<f32>(0.0);
    var m2 = vec3<f32>(0.0);
    var closest_rev_z = -1.0;
    var farthest_rev_z = 2.0;
    var closest_q = clamp(base_src, vec2<i32>(0), src_i - 1);

    let offsets = array<vec2<i32>, 5>(
        vec2<i32>(0, 0),
        vec2<i32>(-1, 0),
        vec2<i32>(1, 0),
        vec2<i32>(0, -1),
        vec2<i32>(0, 1),
    );
    for (var i = 0; i < 5; i++) {
        let q = clamp(base_src + offsets[i], vec2<i32>(0), src_i - 1);
        let rgb = textureLoad(current, q, 0).rgb;
        let w = lanczos_weight(vec2<f32>(q) - target_unjittered);
        cur_sum += rgb * w;
        cur_w += w;
        let yc = ycocg(rgb);
        m1 += yc;
        m2 += yc * yc;
        let dq_rev = textureLoad(depth_tex, q, 0);
        farthest_rev_z = min(farthest_rev_z, dq_rev);
        if (dq_rev > closest_rev_z) {
            closest_rev_z = dq_rev;
            closest_q = q;
        }
    }
    let fallback_rgb = textureLoad(current, closest_q, 0).rgb;
    let cur = select(fallback_rgb, cur_sum / max(cur_w, 1e-5), cur_w > 1e-4);
    let depth_now = linear_depth(closest_rev_z);
    let d_min = depth_now;
    let d_max = linear_depth(farthest_rev_z);

    // 2. Dilatação de velocidade pelo primeiro plano mais próximo no 3×3 (silhuetas limpas).
    var v = textureLoad(velocity, closest_q, 0).xy;
    if (closest_rev_z <= 0.0) {
        let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
        let p = taa.reproj * vec4<f32>(ndc, closest_rev_z, 1.0);
        let ndc_prev = p.xy / p.w;
        let uv_prev = vec2<f32>(ndc_prev.x * 0.5 + 0.5, 0.5 - ndc_prev.y * 0.5);
        v = uv - uv_prev;
    }
    let uv_hist = uv - v;
    let inside = all(uv_hist >= vec2<f32>(0.0)) && all(uv_hist <= vec2<f32>(1.0));
    if (taa.depth.w > 0.5 || !inside) {
        return vec4<f32>(cur, depth_now);
    }

    // 3. Rejeição suave por desoclusão comparando profundidade da vizinhança e histórico reprojetado.
    let hc = clamp(vec2<i32>(uv_hist * taa.size.xy), vec2<i32>(0), size_i - 1);
    let hist_depth = textureLoad(history, hc, 0).a;
    var disocc = 1.0;
    let tol = taa.depth.z * abs(depth_now);
    if (hist_depth < d_min - tol || hist_depth > d_max + tol) {
        disocc = disocclusion_confidence(depth_now, hist_depth, taa.depth.z);
    }
    if (disocc < 0.02) {
        return vec4<f32>(cur, depth_now);
    }

    // 4. Clamp na variância YCoCg da cruz 5-taps e mistura responsiva para convergir detalhe sub-pixel.
    let mu = m1 / 5.0;
    let stddev = sqrt(max(m2 / 5.0 - mu * mu, vec3<f32>(0.0)));
    let sigma = taa.alpha.w * 1.25;
    let box_lo = mu - sigma * stddev;
    let box_hi = mu + sigma * stddev;
    let motion_px = length(v * taa.size.xy);
    var hist_sample: vec4<f32>;
    if (motion_px > 0.75) {
        hist_sample = textureSampleLevel(history, history_sampler, uv_hist, 0.0);
    } else {
        hist_sample = catmull_rom(uv_hist);
    }
    let hist_rgb = hist_sample.rgb;
    let clamped = select(from_ycocg(clamp(ycocg(hist_rgb), box_lo, box_hi)), hist_rgb, taa.alpha.w >= 16.0);

    let base_alpha = min(taa.alpha.z, taa.alpha.x + taa.alpha.y * motion_px);
    let alpha = clamp(base_alpha + (1.0 - base_alpha) * (1.0 - disocc), 0.0, 1.0);
    return vec4<f32>(mix(clamped, cur, alpha), depth_now);
}
