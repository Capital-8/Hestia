// Traceador de caminhos progressivo multi-bounce em compute (`G-pathtrace`).
// Concatenado após `rt_core.wgsl`, `lights.wgsl`, `area_lights.wgsl` e `ies.wgsl`.
// Não redeclara structs nem constantes desses módulos.

struct GpuTriSurface {
    albedo_metal: vec4<f32>,
    emissive_flags: vec4<f32>,
    normal_pad: vec4<f32>,
};

struct PathTraceUniform {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    ground_color: vec4<f32>,
    lighting: vec4<f32>,
    counts: vec4<u32>,
    flags: vec4<u32>,
    tile: vec4<u32>,
};

struct GpuPortal {
    center_area: vec4<f32>,
    u_half: vec4<f32>,
    v_half: vec4<f32>,
    normal_pad: vec4<f32>,
};

struct PtPortals {
    counts: vec4<u32>,
    rects: array<GpuPortal, 16>,
};

@group(0) @binding(0) var<uniform> pt: PathTraceUniform;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> tri_surfaces: array<GpuTriSurface>;
@group(0) @binding(4) var<storage, read_write> accum: array<vec4<f32>>;
@group(0) @binding(5) var<uniform> pt_portals: PtPortals;

@group(1) @binding(0) var<uniform> lights_count: LightsCount;
@group(1) @binding(1) var<storage, read> lights: array<GpuLight>;
@group(1) @binding(2) var<uniform> area_lights_count: AreaLightsCount;
@group(1) @binding(3) var<storage, read> area_lights: array<GpuAreaLight>;
@group(1) @binding(4) var ies_profiles: texture_2d_array<f32>;

@group(2) @binding(0) var gbuffer_albedo: texture_2d<f32>;
@group(2) @binding(1) var gbuffer_normal_rough: texture_2d<f32>;
@group(2) @binding(2) var gbuffer_material: texture_2d<f32>;
@group(2) @binding(3) var gbuffer_bent_normal: texture_2d<f32>;
@group(2) @binding(4) var gbuffer_depth: texture_depth_2d;
@group(2) @binding(5) var sky_color: texture_2d<f32>;
@group(2) @binding(6) var gbuffer_ext: texture_2d<f32>;
@group(2) @binding(7) var out_hdr: texture_storage_2d<rgba16float, write>;
@group(2) @binding(8) var gbuffer_geom_normal: texture_2d<f32>;
@group(2) @binding(9) var sky_oct: texture_2d<f32>;
@group(2) @binding(10) var sky_oct_sampler: sampler;

// spec: ficha G-pathtrace — constantes espelhadas de `pathtrace_cpu.rs` / `params.rs`.
const PT_PI: f32 = 3.141592653589793;
const PT_TAU: f32 = 6.283185307179586;
const PT_HDR_F16_MAX: f32 = 65504.0;
const PT_MAX_DIST: f32 = 200.0;
const PT_GROUND_Z_M: f32 = -0.01;
const PT_ROUGHNESS_FLOOR: f32 = 0.025;
const PT_DIELECTRIC_F0_SCALE: f32 = 0.08;
const PT_GBUFFER_SPECULAR_UNORM: f32 = 0.5019608;
const PT_EMISSIVE_LOG_MAX: f32 = 6.908755;
const PT_LIGHT_SCALE_BASE: f32 = 7.5e-5;
const PT_RR_MIN_BOUNCE: u32 = 1u;
const PT_RR_MIN_PROB: f32 = 0.05;
const PT_RR_MAX_PROB: f32 = 0.95;
const PT_MAX_POINT_LIGHTS: u32 = 32u;
const PT_MAX_AREA_LIGHTS: u32 = 8u;
const PT_SUN_FACING_FADE: f32 = 0.02;
const PT_RAY_BIAS_M: f32 = 0.004;
const PT_INDIRECT_CLAMP: f32 = 4.0;
const PT_EMISSIVE_INDIRECT_CLAMP: f32 = 24.0;
const PT_R2_ALPHA: vec2<f32> = vec2<f32>(0.7548776662, 0.5698402909);
const PT_FLAG_HAS_GLASS: u32 = 1u;
const PT_FLAG_HAS_SKY_OCT: u32 = 2u;
const PT_FLAG_SUB_FRUSTUM_TILE: u32 = 4u;
const PT_FLAG_ADAPTIVE_STOP: u32 = 8u;
const PT_FLAG_HAS_PORTALS: u32 = 16u;
const PT_MAX_PORTALS: u32 = 4u;
const PT_PORTAL_MIX_PROB: f32 = 0.40;
const PT_MAX_GLASS_STEPS: u32 = 6u;

