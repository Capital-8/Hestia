//! Etapa 2: divide uma face em triângulos que respeitam os pontos e segmentos marcados.


use super::base::{Conjunto, Mapa, chave, cross, dot, lerp, norma, sub, Face, Pontos, TOL};
use super::pares::Marcas;

/// Flecha (m) dada às arestas da face só para as contas no plano.
const BOJO: f64 = 1e-10;

type T3 = [usize; 3];
type P2 = [f64; 2];

/// Distância com sinal de `c` à reta orientada `a→b` (positiva à esquerda).
fn lado(a: P2, b: P2, c: P2) -> f64 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let l = (dx * dx + dy * dy).sqrt();
    if l > 0.0 {
        (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / l
    } else {
        0.0
    }
}

fn area2(a: P2, b: P2, c: P2) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

fn maior_lado2(a: P2, b: P2, c: P2) -> f64 {
    let q = |x: P2, y: P2| (x[0] - y[0]) * (x[0] - y[0]) + (x[1] - y[1]) * (x[1] - y[1]);
    q(a, b).max(q(b, c)).max(q(c, a))
}

fn qualidade(a: P2, b: P2, c: P2) -> f64 {
    let m = maior_lado2(a, b, c);
    if m > 0.0 {
        area2(a, b, c) / m
    } else {
        0.0
    }
}

/// Triângulo que contém a aresta orientada `a→b`: `(índice, vértice oposto)`.
fn vizinho(tris: &[T3], a: usize, b: usize) -> Option<(usize, usize)> {
    for (i, t) in tris.iter().enumerate() {
        for k in 0..3 {
            if t[k] == a && t[(k + 1) % 3] == b {
                return Some((i, t[(k + 2) % 3]));
            }
        }
    }
    None
}

/// Divide a aresta `a→b` no ponto `p`, nos triângulos dos dois lados.
fn dividir(tris: &mut Vec<T3>, a: usize, b: usize, p: usize) {
    for (x, y) in [(a, b), (b, a)] {
        if let Some((i, o)) = vizinho(tris, x, y) {
            tris[i] = [x, p, o];
            tris.push([p, y, o]);
        }
    }
}

/// Cruzamento pelo sinal exato das áreas: é o que mantém a triangulação coerente mesmo com lascas.
fn atravessa(xy: &[P2], a: usize, b: usize, c: usize, d: usize) -> bool {
    if a == c || a == d || b == c || b == d {
        return false;
    }
    let (s1, s2) = (area2(xy[a], xy[b], xy[c]), area2(xy[a], xy[b], xy[d]));
    let (s3, s4) = (area2(xy[c], xy[d], xy[a]), area2(xy[c], xy[d], xy[b]));
    ((s1 > 0.0 && s2 < 0.0) || (s1 < 0.0 && s2 > 0.0)) && ((s3 > 0.0 && s4 < 0.0) || (s3 < 0.0 && s4 > 0.0))
}

/// A aresta `a→b` pode ser dividida em `p` sem virar nenhum triângulo?
fn divisivel(tris: &[T3], xy: &[P2], a: usize, b: usize, p: usize) -> bool {
    [(a, b), (b, a)].iter().all(|&(x, y)| {
        vizinho(tris, x, y).is_none_or(|(_, o)| area2(xy[x], xy[p], xy[o]) > 0.0 && area2(xy[p], xy[y], xy[o]) > 0.0)
    })
}

fn inserir(tris: &mut Vec<T3>, xy: &[P2], p: usize) {
    let mut melhor = None;
    let mut folga = f64::NEG_INFINITY;
    let mut aresta = 0;
    for (i, t) in tris.iter().enumerate() {
        let mut menor = f64::INFINITY;
        let mut qual = 0;
        for k in 0..3 {
            let d = lado(xy[t[k]], xy[t[(k + 1) % 3]], xy[p]);
            if d < menor {
                menor = d;
                qual = k;
            }
        }
        if menor > folga {
            folga = menor;
            melhor = Some(i);
            aresta = qual;
        }
    }
    let Some(melhor) = melhor else { return };
    let t = tris[melhor];
    let (a, b) = (t[aresta], t[(aresta + 1) % 3]);
    if folga <= TOL && (folga <= 0.0 || divisivel(tris, xy, a, b, p)) {
        dividir(tris, a, b, p);
        return;
    }
    tris[melhor] = [t[0], t[1], p];
    tris.push([t[1], t[2], p]);
    tris.push([t[2], t[0], p]);
}

fn cruzam(xy: &[P2], a: usize, b: usize, c: usize, d: usize) -> bool {
    if a == c || a == d || b == c || b == d {
        return false;
    }
    let (s1, s2) = (lado(xy[a], xy[b], xy[c]), lado(xy[a], xy[b], xy[d]));
    let (s3, s4) = (lado(xy[c], xy[d], xy[a]), lado(xy[c], xy[d], xy[b]));
    ((s1 > TOL && s2 < -TOL) || (s1 < -TOL && s2 > TOL)) && ((s3 > TOL && s4 < -TOL) || (s3 < -TOL && s4 > TOL))
}

