//! Subtração de sólidos A − B sobre malhas triangulares fechadas. Mesmo método de
//! `packages/engine/src/componentes/solidoSubtracao.ts`:
//! soldar pontos → marcar encontros → retalhar faces → classificar → escolher → limpar.

mod base;
mod classe;
mod limpeza;
mod pares;
mod planos;
mod retalho;
mod tampa;
#[cfg(test)]
mod testes;

use base::{Conjunto, campo, ler_solido, unitario, Face, Pontos, Solido, TOL};
use classe::{classificar, Classe, Pedaco};
use limpeza::{fechar_juntas, sanear, sem_agulhas, sem_duplas, Tri};
use planos::{melhorar_forma, unir_planos};
use tampa::tampar;

use crate::corpos_corte::MalhaSimples;

fn vazia() -> MalhaSimples {
    MalhaSimples { positions: Vec::new(), normals: Vec::new(), indices: Vec::new() }
}

fn escrever(tris: &[Tri], pontos: &Pontos) -> MalhaSimples {
    let mut r = vazia();
    for t in tris.iter().filter(|t| t.vivo) {
        for k in 0..3 {
            r.indices.push(r.indices.len() as u32);
            r.positions.extend_from_slice(&pontos.p[t.v[k]]);
            r.normals.extend_from_slice(&t.cn[k]);
        }
    }
    r
}

/// A sem cortes: os mesmos triângulos, com vértices próprios.
fn copiar(pos: &[f64], nor: &[f64], idx: &[u32]) -> MalhaSimples {
    let mut r = vazia();
    let nv = pos.len() / 3;
    for tri in idx.chunks_exact(3) {
        if tri.iter().any(|&k| k as usize >= nv) {
            continue;
        }
        for &k in tri {
            r.indices.push(r.indices.len() as u32);
            for e in 0..3 {
                r.positions.push(pos[k as usize * 3 + e]);
                r.normals.push(nor.get(k as usize * 3 + e).copied().unwrap_or(0.0));
            }
        }
    }
    r
}

fn separados(a: &Solido, b: &Solido) -> bool {
    (0..3).any(|k| a.max[k] < b.min[k] - TOL || b.max[k] < a.min[k] - TOL)
}

pub fn subtrair(pos_a: &[f64], nor_a: &[f64], idx_a: &[u32], pos_b: &[f64], nor_b: &[f64], idx_b: &[u32]) -> MalhaSimples {
    if idx_a.len() < 3 {
        return vazia();
    }
    let mut pontos = Pontos::default();
    let mut sa = ler_solido(pos_a, nor_a, idx_a, &mut pontos);
    let mut sb = ler_solido(pos_b, nor_b, idx_b, &mut pontos);
    sanear(&mut sa, &pontos);
    sanear(&mut sb, &pontos);
    if sa.faces.is_empty() || sb.faces.is_empty() || separados(&sa, &sb) {
        return copiar(pos_a, nor_a, idx_a);
    }
    let faces: Vec<Face> = sa.faces.iter().chain(sb.faces.iter()).copied().collect();
    let na = sa.faces.len();
    let marcas = pares::marcar_encontros(&faces, na, &mut pontos);

    let mut pedacos: Vec<Pedaco> = Vec::new();
    // Pontos por onde o encontro passa: aresta entre dois deles não serve de ponte na classificação.
    let mut tocados = Conjunto::default();
    let mut fim_a = 0;
    for i in 0..faces.len() {
        if i == na {
            fim_a = pedacos.len();
        }
        let r = retalho::retalhar(&faces, i, &marcas, &mut pontos);
        pedacos.extend(r.tris.into_iter().map(|v| Pedaco { v, face: i, classe: Classe::Fora }));
        tocados.extend(r.cortes.into_iter().flat_map(|(x, y)| [x, y]));
    }
    let (de_a, de_b) = pedacos.split_at_mut(fim_a);
    classificar(de_a, &faces, &marcas.planas, &sb, &pontos, &tocados);
    classificar(de_b, &faces, &marcas.planas, &sa, &pontos, &tocados);

    let mut tris: Vec<Tri> = Vec::new();
    let (mut tirou_de_a, mut de_b_ficam) = (false, 0usize);
    for (i, t) in pedacos.iter().enumerate() {
        let de_a = i < fim_a;
        let fica = if de_a { matches!(t.classe, Classe::Fora | Classe::SobreOposto) } else { t.classe == Classe::Dentro };
        if !fica {
            tirou_de_a |= de_a;
            continue;
        }
        if !de_a {
            de_b_ficam += 1;
        }
        let f = &faces[t.face];
        let v = if de_a { t.v } else { [t.v[0], t.v[2], t.v[1]] };
        let sinal = if de_a { 1.0 } else { -1.0 };
        let n = f.n.map(|x| x * sinal);
        let cn = v.map(|id| {
            let m = match f.v.iter().position(|&w| w == id) {
                Some(k) => f.cn[k],
                None => {
                    let q = f.v.map(|w| pontos.p[w]);
                    unitario(campo(q[0], q[1], q[2], &f.cn, pontos.p[id]), f.n)
                }
            };
            m.map(|x| x * sinal)
        });
        tris.push(Tri { v, n, cn, vivo: true });
    }
    // Sem contato que mude algo: A volta como veio.
    if !tirou_de_a && de_b_ficam == 0 {
        return copiar(pos_a, nor_a, idx_a);
    }
    if marcas.houve {
        sem_duplas(&mut tris);
        fechar_juntas(&mut tris, &pontos);
        sem_agulhas(&mut tris, &pontos, TOL);
        sem_duplas(&mut tris);
        unir_planos(&mut tris, &pontos);
        melhorar_forma(&mut tris, &pontos);
        sem_duplas(&mut tris);
        tampar(&mut tris, &pontos);
    }
    escrever(&tris, &pontos)
}
