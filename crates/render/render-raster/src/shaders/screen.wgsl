// Passeios de tela cheia na ordem canônica: sky-atmosphere → direct-lighting-materials →
// ambient-ibl-ssao. O `ambient` também compõe o fundo do céu onde a profundidade é far (0,0 no
// reverse-Z), e a soma direta+ambiente é aditiva na mesma alocação HDR (aliasing declarado).
//
// Reduções da F1 (ver DESVIOS.md): céu é gradiente analítico + disco solar, sem LUT.
//
// F2.5 (ambiente): `fs_ambient` usa a irradiância SH9 do céu lida no bent normal do GTAO (`ao.wgsl`,
// grupo 2 bindings 2-3), multiplicada pelo AO; o reflexo do céu leva oclusão especular de Lagarde.
// A luz direta do sol não passa pelo AO.
//
// W66 (interior de dia): todo termo de céu (SH9 difuso, IBL/reflexo analítico, preenchimento do
// direto e névoa de distância) é multiplicado por `frame.lighting.y`, a visibilidade do céu do frame
// (1 no exterior; 0,12 num cômodo fechado — `render_raster::interior`). O GTAO é só de tela e de
// raio curto, então não ocluía o céu de um cômodo; sem isso o interior saía lavado.
//
// F2.3 (PBR direto): `fs_direct` usa GGX + Smith + Schlick com a difusa `albedo·(1−metal)`; metal
// não tem difusa e reflete a própria cor. `fs_ambient` soma o reflexo do céu analítico (sem o disco
// solar) pelo envBRDF de Karis. Espelho CPU em `brdf.rs`; números em `params.rs`.
// `gbuffer_albedo` é um alvo `Rgba8UnormSrgb`: `textureLoad` devolve o albedo já decodificado para
// linear (M1/DV-11), então o produto de luz acontece em linear sem `pow(2.2)` extra.
//
// F2.4 (sombras do sol): `fs_direct` lê o `shadow.csm` (group 2). A cascata é escolhida pela
// distância de visão; na faixa final de cada fatia há blend determinístico com a cascata seguinte.
// O PCSS usa busca de bloqueadores, penumbra por `tan θ · Δz` e filtro espiral; a rotação vem do
// hash do pixel (sem dependência de frame). A sombra multiplica só o termo do sol.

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

@group(0) @binding(0) var<uniform> frame: Frame;
@group(1) @binding(0) var gbuffer_albedo: texture_2d<f32>;
@group(1) @binding(1) var gbuffer_normal_rough: texture_2d<f32>;
@group(1) @binding(2) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(3) var sky_color: texture_2d<f32>;
@group(1) @binding(4) var sky_irradiance: texture_2d<f32>;
// r metalness; g/b emissivo R/G (log1p); a = 7 bits do emissivo B + bit 0 de specular 0 (W20d).
@group(1) @binding(5) var gbuffer_material: texture_2d<f32>;
// F2.4: normal geométrica octaédrica; é ela que desloca o receptor (bias por normal).
@group(1) @binding(6) var gbuffer_geom_normal: texture_2d<f32>;
// W24: material estendido — r clearcoat, g √clearcoatRoughness, b subsurface, a 0 no projeto e 1 no
// chão sintético (W26b; o AO ignora o chão como oclusor do projeto coplanar).
@group(1) @binding(7) var gbuffer_ext: texture_2d<f32>;
// W69: normal de sombreamento curvada pelo chanfro de arestas (`edges.wgsl`), `xyz` normal de mundo e
// `w` = confiança do chanfro. `w = 0` (efeito desligado, céu ou plano) mantém a normal do GBuffer.
@group(1) @binding(8) var gbuffer_bent_normal: texture_2d<f32>;

struct ShadowCascadeData {
    view_proj: mat4x4<f32>,
    // x: split_far, y: texel_world, z: depth_range (m), w: blend_start.
    info: vec4<f32>,
};

struct ShadowData {
    // x: cascatas (0 = sombra desligada), y: resolução, z: taps do bloqueador, w: taps do filtro.
    counts: vec4<u32>,
    // x: tan θ do sol, y: profundidade da busca (m), z: teto da penumbra (texels), w: contato.
    params_a: vec4<f32>,
    // x: raio mínimo da busca (texels), y: offset da normal (texels), z: bias constante (texels),
    // w: bias de inclinação (texels).
    params_b: vec4<f32>,
    cascades: array<ShadowCascadeData, 4>,
};

@group(2) @binding(0) var<uniform> shadow: ShadowData;
@group(2) @binding(1) var shadow_map: texture_depth_2d_array;
// F4.3: `shadow.rt` (visibilidade por raio em R32Float; branca com o RT desligado). Binding 4: o 2 e o 3
// são do AO no `fs_ambient`, que não usa esta textura.
@group(2) @binding(4) var shadow_rt: texture_2d<f32>;
// W25a: mapa 2D da sombra de nuvem (256², ±2 km em torno da câmera) amostrado pela posição de
// mundo do pixel — nunca um escalar único; branca/1,0 com as nuvens desligadas.
@group(2) @binding(5) var cloud_shadow: texture_2d<f32>;

// spec: SPEC-ATMOSFERA-V2 §2.6 — extensão do mapa 2D da sombra (±2 km), espelho de
// `render_raster::params::CLOUD_SHADOW_EXTENT_M`.
const CLOUD_SHADOW_EXTENT_M: f32 = 4000.0;
// F2.5 (ambiente): luz hemisférica SH9 do céu, já multiplicada pela base de Y_k (rgb; w = 0), e o
// AO de resolução cheia com bent normal (rgb = bent normal de mundo, a = AO). Bindings 2 e 3 do
// grupo 2: o `fs_ambient` não usa o `shadow` (bindings 0 e 1), e o layout de cada pipeline só tem os seus.
@group(2) @binding(2) var<uniform> ambient_sh: array<vec4<f32>, 9>;
@group(2) @binding(3) var ao_texture: texture_2d<f32>;
// W21: IBL do céu no ambiente — mapa pré-filtrado (7 mips, mip = round(√r·5)), LUT de BRDF
// (x = N·V², y = rugosidade; R = escala A, G = bias B) e o amostrador filtrável.
@group(2) @binding(6) var ibl_prefiltered: texture_2d<f32>;
@group(2) @binding(7) var ibl_brdf_lut: texture_2d<f32>;
@group(2) @binding(8) var ibl_sampler: sampler;
// W16a: luzes artificiais do passe direto (grupo 3; um grupo só porque há 4 grupos no limite
// padrão). Contagem zero = cena sem luzes: o laço abaixo executa zero vezes. Os structs e as
// funções vêm de `lights.wgsl` e `area_lights.wgsl`, concatenados antes deste módulo.
@group(3) @binding(0) var<uniform> lights_count: LightsCount;
@group(3) @binding(1) var<storage, read> lights: array<GpuLight>;
@group(3) @binding(2) var<uniform> area_lights_count: AreaLightsCount;
@group(3) @binding(3) var<storage, read> area_lights: array<GpuAreaLight>;
// W19a: máscara de sombra por luz (uma camada por luz com `castShadow`, índice em `info.y`).
// `lights_count.count.z` diz quantas camadas foram desenhadas neste quadro; 0 = nenhuma (sem BVH,
// sem sombras ou cena sem luz com sombra) e a máscara não é lida — a saída é a de hoje.
@group(3) @binding(4) var light_shadow_mask: texture_2d_array<f32>;
@group(3) @binding(6) var ies_profiles: texture_2d_array<f32>;

// `info.y` de uma luz sem máscara de sombra (espelho de `lights.rs::SHADOW_MASK_NONE`).
const SHADOW_MASK_NONE: u32 = 0xffffffffu;

// spec: SPEC-GI-RT-SOMBRAS §1.2 — teto do `tan θ` no viés por inclinação (`params.rs::SHADOW_SLOPE_TAN_MAX`).
const SHADOW_SLOPE_TAN_MAX: f32 = 64.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — teto do deslocamento da origem por normal em metros
// (`params.rs::SHADOW_NORMAL_OFFSET_MAX_M`); preserva o contato da sombra com o chão.
const SHADOW_NORMAL_OFFSET_MAX_M: f32 = 0.01;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — `n·l` da terminação suave do sol (`params.rs::SHADOW_GRAZING_FADE_COS`).
const SHADOW_GRAZING_FADE_COS: f32 = 0.1;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — largura do gate geométrico (`params.rs::SHADOW_GEOM_FACING_FADE`):
// a normal facetada do GBuffer aponta para a câmera; `gn·sol < 0` ⇒ a face vista é o lado de trás.
const SHADOW_GEOM_FACING_FADE: f32 = 0.02;
// spec: ficha G-sombras §Objetivo — espelho de `params.rs::SHADOW_PENUMBRA_MIN_TEXELS`.
const SHADOW_PENUMBRA_MIN_TEXELS: f32 = 0.25;
// spec: ficha G-sombras §Objetivo — espelho de `params.rs::SHADOW_CONTACT_FAST_TEXELS`.
const SHADOW_CONTACT_FAST_TEXELS: f32 = 0.35;
// spec: ficha G-sombras §Objetivo — espelho de `params.rs::SHADOW_BLOCKER_DIST_WEIGHT`.
const SHADOW_BLOCKER_DIST_WEIGHT: f32 = 3.0;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_screen(@builtin(vertex_index) index: u32) -> VsOut {
    // Triângulo que cobre a tela: (-1,-1), (3,-1), (-1,3).
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

fn screen_coord(pixel: vec2<f32>) -> vec2<i32> {
    return vec2<i32>(clamp(pixel, vec2<f32>(0.0), frame.screen.xy - vec2<f32>(1.0)));
}

fn sky_direction(pixel: vec2<f32>) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let far_clip = vec4<f32>(ndc, 0.0, 1.0);
    let world = frame.inv_view_proj * far_clip;
    return normalize(world.xyz / world.w - frame.camera_pos.xyz);
}

