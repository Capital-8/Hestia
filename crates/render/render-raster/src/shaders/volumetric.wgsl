// W58 — raios de sol volumétricos (estilo Enscape): marcha do raio de visão em meia resolução
// consultando o CSM a cada passo. Onde o sol é bloqueado o ar não brilha, então feixes aparecem
// sozinhos (janela, frestas, árvores). O resultado (inscattering, transmitância) é somado ao HDR
// antes do TAA, que suaviza o jitter por pixel.

struct ShadowCascadeData {
    view_proj: mat4x4<f32>,
    // x: split_far, y: texel_world, z: depth_range (m), w: blend_start.
    info: vec4<f32>,
};

struct ShadowData {
    counts: vec4<u32>,
    params_a: vec4<f32>,
    params_b: vec4<f32>,
    cascades: array<ShadowCascadeData, 4>,
};

struct VolFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    // xyz = direção para o sol; w = 1 com o sol acima do horizonte.
    sun_dir: vec4<f32>,
    // rgb = radiância do sol nas unidades do HDR.
    sun_color: vec4<f32>,
    // x = densidade (1/m), y = anisotropia g, z = distância máxima (m), w = índice do quadro.
    params: vec4<f32>,
    // xy = alvo (meia resolução), zw = tela cheia.
    screen: vec4<f32>,
};

@group(0) @binding(0) var<uniform> vol: VolFrame;
@group(1) @binding(0) var depth_tex: texture_depth_2d;
@group(2) @binding(0) var<uniform> shadow: ShadowData;
@group(2) @binding(1) var shadow_map: texture_depth_2d_array;

const VOL_PI: f32 = 3.14159265;
// fonte: W58 (2026-11-27) — passos da marcha por pixel (com jitter IGN e TAA).
const VOL_STEPS: u32 = 16u;
// Fração do raio na sombra em que o feixe começa a aparecer e em que fica inteiro.
const VOL_SHADOW_MIN: f32 = 0.35;
const VOL_SHADOW_FULL: f32 = 0.75;
// fonte: W58 (2026-11-27) — fração da extinção física aplicada ao fundo.
const VOL_EXTINCTION_SHARE: f32 = 0.25;

fn vol_hg(mu: f32, g: f32) -> f32 {
    let g2 = g * g;
    let denom = max(1e-4, 1.0 + g2 - 2.0 * g * mu);
    return (1.0 - g2) / (4.0 * VOL_PI * pow(denom, 1.5));
}

fn vol_ign(p: vec2<f32>, frame: f32) -> f32 {
    let q = p + vec2<f32>(5.588238 * frame, 5.588238 * frame);
    return fract(52.9829189 * fract(dot(q, vec2<f32>(0.06711056, 0.00583715))));
}

// 1 = ar iluminado pelo sol neste ponto, 0 = na sombra. Um tap por passo (o jitter + TAA filtra).
fn vol_sun_visibility(p: vec3<f32>, view_dist: f32) -> f32 {
    let count = shadow.counts.x;
    if (count == 0u) {
        return 1.0;
    }
    var c = count - 1u;
    for (var i = 0u; i < count; i = i + 1u) {
        if (view_dist < shadow.cascades[i].info.x) {
            c = i;
            break;
        }
    }
    let data = shadow.cascades[c];
    let res = f32(shadow.counts.y);
    let clip = data.view_proj * vec4<f32>(p, 1.0);
    let uv = vec2<f32>(clip.x * 0.5 + 0.5, 0.5 - clip.y * 0.5) * res;
    if (any(uv < vec2<f32>(0.0)) || any(uv >= vec2<f32>(res))) {
        return 1.0;
    }
    let d_map = textureLoad(shadow_map, vec2<i32>(uv), i32(c), 0);
    // No vídeo/prévia raster (`sun_dir.w > 1.5`), compensa o slope bias do caster em `shadow.wgsl` (reverse-Z)
    // para evitar vazamento solar por tetos/paredes finas; capturas (`sun_dir.w == 1.0`) mantêm a comparação exata.
    let strict_air = vol.sun_dir.w > 1.5;
    let air_bias = select(0.0, (3.0 * data.info.y) / max(data.info.z, 1.0), strict_air);
    return select(0.0, 1.0, select(clip.z >= d_map, clip.z > d_map + air_bias, strict_air));
}

