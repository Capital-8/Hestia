//! Contrato da subtração A − B: fronteira fechada, orientada, sem lixo.

use std::collections::HashMap;

use super::base::{cross, dot, norma, sub, V3};
use super::subtrair;
use crate::corpos_corte::MalhaSimples;

/// Prisma de base convexa anti-horária entre `z0` e `z1`, um vértice por canto de face.
fn prisma(base: &[[f64; 2]], z0: f64, z1: f64) -> MalhaSimples {
    let mut m = MalhaSimples { positions: Vec::new(), normals: Vec::new(), indices: Vec::new() };
    let mut face = |q: &[V3]| {
        let n = cross(sub(q[1], q[0]), sub(q[2], q[0]));
        let l = norma(n);
        let i0 = (m.positions.len() / 3) as u32;
        for p in q {
            m.positions.extend_from_slice(p);
            m.normals.extend_from_slice(&[n[0] / l, n[1] / l, n[2] / l]);
        }
        for i in 1..q.len() as u32 - 1 {
            m.indices.extend_from_slice(&[i0, i0 + i, i0 + i + 1]);
        }
    };
    for (i, a) in base.iter().enumerate() {
        let b = base[(i + 1) % base.len()];
        face(&[[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]]);
    }
    face(&base.iter().map(|p| [p[0], p[1], z1]).collect::<Vec<_>>());
    face(&base.iter().rev().map(|p| [p[0], p[1], z0]).collect::<Vec<_>>());
    m
}

fn caixa(c: [f64; 6]) -> MalhaSimples {
    prisma(&[[c[0], c[1]], [c[3], c[1]], [c[3], c[4]], [c[0], c[4]]], c[2], c[5])
}

fn menos(a: &MalhaSimples, b: &MalhaSimples) -> MalhaSimples {
    subtrair(&a.positions, &a.normals, &a.indices, &b.positions, &b.normals, &b.indices)
}

fn cantos(m: &MalhaSimples) -> impl Iterator<Item = [V3; 3]> + '_ {
    m.indices.chunks_exact(3).map(|t| {
        let v = |i: u32| {
            let i = i as usize * 3;
            [m.positions[i], m.positions[i + 1], m.positions[i + 2]]
        };
        [v(t[0]), v(t[1]), v(t[2])]
    })
}

fn volume(m: &MalhaSimples) -> f64 {
    cantos(m).map(|[a, b, c]| dot(a, cross(b, c)) / 6.0).sum()
}

/// Saldo de arestas com pontos unidos a 1e-6 m.
fn abertas(m: &MalhaSimples) -> u32 {
    let mut pontos: Vec<V3> = Vec::new();
    let mut saldo: HashMap<(usize, usize), i32> = HashMap::new();
    for t in cantos(m) {
        let v = t.map(|p| {
            pontos.iter().position(|&q| norma(sub(p, q)) <= 1e-6).unwrap_or_else(|| {
                pontos.push(p);
                pontos.len() - 1
            })
        });
        for k in 0..3 {
            let (a, b) = (v[k], v[(k + 1) % 3]);
            if a != b {
                *saldo.entry((a.min(b), a.max(b))).or_default() += if a < b { 1 } else { -1 };
            }
        }
    }
    saldo.values().map(|v| v.unsigned_abs()).sum()
}

fn conferir(m: &MalhaSimples) {
    assert_eq!(abertas(m), 0);
    assert_eq!(m.positions.len(), m.indices.len() * 3);
    assert!(m.normals.chunks_exact(3).all(|n| (norma([n[0], n[1], n[2]]) - 1.0).abs() < 1e-9));
    assert!(cantos(m).all(|[a, b, c]| norma(cross(sub(b, a), sub(c, a))) > 0.0));
}

struct Sorteio(u32);
impl Sorteio {
    fn prox(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        f64::from(self.0) / 4294967296.0
    }
    fn faixa(&mut self) -> (f64, f64) {
        let (p, q) = ((self.prox() * 8.0).round() / 4.0, (self.prox() * 8.0).round() / 4.0);
        if p == q {
            (p, p + 0.5)
        } else {
            (p.min(q), p.max(q))
        }
    }
}

const CUBO: [f64; 6] = [0.0, 0.0, 0.0, 2.0, 2.0, 2.0];

