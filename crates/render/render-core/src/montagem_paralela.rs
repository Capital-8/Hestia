//! Montagem paralela determinística da cena (Bloco 3).
//!
//! Processa lotes de entidades em paralelo usando [`crate::paralelo::mapear`] e ordena a saída
//! de forma canônica por `id` de entidade, garantindo resultado bit a bit idêntico qualquer que
//! seja o número de núcleos disponíveis (`1`, `2`, `4`, ...).

use crate::hash::mesh_hash;
use crate::paralelo;
use crate::scene::{MeshParts, SceneEntity};

/// Resumo preparado de uma entidade pronto para empacotamento canônico.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EntidadePreparada {
    pub id: String,
    pub mesh_hash: Option<String>,
    pub vertex_count: u32,
    pub index_count: u32,
}

fn preparar_uma(ent: &SceneEntity) -> EntidadePreparada {
    let Some(mesh) = ent.mesh.as_ref() else {
        return EntidadePreparada {
            id: ent.id.clone(),
            mesh_hash: None,
            vertex_count: 0,
            index_count: 0,
        };
    };
    let hash = if !mesh.hash.is_empty() {
        mesh.hash.clone()
    } else if !mesh.positions.is_empty() && !mesh.indices.is_empty() {
        mesh_hash(&MeshParts {
            vertex_count: (mesh.positions.len() / 3) as u32,
            index_count: mesh.indices.len() as u32,
            positions: &mesh.positions,
            normals: &mesh.normals,
            uvs: &mesh.uvs,
            indices: &mesh.indices,
            groups: &mesh.groups,
        })
    } else {
        String::new()
    };
    EntidadePreparada {
        id: ent.id.clone(),
        mesh_hash: (!hash.is_empty()).then_some(hash),
        vertex_count: mesh.vertex_count,
        index_count: mesh.index_count,
    }
}

/// Prepara entidades em paralelo e devolve em ordem canônica por `id` UTF-8.
#[must_use]
pub fn preparar_entidades_paralelo(entidades: &[SceneEntity]) -> Vec<EntidadePreparada> {
    let mut out = paralelo::mapear(entidades, preparar_uma);
    out.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    out
}

/// Variante com número explícito de fatias para provar determinismo independente de núcleos.
#[must_use]
pub fn preparar_entidades_particionado(entidades: &[SceneEntity], particoes: usize) -> Vec<EntidadePreparada> {
    let k = particoes.clamp(1, entidades.len().max(1));
    let mut fatias: Vec<Vec<SceneEntity>> = (0..k).map(|_| Vec::new()).collect();
    for (i, ent) in entidades.iter().enumerate() {
        fatias[i % k].push(ent.clone());
    }
    let parciais = paralelo::mapear(&fatias, |slice| slice.iter().map(preparar_uma).collect::<Vec<_>>());
    let mut out: Vec<EntidadePreparada> = parciais.into_iter().flatten().collect();
    out.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene::SceneMesh;

    fn entidade_teste(id: &str, v: f32) -> SceneEntity {
        let mut e = SceneEntity::new(id, "wall");
        let mut m = SceneMesh::shared("");
        m.shared = false;
        m.vertex_count = 3;
        m.index_count = 3;
        m.positions = vec![0.0, 0.0, 0.0, v, 0.0, 0.0, 0.0, v, 0.0];
        m.indices = vec![0, 1, 2];
        e.mesh = Some(m);
        e
    }

    #[test]
    fn montagem_paralela_e_identica_para_1_2_4_particoes_e_qualquer_ordem_de_entrada() {
        let base: Vec<SceneEntity> = (0..32).map(|i| entidade_teste(&format!("e_{i:03}"), 1.0 + i as f32 * 0.25)).collect();
        let mut embaralhada = base.clone();
        embaralhada.reverse();

        let p1 = preparar_entidades_particionado(&base, 1);
        let p2 = preparar_entidades_particionado(&base, 2);
        let p4 = preparar_entidades_particionado(&base, 4);
        let prev = preparar_entidades_paralelo(&embaralhada);

        assert_eq!(p1, p2);
        assert_eq!(p1, p4);
        assert_eq!(p1, prev);
        assert!(p1.iter().all(|e| e.mesh_hash.as_deref().is_some_and(|h| h.starts_with("blake3:"))));
    }
}
