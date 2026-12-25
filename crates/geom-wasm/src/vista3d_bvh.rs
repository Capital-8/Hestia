//! BVH de triângulos e linhas ocultas da vista 3D vetorial na prancha.
//!
//! Espelha `packages/render/src/model3d/triBvh.ts` e `packages/render/src/sheet/vista3d.ts`
//! com duas otimizações seguras:
//! 1. Deduplicação numérica das arestas em tabela aberta sem strings.
//! 2. Teste de visibilidade `any_hit` (saída antecipada no primeiro triângulo atingido),
//!    matematicamente equivalente a `raycastTriBvh(..., DoubleSide) === null`.
//!
//! As funções públicas `#[no_mangle] pub extern "C"` seguem o mesmo padrão de memória linear
//! de `abi2.rs` (`abi2_alocar` / `abi2_liberar` para buffers de entrada) e expõem saída plana
//! em `f32` (`[x0, y0, x1, y1, ...]`).

use std::cell::RefCell;
use std::collections::HashMap;
use crate::vista3d_zbuf::ZBufConservador;

const LEAF: usize = 12;
const PASSO_MM: f64 = 0.35;

/// BVH plano de triângulos indexados (caixas em `f32` para menor pegada de memória e melhor cache).
pub struct TriBvh {
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
    pub order: Vec<u32>,
    /// 6 valores por nó: minx, miny, minz, maxx, maxy, maxz.
    pub bounds: Vec<f32>,
    pub left: Vec<i32>,
    pub right: Vec<i32>,
    pub first: Vec<u32>,
    pub count: Vec<u32>,
}

/// Cena preparada para geração de linhas ocultas: BVH + arestas deduplicadas.
pub struct CenaVista3d {
    pub bvh: TriBvh,
    /// Segmentos únicos `[ax, ay, az, bx, by, bz, ...]`.
    pub edges: Vec<f32>,
    pub arestas_entrada: usize,
    pub arestas_saida: usize,
    pub triangulos: usize,
}

/// Parâmetros de projeção e câmera para gerar linhas ocultas de uma viewport.
#[derive(Clone, Copy, Debug)]
pub struct ParamsVista3d {
    /// Matriz `viewProj` coluna-maior (16 floats).
    pub view_proj: [f64; 16],
    /// Matriz `view` (`matrixWorldInverse`) coluna-maior (16 floats).
    pub view: [f64; 16],
    /// Posição da câmera no mundo (usada em perspectiva).
    pub cam_pos: [f64; 3],
    /// Direção do ponto para a câmera (usada em ortogonal).
    pub dir_para_cam: [f64; 3],
    pub perspectiva: bool,
    pub eps_perto: f64,
    pub bias: f64,
    pub raio_max: f64,
    pub vp_x: f64,
    pub vp_y: f64,
    pub vp_w: f64,
    pub vp_h: f64,
}

thread_local! {
    static CENAS: RefCell<HashMap<u32, CenaVista3d>> = RefCell::new(HashMap::new());
    static PROX_HANDLE: RefCell<u32> = const { RefCell::new(1) };
    static SAIDA_SEGS: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
    static SAIDA_RAYCAST_DIST: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
    static SAIDA_RAYCAST_FACE: RefCell<Vec<i32>> = const { RefCell::new(Vec::new()) };
}

fn construir_no(
    bvh: &mut TriBvh,
    centroids: &[f32],
    tri_bounds: &[f32],
    start: usize,
    end: usize,
) -> i32 {
    let node = bvh.left.len() as i32;
    bvh.left.push(-1);
    bvh.right.push(-1);
    bvh.first.push(0);
    bvh.count.push(0);
    bvh.bounds.extend_from_slice(&[0.0; 6]);

    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut min_z = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut max_z = f32::NEG_INFINITY;
    let mut c_min_x = f32::INFINITY;
    let mut c_min_y = f32::INFINITY;
    let mut c_min_z = f32::INFINITY;
    let mut c_max_x = f32::NEG_INFINITY;
    let mut c_max_y = f32::NEG_INFINITY;
    let mut c_max_z = f32::NEG_INFINITY;

    for i in start..end {
        let t = bvh.order[i] as usize;
        let c = t * 3;
        let cx = centroids[c];
        let cy = centroids[c + 1];
        let cz = centroids[c + 2];
        if cx < c_min_x { c_min_x = cx; }
        if cy < c_min_y { c_min_y = cy; }
        if cz < c_min_z { c_min_z = cz; }
        if cx > c_max_x { c_max_x = cx; }
        if cy > c_max_y { c_max_y = cy; }
        if cz > c_max_z { c_max_z = cz; }

        let tb = t * 6;
        if tri_bounds[tb] < min_x { min_x = tri_bounds[tb]; }
        if tri_bounds[tb + 1] < min_y { min_y = tri_bounds[tb + 1]; }
        if tri_bounds[tb + 2] < min_z { min_z = tri_bounds[tb + 2]; }
        if tri_bounds[tb + 3] > max_x { max_x = tri_bounds[tb + 3]; }
        if tri_bounds[tb + 4] > max_y { max_y = tri_bounds[tb + 4]; }
        if tri_bounds[tb + 5] > max_z { max_z = tri_bounds[tb + 5]; }
    }

    let b = node as usize * 6;
    bvh.bounds[b] = min_x;
    bvh.bounds[b + 1] = min_y;
    bvh.bounds[b + 2] = min_z;
    bvh.bounds[b + 3] = max_x;
    bvh.bounds[b + 4] = max_y;
    bvh.bounds[b + 5] = max_z;

    if end - start <= LEAF {
        bvh.first[node as usize] = start as u32;
        bvh.count[node as usize] = (end - start) as u32;
        return node;
    }

    let sx = c_max_x - c_min_x;
    let sy = c_max_y - c_min_y;
    let sz = c_max_z - c_min_z;
    let axis = if sx >= sy && sx >= sz { 0 } else if sy >= sz { 1 } else { 2 };
    let mid_val = if axis == 0 {
        0.5 * (c_min_x + c_max_x)
    } else if axis == 1 {
        0.5 * (c_min_y + c_max_y)
    } else {
        0.5 * (c_min_z + c_max_z)
    };
    let mut mid = {
        let slice = &mut bvh.order[start..end];
        let mut i = 0usize;
        let mut j = slice.len();
        while i < j {
            let c = centroids[slice[i] as usize * 3 + axis];
            if c < mid_val {
                i += 1;
            } else {
                j -= 1;
                slice.swap(i, j);
            }
        }
        start + i
    };
    if mid == start || mid == end {
        mid = (start + end) >> 1;
        let local_mid = mid - start;
        let slice = &mut bvh.order[start..end];
        slice.select_nth_unstable_by(local_mid, |&a, &b| {
            centroids[a as usize * 3 + axis].total_cmp(&centroids[b as usize * 3 + axis])
        });
    }

    let l = construir_no(bvh, centroids, tri_bounds, start, mid);
    let r = construir_no(bvh, centroids, tri_bounds, mid, end);
    bvh.left[node as usize] = l;
    bvh.right[node as usize] = r;
    node
}

