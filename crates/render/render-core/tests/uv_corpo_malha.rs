//! UV dos corpos de malha editável no render offline: a malha leva `uvs` em metros (projeção de caixa presa ao corpo)
//! e o material `uvSource = mesh` as usa; sem `uvs` o aviso de fallback continua valendo (cobertura em `validate.rs`).

use render_core::limits::Limits;
use render_core::scene::{ColorSpace, MaterialTexture, MeshGroup, SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot, SceneTexture, TextureSlot, UvSource};
use render_core::validate::{validate_snapshot, TexturePolicy, WarningCode};

const SNAPSHOT_JSON: &str = include_str!("../../../../tests/render/fixtures/scene-snapshot.small.json");

fn base() -> SceneSnapshot {
    let envelope: serde_json::Value = serde_json::from_str(SNAPSHOT_JSON).expect("envelope JSON");
    serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot decodifica")
}

fn cena_com_uvs(uvs: Vec<f32>) -> SceneSnapshot {
    let mut snapshot = base();
    snapshot.entities.clear();
    snapshot.textures = vec![SceneTexture {
        id: "t_face".to_owned(),
        mime: "image/png".to_owned(),
        hash: format!("blake3:{}", "11".repeat(32)),
        uri: "textures/t_face.png".to_owned(),
        color_space: ColorSpace::Srgb,
        normal_convention: Default::default(),
        width: Some(512),
        height: Some(512),
    }];
    let mut material = SceneMaterial::renderer_default();
    material.id = "m_face".to_owned();
    material.uv_source = UvSource::Mesh;
    material.textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: "t_face".to_owned(),
    }];
    snapshot.materials = vec![material];
    let mesh = SceneMesh {
        hash: format!("blake3:{}", "cd".repeat(32)),
        vertex_count: 3,
        index_count: 3,
        positions: vec![0.0, 0.0, 0.0, 0.4, 0.0, 0.0, 0.0, 0.4, 0.0],
        indices: vec![0, 1, 2],
        uvs,
        groups: vec![MeshGroup {
            start: 0,
            count: 3,
            material_id: Some("m_face".to_owned()),
        }],
        ..SceneMesh::default()
    };
    let mut entity = SceneEntity::new("corpo", "furniture");
    entity.mesh = Some(mesh);
    snapshot.entities.push(entity);
    snapshot
}

#[test]
fn uvs_de_caixa_em_metros_validam_sem_aviso_de_fallback() {
    // Em metros, as coordenadas passam de 1 (repetição da textura); a malha tem um par por vértice.
    let snapshot = cena_com_uvs(vec![0.0, 0.0, 2.4, 0.0, 0.0, 3.6]);
    let relatorio = validate_snapshot(&snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(relatorio.is_valid(), "{:?}", relatorio.issues);
    assert!(
        !relatorio.warnings.iter().any(|w| w.code == WarningCode::TextureFallback),
        "{:?}",
        relatorio.warnings
    );
}

#[test]
fn uvs_com_tamanho_errado_sao_recusados() {
    let snapshot = cena_com_uvs(vec![0.0, 0.0, 1.0]);
    let relatorio = validate_snapshot(&snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(!relatorio.is_valid());
    assert!(
        relatorio.issues.iter().any(|i| i.field.starts_with("entities.mesh.uvs")),
        "{:?}",
        relatorio.issues
    );
}
