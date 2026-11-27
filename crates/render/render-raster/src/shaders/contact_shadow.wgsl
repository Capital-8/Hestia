// W53: sombra de contato em espaço de tela para o sol (camada 0) e as luzes pontuais/spot.
//
// Um fio curto (0,3 m, 10 passos) é lançado na direção da luz a partir do pixel; em cada passo o
// ponto do raio é projetado pela view-projection do GBuffer e a profundidade linear da cena é
// comparada com a do raio. Uma cena mais perto da câmera por mais que a espessura oclui o receptor.
// O resultado só escurece a luz correspondente: o `fs_direct` compõe `min(CSM/RT, contato)`, então
// o contato cobre a faixa que a cascata/o RT não resolvem (rodapé, objeto sobre a mesa, móvel na
// parede) sem clarear sombra já resolvida.
//
// `lights.wgsl` (GpuLight e light_incident) é concatenado antes deste módulo; o layout segue
// `ContactShadowParams`/`ContactShadowUniform` (64 B) e o teste de naga confere o tamanho.
//
// A ligação no grafo e no `fs_direct` é do coordenador (arquivos quentes): este módulo só produz a
// textura array `R32Float` (camada 0 = sol; `1 + i` = luz `i`).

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

struct ContactShadowParams {
    // x: distância (m), y: espessura (m), z: espessura por metro, w: deslocamento da normal (m).
    ray: vec4<f32>,
    // x: passos, y: camadas, z: largura, w: altura.
    counts: vec4<u32>,
    // x, y: (a, b) do reverse-Z; z, w: 0.
    depth: vec4<f32>,
    // xyz: direção do sol; w: 1 = há sol para traçar, 0 = noite/abaixo do horizonte.
    sun: vec4<f32>,
};

@group(1) @binding(0) var<uniform> params: ContactShadowParams;
@group(1) @binding(1) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(2) var gbuffer_geom_normal: texture_2d<f32>;
@group(1) @binding(3) var<uniform> lights_count: LightsCount;
@group(1) @binding(4) var<storage, read> lights: array<GpuLight>;
@group(1) @binding(5) var contact_out: texture_storage_2d_array<r32float, write>;

// spec: ficha W53 §Objetivo — fração do traço em que a oclusão começa a esmaecer (espelho de
// `params.rs::CONTACT_SHADOW_FADE_START`).
const CONTACT_SHADOW_FADE_START: f32 = 0.8;
// Estrutural (não é orçamento): lado do grupo de trabalho (espelho de `CONTACT_SHADOW_LOCAL_SIZE`).
const CONTACT_SHADOW_LOCAL_SIZE: u32 = 8;

fn world_from_depth(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

fn linear_depth(depth: f32) -> f32 {
    let denominator = depth - frame.depth_ab.y;
    if (abs(denominator) < 1e-8) {
        return 1e30;
    }
    return -frame.depth_ab.x / denominator;
}

// Octaédrica: espelho de `gbuffer.wgsl`/`screen.wgsl`.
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

// Traço curto na direção da luz; devolve 1 (livre) ou menos (oclusão, com fade no fim do raio).
fn trace_contact(origin: vec3<f32>, direction: vec3<f32>, max_distance: f32) -> f32 {
    let steps = params.counts.x;
    let size = vec2<i32>(i32(params.counts.z), i32(params.counts.w));
    let last = size - vec2<i32>(1);
    var visibility = 1.0;
    for (var i = 0u; i < steps; i = i + 1u) {
        let t = max_distance * (f32(i) + 1.0) / f32(steps);
        let q = origin + direction * t;
        let clip = frame.view_proj * vec4<f32>(q, 1.0);
        if (clip.w <= 0.0) {
            break;
        }
        let ndc = clip.xy / clip.w;
        let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
        if (any(uv < vec2<f32>(0.0)) || any(uv >= vec2<f32>(1.0))) {
            break;
        }
        let pixel = clamp(vec2<i32>(floor(uv * frame.screen.xy)), vec2<i32>(0), last);
        let d_scene = textureLoad(gbuffer_depth, pixel, 0);
        if (d_scene <= 0.0) {
            // Céu naquele pixel: o raio passa na frente da geometria e segue.
            continue;
        }
        let z_ray = linear_depth(clip.z / clip.w);
        let z_scene = linear_depth(d_scene);
        let thickness = params.ray.y + params.ray.z * z_ray;
        if (z_scene < z_ray - thickness) {
            let fade = 1.0 - smoothstep(max_distance * CONTACT_SHADOW_FADE_START, max_distance, t);
            visibility = min(visibility, 1.0 - fade);
        }
    }
    return clamp(visibility, 0.0, 1.0);
}

@compute @workgroup_size(8, 8, 1)
fn cs_contact_shadow(@builtin(global_invocation_id) gid: vec3<u32>) {
    let size = vec2<i32>(i32(params.counts.z), i32(params.counts.w));
    let pixel = vec2<i32>(gid.xy);
    if (any(pixel >= size)) {
        return;
    }
    let layer = gid.z;
    let depth = textureLoad(gbuffer_depth, pixel, 0);
    var visibility = 1.0;
    if (depth > 0.0) {
        let p = world_from_depth(vec2<f32>(pixel) + vec2<f32>(0.5), depth);
        let geom = oct_decode(textureLoad(gbuffer_geom_normal, pixel, 0).xy);
        if (layer == 0u) {
            if (params.sun.w > 0.5) {
                let dir = normalize(params.sun.xyz);
                if (dot(geom, dir) > 0.0) {
                    visibility = trace_contact(p + geom * params.ray.w, dir, params.ray.x);
                }
            }
        } else {
            let index = layer - 1u;
            if (index < lights_count.count.x) {
                let incident = light_incident(p, lights[index]);
                if (incident.visible && dot(geom, incident.l) > 0.0) {
                    let max_distance = min(params.ray.x, length(lights[index].pos_range.xyz - p));
                    visibility = trace_contact(p + geom * params.ray.w, incident.l, max_distance);
                }
            }
        }
    }
    textureStore(contact_out, pixel, i32(layer), vec4<f32>(visibility));
}
