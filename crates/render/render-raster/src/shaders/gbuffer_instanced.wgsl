// GBuffer instanciado para vegetação (árvores, palmeiras, arbustos, forrações, trepadeiras).
// Geometria residente em espaço local; instância fornece matriz mundo, normal, variação de cor e vento.

struct MaterialGpu {
    color: vec4<f32>,
    params: vec4<f32>,
    mapping: vec4<f32>,
    offset: vec4<f32>,
    flags: vec4<u32>,
    emissive: vec4<f32>,
    ext: vec4<f32>,
    extents: vec4<f32>,
};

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

struct InstanceGpu {
    model: mat4x4<f32>,
    normal_mat: mat4x4<f32>,
    tint_phase: vec4<f32>,
    extra: vec4<f32>,
    wind_flags: vec4<f32>,
};

struct InstancedWind {
    // xy: dir, z: strength, w: time_s
    wind: vec4<f32>,
    prev_wind: vec4<f32>,
    // x: gust (0..1), y: loop_sec (0 = contínuo), zw: reservado
    params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var<storage, read> materials: array<MaterialGpu>;
@group(1) @binding(1) var material_sampler: sampler;
@group(1) @binding(2) var color_tex: texture_2d<f32>;
@group(1) @binding(3) var normal_tex: texture_2d<f32>;
@group(1) @binding(4) var rough_tex: texture_2d<f32>;
@group(1) @binding(5) var metal_tex: texture_2d<f32>;
@group(1) @binding(6) var ao_tex: texture_2d<f32>;
@group(1) @binding(7) var emissive_tex: texture_2d<f32>;

@group(2) @binding(0) var<uniform> inst_wind: InstancedWind;
@group(2) @binding(1) var<storage, read> instances: array<InstanceGpu>;

const ROUGHNESS_FLOOR: f32 = 2e-4;
const ROUGHNESS_FILTER_KAPPA: f32 = 0.18;
const EMISSIVE_LOG_MAX: f32 = 6.908755;

fn emissive_encode(value: f32) -> f32 {
    return clamp(log(1.0 + max(value, 0.0)) / EMISSIVE_LOG_MAX, 0.0, 1.0);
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

const WIND_TAU: f32 = 6.283185307179586;

fn quantize_omega(base_omega: f32, loop_sec: f32) -> f32 {
    if (loop_sec > 1e-4) {
        let cycles = max(round(base_omega * loop_sec / WIND_TAU), 1.0);
        return WIND_TAU * cycles / loop_sec;
    }
    return base_omega;
}

fn eval_gust_factor(world_xy: vec2<f32>, dir: vec2<f32>, t: f32, gust_amount: f32, loop_sec: f32) -> f32 {
    let g = clamp(gust_amount, 0.0, 1.0);
    if (g <= 1e-5) {
        return 1.0;
    }
    let perp = vec2<f32>(-dir.y, dir.x);
    let along = dot(world_xy, dir);
    let cross_v = dot(world_xy, perp);
    let omega_t = quantize_omega(0.95, loop_sec);
    let omega_c = quantize_omega(0.42, loop_sec);
    let wave = sin(along * 0.14 - t * omega_t + sin(cross_v * 0.09 + t * omega_c) * 0.8);
    return 1.0 + g * 0.70 * wave;
}

fn apply_wind_local(pos: vec3<f32>, weights: vec4<f32>, inst: InstanceGpu, w: vec4<f32>, params: vec4<f32>) -> vec3<f32> {
    let strength = w.z * inst.extra.x * inst.wind_flags.z;
    if (strength <= 1e-4) {
        return pos;
    }
    let h = clamp((pos.z - inst.extra.y) * inst.extra.z, 0.0, 1.0);
    let trunk_w = weights.x;
    let branch_w = weights.y;
    let leaf_w = weights.z;
    if (h <= 0.01 && trunk_w <= 1e-4 && branch_w <= 1e-4 && leaf_w <= 1e-4) {
        return pos;
    }

    let t = w.w;
    let loop_sec = params.y;
    let phase = inst.tint_phase.w * WIND_TAU;
    let dir = w.xy;
    let perp = vec2<f32>(-dir.y, dir.x);

    // Campo espaço-temporal de rajadas propagando no terreno (~6,8 m/s).
    let wpos = inst.model[3].xy + pos.xy;
    let gust = eval_gust_factor(wpos, dir, t, params.x, loop_sec);

    // Perfis físicos calibrados por espécie (espelho de `render_core::wind::SpeciesWindProfile`).
    let species_code = u32(inst.wind_flags.w + 0.5);
    var lean_scale = 0.14;
    var trunk_amp = 0.045;
    var trunk_base_om = 0.85;
    var branch_amp = 0.032;
    var branch_base_om = 2.10;
    var leaf_amp = 0.018;
    var leaf_base_om = 5.20;
    var species_palm_fold = 0.0;
    if (species_code == 1u) {
        // Palmeira
        lean_scale = 0.22; trunk_amp = 0.075; trunk_base_om = 0.72;
        branch_amp = 0.052; branch_base_om = 1.55; leaf_amp = 0.024; leaf_base_om = 4.30;
        species_palm_fold = 0.16;
    } else if (species_code == 2u) {
        // Arbusto
        lean_scale = 0.09; trunk_amp = 0.028; trunk_base_om = 1.65;
        branch_amp = 0.026; branch_base_om = 2.85; leaf_amp = 0.016; leaf_base_om = 6.10;
    } else if (species_code == 3u) {
        // Cerca viva / trepadeira
        lean_scale = 0.03; trunk_amp = 0.008; trunk_base_om = 1.90;
        branch_amp = 0.012; branch_base_om = 3.10; leaf_amp = 0.014; leaf_base_om = 6.40;
    }

    let trunk_om = quantize_omega(trunk_base_om, loop_sec);
    let branch_om = quantize_omega(branch_base_om, loop_sec);
    let branch_om_p = quantize_omega(branch_base_om * 0.83, loop_sec);
    let leaf_om = quantize_omega(leaf_base_om, loop_sec);
    let leaf_om_l = quantize_omega(leaf_base_om * 0.90, loop_sec);

    // Nível 1: inclinação constante proporcional a v² em vento forte + balanço lento do tronco.
    let lean_mag = min(strength * strength * lean_scale, 0.55) * gust;
    let trunk_osc = sin(t * trunk_om + phase) * trunk_amp * strength * gust;
    let trunk_along = (lean_mag + trunk_osc) * trunk_w;

    if (inst.wind_flags.y > 0.5) {
        let lod2_along = lean_mag * (trunk_w + 0.55 * branch_w) + trunk_osc * (trunk_w + 0.35 * branch_w);
        let dz = -0.35 * (lod2_along * lod2_along) / max(h, 0.25);
        return pos + vec3<f32>(dir.x * lod2_along, dir.y * lod2_along, dz);
    }

    // Nível 2: ondulação média de galhos/frondes; palmeiras dobram levemente a favor do vento forte.
    let branch_phase = phase + pos.x * 1.15 + pos.y * 0.95;
    let is_palm = step(0.5, inst.wind_flags.x);
    let palm_fold_eff = max(species_palm_fold, is_palm * 0.16);
    let palm_fold = clamp(strength * 0.55, 0.0, 0.85) * palm_fold_eff * branch_w;
    let branch_osc = sin(t * branch_om + branch_phase) * branch_amp * strength * gust * branch_w;
    let branch_perp = cos(t * branch_om_p + branch_phase * 1.3) * (branch_amp * 0.625) * strength * gust * branch_w;

    // Nível 3: tremulação rápida e assíncrona nas folhas e flores.
    let leaf_phase = phase + pos.x * 4.3 + pos.y * 3.7 + pos.z * 2.5;
    let leaf_flutter = sin(t * leaf_om + leaf_phase) * leaf_amp * strength * gust * leaf_w;
    let leaf_lift = cos(t * leaf_om_l + leaf_phase * 1.17) * (leaf_amp * 0.44) * strength * gust * leaf_w;

    let total_along = trunk_along + branch_osc + palm_fold + 0.35 * lean_mag * branch_w;
    let total_perp = branch_perp + leaf_flutter;
    let dx = dir.x * total_along + perp.x * total_perp;
    let dy = dir.y * total_along + perp.y * total_perp;
    let horiz2 = dx * dx + dy * dy;
    let palm_droop = -select(0.0, 1.0, palm_fold_eff > 0.0) * clamp(strength * 0.45, 0.0, 0.6) * 0.08 * branch_w;
    let dz = -0.35 * horiz2 / max(h, 0.25) + leaf_lift + palm_droop;
    return pos + vec3<f32>(dx, dy, dz);
}

struct VsIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) wind_weights: vec4<f32>,
};

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) world: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) cur_clip: vec4<f32>,
    @location(4) prev_clip: vec4<f32>,
    @location(5) tint: vec3<f32>,
    @location(6) @interpolate(flat) material: u32,
};

