//! Validação de cena sem clamp — `T-V1-001`; limites de `CONTRATO-CENA §7`.
//!
//! A fixture canônica é `tests/render/fixtures/scene-snapshot.small.json` (mensagem `scene.snapshot`
//! com o snapshot de `render-scene/1.2` dentro). O hash zero da fixture é proposital: a conferência
//! de BLAKE3 de malha acontece no canal de blob (T-V1-003/T-V1-005), não na validação estrutural.

use render_core::limits::{Backend, Limits};
use render_core::math::Mat4;
use render_core::scene::{AlphaMode, ColorSpace, DeltaOp, MaterialTexture, SceneDelta, SceneMaterial, SceneMirror, SceneSnapshot, SceneTexture, TextureSlot};
use render_core::validate::{
    has_valid_blake3, is_safe_texture_uri, validate_delta, validate_delta_bytes, validate_snapshot, validate_snapshot_bytes, IssueCode, TexturePolicy,
    WarningCode,
};

const SNAPSHOT_JSON: &str = include_str!("../../../../tests/render/fixtures/scene-snapshot.small.json");

fn snapshot() -> SceneSnapshot {
    let envelope: serde_json::Value = serde_json::from_str(SNAPSHOT_JSON).expect("envelope JSON");
    serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot decodifica")
}

fn desktop_report(snapshot: &SceneSnapshot) -> render_core::validate::ValidationReport {
    validate_snapshot(snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge)
}

fn codes(snapshot: &SceneSnapshot) -> Vec<IssueCode> {
    desktop_report(snapshot).issues.into_iter().map(|issue| issue.code).collect()
}

fn has_field(snapshot: &SceneSnapshot, field: &str) -> bool {
    desktop_report(snapshot)
        .issues
        .iter()
        .any(|issue| issue.field == field || issue.field.starts_with(&format!("{field}[")))
}

fn texture(id: &str) -> SceneTexture {
    SceneTexture {
        id: id.to_owned(),
        mime: "image/png".to_owned(),
        hash: "blake3:1111111111111111111111111111111111111111111111111111111111111111".to_owned(),
        uri: format!("textures/{id}.png"),
        color_space: ColorSpace::Srgb,
        width: Some(512),
        height: Some(512),
    }
}

#[test]
fn t_v1_001_fixture_decodifica_com_contrato_unidades_e_eixos() {
    let snapshot = snapshot();
    assert_eq!(snapshot.contract, "render-scene/1.2");
    assert!(snapshot.is_v1_contract());
    assert_eq!(snapshot.contract_major(), Some(1));
    assert_eq!(snapshot.units.length, "m");
    assert_eq!(snapshot.units.angle, "rad");
    assert_eq!(snapshot.axes.up, "z");
    assert_eq!(snapshot.axes.handedness, "right");
    assert_eq!(snapshot.axes.east, "x");
    assert_eq!(snapshot.axes.north, "y");
    assert_eq!(snapshot.revision, 1, "revision é u64 inteiro");

    let ids: std::collections::BTreeSet<&str> = snapshot.entities.iter().map(|e| e.id.as_str()).collect();
    assert_eq!(ids.len(), snapshot.entities.len(), "ids únicos");

    let report = desktop_report(&snapshot);
    assert!(report.is_valid(), "fixture válida: {:?}", report.issues);
    assert_eq!(snapshot.entities[0].mesh.as_ref().expect("malha").vertex_count, 3);
}

#[test]
fn t_v1_001_campo_obrigatorio_ausente_falha_na_decodificacao() {
    let mut value: serde_json::Value = serde_json::from_str(SNAPSHOT_JSON).expect("JSON");
    {
        let snapshot = value["snapshot"].as_object_mut().expect("snapshot objeto");
        snapshot["entities"].as_array_mut().expect("entities")[0]
            .as_object_mut()
            .expect("entidade")
            .remove("transform");
        assert!(snapshot.get("transform").is_none(), "transform da entidade removido");
    }
    let error = serde_json::from_value::<SceneSnapshot>(value["snapshot"].clone()).expect_err("transform é obrigatório");
    assert!(error.to_string().contains("transform"), "erro = {error}");
}

