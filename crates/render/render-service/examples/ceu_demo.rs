//! Mede e grava o céu: quadros de prévia (tempo por quadro, PNG do último) e captura final opcional.
//! Uso: `ceu_demo PASTA --out prefixo [--w 1280 --h 720 --samples 16 --frames 60 --no-capture --no-oidn]`.

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_service::captura_blocos::TiledCaptureOptions;
use render_service::frame_graph::FrameGraph;
use serde_json::Value;
use std::path::PathBuf;
use std::time::Instant;

fn ler(p: &std::path::Path, n: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(p.join(n)).unwrap()).unwrap()
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let pasta = PathBuf::from(&a[1]);
    let s = |n: &str| a.iter().position(|x| x == n).and_then(|i| a.get(i + 1)).cloned();
    let w: u32 = s("--w").map(|v| v.parse().unwrap()).unwrap_or(1280);
    let h: u32 = s("--h").map(|v| v.parse().unwrap()).unwrap_or(720);
    let samples: u32 = s("--samples").map(|v| v.parse().unwrap()).unwrap_or(16);
    let frames: u32 = s("--frames").map(|v| v.parse().unwrap()).unwrap_or(60);
    let out = s("--out").unwrap();
    let ai = !a.iter().any(|x| x == "--no-oidn");
    let cena = ler(&pasta, "cena.json");
    let mut scene: SceneSnapshot = serde_json::from_value(cena["snapshot"].clone()).unwrap();
    let sj = ler(&pasta, "settings.json");
    let mut settings: RenderSettings = serde_json::from_value(sj.get("settings").cloned().unwrap()).unwrap();
    let cj = ler(&pasta, "camera.json");
    let camera: Camera = serde_json::from_value(cj.get("camera").cloned().unwrap()).unwrap();
    scene.camera = camera;
    settings.quality.ai_denoise = Some(ai);
    let mut graph = FrameGraph::new(w, h).expect("GPU");
    // Prévia: aquece e mede o tempo por quadro (run_frame é síncrono: devolve os pixels).
    let mut tempos = Vec::new();
    let mut last = None;
    // Espera as tabelas do céu e o ruído das nuvens (threads de segundo plano) antes de medir.
    let aquecer: u64 = s("--warm-ms").map(|v| v.parse().unwrap()).unwrap_or(6000);
    let t_warm = Instant::now();
    while (t_warm.elapsed().as_millis() as u64) < aquecer {
        let _ = graph.run_frame(&scene, &scene.camera, &settings).unwrap();
    }
    let orbit: f64 = s("--orbit").map(|v| v.parse().unwrap()).unwrap_or(0.0);
    let cam0 = scene.camera.clone();
    for i in 0..frames {
        let t = Instant::now();
        let mut cam = cam0.clone();
        if orbit != 0.0 {
            let a = ((i as f64) * orbit.to_radians()) as f32;
            let (dx, dy) = (cam.target.x - cam.position.x, cam.target.y - cam.position.y);
            cam.target.x = cam.position.x + dx * a.cos() - dy * a.sin();
            cam.target.y = cam.position.y + dx * a.sin() + dy * a.cos();
        }
        last = Some(graph.run_frame(&scene, &cam, &settings).unwrap());
        if i >= frames / 2 {
            tempos.push(t.elapsed().as_secs_f64() * 1000.0);
        }
    }
    tempos.sort_by(|x, y| x.partial_cmp(y).unwrap());
    if !tempos.is_empty() {
        let med = tempos[tempos.len() / 2];
        let media: f64 = tempos.iter().sum::<f64>() / tempos.len() as f64;
        println!(
            "previa_ms mediana={med:.2} media={media:.2} min={:.2} max={:.2} n={}",
            tempos[0],
            tempos[tempos.len() - 1],
            tempos.len()
        );
    }
    let f = last.unwrap();
    let png = render_post::encode_png_srgb_with_alpha(f.width, f.height, &f.pixels, true).unwrap();
    std::fs::write(format!("{out}_previa.png"), &png).unwrap();
    if a.iter().any(|x| x == "--no-capture") {
        return;
    }
    let base = render_service::captura_blocos::QuadroBase {
        width: f.width,
        height: f.height,
        pixels: f.pixels,
    };
    let t1 = Instant::now();
    let live = render_service::job::LiveOutput::default();
    let mut prog = |_d: u32, _t: u32| {};
    let mut opts = TiledCaptureOptions {
        target_w: w,
        target_h: h,
        explicit_samples: Some(samples),
        live: None,
        cancel: &|| false,
        stop: &|| false,
        deadline_at: None,
        on_progress: &mut prog,
        run_final_oidn: true,
        base: Some(&base),
    };
    let _ = &live;
    let r = graph.run_tiled_capture(&scene, &scene.camera, &settings, &mut opts).expect("tiled");
    let cap_ms = t1.elapsed().as_secs_f64() * 1000.0;
    let f = r.frame;
    let png = render_post::encode_png_srgb_with_alpha(f.width, f.height, &f.pixels, true).unwrap();
    std::fs::write(format!("{out}_captura.png"), &png).unwrap();
    println!("captura_ms={cap_ms:.0} samples={} adapter={:?}", f.stats.samples, f.stats.adapter);
}
