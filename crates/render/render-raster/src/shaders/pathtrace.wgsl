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

struct PtTlasParams {
    instance_count: u32,
    tlas_node_count: u32,
    static_alpha_offset: u32,
    static_alpha_count: u32,
};

struct PtTlasInstance {
    inv_model: mat4x4<f32>,
    model: mat4x4<f32>,
    tint_flags: vec4<f32>,
    offsets: vec4<u32>,
};

struct PtTriAlphaUv {
    uv0: vec2<f32>,
    uv1: vec2<f32>,
    uv2: vec2<f32>,
    layer_cutoff: vec2<f32>,
};

struct PtSceneHit {
    hit: Hit,
    surf: GpuTriSurface,
    from_tlas: u32,
};

@group(0) @binding(0) var<uniform> pt: PathTraceUniform;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> tri_surfaces: array<GpuTriSurface>;
@group(0) @binding(4) var<storage, read_write> accum: array<vec4<f32>>;
@group(0) @binding(5) var<uniform> pt_portals: PtPortals;
@group(0) @binding(6) var<uniform> pt_tlas_params: PtTlasParams;
@group(0) @binding(7) var<storage, read> pt_veg_nodes: array<Node>;
@group(0) @binding(8) var<storage, read> pt_tlas_instances: array<PtTlasInstance>;
@group(0) @binding(9) var<storage, read> pt_blas_tris: array<Tri>;
@group(0) @binding(10) var<storage, read> pt_blas_surfaces: array<GpuTriSurface>;
@group(0) @binding(11) var<storage, read> pt_alpha_uvs: array<PtTriAlphaUv>;
@group(0) @binding(12) var pt_alpha_atlas: texture_2d_array<f32>;
@group(0) @binding(13) var pt_alpha_sampler: sampler;

struct GpuLightTreeNode {
    bounds_min_power: vec4<f32>,
    bounds_max_cose: vec4<f32>,
    axis_coso: vec4<f32>,
    links: vec4<u32>,
};

@group(1) @binding(0) var<uniform> lights_count: LightsCount;
@group(1) @binding(1) var<storage, read> lights: array<GpuLight>;
@group(1) @binding(2) var<uniform> area_lights_count: AreaLightsCount;
@group(1) @binding(3) var<storage, read> area_lights: array<GpuAreaLight>;
@group(1) @binding(4) var ies_profiles: texture_2d_array<f32>;
@group(1) @binding(5) var<storage, read> light_tree: array<GpuLightTreeNode>;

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

