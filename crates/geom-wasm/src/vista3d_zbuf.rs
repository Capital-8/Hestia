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
    /// Piramide Hi-Z conservadora (niveis 256, 128, ..., 1) para descartar arestas inteiras em O(1).
    pub mips: Vec<Vec<f32>>,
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
    pub fn vazio(params: &ParamsVista3d) -> Option<Self> {
        if !(params.vp_w > 1e-6 && params.vp_h > 1e-6) {
            return None;
        }
        let init = if params.perspectiva { 0.0f32 } else { f32::INFINITY };
        Some(Self {
            buf: vec![init; ZBUF_RES * ZBUF_RES],
            mips: Vec::new(),
            perspectiva: params.perspectiva,
            vp_x: params.vp_x,
            vp_y: params.vp_y,
            inv_w: (ZBUF_RES as f64) / params.vp_w,
            inv_h: (ZBUF_RES as f64) / params.vp_h,
        })
    }

    pub fn construir(bvh: &TriBvh, params: &ParamsVista3d) -> Option<Self> {
        let mut zb = Self::vazio(params)?;
        zb.rasterizar_bvh(bvh, params);
        zb.construir_mips();
        Some(zb)
    }

    pub fn construir_mips(&mut self) {
        self.mips.clear();
        let mut prev_res = ZBUF_RES;
        let mut prev_ref: &[f32] = &self.buf;
        let mut mip_bufs: Vec<Vec<f32>> = Vec::with_capacity(9);
        while prev_res > 1 {
            let res = prev_res >> 1;
            let mut next = vec![0.0f32; res * res];
            for y in 0..res {
                let py0 = (y << 1) * prev_res;
                let py1 = py0 + prev_res;
                let row = y * res;
                for x in 0..res {
                    let px = x << 1;
                    let a = prev_ref[py0 + px];
                    let b = prev_ref[py0 + px + 1];
                    let c = prev_ref[py1 + px];
                    let d = prev_ref[py1 + px + 1];
                    next[row + x] = if self.perspectiva {
                        a.min(b).min(c).min(d)
                    } else {
                        a.max(b).max(c).max(d)
                    };
                }
            }
            mip_bufs.push(next);
            prev_res = res;
            prev_ref = mip_bufs.last().unwrap().as_slice();
        }
        self.mips = mip_bufs;
    }

    pub fn rasterizar_bvh(&mut self, bvh: &TriBvh, params: &ParamsVista3d) {
        let zb = self;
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
    }

    /// Teste Hi-Z conservador de aresta inteira: retorna `true` SOMENTE se todo o retangulo
    /// projetado estiver estritamente atras de oclusores mais proximos que a ponta mais perto.
    #[inline]
    pub fn aresta_definitivamente_ocluida(
        &self,
        a: [f64; 3],
        b: [f64; 3],
        pa: (f64, f64),
        pb: (f64, f64),
        params: &ParamsVista3d,
    ) -> bool {
        if self.mips.is_empty() {
            return false;
        }
        let (da, db) = if self.perspectiva {
            let wa = mul_mat4_w(&params.view_proj, a).3;
            let wb = mul_mat4_w(&params.view_proj, b).3;
            if wa <= params.eps_perto || wb <= params.eps_perto {
                return false;
            }
            (wa, wb)
        } else {
            let za = z_view(&params.view, a);
            let zb_v = z_view(&params.view, b);
            if za <= params.eps_perto || zb_v <= params.eps_perto {
                return false;
            }
            (za, zb_v)
        };
        let d_min = da.min(db);
        let max_res = (ZBUF_RES - 1) as f64;
        let gx0 = (pa.0 - self.vp_x) * self.inv_w;
        let gx1 = (pb.0 - self.vp_x) * self.inv_w;
        let gy0 = (pa.1 - self.vp_y) * self.inv_h;
        let gy1 = (pb.1 - self.vp_y) * self.inv_h;
        let min_x = gx0.min(gx1);
        let max_x = gx0.max(gx1);
        let min_y = gy0.min(gy1);
        let max_y = gy0.max(gy1);
        if min_x < 0.0 || min_y < 0.0 || max_x > max_res || max_y > max_res {
            return false;
        }
        let ix0 = min_x as usize;
        let ix1 = max_x as usize;
        let iy0 = min_y as usize;
        let iy1 = max_y as usize;
        let mut level = 0usize;
        while level < self.mips.len() && (((ix1 >> level) - (ix0 >> level)) > 1 || ((iy1 >> level) - (iy0 >> level)) > 1) {
            level += 1;
        }
        let (buf, res) = if level == 0 {
            (self.buf.as_slice(), ZBUF_RES)
        } else if level <= self.mips.len() {
            (self.mips[level - 1].as_slice(), ZBUF_RES >> level)
        } else {
            return false;
        };
        let lx0 = ix0 >> level;
        let lx1 = (ix1 >> level).min(res - 1);
        let ly0 = iy0 >> level;
        let ly1 = (iy1 >> level).min(res - 1);
        let mut occ = if self.perspectiva { f32::INFINITY } else { f32::NEG_INFINITY };
        for y in ly0..=ly1 {
            let row = y * res;
            for x in lx0..=lx1 {
                let v = buf[row + x];
                if self.perspectiva {
                    if v <= 0.0 { return false; }
                    if v < occ { occ = v; }
                } else {
                    if !v.is_finite() { return false; }
                    if v > occ { occ = v; }
                }
            }
        }
        let occ_f = occ as f64;
        if self.perspectiva {
            let z_occ = 1.0 / occ_f;
            d_min > z_occ + params.bias * 8.0 + 2e-3 + d_min * 2e-3
        } else {
            d_min > occ_f + params.bias * 8.0 + 2e-3 + d_min.abs() * 1e-4
        }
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