/// Troca a diagonal `a–b` por `c–d` se o quadrilátero for estritamente convexo.
fn trocar(tris: &mut [T3], xy: &[P2], a: usize, b: usize) -> Option<(usize, usize)> {
    let (i, c) = vizinho(tris, a, b)?;
    let (j, o) = vizinho(tris, b, a)?;
    if !(area2(xy[c], xy[a], xy[o]) > 0.0 && area2(xy[o], xy[b], xy[c]) > 0.0) {
        return None;
    }
    tris[i] = [c, a, o];
    tris[j] = [o, b, c];
    Some((c, o))
}

/// Faz do segmento `a–b` uma aresta, trocando as diagonais que o atravessam.
fn impor(tris: &mut [T3], xy: &[P2], a: usize, b: usize, fixas: &Conjunto<u64>) {
    if vizinho(tris, a, b).is_some() || vizinho(tris, b, a).is_some() {
        return;
    }
    let mut fila = Vec::new();
    for t in tris.iter() {
        for k in 0..3 {
            let (u, w) = (t[k], t[(k + 1) % 3]);
            if u < w && !fixas.contains(&chave(u, w)) && atravessa(xy, a, b, u, w) {
                fila.push((u, w));
            }
        }
    }
    let mut limite = 8 * (fila.len() + 1) * (fila.len() + 1);
    let mut i = 0;
    while i < fila.len() && limite > 0 {
        let (u, w) = fila[i];
        match trocar(tris, xy, u, w) {
            None => fila.push((u, w)),
            Some(nova) if atravessa(xy, a, b, nova.0, nova.1) => fila.push(nova),
            Some(_) => {}
        }
        i += 1;
        limite -= 1;
    }
}

/// Melhora a forma dos triângulos sem tocar nos segmentos fixos.
fn alisar(tris: &mut [T3], xy: &[P2], fixas: &Conjunto<u64>) {
    for _ in 0..8 {
        let mut mudou = false;
        for i in 0..tris.len() {
            for k in 0..3 {
                let t = tris[i];
                let (a, b, c) = (t[k], t[(k + 1) % 3], t[(k + 2) % 3]);
                if fixas.contains(&chave(a, b)) {
                    continue;
                }
                let Some((_, o)) = vizinho(tris, b, a) else { continue };
                let antes = qualidade(xy[a], xy[b], xy[c]).min(qualidade(xy[b], xy[a], xy[o]));
                let depois = qualidade(xy[c], xy[a], xy[o]).min(qualidade(xy[o], xy[b], xy[c]));
                if depois > antes * 1.001 + 1e-12 && trocar(tris, xy, a, b).is_some() {
                    mudou = true;
                }
            }
        }
        if !mudou {
            return;
        }
    }
}

pub struct Retalho {
    pub tris: Vec<T3>,
    /// Segmentos de encontro já quebrados nos pontos intermediários.
    pub cortes: Vec<(usize, usize)>,
}

/// Pontos usados por uma face, com coordenadas no plano dela.
struct Local {
    origem: [f64; 3],
    u: [f64; 3],
    w: [f64; 3],
    ids: Vec<usize>,
    xy: Vec<P2>,
    de: Mapa<usize, usize>,
}

impl Local {
    fn usar(&mut self, pontos: &Pontos, id: usize) -> usize {
        if let Some(&l) = self.de.get(&id) {
            return l;
        }
        let l = self.copiar(pontos, id);
        self.de.insert(id, l);
        l
    }

    /// Novo vértice local do ponto, mesmo que ele já tenha outro.
    fn copiar(&mut self, pontos: &Pontos, id: usize) -> usize {
        let d = sub(pontos.p[id], self.origem);
        self.ids.push(id);
        self.xy.push([dot(d, self.u), dot(d, self.w)]);
        self.ids.len() - 1
    }

    fn incluir(&mut self, pontos: &Pontos, interiores: &mut Vec<usize>, id: usize) -> usize {
        let havia = self.de.contains_key(&id);
        let l = self.usar(pontos, id);
        if !havia {
            interiores.push(l);
        }
        l
    }
}