struct PtDdgiFrame {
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

@group(2) @binding(11) var<uniform> pt_ddgi: PtDdgiFrame;
@group(2) @binding(12) var<storage, read> pt_probe_offsets: array<vec4<f32>>;
@group(2) @binding(13) var pt_ddgi_irrad: texture_2d<f32>;
@group(2) @binding(14) var pt_ddgi_depth: texture_2d<f32>;
// Céu exibido com nuvens (hemisfério superior, com mips): só caminhos especulares. Alfa 0 = ainda não gravado.
@group(2) @binding(15) var sky_seen: texture_2d<f32>;
// Sombra das nuvens no chão: o mesmo mapa que o raster multiplica na luz do sol (1×1 branco = sem nuvens).
@group(2) @binding(16) var pt_cloud_shadow: texture_2d<f32>;
// Coleta final do quadro (a mesma da prévia parada): irradiância difusa + distância, e normal geométrica. 1×1 = sem coleta.
@group(2) @binding(17) var pt_gather_irr: texture_2d<f32>;
@group(2) @binding(18) var pt_gather_normal: texture_2d<f32>;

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
const PT_RR_MIN_BOUNCE: u32 = 2u;
const PT_RR_MIN_PROB: f32 = 0.05;
const PT_RR_MAX_PROB: f32 = 0.95;
const PT_MAX_POINT_LIGHTS: u32 = 512u;
const PT_MAX_AREA_LIGHTS: u32 = 128u;
const PT_LIGHT_TREE_MIN_LIGHTS: u32 = 12u;
const PT_SUN_FACING_FADE: f32 = 0.02;
const PT_RAY_BIAS_M: f32 = 0.0012;
const PT_INDIRECT_CLAMP: f32 = 4.0;
const PT_EMISSIVE_INDIRECT_CLAMP: f32 = 24.0;
const PT_R2_ALPHA: vec2<f32> = vec2<f32>(0.7548776662, 0.5698402909);
const PT_FLAG_HAS_GLASS: u32 = 1u;
const PT_FLAG_HAS_SKY_OCT: u32 = 2u;
const PT_FLAG_SUB_FRUSTUM_TILE: u32 = 4u;
const PT_FLAG_ADAPTIVE_STOP: u32 = 8u;
const PT_FLAG_HAS_PORTALS: u32 = 16u;
const PT_FLAG_HAS_DDGI_CACHE: u32 = 32u;
const PT_MAX_PORTALS: u32 = 4u;
const PT_PORTAL_MIX_PROB: f32 = 0.25;
const PT_MAX_GLASS_STEPS: u32 = 6u;
// spec: SPEC-ATMOSFERA-V2 — lado do mapa de sombra das nuvens em metros (`params.rs::CLOUD_SHADOW_EXTENT_M`).
const PT_CLOUD_SHADOW_EXTENT_M: f32 = 4000.0;
// 0.2.9 materiais-pro: classes de `emissive_flags.w` (espelho de `material_optics.rs`; os parâmetros viajam nos 48 bytes).
const PT_FABRIC_CLASS_BASE: f32 = 20.0;
const PT_WATER_CLASS_BASE: f32 = 40.0;
const PT_FABRIC_OPEN_PER_TRANSPARENCY: f32 = 0.5;
const PT_CAUSTIC_CELLS_PER_WAVE: f32 = 1.7;
const PT_CAUSTIC_LINE_WIDTH: f32 = 0.18;
const PT_CAUSTIC_LINE_MEAN: f32 = 0.22;
const PT_CAUSTIC_PEAK: f32 = 3.0;
const PT_CAUSTIC_DEPTH_BLUR: f32 = 0.5;
const PT_CAUSTIC_GAIN_MAX: f32 = 3.0;
const PT_SHEEN_CODE_MAX: f32 = 96.0;
const PT_SHEEN_ROUGH_BASE: f32 = 0.30;
const PT_SHEEN_ROUGH_STEP: f32 = 0.15;
const PT_SHEEN_GAIN_BASE: f32 = 1.0;
const PT_SHEEN_GAIN_STEP: f32 = 0.7;
const PT_SHEEN_SIN2_FLOOR: f32 = 0.0078125;
const PT_RIPPLE_WEIGHTS: vec3<f32> = vec3<f32>(0.5, 0.3, 0.2);
const PT_RIPPLE_K_RATIO: vec3<f32> = vec3<f32>(1.0, 1.7, 2.3);
const PT_RIPPLE_PHASE_MUL: vec3<f32> = vec3<f32>(1.0, 1.3, -0.8);
const PT_RIPPLE_PHASE_OFFSET: vec3<f32> = vec3<f32>(0.0, 1.1, 2.4);
const PT_RIPPLE_DIR_X: vec3<f32> = vec3<f32>(0.8, -0.5, 0.17364818);
const PT_RIPPLE_DIR_Y: vec3<f32> = vec3<f32>(0.6, 0.8660254, -0.98480775);
// spec: vegetação 0.3.0 §2 — constantes de translucidez foliar e código no ext do G-buffer.
const PT_FOLIAGE_CLASS_MIN: f32 = -11.5;
const PT_FOLIAGE_CLASS_MAX: f32 = -9.5;
const PT_FOLIAGE_CLASS_BASE: f32 = 10.0;
const PT_FOLIAGE_EXT_CODE_MIN: f32 = 100.0;
const PT_FOLIAGE_EXT_CODE_MAX: f32 = 127.0;
const PT_FOLIAGE_CHLOROPHYLL_TINT: vec3<f32> = vec3<f32>(1.65, 1.48, 0.28);
const PT_FOLIAGE_BACK_DIFFUSE_W: f32 = 0.78;
const PT_FOLIAGE_BACK_VIEW_W: f32 = 0.72;
const PT_FOLIAGE_BACK_POW: f32 = 2.4;
const PT_FOLIAGE_N_TILT: f32 = 0.35;
const PT_FOLIAGE_FRONT_RETENTION: f32 = 0.35;
const PT_FOLIAGE_TRANSMIT_GAIN: f32 = 0.92;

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

fn pt_safe_normalize(v: vec3<f32>, fallback: vec3<f32>) -> vec3<f32> {
    let l2 = dot(v, v);
    if (!(l2 > 1e-12 && l2 < 1e30)) {
        return fallback;
    }
    return v * inverseSqrt(l2);
}

fn pt_sanitize_finite(c: vec3<f32>) -> vec3<f32> {
    let r = select(0.0, c.r, c.r >= 0.0 && c.r < 1e30);
    let g = select(0.0, c.g, c.g >= 0.0 && c.g < 1e30);
    let b = select(0.0, c.b, c.b >= 0.0 && c.b < 1e30);
    return vec3<f32>(r, g, b);
}

fn pt_sanitize_rgb(c: vec3<f32>) -> vec3<f32> {
    return min(pt_sanitize_finite(c), vec3<f32>(PT_HDR_F16_MAX));
}

// Orienta e restringe a normal perturbada ao hemisfério da normal geométrica e voltada para a câmera.
fn pt_orient_and_clamp_normal(n_in: vec3<f32>, geom_in: vec3<f32>, view: vec3<f32>) -> vec3<f32> {
    let g = select(geom_in, -geom_in, dot(geom_in, view) < 0.0);
    var n = select(n_in, -n_in, dot(n_in, g) < 0.0);
    let g_nv = max(dot(g, view), 1e-4);
    let min_nv = min(0.05, max(0.5 * g_nv, 0.005));
    let n_nv = dot(n, view);
    if (n_nv < min_nv) {
        let t = clamp((min_nv - n_nv) / max(g_nv - n_nv, 1e-4), 0.0, 1.0);
        n = pt_safe_normalize(mix(n, g, t), g);
    }
    return n;
}

// Bias adaptativo para o ponto reconstruído do GBuffer em ângulos rasantes.
fn pt_primary_bias(p: vec3<f32>, cam_pos: vec3<f32>) -> f32 {
    return clamp(PT_RAY_BIAS_M + 0.00025 * distance(p, cam_pos) + 0.00008 * length(p), PT_RAY_BIAS_M, 0.006);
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

// 0.2.9: tecido translúcido (voil) = `20 + transmissão difusa`; água = `40 + IOR`.
fn pt_is_fabric(surf: GpuTriSurface) -> bool {
    return surf.emissive_flags.w >= PT_FABRIC_CLASS_BASE - 0.5 && surf.emissive_flags.w < PT_WATER_CLASS_BASE - 0.5;
}

fn pt_is_water(surf: GpuTriSurface) -> bool {
    return surf.emissive_flags.w >= PT_WATER_CLASS_BASE - 0.5;
}

fn pt_is_thin_glass(surf: GpuTriSurface) -> bool {
    return surf.emissive_flags.w >= 5.5 && surf.emissive_flags.w < PT_FABRIC_CLASS_BASE - 0.5;
}

fn pt_glass_ior(surf: GpuTriSurface) -> f32 {
    if (pt_is_water(surf)) {
        return clamp(surf.emissive_flags.w - PT_WATER_CLASS_BASE, 1.02, 2.5);
    }
    let raw = select(surf.emissive_flags.w - 2.0, surf.emissive_flags.w - 6.0, pt_is_thin_glass(surf));
    return clamp(raw, 1.05, 2.5);
}

// Ondulação da água: soma de três senoides (espelho de `material_optics::ripple_*`). `wp` = (amplitude m, k 1/m, fase rad).
fn pt_ripple_args(xy: vec2<f32>, wp: vec3<f32>) -> vec3<f32> {
    let proj = PT_RIPPLE_DIR_X * xy.x + PT_RIPPLE_DIR_Y * xy.y;
    return wp.y * PT_RIPPLE_K_RATIO * proj + wp.z * PT_RIPPLE_PHASE_MUL + PT_RIPPLE_PHASE_OFFSET;
}

fn pt_ripple_gradient(xy: vec2<f32>, wp: vec3<f32>) -> vec2<f32> {
    let arg = pt_ripple_args(xy, wp);
    let c = wp.x * PT_RIPPLE_WEIGHTS * wp.y * PT_RIPPLE_K_RATIO * cos(arg);
    return vec2<f32>(dot(c, PT_RIPPLE_DIR_X), dot(c, PT_RIPPLE_DIR_Y));
}

fn pt_ripple_laplacian(xy: vec2<f32>, wp: vec3<f32>) -> f32 {
    let arg = pt_ripple_args(xy, wp);
    let k = wp.y * PT_RIPPLE_K_RATIO;
    return -dot(wp.x * PT_RIPPLE_WEIGHTS * k * k, sin(arg));
}

// Normal da água sempre voltada para cima (a superfície é horizontal): o lado de entrada/saída vem do raio.
fn pt_water_up_normal(surf: GpuTriSurface, p: vec3<f32>) -> vec3<f32> {
    let wp = surf.emissive_flags.xyz;
    if (wp.x <= 0.0) {
        return vec3<f32>(0.0, 0.0, 1.0);
    }
    let g = pt_ripple_gradient(p.xy, wp);
    return normalize(vec3<f32>(-g.x, -g.y, 1.0));
}

// Cáustica em rede celular (aproximação barata): bordas de células de Worley (F2 − F1) viram linhas finas e claras, com os
// pontos das células oscilando com a fase da onda. Espelho de `material_optics::caustic_gain`. Ganho médio ≈ 1.
fn pt_cell_hash(c: vec2<i32>) -> vec2<f32> {
    let h = pt_pcg_hash(u32(c.x) * 1597334677u ^ u32(c.y) * 3812015801u);
    let h2 = pt_pcg_hash(h ^ 0x68e31da4u);
    return vec2<f32>(f32(h & 0xffffu), f32(h2 & 0xffffu)) / 65535.0;
}

fn pt_caustic_edge(p: vec2<f32>, phase: f32) -> f32 {
    let cp = floor(p);
    let f = p - cp;
    var d1 = 8.0;
    var d2 = 8.0;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            let o = pt_cell_hash(vec2<i32>(cp) + vec2<i32>(dx, dy));
            let pos = vec2<f32>(f32(dx), f32(dy)) + vec2<f32>(0.5) + 0.4 * sin(vec2<f32>(phase) + PT_TAU * o);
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

// Ganho de cáustica de um raio de sol que cruza a superfície em `q` a `depth` metros acima do fundo.
fn pt_caustic_gain(surf: GpuTriSurface, q: vec3<f32>, depth: f32) -> f32 {
    let wp = surf.emissive_flags.xyz;
    if (wp.x <= 0.0) {
        return 1.0;
    }
    let cells_per_m = wp.y / PT_TAU * PT_CAUSTIC_CELLS_PER_WAVE;
    let edge = pt_caustic_edge(q.xy * cells_per_m, wp.z);
    let line = 1.0 - smoothstep(0.0, PT_CAUSTIC_LINE_WIDTH, edge);
    let contrast = 1.0 / (1.0 + PT_CAUSTIC_DEPTH_BLUR * max(depth, 0.0));
    return clamp(1.0 + contrast * PT_CAUSTIC_PEAK * (line - PT_CAUSTIC_LINE_MEAN), 0.0, PT_CAUSTIC_GAIN_MAX);
}

// Sheen de tecido (Charlie + Neubelt, sem o N·L): espelho de `material_optics::decode_sheen_code` e
// `material_pbr_ext_cpu::{d_charlie, v_neubelt}`. Retorna (peso, rugosidade, ganho da cor sobre o albedo); peso 0 = sem sheen.
fn pt_sheen_from_ext_alpha(a: f32) -> vec3<f32> {
    if (a < 0.5) {
        let code = round(a * 255.0);
        if (code >= 1.0 && code <= PT_SHEEN_CODE_MAX) {
            let i = code - 1.0;
            let wi = floor(i / 16.0);
            let ri = floor(i / 4.0) - 4.0 * wi;
            let gi = i - 4.0 * floor(i / 4.0);
            return vec3<f32>((wi + 1.0) / 6.0, PT_SHEEN_ROUGH_BASE + PT_SHEEN_ROUGH_STEP * ri, PT_SHEEN_GAIN_BASE + PT_SHEEN_GAIN_STEP * gi);
        }
    }
    return vec3<f32>(0.0);
}

fn pt_sheen_brdf(weight: f32, roughness: f32, n_dot_l: f32, n_dot_v: f32, n_dot_h: f32) -> f32 {
    let a = max(roughness * roughness, 0.0001);
    let inv = 1.0 / a;
    let sin2h = max(1.0 - n_dot_h * n_dot_h, PT_SHEEN_SIN2_FLOOR);
    let d = (2.0 + inv) * pow(sin2h, inv * 0.5) / (2.0 * PT_PI);
    let denom = 4.0 * (n_dot_l + n_dot_v - n_dot_l * n_dot_v);
    let vis = select(0.0, clamp(1.0 / denom, 0.0, 1.0), denom > 0.0);
    return weight * d * vis;
}

fn pt_sheen_color(albedo: vec3<f32>, gain: f32) -> vec3<f32> {
    return clamp(albedo * gain, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn pt_glass_tint(surf: GpuTriSurface) -> vec3<f32> {
    // A água não tinge na interface: a cor vem da absorção por profundidade (Beer–Lambert) no percurso interno.
    if (pt_is_water(surf)) {
        return vec3<f32>(0.985);
    }
    let opacity = clamp(surf.albedo_metal.a, 0.0, 1.0);
    let base = clamp(surf.albedo_metal.rgb, vec3<f32>(0.05), vec3<f32>(0.99));
    // Leve matiz mineral verde-azulado para vidros claros arquitetônicos (sem alterar vidros coloridos).
    let is_clear = min(base.r, min(base.g, base.b)) > 0.72;
    let mineral = select(base, base * vec3<f32>(0.955, 0.992, 0.988), is_clear);
    return mix(vec3<f32>(0.985), mineral, clamp(opacity, 0.12, 0.62));
}

fn pt_glass_tint_view(surf: GpuTriSurface, cos_i: f32) -> vec3<f32> {
    let base_tint = pt_glass_tint(surf);
    if (pt_is_water(surf)) {
        return base_tint;
    }
    // Espessura aparente cresce em incidência rasante: bordas ficam sutilmente mais escuras e saturadas.
    let path = clamp(1.0 / max(cos_i, 0.35), 1.0, 2.8);
    return clamp(pow(max(base_tint, vec3<f32>(1e-4)), vec3<f32>(0.55 + 0.45 * path)), vec3<f32>(0.05), vec3<f32>(0.995));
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
    // Exige que os 4 cantos do portal estejam estritamente à frente do plano tangente em `p`:
    // evita amostras atrás de `p` (sem viés) e descarta aberturas coplanares ou de quina em L.
    let uh = port.u_half.xyz;
    let vh = port.v_half.xyz;
    let half_proj = abs(dot(uh, geom_n)) + abs(dot(vh, geom_n));
    let half_proj_n = abs(dot(uh, n)) + abs(dot(vh, n));
    if (dot(to_c, geom_n) <= half_proj + 0.02 || dot(to_c, n) <= half_proj_n + 0.02) {
        return 0.0;
    }
    let d2 = max(dot(to_c, to_c), 0.04);
    let dc = to_c * inverseSqrt(d2);
    let cos_p = abs(dot(dc, port.normal_pad.xyz));
    if (cos_p <= 0.15) {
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
    let factor = pdf_cos / max(pdf_mix, 1e-6);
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

// Amostra o volume de radiância DDGI pré-aquecido para encerrar rebatimentos difusos profundos em superfícies foscas.
// Devolve `vec4(irradiância_em_unidade_raster_div_pi, peso_total)`. Só aceito com `peso_total > 0.05` dentro da grade.
fn pt_eval_ddgi_cache(world_pos: vec3<f32>, normal: vec3<f32>, geom_n: vec3<f32>, view: vec3<f32>) -> vec4<f32> {
    let min_step = min(min(pt_ddgi.grid_spacing.x, pt_ddgi.grid_spacing.y), pt_ddgi.grid_spacing.z);
    let sample_pos = world_pos + geom_n * min(min_step * 0.05, 0.05);
    let rel = (sample_pos - pt_ddgi.grid_origin.xyz) / max(pt_ddgi.grid_spacing.xyz, vec3<f32>(1e-4));
    let max_coord = vec3<f32>(pt_ddgi.grid_counts.xyz) - vec3<f32>(1.0);
    let fade = clamp(min(min(min(rel.x, rel.y), rel.z), min(min(max_coord.x - rel.x, max_coord.y - rel.y), max_coord.z - rel.z)), 0.0, 1.0);
    if (fade < 0.25 || pt_ddgi.grid_counts.x < 2u || pt_ddgi.grid_counts.y < 2u || pt_ddgi.grid_counts.z < 2u) {
        return vec4<f32>(0.0);
    }

    let base = clamp(vec3<i32>(floor(rel)), vec3<i32>(0), vec3<i32>(pt_ddgi.grid_counts.xyz) - vec3<i32>(2));
    let alpha = clamp(rel - vec3<f32>(base), vec3<f32>(0.0), vec3<f32>(1.0));
    let gx = i32(pt_ddgi.grid_counts.x);
    let gy = i32(pt_ddgi.grid_counts.y);
    let oct_n = pt_oct_encode(normalize(normal));
    let irrad_cols = max(pt_ddgi.atlas.x, 1u);
    let irrad_rows = max(pt_ddgi.atlas.y, 1u);
    let irrad_tile = max(pt_ddgi.atlas.z, 1u);
    let depth_tile = max(pt_ddgi.atlas.w, 1u);
    let inv_irrad_size = vec2<f32>(1.0 / f32(irrad_cols * irrad_tile), 1.0 / f32(irrad_rows * irrad_tile));
    let u_n = 1.0 + (oct_n.x * 0.5 + 0.5) * f32(max(irrad_tile - 2u, 1u));
    let v_n = 1.0 + (oct_n.y * 0.5 + 0.5) * f32(max(irrad_tile - 2u, 1u));
    let depth_inner = max(depth_tile - 2u, 1u);

    var sum_irr = vec3<f32>(0.0);
    var sum_w = 0.0;
    for (var i = 0u; i < 8u; i = i + 1u) {
        let off = vec3<i32>(i32(i & 1u), i32((i >> 1u) & 1u), i32((i >> 2u) & 1u));
        let p_coord = base + off;
        let probe_idx = u32((p_coord.z * gy + p_coord.y) * gx + p_coord.x);
        let po = pt_probe_offsets[probe_idx];
        if (po.w <= 0.5) {
            continue;
        }
        let probe_pos = pt_ddgi.grid_origin.xyz + vec3<f32>(p_coord) * pt_ddgi.grid_spacing.xyz + po.xyz;
        let unbias_to_probe = probe_pos - world_pos;
        let dir_unbias = select(normal, unbias_to_probe / max(length(unbias_to_probe), 1e-4), dot(unbias_to_probe, unbias_to_probe) > 1e-8);
        let bias_to_probe = probe_pos - sample_pos;
        let dist = length(bias_to_probe);
        let dir_bias = select(-dir_unbias, -bias_to_probe / dist, dist > 1e-4);

        let trilinear = select(1.0 - alpha.x, alpha.x, off.x == 1)
            * select(1.0 - alpha.y, alpha.y, off.y == 1)
            * select(1.0 - alpha.z, alpha.z, off.z == 1);
        let side_t = clamp((dot(dir_unbias, geom_n) - 0.005) / 0.015, 0.0, 1.0);
        let plane_gate = side_t * side_t * (3.0 - 2.0 * side_t);
        let smooth_back = max(dot(dir_unbias, normal) * 0.5 + 0.5, 0.0);
        var w = (smooth_back * smooth_back) * plane_gate;

        let oct_d = pt_oct_encode(normalize(dir_bias));
        let col_d = probe_idx % irrad_cols;
        let row_d = probe_idx / irrad_cols;
        let u_d = 1.0 + (oct_d.x * 0.5 + 0.5) * f32(depth_inner);
        let v_d = 1.0 + (oct_d.y * 0.5 + 0.5) * f32(depth_inner);
        let uv_d = vec2<f32>(f32(col_d * depth_tile) + u_d, f32(row_d * depth_tile) + v_d)
            / vec2<f32>(f32(irrad_cols * depth_tile), f32(irrad_rows * depth_tile));
        let moments = textureSampleLevel(pt_ddgi_depth, sky_oct_sampler, uv_d, 0.0).rg;
        let raw_var = max(moments.y - moments.x * moments.x, 0.0);
        if (dist > moments.x + 0.12 && raw_var < 0.08) {
            continue;
        }
        if (dist > moments.x) {
            let variance = max(raw_var, 0.012);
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
        if (dist >= moments.x - 0.15 || raw_var >= 0.04) {
            let vis_o = world_pos + geom_n * 0.003;
            let to_probe = probe_pos - vis_o;
            let d_probe = length(to_probe);
            if (d_probe > 0.015) {
                let vis_tr = traverse(vis_o, to_probe / d_probe, 1e-4, d_probe - 0.008, true);
                if (vis_tr.hit.prim != MISS) {
                    continue;
                }
            }
        }
        let col_i = probe_idx % irrad_cols;
        let row_i = probe_idx / irrad_cols;
        let uv_i = vec2<f32>(f32(col_i * irrad_tile) + u_n, f32(row_i * irrad_tile) + v_n) * inv_irrad_size;
        let irr_enc = max(textureSampleLevel(pt_ddgi_irrad, sky_oct_sampler, uv_i, 0.0).rgb, vec3<f32>(0.0));
        sum_irr = sum_irr + (irr_enc * irr_enc) * w;
        sum_w = sum_w + w;
    }
    if (sum_w <= 0.05) {
        return vec4<f32>(0.0);
    }
    return vec4<f32>(sum_irr / sum_w, sum_w);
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

// Direção → uv do mapa do céu visto (igual a `clouds_cache::direction_to_uv`).
fn pt_sky_seen_uv(dir: vec3<f32>) -> vec2<f32> {
    let n = normalize(dir);
    let z = max(n.z, 0.0);
    let sum = max(abs(n.x) + abs(n.y) + z, 1e-6);
    let o = n.xy / sum;
    return clamp(vec2<f32>(0.5 * (o.x + o.y) + 0.5, 0.5 * (o.x - o.y) + 0.5), vec2<f32>(0.0), vec2<f32>(1.0));
}

// Céu visto por reflexo/transmissão especular: o céu que aparece na imagem (cor e nuvens), não o do IBL difuso.
fn pt_sky_specular(dir: vec3<f32>, lod: f32) -> vec3<f32> {
    let seen = textureSampleLevel(sky_seen, sky_oct_sampler, pt_sky_seen_uv(dir), lod);
    let w = seen.a * smoothstep(-0.02, 0.01, normalize(dir).z);
    return mix(pt_sky_miss(dir), max(seen.rgb, vec3<f32>(0.0)), w);
}

fn pt_alpha_passes(rec: PtTriAlphaUv, u: f32, v: f32) -> bool {
    if (rec.layer_cutoff.x < 0.0) {
        return true;
    }
    let w = 1.0 - u - v;
    let uv = rec.uv0 * w + rec.uv1 * u + rec.uv2 * v;
    let a = textureSampleLevel(pt_alpha_atlas, pt_alpha_sampler, uv, i32(round(rec.layer_cutoff.x)), 0.0).a;
    return a >= rec.layer_cutoff.y;
}

fn pt_foliage_transmission(surf: GpuTriSurface) -> f32 {
    if (surf.emissive_flags.w >= PT_FOLIAGE_CLASS_MIN && surf.emissive_flags.w <= PT_FOLIAGE_CLASS_MAX) {
        return clamp(-surf.emissive_flags.w - PT_FOLIAGE_CLASS_BASE, 0.0, 1.0);
    }
    return 0.0;
}

fn pt_ext_foliage_transmission(ext0: vec4<f32>) -> f32 {
    let code = round(ext0.a * 255.0);
    if (code >= PT_FOLIAGE_EXT_CODE_MIN && code <= PT_FOLIAGE_EXT_CODE_MAX) {
        return clamp(ext0.b, 0.0, 1.0);
    }
    return 0.0;
}

fn pt_traverse_static_masked(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> Hit {
    if (pt_tlas_params.static_alpha_count == 0u) {
        return traverse(origin, dir, t_min, max_t, false).hit;
    }
    var best = Hit(max_t, MISS, 0.0, 0.0);
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = tris[index + i];
                let h = tri_hit(tri, origin, dir, t_min, best.t);
                if (h.x >= 0.0 && h.x < best.t) {
                    if (tri.prim >= pt_tlas_params.static_alpha_count || pt_alpha_passes(pt_alpha_uvs[pt_tlas_params.static_alpha_offset + tri.prim], h.y, h.z)) {
                        best = Hit(h.x, tri.prim, h.y, h.z);
                    }
                }
            }
            continue;
        }
        let node = nodes[index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, best.t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, best.t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return best;
}

fn pt_blas_closest(node_off: u32, tri_off: u32, alpha_off: u32, origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> Hit {
    var best = Hit(max_t, MISS, 0.0, 0.0);
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = pt_blas_tris[tri_off + index + i];
                let h = tri_hit(tri, origin, dir, t_min, best.t);
                if (h.x >= 0.0 && h.x < best.t && pt_alpha_passes(pt_alpha_uvs[alpha_off + tri.prim], h.y, h.z)) {
                    best = Hit(h.x, tri.prim, h.y, h.z);
                }
            }
            continue;
        }
        let node = pt_veg_nodes[node_off + index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, best.t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, best.t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return best;
}

fn pt_blas_any(node_off: u32, tri_off: u32, alpha_off: u32, origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = pt_blas_tris[tri_off + index + i];
                let h = tri_hit(tri, origin, dir, t_min, max_t);
                if (h.x >= 0.0 && pt_alpha_passes(pt_alpha_uvs[alpha_off + tri.prim], h.y, h.z)) {
                    return true;
                }
            }
            continue;
        }
        let node = pt_veg_nodes[node_off + index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, max_t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, max_t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return false;
}

fn pt_tlas_any(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
    if (pt_tlas_params.instance_count == 0u || pt_tlas_params.tlas_node_count == 0u) {
        return false;
    }
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let inst = pt_tlas_instances[index + i];
                let lo = (inst.inv_model * vec4<f32>(origin, 1.0)).xyz;
                let ld = (inst.inv_model * vec4<f32>(dir, 0.0)).xyz;
                if (pt_blas_any(inst.offsets.x, inst.offsets.y, inst.offsets.w, lo, ld, t_min, max_t)) {
                    return true;
                }
            }
            continue;
        }
        let node = pt_veg_nodes[index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, max_t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, max_t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return false;
}

fn pt_static_shadow_any(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
    if (pt_tlas_params.static_alpha_count == 0u) {
        return traverse(origin, dir, t_min, max_t, true).hit.prim != MISS;
    }
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = tris[index + i];
                let h = tri_hit(tri, origin, dir, t_min, max_t);
                if (h.x >= 0.0) {
                    if (tri.prim >= pt_tlas_params.static_alpha_count || pt_alpha_passes(pt_alpha_uvs[pt_tlas_params.static_alpha_offset + tri.prim], h.y, h.z)) {
                        return true;
                    }
                }
            }
            continue;
        }
        let node = nodes[index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, max_t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, max_t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return false;
}

fn pt_traverse_scene(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> PtSceneHit {
    let sh = pt_traverse_static_masked(origin, dir, t_min, max_t);
    var best = sh;
    var surf = GpuTriSurface(vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0, 0.0, 1.0, 0.5));
    var from_tlas = 0u;
    if (sh.prim != MISS) {
        surf = tri_surfaces[sh.prim];
    }
    if (pt_tlas_params.instance_count == 0u || pt_tlas_params.tlas_node_count == 0u) {
        return PtSceneHit(best, surf, 0u);
    }
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let inst = pt_tlas_instances[index + i];
                let lo = (inst.inv_model * vec4<f32>(origin, 1.0)).xyz;
                let ld = (inst.inv_model * vec4<f32>(dir, 0.0)).xyz;
                let bh = pt_blas_closest(inst.offsets.x, inst.offsets.y, inst.offsets.w, lo, ld, t_min, best.t);
                if (bh.prim != MISS && bh.t < best.t) {
                    best = bh;
                    var bs = pt_blas_surfaces[inst.offsets.z + bh.prim];
                    bs.albedo_metal = vec4<f32>(bs.albedo_metal.rgb * inst.tint_flags.rgb, bs.albedo_metal.a);
                    let wn = (transpose(inst.inv_model) * vec4<f32>(bs.normal_pad.xyz, 0.0)).xyz;
                    let wn_len = length(wn);
                    bs.normal_pad = vec4<f32>(select(vec3<f32>(0.0, 0.0, 1.0), wn / wn_len, wn_len > 1e-6), bs.normal_pad.w);
                    surf = bs;
                    from_tlas = 1u;
                }
            }
            continue;
        }
        let node = pt_veg_nodes[index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, best.t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, best.t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return PtSceneHit(best, surf, from_tlas);
}

fn pt_traverse_shadow_with_glass(origin: vec3<f32>, dir: vec3<f32>, max_t: f32) -> vec3<f32> {
    if (pt_tlas_any(origin, dir, 1e-4, max_t)) {
        return vec3<f32>(0.0);
    }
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
                let h = tri_hit(tri, origin, dir, 1e-4, max_t);
                if (h.x >= 0.0) {
                    if (tri.prim < pt_tlas_params.static_alpha_count && !pt_alpha_passes(pt_alpha_uvs[pt_tlas_params.static_alpha_offset + tri.prim], h.y, h.z)) {
                        continue;
                    }
                    let surf = tri_surfaces[tri.prim];
                    if (surf.emissive_flags.w < -0.5 && surf.emissive_flags.w > PT_FOLIAGE_CLASS_MAX) {
                        continue;
                    }
                    if (!pt_is_glass(surf)) {
                        return vec3<f32>(0.0);
                    }
                    if (pt_is_fabric(surf)) {
                        // Tecido: só passa em linha reta a fração aberta da trama; o resto é espalhado (rebote difuso).
                        vis = vis * ((1.0 - surf.albedo_metal.a) * PT_FABRIC_OPEN_PER_TRANSPARENCY);
                    } else if (pt_is_water(surf)) {
                        // Água: raio vindo de baixo (do fundo para o sol) paga a absorção do percurso; cáustica apenas para luz distante (sol/lua).
                        if (dir.z > 0.0 && max_t > 50.0) {
                            let q = origin + dir * h.x;
                            let sigma = surf.albedo_metal.rgb;
                            vis = vis * exp(-sigma * h.x) * (pt_caustic_gain(surf, q, h.x * dir.z) * 0.985);
                        } else if (dir.z > 0.0) {
                            let sigma = surf.albedo_metal.rgb;
                            vis = vis * exp(-sigma * h.x) * 0.985;
                        } else {
                            vis = vis * 0.985;
                        }
                    } else {
                        vis = vis * pt_glass_shadow_tint(surf);
                    }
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
        let blocked = pt_static_shadow_any(origin, dir, 1e-3, max_t) || pt_tlas_any(origin, dir, 1e-3, max_t);
        return select(vec3<f32>(1.0), vec3<f32>(0.0), blocked);
    }
    return pt_traverse_shadow_with_glass(origin, dir, max_t);
}

fn pt_clamp_firefly(rad: vec3<f32>, max_comp: f32) -> vec3<f32> {
    let r = pt_sanitize_finite(rad);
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

// Visibilidade do sol através das nuvens no ponto (espelho de `screen.wgsl::cloud_shadow_vis`).
fn pt_cloud_shadow_vis(p: vec3<f32>) -> f32 {
    let dims = vec2<i32>(textureDimensions(pt_cloud_shadow));
    let uv = (p.xy - pt.camera_pos.xy) / PT_CLOUD_SHADOW_EXTENT_M + vec2<f32>(0.5);
    if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0))) {
        return 1.0;
    }
    let texel = uv * vec2<f32>(dims) - vec2<f32>(0.5);
    let base = vec2<i32>(floor(texel));
    let frac = texel - floor(texel);
    let last = dims - vec2<i32>(1);
    let t00 = textureLoad(pt_cloud_shadow, clamp(base, vec2<i32>(0), last), 0).r;
    let t10 = textureLoad(pt_cloud_shadow, clamp(base + vec2<i32>(1, 0), vec2<i32>(0), last), 0).r;
    let t01 = textureLoad(pt_cloud_shadow, clamp(base + vec2<i32>(0, 1), vec2<i32>(0), last), 0).r;
    let t11 = textureLoad(pt_cloud_shadow, clamp(base + vec2<i32>(1, 1), vec2<i32>(0), last), 0).r;
    return mix(mix(t00, t10, frac.x), mix(t01, t11, frac.x), frac.y);
}

struct PtLightTreeSample {
    valid: bool,
    light_index: u32,
    kind: u32,
    pdf: f32,
};

fn pt_light_tree_node_importance(node: GpuLightTreeNode, p: vec3<f32>, n: vec3<f32>) -> f32 {
    let power = node.bounds_min_power.w;
    if (power <= 0.0) {
        return 0.0;
    }
    let bmin = node.bounds_min_power.xyz;
    let bmax = node.bounds_max_cose.xyz;
    let furthest_n = vec3<f32>(
        select(bmin.x, bmax.x, n.x >= 0.0),
        select(bmin.y, bmax.y, n.y >= 0.0),
        select(bmin.z, bmax.z, n.z >= 0.0),
    );
    if (dot(furthest_n - p, n) <= 0.0) {
        return 0.0;
    }
    let center = 0.5 * (bmin + bmax);
    let to_c = center - p;
    let dist_c2 = dot(to_c, to_c);
    let diag = bmax - bmin;
    let diag2 = dot(diag, diag);
    let d2_eff = max(dist_c2, 0.25 * diag2 + 0.25);

    let inv_dc = inverseSqrt(max(dist_c2, 1e-6));
    let dir_to_c = to_c * inv_dc;
    let sin_u = clamp(0.5 * sqrt(diag2) * inv_dc, 0.0, 1.0);
    let cos_n = clamp(dot(n, dir_to_c) + sin_u, 0.08, 1.0);

    let cos_o = node.axis_coso.w;
    var emit_term = 1.0;
    if (cos_o > -0.999) {
        let theta_o = acos(clamp(cos_o, -1.0, 1.0));
        let theta_e = acos(clamp(node.bounds_max_cose.w, -1.0, 1.0));
        let theta_u = asin(sin_u);
        let cos_ax = clamp(dot(node.axis_coso.xyz, -dir_to_c), -1.0, 1.0);
        let theta_rel = max(acos(cos_ax) - theta_o - theta_u, 0.0);
        if (theta_rel >= theta_e && theta_e < PT_PI * 0.99) {
            emit_term = 0.01;
        } else {
            emit_term = max(cos(theta_rel), 0.1);
        }
    }
    return (power * cos_n * emit_term) / d2_eff;
}

fn pt_sample_light_tree(p: vec3<f32>, n: vec3<f32>, u_in: f32) -> PtLightTreeSample {
    var u = clamp(u_in, 0.0, 0.9999999);
    var node_idx = 0u;
    var pdf = 1.0;
    for (var depth = 0u; depth < 32u; depth = depth + 1u) {
        let node = light_tree[node_idx];
        if (node.links.z == 1u) {
            return PtLightTreeSample(pdf > 0.0, node.links.x, node.links.y, pdf);
        }
        let left = node.links.x;
        let right = node.links.y;
        let wl = pt_light_tree_node_importance(light_tree[left], p, n);
        let wr = pt_light_tree_node_importance(light_tree[right], p, n);
        let wsum = wl + wr;
        if (wsum <= 0.0) {
            return PtLightTreeSample(false, 0u, 0u, 0.0);
        }
        let pl = wl / wsum;
        if (u < pl) {
            pdf = pdf * pl;
            u = clamp(u / max(pl, 1e-7), 0.0, 0.9999999);
            node_idx = left;
        } else {
            let pr = 1.0 - pl;
            pdf = pdf * pr;
            u = clamp((u - pl) / max(pr, 1e-7), 0.0, 0.9999999);
            node_idx = right;
        }
    }
    return PtLightTreeSample(false, 0u, 0u, 0.0);
}

fn pt_eval_direct_nee_foliage(
    p: vec3<f32>,
    n: vec3<f32>,
    geom_n: vec3<f32>,
    v: vec3<f32>,
    albedo: vec3<f32>,
    f0: vec3<f32>,
    roughness: f32,
    metalness: f32,
    sheen: vec3<f32>,
    foliage_trans: f32,
    is_primary: bool,
    allow_local_lights: bool,
    rng: ptr<function, u32>,
) -> vec3<f32> {
    let diffuse = albedo * (1.0 - metalness);
    let skip_spec = !is_primary && roughness >= 0.45 && metalness < 0.25;
    let alpha = roughness * roughness;
    let n_dot_v = max(dot(n, v), 1e-4);
    let ray_bias = select(PT_RAY_BIAS_M, pt_primary_bias(p, pt.camera_pos.xyz), is_primary);
    let p_shadow = p + geom_n * ray_bias;
    var out = vec3<f32>(0.0);

    // 1. Sol com disco solar suave (0.53°) via shadow ray no BVH/TLAS + translucidez foliar backlit.
    let sun_axis = normalize(pt.sun_dir.xyz);
    if (sun_axis.z > 0.0) {
        let geom_cos = dot(geom_n, sun_axis);
        let sun_sample = pt_sample_sun_dir(sun_axis, pt.camera_pos.w, rng);
        let n_dot_l_raw = dot(n, sun_sample);
        let n_dot_l = max(n_dot_l_raw, 0.0);
        let facing = select(1.0, smoothstep(0.0, PT_SUN_FACING_FADE, geom_cos), is_primary);
        if (n_dot_l > 0.0 && facing > 0.0) {
            var vis = vec3<f32>(1.0);
            if (pt.flags.z != 0u) {
                vis = pt_shadow_visibility(p_shadow, sun_sample, PT_MAX_DIST);
            }
            if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
                let sun_e = pt.sun_color.rgb * vis * (n_dot_l * facing * pt_cloud_shadow_vis(p));
                var sun_spec = vec3<f32>(0.0);
                if (!skip_spec) {
                    let h = pt_safe_normalize(sun_sample + v, n);
                    let n_dot_h = max(dot(n, h), 0.0);
                    let v_dot_h = max(dot(v, h), 0.0);
                    let spec_brdf = pt_d_ggx(n_dot_h, alpha) * pt_v_smith_ggx(n_dot_l, n_dot_v, alpha) * pt_f_schlick(v_dot_h, f0);
                    sun_spec = min(sun_e * (PT_PI * spec_brdf), vec3<f32>(PT_HDR_F16_MAX));
                }
                let front_scale = select(1.0, 1.0 - PT_FOLIAGE_FRONT_RETENTION * foliage_trans, foliage_trans > 0.0);
                out = out + diffuse * sun_e * front_scale + sun_spec;
                if (sheen.x > 0.0) {
                    let hs = pt_safe_normalize(sun_sample + v, n);
                    let n_dot_hs = max(dot(n, hs), 0.0);
                    out = out + sun_e * (PT_PI * pt_sheen_brdf(sheen.x, sheen.y, n_dot_l, n_dot_v, n_dot_hs)) * pt_sheen_color(albedo, sheen.z);
                }
            }
        } else if (foliage_trans > 0.0) {
            let p_back = p - geom_n * ray_bias;
            var vis_back = vec3<f32>(1.0);
            if (pt.flags.z != 0u) {
                vis_back = pt_shadow_visibility(p_back, sun_sample, PT_MAX_DIST);
            }
            if (max(vis_back.r, max(vis_back.g, vis_back.b)) > 0.0) {
                let back_ndotl = max(-n_dot_l_raw, 0.0);
                let grazing_back = 0.25 * smoothstep(-0.30, 0.35, -dot(geom_n, sun_sample));
                let back_view = pow(clamp(dot(-v, normalize(sun_sample + n * PT_FOLIAGE_N_TILT)), 0.0, 1.0), PT_FOLIAGE_BACK_POW);
                let trans_w = foliage_trans * (PT_FOLIAGE_BACK_DIFFUSE_W * max(back_ndotl, grazing_back) + PT_FOLIAGE_BACK_VIEW_W * back_view);
                out = out + diffuse * PT_FOLIAGE_CHLOROPHYLL_TINT * pt.sun_color.rgb * vis_back * (pt_cloud_shadow_vis(p) * trans_w);
            }
        }
    }
    if (is_primary && foliage_trans > 0.0) {
        let sky_dir = normalize(vec3<f32>(
            (pt_rand(rng) - 0.5) * 1.15,
            (pt_rand(rng) - 0.5) * 1.15,
            0.35 + pt_rand(rng) * 0.65,
        ));
        let sky_horiz = pt_sky_miss(normalize(vec3<f32>(sky_dir.x, sky_dir.y, 0.25)));
        let sky_rad = pt_sky_miss(sky_dir);
        let p_sky = p + vec3<f32>(0.0, 0.0, ray_bias * 2.0);
        var vis_sky = vec3<f32>(1.0);
        if (pt.flags.z != 0u) {
            vis_sky = pt_shadow_visibility(p_sky, sky_dir, 4.5);
        }
        // Apenas folhas internas sombreadas recebem luz indireta do céu multi-espalhada na copa (sem dupla contagem no topo).
        let canopy_occluded = vec3<f32>(1.0) - vis_sky;
        let wrap_sky = 0.60 + 0.40 * max(n.z, 0.0);
        let sky_fill = (sky_rad * 0.62 + sky_horiz * 0.38) * canopy_occluded * wrap_sky * (0.34 + 0.34 * foliage_trans);
        out = out + diffuse * sky_fill;
    }

    // 2. Luzes pontuais, spot e de área:
    // - Cenas com muitas luzes (> 12) usam a árvore binária por importância em O(K log N).
    // - Cenas pequenas (<= 12) mantêm o WRS estratificado original (4 estratos no primário, 2 nos rebatimentos).
    if (allow_local_lights) {
    let light_scale = PT_LIGHT_SCALE_BASE * (1.0 + pt.lighting.y);
    let n_pts = min(lights_count.count.x, PT_MAX_POINT_LIGHTS);
    let n_area = min(area_lights_count.count.x, PT_MAX_AREA_LIGHTS);
    let use_light_tree = (n_pts + n_area) > PT_LIGHT_TREE_MIN_LIGHTS && light_tree[0].links.w > 0u;
    if (use_light_tree) {
        let k_samples = select(4u, 12u, is_primary);
        let inv_k = 1.0 / f32(k_samples);
        for (var s_idx = 0u; s_idx < k_samples; s_idx = s_idx + 1u) {
            let u_tree = (f32(s_idx) + pt_rand(rng)) * inv_k;
            let pick = pt_sample_light_tree(p, n, u_tree);
            if (!pick.valid || pick.pdf <= 1e-7) {
                continue;
            }
            let inv_pdf = inv_k / pick.pdf;
            if (pick.kind == 0u && pick.light_index < n_pts) {
                let li = pick.light_index;
                let l_rec = lights[li];
                let to_l_pre = l_rec.pos_range.xyz - p;
                let d2_pre = dot(to_l_pre, to_l_pre);
                let r_eff_pre = select(derived_range(l_rec.color_int.w), l_rec.pos_range.w, l_rec.pos_range.w > 0.0);
                if (d2_pre >= r_eff_pre * r_eff_pre || dot(to_l_pre, n) <= 0.0) {
                    continue;
                }
                if ((l_rec.info.x & LIGHT_FLAG_SPOT) != 0u) {
                    let inv_d_pre = inverseSqrt(max(d2_pre, 1e-12));
                    if (!(dot(l_rec.dir_cone.xyz, -to_l_pre * inv_d_pre) > l_rec.dir_cone.w)) {
                        continue;
                    }
                }
                let s = light_incident(p, l_rec);
                if (s.visible) {
                    let nl = max(dot(n, s.l), 0.0);
                    if (nl > 0.0) {
                        var vis = vec3<f32>(1.0);
                        if ((l_rec.info.x & LIGHT_FLAG_CAST_SHADOW) != 0u) {
                            let dist_l = sqrt(d2_pre);
                            if (dist_l > 0.03) {
                                vis = pt_shadow_visibility(p_shadow, to_l_pre / dist_l, dist_l - 0.025);
                            }
                        }
                        if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
                            let ies = ies_profile_factor(ies_profiles, s.l, l_rec.dir_cone.xyz, l_rec.info.w);
                            let incident = s.radiance * ies * nl / PT_PI * light_scale;
                            var local_spec = vec3<f32>(0.0);
                            if (!skip_spec) {
                                let h = pt_safe_normalize(s.l + v, n);
                                let n_dot_h = max(dot(n, h), 0.0);
                                let v_dot_h = max(dot(v, h), 0.0);
                                let spec = pt_d_ggx(n_dot_h, alpha) * pt_v_smith_ggx(nl, n_dot_v, alpha) * pt_f_schlick(v_dot_h, f0);
                                local_spec = min(incident * (PT_PI * spec), vec3<f32>(PT_HDR_F16_MAX));
                            }
                            var contrib = diffuse * incident + local_spec;
                            if (sheen.x > 0.0) {
                                let hl = pt_safe_normalize(s.l + v, n);
                                let n_dot_hl = max(dot(n, hl), 0.0);
                                contrib = contrib + incident * (PT_PI * pt_sheen_brdf(sheen.x, sheen.y, nl, n_dot_v, n_dot_hl)) * pt_sheen_color(albedo, sheen.z);
                            }
                            out = out + contrib * vis * inv_pdf;
                        }
                    }
                }
            } else if (pick.kind == 1u && pick.light_index < n_area) {
                let ai = pick.light_index;
                let a_rec = area_lights[ai];
                let to_area = a_rec.pos_halfw.xyz - p;
                let area_n = normalize(a_rec.dir_halfh.xyz);
                if (dot(-to_area, area_n) <= 0.0) {
                    continue;
                }
                let hw = a_rec.pos_halfw.w;
                let hh = select(a_rec.dir_halfh.w, hw, a_rec.info.x == AREA_LIGHT_SHAPE_DISC);
                let r_emit = sqrt(hw * hw + hh * hh);
                if (dot(to_area, n) + r_emit <= 0.0 && dot(to_area, geom_n) + r_emit <= 0.0) {
                    continue;
                }
                let s = area_light_sample(p, n, v, diffuse, f0, roughness, a_rec);
                if (s.visible) {
                    var vis = vec3<f32>(1.0);
                    if ((a_rec.info.y & 1u) != 0u) {
                        let basis = area_light_basis(area_n);
                        let ju = (pt_rand(rng) * 2.0 - 1.0) * hw;
                        let jv = (pt_rand(rng) * 2.0 - 1.0) * hh;
                        let area_pt = a_rec.pos_halfw.xyz + basis.right * ju + basis.up * jv;
                        let to_a = area_pt - p;
                        let dist_a = length(to_a);
                        if (dist_a > 0.04) {
                            vis = pt_shadow_visibility(p_shadow, to_a / dist_a, dist_a - 0.03);
                        }
                    }
                    if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
                        let ies = ies_profile_factor(ies_profiles, s.l, a_rec.dir_halfh.xyz, a_rec.info.w);
                        let contrib = (s.diffuse + s.specular) * ies * light_scale;
                        out = out + contrib * vis * inv_pdf;
                    }
                }
            }
        }
    } else {
    let n_strata = select(2u, 4u, is_primary);
    var res_w_sum = array<f32, 4>(0.0, 0.0, 0.0, 0.0);
    var res_picked_w = array<f32, 4>(0.0, 0.0, 0.0, 0.0);
    var res_picked_idx = array<u32, 4>(0u, 0u, 0u, 0u);
    var res_picked_contrib = array<vec3<f32>, 4>(vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.0));
    var pt_ord = 0u;
    for (var i = 0u; i < n_pts; i = i + 1u) {
        let to_l_pre = lights[i].pos_range.xyz - p;
        let d2_pre = dot(to_l_pre, to_l_pre);
        let r_eff_pre = select(derived_range(lights[i].color_int.w), lights[i].pos_range.w, lights[i].pos_range.w > 0.0);
        if (d2_pre >= r_eff_pre * r_eff_pre || dot(to_l_pre, n) <= 0.0) {
            continue;
        }
        if ((lights[i].info.x & LIGHT_FLAG_SPOT) != 0u) {
            let inv_d_pre = inverseSqrt(max(d2_pre, 1e-12));
            if (!(dot(lights[i].dir_cone.xyz, -to_l_pre * inv_d_pre) > lights[i].dir_cone.w)) {
                continue;
            }
        }
        let s = light_incident(p, lights[i]);
        if (s.visible) {
            let nl = max(dot(n, s.l), 0.0);
            if (nl > 0.0) {
                let ies = ies_profile_factor(ies_profiles, s.l, lights[i].dir_cone.xyz, lights[i].info.w);
                let incident = s.radiance * ies * nl / PT_PI * light_scale;
                var local_spec = vec3<f32>(0.0);
                if (!skip_spec) {
                    let h = pt_safe_normalize(s.l + v, n);
                    let n_dot_h = max(dot(n, h), 0.0);
                    let v_dot_h = max(dot(v, h), 0.0);
                    let spec = pt_d_ggx(n_dot_h, alpha) * pt_v_smith_ggx(nl, n_dot_v, alpha) * pt_f_schlick(v_dot_h, f0);
                    local_spec = min(incident * (PT_PI * spec), vec3<f32>(PT_HDR_F16_MAX));
                }
                var contrib = diffuse * incident + local_spec;
                if (sheen.x > 0.0) {
                    let hl = pt_safe_normalize(s.l + v, n);
                    let n_dot_hl = max(dot(n, hl), 0.0);
                    contrib = contrib + incident * (PT_PI * pt_sheen_brdf(sheen.x, sheen.y, nl, n_dot_v, n_dot_hl)) * pt_sheen_color(albedo, sheen.z);
                }
                if ((lights[i].info.x & LIGHT_FLAG_CAST_SHADOW) == 0u || n_pts <= 12u) {
                    var vis = vec3<f32>(1.0);
                    if ((lights[i].info.x & LIGHT_FLAG_CAST_SHADOW) != 0u) {
                        let to_l = lights[i].pos_range.xyz - p;
                        let dist_l = length(to_l);
                        if (dist_l > 0.03) {
                            vis = pt_shadow_visibility(p_shadow, to_l / dist_l, dist_l - 0.025);
                        }
                    }
                    out = out + contrib * vis;
                } else {
                    let w = max(pt_luma(contrib), 1e-6);
                    let slot = pt_ord % n_strata;
                    pt_ord = pt_ord + 1u;
                    res_w_sum[slot] = res_w_sum[slot] + w;
                    if (pt_rand(rng) * res_w_sum[slot] <= w) {
                        res_picked_w[slot] = w;
                        res_picked_idx[slot] = i;
                        res_picked_contrib[slot] = contrib;
                    }
                }
            }
        }
    }
    for (var slot = 0u; slot < n_strata; slot = slot + 1u) {
        let pick_w = res_picked_w[slot];
        if (pick_w > 0.0) {
            let idx = res_picked_idx[slot];
            let to_l = lights[idx].pos_range.xyz - p;
            let dist_l = length(to_l);
            var vis = vec3<f32>(1.0);
            if (dist_l > 0.03) {
                vis = pt_shadow_visibility(p_shadow, to_l / dist_l, dist_l - 0.025);
            }
            if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
                out = out + res_picked_contrib[slot] * vis * (res_w_sum[slot] / pick_w);
            }
        }
    }

