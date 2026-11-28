//! Banco de prova do refino em repouso (`G-repouso`, GPU real).
//!
//! Executa em uma cena exportada (`cena.json`, `settings.json`, `camera.json`):
//! 1. **Movimento (120 quadros)**: órbita contínua com resolução adaptativa (`0,5`) + orçamento W60
//!    a `1280×720` base (`640×360` em interação); mede mediana, p95 e FPS.
//! 2. **Repouso de 5 s**: para a câmera e avança a escada `0,25 s → 0,75 s → 1,5 s → 3 s → 5 s`,
//!    gravando `repouso_0250ms.png`, `repouso_1000ms.png`, `repouso_3000ms.png`, `repouso_5000ms.png`
//!    (e `movimento.png` / `captura.png`) e medindo a diferença média (MAE RGB 0..255) contra a
//!    captura still.
//! 3. **Retomada do movimento**: logo após um quadro pesado do estágio 4, volta a mexer a câmera no
//!    mesmo tique e mede o tempo até submeter o primeiro quadro interativo (sem esperar GPU).
//!
//! Uso (com o app fechado):
//! `cargo run --release -p render-service --example repouso_bench -- <pasta_cena> [pasta_saida]`

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_service::frame_graph::{FrameGraph, ReadbackFrame};
use render_service::orcamento::{mediana, p95};
use render_service::orcamento_quadro::{ControladorOrcamento, Economia};
use render_service::preview::header::Geometry;
use render_service::preview_render::{AdaptivePreview, PreviewKey};
use render_service::repouso::{EstagioRepouso, PlanoRepouso, RefinoConfig, RefinoRepouso};
use serde_json::Value;

const LARGURA: u32 = 1_280;
const ALTURA: u32 = 720;
const QUADROS_AQUECIMENTO: u32 = 30;
const QUADROS_MOVIMENTO: u32 = 120;
const PASSO_TICK_MS: u64 = 16;

fn ler(pasta: &Path, nome: &str) -> Value {
    let texto = std::fs::read_to_string(pasta.join(nome)).unwrap_or_else(|e| panic!("{nome}: {e}"));
    serde_json::from_str(&texto).unwrap_or_else(|e| panic!("{nome}: {e}"))
}

fn camera_oscilando(base: Camera, passo: u32, delta_rad: f32) -> Camera {
    let mut cam = base;
    let dx = cam.position.x - cam.target.x;
    let dy = cam.position.y - cam.target.y;
    // Oscila suavemente dentro da vista principal para comparar o mesmo enquadramento em todas as fases.
    let ang = (passo as f32 * 0.15).sin() * delta_rad;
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
        assert!(Instant::now() < limite, "timeout aguardando readback da prévia");
        std::thread::sleep(Duration::from_millis(1));
    }
}

fn esperar_seq(graph: &mut FrameGraph, seq_min: u64) -> ReadbackFrame {
    let limite = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(frame) = graph.poll_preview_readback().expect("poll_preview_readback") {
            if frame.seq >= seq_min {
                return frame;
            }
        }
        assert!(Instant::now() < limite, "timeout aguardando quadro seq >= {seq_min}");
        std::thread::sleep(Duration::from_millis(1));
    }
}

fn mae_rgb(a: &[u8], b: &[u8]) -> f64 {
    if a.len() != b.len() || a.is_empty() {
        return f64::NAN;
    }
    let mut soma = 0.0_f64;
    let mut canais = 0_u64;
    for (pa, pb) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
        for c in 0..3 {
            soma += (f64::from(pa[c]) - f64::from(pb[c])).abs();
            canais += 1;
        }
    }
    soma / canais.max(1) as f64
}

