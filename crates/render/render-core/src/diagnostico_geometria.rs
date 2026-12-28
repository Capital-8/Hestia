//! Diagnóstico **somente leitura** da geometria de uma [`SceneSnapshot`].
//!
//! Detecta, sem alterar nenhum vértice, índice ou normal:
//! - triângulos degenerados (índices repetidos ou área `< 1e-10 m²`);
//! - normais invertidas (normal de vértice oposta ao enrolamento) e arestas com enrolamento
//!   inconsistente (mesma semi-aresta dirigida usada duas vezes);
//! - faces coplanares/sobrepostas (triângulos distintos com o mesmo centroide, área e plano
//!   quantizados em `0,1 mm`);
//! - frestas/arestas abertas (aresta não dirigida presente só em 1 triângulo) e arestas
//!   não-variedade (presente em mais de 2 triângulos).

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::math::Vec3;
use crate::scene::{SceneEntity, SceneSnapshot};

/// Área mínima (m²) abaixo da qual um triângulo é considerado degenerado.
pub const AREA_DEGENERADA_M2: f32 = 1e-10;
/// Quantização espacial (0,1 mm) para detectar arestas compartilhadas e faces coincidentes.
const QUANT_M: f32 = 1e-4;
/// Limiar do produto escalar entre normal fornecida e normal geométrica do enrolamento.
const NORMAL_INVERTIDA_DOT: f32 = -0.1;

/// Resumo de defeitos geométricos de uma única entidade.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticoEntidade {
    pub id: String,
    pub kind: String,
    pub triangulos: usize,
    pub degenerados: usize,
    pub normais_invertidas: usize,
    pub arestas_enrolamento_inconsistente: usize,
    pub faces_sobrepostas: usize,
    pub arestas_abertas: usize,
    pub arestas_nao_variedade: usize,
}

impl DiagnosticoEntidade {
    /// Total de ocorrências detectadas nesta entidade.
    #[must_use]
    pub const fn total_problemas(&self) -> usize {
        self.degenerados
            + self.normais_invertidas
            + self.arestas_enrolamento_inconsistente
            + self.faces_sobrepostas
            + self.arestas_abertas
            + self.arestas_nao_variedade
    }
}

/// Resumo consolidado do diagnóstico geométrico de uma cena.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticoGeometria {
    pub entidades_avaliadas: usize,
    pub entidades_com_malha: usize,
    pub entidades_com_problemas: usize,
    pub total_triangulos: usize,
    pub degenerados: usize,
    pub normais_invertidas: usize,
    pub arestas_enrolamento_inconsistente: usize,
    pub faces_sobrepostas: usize,
    pub arestas_abertas: usize,
    pub arestas_nao_variedade: usize,
    pub entidades: Vec<DiagnosticoEntidade>,
}

type QPos = [i64; 3];

#[inline]
fn quantizar_pos(p: Vec3) -> QPos {
    [
        (p.x / QUANT_M).round() as i64,
        (p.y / QUANT_M).round() as i64,
        (p.z / QUANT_M).round() as i64,
    ]
}

#[inline]
fn quantizar_normal_abs(n: Vec3) -> [i64; 3] {
    // Orientação sem sinal para agrupar faces coplanares mesmo com enrolamento oposto.
    let flip = n.x < -1e-4 || (n.x.abs() <= 1e-4 && (n.y < -1e-4 || (n.y.abs() <= 1e-4 && n.z < 0.0)));
    let s = if flip { -1.0 } else { 1.0 };
    [
        (n.x * s * 100.0).round() as i64,
        (n.y * s * 100.0).round() as i64,
        (n.z * s * 100.0).round() as i64,
    ]
}

#[inline]
fn aresta_canonica(a: QPos, b: QPos) -> (QPos, QPos, bool) {
    if a <= b {
        (a, b, false)
    } else {
        (b, a, true)
    }
}