    // 3. Luzes de área (quad/disco) + perfil fotométrico + WRS estratificado (2 estratos no primário, 1 nos rebatimentos).
    let n_area_strata = select(1u, 2u, is_primary);
    var area_w_sum = array<f32, 2>(0.0, 0.0);
    var area_picked_w = array<f32, 2>(0.0, 0.0);
    var area_picked_idx = array<u32, 2>(0u, 0u);
    var area_picked_contrib = array<vec3<f32>, 2>(vec3<f32>(0.0), vec3<f32>(0.0));
    var area_ord = 0u;
    for (var i = 0u; i < n_area; i = i + 1u) {
        let to_area = area_lights[i].pos_halfw.xyz - p;
        let area_n = normalize(area_lights[i].dir_halfh.xyz);
        if (dot(-to_area, area_n) <= 0.0) {
            continue;
        }
        let hw = area_lights[i].pos_halfw.w;
        let hh = select(area_lights[i].dir_halfh.w, hw, area_lights[i].info.x == AREA_LIGHT_SHAPE_DISC);
        let r_emit = sqrt(hw * hw + hh * hh);
        if (dot(to_area, n) + r_emit <= 0.0 && dot(to_area, geom_n) + r_emit <= 0.0) {
            continue;
        }
        let s = area_light_sample(p, n, v, diffuse, f0, roughness, area_lights[i]);
        if (s.visible) {
            let ies = ies_profile_factor(ies_profiles, s.l, area_lights[i].dir_halfh.xyz, area_lights[i].info.w);
            let contrib = (s.diffuse + s.specular) * ies * light_scale;
            if ((area_lights[i].info.y & 1u) == 0u) {
                out = out + contrib;
            } else {
                let w = max(pt_luma(contrib), 1e-6);
                let slot = area_ord % n_area_strata;
                area_ord = area_ord + 1u;
                area_w_sum[slot] = area_w_sum[slot] + w;
                if (pt_rand(rng) * area_w_sum[slot] <= w) {
                    area_picked_w[slot] = w;
                    area_picked_idx[slot] = i;
                    area_picked_contrib[slot] = contrib;
                }
            }
        }
    }
    for (var slot = 0u; slot < n_area_strata; slot = slot + 1u) {
        let pick_w = area_picked_w[slot];
        if (pick_w > 0.0) {
            let idx = area_picked_idx[slot];
            let basis = area_light_basis(normalize(area_lights[idx].dir_halfh.xyz));
            let ju = (pt_rand(rng) * 2.0 - 1.0) * area_lights[idx].pos_halfw.w;
            let jv = (pt_rand(rng) * 2.0 - 1.0) * max(area_lights[idx].dir_halfh.w, area_lights[idx].pos_halfw.w);
            let area_pt = area_lights[idx].pos_halfw.xyz + basis.right * ju + basis.up * jv;
            let to_a = area_pt - p;
            let dist_a = length(to_a);
            var vis = vec3<f32>(1.0);
            if (dist_a > 0.04) {
                vis = pt_shadow_visibility(p_shadow, to_a / dist_a, dist_a - 0.03);
            }
            if (max(vis.r, max(vis.g, vis.b)) > 0.0) {
                out = out + area_picked_contrib[slot] * vis * (area_w_sum[slot] / pick_w);
            }
        }
    }
    }
    }

    return out;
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
    sheen: vec3<f32>,
    is_primary: bool,
    allow_local_lights: bool,
    rng: ptr<function, u32>,
) -> vec3<f32> {
    return pt_eval_direct_nee_foliage(p, n, geom_n, v, albedo, f0, roughness, metalness, sheen, 0.0, is_primary, allow_local_lights, rng);
}

