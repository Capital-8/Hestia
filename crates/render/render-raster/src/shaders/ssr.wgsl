// SSR hierárquico em espaço de tela (W51 / G-reflexos): pirâmide de cor HDR com filtro tent + Karis,
// Hi-Z mín/máx, traço de raio refletido com verificação em resolução cheia e filtro bilateral + temporal.
//
// Pontos de entrada compute (`8×8`):
//   - `cs_color_down`: mipmap tent 5-taps com supressão de vagalumes Karis (`SSR_MAX_RADIANCE`)
//   - `cs_hiz_init`:   nível 0 do Hi-Z (mín/máx linear do bloco `scale×scale` da profundidade cheia)
//   - `cs_hiz_down`:   nível `l` a partir de `l - 1` (2×2)
//   - `cs_ssr_trace`:  traço Hi-Z por pixel na resolução do SSR (`1/2` na prévia, `1/1` na captura)
//   - `cs_ssr_resolve`: filtro bilateral 3×3 sem vazamento de borda + reprojeção bilinear com variance clamp

const SSR_LOCAL_SIZE: u32 = 8u;
// fonte: calibre G-reflexos — fração do alcance máximo onde começa o fade de distância (`params.rs::SSR_DIST_FADE_START`).
const SSR_DIST_FADE_START: f32 = 0.60;
// fonte: calibre G-reflexos — espessura mínima do Hi-Z (espelho de `params.rs::SSR_THICKNESS_BASE_M`).
const SSR_THICKNESS_BASE_M: f32 = 0.04;
// fonte: calibre G-reflexos — espessura por profundidade linear (`params.rs::SSR_THICKNESS_PER_DEPTH`).
const SSR_THICKNESS_PER_DEPTH: f32 = 0.012;
// fonte: calibre G-reflexos — fração da espessura onde começa o fade de penetração (`params.rs::SSR_THICKNESS_FADE_START`).
const SSR_THICKNESS_FADE_START: f32 = 0.40;
// fonte: calibre W51 — deslocamento normal da origem (`params.rs::SSR_ORIGIN_OFFSET_M`).
const SSR_ORIGIN_OFFSET_M: f32 = 0.008;
// fonte: calibre W51 — deslocamento normal por profundidade (`params.rs::SSR_ORIGIN_OFFSET_PER_DEPTH`).
const SSR_ORIGIN_OFFSET_PER_DEPTH: f32 = 0.0015;
// fonte: calibre G-reflexos — altura mínima ao longo da normal para rejeitar auto-acerto coplanar (`params.rs::SSR_COPLANAR_MIN_HEIGHT_M`).
const SSR_COPLANAR_MIN_HEIGHT_M: f32 = 0.004;
// fonte: calibre G-reflexos — início do fade por rugosidade (`params.rs::SSR_ROUGH_FADE_START`).
const SSR_ROUGH_FADE_START: f32 = 0.38;
// fonte: calibre G-reflexos — teto de rugosidade do SSR (`params.rs::SSR_MAX_ROUGHNESS`).
const SSR_MAX_ROUGHNESS: f32 = 0.59;
// fonte: calibre G-reflexos — margem de fade nas bordas da tela (`params.rs::SSR_EDGE_FADE`).
const SSR_EDGE_FADE: f32 = 0.14;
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
    // (max_distance_m, max_roughness, temporal_alpha, max_color_mip)
    params: vec4<f32>,
    mirror_point: vec4<f32>,
    mirror_normal: vec4<f32>,
};

@group(0) @binding(0) var<uniform> ssr: SsrFrame;

// `cs_color_down`
@group(1) @binding(0) var color_src: texture_2d<f32>;
@group(1) @binding(1) var color_dst: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var color_sampler: sampler;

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
@group(1) @binding(6) var trace_ext: texture_2d<f32>;

