//! Banco de prova do denoiser espaço-temporal estilo SVGF (`G-denoise`, GPU real).
//!
//! Executa uma órbita contínua em escala `67 % → 1280×720`:
//! - **Antes** (`denoise = false`): SVGF e à-trous 3-níveis do SSR desligados;
//! - **Depois** (`denoise = true`): SVGF + SSR 3-níveis ligados.
//!
//! Mede ruído de alta frequência (energia laplaciana em superfícies) × custo de GPU (mediana e p95),
//! grava PNGs a meio caminho de órbita (`antes_orbita.png`, `depois_orbita.png`) e verifica retorno
//! limpo em repouso (`depois_repouso.png`).
//!
//! Uso (com o app fechado):
//! `cargo run --release -p render-service --example denoise_bench -- <pasta_cena> <pasta_saida>`

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_post::write_png_atomic_srgb_overwriting;
use render_service::frame_graph::{FrameGraph, ReadbackFrame};
use render_service::orcamento::{mediana, p95};
use render_service::orcamento_quadro::Economia;
use render_service::repouso::{EstagioRepouso, PlanoRepouso, RefinoConfig};
use serde_json::Value;

const LARGURA: u32 = 1_280;
const ALTURA: u32 = 720;
const AQUECIMENTO: u32 = 24;
const QUADROS_ORBITA: u32 = 45;

fn ler(pasta: &Path, nome: &str) -> Value {
    let texto = std::fs::read_to_string(pasta.join(nome)).unwrap_or_else(|e| panic!("{nome}: {e}"));
    serde_json::from_str(&texto).unwrap_or_else(|e| panic!("{nome}: {e}"))
}

fn camera_orbita(base: Camera, passo: u32) -> Camera {
    let mut cam = base;
    let dx = cam.position.x - cam.target.x;
    let dy = cam.position.y - cam.target.y;
    let ang = -0.10 + (passo as f32 / QUADROS_ORBITA as f32) * 0.22;
    let (s, c) = ang.sin_cos();
    cam.position.x = cam.target.x + dx * c - dy * s;
    cam.position.y = cam.target.y + dx * s + dy * c;
    cam
}

fn esperar_readback(graph: &mut FrameGraph) -> ReadbackFrame {
    let limite = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(frame) = graph.poll_preview_readback().expect("poll_preview_readback") {
            return frame;
        }
        assert!(Instant::now() < limite, "timeout aguardando readback");
        std::thread::sleep(Duration::from_millis(1));
    }
}

/// Energia laplaciana média de alta frequência em regiões não saturadas (métrica objetiva de ruído residual).
fn ruido_laplaciano(pixels: &[u8], w: u32, h: u32) -> f64 {
    let wi = w as usize;
    let hi = h as usize;
    let luma = |x: usize, y: usize| -> f64 {
        let idx = (y * wi + x) * 4;
        0.2126 * f64::from(pixels[idx]) + 0.7152 * f64::from(pixels[idx + 1]) + 0.0722 * f64::from(pixels[idx + 2])
    };
    let mut soma = 0.0_f64;
    let mut cont = 0_u64;
    for y in 1..(hi - 1) {
        for x in 1..(wi - 1) {
            let c = luma(x, y);
            let nbr = 0.25 * (luma(x - 1, y) + luma(x + 1, y) + luma(x, y - 1) + luma(x, y + 1));
            let diff = (c - nbr).abs();
            // Ignora degraus duros de silhueta geométrica (> 20/255) para focar em grão/ruído de superfície.
            if diff < 20.0 {
                soma += diff;
                cont += 1;
            }
        }
    }
    soma / cont.max(1) as f64
}