// O raio mudou de direção nesta interface (reflexo, refração ou vidro fosco)?
fn pick_dir_changed(before: vec3<f32>, after: vec3<f32>) -> bool {
    return dot(before, after) < 0.999999;
}

fn pt_world_from_depth(coord: vec2<i32>, dims: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = (vec2<f32>(coord) + vec2<f32>(0.5)) / dims;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let clip_w = pt.inv_view_proj * vec4<f32>(ndc, depth, 1.0);
    return clip_w.xyz / clip_w.w;
}

// Micro-AO de frestas e contato no path tracer para quinas, pés de móveis e rodapés (~3..90 mm).
fn pt_micro_crevice_ao(coord: vec2<i32>, dims: vec2<i32>, world: vec3<f32>, geom_n: vec3<f32>) -> f32 {
    let max_coord = dims - vec2<i32>(1);
    let dims_f = vec2<f32>(dims);
    let offs = array<vec2<i32>, 8>(
        vec2<i32>(1, 0),
        vec2<i32>(-1, 0),
        vec2<i32>(0, 1),
        vec2<i32>(0, -1),
        vec2<i32>(2, 0),
        vec2<i32>(-2, 0),
        vec2<i32>(0, 2),
        vec2<i32>(0, -2),
    );
    var conc = 0.0;
    for (var k = 0u; k < 8u; k = k + 1u) {
        let tap = clamp(coord + offs[k], vec2<i32>(0), max_coord);
        let td = textureLoad(gbuffer_depth, tap, 0);
        if (td <= 0.0) {
            continue;
        }
        let pw = pt_world_from_depth(tap, dims_f, td);
        let dv = pw - world;
        let len2 = dot(dv, dv);
        if (len2 > 1e-6 && len2 < 0.045) {
            let elev = dot(dv, geom_n);
            if (elev > 0.002 && elev < 0.09) {
                let w_ring = select(1.0, 0.55, k >= 4u);
                conc = conc + w_ring * smoothstep(0.002, 0.012, elev) * (1.0 - smoothstep(0.055, 0.09, elev));
            }
        }
    }
    return clamp(1.0 - conc * 0.14, 0.52, 1.0);
}