fn pt_pcg_hash(input: u32) -> u32 {
    let state = input * 747796405u + 2891336453u;
    let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

fn pt_rand(rng: ptr<function, u32>) -> f32 {
    *rng = pt_pcg_hash(*rng ^ 0x9e3779b9u);
    return f32(*rng) * 2.3283064365386963e-10;
}

fn pt_lds2(pixel_seed: u32, sample_idx: u32, dim: u32) -> vec2<f32> {
    let h0 = pt_pcg_hash(pixel_seed ^ (dim * 747796405u + 131071u));
    let h1 = pt_pcg_hash(h0 ^ 0x9e3779b9u);
    let shift = vec2<f32>(f32(h0), f32(h1)) * 2.3283064365386963e-10;
    return fract(shift + f32(sample_idx) * PT_R2_ALPHA);
}

fn pt_luma(c: vec3<f32>) -> f32 {
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

fn pt_sign_nz(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn pt_oct_decode(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * pt_sign_nz(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

fn pt_oct_encode(n: vec3<f32>) -> vec2<f32> {
    var p = n.xy / max(abs(n.x) + abs(n.y) + abs(n.z), 1e-6);
    if (n.z < 0.0) {
        p = (vec2<f32>(1.0) - abs(p.yx)) * pt_sign_nz(p);
    }
    return p;
}

fn pt_is_glass(surf: GpuTriSurface) -> bool {
    return surf.emissive_flags.w > 1.5;
}

fn pt_is_thin_glass(surf: GpuTriSurface) -> bool {
    return surf.emissive_flags.w >= 5.5;
}

fn pt_glass_ior(surf: GpuTriSurface) -> f32 {
    let raw = select(surf.emissive_flags.w - 2.0, surf.emissive_flags.w - 6.0, pt_is_thin_glass(surf));
    return clamp(raw, 1.05, 2.5);
}

fn pt_glass_tint(surf: GpuTriSurface) -> vec3<f32> {
    let opacity = clamp(surf.albedo_metal.a, 0.0, 1.0);
    let base = clamp(surf.albedo_metal.rgb, vec3<f32>(0.05), vec3<f32>(0.99));
    // Mistura transmissão proporcional à opacidade arquitetônica preservando saturação de vidro colorido e água.
    return mix(vec3<f32>(0.98), base, clamp(0.55 + opacity * 0.90, 0.50, 0.96));
}

fn pt_glass_shadow_tint(surf: GpuTriSurface) -> vec3<f32> {
    let tint = pt_glass_tint(surf);
    let ior = pt_glass_ior(surf);
    let f0 = pow((1.0 - ior) / (1.0 + ior), 2.0);
    let per_hit = select(pow(tint, vec3<f32>(0.65)), tint, pt_is_thin_glass(surf));
    return clamp(per_hit * (1.0 - f0 * 0.5), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn pt_emissive_decode(v: f32) -> f32 {
    return exp(v * PT_EMISSIVE_LOG_MAX) - 1.0;
}

fn pt_f0_de(albedo: vec3<f32>, metalness: f32, specular: f32) -> vec3<f32> {
    return mix(vec3<f32>(PT_DIELECTRIC_F0_SCALE * specular), albedo, metalness);
}

fn pt_f_schlick(v_dot_h: f32, f0: vec3<f32>) -> vec3<f32> {
    let x = 1.0 - clamp(v_dot_h, 0.0, 1.0);
    let x2 = x * x;
    return f0 + (vec3<f32>(1.0) - f0) * (x2 * x2 * x);
}

fn pt_d_ggx(n_dot_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let nh2 = n_dot_h * n_dot_h;
    let d = nh2 * a2 + (1.0 - nh2);
    return a2 / max(PT_PI * d * d, 1e-12);
}

fn pt_v_smith_ggx(n_dot_l: f32, n_dot_v: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let lv = n_dot_l * sqrt(n_dot_v * n_dot_v * (1.0 - a2) + a2);
    let ll = n_dot_v * sqrt(n_dot_l * n_dot_l * (1.0 - a2) + a2);
    return 0.5 / max(lv + ll, 1e-8);
}

fn pt_ortho_basis(n: vec3<f32>) -> mat2x3<f32> {
    let sign = select(-1.0, 1.0, n.z >= 0.0);
    let a = -1.0 / (sign + n.z);
    let b = n.x * n.y * a;
    let t = vec3<f32>(1.0 + sign * n.x * n.x * a, sign * b, -sign * n.x);
    let bt = vec3<f32>(b, sign + n.y * n.y * a, -n.y);
    return mat2x3<f32>(t, bt);
}

fn pt_cosine_hemisphere(u1: f32, u2: f32, n: vec3<f32>) -> vec3<f32> {
    let uu1 = clamp(u1, 0.0, 0.999999);
    let r = sqrt(uu1);
    let phi = PT_TAU * u2;
    let basis = pt_ortho_basis(n);
    let z = sqrt(max(1.0 - uu1, 0.0));
    return normalize(basis[0] * (r * cos(phi)) + basis[1] * (r * sin(phi)) + n * z);
}

fn pt_portal_hit_pdf_sa(p: vec3<f32>, dir: vec3<f32>, port: GpuPortal) -> f32 {
    let pn = port.normal_pad.xyz;
    let denom = dot(dir, pn);
    if (abs(denom) <= 1e-4) {
        return 0.0;
    }
    let t = dot(port.center_area.xyz - p, pn) / denom;
    if (t <= 0.02) {
        return 0.0;
    }
    let hit_d = p + dir * t - port.center_area.xyz;
    let uh = port.u_half.xyz;
    let vh = port.v_half.xyz;
    let u2_len = max(dot(uh, uh), 1e-8);
    let v2_len = max(dot(vh, vh), 1e-8);
    let uc = dot(hit_d, uh) / u2_len;
    let vc = dot(hit_d, vh) / v2_len;
    if (abs(uc) > 1.0 || abs(vc) > 1.0) {
        return 0.0;
    }
    let area = max(port.center_area.w, 1e-5);
    return (t * t) / (area * abs(denom));
}

fn pt_portal_weight(p: vec3<f32>, n: vec3<f32>, geom_n: vec3<f32>, port: GpuPortal) -> f32 {
    let to_c = port.center_area.xyz - p;
    if (!(dot(to_c, geom_n) > 0.15 && dot(to_c, n) > 0.15)) {
        return 0.0;
    }
    let d2 = max(dot(to_c, to_c), 0.04);
    let dc = to_c * inverseSqrt(d2);
    let cos_p = abs(dot(dc, port.normal_pad.xyz));
    if (cos_p <= 0.10) {
        return 0.0;
    }
    let cos_s = max(dot(dc, geom_n), 0.08);
    return port.center_area.w * cos_s * cos_p / d2;
}

// Amostragem por mistura (45% portal de abertura + 55% cosseno) com MIS de 1 amostra sem viés e zero arrays locais.
// Retorna dir no `.xyz` e fator escalar `pdf_cos / pdf_mix` no `.w` (`0.0` = sem portais, `-1.0` = direção rejeitada).
fn pt_sample_diffuse_portals(p: vec3<f32>, n: vec3<f32>, geom_n: vec3<f32>, u2: vec2<f32>, u_sel: f32, u_branch: f32) -> vec4<f32> {
    let n_port = min(pt_portals.counts.x, PT_MAX_PORTALS);
    if (n_port == 0u) {
        return vec4<f32>(0.0);
    }
    var w_sum = 0.0;
    for (var i = 0u; i < n_port; i = i + 1u) {
        w_sum = w_sum + pt_portal_weight(p, n, geom_n, pt_portals.rects[i]);
    }
    if (!(w_sum > 1e-5)) {
        return vec4<f32>(0.0);
    }

    var cand_dir = n;
    if (u_branch < PT_PORTAL_MIX_PROB) {
        let w_goal = u_sel * w_sum;
        var acc = 0.0;
        var picked = 0u;
        for (var i = 0u; i < n_port; i = i + 1u) {
            acc = acc + pt_portal_weight(p, n, geom_n, pt_portals.rects[i]);
            if (acc >= w_goal) {
                picked = i;
                break;
            }
        }
        let port = pt_portals.rects[picked];
        let q = port.center_area.xyz + port.u_half.xyz * (u2.x * 2.0 - 1.0) + port.v_half.xyz * (u2.y * 2.0 - 1.0);
        let to_q = q - p;
        let len2 = dot(to_q, to_q);
        if (!(len2 > 1e-6)) {
            return vec4<f32>(0.0, 0.0, 0.0, -1.0);
        }
        cand_dir = to_q * inverseSqrt(len2);
    } else {
        cand_dir = pt_cosine_hemisphere(u2.x, u2.y, n);
    }

    let n_dot_l = dot(n, cand_dir);
    if (!(n_dot_l > 0.0) || !(dot(geom_n, cand_dir) > 0.0)) {
        return vec4<f32>(cand_dir, -1.0);
    }
    let pdf_cos = n_dot_l / PT_PI;
    var pdf_port = 0.0;
    for (var j = 0u; j < n_port; j = j + 1u) {
        let port = pt_portals.rects[j];
        let wj = pt_portal_weight(p, n, geom_n, port);
        if (wj > 0.0) {
            pdf_port = pdf_port + (wj / w_sum) * pt_portal_hit_pdf_sa(p, cand_dir, port);
        }
    }
    let pdf_mix = PT_PORTAL_MIX_PROB * pdf_port + (1.0 - PT_PORTAL_MIX_PROB) * pdf_cos;
    let factor = min(pdf_cos / max(pdf_mix, 1e-6), 1.0 / (1.0 - PT_PORTAL_MIX_PROB));
    return vec4<f32>(cand_dir, factor);
}

fn pt_ggx_sample_half(u1: f32, u2: f32, alpha: f32, n: vec3<f32>) -> vec3<f32> {
    let a = max(alpha, 1e-4);
    let uu1 = clamp(u1, 0.0, 0.999999);
    let phi = PT_TAU * u2;
    let cos_t = sqrt(max((1.0 - uu1) / (1.0 + (a * a - 1.0) * uu1), 0.0));
    let sin_t = sqrt(max(1.0 - cos_t * cos_t, 0.0));
    let basis = pt_ortho_basis(n);
    return normalize(basis[0] * (sin_t * cos(phi)) + basis[1] * (sin_t * sin(phi)) + n * cos_t);
}

fn pt_ggx_sample_vndf(u1: f32, u2: f32, alpha: f32, n: vec3<f32>, v: vec3<f32>) -> vec3<f32> {
    let a = max(alpha, 1e-4);
    let basis = pt_ortho_basis(n);
    let v_local = vec3<f32>(dot(v, basis[0]), dot(v, basis[1]), max(dot(v, n), 1e-4));
    let vh = normalize(vec3<f32>(a * v_local.x, a * v_local.y, v_local.z));
    let lensq = vh.x * vh.x + vh.y * vh.y;
    let t1 = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(-vh.y, vh.x, 0.0) * inverseSqrt(lensq), lensq > 1e-12);
    let t2 = cross(vh, t1);
    let r = sqrt(clamp(u1, 0.0, 0.999999));
    let phi = PT_TAU * u2;
    var tx = r * cos(phi);
    var ty = r * sin(phi);
    let s = 0.5 * (1.0 + vh.z);
    ty = mix(sqrt(max(1.0 - tx * tx, 0.0)), ty, s);
    let tz = sqrt(max(1.0 - tx * tx - ty * ty, 0.0));
    let nh = t1 * tx + t2 * ty + vh * tz;
    let h_local = normalize(vec3<f32>(a * nh.x, a * nh.y, max(nh.z, 0.0)));
    return normalize(basis[0] * h_local.x + basis[1] * h_local.y + n * h_local.z);
}

fn pt_sky_miss(dir: vec3<f32>) -> vec3<f32> {
    let d = normalize(dir);
    if ((pt.flags.w & PT_FLAG_HAS_SKY_OCT) != 0u) {
        let uv = pt_oct_encode(d) * 0.5 + vec2<f32>(0.5);
        let sky_oct_rad = textureSampleLevel(sky_oct, sky_oct_sampler, uv, 0.0).rgb;
        return max(sky_oct_rad, vec3<f32>(0.0));
    }
    let t = clamp(d.z * 0.5 + 0.5, 0.0, 1.0);
    let sky_rad = mix(pt.sky_horizon.rgb, pt.sky_zenith.rgb, pow(t, 0.65));
    // Um raio que já escapou da geometria pelo BVH enxerga o céu físico real sem atenuação de sala fechada (`pt.lighting.w`).
    return max(sky_rad, vec3<f32>(0.0));
}

fn pt_traverse_shadow_with_glass(origin: vec3<f32>, dir: vec3<f32>, max_t: f32) -> vec3<f32> {
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, 64>;
    var sp: u32 = 1u;
    stack[0] = 0u;
    var vis = vec3<f32>(1.0);

    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;

        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = tris[index + i];
                let h = tri_hit(tri, origin, dir, 1e-3, max_t);
                if (h.x >= 0.0) {
                    let surf = tri_surfaces[tri.prim];
                    if (!pt_is_glass(surf)) {
                        return vec3<f32>(0.0);
                    }
                    vis = vis * pt_glass_shadow_tint(surf);
                    if (max(vis.r, max(vis.g, vis.b)) < 0.01) {
                        return vec3<f32>(0.0);
                    }
                }
            }
            continue;
        }

        let node = nodes[index];
        let near_l = slab(node.left_min, node.left_max, origin, inv_dir, max_t);
        var near_r = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            near_r = slab(node.right_min, node.right_max, origin, inv_dir, max_t);
        }
        let entry_l = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let entry_r = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;

        if (near_l >= 0.0 && near_r >= 0.0) {
            if (near_l <= near_r) {
                stack[sp] = entry_r;
                stack[sp + 1u] = entry_l;
            } else {
                stack[sp] = entry_l;
                stack[sp + 1u] = entry_r;
            }
            sp = sp + 2u;
        } else if (near_l >= 0.0) {
            stack[sp] = entry_l;
            sp = sp + 1u;
        } else if (near_r >= 0.0) {
            stack[sp] = entry_r;
            sp = sp + 1u;
        }
    }
    return vis;
}

fn pt_shadow_visibility(origin: vec3<f32>, dir: vec3<f32>, max_t: f32) -> vec3<f32> {
    if ((pt.flags.w & PT_FLAG_HAS_GLASS) == 0u) {
        let sh = traverse(origin, dir, 1e-3, max_t, true);
        return select(vec3<f32>(0.0), vec3<f32>(1.0), sh.hit.prim == MISS);
    }
    return pt_traverse_shadow_with_glass(origin, dir, max_t);
}

fn pt_clamp_firefly(rad: vec3<f32>, max_comp: f32) -> vec3<f32> {
    let r = max(rad, vec3<f32>(0.0));
    let peak = max(r.r, max(r.g, r.b));
    if (peak > max_comp && max_comp > 0.0) {
        return r * (max_comp / peak);
    }
    return r;
}

fn pt_sample_sun_dir(sun_axis: vec3<f32>, tan_half_angle: f32, rng: ptr<function, u32>) -> vec3<f32> {
    if (!(tan_half_angle > 0.0)) {
        return sun_axis;
    }
    let u1 = pt_rand(rng);
    let u2 = pt_rand(rng);
    let r = sqrt(u1) * tan_half_angle;
    let phi = PT_TAU * u2;
    let basis = pt_ortho_basis(sun_axis);
    return normalize(sun_axis + basis[0] * (r * cos(phi)) + basis[1] * (r * sin(phi)));
}

fn pt_eval_direct_nee(
    p: vec3<f32>,
    n: vec3<f32>,
    geom_n: vec3<f32>,
    v: vec3<f32>,
    albedo: vec3<f32>,
    f0: vec3<f32>,
    roughness: f32,
    metalness: f32,
    is_primary: bool,
    allow_local_lights: bool,
    rng: ptr<function, u32>,
) -> vec3<f32> {
    let diffuse = albedo * (1.0 - metalness);
    let alpha = roughness * roughness;
    let n_dot_v = max(dot(n, v), 1e-4);
    let p_shadow = p + geom_n * PT_RAY_BIAS_M;
    var out = vec3<f32>(0.0);

    // 1. Sol com disco solar suave (0.53°) via shadow ray no BVH.
    let sun_axis = normalize(pt.sun_dir.xyz);
    if (sun_axis.z > 0.0) {
        let geom_cos = dot(geom_n, sun_axis);
        let sun_sample = pt_sample_sun_dir(sun_axis, pt.camera_pos.w, rng);
        let n_dot_l = max(dot(n, sun_sample), 0.0);
        let facing = select(1.0, smoothstep(0.0, PT_SUN_FACING_FADE, geom_cos), is_primary);
        if (n_dot_l > 0.0 && facing > 0.0) {
            var vis = vec3<f32>(1.0);
            if (pt.flags.z != 0u) {
                vis = pt_shadow_visibility(p_shadow, sun_sample, PT_MAX_DIST);
            }
            if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
                let h = normalize(sun_sample + v);
                let n_dot_h = max(dot(n, h), 0.0);
                let v_dot_h = max(dot(v, h), 0.0);
                let spec_brdf = pt_d_ggx(n_dot_h, alpha) * pt_v_smith_ggx(n_dot_l, n_dot_v, alpha) * pt_f_schlick(v_dot_h, f0);
                let sun_e = pt.sun_color.rgb * vis * (n_dot_l * facing);
                out = out + diffuse * sun_e + min(sun_e * (PT_PI * spec_brdf), vec3<f32>(PT_HDR_F16_MAX));
            }
        }
    }

    // 2. Luzes pontuais e spot + perfil fotométrico IES com WRS nos 2 primeiros vértices (bounce 0 e 1).
    if (allow_local_lights) {
    let light_scale = PT_LIGHT_SCALE_BASE * (1.0 + pt.lighting.y);
    let n_pts = min(lights_count.count.x, PT_MAX_POINT_LIGHTS);
    var res_w_sum = 0.0;
    var res_picked_w = 0.0;
    var res_picked_idx = 0u;
    var res_picked_contrib = vec3<f32>(0.0);
    for (var i = 0u; i < n_pts; i = i + 1u) {
        let to_l_pre = lights[i].pos_range.xyz - p;
        if (dot(to_l_pre, geom_n) <= 0.0 && dot(to_l_pre, n) <= 0.0) {
            continue;
        }
        let r_pre = lights[i].pos_range.w;
        if (r_pre > 0.0 && dot(to_l_pre, to_l_pre) >= r_pre * r_pre) {
            continue;
        }
        let s = light_incident(p, lights[i]);
        if (s.visible) {
            let nl = max(dot(n, s.l), 0.0);
            if (nl > 0.0) {
                let ies = ies_profile_factor(ies_profiles, s.l, lights[i].dir_cone.xyz, lights[i].info.w);
                let h = normalize(s.l + v);
                let n_dot_h = max(dot(n, h), 0.0);
                let v_dot_h = max(dot(v, h), 0.0);
                let spec = pt_d_ggx(n_dot_h, alpha) * pt_v_smith_ggx(nl, n_dot_v, alpha) * pt_f_schlick(v_dot_h, f0);
                let incident = s.radiance * ies * nl / PT_PI * light_scale;
                let contrib = diffuse * incident + min(incident * (PT_PI * spec), vec3<f32>(PT_HDR_F16_MAX));
                if ((lights[i].info.x & LIGHT_FLAG_CAST_SHADOW) == 0u) {
                    out = out + contrib;
                } else {
                    let w = max(pt_luma(contrib), 1e-6);
                    res_w_sum = res_w_sum + w;
                    if (pt_rand(rng) * res_w_sum <= w) {
                        res_picked_w = w;
                        res_picked_idx = i;
                        res_picked_contrib = contrib;
                    }
                }
            }
        }
    }
    if (res_picked_w > 0.0) {
        let to_l = lights[res_picked_idx].pos_range.xyz - p;
        let dist_l = length(to_l);
        var vis = vec3<f32>(1.0);
        if (dist_l > 0.03) {
            vis = pt_shadow_visibility(p_shadow, to_l / dist_l, dist_l - 0.025);
        }
        if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
            out = out + res_picked_contrib * vis * (res_w_sum / res_picked_w);
        }
    }

    // 3. Luzes de área (quad/disco) + perfil IES + WRS (no máximo 1 raio de sombra por vértice).
    let n_area = min(area_lights_count.count.x, PT_MAX_AREA_LIGHTS);
    var area_w_sum = 0.0;
    var area_picked_w = 0.0;
    var area_picked_idx = 0u;
    var area_picked_contrib = vec3<f32>(0.0);
    for (var i = 0u; i < n_area; i = i + 1u) {
        let s = area_light_sample(p, n, v, diffuse, f0, roughness, area_lights[i]);
        if (s.visible) {
            let ies = ies_profile_factor(ies_profiles, s.l, area_lights[i].dir_halfh.xyz, area_lights[i].info.w);
            let contrib = (s.diffuse + s.specular) * ies * light_scale;
            if ((area_lights[i].info.y & 1u) == 0u) {
                out = out + contrib;
            } else {
                let w = max(pt_luma(contrib), 1e-6);
                area_w_sum = area_w_sum + w;
                if (pt_rand(rng) * area_w_sum <= w) {
                    area_picked_w = w;
                    area_picked_idx = i;
                    area_picked_contrib = contrib;
                }
            }
        }
    }
    if (area_picked_w > 0.0) {
        let basis = area_light_basis(normalize(area_lights[area_picked_idx].dir_halfh.xyz));
        let ju = (pt_rand(rng) * 2.0 - 1.0) * area_lights[area_picked_idx].pos_halfw.w;
        let jv = (pt_rand(rng) * 2.0 - 1.0) * max(area_lights[area_picked_idx].dir_halfh.w, area_lights[area_picked_idx].pos_halfw.w);
        let area_pt = area_lights[area_picked_idx].pos_halfw.xyz + basis.right * ju + basis.up * jv;
        let to_a = area_pt - p;
        let dist_a = length(to_a);
        var vis = vec3<f32>(1.0);
        if (dist_a > 0.04) {
            vis = pt_shadow_visibility(p_shadow, to_a / dist_a, dist_a - 0.03);
        }
        if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
            out = out + area_picked_contrib * vis * (area_w_sum / area_picked_w);
        }
    }
    }

    return out;
}

