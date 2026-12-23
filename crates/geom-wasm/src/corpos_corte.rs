//! CSG por árvore BSP, silhueta por contorno e corte de corpos em Rust/Wasm.
//!
//! Espelha:
//! - `packages/engine/src/componentes/corposCsg.ts` (`subtrairMalha`)
//! - `packages/engine/src/componentes/silhuetaDeTriangulos.ts` (`silhuetaDeAneis`)
//! - `packages/engine/src/componentes/cortarCorpos.ts` (`lacosDoCorte` + `alemDoPlano`)
//!
//! Reutiliza `crate::ops::uniao_com_escala` (motor `i_overlay` já compilado no crate — zero dependência nova).
//! Usa tabelas numéricas (`HashMap` por inteiros quantizados) no lugar de chaves de string.

use std::cell::RefCell;
use std::collections::HashMap;

use crate::ops::{uniao_com_escala, ESCALA};
use crate::{Anel, MultiPoligono};

const EPS_CSG: f64 = 1e-7;
const AREA_MIN_CSG: f64 = 1e-14;
const EPS_PLANO: f64 = 1e-12;
const GRADE_CORTE: f64 = 1e-7;
const AREA_MINIMA_PROJ: f64 = 1e-12;
const MAX_LACOS_POR_CORPO: usize = 4096;

#[derive(Clone, Copy)]
struct Vert {
    p: [f64; 3],
    n: [f64; 3],
}

#[derive(Clone, Copy)]
struct Plano {
    n: [f64; 3],
    w: f64,
}

#[derive(Clone)]
struct Poligono {
    v: Vec<Vert>,
    plano: Plano,
}

/// Malha triangular simples com `positions`, `normals` (3 floats/vert) e `indices` (3 u32/tri).
pub struct MalhaSimples {
    pub positions: Vec<f64>,
    pub normals: Vec<f64>,
    pub indices: Vec<u32>,
}

#[inline(always)]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline(always)]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline(always)]
fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline(always)]
fn lerp3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

#[inline(always)]
fn len3(v: [f64; 3]) -> f64 {
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}

#[inline(always)]
fn unitario(v: [f64; 3]) -> [f64; 3] {
    let l = len3(v);
    if l == 0.0 { [0.0, 0.0, 1.0] } else { [v[0] / l, v[1] / l, v[2] / l] }
}

fn plano_de(v: &[Vert]) -> Option<Plano> {
    let a = v[0].p;
    let c = cross3(sub3(v[1].p, a), sub3(v[2].p, a));
    if len3(c) < AREA_MIN_CSG * 2.0 {
        return None;
    }
    let n = unitario(c);
    Some(Plano { n, w: dot3(n, a) })
}

fn malha_para_poligonos(pos: &[f64], nor: &[f64], idx: &[u32]) -> Vec<Poligono> {
    let mut saida = Vec::with_capacity(idx.len() / 3);
    let n_verts = pos.len() / 3;
    if nor.len() < n_verts * 3 {
        return saida;
    }
    let mut t = 0usize;
    while t + 2 < idx.len() {
        let ia = idx[t] as usize;
        let ib = idx[t + 1] as usize;
        let ic = idx[t + 2] as usize;
        t += 3;
        if ia >= n_verts || ib >= n_verts || ic >= n_verts {
            continue;
        }
        let v = vec![
            Vert {
                p: [pos[ia * 3], pos[ia * 3 + 1], pos[ia * 3 + 2]],
                n: [nor[ia * 3], nor[ia * 3 + 1], nor[ia * 3 + 2]],
            },
            Vert {
                p: [pos[ib * 3], pos[ib * 3 + 1], pos[ib * 3 + 2]],
                n: [nor[ib * 3], nor[ib * 3 + 1], nor[ib * 3 + 2]],
            },
            Vert {
                p: [pos[ic * 3], pos[ic * 3 + 1], pos[ic * 3 + 2]],
                n: [nor[ic * 3], nor[ic * 3 + 1], nor[ic * 3 + 2]],
            },
        ];
        if let Some(plano) = plano_de(&v) {
            saida.push(Poligono { v, plano });
        }
    }
    saida
}

fn inverter_poligono(p: &mut Poligono) {
    for x in &mut p.v {
        x.n = [-x.n[0], -x.n[1], -x.n[2]];
    }
    p.v.reverse();
    p.plano = Plano {
        n: [-p.plano.n[0], -p.plano.n[1], -p.plano.n[2]],
        w: -p.plano.w,
    };
}