#[test]
fn t_v1_001_nan_e_inf_recusados_sem_clamp() {
    let mut nan_transform = snapshot();
    nan_transform.entities[0].transform.0[0] = f32::NAN;
    assert!(has_field(&nan_transform, "entities.transform"));

    let mut inf_positions = snapshot();
    inf_positions.entities[0].mesh.as_mut().expect("malha").positions[1] = f32::INFINITY;
    assert!(has_field(&inf_positions, "entities.mesh.positions"));

    let mut nan_material = snapshot();
    nan_material.materials[0].gloss = f32::NAN;
    assert!(has_field(&nan_material, "materials.gloss"));

    let mut nan_camera = snapshot();
    nan_camera.camera.position.x = f32::NAN;
    assert!(has_field(&nan_camera, "camera"));

    // Sem clamp: o valor original permanece no objeto depois da validação.
    let mut gloss = snapshot();
    gloss.materials[0].gloss = 1.5;
    let report = desktop_report(&gloss);
    assert!(report.issues.iter().any(|issue| issue.field == "materials.gloss"));
    assert_eq!(gloss.materials[0].gloss, 1.5, "validação não ajusta o valor");

    // Limite exato é aceito (não há “arredondar para dentro”).
    let mut boundary = snapshot();
    boundary.materials[0].gloss = 1.0;
    assert!(desktop_report(&boundary).is_valid());
}

#[test]
fn t_v1_001_indices_tamanhos_e_grupos() {
    let mut bad_index = snapshot();
    bad_index.entities[0].mesh.as_mut().expect("malha").indices[2] = 7;
    assert!(has_field(&bad_index, "entities.mesh.indices"));

    let mut bad_normals = snapshot();
    bad_normals.entities[0].mesh.as_mut().expect("malha").normals.truncate(6);
    assert!(has_field(&bad_normals, "entities.mesh.normals"));

    let mut bad_uvs = snapshot();
    bad_uvs.entities[0].mesh.as_mut().expect("malha").uvs = vec![0.0, 0.0, 1.0];
    assert!(has_field(&bad_uvs, "entities.mesh.uvs"));

    let mut overlap = snapshot();
    let mesh = overlap.entities[0].mesh.as_mut().expect("malha");
    mesh.groups = vec![
        render_core::scene::MeshGroup {
            start: 0,
            count: 2,
            material_id: Some("m_concreto".to_owned()),
        },
        render_core::scene::MeshGroup {
            start: 1,
            count: 2,
            material_id: Some("m_concreto".to_owned()),
        },
    ];
    assert!(desktop_report(&overlap).issues.iter().any(|issue| issue.field == "entities.mesh.groups"));

    let mut outside = snapshot();
    outside.entities[0].mesh.as_mut().expect("malha").groups[0].start = 3;
    assert!(has_field(&outside, "entities.mesh.groups"));

    let mut orphan_material = snapshot();
    orphan_material.entities[0].mesh.as_mut().expect("malha").groups[0].material_id = Some("m_inexistente".to_owned());
    assert!(has_field(&orphan_material, "entities.mesh.groups"));

    let mut wrong_count = snapshot();
    wrong_count.entities[0].mesh.as_mut().expect("malha").index_count = 6;
    assert!(has_field(&wrong_count, "entities.mesh.indices"));
}

#[test]
fn t_v1_001_material_textura_e_transform() {
    let mut texture_missing = snapshot();
    texture_missing.materials[0].textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: "t_ausente".to_owned(),
    }];
    assert!(has_field(&texture_missing, "materials.textures"));

    let mut mask = snapshot();
    mask.materials[0].alpha_mode = AlphaMode::Mask;
    assert!(codes(&mask).contains(&IssueCode::UnsupportedFeature));

    let mut bad_color = snapshot();
    bad_color.materials[0].color = "#GGGGGG".to_owned();
    assert!(has_field(&bad_color, "materials.color"));

    let mut degenerate = snapshot();
    degenerate.entities[0].transform = Mat4::from_cols_array([0.0; 16]);
    assert!(has_field(&degenerate, "entities.transform"));

    let mut data_uri = snapshot();
    data_uri.textures.push(SceneTexture {
        uri: "data:image/png;base64,AAAA".to_owned(),
        ..texture("t_data")
    });
    assert!(has_field(&data_uri, "textures.uri"));

    let mut webp = snapshot();
    webp.textures.push(SceneTexture {
        mime: "image/webp".to_owned(),
        ..texture("t_webp")
    });
    assert!(codes(&webp).contains(&IssueCode::UnsupportedFeature));

    let mut dup_entity = snapshot();
    let clone = dup_entity.entities[0].clone();
    dup_entity.entities.push(clone);
    assert!(desktop_report(&dup_entity).issues.iter().any(|issue| issue.field == "entities.id"));

    let mut dup_material = snapshot();
    let clone = dup_material.materials[0].clone();
    dup_material.materials.push(clone);
    assert!(desktop_report(&dup_material).issues.iter().any(|issue| issue.field == "materials.id"));
}

