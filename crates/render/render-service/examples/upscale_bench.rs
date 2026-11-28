//! Banco de prova do upscaler temporal estilo FSR 2 (`G-upscale`, GPU real).
//!
//! Compara prévia em movimento com a câmera orbitando:
//! - Antes (100 % nativo e 50 % meia resolução W33a) em `1280×720` e `1920×1080`;
//! - Depois (escala interna de 67 % + reconstrução temporal FSR 2 + RCAS leve + 1 degrau acima
//!   em PCSS/AO/DDGI), relatando mediana, p95 e FPS, e gravando PNGs em movimento e em repouso.
//!
//! Uso (com o app fechado):
//! `cargo run --release -p render-service --example upscale_bench -- <pasta_cena> <pasta_saida>`

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_post::write_png_atomic_srgb_overwriting;
use render_service::frame_graph::{FrameGraph, ReadbackFrame};
use render_service::orcamento::{mediana, p95};
use render_service::orcamento_quadro::{ControladorOrcamento, Economia};
use render_service::repouso::PlanoRepouso;
use serde_json::Value;

const AQUECIMENTO: u32 = 60;
const QUADROS_MEDIDOS: u32 = 60;
const PASSO_TICK_MS: u64 = 16;

fn ler(pasta: &Path, nome: &str) -> Value {
    let texto = std::fs::read_to_string(pasta.join(nome)).unwrap_or_else(|e| panic!("{nome}: {e}"));
    serde_json::from_str(&texto).unwrap_or_else(|e| panic!("{nome}: {e}"))
}

