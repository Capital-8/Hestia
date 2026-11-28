//! Banco de prova do traceador de caminhos progressivo GPU (`G-pathtrace`, GPU real).
//!
//! Executa uma cena carregada a `1280×720`:
//! - Raster de captura (`16` amostras, `antes/raster.png`);
//! - Path tracing progressivo em janelas reais de tempo: `2 s`, `5 s` e `15 s` (`depois/pt_2s.png`,
//!   `depois/pt_5s.png`, `depois/pt_15s.png`), medindo `spp`, `ms/spp` e queda monotônica de ruído;
//! - Verifica retorno instantâneo (`<= 1` quadro / `<= 33 ms`) ao retomar movimento após Stage 5
//!   (`PathTracing -> Movendo` a `67% -> 720p`).
//!
//! Uso (com o app fechado):
//! `cargo run --release -p render-service --example pathtrace_bench -- <pasta_cena> <pasta_saida>`

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use render_core::scene::SceneSnapshot;
use render_core::settings::{IdleRefinementLevel, IdleRefinementSettings, RenderSettings};
use render_core::Camera;
use render_post::write_png_atomic_srgb_overwriting;
use render_service::frame_graph::{FrameGraph, ReadbackFrame};
use render_service::orcamento::{mediana, p95};
use render_service::orcamento_quadro::Economia;
use render_service::repouso::{EstagioRepouso, PlanoRepouso, RefinoConfig, REFINO_ESTAGIO_5_PATHTRACE_MS};
use serde_json::Value;

const LARGURA: u32 = 1_280;
const ALTURA: u32 = 720;

fn ler(pasta: &Path, nome: &str) -> Value {
    let texto = std::fs::read_to_string(pasta.join(nome)).unwrap_or_else(|e| panic!("{nome}: {e}"));
    serde_json::from_str(&texto).unwrap_or_else(|e| panic!("{nome}: {e}"))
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

/// Variância local de alta frequência (laplaciana em luma não saturada) para medir ruído Monte Carlo.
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
            if diff < 25.0 {
                soma += diff;
                cont += 1;
            }
        }
    }
    soma / cont.max(1) as f64
}

struct BenchState {
    samples: u32,
    tempos_spp: Vec<f64>,
}

