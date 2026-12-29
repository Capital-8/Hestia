//! Linhas ocultas da cena por partes: reaproveita o que não foi tocado e recalcula o resto.

use std::collections::HashMap;

use crate::vista3d_bvh::ParamsVista3d;
use crate::vista3d_partes::{chave_canonica, params_iguais, CenaPartesVista3d, ParteCena};
use crate::vista3d_partes_regioes::{caixa_afetada, projetar_aabb_2d};
use crate::vista3d_partes_tlas::calcular_aresta;
use crate::vista3d_zbuf::ZBufConservador;

/// Traços visíveis de todas as partes. Reaproveita o calculado com os mesmos parâmetros fora das regiões onde os
/// triângulos mudaram desde o último cálculo (guardadas na própria cena).
pub fn linhas_ocultas_partes(cena: &mut CenaPartesVista3d, params: &ParamsVista3d) -> Vec<f32> {
    cena.garantir_dedup_cruzada();
    let ordem = cena.ordem.clone();
    if ordem.is_empty() {
        cena.regioes.clear();
        cena.last_stats = [0; 4];
        return Vec::new();
    }
    let mut caixas_2d: Vec<[f64; 5]> = Vec::with_capacity(cena.regioes.len());
    let mut tudo_invalido = false;
    let margem_mm = 1.5;
    for bb in &cena.regioes {
        if let Some(c) = projetar_aabb_2d(bb, params, margem_mm) {
            caixas_2d.push(c);
        } else {
            tudo_invalido = true;
            break;
        }
    }
    let alguma_full = tudo_invalido
        || ordem.iter().any(|pid| {
            let p = &cena.partes[pid];
            if p.dirty {
                p.prev_data
                    .as_ref()
                    .map_or(true, |pd| !params_iguais(&pd.params, params))
            } else {
                p.last_params.map_or(true, |lp| !params_iguais(&lp, params))
            }
        });
    let zbuf = if alguma_full {
        let total_tris: usize = cena.partes.values().map(|p| p.bvh.indices.len() / 3).sum();
        if total_tris >= 128 {
            ZBufConservador::vazio(params).map(|mut zb| {
                for &pid in &ordem {
                    zb.rasterizar_bvh(&cena.partes[&pid].bvh, params);
                }
                zb.construir_mips();
                zb
            })
        } else {
            None
        }
    } else {
        None
    };

    let mut resultados: HashMap<u32, (Vec<f32>, Vec<u32>, Vec<f32>)> = HashMap::new();
    let (mut partes_reap, mut arestas_reap, mut arestas_recalc) = (0u32, 0u32, 0u32);
    let mut vis_buf = Vec::new();
    let refs_partes: Vec<&ParteCena> = ordem.iter().map(|pid| &cena.partes[pid]).collect();
    for &pid in &ordem {
        let p = &cena.partes[&pid];
        let n = p.edges.len() / 6;
        let pode_cache = !tudo_invalido
            && !p.dirty
            && p.last_params.map_or(false, |lp| params_iguais(&lp, params))
            && p.edge_offsets.len() == n + 1
            && p.edge_boxes_2d.len() == n * 5;
        let prev_ok = !tudo_invalido
            && p.dirty
            && p.prev_data
                .as_ref()
                .map_or(false, |pd| params_iguais(&pd.params, params));
        let mut novo_segs = Vec::with_capacity(if pode_cache {
            p.cached_segs.len()
        } else {
            n * 4
        });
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
                    novo_segs.extend_from_slice(
                        &p.cached_segs[p.edge_offsets[s] as usize..p.edge_offsets[s + 1] as usize],
                    );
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
            let eb = calcular_aresta(
                &p.edges,
                s,
                &refs_partes,
                params,
                zbuf.as_ref(),
                &mut vis_buf,
                &mut novo_segs,
            );
            novo_boxes.extend_from_slice(&eb);
            novo_off.push(novo_segs.len() as u32);
            arestas_recalc += 1;
        }
        if pode_cache && !tocou {
            partes_reap += 1;
        }
        if tocou || !pode_cache {
            resultados.insert(pid, (novo_segs, novo_off, novo_boxes));
        }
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
    cena.regioes.clear();
    cena.last_stats = [
        ordem.len() as u32,
        partes_reap,
        arestas_reap,
        arestas_recalc,
    ];
    out
}
