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

fn schlick_fresnel_scalar(n_dot_v: f32, f0: f32) -> f32 {
    let x = 1.0 - clamp(n_dot_v, 0.0, 1.0);
    let x2 = x * x;
    return clamp(f0 + (1.0 - f0) * (x2 * x2 * x), 0.0, 1.0);
}

fn thin_slab_fresnel(n_dot_v: f32, f0: f32) -> f32 {
    let f1 = schlick_fresnel_scalar(n_dot_v, f0);
    return clamp(2.0 * f1 / (1.0 + f1), 0.0, 1.0);
}

fn dielectric_f0_from_ior(ior_raw: f32) -> f32 {
    let ior = select(1.5, clamp(ior_raw, 1.0, 3.0), ior_raw > 0.5);
    let r = (ior - 1.0) / (ior + 1.0);
    return clamp(r * r, 0.0, 1.0);
}

// 0.2.9 materiais-pro: água e tecido translúcido na prévia (espelho de `material_optics.rs`; classe em `extents.w`).
const AL_WATER_CLASS: f32 = 1000.0;
const AL_FABRIC_CLASS_BASE: f32 = 500.0;
const AL_WATER_DEPTH_M: f32 = 1.5;
const AL_FABRIC_OPEN_PER_TRANSPARENCY: f32 = 0.5;
const AL_TAU: f32 = 6.283185307179586;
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

fn al_is_water(m: MaterialGpu) -> bool {
    return m.extents.w >= AL_WATER_CLASS - 0.5;
}

fn al_fabric_transmission(m: MaterialGpu) -> f32 {
    if (m.extents.w >= AL_FABRIC_CLASS_BASE - 0.5 && m.extents.w < AL_WATER_CLASS - 0.5) {
        return clamp((m.extents.w - AL_FABRIC_CLASS_BASE) / 100.0, 0.0, 1.0);
    }
    return 0.0;
}

// Normal da água com a ondulação (para cima); `wp` = (amplitude m, k 1/m, fase rad).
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
    // 0.2.9: tecido translúcido (transmissão difusa 0..1; 0 = não é tecido) e σ da água (zero fora dela).
    fabric_t: f32,
    water_sigma: vec3<f32>,
    is_water: bool,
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
    let nt_xy = normal_s.xy * 2.0 - vec2<f32>(1.0);
    let nt_z = select(normal_s.z * 2.0 - 1.0, sqrt(max(0.0, 1.0 - dot(nt_xy, nt_xy))), m.flags.y == 2u);
    let nt = vec3<f32>(nt_xy, nt_z);
    let ts = vec3<f32>(nt.xy * m.params.w, nt.z);
    let raw_n = tangent * ts.x + bitangent * ts.y + n_base * ts.z;
    let mapped_n = select(n_base, normalize(raw_n), dot(raw_n, raw_n) > 1e-20);
    var n = select(n_base, mapped_n, m.flags.y != 0u);
    let water = al_is_water(m);
    if (water) {
        // Água: a normal vem da ondulação (a superfície é horizontal); o lado de quem olha é ajustado logo abaixo.
        n = al_water_up_normal(in.world.xy, m.ext.xyz);
    }

    let view = normalize(frame.camera_pos.xyz - in.world);
    if (dot(n, view) < 0.0) {
        n = -n;
    }
    let n_dot_v = max(dot(n, view), 1e-4);

    let rough_tex_value = mix(1.0, rough_s.g, f32(m.flags.z));
    let roughness = clamp(m.params.x * rough_tex_value, ROUGHNESS_FLOOR, 1.0);
    let frost = smoothstep(GLASS_FROST_LOW, GLASS_FROST_HIGH, roughness);
    let r_refl = clamp(
        select(mix(min(roughness * roughness, 0.02), roughness * roughness, frost), min(roughness * roughness, 0.015), water),
        ROUGHNESS_FLOOR,
        1.0,
    );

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
    let fresnel_diel = select(thin_slab_fresnel(n_dot_v, f0_diel), schlick_fresnel_scalar(n_dot_v, f0_diel), water);
    let f_slab = mix(fresnel_diel, f0_scalar, metalness * 0.5) * ao_factor;
    let emissive = m.emissive.rgb * m.emissive.a * select(vec3<f32>(1.0), emissive_s.rgb, has_emissive);

    let sigma = select(vec3<f32>(0.0), m.emissive.rgb, water);
    return GlassSurface(n, view, n_dot_v, albedo, opacity, roughness, r_refl, frost, metalness, f0, f_slab, ior, select(emissive, vec3<f32>(0.0), water), al_fabric_transmission(m), sigma, water);
}

