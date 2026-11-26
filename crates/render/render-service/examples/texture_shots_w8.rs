//! Entrega visual da W8: texturas reais (JPEG do catálogo + PNG local) no caminho do sidecar.
//!
//! Usa a REF-praca-v1 nos shots S1-frontal e S2-baixa. O piso (`m_ref_piso`) recebe o xadrez JPEG
//! 256×256 e a parede (`m_ref_parede`) o tijolo PNG 256×256, ambos autorais e gerados por
//! `tests/render/fixtures/texturas-w8.py` (`tests/render/fixtures/w8/projeto/textures`). A `uri` é
//! o nome relativo à raiz, exatamente como o app entrega ao sidecar.
//!
//! Uso: `cargo run --release -p render-service --example texture_shots_w8 -- [pasta-de-saida]`
//! (padrão: `tests/render/out/w8/`). Grava `<shot>-antes.png` (fator de cor) e `<shot>-depois.png`
//! (textura) e imprime os avisos de textura de cada frame.

use std::path::PathBuf;

use render_core::scene::{MaterialTexture, SceneSnapshot, SceneTexture, TextureSlot};
use render_core::settings::RenderSettings;
use render_core::{blake3_tagged, Camera, Projection, Vec3};
use render_service::frame_graph::FrameGraph;

const WIDTH: u32 = 1920;
const HEIGHT: u32 = 1080;
/// Xadrez 8×8 em 256 px: um ladrilho de 2 m dá casas de 0,25 m (a mesma escala do piso da REF).
const SCALE_PISO_M: f32 = 2.0;
/// Tijolo 4×8 em 256 px: um ladrilho de 2 m dá tijolos de 0,5 m × 0,25 m.
const SCALE_PAREDE_M: f32 = 2.0;

fn vec3(value: &serde_json::Value) -> Vec3 {
    let component = |index: usize| value[index].as_f64().expect("componente numérico") as f32;
    Vec3::new(component(0), component(1), component(2))
}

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

/// Liga uma textura ao material: slot de cor, escala em metros e repetição.
fn textured(snapshot: &mut SceneSnapshot, material_id: &str, texture_id: &str, bytes: &[u8], uri: &str, scale_m: f32) {
    let material = snapshot
        .materials
        .iter_mut()
        .find(|material| material.id == material_id)
        .expect("material da REF");
    material.textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: texture_id.to_owned(),
    }];
    material.texture_mapping.scale_meters = scale_m;
    material.texture_mapping.repeat = true;
    snapshot.textures.push(SceneTexture {
        id: texture_id.to_owned(),
        mime: if uri.ends_with(".png") { "image/png" } else { "image/jpeg" }.to_owned(),
        hash: blake3_tagged(bytes),
        uri: uri.to_owned(),
        color_space: Default::default(),
        normal_convention: Default::default(),
        width: Some(256),
        height: Some(256),
    });
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let out = std::env::args().nth(1).map_or_else(|| root.join("tests/render/out/w8"), PathBuf::from);
    std::fs::create_dir_all(&out).expect("pasta de saída");
    let texturas = root.join("tests/render/fixtures/w8/projeto/textures");

    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena REF-praca-v1");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let mut settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    // Mesma decisão da F2.2b: exposição fixa para a diferença visível ser só a textura.
    settings.atmosphere.exposure.auto = false;

    // Demo: 1 cm acima do plano sintético do chão (evita o z-fighting pré-existente da REF).
    const PISO_Z_M: f32 = 0.01;
    let mut snapshot = snapshot;
    if let Some(mesh) = snapshot
        .entities
        .iter_mut()
        .find(|entity| entity.id == "e_ref_piso")
        .and_then(|entity| entity.mesh.as_mut())
    {
        for z in mesh.positions.iter_mut().skip(2).step_by(3) {
            *z += PISO_Z_M;
        }
        if let Some(aabb) = mesh.aabb.as_mut() {
            aabb[2] += PISO_Z_M;
            aabb[5] += PISO_Z_M;
        }
    }

    let shots_raw = std::fs::read_to_string(root.join("tests/render/reference/shots.json")).expect("shots.json");
    let shots: serde_json::Value = serde_json::from_str(&shots_raw).expect("JSON dos shots");
    let shot_list = shots["scenes"][0]["shots"].as_array().expect("shots[]");

    let tijolo = std::fs::read(texturas.join("tijolo-256.png")).expect("gere as texturas com texturas-w8.py");
    let xadrez = std::fs::read(texturas.join("xadrez-256.jpg")).expect("gere as texturas com texturas-w8.py");
    let mut depois = snapshot.clone();
    textured(&mut depois, "m_ref_piso", "t_piso_jpeg", &xadrez, "xadrez-256.jpg", SCALE_PISO_M);
    textured(&mut depois, "m_ref_parede", "t_parede_png", &tijolo, "tijolo-256.png", SCALE_PAREDE_M);

    let mut graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    graph.set_texture_roots(vec![texturas]);
    for id in ["S1-frontal", "S2-baixa"] {
        let shot = shot_list.iter().find(|shot| shot["id"] == id).expect("shot do shots.json");
        let camera = camera_of(shot);
        for (label, scene) in [("antes", &snapshot), ("depois", &depois)] {
            let frame = graph.run_capture_frame(scene, &camera, &settings).expect("frame de captura");
            let path = out.join(format!("{id}-{label}.png"));
            render_post::write_png_atomic_srgb_overwriting(&path, frame.width, frame.height, &frame.pixels).expect("PNG");
            println!("{} | avisos de textura: {}", path.display(), frame.stats.texture_warnings.len());
            for warning in &frame.stats.texture_warnings {
                println!("  {warning:?}");
            }
        }
    }
}
