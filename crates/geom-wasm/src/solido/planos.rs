//! Simplificação das regiões planas: recolhe pontos sobrando e troca diagonais ruins.

use super::base::{Conjunto, Mapa, altura, campo, chave_dir, cross, dot, norma, sub, Pontos, TOL, V3};
use super::limpeza::{canto, mesma_normal, Tri};

fn no_plano(pontos: &Pontos, t: &Tri, u: &Tri) -> bool {
    dot(t.n, u.n) > 1.0 - 1e-10 && u.v.iter().all(|&v| dot(sub(pontos.p[v], pontos.p[t.v[0]]), t.n).abs() <= TOL)
}

fn forma(a: V3, b: V3, c: V3) -> f64 {
    let m = dot(sub(b, a), sub(b, a)).max(dot(sub(c, b), sub(c, b))).max(dot(sub(a, c), sub(a, c)));
    if m > 0.0 {
        norma(cross(sub(b, a), sub(c, a))) / m
    } else {
        0.0
    }
}

struct Escolha {
    u: usize,
    nota: f64,
    novos: Vec<(usize, Tri)>,
    saem: Vec<usize>,
}

/// Tenta recolher o ponto `v` sobre um vizinho `u`, sem mudar a superfície nem o campo de normais.
/// Vale para ponto no meio de um plano ou no meio de uma quina reta.
fn recolher(tris: &mut [Tri], estrela: &mut [Vec<usize>], v: usize, pontos: &Pontos, sujo: &mut [bool]) -> bool {
    estrela[v].retain(|&i| tris[i].vivo && canto(&tris[i], v).is_some());
    let volta = estrela[v].clone();
    if volta.len() < 3 {
        return false;
    }
    // Só há o que recolher se as faces em volta ficam em no máximo dois planos.
    let mut planos: Vec<Tri> = Vec::new();
    // Plano de cada face da estrela, na ordem de `volta` (poucas faces: busca linear sai mais barata que tabela).
    let mut plano: Vec<(usize, usize)> = Vec::with_capacity(volta.len());
    for &i in &volta {
        let t = tris[i];
        let k = match planos.iter().position(|r| no_plano(pontos, r, &t)) {
            Some(k) => k,
            None => {
                planos.push(t);
                planos.len() - 1
            }
        };
        if k > 1 {
            return false;
        }
        plano.push((i, k));
    }
    // Vizinhos em ordem crescente; cada um tem de aparecer em exatamente duas faces.
    let mut anel: Vec<usize> = volta.iter().flat_map(|&i| tris[i].v).filter(|&w| w != v).collect();
    anel.sort_unstable();
    if anel.len() % 2 != 0 || anel.chunks(2).any(|c| c[0] != c[1]) || anel.windows(3).any(|c| c[0] == c[2]) {
        return false;
    }
    anel.dedup();

    let area = |a: V3, b: V3, c: V3| norma(cross(sub(b, a), sub(c, a)));
    let plano_de = |i: usize| plano.iter().find(|p| p.0 == i).map_or(0, |p| p.1);
    let mut antes = [0.0f64; 2];
    for &i in &volta {
        let t = &tris[i];
        antes[plano_de(i)] += area(pontos.p[t.v[0]], pontos.p[t.v[1]], pontos.p[t.v[2]]);
    }

    let mut melhor: Option<Escolha> = None;
    for &u in &anel {
        let saem: Vec<usize> = volta.iter().copied().filter(|&i| canto(&tris[i], u).is_some()).collect();
        if saem.len() != 2 {
            continue;
        }
        let terceiro = |i: usize| tris[i].v.iter().copied().find(|&w| w != u && w != v).unwrap_or(u);
        let vizinho_de_u = |w: usize| estrela[u].iter().any(|&i| tris[i].vivo && canto(&tris[i], u).is_some() && tris[i].v.contains(&w));
        let comuns = anel.iter().filter(|&&w| w != u && vizinho_de_u(w)).count();
        if comuns != 2 || terceiro(saem[0]) == terceiro(saem[1]) {
            continue;
        }

        let mut novos: Vec<(usize, Tri)> = Vec::new();
        let mut depois = [0.0f64; 2];
        let mut nota = f64::INFINITY;
        let mut ok = true;
        for &i in &volta {
            if saem.contains(&i) {
                continue;
            }
            let t = tris[i];
            let Some(k) = canto(&t, v) else { continue };
            let par = saem.iter().copied().find(|&s| {
                let r = &tris[s];
                let (Some(rv), Some(ru)) = (canto(r, v), canto(r, u)) else { return false };
                if plano_de(s) != plano_de(i) || !mesma_normal(r.cn[rv], t.cn[k]) {
                    return false;
                }
                let q = t.v.map(|w| pontos.p[w]);
                mesma_normal(campo(q[0], q[1], q[2], &t.cn, pontos.p[u]), r.cn[ru])
            });
            let Some(par) = par else {
                ok = false;
                break;
            };
            let mut nv = t.v;
            let mut cn = t.cn;
            nv[k] = u;
            cn[k] = tris[par].cn[canto(&tris[par], u).unwrap_or(0)];
            let (a, b, c) = (pontos.p[nv[0]], pontos.p[nv[1]], pontos.p[nv[2]]);
            let r = &planos[plano_de(i)];
            if dot(sub(pontos.p[u], pontos.p[r.v[0]]), r.n).abs() > TOL
                || altura(a, b, c) <= TOL
                || dot(cross(sub(b, a), sub(c, a)), t.n) <= 0.0
            {
                ok = false;
                break;
            }
            depois[plano_de(i)] += area(a, b, c);
            nota = nota.min(forma(a, b, c));
            novos.push((i, Tri { v: nv, n: t.n, cn, vivo: true }));
        }
        // Cada face que sai precisa ter quem herde o seu plano e a sua normal.
        ok = ok
            && saem.iter().all(|&s| {
                novos.iter().any(|&(i, t)| {
                    let r = &tris[s];
                    let (Some(rv), Some(ru), Some(iv), Some(tu)) = (canto(r, v), canto(r, u), canto(&tris[i], v), canto(&t, u)) else {
                        return false;
                    };
                    plano_de(i) == plano_de(s) && mesma_normal(tris[i].cn[iv], r.cn[rv]) && mesma_normal(t.cn[tu], r.cn[ru])
                })
            });
        ok = ok && (0..2).all(|k| (depois[k] - antes[k]).abs() <= 1e-9 + 1e-9 * antes[k]);
        if ok && melhor.as_ref().map_or(true, |m| nota > m.nota * 1.000001) {
            melhor = Some(Escolha { u, nota, novos, saem });
        }
    }
    let Some(melhor) = melhor else { return false };
    for &i in &volta {
        for &w in &tris[i].v {
            sujo[w] = true;
        }
    }
    for &i in &melhor.saem {
        tris[i].vivo = false;
    }
    for (i, t) in melhor.novos {
        tris[i] = t;
        estrela[melhor.u].push(i);
    }
    estrela[v].clear();
    true
}

