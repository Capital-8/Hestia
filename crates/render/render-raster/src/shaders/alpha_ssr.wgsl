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

@group(3) @binding(0) var<uniform> ssr: SsrFrame;
@group(3) @binding(1) var ssr_hiz: texture_2d<f32>;
@group(3) @binding(2) var ssr_color_pyr: texture_2d<f32>;
@group(3) @binding(3) var ssr_sampler: sampler;

const ROUGHNESS_FLOOR: f32 = 2e-4;
const IBL_GGX_MIP_MAX: f32 = 5.0;
const HDR_F16_MAX: f32 = 65504.0;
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

fn thin_slab_fresnel(n_dot_v: f32, f0: f32) -> f32 {
    let x = 1.0 - clamp(n_dot_v, 0.0, 1.0);
    let x2 = x * x;
    let f1 = f0 + (1.0 - f0) * (x2 * x2 * x);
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

fn sanitize_hdr(c: vec3<f32>, max_val: f32) -> vec3<f32> {
    let finite = vec3<f32>(
        select(c.x, 0.0, c.x != c.x),
        select(c.y, 0.0, c.y != c.y),
        select(c.z, 0.0, c.z != c.z),
    );
    return clamp(finite, vec3<f32>(0.0), vec3<f32>(max_val));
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
    let nt = normal_s.xyz * 2.0 - vec3<f32>(1.0);
    let ts = vec3<f32>(nt.xy * m.params.w, nt.z);
    let raw_n = tangent * ts.x + bitangent * ts.y + n_base * ts.z;
    let mapped_n = select(n_base, normalize(raw_n), dot(raw_n, raw_n) > 1e-20);
    var n = select(n_base, mapped_n, m.flags.y == 1u);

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
    let r_refl = clamp(roughness * roughness, ROUGHNESS_FLOOR, 1.0);
    let metalness = select(m.params.y, clamp(metal_s.b, 0.0, 1.0), (m.flags.w & 2u) != 0u);
    let ao_factor = select(1.0, ao_s.r, (m.flags.w & 4u) != 0u);
    let albedo = clamp(color_s.rgb * m.color.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
    let ior = select(1.5, clamp(m.offset.w, 1.0, 3.0), m.offset.w > 0.5);
    let r_ior = (ior - 1.0) / (ior + 1.0);
    let f0_diel = clamp(r_ior * r_ior, 0.0, 1.0);
    let f0 = mix(vec3<f32>(f0_diel), albedo, metalness);
    let f0_scalar = clamp(max(f0.r, max(f0.g, f0.b)), f0_diel, 1.0);
    let f_slab = mix(thin_slab_fresnel(n_dot_v, f0_diel), f0_scalar, metalness * 0.5) * ao_factor;

    // Fallback IBL/céu do vidro com teto anti-vagalume e modulação por visibilidade de céu (sem salto brusco SSR × céu em interiores).
    var ibl_env = sky_radiance_sem_sol(refl_dir);
    if (frame.lighting.z > 0.5) {
        let mip = clamp(sqrt(r_refl) * IBL_GGX_MIP_MAX, 0.0, IBL_GGX_MIP_MAX);
        ibl_env = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(refl_dir), mip).rgb;
    }
    let sky_scale = mix(GLASS_INTERIOR_IBL_FLOOR, 1.0, clamp(frame.lighting.y, 0.0, 1.0));
    ibl_env = sanitize_hdr(ibl_env, SSR_MAX_RADIANCE) * sky_scale;

    // Reflexo da própria cena via Hi-Z + pirâmide HDR já montadas pelo passe SSR.
    var env = ibl_env;
    let back_fade = clamp(smoothstep(0.97, 0.72, dot(view, refl_dir)), 0.0, 1.0);
    if (back_fade > 1e-4) {
        let origin = in.world + n * (SSR_ORIGIN_OFFSET_M + SSR_ORIGIN_OFFSET_PER_DEPTH * cam_dist);
        let hit = trace_glass_ssr(origin, refl_dir);
        if (hit.w > 1e-4) {
            let edge_fade = ssr_edge_fade_2d(hit.xy);
            let dist_fade = ssr_distance_fade(hit.z, ssr.params.x);
            let conf = clamp(edge_fade * back_fade * dist_fade * hit.w, 0.0, 1.0);
            let mip = ssr_cone_mip(r_refl, hit.z, ssr.params.w);
            let ssr_rgb = sanitize_hdr(
                textureSampleLevel(ssr_color_pyr, ssr_sampler, hit.xy, mip).rgb,
                SSR_MAX_RADIANCE,
            );
            env = mix(ibl_env, ssr_rgb, conf);
        }
    }

    let horizon_weight = mix(GLASS_ENV_HORIZON_MIN, 1.0, smoothstep(-0.25, 0.25, refl_dir.z));
    let env_tint = mix(vec3<f32>(1.0), albedo, metalness);
    let out = sanitize_hdr(env * env_tint * f_slab * horizon_weight, HDR_F16_MAX);
    return vec4<f32>(out, 1.0);
}
