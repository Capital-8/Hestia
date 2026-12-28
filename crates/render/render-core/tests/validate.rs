//! Validação de cena sem clamp — `T-V1-001`; limites de `CONTRATO-CENA §7`.
//!
//! A fixture canônica é `tests/render/fixtures/scene-snapshot.small.json` (mensagem `scene.snapshot`
//! com o snapshot de `render-scene/1.2` dentro). O hash zero da **malha** na fixture é proposital: a
//! conferência de BLAKE3 de malha acontece no canal de blob (T-V1-003/T-V1-005), não na validação
//! estrutural. O `sceneHash` da fixture é o SHA-256 real de `HSC1` (oráculo de T-V1-004/F1.5).

use render_core::delta::apply_delta_atomic_with_warnings;
use render_core::limits::{Backend, Limits};
use render_core::math::Mat4;
use render_core::scene::{
    AlphaMode, BinaryAttribute, BinaryLayout, ColorSpace, DeltaOp, MaterialTexture, MeshBinary, NormalConvention, SceneDelta, SceneMaterial, SceneMirror,
    SceneSnapshot, SceneTexture, TextureSlot, Topology,
};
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
        normal_convention: Default::default(),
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

    // 1.3: `mask` é aceito; o limiar (alphaCutoff) é validado em 0..1 (CONTRATO-CENA §3.4).
    let mut mask = snapshot();
    mask.materials[0].alpha_mode = AlphaMode::Mask;
    mask.materials[0].alpha_cutoff = Some(0.5);
    assert!(desktop_report(&mask).is_valid(), "mask com cutoff em 0..1 é aceito na 1.3");
    mask.materials[0].alpha_cutoff = Some(1.5);
    assert!(has_field(&mask, "materials.alphaCutoff"), "cutoff fora de 0..1 é erro");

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
    assert!(!codes(&webp).contains(&IssueCode::Unsupported), "webp é lido direto pelo motor");

    let mut gif = snapshot();
    gif.textures.push(SceneTexture {
        mime: "image/gif".to_owned(),
        ..texture("t_gif")
    });
    assert!(codes(&gif).contains(&IssueCode::Unsupported), "mime fora da allowlist é `unsupported` (§7.3)");
    assert!(!codes(&gif).contains(&IssueCode::UnsupportedFeature));

    let mut unknown_topology = snapshot();
    unknown_topology.entities[0].mesh.as_mut().expect("malha").topology = Topology::Unsupported;
    assert!(
        codes(&unknown_topology).contains(&IssueCode::Unsupported),
        "topology ≠ triangles é `unsupported` (§3.3)"
    );
    assert_eq!(IssueCode::Unsupported.as_str(), "unsupported");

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
        kind: render_core::scene::LightKind::Point,
        color: "#ffd9a0".to_owned(),
        intensity: 800.0,
        unit: "cd".to_owned(),
        cast_shadow: true,
        ..Default::default()
    });
    let report = desktop_report(&lights);
    assert!(
        report.is_valid(),
        "luz 1.3 válida é aceita e guardada (CONTRATO-CENA §3.6): {:?}",
        report.issues
    );
    assert!(report
        .warnings
        .iter()
        .any(|warning| warning.code == WarningCode::FeatureParsedNotRendered && warning.field == "lights"));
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
fn t_v1_001_index_count_multiplo_de_tres_inline_e_blob() {
    // Inline: indexCount = 2 com indices de 2 elementos passava por truncamento (2/3 = 0 triângulos).
    let mut inline = snapshot();
    {
        let mesh = inline.entities[0].mesh.as_mut().expect("malha");
        mesh.index_count = 2;
        mesh.indices = vec![0, 1];
    }
    let report = desktop_report(&inline);
    assert!(
        report.issues.iter().any(|issue| issue.field == "entities.mesh.indexCount"),
        "indexCount 2 não é múltiplo de 3: {:?}",
        report.issues
    );
    assert!(
        report.issues.iter().any(|issue| issue.field == "entities.mesh.indices"),
        "indices com 2 elementos também é recusado: {:?}",
        report.issues
    );

    // Binário: a contagem vem do JSON, não do array; a regra de grupos de 3 vale igual.
    let mut binary = snapshot();
    {
        let mesh = binary.entities[0].mesh.as_mut().expect("malha");
        mesh.index_count = 4;
        mesh.vertex_count = 3;
        mesh.positions = Vec::new();
        mesh.normals = Vec::new();
        mesh.uvs = Vec::new();
        mesh.indices = Vec::new();
        mesh.groups = Vec::new();
        mesh.binary = Some(MeshBinary {
            blob_id: 1,
            byte_length: 64,
            layout: BinaryLayout {
                positions: Some(BinaryAttribute {
                    offset: 0,
                    kind: "f32x3".to_owned(),
                }),
                indices: Some(BinaryAttribute {
                    offset: 48,
                    kind: "u32".to_owned(),
                }),
                ..BinaryLayout::default()
            },
        });
    }
    assert!(
        desktop_report(&binary).issues.iter().any(|issue| issue.field == "entities.mesh.indexCount"),
        "indexCount 4 no blob é recusado"
    );

    // Múltiplo de 3 continua válido (3 índices = 1 triângulo).
    let mut valid = snapshot();
    valid.entities[0].mesh.as_mut().expect("malha").index_count = 3;
    assert!(desktop_report(&valid).is_valid());
}

