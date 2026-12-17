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

fn apply_wind_local(pos: vec3<f32>, inst: InstanceGpu, w: vec4<f32>) -> vec3<f32> {
    let strength = w.z * inst.extra.x;
    if (strength <= 1e-4) {
        return pos;
    }
    let h = clamp((pos.z - inst.extra.y) * inst.extra.z, 0.0, 1.0);
    if (h <= 0.02) {
        return pos;
    }
    let t = w.w;
    let phase = inst.tint_phase.w * 6.2831853;
    let dir = w.xy;
    let main_sway = (0.65 + 0.35 * sin(t * 1.35 + phase)) * (h * h) * strength * 0.065;
    let radial = length(pos.xy);
    let leaf_flutter = sin(t * 3.8 + phase + pos.x * 3.9 + pos.y * 3.3 + pos.z * 2.1)
        * clamp(radial * 0.35, 0.0, 1.0) * h * strength * 0.016;
    let perp = vec2<f32>(-dir.y, dir.x);
    let dx = dir.x * main_sway + perp.x * leaf_flutter;
    let dy = dir.y * main_sway + perp.y * leaf_flutter;
    let dz = -0.35 * (dx * dx + dy * dy) / max(h, 0.25);
    return pos + vec3<f32>(dx, dy, dz);
}

struct VsIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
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
    let local = apply_wind_local(in.position, inst, inst_wind.wind);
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
