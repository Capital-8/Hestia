//! Etapa 3: cada pedaço fica dentro, fora ou sobre o outro sólido.

use std::f64::consts::PI;

use super::base::{Conjunto, Mapa, altura, chave, cross, dot, norma, sub, Face, Pontos, Solido, TOL, V3};

#[derive(Clone, Copy, PartialEq)]
pub enum Classe {
    Fora,
    Dentro,
    SobreIgual,
    SobreOposto,
}

pub struct Pedaco {
    pub v: [usize; 3],
    /// Face de origem.
    pub face: usize,
    pub classe: Classe,
}

/// Número de voltas da superfície em torno de `p` (≈1 dentro, ≈0 fora de um sólido fechado).
fn voltas(s: &Solido, pontos: &Pontos, p: V3) -> f64 {
    let mut soma = 0.0;
    for f in &s.faces {
        let (a, b, c) = (sub(pontos.p[f.v[0]], p), sub(pontos.p[f.v[1]], p), sub(pontos.p[f.v[2]], p));
        let (la, lb, lc) = (norma(a), norma(b), norma(c));
        soma += dot(a, cross(b, c)).atan2(la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb);
    }
    soma / (2.0 * PI)
}

fn centro(pontos: &Pontos, v: [usize; 3]) -> V3 {
    let (a, b, c) = (pontos.p[v[0]], pontos.p[v[1]], pontos.p[v[2]]);
    [(a[0] + b[0] + c[0]) / 3.0, (a[1] + b[1] + c[1]) / 3.0, (a[2] + b[2] + c[2]) / 3.0]
}

/// `p` cai sobre a face `g` (no plano e dentro do triângulo)?
fn sobre(pontos: &Pontos, g: &Face, p: V3) -> bool {
    if dot(sub(p, pontos.p[g.v[0]]), g.n).abs() > 4.0 * TOL {
        return false;
    }
    (0..3).all(|k| {
        let a = pontos.p[g.v[k]];
        let m = cross(g.n, sub(pontos.p[g.v[(k + 1) % 3]], a));
        dot(sub(p, a), m) >= -TOL * norma(m)
    })
}

/// O grupo está dentro de `outro`? Basta o maior pedaço quando ele tem corpo e o número de voltas sai inteiro (sólido
/// fechado, longe da superfície); nos outros casos os três maiores decidem por maioria.
fn decidir(grupo: &[usize], pedacos: &[Pedaco], outro: &Solido, pontos: &Pontos) -> bool {
    let mut maiores: Vec<(usize, f64)> = grupo
        .iter()
        .map(|&j| {
            let v = pedacos[j].v;
            (j, norma(cross(sub(pontos.p[v[1]], pontos.p[v[0]]), sub(pontos.p[v[2]], pontos.p[v[0]]))))
        })
        .collect();
    maiores.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    maiores.truncate(3);
    let (mut dentro, mut vistos) = (0, 0);
    for &(j, _) in &maiores {
        let v = pedacos[j].v;
        let c = centro(pontos, v);
        let fora = (0..3).any(|k| c[k] < outro.min[k] - TOL || c[k] > outro.max[k] + TOL);
        let w = if fora { 0.0 } else { voltas(outro, pontos, c).abs() };
        if w > 0.5 {
            dentro += 1;
        }
        vistos += 1;
        if vistos == 1 && (w - w.round()).abs() < 1e-3 && altura(pontos.p[v[0]], pontos.p[v[1]], pontos.p[v[2]]) > 100.0 * TOL {
            return w > 0.5;
        }
        // Maioria já formada: o que falta não muda o resultado.
        if 2 * dentro > maiores.len() || 2 * (vistos - dentro) >= maiores.len() {
            break;
        }
    }
    2 * dentro > maiores.len()
}

/// Classifica os pedaços de um sólido contra `outro`. Os que estão no plano de uma face do outro são testados um a um;
/// o restante é agrupado por vizinhança sem atravessar arestas do encontro, e cada grupo é testado uma vez.
pub fn classificar(
    pedacos: &mut [Pedaco],
    faces: &[Face],
    planas: &[Vec<usize>],
    outro: &Solido,
    pontos: &Pontos,
    tocados: &Conjunto<usize>,
) {
    let n = pedacos.len();
    let mut feito = vec![false; n];
    let mut por_aresta: Mapa<u64, Vec<usize>> = Mapa::default();
    for i in 0..n {
        let v = pedacos[i].v;
        let origem = pedacos[i].face;
        if !planas[origem].is_empty() {
            let c = centro(pontos, v);
            if let Some(&j) = planas[origem].iter().find(|&&j| sobre(pontos, &faces[j], c)) {
                pedacos[i].classe = if dot(faces[origem].n, faces[j].n) > 0.0 { Classe::SobreIgual } else { Classe::SobreOposto };
                feito[i] = true;
                continue;
            }
        }
        for k in 0..3 {
            let (x, y) = (v[k], v[(k + 1) % 3]);
            if !(tocados.contains(&x) && tocados.contains(&y)) {
                por_aresta.entry(chave(x, y)).or_default().push(i);
            }
        }
    }
    for i in 0..n {
        if feito[i] {
            continue;
        }
        let mut grupo = vec![i];
        feito[i] = true;
        let mut g = 0;
        while g < grupo.len() {
            let v = pedacos[grupo[g]].v;
            for k in 0..3 {
                let vizinhos = por_aresta.get(&chave(v[k], v[(k + 1) % 3])).map(Vec::as_slice).unwrap_or(&[]);
                // Aresta com mais de dois pedaços (dobra sem espessura) também não serve de ponte.
                if vizinhos.len() != 2 {
                    continue;
                }
                for &j in vizinhos {
                    if !feito[j] {
                        feito[j] = true;
                        grupo.push(j);
                    }
                }
            }
            g += 1;
        }
        let classe = if decidir(&grupo, pedacos, outro, pontos) { Classe::Dentro } else { Classe::Fora };
        for &j in &grupo {
            pedacos[j].classe = classe;
        }
    }
}