/// Constrói o BVH a partir de posições (`x,y,z`) e índices de triângulos.
pub fn construir_bvh(positions: Vec<f32>, indices: Vec<u32>) -> TriBvh {
    let n_verts = positions.len() / 3;
    let tris = indices.len() / 3;
    let mut order = Vec::with_capacity(tris);
    let mut centroids = vec![0.0f32; tris * 3];
    let mut tri_bounds = vec![0.0f32; tris * 6];
    for t in 0..tris {
        let ia = indices[t * 3] as usize;
        let ib = indices[t * 3 + 1] as usize;
        let ic = indices[t * 3 + 2] as usize;
        if ia >= n_verts || ib >= n_verts || ic >= n_verts {
            continue;
        }
        order.push(t as u32);
        let a = ia * 3;
        let b = ib * 3;
        let c = ic * 3;
        let ax = positions[a]; let ay = positions[a + 1]; let az = positions[a + 2];
        let bx = positions[b]; let by = positions[b + 1]; let bz = positions[b + 2];
        let cx = positions[c]; let cy = positions[c + 1]; let cz = positions[c + 2];
        let co = t * 3;
        centroids[co] = (ax + bx + cx) / 3.0;
        centroids[co + 1] = (ay + by + cy) / 3.0;
        centroids[co + 2] = (az + bz + cz) / 3.0;
        let bo = t * 6;
        tri_bounds[bo] = ax.min(bx).min(cx);
        tri_bounds[bo + 1] = ay.min(by).min(cy);
        tri_bounds[bo + 2] = az.min(bz).min(cz);
        tri_bounds[bo + 3] = ax.max(bx).max(cx);
        tri_bounds[bo + 4] = ay.max(by).max(cy);
        tri_bounds[bo + 5] = az.max(bz).max(cz);
    }
    let validos = order.len();
    let est_nodes = (validos / 4).max(16);
    let mut bvh = TriBvh {
        positions,
        indices,
        order,
        bounds: Vec::with_capacity(est_nodes * 6),
        left: Vec::with_capacity(est_nodes),
        right: Vec::with_capacity(est_nodes),
        first: Vec::with_capacity(est_nodes),
        count: Vec::with_capacity(est_nodes),
    };
    if validos > 0 {
        construir_no(&mut bvh, &centroids, &tri_bounds, 0, validos);
    }
    bvh
}

#[inline(always)]
pub(crate) fn hit_box_inv(
    bounds: &[f32],
    node: usize,
    ox: f64,
    oy: f64,
    oz: f64,
    inv_dx: f64,
    inv_dy: f64,
    inv_dz: f64,
    zero_x: bool,
    zero_y: bool,
    zero_z: bool,
    max_dist: f64,
) -> f64 {
    let b = node * 6;
    let mut tmin = 0.0f64;
    let mut tmax = max_dist;
    if zero_x {
        if ox < bounds[b] as f64 || ox > bounds[b + 3] as f64 {
            return f64::INFINITY;
        }
    } else {
        let mut t1 = (bounds[b] as f64 - ox) * inv_dx;
        let mut t2 = (bounds[b + 3] as f64 - ox) * inv_dx;
        if t1 > t2 { std::mem::swap(&mut t1, &mut t2); }
        if t1 > tmin { tmin = t1; }
        if t2 < tmax { tmax = t2; }
        if tmin > tmax { return f64::INFINITY; }
    }
    if zero_y {
        if oy < bounds[b + 1] as f64 || oy > bounds[b + 4] as f64 {
            return f64::INFINITY;
        }
    } else {
        let mut t1 = (bounds[b + 1] as f64 - oy) * inv_dy;
        let mut t2 = (bounds[b + 4] as f64 - oy) * inv_dy;
        if t1 > t2 { std::mem::swap(&mut t1, &mut t2); }
        if t1 > tmin { tmin = t1; }
        if t2 < tmax { tmax = t2; }
        if tmin > tmax { return f64::INFINITY; }
    }
    if zero_z {
        if oz < bounds[b + 2] as f64 || oz > bounds[b + 5] as f64 {
            return f64::INFINITY;
        }
    } else {
        let mut t1 = (bounds[b + 2] as f64 - oz) * inv_dz;
        let mut t2 = (bounds[b + 5] as f64 - oz) * inv_dz;
        if t1 > t2 { std::mem::swap(&mut t1, &mut t2); }
        if t1 > tmin { tmin = t1; }
        if t2 < tmax { tmax = t2; }
        if tmin > tmax { return f64::INFINITY; }
    }
    tmin
}