// `cs_ssr_resolve`
@group(1) @binding(0) var resolve_raw: texture_2d<f32>;
@group(1) @binding(1) var resolve_history: texture_2d<f32>;
@group(1) @binding(2) var resolve_depth_full: texture_depth_2d;
@group(1) @binding(3) var resolve_normal_rough: texture_2d<f32>;
@group(1) @binding(4) var resolve_velocity: texture_2d<f32>;
@group(1) @binding(5) var ssr_resolved_dst: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var resolve_sampler: sampler;
@group(1) @binding(7) var resolve_ext: texture_2d<f32>;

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
    let fx = smoothstep(0.0, m, min(uv.x, 1.0 - uv.x));
    let fy = smoothstep(0.0, m, min(uv.y, 1.0 - uv.y));
    return fx * fy;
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

fn ssr_distance_fade(hit_dist: f32, max_dist: f32) -> f32 {
    let start = max_dist * SSR_DIST_FADE_START;
    return clamp(1.0 - smoothstep(start, max_dist, hit_dist), 0.0, 1.0);
}

fn ssr_thickness_fade(penetration: f32, thick: f32) -> f32 {
    if (penetration >= thick) {
        return 0.0;
    }
    let start = thick * SSR_THICKNESS_FADE_START;
    return clamp(1.0 - smoothstep(start, thick, max(penetration, 0.0)), 0.0, 1.0);
}

fn ssr_cone_mip(roughness: f32, hit_dist: f32, max_mip: f32) -> f32 {
    let r = clamp(roughness, 0.0, 1.0);
    let d = max(hit_dist, 0.0);
    let lobe = r * r * 14.0 + r * 0.6;
    return clamp(log2(1.0 + d * lobe), 0.0, max_mip);
}

fn effective_roughness(nr_w: f32, ext: vec4<f32>) -> f32 {
    if (ext.r > 0.05) {
        return min(nr_w, ext.g * ext.g);
    }
    return nr_w;
}

fn ign(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y));
}

// Espalhamento controlado no cone GGX: quase zero na prévia (1 raio/px sem ruído; o cone usa a pirâmide tent)
// e espalhamento moderado na captura still (16 amostras acumuladas).
fn sample_glossy_dir(q: vec2<i32>, n: vec3<f32>, r_ideal: vec3<f32>, roughness: f32) -> vec3<f32> {
    let spread = smoothstep(0.12, 0.59, roughness);
    if (spread <= 1e-4) {
        return r_ideal;
    }
    let is_still_capture = ssr.counts.x == 1u && ssr.params.z <= 0.0;
    let scale_cone = select(0.06, 0.16, is_still_capture);
    let g = ign(vec2<f32>(q));
    let seed = f32(ssr.counts.w) * 0.6180339887;
    let u1 = fract(g + seed);
    let u2 = fract(g * 0.5 + 0.37 + seed * 0.3819660113);
    let phi = SSR_TAU * u2;
    let sin_t = sin(phi);
    let cos_t = cos(phi);
    let up = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(r_ideal.z) > 0.99);
    let tx = normalize(cross(up, r_ideal));
    let ty = cross(r_ideal, tx);
    let cone_tan = roughness * roughness * scale_cone * spread * sqrt(u1);
    let d = normalize(r_ideal + (tx * cos_t + ty * sin_t) * cone_tan);
    return select(r_ideal, d, dot(d, n) > 0.04);
}

