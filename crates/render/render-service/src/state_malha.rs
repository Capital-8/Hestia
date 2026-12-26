//! Malha no estado da sessão: materialização, referência `shared` e a conta dos bytes (`CONTRATO-CENA §3.3`, `§7.1`).

use render_core::scene::{MeshArrays, SceneMesh, SceneSnapshot};
use std::collections::BTreeMap;

/// Copia os arrays do cache para a malha da entidade.
pub(crate) fn materializar(mesh: &mut SceneMesh, arrays: &MeshArrays) {
    mesh.positions = arrays.positions.clone();
    mesh.normals = arrays.normals.clone();
    mesh.uvs = arrays.uvs.clone();
    mesh.indices = arrays.indices.clone();
    mesh.wind_weights = arrays.wind_weights.clone();
    mesh.binary = None;
}

/// Marca a malha como `shared`: o cache já contém o hash, então a entidade não carrega cópia.
pub(crate) fn compartilhar(mesh: &mut SceneMesh) {
    mesh.positions = Vec::new();
    mesh.normals = Vec::new();
    mesh.uvs = Vec::new();
    mesh.indices = Vec::new();
    mesh.wind_weights = Vec::new();
    mesh.binary = None;
    mesh.shared = true;
}

/// Soma dos arrays **expandidos** por hash único (`A1`): o mesmo blob repetido em N entidades
/// conta uma vez porque `resolve_mesh` deduplica por `mesh.hash`. Blobs distintos somam.
pub(crate) fn expanded_snapshot_bytes(snapshot: &SceneSnapshot) -> u64 {
    let mut per_hash: BTreeMap<&str, u64> = BTreeMap::new();
    for entity in &snapshot.entities {
        let Some(mesh) = &entity.mesh else { continue };
        if mesh.shared {
            continue;
        }
        let bytes = expanded_mesh_bytes(mesh);
        per_hash
            .entry(mesh.hash.as_str())
            .and_modify(|current| *current = (*current).max(bytes))
            .or_insert(bytes);
    }
    per_hash.values().copied().sum()
}

/// Estimativa conservadora (maior entre declarado e arrays inline) dos bytes materializados.
fn expanded_mesh_bytes(mesh: &SceneMesh) -> u64 {
    let vertex = u64::from(mesh.vertex_count);
    let index = u64::from(mesh.index_count);
    let attributes = match &mesh.binary {
        Some(binary) => {
            3 + if binary.layout.normals.is_some() { 3 } else { 0 }
                + if binary.layout.uvs.is_some() { 2 } else { 0 }
                + if binary.layout.wind_weights.is_some() { 4 } else { 0 }
        }
        None => 3 + if mesh.normals.is_empty() { 0 } else { 3 } + if mesh.uvs.is_empty() { 0 } else { 2 } + if mesh.wind_weights.is_empty() { 0 } else { 4 },
    };
    let declared = vertex.saturating_mul(attributes).saturating_mul(4).saturating_add(index.saturating_mul(4));
    let inline = ((mesh.positions.len() + mesh.normals.len() + mesh.uvs.len() + mesh.indices.len() + mesh.wind_weights.len()) as u64).saturating_mul(4);
    declared.max(inline)
}

/// Bytes aproximados de uma malha (arrays do fluxo canônico).
#[must_use]
pub fn mesh_bytes(arrays: &MeshArrays) -> usize {
    (arrays.positions.len() + arrays.normals.len() + arrays.uvs.len() + arrays.indices.len() + arrays.wind_weights.len()) * std::mem::size_of::<f32>()
}