#[inline(always)]
pub(crate) fn intersect_triangle_dist(
    pos: &[f32],
    idx: &[u32],
    t: usize,
    ox: f64,
    oy: f64,
    oz: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    max_dist: f64,
) -> Option<f64> {
    let ia = idx[t * 3] as usize * 3;
    let ib = idx[t * 3 + 1] as usize * 3;
    let ic = idx[t * 3 + 2] as usize * 3;
    let ax = pos[ia] as f64;
    let ay = pos[ia + 1] as f64;
    let az = pos[ia + 2] as f64;
    let e1x = pos[ib] as f64 - ax;
    let e1y = pos[ib + 1] as f64 - ay;
    let e1z = pos[ib + 2] as f64 - az;
    let e2x = pos[ic] as f64 - ax;
    let e2y = pos[ic + 1] as f64 - ay;
    let e2z = pos[ic + 2] as f64 - az;
    let px = dy * e2z - dz * e2y;
    let py = dz * e2x - dx * e2z;
    let pz = dx * e2y - dy * e2x;
    let det = e1x * px + e1y * py + e1z * pz;
    if det == 0.0 {
        return None;
    }
    let inv = 1.0 / det;
    let tx = ox - ax;
    let ty = oy - ay;
    let tz = oz - az;
    let u = (tx * px + ty * py + tz * pz) * inv;
    if u < 0.0 || u > 1.0 {
        return None;
    }
    let qx = ty * e1z - tz * e1y;
    let qy = tz * e1x - tx * e1z;
    let qz = tx * e1y - ty * e1x;
    let v = (dx * qx + dy * qy + dz * qz) * inv;
    if v < 0.0 || u + v > 1.0 {
        return None;
    }
    let dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if dist < 0.0 || dist > max_dist {
        return None;
    }
    Some(dist)
}

/// Retorna `true` se o raio atingir qualquer triângulo dentro de `[0, max_dist]` (saída antecipada).
#[inline]
pub fn raycast_any_hit(
    bvh: &TriBvh,
    ox: f64,
    oy: f64,
    oz: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    max_dist: f64,
) -> bool {
    let mut dica = None;
    raycast_any_hit_com_dica(bvh, ox, oy, oz, dx, dy, dz, max_dist, &mut dica)
}

/// Igual a `raycast_any_hit`, testando antes o último triângulo oclusor (`dica_tri`) para evitar travessias repetidas.
#[inline]
pub fn raycast_any_hit_com_dica(
    bvh: &TriBvh,
    ox: f64,
    oy: f64,
    oz: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    max_dist: f64,
    dica_tri: &mut Option<usize>,
) -> bool {
    if bvh.left.is_empty() || max_dist < 0.0 {
        return false;
    }
    if let Some(dt) = *dica_tri {
        if dt < bvh.indices.len() / 3
            && intersect_triangle_dist(&bvh.positions, &bvh.indices, dt, ox, oy, oz, dx, dy, dz, max_dist).is_some()
        {
            return true;
        }
    }
    let zero_x = dx == 0.0;
    let zero_y = dy == 0.0;
    let zero_z = dz == 0.0;
    let inv_dx = if zero_x { 0.0 } else { 1.0 / dx };
    let inv_dy = if zero_y { 0.0 } else { 1.0 / dy };
    let inv_dz = if zero_z { 0.0 } else { 1.0 / dz };
    if hit_box_inv(&bvh.bounds, 0, ox, oy, oz, inv_dx, inv_dy, inv_dz, zero_x, zero_y, zero_z, max_dist).is_infinite() {
        return false;
    }
    let mut stack = [0i32; 64];
    let mut sp = 1usize;
    while sp > 0 {
        sp -= 1;
        let node = stack[sp] as usize;
        let l = bvh.left[node];
        if l < 0 {
            let first = bvh.first[node] as usize;
            let count = bvh.count[node] as usize;
            for i in first..first + count {
                let t = bvh.order[i] as usize;
                if intersect_triangle_dist(&bvh.positions, &bvh.indices, t, ox, oy, oz, dx, dy, dz, max_dist).is_some() {
                    *dica_tri = Some(t);
                    return true;
                }
            }
            continue;
        }
        let r = bvh.right[node];
        let dl = hit_box_inv(&bvh.bounds, l as usize, ox, oy, oz, inv_dx, inv_dy, inv_dz, zero_x, zero_y, zero_z, max_dist);
        let dr = hit_box_inv(&bvh.bounds, r as usize, ox, oy, oz, inv_dx, inv_dy, inv_dz, zero_x, zero_y, zero_z, max_dist);
        if dl < dr {
            if dr.is_finite() && sp < 64 {
                stack[sp] = r;
                sp += 1;
            }
            if dl.is_finite() && sp < 64 {
                stack[sp] = l;
                sp += 1;
            }
        } else {
            if dl.is_finite() && sp < 64 {
                stack[sp] = l;
                sp += 1;
            }
            if dr.is_finite() && sp < 64 {
                stack[sp] = r;
                sp += 1;
            }
        }
    }
    false
}