#[test]
fn t_v1_001_aabb_fora_dos_vertices_e_aviso_com_recomputo() {
    let mut snapshot = snapshot();
    snapshot.entities[0].mesh.as_mut().expect("malha").aabb = Some([0.0, 0.0, 0.0, 0.5, 0.5, 0.0]);
    let report = desktop_report(&snapshot);
    assert!(report.is_valid(), "AABB errado é aviso, não erro: {:?}", report.issues);
    assert!(report.warnings.iter().any(|warning| warning.code == WarningCode::AabbRecomputed));
    assert_eq!(report.recomputed_aabbs.get("e_triangulo"), Some(&[0.0, 0.0, 0.0, 1.0, 1.0, 0.0]));
}

#[test]
fn t_v1_001_terreno_visibilidade_e_luzes() {
    let mut missing = snapshot();
    missing.terrain.entity_id = Some("e_sem_terreno".to_owned());
    let report = desktop_report(&missing);
    assert!(report.is_valid());
    assert!(report.warnings.iter().any(|warning| warning.code == WarningCode::TerrainMissing));

    let mut wrong_kind = snapshot();
    wrong_kind.terrain.entity_id = Some("e_triangulo".to_owned());
    assert!(has_field(&wrong_kind, "terrain.entityId"));

    let mut filtered = snapshot();
    filtered.visibility.mode = render_core::scene::VisibilityMode::Filtered;
    let report = desktop_report(&filtered);
    assert!(report.is_valid(), "filtro é v2 e ignorado com aviso, não erro");
    assert!(report.warnings.iter().any(|warning| warning.code == WarningCode::VisibilityFiltered));

    let mut lights = snapshot();
    lights.lights.push(render_core::scene::SceneLight {
        id: "l_1".to_owned(),
        ..Default::default()
    });
    let report = desktop_report(&lights);
    assert!(report.is_valid(), "luz na v1 é ignorada com aviso (CONTRATO-CENA §3.6)");
    assert!(report.warnings.iter().any(|warning| warning.code == WarningCode::UnsupportedLights));
}

#[test]
fn t_v1_001_limites_anunciados_sao_erro() {
    let snapshot = snapshot();
    let zero_entities = Limits {
        max_entities: 0,
        ..Limits::desktop()
    };
    let report = validate_snapshot(&snapshot, &zero_entities, TexturePolicy::RejectTooLarge);
    assert!(report
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::InvalidScene && issue.field == "entities"));

    let mut big_texture = snapshot.clone();
    big_texture.textures.push(SceneTexture {
        width: Some(5000),
        height: Some(3000),
        ..texture("t_grande")
    });
    let desktop = validate_snapshot(&big_texture, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(desktop.is_valid(), "5000 px cabe no desktop (8192)");
    let web = validate_snapshot(&big_texture, &Limits::web(), TexturePolicy::RejectTooLarge);
    assert!(web
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::AssetTooLarge && issue.field == "textures.width"));
    let downscale = validate_snapshot(&big_texture, &Limits::web(), TexturePolicy::DownscaleAnnounced);
    assert!(downscale.is_valid(), "no web o excesso é downscale anunciado, não erro");
    assert!(downscale.warnings.iter().any(|warning| warning.code == WarningCode::TextureDownscaled));

    assert!(validate_snapshot_bytes(600 * 1024 * 1024, &Limits::desktop())
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::SceneTooLarge));
    assert!(validate_snapshot_bytes(600 * 1024 * 1024, &Limits::web())
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::SceneTooLarge));
    assert!(validate_delta_bytes(33 * 1024 * 1024, &Limits::desktop())
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::DeltaTooLarge));
    assert!(validate_delta_bytes(33 * 1024 * 1024, &Limits::web())
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::DeltaTooLarge));
    assert_eq!(Limits::for_backend(Backend::Web).backend, Backend::Web);
    assert_eq!(Limits::web().output_max_side(), 4096);
}

