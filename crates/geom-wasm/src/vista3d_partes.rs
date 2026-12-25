//! Cena incremental de vista 3D vetorial por parte (pavimento + global).
//!
//! Permite atualizar somente o BVH e as arestas do pavimento alterado, reaproveitando
//! segmentos ja calculados de partes/arestas fora das caixas 3D alteradas.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use crate::vista3d_bvh::{
    construir_bvh, deduplicar_arestas, definir_saida_segs, ParamsVista3d, TriBvh,
};
use crate::vista3d_partes_tlas::{caixa_afetada, calcular_aresta, projetar_aabb_2d};
use crate::vista3d_zbuf::ZBufConservador;

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct ChaveAresta([i32; 6]);

#[inline(always)]
fn quant_i32(v: f32) -> i32 {
    ((v as f64) * 1e4 + 0.5).floor() as i32
}

#[inline(always)]
fn chave_canonica(e: &[f32]) -> ChaveAresta {
    let a = [quant_i32(e[0]), quant_i32(e[1]), quant_i32(e[2])];
    let b = [quant_i32(e[3]), quant_i32(e[4]), quant_i32(e[5])];
    if a <= b {
        ChaveAresta([a[0], a[1], a[2], b[0], b[1], b[2]])
    } else {
        ChaveAresta([b[0], b[1], b[2], a[0], a[1], a[2]])
    }
}

#[inline]
fn params_iguais(a: &ParamsVista3d, b: &ParamsVista3d) -> bool {
    a.view_proj == b.view_proj
        && a.view == b.view
        && a.cam_pos == b.cam_pos
        && a.dir_para_cam == b.dir_para_cam
        && a.perspectiva == b.perspectiva
        && a.eps_perto == b.eps_perto
        && a.bias == b.bias
        && a.raio_max == b.raio_max
        && a.vp_x == b.vp_x
        && a.vp_y == b.vp_y
        && a.vp_w == b.vp_w
        && a.vp_h == b.vp_h
}

pub(crate) struct PrevParte {
    pub cached_segs: Vec<f32>,
    pub edge_offsets: Vec<u32>,
    pub edge_boxes_2d: Vec<f32>,
    pub mapa: HashMap<ChaveAresta, u32>,
    pub params: ParamsVista3d,
}

pub struct ParteCena {
    pub bvh: TriBvh, pub edges: Vec<f32>,
    /// `1` se esta aresta e unica entre as partes (ordenada por `parte_id`); `0` se duplicada.
    pub edge_ativa: Vec<u8>, pub box_3d: [f32; 6], pub dirty: bool, pub last_params: Option<ParamsVista3d>,
    /// Segmentos planos `[x0, y0, x1, y1, ...]` por aresta (sem compactar).
    pub cached_segs: Vec<f32>,
    /// Indice inicial/final em `cached_segs` (em numero de `f32`) para cada aresta `s`.
    pub edge_offsets: Vec<u32>,
    /// `[min_x, min_y, max_x, max_y, d_max]` em mm de papel; `d_max = -1` se descartada antes.
    pub edge_boxes_2d: Vec<f32>,
    pub(crate) prev_data: Option<PrevParte>,
}

pub struct CenaPartesVista3d { pub partes: HashMap<u32, ParteCena>, pub ordem: Vec<u32>, pub dedup_dirty: bool, pub last_stats: [u32; 4] }

impl Default for CenaPartesVista3d {
    fn default() -> Self { Self { partes: HashMap::new(), ordem: Vec::new(), dedup_dirty: false, last_stats: [0; 4] } }
}

thread_local! {
    static CENAS_PARTES: RefCell<HashMap<u32, CenaPartesVista3d>> = RefCell::new(HashMap::new());
    static PROX_HANDLE_PARTES: RefCell<u32> = const { RefCell::new(1) };
}

fn calcular_box_3d(bvh: &TriBvh, edges: &[f32]) -> [f32; 6] {
    let mut b = if bvh.bounds.len() >= 6 {
        [bvh.bounds[0], bvh.bounds[1], bvh.bounds[2], bvh.bounds[3], bvh.bounds[4], bvh.bounds[5]]
    } else {
        [f32::INFINITY, f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY]
    };
    let n = edges.len() / 6;
    for s in 0..n {
        let i = s * 6;
        for k in 0..2 {
            let o = i + k * 3;
            let (x, y, z) = (edges[o], edges[o + 1], edges[o + 2]);
            if x < b[0] { b[0] = x; }
            if y < b[1] { b[1] = y; }
            if z < b[2] { b[2] = z; }
            if x > b[3] { b[3] = x; }
            if y > b[4] { b[4] = y; }
            if z > b[5] { b[5] = z; }
        }
    }
    b
}

