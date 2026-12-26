//! Cena incremental de vista 3D vetorial por parte (pavimento + global).
//!
//! Permite atualizar somente o BVH e as arestas do pavimento alterado, reaproveitando
//! segmentos ja calculados de partes/arestas fora das caixas 3D alteradas.

use std::collections::{HashMap, HashSet};

use crate::vista3d_bvh::{construir_bvh, deduplicar_arestas, ParamsVista3d, TriBvh};
use crate::vista3d_partes_regioes::{triangulos_alterados, Caixa};

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct ChaveAresta([i32; 6]);

#[inline(always)]
fn quant_i32(v: f32) -> i32 {
    ((v as f64) * 1e4 + 0.5).floor() as i32
}

#[inline(always)]
pub(crate) fn chave_canonica(e: &[f32]) -> ChaveAresta {
    let a = [quant_i32(e[0]), quant_i32(e[1]), quant_i32(e[2])];
    let b = [quant_i32(e[3]), quant_i32(e[4]), quant_i32(e[5])];
    if a <= b {
        ChaveAresta([a[0], a[1], a[2], b[0], b[1], b[2]])
    } else {
        ChaveAresta([b[0], b[1], b[2], a[0], a[1], a[2]])
    }
}

#[inline]
pub(crate) fn params_iguais(a: &ParamsVista3d, b: &ParamsVista3d) -> bool {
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
    pub bvh: TriBvh,
    pub edges: Vec<f32>,
    /// `1` se esta aresta e unica entre as partes (ordenada por `parte_id`); `0` se duplicada.
    pub edge_ativa: Vec<u8>,
    pub box_3d: [f32; 6],
    pub dirty: bool,
    pub last_params: Option<ParamsVista3d>,
    /// Segmentos planos `[x0, y0, x1, y1, ...]` por aresta (sem compactar).
    pub cached_segs: Vec<f32>,
    /// Indice inicial/final em `cached_segs` (em numero de `f32`) para cada aresta `s`.
    pub edge_offsets: Vec<u32>,
    /// `[min_x, min_y, max_x, max_y, d_max]` em mm de papel; `d_max = -1` se descartada antes.
    pub edge_boxes_2d: Vec<f32>,
    pub(crate) prev_data: Option<PrevParte>,
}

pub struct CenaPartesVista3d {
    pub partes: HashMap<u32, ParteCena>,
    pub ordem: Vec<u32>,
    pub dedup_dirty: bool,
    pub last_stats: [u32; 4],
    /// Onde os triângulos mudaram desde o último cálculo; só o cálculo esvazia.
    pub(crate) regioes: Vec<Caixa>,
}

impl Default for CenaPartesVista3d {
    fn default() -> Self {
        Self {
            partes: HashMap::new(),
            ordem: Vec::new(),
            dedup_dirty: false,
            last_stats: [0; 4],
            regioes: Vec::new(),
        }
    }
}

fn calcular_box_3d(bvh: &TriBvh, edges: &[f32]) -> [f32; 6] {
    let mut b = if bvh.bounds.len() >= 6 {
        [
            bvh.bounds[0],
            bvh.bounds[1],
            bvh.bounds[2],
            bvh.bounds[3],
            bvh.bounds[4],
            bvh.bounds[5],
        ]
    } else {
        [
            f32::INFINITY,
            f32::INFINITY,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NEG_INFINITY,
            f32::NEG_INFINITY,
        ]
    };
    let n = edges.len() / 6;
    for s in 0..n {
        let i = s * 6;
        for k in 0..2 {
            let o = i + k * 3;
            let (x, y, z) = (edges[o], edges[o + 1], edges[o + 2]);
            if x < b[0] {
                b[0] = x;
            }
            if y < b[1] {
                b[1] = y;
            }
            if z < b[2] {
                b[2] = z;
            }
            if x > b[3] {
                b[3] = x;
            }
            if y > b[4] {
                b[4] = y;
            }
            if z > b[5] {
                b[5] = z;
            }
        }
    }
    b
}

