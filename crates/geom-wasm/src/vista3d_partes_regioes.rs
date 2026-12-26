//! Regiões alteradas: projeção no papel e teste de quais arestas elas podem afetar.

use crate::vista3d_bvh::{mul_mat4_point, para_papel, ParamsVista3d};

/// Projeção conservadora de uma AABB 3D em `[min_x, min_y, max_x, max_y, d_min]`.
/// Retorna `None` se qualquer canto cruzar ou ficar atrás do plano próximo (`eps_perto`).
pub(crate) fn projetar_aabb_2d(
    bb: &[f32; 6],
    params: &ParamsVista3d,
    margem_mm: f64,
) -> Option<[f64; 5]> {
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
                if p.0 < min_x {
                    min_x = p.0;
                }
                if p.1 < min_y {
                    min_y = p.1;
                }
                if p.0 > max_x {
                    max_x = p.0;
                }
                if p.1 > max_y {
                    max_y = p.1;
                }
                if d < d_min {
                    d_min = d;
                }
            }
        }
    }
    Some([
        min_x - margem_mm,
        min_y - margem_mm,
        max_x + margem_mm,
        max_y + margem_mm,
        d_min,
    ])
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
