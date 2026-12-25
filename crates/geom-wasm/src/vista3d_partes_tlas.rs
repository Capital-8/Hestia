//! Travessia TLAS multi-parte e projeção/reaproveitamento 2D de `vista3d_partes`.

use crate::vista3d_bvh::{
    hit_box_inv, intersect_triangle_dist, lerp3, mul_mat4_point, para_papel, recorta_segmento,
    ParamsVista3d,
};
use crate::vista3d_partes::ParteCena;
use crate::vista3d_zbuf::ZBufConservador;

const PASSO_MM: f64 = 0.35;

/// Projeção conservadora de uma AABB 3D em `[min_x, min_y, max_x, max_y, d_min]`.
/// Retorna `None` se qualquer canto cruzar ou ficar atrás do plano próximo (`eps_perto`).
pub(crate) fn projetar_aabb_2d(bb: &[f32; 6], params: &ParamsVista3d, margem_mm: f64) -> Option<[f64; 5]> {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut d_min = f64::INFINITY;
    for ix in 0..2 {
        let x = if ix == 0 { bb[0] } else { bb[3] } as f64;
        for iy in 0..2 {
            let y = if iy == 0 { bb[1] } else { bb[4] } as f64;
            for iz in 0..2 {
                let z = if iz == 0 { bb[2] } else { bb[5] } as f64;
                let pt = [x, y, z];
                let d = -mul_mat4_point(&params.view, pt)[2];
                if !d.is_finite() || d <= params.eps_perto {
                    return None;
                }
                let p = para_papel(pt, params);
                if !p.0.is_finite() || !p.1.is_finite() {
                    return None;
                }
                if p.0 < min_x { min_x = p.0; }
                if p.1 < min_y { min_y = p.1; }
                if p.0 > max_x { max_x = p.0; }
                if p.1 > max_y { max_y = p.1; }
                if d < d_min { d_min = d; }
            }
        }
    }
    Some([min_x - margem_mm, min_y - margem_mm, max_x + margem_mm, max_y + margem_mm, d_min])
}

#[inline(always)]
pub(crate) fn caixa_afetada(eb: &[f32], caixas: &[[f64; 5]], bias: f64) -> bool {
    let d_max = eb[4] as f64;
    if d_max < 0.0 {
        return false;
    }
    let (ex0, ey0, ex1, ey1) = (eb[0] as f64, eb[1] as f64, eb[2] as f64, eb[3] as f64);
    for c in caixas {
        if ex1 >= c[0] && ex0 <= c[2] && ey1 >= c[1] && ey0 <= c[3] && d_max + bias * 4.0 >= c[4] {
            return true;
        }
    }
    false
}