/// Retorna `(distancia, face_index)` do triângulo mais próximo atingido dentro de `[0, max_dist]`.
pub fn raycast_closest(
    bvh: &TriBvh,
    ox: f64,
    oy: f64,
    oz: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    max_dist: f64,
) -> Option<(f64, i32)> {
    if bvh.left.is_empty() || max_dist < 0.0 {
        return None;
    }
    let mut best_t = max_dist;
    let mut best_face = -1i32;
    let zero_x = dx == 0.0;
    let zero_y = dy == 0.0;
    let zero_z = dz == 0.0;
    let inv_dx = if zero_x { 0.0 } else { 1.0 / dx };
    let inv_dy = if zero_y { 0.0 } else { 1.0 / dy };
    let inv_dz = if zero_z { 0.0 } else { 1.0 / dz };
    if hit_box_inv(&bvh.bounds, 0, ox, oy, oz, inv_dx, inv_dy, inv_dz, zero_x, zero_y, zero_z, best_t).is_infinite() {
        return None;
    }
    let mut stack = [0i32; 64];
    let mut sp = 1usize;
    while sp > 0 {
        sp -= 1;
        let node = stack[sp] as usize;
        if hit_box_inv(&bvh.bounds, node, ox, oy, oz, inv_dx, inv_dy, inv_dz, zero_x, zero_y, zero_z, best_t) >= best_t && best_face >= 0 {
            continue;
        }
        let l = bvh.left[node];
        if l < 0 {
            let first = bvh.first[node] as usize;
            let count = bvh.count[node] as usize;
            for i in first..first + count {
                let t = bvh.order[i] as usize;
                if let Some(d) = intersect_triangle_dist(&bvh.positions, &bvh.indices, t, ox, oy, oz, dx, dy, dz, best_t) {
                    if d < best_t || best_face < 0 {
                        best_t = d;
                        best_face = t as i32;
                    }
                }
            }
            continue;
        }
        let r = bvh.right[node];
        let dl = hit_box_inv(&bvh.bounds, l as usize, ox, oy, oz, inv_dx, inv_dy, inv_dz, zero_x, zero_y, zero_z, best_t);
        let dr = hit_box_inv(&bvh.bounds, r as usize, ox, oy, oz, inv_dx, inv_dy, inv_dz, zero_x, zero_y, zero_z, best_t);
        if dl < dr {
            if dr <= best_t && sp < 64 {
                stack[sp] = r;
                sp += 1;
            }
            if dl <= best_t && sp < 64 {
                stack[sp] = l;
                sp += 1;
            }
        } else {
            if dl <= best_t && sp < 64 {
                stack[sp] = l;
                sp += 1;
            }
            if dr <= best_t && sp < 64 {
                stack[sp] = r;
                sp += 1;
            }
        }
    }
    if best_face >= 0 {
        Some((best_t, best_face))
    } else {
        None
    }
}

#[inline(always)]
fn hash_ponto(x: i32, y: i32, z: i32) -> u32 {
    let h = x.wrapping_mul(0x8da6_b343u32 as i32)
        ^ y.wrapping_mul(0xd816_3841u32 as i32)
        ^ z.wrapping_mul(0xcb1a_b31fu32 as i32);
    let mut u = h as u32;
    u ^= u >> 16;
    u = u.wrapping_mul(0x7feb_352d);
    u ^= u >> 15;
    u = u.wrapping_mul(0x846c_a68b);
    u ^= u >> 16;
    u
}

/// Mesma quantização de `Math.round(v * 1e4)` do lado JS (half towards +inf).
#[inline(always)]
fn quant(v: f32) -> i32 {
    ((v as f64) * 1e4 + 0.5).floor() as i32
}

/// Deduplica arestas com tabela aberta numérica (idêntica a `prepararCena` em `vista3d.ts`).
pub fn deduplicar_arestas(entrada: &[f32]) -> (Vec<f32>, usize, usize) {
    let segmentos = entrada.len() / 6;
    if segmentos == 0 {
        return (Vec::new(), 0, 0);
    }
    let mut capacidade = 8usize;
    while capacidade < segmentos * 2 {
        capacidade <<= 1;
    }
    let mut tabela = vec![0u32; capacidade];
    let mut representantes = Vec::with_capacity(segmentos);
    for s in 0..segmentos {
        let i = s * 6;
        let ax = quant(entrada[i]);
        let ay = quant(entrada[i + 1]);
        let az = quant(entrada[i + 2]);
        let bx = quant(entrada[i + 3]);
        let by = quant(entrada[i + 4]);
        let bz = quant(entrada[i + 5]);
        let mut h = hash_ponto(ax, ay, az) ^ hash_ponto(bx, by, bz);
        h ^= h >> 16;
        h = h.wrapping_mul(0x7feb_352d);
        h ^= h >> 15;
        let mut slot = (h as usize) & (capacidade - 1);
        loop {
            let valor = tabela[slot];
            if valor == 0 {
                tabela[slot] = (s + 1) as u32;
                representantes.push(s);
                break;
            }
            let j = (valor as usize - 1) * 6;
            let rax = quant(entrada[j]);
            let ray = quant(entrada[j + 1]);
            let raz = quant(entrada[j + 2]);
            let rbx = quant(entrada[j + 3]);
            let rby = quant(entrada[j + 4]);
            let rbz = quant(entrada[j + 5]);
            if (ax == rax && ay == ray && az == raz && bx == rbx && by == rby && bz == rbz)
                || (ax == rbx && ay == rby && az == rbz && bx == rax && by == ray && bz == raz)
            {
                break;
            }
            slot = (slot + 1) & (capacidade - 1);
        }
    }
    let unicas = representantes.len();
    let mut saida = Vec::with_capacity(unicas * 6);
    for s in representantes {
        let o = s * 6;
        saida.extend_from_slice(&entrada[o..o + 6]);
    }
    (saida, segmentos, unicas)
}

