//! Etapa 4: fecha juntas, tira triângulos sem área e une o que está no mesmo plano.

use std::collections::BTreeMap;

use super::base::{Conjunto, Mapa, altura, campo, chave_dir, cross, dot, lerp, norma, sub, unitario, Face, Pontos, Solido, TOL, V3};

#[derive(Clone, Copy)]
pub struct Tri {
    pub v: [usize; 3],
    pub n: V3,
    pub cn: [V3; 3],
    pub vivo: bool,
}

const IGUAL: f64 = 1e-6;
fn mesma_normal(a: V3, b: V3) -> bool {
    (0..3).all(|k| (a[k] - b[k]).abs() <= IGUAL)
}

/// Canto (0..2) do ponto `v` no triângulo.
fn canto(t: &Tri, v: usize) -> Option<usize> {
    t.v.iter().position(|&w| w == v)
}

/// Remove faces em par (mesmos pontos, sentidos opostos) e repetidas.
pub fn sem_duplas(tris: &mut [Tri]) {
    let mut vistas: Mapa<[usize; 3], Vec<usize>> = Mapa::default();
    for i in 0..tris.len() {
        let [a, b, c] = tris[i].v;
        if a == b || b == c || c == a {
            tris[i].vivo = false;
            continue;
        }
        let mut ordenados = [a, b, c];
        ordenados.sort_unstable();
        let lista = vistas.entry(ordenados).or_default();
        let Some(&par) = lista.iter().find(|&&j| tris[j].vivo) else {
            lista.push(i);
            continue;
        };
        let k = tris[par].v.iter().position(|&w| w == a).unwrap_or(0);
        let mesmo_sentido = tris[par].v[(k + 1) % 3] == b;
        tris[i].vivo = false;
        if !mesmo_sentido {
            tris[par].vivo = false;
        }
    }
}

/// Divide o triângulo `i` na aresta `k` pelo ponto `p`, interpolando as normais.
fn partir(tris: &mut Vec<Tri>, i: usize, k: usize, p: usize, pontos: &Pontos) {
    let t = tris[i];
    let (j, o) = ((k + 1) % 3, (k + 2) % 3);
    let (a, b, c) = (t.v[k], t.v[j], t.v[o]);
    let (na, nb, nc) = (t.cn[k], t.cn[j], t.cn[o]);
    let pa = pontos.p[a];
    let e = sub(pontos.p[b], pa);
    let f = dot(sub(pontos.p[p], pa), e) / dot(e, e);
    let np = unitario(lerp(na, nb, f), t.n);
    tris[i] = Tri { v: [a, p, c], n: t.n, cn: [na, np, nc], vivo: true };
    tris.push(Tri { v: [p, b, c], n: t.n, cn: [np, nb, nc], vivo: true });
}