// Irradiância da coleta no ponto `p` visto em linha reta pelo pixel `coord`; `a` = 1 quando há vizinhos no mesmo plano.
fn pt_gather_at(coord: vec2<i32>, p: vec3<f32>, n: vec3<f32>) -> vec4<f32> {
    let gdims = vec2<f32>(textureDimensions(pt_gather_irr));
    if (gdims.x < 2.0 || (pt.flags.w & PT_FLAG_SUB_FRUSTUM_TILE) == 0u) {
        return vec4<f32>(0.0);
    }
    let target_dims = max(pt_gather_target(), vec2<f32>(1.0));
    let ratio = target_dims / gdims;
    let full = vec2<f32>(coord) + vec2<f32>(pt.tile.xy) + vec2<f32>(0.5);
    let g = full / ratio - vec2<f32>(0.5);
    let base = vec2<i32>(floor(g));
    let frac = g - floor(g);
    let tile_dims = vec2<f32>(f32(pt.counts.x), f32(pt.counts.y));
    let cam = pt.camera_pos.xyz;
    let dist = length(p - cam);
    let tol = 0.006 + 0.004 * dist;
    var sum = vec3<f32>(0.0);
    var w_sum = 0.0;
    for (var i = 0; i < 9; i = i + 1) {
        let off = vec2<i32>(i % 3 - 1, i / 3 - 1);
        let q = clamp(base + off, vec2<i32>(0), vec2<i32>(gdims) - vec2<i32>(1));
        let t = textureLoad(pt_gather_irr, q, 0);
        if (t.a <= 0.0) {
            continue;
        }
        let nq = textureLoad(pt_gather_normal, q, 0).xyz;
        // Direção do texel vizinho pela mesma matriz do bloco (vale fora dele: a projeção é linear na tela).
        let uv = ((vec2<f32>(q) + vec2<f32>(0.5)) * ratio - vec2<f32>(pt.tile.xy)) / tile_dims;
        let clip = pt.inv_view_proj * vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.5, 1.0);
        let pq = cam + normalize(clip.xyz / clip.w - cam) * t.a;
        let d = abs(vec2<f32>(off) - frac);
        let tent = max(vec2<f32>(1.5) - d, vec2<f32>(0.0));
        let w = tent.x * tent.y * pow(abs(dot(nq, n)), 16.0) * exp(-abs(dot(pq - p, n)) / tol);
        sum = sum + t.rgb * w;
        w_sum = w_sum + w;
    }
    if (w_sum <= 0.02) {
        return vec4<f32>(0.0);
    }
    return vec4<f32>(sum / w_sum, 1.0);
}

