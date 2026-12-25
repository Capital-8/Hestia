//! Base da subtração de sólidos: tolerância, vetores, soldagem de pontos e faces.

use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasherDefault, Hasher};

/// Espalhamento barato para chaves inteiras (o padrão da biblioteca pesa nas tabelas pequenas e frequentes).
#[derive(Default)]
pub struct Rapido(u64);

impl Hasher for Rapido {
    fn finish(&self) -> u64 {
        self.0 ^ (self.0 >> 32)
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.write_u64(u64::from(b));
        }
    }
    fn write_u64(&mut self, v: u64) {
        self.0 = (self.0.rotate_left(5) ^ v).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    }
    fn write_usize(&mut self, v: usize) {
        self.write_u64(v as u64);
    }
    fn write_i64(&mut self, v: i64) {
        self.write_u64(v as u64);
    }
}

pub type Mapa<K, V> = HashMap<K, V, BuildHasherDefault<Rapido>>;
pub type Conjunto<K> = HashSet<K, BuildHasherDefault<Rapido>>;

/// Distância (m) abaixo da qual dois pontos, ou um ponto e um plano/aresta, são considerados coincidentes.
pub const TOL: f64 = 1e-7;
/// Pontos a até esta distância (por eixo) viram um só.
pub const SOLDA: f64 = TOL;
const CELULA: f64 = 1e-5;

pub type V3 = [f64; 3];
pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
pub fn norma(a: V3) -> f64 {
    dot(a, a).sqrt()
}
pub fn lerp(a: V3, b: V3, t: f64) -> V3 {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

/// Chave de aresta sem orientação.
pub fn chave(a: usize, b: usize) -> u64 {
    if a < b {
        chave_dir(a, b)
    } else {
        chave_dir(b, a)
    }
}
/// Chave de aresta orientada.
pub fn chave_dir(a: usize, b: usize) -> u64 {
    ((a as u64) << 32) | b as u64
}

/// Conjunto de pontos unificados: coordenadas a até `SOLDA` recebem o mesmo identificador (o primeiro que chegou).
#[derive(Default)]
pub struct Pontos {
    pub p: Vec<V3>,
    celulas: Mapa<[i64; 3], Vec<usize>>,
}

impl Pontos {
    pub fn id(&mut self, q: V3) -> usize {
        let cel = |v: f64| (v / CELULA).floor() as i64;
        let de = [cel(q[0] - SOLDA), cel(q[1] - SOLDA), cel(q[2] - SOLDA)];
        let ate = [cel(q[0] + SOLDA), cel(q[1] + SOLDA), cel(q[2] + SOLDA)];
        for x in de[0]..=ate[0] {
            for y in de[1]..=ate[1] {
                for z in de[2]..=ate[2] {
                    let Some(lista) = self.celulas.get(&[x, y, z]) else { continue };
                    for &i in lista {
                        let r = self.p[i];
                        if (r[0] - q[0]).abs() <= SOLDA && (r[1] - q[1]).abs() <= SOLDA && (r[2] - q[2]).abs() <= SOLDA {
                            return i;
                        }
                    }
                }
            }
        }
        let novo = self.p.len();
        self.p.push(q);
        self.celulas.entry([cel(q[0]), cel(q[1]), cel(q[2])]).or_default().push(novo);
        novo
    }
}

#[derive(Clone, Copy)]
pub struct Face {
    pub v: [usize; 3],
    /// Normal geométrica unitária.
    pub n: V3,
    /// Normais dos três cantos (atributo).
    pub cn: [V3; 3],
}

pub struct Solido {
    pub faces: Vec<Face>,
    pub min: V3,
    pub max: V3,
}

/// Vetor unitário, ou `reserva` quando o módulo é nulo ou não finito.
pub fn unitario(a: V3, reserva: V3) -> V3 {
    let m = norma(a);
    if m > 1e-12 && m.is_finite() {
        [a[0] / m, a[1] / m, a[2] / m]
    } else {
        reserva
    }
}

/// Altura do triângulo em relação ao maior lado (0 para triângulo sem área).
pub fn altura(a: V3, b: V3, c: V3) -> f64 {
    let lado = norma(sub(b, a)).max(norma(sub(c, b))).max(norma(sub(a, c)));
    if lado > 0.0 {
        norma(cross(sub(b, a), sub(c, a))) / lado
    } else {
        0.0
    }
}

/// Valor em `p` do campo linear que vale `cn` nos cantos `a`, `b`, `c` (sem normalizar).
pub fn campo(a: V3, b: V3, c: V3, cn: &[V3; 3], p: V3) -> V3 {
    let (e1, e2, d) = (sub(b, a), sub(c, a), sub(p, a));
    let (d11, d12, d22, r1, r2) = (dot(e1, e1), dot(e1, e2), dot(e2, e2), dot(d, e1), dot(d, e2));
    let den = d11 * d22 - d12 * d12;
    if !(den.abs() > 0.0) {
        return cn[0];
    }
    let v = (d22 * r1 - d12 * r2) / den;
    let w = (d11 * r2 - d12 * r1) / den;
    let u = 1.0 - v - w;
    [
        cn[0][0] * u + cn[1][0] * v + cn[2][0] * w,
        cn[0][1] * u + cn[1][1] * v + cn[2][1] * w,
        cn[0][2] * u + cn[1][2] * v + cn[2][2] * w,
    ]
}

/// Lê uma malha triangular, soldando os vértices em `pontos`; faces com pontos repetidos ou inválidas são ignoradas.
pub fn ler_solido(pos: &[f64], nor: &[f64], idx: &[u32], pontos: &mut Pontos) -> Solido {
    let mut faces = Vec::new();
    let mut min = [f64::INFINITY; 3];
    let mut max = [f64::NEG_INFINITY; 3];
    let nv = pos.len() / 3;
    for tri in idx.chunks_exact(3) {
        let i = [tri[0] as usize, tri[1] as usize, tri[2] as usize];
        if i.iter().any(|&k| k >= nv || !(pos[k * 3] + pos[k * 3 + 1] + pos[k * 3 + 2]).is_finite()) {
            continue;
        }
        let v = i.map(|k| pontos.id([pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]));
        if v[0] == v[1] || v[1] == v[2] || v[2] == v[0] {
            continue;
        }
        let (a, b, c) = (pontos.p[v[0]], pontos.p[v[1]], pontos.p[v[2]]);
        let n = unitario(cross(sub(b, a), sub(c, a)), [0.0, 0.0, 1.0]);
        let cn = i.map(|k| {
            let le = |e: usize| nor.get(k * 3 + e).copied().unwrap_or(0.0);
            unitario([le(0), le(1), le(2)], n)
        });
        faces.push(Face { v, n, cn });
        for p in [a, b, c] {
            for k in 0..3 {
                min[k] = f64::min(min[k], p[k]);
                max[k] = f64::max(max[k], p[k]);
            }
        }
    }
    Solido { faces, min, max }
}
