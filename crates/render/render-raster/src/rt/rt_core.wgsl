// F4.1/F4.2/F4.3: núcleo da travessia BVH2 em compute (SWRT), compartilhado pelos entry points
// `main` (`rt_traverse.wgsl`, closest/any-hit em lote) e `shadow_main` (`rt_shadow.wgsl`, sombra do sol).
// Este arquivo não declara bindings: quem o concatena declara `nodes` e `tris` (`array<Node>`, `array<Tri>`).
// spec: SPEC-GI-RT-SOMBRAS §3.2 — dois AABBs por nó, pilha local por invocação, filho mais próximo primeiro.
// O layout dos structs espelha bit a bit `bvh_gpu.rs` (`GpuNode` 64 B, `GpuTri` 48 B, `GpuRay` 32 B, `GpuHit` 16 B).

// Strides em bytes; o teste de layout compara estas constantes com `size_of` do host.
const NODE_STRIDE_BYTES: u32 = 64u;
const TRI_STRIDE_BYTES: u32 = 48u;
const RAY_STRIDE_BYTES: u32 = 32u;
const HIT_STRIDE_BYTES: u32 = 16u;

// spec: SPEC-GI-RT-SOMBRAS §3.2 — profundidade máxima da pilha local (altura do BVH + margem; o host recusa BVH mais fundo).
const STACK_SIZE: u32 = 64u;
// Entrada da pilha: contagem de triângulos nos 3 bits altos (0 = nó interno) e índice nos 29 baixos.
const ENTRY_INDEX_MASK: u32 = 0x1fffffffu;
const ENTRY_COUNT_SHIFT: u32 = 29u;
// prim_id de miss.
const MISS: u32 = 0xffffffffu;
// spec: SPEC-GI-RT-SOMBRAS §3.2 — `invDir` protegido: |d| < 1e-5 vira 1e-5 com o sinal de d.
const SLAB_DIR_EPSILON: f32 = 1e-5;
// fonte: Möller–Trumbore; |det| ≤ 1e-9 é triângulo degenerado/coplanar ao raio (mesmo valor do oráculo em CPU).
const DET_EPSILON: f32 = 1e-9;

struct Node {
    left_min: vec3<f32>,
    left_child: u32,
    left_max: vec3<f32>,
    left_count: u32,
    right_min: vec3<f32>,
    right_child: u32,
    right_max: vec3<f32>,
    right_count: u32,
}

struct Tri {
    v0: vec3<f32>,
    prim: u32,
    e1: vec3<f32>,
    pad1: u32,
    e2: vec3<f32>,
    pad2: u32,
}

// Resultado de um raio: `prim == MISS` é miss (e `t == t_max`). Mesmo layout de `GpuHit`.
struct Hit {
    t: f32,
    prim: u32,
    u: f32,
    v: f32,
}

// Hit mais os nós visitados (contador de custo, válido só se o chamador o pedir).
struct Traversal {
    hit: Hit,
    visited: u32,
}

fn safe_inv(d: f32) -> f32 {
    if (abs(d) < SLAB_DIR_EPSILON) {
        return 1.0 / select(-SLAB_DIR_EPSILON, SLAB_DIR_EPSILON, d >= 0.0);
    }
    return 1.0 / d;
}

// Entrada do raio na caixa (>= 0) ou -1 se erra / está além de `limit`.
fn slab(bmin: vec3<f32>, bmax: vec3<f32>, origin: vec3<f32>, inv_dir: vec3<f32>, limit: f32) -> f32 {
    let t1 = (bmin - origin) * inv_dir;
    let t2 = (bmax - origin) * inv_dir;
    let lo = min(t1, t2);
    let hi = max(t1, t2);
    let t_near = max(max(max(lo.x, lo.y), lo.z), 0.0);
    let t_far = min(min(min(hi.x, hi.y), hi.z), limit);
    if (t_near > t_far) {
        return -1.0;
    }
    return t_near;
}

// Möller–Trumbore de dupla face com arestas pré-computadas. `.x = t` (negativo = miss).
fn tri_hit(tri: Tri, origin: vec3<f32>, dir: vec3<f32>, t_min: f32, limit: f32) -> vec3<f32> {
    let pvec = cross(dir, tri.e2);
    let det = dot(tri.e1, pvec);
    if (abs(det) <= DET_EPSILON) {
        return vec3<f32>(-1.0, 0.0, 0.0);
    }
    let inv_det = 1.0 / det;
    let tvec = origin - tri.v0;
    let u = dot(tvec, pvec) * inv_det;
    if (u < 0.0 || u > 1.0) {
        return vec3<f32>(-1.0, 0.0, 0.0);
    }
    let qvec = cross(tvec, tri.e1);
    let v = dot(dir, qvec) * inv_det;
    if (v < 0.0 || u + v > 1.0) {
        return vec3<f32>(-1.0, 0.0, 0.0);
    }
    let t = dot(tri.e2, qvec) * inv_det;
    if (t > t_min && t <= limit) {
        return vec3<f32>(t, u, v);
    }
    return vec3<f32>(-1.0, 0.0, 0.0);
}

// Travessia de um raio em `nodes`/`tris`. `any_hit` para na primeira interseção em (t_min, t_max].
fn traverse(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, t_max: f32, any_hit: bool) -> Traversal {
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));

    var stack: array<u32, 64>;
    var sp: u32 = 1u;
    stack[0] = 0u;
    var best_t = t_max;
    var best_prim = MISS;
    var best_u = 0.0;
    var best_v = 0.0;
    var visited: u32 = 0u;
    var done = false;

    while (sp > 0u && !done) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;

        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = tris[index + i];
                let h = tri_hit(tri, origin, dir, t_min, best_t);
                if (h.x >= 0.0) {
                    // Empate exato de t: vence o menor prim_id (igual ao oráculo em CPU).
                    if (best_prim == MISS || h.x < best_t || (h.x == best_t && tri.prim < best_prim)) {
                        best_t = h.x;
                        best_prim = tri.prim;
                        best_u = h.y;
                        best_v = h.z;
                    }
                    if (any_hit) {
                        done = true;
                        break;
                    }
                }
            }
            continue;
        }

        let node = nodes[index];
        visited = visited + 1u;
        let near_l = slab(node.left_min, node.left_max, origin, inv_dir, best_t);
        var near_r = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            near_r = slab(node.right_min, node.right_max, origin, inv_dir, best_t);
        }
        let entry_l = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let entry_r = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;

        if (near_l >= 0.0 && near_r >= 0.0) {
            // Empilha o mais distante primeiro para entrar no mais próximo.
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

    return Traversal(Hit(best_t, best_prim, best_u, best_v), visited);
}
