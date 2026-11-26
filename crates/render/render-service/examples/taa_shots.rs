//! Entrega visual da F4.5 (TAA próprio): REF-praca-v1, shot S1-frontal, prévia com e sem TAA.
//!
//! Uso: `cargo run --release -p render-service --example taa_shots -- [pasta-de-saída]`
//! (padrão: `tests/render/out/f45/`). Grava:
//! - `S1-sem-taa.png` e `S1-com-taa.png`: o frame inteiro;
//! - `zoom-sem-taa.png` e `zoom-com-taa.png`: três recortes 160×90 ampliados 4× (bordas);
//! - `sequencia-8-frames.png`: 8 frames em câmera lenta (órbita de 0,4° por frame), metade do tamanho,
//!   para julgar ghost.
//!
//! Imagem de referência: julgada com `~/hestia-tools/revisar-imagem.sh` (flash duplo) e por medida
//! de pixel; o TAA é acumulado por um ciclo completo de jitter antes da captura.

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::{Camera, Projection, Vec3};
use render_post::TAA_HALTON_SAMPLES;
use render_service::frame_graph::{Frame, FrameGraph};

const WIDTH: u32 = 960;
const HEIGHT: u32 = 540;
const ORBIT_STEP_DEG: f32 = 0.4;
const SEQUENCE_FRAMES: usize = 8;

fn vec3(value: &serde_json::Value) -> Vec3 {
    let component = |index: usize| value[index].as_f64().expect("componente numérico") as f32;
    Vec3::new(component(0), component(1), component(2))
}

/// Câmera do shot S1-frontal: posição/alvo do `shots.json`, `fovY` em graus convertido para radianos.
fn camera_of(shot: &serde_json::Value) -> Camera {
    let camera = &shot["camera"];
    Camera {
        projection: Projection::Perspective,
        position: vec3(&camera["pos"]),
        target: vec3(&camera["target"]),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: (camera["fovYDeg"].as_f64().expect("fovYDeg") as f32).to_radians(),
        ortho_height: 0.0,
        near: camera["near"].as_f64().expect("near") as f32,
        far: camera["far"].as_f64().expect("far") as f32,
    }
}

/// Órbita em torno do eixo Z do alvo, `degrees` a partir da posição original.
fn orbit(camera: &Camera, degrees: f32) -> Camera {
    let (sin, cos) = degrees.to_radians().sin_cos();
    let offset = Vec3::new(
        camera.position.x - camera.target.x,
        camera.position.y - camera.target.y,
        camera.position.z - camera.target.z,
    );
    let rotated = Vec3::new(offset.x * cos - offset.y * sin, offset.x * sin + offset.y * cos, offset.z);
    Camera {
        position: Vec3::new(camera.target.x + rotated.x, camera.target.y + rotated.y, camera.target.z + rotated.z),
        ..*camera
    }
}

/// Recorte `w×h` a partir de `(x, y)`, ampliado por repetição de pixel (`scale`), em RGBA8.
fn zoom(frame: &Frame, x: u32, y: u32, w: u32, h: u32, scale: u32) -> Vec<u8> {
    let mut out = vec![0_u8; (w * scale * h * scale * 4) as usize];
    for oy in 0..h * scale {
        for ox in 0..w * scale {
            let src = (((y + oy / scale) * frame.width + (x + ox / scale)) * 4) as usize;
            let dst = ((oy * w * scale + ox) * 4) as usize;
            out[dst..dst + 4].copy_from_slice(&frame.pixels[src..src + 4]);
        }
    }
    out
}

/// Concatena `tiles` (todas de `tile_w×tile_h`) numa grade de `columns` colunas, em RGBA8.
fn sheet(tiles: &[Vec<u8>], tile_w: u32, tile_h: u32, columns: u32) -> (u32, u32, Vec<u8>) {
    let rows = (tiles.len() as u32).div_ceil(columns);
    let (sheet_w, sheet_h) = (tile_w * columns, tile_h * rows);
    let mut out = vec![0_u8; (sheet_w * sheet_h * 4) as usize];
    for (index, tile) in tiles.iter().enumerate() {
        let (col, row) = (index as u32 % columns, index as u32 / columns);
        for y in 0..tile_h {
            let src = (y * tile_w * 4) as usize;
            let dst = (((row * tile_h + y) * sheet_w + col * tile_w) * 4) as usize;
            out[dst..dst + (tile_w * 4) as usize].copy_from_slice(&tile[src..src + (tile_w * 4) as usize]);
        }
    }
    (sheet_w, sheet_h, out)
}