#[test]
fn t_v1_001_material_ids_da_entidade_precisa_existir_na_colecao() {
    let mut orphan = snapshot();
    orphan.entities[0].material_ids = vec!["m_inexistente".to_owned()];
    let report = desktop_report(&orphan);
    assert!(
        report
            .issues
            .iter()
            .any(|issue| issue.field == "entities.materialIds" && issue.id.as_deref() == Some("e_triangulo")),
        "materialIds órfão é invalid_scene (§3.4): {:?}",
        report.issues
    );

    // Um material existente continua aceito.
    let mut valid = snapshot();
    valid.entities[0].material_ids = vec!["m_concreto".to_owned()];
    assert!(desktop_report(&valid).is_valid());
}

#[test]
fn delta_com_visibility_update_ignora_com_aviso_e_aplica_o_resto() {
    let json = r#"{"baseRevision":1,"revision":2,"ops":[
        {"op":"visibility.update","hiddenLevels":["l_terreo"],"hiddenCategories":["wall"]},
        {"op":"entity.remove","id":"e_triangulo"}
    ]}"#;
    let delta: SceneDelta = serde_json::from_str(json).expect("visibility.update (v2) é preservada no tipo");

    let report = validate_delta(&delta, 1, &Limits::desktop());
    assert!(report.is_valid(), "op futura não invalida o delta: {:?}", report.issues);
    assert!(
        report
            .warnings
            .iter()
            .any(|warning| warning.code == WarningCode::IgnoredDeltaOp && warning.message.contains("visibility.update") && warning.message.contains("v2")),
        "aviso nomeia visibility.update/v2: {:?}",
        report.warnings
    );

    let snapshot = snapshot();
    let mut mirror = SceneMirror::new();
    mirror.load_snapshot(&snapshot);
    let warnings = apply_delta_atomic_with_warnings(&mut mirror, &delta, &Limits::desktop()).expect("aplica o resto");
    assert_eq!(warnings.len(), 1, "um aviso por op ignorada: {warnings:?}");
    assert_eq!(mirror.revision, 2, "revisão do delta avança");
    assert!(!mirror.entities.contains_key("e_triangulo"), "entity.remove depois da op ignorada foi aplicado");

    // O payload cru é preservado ao re-serializar (contagem de bytes do serviço/resync).
    let round = serde_json::to_value(&delta).expect("serializa");
    assert_eq!(round["ops"][0]["op"], "visibility.update");
    assert_eq!(round["ops"][0]["hiddenLevels"][0], "l_terreo");
    assert_eq!(round["ops"][1]["op"], "entity.remove");
}