fn camera_oscilando(base: Camera, passo: u32, delta_rad: f32) -> Camera {
    let mut cam = base;
    let dx = cam.position.x - cam.target.x;
    let dy = cam.position.y - cam.target.y;
    let ang = (passo as f32 * 0.14).sin() * delta_rad;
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

fn rodar_serie(
    graph: &mut FrameGraph,
    scene: &SceneSnapshot,
    camera_base: Camera,
    settings: &RenderSettings,
    size: (u32, u32),
    render_scale_pct: u32,
) -> (f64, f64, f64, ReadbackFrame) {
    let mut orcamento = ControladorOrcamento::novo();
    let mut now_ms = 0_u64;
    graph.resize_with_render_scale(size.0, size.1, render_scale_pct);
    for i in 0..8 {
        now_ms += PASSO_TICK_MS;
        let econ = orcamento.economia();
        let t0 = Instant::now();
        let _ = graph
            .run_preview_frame_com_repouso(scene, &camera_base, settings, econ, &PlanoRepouso::inativo())
            .expect("pré-aquecimento");
        let _ = esperar_readback(graph);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        let _ = orcamento.observar(now_ms, Some(ms), i > 0);
    }

    let mut tempos = Vec::with_capacity(QUADROS_MEDIDOS as usize);
    let mut tempos_pipe = Vec::with_capacity(QUADROS_MEDIDOS as usize);
    let mut ultimo = None;
    let total = AQUECIMENTO + QUADROS_MEDIDOS;
    for i in 0..total {
        let econ = orcamento.economia();
        let scaled_pct = if render_scale_pct < 100 {
            ((f64::from(render_scale_pct) * econ.escala_adaptativa()).round() as u32).clamp(50, 100)
        } else {
            render_scale_pct
        };
        graph.resize_with_render_scale(size.0, size.1, scaled_pct);
        let cam = camera_oscilando(camera_base, i, 0.08);
        let t0 = Instant::now();
        let _ = graph
            .run_preview_frame_com_repouso(scene, &cam, settings, econ, &PlanoRepouso::inativo())
            .expect("quadro movimento");
        let ready = esperar_readback(graph);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        now_ms += (ms.round() as u64).max(PASSO_TICK_MS);
        let _ = orcamento.observar(now_ms, Some(ms), true);
        if i >= AQUECIMENTO {
            tempos.push(ms);
            ultimo = Some(ready);
        }
    }
    // Mede também o ritmo real com anel assíncrono (como `PreviewRenderer`: poll N-1, submete N).
    let econ_final = orcamento.economia();
    let t_pipe = Instant::now();
    for i in 0..QUADROS_MEDIDOS {
        let _ = graph.poll_preview_readback().expect("poll");
        let cam = camera_oscilando(camera_base, total + i, 0.08);
        let t_f = Instant::now();
        let _ = graph
            .run_preview_frame_com_repouso(scene, &cam, settings, econ_final, &PlanoRepouso::inativo())
            .expect("pipelined");
        tempos_pipe.push(t_f.elapsed().as_secs_f64() * 1000.0);
    }
    let _ = esperar_readback(graph);
    let wall_pipe_ms = t_pipe.elapsed().as_secs_f64() * 1000.0 / f64::from(QUADROS_MEDIDOS);
    let med = mediana(&tempos).expect("mediana");
    let q95 = p95(&tempos).expect("p95");
    let fps = 1000.0 / med.max(1e-3);
    let pipe_fps = 1000.0 / wall_pipe_ms.max(1e-3);
    println!(
        "  [nivel={} render={}x{} display={}x{}] sync med {med:.2} ms ({fps:.1} fps) | pipe {wall_pipe_ms:.2} ms ({pipe_fps:.1} fps) | p95 {q95:.2} ms",
        orcamento.nivel(),
        graph.render_dimensions().0,
        graph.render_dimensions().1,
        size.0,
        size.1,
    );
    (med, q95, pipe_fps, ultimo.expect("último quadro"))
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let pasta_cena = PathBuf::from(args.get(1).expect("uso: upscale_bench <pasta_cena> [pasta_saida]"));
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

    let mut graph = FrameGraph::new(1_280, 720).expect("GPU");
    println!("upscale_bench: adaptador = {} ({})", graph.adapter().name, graph.adapter().backend);

    // 1. Baseline 50 % meia-resolução antiga (640×360 nativo W33a) e 100 % nativo (1280×720).
    let (m50_720, p50_720, f50_720, png_50_720) = rodar_serie(&mut graph, &scene, camera_base, &settings, (640, 360), 100);
    let (m100_720, p100_720, f100_720, png_100_720) = rodar_serie(&mut graph, &scene, camera_base, &settings, (1_280, 720), 100);
    let (m67_720, p67_720, f67_720, png_67_720) = rodar_serie(&mut graph, &scene, camera_base, &settings, (1_280, 720), 67);
    assert_eq!(graph.dimensions(), (1_280, 720));

    println!("720p | 50% (640x360 W33a): med {m50_720:.2} ms | p95 {p50_720:.2} ms | {f50_720:.1} fps");
    println!("720p | 100% nativo      : med {m100_720:.2} ms | p95 {p100_720:.2} ms | {f100_720:.1} fps");
    println!("720p | 67% upscale +1   : med {m67_720:.2} ms | p95 {p67_720:.2} ms | {f67_720:.1} fps");

    // 2. Full HD (1920×1080): 100 % vs 67 % upscale +1 (e nível 1 de orçamento caso passe de 14 ms).
    let (m100_1080, p100_1080, f100_1080, _) = rodar_serie(&mut graph, &scene, camera_base, &settings, (1_920, 1_080), 100);
    let (m67_1080, p67_1080, f67_1080, png_67_1080) = rodar_serie(&mut graph, &scene, camera_base, &settings, (1_920, 1_080), 67);
    assert_eq!(graph.dimensions(), (1_920, 1_080));

    println!("1080p | 100% nativo     : med {m100_1080:.2} ms | p95 {p100_1080:.2} ms | {f100_1080:.1} fps");
    println!("1080p | 67% upscale +1  : med {m67_1080:.2} ms | p95 {p67_1080:.2} ms | {f67_1080:.1} fps");

    // 3. Verifica retorno limpo a 100 % nativo em repouso.
    graph.resize_with_render_scale(1_280, 720, 100);
    assert_eq!(graph.render_dimensions(), (1_280, 720));
    let plano_rep = PlanoRepouso::para_estado(
        render_service::repouso::EstagioRepouso::ResolucaoCheia,
        4,
        4,
        &render_service::repouso::RefinoConfig::default(),
    );
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &camera_base, &settings, Economia::CHEIO, &plano_rep)
        .expect("repouso");
    let png_rep = esperar_readback(&mut graph);

    if let Some(dir) = &pasta_saida {
        write_png_atomic_srgb_overwriting(&dir.join("antes_720p_50pct.png"), png_50_720.width, png_50_720.height, &png_50_720.pixels).expect("png 50pct");
        write_png_atomic_srgb_overwriting(&dir.join("antes_720p_100pct.png"), png_100_720.width, png_100_720.height, &png_100_720.pixels).expect("png 100pct");
        write_png_atomic_srgb_overwriting(&dir.join("depois_720p_67pct.png"), png_67_720.width, png_67_720.height, &png_67_720.pixels).expect("png 67pct 720p");
        write_png_atomic_srgb_overwriting(&dir.join("depois_1080p_67pct.png"), png_67_1080.width, png_67_1080.height, &png_67_1080.pixels)
            .expect("png 67pct 1080p");
        write_png_atomic_srgb_overwriting(&dir.join("depois_repouso_720p_100pct.png"), png_rep.width, png_rep.height, &png_rep.pixels).expect("png repouso");
    }
}