#[inline(always)]
pub(crate) fn mul_mat4_point(m: &[f64; 16], p: [f64; 3]) -> [f64; 3] {
    let w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    let inv = if w != 0.0 { 1.0 / w } else { 1.0 };
    [
        (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) * inv,
        (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) * inv,
        (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) * inv,
    ]
}

#[inline(always)]
pub(crate) fn para_papel(p: [f64; 3], vp: &ParamsVista3d) -> (f64, f64) {
    let m = &vp.view_proj;
    let cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    let cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    let cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    let inv = 1.0 / cw;
    (
        vp.vp_x + (cx * inv * 0.5 + 0.5) * vp.vp_w,
        vp.vp_y + (cy * inv * 0.5 + 0.5) * vp.vp_h,
    )
}

#[inline(always)]
pub(crate) fn recorta_segmento(
    a: (f64, f64),
    b: (f64, f64),
    vp: &ParamsVista3d,
) -> Option<((f64, f64), (f64, f64))> {
    let dx = b.0 - a.0;
    let dy = b.1 - a.1;
    let mut t0 = 0.0f64;
    let mut t1 = 1.0f64;
    let p = [-dx, dx, -dy, dy];
    let q = [a.0 - vp.vp_x, vp.vp_x + vp.vp_w - a.0, a.1 - vp.vp_y, vp.vp_y + vp.vp_h - a.1];
    for i in 0..4 {
        if p[i].abs() < 1e-12 {
            if q[i] < 0.0 {
                return None;
            }
            continue;
        }
        let r = q[i] / p[i];
        if p[i] < 0.0 {
            if r > t0 {
                t0 = r;
            }
        } else if r < t1 {
            t1 = r;
        }
        if t0 > t1 {
            return None;
        }
    }
    Some(((a.0 + dx * t0, a.1 + dy * t0), (a.0 + dx * t1, a.1 + dy * t1)))
}

#[inline(always)]
pub(crate) fn lerp3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

pub(crate) fn definir_saida_segs(segs: Vec<f32>) -> usize {
    let len = segs.len();
    SAIDA_SEGS.with(|s| *s.borrow_mut() = segs);
    len
}

#[inline(always)]
fn ponto_visivel_dica(
    bvh: &TriBvh,
    p: [f64; 3],
    params: &ParamsVista3d,
    zbuf: Option<&ZBufConservador>,
    dica: &mut Option<usize>,
) -> bool {
    if let Some(zb) = zbuf {
        if zb.definitivamente_ocluido(p, params) {
            return false;
        }
    }
    if params.perspectiva {
        let vx = params.cam_pos[0] - p[0];
        let vy = params.cam_pos[1] - p[1];
        let vz = params.cam_pos[2] - p[2];
        let dist = (vx * vx + vy * vy + vz * vz).sqrt();
        if dist <= params.bias * 2.0 { return false; }
        let inv = 1.0 / dist;
        let (dx, dy, dz) = (vx * inv, vy * inv, vz * inv);
        !raycast_any_hit_com_dica(bvh, p[0] + dx * params.bias, p[1] + dy * params.bias, p[2] + dz * params.bias, dx, dy, dz, (dist - 2.0 * params.bias).max(0.0), dica)
    } else {
        let (dx, dy, dz) = (params.dir_para_cam[0], params.dir_para_cam[1], params.dir_para_cam[2]);
        !raycast_any_hit_com_dica(bvh, p[0] + dx * params.bias, p[1] + dy * params.bias, p[2] + dz * params.bias, dx, dy, dz, params.raio_max, dica)
    }
}