#[test]
fn delta_com_op_inventada_ignora_com_aviso_e_aplica_o_resto() {
    let json = r#"{"baseRevision":1,"revision":2,"ops":[
        {"op":"future.teleport","target":"e_triangulo","meters":3},
        {"op":"entity.remove","id":"e_triangulo"}
    ]}"#;
    let delta: SceneDelta = serde_json::from_str(json).expect("op desconhecida não derruba o delta");
    let report = validate_delta(&delta, 1, &Limits::desktop());
    assert!(report.is_valid(), "op desconhecida é aviso, não erro: {:?}", report.issues);
    assert!(
        report.warnings.iter().any(|warning| warning.code == WarningCode::IgnoredDeltaOp
            && warning.message.contains("future.teleport")
            && warning.message.contains("desconhecida")),
        "aviso nomeia a op inventada: {:?}",
        report.warnings
    );

    let mut mirror = SceneMirror::new();
    mirror.load_snapshot(&snapshot());
    let warnings = apply_delta_atomic_with_warnings(&mut mirror, &delta, &Limits::desktop()).expect("aplica o resto");
    assert_eq!(warnings.len(), 1);
    assert!(!mirror.entities.contains_key("e_triangulo"));
    assert_eq!(mirror.revision, 2);

    // Fio de volta preserva a op desconhecida inteira.
    let round = serde_json::to_value(&delta).expect("serializa");
    assert_eq!(round["ops"][0]["op"], "future.teleport");
    assert_eq!(round["ops"][0]["meters"], 3);
}

#[test]
fn delta_light_remove_de_luz_inexistente_e_erro_e_marca_feature() {
    // 1.3: `light.*` é aceito e guardado. `remove` de id que não existe no espelho é erro, como nas outras coleções.
    let delta = SceneDelta {
        base_revision: 1,
        revision: 2,
        ops: vec![DeltaOp::LightRemove { id: "l_1".to_owned() }],
    };
    let report = validate_delta(&delta, 1, &Limits::desktop());
    assert!(report.is_valid(), "light.remove é validado só contra o espelho, não aqui: {:?}", report.issues);
    assert!(
        report
            .warnings
            .iter()
            .any(|warning| warning.code == WarningCode::FeatureParsedNotRendered && warning.field == "lights"),
        "aviso de feature 1.3 (uma vez por tipo): {:?}",
        report.warnings
    );

    let mut mirror = SceneMirror::new();
    mirror.load_snapshot(&snapshot());
    assert!(
        apply_delta_atomic_with_warnings(&mut mirror, &delta, &Limits::desktop()).is_err(),
        "id inexistente não remove nada"
    );
    assert_eq!(mirror.revision, 1, "delta recusado não avança a revisão");
}

#[test]
fn delta_com_op_malformada_nao_aplica_nada() {
    // Campo obrigatório ausente: a decodificação falha e o delta inteiro não é aplicado.
    let missing = r#"{"baseRevision":1,"revision":2,"ops":[
        {"op":"entity.remove","id":"e_triangulo"},
        {"op":"entity.add"}
    ]}"#;
    let error = serde_json::from_str::<SceneDelta>(missing).expect_err("entity.add sem entity é malformada");
    assert!(error.to_string().contains("entity"), "erro aponta o campo: {error}");

    // Tipo errado no payload também é malformada (não vira op ignorada).
    let wrong_type = r#"{"baseRevision":1,"revision":2,"ops":[{"op":"entity.remove","id":123}]}"#;
    assert!(serde_json::from_str::<SceneDelta>(wrong_type).is_err());

    // Nada é aplicado: nem a op válida anterior, nem a malformada (atomicidade de §4.2).
    let mut mirror = SceneMirror::new();
    mirror.load_snapshot(&snapshot());
    assert_eq!(mirror.revision, 1);
    assert!(mirror.entities.contains_key("e_triangulo"));
    assert!(serde_json::from_str::<SceneDelta>(missing).is_err());
    assert_eq!(mirror.revision, 1);
    assert!(mirror.entities.contains_key("e_triangulo"), "nenhuma op da mensagem foi aplicada");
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

    // Esquema desconhecido é recusado (§3.5/§7.2), não é fail-open.
    assert!(!is_safe_texture_uri("file:///etc/passwd"));
    assert!(!is_safe_texture_uri("smb://host/x.png"));
    assert!(!is_safe_texture_uri("blob:https://exemplo/uuid"));
    assert!(!is_safe_texture_uri("javascript:alert(1)"));
    assert!(!is_safe_texture_uri("\\\\host\\share\\x.png"), "UNC escapa da raiz");
    assert!(!is_safe_texture_uri("//host/share/x.png"), "UNC POSIX");
    // Unidade Windows é caminho, não esquema; a raiz permitida é conferida no host (F1.7).
    assert!(is_safe_texture_uri("C:\\proj\\textures\\parede.png"));
    assert!(is_safe_texture_uri("C:/proj/textures/parede.png"));
    // Dois-pontos dentro de um segmento não é esquema.
    assert!(is_safe_texture_uri("textures/a:b.png"));
}

