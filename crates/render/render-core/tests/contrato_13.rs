//! Contrato `render-scene/1.3` (aditivo): luzes, emissivo, slots metalness/ao/emissive, `alphaMode`/`alphaCutoff`
//! e hash (`CONTRATO-CENA §3.4`, `§3.5`, `§3.6`, `§5.3`, `§6.2`). O fixture é o mesmo lido pelo TS
//! (`tests/render/contract/scene13.parity.test.ts`): os dois lados têm de recusar/aceitar os mesmos casos.
// spec: CONTRATO-CENA §6.2 (1.3)

use render_core::hash::{scene_hash, scene_manifest};
use render_core::limits::Limits;
use render_core::math::Vec3;
use render_core::scene::{AlphaMode, DeltaOp, LightKind, SceneDelta, SceneLight, SceneMaterial, SceneMirror, SceneSnapshot, TextureSlot};
use render_core::validate::{validate_delta, validate_snapshot, IssueCode, TexturePolicy, WarningCode};
use serde_json::Value;

const FIXTURE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../../tests/render/contract/fixtures/scene-lights-1.3.json"
));

fn fixture() -> Value {
    serde_json::from_str(FIXTURE).expect("fixture 1.3 é JSON")
}

fn base() -> SceneSnapshot {
    serde_json::from_value(fixture()["base"].clone()).expect("base 1.3 decodifica")
}

/// `código:campo` de cada recusa (avisos ficam de fora).
fn erros(snapshot: &SceneSnapshot) -> Vec<String> {
    validate_snapshot(snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge)
        .issues
        .iter()
        .map(|issue| format!("{}:{}", issue.code.as_str(), issue.field))
        .collect()
}

fn esperado_como_texto(esperado: &Value) -> String {
    format!("{}:{}", esperado["code"].as_str().expect("code"), esperado["field"].as_str().expect("field"))
}

#[test]
fn casos_de_luz_batem_com_o_fixture_compartilhado() {
    let fx = fixture();
    for caso in fx["casosLuz"].as_array().expect("casosLuz") {
        let nome = caso["nome"].as_str().unwrap_or("?");
        let mut snapshot = base();
        snapshot.lights = serde_json::from_value(caso["lights"].clone()).expect("luz decodifica");
        let achados = erros(&snapshot);
        if caso["esperado"] == "ok" {
            assert!(achados.is_empty(), "{nome}: deveria aceitar, veio {achados:?}");
        } else {
            assert_eq!(achados, vec![esperado_como_texto(&caso["esperado"])], "{nome}");
        }
    }
}

#[test]
fn casos_de_material_batem_com_o_fixture_compartilhado() {
    let fx = fixture();
    for caso in fx["casosMaterial"].as_array().expect("casosMaterial") {
        let nome = caso["nome"].as_str().unwrap_or("?");
        let mut snapshot = base();
        snapshot.materials = serde_json::from_value(caso["materials"].clone()).expect("material decodifica");
        let achados = erros(&snapshot);
        if caso["esperado"] == "ok" {
            assert!(achados.is_empty(), "{nome}: deveria aceitar, veio {achados:?}");
        } else {
            assert_eq!(achados, vec![esperado_como_texto(&caso["esperado"])], "{nome}");
        }
    }
}

