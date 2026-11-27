//! Contrato aditivo W55: sheen, anisotropia e altura do POM (`SceneMaterial`), validação e hash.
//!
//! Valores literais do contrato: `sheen.roughness`/`intensity` em [0,1], `anisotropy.strength` em
//! [0,1], `rotationDeg` em [−360, 360] e `heightScale` em (0, 0,2] m.

use render_core::hash::{scene_hash, scene_manifest};
use render_core::limits::Limits;
use render_core::scene::{SceneAnisotropy, SceneMaterial, SceneSheen, SceneSnapshot, TextureSlot};
use render_core::validate::{validate_snapshot, TexturePolicy};
use serde_json::Value;

const FIXTURE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../../tests/render/contract/fixtures/scene-lights-1.3.json"
));

fn base() -> SceneSnapshot {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture 1.3 é JSON");
    serde_json::from_value(fixture["base"].clone()).expect("base 1.3 decodifica")
}

fn erros(snapshot: &SceneSnapshot) -> Vec<String> {
    validate_snapshot(snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge)
        .issues
        .iter()
        .map(|issue| format!("{}:{}", issue.code.as_str(), issue.field))
        .collect()
}

fn material(id: &str) -> SceneMaterial {
    SceneMaterial {
        id: id.to_owned(),
        ..SceneMaterial::renderer_default()
    }
}

#[test]
fn serde_dos_campos_novos_e_omitido_quando_ausente() {
    let json = r##"{
        "id": "m_tecido",
        "name": "Veludo",
        "color": "#803040",
        "gloss": 0.2,
        "sheen": { "color": "#ffaa00", "roughness": 0.25, "intensity": 0.75 },
        "anisotropy": { "strength": 0.6, "rotationDeg": 90.0 },
        "heightScale": 0.03,
        "textures": [{ "slot": "height", "textureId": "t_height" }]
    }"##;
    let material: SceneMaterial = serde_json::from_str(json).expect("W55 decodifica");
    let sheen = material.sheen.expect("sheen");
    assert_eq!(sheen.color, "#ffaa00");
    assert!((sheen.roughness - 0.25).abs() < 1e-9);
    assert!((sheen.intensity - 0.75).abs() < 1e-9);
    assert_eq!(
        material.anisotropy,
        Some(SceneAnisotropy {
            strength: 0.6,
            rotation_deg: 90.0
        })
    );
    assert_eq!(material.height_scale, Some(0.03));
    assert_eq!(material.textures[0].slot, TextureSlot::Height);
    assert_eq!(TextureSlot::Height.as_str(), "height");

    // Sem os campos, o JSON de antes continua idêntico (nada de `null` novo).
    let default = SceneMaterial::renderer_default();
    let value = serde_json::to_value(&default).expect("serializa");
    let object = value.as_object().expect("objeto");
    for ausente in ["sheen", "anisotropy", "heightScale"] {
        assert!(!object.contains_key(ausente), "material sem W55 não pode ganhar {ausente}");
    }
}

#[test]
fn sheen_anisotropia_e_altura_validos_sao_aceitos() {
    let mut snapshot = base();
    let mut m = material("m_pbr");
    m.sheen = Some(SceneSheen {
        color: "#ffffff".to_owned(),
        roughness: 0.0,
        intensity: 1.0,
    });
    m.anisotropy = Some(SceneAnisotropy {
        strength: 1.0,
        rotation_deg: -360.0,
    });
    m.height_scale = Some(0.2);
    snapshot.materials = vec![m];
    assert!(erros(&snapshot).is_empty(), "{:?}", erros(&snapshot));
}

#[test]
fn fora_das_faixas_cada_campo_novo_e_uma_recusa_com_campo() {
    type Caso = (&'static str, Box<dyn Fn(&mut SceneMaterial)>);
    let casos: Vec<Caso> = vec![
        (
            "materials.sheen.color",
            Box::new(|m: &mut SceneMaterial| {
                m.sheen = Some(SceneSheen {
                    color: "vermelho".to_owned(),
                    roughness: 0.5,
                    intensity: 1.0,
                });
            }),
        ),
        (
            "materials.sheen.roughness",
            Box::new(|m: &mut SceneMaterial| {
                m.sheen = Some(SceneSheen {
                    color: "#ffffff".to_owned(),
                    roughness: 1.5,
                    intensity: 1.0,
                });
            }),
        ),
        (
            "materials.sheen.intensity",
            Box::new(|m: &mut SceneMaterial| {
                m.sheen = Some(SceneSheen {
                    color: "#ffffff".to_owned(),
                    roughness: 0.5,
                    intensity: -0.1,
                });
            }),
        ),
        (
            "materials.anisotropy.strength",
            Box::new(|m: &mut SceneMaterial| {
                m.anisotropy = Some(SceneAnisotropy {
                    strength: 1.5,
                    rotation_deg: 0.0,
                });
            }),
        ),
        (
            "materials.anisotropy.rotationDeg",
            Box::new(|m: &mut SceneMaterial| {
                m.anisotropy = Some(SceneAnisotropy {
                    strength: 0.5,
                    rotation_deg: 361.0,
                });
            }),
        ),
        ("materials.heightScale", Box::new(|m: &mut SceneMaterial| m.height_scale = Some(0.0))),
        ("materials.heightScale", Box::new(|m: &mut SceneMaterial| m.height_scale = Some(0.21))),
    ];
    for (campo, aplicar) in casos {
        let mut snapshot = base();
        let mut m = material("m_bad");
        aplicar(&mut m);
        snapshot.materials = vec![m];
        assert_eq!(erros(&snapshot), vec![format!("invalid_scene:{campo}")], "campo {campo}");
    }
}

#[test]
fn hash_so_muda_quando_um_campo_novo_esta_presente() {
    let mut snapshot = base();
    snapshot.materials = vec![material("m_hash")];
    let antes = scene_hash(&snapshot);
    assert!(!scene_manifest(&snapshot).contains("\u{1}sheen"));

    let mut com_sheen = snapshot.clone();
    com_sheen.materials[0].sheen = Some(SceneSheen {
        color: "#ffffff".to_owned(),
        roughness: 0.5,
        intensity: 0.5,
    });
    assert_ne!(antes, scene_hash(&com_sheen), "sheen entra no manifesto");

    let mut com_aniso = snapshot.clone();
    com_aniso.materials[0].anisotropy = Some(SceneAnisotropy {
        strength: 0.5,
        rotation_deg: 45.0,
    });
    assert_ne!(antes, scene_hash(&com_aniso), "anisotropia entra no manifesto");
    assert_ne!(scene_hash(&com_sheen), scene_hash(&com_aniso));

    let mut com_altura = snapshot.clone();
    com_altura.materials[0].height_scale = Some(0.02);
    assert_ne!(antes, scene_hash(&com_altura), "altura entra no manifesto");
    assert_eq!(scene_hash(&com_altura), scene_hash(&com_altura), "determinístico");
}