impl CenaPartesVista3d {
    pub fn definir_parte(&mut self, parte_id: u32, pos: Vec<f32>, idx: Vec<u32>, edges_in: &[f32]) {
        let (edges, _, _) = deduplicar_arestas(edges_in);
        // Redefinir com a mesma geometria (vizinho por cota, parte global) mantém tudo o que já estava calculado.
        if let Some(p) = self.partes.get(&parte_id) {
            if p.bvh.positions == pos && p.bvh.indices == idx && p.edges == edges {
                return;
            }
        }
        let bvh = construir_bvh(pos, idx);
        let box_3d = calcular_box_3d(&bvh, &edges);
        let n_edges = edges.len() / 6;
        // Sem nada calculado ainda (primeira abertura) não há o que invalidar.
        if self.tem_calculado() {
            let antes = self.partes.get(&parte_id).map(|p| &p.bvh);
            triangulos_alterados(antes, Some(&bvh), &mut self.regioes);
        }
        let prev_data = if let Some(prev) = self.partes.remove(&parte_id) {
            if let Some(lp) = prev.last_params {
                let n_prev = prev.edges.len() / 6;
                if prev.edge_offsets.len() == n_prev + 1 && prev.edge_boxes_2d.len() == n_prev * 5 {
                    let mut mapa = HashMap::with_capacity(n_prev);
                    for s in 0..n_prev {
                        if prev.edge_ativa[s] == 0 {
                            continue;
                        }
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
                } else {
                    None
                }
            } else {
                prev.prev_data
            }
        } else {
            self.ordem.push(parte_id);
            self.ordem.sort_unstable();
            None
        };
        self.partes.insert(
            parte_id,
            ParteCena {
                bvh,
                edges,
                edge_ativa: vec![1; n_edges],
                box_3d,
                dirty: true,
                last_params: None,
                cached_segs: Vec::new(),
                edge_offsets: Vec::new(),
                edge_boxes_2d: Vec::new(),
                prev_data,
            },
        );
        self.dedup_dirty = true;
    }

    fn tem_calculado(&self) -> bool {
        self.partes.values().any(|p| p.last_params.is_some() || p.prev_data.is_some())
    }

    pub fn remover_parte(&mut self, parte_id: u32) {
        if let Some(parte) = self.partes.remove(&parte_id) {
            triangulos_alterados(Some(&parte.bvh), None, &mut self.regioes);
            self.ordem.retain(|&id| id != parte_id);
            self.dedup_dirty = true;
        }
    }

    pub(crate) fn garantir_dedup_cruzada(&mut self) {
        if !self.dedup_dirty {
            return;
        }
        let caixas: Vec<(u32, [f32; 6])> = self
            .ordem
            .iter()
            .filter_map(|&pid| self.partes.get(&pid).map(|p| (pid, p.box_3d)))
            .collect();
        let eps = 1e-3f32;
        let overlap = |a: &[f32; 6], b: &[f32; 6]| -> bool {
            a[3] + eps >= b[0]
                && a[0] - eps <= b[3]
                && a[4] + eps >= b[1]
                && a[1] - eps <= b[4]
                && a[5] + eps >= b[2]
                && a[2] - eps <= b[5]
        };
        let mut vistas: HashSet<ChaveAresta> = HashSet::new();
        for &(pid, b_self) in &caixas {
            let outros: Vec<[f32; 6]> = caixas
                .iter()
                .filter(|&&(oid, ob)| oid != pid && overlap(&b_self, &ob))
                .map(|&(_, ob)| ob)
                .collect();
            let Some(p) = self.partes.get_mut(&pid) else {
                continue;
            };
            let n = p.edges.len() / 6;
            p.edge_ativa.resize(n, 1);
            if outros.is_empty() {
                for s in 0..n {
                    if p.edge_ativa[s] != 1 {
                        p.edge_ativa[s] = 1;
                        p.dirty = true;
                    }
                }
                continue;
            }
            for s in 0..n {
                let o = s * 6;
                let (x0, y0, z0) = (p.edges[o], p.edges[o + 1], p.edges[o + 2]);
                let (x1, y1, z1) = (p.edges[o + 3], p.edges[o + 4], p.edges[o + 5]);
                let eb = [
                    x0.min(x1),
                    y0.min(y1),
                    z0.min(z1),
                    x0.max(x1),
                    y0.max(y1),
                    z0.max(z1),
                ];
                let ativa = if outros.iter().any(|ob| overlap(&eb, ob)) {
                    if vistas.insert(chave_canonica(&p.edges[o..o + 6])) {
                        1
                    } else {
                        0
                    }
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
