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

@group(0) @binding(0) var<uniform> pt: PathTraceUniform;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> tri_surfaces: array<GpuTriSurface>;
@group(0) @binding(4) var<storage, read_write> accum: array<vec4<f32>>;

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
const PT_R2_ALPHA: vec2<f32> = vec2<f32>(0.7548776662, 0.5698402909);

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

fn pt_ggx_sample_half(u1: f32, u2: f32, alpha: f32, n: vec3<f32>) -> vec3<f32> {
    let a = max(alpha, 1e-4);
    let uu1 = clamp(u1, 0.0, 0.999999);
    let phi = PT_TAU * u2;
    let cos_t = sqrt(max((1.0 - uu1) / (1.0 + (a * a - 1.0) * uu1), 0.0));
    let sin_t = sqrt(max(1.0 - cos_t * cos_t, 0.0));
    let basis = pt_ortho_basis(n);
    return normalize(basis[0] * (sin_t * cos(phi)) + basis[1] * (sin_t * sin(phi)) + n * cos_t);
}

fn pt_sky_miss(dir: vec3<f32>) -> vec3<f32> {
    let t = clamp(dir.z * 0.5 + 0.5, 0.0, 1.0);
    let sky_rad = mix(pt.sky_horizon.rgb, pt.sky_zenith.rgb, pow(t, 0.65));
    let night = pt.sky_zenith.w;
    let moonlight = vec3<f32>(0.008, 0.011, 0.018) * night;
    // Um raio que já escapou da geometria pelo BVH enxerga o céu físico real sem atenuação de sala fechada (`pt.lighting.w`).
    return max(sky_rad * (1.0 - night * 0.85) + moonlight, vec3<f32>(0.0));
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
            var vis = 1.0;
            if (pt.flags.z != 0u) {
                let tr = traverse(p_shadow, sun_sample, 1e-3, PT_MAX_DIST, true);
                if (tr.hit.prim != MISS) {
                    vis = 0.0;
                }
            }
            if (vis > 0.0) {
                let h = normalize(sun_sample + v);
                let n_dot_h = max(dot(n, h), 0.0);
                let v_dot_h = max(dot(v, h), 0.0);
                let spec_brdf = pt_d_ggx(n_dot_h, alpha) * pt_v_smith_ggx(n_dot_l, n_dot_v, alpha) * pt_f_schlick(v_dot_h, f0);
                let sun_e = pt.sun_color.rgb * (n_dot_l * vis * facing);
                out = out + diffuse * sun_e + min(sun_e * (PT_PI * spec_brdf), vec3<f32>(PT_HDR_F16_MAX));
            }
        }
    }

    // 2. Luzes pontuais e spot + perfil fotométrico IES com WRS (no máximo 1 raio de sombra por vértice).
    let light_scale = PT_LIGHT_SCALE_BASE * (1.0 + pt.lighting.y);
    let n_pts = min(lights_count.count.x, PT_MAX_POINT_LIGHTS);
    var res_w_sum = 0.0;
    var res_picked_w = 0.0;
    var res_picked_idx = 0u;
    var res_picked_contrib = vec3<f32>(0.0);
    for (var i = 0u; i < n_pts; i = i + 1u) {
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
        var vis = true;
        if (dist_l > 0.03) {
            let sh = traverse(p_shadow, to_l / dist_l, 1e-3, dist_l - 0.025, true);
            vis = sh.hit.prim == MISS;
        }
        if (vis) {
            out = out + res_picked_contrib * (res_w_sum / res_picked_w);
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
        var vis = true;
        if (dist_a > 0.04) {
            let sh = traverse(p_shadow, to_a / dist_a, 1e-3, dist_a - 0.03, true);
            vis = sh.hit.prim == MISS;
        }
        if (vis) {
            out = out + area_picked_contrib * (area_w_sum / area_picked_w);
        }
    }

    return out;
}