// Gradiente do céu sem o sol (usado pelo reflexo ambiente do F2.3).
fn sky_radiance_sem_sol(dir: vec3<f32>) -> vec3<f32> {
    let t = clamp(dir.z * 0.5 + 0.5, 0.0, 1.0);
    return mix(frame.sky_horizon.rgb, frame.sky_zenith.rgb, pow(t, 0.65));
}

fn sky_radiance(dir: vec3<f32>) -> vec3<f32> {
    var color = sky_radiance_sem_sol(dir);
    let sun_cos = max(dot(dir, normalize(frame.sun_dir.xyz)), 0.0);
    // Disco + halo: números do modelo reduzido da F1, não uma LUT de atmosfera.
    let disk = smoothstep(0.9995, 0.99985, sun_cos);
    let halo = pow(sun_cos, 350.0) * 0.6;
    color += frame.sun_color.rgb * (disk * 18.0 + halo);
    return color;
}

@fragment
fn fs_sky(in: VsOut) -> @location(0) vec4<f32> {
    let dir = sky_direction(in.position.xy);
    return vec4<f32>(sky_radiance(dir), 1.0);
}

// --- PBR direto (F2.3): espelho de `brdf.rs`; os números são os de `params.rs` ----------------
const PI: f32 = 3.14159265358979;
// spec: SPEC-MATERIAIS-PBR §2.1 — piso de roughness perceptual antes de α = r² (`ROUGHNESS_FLOOR`).
const ROUGHNESS_FLOOR: f32 = 2e-4;
// spec: SPEC-MATERIAIS-PBR §2.1 — F0 dielétrico = 0,08·specular (`DIELECTRIC_F0_SCALE`).
const DIELECTRIC_F0_SCALE: f32 = 0.08;
// spec: SPEC-MATERIAIS-PBR §2.3 — aproximação de Karis (`ENV_BRDF_KARIS_C0`, `_C1`, `_EXP`, `_AB`).
const KARIS_C0: vec4<f32> = vec4<f32>(-1.0, -0.0275, -0.572, 0.022);
const KARIS_C1: vec4<f32> = vec4<f32>(1.0, 0.0425, 1.04, -0.04);
const KARIS_EXP: f32 = 9.28;
const KARIS_AB: vec2<f32> = vec2<f32>(-1.04, 1.04);
// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do `Rgba16Float` (`HDR_F16_MAX`).
const HDR_F16_MAX: f32 = 65504.0;
// spec: PLANO-F2 §2.1 (W20d) — o specular 0,5 do GBuffer v2 era lido como 128/255; o canal G passou a
// carregar o emissivo R, então o shader reconstrói o mesmo valor (`params.rs::GBUFFER_SPECULAR_UNORM`).
const GBUFFER_SPECULAR_UNORM: f32 = 0.5019608;
// spec: CONTRATO-CENA §3.4 (W20d) — ln(1 + 1000): teto da intensidade emissiva, espelho de
// `params.rs::EMISSIVE_GBUFFER_LOG_MAX`. O zero decodifica exato (exp(0) − 1 = 0).
const EMISSIVE_LOG_MAX: f32 = 6.908755;
// Escala das luzes artificiais para as unidades do raster (o sol do raster vale E/π = 2,4 para ~100 000 lx). Mantenha igual a `LIGHT_TO_RASTER_SCALE` em params.rs.
const LIGHT_TO_RASTER_SCALE: f32 = 7.5e-5;
// spec: SPEC-MATERIAIS-PBR §5.4 — F0 fixo do lóbulo de clearcoat (`BRDFlib.glsl:225`).
const CLEARCOAT_F0: f32 = 0.04;
// spec: SPEC-MATERIAIS-PBR §5.5 — piso de N·V no expoente da transmissão (evita divisão por zero).
const SUBSURFACE_NDOTV_EPS: f32 = 0.0001;
// spec: SPEC-MATERIAIS-PBR §5.5 — espessura normalizada default da translucidez (0,5 m / 0,5 m;
// espelho de `material_ext.rs::SUBSURFACE_THICKNESS_DEFAULT`).
const SUBSURFACE_THICKNESS_DEFAULT: f32 = 0.5;
// spec: SPEC-MATERIAIS-PBR §2.3 — mip = √r·(N−1), N = 7 mips (mip 5 = GGX máximo; 6 = irradiância).
const IBL_GGX_MIP_MAX: f32 = 5.0;

fn alpha_from_roughness(roughness: f32) -> f32 {
    let r = max(roughness, ROUGHNESS_FLOOR);
    return r * r;
}

// Emissivo do GBuffer (log1p em 8 bits) → radiância em cd/m² (W20d). Espelho de `material::decode_emissive`.
fn emissive_decode(value: f32) -> f32 {
    return exp(value * EMISSIVE_LOG_MAX) - 1.0;
}

// D_GGX com 1/π (normalização de GGX); `alpha` = r².
fn d_ggx(n_dot_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let d = n_dot_h * n_dot_h * (a2 - 1.0) + 1.0;
    return a2 / (PI * d * d);
}

// V de Smith correlado, já com o 1/4 do denominador.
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

// F0 = mix(0,08·specular, albedo, metalness): specular 0,5 ⇒ 0,04; metal 1 ⇒ albedo.
fn f0_de(albedo: vec3<f32>, metalness: f32, specular: f32) -> vec3<f32> {
    return mix(vec3<f32>(DIELECTRIC_F0_SCALE * specular), albedo, metalness);
}

// Fator de BRDF ambiental (Karis): F0·AB.x + AB.y, por canal.
fn env_brdf_karis(f0: vec3<f32>, roughness: f32, ndotv: f32) -> vec3<f32> {
    let r4 = roughness * KARIS_C0 + KARIS_C1;
    let a004 = min(r4.x * r4.x, exp2(-KARIS_EXP * ndotv)) * r4.x + r4.y;
    let ab = KARIS_AB * a004 + r4.zw;
    return f0 * ab.x + vec3<f32>(ab.y);
}

fn linear_depth(depth: f32) -> f32 {
    // z_view = a / (d − b); distância positiva é −z_view (SPEC-CAMERA §4.3).
    let denominator = depth - frame.depth_ab.y;
    if (abs(denominator) < 1e-8) {
        return 1e30;
    }
    return -frame.depth_ab.x / denominator;
}

