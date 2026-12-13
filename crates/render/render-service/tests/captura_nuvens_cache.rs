//! O preparo da captura não pode dar o cache de nuvens como pronto quando ele é de OUTRA hora do dia.
//!
//! Bug do dono (pôr do sol, captura em blocos): um bloco saiu com nuvens "de dia" no meio do céu avermelhado. O preparo
//! pulava a geração do cache porque `is_cloud_cache_warm` só olhava se NÃO havia geração em curso; o cache pronto era o
//! da hora anterior e os primeiros blocos o mostravam enquanto a geração nova recomeçava.

mod common;

use render_core::settings::RenderSettings;
use render_core::Camera;
use render_service::frame_graph::FrameGraph;

fn settings(hora: f64) -> RenderSettings {
    let mut s: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings");
    s.atmosphere.clouds.density = 0.5;
    s.atmosphere.time_of_day = hora;
    s
}

#[test]
fn cache_de_nuvens_de_outra_hora_nao_conta_como_pronto_para_a_captura() {
    let Ok(mut graph) = FrameGraph::new(256, 144) else {
        eprintln!("captura_nuvens_cache: sem GPU; teste ignorado");
        return;
    };
    let cena = common::empty_snapshot(1);
    let camera = Camera::default();
    let dia = settings(12.0);
    let poente = settings(18.2);

    graph.begin_capture(&cena, &camera, &dia, &|| false).expect("preparo do dia");
    assert!(graph.capture_cloud_cache_current(&camera, &dia), "depois do preparo do dia o cache é do dia");
    // O defeito: o cache "pronto" do dia passava por quente para o poente.
    assert!(!graph.capture_cloud_cache_current(&camera, &poente), "o cache do dia não vale para o poente");

    graph.begin_capture(&cena, &camera, &poente, &|| false).expect("preparo do poente");
    assert!(graph.capture_cloud_cache_current(&camera, &poente), "o preparo do poente regenera o cache");
    assert!(!graph.capture_cloud_cache_current(&camera, &dia));
}
