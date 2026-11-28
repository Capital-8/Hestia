// SVGF Espaço-Temporal (G-denoise): reprojeção temporal com momentos (m1, m2, variância) +
// filtro bilateral à-trous em 3 níveis (passo 1, 2, 4) guiado por normal, profundidade linear,
// albedo e luminância normalizada pela variância, com desmodulação e remodulação de albedo.

const SVGF_LOCAL_SIZE: u32 = 8u;
const SVGF_MAX_HISTORY_LEN: f32 = 12.0;
const SVGF_ALPHA_MIN: f32 = 0.085;
const SVGF_DEPTH_REJECT_REL: f32 = 0.08;
const SVGF_NORMAL_REJECT_COS: f32 = 0.90;
const SVGF_ALBEDO_REJECT_DIFF: f32 = 0.18;
const SVGF_ATROUS_NORMAL_POWER: f32 = 32.0;
const SVGF_ATROUS_SIGMA_DEPTH: f32 = 0.04;
const SVGF_ATROUS_SIGMA_ALBEDO: f32 = 0.14;
const SVGF_ALBEDO_FLOOR: f32 = 0.06;

struct SvgfParams {
    // (width, height, 1/width, 1/height)
    size: vec4<f32>,
    // (depth_a, depth_b, strength 0..1, reset 0/1)
    config: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: SvgfParams;

// Passada `cs_svgf_temporal`:
@group(1) @binding(0) var hdr_in: texture_2d<f32>;
@group(1) @binding(1) var albedo_in: texture_2d<f32>;
@group(1) @binding(2) var normal_rough_in: texture_2d<f32>;
@group(1) @binding(3) var material_in: texture_2d<f32>;
@group(1) @binding(4) var depth_in: texture_depth_2d;
@group(1) @binding(5) var velocity_in: texture_2d<f32>;
@group(1) @binding(6) var hist_color_in: texture_2d<f32>;
@group(1) @binding(7) var hist_moments_in: texture_2d<f32>;
@group(1) @binding(8) var hist_normal_in: texture_2d<f32>;
@group(1) @binding(9) var hist_albedo_in: texture_2d<f32>;
@group(1) @binding(10) var color_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(11) var moments_out: texture_storage_2d<rgba16float, write>;

// Passadas `cs_svgf_atrous_{1,2,4}` (mesmo esquema simplificado em @group(1)):
// Reusa bindings 0..4 (cor_atual=0, albedo=1, normal_rough=2, material=3, depth=4),
// moments_atual=6, len_color=7, dst=10.

fn linear_depth(raw: f32) -> f32 {
    if (raw <= 0.0) {
        return 1.0e6;
    }
    let denom = raw - params.config.y;
    if (abs(denom) < 1e-7) {
        return 1.0e6;
    }
    return clamp(-params.config.x / denom, 0.01, 1.0e6);
}

fn luma(c: vec3<f32>) -> f32 {
    return dot(max(c, vec3<f32>(0.0)), vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn eff_albedo(albedo: vec3<f32>, mat: vec4<f32>) -> vec3<f32> {
    if (mat.g > 0.01) {
        return vec3<f32>(1.0);
    }
    let m = clamp(mat.r, 0.0, 1.0);
    return mix(max(albedo, vec3<f32>(SVGF_ALBEDO_FLOOR)), vec3<f32>(1.0), m);
}

@compute @workgroup_size(SVGF_LOCAL_SIZE, SVGF_LOCAL_SIZE)
fn cs_svgf_temporal(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w_u = u32(params.size.x);
    let h_u = u32(params.size.y);
    if (gid.x >= w_u || gid.y >= h_u) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let raw = textureLoad(depth_in, coord, 0);
    let hdr = max(textureLoad(hdr_in, coord, 0).rgb, vec3<f32>(0.0));
    if (raw <= 0.0) {
        textureStore(color_out, coord, vec4<f32>(hdr, 1.0));
        textureStore(moments_out, coord, vec4<f32>(0.0, 0.0, 0.0, 1.0e6));
        return;
    }

    let z_now = linear_depth(raw);
    let nr = textureLoad(normal_rough_in, coord, 0);
    let n_now = normalize(nr.xyz + vec3<f32>(0.0, 0.0, 1e-6));
    let alb = textureLoad(albedo_in, coord, 0).rgb;
    let mat = textureLoad(material_in, coord, 0);
    let ea = eff_albedo(alb, mat);
    let cur = clamp(hdr / ea, vec3<f32>(0.0), vec3<f32>(256.0));
    let l_now = luma(cur);
    let l2_now = l_now * l_now;

    var out_c = cur;
    var out_m1 = l_now;
    var out_m2 = l2_now;
    var out_len = 1.0;

    if (params.config.w < 0.5) {
        let vel = textureLoad(velocity_in, coord, 0).xy;
        let uv = (vec2<f32>(coord) + 0.5) * params.size.zw;
        let prev_uv = uv - vel;
        if (all(prev_uv >= vec2<f32>(0.0)) && all(prev_uv <= vec2<f32>(1.0))) {
            let max_c = vec2<i32>(i32(w_u) - 1, i32(h_u) - 1);
            let prev_px = clamp(vec2<i32>(floor(prev_uv * params.size.xy)), vec2<i32>(0), max_c);
            let hm = textureLoad(hist_moments_in, prev_px, 0);
            let z_prev = hm.a;
            let n_prev = normalize(textureLoad(hist_normal_in, prev_px, 0).xyz + vec3<f32>(0.0, 0.0, 1e-6));
            let a_prev = textureLoad(hist_albedo_in, prev_px, 0).rgb;
            let hc = textureLoad(hist_color_in, prev_px, 0);

            let dz_rel = abs(z_now - z_prev) / max(z_now, 0.1);
            let da = abs(alb.r - a_prev.r) + abs(alb.g - a_prev.g) + abs(alb.b - a_prev.b);
            let valid = hc.a >= 0.5
                && dz_rel <= SVGF_DEPTH_REJECT_REL
                && dot(n_now, n_prev) >= SVGF_NORMAL_REJECT_COS
                && da <= SVGF_ALBEDO_REJECT_DIFF * 3.0;
            if (valid) {
                let speed_boost = clamp(length(vel * params.size.xy) * 0.04, 0.0, 0.25);
                let next_len = min(hc.a + 1.0, SVGF_MAX_HISTORY_LEN);
                let alpha = max(max(1.0 / next_len, SVGF_ALPHA_MIN), speed_boost);
                out_c = mix(hc.rgb, cur, alpha);
                out_m1 = mix(hm.r, l_now, alpha);
                out_m2 = mix(hm.g, l2_now, alpha);
                out_len = next_len;
            }
        }
    }

    let var_t = max(out_m2 - out_m1 * out_m1, 0.0);
    // Quando o histórico é curto (< 4 quadros), usa variância inicial mais larga para eliminar ruído no 1º quadro.
    let var_out = select(var_t, max(var_t, 0.25 * l2_now + 0.02), out_len < 3.5);
    textureStore(color_out, coord, vec4<f32>(out_c, out_len));
    textureStore(moments_out, coord, vec4<f32>(out_m1, out_m2, var_out, z_now));
}

fn atrous_pass(coord: vec2<i32>, w_i: i32, h_i: i32, step_px: i32, remodulate: bool) {
    let raw = textureLoad(depth_in, coord, 0);
    let center = textureLoad(hdr_in, coord, 0).rgb;
    if (raw <= 0.0) {
        textureStore(color_out, coord, vec4<f32>(center, 1.0));
        return;
    }
    let nr_p = textureLoad(normal_rough_in, coord, 0);
    let mat_p = textureLoad(material_in, coord, 0);
    let alb_p = textureLoad(albedo_in, coord, 0).rgb;
    if (mat_p.g > 0.01) {
        textureStore(color_out, coord, vec4<f32>(center, 1.0));
        return;
    }
    let moments_p = textureLoad(hist_moments_in, coord, 0);
    let z_p = moments_p.a;
    let var_p = moments_p.b;
    let n_p = normalize(nr_p.xyz + vec3<f32>(0.0, 0.0, 1e-6));
    let l_p = luma(center);
    let roughness_p = clamp(nr_p.a, 0.0, 1.0);
    // Metais lisos mantêm brilho especular nítido sem diluição difusa excessiva.
    let strength = params.config.z * mix(1.0, 0.35, clamp(mat_p.r * (1.0 - roughness_p), 0.0, 1.0));
    if (strength <= 0.01) {
        let out_rgb = select(center, center * eff_albedo(alb_p, mat_p), remodulate);
        textureStore(color_out, coord, vec4<f32>(out_rgb, 1.0));
        return;
    }

    let max_c = vec2<i32>(w_i - 1, h_i - 1);
    let sigma_l = (2.0 * sqrt(max(var_p, 0.0)) + 0.04) * strength;
    let depth_scale = SVGF_ATROUS_SIGMA_DEPTH * max(z_p, 0.1) * f32(step_px) + 0.015;
    let k1d = array<f32, 3>(0.25, 0.5, 0.25);

    var sum = center * 0.25;
    var wsum = 0.25;

    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            if (dx == 0 && dy == 0) {
                continue;
            }
            let q = clamp(coord + vec2<i32>(dx * step_px, dy * step_px), vec2<i32>(0), max_c);
            let q_raw = textureLoad(depth_in, q, 0);
            if (q_raw <= 0.0) {
                continue;
            }
            let nr_q = textureLoad(normal_rough_in, q, 0);
            let n_q = normalize(nr_q.xyz + vec3<f32>(0.0, 0.0, 1e-6));
            let w_n = pow(max(dot(n_p, n_q), 0.0), SVGF_ATROUS_NORMAL_POWER);
            if (w_n < 1e-4) {
                continue;
            }
            let z_q = linear_depth(q_raw);
            let w_z = exp(-abs(z_p - z_q) / depth_scale);
            let alb_q = textureLoad(albedo_in, q, 0).rgb;
            let da = (abs(alb_p.r - alb_q.r) + abs(alb_p.g - alb_q.g) + abs(alb_p.b - alb_q.b)) / 3.0;
            let w_a = exp(-da / SVGF_ATROUS_SIGMA_ALBEDO);
            let c_q = textureLoad(hdr_in, q, 0).rgb;
            let w_l = exp(-abs(l_p - luma(c_q)) / max(sigma_l, 1e-4));
            let k = k1d[dx + 1] * k1d[dy + 1] * strength;
            let w = k * w_n * w_z * w_a * w_l;
            sum = sum + c_q * w;
            wsum = wsum + w;
        }
    }

    var filtered = sum / max(wsum, 1e-5);
    if (remodulate) {
        filtered = filtered * eff_albedo(alb_p, mat_p);
    }
    textureStore(color_out, coord, vec4<f32>(max(filtered, vec3<f32>(0.0)), 1.0));
}

@compute @workgroup_size(SVGF_LOCAL_SIZE, SVGF_LOCAL_SIZE)
fn cs_svgf_atrous_1(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w_u = u32(params.size.x);
    let h_u = u32(params.size.y);
    if (gid.x < w_u && gid.y < h_u) {
        atrous_pass(vec2<i32>(gid.xy), i32(w_u), i32(h_u), 1, false);
    }
}

@compute @workgroup_size(SVGF_LOCAL_SIZE, SVGF_LOCAL_SIZE)
fn cs_svgf_atrous_2(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w_u = u32(params.size.x);
    let h_u = u32(params.size.y);
    if (gid.x < w_u && gid.y < h_u) {
        atrous_pass(vec2<i32>(gid.xy), i32(w_u), i32(h_u), 2, false);
    }
}

@compute @workgroup_size(SVGF_LOCAL_SIZE, SVGF_LOCAL_SIZE)
fn cs_svgf_atrous_4(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w_u = u32(params.size.x);
    let h_u = u32(params.size.y);
    if (gid.x < w_u && gid.y < h_u) {
        atrous_pass(vec2<i32>(gid.xy), i32(w_u), i32(h_u), 4, true);
    }
}