pub fn retalhar(faces: &[Face], i: usize, m: &Marcas, pontos: &mut Pontos) -> Retalho {
    let f = faces[i];
    let vazia = Vec::new();
    let bordas: [&Vec<usize>; 3] = std::array::from_fn(|k| m.arestas.get(&chave(f.v[k], f.v[(k + 1) % 3])).unwrap_or(&vazia));
    if m.dentro[i].is_empty() && m.segmentos[i].is_empty() && bordas.iter().all(|b| b.is_empty()) {
        return Retalho { tris: vec![f.v], cortes: Vec::new() };
    }

    let origem = pontos.p[f.v[0]];
    let e = sub(pontos.p[f.v[1]], origem);
    let le = norma(e);
    let u = [e[0] / le, e[1] / le, e[2] / le];
    let mut loc = Local { origem, u, w: cross(f.n, u), ids: Vec::new(), xy: Vec::new(), de: Mapa::default() };
    for &v in &f.v {
        loc.usar(pontos, v);
    }
    let mut tris: Vec<T3> = vec![[0, 1, 2]];

    for k in 0..3 {
        let a = pontos.p[f.v[k]];
        let d = sub(pontos.p[f.v[(k + 1) % 3]], a);
        let mut ordem: Vec<(usize, f64)> = bordas[k]
            .iter()
            .filter(|id| !f.v.contains(id))
            .map(|&id| (id, dot(sub(pontos.p[id], a), d)))
            .collect();
        ordem.sort_by(|p, q| p.1.total_cmp(&q.1).then(p.0.cmp(&q.0)));
        // No plano 2D o ponto vai para a aresta, um fio para fora: o contorno fica estritamente convexo.
        let (pa, pb) = (loc.xy[k], loc.xy[(k + 1) % 3]);
        let (ex, ey) = (pb[0] - pa[0], pb[1] - pa[1]);
        let comp = (ex * ex + ey * ey).sqrt();
        let mut antes = k;
        for (id, t) in ordem {
            // Num canto muito agudo o mesmo ponto pode cair em duas arestas: cada uma recebe a sua cópia.
            let l = if loc.de.contains_key(&id) { loc.copiar(pontos, id) } else { loc.usar(pontos, id) };
            let s = t / (comp * comp);
            let fio = BOJO * 4.0 * s * (1.0 - s) / comp;
            loc.xy[l] = [pa[0] + ex * s + ey * fio, pa[1] + ey * s - ex * fio];
            dividir(&mut tris, antes, (k + 1) % 3, l);
            antes = l;
        }
    }

    let mut interiores = Vec::new();
    for &id in &m.dentro[i] {
        loc.incluir(pontos, &mut interiores, id);
    }
    let mut segs: Vec<(usize, usize)> = Vec::new();
    for &(a, b) in &m.segmentos[i] {
        let a = loc.incluir(pontos, &mut interiores, a);
        let b = loc.incluir(pontos, &mut interiores, b);
        segs.push((a, b));
    }

    // Segmentos que se atravessam ganham um ponto no cruzamento.
    let mut s = 0;
    while s < segs.len() {
        let mut r = s + 1;
        while r < segs.len() {
            let ((a, b), (c, d)) = (segs[s], segs[r]);
            if cruzam(&loc.xy, a, b, c, d) {
                let (sc, sd) = (lado(loc.xy[a], loc.xy[b], loc.xy[c]), lado(loc.xy[a], loc.xy[b], loc.xy[d]));
                let q = lerp(pontos.p[loc.ids[c]], pontos.p[loc.ids[d]], sc / (sc - sd));
                let id = pontos.id(q);
                let novo = loc.incluir(pontos, &mut interiores, id);
                if novo != a && novo != b && novo != c && novo != d {
                    segs[s] = (a, novo);
                    segs[r] = (c, novo);
                    segs.push((novo, b));
                    segs.push((novo, d));
                }
            }
            r += 1;
        }
        s += 1;
    }
    for &l in &interiores {
        inserir(&mut tris, &loc.xy, l);
    }

    let mut pedacos = Vec::new();
    for &(a, b) in &segs {
        let (pa, pb) = (loc.xy[a], loc.xy[b]);
        let (dx, dy) = (pb[0] - pa[0], pb[1] - pa[1]);
        let q = dx * dx + dy * dy;
        let mut meio: Vec<(usize, f64)> = Vec::new();
        for l in 0..loc.ids.len() {
            if l == a || l == b {
                continue;
            }
            let t = ((loc.xy[l][0] - pa[0]) * dx + (loc.xy[l][1] - pa[1]) * dy) / q;
            if t > 0.0 && t < 1.0 && lado(pa, pb, loc.xy[l]).abs() <= 2.0 * TOL {
                meio.push((l, t));
            }
        }
        meio.sort_by(|x, y| x.1.total_cmp(&y.1).then(x.0.cmp(&y.0)));
        let mut antes = a;
        for (l, _) in meio {
            pedacos.push((antes, l));
            antes = l;
        }
        pedacos.push((antes, b));
    }
    let mut fixas = Conjunto::default();
    let mut cortes = Vec::new();
    for (a, b) in pedacos {
        impor(&mut tris, &loc.xy, a, b, &fixas);
        fixas.insert(chave(a, b));
        cortes.push((loc.ids[a], loc.ids[b]));
    }
    alisar(&mut tris, &loc.xy, &fixas);
    let tris = tris.iter().map(|t| t.map(|l| loc.ids[l])).filter(|&[a, b, c]| a != b && b != c && c != a).collect();
    Retalho { tris, cortes }
}