fn luminancia_media(pixels: &[u8]) -> f64 {
    let mut soma = 0.0_f64;
    for px in pixels.chunks_exact(4) {
        soma += 0.2126 * f64::from(px[0]) + 0.7152 * f64::from(px[1]) + 0.0722 * f64::from(px[2]);
    }
    soma / (pixels.len() / 4).max(1) as f64
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let pasta_cena = PathBuf::from(args.get(1).expect("uso: repouso_bench <pasta_cena> [pasta_saida]"));
    let pasta_saida = PathBuf::from(args.get(2).map_or("/tmp/repouso-bench", String::as_str));
    std::fs::create_dir_all(&pasta_saida).expect("criar pasta de saída");

    let cena = ler(&pasta_cena, "cena.json");
    let mut scene: SceneSnapshot = serde_json::from_value(cena["snapshot"].clone()).expect("snapshot");
    let settings_json = ler(&pasta_cena, "settings.json");
    let settings: RenderSettings = serde_json::from_value(settings_json.get("settings").cloned().unwrap_or(settings_json)).expect("settings");
    let camera_json = ler(&pasta_cena, "camera.json");
    let camera_base: Camera = serde_json::from_value(camera_json.get("camera").cloned().unwrap_or(camera_json)).expect("camera");
    scene.camera = camera_base;

    // 0. Referência still (QualityPlan::for_capture) no mesmo tamanho 1280x720.
    let mut graph_ref = FrameGraph::new(LARGURA, ALTURA).expect("GPU referência");
    println!("repouso_bench: adaptador = {} ({})", graph_ref.adapter().name, graph_ref.adapter().backend);
    let captura = graph_ref.run_capture_frame(&scene, &camera_base, &settings).expect("captura still");
    render_post::write_png_atomic_srgb_overwriting(&pasta_saida.join("captura.png"), captura.width, captura.height, &captura.pixels)
        .expect("salvar captura.png");
    println!(
        "captura still: {}x{}, lum={:.1}/255 ev={:?}",
        captura.width,
        captura.height,
        luminancia_media(&captura.pixels),
        captura.stats.exposure_ev
    );
    drop(graph_ref);

    // 1. Prévia em movimento (120 quadros com adaptativa + W60).
    let base_geo = Geometry::with_format(LARGURA, ALTURA, Geometry::preview_1080p().format, Geometry::preview_1080p().color_space).expect("geometria");
    let mut graph = FrameGraph::new(LARGURA, ALTURA).expect("GPU prévia");
    let mut adaptive = AdaptivePreview::new(base_geo);
    let mut orcamento = ControladorOrcamento::novo();
    let mut repouso = RefinoRepouso::novo();
    let cfg = RefinoConfig::from_quality(&settings.quality);

    let mut now_ms = 0_u64;
    let mut tamanho_atual = (LARGURA, ALTURA);
    let mut tempos_movimento = Vec::with_capacity(QUADROS_MOVIMENTO as usize);
    let mut cpu_movimento = Vec::with_capacity(QUADROS_MOVIMENTO as usize);
    let total_mov = QUADROS_AQUECIMENTO + QUADROS_MOVIMENTO;
    for i in 0..total_mov {
        now_ms += PASSO_TICK_MS;
        let cam = camera_oscilando(camera_base, i, 0.08);
        let key = PreviewKey {
            scene_revision: 1,
            camera_revision: i + 1,
            settings_revision: 1,
            overrides: 0,
        };
        let acao = repouso.observar(now_ms, i > 0, &cfg);
        assert_eq!(acao.estagio, EstagioRepouso::Movendo);
        let econ = orcamento.economia();
        adaptive.set_escala_cheia(econ.escala_adaptativa());
        let desejada = adaptive.observe(now_ms, key);
        if (desejada.width, desejada.height) != tamanho_atual {
            graph.resize(desejada.width, desejada.height);
            tamanho_atual = (desejada.width, desejada.height);
        }
        let t0 = Instant::now();
        let f_mov = graph
            .run_preview_frame_com_repouso(&scene, &cam, &settings, econ, &PlanoRepouso::inativo())
            .expect("quadro movimento");
        let ready = esperar_readback(&mut graph);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        let _ = orcamento.observar(now_ms, Some(ms), true);
        if i >= QUADROS_AQUECIMENTO {
            tempos_movimento.push(ms);
            cpu_movimento.push(f_mov.stats.cpu_ms);
        }
        if i + 1 == total_mov {
            render_post::write_png_atomic_srgb_overwriting(&pasta_saida.join("movimento.png"), ready.width, ready.height, &ready.pixels)
                .expect("salvar movimento.png");
            println!(
                "movimento último quadro ({}x{}): lum={:.1}/255",
                ready.width,
                ready.height,
                luminancia_media(&ready.pixels)
            );
        }
    }
    let med_mov = mediana(&tempos_movimento).expect("mediana");
    let med_cpu = mediana(&cpu_movimento).expect("mediana cpu");
    let p95_mov = p95(&tempos_movimento).expect("p95");
    println!(
        "(a) Movimento ({QUADROS_MOVIMENTO}q @ {}x{}): mediana={med_mov:.2} ms (cpu={med_cpu:.2} ms, {:.1} fps), p95={p95_mov:.2} ms",
        tamanho_atual.0,
        tamanho_atual.1,
        1000.0 / med_mov.max(0.01)
    );

    // 2. Parar a câmera por 5 s e registrar os marcos 0,25s / 1s / 3s / 5s.
    // Estabiliza a prévia normal na câmera-base antes do repouso (como um usuário olhando a cena).
    let marcos: [(u64, &str); 4] = [
        (250, "repouso_0250ms.png"),
        (1_000, "repouso_1000ms.png"),
        (3_000, "repouso_3000ms.png"),
        (5_000, "repouso_5000ms.png"),
    ];
    let cam_parada = camera_base;
    if tamanho_atual != (LARGURA, ALTURA) {
        graph.resize(LARGURA, ALTURA);
        tamanho_atual = (LARGURA, ALTURA);
    }
    let mut base_pixels: Option<Vec<u8>> = None;
    for _ in 0..60 {
        let _ = graph
            .run_preview_frame_com_repouso(&scene, &cam_parada, &settings, Economia::CHEIO, &PlanoRepouso::inativo())
            .expect("aquecimento pose parada");
        let ready = esperar_readback(&mut graph);
        if ready.width == LARGURA && ready.height == ALTURA {
            base_pixels = Some(ready.pixels);
        }
    }
    if let Some(ref px) = base_pixels {
        render_post::write_png_atomic_srgb_overwriting(&pasta_saida.join("previa_base.png"), LARGURA, ALTURA, px).expect("salvar previa_base.png");
        println!(
            "(b0) previa_base.png (prévia normal 1280x720): MAE_RGB={:.2}/255 lum={:.1}/255",
            mae_rgb(px, &captura.pixels),
            luminancia_media(px)
        );
    }

    let inicio_repouso_ms = now_ms + PASSO_TICK_MS;
    let _ = repouso.observar(inicio_repouso_ms, true, &cfg);
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &cam_parada, &settings, Economia::CHEIO, &PlanoRepouso::inativo())
        .expect("pose parada inicial");
    let _ = esperar_readback(&mut graph);

    let mut marco_idx = 0usize;
    for step in 1_u64..=320 {
        let decorrido_ms = step * PASSO_TICK_MS;
        let tick_ms = inicio_repouso_ms + decorrido_ms;
        let acao = repouso.observar(tick_ms, false, &cfg);
        let plano = acao.plano;
        if plano.forca_resolucao_cheia && tamanho_atual != (LARGURA, ALTURA) {
            graph.resize(LARGURA, ALTURA);
            tamanho_atual = (LARGURA, ALTURA);
        }
        let econ = plano.economia_override.unwrap_or(Economia::CHEIO);
        let frame = graph
            .run_preview_frame_com_repouso(&scene, &cam_parada, &settings, econ, &plano)
            .expect("quadro repouso");
        repouso.registrar_quadro_submetido();
        let ready = esperar_readback(&mut graph);

        while marco_idx < marcos.len() && decorrido_ms >= marcos[marco_idx].0 {
            let (alvo_ms, arquivo) = marcos[marco_idx];
            render_post::write_png_atomic_srgb_overwriting(&pasta_saida.join(arquivo), ready.width, ready.height, &ready.pixels).expect("salvar marco png");
            let mae = mae_rgb(&ready.pixels, &captura.pixels);
            let lum = luminancia_media(&ready.pixels);
            println!(
                "(b) {arquivo} (t={alvo_ms} ms, estagio={}, amostra={}, ev={:?}): MAE_RGB={mae:.2}/255 lum={lum:.1}/255",
                plano.estagio.nivel(),
                plano.amostra_indice,
                frame.stats.exposure_ev
            );
            marco_idx += 1;
        }
        if plano.concluido && marco_idx >= marcos.len() {
            break;
        }
    }

    // 3. Retomada de movimento imediata após um quadro caro de estágio 4 sem bloquear esperando GPU.
    let tick_estagio4 = inicio_repouso_ms + 5_500;
    let acao_est4 = repouso.observar(tick_estagio4, false, &cfg);
    assert_eq!(acao_est4.estagio, EstagioRepouso::RefinoCaptura);
    // Garante anel limpo e submete UM quadro pesado do estágio 4 em voo sem esperar terminar.
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &cam_parada, &settings, Economia::CHEIO, &acao_est4.plano)
        .expect("aquecer seq estagio 4");
    let seq_est4 = esperar_readback(&mut graph).seq;
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &cam_parada, &settings, Economia::CHEIO, &acao_est4.plano)
        .expect("quadro estagio 4 em voo");
    repouso.registrar_quadro_submetido();

    // No tique seguinte (16 ms), usuário gira a câmera: reseta no mesmo quadro e submete prévia leve.
    let tick_retomada = tick_estagio4 + PASSO_TICK_MS;
    let cam_retomada = camera_oscilando(camera_base, 1, 0.08);
    let acao_retomada = repouso.observar(tick_retomada, true, &cfg);
    assert_eq!(acao_retomada.estagio, EstagioRepouso::Movendo);
    assert!(acao_retomada.saiu_do_repouso);

    let key_retomada = PreviewKey {
        scene_revision: 1,
        camera_revision: total_mov + 2,
        settings_revision: 1,
        overrides: 0,
    };
    let desejada_retomada = adaptive.observe(tick_retomada, key_retomada);
    let t_poll = Instant::now();
    let _ = graph.poll_preview_readback().expect("poll não bloqueante");
    let poll_ms = t_poll.elapsed().as_secs_f64() * 1000.0;
    let t_resize = Instant::now();
    graph.resize(desejada_retomada.width, desejada_retomada.height);
    let resize_ms = t_resize.elapsed().as_secs_f64() * 1000.0;
    let t_submit = Instant::now();
    let econ_mov = orcamento.economia();
    let f1 = graph
        .run_preview_frame_com_repouso(&scene, &cam_retomada, &settings, econ_mov, &acao_retomada.plano)
        .expect("primeiro quadro retomada");
    let submit_ms = t_submit.elapsed().as_secs_f64() * 1000.0;
    let ready_ret = esperar_seq(&mut graph, seq_est4 + 2);
    let wall_retomada_ms = t_poll.elapsed().as_secs_f64() * 1000.0;
    let t_seg = Instant::now();
    let f2 = graph
        .run_preview_frame_com_repouso(&scene, &cam_retomada, &settings, econ_mov, &acao_retomada.plano)
        .expect("segundo quadro retomada");
    let _ = esperar_readback(&mut graph);
    let seg_ms = t_seg.elapsed().as_secs_f64() * 1000.0;
    let mut seq_mov = Vec::new();
    for k in 2_u32..12 {
        let cam_k = camera_oscilando(camera_base, k, 0.08);
        let t_k = Instant::now();
        let _ = graph
            .run_preview_frame_com_repouso(&scene, &cam_k, &settings, econ_mov, &acao_retomada.plano)
            .expect("quadro retomada k");
        let _ = esperar_readback(&mut graph);
        seq_mov.push(t_k.elapsed().as_secs_f64() * 1000.0);
    }
    let med_seq = mediana(&seq_mov).unwrap_or(seg_ms);
    println!(
        "(c) Retomada ({}x{}, economia={}): cpu_poll={poll_ms:.2} ms resize={resize_ms:.2} ms submit={submit_ms:.2} ms (f1.cpu={:.2}) wall_1o_mov={wall_retomada_ms:.2} ms (seq={}) | 2o_mov={seg_ms:.2} ms (f2.cpu={:.2}) | med_3..12={med_seq:.2} ms (ref={med_mov:.2} ms)",
        desejada_retomada.width,
        desejada_retomada.height,
        econ_mov.nivel(),
        f1.stats.cpu_ms,
        ready_ret.seq,
        f2.stats.cpu_ms,
    );
}