fn dividir_poly(
    plano: Plano,
    poly: Poligono,
    coplanar: Option<&mut Vec<Poligono>>,
    f: &mut Vec<Poligono>,
    b: &mut Vec<Poligono>,
    tipos: &mut Vec<u8>,
) {
    let nv = poly.v.len();
    tipos.clear();
    let mut tipo_poly = 0u8;
    for vert in &poly.v {
        let d = dot3(plano.n, vert.p) - plano.w;
        let t = if d < -EPS_CSG { 2 } else if d > EPS_CSG { 1 } else { 0 };
        tipos.push(t);
        tipo_poly |= t;
    }
    if tipo_poly == 0 {
        if let Some(c) = coplanar {
            c.push(poly);
        } else if dot3(plano.n, poly.plano.n) > 0.0 {
            f.push(poly);
        } else {
            b.push(poly);
        }
        return;
    }
    if tipo_poly == 1 {
        f.push(poly);
        return;
    }
    if tipo_poly == 2 {
        b.push(poly);
        return;
    }
    let mut vf = Vec::with_capacity(nv + 1);
    let mut vb = Vec::with_capacity(nv + 1);
    for i in 0..nv {
        let j = (i + 1) % nv;
        let ti = tipos[i];
        let tj = tipos[j];
        let vi = poly.v[i];
        let vj = poly.v[j];
        if ti != 2 {
            vf.push(vi);
        }
        if ti != 1 {
            vb.push(vi);
        }
        if (ti | tj) == 3 {
            let denom = dot3(plano.n, sub3(vj.p, vi.p));
            let t = if denom != 0.0 { (plano.w - dot3(plano.n, vi.p)) / denom } else { 0.0 };
            let nv_vert = Vert {
                p: lerp3(vi.p, vj.p, t),
                n: unitario(lerp3(vi.n, vj.n, t)),
            };
            vf.push(nv_vert);
            vb.push(nv_vert);
        }
    }
    if vf.len() >= 3 {
        f.push(Poligono { v: vf, plano: poly.plano });
    }
    if vb.len() >= 3 {
        b.push(Poligono { v: vb, plano: poly.plano });
    }
}

#[derive(Default)]
struct NoBsp {
    plano: Option<Plano>,
    frente: Option<Box<NoBsp>>,
    tras: Option<Box<NoBsp>>,
    polys: Vec<Poligono>,
}

impl NoBsp {
    fn construir(&mut self, lista: Vec<Poligono>, tipos: &mut Vec<u8>) {
        if lista.is_empty() {
            return;
        }
        let plano = *self.plano.get_or_insert(lista[0].plano);
        let mut f = Vec::new();
        let mut b = Vec::new();
        for p in lista {
            // Coplanares vão para `self.polys` (mesma semântica do TS).
            dividir_poly(plano, p, Some(&mut self.polys), &mut f, &mut b, tipos);
        }
        if !f.is_empty() {
            self.frente.get_or_insert_with(|| Box::new(NoBsp::default())).construir(f, tipos);
        }
        if !b.is_empty() {
            self.tras.get_or_insert_with(|| Box::new(NoBsp::default())).construir(b, tipos);
        }
    }

    fn inverter(&mut self) {
        for p in &mut self.polys {
            inverter_poligono(p);
        }
        if let Some(pl) = &mut self.plano {
            pl.n = [-pl.n[0], -pl.n[1], -pl.n[2]];
            pl.w = -pl.w;
        }
        if let Some(f) = &mut self.frente {
            f.inverter();
        }
        if let Some(t) = &mut self.tras {
            t.inverter();
        }
        std::mem::swap(&mut self.frente, &mut self.tras);
    }

    fn recortar(&self, lista: Vec<Poligono>, tipos: &mut Vec<u8>) -> Vec<Poligono> {
        if lista.is_empty() {
            return Vec::new();
        }
        let Some(plano) = self.plano else {
            return lista;
        };
        let mut f = Vec::new();
        let mut b = Vec::new();
        for p in lista {
            dividir_poly(plano, p, None, &mut f, &mut b, tipos);
        }
        let mut rf = match &self.frente {
            Some(no) if !f.is_empty() => no.recortar(f, tipos),
            _ => f,
        };
        let rb = match &self.tras {
            Some(no) if !b.is_empty() => no.recortar(b, tipos),
            _ => Vec::new(),
        };
        rf.extend(rb);
        rf
    }

    fn recortar_para(&mut self, outro: &NoBsp, tipos: &mut Vec<u8>) {
        let polys = std::mem::take(&mut self.polys);
        self.polys = outro.recortar(polys, tipos);
        if let Some(f) = &mut self.frente {
            f.recortar_para(outro, tipos);
        }
        if let Some(t) = &mut self.tras {
            t.recortar_para(outro, tipos);
        }
    }

    fn coletar(&self, saida: &mut Vec<Poligono>) {
        saida.extend(self.polys.iter().cloned());
        if let Some(f) = &self.frente {
            f.coletar(saida);
        }
        if let Some(t) = &self.tras {
            t.coletar(saida);
        }
    }

    fn todos(self, saida: &mut Vec<Poligono>) {
        saida.extend(self.polys);
        if let Some(f) = self.frente {
            f.todos(saida);
        }
        if let Some(t) = self.tras {
            t.todos(saida);
        }
    }
}

fn poligonos_para_malha(polys: &[Poligono]) -> MalhaSimples {
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut indices = Vec::new();
    for p in polys {
        if p.v.len() < 3 {
            continue;
        }
        for k in 1..p.v.len() - 1 {
            let tri = [p.v[0], p.v[k], p.v[k + 1]];
            let c = cross3(sub3(tri[1].p, tri[0].p), sub3(tri[2].p, tri[0].p));
            if len3(c) < AREA_MIN_CSG * 2.0 {
                continue;
            }
            let base = (positions.len() / 3) as u32;
            for v in tri {
                positions.extend_from_slice(&v.p);
                normals.extend_from_slice(&v.n);
            }
            indices.extend_from_slice(&[base, base + 1, base + 2]);
        }
    }
    MalhaSimples { positions, normals, indices }
}