pub fn unir_planos(tris: &mut [Tri], pontos: &Pontos) {
    let mut estrela: Vec<Vec<usize>> = vec![Vec::new(); pontos.p.len()];
    for (i, t) in tris.iter().enumerate() {
        if t.vivo {
            for &v in &t.v {
                estrela[v].push(i);
            }
        }
    }
    // Da segunda volta em diante, só os pontos cuja vizinhança mudou.
    let mut sujo = vec![true; estrela.len()];
    for _ in 0..6 {
        let mut mudou = false;
        for v in 0..estrela.len() {
            if !std::mem::take(&mut sujo[v]) {
                continue;
            }
            if !estrela[v].is_empty() && recolher(tris, &mut estrela, v, pontos, &mut sujo) {
                mudou = true;
            }
        }
        if !mudou {
            return;
        }
    }
}

/// Troca diagonais dentro de regiões planas de normal única para evitar lascas.
pub fn melhorar_forma(tris: &mut [Tri], pontos: &Pontos) {
    for _ in 0..3 {
        let mut dono: Mapa<u64, usize> = Mapa::default();
        for (i, t) in tris.iter().enumerate() {
            if t.vivo {
                for k in 0..3 {
                    dono.insert(chave_dir(t.v[k], t.v[(k + 1) % 3]), i);
                }
            }
        }
        let mut mexidos = Conjunto::default();
        let mut mudou = false;
        for i in 0..tris.len() {
            for k in 0..3 {
                let t = tris[i];
                if !t.vivo || mexidos.contains(&i) {
                    break;
                }
                let (a, b, c) = (t.v[k], t.v[(k + 1) % 3], t.v[(k + 2) % 3]);
                let Some(&j) = dono.get(&chave_dir(b, a)) else { continue };
                if mexidos.contains(&j) || !tris[j].vivo {
                    continue;
                }
                let r = tris[j];
                let Some(o) = r.v.iter().copied().find(|&w| w != a && w != b) else { continue };
                let n = t.cn[0];
                if o == c || dono.contains_key(&chave_dir(c, o)) || dono.contains_key(&chave_dir(o, c)) {
                    continue;
                }
                if !t.cn.iter().chain(r.cn.iter()).all(|&m| mesma_normal(m, n)) || !no_plano(pontos, &t, &r) {
                    continue;
                }
                let (pa, pb, pc, po) = (pontos.p[a], pontos.p[b], pontos.p[c], pontos.p[o]);
                if dot(cross(sub(pa, pc), sub(po, pc)), t.n) <= 0.0 || dot(cross(sub(pb, po), sub(pc, po)), t.n) <= 0.0 {
                    continue;
                }
                let antes = forma(pa, pb, pc).min(forma(pb, pa, po));
                let depois = forma(pc, pa, po).min(forma(po, pb, pc));
                if !(depois > antes * 1.01 + 1e-12) || altura(pc, pa, po) <= TOL || altura(po, pb, pc) <= TOL {
                    continue;
                }
                tris[i] = Tri { v: [c, a, o], n: t.n, cn: [n, n, n], vivo: true };
                tris[j] = Tri { v: [o, b, c], n: t.n, cn: [n, n, n], vivo: true };
                dono.insert(chave_dir(c, o), j);
                dono.insert(chave_dir(o, c), i);
                mexidos.insert(i);
                mexidos.insert(j);
                mudou = true;
            }
        }
        if !mudou {
            return;
        }
    }
}
