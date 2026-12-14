// Passe forward transparente (`alpha-pass`, W47) para vidro arquitetônico e materiais `blend`.
//
// Concatenado após `lights.wgsl` e `area_lights.wgsl` (mesma ordem de `screen.wgsl`).
// Usa exatamente os 4 bind groups já existentes no raster (`frame`, `material`, `ambient`, `lights`):
//   @group(0): `Frame` uniform (view_proj, inv_view_proj, camera_pos, sun_dir/color, sky, lighting...)
//   @group(1): `MaterialSet` (`materials` storage + sampler + 6 texturas de slot)
//   @group(2): `AoPass::ambient_bind_group` (SH9 + AO + `ibl_prefiltered` + `ibl_brdf_lut` + `ibl_sampler`)
//   @group(3): `FrameLights` (luzes pontuais/spot + área + máscaras)
//
// Composição radiativa em 2 sub-passes por draw ordenado de trás para frente (0 MiB extra de VRAM):
//   1. `fs_alpha_transmit` (blend `Zero, Src`): multiplica `hdr.rgb *= transmittance_rgb`
//   2. `fs_alpha_reflect`  (blend `One, One`):   soma reflexo Fresnel (IBL/céu) + sol GGX + luzes + emissivo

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

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var<storage, read> materials: array<MaterialGpu>;
@group(1) @binding(1) var material_sampler: sampler;
@group(1) @binding(2) var color_tex: texture_2d<f32>;
@group(1) @binding(3) var normal_tex: texture_2d<f32>;
@group(1) @binding(4) var rough_tex: texture_2d<f32>;
@group(1) @binding(5) var metal_tex: texture_2d<f32>;
@group(1) @binding(6) var ao_tex: texture_2d<f32>;
@group(1) @binding(7) var emissive_tex: texture_2d<f32>;

@group(2) @binding(2) var<uniform> ambient_sh: array<vec4<f32>, 9>;
@group(2) @binding(3) var ao_texture: texture_2d<f32>;
@group(2) @binding(6) var ibl_prefiltered: texture_2d<f32>;
@group(2) @binding(7) var ibl_brdf_lut: texture_2d<f32>;
@group(2) @binding(8) var ibl_sampler: sampler;

@group(3) @binding(0) var<uniform> lights_count: LightsCount;
@group(3) @binding(1) var<storage, read> lights: array<GpuLight>;
@group(3) @binding(2) var<uniform> area_lights_count: AreaLightsCount;
@group(3) @binding(3) var<storage, read> area_lights: array<GpuAreaLight>;
@group(3) @binding(4) var light_shadow_mask: texture_2d_array<f32>;
@group(3) @binding(6) var ies_profiles: texture_2d_array<f32>;

const PI: f32 = 3.14159265358979;
// spec: SPEC-MATERIAIS-PBR §2.1 — piso de roughness (`params.rs::ROUGHNESS_FLOOR`).
const ROUGHNESS_FLOOR: f32 = 2e-4;
// spec: SPEC-MATERIAIS-PBR §2.3 — último mip GGX do IBL pré-filtrado (`screen.wgsl`).
const IBL_GGX_MIP_MAX: f32 = 5.0;
// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto `Rgba16Float` (`params.rs::HDR_F16_MAX`).
const HDR_F16_MAX: f32 = 65504.0;
// Escala das luzes artificiais para unidades do raster (`screen.wgsl`).
const LIGHT_TO_RASTER_SCALE: f32 = 7.5e-5;
// Piso do termo sem sombra para luzes sem máscara (`screen.wgsl`).
const SHADOW_MASK_NONE: u32 = 0xffffffffu;

