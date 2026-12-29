//! Mede o uso real da GPU (`/sys/class/drm/card1/device/gpu_busy_percent`) e quadros/s nos estados da prévia:
//! 1) render visível convergindo
//! 2) render convergido (cena e câmera parados)
//! 3) aba fechada / inativa
//! 4) app minimizado / janela oculta

use render_core::Camera as CoreCamera;
use render_protocol::{Message, RenderSettings as WireSettings};
use render_service::preview_render::{PreviewInput, PreviewRenderer};
use render_service::scene_channel::SceneChannel;
use render_service::state::SceneState;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn ler(p: &std::path::Path, n: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(p.join(n)).unwrap()).unwrap()
}

fn gpu_busy_now() -> Option<u32> {
    std::fs::read_to_string("/sys/class/drm/card1/device/gpu_busy_percent")
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
}

// Passo de um roteiro de medição: cada parâmetro é um eixo independente do ensaio.
#[allow(clippy::too_many_arguments)]
fn measure_state(
    label: &str,
    secs: f64,
    tick_interval_ms: u64,
    cam_rev: u32,
    renderer: &mut PreviewRenderer,
    scene: &SceneState,
    camera: &CoreCamera,
    settings: &WireSettings,
    t0: Instant,
) -> u64 {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_sampler = Arc::clone(&stop);
    let sampler = std::thread::spawn(move || {
        let mut samples = Vec::new();
        while !stop_sampler.load(Ordering::Relaxed) {
            if let Some(v) = gpu_busy_now() {
                samples.push(v);
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        samples
    });

    let start = Instant::now();
    let r0 = renderer.rendered();
    let mut ticks = 0_u64;
    while start.elapsed().as_secs_f64() < secs {
        let now_ms = t0.elapsed().as_millis() as u64;
        let _ = renderer.tick(PreviewInput {
            now_ms,
            timestamp_ns: t0.elapsed().as_nanos() as u64,
            scene,
            camera,
            camera_revision: cam_rev,
            settings,
            settings_revision: 1,
            settings_class: None,
            overrides: 0,
        });
        ticks += 1;
        std::thread::sleep(Duration::from_millis(tick_interval_ms));
    }
    let r1 = renderer.rendered();
    let rendered_delta = r1.saturating_sub(r0);
    stop.store(true, Ordering::Relaxed);
    let mut samples = sampler.join().unwrap_or_default();
    samples.sort_unstable();
    let avg = if samples.is_empty() {
        0.0
    } else {
        samples.iter().map(|&v| f64::from(v)).sum::<f64>() / samples.len() as f64
    };
    let med = samples.get(samples.len() / 2).copied().unwrap_or(0);
    let max = samples.last().copied().unwrap_or(0);
    let min = samples.first().copied().unwrap_or(0);
    println!(
        "GPU_STATE name={label} secs={secs:.1} ticks={ticks} frames_rendered={rendered_delta} gpu_avg={avg:.1}% gpu_med={med}% gpu_min={min}% gpu_max={max}% converged={} paused={} n={}",
        renderer.is_converged(),
        renderer.is_paused(),
        samples.len()
    );
    rendered_delta
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let pasta = PathBuf::from(a.get(1).expect("uso: gpu_uso_probe PASTA"));
    let cena = ler(&pasta, "cena.json");
    let sj = ler(&pasta, "settings.json");
    let settings_val = sj.get("settings").cloned().unwrap_or(sj);
    let mut s_val = settings_val;
    s_val["atmosphere"]["clouds"]["style"] = json!("layered");
    let settings: WireSettings = serde_json::from_value(s_val).expect("settings");
    let camera: CoreCamera = if let Some(c) = cena.get("camera").filter(|v| !v.is_null()) {
        serde_json::from_value(c.clone()).expect("camera")
    } else {
        let cj = ler(&pasta, "camera.json");
        serde_json::from_value(cj.get("camera").cloned().unwrap_or(cj)).expect("camera.json")
    };

    let mut estado = SceneState::default();
    let mut canal = SceneChannel::desktop();
    let msg: Message = serde_json::from_value(json!({ "t": "scene.snapshot", "seq": 1, "snapshot": cena["snapshot"] })).expect("msg");
    canal.on_json(msg, &mut estado, 0).expect("apply scene");

    // Controle zero-submissao (10 s) ANTES de abrir qualquer contexto de GPU.
    {
        let mut samples = Vec::new();
        let ctrl_t0 = Instant::now();
        while ctrl_t0.elapsed().as_secs_f64() < 10.0 {
            if let Some(v) = gpu_busy_now() {
                samples.push(v);
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        samples.sort_unstable();
        let avg = if samples.is_empty() {
            0.0
        } else {
            samples.iter().map(|&v| f64::from(v)).sum::<f64>() / samples.len() as f64
        };
        let med = samples.get(samples.len() / 2).copied().unwrap_or(0);
        let max = samples.last().copied().unwrap_or(0);
        let min = samples.first().copied().unwrap_or(0);
        println!(
            "GPU_STATE name=controle_sem_app secs=10.0 ticks=0 frames_rendered=0 gpu_avg={avg:.1}% gpu_med={med}% gpu_min={min}% gpu_max={max}% converged=true paused=true n={}",
            samples.len()
        );
    }

    let mut renderer = PreviewRenderer::open().expect("PreviewRenderer::open");
    let t0 = Instant::now();

    // Estado 1: render visível convergindo (primeiros 4 s)
    measure_state("visivel_convergindo", 4.0, 16, 1, &mut renderer, &estado, &camera, &settings, t0);

    // Aguarda concluir o refino em repouso (máx. 20 s) + pequeno dreno da GPU
    let warm_t0 = Instant::now();
    let r_w0 = renderer.rendered();
    while !renderer.is_converged() && warm_t0.elapsed().as_secs_f64() < 20.0 {
        let now_ms = t0.elapsed().as_millis() as u64;
        let _ = renderer.tick(PreviewInput {
            now_ms,
            timestamp_ns: t0.elapsed().as_nanos() as u64,
            scene: &estado,
            camera: &camera,
            camera_revision: 1,
            settings: &settings,
            settings_revision: 1,
            settings_class: None,
            overrides: 0,
        });
        std::thread::sleep(Duration::from_millis(16));
    }
    // Drena leitura do último quadro submetido antes da medição em repouso.
    for _ in 0..20 {
        if !renderer.aguardando_leitura() {
            break;
        }
        let now_ms = t0.elapsed().as_millis() as u64;
        let _ = renderer.tick(PreviewInput {
            now_ms,
            timestamp_ns: t0.elapsed().as_nanos() as u64,
            scene: &estado,
            camera: &camera,
            camera_revision: 1,
            settings: &settings,
            settings_revision: 1,
            settings_class: None,
            overrides: 0,
        });
        std::thread::sleep(Duration::from_millis(25));
    }
    std::thread::sleep(Duration::from_millis(1000));
    let warm_frames = renderer.rendered().saturating_sub(r_w0);
    println!(
        "CONVERGE_WAIT elapsed_s={:.2} warm_frames={warm_frames} converged={} aguardando_leitura={}",
        warm_t0.elapsed().as_secs_f64(),
        renderer.is_converged(),
        renderer.aguardando_leitura()
    );

    // Estado 2: render convergido (cena/câmera paradas; laço da sessão continua chamando tick a ~60 Hz)
    measure_state("render_convergido", 10.0, 16, 1, &mut renderer, &estado, &camera, &settings, t0);

    // Estado 3: aba fechada / inativa (sessão envia render.preview.pause -> set_paused(true))
    renderer.set_paused(true);
    std::thread::sleep(Duration::from_millis(400));
    measure_state("aba_fechada_ou_inativa", 10.0, 30, 1, &mut renderer, &estado, &camera, &settings, t0);

    // Estado 4: app minimizado / janela oculta (mesmo estado pausado no renderer)
    measure_state("app_minimizado_ou_oculto", 10.0, 30, 1, &mut renderer, &estado, &camera, &settings, t0);

    // Verifica retomada instantânea ao voltar para a aba / mudar câmera
    renderer.set_paused(false);
    let resumed_frames = measure_state("retomada_apos_pausa", 1.0, 16, 2, &mut renderer, &estado, &camera, &settings, t0);
    assert!(resumed_frames >= 1, "retomada falhou ao gerar quadro");
}