@vertex
fn vs_gbuffer_instanced(in: VsIn, @builtin(instance_index) inst_idx: u32) -> VsOut {
    let inst = instances[inst_idx];
    let cur_local = apply_wind_local(in.position, in.wind_weights, inst, inst_wind.wind, inst_wind.params);
    var prev_local = cur_local;
    if (!all(inst_wind.prev_wind == inst_wind.wind)) {
        prev_local = apply_wind_local(in.position, in.wind_weights, inst, inst_wind.prev_wind, inst_wind.params);
    }
    let world = inst.model * vec4<f32>(cur_local, 1.0);
    let prev_world = inst.model * vec4<f32>(prev_local, 1.0);

    var out: VsOut;
    out.clip = frame.view_proj * world;
    out.cur_clip = out.clip;
    out.prev_clip = frame.prev_view_proj * prev_world;
    out.world = world.xyz;
    let wn = (inst.normal_mat * vec4<f32>(in.normal, 0.0)).xyz;
    out.normal = select(vec3<f32>(0.0, 0.0, 1.0), normalize(wn), dot(wn, wn) > 1e-12);
    out.uv = in.uv;
    out.tint = inst.tint_phase.rgb;
    out.material = u32(inst.extra.w + 0.5);
    return out;
}

fn decode_normal_sample(s: vec4<f32>, flag: u32) -> vec3<f32> {
    let xy = s.xy * 2.0 - vec2<f32>(1.0);
    if (flag == 2u) {
        let z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
        return vec3<f32>(xy, z);
    }
    return vec3<f32>(xy, s.z * 2.0 - 1.0);
}