@compute @workgroup_size(8, 8, 1)
fn cs_pathtrace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w = pt.counts.x;
    let h = pt.counts.y;
    let sub_frustum = (pt.flags.w & PT_FLAG_SUB_FRUSTUM_TILE) != 0u;
    let has_glass = (pt.flags.w & PT_FLAG_HAS_GLASS) != 0u;
    let tile_w = select(pt.tile.z, w, pt.tile.z == 0u);
    let tile_h = select(pt.tile.w, h, pt.tile.w == 0u);
    if (gid.x >= tile_w || gid.y >= tile_h) {
        return;
    }
    let px = select(vec2<u32>(pt.tile.x + gid.x, pt.tile.y + gid.y), gid.xy, sub_frustum);
    if (px.x >= w || px.y >= h) {
        return;
    }
    let coord = vec2<i32>(i32(px.x), i32(px.y));
    let px_idx = px.y * w + px.x;
    let pixel_seed = select(
        px_idx,
        (pt.tile.y + gid.y) * 8192u + (pt.tile.x + gid.x),
        sub_frustum,
    );
    let sample_idx = pt.counts.z;
    let max_bounces = max(pt.counts.w, 1u);
    let spp = max(pt.flags.x, 1u);
    let prior_n = select(select(sample_idx * spp, sample_idx, sub_frustum), 0u, pt.flags.y != 0u);

    let depth = textureLoad(gbuffer_depth, coord, 0);
    let uv = (vec2<f32>(f32(px.x) + 0.5, f32(px.y) + 0.5)) / vec2<f32>(f32(w), f32(h));
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    var p0 = vec3<f32>(0.0);
    if (depth > 0.0) {
        let clip_w = pt.inv_view_proj * vec4<f32>(ndc, depth, 1.0);
        p0 = clip_w.xyz / clip_w.w;
    }

    let c_near = pt.inv_view_proj * vec4<f32>(ndc, 1.0, 1.0);
    let c_far = pt.inv_view_proj * vec4<f32>(ndc, 0.1, 1.0);
    let ray_o0 = c_near.xyz / c_near.w;
    let ray_d0 = normalize(c_far.xyz / c_far.w - ray_o0);
    var primary_glass_prim = MISS;
    var primary_glass_t = 0.0;
    if (has_glass) {
        let max_primary_t = select(PT_MAX_DIST, max(length(p0 - ray_o0) - 0.002, 1e-3), depth > 0.0);
        let g_hit = traverse(ray_o0, ray_d0, 1e-3, max_primary_t, false);
        if (g_hit.hit.prim != MISS && pt_is_glass(tri_surfaces[g_hit.hit.prim])) {
            primary_glass_prim = g_hit.hit.prim;
            primary_glass_t = g_hit.hit.t;
        }
    }

    if (depth <= 0.0 && primary_glass_prim == MISS) {
        let sky_rad = max(textureLoad(sky_color, coord, 0).rgb, vec3<f32>(0.0));
        var avg = sky_rad;
        if (prior_n > 0u) {
            let prev = accum[px_idx].rgb;
            let weight = f32(spp) / f32(prior_n + spp);
            avg = mix(prev, sky_rad, weight);
        }
        accum[px_idx] = vec4<f32>(avg, 0.0);
        textureStore(out_hdr, coord, vec4<f32>(min(avg, vec3<f32>(PT_HDR_F16_MAX)), 1.0));
        return;
    }

    // Decodificação fiel do GBuffer PBR (bounce 0 com texturas reais, normal map, anti-tiling e arestas).
    var albedo0 = vec3<f32>(0.0);
    var n0 = vec3<f32>(0.0, 0.0, 1.0);
    var rough0 = 0.5;
    var metal0 = 0.0;
    var spec0 = PT_GBUFFER_SPECULAR_UNORM;
    var emissive0 = vec3<f32>(0.0);
    var geom_n0 = vec3<f32>(0.0, 0.0, 1.0);
    var view0 = -ray_d0;
    var coat0 = 0.0;
    var coat_rough0 = 0.1;
    if (primary_glass_prim == MISS) {
        let albedo_s = textureLoad(gbuffer_albedo, coord, 0);
        albedo0 = albedo_s.rgb;
        let normal_s = textureLoad(gbuffer_normal_rough, coord, 0);
        n0 = normalize(normal_s.xyz);
        let edges = textureLoad(gbuffer_bent_normal, coord, 0);
        if (edges.w > 0.0) {
            n0 = normalize(edges.xyz);
        }
        rough0 = clamp(normal_s.w, PT_ROUGHNESS_FLOOR, 1.0);
        let mat0 = textureLoad(gbuffer_material, coord, 0);
        metal0 = mat0.r;
        let mat_alpha_bits = u32(round(mat0.a * 255.0));
        spec0 = select(PT_GBUFFER_SPECULAR_UNORM, 0.0, (mat_alpha_bits & 1u) != 0u);
        let emissive_enc = vec3<f32>(mat0.g, mat0.b, f32(mat_alpha_bits >> 1u) / 127.0);
        if (any(emissive_enc > vec3<f32>(0.0))) {
            emissive0 = vec3<f32>(pt_emissive_decode(emissive_enc.r), pt_emissive_decode(emissive_enc.g), pt_emissive_decode(emissive_enc.b));
        }
        geom_n0 = pt_oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
        view0 = normalize(pt.camera_pos.xyz - p0);
        if (dot(geom_n0, view0) < 0.0) {
            geom_n0 = -geom_n0;
        }
        if (dot(n0, view0) < 0.0) {
            n0 = -n0;
        }
        let ext0 = textureLoad(gbuffer_ext, coord, 0);
        coat0 = clamp(ext0.r, 0.0, 1.0);
        coat_rough0 = ext0.g;
    }

    var mean_rgb = vec3<f32>(0.0);
    var m2_luma = 0.0;
    var total_n = prior_n;
    if (prior_n > 0u) {
        let prev = accum[px_idx];
        mean_rgb = prev.rgb;
        m2_luma = max(prev.a, 0.0);
    }

    for (var s_i = 0u; s_i < spp; s_i = s_i + 1u) {
        let global_s = prior_n + s_i;
        var rng = pt_pcg_hash(pixel_seed ^ ((global_s + 1u) * 1664525u + 1013904223u));
        var rad = select(vec3<f32>(0.0), emissive0, primary_glass_prim == MISS);
        var throughput = vec3<f32>(1.0);
        var p = p0;
        var n = n0;
        var geom_n = geom_n0;
        var v = view0;
        var albedo = albedo0;
        var rough = rough0;
        var metal = metal0;
        var spec_v = spec0;
        var coat = coat0;
        var cur_glass_prim = primary_glass_prim;
        var cur_ray_dir = ray_d0;
        var cur_glass_p = ray_o0 + ray_d0 * primary_glass_t;
        var diffuse_bounces = 0u;
        var glass_steps = 0u;

        loop {
            if (cur_glass_prim != MISS) {
                glass_steps = glass_steps + 1u;
                if (glass_steps > PT_MAX_GLASS_STEPS) {
                    break;
                }
                let gsurf = tri_surfaces[cur_glass_prim];
                let face_n = gsurf.normal_pad.xyz;
                let from_back = dot(cur_ray_dir, face_n) > 0.0;
                let oriented_n = select(face_n, -face_n, from_back);
                let thin = pt_is_thin_glass(gsurf);
                let ior = pt_glass_ior(gsurf);
                let cos_i = abs(dot(cur_ray_dir, oriented_n));
                let f0_g = pow((1.0 - ior) / (1.0 + ior), 2.0);
                let fresnel = pt_f_schlick(cos_i, vec3<f32>(f0_g)).x;
                let g_rough = clamp(gsurf.normal_pad.w, 0.02, 0.35);
                var h_g = oriented_n;
                if (g_rough > 0.04) {
                    let ug = pt_lds2(pixel_seed, global_s, 16u + glass_steps);
                    h_g = pt_ggx_sample_half(ug.x, ug.y, g_rough * g_rough * 0.25, oriented_n);
                }

                var next_dir = cur_ray_dir;
                var next_origin = cur_glass_p + oriented_n * PT_RAY_BIAS_M;
                if (pt_rand(&rng) < fresnel) {
                    next_dir = reflect(cur_ray_dir, h_g);
                    if (dot(next_dir, oriented_n) <= 0.0) {
                        next_dir = reflect(cur_ray_dir, oriented_n);
                    }
                    next_origin = cur_glass_p + oriented_n * PT_RAY_BIAS_M;
                } else if (thin) {
                    let tint = pt_glass_tint(gsurf);
                    next_dir = cur_ray_dir;
                    if (g_rough > 0.04) {
                        let ug2 = pt_lds2(pixel_seed, global_s, 32u + glass_steps);
                        next_dir = pt_ggx_sample_half(ug2.x, ug2.y, g_rough * g_rough * 0.15, cur_ray_dir);
                    }
                    next_origin = cur_glass_p + cur_ray_dir * PT_RAY_BIAS_M;
                    throughput = throughput * tint;
                } else {
                    let eta = select(1.0 / ior, ior, from_back);
                    let refr = refract(cur_ray_dir, h_g, eta);
                    if (dot(refr, refr) < 1e-6) {
                        next_dir = reflect(cur_ray_dir, oriented_n);
                        next_origin = cur_glass_p + oriented_n * PT_RAY_BIAS_M;
                    } else {
                        next_dir = normalize(refr);
                        next_origin = cur_glass_p - oriented_n * PT_RAY_BIAS_M;
                        if (!from_back) {
                            throughput = throughput * pt_glass_tint(gsurf);
                        }
                    }
                }

                let tr_g = traverse(next_origin, next_dir, 1e-3, PT_MAX_DIST, false);
                var hit_dist = PT_MAX_DIST;
                var hit_tri = false;
                var hit_ground = false;
                if (tr_g.hit.prim != MISS) {
                    hit_dist = tr_g.hit.t;
                    hit_tri = true;
                }
                if (pt.sun_dir.w > 0.5 && next_dir.z < -1e-5) {
                    let tg = (PT_GROUND_Z_M - next_origin.z) / next_dir.z;
                    if (tg > 1e-3 && tg < hit_dist) {
                        hit_dist = tg;
                        hit_tri = false;
                        hit_ground = true;
                    }
                }
                if (!hit_tri && !hit_ground) {
                    rad = rad + pt_clamp_firefly(throughput * pt_sky_miss(next_dir), PT_INDIRECT_CLAMP);
                    break;
                }
                if (hit_tri) {
                    let next_surf = tri_surfaces[tr_g.hit.prim];
                    if (has_glass && pt_is_glass(next_surf)) {
                        cur_glass_prim = tr_g.hit.prim;
                        cur_glass_p = next_origin + next_dir * hit_dist;
                        cur_ray_dir = next_dir;
                        continue;
                    }
                    let face_hit_n = next_surf.normal_pad.xyz;
                    let dbl = next_surf.emissive_flags.w > 0.5;
                    let back = dot(next_dir, face_hit_n) > 0.0;
                    if (back && !dbl) {
                        break;
                    }
                    cur_glass_prim = MISS;
                    p = next_origin + next_dir * hit_dist;
                    v = -next_dir;
                    coat = 0.0;
                    geom_n = select(face_hit_n, -face_hit_n, back);
                    n = geom_n;
                    albedo = next_surf.albedo_metal.rgb;
                    metal = next_surf.albedo_metal.a;
                    rough = clamp(next_surf.normal_pad.w, PT_ROUGHNESS_FLOOR, 1.0);
                    spec_v = PT_GBUFFER_SPECULAR_UNORM;
                    rad = rad + pt_clamp_firefly(throughput * next_surf.emissive_flags.rgb, PT_EMISSIVE_INDIRECT_CLAMP);
                } else {
                    cur_glass_prim = MISS;
                    p = next_origin + next_dir * hit_dist;
                    v = -next_dir;
                    coat = 0.0;
                    geom_n = vec3<f32>(0.0, 0.0, 1.0);
                    n = geom_n;
                    albedo = pt.ground_color.rgb;
                    metal = 0.0;
                    rough = clamp(pt.ground_color.w, PT_ROUGHNESS_FLOOR, 1.0);
                    spec_v = PT_GBUFFER_SPECULAR_UNORM;
                }
            }

            let eff_max_bounces = select(min(max_bounces, 4u), max_bounces, glass_steps > 0u);
            if (diffuse_bounces >= eff_max_bounces) {
                break;
            }
            let f0 = pt_f0_de(albedo, metal, spec_v);
            let allow_local = diffuse_bounces == 0u || pt.sun_dir.z <= 0.0;
            let direct = pt_eval_direct_nee(p, n, geom_n, v, albedo, f0, rough, metal, diffuse_bounces == 0u && glass_steps == 0u, allow_local, &rng);
            let contrib_v = throughput * direct;
            if (diffuse_bounces == 0u) {
                rad = rad + contrib_v;
            } else {
                rad = rad + pt_clamp_firefly(contrib_v, PT_INDIRECT_CLAMP);
            }

            if (diffuse_bounces + 1u >= eff_max_bounces) {
                break;
            }
            if (diffuse_bounces >= PT_RR_MIN_BOUNCE) {
                let peak = max(throughput.r, max(throughput.g, throughput.b));
                let max_p = select(0.65, 0.90, diffuse_bounces == 1u);
                let scale_p = select(0.80, 1.0, diffuse_bounces == 1u);
                let surv = clamp(peak * scale_p, PT_RR_MIN_PROB, max_p);
                if (pt_rand(&rng) > surv) {
                    break;
                }
                throughput = throughput / surv;
            }

            let n_dot_v = max(dot(n, v), 1e-4);
            let fres_est = pt_f_schlick(n_dot_v, max(f0, vec3<f32>(0.04 * coat)));
            let diffuse_col = albedo * (1.0 - metal);
            let w_spec = pt_luma(fres_est);
            let w_diff = pt_luma(diffuse_col);
            let w_tot = w_spec + w_diff;
            if (!(w_tot > 1e-6)) {
                break;
            }
            let p_spec = select(clamp(w_spec / w_tot, 0.05, 0.98), 0.0, w_spec <= 1e-4);
            let u2 = pt_lds2(pixel_seed, global_s, diffuse_bounces);
            var next_dir = n;

            if (p_spec > 0.0 && pt_rand(&rng) < p_spec) {
                let r_eff = mix(rough, max(coat_rough0 * coat_rough0, PT_ROUGHNESS_FLOOR), coat * 0.65);
                let alpha = r_eff * r_eff;
                let h_vec = pt_ggx_sample_vndf(u2.x, u2.y, alpha, n, v);
                next_dir = reflect(-v, h_vec);
                let n_dot_l = dot(n, next_dir);
                if (!(n_dot_l > 0.0) || !(dot(geom_n, next_dir) > 0.0)) {
                    break;
                }
                let v_dot_h = max(dot(v, h_vec), 1e-4);
                let fres = pt_f_schlick(v_dot_h, max(f0, vec3<f32>(0.04 * coat)));
                let vis = pt_v_smith_ggx(n_dot_l, n_dot_v, alpha);
                let a2 = alpha * alpha;
                let g2_over_g1 = 2.0 * n_dot_l * (n_dot_v + sqrt(n_dot_v * n_dot_v * (1.0 - a2) + a2)) * vis;
                let weight = fres * clamp(g2_over_g1, 0.0, 1.0) / p_spec;
                throughput = throughput * min(weight, vec3<f32>(2.5));
            } else {
                let p_diff = max(1.0 - p_spec, 1e-4);
                let gi_gain = clamp(pt.sky_horizon.w, 0.0, 2.0);
                var portal_handled = false;
                if (diffuse_bounces == 0u && (pt.flags.w & PT_FLAG_HAS_PORTALS) != 0u && pt_portals.counts.x > 0u) {
                    let u_sel = pt_rand(&rng);
                    let u_br = pt_rand(&rng);
                    let pr = pt_sample_diffuse_portals(p, n, geom_n, u2, u_sel, u_br);
                    if (pr.w < 0.0) {
                        break;
                    }
                    if (pr.w > 0.0) {
                        next_dir = pr.xyz;
                        throughput = throughput * (diffuse_col * gi_gain * pr.w / p_diff);
                        portal_handled = true;
                    }
                }
                if (!portal_handled) {
                    next_dir = pt_cosine_hemisphere(u2.x, u2.y, n);
                    if (!(dot(geom_n, next_dir) > 0.0)) {
                        break;
                    }
                    throughput = throughput * (diffuse_col * gi_gain / p_diff);
                }
            }

            let origin = p + geom_n * PT_RAY_BIAS_M;
            let tr = traverse(origin, next_dir, 1e-3, PT_MAX_DIST, false);
            var hit_dist = PT_MAX_DIST;
            var hit_tri = false;
            var hit_ground = false;
            if (tr.hit.prim != MISS) {
                hit_dist = tr.hit.t;
                hit_tri = true;
            }
            if (pt.sun_dir.w > 0.5 && next_dir.z < -1e-5) {
                let tg = (PT_GROUND_Z_M - origin.z) / next_dir.z;
                if (tg > 1e-3 && tg < hit_dist) {
                    hit_dist = tg;
                    hit_tri = false;
                    hit_ground = true;
                }
            }
            if (!hit_tri && !hit_ground) {
                rad = rad + pt_clamp_firefly(throughput * pt_sky_miss(next_dir), PT_INDIRECT_CLAMP);
                break;
            }

            if (hit_tri) {
                let surf = tri_surfaces[tr.hit.prim];
                if (has_glass && pt_is_glass(surf)) {
                    cur_glass_prim = tr.hit.prim;
                    cur_glass_p = origin + next_dir * hit_dist;
                    cur_ray_dir = next_dir;
                    diffuse_bounces = diffuse_bounces + 1u;
                    continue;
                }
                let face_n = surf.normal_pad.xyz;
                let double_sided = surf.emissive_flags.w > 0.5;
                let from_back = dot(next_dir, face_n) > 0.0;
                if (from_back && !double_sided) {
                    break;
                }
                p = origin + next_dir * hit_dist;
                v = -next_dir;
                coat = 0.0;
                geom_n = select(face_n, -face_n, from_back);
                n = geom_n;
                albedo = surf.albedo_metal.rgb;
                metal = surf.albedo_metal.a;
                rough = clamp(surf.normal_pad.w, PT_ROUGHNESS_FLOOR, 1.0);
                spec_v = PT_GBUFFER_SPECULAR_UNORM;
                rad = rad + pt_clamp_firefly(throughput * surf.emissive_flags.rgb, PT_EMISSIVE_INDIRECT_CLAMP);
            } else {
                p = origin + next_dir * hit_dist;
                v = -next_dir;
                coat = 0.0;
                geom_n = vec3<f32>(0.0, 0.0, 1.0);
                n = geom_n;
                albedo = pt.ground_color.rgb;
                metal = 0.0;
                rough = clamp(pt.ground_color.w, PT_ROUGHNESS_FLOOR, 1.0);
                spec_v = PT_GBUFFER_SPECULAR_UNORM;
            }
            diffuse_bounces = diffuse_bounces + 1u;
        }

        if (pt.lighting.x > 0.0 && depth > 0.0 && primary_glass_prim == MISS) {
            let dist_m = length(p0 - ray_o0);
            let fog_t = clamp(1.0 - exp(-dist_m * pt.lighting.x * 0.0055), 0.0, 0.65);
            let haze = pt_sky_miss(ray_d0) * vec3<f32>(0.76, 0.84, 0.94);
            rad = mix(rad, haze, fog_t);
        }
        let sample_rad = pt_clamp_firefly(rad, pt.lighting.z);
        total_n = total_n + 1u;
        let lum_new = pt_luma(sample_rad);
        let lum_old = pt_luma(mean_rgb);
        mean_rgb = mean_rgb + (sample_rad - mean_rgb) / f32(total_n);
        let lum_after = pt_luma(mean_rgb);
        m2_luma = max(m2_luma + (lum_new - lum_old) * (lum_new - lum_after), 0.0);
    }

    accum[px_idx] = vec4<f32>(mean_rgb, m2_luma);
    textureStore(out_hdr, coord, vec4<f32>(min(mean_rgb, vec3<f32>(PT_HDR_F16_MAX)), 1.0));
}
