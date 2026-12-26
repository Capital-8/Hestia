//! Contrato aditivo 0.2.9: `optics` do material (transmissão difusa do tecido, absorção por profundidade e ondulação da
//! água), validação e hash. Sem o campo, JSON e hash são os de antes.

use render_core::hash::{scene_hash, scene_manifest};
use render_core::limits::Limits;
use render_core::scene::{SceneAbsorption, SceneMaterial, SceneOptics, SceneRipple, SceneSnapshot};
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

fn agua() -> SceneOptics {
    SceneOptics {
        diffuse_transmission: 0.0,
        absorption: Some(SceneAbsorption {
            color: "#2a7f8f".to_owned(),
            distance: 2.0,
        }),
        ripple: Some(SceneRipple {
            amplitude: 0.004,
            wavelength: 0.35,
            phase: 0.0,
        }),
    }
}

#[test]
fn serde_le_camelcase_e_omite_o_que_esta_ausente() {
    let json = r##"{
        "id": "mat_agua", "name": "Água", "color": "#3f9fd0", "gloss": 0.85, "opacity": 0.55, "alphaMode": "blend", "ior": 1.33,
        "optics": {
            "absorption": { "color": "#2a7f8f", "distance": 2.0 },
            "ripple": { "amplitude": 0.004, "phase": 1.5 }
        }
    }"##;
    let m: SceneMaterial = serde_json::from_str(json).expect("decodifica");
    let optics = m.optics.expect("optics");
    assert_eq!(optics.diffuse_transmission, 0.0, "ausente = 0");
    assert_eq!(optics.absorption.as_ref().expect("absorção").distance, 2.0);
    let ripple = optics.ripple.expect("ondulação");
    assert!((ripple.wavelength - 0.35).abs() < 1e-9, "comprimento de onda ausente = 0,35 m");
    assert!((ripple.phase - 1.5).abs() < 1e-9);

    let voil: SceneMaterial =
        serde_json::from_str(r##"{"id":"v","name":"Voil","color":"#f0ece4","gloss":0.4,"optics":{"diffuseTransmission":0.6}}"##).expect("voil");
    assert_eq!(voil.optics.expect("optics").diffuse_transmission, 0.6);

    // Material sem `optics` serializa sem a chave; com `optics`, só o que existe.
    let sem = serde_json::to_value(SceneMaterial::renderer_default()).expect("serializa");
    assert!(!sem.as_object().expect("objeto").contains_key("optics"));
    let mut com = SceneMaterial::renderer_default();
    com.optics = Some(SceneOptics {
        diffuse_transmission: 0.6,
        absorption: None,
        ripple: None,
    });
    let valor = serde_json::to_value(&com).expect("serializa");
    let objeto = valor["optics"].as_object().expect("optics é objeto");
    assert_eq!(objeto.len(), 1, "só diffuseTransmission: {objeto:?}");
    assert!((objeto["diffuseTransmission"].as_f64().expect("número") - 0.6).abs() < 1e-6);
}

#[test]
fn optics_valida_e_aceita() {
    let mut snapshot = base();
    let mut m = material("m_agua");
    m.optics = Some(agua());
    let mut v = material("m_voil");
    v.optics = Some(SceneOptics {
        diffuse_transmission: 1.0,
        absorption: None,
        ripple: None,
    });
    snapshot.materials = vec![m, v];
    assert!(erros(&snapshot).is_empty(), "{:?}", erros(&snapshot));
}

#[test]
fn fora_das_faixas_cada_campo_e_uma_recusa_com_campo() {
    type Caso = (&'static str, Box<dyn Fn(&mut SceneOptics)>);
    let casos: Vec<Caso> = vec![
        (
            "materials.optics.diffuseTransmission",
            Box::new(|o: &mut SceneOptics| o.diffuse_transmission = 1.1),
        ),
        (
            "materials.optics.absorption.color",
            Box::new(|o: &mut SceneOptics| o.absorption.as_mut().unwrap().color = "azul".to_owned()),
        ),
        (
            "materials.optics.absorption.distance",
            Box::new(|o: &mut SceneOptics| o.absorption.as_mut().unwrap().distance = 0.0),
        ),
        (
            "materials.optics.absorption.distance",
            Box::new(|o: &mut SceneOptics| o.absorption.as_mut().unwrap().distance = 100.5),
        ),
        (
            "materials.optics.ripple.amplitude",
            Box::new(|o: &mut SceneOptics| o.ripple.as_mut().unwrap().amplitude = 0.051),
        ),
        (
            "materials.optics.ripple.wavelength",
            Box::new(|o: &mut SceneOptics| o.ripple.as_mut().unwrap().wavelength = 0.04),
        ),
        (
            "materials.optics.ripple.wavelength",
            Box::new(|o: &mut SceneOptics| o.ripple.as_mut().unwrap().wavelength = 5.1),
        ),
        (
            "materials.optics.ripple.phase",
            Box::new(|o: &mut SceneOptics| o.ripple.as_mut().unwrap().phase = f32::NAN),
        ),
    ];
    for (campo, aplicar) in casos {
        let mut snapshot = base();
        let mut optics = agua();
        aplicar(&mut optics);
        let mut m = material("m_bad");
        m.optics = Some(optics);
        snapshot.materials = vec![m];
        assert_eq!(erros(&snapshot), vec![format!("invalid_scene:{campo}")], "campo {campo}");
    }
}

#[test]
fn hash_so_muda_com_optics_e_acompanha_cada_parametro() {
    let mut snapshot = base();
    snapshot.materials = vec![material("m_hash")];
    let antes = scene_hash(&snapshot);
    assert!(!scene_manifest(&snapshot).contains("\u{1}optics"));

    let mut com = snapshot.clone();
    com.materials[0].optics = Some(agua());
    let h0 = scene_hash(&com);
    assert_ne!(antes, h0, "optics entra no manifesto");
    assert!(scene_manifest(&com).contains("\u{1}optics"));

    let mut fase = com.clone();
    fase.materials[0].optics.as_mut().unwrap().ripple.as_mut().unwrap().phase = 1.0;
    assert_ne!(h0, scene_hash(&fase), "a fase da onda é parte da imagem");
    let mut dist = com.clone();
    dist.materials[0].optics.as_mut().unwrap().absorption.as_mut().unwrap().distance = 3.0;
    assert_ne!(h0, scene_hash(&dist));
    let mut trans = com.clone();
    trans.materials[0].optics.as_mut().unwrap().diffuse_transmission = 0.3;
    assert_ne!(h0, scene_hash(&trans));
    assert_eq!(h0, scene_hash(&com.clone()), "determinístico");
}
