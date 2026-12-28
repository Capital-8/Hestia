// Reflexo de cena por SSR Hi-Z + IBL no vidro arquitetônico (W51).
//
// Usa os mesmos grupos 0..2 (`frame`, `material`, `ambient`) e no `@group(3)` o `SsrPass::glass_layout`:
// `ssr` uniform + `ssr_hiz` + `ssr_color_pyr` + `ssr_sampler`.

struct Frame {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    depth_ab: vec4<f32>,
    lighting: vec4<f32>,
    screen: vec4<f32>,
    prev_view_proj: mat4x4<f32>,
    jitter: vec4<f32>,
};

struct MaterialGpu {
    color: vec4<f32>,
    params: vec4<f32>,
    mapping: vec4<f32>,
    offset: vec4<f32>,
    flags: vec4<u32>,
    emissive: vec4<f32>,
    ext: vec4<f32>,
    // xyz: extensões de mundo da malha (m) para ordenar U/V da projeção planar (W74); w: reservado.
    extents: vec4<f32>,
};

struct SsrFrame {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    depth_ab: vec4<f32>,
    full_screen: vec4<f32>,
    trace_screen: vec4<f32>,
    jitter: vec4<f32>,
    counts: vec4<u32>,
    params: vec4<f32>,
    mirror_point: vec4<f32>,
    mirror_normal: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var<storage, read> materials: array<MaterialGpu>;
@group(1) @binding(1) var material_sampler: sampler;
@group(1) @binding(2) var color_tex: texture_2d<f32>;
@group(1) @binding(3) var normal_tex: texture_2d<f32>;
@group(1) @binding(4) var rough_tex: texture_2d<f32>;
@group(1) @binding(5) var metal_tex: texture_2d<f32>;
@group(1) @binding(6) var ao_tex: texture_2d<f32>;

@group(2) @binding(6) var ibl_prefiltered: texture_2d<f32>;
@group(2) @binding(8) var ibl_sampler: sampler;

struct GpuLight {
    pos_range: vec4<f32>,
    dir_cone: vec4<f32>,
    color_int: vec4<f32>,
    info: vec4<u32>,
};

struct LightsCount {
    count: vec4<u32>,
};

@group(3) @binding(0) var<uniform> ssr: SsrFrame;
@group(3) @binding(1) var ssr_hiz: texture_2d<f32>;
@group(3) @binding(2) var ssr_color_pyr: texture_2d<f32>;
@group(3) @binding(3) var ssr_sampler: sampler;
@group(3) @binding(4) var<uniform> point_lights_count: LightsCount;
@group(3) @binding(5) var<storage, read> point_lights: array<GpuLight>;
// Céu exibido com nuvens (o mesmo mapa da captura); alfa 0 = ainda não gravado (cai no IBL).
@group(3) @binding(6) var sky_seen: texture_2d<f32>;
@group(3) @binding(7) var idle_specular: texture_2d<f32>;

const LIGHT_FLAG_SPOT: u32 = 1u;
const LIGHT_TO_RASTER_SCALE: f32 = 7.5e-5;

const ROUGHNESS_FLOOR: f32 = 2e-4;
const IBL_GGX_MIP_MAX: f32 = 5.0;
const HDR_F16_MAX: f32 = 65504.0;
// Mip do céu visto por rugosidade² refletida: `sqrt(r)·mip` (1024² ⇒ 5 níveis cobrem até o acetinado).
const SKY_SEEN_GGX_MIP: f32 = 5.0;
const GLASS_F0_DIELECTRIC: f32 = 0.04;
const GLASS_ENV_HORIZON_MIN: f32 = 0.65;
// fonte: calibre G-profissional (item f) — teto de passos Hi-Z por fragmento no reflexo de vidro (`params.rs::SSR_GLASS_MAX_STEPS`).
const SSR_GLASS_MAX_STEPS: u32 = 64u;
const SSR_DIST_FADE_START: f32 = 0.60;
const SSR_THICKNESS_BASE_M: f32 = 0.04;
const SSR_THICKNESS_PER_DEPTH: f32 = 0.012;
const SSR_THICKNESS_FADE_START: f32 = 0.40;
const SSR_ORIGIN_OFFSET_M: f32 = 0.008;
const SSR_ORIGIN_OFFSET_PER_DEPTH: f32 = 0.0015;
const SSR_EDGE_FADE: f32 = 0.14;
const SSR_MAX_RADIANCE: f32 = 32.0;
const AL_PI: f32 = 3.141592653589793;
const AL_TAU: f32 = 6.283185307179586;
// fonte: ficha G-profissional (item f) — atenuação mínima do IBL de céu em vidros internos (`params.rs::GLASS_INTERIOR_IBL_FLOOR`).
const GLASS_INTERIOR_IBL_FLOOR: f32 = 0.35;
const SSR_FAR_LINEAR_M: f32 = 1.0e30;
const SSR_BIG: f32 = 1.0e30;
const SSR_EPS_U: f32 = 1.0e-5;

struct VsIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
};

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) world: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) @interpolate(flat) material: u32,
};

@vertex
fn vs_alpha_ssr(in: VsIn, @builtin(instance_index) material: u32) -> VsOut {
    var out: VsOut;
    out.clip = frame.view_proj * vec4<f32>(in.position, 1.0);
    out.normal = in.normal;
    out.world = in.position;
    out.uv = in.uv;
    out.material = material;
    return out;
}

fn world_axis(world: vec3<f32>, axis: u32) -> f32 {
    return select(select(world.x, world.y, axis == 1u), world.z, axis == 2u);
}

// W74: U no maior lado da face (a espessura é o eixo da normal). Espelho de `gbuffer.wgsl`.
fn panel_uv(world: vec3<f32>, extents: vec3<f32>, first: u32, second: u32) -> vec2<f32> {
    let swap = world_axis(extents, second) > world_axis(extents, first);
    let a = world_axis(world, first);
    let b = world_axis(world, second);
    return vec2<f32>(select(a, b, swap), select(b, a, swap));
}

