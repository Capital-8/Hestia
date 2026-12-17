// Sombra CSM instanciada para vegetação (suporta modo opaco e recorte alpha + vento sincronizado).

struct ShadowPass {
    view_proj: mat4x4<f32>,
    bias: vec4<f32>,
};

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

struct InstanceGpu {
    model: mat4x4<f32>,
    normal_mat: mat4x4<f32>,
    tint_phase: vec4<f32>,
    extra: vec4<f32>,
    wind_flags: vec4<f32>,
};

struct InstancedWind {
    wind: vec4<f32>,
    prev_wind: vec4<f32>,
};

@group(0) @binding(0) var<uniform> pass_data: ShadowPass;

@group(1) @binding(0) var<storage, read> materials: array<MaterialGpu>;
@group(1) @binding(1) var material_sampler: sampler;
@group(1) @binding(2) var color_tex: texture_2d<f32>;

@group(2) @binding(0) var<uniform> inst_wind: InstancedWind;
@group(2) @binding(1) var<storage, read> instances: array<InstanceGpu>;

fn apply_wind_local(pos: vec3<f32>, weights: vec4<f32>, inst: InstanceGpu, w: vec4<f32>) -> vec3<f32> {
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
    let phase = inst.tint_phase.w * 6.2831853;
    let dir = w.xy;
    let perp = vec2<f32>(-dir.y, dir.x);

    let wpos = inst.model[3].xy + pos.xy;
    let along = dot(wpos, dir);
    let cross_v = dot(wpos, perp);
    let gust = 0.72 + 0.28 * sin(along * 0.14 - t * 0.95 + sin(cross_v * 0.09 + t * 0.42) * 0.8);

    let lean_mag = min(strength * strength * 0.14, 0.55) * gust;
    let trunk_osc = sin(t * 0.85 + phase) * 0.045 * strength * gust;
    let trunk_along = (lean_mag + trunk_osc) * trunk_w;

    if (inst.wind_flags.y > 0.5) {
        let lod2_along = lean_mag * (trunk_w + 0.55 * branch_w) + trunk_osc * (trunk_w + 0.35 * branch_w);
        let dz = -0.35 * (lod2_along * lod2_along) / max(h, 0.25);
        return pos + vec3<f32>(dir.x * lod2_along, dir.y * lod2_along, dz);
    }

    let branch_phase = phase + pos.x * 1.15 + pos.y * 0.95;
    let is_palm = step(0.5, inst.wind_flags.x);
    let palm_fold = is_palm * clamp(strength * 0.55, 0.0, 0.85) * 0.16 * branch_w;
    let branch_osc = sin(t * 2.1 + branch_phase) * 0.032 * strength * gust * branch_w;
    let branch_perp = cos(t * 1.75 + branch_phase * 1.3) * 0.020 * strength * gust * branch_w;

    let leaf_phase = phase + pos.x * 4.3 + pos.y * 3.7 + pos.z * 2.5;
    let leaf_flutter = sin(t * 5.2 + leaf_phase) * 0.018 * strength * gust * leaf_w;
    let leaf_lift = cos(t * 4.7 + leaf_phase * 1.17) * 0.008 * strength * leaf_w;

    let total_along = trunk_along + branch_osc + palm_fold + 0.35 * lean_mag * branch_w;
    let total_perp = branch_perp + leaf_flutter;
    let dx = dir.x * total_along + perp.x * total_perp;
    let dy = dir.y * total_along + perp.y * total_perp;
    let horiz2 = dx * dx + dy * dy;
    let palm_droop = -is_palm * clamp(strength * 0.45, 0.0, 0.6) * 0.08 * branch_w;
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
    @location(0) depth: f32,
    @location(1) uv: vec2<f32>,
    @location(2) @interpolate(flat) material: u32,
};

struct FsOut {
    @builtin(frag_depth) depth: f32,
};

@vertex
fn vs_shadow_instanced(in: VsIn, @builtin(instance_index) inst_idx: u32) -> VsOut {
    let inst = instances[inst_idx];
    let local = apply_wind_local(in.position, in.wind_weights, inst, inst_wind.wind);
    let world = inst.model * vec4<f32>(local, 1.0);
    let clip = pass_data.view_proj * world;
    var out: VsOut;
    out.clip = clip;
    out.depth = clip.z / clip.w;
    out.uv = in.uv;
    out.material = u32(inst.extra.w + 0.5);
    return out;
}

@fragment
fn fs_shadow_instanced(in: VsOut) -> FsOut {
    let slope = max(abs(dpdx(in.depth)), abs(dpdy(in.depth)));
    let bias = pass_data.bias.x + pass_data.bias.y * slope;
    var out: FsOut;
    out.depth = clamp(in.depth - bias, 0.0, 1.0);
    return out;
}

@fragment
fn fs_shadow_instanced_masked(in: VsOut) -> FsOut {
    let slope = max(abs(dpdx(in.depth)), abs(dpdy(in.depth)));
    let m = materials[in.material];
    let color_s = textureSample(color_tex, material_sampler, in.uv);
    let coverage = color_s.a * m.color.a;
    if (m.flags.x == 1u && coverage < m.offset.z) {
        discard;
    }
    let bias = pass_data.bias.x + pass_data.bias.y * slope;
    var out: FsOut;
    out.depth = clamp(in.depth - bias, 0.0, 1.0);
    return out;
}
