// DDGI Trace (`cs_ddgi_trace`): traça raios das sondas em mundo contra o BVH + chão + luzes + multibounce.
// Concatenado após `rt_core.wgsl`, `lights.wgsl` e `area_lights.wgsl` (não redeclara seus structs/constantes).

struct GpuTriSurface {
    albedo_metal: vec4<f32>,
    emissive_flags: vec4<f32>,
    normal_pad: vec4<f32>,
};

struct DdgiRayHit {
    rad_dist: vec4<f32>,
    dir_pad: vec4<f32>,
};

struct DdgiFrame {
    grid_origin: vec4<f32>,
    grid_spacing: vec4<f32>,
    grid_counts: vec4<u32>,
    dispatch: vec4<u32>,
    params: vec4<f32>,
    bias: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    ground_color: vec4<f32>,
    rotation: vec4<f32>,
    atlas: vec4<u32>,
};

@group(0) @binding(0) var<uniform> ddgi: DdgiFrame;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> tri_surfaces: array<GpuTriSurface>;
@group(0) @binding(4) var<storage, read> probe_offsets: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> ray_hits: array<DdgiRayHit>;

@group(1) @binding(0) var<uniform> lights_count: LightsCount;
@group(1) @binding(1) var<storage, read> lights: array<GpuLight>;
@group(1) @binding(2) var<uniform> area_lights_count: AreaLightsCount;
@group(1) @binding(3) var<storage, read> area_lights: array<GpuAreaLight>;

@group(2) @binding(0) var prev_irradiance: texture_2d<f32>;
@group(2) @binding(1) var prev_depth: texture_2d<f32>;
@group(2) @binding(2) var atlas_sampler: sampler;

const DDGI_TAU: f32 = 6.283185307179586;
const DDGI_PHI_GOLDEN: f32 = 0.6180339887498949;
const DDGI_MAX_DIST: f32 = 200.0;
// spec: espelho de `params.rs::DDGI_LIGHT_SAMPLES`.
const DDGI_LIGHT_SAMPLES: u32 = 4u;
// Capacidade da lista própria de luzes das sondas (todas as do projeto).
const DDGI_MAX_POINT_LIGHTS: u32 = 512u;
const DDGI_MAX_AREA_LIGHTS: u32 = 64u;
const DDGI_IRRAD_INNER: u32 = 6u;
const DDGI_DEPTH_INNER: u32 = 14u;
const DDGI_GROUND_Z_M: f32 = -0.01;
const DDGI_WORKGROUP_SIZE: u32 = 64u;
const LIGHT_TO_RASTER_SCALE: f32 = 7.5e-5;
// spec: ficha W73 §sondas — mesmo teste de lado da composição (`params.rs::DDGI_PROBE_SIDE_EPS`): o rebote
// entre sondas não pode atravessar uma parede fina por uma direção rasante.
const DDGI_TRACE_SIDE_EPS: f32 = 0.005;
// spec: ficha W73 §sondas (rodada 2 + fix g-027-fix) — mesmo limiar de sonda externa da composição (`params.rs::DDGI_EXTERNAL_PROBE_SKY_MIN`).
const DDGI_EXTERNAL_PROBE_SKY_MIN: f32 = 0.1;

fn ddgi_fibonacci(index: u32, count: u32, probe_idx: u32) -> vec3<f32> {
    let n = max(f32(count), 1.0);
    let phi = DDGI_TAU * fract(f32(index) * DDGI_PHI_GOLDEN + f32(probe_idx) * 0.7548776662);
    let z = 1.0 - (2.0 * f32(index) + 1.0) / n;
    let r = sqrt(max(1.0 - z * z, 0.0));
    return vec3<f32>(cos(phi) * r, sin(phi) * r, z);
}

fn ddgi_rotate_quat(v: vec3<f32>, q: vec4<f32>) -> vec3<f32> {
    let uv = cross(q.xyz, v);
    let uuv = cross(q.xyz, uv);
    return v + 2.0 * (q.w * uv + uuv);
}

