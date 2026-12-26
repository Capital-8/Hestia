//! Z-buffer conservador de tela (`512x512`) para poda rapida de oclusao na vista 3D.
//!
//! Armazena apenas um limite inferior conservador de profundidade para celulas inteiramente
//! contidas dentro de um triangulo projetado:
//! - Em perspectiva: guarda o menor `1 / cw` sobre os 4 cantos da celula e mantem o `max` entre
//!   triangulos (quanto maior `1/cw`, mais perto da camera).
//! - Em ortografica: guarda o maior `z_view` sobre os 4 cantos da celula e mantem o `min` entre
//!   triangulos (quanto menor `z_view`, mais perto da camera).
//!
//! Como o teste so descarta um ponto quando ele esta estritamente alem desse limite com margem
//! de seguranca, nunca ha falso positivo de oclusao: qualquer caso duvidoso cai no raycast exato.

use crate::vista3d_bvh::{ParamsVista3d, TriBvh};

pub const ZBUF_RES: usize = 512;

pub struct ZBufConservador {
    /// Em perspectiva guarda `max(min_inv_w)` (inicia em 0.0).
    /// Em ortografica guarda `min(max_z_view)` (inicia em +inf).
    pub buf: Vec<f32>,
    pub perspectiva: bool,
    pub vp_x: f64,
    pub vp_y: f64,
    pub inv_w: f64,
    pub inv_h: f64,
}

#[inline(always)]
fn mul_mat4_w(m: &[f64; 16], p: [f64; 3]) -> (f64, f64, f64, f64) {
    (
        m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
        m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
        m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
        m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15],
    )
}

#[inline(always)]
fn z_view(m: &[f64; 16], p: [f64; 3]) -> f64 {
    let w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    let inv = if w != 0.0 { 1.0 / w } else { 1.0 };
    -((m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) * inv)
}

