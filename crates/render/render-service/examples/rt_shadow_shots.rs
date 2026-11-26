//! Entrega visual da F4.3: REF-praca-v1 nos shots S1-frontal e S2-baixa (`tests/render/reference/
//! shots.json`), em captura (`QualityPlan::for_capture`), com a sombra só da CSM, a híbrida
//! `min(CSM, RT)` com 1 e 8 raios, e a máscara `shadow.rt` com 8 raios isolada.
//!
//! Uso: `cargo run --release -p render-service --example rt_shadow_shots -- [pasta-de-saida]`
//! (padrão: `tests/render/out/f43/`). Grava `<shot>-csm.png`, `<shot>-hib-n1.png`,
//! `<shot>-hib-n8.png` e `<shot>-mascara-n8.png`.

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::{Camera, Projection, QualityPlan, Vec3};
use render_service::frame_graph::{Frame, FrameGraph};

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

/// Máscara `[0, 1]` em cinza RGBA8 opaco (para inspeção visual).
fn mascara_rgba(values: &[f32]) -> Vec<u8> {
    values
        .iter()
        .flat_map(|v| {
            let g = (v.clamp(0.0, 1.0) * 255.0).round() as u8;
            [g, g, g, 255]
        })
        .collect()
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let dir = std::env::args().nth(1).map_or_else(|| root.join("tests/render/out/f43"), PathBuf::from);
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
        let capture = QualityPlan::for_capture(&settings);
        let mut csm = capture;
        csm.rt_shadow_samples = 0;
        let mut n1 = capture;
        n1.rt_shadow_samples = 1;
        let mut n8 = capture;
        n8.rt_shadow_samples = 8;
        let runs: [(&str, QualityPlan); 3] = [("csm", csm), ("hib-n1", n1), ("hib-n8", n8)];
        for (label, plan) in runs {
            let frame: Frame = graph.run_frame_with_plan(&snapshot, &camera, &settings, &plan).expect("frame de captura");
            let path = dir.join(format!("{id}-{label}.png"));
            render_post::write_png_atomic_srgb_overwriting(&path, frame.width, frame.height, &frame.pixels).expect("PNG");
            println!(
                "{} | shadows-rt: {:?} | raios RT: {}",
                path.display(),
                frame.stats.passes[2].status,
                frame.stats.shadow_rt_rays
            );
        }
        // A máscara é a do último frame (N = 8): a última execução acima foi a híbrida N = 8.
        let values = graph.debug_shadow_rt().expect("máscara do RT");
        let path = dir.join(format!("{id}-mascara-n8.png"));
        render_post::write_png_atomic_overwriting(&path, WIDTH, HEIGHT, &mascara_rgba(&values)).expect("PNG da máscara");
        println!("{}", path.display());
    }
}