fn perturb_normal(
    n: vec3<f32>,
    normal_s: vec4<f32>,
    normal_flag: u32,
    dpx: vec3<f32>,
    dpy: vec3<f32>,
    duv_x: vec2<f32>,
    duv_y: vec2<f32>,
    strength: f32,
) -> vec3<f32> {
    let det = duv_x.x * duv_y.y - duv_y.x * duv_x.y;
    let inv_det = select(0.0, 1.0 / det, abs(det) > 1e-20);
    let raw_t = (duv_y.y * dpx - duv_x.y * dpy) * inv_det;
    let raw_b = (duv_x.x * dpy - duv_y.x * dpx) * inv_det;
    let ortho_t = raw_t - n * dot(raw_t, n);
    let len_t2 = dot(ortho_t, ortho_t);
    if (len_t2 <= 1e-12) {
        return n;
    }
    let t = ortho_t * inverseSqrt(len_t2);
    let ortho_b = raw_b - n * dot(raw_b, n) - t * dot(raw_b, t);
    let len_b2 = dot(ortho_b, ortho_b);
    if (len_b2 <= 1e-12) {
        return n;
    }
    let b = ortho_b * inverseSqrt(len_b2);
    let nt = decode_normal_sample(normal_s, normal_flag);
    let ts = vec3<f32>(nt.xy * strength, max(nt.z, 1e-4));
    let raw = t * ts.x + b * ts.y + n * ts.z;
    return select(n, normalize(raw), dot(raw, raw) > 1e-20);
}

struct GBufferOut {
    @location(0) albedo: vec4<f32>,
    @location(1) normal_rough: vec4<f32>,
    @location(2) material: vec4<f32>,
    @location(3) geom_normal: vec2<f32>,
    @location(4) velocity: vec2<f32>,
    @location(5) ext: vec4<f32>,
};

