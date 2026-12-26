//! Vegetação por blob (`CONTRATO-CENA §3.3`): o ativo leva os pesos de vento e as plantas não clonam a malha.

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneEntity, SceneMesh};
use render_service::scene_channel::SceneChannel;

#[test]
fn ativo_chega_com_vento_e_as_plantas_so_referenciam() {
    let pesos: Vec<f32> = (0..12).map(|i| i as f32 / 12.0).collect();
    let arrays = MeshArrays {
        positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        normals: Vec::new(),
        uvs: Vec::new(),
        indices: vec![0, 1, 2],
        wind_weights: pesos.clone(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: 3,
        material_id: None,
    }];
    // positions 0..36, pesos 48..96 (alinhado a 16), índices 96..108.
    let fixture = common::blob_fixture_from_arrays(1, arrays.clone(), groups.clone(), 108, common::SEQ);
    let mut value = common::snapshot_value(&fixture.message);
    let ativo = &mut value["entities"][0];
    ativo["id"] = serde_json::json!("asset_lod0_x");
    ativo["kind"] = serde_json::json!("vegetation_asset");
    ativo["visible"] = serde_json::json!(false);
    assert_eq!(ativo["mesh"]["binary"]["layout"]["windWeights"]["type"], "f32x4");
    let mut snapshot: render_core::scene::SceneSnapshot = serde_json::from_value(value).expect("snapshot");
    for id in ["veg:a", "veg:b", "veg:c"] {
        let mut planta = SceneEntity::new(id, "vegetation");
        planta.mesh = Some(SceneMesh::shared(fixture.mesh_hash.clone()));
        snapshot.entities.push(planta);
    }
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let message = common::snapshot_message(
        &snapshot,
        fixture.seq,
        Some(vec![common::manifest(fixture.blob_id, fixture.blob_bytes.len() as u64, 1, &fixture.blob_hash)]),
    );
    channel.on_json(message, &mut state, 0).expect("manifesto");
    for frame in &fixture.frames {
        channel.on_binary(frame, &mut state).expect("chunk");
    }

    assert_eq!(state.mesh(&fixture.mesh_hash).expect("cache").wind_weights, pesos);
    let cena = state.render_snapshot().expect("cena");
    let com_arrays: Vec<&SceneEntity> = cena
        .entities
        .iter()
        .filter(|e| e.mesh.as_ref().is_some_and(|m| !m.positions.is_empty()))
        .collect();
    assert_eq!(com_arrays.len(), 1, "só o ativo carrega a geometria");
    assert_eq!(com_arrays[0].id, "asset_lod0_x");
    assert!(!com_arrays[0].visible);
    assert_eq!(com_arrays[0].mesh.as_ref().map(|m| m.wind_weights.clone()), Some(pesos));
    assert_eq!(cena.entities.len(), 4);
}