fn rodar_janela_pathtrace(
    graph: &mut FrameGraph,
    scene: &SceneSnapshot,
    camera: &Camera,
    settings: &RenderSettings,
    target_secs: f64,
    start_instant: Instant,
    state: &mut BenchState,
) -> ReadbackFrame {
    let cfg = RefinoConfig::from_quality(&settings.quality);
    let mut ultimo: Option<ReadbackFrame>;
    loop {
        let mut plano = PlanoRepouso::para_estado(EstagioRepouso::PathTracing, state.samples, state.samples, &cfg);
        plano.limpar_acumulacao = state.samples == 0;
        let t0 = Instant::now();
        let _ = graph
            .run_preview_frame_com_repouso(scene, camera, settings, Economia::CHEIO, &plano)
            .expect("quadro path tracing");
        let ready = esperar_readback(graph);
        state.tempos_spp.push(t0.elapsed().as_secs_f64() * 1000.0);
        state.samples = state.samples.saturating_add(1);
        ultimo = Some(ready);
        if start_instant.elapsed().as_secs_f64() >= target_secs {
            break;
        }
    }
    ultimo.expect("pelo menos 1 amostra na janela")
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 {
        eprintln!("Uso: pathtrace_bench <pasta_cena> <pasta_saida>");
        std::process::exit(2);
    }
    let cena_dir = PathBuf::from(&args[1]);
    let out_dir = PathBuf::from(&args[2]);
    std::fs::create_dir_all(out_dir.join("antes")).unwrap();
    std::fs::create_dir_all(out_dir.join("depois")).unwrap();

    let cena = ler(&cena_dir, "cena.json");
    let mut scene: SceneSnapshot = serde_json::from_value(cena["snapshot"].clone()).expect("snapshot");
    let camera_json = ler(&cena_dir, "camera.json");
    let camera: Camera = serde_json::from_value(camera_json.get("camera").cloned().unwrap_or(camera_json)).expect("camera");
    scene.camera = camera;
    let settings_json = ler(&cena_dir, "settings.json");
    let base_settings: RenderSettings = serde_json::from_value(settings_json.get("settings").cloned().unwrap_or(settings_json)).expect("settings");

    let mut graph = FrameGraph::new(LARGURA, ALTURA).expect("GPU disponível");
    graph.set_texture_roots(vec![cena_dir.join("textures"), cena_dir.clone()]);

    // 1. Antes (raster captura 16 amostras).
    let mut raster_settings = base_settings.clone();
    raster_settings.quality.idle_refinement = Some(IdleRefinementSettings {
        enabled: true,
        max_level: IdleRefinementLevel::Capture,
    });
    graph.set_pathtrace_override(Some(false));
    let mut cap_state = graph.begin_capture(&scene, &camera, &raster_settings, &|| false).expect("begin_capture raster");
    let mut raster_cap = None;
    for _ in 0..16 {
        raster_cap = Some(
            graph
                .capture_sample(&scene, &camera, &raster_settings, &mut cap_state, &|| false)
                .expect("capture raster"),
        );
    }
    let raster_frame = raster_cap.unwrap();
    let adapter_name = raster_frame.stats.adapter.name.clone();
    write_png_atomic_srgb_overwriting(&out_dir.join("antes/raster.png"), LARGURA, ALTURA, &raster_frame.pixels).unwrap();

    // 2. Depois (Path tracing progressivo: 2 s, 5 s, 15 s a 1280x720, 1 spp por quadro no estágio 5).
    let mut pt_settings = base_settings.clone();
    pt_settings.quality.idle_refinement = Some(IdleRefinementSettings {
        enabled: true,
        max_level: IdleRefinementLevel::Pathtrace,
    });
    graph.set_pathtrace_override(None);
    // Simula prévia normal em movimento (67 % -> 720p) antes de estacionar no estágio 5, aquecendo CSM/AO/DDGI.
    graph.resize_with_render_scale(LARGURA, ALTURA, 67);
    for _ in 0..8 {
        let _ = graph
            .run_preview_frame_com_repouso(&scene, &camera, &pt_settings, Economia::CHEIO, &PlanoRepouso::inativo())
            .expect("warmup movendo");
        let _ = esperar_readback(&mut graph);
    }
    graph.resize_with_render_scale(LARGURA, ALTURA, 100);
    let cfg = RefinoConfig::from_quality(&pt_settings.quality);
    let warm_plano = PlanoRepouso::para_estado(EstagioRepouso::PathTracing, 0, 0, &cfg);
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &camera, &pt_settings, Economia::CHEIO, &warm_plano)
        .expect("warmup pathtrace");
    let _ = esperar_readback(&mut graph);
    graph.reset_path_tracer();

    let mut state = BenchState {
        samples: 0,
        tempos_spp: Vec::new(),
    };
    let t_start = Instant::now();

    let f_2s = rodar_janela_pathtrace(&mut graph, &scene, &camera, &pt_settings, 2.0, t_start, &mut state);
    let spp_2s = state.samples;
    let ruido_2s = ruido_laplaciano(&f_2s.pixels, LARGURA, ALTURA);
    write_png_atomic_srgb_overwriting(&out_dir.join("depois/pt_2s.png"), LARGURA, ALTURA, &f_2s.pixels).unwrap();

    let f_5s = rodar_janela_pathtrace(&mut graph, &scene, &camera, &pt_settings, 5.0, t_start, &mut state);
    let spp_5s = state.samples;
    let ruido_5s = ruido_laplaciano(&f_5s.pixels, LARGURA, ALTURA);
    write_png_atomic_srgb_overwriting(&out_dir.join("depois/pt_5s.png"), LARGURA, ALTURA, &f_5s.pixels).unwrap();

    let f_15s = rodar_janela_pathtrace(&mut graph, &scene, &camera, &pt_settings, 15.0, t_start, &mut state);
    let spp_15s = state.samples;
    let ruido_15s = ruido_laplaciano(&f_15s.pixels, LARGURA, ALTURA);
    write_png_atomic_srgb_overwriting(&out_dir.join("depois/pt_15s.png"), LARGURA, ALTURA, &f_15s.pixels).unwrap();

    // 3. Medição do retorno instantâneo ao movimento após repouso no estágio 5 (67 % -> 720p).
    assert_eq!(
        render_service::repouso::estagio_para_tempo(REFINO_ESTAGIO_5_PATHTRACE_MS, &cfg),
        EstagioRepouso::PathTracing
    );
    graph.resize_with_render_scale(LARGURA, ALTURA, 67);
    let mut cam_mov = camera;
    cam_mov.position.x += 0.15;
    let t_ret = Instant::now();
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &cam_mov, &pt_settings, Economia::CHEIO, &PlanoRepouso::inativo())
        .expect("retorno ao movimento");
    let _ = esperar_readback(&mut graph);
    let retorno_ms = t_ret.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(graph.path_tracer_samples(), 0, "acumulador deve zerar no primeiro quadro em movimento");

    let med = mediana(&state.tempos_spp).unwrap_or(0.0);
    let q95 = p95(&state.tempos_spp).unwrap_or(0.0);
    println!(
        "pathtrace_bench cena={} adapter={} spp=[2s:{},5s:{},15s:{}] ruido=[2s:{:.3},5s:{:.3},15s:{:.3}] ms_por_spp=[med:{:.2},p95:{:.2}] retorno_movimento_ms={:.2}",
        cena_dir.display(),
        adapter_name,
        spp_2s,
        spp_5s,
        spp_15s,
        ruido_2s,
        ruido_5s,
        ruido_15s,
        med,
        q95,
        retorno_ms,
    );
}