/// Subtração BSP A − B (mesma semântica de `corposCsg.ts:subtrairMalha`).
pub fn subtrair_malha(
    pos_a: &[f64],
    nor_a: &[f64],
    idx_a: &[u32],
    pos_b: &[f64],
    nor_b: &[f64],
    idx_b: &[u32],
) -> MalhaSimples {
    let pa = malha_para_poligonos(pos_a, nor_a, idx_a);
    if pa.is_empty() || idx_b.is_empty() {
        return poligonos_para_malha(&pa);
    }
    let pb = malha_para_poligonos(pos_b, nor_b, idx_b);
    if pb.is_empty() {
        return poligonos_para_malha(&pa);
    }
    let mut tipos = Vec::with_capacity(16);
    let mut na = NoBsp::default();
    na.construir(pa, &mut tipos);
    let mut nb = NoBsp::default();
    nb.construir(pb, &mut tipos);
    na.inverter();
    na.recortar_para(&nb, &mut tipos);
    nb.recortar_para(&na, &mut tipos);
    nb.inverter();
    nb.recortar_para(&na, &mut tipos);
    nb.inverter();
    let mut nb_polys = Vec::new();
    nb.todos(&mut nb_polys);
    na.construir(nb_polys, &mut tipos);
    na.inverter();
    let mut res = Vec::new();
    na.coletar(&mut res);
    poligonos_para_malha(&res)
}

// ---------------------------------------------------------------------------------------------------------------------
// Silhueta por contorno (espelha `silhuetaDeTriangulos.ts`)

#[inline(always)]
fn round_js(v: f64) -> i64 {
    (v + 0.5).floor() as i64
}

#[inline(always)]
fn area_anel(anel: &[[f64; 2]]) -> f64 {
    let mut s = 0.0;
    let n = anel.len();
    for i in 0..n {
        let a = anel[i];
        let b = anel[(i + 1) % n];
        s += a[0] * b[1] - b[0] * a[1];
    }
    s * 0.5
}

/// Calcula os contornos externos da união dos anéis anti-horários, devolvendo pares `(x, y)` planos.
pub fn silhueta_de_aneis(pts: &[f64], starts: &[u32], grade: f64) -> Vec<Vec<f64>> {
    if starts.len() < 2 || !grade.is_finite() || grade <= 0.0 {
        return Vec::new();
    }
    let mut ids: HashMap<(i64, i64), u32> = HashMap::new();
    let mut pontos: Vec<[f64; 2]> = Vec::new();
    let mut pendentes: HashMap<(u32, u32), i32> = HashMap::new();
    let mut anel_ids: Vec<u32> = Vec::new();

    for ai in 0..starts.len() - 1 {
        let s0 = starts[ai] as usize;
        let s1 = starts[ai + 1] as usize;
        if s1 <= s0 || s1 * 2 > pts.len() {
            continue;
        }
        anel_ids.clear();
        for pi in s0..s1 {
            let x = pts[pi * 2];
            let y = pts[pi * 2 + 1];
            let k = (round_js(x / grade), round_js(y / grade));
            let id = *ids.entry(k).or_insert_with(|| {
                let novo = pontos.len() as u32;
                pontos.push([x, y]);
                novo
            });
            anel_ids.push(id);
        }
        let n = anel_ids.len();
        for i in 0..n {
            let a = anel_ids[i];
            let b = anel_ids[(i + 1) % n];
            if a == b {
                continue;
            }
            if let Some(cnt) = pendentes.get_mut(&(b, a)) {
                if *cnt == 1 {
                    pendentes.remove(&(b, a));
                } else {
                    *cnt -= 1;
                }
                continue;
            }
            *pendentes.entry((a, b)).or_insert(0) += 1;
        }
    }

    let mut saidas: HashMap<u32, Vec<u32>> = HashMap::new();
    let mut chaves: Vec<(u32, u32)> = pendentes.keys().copied().collect();
    // Ordem estável para determinismo idêntico entre execuções.
    chaves.sort_unstable();
    for (a, b) in chaves {
        let n = pendentes[&(a, b)];
        let lista = saidas.entry(a).or_default();
        for _ in 0..n {
            lista.push(b);
        }
    }
    let mut inicios: Vec<u32> = saidas.keys().copied().collect();
    inicios.sort_unstable();

    let mut operandos: Vec<MultiPoligono> = Vec::new();
    for inicio in inicios {
        loop {
            let Some(prox0) = saidas.get_mut(&inicio).and_then(|v| v.pop()) else {
                break;
            };
            let mut laco: Vec<u32> = vec![inicio];
            let mut atual = prox0;
            while atual != inicio {
                laco.push(atual);
                let Some(prox) = saidas.get_mut(&atual).and_then(|v| v.pop()) else {
                    atual = u32::MAX;
                    break;
                };
                atual = prox;
            }
            if atual != inicio || laco.len() < 3 {
                continue;
            }
            let anel: Anel = laco.into_iter().map(|id| pontos[id as usize]).collect();
            if area_anel(&anel) > 0.0 {
                operandos.push(vec![vec![anel]]);
            }
        }
    }
    if operandos.is_empty() {
        return Vec::new();
    }
    // `uniao_com_escala` com escala >= 1/grade (piso em 1e6, como `ops.rs`).
    let escala = ESCALA.max(1.0 / grade);
    let Ok(unido) = uniao_com_escala(&operandos, escala) else {
        return Vec::new();
    };
    let mut out = Vec::with_capacity(unido.len());
    for poligono in unido {
        if let Some(externo) = poligono.first() {
            if externo.len() >= 3 {
                let mut flat = Vec::with_capacity(externo.len() * 2);
                for v in externo {
                    flat.push(v[0]);
                    flat.push(v[1]);
                }
                out.push(flat);
            }
        }
    }
    out
}