impl CenaPartesVista3d {
    pub fn definir_parte(&mut self, parte_id: u32, pos: Vec<f32>, idx: Vec<u32>, edges_in: &[f32]) {
        let (edges, _, _) = deduplicar_arestas(edges_in);
        let bvh = construir_bvh(pos, idx);
        let box_3d = calcular_box_3d(&bvh, &edges);
        let n_edges = edges.len() / 6;
        let prev_data = if let Some(prev) = self.partes.remove(&parte_id) {
            if let Some(lp) = prev.last_params {
                let n_prev = prev.edges.len() / 6;
                if prev.edge_offsets.len() == n_prev + 1 && prev.edge_boxes_2d.len() == n_prev * 5 {
                    let mut mapa = HashMap::with_capacity(n_prev);
                    for s in 0..n_prev {
                        if prev.edge_ativa[s] == 0 { continue; }
                        let o = s * 6;
                        mapa.insert(chave_canonica(&prev.edges[o..o + 6]), s as u32);
                    }
                    Some(PrevParte {
                        cached_segs: prev.cached_segs,
                        edge_offsets: prev.edge_offsets,
                        edge_boxes_2d: prev.edge_boxes_2d,
                        mapa,
                        params: lp,
                    })
                } else { None }
            } else { prev.prev_data }
        } else {
            self.ordem.push(parte_id);
            self.ordem.sort_unstable();
            None
        };
        self.partes.insert(parte_id, ParteCena {
            bvh, edges, edge_ativa: vec![1; n_edges], box_3d, dirty: true, last_params: None,
            cached_segs: Vec::new(), edge_offsets: Vec::new(), edge_boxes_2d: Vec::new(),
            prev_data,
        });
        self.dedup_dirty = true;
    }

    pub fn remover_parte(&mut self, parte_id: u32) {
        if self.partes.remove(&parte_id).is_some() {
            self.ordem.retain(|&id| id != parte_id);
            self.dedup_dirty = true;
        }
    }

    fn garantir_dedup_cruzada(&mut self) {
        if !self.dedup_dirty { return; }
        let caixas: Vec<(u32, [f32; 6])> = self.ordem.iter()
            .filter_map(|&pid| self.partes.get(&pid).map(|p| (pid, p.box_3d)))
            .collect();
        let eps = 1e-3f32;
        let overlap = |a: &[f32; 6], b: &[f32; 6]| -> bool {
            a[3] + eps >= b[0] && a[0] - eps <= b[3]
                && a[4] + eps >= b[1] && a[1] - eps <= b[4]
                && a[5] + eps >= b[2] && a[2] - eps <= b[5]
        };
        let mut vistas: HashSet<ChaveAresta> = HashSet::new();
        for &(pid, b_self) in &caixas {
            let outros: Vec<[f32; 6]> = caixas.iter()
                .filter(|&&(oid, ob)| oid != pid && overlap(&b_self, &ob))
                .map(|&(_, ob)| ob)
                .collect();
            let Some(p) = self.partes.get_mut(&pid) else { continue; };
            let n = p.edges.len() / 6;
            p.edge_ativa.resize(n, 1);
            if outros.is_empty() {
                for s in 0..n {
                    if p.edge_ativa[s] != 1 { p.edge_ativa[s] = 1; p.dirty = true; }
                }
                continue;
            }
            for s in 0..n {
                let o = s * 6;
                let (x0, y0, z0) = (p.edges[o], p.edges[o + 1], p.edges[o + 2]);
                let (x1, y1, z1) = (p.edges[o + 3], p.edges[o + 4], p.edges[o + 5]);
                let eb = [x0.min(x1), y0.min(y1), z0.min(z1), x0.max(x1), y0.max(y1), z0.max(z1)];
                let ativa = if outros.iter().any(|ob| overlap(&eb, ob)) {
                    if vistas.insert(chave_canonica(&p.edges[o..o + 6])) { 1 } else { 0 }
                } else {
                    1
                };
                if p.edge_ativa[s] != ativa {
                    p.edge_ativa[s] = ativa;
                    p.dirty = true;
                }
            }
        }
        self.dedup_dirty = false;
    }
}