// Espelhos de `params.rs` (vidro arquitetônico W47):
// spec: SPEC-MATERIAIS-PBR §2.1 — refletância dielétrica normal do vidro (IOR 1,5).
const GLASS_F0_DIELECTRIC: f32 = 0.04;
// fonte: calibre visual W47 — início da faixa fosca.
const GLASS_FROST_LOW: f32 = 0.35;
// fonte: calibre visual W47 — fim da faixa fosca.
const GLASS_FROST_HIGH: f32 = 0.95;
// fonte: calibre visual W47 — atenuação da transmissão pelo fosco.
const GLASS_FROST_TRANSMIT_CUT: f32 = 0.85;
// fonte: calibre visual W47 — espalhamento difuso mínimo.
const GLASS_DIFFUSE_BASE: f32 = 0.04;
// fonte: calibre visual W47 — piso da modulação direcional do IBL no vidro.
const GLASS_ENV_HORIZON_MIN: f32 = 0.65;
// fonte: ficha G-profissional (item f) — teto por termo especular no vidro (`params.rs::GLASS_SPECULAR_MAX_RADIANCE`).
const GLASS_SPECULAR_MAX_RADIANCE: f32 = 32.0;
// fonte: ficha G-profissional (item f) — piso da atenuação do IBL em interiores (`params.rs::GLASS_INTERIOR_IBL_FLOOR`).
const GLASS_INTERIOR_IBL_FLOOR: f32 = 0.35;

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
fn vs_alpha(in: VsIn, @builtin(instance_index) material: u32) -> VsOut {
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
    let nh2 = n_dot_h * n_dot_h;
    let d = nh2 * a2 + (1.0 - nh2);
    return a2 / max(PI * d * d, 1e-12);
}

