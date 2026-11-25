// W22a: sombra por raio das luzes de área (retângulo/disco). Entry point `area_shadow_main`.
//
// Concatenado depois de `shaders/area_lights.wgsl` (o registro `GpuAreaLight`, as constantes e a base
// `area_light_basis`) e de `rt/rt_core.wgsl` (a travessia BVH2). Uma invocação por (pixel, camada):
// `gid.z` é o índice da camada da máscara, o mesmo `info.z` do registro da luz (`area_shadow.rs`).
//
// Para cada pixel visível, lança `counts.w` raios até `counts.w` pontos determinísticos sobre a
// **área** do emissor (retângulo: grade estratificada rotacionada no espaço local; disco: disco
// concêntrico), contra o **mesmo BVH de mundo** e com o **mesmo desvio de origem** da sombra das
// luzes pontual/spot (`RT_ORIGIN_OFFSET_*` / `RT_T_MIN_*`). A visibilidade é a fração de raios sem
// oclusão, em [0, 1]; a semente é fixa por pixel (`pixel_hash`, sem tempo nem quadro), então a
// máscara é reprodutível.
//
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — o modo 2 (referência estocástica) usa 32 amostras sobre a
// área; o preset decide (2 no `draft`, 32 na captura).
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.8 — sombra local por raio contra o BVH, máscara por luz.
// spec: SPEC-GI-RT-SOMBRAS §1.5/§7.4 — origem deslocada pela normal geométrica, `t_min` contra
// auto-interseção e raio any-hit até o ponto emissor.