#[test]
fn vazios_sem_contato_coberto_e_cavidade() {
    let a = caixa(CUBO);
    let nada = MalhaSimples { positions: Vec::new(), normals: Vec::new(), indices: Vec::new() };
    assert!(menos(&nada, &a).indices.is_empty());
    for b in [nada, caixa([5.0, 5.0, 5.0, 6.0, 6.0, 6.0]), caixa([2.0, 0.5, 0.5, 3.0, 1.5, 1.5])] {
        let r = menos(&a, &b);
        assert!((volume(&r) - 8.0).abs() < 1e-12);
        conferir(&r);
    }
    assert!(menos(&a, &caixa([-1.0, -1.0, -1.0, 3.0, 3.0, 3.0])).indices.is_empty());
    assert!(menos(&a, &a).indices.is_empty());
    let oco = menos(&a, &caixa([0.5, 0.5, 0.5, 1.5, 1.5, 1.5]));
    conferir(&oco);
    assert!((volume(&oco) - 7.0).abs() < 1e-9);
    assert_eq!(oco.indices.len(), 72);
}

#[test]
fn faces_coplanares() {
    let casos = [
        ([1.0, 0.5, 0.5, 2.0, 1.5, 1.5], 7.0),
        ([1.0, 1.0, -1.0, 3.0, 3.0, 3.0], 6.0),
        ([0.0, 0.0, 0.0, 1.0, 2.0, 2.0], 4.0),
        ([0.5, -1.0, 0.0, 1.5, 3.0, 2.0], 4.0),
        ([2.0, 2.0, 0.0, 3.0, 3.0, 2.0], 8.0),
    ];
    for (c, v) in casos {
        let r = menos(&caixa(CUBO), &caixa(c));
        conferir(&r);
        assert!((volume(&r) - v).abs() < 1e-6 * v, "{c:?}: {}", volume(&r));
    }
}

#[test]
fn trinta_vaos_encadeados() {
    let mut parede = caixa([0.0, 0.0, 0.0, 30.0, 0.15, 2.8]);
    for i in 0..30 {
        let x = f64::from(i);
        parede = menos(&parede, &caixa([x + 0.2, -0.05, if i % 2 == 0 { 0.0 } else { 1.0 }, x + 0.8, 0.2, 2.1]));
    }
    conferir(&parede);
    let v = 30.0 * 0.15 * 2.8 - 15.0 * 0.6 * 0.15 * 2.1 - 15.0 * 0.6 * 0.15 * 1.1;
    assert!((volume(&parede) - v).abs() < 1e-6 * v);
    assert!(parede.indices.len() / 3 < 900);
}

#[test]
fn cadeia_sorteada_fecha_e_tira_o_volume_certo() {
    let mut s = Sorteio(20261225);
    for caso in 0..60 {
        let mut atual = caixa(CUBO);
        for passo in 0..4 {
            let (x, y, z) = (s.faixa(), s.faixa(), s.faixa());
            let b = if passo % 2 == 0 {
                caixa([x.0, y.0, z.0, x.1, y.1, z.1])
            } else {
                let n = 3 + (s.prox() * 14.0) as usize;
                let r = 0.2 + s.prox() / 2.0;
                let base: Vec<[f64; 2]> = (0..n)
                    .map(|i| {
                        let a = std::f64::consts::TAU * i as f64 / n as f64;
                        [x.0 + r * a.cos(), y.0 + r * a.sin()]
                    })
                    .collect();
                prisma(&base, z.0 - 0.25, z.1)
            };
            let antes = volume(&atual);
            let r = menos(&atual, &b);
            assert_eq!(abertas(&r), 0, "caso {caso} passo {passo}");
            assert!(volume(&r) <= antes + 1e-9 && volume(&r) >= antes - volume(&b) - 1e-9, "caso {caso} passo {passo}");
            atual = r;
        }
    }
}

#[test]
fn malha_aberta_ou_invalida_nao_estoura() {
    let mut a = caixa(CUBO);
    a.indices.drain(0..6);
    a.indices.extend_from_slice(&[999, 1000, 1001]);
    a.positions[0] = f64::NAN;
    let r = menos(&a, &caixa([1.0, 1.0, 1.0, 3.0, 3.0, 3.0]));
    assert!(r.normals.iter().all(|v| v.is_finite()));
}