fn sanitize_hdr(c: vec3<f32>, max_val: f32) -> vec3<f32> {
    let finite = vec3<f32>(
        select(c.x, 0.0, c.x != c.x),
        select(c.y, 0.0, c.y != c.y),
        select(c.z, 0.0, c.z != c.z),
    );
    return clamp(finite, vec3<f32>(0.0), vec3<f32>(max_val));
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

fn thin_slab_fresnel(n_dot_v: f32, f0: f32) -> f32 {
    let x = 1.0 - clamp(n_dot_v, 0.0, 1.0);
    let x2 = x * x;
    let f1 = f0 + (1.0 - f0) * (x2 * x2 * x);
    return clamp(2.0 * f1 / (1.0 + f1), 0.0, 1.0);
}

fn dielectric_f0_from_ior(ior_raw: f32) -> f32 {
    let ior = select(1.5, clamp(ior_raw, 1.0, 3.0), ior_raw > 0.5);
    let r = (ior - 1.0) / (ior + 1.0);
    return clamp(r * r, 0.0, 1.0);
}

struct GlassSurface {
    n: vec3<f32>,
    view: vec3<f32>,
    n_dot_v: f32,
    albedo: vec3<f32>,
    opacity: f32,
    roughness: f32,
    r_refl: f32,
    frost: f32,
    metalness: f32,
    f0: vec3<f32>,
    f_slab: f32,
    ior: f32,
    emissive: vec3<f32>,
};

fn eval_glass_surface(in: VsOut, front: bool) -> GlassSurface {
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
    let emissive_s = textureSample(emissive_tex, material_sampler, uv);

    // Normal map opcional para vidros texturizados/canelados/ondulados.
    let det = duv_x.x * duv_y.y - duv_y.x * duv_x.y;
    let inv_det = select(0.0, 1.0 / det, abs(det) > 1e-20);
    let tangent = (duv_y.y * dpx - duv_x.y * dpy) * inv_det;
    let bitangent = (duv_x.x * dpy - duv_y.x * dpx) * inv_det;
    let nt = normal_s.xyz * 2.0 - vec3<f32>(1.0);
    let ts = vec3<f32>(nt.xy * m.params.w, nt.z);
    let raw_n = tangent * ts.x + bitangent * ts.y + n_base * ts.z;
    let mapped_n = select(n_base, normalize(raw_n), dot(raw_n, raw_n) > 1e-20);
    var n = select(n_base, mapped_n, m.flags.y == 1u);

    let view = normalize(frame.camera_pos.xyz - in.world);
    if (dot(n, view) < 0.0) {
        n = -n;
    }
    let n_dot_v = max(dot(n, view), 1e-4);

    let rough_tex_value = mix(1.0, rough_s.g, f32(m.flags.z));
    let roughness = clamp(m.params.x * rough_tex_value, ROUGHNESS_FLOOR, 1.0);
    let r_refl = clamp(roughness * roughness, ROUGHNESS_FLOOR, 1.0);
    let frost = smoothstep(GLASS_FROST_LOW, GLASS_FROST_HIGH, roughness);

    let has_metal = (m.flags.w & 2u) != 0u;
    let has_ao = (m.flags.w & 4u) != 0u;
    let has_emissive = (m.flags.w & 8u) != 0u;
    let metalness = select(m.params.y, clamp(metal_s.b, 0.0, 1.0), has_metal);
    let ao_factor = select(1.0, ao_s.r, has_ao);

    let albedo = clamp(color_s.rgb * m.color.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
    let opacity = clamp(m.color.a * color_s.a, 0.0, 1.0);
    let ior = select(1.5, clamp(m.offset.w, 1.0, 3.0), m.offset.w > 0.5);
    let f0_diel = dielectric_f0_from_ior(m.offset.w);
    let f0 = mix(vec3<f32>(f0_diel), albedo, metalness);
    let f0_scalar = clamp(max(f0.r, max(f0.g, f0.b)), f0_diel, 1.0);
    let f_slab = mix(thin_slab_fresnel(n_dot_v, f0_diel), f0_scalar, metalness * 0.5) * ao_factor;
    let emissive = m.emissive.rgb * m.emissive.a * select(vec3<f32>(1.0), emissive_s.rgb, has_emissive);

    return GlassSurface(n, view, n_dot_v, albedo, opacity, roughness, r_refl, frost, metalness, f0, f_slab, ior, emissive);
}

@fragment
fn fs_alpha_transmit(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let surf = eval_glass_surface(in, front);
    var opacity_pass: f32;
    var tint: vec3<f32>;
    if (surf.ior > 1.05 && surf.metalness < 0.5) {
        let path_len = clamp(1.0 / max(surf.n_dot_v, 0.42), 1.0, 2.2);
        opacity_pass = 1.0 - smoothstep(0.65, 1.0, surf.opacity) * 0.94;
        tint = pow(max(surf.albedo, vec3<f32>(1e-4)), vec3<f32>(0.95 * path_len));
    } else {
        opacity_pass = 1.0 - smoothstep(0.35, 1.0, surf.opacity) * 0.94;
        let tint_mix = pow(clamp(surf.opacity, 0.0, 1.0), 0.65);
        tint = mix(vec3<f32>(1.0), surf.albedo, tint_mix);
    }
    let pass_direct = (1.0 - surf.f_slab) * (1.0 - surf.frost * GLASS_FROST_TRANSMIT_CUT) * opacity_pass;
    let transmittance = clamp(tint * pass_direct, vec3<f32>(0.0), vec3<f32>(1.0));
    return vec4<f32>(transmittance, 1.0);
}

@fragment
fn fs_alpha_reflect(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let surf = eval_glass_surface(in, front);
    let refl_dir = reflect(-surf.view, surf.n);

    // 1. Reflexo Fresnel do ambiente/céu (IBL pré-filtrado quando ativo ou céu analítico no draft).
    var env = sky_radiance_sem_sol(refl_dir);
    if (frame.lighting.z > 0.5) {
        let mip = clamp(sqrt(surf.r_refl) * IBL_GGX_MIP_MAX, 0.0, IBL_GGX_MIP_MAX);
        env = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(refl_dir), mip).rgb;
    }
    let sky_scale = mix(GLASS_INTERIOR_IBL_FLOOR, 1.0, clamp(frame.lighting.y, 0.0, 1.0));
    env = sanitize_hdr(env, GLASS_SPECULAR_MAX_RADIANCE) * sky_scale;
    let horizon_weight = mix(GLASS_ENV_HORIZON_MIN, 1.0, smoothstep(-0.25, 0.25, refl_dir.z));
    let env_tint = mix(vec3<f32>(1.0), surf.albedo, surf.metalness);
    var out = env * env_tint * surf.f_slab * horizon_weight;

    // 2. Realce especular do sol + espalhamento difuso em vidros foscos/sujos ou mais opacos.
    let alpha = max(surf.r_refl * surf.r_refl, ROUGHNESS_FLOOR * ROUGHNESS_FLOOR);
    let op_diffuse = smoothstep(0.35, 0.98, surf.opacity);
    let diffuse_weight = clamp(GLASS_DIFFUSE_BASE + (1.0 - GLASS_DIFFUSE_BASE) * max(surf.frost, op_diffuse), 0.0, 1.0)
        * surf.opacity * (1.0 - surf.f_slab);
    let diffuse_color = surf.albedo * (1.0 - surf.metalness) * diffuse_weight;

    let sun = normalize(frame.sun_dir.xyz);
    let n_dot_l = max(dot(surf.n, sun), 0.0);
    if (n_dot_l > 0.0) {
        let half_sun = normalize(sun + surf.view);
        let n_dot_h = max(dot(surf.n, half_sun), 0.0);
        let v_dot_h = max(dot(surf.view, half_sun), 0.0);
        let spec_term = d_ggx(n_dot_h, alpha) * v_smith_ggx_correlated(n_dot_l, surf.n_dot_v, alpha) * f_schlick(v_dot_h, surf.f0);
        let spec_sun = sanitize_hdr(frame.sun_color.rgb * n_dot_l * (PI * spec_term), GLASS_SPECULAR_MAX_RADIANCE);
        out = out + frame.sun_color.rgb * n_dot_l * diffuse_color + spec_sun;
    }

    // 3. Luz hemisférica ambiente no vidro fosco (SH9 do céu).
    let amb_scale = max(frame.lighting.x, 0.25);
    let sky_irrad = max(sh9_irradiance(surf.n) / PI, vec3<f32>(0.0)) * amb_scale;
    out = out + diffuse_color * sky_irrad;

    // 4. Luzes artificiais pontuais/spot e de área no interior/exterior do vidro.
    let coord = vec2<i32>(clamp(in.clip.xy, vec2<f32>(0.0), frame.screen.xy - vec2<f32>(1.0)));
    if (lights_count.count.x > 0u) {
        for (var i = 0u; i < lights_count.count.x; i = i + 1u) {
            let sample = light_incident(in.world, lights[i]);
            if (sample.visible) {
                let n_dot_ll = max(dot(surf.n, sample.l), 0.0);
                if (n_dot_ll > 0.0) {
                    var shadow = 1.0;
                    let layer = lights[i].info.y;
                    if (layer != SHADOW_MASK_NONE && layer < lights_count.count.z) {
                        shadow = textureLoad(light_shadow_mask, coord, i32(layer), 0).r;
                    }
                    let ies = ies_profile_factor(ies_profiles, sample.l, lights[i].dir_cone.xyz, lights[i].info.w);
                    let half_vec = normalize(sample.l + surf.view);
                    let n_dot_h_l = max(dot(surf.n, half_vec), 0.0);
                    let v_dot_h_l = max(dot(surf.view, half_vec), 0.0);
                    let spec_l = d_ggx(n_dot_h_l, alpha) * v_smith_ggx_correlated(n_dot_ll, surf.n_dot_v, alpha) * f_schlick(v_dot_h_l, surf.f0);
                    let incident = sample.radiance * ies * n_dot_ll / PI * LIGHT_TO_RASTER_SCALE * (1.0 + frame.lighting.w) * shadow;
                    let spec_rad = sanitize_hdr(incident * (PI * spec_l), GLASS_SPECULAR_MAX_RADIANCE);
                    out = out + diffuse_color * incident + spec_rad;
                }
            }
        }
    }

    if (area_lights_count.count.x > 0u) {
        for (var i = 0u; i < area_lights_count.count.x; i = i + 1u) {
            let sample = area_light_sample(in.world, surf.n, surf.view, diffuse_color, surf.f0, surf.r_refl, area_lights[i]);
            if (sample.visible) {
                let ies = ies_profile_factor(ies_profiles, sample.l, area_lights[i].dir_halfh.xyz, area_lights[i].info.w);
                out = out + (sample.diffuse + sample.specular) * ies * LIGHT_TO_RASTER_SCALE * (1.0 + frame.lighting.w);
            }
        }
    }

    // 5. Emissivo próprio do material (ex.: vitral ou painel luminoso translúcido).
    out = sanitize_hdr(out + surf.emissive * surf.opacity, HDR_F16_MAX);
    return vec4<f32>(out, 1.0);
}

// Versão sem o termo de ambiente `env`, usada em par com `alpha_ssr.wgsl::fs_alpha_env_ssr`
// quando o SSR está ativo para refletir objetos da cena além do IBL no vidro.
@fragment
fn fs_alpha_direct(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let surf = eval_glass_surface(in, front);
    let alpha = max(surf.r_refl * surf.r_refl, ROUGHNESS_FLOOR * ROUGHNESS_FLOOR);
    let op_diffuse = smoothstep(0.35, 0.98, surf.opacity);
    let diffuse_weight = clamp(GLASS_DIFFUSE_BASE + (1.0 - GLASS_DIFFUSE_BASE) * max(surf.frost, op_diffuse), 0.0, 1.0)
        * surf.opacity * (1.0 - surf.f_slab);
    let diffuse_color = surf.albedo * (1.0 - surf.metalness) * diffuse_weight;

    var out = vec3<f32>(0.0);
    let sun = normalize(frame.sun_dir.xyz);
    let n_dot_l = max(dot(surf.n, sun), 0.0);
    if (n_dot_l > 0.0) {
        let half_sun = normalize(sun + surf.view);
        let n_dot_h = max(dot(surf.n, half_sun), 0.0);
        let v_dot_h = max(dot(surf.view, half_sun), 0.0);
        let spec_term = d_ggx(n_dot_h, alpha) * v_smith_ggx_correlated(n_dot_l, surf.n_dot_v, alpha) * f_schlick(v_dot_h, surf.f0);
        let spec_sun = sanitize_hdr(frame.sun_color.rgb * n_dot_l * (PI * spec_term), GLASS_SPECULAR_MAX_RADIANCE);
        out = out + frame.sun_color.rgb * n_dot_l * diffuse_color + spec_sun;
    }

    let amb_scale = max(frame.lighting.x, 0.25);
    let sky_irrad = max(sh9_irradiance(surf.n) / PI, vec3<f32>(0.0)) * amb_scale;
    out = out + diffuse_color * sky_irrad;

    let coord = vec2<i32>(clamp(in.clip.xy, vec2<f32>(0.0), frame.screen.xy - vec2<f32>(1.0)));
    if (lights_count.count.x > 0u) {
        for (var i = 0u; i < lights_count.count.x; i = i + 1u) {
            let sample = light_incident(in.world, lights[i]);
            if (sample.visible) {
                let n_dot_ll = max(dot(surf.n, sample.l), 0.0);
                if (n_dot_ll > 0.0) {
                    var shadow = 1.0;
                    let layer = lights[i].info.y;
                    if (layer != SHADOW_MASK_NONE && layer < lights_count.count.z) {
                        shadow = textureLoad(light_shadow_mask, coord, i32(layer), 0).r;
                    }
                    let ies = ies_profile_factor(ies_profiles, sample.l, lights[i].dir_cone.xyz, lights[i].info.w);
                    let half_vec = normalize(sample.l + surf.view);
                    let n_dot_h_l = max(dot(surf.n, half_vec), 0.0);
                    let v_dot_h_l = max(dot(surf.view, half_vec), 0.0);
                    let spec_l = d_ggx(n_dot_h_l, alpha) * v_smith_ggx_correlated(n_dot_ll, surf.n_dot_v, alpha) * f_schlick(v_dot_h_l, surf.f0);
                    let incident = sample.radiance * ies * n_dot_ll / PI * LIGHT_TO_RASTER_SCALE * (1.0 + frame.lighting.w) * shadow;
                    let spec_rad = sanitize_hdr(incident * (PI * spec_l), GLASS_SPECULAR_MAX_RADIANCE);
                    out = out + diffuse_color * incident + spec_rad;
                }
            }
        }
    }

    if (area_lights_count.count.x > 0u) {
        for (var i = 0u; i < area_lights_count.count.x; i = i + 1u) {
            let sample = area_light_sample(in.world, surf.n, surf.view, diffuse_color, surf.f0, surf.r_refl, area_lights[i]);
            if (sample.visible) {
                let ies = ies_profile_factor(ies_profiles, sample.l, area_lights[i].dir_halfh.xyz, area_lights[i].info.w);
                out = out + (sample.diffuse + sample.specular) * ies * LIGHT_TO_RASTER_SCALE * (1.0 + frame.lighting.w);
            }
        }
    }

    out = sanitize_hdr(out + surf.emissive * surf.opacity, HDR_F16_MAX);
    return vec4<f32>(out, 1.0);
}