// ---------------------------------------------------------------------------------------------------------------------
// Corte + projeção além do plano em uma única travessia (espelha `cortarCorpos.ts`)

#[inline(always)]
fn aplicar_m4(m: &[f64; 16], x: f64, y: f64, z: f64) -> [f64; 3] {
    [
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    ]
}

#[inline(always)]
fn espelha_m4(m: &[f64; 16]) -> bool {
    let det = m[0] * (m[5] * m[10] - m[9] * m[6])
        - m[4] * (m[1] * m[10] - m[9] * m[2])
        + m[8] * (m[1] * m[6] - m[5] * m[2]);
    det < 0.0
}

#[inline(always)]
fn chave_ponto3(p: [f64; 3]) -> [i64; 3] {
    [
        round_js(p[0] / GRADE_CORTE),
        round_js(p[1] / GRADE_CORTE),
        round_js(p[2] / GRADE_CORTE),
    ]
}

fn cruzamento(a: [f64; 3], da: f64, b: [f64; 3], db: f64) -> [f64; 3] {
    if da.abs() <= EPS_PLANO {
        return a;
    }
    if db.abs() <= EPS_PLANO {
        return b;
    }
    let ordem = if a[0] != b[0] {
        a[0] - b[0]
    } else if a[1] != b[1] {
        a[1] - b[1]
    } else {
        a[2] - b[2]
    };
    let (p, dp, q, dq) = if ordem <= 0.0 { (a, da, b, db) } else { (b, db, a, da) };
    let k = dp / (dp - dq);
    [
        p[0] + (q[0] - p[0]) * k,
        p[1] + (q[1] - p[1]) * k,
        p[2] + (q[2] - p[2]) * k,
    ]
}

struct Segmento {
    de: [f64; 3],
    para: [f64; 3],
    de_chave: [i64; 3],
    para_chave: [i64; 3],
}

fn sem_colineares(mut atual: Vec<[f64; 3]>) -> Vec<[f64; 3]> {
    for _ in 0..2 {
        let n = atual.len();
        if n < 3 {
            return Vec::new();
        }
        let mut novo = Vec::with_capacity(n);
        for i in 0..n {
            let a = atual[(i + n - 1) % n];
            let p = atual[i];
            let b = atual[(i + 1) % n];
            let ab = sub3(b, a);
            let comp = len3(ab);
            if comp < GRADE_CORTE {
                continue;
            }
            if len3(cross3(ab, sub3(p, a))) / comp > 1e-9 {
                novo.push(p);
            }
        }
        atual = novo;
        if atual.len() < 3 {
            return Vec::new();
        }
    }
    atual
}

fn lacos_de_triangulos(tris: &[[[f64; 3]; 3]], origem: [f64; 3], normal: [f64; 3]) -> Vec<Vec<[f64; 3]>> {
    let mut segs: Vec<Segmento> = Vec::new();
    for tri in tris {
        let d = [
            dot3(sub3(tri[0], origem), normal),
            dot3(sub3(tri[1], origem), normal),
            dot3(sub3(tri[2], origem), normal),
        ];
        let acima = [d[0] > -EPS_PLANO, d[1] > -EPS_PLANO, d[2] > -EPS_PLANO];
        if acima[0] == acima[1] && acima[1] == acima[2] {
            continue;
        }
        let solo = if acima[0] != acima[1] {
            if acima[0] == acima[2] { 1 } else { 0 }
        } else {
            2
        };
        let v0 = tri[solo];
        let v1 = tri[(solo + 1) % 3];
        let v2 = tri[(solo + 2) % 3];
        let d0 = d[solo];
        let p = cruzamento(v0, d0, v1, d[(solo + 1) % 3]);
        let q = cruzamento(v0, d0, v2, d[(solo + 2) % 3]);
        let chave_p = chave_ponto3(p);
        let chave_q = chave_ponto3(q);
        if chave_p == chave_q {
            continue;
        }
        let n_tri = cross3(sub3(tri[1], tri[0]), sub3(tri[2], tri[0]));
        let direcao = cross3(normal, n_tri);
        let reto = dot3(sub3(q, p), direcao) >= 0.0;
        if reto {
            segs.push(Segmento { de: p, para: q, de_chave: chave_p, para_chave: chave_q });
        } else {
            segs.push(Segmento { de: q, para: p, de_chave: chave_q, para_chave: chave_p });
        }
    }
    if segs.is_empty() {
        return Vec::new();
    }
    let mut por_inicio: HashMap<[i64; 3], Vec<usize>> = HashMap::new();
    for (i, s) in segs.iter().enumerate() {
        por_inicio.entry(s.de_chave).or_default().push(i);
    }
    let mut usados = vec![false; segs.len()];
    let mut lacos = Vec::new();
    for inicio in 0..segs.len() {
        if usados[inicio] {
            continue;
        }
        usados[inicio] = true;
        let mut pontos = vec![segs[inicio].de];
        let mut atual = inicio;
        let mut fechou = false;
        for _ in 0..=segs.len() {
            if segs[atual].para_chave == segs[inicio].de_chave {
                fechou = true;
                break;
            }
            pontos.push(segs[atual].para);
            let proximo = por_inicio
                .get(&segs[atual].para_chave)
                .and_then(|lista| lista.iter().copied().find(|&idx| !usados[idx]));
            let Some(p_idx) = proximo else {
                break;
            };
            usados[p_idx] = true;
            atual = p_idx;
        }
        if fechou && pontos.len() >= 3 {
            let limpo = sem_colineares(pontos);
            if limpo.len() >= 3 {
                lacos.push(limpo);
            }
        }
        if lacos.len() >= MAX_LACOS_POR_CORPO {
            break;
        }
    }
    lacos
}