// Octaédrica: espelho de `gbuffer.wgsl` (`oct_decode`).
fn sign_not_zero(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn oct_decode(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * sign_not_zero(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

// W21: direção → uv do mapa octaédrico (mesma convenção de `render_raster::octahedral`).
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

// Posição de mundo do pixel a partir da profundidade reverse-Z (inverso da view-projection).
fn world_from_depth(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    // O GBuffer foi rasterizado com a projeção deslocada pelo jitter do TAA (`view_proj`), mas
    // `inv_view_proj` é o inverso da projeção sem jitter: tirar o jitter do NDC devolve o ponto que a
    // profundidade realmente mediu. Sem isto o ponto sai do plano (no chão, a metros) e a sombra
    // própria (RT/CSM) e o AO piscam por quadro.
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

// spec: SPEC-GI-RT-SOMBRAS §7.4 — com 1 raio por pixel a máscara RT é binária (grão por pixel que o TAA
// só limpa com a câmera parada). Filtro bilateral 5×5 (gaussiano, rejeição por distância ao plano da
// superfície e por normal) devolve penumbra suave sem borrar através de bordas de geometria. Fora da
// penumbra (centro e quatro cantos iguais) devolve o valor do centro sem custo. Máscara 1×1 (RT
// desligado) devolve 1 sem filtrar.
fn rt_visibility(coord: vec2<i32>, depth: f32, normal: vec3<f32>, rt_size: vec2<i32>) -> f32 {
    let center = textureLoad(shadow_rt, clamp(coord, vec2<i32>(0), rt_size), 0).r;
    if (rt_size.x == 0 && rt_size.y == 0) {
        return center;
    }
    let c00 = textureLoad(shadow_rt, clamp(coord + vec2<i32>(-2, -2), vec2<i32>(0), rt_size), 0).r;
    let c10 = textureLoad(shadow_rt, clamp(coord + vec2<i32>(2, -2), vec2<i32>(0), rt_size), 0).r;
    let c01 = textureLoad(shadow_rt, clamp(coord + vec2<i32>(-2, 2), vec2<i32>(0), rt_size), 0).r;
    let c11 = textureLoad(shadow_rt, clamp(coord + vec2<i32>(2, 2), vec2<i32>(0), rt_size), 0).r;
    if (c00 == center && c10 == center && c01 == center && c11 == center) {
        return center;
    }
    let pixel = vec2<f32>(coord) + vec2<f32>(0.5);
    let p_center = world_from_depth(pixel, depth);
    let z_view = linear_depth(depth);
    let plane_tolerance = 0.01 + 0.004 * z_view;
    let max_coord = vec2<i32>(frame.screen.xy) - vec2<i32>(1);
    var sum = 0.0;
    var weight_sum = 0.0;
    for (var dy = -2; dy <= 2; dy = dy + 1) {
        for (var dx = -2; dx <= 2; dx = dx + 1) {
            let tap = coord + vec2<i32>(dx, dy);
            let tap_in = clamp(tap, vec2<i32>(0), max_coord);
            let tap_depth = textureLoad(gbuffer_depth, tap_in, 0);
            if (tap_depth <= 0.0) {
                continue;
            }
            let tap_normal = normalize(textureLoad(gbuffer_normal_rough, tap_in, 0).xyz);
            let p_tap = world_from_depth(vec2<f32>(tap_in) + vec2<f32>(0.5), tap_depth);
            let plane_distance = abs(dot(normal, p_tap - p_center));
            let w_plane = exp(-plane_distance / plane_tolerance);
            let w_normal = pow(max(dot(normal, tap_normal), 0.0), 16.0);
            let w_space = exp(-f32(dx * dx + dy * dy) * (1.0 / 4.5));
            let w = w_plane * w_normal * w_space;
            sum = sum + w * textureLoad(shadow_rt, clamp(tap_in, vec2<i32>(0), rt_size), 0).r;
            weight_sum = weight_sum + w;
        }
    }
    if (weight_sum <= 1e-4) {
        return center;
    }
    return sum / weight_sum;
}

// Interleaved Gradient Noise determinístico do pixel: evita aglomerados de baixa frequência no PCSS.
fn pixel_hash(p: vec2<u32>) -> f32 {
    let fp = vec2<f32>(p);
    return fract(52.9829189 * fract(dot(fp, vec2<f32>(0.06711056, 0.00583715))));
}

// Rotação angular por pixel e quadro temporal (`frame.sun_dir.w` == 0.0 ⇒ determinístico; > 0 ⇒ avança com TAA).
fn shadow_pixel_rotation(p: vec2<u32>) -> f32 {
    let base = pixel_hash(p);
    let temporal = fract(frame.sun_dir.w * 0.61803398875);
    return fract(base + temporal) * 6.2831853;
}

// Filtro bilateral edge-preserving da máscara de sombra das luzes artificiais (`lights_count.count.w` = raio 0/1/2).
fn light_shadow_visibility(coord: vec2<i32>, layer: i32, depth: f32, normal: vec3<f32>, p_center: vec3<f32>) -> f32 {
    let center = textureLoad(light_shadow_mask, coord, layer, 0).r;
    let radius_u = lights_count.count.w;
    if (radius_u == 0u) {
        return center;
    }
    let r = i32(min(radius_u, 2u));
    let max_coord = vec2<i32>(frame.screen.xy) - vec2<i32>(1);
    let c00 = textureLoad(light_shadow_mask, clamp(coord + vec2<i32>(-r, -r), vec2<i32>(0), max_coord), layer, 0).r;
    let c10 = textureLoad(light_shadow_mask, clamp(coord + vec2<i32>(r, -r), vec2<i32>(0), max_coord), layer, 0).r;
    let c01 = textureLoad(light_shadow_mask, clamp(coord + vec2<i32>(-r, r), vec2<i32>(0), max_coord), layer, 0).r;
    let c11 = textureLoad(light_shadow_mask, clamp(coord + vec2<i32>(r, r), vec2<i32>(0), max_coord), layer, 0).r;
    if (c00 == center && c10 == center && c01 == center && c11 == center) {
        return center;
    }
    let z_view = linear_depth(depth);
    let plane_tolerance = 0.01 + 0.004 * z_view;
    let inv_sigma2 = select(1.0 / 1.8, 1.0 / 4.5, r > 1);
    var sum = 0.0;
    var weight_sum = 0.0;
    for (var dy = -r; dy <= r; dy = dy + 1) {
        for (var dx = -r; dx <= r; dx = dx + 1) {
            let tap = clamp(coord + vec2<i32>(dx, dy), vec2<i32>(0), max_coord);
            let tap_depth = textureLoad(gbuffer_depth, tap, 0);
            if (tap_depth <= 0.0) {
                continue;
            }
            let tap_normal = normalize(textureLoad(gbuffer_normal_rough, tap, 0).xyz);
            let p_tap = world_from_depth(vec2<f32>(tap) + vec2<f32>(0.5), tap_depth);
            let plane_distance = abs(dot(normal, p_tap - p_center));
            let w_plane = exp(-plane_distance / plane_tolerance);
            let w_normal = pow(max(dot(normal, tap_normal), 0.0), 16.0);
            let w_space = exp(-f32(dx * dx + dy * dy) * inv_sigma2);
            let w = w_plane * w_normal * w_space;
            sum = sum + w * textureLoad(light_shadow_mask, tap, layer, 0).r;
            weight_sum = weight_sum + w;
        }
    }
    if (weight_sum <= 1e-4) {
        return center;
    }
    return sum / weight_sum;
}

// Ponto i de um disco espiral de `count` amostras (raio em [0, 1], ângulo áureo), rotacionado.
fn spiral_offset(i: u32, count: u32, rot: f32) -> vec2<f32> {
    let fi = f32(i);
    let radius = sqrt((fi + 0.5) / f32(count));
    let angle = fi * 2.3999632 + rot;
    return vec2<f32>(cos(angle), sin(angle)) * radius;
}

// 1 se o receptor é iluminado frente ao texel (`d_r + dir_gap >= d_mapa`), 0 se ocluído.
// Avalia a altura do plano do receptor no centro exato do texel amostrado (`q + 0.5 - uv_ref`),
// descontando `caster_slope` (já subtraído por `shadow.wgsl`) para eliminar o viés duplicado.
fn lit_texel_plane(
    c: u32,
    texel_coord: vec2<i32>,
    uv_ref: vec2<f32>,
    d_r: f32,
    slope_xy: vec2<f32>,
    texel: f32,
    tan_t: f32,
    depth_range: f32,
) -> f32 {
    let res = i32(shadow.counts.y);
    let q = clamp(texel_coord, vec2<i32>(0), vec2<i32>(res - 1));
    let delta = vec2<f32>(q) + vec2<f32>(0.5) - uv_ref;
    let iso_gap = shadow_plane_gap(length(delta), texel, tan_t, depth_range);
    let caster_slope = min(max(abs(slope_xy.x), abs(slope_xy.y)), tan_t);
    let dir_gap = clamp((dot(delta, slope_xy) - caster_slope) * texel / depth_range, 0.0, iso_gap);
    let d_map = textureLoad(shadow_map, q, i32(c), 0);
    return select(0.0, 1.0, d_r + dir_gap >= d_map);
}

// PCF bilinear com compensação direcional do plano por texel.
fn lit_bilinear_plane(
    c: u32,
    texel_pos: vec2<f32>,
    uv_ref: vec2<f32>,
    d_r: f32,
    slope_xy: vec2<f32>,
    texel: f32,
    tan_t: f32,
    depth_range: f32,
) -> f32 {
    let base_f = texel_pos - vec2<f32>(0.5);
    let base = floor(base_f);
    let f = base_f - base;
    let b = vec2<i32>(base);
    let s00 = lit_texel_plane(c, b, uv_ref, d_r, slope_xy, texel, tan_t, depth_range);
    let s10 = lit_texel_plane(c, b + vec2<i32>(1, 0), uv_ref, d_r, slope_xy, texel, tan_t, depth_range);
    let s01 = lit_texel_plane(c, b + vec2<i32>(0, 1), uv_ref, d_r, slope_xy, texel, tan_t, depth_range);
    let s11 = lit_texel_plane(c, b + vec2<i32>(1, 1), uv_ref, d_r, slope_xy, texel, tan_t, depth_range);
    return mix(mix(s00, s10, f.x), mix(s01, s11, f.x), f.y);
}

// `tan θ` da normal geométrica ao sol, limitado (face quase paralela não gera bias infinito).
fn shadow_slope_tan(n_dot_l: f32) -> f32 {
    let c = clamp(n_dot_l, 0.0, 1.0);
    return min(sqrt(max(1.0 - c * c, 0.0)) / max(c, 1e-3), SHADOW_SLOPE_TAN_MAX);
}

// Variação da profundidade reverse-Z do PRÓPRIO plano do receptor num tap a `distance_texels` do centro
// da imagem da luz. Numa face rasante o footprint estica por `1/cos θ`, então o plano varia
// `texel·tan θ` por texel; sem este gap cada tap do PCSS/PCF lê o mesmo plano com metros de diferença e
// o conta como bloqueador — a causa do pontilhado de auto-sombreamento (ficha W25b).
fn shadow_plane_gap(distance_texels: f32, texel: f32, tan_t: f32, depth_range: f32) -> f32 {
    return distance_texels * texel * tan_t / depth_range;
}

// Terminação suave do termo do sol em `n·l` pequeno: `smoothstep(0, SHADOW_GRAZING_FADE_COS, n·l)`.
fn sun_termination(n_dot_l: f32) -> f32 {
    let t = clamp(n_dot_l / SHADOW_GRAZING_FADE_COS, 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

// Visibilidade do sol numa cascata: bias do receptor (normal geométrica + constante + inclinação),
// gap de plano por tap e PCSS. Fora do mapa devolve 1 (iluminado).
fn cascade_visibility(c: u32, world: vec3<f32>, n: vec3<f32>, sun: vec3<f32>, rot: f32) -> f32 {
    let data = shadow.cascades[c];
    let texel = data.info.y;
    let depth_range = data.info.z;
    let res = f32(shadow.counts.y);
    let cos_t = clamp(dot(n, sun), 0.0, 1.0);
    // Declive limitado (SPEC-GI-RT-SOMBRAS §1.2): acima de ~0,015 de `n·l` o tan fica abaixo do teto.
    let tan_t = shadow_slope_tan(cos_t);
    // G-profissional (item e): inclinação direcional do plano receptor nos eixos da cascata; evita
    // usar o pior caso isotrópico para o lado do bloqueador em cascatas de prévia (1024²), onde a
    // soma de offsets fazia vazar sol direto na junção fina parede/teto.
    let light_r = normalize(vec3<f32>(data.view_proj[0].x, data.view_proj[1].x, data.view_proj[2].x));
    let light_u = normalize(vec3<f32>(data.view_proj[0].y, data.view_proj[1].y, data.view_proj[2].y));
    let slope_xy = vec2<f32>(-dot(light_r, n), dot(light_u, n)) / max(cos_t, 1e-3);
    // Origem deslocada proporcionalmente à inclinação, limitada em metros para não soltar o contato.
    let normal_offset_m = min(texel * shadow.params_b.y * tan_t, SHADOW_NORMAL_OFFSET_MAX_M);
    let p = world + n * normal_offset_m;
    let clip = data.view_proj * vec4<f32>(p, 1.0);
    let uv_texel = vec2<f32>(clip.x * 0.5 + 0.5, 0.5 - clip.y * 0.5) * res;
    if (any(uv_texel < vec2<f32>(0.0)) || any(uv_texel >= vec2<f32>(res))) {
        return 1.0;
    }
    // Bias em metros convertido para profundidade reverse-Z (d = 1 no sol, 0 no fundo).
    let bias_m = texel * (shadow.params_b.z + shadow.params_b.w * tan_t);
    let d_r = clip.z + bias_m / depth_range;

    // Busca de bloqueadores: raio = tan θ · profundidade de busca, em texels, limitado. Ponderação
    // radial 1/(1 + k·u²) faz bloqueadores próximos ao receptor prevalecerem (contact hardening).
    let tan_light = shadow.params_a.x;
    let search_texels = clamp(tan_light * shadow.params_a.y / texel, shadow.params_b.x, shadow.params_a.z);
    let blockers = shadow.counts.z;
    let blocker_steps = select(blockers, min(blockers + 4u, 16u), blockers > 0u && search_texels > 6.0);
    var blocker_sum = 0.0;
    var blocker_weight = 0.0;
    var blocker_hits = 0u;
    let caster_slope = min(max(abs(slope_xy.x), abs(slope_xy.y)), tan_t);
    // Testa sempre o texel central compensado para o centro do texel (`delta_center = q + 0.5 - uv_texel`).
    let q_center = clamp(vec2<i32>(floor(uv_texel)), vec2<i32>(0), vec2<i32>(i32(res) - 1));
    let delta_center = vec2<f32>(q_center) + vec2<f32>(0.5) - uv_texel;
    let iso_center = shadow_plane_gap(length(delta_center), texel, tan_t, depth_range);
    let dir_center = clamp((dot(delta_center, slope_xy) - caster_slope) * texel / depth_range, 0.0, iso_center);
    let d_plane_center = d_r + dir_center;
    let d_center = textureLoad(shadow_map, q_center, i32(c), 0);
    if (d_center > d_plane_center) {
        blocker_sum = blocker_sum + (d_center - d_plane_center) * depth_range;
        blocker_weight = blocker_weight + 1.0;
        blocker_hits = blocker_hits + 1u;
    }
    for (var i = 0u; i < blocker_steps; i = i + 1u) {
        let u_norm = sqrt((f32(i) + 0.5) / f32(blocker_steps));
        let offset = spiral_offset(i, blocker_steps, rot) * search_texels;
        let p_t = uv_texel + offset;
        let q = clamp(vec2<i32>(floor(p_t)), vec2<i32>(0), vec2<i32>(i32(res) - 1));
        let d_s = textureLoad(shadow_map, q, i32(c), 0);
        let delta = vec2<f32>(q) + vec2<f32>(0.5) - uv_texel;
        let iso_gap = shadow_plane_gap(length(delta), texel, tan_t, depth_range);
        let dir_gap = clamp((dot(delta, slope_xy) - caster_slope) * texel / depth_range, 0.0, iso_gap);
        let d_plane = d_r + dir_gap;
        if (d_s > d_plane) {
            let w = 1.0 / (1.0 + SHADOW_BLOCKER_DIST_WEIGHT * u_norm * u_norm);
            blocker_sum = blocker_sum + w * (d_s - d_plane) * depth_range;
            blocker_weight = blocker_weight + w;
            blocker_hits = blocker_hits + 1u;
        }
    }
    if (blocker_hits == 0u) {
        return 1.0;
    }

    // Penumbra = contato · Δz · tan θ (em m), em texels da cascata; permite contato fino abaixo de 1 texel.
    let mean_gap_m = blocker_sum / max(blocker_weight, 1e-6);
    let penumbra_m = shadow.params_a.w * mean_gap_m * tan_light;
    let penumbra_texels = clamp(penumbra_m / texel, SHADOW_PENUMBRA_MIN_TEXELS, shadow.params_a.z);
    let filters = shadow.counts.w;
    if (filters == 0u) {
        return 1.0;
    }
    if (blocker_hits == blocker_steps + 1u && penumbra_texels <= search_texels * 0.75) {
        return 0.0;
    }
    if (penumbra_texels <= SHADOW_CONTACT_FAST_TEXELS) {
        return lit_bilinear_plane(c, uv_texel, uv_texel, d_r, slope_xy, texel, tan_t, depth_range);
    }
    let mid_steps = min(filters + 4u, 32u);
    let wide_steps = min(filters + 8u, 32u);
    let long_penumbra = select(mid_steps, wide_steps, penumbra_texels > 6.0);
    let filter_steps = select(filters, long_penumbra, penumbra_texels > 1.5);
    let rot_filter = rot + 1.0471975;
    var lit = 0.0;
    for (var i = 0u; i < filter_steps; i = i + 1u) {
        let offset = spiral_offset(i, filter_steps, rot_filter) * penumbra_texels;
        lit = lit + lit_bilinear_plane(c, uv_texel + offset, uv_texel, d_r, slope_xy, texel, tan_t, depth_range);
    }
    return lit / f32(filter_steps);
}

// Visibilidade do sol com blend determinístico: cascata pela distância; na faixa final da fatia
// (`blend_start` até `split_far`) mistura linearmente com a cascata seguinte.
fn sun_visibility(world: vec3<f32>, n: vec3<f32>, sun: vec3<f32>, pixel: vec2<u32>, dist: f32) -> f32 {
    let count = shadow.counts.x;
    let rot = shadow_pixel_rotation(pixel);
    var c = count - 1u;
    for (var i = 0u; i < count; i = i + 1u) {
        if (dist < shadow.cascades[i].info.x) {
            c = i;
            break;
        }
    }
    let v0 = cascade_visibility(c, world, n, sun, rot);
    if (c + 1u >= count) {
        return v0;
    }
    let start = shadow.cascades[c].info.w;
    if (dist <= start) {
        return v0;
    }
    let t = clamp((dist - start) / max(shadow.cascades[c].info.x - start, 1e-6), 0.0, 1.0);
    return mix(v0, cascade_visibility(c + 1u, world, n, sun, rot), t);
}

// --- W21/W24: material estendido (espelho de `material_ext.wgsl`/`material_ext_cpu.rs`) ----------
// O `gbuffer.ext` carrega `r` = clearcoat, `g` = √clearcoatRoughness e `b` = subsurface (8 bits cada;
// alvo próprio da W24, porque `gbuffer.material` já guarda o emissivo da W20d). Com os dois pesos em
// 0 o caminho é o de hoje (o `if` de `fs_direct`/`fs_ambient` mantém a expressão antiga).
fn ext_clearcoat(ext: vec4<f32>) -> f32 {
    return clamp(ext.r, 0.0, 1.0);
}

fn ext_clearcoat_roughness(ext: vec4<f32>) -> f32 {
    let root = clamp(ext.g, 0.0, 1.0);
    return root * root;
}

fn ext_subsurface(ext: vec4<f32>) -> f32 {
    return clamp(ext.b, 0.0, 1.0);
}

fn ext_is_foliage(ext: vec4<f32>) -> bool {
    if (ext.a >= 0.5) {
        return false;
    }
    let code = round(ext.a * 255.0);
    return code >= 99.5 && code <= 127.5;
}

// 0.2.9: sheen de tecido no `gbuffer.ext.a` = código 1..96 (`código/255`; 0 = sem sheen; o chão sintético grava 1).
// código = 1 + 16·peso + 4·rugosidade + ganho. Espelho CPU: `material_optics::decode_sheen_code`.
const SHEEN_CODE_MAX: f32 = 96.0;
const SHEEN_ROUGH_BASE: f32 = 0.30;
const SHEEN_ROUGH_STEP: f32 = 0.15;
const SHEEN_GAIN_BASE: f32 = 1.0;
const SHEEN_GAIN_STEP: f32 = 0.7;
const SHEEN_SIN2_FLOOR: f32 = 0.0078125;

/// (peso, rugosidade, ganho da cor sobre o albedo); peso 0 = sem sheen.
fn ext_sheen(ext: vec4<f32>) -> vec3<f32> {
    if (ext.a < 0.5) {
        let code = round(ext.a * 255.0);
        if (code >= 1.0 && code <= SHEEN_CODE_MAX) {
            let i = code - 1.0;
            let wi = floor(i / 16.0);
            let ri = floor(i / 4.0) - 4.0 * wi;
            let gi = i - 4.0 * floor(i / 4.0);
            return vec3<f32>((wi + 1.0) / 6.0, SHEEN_ROUGH_BASE + SHEEN_ROUGH_STEP * ri, SHEEN_GAIN_BASE + SHEEN_GAIN_STEP * gi);
        }
    }
    return vec3<f32>(0.0);
}

/// BRDF de sheen (Charlie + Neubelt) sem o `N·L`: `peso · D_Charlie · V_Neubelt` (cor aplicada fora).
fn sheen_brdf(weight: f32, roughness: f32, n_dot_l: f32, n_dot_v: f32, n_dot_h: f32) -> f32 {
    let a = max(roughness * roughness, 0.0001);
    let inv = 1.0 / a;
    let sin2h = max(1.0 - n_dot_h * n_dot_h, SHEEN_SIN2_FLOOR);
    let d = (2.0 + inv) * pow(sin2h, inv * 0.5) / (2.0 * PI);
    let denom = 4.0 * (n_dot_l + n_dot_v - n_dot_l * n_dot_v);
    let v = select(0.0, clamp(1.0 / denom, 0.0, 1.0), denom > 0.0);
    return weight * d * v;
}

/// `D_GGX` na forma estável (`N·H²·α² + (1 − N·H²)`), necessária com a rugosidade do coat (0,005)
/// porque a forma clássica arredonda `α² − 1` para `−1` e divide por zero no polo.
fn d_ggx_stable(n_dot_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let n_dot_h2 = n_dot_h * n_dot_h;
    let d = n_dot_h2 * a2 + (1.0 - n_dot_h2);
    return a2 / (PI * d * d);
}

/// `F_Schlick(V·H, 0,04)` do clearcoat (escalar, espelho de `material_ext_cpu::clearcoat_fresnel`).
fn clearcoat_fresnel(v_dot_h: f32) -> f32 {
    let x = 1.0 - clamp(v_dot_h, 0.0, 1.0);
    return CLEARCOAT_F0 + (1.0 - CLEARCOAT_F0) * x * x * x * x * x;
}

/// Lóbulo de clearcoat + translucidez/subsurface de uma luz (mesma ordem de `material_ext.wgsl`).
fn shade_ext(
    diffuse: vec3<f32>,
    specular: vec3<f32>,
    light: vec3<f32>,
    n_dot_l: f32,
    n_dot_v: f32,
    n_dot_h: f32,
    v_dot_h: f32,
    clearcoat: f32,
    clearcoat_roughness: f32,
    subsurface: f32,
) -> vec3<f32> {
    let n_dot_l_pos = max(n_dot_l, 0.0);
    let n_dot_v_pos = max(n_dot_v, 0.0);
    let base = diffuse * n_dot_l_pos + specular;
    if (clearcoat == 0.0 && subsurface == 0.0) {
        return base;
    }

    var diffuse_weight = n_dot_l_pos;
    var spec = specular;
    if (subsurface > 0.0) {
        let wrap = clamp((2.0 + n_dot_l) / 3.0, 0.0, 1.0);
        // spec: SPEC-MATERIAIS-PBR §5.5 — T = 1 − exp(ln(1 − t)/max(N·V, ε)).
        let transmission = 1.0 - exp(log(1.0 - SUBSURFACE_THICKNESS_DEFAULT) / max(n_dot_v_pos, SUBSURFACE_NDOTV_EPS));
        let back = subsurface * transmission * max(-n_dot_l, 0.0);
        diffuse_weight = min(n_dot_l_pos + (wrap - n_dot_l_pos) * subsurface + back, 1.0);
        if (n_dot_l < 0.0) {
            spec = vec3<f32>(0.0);
        }
    }

    var out = diffuse * diffuse_weight + spec;
    if (clearcoat > 0.0) {
        let alpha = alpha_from_roughness(clearcoat_roughness);
        let fresnel = clearcoat_fresnel(v_dot_h);
        let attenuation = clamp(1.0 - clearcoat * fresnel, 0.0, 1.0);
        if (n_dot_l > 0.0) {
            let coat = d_ggx_stable(n_dot_h, alpha) * v_smith_ggx_correlated(n_dot_l_pos, n_dot_v_pos, alpha) * fresnel;
            out = out * attenuation + clearcoat * coat * light;
        } else {
            out = out * attenuation;
        }
    }
    return out;
}

// W25a: visibilidade do sol pela nuvem no ponto de mundo `world`, com filtro bilinear manual
// (a textura é Rgba32Float, não filtrável). Fora dos ±2 km do mapa, sem sombra (1,0).
fn cloud_shadow_vis(world: vec3<f32>) -> f32 {
    let dims = vec2<i32>(textureDimensions(cloud_shadow));
    let uv = (world.xy - frame.camera_pos.xy) / CLOUD_SHADOW_EXTENT_M + vec2<f32>(0.5);
    if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0))) {
        return 1.0;
    }
    let texel = uv * vec2<f32>(dims) - vec2<f32>(0.5);
    let base = vec2<i32>(floor(texel));
    let frac = texel - floor(texel);
    let last = dims - vec2<i32>(1);
    let t00 = textureLoad(cloud_shadow, clamp(base, vec2<i32>(0), last), 0).r;
    let t10 = textureLoad(cloud_shadow, clamp(base + vec2<i32>(1, 0), vec2<i32>(0), last), 0).r;
    let t01 = textureLoad(cloud_shadow, clamp(base + vec2<i32>(0, 1), vec2<i32>(0), last), 0).r;
    let t11 = textureLoad(cloud_shadow, clamp(base + vec2<i32>(1, 1), vec2<i32>(0), last), 0).r;
    return mix(mix(t00, t10, frac.x), mix(t01, t11, frac.x), frac.y);
}

// Sombra de contato em espaço de tela (passos não lineares 6..80 mm em direção ao sol):
// capta frisos rasos (~6 mm), ripados e ressaltos que o bias do CSM deixa escapar.
fn contact_shadow_sun(world: vec3<f32>, geom_n: vec3<f32>, sun: vec3<f32>, z_view: f32) -> f32 {
    let dist_fade = 1.0 - smoothstep(18.0, 28.0, z_view);
    if (dist_fade <= 1e-3 || sun.z <= 0.02 || dot(geom_n, sun) <= 0.04) {
        return 1.0;
    }
    let dims = vec2<i32>(frame.screen.xy);
    let max_coord = dims - vec2<i32>(1);
    let origin = world + geom_n * 0.002;
    let steps = array<f32, 4>(0.006, 0.016, 0.036, 0.080);
    var occ = 0.0;
    for (var i = 0u; i < 4u; i = i + 1u) {
        let p_ray = origin + sun * steps[i];
        let clip = frame.view_proj * vec4<f32>(p_ray, 1.0);
        if (clip.w <= 1e-3) {
            continue;
        }
        let ndc = clip.xy / clip.w;
        if (abs(ndc.x) >= 1.0 || abs(ndc.y) >= 1.0) {
            continue;
        }
        let suv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
        let tap = clamp(vec2<i32>(floor(suv * frame.screen.xy)), vec2<i32>(0), max_coord);
        let d_tap = textureLoad(gbuffer_depth, tap, 0);
        if (d_tap <= 0.0) {
            continue;
        }
        let p_surf = world_from_depth(vec2<f32>(tap) + vec2<f32>(0.5), d_tap);
        let dz = linear_depth(clip.z / clip.w) - linear_depth(d_tap);
        let w_dist = length(p_surf - p_ray);
        let above_plane = dot(p_surf - origin, geom_n);
        if (dz > 0.002 && dz < 0.045 && w_dist < 0.07 && above_plane > 0.002) {
            let hit = smoothstep(0.002, 0.006, dz) * (1.0 - smoothstep(0.025, 0.045, dz));
            occ = max(occ, hit);
        }
    }
    return 1.0 - occ * 0.90 * dist_fade;
}

// Micro-AO em resolução cheia (vizinhos a 1 e 2 px) para vincar frisos rasos (~3..50 mm) e quinas côncavas.
fn micro_crevice_ao(coord: vec2<i32>, world: vec3<f32>, n: vec3<f32>) -> f32 {
    let max_coord = vec2<i32>(frame.screen.xy) - vec2<i32>(1);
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
        let pw = world_from_depth(vec2<f32>(tap) + vec2<f32>(0.5), td);
        let dv = pw - world;
        let len2 = dot(dv, dv);
        if (len2 > 1e-6 && len2 < 0.025) {
            let elev = dot(dv, n);
            if (elev > 0.002 && elev < 0.055) {
                conc = conc + smoothstep(0.002, 0.008, elev) * (1.0 - smoothstep(0.035, 0.055, elev));
            }
        }
    }
    return clamp(1.0 - conc * (0.55 / 4.0), 0.45, 1.0);
}

@fragment
fn fs_direct(in: VsOut) -> @location(0) vec4<f32> {
    let coord = screen_coord(in.position.xy);
    let depth = textureLoad(gbuffer_depth, coord, 0);
    if (depth <= 0.0) {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }
    let normal_sample = textureLoad(gbuffer_normal_rough, coord, 0);
    var normal = normalize(normal_sample.xyz);
    // W69: perto de uma aresta viva o chanfro curva a normal de sombreamento; `w = 0` (desligado,
    // céu ou plano) mantém exatamente a normal do GBuffer (caminho de hoje, bit a bit).
    let edges = textureLoad(gbuffer_bent_normal, coord, 0);
    if (edges.w > 0.0) {
        normal = normalize(edges.xyz);
    }
    let roughness = normal_sample.w;
    let albedo = textureLoad(gbuffer_albedo, coord, 0).rgb;
    let material = textureLoad(gbuffer_material, coord, 0);
    let ext = textureLoad(gbuffer_ext, coord, 0);
    let metalness = material.r;
    // W20d: `g`/`b` são o emissivo R/G, e `a` guarda 7 bits do emissivo B + o bit 0 de "specular
    // desligado". O valor ligado é o mesmo 0,5 (128/255) que o GBuffer v2 guardava no canal G.
    let material_alpha_bits = u32(round(material.a * 255.0));
    let specular = select(GBUFFER_SPECULAR_UNORM, 0.0, (material_alpha_bits & 1u) != 0u);
    let world = world_from_depth(in.position.xy, depth);
    let sun = normalize(frame.sun_dir.xyz);
    let view = normalize(frame.camera_pos.xyz - world);
    let n_dot_l_raw = dot(normal, sun);
    let n_dot_l = max(n_dot_l_raw, 0.0);
    // Terminação suave (W25b): na faixa rasante o termo do sol esmaece em vez de exibir o auto-sombreamento
    // como um teste binário (o pontilhado aparece justamente na transição lit/sombra de faces quasi paralelas).
    let termination = sun_termination(n_dot_l_raw);
    let n_dot_v = max(dot(normal, view), 1e-4);
    let n_dot_h = max(dot(normal, normalize(sun + view)), 0.0);
    let v_dot_h = max(dot(view, normalize(sun + view)), 0.0);
    // Sombra do sol (F2.4): só multiplica o termo do sol. Sol abaixo do horizonte não é sombreado
    // (o `n·l` já zera a luz direta nesse caso).
    var visibility = 1.0;
    // W63 — gate geométrico: a normal facetada do GBuffer (`gn`) aponta para a câmera. Se `gn` também
    // não aponta para o sol, a face vista é o lado de trás da superfície e o sol está atrás dela: não
    // há luz direta. Sem este gate, uma superfície com normal de sombreamento do lado errado (ex.: a
    // face de baixo da cobertura) consulta o CSM e alterna iluminado/sombreado no tamanho do texel —
    // o moiré da cena1. O `smoothstep` evita uma linha dura no terminador (π/2).
    var geom = oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
    let geom_sun_cos = dot(geom, sun);
    let facing = smoothstep(0.0, SHADOW_GEOM_FACING_FADE, geom_sun_cos);
    if (geom_sun_cos < 0.0) {
        // Normal geométrica voltada para o sol: é ela que dá o bias por normal.
        geom = -geom;
    }
    let is_foliage = ext_is_foliage(ext);
    let foliage_sub = ext_subsurface(ext);
    if (n_dot_l > 0.0 && sun.z > -0.015 && shadow.counts.x > 0u && geom_sun_cos > 0.0) {
        visibility = sun_visibility(world, geom, sun, vec2<u32>(coord), linear_depth(depth));
    } else if (is_foliage && foliage_sub > 0.0 && sun.z > -0.015 && shadow.counts.x > 0u) {
        visibility = sun_visibility(world, geom, sun, vec2<u32>(coord), linear_depth(depth));
    }
    // F4.3 (híbrida): `min(CSM, RT)`. Com o RT desligado a textura é 1, e o `min` devolve a CSM exata.
    // (a textura branca tem 1×1: a coordenada é limitada às dimensões da máscara antes do load)
    let rt_size = vec2<i32>(textureDimensions(shadow_rt)) - vec2<i32>(1);
    visibility = min(visibility, rt_visibility(coord, depth, normal, rt_size));
    let crevice = micro_crevice_ao(coord, world, geom);
    let contact_sun_w = smoothstep(0.08, 0.22, sun.z);
    if (visibility > 0.05 && n_dot_l > 0.05 && contact_sun_w > 1e-3) {
        let cs_vis = contact_shadow_sun(world, geom, sun, linear_depth(depth));
        visibility = min(visibility, mix(1.0, cs_vis, contact_sun_w));
    }
    visibility = visibility * mix(0.75, 1.0, crevice);
    // spec: SPEC-MATERIAIS-PBR §2.2 — 1/π aplicado uma única vez.
    // PBR direto: Lo = sun·π·NdotL·(difusa/π + D·V·F). O `1/π` do D já está na normalização de GGX;
    // a difusa sai igual à F1 (π/π) e só o especular ganha o π do sol.
    let alpha = alpha_from_roughness(roughness);
    let f0 = f0_de(albedo, metalness, specular);
    let diffuse = albedo * (1.0 - metalness);
    let spec_brdf = d_ggx(n_dot_h, alpha) * v_smith_ggx_correlated(n_dot_l, n_dot_v, alpha) * f_schlick(v_dot_h, f0);
    // A sombra multiplica só este termo do sol. W25a: sombra de nuvem em mapa 2D amostrado pela posição do pixel
    // (1,0 sem nuvens; nunca um escalar único aplicado à cena inteira).
    let cloud_visibility = cloud_shadow_vis(world);
    let term_eff = select(termination, mix(termination, 1.0, smoothstep(0.14, 0.03, sun.z)), rt_size.x > 0);
    let sun_light_no_ndotl = frame.sun_color.rgb * (visibility * cloud_visibility * term_eff * facing);
    let sun_term = sun_light_no_ndotl * n_dot_l;
    // Ficha W66: a visibilidade do céu (1 no exterior, 0,12 num interior fechado) pondera todo
    // preenchimento de céu. A luz direta do sol e as luzes artificiais não passam por ela.
    let sky_visibility = clamp(frame.lighting.y, 0.0, 1.0);
    // A irradiância do céu entra só como preenchimento difuso declarado quando GI está desligada
    // (`lighting.x > 0`); com DDGI ligado, o preenchimento global não vaza para interiores fechados.
    let sky_fill = textureLoad(sky_irradiance, vec2<i32>(0, 0), 0).rgb * select(0.0, 0.08, frame.lighting.x > 0.0) * sky_visibility;
    // Realce de superfície quase espelhada limitado ao teto do alvo HDR f16 (sem `inf` no HDR).
    let spec_radiance = min(sun_term * (PI * spec_brdf), vec3<f32>(HDR_F16_MAX));
    // W21/W24: clearcoat/subsurface do material (0 nos dois ⇒ `direct` é a expressão de hoje).
    let coat_weight = ext_clearcoat(ext);
    let coat_roughness = ext_clearcoat_roughness(ext);
    let subsurface_weight = ext_subsurface(ext);
    let ext_on = coat_weight > 0.0 || subsurface_weight > 0.0;
    var direct = diffuse * (sun_term + sky_fill) + spec_radiance;
    if (ext_on) {
        // O sol entra como luz do `shade_ext`; o preenchimento do céu continua difuso puro.
        let sun_shade = shade_ext(
            diffuse * sun_light_no_ndotl,
            spec_radiance,
            sun_term * PI,
            n_dot_l,
            n_dot_v,
            n_dot_h,
            v_dot_h,
            coat_weight,
            coat_roughness,
            subsurface_weight,
        );
        direct = sun_shade + diffuse * sky_fill;
        if (is_foliage && subsurface_weight > 0.0 && sun.z > -0.015) {
            let back_ndotl = max(-n_dot_l_raw, 0.0);
            let grazing_back = 0.25 * smoothstep(-0.30, 0.35, -geom_sun_cos);
            let back_view = pow(clamp(dot(-view, normalize(sun + normal * 0.35)), 0.0, 1.0), 2.4);
            let sun_hor_fade = smoothstep(-0.014, 0.025, sun.z);
            let foliage_trans_w = subsurface_weight * sun_hor_fade * (0.78 * max(back_ndotl, grazing_back) + 0.72 * back_view * smoothstep(-0.35, 0.25, -geom_sun_cos));
            let foliage_tint = albedo * vec3<f32>(1.65, 1.48, 0.28);
            direct = direct + foliage_tint * frame.sun_color.rgb * (visibility * cloud_visibility * foliage_trans_w);
        }
        // O pico do coat (rugosidade 0,005) pode passar do teto do alvo; limita como o especular.
        direct = min(direct, vec3<f32>(HDR_F16_MAX));
    }
    // 0.2.9: sheen de tecido (veludo, chenille, lã, algodão, linho) no sol; cor = albedo × ganho (cor do catálogo ÷ albedo). Sem peso de sheen a soma é pulada (imagem bit a bit a anterior).
    let sheen_p = ext_sheen(ext);
    if (sheen_p.x > 0.0) {
        let sheen_color = clamp(albedo * sheen_p.z, vec3<f32>(0.0), vec3<f32>(1.0));
        direct = min(direct + sun_term * (PI * sheen_brdf(sheen_p.x, sheen_p.y, n_dot_l, n_dot_v, n_dot_h)) * sheen_color, vec3<f32>(HDR_F16_MAX));
    }
    // W16a: luzes artificiais pontuais/spot, com o MESMO BRDF do sol (`d_ggx · V · F`).
    // `sample.radiance` é E⊥ em lux; o `/PI` faz o papel de `sun_color = E/π` do sol
    // (E9-LUZES §3). O `if` evita até a soma de zero: cena sem luzes ⇒ saída bit a bit a anterior.
    // W19a: a máscara de sombra por raio multiplica a contribuição daquela luz (difusa e especular);
    // sem camada publicada (`count.z = 0`) ou com `info.y = SHADOW_MASK_NONE`, o fator é 1,0.
    if (lights_count.count.x > 0u) {
        var artificial = vec3<f32>(0.0);
        for (var i = 0u; i < lights_count.count.x; i = i + 1u) {
            let sample = light_incident(world, lights[i]);
            if (sample.visible) {
                let l = sample.l;
                let n_dot_l_light = max(dot(normal, l), 0.0);
                if (n_dot_l_light > 0.0) {
                    var shadow = 1.0;
                    let layer = lights[i].info.y;
                    if (layer != SHADOW_MASK_NONE && layer < lights_count.count.z) {
                        shadow = light_shadow_visibility(coord, i32(layer), depth, normal, world);
                    }
                    let ies = ies_profile_factor(ies_profiles, l, lights[i].dir_cone.xyz, lights[i].info.w);
                    let half_vec = normalize(l + view);
                    let n_dot_h_light = max(dot(normal, half_vec), 0.0);
                    let v_dot_h_light = max(dot(view, half_vec), 0.0);
                    let spec_light = d_ggx(n_dot_h_light, alpha) * v_smith_ggx_correlated(n_dot_l_light, n_dot_v, alpha) * f_schlick(v_dot_h_light, f0);
                    let incident_no_ndotl = sample.radiance * ies / PI * LIGHT_TO_RASTER_SCALE * (1.0 + frame.lighting.w) * shadow;
                    let incident = incident_no_ndotl * n_dot_l_light;
                    if (ext_on) {
                        artificial = artificial
                            + shade_ext(
                                diffuse * incident_no_ndotl,
                                incident * (PI * spec_light),
                                incident * PI,
                                n_dot_l_light,
                                n_dot_v,
                                n_dot_h_light,
                                v_dot_h_light,
                                coat_weight,
                                coat_roughness,
                                subsurface_weight,
                            );
                    } else {
                        artificial = artificial + diffuse * incident + incident * (PI * spec_light);
                    }
                }
            }
        }
        // Cada luz já vem limitada; a soma entra no mesmo teto do alvo `Rgba16Float`.
        direct = min(direct + artificial, vec3<f32>(HDR_F16_MAX));
    }
    // W16a: luzes de área (retângulo) pela integral de polígono de `area_lights.wgsl`, difuso +
    // especular já no BRDF GGX/Smith/Schlick do sol. Também sem sombra nesta ficha.
    if (area_lights_count.count.x > 0u) {
        var artificial = vec3<f32>(0.0);
        for (var i = 0u; i < area_lights_count.count.x; i = i + 1u) {
            let sample = area_light_sample(world, normal, view, diffuse, f0, roughness, area_lights[i]);
            if (sample.visible) {
                let ies = ies_profile_factor(ies_profiles, sample.l, area_lights[i].dir_halfh.xyz, area_lights[i].info.w);
                artificial = artificial + (sample.diffuse + sample.specular) * ies * LIGHT_TO_RASTER_SCALE * (1.0 + frame.lighting.w);
            }
        }
        direct = min(direct + artificial, vec3<f32>(HDR_F16_MAX));
    }
    // W20d: radiância própria do material (cd/m²). Não depende de luz nem de sombra e entra no HDR
    // antes do bloom. Com o emissivo em zero a soma é pulada (imagem bit a bit a anterior).
    let emissive_encoded = vec3<f32>(material.g, material.b, f32(material_alpha_bits >> 1u) / 127.0);
    if (any(emissive_encoded > vec3<f32>(0.0))) {
        let emissive = vec3<f32>(emissive_decode(emissive_encoded.r), emissive_decode(emissive_encoded.g), emissive_decode(emissive_encoded.b));
        direct = min(direct + emissive, vec3<f32>(HDR_F16_MAX));
    }
    // Atenuação atmosférica mínima por distância, para o horizonte não ficar chapado.
    // Ficha W66: num interior fechado a visibilidade do céu (`lighting.y`) é < 1; a névoa de
    // distância mistura a cor do horizonte em TODO pixel e, com a auto-exposição clareando, virava
    // véu. Ela só entra na proporção do céu que o pixel realmente vê.
    let distance = linear_depth(depth);
    let far_d = max(distance - 25.0, 0.0);
    let haze = 1.0 - exp(-far_d * 0.0045);
    // `frame.sky_horizon.w` carrega `daylight` solar real (0 à noite, evitando faixa clara quando a Lua está alta).
    let haze_day = clamp(frame.sky_horizon.w, 0.0, 1.0);
    let color = mix(direct, frame.sky_horizon.rgb, clamp(haze, 0.0, 0.88) * 0.72 * sky_visibility * haze_day);
    return vec4<f32>(color, 1.0);
}

// F2.5: base real SH até banda 2 (espelho de `ao_cpu::sh9_basis`), na ordem dos coeficientes.
fn sh9_basis(n: vec3<f32>) -> array<f32, 9> {
    return array<f32, 9>(
        // spec: PLANO-F2 §2.5 — Y00 = 1/(2√π).
        0.2820948,
        // spec: PLANO-F2 §2.5 — banda 1 (√(3/4π) · {y, z, x}).
        0.4886025 * n.y,
        0.4886025 * n.z,
        0.4886025 * n.x,
        // spec: PLANO-F2 §2.5 — banda 2 (√(15/4π), √(5/16π), √(15/16π)).
        1.0925484 * n.x * n.y,
        1.0925484 * n.y * n.z,
        0.3153916 * (3.0 * n.z * n.z - 1.0),
        1.0925484 * n.x * n.z,
        0.5462742 * (n.x * n.x - n.y * n.y),
    );
}

// Irradiância hemisférica E(n) = Σ E_k · Y_k(n) (SH9 do gradiente do céu, sem o sol).
fn sh9_irradiance(n: vec3<f32>) -> vec3<f32> {
    let basis = sh9_basis(n);
    var out = vec3<f32>(0.0);
    for (var k = 0u; k < 9u; k = k + 1u) {
        out = out + ambient_sh[k].xyz * basis[k];
    }
    return out;
}

// Oclusão especular de Lagarde: saturate(pow(NdotV + ao, exp2(-16·r − 1)) − 1 + ao).
// spec: PLANO-F2 §2.5 — inclinação 16 do expoente de Lagarde.
fn specular_occlusion(n_dot_v: f32, ao: f32, roughness: f32) -> f32 {
    let exponent = exp2(-16.0 * roughness - 1.0);
    return clamp(pow(n_dot_v + ao, exponent) - 1.0 + ao, 0.0, 1.0);
}

@fragment
fn fs_ambient(in: VsOut) -> @location(0) vec4<f32> {
    let coord = screen_coord(in.position.xy);
    let depth = textureLoad(gbuffer_depth, coord, 0);
    if (depth <= 0.0) {
        // Fundo: a radiação do céu pintada pelo nó sky-atmosphere.
        return vec4<f32>(textureLoad(sky_color, coord, 0).rgb, 1.0);
    }
    let normal_raw = textureLoad(gbuffer_normal_rough, coord, 0);
    var normal = normalize(normal_raw.xyz);
    // W69: mesma troca do `fs_direct` — a normal curvada alimenta o IBL, o reflexo e o `N·V`.
    let edges = textureLoad(gbuffer_bent_normal, coord, 0);
    if (edges.w > 0.0) {
        normal = normalize(edges.xyz);
    }
    let roughness = normal_raw.w;
    let albedo_sample = textureLoad(gbuffer_albedo, coord, 0);
    let albedo = albedo_sample.rgb;
    // W20d: o alfa do albedo carrega o AO do material (canal R); sem textura é 1,0 exato.
    let material_ao = albedo_sample.a;
    let material = textureLoad(gbuffer_material, coord, 0);
    let ext = textureLoad(gbuffer_ext, coord, 0);
    let metalness = material.r;
    // W20d: mesmo bit de "specular desligado" do `fs_direct` (o canal `a` guarda o emissivo B nos 7 altos).
    let material_alpha_bits = u32(round(material.a * 255.0));
    let specular_value = select(GBUFFER_SPECULAR_UNORM, 0.0, (material_alpha_bits & 1u) != 0u);
    // F2.5: o AO e a bent normal vêm do GTAO (`ao.wgsl`); a irradiância SH9 é lida no bent normal.
    let occlusion = textureLoad(ao_texture, coord, 0);
    let world = world_from_depth(in.position.xy, depth);
    let view = normalize(frame.camera_pos.xyz - world);
    var geom = oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
    if (dot(geom, view) < 0.0) {
        geom = -geom;
    }
    // O AO do material + micro-AO de frestas multiplicam o do GTAO — usa normal geométrica como no `fs_direct`.
    let crevice = micro_crevice_ao(coord, world, geom);
    let ao = clamp(clamp(occlusion.a, 0.0, 1.0) * material_ao * crevice, 0.0, 1.0);
    let bent_length = length(occlusion.xyz);
    let bent = select(normal, occlusion.xyz / bent_length, bent_length > 1e-6);
    // spec: SPEC-MATERIAIS-PBR §2.2 — 1/π aplicado uma única vez (Lambert: albedo/π · E).
    // Ficha W66: os termos de céu (SH9 difuso, IBL especular, reflexo analítico) chegam sem a
    // oclusão do cômodo — o GTAO é só de tela e de raio curto. A visibilidade do céu do frame
    // (1 no exterior; 0,12 num interior fechado) entra neles e NÃO na luz direta/DDGI.
    let sky_visibility = clamp(frame.lighting.y, 0.0, 1.0);
    let irradiance = max(sh9_irradiance(bent) / PI, vec3<f32>(0.0)) * sky_visibility;
    // Intensidade do ambiente da F1 (`lighting.x`), agora multiplicada pela oclusão do GTAO.
    let diffuse = albedo * (1.0 - metalness) * irradiance * frame.lighting.x * ao;
    // Reflexo do céu analítico (sem o disco solar) pelo envBRDF de Karis, com oclusão especular.
    let n_dot_v = max(dot(normal, view), 1e-4);
    let reflection_dir = reflect(-view, normal);
    let f0 = f0_de(albedo, metalness, specular_value);
    let spec_occlusion = specular_occlusion(n_dot_v, ao, roughness) * mix(0.45, 1.0, crevice);
    // W21/W24: material estendido (0 nos dois ⇒ caminho de hoje, sem tocar em nenhuma expressão).
    let coat_weight = ext_clearcoat(ext);
    let coat_roughness = ext_clearcoat_roughness(ext);
    let subsurface_weight = ext_subsurface(ext);
    let ibl_on = frame.lighting.z > 0.5;
    // Com DDGI ativo (lighting.x == 0), atenua o IBL de céu aberto conforme a rugosidade (superfícies foscas não vazam céu azul em salas fechadas).
    let ddgi_spec_scale = select(1.0, (1.0 - roughness) * (1.0 - roughness), frame.lighting.x <= 0.0) * sky_visibility;
    if (!ibl_on && coat_weight == 0.0 && subsurface_weight == 0.0) {
        let sky_reflection = sky_radiance_sem_sol(reflection_dir);
        let specular = sky_reflection * env_brdf_karis(f0, roughness, n_dot_v) * spec_occlusion * ddgi_spec_scale;
        return vec4<f32>(diffuse + specular, 1.0);
    }

    // W21: especular ambiente pelo IBL do céu — `mapa(mip(√r·5)) · (F0·A + B)` (W15-ibl).
    // Sem IBL (preset `draft`) o termo volta ao reflexo analítico de Karis de hoje.
    var specular = vec3<f32>(0.0);
    if (ibl_on) {
        let r = clamp(roughness, 0.0, 1.0);
        let mip = clamp(round(sqrt(r) * IBL_GGX_MIP_MAX), 0.0, IBL_GGX_MIP_MAX);
        let prefiltered = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(reflection_dir), mip).rgb;
        let ab = textureSampleLevel(ibl_brdf_lut, ibl_sampler, vec2(n_dot_v * n_dot_v, r), 0.0).rg;
        specular = prefiltered * (f0 * ab.x + vec3<f32>(ab.y)) * spec_occlusion * ddgi_spec_scale;
    } else {
        specular = sky_radiance_sem_sol(reflection_dir) * env_brdf_karis(f0, roughness, n_dot_v) * spec_occlusion * ddgi_spec_scale;
    }

    // Subsurface no ambiente: o céu é o hemisfério de cima, então `N·L` aproximado por `bent.z`.
    var diffuse_term = diffuse;
    if (subsurface_weight > 0.0) {
        let n_dot_sky = clamp(bent.z, -1.0, 1.0);
        let wrap = clamp((2.0 + n_dot_sky) / 3.0, 0.0, 1.0);
        let transmission = 1.0 - exp(log(1.0 - SUBSURFACE_THICKNESS_DEFAULT) / max(n_dot_v, SUBSURFACE_NDOTV_EPS));
        let back = subsurface_weight * transmission * max(-n_dot_sky, 0.0);
        let weight = min(mix(1.0, wrap, subsurface_weight) + back, 1.0);
        diffuse_term = diffuse * weight;
        if (ext_is_foliage(ext)) {
            let sky_trans = subsurface_weight * (0.35 + 0.40 * max(-n_dot_sky, 0.0));
            let vis_soft = mix(0.35, 1.0, sky_visibility);
            let sky_top = max(sh9_irradiance(vec3<f32>(0.0, 0.0, 1.0)) / PI, vec3<f32>(0.0)) * vis_soft;
            let sky_side = max(sh9_irradiance(vec3<f32>(normal.x, normal.y, 0.35)) / PI, vec3<f32>(0.0)) * vis_soft;
            diffuse_term = diffuse_term + albedo * (vec3<f32>(1.28, 1.25, 0.55) * sky_top * 0.6 + sky_side * 0.4) * frame.lighting.x * mix(0.38, 1.0, ao) * sky_trans;
        }
    }

    // Clearcoat no ambiente: lóbulo com F0 = 0,04; a energia que ele reflete sai do base.
    if (coat_weight > 0.0) {
        var coat_env = sky_radiance_sem_sol(reflection_dir);
        var coat_brdf = env_brdf_karis(vec3<f32>(CLEARCOAT_F0), coat_roughness, n_dot_v);
        if (ibl_on) {
            let coat_mip = clamp(round(sqrt(coat_roughness) * IBL_GGX_MIP_MAX), 0.0, IBL_GGX_MIP_MAX);
            coat_env = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(reflection_dir), coat_mip).rgb;
            let coat_ab = textureSampleLevel(ibl_brdf_lut, ibl_sampler, vec2(n_dot_v * n_dot_v, coat_roughness), 0.0).rg;
            coat_brdf = vec3<f32>(CLEARCOAT_F0 * coat_ab.x + coat_ab.y);
        }
        let attenuation = clamp(1.0 - coat_weight * clearcoat_fresnel(n_dot_v), 0.0, 1.0);
        // W66: o lóbulo de clearcoat reflete o céu, não a sala — a visibilidade do céu o pondera.
        let coat = coat_weight * coat_env * coat_brdf * spec_occlusion * sky_visibility;
        diffuse_term = diffuse_term * attenuation;
        specular = specular * attenuation + coat;
    }
    return vec4<f32>(diffuse_term + specular, 1.0);
}