/// Diagnostica uma única entidade (somente leitura). Devolve `None` se não tiver malha inline.
#[must_use]
pub fn diagnosticar_entidade(entity: &SceneEntity) -> Option<DiagnosticoEntidade> {
    let mesh = entity.mesh.as_ref()?;
    let vertex_count = mesh.positions.len() / 3;
    if vertex_count == 0 || mesh.indices.is_empty() {
        return None;
    }

    let has_normals = mesh.normals.len() >= vertex_count * 3;
    let model = entity.transform;
    let mirrored = model.determinant() < 0.0;

    let mut report = DiagnosticoEntidade {
        id: entity.id.clone(),
        kind: entity.kind.clone(),
        ..DiagnosticoEntidade::default()
    };

    // `(total, count_dir_asc, count_dir_desc)` por aresta não-dirigida quantizada.
    let mut edges: HashMap<(QPos, QPos), (u32, u32, u32)> = HashMap::new();
    // Chave de face coplanar: centroide quantizado + normal sem sinal quantizada + área quantizada.
    let mut faces_seen: HashMap<(QPos, [i64; 3], i64), u32> = HashMap::new();

    for tri in mesh.indices.chunks_exact(3) {
        let (i0, i1, i2) = if mirrored {
            (tri[0] as usize, tri[2] as usize, tri[1] as usize)
        } else {
            (tri[0] as usize, tri[1] as usize, tri[2] as usize)
        };
        report.triangulos += 1;
        if i0 >= vertex_count || i1 >= vertex_count || i2 >= vertex_count || i0 == i1 || i1 == i2 || i0 == i2 {
            report.degenerados += 1;
            continue;
        }
        let load = |idx: usize| -> Vec3 {
            model.transform_point(Vec3::new(
                mesh.positions[idx * 3],
                mesh.positions[idx * 3 + 1],
                mesh.positions[idx * 3 + 2],
            ))
        };
        let p0 = load(i0);
        let p1 = load(i1);
        let p2 = load(i2);
        let e1 = Vec3::new(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
        let e2 = Vec3::new(p2.x - p0.x, p2.y - p0.y, p2.z - p0.z);
        let cross = e1.cross(e2);
        let area2 = cross.length();
        let area = 0.5 * area2;
        if !area.is_finite() || area < AREA_DEGENERADA_M2 {
            report.degenerados += 1;
            continue;
        }
        let face_n = Vec3::new(cross.x / area2, cross.y / area2, cross.z / area2);

        if has_normals {
            for &idx in &[i0, i1, i2] {
                let ln = Vec3::new(mesh.normals[idx * 3], mesh.normals[idx * 3 + 1], mesh.normals[idx * 3 + 2]);
                if let Some(wn) = model.transform_vector(ln).try_normalized() {
                    if wn.dot(face_n) < NORMAL_INVERTIDA_DOT {
                        report.normais_invertidas += 1;
                        break;
                    }
                }
            }
        }

        let qp = [quantizar_pos(p0), quantizar_pos(p1), quantizar_pos(p2)];
        for (a, b) in [(qp[0], qp[1]), (qp[1], qp[2]), (qp[2], qp[0])] {
            if a == b {
                continue;
            }
            let (k0, k1, flipped) = aresta_canonica(a, b);
            let entry = edges.entry((k0, k1)).or_insert((0, 0, 0));
            entry.0 += 1;
            if flipped {
                entry.2 += 1;
            } else {
                entry.1 += 1;
            }
        }

        let centroid = Vec3::new((p0.x + p1.x + p2.x) / 3.0, (p0.y + p1.y + p2.y) / 3.0, (p0.z + p1.z + p2.z) / 3.0);
        let face_key = (
            quantizar_pos(centroid),
            quantizar_normal_abs(face_n),
            (area / 1e-4).round() as i64,
        );
        let count = faces_seen.entry(face_key).or_insert(0);
        if *count >= 1 {
            report.faces_sobrepostas += 1;
        }
        *count += 1;
    }

    for (total, asc, desc) in edges.into_values() {
        if total == 1 {
            report.arestas_abertas += 1;
        } else if total > 2 {
            report.arestas_nao_variedade += 1;
        }
        if asc > 1 || desc > 1 {
            report.arestas_enrolamento_inconsistente += 1;
        }
    }

    Some(report)
}

/// Diagnostica todas as entidades com malha inline de uma cena (somente leitura).
#[must_use]
pub fn diagnosticar_cena(snapshot: &SceneSnapshot) -> DiagnosticoGeometria {
    let mut out = DiagnosticoGeometria {
        entidades_avaliadas: snapshot.entities.len(),
        ..DiagnosticoGeometria::default()
    };
    for entity in &snapshot.entities {
        let Some(rep) = diagnosticar_entidade(entity) else {
            continue;
        };
        out.entidades_com_malha += 1;
        out.total_triangulos += rep.triangulos;
        out.degenerados += rep.degenerados;
        out.normais_invertidas += rep.normais_invertidas;
        out.arestas_enrolamento_inconsistente += rep.arestas_enrolamento_inconsistente;
        out.faces_sobrepostas += rep.faces_sobrepostas;
        out.arestas_abertas += rep.arestas_abertas;
        out.arestas_nao_variedade += rep.arestas_nao_variedade;
        if rep.total_problemas() > 0 {
            out.entidades_com_problemas += 1;
            out.entidades.push(rep);
        }
    }
    out.entidades.sort_by(|a, b| {
        b.total_problemas()
            .cmp(&a.total_problemas())
            .then_with(|| a.id.cmp(&b.id))
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene::{MeshGroup, SceneMesh};

    fn entity_with_mesh(id: &str, positions: Vec<f32>, normals: Vec<f32>, indices: Vec<u32>) -> SceneEntity {
        let mut e = SceneEntity::new(id, "wall");
        e.mesh = Some(SceneMesh {
            hash: format!("h-{id}"),
            vertex_count: (positions.len() / 3) as u32,
            index_count: indices.len() as u32,
            positions,
            normals,
            indices,
            groups: vec![MeshGroup {
                start: 0,
                count: 0,
                material_id: None,
            }],
            ..SceneMesh::default()
        });
        e
    }

    fn unit_cube_mesh() -> (Vec<f32>, Vec<u32>) {
        let pos = vec![
            0.0, 0.0, 0.0, // 0
            1.0, 0.0, 0.0, // 1
            1.0, 1.0, 0.0, // 2
            0.0, 1.0, 0.0, // 3
            0.0, 0.0, 1.0, // 4
            1.0, 0.0, 1.0, // 5
            1.0, 1.0, 1.0, // 6
            0.0, 1.0, 1.0, // 7
        ];
        // Enrolamento consistente para fora em todas as 12 faces.
        let idx = vec![
            0, 2, 1, 0, 3, 2, // -Z
            4, 5, 6, 4, 6, 7, // +Z
            0, 1, 5, 0, 5, 4, // -Y
            2, 3, 7, 2, 7, 6, // +Y
            0, 4, 7, 0, 7, 3, // -X
            1, 2, 6, 1, 6, 5, // +X
        ];
        (pos, idx)
    }

    #[test]
    fn cubo_fechado_limpo_nao_tem_defeitos() {
        let (pos, idx) = unit_cube_mesh();
        let e = entity_with_mesh("cubo_ok", pos, Vec::new(), idx);
        let rep = diagnosticar_entidade(&e).expect("diagnostico");
        assert_eq!(rep.triangulos, 12);
        assert_eq!(rep.total_problemas(), 0, "{rep:?}");
    }

    #[test]
    fn detecta_degenerado_normal_invertida_sobreposta_e_aresta_aberta() {
        // Triângulo 0 normal +Z, triângulo 1 degenerado (colinear), triângulo 2 sobreposto ao 0,
        // e normais explícitas apontando para -Z (invertidas).
        let pos = vec![
            0.0, 0.0, 0.0,
            1.0, 0.0, 0.0,
            0.0, 1.0, 0.0,
            2.0, 0.0, 0.0, // colinear com 0 e 1
        ];
        let normals = vec![
            0.0, 0.0, -1.0,
            0.0, 0.0, -1.0,
            0.0, 0.0, -1.0,
            0.0, 0.0, -1.0,
        ];
        let idx = vec![
            0, 1, 2, // ok mas normal invertida
            0, 1, 3, // degenerado (área zero)
            0, 1, 2, // sobreposto ao primeiro + enrolamento inconsistente
        ];
        let e = entity_with_mesh("malha_ruim", pos, normals, idx);
        let rep = diagnosticar_entidade(&e).expect("diagnostico");
        assert_eq!(rep.degenerados, 1);
        assert_eq!(rep.normais_invertidas, 2);
        assert_eq!(rep.faces_sobrepostas, 1);
        assert!(rep.arestas_enrolamento_inconsistente >= 1);
    }

    #[test]
    fn cubo_sem_tampa_reporta_quatro_arestas_abertas() {
        let (pos, mut idx) = unit_cube_mesh();
        // Remove as duas faces de +Z (índices 6..12).
        idx.drain(6..12);
        let e = entity_with_mesh("cubo_aberto", pos, Vec::new(), idx);
        let rep = diagnosticar_entidade(&e).expect("diagnostico");
        assert_eq!(rep.triangulos, 10);
        assert_eq!(rep.arestas_abertas, 4);
        assert_eq!(rep.arestas_nao_variedade, 0);
        assert_eq!(rep.arestas_enrolamento_inconsistente, 0);
    }
}