fn silhueta_de_triangulos(
    tris: &[[[f64; 3]; 3]],
    ux: f64,
    uy: f64,
    so_frente: bool,
    grade: f64,
) -> Vec<Vec<f64>> {
    if tris.is_empty() {
        return Vec::new();
    }
    let mut vistos: std::collections::HashSet<[(i64, i64); 3]> = std::collections::HashSet::new();
    let mut pts = Vec::with_capacity(tris.len() * 6);
    let mut starts = Vec::with_capacity(tris.len() + 1);
    starts.push(0u32);
    let arred = |v: f64| -> f64 { (round_js(v / grade) as f64) * grade };
    for tri in tris {
        let a = [arred(tri[0][0] * ux + tri[0][1] * uy), arred(tri[0][2])];
        let b = [arred(tri[1][0] * ux + tri[1][1] * uy), arred(tri[1][2])];
        let c = [arred(tri[2][0] * ux + tri[2][1] * uy), arred(tri[2][2])];
        let area = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) * 0.5;
        if area.abs() < AREA_MINIMA_PROJ {
            continue;
        }
        if so_frente && area < 0.0 {
            continue;
        }
        let anel = if area > 0.0 { [a, b, c] } else { [a, c, b] };
        let mut chave = [
            (round_js(anel[0][0] / grade), round_js(anel[0][1] / grade)),
            (round_js(anel[1][0] / grade), round_js(anel[1][1] / grade)),
            (round_js(anel[2][0] / grade), round_js(anel[2][1] / grade)),
        ];
        chave.sort_unstable();
        if !vistos.insert(chave) {
            continue;
        }
        for p in anel {
            pts.push(p[0]);
            pts.push(p[1]);
        }
        starts.push((pts.len() / 2) as u32);
    }
    silhueta_de_aneis(&pts, &starts, grade)
}

/// Resultado de `corpos_lacos_corte` (por peça).
pub struct LacosResultado {
    /// Para cada laço: `(indice_corpo, inicio_f64, len_f64)`.
    pub meta: Vec<u32>,
    pub coords: Vec<f64>,
}

/// Calcula todos os laços 3D de corte agrupados por peça (`peca_do_triangulo`).
pub fn calcular_lacos_corte(
    pos: &[f64],
    idx: &[u32],
    peca: &[u32],
    matriz: &[f64; 16],
    origem: [f64; 3],
    normal_bruta: [f64; 3],
) -> LacosResultado {
    let modulo = len3(normal_bruta);
    if idx.len() < 3 || modulo < 1e-12 {
        return LacosResultado { meta: Vec::new(), coords: Vec::new() };
    }
    let normal = [normal_bruta[0] / modulo, normal_bruta[1] / modulo, normal_bruta[2] / modulo];
    let inverte = espelha_m4(matriz);
    let n_verts = pos.len() / 3;
    let mut por_corpo: HashMap<u32, Vec<[[f64; 3]; 3]>> = HashMap::new();
    let n_tris = idx.len() / 3;
    for t in 0..n_tris {
        let ia = idx[t * 3] as usize;
        let ib = idx[t * 3 + 1] as usize;
        let ic = idx[t * 3 + 2] as usize;
        if ia >= n_verts || ib >= n_verts || ic >= n_verts {
            continue;
        }
        let a = aplicar_m4(matriz, pos[ia * 3], pos[ia * 3 + 1], pos[ia * 3 + 2]);
        let b = aplicar_m4(matriz, pos[ib * 3], pos[ib * 3 + 1], pos[ib * 3 + 2]);
        let c = aplicar_m4(matriz, pos[ic * 3], pos[ic * 3 + 1], pos[ic * 3 + 2]);
        let corpo = peca.get(t).copied().unwrap_or(0);
        por_corpo.entry(corpo).or_default().push(if inverte { [a, c, b] } else { [a, b, c] });
    }
    let mut corpos: Vec<u32> = por_corpo.keys().copied().collect();
    corpos.sort_unstable();
    let mut meta = Vec::new();
    let mut coords = Vec::new();
    for corpo in corpos {
        let tris = &por_corpo[&corpo];
        for laco in lacos_de_triangulos(tris, origem, normal) {
            let inicio = coords.len() as u32;
            for p in laco {
                coords.extend_from_slice(&p);
            }
            let tam = coords.len() as u32 - inicio;
            meta.push(corpo);
            meta.push(inicio);
            meta.push(tam);
        }
    }
    LacosResultado { meta, coords }
}