fn material_uv(world: vec3<f32>, n: vec3<f32>, m: MaterialGpu) -> vec2<f32> {
    let a = abs(n);
    let use_z = a.z >= a.x && a.z >= a.y;
    let use_x = !use_z && a.x >= a.y;
    let e = m.extents.xyz;
    var p = panel_uv(world, e, 0u, 2u);
    p = select(p, panel_uv(world, e, 1u, 2u), use_x);
    p = select(p, panel_uv(world, e, 0u, 1u), use_z);
    let rot = vec2<f32>(p.x * m.mapping.y - p.y * m.mapping.z, p.x * m.mapping.z + p.y * m.mapping.y);
    return (rot + m.offset.xy) * m.mapping.x;
}

fn sign_not_zero(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn oct_encode(n: vec3<f32>) -> vec2<f32> {
    var p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z));
    if (n.z < 0.0) {
        p = (vec2<f32>(1.0) - abs(p.yx)) * sign_not_zero(p);
    }
    return p;
}

fn dir_to_uv(dir: vec3<f32>) -> vec2<f32> {
    return oct_encode(normalize(dir)) * 0.5 + vec2<f32>(0.5);
}

fn sky_radiance_sem_sol(dir: vec3<f32>) -> vec3<f32> {
    let t = clamp(dir.z * 0.5 + 0.5, 0.0, 1.0);
    return mix(frame.sky_horizon.rgb, frame.sky_zenith.rgb, pow(t, 0.65));
}

// Direção → uv do mapa do céu visto (hemisfério superior; igual a `clouds_cache::direction_to_uv`).
fn sky_seen_uv(dir: vec3<f32>) -> vec2<f32> {
    let n = normalize(dir);
    let z = max(n.z, 0.0);
    let sum = max(abs(n.x) + abs(n.y) + z, 1e-6);
    let o = n.xy / sum;
    return clamp(vec2<f32>(0.5 * (o.x + o.y) + 0.5, 0.5 * (o.x - o.y) + 0.5), vec2<f32>(0.0), vec2<f32>(1.0));
}

// Reflexo traçado no repouso para a lâmina a `dist` m da câmera, suavizado em 3×3 válido (tolera planos inclinados sem cruzar bordas).
fn idle_specular_at(coord: vec2<i32>, dist: f32) -> vec4<f32> {
    let dims = vec2<i32>(textureDimensions(idle_specular));
    if (dims.x < 2 || coord.x >= dims.x || coord.y >= dims.y) {
        return vec4<f32>(0.0);
    }
    let max_c = dims - vec2<i32>(1);
    let dist_tol = 0.06 + 0.05 * abs(dist);
    let sigma_d = 0.04 + 0.03 * abs(dist);
    var sum = vec3<f32>(0.0);
    var w_sum = 0.0;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            let s = textureLoad(idle_specular, clamp(coord + vec2<i32>(dx, dy), vec2<i32>(0), max_c), 0);
            let dd = abs(s.a - dist);
            if (s.a > 0.0 && dd <= dist_tol) {
                let d2 = dx * dx + dy * dy;
                let w = select(select(1.0, 2.0, d2 == 0), 0.5, d2 == 2) * exp(-dd / sigma_d);
                sum = sum + s.rgb * w;
                w_sum = w_sum + w;
            }
        }
    }
    if (w_sum <= 1e-4) {
        return vec4<f32>(0.0);
    }
    return vec4<f32>(sum / w_sum, 1.0);
}

fn schlick_fresnel_scalar(n_dot_v: f32, f0: f32) -> f32 {
    let x = 1.0 - clamp(n_dot_v, 0.0, 1.0);
    let x2 = x * x;
    return clamp(f0 + (1.0 - f0) * (x2 * x2 * x), 0.0, 1.0);
}

