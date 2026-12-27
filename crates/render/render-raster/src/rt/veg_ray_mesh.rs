//! Malha da vegetação na estrutura de raios: a madeira (tronco e galhos) é a mesma do desenho próximo (LOD0) e a
//! folhagem é a simplificada (LOD1). Com o tronco simplificado, as faces dele atravessam a casca visível nas
//! curvas e junções, os raios de sombra e de luz indireta nascem por dentro e a captura mostra manchas pretas.

use render_core::scene::{MeshGroup, SceneMesh};

/// Junta as faixas de `lod0` que são madeira com as de `lod1` que não são. `None` quando `lod0` não tem madeira.
pub(super) fn ray_mesh(lod0: &SceneMesh, lod1: &SceneMesh, wood: impl Fn(Option<&str>) -> bool) -> Option<SceneMesh> {
    let madeira = |g: &&MeshGroup| wood(g.material_id.as_deref());
    if !lod0.groups.iter().any(|g| madeira(&g)) {
        return None;
    }
    let mut out = SceneMesh {
        hash: format!("{}+{}", lod0.hash, lod1.hash),
        topology: lod0.topology,
        ..SceneMesh::default()
    };
    append(&mut out, lod0, lod0.groups.iter().filter(madeira));
    append(&mut out, lod1, lod1.groups.iter().filter(|g| !madeira(g)));
    out.vertex_count = (out.positions.len() / 3) as u32;
    out.index_count = out.indices.len() as u32;
    Some(out)
}

/// Copia as faixas `grupos` de `mesh`, só com os vértices que elas usam.
fn append<'a>(out: &mut SceneMesh, mesh: &SceneMesh, grupos: impl Iterator<Item = &'a MeshGroup>) {
    let vertices = mesh.positions.len() / 3;
    let mut novo = vec![u32::MAX; vertices];
    for g in grupos {
        let start = out.indices.len() as u32;
        let ate = (g.start as usize + g.count as usize).min(mesh.indices.len());
        for tri in mesh.indices.get(g.start as usize..ate).unwrap_or_default().chunks_exact(3) {
            if tri.iter().any(|&i| i as usize >= vertices) {
                continue;
            }
            for &i in tri {
                let i = i as usize;
                if novo[i] == u32::MAX {
                    novo[i] = (out.positions.len() / 3) as u32;
                    out.positions.extend_from_slice(&mesh.positions[i * 3..i * 3 + 3]);
                    out.normals
                        .extend((0..3).map(|k| mesh.normals.get(i * 3 + k).copied().unwrap_or(f32::from(u8::from(k == 2)))));
                    out.uvs.extend((0..2).map(|k| mesh.uvs.get(i * 2 + k).copied().unwrap_or(0.0)));
                    out.wind_weights
                        .extend((0..4).map(|k| mesh.wind_weights.get(i * 4 + k).copied().unwrap_or(0.0)));
                }
                out.indices.push(novo[i]);
            }
        }
        out.groups.push(MeshGroup {
            start,
            count: out.indices.len() as u32 - start,
            material_id: g.material_id.clone(),
        });
    }
}