/// Junções em T: divide arestas sem par nos pontos soltos que caem sobre elas.
pub fn fechar_juntas(tris: &mut Vec<Tri>, pontos: &Pontos) {
    let teto = 4 * tris.len() + 1024;
    for _ in 0..32 {
        if tris.len() >= teto {
            return;
        }
        let mut saldo: Mapa<u64, u32> = Mapa::default();
        for t in tris.iter().filter(|t| t.vivo) {
            for k in 0..3 {
                *saldo.entry(chave_dir(t.v[k], t.v[(k + 1) % 3])).or_default() += 1;
            }
        }
        let conta = |a, b| saldo.get(&chave_dir(a, b)).copied().unwrap_or(0);
        let mut soltos = Conjunto::default();
        let mut lista = Vec::new();
        let mut abertas = Vec::new();
        for (i, t) in tris.iter().enumerate() {
            if !t.vivo {
                continue;
            }
            for k in 0..3 {
                let (a, b) = (t.v[k], t.v[(k + 1) % 3]);
                if conta(a, b) <= conta(b, a) {
                    continue;
                }
                abertas.push((i, k));
                for v in [a, b] {
                    if soltos.insert(v) {
                        lista.push(v);
                    }
                }
            }
        }
        if abertas.is_empty() {
            return;
        }
        lista.sort_by(|&x, &y| pontos.p[x][0].total_cmp(&pontos.p[y][0]).then(x.cmp(&y)));
        let mut mexidos = Conjunto::default();
        for (i, k) in abertas {
            if mexidos.contains(&i) {
                continue;
            }
            let t = tris[i];
            let (a, b) = (pontos.p[t.v[k]], pontos.p[t.v[(k + 1) % 3]]);
            let e = sub(b, a);
            let q = dot(e, e);
            let (x0, x1) = (a[0].min(b[0]) - 5.0 * TOL, a[0].max(b[0]) + 5.0 * TOL);
            let inicio = lista.partition_point(|&v| pontos.p[v][0] < x0);
            for &p in lista[inicio..].iter().take_while(|&&v| pontos.p[v][0] <= x1) {
                if canto(&t, p).is_some() {
                    continue;
                }
                let f = dot(sub(pontos.p[p], a), e) / q;
                // Longe das pontas: um ponto colado a uma delas faria a divisão ir e voltar.
                let folga = 5.0 * TOL / q.sqrt();
                if !(f > folga && f < 1.0 - folga) || norma(sub(pontos.p[p], lerp(a, b, f))) > 5.0 * TOL {
                    continue;
                }
                partir(tris, i, k, p, pontos);
                mexidos.insert(i);
                break;
            }
        }
        if mexidos.is_empty() {
            return;
        }
    }
}

/// Abaixo desta altura (m) a face de entrada não tem plano confiável.
const ALTURA_MINIMA: f64 = 1e-9;

/// Faces de entrada sem altura: retirá-las puramente abriria a malha, então passam pelo mesmo acerto da saída.
pub fn sanear(s: &mut Solido, pontos: &Pontos) {
    let mut tris: Vec<Tri> = s.faces.iter().map(|f| Tri { v: f.v, n: f.n, cn: f.cn, vivo: true }).collect();
    sem_agulhas(&mut tris, pontos, ALTURA_MINIMA);
    s.faces = tris
        .iter()
        .filter(|t| t.vivo && altura(pontos.p[t.v[0]], pontos.p[t.v[1]], pontos.p[t.v[2]]) > ALTURA_MINIMA)
        .map(|t| Face { v: t.v, n: t.n, cn: t.cn })
        .collect();
}

/// Lado maior de um triângulo sem altura (`(comprimento, canto inicial)`), ou `None` se ele tem área.
fn agulha(t: &Tri, pontos: &Pontos, limiar: f64) -> Option<(f64, usize)> {
    let p = t.v.map(|v| pontos.p[v]);
    if altura(p[0], p[1], p[2]) > limiar {
        return None;
    }
    let mut k = 0;
    let mut maior = -1.0;
    for s in 0..3 {
        let l = norma(sub(p[(s + 1) % 3], p[s]));
        if l > maior {
            maior = l;
            k = s;
        }
    }
    Some((maior, k))
}

fn anotar(mapa: &mut Mapa<u64, Vec<usize>>, pendentes: &mut Vec<(usize, f64)>, tris: &[Tri], i: usize, pontos: &Pontos, limiar: f64) {
    for k in 0..3 {
        mapa.entry(chave_dir(tris[i].v[k], tris[i].v[(k + 1) % 3])).or_default().push(i);
    }
    if let Some((lado, _)) = agulha(&tris[i], pontos, limiar) {
        pendentes.push((i, lado));
    }
}

