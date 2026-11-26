//! Entrega visual da F2.5 (GTAO + ambiente): REF-praca-v1 nos shots S1-frontal e S2-baixa (`tests/render/reference/
//! shots.json`), em captura (`QualityPlan::for_capture`), com a sombra da F2.4 e o AO da F2.5 ligados.
//!
//! Uso: `cargo run --release -p render-service --example ao_shots -- [pasta-de-saida] [rótulo]`
//! (padrão: `tests/render/out/f25/` e rótulo `depois`). Grava `<shot>-<rótulo>.png`; o rótulo
//! `antes` é o ambiente anterior à F2.5 (rodar antes da troca do shader).

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::{Camera, Projection, Vec3};
use render_service::frame_graph::FrameGraph;

const WIDTH: u32 = 1920;
const HEIGHT: u32 = 1080;

fn vec3(value: &serde_json::Value) -> Vec3 {
    let component = |index: usize| value[index].as_f64().expect("componente numérico") as f32;
    Vec3::new(component(0), component(1), component(2))
}

/// Câmera do shot: posição/alvo do `shots.json`, `fovY` em graus convertido para radianos.
fn camera_of(shot: &serde_json::Value) -> Camera {
    let camera = &shot["camera"];
    Camera {
        projection: Projection::Perspective,
        position: vec3(&camera["pos"]),
        target: vec3(&camera["target"]),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: (camera["fovYDeg"].as_f64().expect("fovYDeg") as f32).to_radians(),
        ortho_height: 0.0,
        near: camera["near"].as_f64().expect("near") as f32,
        far: camera["far"].as_f64().expect("far") as f32,
    }
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let mut args = std::env::args().skip(1);
    let dir = args.next().map_or_else(|| root.join("tests/render/out/f25"), PathBuf::from);
    let label = args.next().unwrap_or_else(|| "depois".to_owned());
    std::fs::create_dir_all(&dir).expect("pasta de saída");

    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena REF-praca-v1");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");

    let shots_raw = std::fs::read_to_string(root.join("tests/render/reference/shots.json")).expect("shots.json");
    let shots: serde_json::Value = serde_json::from_str(&shots_raw).expect("JSON dos shots");
    let shot_list = shots["scenes"][0]["shots"].as_array().expect("shots[]");

    let mut graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    for id in ["S1-frontal", "S2-baixa"] {
        let shot = shot_list.iter().find(|shot| shot["id"] == id).expect("shot do shots.json");
        let camera = camera_of(shot);
        let frame = graph.run_capture_frame(&snapshot, &camera, &settings).expect("frame de captura");
        let path = dir.join(format!("{id}-{label}.png"));
        render_post::write_png_atomic_srgb_overwriting(&path, frame.width, frame.height, &frame.pixels).expect("PNG");
        println!(
            "{} | shadows-csm: {:?} | draws de sombra: {}",
            path.display(),
            frame.stats.passes[1].status,
            frame.stats.shadow_draw_calls
        );
    }
}