#[test]
fn snapshot_com_luzes_slots_e_mask_e_aceito_e_so_avisa_features() {
    let snap = fixture()["snapshotComLuzes"].clone();
    let mut snapshot = base();
    snapshot.lights = serde_json::from_value(snap["lights"].clone()).expect("luzes");
    snapshot.materials = serde_json::from_value(snap["materials"].clone()).expect("materiais");
    let report = validate_snapshot(&snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(report.is_valid(), "1.3 aceita sem recusar: {:?}", report.issues);
    assert!(
        !report.warnings.iter().any(|w| w.code == WarningCode::TextureRoleMismatch),
        "colorSpace coerente por slot não avisa: {:?}",
        report.warnings
    );
    // Uma marca `feature_parsed_not_rendered` por tipo, na ordem do fixture (ordenada).
    let mut tags: Vec<String> = report
        .warnings
        .iter()
        .filter(|w| w.code == WarningCode::FeatureParsedNotRendered)
        .map(|w| w.field.clone())
        .collect();
    tags.sort();
    let esperadas: Vec<String> = snap["featuresEsperadas"]
        .as_array()
        .expect("features")
        .iter()
        .map(|v| v.as_str().expect("str").to_owned())
        .collect();
    assert_eq!(tags, esperadas);
    assert_eq!(WarningCode::FeatureParsedNotRendered.as_str(), "feature_parsed_not_rendered");
}

#[test]
fn contrato_1_2_continua_aceito_pelo_sidecar_1_3() {
    let mut snapshot = base();
    snapshot.contract = "render-scene/1.2".to_owned();
    assert!(erros(&snapshot).is_empty(), "minor menor é aceito (§6.1)");
    snapshot.contract = "render-scene/2.0".to_owned();
    assert_eq!(erros(&snapshot), vec!["unsupported_contract:contract".to_owned()], "major 2 continua recusado");
}

fn luz_pontual(id: &str, intensidade: f32) -> SceneLight {
    SceneLight {
        id: id.to_owned(),
        kind: LightKind::Point,
        position: Vec3 { x: 0.0, y: 0.0, z: 3.0 },
        color: "#ffffff".to_owned(),
        intensity: intensidade,
        unit: "cd".to_owned(),
        cast_shadow: false,
        ..SceneLight::default()
    }
}

#[test]
fn intensidade_nan_e_negativa_sao_erro() {
    let mut nan = base();
    nan.lights = vec![luz_pontual("l_nan", f32::NAN)];
    assert_eq!(erros(&nan), vec!["invalid_scene:lights.intensity".to_owned()]);

    let mut negativa = base();
    negativa.lights = vec![luz_pontual("l_neg", -1.0)];
    assert_eq!(erros(&negativa), vec!["invalid_scene:lights.intensity".to_owned()]);
}

#[test]
fn direcao_nan_e_cores_de_material_nan_sao_erro() {
    let mut spot = luz_pontual("l_dnan", 1.0);
    spot.kind = LightKind::Spot;
    spot.unit = "cd".to_owned();
    spot.direction = Some(Vec3 { x: f32::NAN, y: 0.0, z: -1.0 });
    spot.inner_cone_deg = Some(10.0);
    spot.outer_cone_deg = Some(30.0);
    let mut snapshot = base();
    snapshot.lights = vec![spot];
    assert_eq!(erros(&snapshot), vec!["invalid_scene:lights.direction".to_owned()]);

    let mut material = base();
    material.materials = vec![SceneMaterial {
        alpha_cutoff: Some(f32::NAN),
        ..material_base("m_nan")
    }];
    assert_eq!(erros(&material), vec!["invalid_scene:materials.alphaCutoff".to_owned()]);
}

fn material_base(id: &str) -> SceneMaterial {
    SceneMaterial {
        id: id.to_owned(),
        ..SceneMaterial::renderer_default()
    }
}

#[test]
fn limite_de_luzes_do_desktop_e_erro_de_feature() {
    let mut snapshot = base();
    snapshot.lights = (0..=4096).map(|i| luz_pontual(&format!("l_{i}"), 1.0)).collect();
    assert_eq!(
        erros(&snapshot),
        vec!["unsupported_feature:lights".to_owned()],
        "4097 luzes passam do limite de 4096"
    );
    assert_eq!(Limits::web().max_lights, 0, "web sem luzes até a frente web");
}

#[test]
fn slot_desconhecido_e_aceito_com_aviso_e_colorspace_incoerente_avisa() {
    let mut snapshot = base();
    snapshot.materials = vec![SceneMaterial {
        textures: vec![render_core::scene::MaterialTexture {
            slot: TextureSlot::Unsupported,
            texture_id: "t_ao".to_owned(),
        }],
        ..material_base("m_desc")
    }];
    let report = validate_snapshot(&snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(report.is_valid(), "slot desconhecido não recusa a cena");
    assert!(report.warnings.iter().any(|w| w.code == WarningCode::UnsupportedMaterialField));

    // `ao` pede linear; a textura declara srgb: aviso texture_role_mismatch, não erro.
    let mut mismatch = base();
    mismatch.textures[1].color_space = render_core::scene::ColorSpace::Srgb;
    mismatch.materials = vec![SceneMaterial {
        textures: vec![render_core::scene::MaterialTexture {
            slot: TextureSlot::Ao,
            texture_id: "t_ao".to_owned(),
        }],
        ..material_base("m_ao")
    }];
    let report = validate_snapshot(&mismatch, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(report.is_valid());
    assert!(report
        .warnings
        .iter()
        .any(|w| w.code == WarningCode::TextureRoleMismatch && w.field == "textures.colorSpace"));
}

#[test]
fn mask_aceita_e_alpha_cutoff_fora_de_0_a_1_e_erro() {
    let mut mask = base();
    mask.materials = vec![SceneMaterial {
        alpha_mode: AlphaMode::Mask,
        alpha_cutoff: Some(0.5),
        ..material_base("m_mask")
    }];
    assert!(erros(&mask).is_empty());
    mask.materials[0].alpha_cutoff = Some(-0.1);
    assert_eq!(erros(&mask), vec!["invalid_scene:materials.alphaCutoff".to_owned()]);
}

#[test]
fn hash_sem_luz_nao_muda_e_com_luz_e_estavel_e_sensivel() {
    let sem_luz = base();
    let h0 = scene_hash(&sem_luz);
    let manifesto0 = scene_manifest(&sem_luz);
    assert!(!manifesto0.contains("\u{1}"), "material sem emissivo não ganha linha extra");

    let mut com_luz = base();
    com_luz.lights = vec![luz_pontual("l_1", 800.0)];
    let h1 = scene_hash(&com_luz);
    assert_ne!(h0, h1, "luz entra no manifesto");
    assert_eq!(h1, scene_hash(&com_luz), "hash estável");

    let mut outra_intensidade = base();
    outra_intensidade.lights = vec![luz_pontual("l_1", 801.0)];
    assert_ne!(h1, scene_hash(&outra_intensidade), "intensidade muda o hash");
}

#[test]
fn emissivo_e_alpha_cutoff_entram_no_hash_so_quando_presentes() {
    let mut base_material = base();
    base_material.materials = vec![material_base("m_a")];
    let h0 = scene_hash(&base_material);

    let mut com_cutoff = base();
    com_cutoff.materials = vec![SceneMaterial {
        alpha_cutoff: Some(0.5),
        ..material_base("m_a")
    }];
    assert_ne!(h0, scene_hash(&com_cutoff));

    let mut com_emissivo = base();
    com_emissivo.materials = vec![SceneMaterial {
        emissive: Some(render_core::scene::SceneEmissive {
            color: "#ffaa00".to_owned(),
            intensity: 4.0,
        }),
        ..material_base("m_a")
    }];
    assert_ne!(h0, scene_hash(&com_emissivo));
    assert_ne!(scene_hash(&com_cutoff), scene_hash(&com_emissivo));
}

#[test]
fn delta_de_luz_valida_e_guardada_e_invalida_e_recusada() {
    let mut mirror = SceneMirror::new();
    mirror.load_snapshot(&base());

    let add = SceneDelta {
        base_revision: 1,
        revision: 2,
        ops: vec![DeltaOp::LightAdd {
            light: luz_pontual("l_d", 300.0),
        }],
    };
    let report = validate_delta(&add, 1, &Limits::desktop());
    assert!(report.is_valid(), "{:?}", report.issues);
    assert!(report
        .warnings
        .iter()
        .any(|w| w.code == WarningCode::FeatureParsedNotRendered && w.field == "lights"));
    assert!(mirror.apply_delta(&add));
    assert!(mirror.lights.contains_key("l_d"), "luz aceita fica guardada no espelho");

    let ruim = SceneDelta {
        base_revision: 2,
        revision: 3,
        ops: vec![DeltaOp::LightUpdate {
            light: luz_pontual("l_d", -5.0),
        }],
    };
    let report = validate_delta(&ruim, 2, &Limits::desktop());
    assert!(report.issues.iter().any(|i| i.code == IssueCode::InvalidScene && i.field == "lights.intensity"));

    let remove = SceneDelta {
        base_revision: 2,
        revision: 3,
        ops: vec![DeltaOp::LightRemove { id: "l_d".to_owned() }],
    };
    assert!(mirror.apply_delta(&remove));
    assert!(!mirror.lights.contains_key("l_d"));
}

#[test]
fn delta_de_luz_respeita_os_ids_do_espelho_no_caminho_atomico() {
    use render_core::delta::apply_delta_atomic_with_warnings;
    let mut mirror = SceneMirror::new();
    mirror.load_snapshot(&base());
    let add = SceneDelta {
        base_revision: 1,
        revision: 2,
        ops: vec![DeltaOp::LightAdd {
            light: luz_pontual("l_x", 10.0),
        }],
    };
    apply_delta_atomic_with_warnings(&mut mirror, &add, &Limits::desktop()).expect("add aplica");
    let dup = SceneDelta {
        base_revision: 2,
        revision: 3,
        ops: vec![DeltaOp::LightAdd {
            light: luz_pontual("l_x", 10.0),
        }],
    };
    assert!(
        apply_delta_atomic_with_warnings(&mut mirror, &dup, &Limits::desktop()).is_err(),
        "add de id existente é erro"
    );
    let sem_dono = SceneDelta {
        base_revision: 2,
        revision: 3,
        ops: vec![DeltaOp::LightUpdate {
            light: luz_pontual("l_zz", 10.0),
        }],
    };
    assert!(
        apply_delta_atomic_with_warnings(&mut mirror, &sem_dono, &Limits::desktop()).is_err(),
        "update de id inexistente é erro"
    );
    assert_eq!(mirror.revision, 2, "delta recusado não avança a revisão");
    assert!(mirror.lights.contains_key("l_x"));
}