struct VolVsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_volumetric(@builtin(vertex_index) index: u32) -> VolVsOut {
    var positions = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
    var out: VolVsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

@fragment
fn fs_volumetric(in: VolVsOut) -> @location(0) vec4<f32> {
    let id = vec2<u32>(in.position.xy);
    let neutral = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    let density = vol.params.x;
    if (density <= 0.0 || vol.sun_dir.w < 0.5) {
        return neutral;
    }
    let full = vec2<f32>(vol.screen.zw);
    let uv = (vec2<f32>(id) + 0.5) / vol.screen.xy;
    let full_px = vec2<i32>(clamp(uv * full, vec2<f32>(0.0), full - vec2<f32>(1.0)));
    let depth = textureLoad(depth_tex, full_px, 0);
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    // Céu (depth 0 no reverse-Z): marcha até a distância máxima.
    let d_use = select(depth, 1e-6, depth <= 0.0);
    let world = vol.inv_view_proj * vec4<f32>(ndc, d_use, 1.0);
    let delta = world.xyz / world.w - vol.camera_pos.xyz;
    let scene_dist = length(delta);
    if (!(scene_dist > 1e-3)) {
        return neutral;
    }
    let dir = delta / scene_dist;
    // No vídeo/prévia raster (`sun_dir.w > 1.5`), recua o fim da marcha para dentro do ar à frente da superfície
    // (evita atravessar paredes finas/cubos para o sol); capturas (`sun_dir.w == 1.0`) mantêm o percurso exato.
    let surface_margin = select(0.0, max(0.05, 0.005 * scene_dist), depth > 0.0 && vol.sun_dir.w > 1.5);
    let dist = max(min(scene_dist - surface_margin, vol.params.z), 0.0);
    if (!(dist > 1e-3)) {
        return neutral;
    }
    let sun = normalize(vol.sun_dir.xyz);
    let phase = vol_hg(dot(dir, sun), vol.params.y);
    let dt = dist / f32(VOL_STEPS);
    let jitter = vol_ign(vec2<f32>(id), vol.params.w);
    var inscatter = 0.0;
    var transmittance = 1.0;
    var lit_sum = 0.0;
    let step_tr = exp(-density * dt);
    for (var i = 0u; i < VOL_STEPS; i = i + 1u) {
        let t = (f32(i) + jitter) * dt;
        let p = vol.camera_pos.xyz + dir * t;
        let lit = vol_sun_visibility(p, t);
        inscatter += lit * transmittance * (1.0 - step_tr);
        transmittance *= step_tr;
        lit_sum += lit;
    }
    // Feixe = contraste de luz e sombra ao longo do raio. Caminho todo ao sol (ar livre) vira névoa
    // uniforme — a névoa de altitude já cuida disso —, então o peso cai com a fração iluminada.
    let lit_fraction = lit_sum / f32(VOL_STEPS);
    // Só há feixe com boa parte do raio na sombra: cruzar a sombra de uma copa não pode virar fumaça sobre ela.
    let contrast = smoothstep(VOL_SHADOW_MIN, VOL_SHADOW_FULL, 1.0 - lit_fraction);
    let radiance = vol.sun_color.rgb * (inscatter * phase * 4.0 * VOL_PI * contrast);
    // A atenuação do fundo é só uma fração da física (o ar de interior não "apaga" a parede ao fundo).
    let tr_out = mix(1.0, transmittance, VOL_EXTINCTION_SHARE * contrast);
    return vec4<f32>(radiance, tr_out);
}

