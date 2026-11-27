// SSR hierárquico em espaço de tela (W51): pirâmide de cor HDR, Hi-Z mín/máx, traço de raio
// refletido e filtro joint-bilateral + reprojeção temporal anti-cintilação.
//
// Pontos de entrada compute (`8×8`):
//   - `cs_color_down`: mipmap 2×2 da cor HDR com teto anti-vagalume (`SSR_MAX_RADIANCE`)
//   - `cs_hiz_init`:   nível 0 do Hi-Z (mín/máx linear do bloco `scale×scale` da profundidade cheia)
//   - `cs_hiz_down`:   nível `l` a partir de `l - 1` (2×2)
//   - `cs_ssr_trace`:  traço Hi-Z por pixel na resolução do SSR (`1/2` na prévia, `1/1` na captura)
//   - `cs_ssr_resolve`: filtro bilateral 3×3 + reprojeção temporal via velocidade com AABB clamp

const SSR_LOCAL_SIZE: u32 = 8u;
// fonte: calibre W51 — espessura mínima do Hi-Z (espelho de `params.rs::SSR_THICKNESS_BASE_M`).
const SSR_THICKNESS_BASE_M: f32 = 0.06;
// fonte: calibre W51 — espessura por profundidade linear (`params.rs::SSR_THICKNESS_PER_DEPTH`).
const SSR_THICKNESS_PER_DEPTH: f32 = 0.015;
// fonte: calibre W51 — deslocamento normal da origem (`params.rs::SSR_ORIGIN_OFFSET_M`).
const SSR_ORIGIN_OFFSET_M: f32 = 0.008;
// fonte: calibre W51 — deslocamento normal por profundidade (`params.rs::SSR_ORIGIN_OFFSET_PER_DEPTH`).
const SSR_ORIGIN_OFFSET_PER_DEPTH: f32 = 0.0015;
// fonte: calibre W51 — início do fade por rugosidade (`params.rs::SSR_ROUGH_FADE_START`).
const SSR_ROUGH_FADE_START: f32 = 0.36;
// fonte: calibre W51 — teto de rugosidade do SSR (`params.rs::SSR_MAX_ROUGHNESS`).
const SSR_MAX_ROUGHNESS: f32 = 0.54;
// fonte: calibre W51 — margem de fade nas bordas da tela (`params.rs::SSR_EDGE_FADE`).
const SSR_EDGE_FADE: f32 = 0.08;
// fonte: calibre W51 — teto por amostra de cor HDR (`params.rs::SSR_MAX_RADIANCE`).
const SSR_MAX_RADIANCE: f32 = 32.0;

const SSR_FAR_LINEAR_M: f32 = 1.0e30;
const SSR_BIG: f32 = 1.0e30;
const SSR_EPS_U: f32 = 1.0e-5;
const SSR_TAU: f32 = 6.28318530717959;

struct SsrFrame {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    // (depth_a, depth_b, near, far)
    depth_ab: vec4<f32>,
    // (full_w, full_h, 1/full_w, 1/full_h)
    full_screen: vec4<f32>,
    // (trace_w, trace_h, 1/trace_w, 1/trace_h)
    trace_screen: vec4<f32>,
    // (jitter.x, jitter.y, 0, 0) em NDC
    jitter: vec4<f32>,
    // (scale, max_steps, max_hiz_level, frame_seed)
    counts: vec4<u32>,
    // (raios_por_pixel, 0, 0, 0): W62, 4 na captura e 1 na prévia
    counts2: vec4<u32>,
    // (max_distance_m, max_roughness, temporal_alpha, max_color_mip)
    params: vec4<f32>,
    mirror_point: vec4<f32>,
    mirror_normal: vec4<f32>,
};

@group(0) @binding(0) var<uniform> ssr: SsrFrame;

// `cs_color_down`
@group(1) @binding(0) var color_src: texture_2d<f32>;
@group(1) @binding(1) var color_dst: texture_storage_2d<rgba16float, write>;

