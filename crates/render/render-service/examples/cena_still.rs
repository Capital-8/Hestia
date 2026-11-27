//! Renderiza uma cena exportada (pasta com `cena.json`, `settings.json`, `camera.json` — o mesmo
//! formato do exportador do banco de prova) como o app faria: prévia estabilizada (N quadros) e a
//! captura still. Grava `previa.png`, `captura.png` e imprime luminância e EV.
//! Uso: `cena_still <pasta> [--quadros 240] [--largura 1280 --altura 720]`.

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_service::frame_graph::FrameGraph;
use serde_json::Value;

fn ler(pasta: &std::path::Path, nome: &str) -> Value {
    let texto = std::fs::read_to_string(pasta.join(nome)).unwrap_or_else(|e| panic!("{nome}: {e}"));
    serde_json::from_str(&texto).unwrap_or_else(|e| panic!("{nome}: {e}"))
}

fn luminancia(pixels: &[u8]) -> f64 {
    let mut soma = 0.0;
    for px in pixels.chunks_exact(4) {
        soma += 0.2126 * f64::from(px[0]) + 0.7152 * f64::from(px[1]) + 0.0722 * f64::from(px[2]);
    }
    soma / (pixels.len() / 4).max(1) as f64
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let pasta = PathBuf::from(args.get(1).expect("uso: cena_still <pasta>"));
    let valor = |nome: &str, padrao: u32| {
        args.iter()
            .position(|a| a == nome)
            .and_then(|i| args.get(i + 1))
            .and_then(|v| v.parse().ok())
            .unwrap_or(padrao)
    };
    let quadros = valor("--quadros", 240);
    let largura = valor("--largura", 1280);
    let altura = valor("--altura", 720);

    let cena = ler(&pasta, "cena.json");
    let mut scene: SceneSnapshot = serde_json::from_value(cena["snapshot"].clone()).expect("snapshot");
    let settings_json = ler(&pasta, "settings.json");
    let settings: RenderSettings = serde_json::from_value(settings_json.get("settings").cloned().unwrap_or(settings_json)).expect("settings");
    let camera_json = ler(&pasta, "camera.json");
    let camera: Camera = serde_json::from_value(camera_json.get("camera").cloned().unwrap_or(camera_json)).expect("camera");
    scene.camera = camera;

    let mut graph = FrameGraph::new(largura, altura).expect("GPU");
    let mut ultimo = None;
    for _ in 0..quadros {
        ultimo = Some(graph.run_frame(&scene, &scene.camera, &settings).expect("quadro da prévia"));
    }
    let previa = ultimo.expect("ao menos 1 quadro");
    let saida = |nome: &str, f: &render_service::frame_graph::Frame| {
        let caminho = pasta.join(nome);
        render_post::write_png_atomic_srgb_overwriting(&caminho, f.width, f.height, &f.pixels).expect("png");
        println!(
            "{nome}: lum={:.1}/255 ev={:?} -> {}",
            luminancia(&f.pixels),
            f.stats.exposure_ev,
            caminho.display()
        );
    };
    saida("previa.png", &previa);
    let captura = graph.run_capture_frame(&scene, &scene.camera, &settings).expect("captura");
    saida("captura.png", &captura);
}