fn thin_slab_fresnel(n_dot_v: f32, f0: f32) -> f32 {
    let f1 = schlick_fresnel_scalar(n_dot_v, f0);
    return clamp(2.0 * f1 / (1.0 + f1), 0.0, 1.0);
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

fn ssr_edge_fade_2d(uv: vec2<f32>) -> f32 {
    let m = SSR_EDGE_FADE;
    let fx = smoothstep(0.0, m, min(uv.x, 1.0 - uv.x));
    let fy = smoothstep(0.0, m, min(uv.y, 1.0 - uv.y));
    return fx * fy;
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

fn ssr_max_rad() -> f32 {
    return select(SSR_MAX_RADIANCE, ssr.jitter.z, ssr.jitter.z > 0.0);
}

fn sanitize_hdr(c: vec3<f32>, max_val: f32) -> vec3<f32> {
    let finite = vec3<f32>(
        select(c.x, 0.0, c.x != c.x),
        select(c.y, 0.0, c.y != c.y),
        select(c.z, 0.0, c.z != c.z),
    );
    let non_neg = max(finite, vec3<f32>(0.0));
    let peak = max(non_neg.r, max(non_neg.g, non_neg.b));
    if (peak > max_val && max_val > 0.0) {
        return non_neg * (max_val / peak);
    }
    return non_neg;
}

fn ssr_cone_mip(roughness: f32, hit_dist: f32, max_mip: f32) -> f32 {
    let r = clamp(roughness, 0.0, 1.0);
    let d = max(hit_dist, 0.0);
    let lobe = r * r * 14.0 + r * 0.6;
    return clamp(log2(1.0 + d * lobe), 0.0, max_mip);
}

fn trace_glass_ssr(origin: vec3<f32>, dir: vec3<f32>) -> vec4<f32> {
    let near_w = max(ssr.depth_ab.z, 1e-3);
    let p1 = origin + dir * ssr.params.x;
    var c0 = ssr.view_proj * vec4<f32>(origin, 1.0);
    var c1 = ssr.view_proj * vec4<f32>(p1, 1.0);
    if (c0.w <= near_w) {
        return vec4<f32>(0.0);
    }
    var ray_len = ssr.params.x;
    if (c1.w < near_w) {
        let t = (c0.w - near_w) / max(c0.w - c1.w, 1e-6);
        c1 = mix(c0, c1, t);
        ray_len = ray_len * clamp(t, 0.0, 1.0);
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
    var level = 0;
    var u = 0.0;
    var steps = 0u;

    loop {
        if (steps >= SSR_GLASS_MAX_STEPS || u >= u_end) {
            break;
        }
        steps = steps + 1u;
        let p = s0 + d * u;
        if (p.x < -0.5 || p.y < -0.5 || p.x >= screen_size.x + 0.5 || p.y >= screen_size.y + 0.5) {
            break;
        }
        let pe = s0 + d * min(u + SSR_EPS_U, u_end);
        let cell_px = f32(1u << u32(level));
        let dims = vec2<i32>(textureDimensions(ssr_hiz, level));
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
        let hz = textureLoad(ssr_hiz, cc, level).rg;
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
            if (all(cc == start_px) || hz.g >= SSR_FAR_LINEAR_M * 0.5) {
                u = un;
                continue;
            }
            let u_mid = 0.5 * (u + un);
            let z_ray = depth_at_u(w0, w1, u_mid);
            let thick = thickness_at(hz.g);
            let thick_conf = ssr_thickness_fade(max(z_ray - hz.r, 0.0), thick);
            if (thick_conf <= 1e-4) {
                u = un;
                continue;
            }
            let hit_uv = (vec2<f32>(cc) + vec2<f32>(0.5)) * ssr.trace_screen.zw;
            let hit_dist = clamp(u_mid * ray_len, 0.0, ssr.params.x);
            return vec4<f32>(hit_uv, hit_dist, thick_conf);
        }
        u = un;
        if (level < max_level) {
            level = level + 1;
        }
    }
    return vec4<f32>(0.0);
}

// 0.2.9 materiais-pro: água e tecido translúcido na prévia com SSR (espelho de `alpha.wgsl`/`material_optics.rs`).
const AL_WATER_CLASS: f32 = 1000.0;
const AL_FABRIC_CLASS_BASE: f32 = 500.0;
const AL_FABRIC_OPEN_PER_TRANSPARENCY: f32 = 0.5;
const AL_WATER_MAX_PATH_M: f32 = 6.0;
const AL_WATER_LIGHT_PATH_FACTOR: f32 = 1.6;
const AL_WATER_REFRACT_REACH_M: f32 = 0.6;
const AL_FABRIC_BLUR_MIP: f32 = 3.0;
const AL_CAUSTIC_CELLS_PER_WAVE: f32 = 1.7;
const AL_CAUSTIC_LINE_WIDTH: f32 = 0.18;
const AL_CAUSTIC_LINE_MEAN: f32 = 0.22;
const AL_CAUSTIC_PEAK: f32 = 3.0;
const AL_CAUSTIC_DEPTH_BLUR: f32 = 0.5;
const AL_CAUSTIC_GAIN_MAX: f32 = 3.0;
const AL_RIPPLE_WEIGHTS: vec3<f32> = vec3<f32>(0.5, 0.3, 0.2);
const AL_RIPPLE_K_RATIO: vec3<f32> = vec3<f32>(1.0, 1.7, 2.3);
const AL_RIPPLE_PHASE_MUL: vec3<f32> = vec3<f32>(1.0, 1.3, -0.8);
const AL_RIPPLE_PHASE_OFFSET: vec3<f32> = vec3<f32>(0.0, 1.1, 2.4);
const AL_RIPPLE_DIR_X: vec3<f32> = vec3<f32>(0.8, -0.5, 0.17364818);
const AL_RIPPLE_DIR_Y: vec3<f32> = vec3<f32>(0.6, 0.8660254, -0.98480775);

fn al_water_up_normal(xy: vec2<f32>, wp: vec3<f32>) -> vec3<f32> {
    if (wp.x <= 0.0) {
        return vec3<f32>(0.0, 0.0, 1.0);
    }
    let proj = AL_RIPPLE_DIR_X * xy.x + AL_RIPPLE_DIR_Y * xy.y;
    let arg = wp.y * AL_RIPPLE_K_RATIO * proj + wp.z * AL_RIPPLE_PHASE_MUL + AL_RIPPLE_PHASE_OFFSET;
    let c = wp.x * AL_RIPPLE_WEIGHTS * wp.y * AL_RIPPLE_K_RATIO * cos(arg);
    let g = vec2<f32>(dot(c, AL_RIPPLE_DIR_X), dot(c, AL_RIPPLE_DIR_Y));
    return normalize(vec3<f32>(-g.x, -g.y, 1.0));
}

fn al_cell_hash(c: vec2<i32>) -> vec2<f32> {
    var s1 = u32(c.x) * 1597334677u ^ u32(c.y) * 3812015801u;
    s1 = s1 * 747796405u + 2891336453u;
    let w1 = ((s1 >> ((s1 >> 28u) + 4u)) ^ s1) * 277803737u;
    let h1 = (w1 >> 22u) ^ w1;
    var s2 = (h1 ^ 0x68e31da4u) * 747796405u + 2891336453u;
    let w2 = ((s2 >> ((s2 >> 28u) + 4u)) ^ s2) * 277803737u;
    let h2 = (w2 >> 22u) ^ w2;
    return vec2<f32>(f32(h1 & 0xffffu), f32(h2 & 0xffffu)) / 65535.0;
}

fn al_caustic_edge(p: vec2<f32>, phase: f32) -> f32 {
    let cp = floor(p);
    let f = p - cp;
    var d1 = 8.0;
    var d2 = 8.0;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            let o = al_cell_hash(vec2<i32>(cp) + vec2<i32>(dx, dy));
            let pos = vec2<f32>(f32(dx), f32(dy)) + vec2<f32>(0.5) + 0.4 * sin(vec2<f32>(phase) + AL_TAU * o);
            let d = length(pos - f);
            if (d < d1) {
                d2 = d1;
                d1 = d;
            } else if (d < d2) {
                d2 = d;
            }
        }
    }
    return d2 - d1;
}