/// Calcula a silhueta projetada de uma malha filtrada pela faixa `[0, profundidade]` atrás do plano.
/// Devolve `(contornos, dist_min)`.
pub fn calcular_alem_do_plano(
    pos: &[f64],
    idx: &[u32],
    matriz_sem_translacao: &[f64; 16],
    normal_unit: [f64; 3],
    desloc: f64,
    profundidade: f64,
    so_frente: bool,
    grade: f64,
) -> (Vec<Vec<f64>>, f64) {
    let m_xy = normal_unit[0].hypot(normal_unit[1]);
    if idx.len() < 3 || m_xy < 1e-12 {
        return (Vec::new(), 0.0);
    }
    let ux = normal_unit[1] / m_xy;
    let uy = -normal_unit[0] / m_xy;
    let inverte = espelha_m4(matriz_sem_translacao);
    let n_verts = pos.len() / 3;
    let n_tris = idx.len() / 3;
    let mut dentro: Vec<[[f64; 3]; 3]> = Vec::new();
    let mut dist_min = f64::INFINITY;
    for t in 0..n_tris {
        let ia = idx[t * 3] as usize;
        let ib = idx[t * 3 + 1] as usize;
        let ic = idx[t * 3 + 2] as usize;
        if ia >= n_verts || ib >= n_verts || ic >= n_verts {
            continue;
        }
        let a = aplicar_m4(matriz_sem_translacao, pos[ia * 3], pos[ia * 3 + 1], pos[ia * 3 + 2]);
        let b = aplicar_m4(matriz_sem_translacao, pos[ib * 3], pos[ib * 3 + 1], pos[ib * 3 + 2]);
        let c = aplicar_m4(matriz_sem_translacao, pos[ic * 3], pos[ic * 3 + 1], pos[ic * 3 + 2]);
        if !so_frente {
            let dist = ((a[0] + b[0] + c[0]) * normal_unit[0]
                + (a[1] + b[1] + c[1]) * normal_unit[1]
                + (a[2] + b[2] + c[2]) * normal_unit[2])
                / 3.0
                + desloc;
            if dist < -EPS_PLANO || dist > profundidade {
                continue;
            }
            if dist.max(0.0) < dist_min {
                dist_min = dist.max(0.0);
            }
        }
        dentro.push(if inverte { [a, c, b] } else { [a, b, c] });
    }
    let contornos = silhueta_de_triangulos(&dentro, ux, uy, so_frente, grade);
    (contornos, if dist_min.is_finite() { dist_min } else { 0.0 })
}

// ---------------------------------------------------------------------------------------------------------------------
// Buffers de saída e exports C para Wasm

thread_local! {
    static CSG_POS: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static CSG_NOR: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static CSG_IDX: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
    static SIL_COORDS: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static SIL_STARTS: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
    static LACOS_META: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
    static LACOS_COORDS: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static ALEM_DIST_MIN: RefCell<f64> = const { RefCell::new(0.0) };
}

fn guardar_contornos(contornos: Vec<Vec<f64>>) -> u32 {
    let mut coords = Vec::new();
    let mut starts = Vec::with_capacity(contornos.len() + 1);
    starts.push(0u32);
    for c in contornos {
        coords.extend_from_slice(&c);
        starts.push((coords.len() / 2) as u32);
    }
    let n = (starts.len() - 1) as u32;
    SIL_COORDS.with(|s| *s.borrow_mut() = coords);
    SIL_STARTS.with(|s| *s.borrow_mut() = starts);
    n
}

#[no_mangle]
pub extern "C" fn corpos_csg_subtrair(
    pos_a_ptr: *const f64, pos_a_len: usize,
    nor_a_ptr: *const f64, nor_a_len: usize,
    idx_a_ptr: *const u32, idx_a_len: usize,
    pos_b_ptr: *const f64, pos_b_len: usize,
    nor_b_ptr: *const f64, nor_b_len: usize,
    idx_b_ptr: *const u32, idx_b_len: usize,
) -> usize {
    let slice_f64 = |p: *const f64, n: usize| if p.is_null() || n == 0 { &[][..] } else { unsafe { std::slice::from_raw_parts(p, n) } };
    let slice_u32 = |p: *const u32, n: usize| if p.is_null() || n == 0 { &[][..] } else { unsafe { std::slice::from_raw_parts(p, n) } };
    let m = subtrair_malha(
        slice_f64(pos_a_ptr, pos_a_len),
        slice_f64(nor_a_ptr, nor_a_len),
        slice_u32(idx_a_ptr, idx_a_len),
        slice_f64(pos_b_ptr, pos_b_len),
        slice_f64(nor_b_ptr, nor_b_len),
        slice_u32(idx_b_ptr, idx_b_len),
    );
    let n_idx = m.indices.len();
    CSG_POS.with(|s| *s.borrow_mut() = m.positions);
    CSG_NOR.with(|s| *s.borrow_mut() = m.normals);
    CSG_IDX.with(|s| *s.borrow_mut() = m.indices);
    n_idx
}

