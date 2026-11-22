//! Custo da sombra RT (F4.3) em 1080p: REF-praca-v1 no shot S1-frontal, prévia `high`, com
//! `shadows-rt` desligado, com 1 raio e com 4 raios por pixel. Mede o tempo de parede de
//! `run_frame_with_plan` mediano (2 de aquecimento, 7 medições). A diferença para o caso sem RT
//! é o custo do passe (submit e espera da GPU incluídos; sem timestamp queries).
//!
//! Uso: `cargo run --release -p render-service --example rt_shadow_bench`

use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::{Camera, Projection, QualityPlan, Tier, Vec3};
use render_service::frame_graph::FrameGraph;

const WIDTH: u32 = 1920;
const HEIGHT: u32 = 1080;

fn vec3(value: &serde_json::Value) -> Vec3 {
    let component = |index: usize| value[index].as_f64().expect("componente numérico") as f32;
    Vec3::new(component(0), component(1), component(2))
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena REF-praca-v1");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let mut settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    settings.shadows.enabled = true;
    let shots_raw = std::fs::read_to_string(root.join("tests/render/reference/shots.json")).expect("shots.json");
    let shots: serde_json::Value = serde_json::from_str(&shots_raw).expect("JSON dos shots");
    let shot = shots["scenes"][0]["shots"]
        .as_array()
        .expect("shots[]")
        .iter()
        .find(|shot| shot["id"] == "S1-frontal")
        .expect("S1-frontal");
    let camera_json = &shot["camera"];
    let camera = Camera {
        projection: Projection::Perspective,
        position: vec3(&camera_json["pos"]),
        target: vec3(&camera_json["target"]),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: (camera_json["fovYDeg"].as_f64().expect("fovYDeg") as f32).to_radians(),
        ortho_height: 0.0,
        near: camera_json["near"].as_f64().expect("near") as f32,
        far: camera_json["far"].as_f64().expect("far") as f32,
    };

    let mut graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    println!("adaptador: {}", graph.adapter().name);
    for samples in [0_u32, 1, 4] {
        let mut plan = QualityPlan::for_tier(Tier::High);
        plan.rt_shadow_samples = samples;
        let mut tempos = Vec::new();
        for run in 0..9 {
            let started = Instant::now();
            graph.run_frame_with_plan(&snapshot, &camera, &settings, &plan).expect("frame");
            if run >= 2 {
                tempos.push(started.elapsed().as_secs_f64() * 1000.0);
            }
        }
        tempos.sort_by(|a, b| a.partial_cmp(b).expect("tempo finito"));
        println!(
            "raios por pixel = {samples}: mediana {:.1} ms (min {:.1}, max {:.1})",
            tempos[tempos.len() / 2],
            tempos[0],
            tempos[tempos.len() - 1]
        );
    }
}