// `cs_hiz_init` / `cs_hiz_down`
@group(1) @binding(0) var hiz_depth: texture_depth_2d;
@group(1) @binding(1) var hiz_dst: texture_storage_2d<rgba32float, write>;
@group(1) @binding(2) var hiz_src: texture_2d<f32>;

// `cs_ssr_trace`
@group(1) @binding(0) var trace_depth_full: texture_depth_2d;
@group(1) @binding(1) var trace_normal_rough: texture_2d<f32>;
@group(1) @binding(2) var trace_hiz: texture_2d<f32>;
@group(1) @binding(3) var trace_color_pyr: texture_2d<f32>;
@group(1) @binding(4) var trace_color_sampler: sampler;
@group(1) @binding(5) var ssr_raw_dst: texture_storage_2d<rgba16float, write>;

// `cs_ssr_resolve`
@group(1) @binding(0) var resolve_raw: texture_2d<f32>;
@group(1) @binding(1) var resolve_history: texture_2d<f32>;
@group(1) @binding(2) var resolve_depth_full: texture_depth_2d;
@group(1) @binding(3) var resolve_normal_rough: texture_2d<f32>;
@group(1) @binding(4) var resolve_velocity: texture_2d<f32>;
@group(1) @binding(5) var ssr_resolved_dst: texture_storage_2d<rgba16float, write>;

fn linear_depth(raw: f32) -> f32 {
    if (raw <= 0.0) {
        return SSR_FAR_LINEAR_M;
    }
    let denom = raw - ssr.depth_ab.y;
    if (abs(denom) < 1e-8) {
        return SSR_FAR_LINEAR_M;
    }
    return -ssr.depth_ab.x / denom;
}

fn world_from_full_pixel(q: vec2<i32>, raw: f32) -> vec3<f32> {
    let uv = (vec2<f32>(q) + vec2<f32>(0.5)) * ssr.full_screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - ssr.jitter.xy;
    let w = ssr.inv_view_proj * vec4<f32>(ndc, raw, 1.0);
    return w.xyz / w.w;
}

fn trace_px(c: vec4<f32>) -> vec2<f32> {
    let ndc = c.xy / c.w;
    return vec2<f32>((ndc.x * 0.5 + 0.5) * ssr.trace_screen.x, (0.5 - ndc.y * 0.5) * ssr.trace_screen.y);
}

fn depth_at_u(w0: f32, w1: f32, u: f32) -> f32 {
    return 1.0 / ((1.0 - u) / w0 + u / w1);
}

fn thickness_at(z: f32) -> f32 {
    return SSR_THICKNESS_BASE_M + SSR_THICKNESS_PER_DEPTH * z;
}

fn ssr_edge_fade(uv: vec2<f32>) -> f32 {
    let m = SSR_EDGE_FADE;
    let d = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    return smoothstep(0.0, m, d);
}

fn ssr_back_fade(view_dot_refl: f32) -> f32 {
    return clamp(smoothstep(0.85, 0.45, view_dot_refl), 0.0, 1.0);
}

fn ssr_roughness_weight(roughness: f32) -> f32 {
    if (roughness >= SSR_MAX_ROUGHNESS) {
        return 0.0;
    }
    if (roughness <= SSR_ROUGH_FADE_START) {
        return 1.0;
    }
    return 1.0 - smoothstep(SSR_ROUGH_FADE_START, SSR_MAX_ROUGHNESS, roughness);
}

fn ign(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y));
}

