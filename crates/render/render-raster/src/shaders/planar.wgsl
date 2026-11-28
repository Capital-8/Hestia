// Reflexo planar da cena espelhada para espelhos metálicos/água (W51).
//
// Concatenado após `lights.wgsl` e `area_lights.wgsl`.
// Usa winding invertido (`FrontFace::Cw` no pipeline porque `det(M_refl) == -1`) e recorta
// fragmentos atrás do plano do espelho (`dot(world - plane_point, plane_normal) < -eps`).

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

struct PlanarFrame {
    mirror_view_proj: mat4x4<f32>,
    inv_mirror_view_proj: mat4x4<f32>,
    plane_point: vec4<f32>,
    plane_normal: vec4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    // x = ambient_strength, y = expose_unused, z = ibl_on, w = night_boost
    lighting: vec4<f32>,
    // (w, h, 1/w, 1/h)
    screen: vec4<f32>,
};

@group(0) @binding(0) var<uniform> planar: PlanarFrame;

@group(1) @binding(0) var<storage, read> materials: array<MaterialGpu>;
@group(1) @binding(1) var material_sampler: sampler;
@group(1) @binding(2) var color_tex: texture_2d<f32>;
@group(1) @binding(3) var normal_tex: texture_2d<f32>;
@group(1) @binding(4) var rough_tex: texture_2d<f32>;
@group(1) @binding(5) var metal_tex: texture_2d<f32>;
@group(1) @binding(6) var ao_tex: texture_2d<f32>;
@group(1) @binding(7) var emissive_tex: texture_2d<f32>;

@group(2) @binding(2) var<uniform> ambient_sh: array<vec4<f32>, 9>;
@group(2) @binding(6) var ibl_prefiltered: texture_2d<f32>;
@group(2) @binding(7) var ibl_brdf_lut: texture_2d<f32>;
@group(2) @binding(8) var ibl_sampler: sampler;

@group(3) @binding(0) var<uniform> lights_count: LightsCount;
@group(3) @binding(1) var<storage, read> lights: array<GpuLight>;
@group(3) @binding(2) var<uniform> area_lights_count: AreaLightsCount;
@group(3) @binding(3) var<storage, read> area_lights: array<GpuAreaLight>;
@group(3) @binding(6) var ies_profiles: texture_2d_array<f32>;

const PI: f32 = 3.14159265358979;
const ROUGHNESS_FLOOR: f32 = 2e-4;
const DIELECTRIC_F0_SCALE: f32 = 0.08;
const GBUFFER_SPECULAR_UNORM: f32 = 0.5019608;
const IBL_GGX_MIP_MAX: f32 = 5.0;
const HDR_F16_MAX: f32 = 65504.0;
const LIGHT_TO_RASTER_SCALE: f32 = 7.5e-5;
// fonte: calibre W51 — tolerância métrica do plano de corte (`params.rs::PLANAR_CLIP_EPS_M`).
const PLANAR_CLIP_EPS_M: f32 = 0.005;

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
fn vs_planar_sky(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    return vec4<f32>(positions[index], 0.0, 1.0);
}

fn sky_radiance_sem_sol(dir: vec3<f32>) -> vec3<f32> {
    let t = clamp(dir.z * 0.5 + 0.5, 0.0, 1.0);
    return mix(planar.sky_horizon.rgb, planar.sky_zenith.rgb, pow(t, 0.65));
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

@fragment
fn fs_planar_sky(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let uv = pos.xy * planar.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let far_world = planar.inv_mirror_view_proj * vec4<f32>(ndc, 0.0, 1.0);
    // `planar.camera_pos` já é a câmera espelhada e `inv_mirror_view_proj` mapeia para o espaço real;
    // logo a diferença dá exatamente a direção refletida de céu/sol para este pixel do espelho.
    let dir = normalize(far_world.xyz / far_world.w - planar.camera_pos.xyz);
    var color = sky_radiance_sem_sol(dir);
    if (planar.lighting.z > 0.5) {
        color = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(dir), 0.0).rgb;
    } else {
        let sun_cos = max(dot(dir, normalize(planar.sun_dir.xyz)), 0.0);
        let disk = smoothstep(0.9995, 0.99985, sun_cos);
        let halo = pow(sun_cos, 350.0) * 0.6;
        color = color + planar.sun_color.rgb * (disk * 18.0 + halo);
    }
    return vec4<f32>(min(color, vec3<f32>(HDR_F16_MAX)), 1.0);
}