fn al_caustic_gain(q_xy: vec2<f32>, wp: vec3<f32>, depth_m: f32) -> f32 {
    if (wp.x <= 0.0) {
        return 1.0;
    }
    let cells_per_m = wp.y / AL_TAU * AL_CAUSTIC_CELLS_PER_WAVE;
    let edge = al_caustic_edge(q_xy * cells_per_m, wp.z);
    let line = 1.0 - smoothstep(0.0, AL_CAUSTIC_LINE_WIDTH, edge);
    let contrast = 1.0 / (1.0 + AL_CAUSTIC_DEPTH_BLUR * max(depth_m, 0.0));
    return clamp(1.0 + contrast * AL_CAUSTIC_PEAK * (line - AL_CAUSTIC_LINE_MEAN), 0.0, AL_CAUSTIC_GAIN_MAX);
}

// Bilinear manual sobre o mip 0 do `ssr_hiz` rejeitando texels de primeiro plano (`z <= min_valid_z`):
// elimina degraus de meia resolução sem vazar profundidade de bordas ou degraus secos.
fn al_sample_hiz_depth_bilinear(uv: vec2<f32>, min_valid_z: f32) -> f32 {
    let dims = vec2<i32>(textureDimensions(ssr_hiz, 0));
    let max_c = dims - vec2<i32>(1);
    let texel = uv * vec2<f32>(dims) - vec2<f32>(0.5);
    let b = vec2<i32>(floor(texel));
    let f = clamp(texel - vec2<f32>(b), vec2<f32>(0.0), vec2<f32>(1.0));
    let c00 = clamp(b, vec2<i32>(0), max_c);
    let c10 = clamp(b + vec2<i32>(1, 0), vec2<i32>(0), max_c);
    let c01 = clamp(b + vec2<i32>(0, 1), vec2<i32>(0), max_c);
    let c11 = clamp(b + vec2<i32>(1, 1), vec2<i32>(0), max_c);
    let d00 = textureLoad(ssr_hiz, c00, 0).r;
    let d10 = textureLoad(ssr_hiz, c10, 0).r;
    let d01 = textureLoad(ssr_hiz, c01, 0).r;
    let d11 = textureLoad(ssr_hiz, c11, 0).r;
    let lo = min_valid_z - 0.08;
    let hi = min_valid_z + 0.16;
    let w00 = (1.0 - f.x) * (1.0 - f.y) * smoothstep(lo, hi, d00);
    let w10 = f.x * (1.0 - f.y) * smoothstep(lo, hi, d10);
    let w01 = (1.0 - f.x) * f.y * smoothstep(lo, hi, d01);
    let w11 = f.x * f.y * smoothstep(lo, hi, d11);
    let wsum = w00 + w10 + w01 + w11;
    if (wsum > 1e-4) {
        return (d00 * w00 + d10 * w10 + d01 * w01 + d11 * w11) / wsum;
    }
    return mix(mix(d00, d10, f.x), mix(d01, d11, f.x), f.y);
}

fn al_sample_hiz_depth_smooth(uv: vec2<f32>, min_valid_z: f32) -> f32 {
    let inv_dims = vec2<f32>(1.0) / max(vec2<f32>(textureDimensions(ssr_hiz, 0)), vec2<f32>(1.0));
    let d = inv_dims * 0.6;
    let c = al_sample_hiz_depth_bilinear(uv, min_valid_z);
    let d1 = al_sample_hiz_depth_bilinear(uv + vec2<f32>(d.x, d.y), min_valid_z);
    let d2 = al_sample_hiz_depth_bilinear(uv + vec2<f32>(-d.x, d.y), min_valid_z);
    let d3 = al_sample_hiz_depth_bilinear(uv + vec2<f32>(d.x, -d.y), min_valid_z);
    let d4 = al_sample_hiz_depth_bilinear(uv + vec2<f32>(-d.x, -d.y), min_valid_z);
    return (c * 2.0 + d1 + d2 + d3 + d4) / 6.0;
}

fn al_sample_hiz_depth_min(uv: vec2<f32>) -> f32 {
    let dims = vec2<i32>(textureDimensions(ssr_hiz, 0));
    let max_c = dims - vec2<i32>(1);
    let texel = uv * vec2<f32>(dims) - vec2<f32>(0.5);
    let b = vec2<i32>(floor(texel));
    var dmin = textureLoad(ssr_hiz, clamp(b, vec2<i32>(0), max_c), 0).r;
    let offs = array<vec2<i32>, 8>(
        vec2<i32>(1, 0),
        vec2<i32>(0, 1),
        vec2<i32>(1, 1),
        vec2<i32>(-1, 0),
        vec2<i32>(0, -1),
        vec2<i32>(2, 0),
        vec2<i32>(0, 2),
        vec2<i32>(-1, -1),
    );
    for (var i = 0u; i < 8u; i = i + 1u) {
        dmin = min(dmin, textureLoad(ssr_hiz, clamp(b + offs[i], vec2<i32>(0), max_c), 0).r);
    }
    return dmin;
}

