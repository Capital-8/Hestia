//! Entrega visual F4.3 — régua do oráculo sobre a cena real: máscara `shadow.rt` (híbrida com 8
//! raios, GPU) contra `sun_visibility_map` do oráculo (CPU, 256 amostras/pixel, mesmo cone solar,
//! sem céu), em `REF-praca-v1` no shot S1-frontal a 256×144 (mesma escala do teste de IoU).
//!
//! Grava `<saida>/S1-oraculo-rt-n8.png`, `<saida>/S1-oraculo-cpu.png` e imprime o IoU (limiar 0,5)
//! mais as frações de umbra de cada máscara.
//!
//! Uso: `cargo run --release -p render-service --example rt_shadow_oraculo_plaza -- [pasta]`
//! (padrão: `tests/render/out/f43/`).

#[allow(dead_code)]
#[path = "oraculo/cena.rs"]
mod cena;
#[allow(dead_code)]
#[path = "oraculo/trace.rs"]
mod trace;

use std::path::PathBuf;

use render_atmosphere::SkyParams;
use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::{Camera, Projection, QualityPlan, Tier, Vec3};
use render_raster::params::RT_SUN_HALF_ANGLE_RAD;
use render_service::frame_graph::FrameGraph;

const WIDTH: u32 = 256;
const HEIGHT: u32 = 144;

fn vec3(value: &serde_json::Value) -> Vec3 {
    let component = |index: usize| value[index].as_f64().expect("componente numérico") as f32;
    Vec3::new(component(0), component(1), component(2))
}

/// `[0, 1]` em cinza RGBA8 opaco (mesma codificação dos shots da F4.3).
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
    let camera_json = &shots["scenes"][0]["shots"]
        .as_array()
        .expect("shots[]")
        .iter()
        .find(|shot| shot["id"] == "S1-frontal")
        .expect("S1-frontal")["camera"];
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

    // Máscara RT (GPU): plano `high` com 8 raios, como no teste de IoU da ficha.
    let mut graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    let mut plan = QualityPlan::for_tier(Tier::High);
    plan.rt_shadow_samples = 8;
    let frame = graph.run_frame_with_plan(&snapshot, &camera, &settings, &plan).expect("frame com RT");
    let rt = graph.debug_shadow_rt().expect("máscara do RT");

    // Régua (CPU): mesmo sol, mesmo cone, 256 amostras por pixel, sem céu.
    let scene = cena::Scene::from_snapshot(&snapshot).expect("cena do oráculo");
    let rig = trace::CameraRig::from_camera(&camera, WIDTH, HEIGHT).expect("câmera do oráculo");
    let sun_dir = SkyParams::from_settings(&settings).sun_direction;
    let sun = trace::Sun::new(sun_dir, [1.0, 1.0, 1.0], RT_SUN_HALF_ANGLE_RAD);
    let oraculo = trace::sun_visibility_map(&scene, &rig, &sun, WIDTH, HEIGHT, 256, 7);

    let (mut inter, mut uniao, mut n_rt, mut n_or) = (0_u32, 0_u32, 0_u32, 0_u32);
    for (a, b) in rt.iter().zip(&oraculo) {
        let (sa, sb) = (*a < 0.5, *b < 0.5);
        inter += u32::from(sa && sb);
        uniao += u32::from(sa || sb);
        n_rt += u32::from(sa);
        n_or += u32::from(sb);
    }
    let iou = inter as f32 / uniao.max(1) as f32;
    println!(
        "IoU RT×oráculo = {iou:.4} (interseção {inter}, união {uniao}; sombra RT {n_rt} px = {:.3} %, oráculo {n_or} px = {:.3} %; frame {:?})",
        100.0 * n_rt as f32 / (WIDTH * HEIGHT) as f32,
        100.0 * n_or as f32 / (WIDTH * HEIGHT) as f32,
        frame.stats.passes[2].status,
    );
    for (nome, valores) in [("S1-oraculo-rt-n8.png", &rt), ("S1-oraculo-cpu.png", &oraculo)] {
        let path = dir.join(nome);
        render_post::write_png_atomic_overwriting(&path, WIDTH, HEIGHT, &mascara_rgba(valores)).expect("PNG da máscara");
        println!("{}", path.display());
    }
}
