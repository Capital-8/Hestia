//! Binário de bancada e renderização do pacote vegetação 0.3.0.
//!
//! Aceita um arquivo JSON (`SceneSnapshot` puro ou envelope `{ "snapshot": ..., "settings": ..., "camera": ... }`),
//! configura iluminação (`sun` | `overcast` | `sunset` | `night`), câmera (`--cam` / `--target`),
//! dispara captura (`run_tiled_capture`) ou prévia (`--preview --frames N`) e grava o frame em PPM (`P6`).

use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::{Camera, Vec3};
use render_service::captura_blocos::TiledCaptureOptions;
use render_service::frame_graph::FrameGraph;
use render_service::textures::texture_roots_from_env;

struct Args {
    scene: PathBuf,
    out: PathBuf,
    width: u32,
    height: u32,
    sky: String,
    cam: Option<[f32; 3]>,
    target: Option<[f32; 3]>,
    fov_deg: Option<f32>,
    samples: Option<u32>,
    preview: bool,
    frames: u32,
    time_of_day: Option<f64>,
    settings_path: Option<PathBuf>,
}

fn parse_vec3(raw: &str) -> Option<[f32; 3]> {
    let parts: Vec<&str> = raw.split(',').collect();
    if parts.len() != 3 {
        return None;
    }
    Some([
        parts[0].trim().parse().ok()?,
        parts[1].trim().parse().ok()?,
        parts[2].trim().parse().ok()?,
    ])
}

fn parse_args() -> Result<Args, String> {
    let mut it = std::env::args().skip(1);
    let mut args = Args {
        scene: PathBuf::new(),
        out: PathBuf::from("/tmp/veg_out.ppm"),
        width: 1280,
        height: 720,
        sky: "sun".to_owned(),
        cam: None,
        target: None,
        fov_deg: None,
        samples: None,
        preview: false,
        frames: 8,
        time_of_day: None,
        settings_path: None,
    };
    while let Some(k) = it.next() {
        let next = |flag: &str, it: &mut std::iter::Skip<std::env::Args>| -> Result<String, String> {
            it.next().ok_or_else(|| format!("falta valor após {flag}"))
        };
        match k.as_str() {
            "--scene" => args.scene = PathBuf::from(next("--scene", &mut it)?),
            "--out" => args.out = PathBuf::from(next("--out", &mut it)?),
            "--width" => args.width = next("--width", &mut it)?.parse().map_err(|e| format!("width: {e}"))?,
            "--height" => args.height = next("--height", &mut it)?.parse().map_err(|e| format!("height: {e}"))?,
            "--sky" => args.sky = next("--sky", &mut it)?,
            "--cam" => {
                let s = next("--cam", &mut it)?;
                args.cam = Some(parse_vec3(&s).ok_or_else(|| format!("cam inválida: {s}"))?);
            }
            "--target" => {
                let s = next("--target", &mut it)?;
                args.target = Some(parse_vec3(&s).ok_or_else(|| format!("target inválido: {s}"))?);
            }
            "--fov" => args.fov_deg = Some(next("--fov", &mut it)?.parse().map_err(|e| format!("fov: {e}"))?),
            "--samples" => args.samples = Some(next("--samples", &mut it)?.parse().map_err(|e| format!("samples: {e}"))?),
            "--preview" => args.preview = true,
            "--frames" => args.frames = next("--frames", &mut it)?.parse().map_err(|e| format!("frames: {e}"))?,
            "--time" => args.time_of_day = Some(next("--time", &mut it)?.parse().map_err(|e| format!("time: {e}"))?),
            "--settings" => args.settings_path = Some(PathBuf::from(next("--settings", &mut it)?)),
            other => return Err(format!("argumento desconhecido: {other}")),
        }
    }
    if args.scene.as_os_str().is_empty() {
        return Err("--scene é obrigatório".to_owned());
    }
    Ok(args)
}