#[no_mangle] pub extern "C" fn corpos_csg_pos_ptr() -> *const f64 { CSG_POS.with(|s| s.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn corpos_csg_pos_len() -> usize { CSG_POS.with(|s| s.borrow().len()) }
#[no_mangle] pub extern "C" fn corpos_csg_nor_ptr() -> *const f64 { CSG_NOR.with(|s| s.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn corpos_csg_idx_ptr() -> *const u32 { CSG_IDX.with(|s| s.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn corpos_csg_idx_len() -> usize { CSG_IDX.with(|s| s.borrow().len()) }
#[no_mangle]
pub extern "C" fn corpos_csg_liberar() {
    CSG_POS.with(|s| { let mut g = s.borrow_mut(); g.clear(); g.shrink_to_fit(); });
    CSG_NOR.with(|s| { let mut g = s.borrow_mut(); g.clear(); g.shrink_to_fit(); });
    CSG_IDX.with(|s| { let mut g = s.borrow_mut(); g.clear(); g.shrink_to_fit(); });
}

#[no_mangle]
pub extern "C" fn corpos_silhueta_aneis(
    pts_ptr: *const f64, pts_len: usize,
    starts_ptr: *const u32, starts_len: usize,
    grade: f64,
) -> u32 {
    if pts_ptr.is_null() || starts_ptr.is_null() || pts_len == 0 || starts_len < 2 {
        return guardar_contornos(Vec::new());
    }
    let pts = unsafe { std::slice::from_raw_parts(pts_ptr, pts_len) };
    let starts = unsafe { std::slice::from_raw_parts(starts_ptr, starts_len) };
    guardar_contornos(silhueta_de_aneis(pts, starts, grade))
}

#[no_mangle] pub extern "C" fn corpos_sil_coords_ptr() -> *const f64 { SIL_COORDS.with(|s| s.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn corpos_sil_coords_len() -> usize { SIL_COORDS.with(|s| s.borrow().len()) }
#[no_mangle] pub extern "C" fn corpos_sil_starts_ptr() -> *const u32 { SIL_STARTS.with(|s| s.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn corpos_sil_starts_len() -> usize { SIL_STARTS.with(|s| s.borrow().len()) }
#[no_mangle] pub extern "C" fn corpos_alem_dist_min() -> f64 { ALEM_DIST_MIN.with(|s| *s.borrow()) }
#[no_mangle]
pub extern "C" fn corpos_sil_liberar() {
    SIL_COORDS.with(|s| { let mut g = s.borrow_mut(); g.clear(); g.shrink_to_fit(); });
    SIL_STARTS.with(|s| { let mut g = s.borrow_mut(); g.clear(); g.shrink_to_fit(); });
}

/// Calcula laços 3D de corte por peça + opcionalmente a silhueta além do plano em uma única chamada.
/// `params_ptr` aponta para 26 `f64`:
/// - `[0..16]`: matriz 4×4 coluna-maior
/// - `[16..19]`: origem
/// - `[19..22]`: normal
/// - `[22]`: profundidade
/// - `[23]`: deslocamento (para filtro parcial)
/// - `[24]`: flags (bit 0 = calcular laços, bit 1 = calcular além do plano, bit 2 = `so_frente`)
/// - `[25]`: grade
#[no_mangle]
pub extern "C" fn corpos_cortar_e_projetar(
    pos_ptr: *const f64, pos_len: usize,
    idx_ptr: *const u32, idx_len: usize,
    peca_ptr: *const u32, peca_len: usize,
    params_ptr: *const f64,
) -> u32 {
    if pos_ptr.is_null() || idx_ptr.is_null() || params_ptr.is_null() || pos_len == 0 || idx_len < 3 {
        LACOS_META.with(|m| m.borrow_mut().clear());
        LACOS_COORDS.with(|c| c.borrow_mut().clear());
        return guardar_contornos(Vec::new());
    }
    let pos = unsafe { std::slice::from_raw_parts(pos_ptr, pos_len) };
    let idx = unsafe { std::slice::from_raw_parts(idx_ptr, idx_len) };
    let peca = if peca_ptr.is_null() || peca_len == 0 {
        &[][..]
    } else {
        unsafe { std::slice::from_raw_parts(peca_ptr, peca_len) }
    };
    let p = unsafe { std::slice::from_raw_parts(params_ptr, 26) };
    let mut matriz = [0.0f64; 16];
    matriz.copy_from_slice(&p[0..16]);
    let origem = [p[16], p[17], p[18]];
    let normal = [p[19], p[20], p[21]];
    let profundidade = p[22];
    let desloc = p[23];
    let flags = p[24] as u32;
    let grade = p[25];

    if (flags & 1) != 0 {
        let lacos = calcular_lacos_corte(pos, idx, peca, &matriz, origem, normal);
        LACOS_META.with(|m| *m.borrow_mut() = lacos.meta);
        LACOS_COORDS.with(|c| *c.borrow_mut() = lacos.coords);
    } else {
        LACOS_META.with(|m| m.borrow_mut().clear());
        LACOS_COORDS.with(|c| c.borrow_mut().clear());
    }

    if (flags & 2) != 0 {
        let mut m_sem_t = matriz;
        m_sem_t[12] = 0.0;
        m_sem_t[13] = 0.0;
        m_sem_t[14] = 0.0;
        let mod_n = len3(normal);
        let n_unit = if mod_n >= 1e-12 { [normal[0] / mod_n, normal[1] / mod_n, normal[2] / mod_n] } else { [0.0, 0.0, 0.0] };
        let (contornos, dist_min) = calcular_alem_do_plano(pos, idx, &m_sem_t, n_unit, desloc, profundidade, (flags & 4) != 0, grade);
        ALEM_DIST_MIN.with(|d| *d.borrow_mut() = dist_min);
        guardar_contornos(contornos)
    } else {
        ALEM_DIST_MIN.with(|d| *d.borrow_mut() = 0.0);
        guardar_contornos(Vec::new())
    }
}