fn processar_faixa_arestas(
    cena: &CenaVista3d,
    edges_slice: &[f32],
    params: &ParamsVista3d,
    zbuf: Option<&ZBufConservador>,
    saida: &mut Vec<f32>,
) {
    let mut vis_buf: Vec<bool> = Vec::new();
    let n_segs = edges_slice.len() / 6;
    for s in 0..n_segs {
        let i = s * 6;
        let mut a = [edges_slice[i] as f64, edges_slice[i + 1] as f64, edges_slice[i + 2] as f64];
        let mut b = [edges_slice[i + 3] as f64, edges_slice[i + 4] as f64, edges_slice[i + 5] as f64];
        let da = -mul_mat4_point(&params.view, a)[2];
        let db = -mul_mat4_point(&params.view, b)[2];
        if da < params.eps_perto && db < params.eps_perto {
            continue;
        }
        if da < params.eps_perto {
            a = lerp3(a, b, (params.eps_perto - da) / (db - da));
        } else if db < params.eps_perto {
            let t = (params.eps_perto - da) / (db - da);
            b = lerp3(b, a, 1.0 - t);
        }
        let pa = para_papel(a, params);
        let pb = para_papel(b, params);
        if !pa.0.is_finite() || !pa.1.is_finite() || !pb.0.is_finite() || !pb.1.is_finite() {
            continue;
        }
        let Some(clip) = recorta_segmento(pa, pb, params) else {
            continue;
        };
        let comp_mm = (clip.1 .0 - clip.0 .0).hypot(clip.1 .1 - clip.0 .1);
        if comp_mm < 0.05 {
            continue;
        }
        if let Some(zb) = zbuf {
            if zb.aresta_definitivamente_ocluida(a, b, pa, pb, params) {
                continue;
            }
        }
        let mut dica: Option<usize> = None;
        let passos = if comp_mm > 15.0 { 4usize } else { 2usize };
        let mut todas = true;
        let mut nenhuma = true;
        for k in 0..=passos {
            let v = ponto_visivel_dica(&cena.bvh, lerp3(a, b, k as f64 / passos as f64), params, zbuf, &mut dica);
            if v {
                nenhuma = false;
            } else {
                todas = false;
            }
        }
        if nenhuma {
            continue;
        }
        if todas {
            if (clip.1 .0 - clip.0 .0).hypot(clip.1 .1 - clip.0 .1) > 0.01 {
                saida.push(clip.0 .0 as f32);
                saida.push(clip.0 .1 as f32);
                saida.push(clip.1 .0 as f32);
                saida.push(clip.1 .1 as f32);
            }
            continue;
        }

        let n = ((comp_mm / PASSO_MM).ceil() as usize).clamp(1, 2048);
        vis_buf.clear();
        vis_buf.reserve(n + 1);
        for k in 0..=n {
            vis_buf.push(ponto_visivel_dica(&cena.bvh, lerp3(a, b, k as f64 / n as f64), params, zbuf, &mut dica));
        }
        let mut k = 0usize;
        while k <= n {
            if !vis_buf[k] {
                k += 1;
                continue;
            }
            let mut fim = k;
            while fim + 1 <= n {
                if vis_buf[fim + 1] {
                    fim += 1;
                } else if fim + 2 <= n && vis_buf[fim + 2] {
                    fim += 2;
                } else {
                    break;
                }
            }
            let p0 = para_papel(lerp3(a, b, k as f64 / n as f64), params);
            let p1 = para_papel(lerp3(a, b, fim as f64 / n as f64), params);
            if let Some(rc) = recorta_segmento(p0, p1, params) {
                if (rc.1 .0 - rc.0 .0).hypot(rc.1 .1 - rc.0 .1) > 0.01 {
                    saida.push(rc.0 .0 as f32);
                    saida.push(rc.0 .1 as f32);
                    saida.push(rc.1 .0 as f32);
                    saida.push(rc.1 .1 as f32);
                }
            }
            k = fim + 1;
        }
    }
}

/// Calcula todos os segmentos visíveis em mm de papel `[x0, y0, x1, y1, ...]`.
pub fn linhas_ocultas_de_cena(cena: &CenaVista3d, params: &ParamsVista3d) -> Vec<f32> {
    let mut saida = Vec::with_capacity(cena.arestas_saida * 4);
    let zbuf = if cena.triangulos >= 128 {
        ZBufConservador::construir(&cena.bvh, params)
    } else {
        None
    };
    processar_faixa_arestas(cena, &cena.edges, params, zbuf.as_ref(), &mut saida);
    saida
}

/// Versão multi-núcleo para o programa de mesa nativo (não usada em `wasm32`).
#[cfg(not(target_arch = "wasm32"))]
pub fn linhas_ocultas_de_cena_paralelo(cena: &CenaVista3d, params: &ParamsVista3d, n_threads: usize) -> Vec<f32> {
    let n_segs = cena.edges.len() / 6;
    let threads = n_threads.max(1).min(n_segs.max(1));
    if threads <= 1 || n_segs < 256 {
        return linhas_ocultas_de_cena(cena, params);
    }
    let zbuf = if cena.triangulos >= 128 {
        ZBufConservador::construir(&cena.bvh, params)
    } else {
        None
    };
    let zbuf_ref = zbuf.as_ref();
    let por_thread = (n_segs + threads - 1) / threads;
    let partes: Vec<Vec<f32>> = std::thread::scope(|s| {
        let mut handles = Vec::with_capacity(threads);
        for chunk in cena.edges.chunks(por_thread * 6) {
            handles.push(s.spawn(move || {
                let mut local = Vec::with_capacity(chunk.len() / 6 * 4);
                processar_faixa_arestas(cena, chunk, params, zbuf_ref, &mut local);
                local
            }));
        }
        handles.into_iter().map(|h| h.join().unwrap_or_default()).collect()
    });
    let total: usize = partes.iter().map(|p| p.len()).sum();
    let mut out = Vec::with_capacity(total);
    for p in partes {
        out.extend_from_slice(&p);
    }
    out
}

pub fn criar_cena(positions: Vec<f32>, indices: Vec<u32>, edges: &[f32]) -> CenaVista3d {
    let triangulos = indices.len() / 3;
    let (unicas, arestas_entrada, arestas_saida) = deduplicar_arestas(edges);
    let bvh = construir_bvh(positions, indices);
    CenaVista3d { bvh, edges: unicas, arestas_entrada, arestas_saida, triangulos }
}

// ---------------------------------------------------------------------------------------------------------------------
// Exports C para WebAssembly