/// Triângulos sem altura saem; o vizinho do lado maior é dividido no ponto do meio. A agulha de lado mais comprido
/// vai primeiro: assim as que nascem da divisão são sempre menores e o processo termina.
pub fn sem_agulhas(tris: &mut Vec<Tri>, pontos: &Pontos, limiar: f64) {
    let mut por_aresta = Mapa::default();
    let mut pendentes = Vec::new();
    for i in 0..tris.len() {
        if tris[i].vivo {
            anotar(&mut por_aresta, &mut pendentes, tris, i, pontos, limiar);
        }
    }
    let mut limite = 4 * tris.len() + 64;
    while !pendentes.is_empty() && limite > 0 {
        let mut q = 0;
        for s in 1..pendentes.len() {
            if pendentes[s].1 > pendentes[q].1 {
                q = s;
            }
        }
        let (i, _) = pendentes.remove(q);
        let t = tris[i];
        if !t.vivo {
            continue;
        }
        let Some((_, k)) = agulha(&t, pontos, limiar) else { continue };
        let (a, b, meio) = (t.v[k], t.v[(k + 1) % 3], t.v[(k + 2) % 3]);
        tris[i].vivo = false;
        let achado = por_aresta.get(&chave_dir(b, a)).and_then(|l: &Vec<usize>| {
            l.iter().copied().find(|&x| tris[x].vivo && canto(&tris[x], b).is_some_and(|c| tris[x].v[(c + 1) % 3] == a))
        });
        let Some(j) = achado else { continue };
        // Vizinho com os mesmos três pontos: é a outra face de uma dobra sem espessura, e sai junto.
        if canto(&tris[j], meio).is_some() {
            tris[j].vivo = false;
            continue;
        }
        limite -= 1;
        let c = canto(&tris[j], b).unwrap_or(0);
        partir(tris, j, c, meio, pontos);
        anotar(&mut por_aresta, &mut pendentes, tris, j, pontos, limiar);
        anotar(&mut por_aresta, &mut pendentes, tris, tris.len() - 1, pontos, limiar);
    }
}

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
    let mut plano: Mapa<usize, usize> = Mapa::default();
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
        plano.insert(i, k);
    }
    let mut grau: BTreeMap<usize, u32> = BTreeMap::new();
    for &i in &volta {
        for &w in &tris[i].v {
            if w != v {
                *grau.entry(w).or_default() += 1;
            }
        }
    }
    if grau.values().any(|&n| n != 2) {
        return false;
    }

    let area = |a: V3, b: V3, c: V3| norma(cross(sub(b, a), sub(c, a)));
    let mut antes = [0.0f64; 2];
    for &i in &volta {
        let t = &tris[i];
        antes[plano[&i]] += area(pontos.p[t.v[0]], pontos.p[t.v[1]], pontos.p[t.v[2]]);
    }

    let mut melhor: Option<Escolha> = None;
    for &u in grau.keys() {
        let saem: Vec<usize> = volta.iter().copied().filter(|&i| canto(&tris[i], u).is_some()).collect();
        if saem.len() != 2 {
            continue;
        }
        let terceiro = |i: usize| tris[i].v.iter().copied().find(|&w| w != u && w != v).unwrap_or(u);
        let mut vizinhos_u = Conjunto::default();
        for &i in &estrela[u] {
            if tris[i].vivo && canto(&tris[i], u).is_some() {
                vizinhos_u.extend(tris[i].v);
            }
        }
        let comuns = grau.keys().filter(|&&w| w != u && vizinhos_u.contains(&w)).count();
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
                if plano[&s] != plano[&i] || !mesma_normal(r.cn[rv], t.cn[k]) {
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
            let r = &planos[plano[&i]];
            if dot(sub(pontos.p[u], pontos.p[r.v[0]]), r.n).abs() > TOL
                || altura(a, b, c) <= TOL
                || dot(cross(sub(b, a), sub(c, a)), t.n) <= 0.0
            {
                ok = false;
                break;
            }
            depois[plano[&i]] += area(a, b, c);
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
                    plano[&i] == plano[&s] && mesma_normal(tris[i].cn[iv], r.cn[rv]) && mesma_normal(t.cn[tu], r.cn[ru])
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
    for _ in 0..6 {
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