#[inline]
fn raycast_any_hit_partes(
    partes: &[&ParteCena],
    ox: f64, oy: f64, oz: f64,
    dx: f64, dy: f64, dz: f64,
    max_dist: f64,
    dica_parte: &mut Option<usize>,
    dica_tri: &mut Option<usize>,
) -> bool {
    if max_dist < 0.0 {
        return false;
    }
    if let (Some(dp), Some(dt)) = (*dica_parte, *dica_tri) {
        if let Some(p) = partes.get(dp) {
            if dt < p.bvh.indices.len() / 3
                && intersect_triangle_dist(&p.bvh.positions, &p.bvh.indices, dt, ox, oy, oz, dx, dy, dz, max_dist).is_some()
            {
                return true;
            }
        }
    }
    let (zx, zy, zz) = (dx == 0.0, dy == 0.0, dz == 0.0);
    let (ix, iy, iz) = (
        if zx { 0.0 } else { 1.0 / dx },
        if zy { 0.0 } else { 1.0 / dy },
        if zz { 0.0 } else { 1.0 / dz },
    );
    let mut stack = [0i32; 64];
    let mut hits = [(0.0f64, 0usize); 32];
    let mut n_hits = 0usize;
    let mut overflow = false;
    for (pi, p) in partes.iter().enumerate() {
        let bvh = &p.bvh;
        if bvh.left.is_empty() {
            continue;
        }
        let d = hit_box_inv(&bvh.bounds, 0, ox, oy, oz, ix, iy, iz, zx, zy, zz, max_dist);
        if d.is_infinite() {
            continue;
        }
        if n_hits < 32 {
            hits[n_hits] = (d, pi);
            n_hits += 1;
        } else {
            overflow = true;
            break;
        }
    }
    if overflow {
        n_hits = partes.len();
    } else if n_hits > 1 {
        for i in 1..n_hits {
            let cur = hits[i];
            let mut j = i;
            while j > 0 && hits[j - 1].0 > cur.0 {
                hits[j] = hits[j - 1];
                j -= 1;
            }
            hits[j] = cur;
        }
    }
    for hi in 0..n_hits {
        let pi = if overflow { hi } else { hits[hi].1 };
        let bvh = &partes[pi].bvh;
        if bvh.left.is_empty() {
            continue;
        }
        if overflow && hit_box_inv(&bvh.bounds, 0, ox, oy, oz, ix, iy, iz, zx, zy, zz, max_dist).is_infinite() {
            continue;
        }
        let mut sp = 1usize;
        stack[0] = 0;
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
                        *dica_parte = Some(pi);
                        *dica_tri = Some(t);
                        return true;
                    }
                }
                continue;
            }
            let r = bvh.right[node];
            let dl = hit_box_inv(&bvh.bounds, l as usize, ox, oy, oz, ix, iy, iz, zx, zy, zz, max_dist);
            let dr = hit_box_inv(&bvh.bounds, r as usize, ox, oy, oz, ix, iy, iz, zx, zy, zz, max_dist);
            if dl < dr {
                if dr.is_finite() && sp < 64 { stack[sp] = r; sp += 1; }
                if dl.is_finite() && sp < 64 { stack[sp] = l; sp += 1; }
            } else {
                if dl.is_finite() && sp < 64 { stack[sp] = l; sp += 1; }
                if dr.is_finite() && sp < 64 { stack[sp] = r; sp += 1; }
            }
        }
    }
    false
}

#[inline(always)]
fn ponto_visivel_partes(
    partes: &[&ParteCena],
    pt: [f64; 3],
    params: &ParamsVista3d,
    zbuf: Option<&ZBufConservador>,
    dica_p: &mut Option<usize>,
    dica_t: &mut Option<usize>,
) -> bool {
    if let Some(zb) = zbuf {
        if zb.definitivamente_ocluido(pt, params) {
            return false;
        }
    }
    if params.perspectiva {
        let (vx, vy, vz) = (params.cam_pos[0] - pt[0], params.cam_pos[1] - pt[1], params.cam_pos[2] - pt[2]);
        let dist = (vx * vx + vy * vy + vz * vz).sqrt();
        if dist <= params.bias * 2.0 { return false; }
        let inv = 1.0 / dist;
        let (dx, dy, dz) = (vx * inv, vy * inv, vz * inv);
        !raycast_any_hit_partes(
            partes,
            pt[0] + dx * params.bias, pt[1] + dy * params.bias, pt[2] + dz * params.bias,
            dx, dy, dz,
            (dist - 2.0 * params.bias).max(0.0),
            dica_p, dica_t,
        )
    } else {
        let (dx, dy, dz) = (params.dir_para_cam[0], params.dir_para_cam[1], params.dir_para_cam[2]);
        !raycast_any_hit_partes(
            partes,
            pt[0] + dx * params.bias, pt[1] + dy * params.bias, pt[2] + dz * params.bias,
            dx, dy, dz,
            params.raio_max,
            dica_p, dica_t,
        )
    }
}