/// W9: `uvSource` é aditivo; ausente = `world`, `mesh` decodifica e `world` não é reescrito.
#[test]
fn w9_uv_source_e_aditivo_e_o_padrao_e_world() {
    use render_core::scene::UvSource;
    let mut material = SceneMaterial::renderer_default();
    material.id = "m".to_owned();
    let json = serde_json::to_value(&material).expect("serializa");
    assert!(json.get("uvSource").is_none(), "world não é emitido");
    let sem_campo: SceneMaterial = serde_json::from_value(json).expect("decodifica sem uvSource");
    assert_eq!(sem_campo.uv_source, UvSource::World);
    material.uv_source = UvSource::Mesh;
    let json = serde_json::to_value(&material).expect("serializa");
    assert_eq!(json["uvSource"], "mesh");
    let de_volta: SceneMaterial = serde_json::from_value(json).expect("decodifica");
    assert_eq!(de_volta.uv_source, UvSource::Mesh);
}

/// W9: malha sem `uvs` num material `uvSource = mesh` com textura vira UM aviso `texture_fallback` (a cena segue válida).
#[test]
fn w9_malha_sem_uvs_em_material_de_malha_avisa_uma_vez() {
    use render_core::scene::{MeshGroup, SceneEntity, SceneMesh, UvSource};
    let mut snapshot = snapshot();
    snapshot.entities.clear();
    snapshot.textures = vec![texture("t_bloco")];
    let mut material = SceneMaterial::renderer_default();
    material.id = "m_bloco".to_owned();
    material.uv_source = UvSource::Mesh;
    material.textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: "t_bloco".to_owned(),
    }];
    snapshot.materials = vec![material];
    let mesh = SceneMesh {
        hash: format!("blake3:{}", "ab".repeat(32)),
        vertex_count: 3,
        index_count: 3,
        positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        indices: vec![0, 1, 2],
        groups: vec![MeshGroup {
            start: 0,
            count: 3,
            material_id: Some("m_bloco".to_owned()),
        }],
        ..SceneMesh::default()
    };
    for id in ["a", "b"] {
        let mut entity = SceneEntity::new(id, "furniture");
        entity.mesh = Some(if id == "a" {
            mesh.clone()
        } else {
            SceneMesh {
                positions: Vec::new(),
                indices: Vec::new(),
                shared: true,
                ..mesh.clone()
            }
        });
        snapshot.entities.push(entity);
    }
    let report = desktop_report(&snapshot);
    assert!(report.is_valid(), "{:?}", report.issues);
    let avisos: Vec<_> = report.warnings.iter().filter(|w| w.code == WarningCode::TextureFallback).collect();
    assert_eq!(avisos.len(), 1, "um aviso por (malha, material): {avisos:?}");
    assert_eq!(avisos[0].field, "entities.mesh.uvs");

    // Com UVs na malha dona, nenhum aviso.
    snapshot.entities[0].mesh.as_mut().expect("malha").uvs = vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
    let report = desktop_report(&snapshot);
    assert!(report.warnings.iter().all(|w| w.code != WarningCode::TextureFallback), "{:?}", report.warnings);
}

// spec: CONTRATO-CENA §3.5 (normalConvention e colorSpace por slot; avisos, não erros)
fn textura_no_slot(slot: TextureSlot, texture: SceneTexture) -> render_core::validate::ValidationReport {
    let mut snapshot = snapshot();
    let texture_id = texture.id.clone();
    snapshot.textures.push(texture);
    snapshot.materials[0].textures = vec![MaterialTexture { slot, texture_id }];
    desktop_report(&snapshot)
}

fn avisos_de_papel(report: &render_core::validate::ValidationReport) -> usize {
    report
        .warnings
        .iter()
        .filter(|warning| warning.code == WarningCode::TextureRoleMismatch)
        .count()
}