fn verify_full_hit(
    world_origin: vec3<f32>,
    n_origin: vec3<f32>,
    dir: vec3<f32>,
    s0: vec2<f32>,
    d: vec2<f32>,
    w0: f32,
    w1: f32,
    u_a: f32,
    u_b: f32,
    u_test: f32,
    scale: i32,
    full_dims: vec2<i32>,
) -> vec4<f32> {
    let p_trace = s0 + d * u_test;
    var hit_full = clamp(vec2<i32>(floor(p_trace * f32(scale))), vec2<i32>(0), full_dims);
    var raw_h = textureLoad(trace_depth_full, hit_full, 0);
    if (raw_h <= 0.0) {
        return vec4<f32>(0.0);
    }
    var z_scene = linear_depth(raw_h);
    let za = depth_at_u(w0, w1, u_a);
    let zb = depth_at_u(w0, w1, u_b);
    let zmin = min(za, zb);
    let zmax = max(za, zb);
    var thick = thickness_at(z_scene);
    if (zmax < z_scene - 0.002 * z_scene || zmin > z_scene + thick) {
        return vec4<f32>(0.0);
    }
    // Refinamento linear da travessia dentro da célula quando o raio cruza a profundidade da cena.
    var u_hit = u_test;
    let span = zb - za;
    if (abs(span) > 1e-5 && z_scene >= zmin && z_scene <= zmax) {
        let u_ref = mix(u_a, u_b, clamp((z_scene - za) / span, 0.0, 1.0));
        let ref_full = clamp(vec2<i32>(floor((s0 + d * u_ref) * f32(scale))), vec2<i32>(0), full_dims);
        let ref_raw = textureLoad(trace_depth_full, ref_full, 0);
        if (ref_raw > 0.0) {
            let ref_z = linear_depth(ref_raw);
            let ref_thick = thickness_at(ref_z);
            if (zmax >= ref_z - 0.002 * ref_z && zmin <= ref_z + ref_thick) {
                hit_full = ref_full;
                raw_h = ref_raw;
                z_scene = ref_z;
                thick = ref_thick;
                u_hit = u_ref;
            }
        }
    }
    let nh_raw = textureLoad(trace_normal_rough, hit_full, 0).xyz;
    if (length(nh_raw) < 1e-6) {
        return vec4<f32>(0.0);
    }
    let nh = normalize(nh_raw);
    // Rejeita backface quando o raio atravessa por trás de uma parede ou móvel fino.
    if (dot(dir, nh) >= 0.15) {
        return vec4<f32>(0.0);
    }
    let hit_world = world_from_full_pixel(hit_full, raw_h);
    // Rejeita auto-interseção coplanar no próprio plano de origem (piso/bancada), preservando contato em quinas.
    if (dot(hit_world - world_origin, n_origin) <= SSR_COPLANAR_MIN_HEIGHT_M) {
        return vec4<f32>(0.0);
    }
    let z_ray = depth_at_u(w0, w1, u_hit);
    let penetration = max(z_ray - z_scene, 0.0);
    let thick_conf = ssr_thickness_fade(penetration, thick);
    if (thick_conf <= 1e-4) {
        return vec4<f32>(0.0);
    }
    let hit_uv = (vec2<f32>(hit_full) + vec2<f32>(0.5)) * ssr.full_screen.zw;
    let hit_dist = length(hit_world - world_origin);
    return vec4<f32>(hit_uv, hit_dist, thick_conf);
}

