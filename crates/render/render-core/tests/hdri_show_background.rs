//! Fundo HDRI oculto (0.3.0, aditivo): `showBackground` ausente = visível; `false` = fundo liso.

use render_core::settings::{RenderSettings, Skybox};

#[test]
fn show_background_ausente_vale_ligado_para_projeto_antigo() {
    let antigo: Skybox = serde_json::from_str(
        r#"{"file":"hdri-nublado.hdr","rotation":0.0,"brightness":1.0,"sunFromBrightest":true}"#,
    )
    .expect("skybox antigo deve ler");
    assert_eq!(antigo.show_background, None);
    assert!(antigo.show_background_enabled());
    let texto = serde_json::to_string(&antigo).expect("skybox serializa");
    assert!(!texto.contains("showBackground"), "campo ausente não deve sair no JSON: {texto}");
}

#[test]
fn show_background_false_oculta_e_sobrevive_ao_round_trip() {
    let oculto: Skybox = serde_json::from_str(
        r#"{"file":"hdri-estudio.hdr","rotation":0.0,"brightness":1.0,"sunFromBrightest":true,"showBackground":false}"#,
    )
    .expect("skybox com showBackground deve ler");
    assert!(!oculto.show_background_enabled());
    let ida = serde_json::to_string(&oculto).expect("serializa");
    let volta: Skybox = serde_json::from_str(&ida).expect("relê");
    assert_eq!(volta, oculto);
}

#[test]
fn padrao_do_render_mantem_fundo_visivel() {
    let padrao = RenderSettings::default();
    assert!(padrao.atmosphere.sky.skybox.show_background_enabled());
}