fn default_settings(sky_preset: &str, time_override: Option<f64>) -> RenderSettings {
    let raw = include_str!("../../../../../tests/render/contract/fixtures/settings.default.json");
    let mut s = RenderSettings::from_json_str(raw).expect("settings.default.json válido");
    s.atmosphere.grade.bloom = 0.0;
    s.atmosphere.clouds.style = Some("layered".to_owned());
    s.atmosphere.clouds.haze = Some(0.2);
    s.atmosphere.clouds.sky_boost = Some(0.3);
    s.shadows.enabled = true;
    match sky_preset {
        "overcast" => {
            s.atmosphere.clouds.preset = Some("overcast".to_owned());
            s.atmosphere.clouds.density = 0.93;
            s.atmosphere.clouds.variety = 0.30;
            s.atmosphere.clouds.cirrus = 0.10;
            s.atmosphere.clouds.altocumulus = Some(0.50);
            s.atmosphere.time_of_day = 11.5;
            s.shadows.sharpness = 0.12;
        }
        "sunset" => {
            s.atmosphere.clouds.preset = Some("partly".to_owned());
            s.atmosphere.clouds.density = 0.35;
            s.atmosphere.clouds.variety = 0.50;
            s.atmosphere.clouds.cirrus = 0.25;
            s.atmosphere.clouds.altocumulus = Some(0.20);
            s.atmosphere.time_of_day = 17.85;
        }
        "night" => {
            s.atmosphere.clouds.preset = Some("few".to_owned());
            s.atmosphere.clouds.density = 0.15;
            s.atmosphere.clouds.altocumulus = Some(0.0);
            s.atmosphere.time_of_day = 21.5;
        }
        _ => {
            // Céu padrão do programa (`few`: cúmulos em camadas, sem placas recortadas).
            s.atmosphere.clouds.preset = Some("few".to_owned());
            s.atmosphere.clouds.density = 0.25;
            s.atmosphere.clouds.variety = 0.45;
            s.atmosphere.clouds.cirrus = 0.15;
            s.atmosphere.clouds.altocumulus = Some(0.0);
            s.atmosphere.time_of_day = 15.2;
        }
    }
    if let Some(t) = time_override {
        s.atmosphere.time_of_day = t;
    }
    s
}

fn write_ppm(path: &PathBuf, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("mkdir: {e}"))?;
    }
    let mut buf = format!("P6\n{width} {height}\n255\n").into_bytes();
    buf.reserve((width * height * 3) as usize);
    for px in rgba.chunks_exact(4) {
        buf.push(px[0]);
        buf.push(px[1]);
        buf.push(px[2]);
    }
    std::fs::write(path, &buf).map_err(|e| format!("write ppm: {e}"))
}