// Validade conservadora e contínua para refração em vidro: calcula o mínimo 3×3 ao redor
// de cada canto bilinear do Hi-Z (rejeitando esquadrias/montantes à frente ou colados à lâmina)
// e interpola bilinearmente as validades para evitar degrau ou tracejado de meia resolução.
fn al_glass_refr_validity(uv: vec2<f32>, glass_linear: f32) -> f32 {
    let dims = vec2<i32>(textureDimensions(ssr_hiz, 0));
    let max_c = dims - vec2<i32>(1);
    let texel = uv * vec2<f32>(dims) - vec2<f32>(0.5);
    let b = vec2<i32>(floor(texel));
    let f = clamp(texel - vec2<f32>(b), vec2<f32>(0.0), vec2<f32>(1.0));
    var d: array<f32, 16>;
    for (var j = 0; j < 4; j = j + 1) {
        for (var i = 0; i < 4; i = i + 1) {
            let c = clamp(b + vec2<i32>(i - 1, j - 1), vec2<i32>(0), max_c);
            d[j * 4 + i] = textureLoad(ssr_hiz, c, 0).r;
        }
    }
    var m00 = d[0];
    var m10 = d[1];
    var m01 = d[4];
    var m11 = d[5];
    for (var j = 0; j < 3; j = j + 1) {
        for (var i = 0; i < 3; i = i + 1) {
            m00 = min(m00, d[j * 4 + i]);
            m10 = min(m10, d[j * 4 + (i + 1)]);
            m01 = min(m01, d[(j + 1) * 4 + i]);
            m11 = min(m11, d[(j + 1) * 4 + (i + 1)]);
        }
    }
    let lo = glass_linear + max(0.04, 0.005 * glass_linear);
    let hi = glass_linear + max(0.18, 0.02 * glass_linear);
    let v00 = smoothstep(lo, hi, m00);
    let v10 = smoothstep(lo, hi, m10);
    let v01 = smoothstep(lo, hi, m01);
    let v11 = smoothstep(lo, hi, m11);
    return mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
}