// Tamanho do quadro final em pixels (`PtPortals.counts.zw`, gravado junto com a coleta).
fn pt_gather_target() -> vec2<f32> {
    return vec2<f32>(pt_portals.counts.zw);
}

// Material completo do ponto opaco do pixel, como o G-buffer o desenhou (texturas, relevo, arestas).
struct PtPixelMaterial {
    albedo_ao: vec4<f32>,
    n: vec3<f32>,
    rough: f32,
    geom_n: vec3<f32>,
    metal: f32,
    emissive: vec3<f32>,
    spec: f32,
    sheen: vec3<f32>,
    foliage: f32,
    coat: f32,
    coat_rough: f32,
};

fn pt_pixel_material(coord: vec2<i32>) -> PtPixelMaterial {
    var m: PtPixelMaterial;
    m.albedo_ao = textureLoad(gbuffer_albedo, coord, 0);
    let normal_s = textureLoad(gbuffer_normal_rough, coord, 0);
    m.n = pt_safe_normalize(normal_s.xyz, vec3<f32>(0.0, 0.0, 1.0));
    let edges = textureLoad(gbuffer_bent_normal, coord, 0);
    if (edges.w > 0.0) {
        m.n = pt_safe_normalize(edges.xyz, m.n);
    }
    m.rough = clamp(normal_s.w, PT_ROUGHNESS_FLOOR, 1.0);
    let mat = textureLoad(gbuffer_material, coord, 0);
    m.metal = mat.r;
    let alpha_bits = u32(round(mat.a * 255.0));
    m.spec = select(PT_GBUFFER_SPECULAR_UNORM, 0.0, (alpha_bits & 1u) != 0u);
    let emissive_enc = vec3<f32>(mat.g, mat.b, f32(alpha_bits >> 1u) / 127.0);
    if (any(emissive_enc > vec3<f32>(0.0))) {
        m.emissive = vec3<f32>(pt_emissive_decode(emissive_enc.r), pt_emissive_decode(emissive_enc.g), pt_emissive_decode(emissive_enc.b));
    }
    m.geom_n = pt_oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
    let ext = textureLoad(gbuffer_ext, coord, 0);
    m.coat = clamp(ext.r, 0.0, 1.0);
    m.coat_rough = ext.g;
    m.sheen = pt_sheen_from_ext_alpha(ext.a);
    m.foliage = pt_ext_foliage_transmission(ext);
    return m;
}