#[test]
fn t_v1_001_delta_fora_de_ordem_e_duplicado() {
    let snapshot = snapshot();
    let entity = snapshot.entities[0].clone();
    let delta = SceneDelta {
        base_revision: 2,
        revision: 3,
        ops: vec![DeltaOp::EntityUpdate { entity: entity.clone() }],
    };
    let report = validate_delta(&delta, 1, &Limits::desktop());
    assert!(report
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::BadRequest && issue.field == "baseRevision"));

    let empty = SceneDelta {
        base_revision: 1,
        revision: 2,
        ops: Vec::new(),
    };
    assert!(validate_delta(&empty, 1, &Limits::desktop()).issues.iter().any(|issue| issue.field == "ops"));

    let duplicate = SceneDelta {
        base_revision: 1,
        revision: 2,
        ops: vec![
            DeltaOp::EntityUpdate { entity: entity.clone() },
            DeltaOp::EntityRemove { id: entity.id.clone() },
        ],
    };
    assert!(validate_delta(&duplicate, 1, &Limits::desktop())
        .issues
        .iter()
        .any(|issue| issue.field.starts_with("ops[")));

    let wrong_revision = SceneDelta {
        base_revision: 1,
        revision: 5,
        ops: vec![DeltaOp::EntityUpdate { entity }],
    };
    assert!(validate_delta(&wrong_revision, 1, &Limits::desktop())
        .issues
        .iter()
        .any(|issue| issue.field == "revision"));
}

#[test]
fn espelho_tipado_reproduz_comportamento_do_state_rs() {
    let snapshot = snapshot();
    let mut mirror = SceneMirror::new();
    mirror.load_snapshot(&snapshot);
    assert!(mirror.has_snapshot);
    assert_eq!(mirror.revision, 1);

    let report = mirror.report_scene();
    assert_eq!(report["projectId"], "p_fixture");
    assert_eq!(report["revision"], 1);
    assert_eq!(report["entities"]["e_triangulo"]["kind"], "wall");
    assert_eq!(report["entities"]["e_triangulo"]["levelId"], "l_terreo");
    assert_eq!(report["entities"]["e_triangulo"]["vertices"], 3);
    assert_eq!(
        report["entities"]["e_triangulo"]["triangles"], 1,
        "índices = 3 → 1 triângulo, igual ao state.rs"
    );
    assert_eq!(report["textures"], 0);

    // Delta com base errada não aplica (o chamador pede resync) — igual ao protótipo.
    let entity = snapshot.entities[0].clone();
    let wrong = SceneDelta {
        base_revision: 99,
        revision: 100,
        ops: vec![DeltaOp::EntityRemove { id: entity.id.clone() }],
    };
    assert!(!mirror.apply_delta(&wrong));
    assert_eq!(mirror.revision, 1);
    assert!(mirror.entities.contains_key(&entity.id));

    let mut updated = entity.clone();
    updated.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 0.0, 1.0]);
    let mut material: SceneMaterial = snapshot.materials[0].clone();
    material.color = "#c8c4ba".to_owned();
    let delta = SceneDelta {
        base_revision: 1,
        revision: 2,
        ops: vec![
            DeltaOp::EntityUpdate { entity: updated },
            DeltaOp::MaterialUpdate { material },
            DeltaOp::TextureAdd { texture: texture("t_piso") },
        ],
    };
    assert!(mirror.apply_delta(&delta));
    assert_eq!(mirror.revision, 2);
    assert_eq!(mirror.materials["m_concreto"].color, "#c8c4ba");
    assert_eq!(mirror.textures.len(), 1);
    assert_eq!(mirror.report_scene()["textures"], 1);

    // `texture.update` é contrato §4.1 (o protótipo ignorava; aqui é aplicado).
    let updated_texture = SceneTexture {
        hash: "blake3:2222222222222222222222222222222222222222222222222222222222222222".to_owned(),
        ..texture("t_piso")
    };
    let delta = SceneDelta {
        base_revision: 2,
        revision: 3,
        ops: vec![DeltaOp::TextureUpdate { texture: updated_texture }],
    };
    assert!(mirror.apply_delta(&delta));
    assert_eq!(
        mirror.textures["t_piso"].hash,
        "blake3:2222222222222222222222222222222222222222222222222222222222222222"
    );
}

#[test]
fn helpers_de_hash_e_uri() {
    assert!(has_valid_blake3("blake3:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"));
    assert!(!has_valid_blake3("sha256:0123"));
    assert!(!has_valid_blake3("blake3:xyz"));
    assert!(is_safe_texture_uri("textures/parede.png"));
    assert!(is_safe_texture_uri("/home/u/proj/textures/parede.png"));
    assert!(!is_safe_texture_uri("../fora/parede.png"));
    assert!(!is_safe_texture_uri("data:image/png;base64,AA"));
    assert!(!is_safe_texture_uri("https://exemplo/parede.png"));
}