// Luz que atravessa o tecido translúcido e sai espalhada pelo lado de quem olha: sol e céu do lado de trás.
fn fabric_back_glow(surf: GlassSurface) -> vec3<f32> {
    if (surf.fabric_t <= 0.0) {
        return vec3<f32>(0.0);
    }
    let open = (1.0 - surf.opacity) * AL_FABRIC_OPEN_PER_TRANSPARENCY;
    let back = -surf.n;
    let sun = normalize(frame.sun_dir.xyz);
    let sun_back = frame.sun_color.rgb * max(dot(back, sun), 0.0);
    let sky_back = max(sh9_irradiance(back) / PI, vec3<f32>(0.0)) * max(frame.lighting.x, 0.25);
    return sanitize_hdr(surf.albedo * (1.0 - open) * surf.fabric_t * (sun_back + sky_back), GLASS_SPECULAR_MAX_RADIANCE);
}

@fragment
fn fs_alpha_transmit(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let surf = eval_glass_surface(in, front);
    if (surf.is_water) {
        // Água: sem tinta na interface; absorção Beer–Lambert proporcional ao ângulo de refração + cáustica suave.
        let m = materials[in.material];
        let cos_r = sqrt(max(1.0 - (1.0 - surf.n_dot_v * surf.n_dot_v) / (1.333 * 1.333), 0.0));
        let path = 2.0 * AL_WATER_DEPTH_M / max(cos_r, 0.45);
        let t_water = exp(-surf.water_sigma * path);
        let sun = normalize(frame.sun_dir.xyz);
        let sun_up = smoothstep(0.03, 0.15, sun.z);
        let surf_q = in.world.xy + sun.xy * min(AL_WATER_DEPTH_M / max(sun.z, 0.2), 4.0);
        let caustic_g = mix(1.0, al_caustic_gain(surf_q, m.ext.xyz, AL_WATER_DEPTH_M), sun_up * 0.65);
        return vec4<f32>(clamp(t_water * (1.0 - surf.f_slab) * 0.985, vec3<f32>(0.0), vec3<f32>(1.0)) * caustic_g, 1.0);
    }
    if (surf.fabric_t > 0.0) {
        // Voil: a trama aberta deixa ver o que está atrás e o resto só deixa um vulto escurecido (a luz difusa entra no reflect).
        let open = (1.0 - surf.opacity) * AL_FABRIC_OPEN_PER_TRANSPARENCY;
        let behind = open + (1.0 - open) * surf.fabric_t * 0.35;
        return vec4<f32>(clamp(vec3<f32>(behind) * mix(vec3<f32>(1.0), surf.albedo, 0.35), vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
    }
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
    let diffuse_color = surf.albedo * (1.0 - surf.metalness) * diffuse_weight * select(1.0, 0.0, surf.is_water);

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

    // 5. Emissivo próprio do material (ex.: vitral ou painel luminoso translúcido) e brilho de contraluz do tecido.
    out = sanitize_hdr(out + fabric_back_glow(surf) + surf.emissive * surf.opacity, HDR_F16_MAX);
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
    let diffuse_color = surf.albedo * (1.0 - surf.metalness) * diffuse_weight * select(1.0, 0.0, surf.is_water);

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

    out = sanitize_hdr(out + fabric_back_glow(surf) + surf.emissive * surf.opacity, HDR_F16_MAX);
    return vec4<f32>(out, 1.0);
}