pub fn linhas_ocultas_partes(
    cena: &mut CenaPartesVista3d,
    params: &ParamsVista3d,
    caixas_3d: &[[f32; 6]],
) -> Vec<f32> {
    cena.garantir_dedup_cruzada();
    let ordem = cena.ordem.clone();
    if ordem.is_empty() {
        cena.last_stats = [0; 4];
        return Vec::new();
    }
    let mut caixas_2d: Vec<[f64; 5]> = Vec::new();
    let mut tudo_invalido = caixas_3d.is_empty();
    if !tudo_invalido {
        let margem_mm = 1.5;
        for bb in caixas_3d {
            if let Some(c) = projetar_aabb_2d(bb, params, margem_mm) {
                caixas_2d.push(c);
            } else {
                tudo_invalido = true;
                break;
            }
        }
    }
    let alguma_full = tudo_invalido || ordem.iter().any(|pid| {
        let p = &cena.partes[pid];
        if p.dirty {
            p.prev_data.as_ref().map_or(true, |pd| !params_iguais(&pd.params, params))
        } else {
            p.last_params.map_or(true, |lp| !params_iguais(&lp, params))
        }
    });
    let zbuf = if alguma_full {
        let total_tris: usize = cena.partes.values().map(|p| p.bvh.indices.len() / 3).sum();
        if total_tris >= 128 {
            ZBufConservador::vazio(params).map(|mut zb| {
                for &pid in &ordem { zb.rasterizar_bvh(&cena.partes[&pid].bvh, params); }
                zb.construir_mips();
                zb
            })
        } else { None }
    } else { None };

    let mut resultados: HashMap<u32, (Vec<f32>, Vec<u32>, Vec<f32>)> = HashMap::new();
    let (mut partes_reap, mut arestas_reap, mut arestas_recalc) = (0u32, 0u32, 0u32);
    let mut vis_buf = Vec::new();
    let refs_partes: Vec<&ParteCena> = ordem.iter().map(|pid| &cena.partes[pid]).collect();
    for &pid in &ordem {
        let p = &cena.partes[&pid];
        let n = p.edges.len() / 6;
        let pode_cache = !tudo_invalido && !p.dirty
            && p.last_params.map_or(false, |lp| params_iguais(&lp, params))
            && p.edge_offsets.len() == n + 1 && p.edge_boxes_2d.len() == n * 5;
        let prev_ok = !tudo_invalido && p.dirty
            && p.prev_data.as_ref().map_or(false, |pd| params_iguais(&pd.params, params));
        let mut novo_segs = Vec::with_capacity(if pode_cache { p.cached_segs.len() } else { n * 4 });
        let (mut novo_off, mut novo_boxes) = (Vec::with_capacity(n + 1), Vec::with_capacity(n * 5));
        novo_off.push(0);
        let mut tocou = false;
        for s in 0..n {
            if p.edge_ativa[s] == 0 {
                novo_boxes.extend_from_slice(&[0.0, 0.0, 0.0, 0.0, -1.0]);
                novo_off.push(novo_segs.len() as u32);
                continue;
            }
            if pode_cache {
                let eb = &p.edge_boxes_2d[s * 5..s * 5 + 5];
                if !caixa_afetada(eb, &caixas_2d, params.bias) {
                    novo_segs.extend_from_slice(&p.cached_segs[p.edge_offsets[s] as usize..p.edge_offsets[s + 1] as usize]);
                    novo_boxes.extend_from_slice(eb);
                    novo_off.push(novo_segs.len() as u32);
                    arestas_reap += 1;
                    continue;
                }
            } else if prev_ok {
                let pd = p.prev_data.as_ref().unwrap();
                let o = s * 6;
                if let Some(&ps) = pd.mapa.get(&chave_canonica(&p.edges[o..o + 6])) {
                    let ps = ps as usize;
                    let eb = &pd.edge_boxes_2d[ps * 5..ps * 5 + 5];
                    if !caixa_afetada(eb, &caixas_2d, params.bias) {
                        let ini = pd.edge_offsets[ps] as usize;
                        let fim = pd.edge_offsets[ps + 1] as usize;
                        novo_segs.extend_from_slice(&pd.cached_segs[ini..fim]);
                        novo_boxes.extend_from_slice(eb);
                        novo_off.push(novo_segs.len() as u32);
                        arestas_reap += 1;
                        continue;
                    }
                }
            }
            tocou = true;
            let eb = calcular_aresta(&p.edges, s, &refs_partes, params, zbuf.as_ref(), &mut vis_buf, &mut novo_segs);
            novo_boxes.extend_from_slice(&eb);
            novo_off.push(novo_segs.len() as u32);
            arestas_recalc += 1;
        }
        if pode_cache && !tocou { partes_reap += 1; }
        if tocou || !pode_cache { resultados.insert(pid, (novo_segs, novo_off, novo_boxes)); }
    }

    let mut total_out = 0usize;
    for &pid in &ordem {
        if let Some((segs, off, boxes)) = resultados.remove(&pid) {
            if let Some(p) = cena.partes.get_mut(&pid) {
                total_out += segs.len();
                p.cached_segs = segs;
                p.edge_offsets = off;
                p.edge_boxes_2d = boxes;
                p.last_params = Some(*params);
                p.dirty = false;
                p.prev_data = None;
            }
        } else if let Some(p) = cena.partes.get_mut(&pid) {
            p.prev_data = None;
            total_out += p.cached_segs.len();
        }
    }

    let mut out = Vec::with_capacity(total_out);
    for &pid in &ordem {
        out.extend_from_slice(&cena.partes[&pid].cached_segs);
    }
    cena.last_stats = [ordem.len() as u32, partes_reap, arestas_reap, arestas_recalc];
    out
}