fn trace_ssr_hiz(world_origin: vec3<f32>, n_origin: vec3<f32>, origin: vec3<f32>, dir: vec3<f32>) -> vec4<f32> {
    let near_w = max(ssr.depth_ab.z, 1e-3);
    let p1 = origin + dir * ssr.params.x;
    var c0 = ssr.view_proj * vec4<f32>(origin, 1.0);
    var c1 = ssr.view_proj * vec4<f32>(p1, 1.0);
    if (c0.w <= near_w) {
        return vec4<f32>(0.0);
    }
    if (c1.w < near_w) {
        let t = (c0.w - near_w) / max(c0.w - c1.w, 1e-6);
        c1 = mix(c0, c1, t);
    }
    let s0 = trace_px(c0);
    let s1 = trace_px(c1);
    let w0 = c0.w;
    let w1 = c1.w;
    let d = s1 - s0;
    if (dot(d, d) < 1e-4) {
        return vec4<f32>(0.0);
    }
    let screen_size = ssr.trace_screen.xy;
    var u_end = 1.0;
    if (d.x > 1e-6) {
        u_end = min(u_end, (screen_size.x - s0.x) / d.x);
    } else if (d.x < -1e-6) {
        u_end = min(u_end, -s0.x / d.x);
    }
    if (d.y > 1e-6) {
        u_end = min(u_end, (screen_size.y - s0.y) / d.y);
    } else if (d.y < -1e-6) {
        u_end = min(u_end, -s0.y / d.y);
    }
    if (u_end <= 1e-5) {
        return vec4<f32>(0.0);
    }

    let start_px = vec2<i32>(floor(s0));
    let max_level = i32(ssr.counts.z);
    // Começa no nível 0 para nunca pular o contato imediato a 1–2 px da base dos móveis.
    var level = 0;
    var u = 0.0;
    var steps = 0u;
    let full_dims = vec2<i32>(ssr.full_screen.xy) - vec2<i32>(1);
    let scale = max(i32(ssr.counts.x), 1);

    loop {
        if (steps >= ssr.counts.y || u >= u_end) {
            break;
        }
        steps = steps + 1u;
        let p = s0 + d * u;
        if (p.x < -0.5 || p.y < -0.5 || p.x >= screen_size.x + 0.5 || p.y >= screen_size.y + 0.5) {
            break;
        }
        let pe = s0 + d * min(u + SSR_EPS_U, u_end);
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
        let un = min(max(min(min(ux, uy), u_end), u + SSR_EPS_U), u_end);
        let hz = textureLoad(trace_hiz, cc, level).rg;
        if (hz.r >= SSR_FAR_LINEAR_M * 0.5) {
            u = un;
            if (level < max_level) {
                level = level + 1;
            }
            continue;
        }
        let za = depth_at_u(w0, w1, u);
        let zb = depth_at_u(w0, w1, un);
        let zmin = min(za, zb);
        let zmax = max(za, zb);
        let overlap = zmax >= hz.r && zmin <= hz.g + thickness_at(hz.g);
        if (overlap) {
            if (level > 0) {
                level = level - 1;
                continue;
            }
            if (all(cc == start_px)) {
                u = un;
                continue;
            }
            var hit = verify_full_hit(world_origin, n_origin, dir, s0, d, w0, w1, u, un, 0.5 * (u + un), scale, full_dims);
            if (hit.w > 0.0) {
                return hit;
            }
            if (scale > 1) {
                hit = verify_full_hit(world_origin, n_origin, dir, s0, d, w0, w1, u, un, mix(u, un, 0.8), scale, full_dims);
                if (hit.w > 0.0) {
                    return hit;
                }
            }
        }
        u = un;
        if (level < max_level) {
            level = level + 1;
        }
    }
    return vec4<f32>(0.0);
}

fn luma_karis_weight(c: vec3<f32>) -> f32 {
    let l = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
    return 1.0 / (1.0 + max(l, 0.0));
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_color_down(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(color_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let inv_src = 1.0 / vec2<f32>(textureDimensions(color_src));
    let uv = (vec2<f32>(gid.xy) + vec2<f32>(0.5)) / vec2<f32>(dims);
    let o = inv_src * 0.75;
    let c0 = clamp(textureSampleLevel(color_src, color_sampler, uv, 0.0).rgb, vec3<f32>(0.0), vec3<f32>(SSR_MAX_RADIANCE));
    let c1 = clamp(textureSampleLevel(color_src, color_sampler, uv + vec2<f32>(-o.x, -o.y), 0.0).rgb, vec3<f32>(0.0), vec3<f32>(SSR_MAX_RADIANCE));
    let c2 = clamp(textureSampleLevel(color_src, color_sampler, uv + vec2<f32>(o.x, -o.y), 0.0).rgb, vec3<f32>(0.0), vec3<f32>(SSR_MAX_RADIANCE));
    let c3 = clamp(textureSampleLevel(color_src, color_sampler, uv + vec2<f32>(-o.x, o.y), 0.0).rgb, vec3<f32>(0.0), vec3<f32>(SSR_MAX_RADIANCE));
    let c4 = clamp(textureSampleLevel(color_src, color_sampler, uv + vec2<f32>(o.x, o.y), 0.0).rgb, vec3<f32>(0.0), vec3<f32>(SSR_MAX_RADIANCE));

    let w0 = 0.40 * luma_karis_weight(c0);
    let w1 = 0.15 * luma_karis_weight(c1);
    let w2 = 0.15 * luma_karis_weight(c2);
    let w3 = 0.15 * luma_karis_weight(c3);
    let w4 = 0.15 * luma_karis_weight(c4);
    let wsum = max(w0 + w1 + w2 + w3 + w4, 1e-5);
    let filtered = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4) / wsum;
    textureStore(color_dst, vec2<i32>(gid.xy), vec4<f32>(filtered, 1.0));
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

fn pick_best_trace_pixel(q: vec2<i32>) -> vec2<i32> {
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
            let nr = textureLoad(trace_normal_rough, c, 0);
            let ext = textureLoad(trace_ext, c, 0);
            let r = effective_roughness(nr.w, ext);
            if (r < best_r) {
                best_r = r;
                best = c;
            }
        }
    }
    return best;
}