/// Reduz à metade por média de 2×2 (RGBA8).
fn half(frame: &Frame) -> Vec<u8> {
    let (w, h) = (frame.width / 2, frame.height / 2);
    let mut out = vec![0_u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            for c in 0..4 {
                let at = |dx: u32, dy: u32| u32::from(frame.pixels[((((2 * y + dy) * frame.width) + 2 * x + dx) * 4) as usize + c]);
                out[((y * w + x) * 4) as usize + c] = ((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4) as u8;
            }
        }
    }
    out
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let dir = std::env::args().nth(1).map_or_else(|| root.join("tests/render/out/f45"), PathBuf::from);
    std::fs::create_dir_all(&dir).expect("pasta de saída");

    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena REF-praca-v1");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let base: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    let mut without = base.clone();
    without.quality.temporal_aa = false;

    let shots_raw = std::fs::read_to_string(root.join("tests/render/reference/shots.json")).expect("shots.json");
    let shots: serde_json::Value = serde_json::from_str(&shots_raw).expect("JSON dos shots");
    let shot = shots["scenes"][0]["shots"]
        .as_array()
        .expect("shots[]")
        .iter()
        .find(|shot| shot["id"] == "S1-frontal")
        .expect("S1-frontal");
    let camera = camera_of(shot);

    let mut graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    let plain = graph.run_frame(&snapshot, &camera, &without).expect("frame sem TAA");
    let mut graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    // O primeiro frame com TAA reinicia o histórico (saída = frame atual); acumula um ciclo
    // completo de jitter para a imagem mostrar o AA temporal de fato.
    let mut taa = graph.run_frame(&snapshot, &camera, &base).expect("frame com TAA");
    for _ in 1..TAA_HALTON_SAMPLES {
        taa = graph.run_frame(&snapshot, &camera, &base).expect("frame com TAA");
    }
    assert!(taa.stats.taa && !plain.stats.taa, "o par precisa diferir só pelo TAA");
    assert_eq!(taa.stats.samples, 1, "prévia reporta 1 amostra por frame");
    render_post::write_png_atomic_srgb_overwriting(&dir.join("S1-sem-taa.png"), plain.width, plain.height, &plain.pixels).expect("PNG");
    render_post::write_png_atomic_srgb_overwriting(&dir.join("S1-com-taa.png"), taa.width, taa.height, &taa.pixels).expect("PNG");

    // Recortes 160×90 ampliados 4× nas bordas que a ficha pede julgar: a aresta do telhado do cubo
    // em (360, 100) — a silhueta horizontal do topo está em y≈143, x 367..593 (cantos (−5,0,10) e
    // (5,0,10) projetados da câmera S1-frontal para 960×540), a esfera em (591, 280) — centro
    // projetado (670, 325), raio ≈48 px, cobrindo as duas silhuetas laterais — e o cilindro/parede
    // em (165, 232), cujo vão vertical (x≈238..263, y 186..373) cruza o recorte.
    let crops = [(360, 100), (591, 280), (165, 232)];
    for (name, frame) in [("zoom-sem-taa.png", &plain), ("zoom-com-taa.png", &taa)] {
        let tiles: Vec<Vec<u8>> = crops.iter().map(|(x, y)| zoom(frame, *x, *y, 160, 90, 4)).collect();
        let (w, h, pixels) = sheet(&tiles, 640, 360, 3);
        render_post::write_png_atomic_srgb_overwriting(&dir.join(name), w, h, &pixels).expect("PNG");
    }

    // Sequência: órbita lenta, 8 frames com TAA, metade do tamanho, em grade de 4 colunas.
    let mut sequence_graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    let mut tiles = Vec::new();
    for index in 0..SEQUENCE_FRAMES {
        let frame = sequence_graph
            .run_frame(&snapshot, &orbit(&camera, ORBIT_STEP_DEG * index as f32), &base)
            .expect("frame da sequência");
        tiles.push(half(&frame));
    }
    let (w, h, pixels) = sheet(&tiles, WIDTH / 2, HEIGHT / 2, 4);
    render_post::write_png_atomic_srgb_overwriting(&dir.join("sequencia-8-frames.png"), w, h, &pixels).expect("PNG");
    println!("{} | frames: sem TAA e com TAA, zoom, sequência de {SEQUENCE_FRAMES}", dir.display());
}