// Ligeiro espalhamento no cone GGX para superfícies semibrilhantes/rugosas (0 jitter quando r <= 0,06).
// `seed` é a semente do raio (W62: a mesma da amostra na prévia; a amostra + o índice do raio na
// captura, que lança `ssr.counts2.x` raios por pixel).
fn sample_glossy_dir(q: vec2<i32>, n: vec3<f32>, r_ideal: vec3<f32>, roughness: f32, seed: u32) -> vec3<f32> {
    let spread = smoothstep(0.06, 0.55, roughness);
    if (spread <= 1e-4) {
        return r_ideal;
    }
    let g = ign(vec2<f32>(q));
    let s = f32(seed) * 0.6180339887;
    let u1 = fract(g + s);
    let u2 = fract(g * 0.5 + 0.37 + s * 0.3819660113);
    let phi = SSR_TAU * u2;
    let sin_t = sin(phi);
    let cos_t = cos(phi);
    let up = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(r_ideal.z) > 0.99);
    let tx = normalize(cross(up, r_ideal));
    let ty = cross(r_ideal, tx);
    let cone_tan = roughness * roughness * 0.45 * spread * sqrt(u1);
    let d = normalize(r_ideal + (tx * cos_t + ty * sin_t) * cone_tan);
    return select(r_ideal, d, dot(d, n) > 0.04);
}