fn pick_best_resolve_pixel(q: vec2<i32>) -> vec2<i32> {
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
            let raw = textureLoad(resolve_depth_full, c, 0);
            if (raw <= 0.0) {
                continue;
            }
            let nr = textureLoad(resolve_normal_rough, c, 0);
            let ext = textureLoad(resolve_ext, c, 0);
            let r = effective_roughness(nr.w, ext);
            if (r < best_r) {
                best_r = r;
                best = c;
            }
        }
    }
    return best;
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_ssr_trace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(ssr_raw_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    let full_c = pick_best_trace_pixel(q);
    let raw = textureLoad(trace_depth_full, full_c, 0);
    if (raw <= 0.0) {
        textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
        return;
    }
    let nr = textureLoad(trace_normal_rough, full_c, 0);
    let ext = textureLoad(trace_ext, full_c, 0);
    let roughness = effective_roughness(nr.w, ext);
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
    let dir = sample_glossy_dir(q, n, r_ideal, roughness);
    let origin = world + n * (SSR_ORIGIN_OFFSET_M + SSR_ORIGIN_OFFSET_PER_DEPTH * lin);
    let hit = trace_ssr_hiz(world, n, origin, dir);
    if (hit.w <= 1e-4) {
        textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
        return;
    }
    let hit_dist = hit.z;
    let dist_fade = ssr_distance_fade(hit_dist, ssr.params.x);
    let edge = ssr_edge_fade(hit.xy);
    let rough_w = ssr_roughness_weight(roughness);
    let conf = clamp(edge * back * dist_fade * rough_w * hit.w, 0.0, 1.0);
    if (conf <= 1e-4) {
        textureStore(ssr_raw_dst, q, vec4<f32>(0.0));
        return;
    }
    let mip = ssr_cone_mip(roughness, hit_dist, ssr.params.w);
    let sampled = clamp(
        textureSampleLevel(trace_color_pyr, trace_color_sampler, hit.xy, mip).rgb,
        vec3<f32>(0.0),
        vec3<f32>(SSR_MAX_RADIANCE),
    );
    textureStore(ssr_raw_dst, q, vec4<f32>(sampled, conf));
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_ssr_resolve(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(ssr_resolved_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    let max_q = vec2<i32>(dims) - vec2<i32>(1);
    let full_c = pick_best_resolve_pixel(q);
    let raw = textureLoad(resolve_depth_full, full_c, 0);
    let nr = textureLoad(resolve_normal_rough, full_c, 0);
    let ext = textureLoad(resolve_ext, full_c, 0);
    let roughness = effective_roughness(nr.w, ext);
    if (raw <= 0.0 || roughness >= ssr.params.y || length(nr.xyz) < 1e-6) {
        textureStore(ssr_resolved_dst, q, vec4<f32>(0.0));
        return;
    }
    let lin = linear_depth(raw);
    let n = normalize(nr.xyz);

    var rgb_sum = vec3<f32>(0.0);
    var rgb_wsum = 0.0;
    var conf_sum = 0.0;
    var conf_wsum = 0.0;
    var m1 = vec3<f32>(0.0);
    var m2 = vec3<f32>(0.0);
    var moment_w = 0.0;
    var conf_min = 1.0;
    var conf_max = 0.0;

    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            let nq = clamp(q + vec2<i32>(dx, dy), vec2<i32>(0), max_q);
            let nfc = pick_best_resolve_pixel(nq);
            let nraw = textureLoad(resolve_depth_full, nfc, 0);
            let nnr = textureLoad(resolve_normal_rough, nfc, 0);
            if (nraw <= 0.0 || length(nnr.xyz) < 1e-6) {
                continue;
            }
            let next = textureLoad(resolve_ext, nfc, 0);
            let nr_eff = effective_roughness(nnr.w, next);
            let nlin = linear_depth(nraw);
            let dz = abs(nlin - lin) / max(lin, 0.25);
            let dn = pow(max(dot(n, normalize(nnr.xyz)), 0.0), 12.0);
            let dr = abs(nr_eff - roughness);
            let spatial_k = exp(-f32(dx * dx + dy * dy) * 0.35);
            let w = spatial_k * exp(-dz * 14.0 - dr * 10.0) * dn;
            if (w <= 1e-5) {
                continue;
            }
            let tap = textureLoad(resolve_raw, nq, 0);
            conf_sum = conf_sum + tap.a * w;
            conf_wsum = conf_wsum + w;
            conf_min = min(conf_min, tap.a);
            conf_max = max(conf_max, tap.a);
            if (tap.a > 1e-4) {
                let cw = w * tap.a;
                rgb_sum = rgb_sum + tap.rgb * cw;
                rgb_wsum = rgb_wsum + cw;
                m1 = m1 + tap.rgb * w;
                m2 = m2 + tap.rgb * tap.rgb * w;
                moment_w = moment_w + w;
            }
        }
    }

    let center_raw = textureLoad(resolve_raw, q, 0);
    let spatial_conf = select(center_raw.a, conf_sum / conf_wsum, conf_wsum > 1e-5);
    let spatial_rgb = select(vec3<f32>(0.0), rgb_sum / rgb_wsum, rgb_wsum > 1e-5);

    let alpha = ssr.params.z;
    if (alpha <= 0.0) {
        textureStore(ssr_resolved_dst, q, vec4<f32>(spatial_rgb, spatial_conf));
        return;
    }

    let vel = textureLoad(resolve_velocity, full_c, 0).xy;
    let cur_uv = (vec2<f32>(q) + vec2<f32>(0.5)) * ssr.trace_screen.zw;
    let prev_uv = cur_uv - vel;
    if (any(prev_uv < vec2<f32>(0.0)) || any(prev_uv > vec2<f32>(1.0))) {
        textureStore(ssr_resolved_dst, q, vec4<f32>(spatial_rgb, spatial_conf));
        return;
    }
    let hist = textureSampleLevel(resolve_history, resolve_sampler, prev_uv, 0.0);
    if (hist.a <= 1e-4) {
        textureStore(ssr_resolved_dst, q, vec4<f32>(spatial_rgb, spatial_conf * alpha));
        return;
    }
    if (rgb_wsum <= 1e-5) {
        // Sem acerto na vizinhança atual: preserva a cor do histórico enquanto a confiança decai suavemente para IBL.
        let faded_conf = mix(clamp(hist.a, conf_min, conf_max), 0.0, alpha);
        textureStore(ssr_resolved_dst, q, vec4<f32>(hist.rgb, faded_conf));
        return;
    }
    let mean = m1 / moment_w;
    let variance = max(m2 / moment_w - mean * mean, vec3<f32>(0.0));
    let sigma = sqrt(variance);
    let gamma = select(1.6, 1.15, alpha > 0.18);
    let box_lo = max(mean - sigma * gamma, vec3<f32>(0.0));
    let box_hi = min(mean + sigma * gamma, vec3<f32>(SSR_MAX_RADIANCE));
    let hist_rgb = clamp(hist.rgb, box_lo, box_hi);
    let hist_conf = clamp(hist.a, conf_min, conf_max);
    let out_rgb = mix(hist_rgb, spatial_rgb, alpha);
    let out_conf = mix(hist_conf, spatial_conf, alpha);
    textureStore(ssr_resolved_dst, q, vec4<f32>(out_rgb, out_conf));
}