#[no_mangle]
pub extern "C" fn vista3d_cena_criar(
    pos_ptr: *const f32,
    pos_len: usize,
    idx_ptr: *const u32,
    idx_len: usize,
    edges_ptr: *const f32,
    edges_len: usize,
) -> u32 {
    let pos = if pos_ptr.is_null() || pos_len == 0 {
        Vec::new()
    } else {
        unsafe { std::slice::from_raw_parts(pos_ptr, pos_len) }.to_vec()
    };
    let idx = if idx_ptr.is_null() || idx_len == 0 {
        Vec::new()
    } else {
        unsafe { std::slice::from_raw_parts(idx_ptr, idx_len) }.to_vec()
    };
    let edges = if edges_ptr.is_null() || edges_len == 0 {
        &[][..]
    } else {
        unsafe { std::slice::from_raw_parts(edges_ptr, edges_len) }
    };
    let cena = criar_cena(pos, idx, edges);
    let handle = PROX_HANDLE.with(|h| {
        let mut g = h.borrow_mut();
        let atual = *g;
        *g = atual.wrapping_add(1).max(1);
        atual
    });
    CENAS.with(|m| {
        m.borrow_mut().insert(handle, cena);
    });
    handle
}

#[no_mangle]
pub extern "C" fn vista3d_cena_destruir(handle: u32) {
    CENAS.with(|m| {
        m.borrow_mut().remove(&handle);
    });
}

/// Grava `[arestas_entrada, arestas_saida, triangulos]` em `out_ptr` (3 u32). Retorna 1 se o handle existe.
#[no_mangle]
pub extern "C" fn vista3d_cena_stats(handle: u32, out_ptr: *mut u32) -> u32 {
    if out_ptr.is_null() {
        return 0;
    }
    CENAS.with(|m| {
        let map = m.borrow();
        let Some(c) = map.get(&handle) else {
            return 0;
        };
        unsafe {
            *out_ptr = c.arestas_entrada as u32;
            *out_ptr.add(1) = c.arestas_saida as u32;
            *out_ptr.add(2) = c.triangulos as u32;
        }
        1
    })
}

/// Executa linhas ocultas para o handle dado. `params_ptr` aponta para 46 `f64`:
/// - `[0..16]`: `view_proj` (coluna-maior)
/// - `[16..32]`: `view` (`matrixWorldInverse`, coluna-maior)
/// - `[32..35]`: `cam_pos`
/// - `[35..38]`: `dir_para_cam`
/// - `[38]`: `perspectiva` (1.0 ou 0.0)
/// - `[39]`: `eps_perto`
/// - `[40]`: `bias`
/// - `[41]`: `raio_max`
/// - `[42..46]`: `vp_x, vp_y, vp_w, vp_h`
///
/// Devolve o número de `f32` gravados em `vista3d_saida_ptr()` (múltiplo de 4).
#[no_mangle]
pub extern "C" fn vista3d_cena_linhas_ocultas(handle: u32, params_ptr: *const f64) -> usize {
    if params_ptr.is_null() {
        return 0;
    }
    let p = unsafe { std::slice::from_raw_parts(params_ptr, 46) };
    let mut view_proj = [0.0f64; 16];
    view_proj.copy_from_slice(&p[0..16]);
    let mut view = [0.0f64; 16];
    view.copy_from_slice(&p[16..32]);
    let params = ParamsVista3d {
        view_proj,
        view,
        cam_pos: [p[32], p[33], p[34]],
        dir_para_cam: [p[35], p[36], p[37]],
        perspectiva: p[38] != 0.0,
        eps_perto: p[39],
        bias: p[40],
        raio_max: p[41],
        vp_x: p[42],
        vp_y: p[43],
        vp_w: p[44],
        vp_h: p[45],
    };
    let segs = CENAS.with(|m| {
        let map = m.borrow();
        let Some(c) = map.get(&handle) else {
            return Vec::new();
        };
        linhas_ocultas_de_cena(c, &params)
    });
    let len = segs.len();
    SAIDA_SEGS.with(|s| *s.borrow_mut() = segs);
    len
}