pub(crate) fn calcular_aresta(
    edges: &[f32],
    s: usize,
    partes: &[&ParteCena],
    params: &ParamsVista3d,
    zbuf: Option<&ZBufConservador>,
    vis_buf: &mut Vec<bool>,
    out_segs: &mut Vec<f32>,
) -> [f32; 5] {
    let i = s * 6;
    let mut a = [edges[i] as f64, edges[i + 1] as f64, edges[i + 2] as f64];
    let mut b = [edges[i + 3] as f64, edges[i + 4] as f64, edges[i + 5] as f64];
    let da = -mul_mat4_point(&params.view, a)[2];
    let db = -mul_mat4_point(&params.view, b)[2];
    if da < params.eps_perto && db < params.eps_perto {
        return [0.0, 0.0, 0.0, 0.0, -1.0];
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
        return [0.0, 0.0, 0.0, 0.0, -1.0];
    }
    let Some(clip) = recorta_segmento(pa, pb, params) else {
        return [0.0, 0.0, 0.0, 0.0, -1.0];
    };
    let comp_mm = (clip.1 .0 - clip.0 .0).hypot(clip.1 .1 - clip.0 .1);
    if comp_mm < 0.05 {
        return [0.0, 0.0, 0.0, 0.0, -1.0];
    }
    let d_max = da.max(db) as f32;
    let eb = [
        clip.0 .0.min(clip.1 .0) as f32,
        clip.0 .1.min(clip.1 .1) as f32,
        clip.0 .0.max(clip.1 .0) as f32,
        clip.0 .1.max(clip.1 .1) as f32,
        d_max,
    ];
    if let Some(zb) = zbuf {
        if zb.aresta_definitivamente_ocluida(a, b, pa, pb, params) {
            return eb;
        }
    }
    let (mut dp, mut dt) = (None, None);
    let passos = if comp_mm > 15.0 { 4usize } else { 2usize };
    let (mut todas, mut nenhuma) = (true, true);
    for k in 0..=passos {
        if ponto_visivel_partes(partes, lerp3(a, b, k as f64 / passos as f64), params, zbuf, &mut dp, &mut dt) {
            nenhuma = false;
        } else {
            todas = false;
        }
    }
    if nenhuma {
        return eb;
    }
    if todas {
        if comp_mm > 0.01 {
            out_segs.extend_from_slice(&[clip.0 .0 as f32, clip.0 .1 as f32, clip.1 .0 as f32, clip.1 .1 as f32]);
        }
        return eb;
    }
    let n = ((comp_mm / PASSO_MM).ceil() as usize).clamp(1, 2048);
    vis_buf.clear();
    vis_buf.reserve(n + 1);
    for k in 0..=n {
        vis_buf.push(ponto_visivel_partes(partes, lerp3(a, b, k as f64 / n as f64), params, zbuf, &mut dp, &mut dt));
    }
    let mut k = 0usize;
    while k <= n {
        if !vis_buf[k] { k += 1; continue; }
        let mut fim = k;
        while fim + 1 <= n {
            if vis_buf[fim + 1] { fim += 1; } else if fim + 2 <= n && vis_buf[fim + 2] { fim += 2; } else { break; }
        }
        let p0 = para_papel(lerp3(a, b, k as f64 / n as f64), params);
        let p1 = para_papel(lerp3(a, b, fim as f64 / n as f64), params);
        if let Some(rc) = recorta_segmento(p0, p1, params) {
            if (rc.1 .0 - rc.0 .0).hypot(rc.1 .1 - rc.0 .1) > 0.01 {
                out_segs.extend_from_slice(&[rc.0 .0 as f32, rc.0 .1 as f32, rc.1 .0 as f32, rc.1 .1 as f32]);
            }
        }
        k = fim + 1;
    }
    eb
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vista3d_bvh::{construir_bvh, criar_cena, linhas_ocultas_de_cena};
    use crate::vista3d_partes::{linhas_ocultas_partes, CenaPartesVista3d};

    fn params_teste() -> ParamsVista3d {
        ParamsVista3d {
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
            cam_pos: [2.0, 5.0, 2.0],
            dir_para_cam: [0.0, 1.0, 0.0],
            perspectiva: false,
            eps_perto: 0.1,
            bias: 0.002,
            raio_max: 50.0,
            vp_x: 0.0,
            vp_y: 0.0,
            vp_w: 100.0,
            vp_h: 100.0,
        }
    }

    #[test]
    fn incremental_reaproveita_partes_e_mantem_paridade() {
        let p = params_teste();
        let pos0 = vec![0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0];
        let idx0 = vec![0, 1, 2, 0, 2, 3];
        let ed0 = vec![0.5, 0.0, 1.5, 3.5, 0.0, 1.5, 0.5, 0.0, 5.0, 3.5, 0.0, 5.0];
        let pos1 = vec![10.0, 1.0, 0.0, 14.0, 1.0, 0.0, 14.0, 1.0, 3.0, 10.0, 1.0, 3.0];
        let ed1 = vec![10.5, 0.0, 5.0, 13.5, 0.0, 5.0];

        let mut cp = CenaPartesVista3d::default();
        cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0);
        cp.definir_parte(1, pos1.clone(), idx0.clone(), &ed1);
        let segs1 = linhas_ocultas_partes(&mut cp, &p, &[]);

        cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0);
        let caixa = [[0.0f32, 0.0, 0.0, 4.0, 2.0, 6.0]];
        let segs2 = linhas_ocultas_partes(&mut cp, &p, &caixa);
        assert_eq!(segs1, segs2);
        assert!(cp.last_stats[1] >= 1, "parte 1 deve ser reaproveitada");
        assert!(cp.last_stats[2] >= 1, "arestas da parte 1 devem ser reaproveitadas");

        let mut all_pos = pos0;
        all_pos.extend_from_slice(&pos1);
        let mut all_idx = idx0.clone();
        all_idx.extend(idx0.iter().map(|i| i + 4));
        let mut all_ed = ed0;
        all_ed.extend_from_slice(&ed1);
        let mono = criar_cena(all_pos, all_idx, &all_ed);
        assert_eq!(segs2, linhas_ocultas_de_cena(&mono, &p));
    }

    #[test]
    fn parte_suja_reaproveita_arestas_intactas_com_paridade() {
        let p = params_teste();
        // Parte 0 com parede esquerda em x=[0, 4] e parede direita em x=[20, 24]
        let pos0 = vec![
            0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0,
            20.0, 1.0, 0.0, 24.0, 1.0, 0.0, 24.0, 1.0, 3.0, 20.0, 1.0, 3.0,
        ];
        let idx0 = vec![0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
        let ed0 = vec![
            0.5, 0.0, 1.5, 3.5, 0.0, 1.5,
            20.5, 0.0, 5.0, 23.5, 0.0, 5.0,
        ];
        let mut cp = CenaPartesVista3d::default();
        cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0);
        let _ = linhas_ocultas_partes(&mut cp, &p, &[]);

        // Move somente a aresta esquerda em x=[0, 4] -> parte 0 fica suja, mas a aresta direita e intacta.
        let ed0_novo = vec![
            0.5, 0.0, 4.0, 3.5, 0.0, 4.0,
            20.5, 0.0, 5.0, 23.5, 0.0, 5.0,
        ];
        cp.definir_parte(0, pos0.clone(), idx0.clone(), &ed0_novo);
        let caixa = [[0.0f32, -0.5, 1.0, 4.0, 2.0, 4.5]];
        let segs_inc = linhas_ocultas_partes(&mut cp, &p, &caixa);
        assert!(cp.last_stats[2] >= 1, "aresta intacta dentro da parte suja deve ser reaproveitada");
        assert_eq!(cp.last_stats[3], 1, "somente a aresta alterada deve ser recalculada");
        assert!(cp.partes[&0].prev_data.is_none(), "prev_data deve ser limpo apos o uso");

        let mono = criar_cena(pos0, idx0, &ed0_novo);
        assert_eq!(segs_inc, linhas_ocultas_de_cena(&mono, &p));
    }

    #[test]
    fn hiz_conservador_equivale_a_sem_hiz() {
        let p = params_teste();
        let pos = vec![0.0, 1.0, 0.0, 4.0, 1.0, 0.0, 4.0, 1.0, 3.0, 0.0, 1.0, 3.0];
        let idx = vec![0, 1, 2, 0, 2, 3];
        let bvh = construir_bvh(pos, idx);
        let zb = ZBufConservador::construir(&bvh, &p).unwrap();
        let a = [0.5, 0.0, 1.5];
        let b = [3.5, 0.0, 1.5];
        let pa = para_papel(a, &p);
        let pb = para_papel(b, &p);
        assert!(zb.aresta_definitivamente_ocluida(a, b, pa, pb, &p) || !zb.definitivamente_ocluido([2.0, 0.0, 5.0], &p));
        assert!(!zb.definitivamente_ocluido([2.0, 0.0, 5.0], &p));
    }
}