// Filtro à-trous em 3 níveis (passo 1, 2, 4) sobre o SSR em rugosidade média (`0.06..0.40`).
// Espelhos (`r < 0.06`) e captura (`alpha <= 0`) passam intactos para manter nitidez máxima.
fn ssr_atrous(gid: vec3<u32>, step_px: i32) {
    let dims = textureDimensions(ssr_resolved_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    let max_q = vec2<i32>(dims) - vec2<i32>(1);
    let center = textureLoad(resolve_raw, q, 0);
    let full_c = pick_best_resolve_pixel(q);
    let raw = textureLoad(resolve_depth_full, full_c, 0);
    let nr = textureLoad(resolve_normal_rough, full_c, 0);
    let ext = textureLoad(resolve_ext, full_c, 0);
    let roughness = effective_roughness(nr.w, ext);
    if (raw <= 0.0 || roughness < 0.06 || roughness >= ssr.params.y || length(nr.xyz) < 1e-6) {
        textureStore(ssr_resolved_dst, q, center);
        return;
    }

    let rough_gain = smoothstep(0.06, 0.24, roughness);
    let lin = linear_depth(raw);
    let n = normalize(nr.xyz);
    let c_luma = dot(center.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let k1d = array<f32, 3>(0.25, 0.5, 0.25);

    var sum = center * 0.25;
    var wsum = 0.25;
    let step_f = f32(step_px);

    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            if (dx == 0 && dy == 0) {
                continue;
            }
            let nq = clamp(q + vec2<i32>(dx * step_px, dy * step_px), vec2<i32>(0), max_q);
            let nfc = pick_best_resolve_pixel(nq);
            let nraw = textureLoad(resolve_depth_full, nfc, 0);
            let nnr = textureLoad(resolve_normal_rough, nfc, 0);
            if (nraw <= 0.0 || length(nnr.xyz) < 1e-6) {
                continue;
            }
            let w_n = pow(max(dot(n, normalize(nnr.xyz)), 0.0), 16.0);
            if (w_n < 1e-4) {
                continue;
            }
            let next_ext = textureLoad(resolve_ext, nfc, 0);
            let nr_eff = effective_roughness(nnr.w, next_ext);
            let nlin = linear_depth(nraw);
            let dz = abs(nlin - lin) / max(lin, 0.25);
            let w_z = exp(-dz * (10.0 + 2.0 * step_f));
            let w_r = exp(-abs(nr_eff - roughness) * 12.0);
            let tap = textureLoad(resolve_raw, nq, 0);
            let t_luma = dot(tap.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
            let l_sigma = (0.35 * max(c_luma, 0.15) + 0.05) * (0.6 + 0.6 * rough_gain);
            let w_l = exp(-abs(c_luma - t_luma) / l_sigma);
            let k = k1d[dx + 1] * k1d[dy + 1] * rough_gain;
            let w = k * w_n * w_z * w_r * w_l;
            sum = sum + tap * w;
            wsum = wsum + w;
        }
    }
    textureStore(ssr_resolved_dst, q, sum / max(wsum, 1e-5));
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_ssr_atrous_1(@builtin(global_invocation_id) gid: vec3<u32>) {
    ssr_atrous(gid, 1);
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_ssr_atrous_2(@builtin(global_invocation_id) gid: vec3<u32>) {
    ssr_atrous(gid, 2);
}

@compute @workgroup_size(SSR_LOCAL_SIZE, SSR_LOCAL_SIZE)
fn cs_ssr_atrous_4(@builtin(global_invocation_id) gid: vec3<u32>) {
    ssr_atrous(gid, 4);
}
