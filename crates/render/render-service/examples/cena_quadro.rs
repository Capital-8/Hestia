//! Um quadro de captura de uma pasta exportada pelo app (`cena.json`, `settings.json`, `camera.json`), em PNG.
//!
//! Uso (precisa de GPU; rode uma vez, para conferência visual):
//! `cargo run --release -p render-service --example cena_quadro -- <pasta exportada> <saida.png> [largura altura]`

use std::path::{Path, PathBuf};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_service::frame_graph::FrameGraph;
use serde_json::Value;

fn ler(pasta: &Path, nome: &str) -> Value {
    let texto = std::fs::read_to_string(pasta.join(nome)).unwrap_or_else(|e| panic!("{nome}: {e}"));
    serde_json::from_str(&texto).unwrap_or_else(|e| panic!("{nome}: {e}"))
}

fn main() {
    let mut args = std::env::args().skip(1);
    let pasta = PathBuf::from(args.next().expect("pasta exportada"));
    let saida = PathBuf::from(args.next().expect("arquivo PNG de saída"));
    let largura: u32 = args.next().and_then(|v| v.parse().ok()).unwrap_or(960);
    let altura: u32 = args.next().and_then(|v| v.parse().ok()).unwrap_or(540);

    let snapshot: SceneSnapshot = serde_json::from_value(ler(&pasta, "cena.json")["snapshot"].clone()).expect("snapshot");
    let settings: RenderSettings = serde_json::from_value(ler(&pasta, "settings.json")["settings"].clone()).expect("settings");
    let camera: Camera = serde_json::from_value(ler(&pasta, "camera.json")["camera"].clone()).expect("camera");

    let mut graph = FrameGraph::new(largura, altura).expect("GpuContext");
    graph.set_texture_roots(vec![pasta.clone()]);
    let quadro = graph.run_capture_frame(&snapshot, &camera, &settings).expect("quadro de captura");
    render_post::write_png_atomic_srgb_overwriting(&saida, quadro.width, quadro.height, &quadro.pixels).expect("PNG");
    println!("{} ({}x{})", saida.display(), quadro.width, quadro.height);
}