fn rodar_orbita(
    graph: &mut FrameGraph,
    scene: &SceneSnapshot,
    camera_base: Camera,
    settings: &RenderSettings,
    denoise: bool,
) -> (f64, f64, f64, ReadbackFrame) {
    graph.set_denoise_override(Some(denoise));
    graph.resize_with_render_scale(LARGURA, ALTURA, 67);
    for i in 0..AQUECIMENTO {
        let cam = camera_orbita(camera_base, i % 10);
        let _ = graph
            .run_preview_frame_com_repouso(scene, &cam, settings, Economia::CHEIO, &PlanoRepouso::inativo())
            .expect("aquecimento");
        let _ = esperar_readback(graph);
    }

    let mut tempos = Vec::with_capacity(QUADROS_ORBITA as usize);
    let mut meio = None;
    let meio_idx = QUADROS_ORBITA / 2;
    for i in 0..QUADROS_ORBITA {
        let cam = camera_orbita(camera_base, i);
        let t0 = Instant::now();
        let _ = graph
            .run_preview_frame_com_repouso(scene, &cam, settings, Economia::CHEIO, &PlanoRepouso::inativo())
            .expect("orbita");
        let ready = esperar_readback(graph);
        tempos.push(t0.elapsed().as_secs_f64() * 1000.0);
        if i == meio_idx {
            meio = Some(ready);
        }
    }
    let frame = meio.expect("quadro a meio caminho");
    let med = mediana(&tempos).expect("mediana");
    let q95 = p95(&tempos).expect("p95");
    let ruido = ruido_laplaciano(&frame.pixels, frame.width, frame.height);
    (med, q95, ruido, frame)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let pasta_cena = PathBuf::from(args.get(1).expect("uso: denoise_bench <pasta_cena> [pasta_saida]"));
    let pasta_saida = args.get(2).map(PathBuf::from);
    if let Some(dir) = &pasta_saida {
        std::fs::create_dir_all(dir).expect("criar pasta_saida");
    }

    let cena = ler(&pasta_cena, "cena.json");
    let mut scene: SceneSnapshot = serde_json::from_value(cena["snapshot"].clone()).expect("snapshot");
    let settings_json = ler(&pasta_cena, "settings.json");
    let settings: RenderSettings = serde_json::from_value(settings_json.get("settings").cloned().unwrap_or(settings_json)).expect("settings");
    let camera_json = ler(&pasta_cena, "camera.json");
    let camera_base: Camera = serde_json::from_value(camera_json.get("camera").cloned().unwrap_or(camera_json)).expect("camera");
    scene.camera = camera_base;

    let mut graph = FrameGraph::new(LARGURA, ALTURA).expect("GPU");
    println!("denoise_bench: adaptador = {} ({})", graph.adapter().name, graph.adapter().backend);

    let (m_off, p_off, r_off, png_antes) = rodar_orbita(&mut graph, &scene, camera_base, &settings, false);
    let (m_on, p_on, r_on, png_depois) = rodar_orbita(&mut graph, &scene, camera_base, &settings, true);
    let reducao_pct = if r_off > 1e-6 { (1.0 - r_on / r_off) * 100.0 } else { 0.0 };
    println!(
        "órbita 67%->720p | antes: med {m_off:.2} ms (p95 {p_off:.2}) ruido {r_off:.3} | depois (SVGF+SSR): med {m_on:.2} ms (p95 {p_on:.2}) ruido {r_on:.3} ({reducao_pct:+.1}% redução, delta {:+.2} ms)",
        m_on - m_off
    );

    // Repouso estágio 4 desliga SVGF automaticamente para convergência exata à captura.
    graph.set_denoise_override(None);
    graph.resize_with_render_scale(LARGURA, ALTURA, 100);
    let cfg = RefinoConfig::default();
    let cam_mid = camera_orbita(camera_base, QUADROS_ORBITA / 2);
    for k in 0..8 {
        let p = PlanoRepouso::para_estado(EstagioRepouso::RefinoCaptura, k, k, &cfg);
        let _ = graph
            .run_preview_frame_com_repouso(&scene, &cam_mid, &settings, Economia::CHEIO, &p)
            .expect("repouso");
        let _ = esperar_readback(&mut graph);
    }
    let p_last = PlanoRepouso::para_estado(EstagioRepouso::RefinoCaptura, 8, 8, &cfg);
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &cam_mid, &settings, Economia::CHEIO, &p_last)
        .expect("repouso fim");
    let png_repouso = esperar_readback(&mut graph);

    if let Some(dir) = &pasta_saida {
        write_png_atomic_srgb_overwriting(&dir.join("antes_orbita.png"), png_antes.width, png_antes.height, &png_antes.pixels).expect("png antes");
        write_png_atomic_srgb_overwriting(&dir.join("depois_orbita.png"), png_depois.width, png_depois.height, &png_depois.pixels).expect("png depois");
        write_png_atomic_srgb_overwriting(&dir.join("depois_repouso.png"), png_repouso.width, png_repouso.height, &png_repouso.pixels).expect("png repouso");
    }
}
