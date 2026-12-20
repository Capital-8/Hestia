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

    // 0. Primeiro aquece prévia em movimento + pose parada base para capturar o EV real da W65.
    let base_geo = Geometry::with_format(LARGURA, ALTURA, Geometry::preview_1080p().format, Geometry::preview_1080p().color_space).expect("geometria");
    let mut graph = FrameGraph::new(LARGURA, ALTURA).expect("GPU prévia");
    println!("repouso_bench: adaptador = {} ({})", graph.adapter().name, graph.adapter().backend);
    let mut adaptive = AdaptivePreview::new(base_geo);
    let mut orcamento = ControladorOrcamento::novo();
    let mut repouso = RefinoRepouso::novo();
    let cfg = RefinoConfig::from_quality(&settings.quality);

    // Aquece 60 quadros na pose base para estabilizar nuvens/DDGI/EV antes do comparativo W65.
    for _ in 0..60 {
        let _ = graph
            .run_preview_frame_com_repouso(&scene, &camera_base, &settings, Economia::CHEIO, &PlanoRepouso::inativo())
            .expect("aquecimento inicial EV");
        let _ = esperar_readback(&mut graph);
    }

    // 1. Prévia em movimento (120 quadros com adaptativa + W60).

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
            materials_revision: 0,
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
    }
    // Referência still W65 no instante em que a prévia para (testando também no mesmo grafo depois de convergir).
    let preview_ev = graph.preview_exposure_ev();
    let preview_clouds = graph.cloud_preview_snapshot();
    let mut graph_ref = FrameGraph::new(LARGURA, ALTURA).expect("GPU referência");
    graph_ref.set_capture_exposure_ev(preview_ev);
    graph_ref.set_capture_cloud_snapshot(preview_clouds);
    let t_cold_cap = Instant::now();
    let captura_pre = graph_ref.run_capture_frame(&scene, &cam_parada, &settings).expect("captura still");
    let cold_cap_ms = t_cold_cap.elapsed().as_secs_f64() * 1000.0;
    println!(
        "captura still fria inicial ({cold_cap_ms:.1} ms): {}x{}, lum={:.1}/255 ev={:?} (previa_ev={preview_ev:?})",
        captura_pre.width,
        captura_pre.height,
        luminancia_media(&captura_pre.pixels),
        captura_pre.stats.exposure_ev
    );

    let inicio_repouso_ms = now_ms + PASSO_TICK_MS;
    let _ = repouso.observar(inicio_repouso_ms, true, &cfg);
    let _ = graph
        .run_preview_frame_com_repouso(&scene, &cam_parada, &settings, Economia::CHEIO, &PlanoRepouso::inativo())
        .expect("pose parada inicial");
    let _ = esperar_readback(&mut graph);

    struct MarcoSalvo {
        alvo_ms: u64,
        arquivo: &'static str,
        estagio: u8,
        amostra: u32,
        ev: Option<f64>,
        frame_ms: f64,
        pixels: Vec<u8>,
    }
    let mut marco_idx = 0usize;
    let mut ultimo_estagio4_pixels: Option<Vec<u8>> = None;
    let mut ultimo_estagio4_amostras = 0_u32;
    let mut marcos_salvos: Vec<MarcoSalvo> = Vec::new();
    let mut ultimo_ready: Option<ReadbackFrame> = None;
    let mut ultimo_frame_ms = 0.0_f64;
    let mut ultima_ev: Option<f64> = None;
    let mut stage4_frame_ms = Vec::new();
    for step in 1_u64..=320 {
        let decorrido_ms = step * PASSO_TICK_MS;
        let tick_ms = inicio_repouso_ms + decorrido_ms;
        let acao = repouso.observar(tick_ms, false, &cfg);
        let plano = acao.plano;
        if plano.forca_resolucao_cheia && tamanho_atual != (LARGURA, ALTURA) {
            graph.resize(LARGURA, ALTURA);
            tamanho_atual = (LARGURA, ALTURA);
        }
        if !plano.concluido {
            let econ = plano.economia_override.unwrap_or(Economia::CHEIO);
            let t_f = Instant::now();
            let frame = graph
                .run_preview_frame_com_repouso(&scene, &cam_parada, &settings, econ, &plano)
                .expect("quadro repouso");
            repouso.registrar_quadro_submetido();
            let ready = esperar_readback(&mut graph);
            let frame_ms = t_f.elapsed().as_secs_f64() * 1000.0;
            ultimo_frame_ms = frame_ms;
            ultima_ev = frame.stats.exposure_ev;
            if plano.estagio == EstagioRepouso::RefinoCaptura {
                stage4_frame_ms.push(frame_ms);
                ultimo_estagio4_pixels = Some(ready.pixels.clone());
                ultimo_estagio4_amostras = plano.amostra_indice.saturating_add(1);
            }
            ultimo_ready = Some(ready);
        }

        while marco_idx < marcos.len() && decorrido_ms >= marcos[marco_idx].0 {
            if let Some(ref ready) = ultimo_ready {
                let (alvo_ms, arquivo) = marcos[marco_idx];
                render_post::write_png_atomic_srgb_overwriting(&pasta_saida.join(arquivo), ready.width, ready.height, &ready.pixels).expect("salvar marco png");
                marcos_salvos.push(MarcoSalvo {
                    alvo_ms,
                    arquivo,
                    estagio: plano.estagio.nivel(),
                    amostra: ultimo_estagio4_amostras.max(plano.amostra_indice),
                    ev: ultima_ev,
                    frame_ms: ultimo_frame_ms,
                    pixels: ready.pixels.clone(),
                });
            }
            marco_idx += 1;
        }
        if plano.concluido && marco_idx >= marcos.len() {
            break;
        }
    }
    if let Some(med_s4) = mediana(&stage4_frame_ms) {
        println!(
            "(b+) Estágio 4 frame_ms mediana={med_s4:.2} ms (razão sobre movimento={:.2}x)",
            med_s4 / med_mov.max(0.01)
        );
    }

    // Referência canônica do clique em Capturar (G-repouso-2): mesmo grafo quente (DDGI/nuvens/EV já
    // convergidos no repouso), como ocorre no app via `CaptureHandoff`; também registra `captura_fria`.
    let clouds_pos_repouso = graph.cloud_preview_snapshot();
    let ev_pos_repouso = graph.preview_exposure_ev();
    graph.set_capture_exposure_ev(ev_pos_repouso);
    graph.set_capture_cloud_snapshot(clouds_pos_repouso);
    let cap_plan = render_core::QualityPlan::for_capture(&settings);
    let clouds_warm = graph.is_cloud_cache_warm(&settings, &cap_plan);
    let t_same = Instant::now();
    let captura = graph
        .run_capture_frame(&scene, &cam_parada, &settings)
        .expect("captura ref no instante do clique");
    let cap_same_ms = t_same.elapsed().as_secs_f64() * 1000.0;
    render_post::write_png_atomic_srgb_overwriting(&pasta_saida.join("captura.png"), captura.width, captura.height, &captura.pixels)
        .expect("salvar captura.png");
    println!(
        "captura still no clique ({cap_same_ms:.1} ms, clouds_warm={clouds_warm}): lum={:.1}/255 ev={:?} | mae_vs_fria_inicial={:.2}/255",
        luminancia_media(&captura.pixels),
        captura.stats.exposure_ev,
        mae_rgb(&captura.pixels, &captura_pre.pixels),
    );
    drop(graph_ref);

    if let Some(ref px) = base_pixels {
        println!(
            "(b0) previa_base.png (prévia normal 1280x720): MAE_RGB={:.2}/255 lum={:.1}/255",
            mae_rgb(px, &captura.pixels),
            luminancia_media(px)
        );
    }
    for marco in &marcos_salvos {
        let mae = mae_rgb(&marco.pixels, &captura.pixels);
        let lum = luminancia_media(&marco.pixels);
        println!(
            "(b) {} (t={} ms, estagio={}, amostra={}, ev={:?}, frame_ms={:.2}): MAE_RGB={mae:.2}/255 lum={lum:.1}/255",
            marco.arquivo, marco.alvo_ms, marco.estagio, marco.amostra, marco.ev, marco.frame_ms
        );
    }

    // 3. Captura instantânea direto do repouso convergido (cenário real do usuário clicando Capturar enquanto está parado).
    use render_service::job::{
        still::{CaptureControl, CaptureHandoff, CaptureSeed, CaptureTarget, GpuStillRenderer, StillRenderer},
        CancelToken, LiveOutput, StopToken,
    };
    let seed_pixels = ultimo_estagio4_pixels.unwrap_or_else(|| vec![0; (LARGURA as usize) * (ALTURA as usize) * 4]);
    let seed = CaptureSeed {
        width: LARGURA,
        height: ALTURA,
        samples: ultimo_estagio4_amostras.max(1),
        pixels: seed_pixels,
    };
    let cancel = CancelToken::new();
    let stop = StopToken::new();
    let live = LiveOutput::default();
    let t_d1 = Instant::now();
    let mut first_sample_d1 = None;
    let mut on_sample_d1 = |tick: render_service::job::still::CaptureTick| {
        if first_sample_d1.is_none() && tick.samples_done >= 1 {
            first_sample_d1 = Some(t_d1.elapsed().as_secs_f64() * 1000.0);
        }
    };
    let mut renderer = GpuStillRenderer::new_with_handoff(
        clouds_pos_repouso,
        ev_pos_repouso,
        Some(CaptureHandoff {
            graph: Some(graph),
            seed: Some(seed),
            base: None,
        }),
        None,
    );
    let mut ctrl_d1 = CaptureControl {
        target: CaptureTarget::Fixed(64),
        cancel: &cancel,
        stop: &stop,
        deadline_at: None,
        live: &live,
        on_sample: &mut on_sample_d1,
        on_prepare: &mut |_| {},
        checkpoint: None,
    };
    let res_d1 = renderer
        .render_capture(LARGURA, ALTURA, &scene, &cam_parada, &settings, &mut ctrl_d1)
        .expect("captura d1");
    let total_d1_ms = t_d1.elapsed().as_secs_f64() * 1000.0;
    println!(
        "(d1) Captura quente mesma res ({}x{}, 64a): 1a_amostra={:.1} ms, total={total_d1_ms:.1} ms, mae={:.2}/255",
        res_d1.width,
        res_d1.height,
        first_sample_d1.unwrap_or(total_d1_ms),
        mae_rgb(&res_d1.pixels, &captura.pixels)
    );
    let (w_4k, h_4k) = (3_840, 2_160);
    let warm_graph = renderer.take_graph();
    let mut renderer_4k = GpuStillRenderer::new_with_handoff(
        clouds_pos_repouso,
        ev_pos_repouso,
        Some(CaptureHandoff {
            graph: warm_graph,
            seed: None,
            base: None,
        }),
        None,
    );
    let t_d2 = Instant::now();
    let mut first_sample_d2 = None;
    let mut on_sample_d2 = |tick: render_service::job::still::CaptureTick| {
        if first_sample_d2.is_none() && tick.samples_done >= 1 {
            first_sample_d2 = Some(t_d2.elapsed().as_secs_f64() * 1000.0);
        }
    };
    let mut ctrl_d2 = CaptureControl {
        target: CaptureTarget::Fixed(4),
        cancel: &cancel,
        stop: &stop,
        deadline_at: None,
        live: &live,
        on_sample: &mut on_sample_d2,
        on_prepare: &mut |_| {},
        checkpoint: None,
    };
    let _ = renderer_4k
        .render_capture(w_4k, h_4k, &scene, &cam_parada, &settings, &mut ctrl_d2)
        .expect("captura 4K quente");
    let four_ms = t_d2.elapsed().as_secs_f64() * 1000.0;
    let first_4k_ms = first_sample_d2.unwrap_or(four_ms);
    let est_64_4k_ms = first_4k_ms + (four_ms - first_4k_ms) * (63.0 / 3.0);
    println!(
        "(d2) Captura quente 4K ({}x{}): clique->1a_amostra={first_4k_ms:.1} ms, 4a={four_ms:.1} ms, est_64a={est_64_4k_ms:.0} ms",
        w_4k, h_4k
    );
    let mut graph = renderer_4k.take_graph().expect("devolve grafo quente");
    graph.resize(LARGURA, ALTURA);

    // 4. Retomada de movimento imediata após um quadro caro de estágio 4 sem bloquear esperando GPU.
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
        materials_revision: 0,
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
