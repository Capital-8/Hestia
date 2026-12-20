//! Regra de fluidez aplicada à cena do render: editar UM elemento (luminária, parede, material)
//! reenvia só aquele pedaço, mesmo em projeto grande; a luz alterada na planta chega ao snapshot
//! de render e muda o hash de conteúdo. Sem GPU.

use std::collections::BTreeMap;

use render_core::scene::{DeltaOp, SceneAxes, SceneEntity, SceneHash, SceneMaterial, SceneSnapshot, SceneUnits, Terrain, Visibility};
use render_core::{Camera, Mat4};
use render_service::state::{BlobSet, SceneState};

fn entidade(id: &str, x: f32) -> SceneEntity {
    let mut entity = SceneEntity::new(id, "wall");
    entity.transform = Mat4::IDENTITY;
    entity.transform.0[12] = x;
    entity
}

fn material(id: &str, cor: &str) -> SceneMaterial {
    serde_json::from_value(serde_json::json!({
        "id": id,
        "color": cor,
        "gloss": 0.5
    }))
    .expect("material")
}

fn luz(id: &str, z: f32) -> serde_json::Value {
    serde_json::json!({
        "id": id,
        "kind": "point",
        "position": { "x": 1.0, "y": 2.0, "z": z },
        "color": "#fff5e4",
        "intensity": 64.0,
        "unit": "cd"
    })
}

fn cena_grande(revision: u64) -> SceneSnapshot {
    let mut entities = Vec::with_capacity(300);
    for i in 0..300 {
        entities.push(entidade(&format!("parede_{i:03}"), i as f32));
    }
    let mut materials = Vec::with_capacity(50);
    for i in 0..50 {
        materials.push(material(&format!("mat_{i:02}"), "#ffffff"));
    }
    let mut lights = Vec::with_capacity(300);
    for i in 0..300 {
        lights.push(serde_json::from_value(luz(&format!("luz:l{i:03}"), 2.5)).expect("luz"));
    }
    SceneSnapshot {
        contract: "render-scene/1.3".to_owned(),
        project_id: "projeto_grande".to_owned(),
        project_name: "Projeto grande".to_owned(),
        revision,
        units: SceneUnits::default(),
        axes: SceneAxes::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities,
        materials,
        textures: Vec::new(),
        lights,
        camera: Camera::default(),
        terrain: Terrain::default(),
        visibility: Visibility::default(),
        overrides: BTreeMap::new(),
    }
}

#[test]
fn mover_uma_parede_em_cena_de_300_entidades_suja_so_uma_entidade() {
    let mut state = SceneState::default();
    state.apply_snapshot(cena_grande(1), &BlobSet::new()).expect("snapshot");
    let antes = state.render_snapshot().expect("visão antes");
    let mut entidade_movida = antes.entities.iter().find(|e| e.id == "parede_123").expect("parede").clone();
    entidade_movida.transform.0[12] = 99.0;
    let delta = render_core::scene::SceneDelta {
        base_revision: 1,
        revision: 2,
        ops: vec![DeltaOp::EntityUpdate { entity: entidade_movida }],
    };
    state.apply_delta(delta, &BlobSet::new()).expect("delta");
    assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["parede_123"]);
    let depois = state.render_snapshot().expect("visão depois");
    let mudaram = antes
        .entities
        .iter()
        .zip(&depois.entities)
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(mudaram, 1, "só a entidade editada mudou, as outras 299 vieram intactas");
    assert_eq!(depois.entities.len(), 300);
    assert_eq!(depois.lights.len(), 300);
}

#[test]
fn mudar_uma_luminaria_na_planta_muda_a_luz_no_render_e_suja_so_ela() {
    let mut state = SceneState::default();
    state.apply_snapshot(cena_grande(1), &BlobSet::new()).expect("snapshot");
    let antes = state.render_snapshot().expect("visão antes");
    let antes_hash = antes.scene_hash.clone();
    state
        .apply_scene_delta_v2(2, vec![luz("luz:l123", 1.2)], Vec::new(), &BlobSet::new())
        .expect("upsert de luz");
    assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["luz:l123"]);
    let depois = state.render_snapshot().expect("visão depois");
    let movidas = antes
        .lights
        .iter()
        .zip(&depois.lights)
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(movidas, 1, "apenas a luminária editada foi reenviada; as outras 299 ficaram iguais");
    let luz = depois.lights.iter().find(|l| l.id == "luz:l123").expect("luz reenviada");
    assert_eq!(luz.position.z, 1.2);
    assert_ne!(depois.scene_hash, antes_hash, "mover a luz muda o hash de conteúdo do render");
    assert_eq!(state.dirty_elements().len(), 1);
}

#[test]
fn trocar_um_material_em_cena_grande_nao_mexe_nas_outras_49() {
    let mut state = SceneState::default();
    state.apply_snapshot(cena_grande(1), &BlobSet::new()).expect("snapshot");
    let antes = state.render_snapshot().expect("visão antes");
    let upsert = serde_json::to_value(material("mat_07", "#123456")).expect("material serializa");
    state
        .apply_scene_delta_v2(2, vec![upsert], Vec::new(), &BlobSet::new())
        .expect("delta de material");
    assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["mat_07"]);
    let depois = state.render_snapshot().expect("visão depois");
    let mudaram = antes
        .materials
        .iter()
        .zip(&depois.materials)
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(mudaram, 1);
    assert_eq!(depois.materials.iter().find(|m| m.id == "mat_07").expect("material").color, "#123456");
}