@vertex
fn vs_planar(in: VsIn, @builtin(instance_index) material: u32) -> VsOut {
    var out: VsOut;
    out.clip = planar.mirror_view_proj * vec4<f32>(in.position, 1.0);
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

fn sh9_basis(n: vec3<f32>) -> array<f32, 9> {
    return array<f32, 9>(
        0.2820948,
        0.4886025 * n.y,
        0.4886025 * n.z,
        0.4886025 * n.x,
        1.0925484 * n.x * n.y,
        1.0925484 * n.y * n.z,
        0.3153916 * (3.0 * n.z * n.z - 1.0),
        1.0925484 * n.x * n.z,
        0.5462742 * (n.x * n.x - n.y * n.y),
    );
}

fn sh9_irradiance(n: vec3<f32>) -> vec3<f32> {
    let basis = sh9_basis(n);
    var out = vec3<f32>(0.0);
    for (var k = 0u; k < 9u; k = k + 1u) {
        out = out + ambient_sh[k].xyz * basis[k];
    }
    return out;
}

fn d_ggx(n_dot_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let d = n_dot_h * n_dot_h * (a2 - 1.0) + 1.0;
    return a2 / (PI * d * d);
}

fn v_smith_ggx_correlated(n_dot_l: f32, n_dot_v: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let lambda_v = n_dot_l * sqrt(n_dot_v * n_dot_v * (1.0 - a2) + a2);
    let lambda_h = n_dot_v * sqrt(n_dot_l * n_dot_l * (1.0 - a2) + a2);
    return 0.5 / (lambda_v + lambda_h);
}

fn f_schlick(v_dot_h: f32, f0: vec3<f32>) -> vec3<f32> {
    let x = 1.0 - v_dot_h;
    let x2 = x * x;
    return f0 + (vec3<f32>(1.0) - f0) * (x2 * x2 * x);
}

@fragment
fn fs_planar(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let m = materials[in.material];
    let n = select(normalize(in.normal), -normalize(in.normal), !front);
    let mesh_uv = m.mapping.w > 0.5;
    let uv_raw = select(material_uv(in.world, n, m), in.uv, mesh_uv);
    let uv = select(uv_raw, clamp(uv_raw, vec2<f32>(0.0), vec2<f32>(1.0)), (m.flags.w & 1u) == 0u && !mesh_uv);

    let color_s = textureSample(color_tex, material_sampler, uv);
    let rough_s = textureSample(rough_tex, material_sampler, uv);
    let metal_s = textureSample(metal_tex, material_sampler, uv);
    let ao_s = textureSample(ao_tex, material_sampler, uv);
    let emissive_s = textureSample(emissive_tex, material_sampler, uv);

    // Recorte no plano do espelho após as amostragens (uniformidade WGSL).
    if (dot(in.world - planar.plane_point.xyz, planar.plane_normal.xyz) < -PLANAR_CLIP_EPS_M) {
        discard;
    }
    let coverage = color_s.a * m.color.a;
    if (m.flags.x == 1u && coverage < m.offset.z) {
        discard;
    }

    let albedo = color_s.rgb * m.color.rgb;
    let roughness = clamp(m.params.x * mix(1.0, rough_s.g, f32(m.flags.z)), ROUGHNESS_FLOOR, 1.0);
    let has_metal = (m.flags.w & 2u) != 0u;
    let has_ao = (m.flags.w & 4u) != 0u;
    let has_emissive = (m.flags.w & 8u) != 0u;
    let metalness = select(m.params.y, clamp(metal_s.b, 0.0, 1.0), has_metal);
    let ao = select(1.0, ao_s.r, has_ao);
    let spec_val = select(GBUFFER_SPECULAR_UNORM, 0.0, m.params.z <= 0.0);

    let view = normalize(planar.camera_pos.xyz - in.world);
    let n_dot_v = max(dot(n, view), 1e-4);
    let f0 = mix(vec3<f32>(DIELECTRIC_F0_SCALE * spec_val), albedo, metalness);
    let diffuse = albedo * (1.0 - metalness);
    let alpha = roughness * roughness;

    let sun = normalize(planar.sun_dir.xyz);
    let n_dot_l = max(dot(n, sun), 0.0);
    var out = vec3<f32>(0.0);
    if (n_dot_l > 0.0) {
        let half_s = normalize(sun + view);
        let n_dot_h = max(dot(n, half_s), 0.0);
        let v_dot_h = max(dot(view, half_s), 0.0);
        let spec_s = d_ggx(n_dot_h, alpha) * v_smith_ggx_correlated(n_dot_l, n_dot_v, alpha) * f_schlick(v_dot_h, f0);
        out = out + planar.sun_color.rgb * n_dot_l * (diffuse + PI * spec_s);
    }

    let night = clamp(planar.lighting.w / 119.0, 0.0, 1.0);
    let amb_scale = max(planar.lighting.x, 0.25);
    let sky_irrad = max(sh9_irradiance(n) / PI, vec3<f32>(0.0)) * amb_scale + vec3<f32>(0.008, 0.011, 0.018) * night;
    out = out + diffuse * sky_irrad * ao;

    let refl_dir = reflect(-view, n);
    if (planar.lighting.z > 0.5) {
        let mip = clamp(round(sqrt(roughness) * IBL_GGX_MIP_MAX), 0.0, IBL_GGX_MIP_MAX);
        let prefiltered = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(refl_dir), mip).rgb;
        let ab = textureSampleLevel(ibl_brdf_lut, ibl_sampler, vec2<f32>(n_dot_v * n_dot_v, roughness), 0.0).rg;
        out = out + prefiltered * (f0 * ab.x + vec3<f32>(ab.y)) * ao;
    }

    if (lights_count.count.x > 0u) {
        for (var i = 0u; i < lights_count.count.x; i = i + 1u) {
            let sample = light_incident(in.world, lights[i]);
            if (sample.visible) {
                let n_dot_ll = max(dot(n, sample.l), 0.0);
                if (n_dot_ll > 0.0) {
                    let ies = ies_profile_factor(ies_profiles, sample.l, lights[i].dir_cone.xyz, lights[i].info.w);
                    let half_v = normalize(sample.l + view);
                    let n_dot_hl = max(dot(n, half_v), 0.0);
                    let v_dot_hl = max(dot(view, half_v), 0.0);
                    let spec_l = d_ggx(n_dot_hl, alpha) * v_smith_ggx_correlated(n_dot_ll, n_dot_v, alpha) * f_schlick(v_dot_hl, f0);
                    let inc = sample.radiance * ies * n_dot_ll / PI * LIGHT_TO_RASTER_SCALE * (1.0 + planar.lighting.w);
                    out = out + diffuse * inc + inc * (PI * spec_l);
                }
            }
        }
    }

    if (area_lights_count.count.x > 0u) {
        for (var i = 0u; i < area_lights_count.count.x; i = i + 1u) {
            let sample = area_light_sample(in.world, n, view, diffuse, f0, roughness, area_lights[i]);
            if (sample.visible) {
                let ies = ies_profile_factor(ies_profiles, sample.l, area_lights[i].dir_halfh.xyz, area_lights[i].info.w);
                out = out + (sample.diffuse + sample.specular) * ies * LIGHT_TO_RASTER_SCALE * (1.0 + planar.lighting.w);
            }
        }
    }

    let emissive = m.emissive.rgb * m.emissive.a * select(vec3<f32>(1.0), emissive_s.rgb, has_emissive);
    out = min(out + emissive, vec3<f32>(HDR_F16_MAX));
    return vec4<f32>(out, 1.0);
}