@fragment
fn fs_gbuffer_instanced(in: VsOut, @builtin(front_facing) front: bool) -> GBufferOut {
    let m = materials[in.material];
    let dpx = dpdx(in.world);
    let dpy = dpdy(in.world);
    var gn = normalize(cross(dpx, dpy));
    gn = select(gn, -gn, dot(gn, frame.camera_pos.xyz - in.world) < 0.0);
    let n = select(normalize(in.normal), -normalize(in.normal), !front);

    let mesh_uv = m.mapping.w > 0.5;
    let uv_planar = (in.world.xy * m.mapping.x + m.offset.xy);
    let uv_s = select(uv_planar, in.uv, mesh_uv);
    let ddx_s = dpdx(uv_s);
    let ddy_s = dpdy(uv_s);

    let color_s = textureSampleGrad(color_tex, material_sampler, uv_s, ddx_s, ddy_s);
    let normal_s = textureSampleGrad(normal_tex, material_sampler, uv_s, ddx_s, ddy_s);
    let rough_s = textureSampleGrad(rough_tex, material_sampler, uv_s, ddx_s, ddy_s);
    let metal_s = textureSampleGrad(metal_tex, material_sampler, uv_s, ddx_s, ddy_s);
    let ao_s = textureSampleGrad(ao_tex, material_sampler, uv_s, ddx_s, ddy_s);
    let emissive_s = textureSampleGrad(emissive_tex, material_sampler, uv_s, ddx_s, ddy_s);

    let mapped = perturb_normal(n, normal_s, m.flags.y, dpx, dpy, ddx_s, ddy_s, m.params.w);
    let nf = select(n, mapped, m.flags.y != 0u);

    let rough_tex_value = mix(1.0, rough_s.g, f32(m.flags.z));
    let r = max(m.params.x * rough_tex_value, ROUGHNESS_FLOOR);
    let dnx = dpdx(nf);
    let dny = dpdy(nf);
    let variance = max(dot(dnx, dnx), dot(dny, dny));
    let alpha2 = r * r * r * r + min(2.0 * variance, ROUGHNESS_FILTER_KAPPA);
    let r_out = clamp(sqrt(sqrt(alpha2)), ROUGHNESS_FLOOR, 1.0);

    let is_foliage = (m.flags.w & 32u) != 0u;
    let r_foliage = select(r_out, clamp(r_out + 0.14, ROUGHNESS_FLOOR, 1.0), is_foliage && !front);
    let back_tint = select(vec3<f32>(1.0), vec3<f32>(1.10, 1.16, 0.94), is_foliage && !front);

    let has_metal = (m.flags.w & 2u) != 0u;
    let has_ao = (m.flags.w & 4u) != 0u;
    let has_emissive = (m.flags.w & 8u) != 0u;
    let metalness = select(m.params.y, clamp(metal_s.b, 0.0, 1.0), has_metal);
    let ao = select(1.0, ao_s.r, has_ao);
    let emissive_radiance = m.emissive.rgb * m.emissive.a * select(vec3<f32>(1.0), emissive_s.rgb, has_emissive);
    let emissive_b_bits = u32(round(emissive_encode(emissive_radiance.b) * 127.0));
    // Folha fosca (rugosidade alta): sem o lóbulo especular, que no rasante virava manchas brancas na copa.
    let specular_off = select(0u, 1u, m.params.z <= 0.0 || (is_foliage && m.params.x >= 0.75));

    var out: GBufferOut;
    out.albedo = vec4<f32>(color_s.rgb * m.color.rgb * in.tint * back_tint, ao);
    out.normal_rough = vec4<f32>(nf, r_foliage);
    out.material = vec4<f32>(
        metalness,
        emissive_encode(emissive_radiance.r),
        emissive_encode(emissive_radiance.g),
        f32((emissive_b_bits << 1u) | specular_off) / 255.0,
    );
    let coat = clamp(m.ext.x, 0.0, 1.0);
    let coat_roughness = select(0.0, sqrt(clamp(m.ext.y, 0.0, 1.0)), coat > 0.0);
    let ext_code_alpha = clamp(m.extents.w, 0.0, 127.0) / 255.0;
    out.ext = vec4<f32>(coat, coat_roughness, clamp(m.ext.z, 0.0, 1.0), ext_code_alpha);
    out.geom_normal = oct_encode(gn);

    let cur = in.cur_clip.xy / in.cur_clip.w - frame.jitter.xy;
    let prev = in.prev_clip.xy / in.prev_clip.w - frame.jitter.zw;
    let v = (cur - prev) * 0.5;
    out.velocity = vec2<f32>(v.x, -v.y);

    let coverage = color_s.a * m.color.a;
    if (m.flags.x == 1u && coverage < m.offset.z) {
        discard;
    }
    return out;
}
