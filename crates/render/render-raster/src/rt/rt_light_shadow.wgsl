// W19a (F4.3-estendido): sombra por raio das luzes pontual e spot. Entry point `light_shadow_main`.
//
// O núcleo da travessia (`traverse`, `safe_inv`) vem de `rt_core.wgsl`, e o layout da luz
// (`GpuLight`, `light_incident`) de `lights.wgsl`; os dois são concatenados antes deste arquivo em
// `rt/light_shadow.rs`. Uma invocação por (pixel, camada): `gid.z` é o índice da máscara da luz, o
// mesmo `info.y` do registro em `lights.wgsl`. Saída: visibilidade em [0, 1] na camada, uma por
// pixel (textura array `R32Float`, o único formato de canal único gravável em compute no WebGPU).
//
// spec: SPEC-ILUMINACAO-ARTIFICIAL §6 — sombra local por raio contra o BVH de mundo; a máscara é
// consultada no `fs_direct` (`screen.wgsl`) e multiplica só a contribuição daquela luz.
// spec: SPEC-GI-RT-SOMBRAS §1.5/§7.4 — origem deslocada pela normal geométrica, `t_min` contra
// auto-interseção e um raio any-hit até a posição da luz (o mesmo desvio da sombra do Sol).

const TAU: f32 = 6.283185307179586;
const SHADOW_MISS: u32 = 0xffffffffu;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §6.3 — ângulo áureo da espiral de amostras da penumbra.
const GOLDEN_ANGLE_RAD: f32 = 2.3999632;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — teto do deslocamento da origem por inclinação (m; `RT_ORIGIN_OFFSET_MAX_M`).
const RT_ORIGIN_OFFSET_MAX_M: f32 = 0.01;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — teto do `tan θ` no deslocamento da origem (`RT_SLOPE_TAN_MAX`).
const RT_SLOPE_TAN_MAX: f32 = 64.0;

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

