//! Oráculo do render Hestia: path tracer de referência em CPU (ferramenta de teste).
//!
//! Não é anunciado ao produto. Lê um `SceneSnapshot` (ou o envelope `{ "snapshot": … }`),
//! usa a câmera de um shot de `tests/render/reference/shots.json` (ou a da cena), sol de
//! `SkyParams` e grava `oraculo.png`, `oraculo.f32` e `oraculo.json`.
//!
//! Exemplo:
//! `cargo run --release -p render-service --example oraculo -- \
//!  --scene tests/render/reference/scenes/REF-praca-v1.json --shot S1-frontal \
//!  --width 480 --height 270 --spp 64 --out tests/render/out/oraculo`

mod cena;
mod saida;
mod trace;

use std::path::{Path, PathBuf};
use std::time::Instant;

use render_atmosphere::SkyParams;
use render_core::camera::Camera;
use render_core::math::Vec3;
use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;

use cena::Scene;
use saida::{write_outputs, OutputMeta};
use trace::{render, CameraRig, RenderConfig, Sky, Sun, SUN_ANGULAR_RADIUS};

fn main() {
    if let Err(error) = run() {
        eprintln!("oraculo: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let args = parse_args()?;
    let root = repo_root();

    let snapshot = load_snapshot(&args.scene)?;
    let camera = match args.shot.as_deref() {
        Some(id) => {
            let shots = args.shots.clone().unwrap_or_else(|| root.join("tests/render/reference/shots.json"));
            load_shot_camera(&shots, id)?
        }
        None => snapshot.camera,
    };

    let settings = RenderSettings::default();
    let params = SkyParams::from_settings(&settings);
    let sky = Sky::from_sky_params(&params);
    let sun = build_sun(&params, args.sun_elev, args.sun_azim);

    let scene = Scene::from_snapshot(&snapshot)?;
    let rig = CameraRig::from_camera(&camera, args.width, args.height)?;
    let config = RenderConfig {
        width: args.width,
        height: args.height,
        spp: args.spp,
        bounces: args.bounces,
        seed: args.seed,
        threads: args.threads,
    };

    let started = Instant::now();
    let result = render(&scene, &rig, sky, Some(sun), &config)?;
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    let meta = OutputMeta {
        spp: args.spp,
        bounces: args.bounces,
        seed: args.seed,
        ms,
        max_luminance: result.max_luminance,
        mean_luminance: result.mean_luminance,
        ev: settings.atmosphere.exposure.ev,
    };
    write_outputs(&args.out, result.width, result.height, &result.pixels, &meta)?;

    println!(
        "{}",
        serde_json::json!({
            "scene": args.scene.display().to_string(),
            "shot": args.shot,
            "width": args.width,
            "height": args.height,
            "spp": args.spp,
            "bounces": args.bounces,
            "seed": args.seed,
            "threads": args.threads,
            "triangles": scene.triangles.len(),
            "ms": ms,
            "maxLuminance": result.max_luminance,
            "meanLuminance": result.mean_luminance,
            "out": args.out.display().to_string(),
        })
    );
    Ok(())
}

fn build_sun(params: &SkyParams, elevation_deg: Option<f32>, azimuth_deg: Option<f32>) -> Sun {
    if elevation_deg.is_none() && azimuth_deg.is_none() {
        return Sun::from_sky_params(params);
    }
    let elevation = elevation_deg.unwrap_or(45.0).to_radians();
    let azimuth = azimuth_deg.unwrap_or(0.0).to_radians();
    // Azimute de +X (leste) para +Y (norte), elevação acima do horizonte.
    let direction = [elevation.cos() * azimuth.cos(), elevation.cos() * azimuth.sin(), elevation.sin()];
    Sun::new(direction, params.sun_color, SUN_ANGULAR_RADIUS)
}

#[derive(Debug, Clone)]
struct Args {
    scene: PathBuf,
    shot: Option<String>,
    shots: Option<PathBuf>,
    width: u32,
    height: u32,
    spp: u32,
    bounces: u32,
    seed: u32,
    threads: usize,
    out: PathBuf,
    sun_elev: Option<f32>,
    sun_azim: Option<f32>,
}

impl Default for Args {
    fn default() -> Self {
        let root = repo_root();
        Self {
            scene: root.join("tests/render/reference/scenes/REF-praca-v1.json"),
            shot: None,
            shots: None,
            width: 480,
            height: 270,
            spp: 64,
            bounces: 4,
            seed: 42,
            threads: 4,
            out: root.join("tests/render/out/oraculo"),
            sun_elev: None,
            sun_azim: None,
        }
    }
}

fn parse_args() -> Result<Args, String> {
    let mut args = Args::default();
    let mut iter = std::env::args().skip(1);
    while let Some(flag) = iter.next() {
        let mut value = || iter.next().ok_or_else(|| format!("{flag} exige um valor"));
        match flag.as_str() {
            "--scene" => args.scene = PathBuf::from(value()?),
            "--shot" => args.shot = Some(value()?),
            "--shots" => args.shots = Some(PathBuf::from(value()?)),
            "--width" => args.width = parse_u32(&value()?, "--width")?,
            "--height" => args.height = parse_u32(&value()?, "--height")?,
            "--spp" => args.spp = parse_u32(&value()?, "--spp")?,
            "--bounces" => args.bounces = parse_u32(&value()?, "--bounces")?,
            "--seed" => args.seed = parse_u32(&value()?, "--seed")?,
            "--threads" => args.threads = parse_u32(&value()?, "--threads")? as usize,
            "--out" => args.out = PathBuf::from(value()?),
            "--sun-elev" => args.sun_elev = Some(parse_f32(&value()?, "--sun-elev")?),
            "--sun-azim" => args.sun_azim = Some(parse_f32(&value()?, "--sun-azim")?),
            // `--help` também é aceito para a ferramenta não parecer travada sem argumentos.
            "--help" | "-h" => {
                print_help();
                std::process::exit(0);
            }
            other => return Err(format!("argumento desconhecido: {other}")),
        }
    }
    if args.width == 0 || args.height == 0 {
        return Err("width/height devem ser > 0".to_owned());
    }
    if args.spp == 0 {
        return Err("spp deve ser > 0".to_owned());
    }
    if args.threads == 0 {
        return Err("threads deve ser > 0".to_owned());
    }
    Ok(args)
}

fn parse_u32(value: &str, flag: &str) -> Result<u32, String> {
    value.parse().map_err(|_| format!("{flag}: {value:?} não é inteiro"))
}

fn parse_f32(value: &str, flag: &str) -> Result<f32, String> {
    value.parse().map_err(|_| format!("{flag}: {value:?} não é número"))
}

fn print_help() {
    println!(
        "oraculo — path tracer de referência (CPU)\n\
         --scene <json> --shot <id> [--shots <json>] --width 480 --height 270\n\
         --spp 64 --bounces 4 --seed 42 --threads 4 --out <pasta>\n\
         --sun-elev <graus> --sun-azim <graus>"
    );
}

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn load_snapshot(path: &Path) -> Result<SceneSnapshot, String> {
    let raw = std::fs::read_to_string(path).map_err(|error| format!("{}: {error}", path.display()))?;
    let envelope: serde_json::Value = serde_json::from_str(&raw).map_err(|error| format!("{}: {error}", path.display()))?;
    let snapshot = envelope.get("snapshot").cloned().unwrap_or(envelope);
    serde_json::from_value(snapshot).map_err(|error| format!("{}: snapshot inválido: {error}", path.display()))
}

fn load_shot_camera(path: &Path, id: &str) -> Result<Camera, String> {
    let raw = std::fs::read_to_string(path).map_err(|error| format!("{}: {error}", path.display()))?;
    let value: serde_json::Value = serde_json::from_str(&raw).map_err(|error| format!("{}: {error}", path.display()))?;
    let scenes = value["scenes"].as_array().ok_or_else(|| format!("{}: sem \"scenes\"", path.display()))?;
    for scene in scenes {
        let Some(shots) = scene["shots"].as_array() else {
            continue;
        };
        for shot in shots {
            if shot["id"].as_str() == Some(id) {
                return camera_from_shot(&shot["camera"]);
            }
        }
    }
    Err(format!("shot {id:?} não encontrado em {}", path.display()))
}

fn camera_from_shot(value: &serde_json::Value) -> Result<Camera, String> {
    let position = array3(&value["pos"])?;
    let target = array3(&value["target"])?;
    let fov_deg = value["fovYDeg"].as_f64().ok_or_else(|| "shot.camera.fovYDeg ausente".to_owned())? as f32;
    let near = value["near"].as_f64().unwrap_or(0.1) as f32;
    let far = value["far"].as_f64().unwrap_or(1000.0) as f32;
    let mut camera = Camera::look_at(
        Vec3::new(position[0], position[1], position[2]),
        Vec3::new(target[0], target[1], target[2]),
        Vec3::new(0.0, 0.0, 1.0),
    );
    camera.fov_y = fov_deg.to_radians();
    camera.near = near;
    camera.far = far;
    Ok(camera)
}

fn array3(value: &serde_json::Value) -> Result<[f32; 3], String> {
    let array = value.as_array().ok_or_else(|| "esperava [x, y, z]".to_owned())?;
    if array.len() != 3 {
        return Err(format!("esperava 3 componentes, veio {}", array.len()));
    }
    let mut out = [0.0f32; 3];
    for (slot, item) in out.iter_mut().zip(array) {
        *slot = item.as_f64().ok_or_else(|| "componente não numérico".to_owned())? as f32;
    }
    Ok(out)
}
