//! Renderiza uma cena exportada (pasta com `cena.json`, `settings.json`, `camera.json` — o mesmo
//! formato do exportador do banco de prova) como o app faria: prévia estabilizada (N quadros) e a
//! captura still. Grava `previa.png`, `captura.png` e imprime luminância e EV.
//! Uso: `cena_still <pasta> [--quadros 240] [--largura 1280 --altura 720] [--out <pasta>] [--prefix <nome>] [--preset draft|medium|high|ultra|capture] [--photo-preset] [--pathtrace] [--samples N] [--ai-denoise | --no-ai-denoise]`.

use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::{CaptureQuality, ColorLook, IdleRefinementLevel, IdleRefinementSettings, PhotoSettings, RenderSettings, ToneCurve};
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
    let has_flag = |flag: &str| args.iter().any(|a| a == flag);
    let str_arg = |nome: &str| -> Option<String> { args.iter().position(|a| a == nome).and_then(|i| args.get(i + 1)).cloned() };
    let valor = |nome: &str, padrao: u32| str_arg(nome).and_then(|v| v.parse().ok()).unwrap_or(padrao);
    let quadros = valor("--quadros", 240);
    let largura = valor("--largura", 1280);
    let altura = valor("--altura", 720);
    let out_dir = str_arg("--out").map(PathBuf::from).unwrap_or_else(|| pasta.clone());
    let prefix = str_arg("--prefix").unwrap_or_default();

    let cena = ler(&pasta, "cena.json");
    let mut scene: SceneSnapshot = serde_json::from_value(cena["snapshot"].clone()).expect("snapshot");
    let settings_json = ler(&pasta, "settings.json");
    let mut settings: RenderSettings = serde_json::from_value(settings_json.get("settings").cloned().unwrap_or(settings_json)).expect("settings");
    let camera_json = ler(&pasta, "camera.json");
    let camera: Camera = serde_json::from_value(camera_json.get("camera").cloned().unwrap_or(camera_json)).expect("camera");
    scene.camera = camera;

    if let Some(preset) = str_arg("--preset") {
        settings.quality.capture = match preset.as_str() {
            "draft" => CaptureQuality::Draft,
            "medium" => CaptureQuality::Medium,
            "high" => CaptureQuality::High,
            "ultra" => CaptureQuality::Ultra,
            "capture" => CaptureQuality::Capture,
            other => panic!("preset inválido: {other}"),
        };
    }
    if has_flag("--photo-preset") {
        settings.photo = Some(PhotoSettings {
            local_tonemap: 0.5,
            auto_white_balance: true,
            tone_curve: ToneCurve::Agx,
            color_look: ColorLook::Architectural,
            color_look_strength: 0.65,
            film_grain: 0.08,
            lens_flare: 0.15,
            chromatic_aberration: 0.12,
        });
    }
    if has_flag("--pathtrace") {
        settings.quality.idle_refinement = Some(IdleRefinementSettings {
            enabled: true,
            max_level: IdleRefinementLevel::Pathtrace,
        });
    }
    if has_flag("--ai-denoise") {
        settings.quality.ai_denoise = Some(true);
    } else if has_flag("--no-ai-denoise") {
        settings.quality.ai_denoise = Some(false);
    }

    let _ = std::fs::create_dir_all(&out_dir);
    let mut graph = FrameGraph::new(largura, altura).expect("GPU");
    let mut ultimo = None;
    for _ in 0..quadros {
        ultimo = Some(graph.run_frame(&scene, &scene.camera, &settings).expect("quadro da prévia"));
    }
    let previa = ultimo.expect("ao menos 1 quadro");
    let saida = |nome: &str, f: &render_service::frame_graph::Frame| {
        let filename = if prefix.is_empty() { nome.to_owned() } else { format!("{prefix}_{nome}") };
        let caminho = out_dir.join(filename);
        render_post::write_png_atomic_srgb_overwriting(&caminho, f.width, f.height, &f.pixels).expect("png");
        println!(
            "{nome}: lum={:.1}/255 ev={:?} -> {}",
            luminancia(&f.pixels),
            f.stats.exposure_ev,
            caminho.display()
        );
    };
    saida("previa.png", &previa);
    let cap_started = Instant::now();
    let captura = if let Some(samples) = str_arg("--samples").and_then(|v| v.parse::<u32>().ok()).filter(|&n| n > 0) {
        let prep_t0 = Instant::now();
        let mut state = graph.begin_capture(&scene, &scene.camera, &settings, &|| false).expect("begin_capture");
        let prepare_ms = prep_t0.elapsed().as_secs_f64() * 1000.0;
        let progressive = settings.quality.pathtrace_enabled();
        let mut sums: Vec<u32> = Vec::new();
        let mut last = None;
        let render_t0 = Instant::now();
        for _ in 0..samples {
            let f = graph.capture_sample(&scene, &scene.camera, &settings, &mut state, &|| false).expect("sample");
            if !progressive {
                if sums.is_empty() {
                    sums = vec![0; f.pixels.len()];
                }
                for (s, v) in sums.iter_mut().zip(&f.pixels) {
                    *s += u32::from(*v);
                }
            }
            last = Some(f);
        }
        let render_ms = render_t0.elapsed().as_secs_f64() * 1000.0;
        let mut frame = last.expect("sample");
        if !progressive && !sums.is_empty() {
            frame.pixels = sums.iter().map(|s| ((s * 2 + samples) / (2 * samples)) as u8).collect();
        }
        frame.stats.samples = samples;
        let oidn_t0 = Instant::now();
        let oidn_ms = if let Ok(Some(denoised)) = graph.finalize_still_with_ai_denoise(&settings, state.frozen_ev()) {
            frame.pixels = denoised;
            let ms = oidn_t0.elapsed().as_secs_f64() * 1000.0;
            frame.stats.oidn_ms = Some(ms);
            ms
        } else {
            0.0
        };
        let total_ms = cap_started.elapsed().as_secs_f64() * 1000.0;
        println!("tempos: prepare_ms={prepare_ms:.1} render_ms={render_ms:.1} oidn_ms={oidn_ms:.1} total_ms={total_ms:.1}");
        frame
    } else {
        let frame = graph.run_capture_frame(&scene, &scene.camera, &settings).expect("captura");
        let total_ms = cap_started.elapsed().as_secs_f64() * 1000.0;
        println!("tempos: total_ms={total_ms:.1} oidn_ms={:.1}", frame.stats.oidn_ms.unwrap_or(0.0));
        frame
    };
    saida("captura.png", &captura);
}
