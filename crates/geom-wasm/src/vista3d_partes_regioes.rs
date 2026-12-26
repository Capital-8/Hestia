//! Regiões alteradas: o que mudou nos triângulos entre duas versões de uma parte, a projeção disso no papel e o teste de
//! quais arestas pode afetar.
//!
//! Só os triângulos escondem arestas. Comparando os triângulos antigos com os novos, toda mudança de visibilidade cai dentro
//! das regiões, qualquer que tenha sido a edição (tipo, material, vizinho, telhado), sem depender de quem editou avisar.

use std::collections::{BTreeMap, HashMap};
use std::hash::{BuildHasherDefault, Hasher};

use crate::vista3d_bvh::{mul_mat4_point, para_papel, ParamsVista3d, TriBvh};

/// `[min_x, min_y, min_z, max_x, max_y, max_z]` em metros.
pub(crate) type Caixa = [f32; 6];

/// Teto de regiões testadas por aresta.
const MAX_REGIOES: usize = 64;

/// Três vértices (bits dos `f32`) em ordem canônica: o mesmo triângulo, gerado de novo, dá a mesma chave.
type ChaveTriangulo = [[u32; 3]; 3];

/// Mistura por multiplicação: são centenas de milhares de chaves por edição e o dado não vem de adversário.
#[derive(Default)]
struct Mistura(u64);

impl Hasher for Mistura {
    fn finish(&self) -> u64 {
        self.0
    }

    fn write(&mut self, bytes: &[u8]) {
        for parte in bytes.chunks(8) {
            let mut p = [0u8; 8];
            p[..parte.len()].copy_from_slice(parte);
            self.0 = (self.0.rotate_left(5) ^ u64::from_le_bytes(p))
                .wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
        }
    }
}

type Saldo = HashMap<ChaveTriangulo, i32, BuildHasherDefault<Mistura>>;

fn contar(bvh: &TriBvh, sinal: i32, saldo: &mut Saldo) {
    for tri in bvh.indices.chunks_exact(3) {
        let mut chave = [[0u32; 3]; 3];
        for (v, &i) in tri.iter().enumerate() {
            for eixo in 0..3 {
                // `+ 0.0` junta `-0.0` com `0.0`.
                chave[v][eixo] = (bvh.positions[i as usize * 3 + eixo] + 0.0).to_bits();
            }
        }
        chave.sort_unstable();
        *saldo.entry(chave).or_insert(0) += sinal;
    }
}

fn caixa_do_triangulo(t: &ChaveTriangulo) -> Caixa {
    let mut c = [
        f32::INFINITY,
        f32::INFINITY,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
    ];
    for v in t {
        for eixo in 0..3 {
            let x = f32::from_bits(v[eixo]);
            c[eixo] = c[eixo].min(x);
            c[eixo + 3] = c[eixo + 3].max(x);
        }
    }
    c
}

/// Acrescenta em `regioes` a caixa de cada triângulo que só existe em um dos lados (contando repetidos).
pub(crate) fn triangulos_alterados(
    antes: Option<&TriBvh>,
    depois: Option<&TriBvh>,
    regioes: &mut Vec<Caixa>,
) {
    let triangulos = [antes, depois]
        .into_iter()
        .flatten()
        .map(|b| b.indices.len() / 3);
    let mut saldo =
        Saldo::with_capacity_and_hasher(triangulos.max().unwrap_or(0), Default::default());
    if let Some(b) = antes {
        contar(b, 1, &mut saldo);
    }
    if let Some(b) = depois {
        contar(b, -1, &mut saldo);
    }
    regioes.extend(
        saldo
            .iter()
            .filter(|(_, &n)| n != 0)
            .map(|(t, _)| caixa_do_triangulo(t)),
    );
    agrupar(regioes);
}

/// Junta caixas próximas até caberem em `MAX_REGIOES` (só cresce a área coberta, nunca perde).
fn agrupar(regioes: &mut Vec<Caixa>) {
    let mut celula = 1.0f32;
    while regioes.len() > MAX_REGIOES {
        let mut grupos: BTreeMap<[i32; 3], Caixa> = BTreeMap::new();
        for c in regioes.iter() {
            let chave = [0, 1, 2].map(|e| ((c[e] + c[e + 3]) * 0.5 / celula).floor() as i32);
            grupos
                .entry(chave)
                .and_modify(|g| {
                    for e in 0..3 {
                        g[e] = g[e].min(c[e]);
                        g[e + 3] = g[e + 3].max(c[e + 3]);
                    }
                })
                .or_insert(*c);
        }
        *regioes = grupos.into_values().collect();
        celula *= 2.0;
    }
}

/// Projeção conservadora de uma AABB 3D em `[min_x, min_y, max_x, max_y, d_min]`.
/// Retorna `None` se qualquer canto cruzar ou ficar atrás do plano próximo (`eps_perto`).
pub(crate) fn projetar_aabb_2d(
    bb: &[f32; 6],
    params: &ParamsVista3d,
    margem_mm: f64,
) -> Option<[f64; 5]> {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut d_min = f64::INFINITY;
    for ix in 0..2 {
        let x = if ix == 0 { bb[0] } else { bb[3] } as f64;
        for iy in 0..2 {
            let y = if iy == 0 { bb[1] } else { bb[4] } as f64;
            for iz in 0..2 {
                let z = if iz == 0 { bb[2] } else { bb[5] } as f64;
                let pt = [x, y, z];
                let d = -mul_mat4_point(&params.view, pt)[2];
                if !d.is_finite() || d <= params.eps_perto {
                    return None;
                }
                let p = para_papel(pt, params);
                if !p.0.is_finite() || !p.1.is_finite() {
                    return None;
                }
                if p.0 < min_x {
                    min_x = p.0;
                }
                if p.1 < min_y {
                    min_y = p.1;
                }
                if p.0 > max_x {
                    max_x = p.0;
                }
                if p.1 > max_y {
                    max_y = p.1;
                }
                if d < d_min {
                    d_min = d;
                }
            }
        }
    }
    Some([
        min_x - margem_mm,
        min_y - margem_mm,
        max_x + margem_mm,
        max_y + margem_mm,
        d_min,
    ])
}

#[inline(always)]
pub(crate) fn caixa_afetada(eb: &[f32], caixas: &[[f64; 5]], bias: f64) -> bool {
    let d_max = eb[4] as f64;
    if d_max < 0.0 {
        return false;
    }
    let (ex0, ey0, ex1, ey1) = (eb[0] as f64, eb[1] as f64, eb[2] as f64, eb[3] as f64);
    for c in caixas {
        if ex1 >= c[0] && ex0 <= c[2] && ey1 >= c[1] && ey0 <= c[3] && d_max + bias * 4.0 >= c[4] {
            return true;
        }
    }
    false
}