// ---------------------------------------------------------------------------------------------------------------------
// Exports C para WebAssembly

#[no_mangle]
pub extern "C" fn vista3d_partes_criar() -> u32 {
    let handle = PROX_HANDLE_PARTES.with(|h| { let mut g = h.borrow_mut(); let a = *g; *g = a.wrapping_add(1).max(1); a });
    CENAS_PARTES.with(|m| { m.borrow_mut().insert(handle, CenaPartesVista3d::default()); });
    handle
}

#[no_mangle]
pub extern "C" fn vista3d_partes_destruir(handle: u32) { CENAS_PARTES.with(|m| { m.borrow_mut().remove(&handle); }); }

#[no_mangle]
pub extern "C" fn vista3d_partes_definir(
    handle: u32, parte_id: u32, pos_ptr: *const f32, pos_len: usize,
    idx_ptr: *const u32, idx_len: usize, edges_ptr: *const f32, edges_len: usize,
) -> u32 {
    let pos = if pos_ptr.is_null() || pos_len == 0 { Vec::new() } else { unsafe { std::slice::from_raw_parts(pos_ptr, pos_len) }.to_vec() };
    let idx = if idx_ptr.is_null() || idx_len == 0 { Vec::new() } else { unsafe { std::slice::from_raw_parts(idx_ptr, idx_len) }.to_vec() };
    let edges = if edges_ptr.is_null() || edges_len == 0 { &[][..] } else { unsafe { std::slice::from_raw_parts(edges_ptr, edges_len) } };
    CENAS_PARTES.with(|m| m.borrow_mut().get_mut(&handle).map_or(0, |c| { c.definir_parte(parte_id, pos, idx, edges); 1 }))
}

#[no_mangle]
pub extern "C" fn vista3d_partes_remover(handle: u32, parte_id: u32) {
    CENAS_PARTES.with(|m| { if let Some(c) = m.borrow_mut().get_mut(&handle) { c.remover_parte(parte_id); } });
}

#[no_mangle]
pub extern "C" fn vista3d_partes_linhas_ocultas(
    handle: u32,
    params_ptr: *const f64,
    caixas_ptr: *const f32,
    n_caixas: usize,
) -> usize {
    if params_ptr.is_null() { return 0; }
    let p = unsafe { std::slice::from_raw_parts(params_ptr, 46) };
    let mut view_proj = [0.0f64; 16]; view_proj.copy_from_slice(&p[0..16]);
    let mut view = [0.0f64; 16]; view.copy_from_slice(&p[16..32]);
    let params = ParamsVista3d {
        view_proj, view,
        cam_pos: [p[32], p[33], p[34]],
        dir_para_cam: [p[35], p[36], p[37]],
        perspectiva: p[38] != 0.0,
        eps_perto: p[39], bias: p[40], raio_max: p[41],
        vp_x: p[42], vp_y: p[43], vp_w: p[44], vp_h: p[45],
    };
    let mut caixas = Vec::with_capacity(n_caixas);
    if !caixas_ptr.is_null() && n_caixas > 0 {
        let raw = unsafe { std::slice::from_raw_parts(caixas_ptr, n_caixas * 6) };
        for i in 0..n_caixas {
            let o = i * 6;
            caixas.push([raw[o], raw[o + 1], raw[o + 2], raw[o + 3], raw[o + 4], raw[o + 5]]);
        }
    }
    let segs = CENAS_PARTES.with(|m| {
        if let Some(c) = m.borrow_mut().get_mut(&handle) {
            linhas_ocultas_partes(c, &params, &caixas)
        } else {
            Vec::new()
        }
    });
    definir_saida_segs(segs)
}

#[no_mangle]
pub extern "C" fn vista3d_partes_stats(handle: u32, out_ptr: *mut u32) -> u32 {
    if out_ptr.is_null() { return 0; }
    CENAS_PARTES.with(|m| {
        let map = m.borrow();
        let Some(c) = map.get(&handle) else { return 0; };
        unsafe {
            for i in 0..4 { *out_ptr.add(i) = c.last_stats[i]; }
        }
        1
    })
}