#[no_mangle] pub extern "C" fn corpos_lacos_meta_ptr() -> *const u32 { LACOS_META.with(|m| m.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn corpos_lacos_meta_len() -> usize { LACOS_META.with(|m| m.borrow().len()) }
#[no_mangle] pub extern "C" fn corpos_lacos_coords_ptr() -> *const f64 { LACOS_COORDS.with(|c| c.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn corpos_lacos_coords_len() -> usize { LACOS_COORDS.with(|c| c.borrow().len()) }
#[no_mangle]
pub extern "C" fn corpos_lacos_liberar() {
    LACOS_META.with(|m| { let mut g = m.borrow_mut(); g.clear(); g.shrink_to_fit(); });
    LACOS_COORDS.with(|c| { let mut g = c.borrow_mut(); g.clear(); g.shrink_to_fit(); });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn caixa(x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64) -> MalhaSimples {
        let faces: [([f64; 3], [[f64; 3]; 4]); 6] = [
            ([0.0, 0.0, -1.0], [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]),
            ([0.0, 0.0, 1.0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
            ([0.0, -1.0, 0.0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
            ([0.0, 1.0, 0.0], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]),
            ([-1.0, 0.0, 0.0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]),
            ([1.0, 0.0, 0.0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
        ];
        let mut pos = Vec::new();
        let mut nor = Vec::new();
        let mut idx = Vec::new();
        for (n, q) in faces {
            let base = (pos.len() / 3) as u32;
            for p in q {
                pos.extend_from_slice(&p);
                nor.extend_from_slice(&n);
            }
            idx.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
        MalhaSimples { positions: pos, normals: nor, indices: idx }
    }

    fn volume(m: &MalhaSimples) -> f64 {
        let mut v = 0.0;
        let mut t = 0;
        while t + 2 < m.indices.len() {
            let g = |k: usize| -> [f64; 3] {
                let i = m.indices[t + k] as usize * 3;
                [m.positions[i], m.positions[i + 1], m.positions[i + 2]]
            };
            v += dot3(g(0), cross3(g(1), g(2))) / 6.0;
            t += 3;
        }
        v
    }

    #[test]
    fn csg_subtrai_caixa_atravessada() {
        let a = caixa(0.0, 0.0, 0.0, 2.0, 2.0, 2.0);
        let b = caixa(0.5, 0.5, -0.5, 1.5, 1.5, 2.5);
        let r = subtrair_malha(&a.positions, &a.normals, &a.indices, &b.positions, &b.normals, &b.indices);
        assert!((volume(&r) - 6.0).abs() < 1e-6, "volume obtido={}", volume(&r));
    }

    #[test]
    fn silhueta_une_quadrados_vizinhos() {
        let pts = vec![
            0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0,
            1.0, 0.0, 2.0, 0.0, 2.0, 1.0, 1.0, 1.0,
        ];
        let starts = vec![0u32, 4, 8];
        let r = silhueta_de_aneis(&pts, &starts, 1e-7);
        assert_eq!(r.len(), 1);
        let anel: Vec<[f64; 2]> = r[0].chunks_exact(2).map(|c| [c[0], c[1]]).collect();
        assert!((area_anel(&anel).abs() - 2.0).abs() < 1e-5);
    }

    #[test]
    fn lacos_corte_caixa_ao_meio() {
        let a = caixa(0.0, 0.0, 0.0, 2.0, 2.0, 3.0);
        let peca = vec![0u32; a.indices.len() / 3];
        let id = [
            1.0, 0.0, 0.0, 0.0,
            0.0, 1.0, 0.0, 0.0,
            0.0, 0.0, 1.0, 0.0,
            0.0, 0.0, 0.0, 1.0,
        ];
        let res = calcular_lacos_corte(&a.positions, &a.indices, &peca, &id, [0.0, 1.0, 0.0], [0.0, 1.0, 0.0]);
        assert_eq!(res.meta.len(), 3); // 1 laço
        assert_eq!(res.meta[2], 12); // 4 pontos * 3 coords
    }
}