#[no_mangle]
pub extern "C" fn vista3d_saida_ptr() -> *const f32 {
    SAIDA_SEGS.with(|s| s.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn vista3d_saida_len() -> usize {
    SAIDA_SEGS.with(|s| s.borrow().len())
}

#[no_mangle]
pub extern "C" fn vista3d_saida_liberar() {
    SAIDA_SEGS.with(|s| {
        let mut g = s.borrow_mut();
        g.clear();
        g.shrink_to_fit();
    });
}

/// Teste em lote de `raycast_closest` contra o BVH de uma cena (`rays`: 7 `f64` por raio: ox,oy,oz,dx,dy,dz,maxDist).
/// Grava `dist` (f32, -1 se não acertou) e `face_index` (i32, -1 se não acertou).
#[no_mangle]
pub extern "C" fn vista3d_bvh_raycast_lote(handle: u32, rays_ptr: *const f64, n_rays: usize) -> usize {
    if rays_ptr.is_null() || n_rays == 0 {
        SAIDA_RAYCAST_DIST.with(|d| d.borrow_mut().clear());
        SAIDA_RAYCAST_FACE.with(|f| f.borrow_mut().clear());
        return 0;
    }
    let rays = unsafe { std::slice::from_raw_parts(rays_ptr, n_rays * 7) };
    let mut dists = Vec::with_capacity(n_rays);
    let mut faces = Vec::with_capacity(n_rays);
    let mut hits = 0usize;
    CENAS.with(|m| {
        let map = m.borrow();
        let Some(c) = map.get(&handle) else {
            dists.resize(n_rays, -1.0);
            faces.resize(n_rays, -1);
            return;
        };
        for r in 0..n_rays {
            let o = r * 7;
            if let Some((d, f)) = raycast_closest(
                &c.bvh,
                rays[o],
                rays[o + 1],
                rays[o + 2],
                rays[o + 3],
                rays[o + 4],
                rays[o + 5],
                rays[o + 6],
            ) {
                dists.push(d as f32);
                faces.push(f);
                hits += 1;
            } else {
                dists.push(-1.0);
                faces.push(-1);
            }
        }
    });
    SAIDA_RAYCAST_DIST.with(|d| *d.borrow_mut() = dists);
    SAIDA_RAYCAST_FACE.with(|f| *f.borrow_mut() = faces);
    hits
}

#[no_mangle]
pub extern "C" fn vista3d_raycast_dist_ptr() -> *const f32 {
    SAIDA_RAYCAST_DIST.with(|d| d.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn vista3d_raycast_face_ptr() -> *const i32 {
    SAIDA_RAYCAST_FACE.with(|f| f.borrow().as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quadrado_z0() -> (Vec<f32>, Vec<u32>) {
        let pos = vec![
            0.0, 0.0, 0.0,
            4.0, 0.0, 0.0,
            4.0, 0.0, 3.0,
            0.0, 0.0, 3.0,
        ];
        let idx = vec![0, 1, 2, 0, 2, 3];
        (pos, idx)
    }

    #[test]
    fn bvh_vazio_e_degenerado() {
        let vazio = construir_bvh(vec![], vec![]);
        assert!(!raycast_any_hit(&vazio, 0.0, -5.0, 1.0, 0.0, 1.0, 0.0, 10.0));
        assert!(raycast_closest(&vazio, 0.0, -5.0, 1.0, 0.0, 1.0, 0.0, 10.0).is_none());

        // Triângulo degenerado (área zero)
        let deg = construir_bvh(vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 2.0, 0.0, 0.0], vec![0, 1, 2]);
        assert!(!raycast_any_hit(&deg, 0.5, -1.0, 0.0, 0.0, 1.0, 0.0, 10.0));
    }

    #[test]
    fn bvh_acerto_e_oclusao() {
        let (pos, idx) = quadrado_z0();
        let bvh = construir_bvh(pos, idx);
        assert!(raycast_any_hit(&bvh, 2.0, -3.0, 1.5, 0.0, 1.0, 0.0, 10.0));
        assert!(!raycast_any_hit(&bvh, 2.0, -3.0, 1.5, 0.0, 1.0, 0.0, 2.0));
        let (d, f) = raycast_closest(&bvh, 2.0, -3.0, 1.5, 0.0, 1.0, 0.0, 10.0).unwrap();
        assert!((d - 3.0).abs() < 1e-5);
        assert!(f == 0 || f == 1);
    }

    #[test]
    fn deduplica_arestas_invertidas() {
        let edges = vec![
            0.0, 0.0, 0.0, 1.0, 0.0, 0.0,
            1.0, 0.0, 0.0, 0.0, 0.0, 0.0,
            0.0, 0.0, 0.0, 0.0, 1.0, 0.0,
        ];
        let (u, ent, sai) = deduplicar_arestas(&edges);
        assert_eq!(ent, 3);
        assert_eq!(sai, 2);
        assert_eq!(u.len(), 12);
    }

    #[test]
    fn linhas_ocultas_oclusao_parede() {
        // Parede frontal em y=1 (tapa y=0 para câmera em y=-5 olhando para +y).
        let (pos, idx) = (
            vec![0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0],
            vec![0, 1, 2, 0, 2, 3],
        );
        // Aresta oculta em y=0, z=1.5 e aresta livre em y=0, z=5.
        let edges = vec![
            0.5, 0.0, 1.5, 3.5, 0.0, 1.5,
            0.5, 0.0, 5.0, 3.5, 0.0, 5.0,
        ];
        let cena = criar_cena(pos, idx, &edges);
        // Projeção ortográfica simples: x->x, z->y, view olhando de (2, -5, 2) em +Y.
        let params = ParamsVista3d {
            view_proj: [
                0.25, 0.0, 0.0, 0.0,
                0.0, 0.0, 0.0, 0.0,
                0.0, 0.25, 0.0, 0.0,
                -0.5, -0.5, 0.0, 1.0,
            ],
            view: [
                1.0, 0.0, 0.0, 0.0,
                0.0, 0.0, -1.0, 0.0,
                0.0, 1.0, 0.0, 0.0,
                -2.0, -2.0, -5.0, 1.0,
            ],
            cam_pos: [2.0, -5.0, 2.0],
            dir_para_cam: [0.0, -1.0, 0.0],
            perspectiva: false,
            eps_perto: 0.1,
            bias: 0.002,
            raio_max: 50.0,
            vp_x: 0.0,
            vp_y: 0.0,
            vp_w: 100.0,
            vp_h: 100.0,
        };
        // Com câmera em y=-5 e parede em y=1, o ponto (y=0) fica à frente da parede (dir_para_cam = -Y não bate em y=1).
        let vis = linhas_ocultas_de_cena(&cena, &params);
        assert_eq!(vis.len(), 8); // ambas visíveis

        // Agora câmera em y=+5 olhando para -Y: a aresta em y=0, z=1.5 fica atrás da parede em y=1!
        let mut atras = params;
        atras.cam_pos = [2.0, 5.0, 2.0];
        atras.dir_para_cam = [0.0, 1.0, 0.0];
        let oc = linhas_ocultas_de_cena(&cena, &atras);
        assert_eq!(oc.len(), 4); // só a aresta alta (z=5) aparece
        let par = linhas_ocultas_de_cena_paralelo(&cena, &atras, 4);
        assert_eq!(oc, par);
    }
}