fn main() {
    if let Err(err) = run() {
        eprintln!("veg_studio erro: {err}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let args = parse_args()?;
    let raw = std::fs::read_to_string(&args.scene).map_err(|e| format!("lendo cena {:?}: {e}", args.scene))?;
    let val: serde_json::Value = serde_json::from_str(&raw).map_err(|e| format!("json cena: {e}"))?;
    let snapshot: SceneSnapshot = if val.get("snapshot").is_some() {
        serde_json::from_value(val["snapshot"].clone()).map_err(|e| format!("snapshot: {e}"))?
    } else {
        serde_json::from_value(val.clone()).map_err(|e| format!("snapshot: {e}"))?
    };

    let mut settings = if let Some(sp) = &args.settings_path {
        let sr = std::fs::read_to_string(sp).map_err(|e| format!("settings: {e}"))?;
        RenderSettings::from_json_str(&sr).map_err(|e| format!("parse settings: {e}"))?
    } else if val.get("settings").is_some() && !val["settings"].is_null() {
        serde_json::from_value(val["settings"].clone()).map_err(|e| format!("settings do envelope: {e}"))?
    } else {
        default_settings(&args.sky, args.time_of_day)
    };
    if args.time_of_day.is_some() {
        settings.atmosphere.time_of_day = args.time_of_day.expect("some");
    }

    let mut camera = if val.get("camera").is_some() && !val["camera"].is_null() {
        serde_json::from_value::<Camera>(val["camera"].clone()).unwrap_or(snapshot.camera)
    } else {
        snapshot.camera
    };
    if let (Some(pos), Some(tgt)) = (args.cam, args.target) {
        camera = Camera::look_at(
            Vec3::new(pos[0], pos[1], pos[2]),
            Vec3::new(tgt[0], tgt[1], tgt[2]),
            Vec3::new(0.0, 0.0, 1.0),
        );
    } else if let Some(pos) = args.cam {
        camera = Camera::look_at(
            Vec3::new(pos[0], pos[1], pos[2]),
            camera.target,
            Vec3::new(0.0, 0.0, 1.0),
        );
    }
    if let Some(fov) = args.fov_deg {
        camera.fov_y = fov.to_radians();
    }

    let mut graph = FrameGraph::new(args.width, args.height).map_err(|e| format!("FrameGraph::new: {e:?}"))?;
    let roots = texture_roots_from_env();
    eprintln!("veg_studio: adapter={}, texture_roots={roots:?}", graph.adapter().name);
    graph.set_texture_roots(roots);

    if args.preview {
        // Aquece o cache de cena/texturas no quadro 0
        let _ = graph
            .run_preview_frame(&snapshot, &camera, &settings)
            .map_err(|e| format!("warmup frame: {e:?}"))?;
        let _ = graph.aguardar_gpu();
        let mut frame_ms = Vec::new();
        let mut last = None;
        let n = args.frames.max(1);
        for i in 0..n {
            // Move câmera levemente (+/- 1cm) para simular interação em movimento
            let mut c = camera;
            c.position.x += ((i as f32) * 0.05).sin() * 0.08;
            let t0 = Instant::now();
            let fr = graph
                .run_preview_frame(&snapshot, &c, &settings)
                .map_err(|e| format!("preview frame {i}: {e:?}"))?;
            let _ = graph.aguardar_gpu();
            frame_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
            last = Some(fr);
        }
        let avg = frame_ms.iter().sum::<f64>() / frame_ms.len() as f64;
        eprintln!("veg_studio PREVIEW ({} frames): avg={:.2} ms ({:?})", n, avg, frame_ms);
        let fr = last.expect("ao menos 1 frame");
        write_ppm(&args.out, fr.width, fr.height, &fr.pixels)?;
        return Ok(());
    }

    // Pré-aquecimento de exposição/BVH antes da captura still
    let _ = graph
        .run_preview_frame(&snapshot, &camera, &settings)
        .map_err(|e| format!("prewarm: {e:?}"))?;
    let _ = graph.aguardar_gpu();

    let t0 = Instant::now();
    let cancel = || false;
    let stop = || false;
    let mut on_progress = |_done: u32, _total: u32| {};
    let mut opts = TiledCaptureOptions {
        target_w: args.width,
        target_h: args.height,
        explicit_samples: args.samples,
        live: None,
        cancel: &cancel,
        stop: &stop,
        deadline_at: None,
        on_progress: &mut on_progress,
        run_final_oidn: true,
        base: None,
    };
    let res = graph
        .run_tiled_capture(&snapshot, &camera, &settings, &mut opts)
        .map_err(|e| format!("capture: {e:?}"))?;
    let dt_s = t0.elapsed().as_secs_f64();
    eprintln!(
        "veg_studio CAPTURE {}x{} sky={} samples={} time={:.2}s warnings={}",
        res.frame.width,
        res.frame.height,
        args.sky,
        res.frame.stats.samples,
        dt_s,
        res.frame.stats.texture_warnings.len()
    );
    for w in res.frame.stats.texture_warnings.iter().take(5) {
        eprintln!("  warning: {:?}", w);
    }
    write_ppm(&args.out, res.frame.width, res.frame.height, &res.frame.pixels)?;
    Ok(())
}
