//! Etapa 1: pares de faces próximas e os pontos/segmentos onde elas se encontram.

use std::collections::HashMap;

use super::base::{chave, cross, dot, lerp, norma, sub, unitario, Face, Pontos, TOL};

pub struct Marcas {
    /// Pontos no interior de cada face.
    pub dentro: Vec<Vec<usize>>,
    /// Segmentos de encontro sobre cada face.
    pub segmentos: Vec<Vec<(usize, usize)>>,
    /// Faces do outro sólido no mesmo plano de cada face.
    pub planas: Vec<Vec<usize>>,
    /// Pontos sobre cada aresta (comuns às faces vizinhas).
    pub arestas: HashMap<u64, Vec<usize>>,
    pub houve: bool,
}

/// Pares `(i, j)` (i em `0..na`, j em `na..n`) com caixas envolventes que se tocam, por grade regular.
fn pares_proximos(faces: &[Face], na: usize, pontos: &Pontos) -> Vec<(usize, usize)> {
    let nb = faces.len() - na;
    let caixas: Vec<[f64; 6]> = faces
        .iter()
        .map(|f| {
            let mut c = [f64::INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
            for &v in &f.v {
                for k in 0..3 {
                    c[k] = f64::min(c[k], pontos.p[v][k] - TOL);
                    c[k + 3] = f64::max(c[k + 3], pontos.p[v][k] + TOL);
                }
            }
            c
        })
        .collect();
    let tocam = |i: usize, j: usize| {
        let (a, b) = (&caixas[i], &caixas[j]);
        (0..3).all(|k| a[k] <= b[k + 3] && b[k] <= a[k + 3])
    };
    let mut pares = Vec::new();
    if na * nb <= 4096 {
        for i in 0..na {
            for j in na..faces.len() {
                if tocam(i, j) {
                    pares.push((i, j));
                }
            }
        }
        return pares;
    }
    let mut origem = [f64::INFINITY; 3];
    let mut fim = [f64::NEG_INFINITY; 3];
    for c in &caixas[na..] {
        for k in 0..3 {
            origem[k] = f64::min(origem[k], c[k]);
            fim[k] = f64::max(fim[k], c[k + 3]);
        }
    }
    let lado = ((nb as f64).cbrt().ceil() as usize).clamp(1, 48);
    let passo: [f64; 3] = std::array::from_fn(|k| f64::max((fim[k] - origem[k]) / lado as f64, 1e-6));
    let celula = |x: f64, k: usize| (((x - origem[k]) / passo[k]).floor().max(0.0) as usize).min(lado - 1);
    let percorrer = |i: usize, f: &mut dyn FnMut(usize)| {
        let c = &caixas[i];
        for x in celula(c[0], 0)..=celula(c[3], 0) {
            for y in celula(c[1], 1)..=celula(c[4], 1) {
                for z in celula(c[2], 2)..=celula(c[5], 2) {
                    f((x * lado + y) * lado + z);
                }
            }
        }
    };
    let mut celulas: Vec<Vec<usize>> = vec![Vec::new(); lado * lado * lado];
    for j in na..faces.len() {
        percorrer(j, &mut |cel| celulas[cel].push(j));
    }
    let mut visto = vec![usize::MAX; faces.len()];
    for i in 0..na {
        let c = &caixas[i];
        if (0..3).any(|k| c[k] > fim[k] || c[k + 3] < origem[k]) {
            continue;
        }
        let mut achados = Vec::new();
        percorrer(i, &mut |cel| {
            for &j in &celulas[cel] {
                if visto[j] == i {
                    continue;
                }
                visto[j] = i;
                if tocam(i, j) {
                    achados.push(j);
                }
            }
        });
        achados.sort_unstable();
        pares.extend(achados.into_iter().map(|j| (i, j)));
    }
    pares
}

/// Registra o ponto na face: canto (nada a fazer), sobre uma aresta, ou no interior.
fn registrar(m: &mut Marcas, faces: &[Face], pontos: &Pontos, i: usize, id: usize) {
    let f = &faces[i];
    if f.v.contains(&id) {
        return;
    }
    let p = pontos.p[id];
    for k in 0..3 {
        let (u, w) = (f.v[k], f.v[(k + 1) % 3]);
        let a = pontos.p[u];
        let e = sub(pontos.p[w], a);
        let t = dot(sub(p, a), e) / dot(e, e);
        if t <= 0.0 || t >= 1.0 || norma(sub(p, lerp(a, pontos.p[w], t))) > 2.0 * TOL {
            continue;
        }
        let lista = m.arestas.entry(chave(u, w)).or_default();
        if !lista.contains(&id) {
            lista.push(id);
        }
        return;
    }
    if !m.dentro[i].contains(&id) {
        m.dentro[i].push(id);
    }
}

fn juntar(m: &mut Marcas, faces: &[Face], pontos: &Pontos, i: usize, a: usize, b: usize) {
    registrar(m, faces, pontos, i, a);
    registrar(m, faces, pontos, i, b);
    if a != b && !m.segmentos[i].iter().any(|&s| s == (a, b) || s == (b, a)) {
        m.segmentos[i].push((a, b));
    }
}

/// Ponto da aresta `u–w` onde a distância (du, dw, de sinais opostos) se anula; igual para as duas faces vizinhas.
fn furo(pontos: &mut Pontos, u: usize, w: usize, du: f64, dw: f64) -> usize {
    let (a, b, da, db) = if u > w { (w, u, dw, du) } else { (u, w, du, dw) };
    let q = lerp(pontos.p[a], pontos.p[b], da / (da - db));
    pontos.id(q)
}

/// Pontos onde o contorno da face toca o plano (0 a 2 num triângulo não coplanar).
fn secao(pontos: &mut Pontos, f: &Face, d: [f64; 3]) -> Vec<usize> {
    let mut r = Vec::new();
    for k in 0..3 {
        let j = (k + 1) % 3;
        if d[k] == 0.0 {
            r.push(f.v[k]);
        }
        if d[k] * d[j] < 0.0 {
            r.push(furo(pontos, f.v[k], f.v[j], d[k], d[j]));
        }
    }
    r
}

fn distancias(pontos: &Pontos, f: &Face, plano: &Face) -> [f64; 3] {
    let o = pontos.p[plano.v[0]];
    f.v.map(|v| {
        let d = dot(sub(pontos.p[v], o), plano.n);
        if d.abs() <= TOL {
            0.0
        } else {
            d
        }
    })
}

/// Faces no mesmo plano: recorta cada aresta de `j` pelo triângulo `i` e a marca em `i`.
fn marcar_arestas_planas(m: &mut Marcas, faces: &[Face], pontos: &mut Pontos, i: usize, j: usize) {
    let (f, g) = (faces[i], faces[j]);
    let bordas: [_; 3] = std::array::from_fn(|k| {
        let o = pontos.p[f.v[k]];
        let dentro = unitario(cross(f.n, sub(pontos.p[f.v[(k + 1) % 3]], o)), [0.0; 3]);
        (o, dentro)
    });
    for k in 0..3 {
        let (mut u, mut w) = (g.v[k], g.v[(k + 1) % 3]);
        if u > w {
            std::mem::swap(&mut u, &mut w);
        }
        let (a, b) = (pontos.p[u], pontos.p[w]);
        let (mut t0, mut t1, mut fora) = (0.0f64, 1.0f64, false);
        for &(o, dentro) in &bordas {
            let (sa, sb) = (dot(sub(a, o), dentro), dot(sub(b, o), dentro));
            if sa < -TOL && sb < -TOL {
                fora = true;
                break;
            }
            if sa < -TOL && sb > TOL {
                t0 = t0.max(sa / (sa - sb));
            } else if sb < -TOL && sa > TOL {
                t1 = t1.min(sa / (sa - sb));
            } else if sa < -TOL {
                t0 = 1.0;
            } else if sb < -TOL {
                t1 = 0.0;
            }
        }
        if fora || t0 > t1 {
            continue;
        }
        let p = if t0 == 0.0 { u } else { pontos.id(lerp(a, b, t0)) };
        let q = if t1 == 1.0 { w } else { pontos.id(lerp(a, b, t1)) };
        // Os pontos ficam sobre a aresta de `j`: as duas faces precisam conhecê-los.
        registrar(m, faces, pontos, j, p);
        registrar(m, faces, pontos, j, q);
        juntar(m, faces, pontos, i, p, q);
    }
}

fn extremos(pontos: &Pontos, s: &[usize], dir: [f64; 3]) -> (usize, f64, usize, f64) {
    let (mut lo, mut hi) = (s[0], s[0]);
    let mut tlo = dot(pontos.p[lo], dir);
    let mut thi = tlo;
    for &id in s {
        let t = dot(pontos.p[id], dir);
        if t < tlo {
            tlo = t;
            lo = id;
        }
        if t > thi {
            thi = t;
            hi = id;
        }
    }
    (lo, tlo, hi, thi)
}

fn encontrar(m: &mut Marcas, faces: &[Face], pontos: &mut Pontos, i: usize, j: usize) {
    let (f, g) = (faces[i], faces[j]);
    let mesmo_lado = |d: &[f64; 3]| d.iter().all(|&x| x > 0.0) || d.iter().all(|&x| x < 0.0);
    let df = distancias(pontos, &f, &g);
    if mesmo_lado(&df) {
        return;
    }
    let dg = distancias(pontos, &g, &f);
    if mesmo_lado(&dg) {
        return;
    }
    if df.iter().all(|&d| d == 0.0) || dg.iter().all(|&d| d == 0.0) {
        m.planas[i].push(j);
        m.planas[j].push(i);
        m.houve = true;
        marcar_arestas_planas(m, faces, pontos, i, j);
        marcar_arestas_planas(m, faces, pontos, j, i);
        return;
    }
    let linha = cross(f.n, g.n);
    if norma(linha) < 1e-12 {
        return;
    }
    let dir = unitario(linha, [0.0; 3]);
    let sf = secao(pontos, &f, df);
    let sg = secao(pontos, &g, dg);
    if sf.is_empty() || sg.is_empty() {
        return;
    }
    let (flo, tflo, fhi, tfhi) = extremos(pontos, &sf, dir);
    let (glo, tglo, ghi, tghi) = extremos(pontos, &sg, dir);
    let (de, tde) = if tflo >= tglo { (flo, tflo) } else { (glo, tglo) };
    let (mut ate, tate) = if tfhi <= tghi { (fhi, tfhi) } else { (ghi, tghi) };
    if tate < tde - TOL {
        return;
    }
    if tate <= tde + TOL {
        ate = de;
    }
    m.houve = true;
    juntar(m, faces, pontos, i, de, ate);
    juntar(m, faces, pontos, j, de, ate);
}

pub fn marcar_encontros(faces: &[Face], na: usize, pontos: &mut Pontos) -> Marcas {
    let n = faces.len();
    let mut m = Marcas {
        dentro: vec![Vec::new(); n],
        segmentos: vec![Vec::new(); n],
        planas: vec![Vec::new(); n],
        arestas: HashMap::new(),
        houve: false,
    };
    for (i, j) in pares_proximos(faces, na, pontos) {
        encontrar(&mut m, faces, pontos, i, j);
    }
    m
}
