//! F2.6b — entrega visual da auto-exposição. `#[ignore]`: não roda no CI, só à mão.
//!
//! Rodar: `cargo test -p render-service --test exposure_visual -- --ignored --test-threads=1`.
//! Grava PNG em `tests/render/out/f26b/` (fora do git, `tests/render/README.md`):
//! - sol baixo (17h30) e sol alto (12h), com e sem auto-exposição (still, EV medido);
//! - degradê escuro→claro (sol 0,25 → 4,0 em 60 frames da prévia), com auto e manual, para ver se
//!   o brilho médio fica estável e sem pulsar.

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_post::exposure_cpu::Histogram;
use render_post::{encode_png, linear_rgba_to_srgb};
use render_raster::readback::{f16_to_f32, read_texture};
use render_service::frame_graph::{Frame, FrameGraph};

const W: u32 = 960;
const H: u32 = 540;
/// Degradê: quadros da prévia e intensidades inicial/final do sol (geométrico).
const RAMP_FRAMES: usize = 60;
const SUN_DARK: f64 = 0.25;
const SUN_LIGHT: f64 = 4.0;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn load() -> (SceneSnapshot, CoreSettings) {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let raw = std::fs::read_to_string(root().join("tests/render/contract/fixtures/settings.default.json")).expect("settings default");
    let settings: CoreSettings = serde_json::from_str(&raw).expect("settings canônico");
    (snapshot, settings)
}

fn out_dir() -> PathBuf {
    let dir = root().join("tests/render/out/f26b");
    std::fs::create_dir_all(&dir).expect("pasta de saída");
    dir
}

fn save(frame: &Frame, name: &str) -> PathBuf {
    let path = out_dir().join(name);
    let png = encode_png(frame.width, frame.height, &frame.pixels).expect("PNG");
    std::fs::write(&path, png).expect("gravar PNG");
    path
}

/// Brilho médio sRGB do frame em [0, 1] (média dos canais R, G, B).
fn mean_srgb(frame: &Frame) -> f64 {
    let srgb = linear_rgba_to_srgb(&frame.pixels, frame.width as usize);
    let sum: u64 = srgb.chunks_exact(4).map(|px| u64::from(px[0]) + u64::from(px[1]) + u64::from(px[2])).sum();
    sum as f64 / (3.0 * f64::from(frame.width) * f64::from(frame.height) * 255.0)
}

#[test]
#[ignore = "entrega visual F2.6b: roda à mão, grava PNG em tests/render/out/f26b"]
fn sol_baixo_e_alto_com_e_sem_auto() {
    let (snapshot, base) = load();
    let mut graph = FrameGraph::new(W, H).expect("grafo de GPU");
    for (name, time, auto) in [
        ("sol-baixo-auto.png", 17.5, true),
        ("sol-baixo-manual.png", 17.5, false),
        ("sol-alto-auto.png", 12.0, true),
        ("sol-alto-manual.png", 12.0, false),
    ] {
        let mut settings = base.clone();
        settings.atmosphere.time_of_day = time;
        settings.atmosphere.exposure.auto = auto;
        settings.atmosphere.exposure.ev = 0.0;
        // Still: mede o próprio frame, sem histórico, então cada imagem é reproduzível.
        let frame = graph.run_capture_frame(&snapshot, &snapshot.camera, &settings).expect("frame");
        let path = save(&frame, name);
        // Parede: face frontal do cubo central (x 400..560, y 180..340 em 960×540).
        println!(
            "{name}: média sRGB {:.4}, parede {:.4}, EV registrado {:?}, arquivo {}",
            mean_srgb(&frame),
            probe_srgb(&frame, 400, 180, 560, 340),
            frame.stats.exposure_ev,
            path.display()
        );
    }
}

