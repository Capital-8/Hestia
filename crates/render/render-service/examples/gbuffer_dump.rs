//! Grava um PNG por alvo do GBuffer v2 da cena de referência (entrega visual da F2.1).
//!
//! Uso: `cargo run --release -p render-service --example gbuffer_dump -- [pasta-de-saida]`
//! (padrão: `tests/render/out/f21/`). Renderiza 640×360 com câmera parada e depois com a câmera
//! deslocada para a direita (para ver a velocidade com cor).

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_raster::octahedral::oct_decode;
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::ColorTarget;
use render_service::frame_graph::FrameGraph;

const W: u32 = 640;
const H: u32 = 360;

fn save(dir: &std::path::Path, name: &str, rgba: &[u8]) {
    let path = dir.join(format!("{name}.png"));
    render_post::write_png_atomic_overwriting(&path, W, H, rgba).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    println!("{}", path.display());
}

fn to_u8(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

fn f16s(bytes: &[u8]) -> Vec<f32> {
    bytes.chunks_exact(2).map(|c| f16_to_f32(u16::from_le_bytes([c[0], c[1]]))).collect()
}

fn read(graph: &FrameGraph, pick: impl Fn(&render_raster::FrameTargets) -> &ColorTarget) -> Vec<u8> {
    let (gpu, targets) = graph.debug_targets();
    let target = pick(targets);
    read_texture(gpu, &target.texture, W, H).expect("readback")
}

fn velocity_color(vx: f32, vy: f32) -> [u8; 4] {
    // Cinza médio = zero; vermelho = +x, verde = +y; ganho 40× (velocidade típica ~0,01 UV).
    let gain = 40.0;
    [to_u8(0.5 + vx * gain), to_u8(0.5 + vy * gain), 128, 255]
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let dir = std::env::args().nth(1).map_or_else(|| root.join("tests/render/out/f21"), PathBuf::from);
    std::fs::create_dir_all(&dir).expect("pasta de saída");
    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot");
    let settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings");

    let mut graph = FrameGraph::new(W, H).expect("GpuContext");
    graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame 0");
    let frame = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame 1 (parado)");
    save(&dir, "final", &frame.pixels);

    let albedo = read(&graph, |t| &t.gbuffer_albedo);
    save(&dir, "albedo", &albedo);

    let nr = f16s(&read(&graph, |t| &t.gbuffer_normal_rough));
    let (mut normal, mut rough) = (Vec::new(), Vec::new());
    for px in nr.chunks_exact(4) {
        normal.extend_from_slice(&[to_u8(px[0] * 0.5 + 0.5), to_u8(px[1] * 0.5 + 0.5), to_u8(px[2] * 0.5 + 0.5), 255]);
        let r = to_u8(px[3]);
        rough.extend_from_slice(&[r, r, r, 255]);
    }
    save(&dir, "normal", &normal);
    save(&dir, "roughness", &rough);

    let material = read(&graph, |t| &t.gbuffer_material);
    let metal: Vec<u8> = material.chunks_exact(4).flat_map(|px| [px[0], px[0], px[0], 255]).collect();
    save(&dir, "metalness", &metal);

    let geom = f16s(&read(&graph, |t| &t.gbuffer_geom_normal));
    let mut geom_rgb = Vec::new();
    for px in geom.chunks_exact(2) {
        let n = oct_decode([px[0], px[1]]);
        geom_rgb.extend_from_slice(&[to_u8(n[0] * 0.5 + 0.5), to_u8(n[1] * 0.5 + 0.5), to_u8(n[2] * 0.5 + 0.5), 255]);
    }
    save(&dir, "geomNormal", &geom_rgb);

    let vel: Vec<u8> = f16s(&read(&graph, |t| &t.gbuffer_velocity))
        .chunks_exact(2)
        .flat_map(|px| velocity_color(px[0], px[1]))
        .collect();
    save(&dir, "velocity-parado", &vel);

    // Profundidade linearizada (reverse-Z): z = a/(d−b), exibida como 1 − dist/far limitado a 60 m.
    {
        let (gpu, targets) = graph.debug_targets();
        let bytes = read_texture(gpu, &targets.gbuffer_depth, W, H).expect("depth");
        let (a, b) = snapshot.camera.depth_reconstruction(true);
        let mut out = Vec::new();
        for c in bytes.chunks_exact(4) {
            let d = f32::from_le_bytes([c[0], c[1], c[2], c[3]]);
            let gray = if d <= 0.0 { 0 } else { to_u8(1.0 - (-a / (d - b) / 60.0).clamp(0.0, 1.0)) };
            out.extend_from_slice(&[gray, gray, gray, 255]);
        }
        save(&dir, "depth", &out);
    }

    // Câmera deslocada 0,5 m para a direita (a base da câmera dá o eixo): velocidade deve ser < 0 em x.
    let basis = snapshot.camera.basis().expect("base");
    let shift = basis.right * 0.5;
    let mut moved: Camera = snapshot.camera;
    moved.position = moved.position + shift;
    moved.target = moved.target + shift;
    graph.run_frame(&snapshot, &moved, &settings).expect("frame 2 (movido)");
    let vel_mov = f16s(&read(&graph, |t| &t.gbuffer_velocity));
    let mut sum = 0.0_f64;
    let mut count = 0_u64;
    let rgba: Vec<u8> = vel_mov
        .chunks_exact(2)
        .flat_map(|px| {
            if px[0] != 0.0 {
                sum += f64::from(px[0]);
                count += 1;
            }
            velocity_color(px[0], px[1])
        })
        .collect();
    save(&dir, "velocity-movido", &rgba);
    println!("velocity.x medio (pixels com geometria) = {:.5}", sum / count.max(1) as f64);
}