// O raio que atravessou o vidro chegou ao ponto opaco `p0` do próprio pixel? A folga cobre o desvio de uma chapa
// comum (milímetros) e cresce com a distância à câmera, como o tamanho do pixel.
fn pt_is_pixel_point(p: vec3<f32>, p0: vec3<f32>, face_n: vec3<f32>, pixel_geom_n: vec3<f32>) -> bool {
    let folga = 0.012 + 0.002 * length(p0 - pt.camera_pos.xyz);
    return length(p - p0) < folga && abs(dot(face_n, pixel_geom_n)) > 0.9;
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
    let acc_base = px_idx * 3u;
    let pixel_seed = select(
        px_idx,
        (pt.tile.y + gid.y) * 8192u + (pt.tile.x + gid.x),
        sub_frustum,
    );
    let sample_idx = pt.counts.z;
    let max_bounces = max(pt.counts.w, 1u);
    let spp = max(pt.flags.x, 1u);
    let prior_n = select(select(sample_idx * spp, sample_idx, sub_frustum), 0u, pt.flags.y != 0u);

    let px_rse_thr = bitcast<f32>(pt_portals.counts.y);
    if ((pt.flags.w & PT_FLAG_ADAPTIVE_STOP) != 0u && prior_n >= 16u && pt.flags.y == 0u && px_rse_thr > 0.0) {
        let prev_acc = accum[acc_base];
        let prev_luma = pt_luma(max(prev_acc.rgb, vec3<f32>(0.0)));
        let is_glass_px = accum[acc_base + 2u].a > 0.5;
        let base_req = select(select(32u, 22u, prev_luma > 0.025), 16u, prev_luma > 0.055);
        let req_n = select(base_req, max(base_req, 48u), is_glass_px);
        let eff_thr = select(px_rse_thr, px_rse_thr * 0.70, is_glass_px);
        if (prior_n >= req_n) {
            let var_l = max(prev_acc.a, 0.0) / f32(prior_n - 1u);
            let px_rse = sqrt(var_l / f32(prior_n)) / max(prev_luma, 0.02);
            if (px_rse <= eff_thr) {
                textureStore(out_hdr, coord, vec4<f32>(min(prev_acc.rgb, vec3<f32>(PT_HDR_F16_MAX)), 1.0));
                return;
            }
        }
    }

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
    let ray_d0 = pt_safe_normalize(c_far.xyz / c_far.w - ray_o0, vec3<f32>(0.0, 1.0, 0.0));
    var primary_glass_prim = MISS;
    var primary_glass_t = 0.0;
    var primary_glass_surf = GpuTriSurface(vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0, 0.0, 1.0, 0.5));
    if (has_glass) {
        let max_primary_t = select(PT_MAX_DIST, max(length(p0 - ray_o0) - 0.002, 1e-3), depth > 0.0);
        let g_hit = pt_traverse_scene(ray_o0, ray_d0, 1e-3, max_primary_t);
        if (g_hit.hit.prim != MISS && pt_is_glass(g_hit.surf)) {
            primary_glass_prim = g_hit.hit.prim;
            primary_glass_t = g_hit.hit.t;
            primary_glass_surf = g_hit.surf;
        }
    }

    if (depth <= 0.0 && primary_glass_prim == MISS) {
        let sky_rad = max(textureLoad(sky_color, coord, 0).rgb, vec3<f32>(0.0));
        var avg = sky_rad;
        if (prior_n > 0u) {
            let prev = accum[acc_base].rgb;
            let weight = f32(spp) / f32(prior_n + spp);
            avg = mix(prev, sky_rad, weight);
        }
        accum[acc_base] = vec4<f32>(avg, -1.0);
        accum[acc_base + 1u] = vec4<f32>(0.0);
        accum[acc_base + 2u] = vec4<f32>(0.0);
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
    var sheen0 = vec3<f32>(0.0);
    var foliage0 = 0.0;
    var material_ao0 = 1.0;
    if (primary_glass_prim == MISS) {
        let m0 = pt_pixel_material(coord);
        let albedo_s = m0.albedo_ao;
        albedo0 = albedo_s.rgb;
        material_ao0 = clamp(albedo_s.a, 0.0, 1.0);
        rough0 = m0.rough;
        metal0 = m0.metal;
        spec0 = m0.spec;
        emissive0 = m0.emissive;
        geom_n0 = m0.geom_n;
        view0 = pt_safe_normalize(pt.camera_pos.xyz - p0, -ray_d0);
        if (dot(geom_n0, view0) < 0.0) {
            geom_n0 = -geom_n0;
        }
        n0 = pt_orient_and_clamp_normal(m0.n, geom_n0, view0);
        coat0 = m0.coat;
        coat_rough0 = m0.coat_rough;
        sheen0 = m0.sheen;
        foliage0 = m0.foliage;
        material_ao0 = material_ao0 * pt_micro_crevice_ao(coord, vec2<i32>(i32(w), i32(h)), p0, geom_n0);
    }

    // Guia suave do fundo opaco (usada para pixels de vidro quando o ramo transmitido domina, como vitrine_d).
    var bg_alb0 = vec3<f32>(0.0);
    var bg_nrm0 = vec3<f32>(0.0, 0.0, 1.0);
    var gather = vec4<f32>(0.0);
    if (depth > 0.0) {
        if (primary_glass_prim != MISS) {
            bg_alb0 = textureLoad(gbuffer_albedo, coord, 0).rgb;
            bg_nrm0 = pt_safe_normalize(textureLoad(gbuffer_normal_rough, coord, 0).xyz, vec3<f32>(0.0, 0.0, 1.0));
        }
        var gather_n = pt_oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
        if (dot(gather_n, ray_d0) > 0.0) {
            gather_n = -gather_n;
        }
        gather = pt_gather_at(coord, p0, gather_n);
    }

    var mean_rgb = vec3<f32>(0.0);
    var m2_luma = 0.0;
    var aux_alb_sum = vec3<f32>(0.0);
    var aux_w_sum = 0.0;
    var aux_nrm_sum = vec3<f32>(0.0);
    var aux_glass_w = 0.0;
    var total_n = prior_n;
    if (prior_n > 0u) {
        let prev = accum[acc_base];
        mean_rgb = prev.rgb;
        m2_luma = max(prev.a, 0.0);
        let prev_alb = accum[acc_base + 1u];
        let prev_nrm = accum[acc_base + 2u];
        aux_alb_sum = prev_alb.rgb;
        aux_w_sum = max(prev_alb.a, 0.0);
        aux_nrm_sum = prev_nrm.rgb;
        aux_glass_w = max(prev_nrm.a, 0.0);
    }

    var has_pair = false;
    var pair_rad = vec3<f32>(0.0);
    for (var s_i = 0u; s_i < spp; s_i = s_i + 1u) {
        let global_s = prior_n + s_i;
        var rng = pt_pcg_hash(pixel_seed ^ ((global_s + 1u) * 1664525u + 1013904223u));
        let pt_indirect_clamp = max(pt.lighting.z * 0.55, 16.0);
        let pt_emissive_clamp = max(pt.lighting.z * (PT_EMISSIVE_INDIRECT_CLAMP / 24.0), PT_EMISSIVE_INDIRECT_CLAMP);
        var rad = select(vec3<f32>(0.0), emissive0, primary_glass_prim == MISS);
        var aux_set = primary_glass_prim == MISS;
        var aux_alb = albedo0;
        var aux_nrm = n0;
        var first_branch_refl = false;
        var throughput = vec3<f32>(1.0);
        var cur_mat_ao = material_ao0;
        var p = p0;
        var n = n0;
        var geom_n = geom_n0;
        var v = view0;
        var albedo = albedo0;
        var rough = rough0;
        var metal = metal0;
        var spec_v = spec0;
        var coat = coat0;
        var coat_rough = coat_rough0;
        var sheen = sheen0;
        var foliage_trans = foliage0;
        // Água: coeficiente de absorção do meio em que o raio está (zero no ar); aplicado ao trecho até o próximo hit.
        var sigma_cur = vec3<f32>(0.0);
        var cur_glass_prim = primary_glass_prim;
        var cur_glass_surf = primary_glass_surf;
        var cur_ray_dir = ray_d0;
        var cur_glass_p = ray_o0 + ray_d0 * primary_glass_t;
        var diffuse_bounces = 0u;
        var glass_steps = 0u;
        // Caminho só especular desde a câmera: vê o céu exibido; `straight` = sem desvio (o céu do próprio pixel).
        var specular_path = true;
        var straight = true;
        var sky_lod = 0.0;

        loop {
            if (cur_glass_prim != MISS) {
                glass_steps = glass_steps + 1u;
                if (glass_steps > PT_MAX_GLASS_STEPS) {
                    break;
                }
                let gsurf = cur_glass_surf;
                var next_dir = cur_ray_dir;
                var next_origin = cur_glass_p;
                var fabric_shade = false;
                var primary_glass_refl = false;
                if (pt_is_fabric(gsurf)) {
                    // Tecido translúcido: parte da trama é furo (raio segue reto), o resto é difuso e se divide entre
                    // refletir (lado de quem olha) e transmitir espalhado (lado oposto). Sem vidro, sem refração.
                    let fab_n = gsurf.normal_pad.xyz;
                    let fab_back = dot(cur_ray_dir, fab_n) > 0.0;
                    let fab_front = select(fab_n, -fab_n, fab_back);
                    let fab_open = (1.0 - gsurf.albedo_metal.a) * PT_FABRIC_OPEN_PER_TRANSPARENCY;
                    let fab_t = clamp(gsurf.emissive_flags.w - PT_FABRIC_CLASS_BASE, 0.0, 1.0);
                    let uf = pt_lds2(pixel_seed, global_s, 40u + glass_steps);
                    if (uf.x < fab_open) {
                        next_origin = cur_glass_p + cur_ray_dir * PT_RAY_BIAS_M;
                    } else {
                        fabric_shade = true;
                        let transmit = uf.y < fab_t;
                        let side = select(fab_front, -fab_front, transmit);
                        cur_glass_prim = MISS;
                        p = cur_glass_p;
                        n = side;
                        geom_n = side;
                        v = select(-cur_ray_dir, side, transmit);
                        albedo = gsurf.albedo_metal.rgb;
                        metal = 0.0;
                        rough = 1.0;
                        spec_v = 0.0;
                        coat = 0.0;
                        sheen = vec3<f32>(0.0);
                        foliage_trans = 0.0;
                        if (!aux_set) {
                            aux_set = true;
                            aux_alb = albedo;
                            aux_nrm = side;
                        }
                    }
                } else {
                    var face_n = gsurf.normal_pad.xyz;
                    let water = pt_is_water(gsurf);
                    if (water) {
                        face_n = pt_water_up_normal(gsurf, cur_glass_p);
                    }
                    let from_back = dot(cur_ray_dir, face_n) > 0.0;
                    let oriented_n = select(face_n, -face_n, from_back);
                    let thin = pt_is_thin_glass(gsurf);
                    let ior = pt_glass_ior(gsurf);
                    let cos_i = abs(dot(cur_ray_dir, oriented_n));
                    let f0_g = pow((1.0 - ior) / (1.0 + ior), 2.0);
                    let f1 = pt_f_schlick(cos_i, vec3<f32>(f0_g)).x;
                    // Vidro arquitetônico combina as interfaces para manter o reflexo rasante consistente entre prévia e captura.
                    let fresnel = select(select((2.0 * f1) / (1.0 + f1), 0.0, from_back), (2.0 * f1) / (1.0 + f1), thin && !water);
                    let fresnel_eff = select(f1, fresnel, !water);
                    let g_raw_rough = clamp(gsurf.normal_pad.w, 0.0, 1.0);
                    let g_rough = select(
                        mix(0.01, clamp(g_raw_rough, 0.02, 0.35), smoothstep(0.35, 0.95, g_raw_rough)),
                        0.0,
                        water,
                    );
                    var h_g = oriented_n;
                    if (g_rough > 0.04) {
                        let ug = pt_lds2(pixel_seed, global_s, 16u + glass_steps);
                        h_g = pt_ggx_sample_half(ug.x, ug.y, g_rough * g_rough * 0.25, oriented_n);
                    }

                    next_origin = cur_glass_p + oriented_n * PT_RAY_BIAS_M;
                    let primary_glass_split = glass_steps == 1u && diffuse_bounces == 0u && !water;
                    var pick_refl = false;
                    if (primary_glass_split) {
                        // Divisão alternada 50/50 determinística no vidro primário: zera a variância Bernoulli do Fresnel
                        // quando pareada no acumulador (vidros noturnos sem pontilhado, estimador imparcial).
                        pick_refl = ((global_s + (pixel_seed & 1u)) & 1u) == 0u;
                        let branch_w = select(2.0 * (1.0 - fresnel), 2.0 * fresnel, pick_refl);
                        throughput = throughput * branch_w;
                    } else {
                        pick_refl = pt_lds2(pixel_seed, global_s, 48u + glass_steps).x < fresnel_eff;
                    }
                    if (primary_glass_split) {
                        // Recalcula o peso Bernoulli com o mesmo fresnel_eff usado no sorteio.
                        let split_p = 0.5;
                        let branch_w2 = select((1.0 - fresnel_eff) / (1.0 - split_p), fresnel_eff / split_p, pick_refl);
                        let old_w = max(select(2.0 * (1.0 - fresnel), 2.0 * fresnel, pick_refl), 1e-4);
                        throughput = throughput * clamp(branch_w2 / old_w, 0.0, 4.0);
                    }
                    if (pick_refl) {
                        if (glass_steps == 1u) {
                            first_branch_refl = true;
                        }
                        primary_glass_refl = primary_glass_split;
                        next_dir = reflect(cur_ray_dir, h_g);
                        if (dot(next_dir, oriented_n) <= 0.0) {
                            next_dir = reflect(cur_ray_dir, oriented_n);
                        }
                        next_origin = cur_glass_p + oriented_n * PT_RAY_BIAS_M;
                    } else if (thin) {
                        let tint = pt_glass_tint_view(gsurf, cos_i);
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
                                throughput = throughput * pt_glass_tint_view(gsurf, cos_i);
                            }
                            if (water) {
                                // Entrou na água: passa a pagar a absorção; saiu: volta ao ar.
                                sigma_cur = select(gsurf.albedo_metal.rgb, vec3<f32>(0.0), from_back);
                            }
                        }
                    }
                }

                if (pick_dir_changed(cur_ray_dir, next_dir)) {
                    straight = false;
                }
                if (!fabric_shade) {
                let tr_g = pt_traverse_scene(next_origin, next_dir, 1e-3, PT_MAX_DIST);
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
                if (sigma_cur.x + sigma_cur.y + sigma_cur.z > 0.0) {
                    throughput = throughput * exp(-sigma_cur * hit_dist);
                }
                if (!hit_tri && !hit_ground) {
                    let miss_clamp = select(PT_INDIRECT_CLAMP, pt.lighting.z, diffuse_bounces == 0u && primary_glass_refl);
                    let eff_miss_clamp = select(max(miss_clamp, pt_indirect_clamp), miss_clamp, diffuse_bounces == 0u && primary_glass_refl);
                    var miss_sky = vec3<f32>(0.0);
                    if (specular_path && straight && depth <= 0.0) {
                        miss_sky = max(textureLoad(sky_color, coord, 0).rgb, vec3<f32>(0.0));
                    } else if (specular_path) {
                        miss_sky = pt_sky_specular(next_dir, sky_lod);
                    } else {
                        miss_sky = pt_sky_miss(next_dir);
                    }
                    if (!aux_set) {
                        aux_set = true;
                        let sc = pt_sanitize_rgb(pt_sky_miss(next_dir));
                        aux_alb = clamp(sc / (vec3<f32>(1.0) + sc), vec3<f32>(0.08), vec3<f32>(0.92));
                        aux_nrm = -next_dir;
                    }
                    rad = rad + pt_clamp_firefly(throughput * miss_sky, select(eff_miss_clamp, pt.lighting.z, specular_path));
                    break;
                }
                if (hit_tri) {
                    let next_surf = tr_g.surf;
                    if (has_glass && pt_is_glass(next_surf)) {
                        cur_glass_prim = tr_g.hit.prim;
                        cur_glass_surf = next_surf;
                        cur_glass_p = next_origin + next_dir * hit_dist;
                        cur_ray_dir = next_dir;
                        continue;
                    }
                    let face_hit_n = next_surf.normal_pad.xyz;
                    let dbl = abs(next_surf.emissive_flags.w) > 0.5;
                    let back = dot(next_dir, face_hit_n) > 0.0;
                    if (back && !dbl) {
                        break;
                    }
                    cur_glass_prim = MISS;
                    p = next_origin + next_dir * hit_dist;
                    v = -next_dir;
                    coat = 0.0;
                    sheen = vec3<f32>(0.0);
                    foliage_trans = pt_foliage_transmission(next_surf);
                    geom_n = select(face_hit_n, -face_hit_n, back);
                    n = geom_n;
                    albedo = next_surf.albedo_metal.rgb;
                    metal = next_surf.albedo_metal.a;
                    rough = clamp(next_surf.normal_pad.w, PT_ROUGHNESS_FLOOR, 1.0);
                    spec_v = PT_GBUFFER_SPECULAR_UNORM;
                    // Visto através do vidro, o ponto é o mesmo que o G-buffer já desenhou com textura e relevo.
                    if (depth > 0.0 && diffuse_bounces == 0u) {
                        let pm = pt_pixel_material(coord);
                        if (pt_is_pixel_point(p, p0, face_hit_n, pm.geom_n)) {
                            albedo = pm.albedo_ao.rgb;
                            metal = pm.metal;
                            rough = pm.rough;
                            spec_v = pm.spec;
                            n = pt_orient_and_clamp_normal(pm.n, geom_n, v);
                            coat = pm.coat;
                            coat_rough = pm.coat_rough;
                            sheen = pm.sheen;
                            foliage_trans = pm.foliage;
                        }
                    }
                    if (!aux_set) {
                        aux_set = true;
                        aux_alb = clamp(albedo, vec3<f32>(0.0), vec3<f32>(1.0));
                        aux_nrm = n;
                    }
                    let is_opaque_or_leaf_em = next_surf.emissive_flags.w >= -0.5 || pt_foliage_transmission(next_surf) > 0.0;
                    if (is_opaque_or_leaf_em || specular_path) {
                        let em_next_clamp = select(pt_emissive_clamp, max(pt.lighting.z, pt_emissive_clamp), !is_opaque_or_leaf_em && specular_path);
                        rad = rad + pt_clamp_firefly(throughput * next_surf.emissive_flags.rgb, em_next_clamp);
                    }
                } else {
                    cur_glass_prim = MISS;
                    p = next_origin + next_dir * hit_dist;
                    v = -next_dir;
                    coat = 0.0;
                    sheen = vec3<f32>(0.0);
                    foliage_trans = 0.0;
                    geom_n = vec3<f32>(0.0, 0.0, 1.0);
                    n = geom_n;
                    albedo = pt.ground_color.rgb;
                    metal = 0.0;
                    rough = clamp(pt.ground_color.w, PT_ROUGHNESS_FLOOR, 1.0);
                    spec_v = PT_GBUFFER_SPECULAR_UNORM;
                    if (!aux_set) {
                        aux_set = true;
                        aux_alb = albedo;
                        aux_nrm = geom_n;
                    }
                }
                }
            }

            let eff_max_bounces = max_bounces;
            if (diffuse_bounces >= eff_max_bounces) {
                break;
            }
            let f0 = pt_f0_de(albedo, metal, spec_v);
            let direct = pt_eval_direct_nee_foliage(p, n, geom_n, v, albedo, f0, rough, metal, sheen, foliage_trans, diffuse_bounces == 0u && glass_steps == 0u, true, &rng);
            let ao_direct = select(1.0, mix(0.35, 1.0, cur_mat_ao), diffuse_bounces == 0u && glass_steps == 0u);
            let contrib_v = throughput * direct * ao_direct;
            if (diffuse_bounces == 0u) {
                rad = rad + contrib_v;
                if (glass_steps == 0u && cur_mat_ao < 1.0) {
                    throughput = throughput * cur_mat_ao;
                    cur_mat_ao = 1.0;
                }
            } else {
                var bounce_c = pt_clamp_firefly(contrib_v, pt_indirect_clamp);
                let bounce_l = pt_luma(bounce_c);
                bounce_c = mix(vec3<f32>(bounce_l), bounce_c, 0.82);
                rad = rad + bounce_c;
            }

            if ((pt.flags.w & PT_FLAG_HAS_DDGI_CACHE) != 0u && diffuse_bounces >= 2u && metal < 0.5) {
                let gi_cache = pt_eval_ddgi_cache(p, n, geom_n, v);
                if (gi_cache.w > 0.05) {
                    let gi_gain_c = clamp(pt.sky_horizon.w, 0.0, 2.0);
                    var cached_bounce = pt_clamp_firefly(
                        throughput * (albedo * (1.0 - metal)) * gi_gain_c * gi_cache.rgb,
                        pt_indirect_clamp,
                    );
                    let cached_l = pt_luma(cached_bounce);
                    cached_bounce = mix(vec3<f32>(cached_l), cached_bounce, 0.82);
                    rad = rad + cached_bounce;
                    break;
                }
            }
            if (diffuse_bounces + 1u >= eff_max_bounces) {
                break;
            }
            let gathered = gather.a > 0.5 && diffuse_bounces == 0u && straight && length(p - p0) < 0.02 + 0.01 * length(p0 - ray_o0);
            if (gathered) {
                rad = rad + throughput * (albedo * (1.0 - metal)) * clamp(pt.sky_horizon.w, 0.0, 2.0) * gather.rgb;
            }
            if (diffuse_bounces >= PT_RR_MIN_BOUNCE) {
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
            let w_spec = pt_luma(fres_est);
            let w_diff = pt_luma(diffuse_col);
            let w_tot = w_spec + w_diff;
            if (!(w_tot > 1e-6)) {
                break;
            }
            var p_spec = select(clamp(w_spec / w_tot, 0.05, 0.98), 0.0, w_spec <= 1e-4);
            if (gathered) {
                // Sobra só o lobo especular: metais e vidros/lacas usam piso maior sem penalizar a sala inteira.
                let min_p = select(0.12, 0.55, metal > 0.5 || coat > 0.35);
                let max_p = select(0.45, 1.0, metal > 0.5 || coat > 0.35);
                p_spec = select(clamp(w_spec * 4.0, min_p, max_p), 0.0, w_spec <= 1e-4);
            }
            if (foliage_trans > 0.0 && !gathered) {
                p_spec = min(p_spec, 0.22);
            }
            let u2 = pt_lds2(pixel_seed, global_s, diffuse_bounces);
            var next_dir = n;
            var bounce_side = geom_n;

            if (p_spec > 0.0 && pt_rand(&rng) < p_spec) {
                let r_eff = mix(rough, max(coat_rough * coat_rough, PT_ROUGHNESS_FLOOR), coat * 0.65);
                let alpha = r_eff * r_eff;
                if (r_eff >= 0.30) {
                    specular_path = false;
                }
                let h_vec = pt_ggx_sample_vndf(u2.x, u2.y, alpha, n, v);
                next_dir = reflect(-v, h_vec);
                let n_dot_l = dot(n, next_dir);
                if (!(n_dot_l > 0.0) || !(dot(geom_n, next_dir) > 0.0)) {
                    break;
                }
                let spec_nv = n_dot_v;
                let v_dot_h = max(dot(v, h_vec), 1e-4);
                let fres = pt_f_schlick(v_dot_h, max(f0, vec3<f32>(0.04 * coat)));
                let vis = pt_v_smith_ggx(n_dot_l, spec_nv, alpha);
                let a2 = alpha * alpha;
                let g2_over_g1 = 2.0 * n_dot_l * (spec_nv + sqrt(spec_nv * spec_nv * (1.0 - a2) + a2)) * vis;
                let weight = fres * clamp(g2_over_g1, 0.0, 1.0) / p_spec;
                throughput = throughput * min(weight, vec3<f32>(2.5));
                straight = false;
                sky_lod = max(sky_lod, r_eff * 5.0);
            } else if (gathered) {
                break;
            } else {
                specular_path = false;
                let p_diff = max(1.0 - p_spec, 1e-4);
                let gi_gain = clamp(pt.sky_horizon.w, 0.0, 2.0);
                let p_trans = foliage_trans * 0.5 * PT_FOLIAGE_TRANSMIT_GAIN;
                if (p_trans > 0.01 && pt_rand(&rng) < p_trans) {
                    bounce_side = -geom_n;
                    next_dir = pt_cosine_hemisphere(u2.x, u2.y, -n);
                    if (!(dot(bounce_side, next_dir) > 0.0)) {
                        next_dir = pt_cosine_hemisphere(u2.x, u2.y, bounce_side);
                    }
                    if (!(dot(bounce_side, next_dir) > 0.0)) {
                        break;
                    }
                    throughput = throughput * (diffuse_col * PT_FOLIAGE_CHLOROPHYLL_TINT * gi_gain / p_diff);
                } else {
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
                        throughput = throughput * (diffuse_col * gi_gain * pr.w / (p_diff * max(1.0 - p_trans, 0.05)));
                        portal_handled = true;
                    }
                }
                if (!portal_handled) {
                    next_dir = pt_cosine_hemisphere(u2.x, u2.y, n);
                    if (!(dot(geom_n, next_dir) > 0.0)) {
                        next_dir = pt_cosine_hemisphere(u2.x, u2.y, geom_n);
                    }
                    if (!(dot(geom_n, next_dir) > 0.0)) {
                        break;
                    }
                    throughput = throughput * (diffuse_col * gi_gain / (p_diff * max(1.0 - p_trans, 0.05)));
                }
                }
            }

            let bounce_bias = select(PT_RAY_BIAS_M, pt_primary_bias(p, pt.camera_pos.xyz), diffuse_bounces == 0u && glass_steps == 0u);
            let origin = p + bounce_side * bounce_bias;
            let tr = pt_traverse_scene(origin, next_dir, 1e-4, PT_MAX_DIST);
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
            if (sigma_cur.x + sigma_cur.y + sigma_cur.z > 0.0) {
                throughput = throughput * exp(-sigma_cur * hit_dist);
            }
            if (!hit_tri && !hit_ground) {
                if (specular_path) {
                    rad = rad + pt_clamp_firefly(throughput * pt_sky_specular(next_dir, sky_lod), pt_indirect_clamp);
                } else {
                    rad = rad + pt_clamp_firefly(throughput * pt_sky_miss(next_dir), pt_indirect_clamp);
                }
                break;
            }

            if (hit_tri) {
                let surf = tr.surf;
                if (has_glass && pt_is_glass(surf)) {
                    cur_glass_prim = tr.hit.prim;
                    cur_glass_surf = surf;
                    cur_glass_p = origin + next_dir * hit_dist;
                    cur_ray_dir = next_dir;
                    diffuse_bounces = diffuse_bounces + 1u;
                    continue;
                }
                let face_n = surf.normal_pad.xyz;
                let double_sided = abs(surf.emissive_flags.w) > 0.5;
                let from_back = dot(next_dir, face_n) > 0.0;
                if (from_back && !double_sided) {
                    break;
                }
                p = origin + next_dir * hit_dist;
                v = -next_dir;
                coat = 0.0;
                sheen = vec3<f32>(0.0);
                foliage_trans = pt_foliage_transmission(surf);
                geom_n = select(face_n, -face_n, from_back);
                n = geom_n;
                albedo = surf.albedo_metal.rgb;
                metal = surf.albedo_metal.a;
                rough = clamp(surf.normal_pad.w, PT_ROUGHNESS_FLOOR, 1.0);
                spec_v = PT_GBUFFER_SPECULAR_UNORM;
                let is_opaque_or_leaf_em = surf.emissive_flags.w >= -0.5 || foliage_trans > 0.0;
                if (is_opaque_or_leaf_em || specular_path) {
                    let em_hit_clamp = select(pt_emissive_clamp, max(pt.lighting.z, pt_emissive_clamp), !is_opaque_or_leaf_em && specular_path);
                    rad = rad + pt_clamp_firefly(throughput * surf.emissive_flags.rgb, em_hit_clamp);
                }
            } else {
                p = origin + next_dir * hit_dist;
                v = -next_dir;
                coat = 0.0;
                sheen = vec3<f32>(0.0);
                foliage_trans = 0.0;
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
        let sample_rad = pt_clamp_firefly(rad, max(pt.lighting.z * 8.0, 512.0));
        if (aux_set) {
            let is_lit_branch = pt_luma(sample_rad) >= 0.008;
            if (primary_glass_prim == MISS) {
                aux_alb_sum = aux_alb_sum + clamp(pt_sanitize_rgb(aux_alb), vec3<f32>(0.0), vec3<f32>(1.0));
                aux_nrm_sum = aux_nrm_sum + aux_nrm;
                aux_w_sum = aux_w_sum + 1.0;
            } else {
                // Em vidro com fundo opaco no G-buffer: ramo transmitido usa a guia texturizada/suave real do fundo;
                // ramo refletido usa a superfície refletida apenas quando iluminada (evita ruído/manchas em janelas noturnas).
                let use_bg = !first_branch_refl && depth > 0.0;
                let g_alb = select(aux_alb, bg_alb0, use_bg);
                let g_nrm = select(aux_nrm, bg_nrm0, use_bg);
                let s_w = select(select(0.0, 1.0, is_lit_branch), select(0.15, 1.0, is_lit_branch), use_bg);
                if (s_w > 0.0) {
                    aux_alb_sum = aux_alb_sum + clamp(pt_sanitize_rgb(g_alb), vec3<f32>(0.0), vec3<f32>(1.0)) * s_w;
                    aux_nrm_sum = aux_nrm_sum + g_nrm * s_w;
                    aux_w_sum = aux_w_sum + s_w;
                }
                aux_glass_w = aux_glass_w + 1.0;
            }
        }
        if ((s_i & 1u) == 0u && (s_i + 1u) < spp) {
            pair_rad = sample_rad;
            has_pair = true;
        } else if (has_pair) {
            let paired = 0.5 * (pair_rad + sample_rad);
            let lum_p = pt_luma(paired);
            for (var k = 0u; k < 2u; k = k + 1u) {
                total_n = total_n + 1u;
                let lum_old = pt_luma(mean_rgb);
                mean_rgb = mean_rgb + (paired - mean_rgb) / f32(total_n);
                let lum_after = pt_luma(mean_rgb);
                m2_luma = max(m2_luma + (lum_p - lum_old) * (lum_p - lum_after), 0.0);
            }
            has_pair = false;
        } else {
            total_n = total_n + 1u;
            let lum_new = pt_luma(sample_rad);
            let lum_old = pt_luma(mean_rgb);
            mean_rgb = mean_rgb + (sample_rad - mean_rgb) / f32(total_n);
            let lum_after = pt_luma(mean_rgb);
            m2_luma = max(m2_luma + (lum_new - lum_old) * (lum_new - lum_after), 0.0);
        }
    }

    let safe_mean = pt_sanitize_rgb(mean_rgb);
    let safe_m2 = select(0.0, m2_luma, m2_luma >= 0.0 && m2_luma < 1e20);
    accum[acc_base] = vec4<f32>(safe_mean, safe_m2);
    accum[acc_base + 1u] = vec4<f32>(pt_sanitize_rgb(aux_alb_sum), select(0.0, aux_w_sum, aux_w_sum >= 0.0 && aux_w_sum < 1e20));
    accum[acc_base + 2u] = vec4<f32>(aux_nrm_sum, select(0.0, aux_glass_w, aux_glass_w >= 0.0 && aux_glass_w < 1e20));
    textureStore(out_hdr, coord, vec4<f32>(min(safe_mean, vec3<f32>(PT_HDR_F16_MAX)), 1.0));
}