@fragment
fn fs_alpha_env_ssr(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let m = materials[in.material];
    let n_base = select(normalize(in.normal), -normalize(in.normal), !front);
    let mesh_uv = m.mapping.w > 0.5;
    let uv_raw = select(material_uv(in.world, n_base, m), in.uv, mesh_uv);
    let uv = select(uv_raw, clamp(uv_raw, vec2<f32>(0.0), vec2<f32>(1.0)), (m.flags.w & 1u) == 0u && !mesh_uv);

    let dpx = dpdx(in.world);
    let dpy = dpdy(in.world);
    let duv_x = dpdx(uv);
    let duv_y = dpdy(uv);

    let color_s = textureSample(color_tex, material_sampler, uv);
    let normal_s = textureSample(normal_tex, material_sampler, uv);
    let rough_s = textureSample(rough_tex, material_sampler, uv);
    let metal_s = textureSample(metal_tex, material_sampler, uv);
    let ao_s = textureSample(ao_tex, material_sampler, uv);

    let det = duv_x.x * duv_y.y - duv_y.x * duv_x.y;
    let inv_det = select(0.0, 1.0 / det, abs(det) > 1e-20);
    let tangent = (duv_y.y * dpx - duv_x.y * dpy) * inv_det;
    let bitangent = (duv_x.x * dpy - duv_y.x * dpx) * inv_det;
    let nt_xy = normal_s.xy * 2.0 - vec2<f32>(1.0);
    let nt_z = select(normal_s.z * 2.0 - 1.0, sqrt(max(0.0, 1.0 - dot(nt_xy, nt_xy))), m.flags.y == 2u);
    let nt = vec3<f32>(nt_xy, nt_z);
    let ts = vec3<f32>(nt.xy * m.params.w, nt.z);
    let raw_n = tangent * ts.x + bitangent * ts.y + n_base * ts.z;
    let mapped_n = select(n_base, normalize(raw_n), dot(raw_n, raw_n) > 1e-20);
    var n = select(n_base, mapped_n, m.flags.y != 0u);
    let is_water = m.extents.w >= AL_WATER_CLASS - 0.5;
    let fabric_t = select(0.0, clamp((m.extents.w - AL_FABRIC_CLASS_BASE) / 100.0, 0.0, 1.0), m.extents.w >= AL_FABRIC_CLASS_BASE - 0.5 && !is_water);
    if (is_water) {
        n = al_water_up_normal(in.world.xy, m.ext.xyz);
    }

    let to_cam = frame.camera_pos.xyz - in.world;
    let cam_dist = max(length(to_cam), 1e-4);
    let view = to_cam / cam_dist;
    if (dot(n, view) < 0.0) {
        n = -n;
    }
    let n_dot_v = max(dot(n, view), 1e-4);
    let refl_dir = reflect(-view, n);

    let rough_tex_value = mix(1.0, rough_s.g, f32(m.flags.z));
    let roughness = clamp(m.params.x * rough_tex_value, ROUGHNESS_FLOOR, 1.0);
    let frost = smoothstep(0.35, 0.95, roughness);
    let r_refl = clamp(
        select(mix(min(roughness * roughness, 0.02), roughness * roughness, frost), min(roughness * roughness, 0.015), is_water),
        ROUGHNESS_FLOOR,
        1.0,
    );
    let metalness = select(m.params.y, clamp(metal_s.b, 0.0, 1.0), (m.flags.w & 2u) != 0u);
    let ao_factor = select(1.0, ao_s.r, (m.flags.w & 4u) != 0u);
    let albedo = clamp(color_s.rgb * m.color.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
    let opacity = clamp(m.color.a * color_s.a, 0.0, 1.0);
    let ior = select(1.5, clamp(m.offset.w, 1.0, 3.0), m.offset.w > 0.5);
    let r_ior = (ior - 1.0) / (ior + 1.0);
    let f0_diel = clamp(r_ior * r_ior, 0.0, 1.0);
    let f0 = mix(vec3<f32>(f0_diel), albedo, metalness);
    let f0_scalar = clamp(max(f0.r, max(f0.g, f0.b)), f0_diel, 1.0);
    // Vidro arquitetônico com absorção interna atenua o segundo rebote da lâmina pela transmitância do corpo.
    let f1_diel = schlick_fresnel_scalar(n_dot_v, f0_diel);
    let tint_preview = mix(vec3<f32>(0.98), clamp(albedo, vec3<f32>(0.05), vec3<f32>(0.99)), clamp(opacity, 0.10, 0.60));
    let tint_lum = clamp(0.2126 * tint_preview.r + 0.7152 * tint_preview.g + 0.0722 * tint_preview.b, 0.0, 1.0);
    let slab_k = 1.0 - smoothstep(0.25, 0.50, opacity);
    let fresnel_base = select(thin_slab_fresnel(n_dot_v, f0_diel), schlick_fresnel_scalar(n_dot_v, f0_diel), is_water);
    let fresnel_diel = select(mix(f1_diel, fresnel_base, slab_k * tint_lum), fresnel_base, is_water);
    let f_slab = mix(fresnel_diel, f0_scalar, metalness * 0.5) * ao_factor;

    // Transmissão colorida (Beer–Lambert) com refração em espaço de tela validada por Hi-Z.
    let screen_uv = clamp(in.clip.xy * frame.screen.zw, vec2<f32>(0.001), vec2<f32>(0.999));
    let glass_linear = -frame.depth_ab.x / (in.clip.z - frame.depth_ab.y);
    var refr_uv = screen_uv;
    var water_refr_dir = -view;
    if (is_water) {
        // Água: refração suave ponderada pela profundidade real e pela validade Hi-Z suavizada (sem degrau na borda/sombra).
        let refr_raw = refract(-view, n, 1.0 / ior);
        water_refr_dir = select(-view, normalize(refr_raw), dot(refr_raw, refr_raw) > 1e-6);
        let depth_here = max(al_sample_hiz_depth_smooth(screen_uv, glass_linear - 0.02) - glass_linear, 0.0);
        let reach_m = min(AL_WATER_REFRACT_REACH_M, max(depth_here * 0.85, 0.08));
        let p_refr = in.world + water_refr_dir * reach_m;
        let clip_refr = frame.view_proj * vec4<f32>(p_refr, 1.0);
        let base_clip = frame.view_proj * vec4<f32>(in.world + (-view) * reach_m, 1.0);
        if (clip_refr.w > 1e-3 && base_clip.w > 1e-3) {
            let ndc_refr = clip_refr.xy / clip_refr.w;
            let cand_uv = vec2<f32>(ndc_refr.x * 0.5 + 0.5, 0.5 - ndc_refr.y * 0.5);
            let straight_ndc = base_clip.xy / base_clip.w;
            let straight_uv = vec2<f32>(straight_ndc.x * 0.5 + 0.5, 0.5 - straight_ndc.y * 0.5);
            let cand = clamp(screen_uv + (cand_uv - straight_uv), vec2<f32>(0.005), vec2<f32>(0.995));
            let cand_depth = al_sample_hiz_depth_min(cand);
            let w_valid = smoothstep(glass_linear + 0.04, glass_linear + 0.22, cand_depth);
            let shallow_fade = smoothstep(0.08, 0.45, depth_here);
            refr_uv = mix(screen_uv, cand, w_valid * shallow_fade);
        }
    } else if (ior > 1.05 && metalness < 0.5) {
        let refr_raw = refract(-view, n, 1.0 / ior);
        let refr_dir = select(-view, normalize(refr_raw), dot(refr_raw, refr_raw) > 1e-6);
        let thick = clamp(min(m.extents.x, min(m.extents.y, m.extents.z)), 0.08, 1.2);
        let reach_m = clamp(thick * 0.22, 0.03, 0.20);
        let p_refr = in.world + refr_dir * reach_m;
        let clip_refr = frame.view_proj * vec4<f32>(p_refr, 1.0);
        let base_clip = frame.view_proj * vec4<f32>(in.world + (-view) * reach_m, 1.0);
        if (clip_refr.w > 1e-3 && base_clip.w > 1e-3) {
            let ndc_refr = clip_refr.xy / clip_refr.w;
            let cand_uv = vec2<f32>(ndc_refr.x * 0.5 + 0.5, 0.5 - ndc_refr.y * 0.5);
            let straight_ndc = base_clip.xy / base_clip.w;
            let straight_uv = vec2<f32>(straight_ndc.x * 0.5 + 0.5, 0.5 - straight_ndc.y * 0.5);
            let cand_raw = screen_uv + (cand_uv - straight_uv);
            let edge_fade = smoothstep(0.005, 0.05, min(cand_raw.x, 1.0 - cand_raw.x))
                * smoothstep(0.005, 0.05, min(cand_raw.y, 1.0 - cand_raw.y));
            if (edge_fade > 1e-4) {
                let cand_clamped = clamp(cand_raw, vec2<f32>(0.005), vec2<f32>(0.995));
                let mid_uv = mix(screen_uv, cand_clamped, 0.5);
                let w_cand = al_glass_refr_validity(cand_clamped, glass_linear);
                let w_mid = al_glass_refr_validity(mid_uv, glass_linear);
                let w_g = w_cand * w_mid * edge_fade;
                refr_uv = mix(screen_uv, cand_clamped, w_g);
            }
        }
    }
    let bg_mip = clamp(frost * 3.5, 0.0, ssr.params.w);
    let max_rad = ssr_max_rad();
    let bg_rgb = sanitize_hdr(textureSampleLevel(ssr_color_pyr, ssr_sampler, refr_uv, bg_mip).rgb, max_rad);
    var tint: vec3<f32>;
    var opacity_pass: f32;
    if (ior > 1.05 && metalness < 0.5) {
        opacity_pass = 1.0 - smoothstep(0.65, 1.0, opacity) * 0.94;
        let base_c = clamp(albedo, vec3<f32>(0.05), vec3<f32>(0.99));
        let is_clear = min(base_c.r, min(base_c.g, base_c.b)) > 0.72;
        let mineral = select(base_c, base_c * vec3<f32>(0.955, 0.992, 0.988), is_clear);
        let raw_tint = mix(vec3<f32>(0.985), mineral, clamp(opacity, 0.12, 0.62));
        let path = clamp(1.0 / max(n_dot_v, 0.35), 1.0, 2.8);
        tint = clamp(pow(max(raw_tint, vec3<f32>(1e-4)), vec3<f32>(0.55 + 0.45 * path)), vec3<f32>(0.05), vec3<f32>(0.995));
    } else {
        opacity_pass = 1.0 - smoothstep(0.35, 1.0, opacity) * 0.94;
        let tint_mix = pow(clamp(opacity, 0.0, 1.0), 0.65);
        tint = mix(vec3<f32>(1.0), albedo, tint_mix);
    }
    let pass_direct = (1.0 - f_slab) * (1.0 - frost * 0.85) * opacity_pass;
    var transmitted = bg_rgb * clamp(tint * pass_direct, vec3<f32>(0.0), vec3<f32>(1.0));
    if (is_water) {
        // Absorção física de ida e volta + espalhamento múltiplo no fundo sombreado + cáustica só na fração de sol direto.
        let bg_linear = al_sample_hiz_depth_smooth(refr_uv, glass_linear - 0.02);
        let along_view = clamp(max(bg_linear - glass_linear, 0.0) * cam_dist / max(glass_linear, 1e-3), 0.0, AL_WATER_MAX_PATH_M);
        let p_floor = in.world + water_refr_dir * along_view;
        let depth_m = max(in.world.z - p_floor.z, 0.0);
        let sun = normalize(frame.sun_dir.xyz);
        let bg_luma = 0.2126 * bg_rgb.r + 0.7152 * bg_rgb.g + 0.0722 * bg_rgb.b;
        let sky_mid = 0.5 * (frame.sky_zenith.rgb + frame.sky_horizon.rgb);
        let sky_luma = 0.2126 * sky_mid.r + 0.7152 * sky_mid.g + 0.0722 * sky_mid.b;
        let sun_luma = (0.2126 * frame.sun_color.r + 0.7152 * frame.sun_color.g + 0.0722 * frame.sun_color.b) * max(sun.z, 0.0);
        let ambient_est = max(sky_luma * 0.35, 0.02);
        let direct_share = smoothstep(ambient_est * 0.85, ambient_est * 0.85 + sun_luma * 0.22, bg_luma) * smoothstep(0.03, 0.15, sun.z);
        let sun_path = min(depth_m / max(sun.z, 0.25), AL_WATER_MAX_PATH_M);
        let day_water = smoothstep(0.08, 0.28, sun.z);
        let second_leg = mix(min(depth_m * 0.85, AL_WATER_MAX_PATH_M), sun_path, direct_share) * day_water;
        let t_water = exp(-m.emissive.rgb * (along_view + second_leg));
        let t_up = min(depth_m / max(sun.z, 0.08), AL_WATER_MAX_PATH_M);
        let surf_q = p_floor.xy + sun.xy * t_up;
        let floor_ok = 1.0 - smoothstep(200.0, 500.0, bg_linear);
        // Cáustica incide sobre o termo de sol direto (~74% da radiância no fundo iluminado); a parcela de céu difuso fica sem modulação.
        let caustic_g = mix(1.0, al_caustic_gain(surf_q, m.ext.xyz, depth_m), direct_share * 0.72 * floor_ok);
        // No tanque sombreado de dia (prévia sem multi-bounce entre paredes/fundo da piscina), compensa o rebote G/B.
        // No poente e à noite, limita pela elevação solar para não acender a água sombreada 3× acima da captura.
        let day_bounce = smoothstep(0.08, 0.32, sun.z);
        let depth_fill = smoothstep(0.05, 0.55, depth_m) * floor_ok;
        let bounce_shade = mix(vec3<f32>(1.0), vec3<f32>(1.28, 2.95, 2.48), depth_fill * day_bounce);
        let bounce_sun = mix(vec3<f32>(1.0), vec3<f32>(0.98, 1.12, 1.18), depth_fill);
        let basin_bounce = mix(bounce_shade, bounce_sun, direct_share);
        transmitted = bg_rgb * basin_bounce * clamp(t_water * (1.0 - f_slab) * 0.985, vec3<f32>(0.0), vec3<f32>(1.0)) * caustic_g;

        // Luzes submersas vistas através da refração de Snell: atenuação suave perto de bordas e degraus
        // para não gerar serrilhado em degraus nem apagar a geometria do tanque.
        let n_uw = min(point_lights_count.count.x, 32u);
        let uw_depth_fade = smoothstep(0.08, 0.35, depth_m) * floor_ok;
        if (n_uw > 0u && water_refr_dir.z < -0.05 && uw_depth_fade > 1e-4) {
            var uw_rad = vec3<f32>(0.0);
            let liner_albedo = vec3<f32>(0.82, 0.88, 0.84);
            for (var li = 0u; li < n_uw; li = li + 1u) {
                let l = point_lights[li];
                if (l.pos_range.z < in.world.z + 0.05 && l.color_int.w > 0.0) {
                    let z_floor = l.pos_range.z - clamp(depth_m * 0.85 + 0.35, 0.55, 1.20);
                    let t_refr = (z_floor - in.world.z) / water_refr_dir.z;
                    if (t_refr > 0.05 && t_refr < AL_WATER_MAX_PATH_M) {
                        let p_sub = in.world + water_refr_dir * t_refr;
                        let to_l = l.pos_range.xyz - p_sub;
                        let dist2 = dot(to_l, to_l);
                        let dist = sqrt(max(dist2, 1e-6));
                        let range_m = select(min(sqrt(l.color_int.w), 1000.0), l.pos_range.w, l.pos_range.w > 0.0);
                        if (dist < range_m) {
                            let ratio = dist / range_m;
                            let r4 = ratio * ratio * ratio * ratio;
                            let win = (1.0 - r4) * (1.0 - r4);
                            var cone = 1.0;
                            if ((l.info.x & LIGHT_FLAG_SPOT) != 0u) {
                                let cos_theta = dot(l.dir_cone.xyz, -to_l / dist);
                                let cos_outer = l.dir_cone.w;
                                let cos_inner = bitcast<f32>(l.info.z);
                                let span = max(cos_inner - cos_outer, 1e-4);
                                cone = select(0.0, clamp((cos_theta - cos_outer) / span, 0.0, 1.0), cos_theta > cos_outer);
                                cone = cone * cone * (3.0 - 2.0 * cone);
                            }
                            let n_dot_l_sub = max(to_l.z / dist, 0.0);
                            let cone_eff = mix(0.08, 1.0, cone);
                            let inc = min(l.color_int.w * win * cone_eff / max(dist2, 0.08), 65504.0);
                            let e_sub = l.color_int.rgb * inc * n_dot_l_sub * (LIGHT_TO_RASTER_SCALE * (1.0 + frame.lighting.w) / AL_PI);
                            uw_rad = uw_rad + liner_albedo * e_sub * exp(-m.emissive.rgb * t_refr);
                        }
                    }
                }
            }
            let uw_trans = uw_rad * (1.0 - f_slab) * 1.15;
            transmitted = mix(transmitted, max(transmitted, uw_trans), uw_depth_fade);
        }
    } else if (fabric_t > 0.0) {
        // Voil: parte da luz segue reta pela trama aberta; o resto do fundo aparece só como um vulto desfocado e escurecido.
        let open = (1.0 - opacity) * AL_FABRIC_OPEN_PER_TRANSPARENCY;
        let blur_rgb = sanitize_hdr(textureSampleLevel(ssr_color_pyr, ssr_sampler, screen_uv, AL_FABRIC_BLUR_MIP).rgb, max_rad);
        let behind = bg_rgb * open + blur_rgb * (1.0 - open) * fabric_t * 0.35 * mix(vec3<f32>(1.0), albedo, 0.35);
        transmitted = behind * (1.0 - f_slab);
    }

    // Fallback IBL/céu do vidro com teto anti-vagalume e modulação por visibilidade de céu (sem salto brusco SSR × céu em interiores).
    var ibl_env = sky_radiance_sem_sol(refl_dir);
    if (frame.lighting.z > 0.5) {
        let raw_mip = sqrt(r_refl) * IBL_GGX_MIP_MAX;
        let mip = clamp(select(raw_mip, max(raw_mip, 0.5), is_water), 0.0, IBL_GGX_MIP_MAX);
        ibl_env = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(refl_dir), mip).rgb;
    }
    if (is_water) {
        ibl_env = ibl_env * mix(0.65, 1.0, smoothstep(0.10, 0.55, refl_dir.z));
    }
    let sky_scale = mix(GLASS_INTERIOR_IBL_FLOOR, 1.0, clamp(frame.lighting.y, 0.0, 1.0));
    let back_fade = clamp(smoothstep(0.97, 0.72, dot(view, refl_dir)), 0.0, 1.0);
    let overhang_att = select(1.0, mix(0.55, 1.0, back_fade), !is_water && abs(n.z) < 0.35);
    ibl_env = sanitize_hdr(ibl_env, max_rad) * sky_scale * overhang_att;
    // Céu refletido = céu exibido: peso total acima do horizonte, sem os descontos do mapa difuso do IBL.
    let seen = textureSampleLevel(sky_seen, ssr_sampler, sky_seen_uv(refl_dir), sqrt(r_refl) * SKY_SEEN_GGX_MIP);
    let seen_w = seen.a * smoothstep(-0.02, 0.01, refl_dir.z);
    let water_open = select(1.0, mix(0.65, 1.0, smoothstep(0.10, 0.55, refl_dir.z)), is_water);
    ibl_env = mix(ibl_env, sanitize_hdr(seen.rgb, HDR_F16_MAX) * sky_scale * water_open, seen_w);

    // Reflexo da própria cena via Hi-Z + pirâmide HDR já montadas pelo passe SSR.
    var env = ibl_env;
    // Câmera parada: o reflexo traçado na cena vale mais que o de tela (vê o que está fora do quadro).
    let traced = idle_specular_at(vec2<i32>(in.clip.xy), cam_dist);
    if (traced.a > 0.5) {
        env = sanitize_hdr(traced.rgb, HDR_F16_MAX);
    } else if (back_fade > 1e-4) {
        let origin = in.world + n * (SSR_ORIGIN_OFFSET_M + SSR_ORIGIN_OFFSET_PER_DEPTH * cam_dist);
        let hit = trace_glass_ssr(origin, refl_dir);
        if (hit.w > 1e-4) {
            let edge_fade = ssr_edge_fade_2d(hit.xy);
            let dist_fade = ssr_distance_fade(hit.z, ssr.params.x);
            let conf = clamp(edge_fade * back_fade * dist_fade * hit.w, 0.0, 1.0) * select(1.0, 0.85, is_water);
            let base_mip = ssr_cone_mip(r_refl, hit.z, ssr.params.w);
            let mip = clamp(select(base_mip, max(base_mip, 1.5), is_water), 0.0, ssr.params.w);
            let ssr_rgb = sanitize_hdr(
                textureSampleLevel(ssr_color_pyr, ssr_sampler, hit.xy, mip).rgb,
                max_rad,
            );
            env = mix(ibl_env, ssr_rgb, conf);
        }
    }

    let horizon_weight = mix(mix(GLASS_ENV_HORIZON_MIN, 1.0, smoothstep(-0.25, 0.25, refl_dir.z)), 1.0, max(seen_w, traced.a));
    let env_tint = mix(vec3<f32>(1.0), albedo, metalness);
    let reflected = env * env_tint * f_slab * horizon_weight;
    let out = sanitize_hdr(transmitted + reflected, HDR_F16_MAX);
    return vec4<f32>(out, 1.0);
}