const TAU: f32 = 6.283185307179586;
const SHADOW_MISS: u32 = 0xffffffffu;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — constantes irracionais da sequência de amostras (escolha
// nossa: mesmo par no `area_shadow_cpu.rs`), para a grade não repetir com poucas amostras.
const AREA_SHADOW_GOLDEN_FRACTION: f32 = 0.6180339887498949;
const AREA_SHADOW_SECOND_FRACTION: f32 = 0.7548776662466927;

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

struct RtAreaParams {
    // x: camadas de máscara a processar; y: largura; z: altura; w: amostras por luz (1 = dura).
    counts: vec4<u32>,
    // x: deslocamento base da normal (m); y: por |p|; z: por |z_view|; w: t_min base (m).
    offsets: vec4<f32>,
    // x: t_min por |z_view|; yzw: 0 (reservado).
    ray: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var<uniform> ap: RtAreaParams;
@group(1) @binding(1) var gbuffer_depth: texture_depth_2d;
// Normal geométrica octaédrica (mesma codificação do GBuffer v2).
@group(1) @binding(2) var gbuffer_geom_normal: texture_2d<f32>;
// Normal de sombreamento (a do `fs_direct`): decide se o pixel pode receber a luz.
@group(1) @binding(3) var gbuffer_normal_rough: texture_2d<f32>;
@group(1) @binding(4) var<storage, read> nodes: array<Node>;
@group(1) @binding(5) var<storage, read> tris: array<Tri>;
// Luzes de área com `castShadow`, na ordem das camadas (`info.z`): o índice aqui É o da camada.
@group(1) @binding(6) var<storage, read> shadow_area_lights: array<GpuAreaLight>;
// Máscara de visibilidade por luz de área: uma camada por luz com sombra.
@group(1) @binding(7) var area_mask: texture_storage_2d_array<r32float, write>;

fn sign_not_zero(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

// Espelho de `oct_decode` em `screen.wgsl`.
fn oct_decode(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * sign_not_zero(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

// Espelho de `linear_depth` em `screen.wgsl`: z_view = a / (d − b), positivo à frente.
fn linear_depth(depth: f32) -> f32 {
    let denominator = depth - frame.depth_ab.y;
    if (abs(denominator) < 1e-8) {
        return 1e30;
    }
    return -frame.depth_ab.x / denominator;
}

// Espelho de `world_from_depth` em `screen.wgsl` (pixel em coordenadas de tela, centro do pixel).
fn world_from_depth(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

// Semente fixa por pixel (sem tempo nem quadro), a mesma da sombra do Sol e das luzes pontuais.
fn pixel_hash(p: vec2<u32>) -> f32 {
    var h = p.x * 374761393u + p.y * 668265263u;
    h = (h ^ (h >> 13u)) * 1274126177u;
    h = h ^ (h >> 16u);
    return f32(h) * (1.0 / 4294967296.0);
}

// Ponto emissor `i` de `n` sobre a área da luz. `n <= 1` devolve o centro (sombra dura).
//
// Retângulo: `u1` é uma grade **estratificada** deslocada por `rot` (para `n` par, exatamente metade
// das amostras de cada lado de qualquer linha central) e `u2` é a sequência de razão áurea, então a
// cobertura é uniforme sem listras. Disco: disco concêntrico (`r = R·√u1`), de área uniforme.
fn area_shadow_sample(light: GpuAreaLight, i: u32, n: u32, rot: f32) -> vec3<f32> {
    let center = light.pos_halfw.xyz;
    if (n <= 1u) {
        return center;
    }
    let dir = normalize(light.dir_halfh.xyz);
    let basis = area_light_basis(dir);
    let u1 = fract((f32(i) + 0.5) / f32(n) + rot);
    let u2 = fract(f32(i) * AREA_SHADOW_GOLDEN_FRACTION + rot * AREA_SHADOW_SECOND_FRACTION);
    if (light.info.x == AREA_LIGHT_SHAPE_DISC) {
        let r = light.pos_halfw.w * sqrt(u1);
        let phi = TAU * u2;
        return center + basis.right * (cos(phi) * r) + basis.up * (sin(phi) * r);
    }
    return center + basis.right * ((2.0 * u1 - 1.0) * light.pos_halfw.w) + basis.up * ((2.0 * u2 - 1.0) * light.dir_halfh.w);
}

// `true` se algum triângulo do BVH bloqueia o segmento da origem até o ponto emissor.
fn occluded(origin: vec3<f32>, emitter: vec3<f32>, t_min: f32) -> bool {
    let to_emitter = emitter - origin;
    let dist = length(to_emitter);
    if (!(dist > t_min)) {
        return false;
    }
    let dir = to_emitter / dist;
    // A parede atrás do ponto emissor fica fora do segmento: o raio para em `dist − t_min`.
    let limit = dist - t_min;
    let res = traverse(origin, dir, t_min, limit, true);
    return res.hit.prim != SHADOW_MISS;
}

// Fração de amostras do emissor visíveis do ponto (1 = sem oclusão).
fn area_visibility(origin: vec3<f32>, light: GpuAreaLight, samples: u32, rot: f32, t_min: f32) -> f32 {
    let n = max(samples, 1u);
    var blocked = 0u;
    for (var i = 0u; i < n; i = i + 1u) {
        if (occluded(origin, area_shadow_sample(light, i, n, rot), t_min)) {
            blocked = blocked + 1u;
        }
    }
    return 1.0 - f32(blocked) / f32(n);
}

@compute @workgroup_size(8, 8)
fn area_shadow_main(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= ap.counts.y || gid.y >= ap.counts.z || gid.z >= ap.counts.x) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let layer = gid.z;
    let light = shadow_area_lights[layer];
    let pixel = vec2<f32>(gid.xy) + vec2<f32>(0.5, 0.5);
    let depth = textureLoad(gbuffer_depth, coord, 0);
    var visible = 1.0;
    if (depth > 0.0) {
        let p = world_from_depth(pixel, depth);
        let to_center = light.pos_halfw.xyz - p;
        let shade_n = normalize(textureLoad(gbuffer_normal_rough, coord, 0).xyz);
        // Sem N·L contra o centro do emissor a luz não contribui: nenhum raio é necessário.
        if (dot(shade_n, normalize(to_center)) > 0.0) {
            var n = oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
            if (dot(n, to_center) < 0.0) {
                n = -n;
            }
            let z_view = abs(linear_depth(depth));
            let offset = ap.offsets.x + length(p) * ap.offsets.y + z_view * ap.offsets.z;
            let origin = p + n * offset;
            let t_min = ap.offsets.w + z_view * ap.ray.x;
            let rot = pixel_hash(gid.xy);
            visible = area_visibility(origin, light, max(ap.counts.w, 1u), rot, t_min);
        }
    }
    textureStore(area_mask, coord, layer, vec4<f32>(visible, 0.0, 0.0, 0.0));
}
