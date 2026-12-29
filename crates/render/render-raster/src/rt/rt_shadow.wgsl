// F4.3: sombra do sol por raio (RT) por pixel. Entry point `shadow_main`; o núcleo da travessia
// (`traverse`, `safe_inv`) vem de `rt_core.wgsl`, concatenado antes deste arquivo em `shadow_pass.rs`.
// Saída: visibilidade em [0, 1] (fração de raios do cone solar não ocluídos), uma por pixel.
// spec: SPEC-GI-RT-SOMBRAS §1.5 e §7.4 — cone uniforme em ângulo sólido, any-hit, origem deslocada pela
// normal geométrica; a sombra híbrida (`min(RT, CSM)`) é aplicada no `fs_direct` (`screen.wgsl`).

const TAU: f32 = 6.283185307179586;
const PI: f32 = 3.141592653589793;
const SHADOW_MISS: u32 = 0xffffffffu;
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

struct RtParams {
    // AABB da cena inteira (casters e receptores), em mundo.
    scene_min: vec4<f32>,
    scene_max: vec4<f32>,
    // xyz: eixo do sol (unitário, aponta para o sol); w: cos do meio-ângulo do cone.
    sun_axis: vec4<f32>,
    // x: raios por pixel; y: largura; z: altura; w: índice temporal do quadro (0 = determinístico;
    // n > 0 sorteia as direções do cone por (pixel, n) para o TAA acumular uma penumbra suave).
    counts: vec4<u32>,
    // x: deslocamento base da normal (m); y: por |p| (m/m); z: por |z_view|; w: t_min base (m).
    offsets: vec4<f32>,
    // x: t_min por |z_view|; yzw: 0.
    ray: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var<uniform> rt: RtParams;
@group(1) @binding(1) var gbuffer_depth: texture_depth_2d;
// Normal geométrica octaédrica (mesma codificação do GBuffer v2).
@group(1) @binding(2) var gbuffer_geom_normal: texture_2d<f32>;
@group(1) @binding(3) var<storage, read> nodes: array<Node>;
@group(1) @binding(4) var<storage, read> tris: array<Tri>;
@group(1) @binding(5) var visibility: texture_storage_2d<r32float, write>;
// Normal de sombreamento (a mesma do `fs_direct`): só ela decide se o pixel recebe sol.
@group(1) @binding(6) var gbuffer_normal_rough: texture_2d<f32>;

struct TlasParams {
    instance_count: u32,
    tlas_node_count: u32,
    static_alpha_offset: u32,
    static_alpha_count: u32,
};

struct TlasInstance {
    inv_model: mat4x4<f32>,
    model: mat4x4<f32>,
    tint_flags: vec4<f32>,
    offsets: vec4<u32>,
};

struct TriAlphaUv {
    uv0: vec2<f32>,
    uv1: vec2<f32>,
    uv2: vec2<f32>,
    layer_cutoff: vec2<f32>,
};

@group(2) @binding(0) var<uniform> tlas_params: TlasParams;
@group(2) @binding(1) var<storage, read> veg_nodes: array<Node>;
@group(2) @binding(2) var<storage, read> tlas_instances: array<TlasInstance>;
@group(2) @binding(3) var<storage, read> blas_tris: array<Tri>;
@group(2) @binding(4) var<storage, read> alpha_uvs: array<TriAlphaUv>;
@group(2) @binding(5) var alpha_atlas: texture_2d_array<f32>;
@group(2) @binding(6) var alpha_sampler: sampler;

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
    // O GBuffer foi rasterizado com a projeção deslocada pelo jitter do TAA (`view_proj`), mas
    // `inv_view_proj` é o inverso da projeção sem jitter: tirar o jitter do NDC devolve o ponto que a
    // profundidade realmente mediu. Sem isto o ponto sai do plano (no chão, a metros) e a sombra
    // própria (RT/CSM) e o AO piscam por quadro.
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

// Mesmo hash de `pixel_hash` em `screen.wgsl`: semente fixa por pixel (sem tempo nem frame).
fn pixel_hash(p: vec2<u32>) -> f32 {
    var h = p.x * 374761393u + p.y * 668265263u;
    h = (h ^ (h >> 13u)) * 1274126177u;
    h = h ^ (h >> 16u);
    return f32(h) * (1.0 / 4294967296.0);
}

// Direção `i` do cone. N = 1: o eixo do sol. N par: as amostras vêm em pares de φ opostos (φ e φ+π)
// com o mesmo z; z é estratificado uniforme em cos θ (= uniforme em ângulo sólido). Com pares
// simétricos a soma das componentes transversais é exatamente zero: a média das direções é o eixo.
// Os eixos dos pares ficam espaçados de π/pairs (não 2π/pairs), senão o par seguinte repetiria o
// anterior e N = 4/8 lançaria só 2/4 direções distintas. Ímpar: a amostra extra fica no eixo.
fn cone_direction(i: u32, n: u32, rot: f32, jitter: vec2<f32>, axis: vec3<f32>, t: vec3<f32>, b: vec3<f32>, cos_max: f32) -> vec3<f32> {
    let paired = n - (n % 2u);
    if (i >= paired) {
        // Amostra extra (N ímpar). Determinístico: o eixo (a média das direções continua no eixo).
        // Temporal: direção sorteada no cone, uniforme em ângulo sólido; com N = 1 é a única amostra e
        // o TAA acumula o cone inteiro ao longo dos quadros.
        if (rt.counts.w == 0u) {
            return axis;
        }
        let z1 = cos_max + jitter.x * (1.0 - cos_max);
        let r1 = sqrt(max(1.0 - z1 * z1, 0.0));
        let phi1 = jitter.y * TAU;
        return axis * z1 + (t * cos(phi1) + b * sin(phi1)) * r1;
    }
    let pairs = max(paired / 2u, 1u);
    let m = i / 2u;
    let side = f32(i & 1u);
    // Temporal: o ponto de cada estrato é sorteado (0,5 = centro, o caso determinístico).
    let xi = (f32(m) + select(0.5, jitter.x, rt.counts.w != 0u)) / f32(pairs);
    let z = cos_max + xi * (1.0 - cos_max);
    let r = sqrt(max(1.0 - z * z, 0.0));
    let phi = rot + PI * f32(m) / f32(pairs) + PI * side;
    return axis * z + (t * cos(phi) + b * sin(phi)) * r;
}

// Ruído de gradiente intercalado (Jimenez): em [0, 1), com espectro azulado no espaço (vizinhos
// quase descorrelacionados em baixa frequência), o que o filtro bilateral de `fs_direct` resolve melhor
// que ruído branco.
fn interleaved_gradient_noise(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

// Dois números em [0, 1) por (pixel, quadro). spec: SPEC-GI-RT-SOMBRAS §7.4 — amostragem estocástica
// de baixa discrepância: base espacial (ruído de gradiente intercalado, duas fases) somada a uma
// sequência R2 no índice do quadro (constantes de plástico), então ao longo dos quadros cada pixel
// percorre o quadrado unitário de forma equidistribuída (a penumbra converge no TAA mais rápido que
// com hash branco) e no espaço o padrão não forma grão de ruído branco.
fn temporal_hash(p: vec2<u32>, n: u32) -> vec2<f32> {
    let q = vec2<f32>(p);
    let base = vec2<f32>(interleaved_gradient_noise(q), interleaved_gradient_noise(q.yx + vec2<f32>(37.0, 91.0)));
    return fract(base + f32(n % 65536u) * vec2<f32>(0.7548776662, 0.5698402910));
}

// `tan θ` da normal geométrica ao sol, limitado (mesmo modelo de `screen.wgsl::shadow_slope_tan`).
fn grazing_slope_tan(n_dot_l: f32) -> f32 {
    let c = clamp(n_dot_l, 0.0, 1.0);
    return min(sqrt(max(1.0 - c * c, 0.0)) / max(c, 1e-3), RT_SLOPE_TAN_MAX);
}

// Saída da caixa da cena ao longo do raio: `t_max` de cada raio de sombra.
fn scene_exit(origin: vec3<f32>, dir: vec3<f32>) -> f32 {
    let inv = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    let t1 = (rt.scene_min.xyz - origin) * inv;
    let t2 = (rt.scene_max.xyz - origin) * inv;
    let far = max(t1, t2);
    return min(min(far.x, far.y), far.z);
}

fn alpha_passes(rec: TriAlphaUv, u: f32, v: f32) -> bool {
    if (rec.layer_cutoff.x < 0.0) {
        return true;
    }
    let w = 1.0 - u - v;
    let uv = rec.uv0 * w + rec.uv1 * u + rec.uv2 * v;
    let a = textureSampleLevel(alpha_atlas, alpha_sampler, uv, i32(round(rec.layer_cutoff.x)), 0.0).a;
    return a >= rec.layer_cutoff.y;
}

fn static_shadow_hit(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
    if (tlas_params.static_alpha_count == 0u) {
        let res = traverse(origin, dir, t_min, max_t, true);
        return res.hit.prim != SHADOW_MISS;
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
                    if (tri.prim >= tlas_params.static_alpha_count || alpha_passes(alpha_uvs[tlas_params.static_alpha_offset + tri.prim], h.y, h.z)) {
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

fn blas_shadow_hit(node_off: u32, tri_off: u32, alpha_off: u32, origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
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
                let tri = blas_tris[tri_off + index + i];
                let h = tri_hit(tri, origin, dir, t_min, max_t);
                if (h.x >= 0.0 && alpha_passes(alpha_uvs[alpha_off + tri.prim], h.y, h.z)) {
                    return true;
                }
            }
            continue;
        }
        let node = veg_nodes[node_off + index];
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

fn tlas_shadow_hit(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
    if (tlas_params.instance_count == 0u || tlas_params.tlas_node_count == 0u) {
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
                let inst = tlas_instances[index + i];
                let lo = (inst.inv_model * vec4<f32>(origin, 1.0)).xyz;
                let ld = (inst.inv_model * vec4<f32>(dir, 0.0)).xyz;
                if (blas_shadow_hit(inst.offsets.x, inst.offsets.y, inst.offsets.w, lo, ld, t_min, max_t)) {
                    return true;
                }
            }
            continue;
        }
        let node = veg_nodes[index];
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

// Fração de raios do cone não ocluídos (any-hit até a saída da cena).
fn cone_visibility(origin: vec3<f32>, axis: vec3<f32>, t_min: f32, pixel: vec2<u32>) -> f32 {
    let samples = rt.counts.x;
    let cos_max = rt.sun_axis.w;
    var up = vec3<f32>(0.0, 0.0, 1.0);
    if (abs(axis.z) >= 0.999) {
        up = vec3<f32>(1.0, 0.0, 0.0);
    }
    let t = normalize(cross(up, axis));
    let b = cross(axis, t);
    var rot = pixel_hash(pixel) * TAU;
    var jitter = vec2<f32>(0.5, 0.5);
    if (rt.counts.w != 0u) {
        jitter = temporal_hash(pixel, rt.counts.w);
        rot = jitter.y * TAU;
    }
    var blocked = 0u;
    for (var i = 0u; i < samples; i = i + 1u) {
        let dir = cone_direction(i, samples, rot, jitter, axis, t, b, cos_max);
        let exit = scene_exit(origin, dir);
        if (exit > t_min) {
            if (static_shadow_hit(origin, dir, t_min, exit) || tlas_shadow_hit(origin, dir, t_min, exit)) {
                blocked = blocked + 1u;
            }
        }
    }
    return 1.0 - f32(blocked) / f32(max(samples, 1u));
}

@compute @workgroup_size(8, 8)
fn shadow_main(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= rt.counts.y || gid.y >= rt.counts.z) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let pixel = vec2<f32>(gid.xy) + vec2<f32>(0.5, 0.5);
    let depth = textureLoad(gbuffer_depth, coord, 0);
    var visible = 1.0;
    let sun = normalize(rt.sun_axis.xyz);
    if (depth > 0.0) {
        let shade_n = normalize(textureLoad(gbuffer_normal_rough, coord, 0).xyz);
        // W63: o gate geométrico da CSM vale também aqui — normal facetada virada para a câmera e para
        // o sol; se ela aponta para longe do sol, a face vista é o lado de trás e não lança raio.
        let geom_view = oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
        let geom_sun_cos = dot(geom_view, sun);
        // Sem luz direta pela normal de sombreamento o `fs_direct` zera o termo do sol: não há raio.
        if (dot(shade_n, sun) > 0.0 && geom_sun_cos > 0.0) {
            // Origem deslocada pela normal facetada, virada para o sol (bias por normal, como na CSM).
            let n = geom_view;
            let p = world_from_depth(pixel, depth);
            let z_view = abs(linear_depth(depth));
            // Deslocamento da origem proporcional à inclinação: numa face quase paralela ao sol o raio
            // anda junto da superfície e qualquer ondulação de milímetros o faria acertar o próprio
            // material (auto-sombreamento pontilhado). Acima de 45° a origem sobe, limitada em metros
            // para preservar o contato da sombra (ficha W25b).
            let slope_excess = max(grazing_slope_tan(dot(n, sun)) - 1.0, 0.0);
            let base_offset = rt.offsets.x + length(p) * rt.offsets.y + z_view * rt.offsets.z;
            let offset = min(base_offset * (1.0 + slope_excess), RT_ORIGIN_OFFSET_MAX_M);
            let origin = p + n * offset;
            let t_min = rt.offsets.w + z_view * rt.ray.x;
            visible = cone_visibility(origin, sun, t_min, gid.xy);
        }
    }
    textureStore(visibility, coord, vec4<f32>(visible, 0.0, 0.0, 0.0));
}