@compute @workgroup_size(8, 8, 1)
fn cs_pathtrace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w = pt.counts.x;
    let h = pt.counts.y;
    let tile_w = select(pt.tile.z, w, pt.tile.z == 0u);
    let tile_h = select(pt.tile.w, h, pt.tile.w == 0u);
    if (gid.x >= tile_w || gid.y >= tile_h) {
        return;
    }
    let px = vec2<u32>(pt.tile.x + gid.x, pt.tile.y + gid.y);
    if (px.x >= w || px.y >= h) {
        return;
    }
    let coord = vec2<i32>(i32(px.x), i32(px.y));
    let px_idx = px.y * w + px.x;
    let sample_idx = pt.counts.z;
    let max_bounces = max(pt.counts.w, 1u);
    let spp = max(pt.flags.x, 1u);

    let depth = textureLoad(gbuffer_depth, coord, 0);
    if (depth <= 0.0) {
        let sky_rad = max(textureLoad(sky_color, coord, 0).rgb, vec3<f32>(0.0));
        var avg = sky_rad;
        if (pt.flags.y == 0u && sample_idx > 0u) {
            let prev = accum[px_idx].rgb;
            let weight = 1.0 / f32(sample_idx + 1u);
            avg = mix(prev, sky_rad, weight);
        }
        accum[px_idx] = vec4<f32>(avg, 1.0);
        textureStore(out_hdr, coord, vec4<f32>(min(avg, vec3<f32>(PT_HDR_F16_MAX)), 1.0));
        return;
    }

    // Decodificação fiel do GBuffer PBR (bounce 0 com texturas reais, normal map, anti-tiling e arestas).
    let uv = (vec2<f32>(f32(px.x) + 0.5, f32(px.y) + 0.5)) / vec2<f32>(f32(w), f32(h));
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let clip_w = pt.inv_view_proj * vec4<f32>(ndc, depth, 1.0);
    let p0 = clip_w.xyz / clip_w.w;

    let albedo_s = textureLoad(gbuffer_albedo, coord, 0);
    let albedo0 = albedo_s.rgb;
    let normal_s = textureLoad(gbuffer_normal_rough, coord, 0);
    var n0 = normalize(normal_s.xyz);
    let edges = textureLoad(gbuffer_bent_normal, coord, 0);
    if (edges.w > 0.0) {
        n0 = normalize(edges.xyz);
    }
    let rough0 = clamp(normal_s.w, PT_ROUGHNESS_FLOOR, 1.0);
    let mat0 = textureLoad(gbuffer_material, coord, 0);
    let metal0 = mat0.r;
    let mat_alpha_bits = u32(round(mat0.a * 255.0));
    let spec0 = select(PT_GBUFFER_SPECULAR_UNORM, 0.0, (mat_alpha_bits & 1u) != 0u);
    let emissive_enc = vec3<f32>(mat0.g, mat0.b, f32(mat_alpha_bits >> 1u) / 127.0);
    var emissive0 = vec3<f32>(0.0);
    if (any(emissive_enc > vec3<f32>(0.0))) {
        emissive0 = vec3<f32>(pt_emissive_decode(emissive_enc.r), pt_emissive_decode(emissive_enc.g), pt_emissive_decode(emissive_enc.b));
    }
    var geom_n0 = pt_oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
    let view0 = normalize(pt.camera_pos.xyz - p0);
    if (dot(geom_n0, view0) < 0.0) {
        geom_n0 = -geom_n0;
    }
    if (dot(n0, view0) < 0.0) {
        n0 = -n0;
    }
    // Se houver clearcoat forte na superfície primária, considera rugosidade efetiva para o lóbulo de reflexo.
    let ext0 = textureLoad(gbuffer_ext, coord, 0);
    let coat0 = clamp(ext0.r, 0.0, 1.0);

    var spp_sum = vec3<f32>(0.0);
    for (var s_i = 0u; s_i < spp; s_i = s_i + 1u) {
        let global_s = sample_idx * spp + s_i;
        var rng = pt_pcg_hash(px_idx ^ ((global_s + 1u) * 1664525u + 1013904223u));
        var rad = emissive0;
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

        for (var bounce = 0u; bounce < max_bounces; bounce = bounce + 1u) {
            let f0 = pt_f0_de(albedo, metal, spec_v);
            let direct = pt_eval_direct_nee(p, n, geom_n, v, albedo, f0, rough, metal, bounce == 0u, &rng);
            let contrib_v = throughput * direct;
            if (bounce == 0u) {
                rad = rad + contrib_v;
            } else {
                rad = rad + pt_clamp_firefly(contrib_v, PT_INDIRECT_CLAMP);
            }

            if (bounce + 1u >= max_bounces) {
                break;
            }
            if (bounce >= PT_RR_MIN_BOUNCE) {
                let peak = max(throughput.r, max(throughput.g, throughput.b));
                let surv = clamp(peak, PT_RR_MIN_PROB, PT_RR_MAX_PROB);
                if (pt_rand(&rng) > surv) {
                    break;
                }
                throughput = throughput / surv;
            }

            let n_dot_v = max(dot(n, v), 1e-4);
            let fres_est = pt_f_schlick(n_dot_v, max(f0, vec3<f32>(0.04 * coat)));
            let diffuse_col = albedo * (1.0 - metal);
            // Evita divisão por p_spec = 0.05 em paredes/tetos foscos; superfícies brilhantes/metálicas ainda amostram GGX.
            let gloss = 1.0 - smoothstep(0.35, 0.75, rough);
            let w_spec = pt_luma(fres_est) * max(metal, gloss);
            let w_diff = pt_luma(diffuse_col);
            let w_tot = w_spec + w_diff;
            if (!(w_tot > 1e-6)) {
                break;
            }
            let p_spec = select(clamp(w_spec / w_tot, 0.10, 0.98), 0.0, w_spec <= 1e-4);
            let u2 = pt_lds2(px_idx, global_s, bounce);
            var next_dir = n;

            if (p_spec > 0.0 && pt_rand(&rng) < p_spec) {
                let r_eff = mix(rough, max(ext0.g * ext0.g, PT_ROUGHNESS_FLOOR), coat * 0.65);
                let alpha = r_eff * r_eff;
                let h_vec = pt_ggx_sample_half(u2.x, u2.y, alpha, n);
                next_dir = reflect(-v, h_vec);
                let n_dot_l = dot(n, next_dir);
                if (!(n_dot_l > 0.0) || !(dot(geom_n, next_dir) > 0.0)) {
                    break;
                }
                let n_dot_h = max(dot(n, h_vec), 1e-4);
                let v_dot_h = max(dot(v, h_vec), 1e-4);
                let fres = pt_f_schlick(v_dot_h, max(f0, vec3<f32>(0.04 * coat)));
                let vis = pt_v_smith_ggx(n_dot_l, n_dot_v, alpha);
                let weight = fres * (4.0 * n_dot_l * v_dot_h * vis / n_dot_h) / p_spec;
                throughput = throughput * min(weight, vec3<f32>(3.0));
            } else {
                next_dir = pt_cosine_hemisphere(u2.x, u2.y, n);
                if (!(dot(geom_n, next_dir) > 0.0)) {
                    break;
                }
                let p_diff = max(1.0 - p_spec, 1e-4);
                let gi_gain = clamp(pt.sky_horizon.w, 0.0, 2.0);
                throughput = throughput * (diffuse_col * gi_gain / p_diff);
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

            p = origin + next_dir * hit_dist;
            v = -next_dir;
            coat = 0.0;
            if (hit_tri) {
                let surf = tri_surfaces[tr.hit.prim];
                let face_n = surf.normal_pad.xyz;
                let double_sided = surf.emissive_flags.w > 0.5;
                let from_back = dot(next_dir, face_n) > 0.0;
                if (from_back && !double_sided) {
                    break;
                }
                geom_n = select(face_n, -face_n, from_back);
                n = geom_n;
                albedo = surf.albedo_metal.rgb;
                metal = surf.albedo_metal.a;
                rough = clamp(surf.normal_pad.w, PT_ROUGHNESS_FLOOR, 1.0);
                spec_v = PT_GBUFFER_SPECULAR_UNORM;
                rad = rad + pt_clamp_firefly(throughput * surf.emissive_flags.rgb, PT_INDIRECT_CLAMP);
            } else {
                geom_n = vec3<f32>(0.0, 0.0, 1.0);
                n = geom_n;
                albedo = pt.ground_color.rgb;
                metal = 0.0;
                rough = clamp(pt.ground_color.w, PT_ROUGHNESS_FLOOR, 1.0);
                spec_v = PT_GBUFFER_SPECULAR_UNORM;
            }
        }
        spp_sum = spp_sum + pt_clamp_firefly(rad, pt.lighting.z);
    }

    let sample_rad = spp_sum / f32(spp);
    var avg = sample_rad;
    if (pt.flags.y == 0u && sample_idx > 0u) {
        let prev = accum[px_idx].rgb;
        let weight = 1.0 / f32(sample_idx + 1u);
        avg = mix(prev, sample_rad, weight);
    }
    accum[px_idx] = vec4<f32>(avg, 1.0);
    textureStore(out_hdr, coord, vec4<f32>(min(avg, vec3<f32>(PT_HDR_F16_MAX)), 1.0));
}
