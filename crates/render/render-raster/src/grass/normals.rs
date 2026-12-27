//! Normal do solo sob o gramado: suavizada entre as faces do terreno e puxada para a vertical, como a da
//! copa de folhas. Sem isso, cada face inclinada para o sol vira uma mancha clara entre as lâminas.
//! A geometria não muda, nem a normal dos outros materiais da mesma malha.

use std::collections::HashMap;

use super::cache::HOST_MIN_NZ;
use crate::upload::Vertex;

/// Quanto a vertical pesa contra a normal do terreno.
const UP_WEIGHT: f32 = 2.0;

/// Normal com que o solo sob grama é sombreado.
#[must_use]
pub fn canopy_normal(n: [f32; 3]) -> [f32; 3] {
    let v = [n[0], n[1], n[2] + UP_WEIGHT];
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-6);
    [v[0] / len, v[1] / len, v[2] / len]
}

/// Normal da face (não normalizada: o tamanho é o dobro da área).
fn face(p: [[f32; 3]; 3]) -> [f32; 3] {
    let u: [f32; 3] = std::array::from_fn(|k| p[1][k] - p[0][k]);
    let v: [f32; 3] = std::array::from_fn(|k| p[2][k] - p[0][k]);
    [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
}

fn key(p: [f32; 3]) -> [i64; 3] {
    p.map(|c| (f64::from(c) * 1000.0).round() as i64)
}

/// Troca, nas faixas de índices `ranges` (as de material de grama), os vértices das faces voltadas para cima
/// por cópias com a normal de [`canopy_normal`] sobre a média das faces que se encontram no ponto.
pub fn smooth_ground(vertices: &mut Vec<Vertex>, indices: &mut [u32], ranges: &[(u32, u32)]) {
    let mut soma: HashMap<[i64; 3], [f32; 3]> = HashMap::new();
    let mut cantos = Vec::new();
    for &(start, count) in ranges {
        for t in (start as usize..(start + count) as usize).step_by(3) {
            let Some(tri) = indices.get(t..t + 3) else { break };
            let n = face(std::array::from_fn(|c| vertices[tri[c] as usize].position));
            let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            if len < 1e-8 || n[2] / len < HOST_MIN_NZ {
                continue;
            }
            for c in 0..3 {
                let s = soma.entry(key(vertices[tri[c] as usize].position)).or_default();
                *s = std::array::from_fn(|k| s[k] + n[k]);
                cantos.push(t + c);
            }
        }
    }
    let mut copia: HashMap<u32, u32> = HashMap::new();
    for i in cantos {
        let antigo = indices[i];
        indices[i] = *copia.entry(antigo).or_insert_with(|| {
            let mut v = vertices[antigo as usize];
            let n = soma[&key(v.position)];
            let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt().max(1e-8);
            v.normal = canopy_normal([n[0] / len, n[1] / len, n[2] / len]);
            vertices.push(v);
            (vertices.len() - 1) as u32
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(position: [f32; 3], normal: [f32; 3]) -> Vertex {
        Vertex {
            position,
            normal,
            uv: [0.0, 0.0],
        }
    }

    #[test]
    fn faces_vizinhas_de_grama_ficam_sem_degrau_e_os_outros_materiais_nao_mudam() {
        // Duas faces de grama com inclinações opostas e uma terceira, de outro material, na mesma malha.
        let p = [
            [0.0, 0.0, 0.0],
            [1.0, 0.0, 0.3],
            [1.0, 1.0, 0.3],
            [0.0, 1.0, 0.0],
            [2.0, 0.0, 0.0],
            [2.0, 1.0, 0.0],
        ];
        let mut vertices: Vec<Vertex> = p.iter().map(|&p| v(p, [0.0, 0.0, 1.0])).collect();
        let originais = vertices.clone();
        let mut indices = vec![0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2];
        let antes = indices.clone();
        smooth_ground(&mut vertices, &mut indices, &[(0, 12)]);
        let n = |i: usize| vertices[indices[i] as usize].normal;
        // O mesmo ponto tem a mesma normal nas duas encostas (antes: ±0,29 em x).
        assert_eq!(n(1), n(6));
        assert!(n(1)[0].abs() < 0.05, "{:?}", n(1));
        // A encosta perde dois terços da inclinação.
        assert!(n(0)[0] < -0.05 && n(0)[0] > -0.15, "{:?}", n(0));
        for (i, &a) in antes.iter().enumerate() {
            assert_eq!(vertices[indices[i] as usize].position, originais[a as usize].position);
        }

        // Fora da faixa de grama, nada muda.
        let mut vertices = originais.clone();
        let mut indices = antes.clone();
        smooth_ground(&mut vertices, &mut indices, &[(0, 6)]);
        assert_eq!(indices[6..], antes[6..]);
        assert_eq!(&vertices[..originais.len()], &originais[..]);
    }
}