fn trace_ssr_hiz(origin: vec3<f32>, dir: vec3<f32>) -> vec4<f32> {
    let near_w = max(ssr.depth_ab.z, 1e-3);
    let p1 = origin + dir * ssr.params.x;
    var c0 = ssr.view_proj * vec4<f32>(origin, 1.0);
    var c1 = ssr.view_proj * vec4<f32>(p1, 1.0);
    if (c0.w <= near_w) {
        return vec4<f32>(0.0);
    }
    if (c1.w < near_w) {
        let t = (c0.w - near_w) / (c0.w - c1.w);
        c1 = mix(c0, c1, t);
    }
    let s0 = trace_px(c0);
    let s1 = trace_px(c1);
    let w0 = c0.w;
    let w1 = c1.w;
    let d = s1 - s0;
    let start_px = vec2<i32>(floor(s0));
    let max_level = i32(ssr.counts.z);
    var level = min(2, max_level);
    var u = 0.0;
    var steps = 0u;
    let screen_size = ssr.trace_screen.xy;
    let full_dims = vec2<i32>(ssr.full_screen.xy) - vec2<i32>(1);
    let scale = i32(ssr.counts.x);

    loop {
        if (steps >= ssr.counts.y || u >= 1.0) {
            break;
        }
        steps = steps + 1u;
        let p = s0 + d * u;
        if (p.x < 0.0 || p.y < 0.0 || p.x >= screen_size.x || p.y >= screen_size.y) {
            break;
        }
        let pe = s0 + d * min(u + SSR_EPS_U, 1.0);
        let cell_px = f32(1u << u32(level));
        let dims = vec2<i32>(textureDimensions(trace_hiz, level));
        let cc = clamp(vec2<i32>(floor(pe / cell_px)), vec2<i32>(0), dims - vec2<i32>(1));
        let ccf = vec2<f32>(cc);
        var ux = SSR_BIG;
        if (d.x > 0.0) {
            ux = ((ccf.x + 1.0) * cell_px - s0.x) / d.x;
        } else if (d.x < 0.0) {
            ux = (ccf.x * cell_px - s0.x) / d.x;
        }
        var uy = SSR_BIG;
        if (d.y > 0.0) {
            uy = ((ccf.y + 1.0) * cell_px - s0.y) / d.y;
        } else if (d.y < 0.0) {
            uy = (ccf.y * cell_px - s0.y) / d.y;
        }
        let un = min(max(min(min(ux, uy), 1.0), u + SSR_EPS_U), 1.0);
        let za = depth_at_u(w0, w1, u);
        let zb = depth_at_u(w0, w1, un);
        let zmin = min(za, zb);
        let zmax = max(za, zb);
        let hz = textureLoad(trace_hiz, cc, level).rg;
        let overlap = zmax >= hz.r && zmin <= hz.g + thickness_at(hz.g);
        if (overlap) {
            if (level > 0) {
                level = level - 1;
                continue;
            }
            if (all(cc == start_px) || hz.g >= SSR_FAR_LINEAR_M * 0.5) {
                u = un;
                continue;
            }
            let hit_full = min(cc * scale, full_dims);
            let nh = textureLoad(trace_normal_rough, hit_full, 0).xyz;
            // Rejeita backface quando o raio atravessa por trás de uma parede fina.
            if (dot(dir, nh) >= 0.08) {
                u = un;
                continue;
            }
            let hit_uv = (vec2<f32>(cc) + vec2<f32>(0.5)) * ssr.trace_screen.zw;
            let hit_dist = length(world_from_full_pixel(hit_full, textureLoad(trace_depth_full, hit_full, 0)) - origin);
            return vec4<f32>(hit_uv, hit_dist, 1.0);
        }
        u = un;
        if (level < max_level) {
            level = level + 1;
        }
    }
    return vec4<f32>(0.0);
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_color_down(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(color_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let src_dims = vec2<i32>(textureDimensions(color_src)) - vec2<i32>(1);
    let base = vec2<i32>(gid.xy) * 2;
    var sum = vec3<f32>(0.0);
    for (var dy = 0; dy < 2; dy = dy + 1) {
        for (var dx = 0; dx < 2; dx = dx + 1) {
            let c = min(base + vec2<i32>(dx, dy), src_dims);
            let tap = clamp(textureLoad(color_src, c, 0).rgb, vec3<f32>(0.0), vec3<f32>(SSR_MAX_RADIANCE));
            sum = sum + tap;
        }
    }
    textureStore(color_dst, vec2<i32>(gid.xy), vec4<f32>(sum * 0.25, 1.0));
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_hiz_init(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(hiz_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    let scale = max(i32(ssr.counts.x), 1);
    let full_dims = vec2<i32>(textureDimensions(hiz_depth)) - vec2<i32>(1);
    let base = q * scale;
    var mn = SSR_FAR_LINEAR_M;
    var mx = 0.0;
    var found = false;
    for (var dy = 0; dy < scale; dy = dy + 1) {
        for (var dx = 0; dx < scale; dx = dx + 1) {
            let c = min(base + vec2<i32>(dx, dy), full_dims);
            let raw = textureLoad(hiz_depth, c, 0);
            if (raw > 0.0) {
                let lin = linear_depth(raw);
                mn = min(mn, lin);
                mx = max(mx, lin);
                found = true;
            }
        }
    }
    if (!found) {
        mn = SSR_FAR_LINEAR_M;
        mx = SSR_FAR_LINEAR_M;
    }
    textureStore(hiz_dst, q, vec4<f32>(mn, mx, 0.0, 0.0));
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_hiz_down(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(hiz_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let src_dims = vec2<i32>(textureDimensions(hiz_src)) - vec2<i32>(1);
    let base = vec2<i32>(gid.xy) * 2;
    var mn = SSR_BIG;
    var mx = 0.0;
    for (var dy = 0; dy < 2; dy = dy + 1) {
        for (var dx = 0; dx < 2; dx = dx + 1) {
            let c = min(base + vec2<i32>(dx, dy), src_dims);
            let v = textureLoad(hiz_src, c, 0).rg;
            mn = min(mn, v.r);
            mx = max(mx, v.g);
        }
    }
    textureStore(hiz_dst, vec2<i32>(gid.xy), vec4<f32>(mn, mx, 0.0, 0.0));
}

fn pick_best_full_pixel(q: vec2<i32>) -> vec2<i32> {
    let scale = max(i32(ssr.counts.x), 1);
    let full_dims = vec2<i32>(ssr.full_screen.xy) - vec2<i32>(1);
    let base = q * scale;
    if (scale <= 1) {
        return min(base, full_dims);
    }
    var best = min(base, full_dims);
    var best_r = 2.0;
    for (var dy = 0; dy < scale; dy = dy + 1) {
        for (var dx = 0; dx < scale; dx = dx + 1) {
            let c = min(base + vec2<i32>(dx, dy), full_dims);
            let raw = textureLoad(trace_depth_full, c, 0);
            if (raw <= 0.0) {
                continue;
            }
            let r = textureLoad(trace_normal_rough, c, 0).w;
            if (r < best_r) {
                best_r = r;
                best = c;
            }
        }
    }
    return best;
}

// Um raio glossy do pixel: devolve `(cor · confiança, confiança)`; `(0,0)` quando não há acerto.
// W62: só a captura usa mais de um raio por pixel (a média dos raios reduz o ruído dentro da amostra).
fn trace_one_ssr(
    q: vec2<i32>,
    n: vec3<f32>,
    r_ideal: vec3<f32>,
    roughness: f32,
    origin: vec3<f32>,
    back: f32,
    seed: u32,
) -> vec4<f32> {
    let dir = sample_glossy_dir(q, n, r_ideal, roughness, seed);
    let hit = trace_ssr_hiz(origin, dir);
    if (hit.w <= 0.5) {
        return vec4<f32>(0.0);
    }
    let hit_dist = hit.z;
    let dist_fade = clamp(1.0 - smoothstep(ssr.params.x * 0.65, ssr.params.x, hit_dist), 0.0, 1.0);
    let edge = ssr_edge_fade(hit.xy);
    let rough_w = ssr_roughness_weight(roughness);
    let conf = clamp(edge * back * dist_fade * rough_w, 0.0, 1.0);
    if (conf <= 1e-4) {
        return vec4<f32>(0.0);
    }
    let max_mip = ssr.params.w;
    let dist_scale = clamp(0.35 + 0.12 * hit_dist, 0.35, 1.8);
    let mip = clamp(sqrt(roughness) * max_mip * dist_scale, 0.0, max_mip);
    let sampled = clamp(
        textureSampleLevel(trace_color_pyr, trace_color_sampler, hit.xy, mip).rgb,
        vec3<f32>(0.0),
        vec3<f32>(SSR_MAX_RADIANCE),
    );
    return vec4<f32>(sampled * conf, conf);
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_ssr_trace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(ssr_raw_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    let full_c = pick_best_full_pixel(q);
    let raw = textureLoad(trace_depth_full, full_c, 0);
    if (raw <= 0.0) {
        textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
        return;
    }
    let nr = textureLoad(trace_normal_rough, full_c, 0);
    let roughness = nr.w;
    if (roughness >= ssr.params.y || length(nr.xyz) < 1e-6) {
        textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
        return;
    }
    let n = normalize(nr.xyz);
    let lin = linear_depth(raw);
    let world = world_from_full_pixel(full_c, raw);
    let view = normalize(ssr.camera_pos.xyz - world);
    let r_ideal = reflect(-view, n);
    let back = ssr_back_fade(dot(view, r_ideal));
    if (back <= 1e-4) {
        textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
        return;
    }
    let origin = world + n * (SSR_ORIGIN_OFFSET_M + SSR_ORIGIN_OFFSET_PER_DEPTH * lin);
    let rays = max(ssr.counts2.x, 1u);
    if (rays <= 1u) {
        // Prévia: caminho idêntico ao da W51 (1 raio, mesma semente e mesma saída).
        let dir = sample_glossy_dir(q, n, r_ideal, roughness, ssr.counts.w);
        let hit = trace_ssr_hiz(origin, dir);
        if (hit.w <= 0.5) {
            textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
            return;
        }
        let hit_dist = hit.z;
        let dist_fade = clamp(1.0 - smoothstep(ssr.params.x * 0.65, ssr.params.x, hit_dist), 0.0, 1.0);
        let edge = ssr_edge_fade(hit.xy);
        let rough_w = ssr_roughness_weight(roughness);
        let conf = clamp(edge * back * dist_fade * rough_w, 0.0, 1.0);
        if (conf <= 1e-4) {
            textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
            return;
        }
        let max_mip = ssr.params.w;
        let dist_scale = clamp(0.35 + 0.12 * hit_dist, 0.35, 1.8);
        let mip = clamp(sqrt(roughness) * max_mip * dist_scale, 0.0, max_mip);
        let sampled = clamp(
            textureSampleLevel(trace_color_pyr, trace_color_sampler, hit.xy, mip).rgb,
            vec3<f32>(0.0),
            vec3<f32>(SSR_MAX_RADIANCE),
        );
        textureStore(ssr_raw_dst, q, vec4<f32>(sampled, conf));
        return;
    }
    // Captura (W62): `rays` raios com sementes decorrelacionadas; média ponderada pela confiança.
    var sum = vec3<f32>(0.0);
    var weight = 0.0;
    var best = 0.0;
    for (var k = 0u; k < rays; k = k + 1u) {
        let one = trace_one_ssr(q, n, r_ideal, roughness, origin, back, ssr.counts.w + k * 2654435761u);
        sum = sum + one.rgb;
        weight = weight + one.w;
        best = max(best, one.w);
    }
    if (weight <= 1e-4) {
        textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
        return;
    }
    textureStore(ssr_raw_dst, q, vec4<f32>(sum / weight, best));
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_ssr_resolve(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(ssr_resolved_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    let scale = max(i32(ssr.counts.x), 1);
    let full_dims = vec2<i32>(ssr.full_screen.xy) - vec2<i32>(1);
    let max_q = vec2<i32>(dims) - vec2<i32>(1);
    let full_c = min(q * scale, full_dims);
    let raw = textureLoad(resolve_depth_full, full_c, 0);
    let nr = textureLoad(resolve_normal_rough, full_c, 0);
    if (raw <= 0.0 || nr.w >= ssr.params.y || length(nr.xyz) < 1e-6) {
        textureStore(ssr_resolved_dst, q, vec4<f32>(0.0));
        return;
    }
    let lin = linear_depth(raw);
    let n = normalize(nr.xyz);
    let roughness = nr.w;

    var sum = vec4<f32>(0.0);
    var wsum = 0.0;
    var box_min = vec4<f32>(1e9);
    var box_max = vec4<f32>(-1e9);
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            let nq = clamp(q + vec2<i32>(dx, dy), vec2<i32>(0), max_q);
            let nfc = min(nq * scale, full_dims);
            let nraw = textureLoad(resolve_depth_full, nfc, 0);
            let nnr = textureLoad(resolve_normal_rough, nfc, 0);
            let tap = textureLoad(resolve_raw, nq, 0);
            box_min = min(box_min, tap);
            box_max = max(box_max, tap);
            if (nraw <= 0.0 || length(nnr.xyz) < 1e-6) {
                continue;
            }
            let nlin = linear_depth(nraw);
            let dz = abs(nlin - lin) / max(lin, 0.25);
            let dn = pow(max(dot(n, normalize(nnr.xyz)), 0.0), 8.0);
            let dr = abs(nnr.w - roughness);
            let w = exp(-dz * 12.0 - dr * 8.0) * dn;
            sum = sum + tap * w;
            wsum = wsum + w;
        }
    }
    let spatial = select(textureLoad(resolve_raw, q, 0), sum / wsum, wsum > 1e-5);

    let alpha = ssr.params.z;
    if (alpha <= 0.0) {
        textureStore(ssr_resolved_dst, q, spatial);
        return;
    }
    let vel = textureLoad(resolve_velocity, full_c, 0).xy;
    let cur_uv = (vec2<f32>(q) + vec2<f32>(0.5)) * ssr.trace_screen.zw;
    let prev_uv = cur_uv - vel;
    if (any(prev_uv < vec2<f32>(0.0)) || any(prev_uv > vec2<f32>(1.0))) {
        textureStore(ssr_resolved_dst, q, spatial);
        return;
    }
    let pq = clamp(vec2<i32>(floor(prev_uv * ssr.trace_screen.xy)), vec2<i32>(0), max_q);
    let hist = clamp(textureLoad(resolve_history, pq, 0), box_min, box_max);
    let out = mix(hist, spatial, alpha);
    textureStore(ssr_resolved_dst, q, out);
}