struct RtLightParams {
    // x: camadas de máscara a processar; y: largura; z: altura; w: amostras de penumbra (1 = dura ou temporal).
    counts: vec4<u32>,
    // x: deslocamento base da normal (m); y: por |p| (m/m); z: por |z_view|; w: t_min base (m).
    offsets: vec4<f32>,
    // x: t_min por |z_view|; y: raio da fonte para a penumbra (m); z: índice temporal do quadro (0 = determinístico); w: 0.
    ray: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var<uniform> lt: RtLightParams;
@group(1) @binding(1) var gbuffer_depth: texture_depth_2d;
// Normal geométrica octaédrica (mesma codificação do GBuffer v2).
@group(1) @binding(2) var gbuffer_geom_normal: texture_2d<f32>;
// Normal de sombreamento (a do `fs_direct`): decide se o pixel pode receber a luz.
@group(1) @binding(3) var gbuffer_normal_rough: texture_2d<f32>;
@group(1) @binding(4) var<storage, read> nodes: array<Node>;
@group(1) @binding(5) var<storage, read> tris: array<Tri>;
// Luzes com `castShadow`, na ordem das camadas (`info.y`): o índice aqui É o índice da camada.
@group(1) @binding(6) var<storage, read> shadow_lights: array<GpuLight>;
// Máscara de visibilidade por luz: uma camada por luz com sombra.
@group(1) @binding(7) var light_mask: texture_storage_2d_array<r32float, write>;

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
    // O GBuffer foi rasterizado com a projeção deslocada pelo jitter do TAA; tirar o jitter do NDC
    // devolve o ponto que a profundidade realmente mediu (mesma conta da sombra do Sol).
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

// Semente fixa por pixel (sem tempo nem quadro), igual à da sombra do Sol.
fn pixel_hash(p: vec2<u32>) -> f32 {
    var h = p.x * 374761393u + p.y * 668265263u;
    h = (h ^ (h >> 13u)) * 1274126177u;
    h = h ^ (h >> 16u);
    return f32(h) * (1.0 / 4294967296.0);
}

// Ruído de gradiente intercalado (Jimenez) com sequência R2 temporal para TAA limpo sem aglomerados.
fn interleaved_gradient_noise(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

fn temporal_hash(p: vec2<u32>, n: u32) -> vec2<f32> {
    let q = vec2<f32>(p);
    let base = vec2<f32>(interleaved_gradient_noise(q), interleaved_gradient_noise(q.yx + vec2<f32>(37.0, 91.0)));
    return fract(base + f32(n % 65536u) * vec2<f32>(0.7548776662, 0.5698402910));
}

// `tan θ` da normal geométrica à luz, limitado (`rt_shadow.wgsl::grazing_slope_tan`).
fn grazing_slope_tan(n_dot_l: f32) -> f32 {
    let c = clamp(n_dot_l, 0.0, 1.0);
    return min(sqrt(max(1.0 - c * c, 0.0)) / max(c, 1e-3), RT_SLOPE_TAN_MAX);
}

// Base ortonormal do eixo; mesma escolha de `up` da sombra do Sol.
fn tangent_basis(axis: vec3<f32>) -> mat3x3<f32> {
    var up = vec3<f32>(0.0, 0.0, 1.0);
    if (abs(axis.z) >= 0.999) {
        up = vec3<f32>(1.0, 0.0, 0.0);
    }
    let t = normalize(cross(up, axis));
    let b = cross(axis, t);
    return mat3x3<f32>(t, b, axis);
}

// Ponto emissor `i` de `n` sobre um disco de raio `radius` perpendicular à direção da luz.
// Com `n <= 1` e `frame_idx == 0` devolve o centro exato (determinístico). Com `frame_idx > 0`
// e `radius > 0` estratifica sobre o disco com rotação temporal para convergir no TAA.
fn light_sample(basis: mat3x3<f32>, center: vec3<f32>, radius: f32, i: u32, n: u32, jitter: vec2<f32>, frame_idx: u32) -> vec3<f32> {
    if (!(radius > 0.0) || (n <= 1u && frame_idx == 0u)) {
        return center;
    }
    let r = radius * sqrt((f32(i) + jitter.x) / f32(max(n, 1u)));
    let phi = jitter.y * TAU + GOLDEN_ANGLE_RAD * f32(i);
    return center + basis[0] * (cos(phi) * r) + basis[1] * (sin(phi) * r);
}

// `true` se algum triângulo do BVH bloqueia o segmento da origem até a luz.
fn occluded(origin: vec3<f32>, light_pos: vec3<f32>, t_min: f32) -> bool {
    let to_light = light_pos - origin;
    let dist = length(to_light);
    if (!(dist > t_min)) {
        return false;
    }
    let dir = to_light / dist;
    // A parede atrás da luz fica fora do segmento: o raio para em `dist − t_min`.
    let limit = dist - t_min;
    let res = traverse(origin, dir, t_min, limit, true);
    return res.hit.prim != SHADOW_MISS;
}

// Fração de amostras do disco emissor visíveis do ponto (1 = sem oclusão).
fn light_visibility(origin: vec3<f32>, center: vec3<f32>, samples: u32, radius: f32, pixel: vec2<u32>, frame_idx: u32, t_min: f32) -> f32 {
    let toward = normalize(center - origin);
    let basis = tangent_basis(toward);
    var jitter = vec2<f32>(0.5, pixel_hash(pixel));
    if (frame_idx > 0u) {
        // Descorrelaciona camadas distintas somando um pequeno deslocamento determinístico por pixel/quadro.
        jitter = temporal_hash(pixel, frame_idx);
    }
    var blocked = 0u;
    for (var i = 0u; i < samples; i = i + 1u) {
        let sample_pos = light_sample(basis, center, radius, i, samples, jitter, frame_idx);
        if (occluded(origin, sample_pos, t_min)) {
            blocked = blocked + 1u;
        }
    }
    return 1.0 - f32(blocked) / f32(max(samples, 1u));
}

@compute @workgroup_size(8, 8)
fn light_shadow_main(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= lt.counts.y || gid.y >= lt.counts.z || gid.z >= lt.counts.x) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let layer = gid.z;
    let light = shadow_lights[layer];
    let center = light.pos_range.xyz;
    let pixel = vec2<f32>(gid.xy) + vec2<f32>(0.5, 0.5);
    let depth = textureLoad(gbuffer_depth, coord, 0);
    var visible = 1.0;
    if (depth > 0.0) {
        let p = world_from_depth(pixel, depth);
        let to_light = center - p;
        let dist2 = dot(to_light, to_light);
        let intensity = light.color_int.w;
        let range_m = select(derived_range(intensity), light.pos_range.w, light.pos_range.w > 0.0);
        if (intensity > 0.0 && dist2 > 0.0 && dist2 < range_m * range_m) {
            let dist = sqrt(dist2);
            let l = to_light / dist;
            var in_cone = true;
            if ((light.info.x & LIGHT_FLAG_SPOT) != 0u) {
                in_cone = dot(light.dir_cone.xyz, -l) > light.dir_cone.w;
            }
            if (in_cone) {
                let shade_n = normalize(textureLoad(gbuffer_normal_rough, coord, 0).xyz);
                let geom_n = oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
                let geom_cos = dot(geom_n, l);
                // Sem N·L ou quando a face geométrica vista está de costas para a luz (gate W63): pula BVH.
                if (dot(shade_n, l) > 0.0 && geom_cos > 0.0) {
                    let z_view = abs(linear_depth(depth));
                    let slope_excess = max(grazing_slope_tan(geom_cos) - 1.0, 0.0);
                    let base_offset = lt.offsets.x + length(p) * lt.offsets.y + z_view * lt.offsets.z;
                    let offset = min(base_offset * (1.0 + slope_excess), RT_ORIGIN_OFFSET_MAX_M);
                    let origin = p + geom_n * offset;
                    let t_min = lt.offsets.w + z_view * lt.ray.x;
                    let eff_radius = min(lt.ray.y, dist * 0.45);
                    let frame_idx = u32(max(lt.ray.z, 0.0));
                    visible = light_visibility(origin, center, max(lt.counts.w, 1u), eff_radius, gid.xy + vec2<u32>(layer * 17u, layer * 31u), frame_idx, t_min);
                }
            }
        }
    }
    textureStore(light_mask, coord, layer, vec4<f32>(visible, 0.0, 0.0, 0.0));
}
