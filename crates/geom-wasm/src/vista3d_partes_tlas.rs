//! Travessia TLAS multi-parte e projeção/reaproveitamento 2D de `vista3d_partes`.

use crate::vista3d_bvh::{
    hit_box_inv, intersect_triangle_dist, lerp3, mul_mat4_point, para_papel, recorta_segmento,
    ParamsVista3d,
};
use crate::vista3d_partes::ParteCena;
use crate::vista3d_zbuf::ZBufConservador;

const PASSO_MM: f64 = 0.35;

#[inline]
fn raycast_any_hit_partes(
    partes: &[&ParteCena],
    ox: f64,
    oy: f64,
    oz: f64,
    dx: f64,
    dy: f64,
    dz: f64,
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
                && intersect_triangle_dist(
                    &p.bvh.positions,
                    &p.bvh.indices,
                    dt,
                    ox,
                    oy,
                    oz,
                    dx,
                    dy,
                    dz,
                    max_dist,
                )
                .is_some()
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
        if overflow
            && hit_box_inv(&bvh.bounds, 0, ox, oy, oz, ix, iy, iz, zx, zy, zz, max_dist)
                .is_infinite()
        {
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
                    if intersect_triangle_dist(
                        &bvh.positions,
                        &bvh.indices,
                        t,
                        ox,
                        oy,
                        oz,
                        dx,
                        dy,
                        dz,
                        max_dist,
                    )
                    .is_some()
                    {
                        *dica_parte = Some(pi);
                        *dica_tri = Some(t);
                        return true;
                    }
                }
                continue;
            }
            let r = bvh.right[node];
            let dl = hit_box_inv(
                &bvh.bounds,
                l as usize,
                ox,
                oy,
                oz,
                ix,
                iy,
                iz,
                zx,
                zy,
                zz,
                max_dist,
            );
            let dr = hit_box_inv(
                &bvh.bounds,
                r as usize,
                ox,
                oy,
                oz,
                ix,
                iy,
                iz,
                zx,
                zy,
                zz,
                max_dist,
            );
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
        let (vx, vy, vz) = (
            params.cam_pos[0] - pt[0],
            params.cam_pos[1] - pt[1],
            params.cam_pos[2] - pt[2],
        );
        let dist = (vx * vx + vy * vy + vz * vz).sqrt();
        if dist <= params.bias * 2.0 {
            return false;
        }
        let inv = 1.0 / dist;
        let (dx, dy, dz) = (vx * inv, vy * inv, vz * inv);
        !raycast_any_hit_partes(
            partes,
            pt[0] + dx * params.bias,
            pt[1] + dy * params.bias,
            pt[2] + dz * params.bias,
            dx,
            dy,
            dz,
            (dist - 2.0 * params.bias).max(0.0),
            dica_p,
            dica_t,
        )
    } else {
        let (dx, dy, dz) = (
            params.dir_para_cam[0],
            params.dir_para_cam[1],
            params.dir_para_cam[2],
        );
        !raycast_any_hit_partes(
            partes,
            pt[0] + dx * params.bias,
            pt[1] + dy * params.bias,
            pt[2] + dz * params.bias,
            dx,
            dy,
            dz,
            params.raio_max,
            dica_p,
            dica_t,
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
    let mut b = [
        edges[i + 3] as f64,
        edges[i + 4] as f64,
        edges[i + 5] as f64,
    ];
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
        if ponto_visivel_partes(
            partes,
            lerp3(a, b, k as f64 / passos as f64),
            params,
            zbuf,
            &mut dp,
            &mut dt,
        ) {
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
            out_segs.extend_from_slice(&[
                clip.0 .0 as f32,
                clip.0 .1 as f32,
                clip.1 .0 as f32,
                clip.1 .1 as f32,
            ]);
        }
        return eb;
    }
    let n = ((comp_mm / PASSO_MM).ceil() as usize).clamp(1, 2048);
    vis_buf.clear();
    vis_buf.reserve(n + 1);
    for k in 0..=n {
        vis_buf.push(ponto_visivel_partes(
            partes,
            lerp3(a, b, k as f64 / n as f64),
            params,
            zbuf,
            &mut dp,
            &mut dt,
        ));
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
                out_segs.extend_from_slice(&[
                    rc.0 .0 as f32,
                    rc.0 .1 as f32,
                    rc.1 .0 as f32,
                    rc.1 .1 as f32,
                ]);
            }
        }
        k = fim + 1;
    }
    eb
}