#[test]
fn normal_convention_parse_default_gl_dx_e_invalido() {
    let base = serde_json::json!({ "id": "t_n", "mime": "image/jpeg", "hash": "blake3:1111111111111111111111111111111111111111111111111111111111111111", "uri": "textures/t_n.jpg" });
    let parse = |extra: serde_json::Value| {
        let mut value = base.clone();
        if let (Some(object), Some(extra)) = (value.as_object_mut(), extra.as_object()) {
            object.extend(extra.clone());
        }
        serde_json::from_value::<SceneTexture>(value)
    };
    assert_eq!(parse(serde_json::json!({})).expect("sem campo").normal_convention, NormalConvention::Gl);
    assert_eq!(
        parse(serde_json::json!({ "normalConvention": "gl" })).expect("gl").normal_convention,
        NormalConvention::Gl
    );
    assert_eq!(
        parse(serde_json::json!({ "normalConvention": "dx" })).expect("dx").normal_convention,
        NormalConvention::Dx
    );
    assert!(
        parse(serde_json::json!({ "normalConvention": "zz" })).is_err(),
        "valor desconhecido é erro de parse"
    );
    assert!(parse(serde_json::json!({ "normalConvention": "DX" })).is_err(), "o contrato é lowercase");

    // Default não vai ao fio; dx vai.
    let gl = serde_json::to_value(parse(serde_json::json!({})).expect("gl")).expect("serializa");
    assert!(gl.get("normalConvention").is_none());
    let dx = serde_json::to_value(parse(serde_json::json!({ "normalConvention": "dx" })).expect("dx")).expect("serializa");
    assert_eq!(dx["normalConvention"], "dx");
}

#[test]
fn normal_convention_dx_fora_do_slot_normal_avisa_sem_recusar() {
    let texture = SceneTexture {
        normal_convention: NormalConvention::Dx,
        color_space: ColorSpace::Srgb,
        ..texture("t_dx_cor")
    };
    let report = textura_no_slot(TextureSlot::Color, texture);
    assert!(report.is_valid(), "aviso não recusa a cena: {:?}", report.issues);
    assert!(report
        .warnings
        .iter()
        .any(|w| w.code == WarningCode::TextureRoleMismatch && w.field == "textures.normalConvention"));
}

#[test]
fn color_space_incoerente_com_o_slot_avisa() {
    // normal com srgb: incoerente (deveria ser linear).
    let normal_srgb = SceneTexture {
        color_space: ColorSpace::Srgb,
        normal_convention: NormalConvention::Dx,
        ..texture("t_n_srgb")
    };
    let report = textura_no_slot(TextureSlot::Normal, normal_srgb);
    assert!(report.is_valid());
    assert_eq!(avisos_de_papel(&report), 1, "{:?}", report.warnings);
    assert!(report.warnings.iter().any(|w| w.field == "textures.colorSpace"));

    // cor com linear: incoerente (deveria ser srgb).
    let cor_linear = SceneTexture {
        color_space: ColorSpace::Linear,
        ..texture("t_c_linear")
    };
    let report = textura_no_slot(TextureSlot::Color, cor_linear);
    assert!(report.is_valid());
    assert_eq!(avisos_de_papel(&report), 1, "{:?}", report.warnings);
}

#[test]
fn slot_e_espaco_de_cor_coerentes_nao_avisam() {
    let normal = SceneTexture {
        color_space: ColorSpace::Linear,
        normal_convention: NormalConvention::Dx,
        ..texture("t_n_ok")
    };
    let report = textura_no_slot(TextureSlot::Normal, normal);
    assert!(report.is_valid());
    assert_eq!(avisos_de_papel(&report), 0, "{:?}", report.warnings);

    let cor = SceneTexture {
        color_space: ColorSpace::Srgb,
        ..texture("t_c_ok")
    };
    assert_eq!(avisos_de_papel(&textura_no_slot(TextureSlot::Color, cor)), 0);

    let rugosidade = SceneTexture {
        color_space: ColorSpace::Linear,
        ..texture("t_r_ok")
    };
    assert_eq!(avisos_de_papel(&textura_no_slot(TextureSlot::Roughness, rugosidade)), 0);
}