impl ZBufConservador {
    pub fn construir(bvh: &TriBvh, params: &ParamsVista3d) -> Option<Self> {
        if !(params.vp_w > 1e-6 && params.vp_h > 1e-6) {
            return None;
        }
        let init = if params.perspectiva { 0.0f32 } else { f32::INFINITY };
        let mut zb = Self {
            buf: vec![init; ZBUF_RES * ZBUF_RES],
            perspectiva: params.perspectiva,
            vp_x: params.vp_x,
            vp_y: params.vp_y,
            inv_w: (ZBUF_RES as f64) / params.vp_w,
            inv_h: (ZBUF_RES as f64) / params.vp_h,
        };
        let pos = &bvh.positions;
        let idx = &bvh.indices;
        let res_f = ZBUF_RES as f64;
        let n_tris = idx.len() / 3;
        for t in 0..n_tris {
            let ia = idx[t * 3] as usize * 3;
            let ib = idx[t * 3 + 1] as usize * 3;
            let ic = idx[t * 3 + 2] as usize * 3;
            if ic + 2 >= pos.len() || ib + 2 >= pos.len() || ia + 2 >= pos.len() {
                continue;
            }
            let p0 = [pos[ia] as f64, pos[ia + 1] as f64, pos[ia + 2] as f64];
            let p1 = [pos[ib] as f64, pos[ib + 1] as f64, pos[ib + 2] as f64];
            let p2 = [pos[ic] as f64, pos[ic + 1] as f64, pos[ic + 2] as f64];

            let (c0x, c0y, _, c0w) = mul_mat4_w(&params.view_proj, p0);
            let (c1x, c1y, _, c1w) = mul_mat4_w(&params.view_proj, p1);
            let (c2x, c2y, _, c2w) = mul_mat4_w(&params.view_proj, p2);
            if params.perspectiva {
                if c0w <= params.eps_perto || c1w <= params.eps_perto || c2w <= params.eps_perto {
                    continue;
                }
            } else {
                if c0w.abs() <= 1e-12 || c1w.abs() <= 1e-12 || c2w.abs() <= 1e-12 {
                    continue;
                }
                if z_view(&params.view, p0) <= params.eps_perto
                    || z_view(&params.view, p1) <= params.eps_perto
                    || z_view(&params.view, p2) <= params.eps_perto
                {
                    continue;
                }
            }

            let sx0 = (c0x / c0w * 0.5 + 0.5) * res_f;
            let sy0 = (c0y / c0w * 0.5 + 0.5) * res_f;
            let sx1 = (c1x / c1w * 0.5 + 0.5) * res_f;
            let sy1 = (c1y / c1w * 0.5 + 0.5) * res_f;
            let sx2 = (c2x / c2w * 0.5 + 0.5) * res_f;
            let sy2 = (c2y / c2w * 0.5 + 0.5) * res_f;

            let min_x = sx0.min(sx1).min(sx2);
            let max_x = sx0.max(sx1).max(sx2);
            let min_y = sy0.min(sy1).min(sy2);
            let max_y = sy0.max(sy1).max(sy2);
            if max_x - min_x < 2.0 || max_y - min_y < 2.0 {
                continue;
            }
            if max_x < 0.0 || min_x >= res_f || max_y < 0.0 || min_y >= res_f {
                continue;
            }

            let area2 = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
            if area2.abs() < 4.0 {
                continue;
            }
            // Normaliza orientacao anti-horaria (area2 > 0) para funcoes de aresta.
            let (ax, ay, bx, by, cx, cy, da, db, dc, sarea) = if area2 > 0.0 {
                let d0 = if params.perspectiva { 1.0 / c0w } else { z_view(&params.view, p0) };
                let d1 = if params.perspectiva { 1.0 / c1w } else { z_view(&params.view, p1) };
                let d2 = if params.perspectiva { 1.0 / c2w } else { z_view(&params.view, p2) };
                (sx0, sy0, sx1, sy1, sx2, sy2, d0, d1, d2, area2)
            } else {
                let d0 = if params.perspectiva { 1.0 / c0w } else { z_view(&params.view, p0) };
                let d1 = if params.perspectiva { 1.0 / c1w } else { z_view(&params.view, p1) };
                let d2 = if params.perspectiva { 1.0 / c2w } else { z_view(&params.view, p2) };
                (sx0, sy0, sx2, sy2, sx1, sy1, d0, d2, d1, -area2)
            };

            let inv_area = 1.0 / sarea;
            let gx = ((db - da) * (cy - ay) - (dc - da) * (by - ay)) * inv_area;
            let gy = ((bx - ax) * (dc - da) - (cx - ax) * (db - da)) * inv_area;
            let d_base = da - gx * ax - gy * ay;

            let e0x = -(by - ay); let e0y = bx - ax;
            let e1x = -(cy - by); let e1y = cx - bx;
            let e2x = -(ay - cy); let e2y = ax - cx;
            // Deslocamento conservador para testar o canto mais desfavoravel da celula unitaria.
            let off0 = e0x.min(0.0) + e0y.min(0.0);
            let off1 = e1x.min(0.0) + e1y.min(0.0);
            let off2 = e2x.min(0.0) + e2y.min(0.0);
            // Margem conservadora extra em pixels (1e-3).
            let m0 = 1e-3 * (e0x.abs() + e0y.abs());
            let m1 = 1e-3 * (e1x.abs() + e1y.abs());
            let m2 = 1e-3 * (e2x.abs() + e2y.abs());

            let ix0 = min_x.ceil().max(0.0) as usize;
            let ix1 = max_x.floor().min(res_f) as usize;
            let iy0 = min_y.ceil().max(0.0) as usize;
            let iy1 = max_y.floor().min(res_f) as usize;
            if ix1 <= ix0 || iy1 <= iy0 {
                continue;
            }
            // Pior variacao de profundidade ao longo de uma celula [ix, ix+1] x [iy, iy+1].
            let cell_d_persp = gx.min(0.0) + gy.min(0.0);
            let cell_d_ortho = gx.max(0.0) + gy.max(0.0);

            for iy in iy0..iy1 {
                let y = iy as f64;
                let row = iy * ZBUF_RES;
                let mut e0 = e0x * (ix0 as f64 - ax) + e0y * (y - ay) + off0 - m0;
                let mut e1 = e1x * (ix0 as f64 - bx) + e1y * (y - by) + off1 - m1;
                let mut e2 = e2x * (ix0 as f64 - cx) + e2y * (y - cy) + off2 - m2;
                let mut d = d_base + gx * (ix0 as f64) + gy * y;
                for ix in ix0..ix1 {
                    if e0 >= 0.0 && e1 >= 0.0 && e2 >= 0.0 {
                        if zb.perspectiva {
                            let val = (d + cell_d_persp) as f32;
                            if val > zb.buf[row + ix] {
                                zb.buf[row + ix] = val;
                            }
                        } else {
                            let val = (d + cell_d_ortho) as f32;
                            if val < zb.buf[row + ix] {
                                zb.buf[row + ix] = val;
                            }
                        }
                    }
                    e0 += e0x;
                    e1 += e1x;
                    e2 += e2x;
                    d += gx;
                }
            }
        }
        Some(zb)
    }

    /// Retorna `true` SOMENTE se o ponto `p` esta 100% matematicamente ocluido atras de uma celula.
    #[inline(always)]
    pub fn definitivamente_ocluido(&self, p: [f64; 3], params: &ParamsVista3d) -> bool {
        let (cx, cy, _, cw) = mul_mat4_w(&params.view_proj, p);
        if self.perspectiva {
            if cw <= params.eps_perto {
                return false;
            }
        } else if cw.abs() <= 1e-12 || z_view(&params.view, p) <= params.eps_perto {
            return false;
        }
        let sx = ((cx / cw * 0.5 + 0.5) * params.vp_w + params.vp_x - self.vp_x) * self.inv_w;
        let sy = ((cy / cw * 0.5 + 0.5) * params.vp_h + params.vp_y - self.vp_y) * self.inv_h;
        if sx < 0.0 || sy < 0.0 || sx >= ZBUF_RES as f64 || sy >= ZBUF_RES as f64 {
            return false;
        }
        let ix = sx as usize;
        let iy = sy as usize;
        let stored = self.buf[iy * ZBUF_RES + ix] as f64;
        if self.perspectiva {
            if stored <= 0.0 {
                return false;
            }
            let z_occ = 1.0 / stored;
            cw > z_occ + params.bias * 8.0 + 2e-3 + cw * 2e-3
        } else {
            if !stored.is_finite() {
                return false;
            }
            let zv = z_view(&params.view, p);
            zv > stored + params.bias * 8.0 + 2e-3 + zv.abs() * 1e-4
        }
    }
}