fn ddgi_sign_nz(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn ddgi_oct_encode(n: vec3<f32>) -> vec2<f32> {
    let s = max(abs(n.x) + abs(n.y) + abs(n.z), 1e-8);
    var p = n.xy / s;
    if (n.z < 0.0) {
        p = (vec2<f32>(1.0) - abs(p.yx)) * ddgi_sign_nz(p);
    }
    return p;
}

fn ddgi_atlas_uv(probe_index: u32, dir: vec3<f32>, inner_size: u32, tile_size: u32) -> vec2<f32> {
    let cols = ddgi.atlas.x;
    let rows = ddgi.atlas.y;
    let oct = ddgi_oct_encode(normalize(dir));
    let col = probe_index % cols;
    let row = probe_index / cols;
    let u = 1.0 + (oct.x * 0.5 + 0.5) * f32(inner_size);
    let v = 1.0 + (oct.y * 0.5 + 0.5) * f32(inner_size);
    return vec2<f32>(
        (f32(col * tile_size) + u) / f32(cols * tile_size),
        (f32(row * tile_size) + v) / f32(rows * tile_size),
    );
}

fn ddgi_clamp_radiance(rad: vec3<f32>, max_comp: f32) -> vec3<f32> {
    let r = max(rad, vec3<f32>(0.0));
    let peak = max(r.r, max(r.g, r.b));
    if (peak > max_comp && max_comp > 0.0) {
        return r * (max_comp / peak);
    }
    return r;
}

fn ddgi_sky_miss(dir: vec3<f32>) -> vec3<f32> {
    let t = clamp(dir.z * 0.5 + 0.5, 0.0, 1.0);
    let sky_rad = mix(ddgi.sky_horizon.rgb, ddgi.sky_zenith.rgb, pow(t, 0.65));
    return max(sky_rad, vec3<f32>(0.0)) * ddgi.params.w;
}

fn sample_prev_ddgi(world_pos: vec3<f32>, normal: vec3<f32>, view: vec3<f32>) -> vec3<f32> {
    let min_step = min(min(ddgi.grid_spacing.x, ddgi.grid_spacing.y), ddgi.grid_spacing.z);
    let bias_step = min(min_step, 1.2);
    let sample_pos = world_pos + (normal * ddgi.bias.x + view * ddgi.bias.y) * bias_step;
    let rel = (sample_pos - ddgi.grid_origin.xyz) / ddgi.grid_spacing.xyz;
    let max_idx = vec3<f32>(ddgi.grid_counts.xyz) - vec3<f32>(1.0);
    let fora = any(rel < vec3<f32>(0.0)) || any(rel > max_idx);
    // Interior (`grid_spacing.w`): fora da grade valem as sondas da borda que o ponto enxerga, como na composição.
    if (fora && ddgi.grid_spacing.w < 0.5) {
        return ddgi_sky_miss(normal);
    }
    let base = clamp(vec3<i32>(floor(rel)), vec3<i32>(0), vec3<i32>(ddgi.grid_counts.xyz) - vec3<i32>(2));
    let alpha = clamp(rel - vec3<f32>(base), vec3<f32>(0.0), vec3<f32>(1.0));
    let gx = i32(ddgi.grid_counts.x);
    let gy = i32(ddgi.grid_counts.y);
    var sum_irr = vec3<f32>(0.0);
    var sum_w = 0.0;

    var depth_samples: array<vec4<f32>, 8>;
    var probe_positions: array<vec3<f32>, 8>;
    var gates: array<f32, 8>;
    var tris: array<f32, 8>;
    var dists: array<f32, 8>;
    var actives: array<bool, 8>;
    var min_front_sky = 1.0;

    for (var i = 0u; i < 8u; i = i + 1u) {
        let off = vec3<i32>(i32(i & 1u), i32((i >> 1u) & 1u), i32((i >> 2u) & 1u));
        let p_coord = base + off;
        let probe_idx = u32((p_coord.z * gy + p_coord.y) * gx + p_coord.x);
        let po = probe_offsets[probe_idx];
        if (po.w <= 0.5) {
            actives[i] = false;
            continue;
        }
        actives[i] = true;
        let probe_pos = ddgi.grid_origin.xyz + vec3<f32>(p_coord) * ddgi.grid_spacing.xyz + po.xyz;
        probe_positions[i] = probe_pos;
        let unbias_to_probe = probe_pos - world_pos;
        let dir_unbias = select(normal, unbias_to_probe / max(length(unbias_to_probe), 1e-4), dot(unbias_to_probe, unbias_to_probe) > 1e-8);
        let bias_to_probe = probe_pos - sample_pos;
        let dist = length(bias_to_probe);
        let dir_bias = select(-dir_unbias, -bias_to_probe / dist, dist > 1e-4);
        let trilinear = select(1.0 - alpha.x, alpha.x, off.x == 1)
            * select(1.0 - alpha.y, alpha.y, off.y == 1)
            * select(1.0 - alpha.z, alpha.z, off.z == 1);
        let front_plane = clamp((dot(dir_unbias, normal) + DDGI_TRACE_SIDE_EPS) / (2.0 * DDGI_TRACE_SIDE_EPS), 0.0, 1.0);
        let plane_gate = front_plane * front_plane * (3.0 - 2.0 * front_plane);
        let backface = max(dot(dir_unbias, normal) * 0.5 + 0.5, 0.0);
        let gate = (backface * backface) * plane_gate;

        let uv_d = ddgi_atlas_uv(probe_idx, dir_bias, DDGI_DEPTH_INNER, ddgi.atlas.w);
        let ds = textureSampleLevel(prev_depth, atlas_sampler, uv_d, 0.0);
        depth_samples[i] = ds;
        gates[i] = gate;
        tris[i] = trilinear;
        dists[i] = dist;
        if (gate > 1e-3 && trilinear > 1e-4) {
            min_front_sky = min(min_front_sky, clamp(ds.a, 0.0, 1.0));
        }
    }

    let has_sky = dot(ddgi.sky_zenith.rgb + ddgi.sky_horizon.rgb, vec3<f32>(1.0)) > 0.02;
    let interior_has_closed_probe = has_sky && min_front_sky < 0.18;

    for (var i = 0u; i < 8u; i = i + 1u) {
        if (!actives[i]) {
            continue;
        }
        let off = vec3<i32>(i32(i & 1u), i32((i >> 1u) & 1u), i32((i >> 2u) & 1u));
        let p_coord = base + off;
        let probe_idx = u32((p_coord.z * gy + p_coord.y) * gx + p_coord.x);
        let trilinear = tris[i];
        let gate = gates[i];
        let dist = dists[i];
        let depth_sample = depth_samples[i];
        let moments = depth_sample.rg;
        let probe_sky = clamp(depth_sample.a, 0.0, 1.0);

        let blocked = dist > moments.x;
        let external_blocked = interior_has_closed_probe && blocked && probe_sky > DDGI_EXTERNAL_PROBE_SKY_MIN;
        let sky_gap = probe_sky - min_front_sky;
        let exterior_wall_leak = interior_has_closed_probe && probe_sky > 0.26 && sky_gap > 0.22;
        let sky_leak_fade = select(1.0, 1.0 - smoothstep(0.12, 0.22, sky_gap), interior_has_closed_probe && probe_sky > 0.20 && sky_gap > 0.12);
        if (external_blocked || exterior_wall_leak) {
            continue;
        }

        var w = gate * sky_leak_fade;
        if (blocked) {
            let variance = max(moments.y - moments.x * moments.x, 0.012);
            let delta = dist - moments.x;
            let cheb = variance / (variance + delta * delta);
            w = w * max(cheb * cheb * cheb, 0.0);
        }
        let crush = 0.12;
        if (w < crush) {
            w = w * (w / crush);
        }
        w = w * trilinear;
        if (w <= 1e-5) {
            continue;
        }
        let p_vis = world_pos + normal * 0.015;
        let to_probe_v = probe_positions[i] - p_vis;
        let dist_v = length(to_probe_v);
        if (dist_v > 0.05) {
            let vis = traverse(p_vis, to_probe_v / dist_v, 1e-3, dist_v - 0.03, true);
            if (vis.hit.prim != MISS) {
                continue;
            }
        }
        let uv_i = ddgi_atlas_uv(probe_idx, normal, DDGI_IRRAD_INNER, ddgi.atlas.z);
        let irr_enc = max(textureSampleLevel(prev_irradiance, atlas_sampler, uv_i, 0.0).rgb, vec3<f32>(0.0));
        let irr = irr_enc * irr_enc;
        sum_irr = sum_irr + irr * w;
        sum_w = sum_w + w;
    }
    if (sum_w <= 1e-6) {
        return select(vec3<f32>(0.0), ddgi_sky_miss(normal), fora);
    }
    return sum_irr / sum_w;
}

fn ddgi_luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

// Contribuição difusa da luz local `i` (pontuais primeiro, depois as de área), sem o teste de sombra.
fn ddgi_light_unshadowed(i: u32, n_pts: u32, p_hit: vec3<f32>, n_hit: vec3<f32>, dir: vec3<f32>, diffuse: vec3<f32>) -> vec3<f32> {
    if (i < n_pts) {
        let s = light_incident(p_hit, lights[i]);
        let nl = max(dot(n_hit, s.l), 0.0);
        if (!s.visible || nl <= 0.0) {
            return vec3<f32>(0.0);
        }
        return diffuse * s.radiance * (nl / AREA_LIGHT_PI);
    }
    let a = area_light_sample(p_hit, n_hit, -dir, diffuse, vec3<f32>(0.04), 1.0, area_lights[i - n_pts]);
    if (!a.visible) {
        return vec3<f32>(0.0);
    }
    return a.diffuse;
}

fn ddgi_light_visible(i: u32, n_pts: u32, p_hit: vec3<f32>, p_shadow: vec3<f32>) -> bool {
    if (i < n_pts) {
        if ((lights[i].info.x & LIGHT_FLAG_CAST_SHADOW) == 0u) {
            return true;
        }
        let to = lights[i].pos_range.xyz - p_hit;
        let d = length(to);
        return d <= 0.02 || traverse(p_shadow, to / d, 1e-4, d - 0.008, true).hit.prim == MISS;
    }
    if ((area_lights[i - n_pts].info.y & 1u) == 0u) {
        return true;
    }
    let to = area_lights[i - n_pts].pos_halfw.xyz - p_hit;
    let d = length(to);
    return d <= 0.04 || traverse(p_shadow, to / d, 1e-3, d - 0.03, true).hit.prim == MISS;
}

@compute @workgroup_size(64, 1, 1)
fn cs_ddgi_trace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let total_rays = ddgi.dispatch.y * ddgi.dispatch.z;
    if (idx >= total_rays) {
        return;
    }
    let local_probe = idx / ddgi.dispatch.z;
    let ray_idx = idx % ddgi.dispatch.z;
    let probe_idx = (ddgi.dispatch.x + local_probe) % ddgi.grid_counts.w;

    let gx = ddgi.grid_counts.x;
    let gy = ddgi.grid_counts.y;
    let pz = probe_idx / (gx * gy);
    let rem = probe_idx - pz * gx * gy;
    let py = rem / gx;
    let px = rem - py * gx;
    let base_pos = ddgi.grid_origin.xyz + vec3<f32>(f32(px), f32(py), f32(pz)) * ddgi.grid_spacing.xyz;
    let probe_pos = base_pos + probe_offsets[probe_idx].xyz;

    let dir = normalize(ddgi_rotate_quat(ddgi_fibonacci(ray_idx, ddgi.dispatch.z, probe_idx), ddgi.rotation));
    let tr = traverse(probe_pos, dir, 1e-4, DDGI_MAX_DIST, false);

    var hit_dist = DDGI_MAX_DIST;
    var hit_tri = false;
    var hit_ground = false;
    if (tr.hit.prim != MISS) {
        hit_dist = tr.hit.t;
        hit_tri = true;
    }
    if (ddgi.sun_dir.w > 0.5 && dir.z < -1e-5) {
        let tg = (DDGI_GROUND_Z_M - probe_pos.z) / dir.z;
        if (tg > 1e-3 && tg < hit_dist) {
            hit_dist = tg;
            hit_tri = false;
            hit_ground = true;
        }
    }

    if (!hit_tri && !hit_ground) {
        let sky_rad = ddgi_clamp_radiance(ddgi_sky_miss(dir), ddgi.params.z);
        ray_hits[idx] = DdgiRayHit(vec4<f32>(sky_rad, DDGI_MAX_DIST), vec4<f32>(dir, 1.0));
        return;
    }

    var n_hit = vec3<f32>(0.0, 0.0, 1.0);
    var albedo = ddgi.ground_color.rgb;
    var metalness = 0.0;
    var emissive = vec3<f32>(0.0);
    if (hit_tri) {
        let surf = tri_surfaces[tr.hit.prim];
        let face_n = surf.normal_pad.xyz;
        let double_sided = surf.emissive_flags.w > 0.5;
        let from_back = dot(dir, face_n) > 0.0;
        if (from_back && !double_sided) {
            ray_hits[idx] = DdgiRayHit(vec4<f32>(0.0, 0.0, 0.0, -0.2 * hit_dist), vec4<f32>(dir, 0.0));
            return;
        }
        n_hit = select(face_n, -face_n, from_back);
        albedo = surf.albedo_metal.rgb;
        metalness = surf.albedo_metal.a;
        // Difusor de luminária com fonte própria (`w < -0,5`) já entra como luz analítica no ponto atingido, como na
        // captura: somar o emissivo aqui contava a lâmpada duas vezes e o raio que a acertava por acaso manchava a sonda.
        if (surf.emissive_flags.w >= -0.5) {
            emissive = surf.emissive_flags.rgb;
        }
    }

    let p_hit = probe_pos + dir * hit_dist;
    let diffuse = albedo * (1.0 - metalness);
    let p_shadow = p_hit + n_hit * 0.004;
    var rad = emissive;

    // 1. Luz solar direta com teste de visibilidade no BVH.
    let sun = normalize(ddgi.sun_dir.xyz);
    let n_dot_sun = dot(n_hit, sun);
    if (sun.z > 0.0 && n_dot_sun > 0.0) {
        let sun_tr = traverse(p_shadow, sun, 1e-4, DDGI_MAX_DIST, true);
        if (sun_tr.hit.prim == MISS) {
            rad = rad + diffuse * ddgi.sun_color.rgb * n_dot_sun;
        }
    }

    // 2. Luzes locais (pontuais, spot e de área): todas as do projeto entram no sorteio, proporcional à
    // contribuição sem sombra; só as escolhidas pagam o raio de sombra. Espelho de `ddgi_cpu::select_probe_lights`.
    let light_scale = LIGHT_TO_RASTER_SCALE * ddgi.ground_color.w;
    let n_pts = min(lights_count.count.x, DDGI_MAX_POINT_LIGHTS);
    let n_all = n_pts + min(area_lights_count.count.x, DDGI_MAX_AREA_LIGHTS);
    var total_w = 0.0;
    var lit = 0u;
    for (var i = 0u; i < n_all; i = i + 1u) {
        let w = ddgi_luma(ddgi_light_unshadowed(i, n_pts, p_hit, n_hit, dir, diffuse));
        if (w > 0.0) {
            total_w = total_w + w;
            lit = lit + 1u;
        }
    }
    if (total_w > 0.0) {
        let all = lit <= DDGI_LIGHT_SAMPLES;
        let stride = total_w / f32(DDGI_LIGHT_SAMPLES);
        var next = fract(f32(idx) * DDGI_PHI_GOLDEN + f32(ddgi.dispatch.w) * 0.7548776662) * stride;
        var taken = 0u;
        var acc = 0.0;
        for (var i = 0u; i < n_all; i = i + 1u) {
            let c = ddgi_light_unshadowed(i, n_pts, p_hit, n_hit, dir, diffuse);
            let w = ddgi_luma(c);
            if (w <= 0.0) {
                continue;
            }
            acc = acc + w;
            var factor = 1.0;
            if (!all) {
                var hits = 0u;
                while (taken < DDGI_LIGHT_SAMPLES && next < acc) {
                    hits = hits + 1u;
                    taken = taken + 1u;
                    next = next + stride;
                }
                factor = f32(hits) * stride / w;
            }
            if (factor > 0.0 && ddgi_light_visible(i, n_pts, p_hit, p_shadow)) {
                rad = rad + c * (factor * light_scale);
            }
        }
    }

    // 4. Multi-rebote sobre o cache anterior de sondas (conservando energia < 1 e evitando saturação de cor no beiral).
    let prev_irr = sample_prev_ddgi(p_hit, n_hit, -dir);
    let bounce_irr = diffuse * prev_irr * ddgi.params.y;
    let b_lum = 0.2126 * bounce_irr.r + 0.7152 * bounce_irr.g + 0.0722 * bounce_irr.b;
    rad = rad + mix(vec3<f32>(b_lum), bounce_irr, 0.82);
    rad = ddgi_clamp_radiance(rad, ddgi.params.z);
    ray_hits[idx] = DdgiRayHit(vec4<f32>(rad, hit_dist), vec4<f32>(dir, 1.0));
}