#[test]
#[ignore = "entrega visual F2.6b: roda à mão, grava PNG em tests/render/out/f26b"]
fn degrade_escuro_claro_com_auto_e_manual() {
    let (snapshot, base) = load();
    let mut graph = FrameGraph::new(W, H).expect("grafo de GPU");
    let mut auto_series = Vec::with_capacity(RAMP_FRAMES);
    let mut manual_series = Vec::with_capacity(RAMP_FRAMES);
    for (mode, series) in [(true, &mut auto_series), (false, &mut manual_series)] {
        let mut settings = base.clone();
        settings.atmosphere.exposure.auto = mode;
        settings.atmosphere.exposure.ev = 0.0;
        for k in 0..RAMP_FRAMES {
            // Degradê geométrico: sol de 0,25 a 4,0 (4 stops a mais).
            let t = k as f64 / (RAMP_FRAMES - 1) as f64;
            settings.atmosphere.sun.intensity = SUN_DARK * (SUN_LIGHT / SUN_DARK).powf(t);
            let frame = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame da prévia");
            series.push(mean_srgb(&frame));
            if k % 20 == 0 || k == RAMP_FRAMES - 1 {
                let tag = if mode { "auto" } else { "manual" };
                save(&frame, &format!("degrade-{tag}-{k:02}.png"));
            }
        }
    }
    for (k, (a, m)) in auto_series.iter().zip(&manual_series).enumerate() {
        println!("quadro {k:02}: auto {a:.4}  manual {m:.4}");
    }
    let range = |s: &[f64]| s.iter().copied().fold(f64::NEG_INFINITY, f64::max) - s.iter().copied().fold(f64::INFINITY, f64::min);
    let auto_jump = auto_series.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0_f64, f64::max);
    println!(
        "faixa auto {:.4}, faixa manual {:.4}, maior salto quadro a quadro (auto) {:.4}",
        range(&auto_series),
        range(&manual_series),
        auto_jump
    );
    assert!(auto_series.iter().all(|v| v.is_finite()));
}

/// Média sRGB de um retângulo (x0..x1, y0..y1) do frame, em [0, 1].
fn probe_srgb(frame: &Frame, x0: usize, y0: usize, x1: usize, y1: usize) -> f64 {
    let srgb = linear_rgba_to_srgb(&frame.pixels, frame.width as usize);
    let width = frame.width as usize;
    let mut sum = 0u64;
    let mut count = 0u64;
    for y in y0..y1 {
        for x in x0..x1 {
            let i = (y * width + x) * 4;
            sum += u64::from(srgb[i]) + u64::from(srgb[i + 1]) + u64::from(srgb[i + 2]);
            count += 3;
        }
    }
    sum as f64 / (count as f64 * 255.0)
}

#[test]
#[ignore = "diagnóstico F2.6b: estatísticas medidas do HDR e do depth para a calibração"]
fn diagnostico_medicao_do_hdr() {
    let (snapshot, base) = load();
    let mut graph = FrameGraph::new(W, H).expect("grafo de GPU");
    for (name, time) in [("sol-baixo", 17.5), ("sol-alto", 12.0)] {
        let mut settings = base.clone();
        settings.atmosphere.time_of_day = time;
        graph.run_capture_frame(&snapshot, &snapshot.camera, &settings).expect("frame");
        let (gpu, targets) = graph.debug_targets();
        let hdr_bytes = read_texture(gpu, &targets.hdr.texture, W, H).expect("hdr");
        let depth_bytes = read_texture(gpu, &targets.gbuffer_depth, W, H).expect("depth");
        let hdr: Vec<[f32; 3]> = hdr_bytes
            .chunks_exact(8)
            .map(|t| [0, 1, 2].map(|c| f16_to_f32(u16::from_le_bytes([t[2 * c], t[2 * c + 1]]))))
            .collect();
        let sky: Vec<bool> = depth_bytes
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]) == 0.0)
            .collect();
        let no_sky: Vec<[f32; 3]> = hdr.iter().zip(&sky).filter(|(_, &s)| !s).map(|(p, _)| *p).collect();
        let all = Histogram::from_pixels(&hdr);
        let geo = Histogram::from_pixels(&no_sky);
        let sky_fraction = sky.iter().filter(|&&s| s).count() as f64 / sky.len() as f64;
        println!(
            "{name}: céu {:.1} % | todos: P40 {:?} P995 {:?} média log2 {:?} | sem céu: P40 {:?} P995 {:?} média log2 {:?}",
            sky_fraction * 100.0,
            all.log2_percentile(0.40),
            all.log2_percentile(0.995),
            all.log2_mean(),
            geo.log2_percentile(0.40),
            geo.log2_percentile(0.995),
            geo.log2_mean()
        );
    }
}
