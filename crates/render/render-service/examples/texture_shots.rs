//! Entrega visual da F2.2b: REF-praca-v1 nos shots S1-frontal e S2-baixa (`tests/render/reference/
//! shots.json`), em captura, com o piso (`m_ref_piso`, xadrez) e a parede (`m_ref_parede`, tijolo)
//! texturizados pelo caminho real do sidecar (`uri` relativa à raiz `tests/render/out/f22b`).
//!
//! Uso: `cargo run --release -p render-service --example texture_shots -- [pasta-de-saida]`
//! (padrão: `tests/render/out/f22b/`). Antes de rodar, gere as texturas com
//! `python3 tests/render/fixtures/texturas-f22b.py`. Grava `<shot>-antes.png` (fator de cor, sem textura)
//! e `<shot>-depois.png` (com textura) e imprime os avisos de textura de cada frame.

use std::path::PathBuf;

use render_core::scene::{MaterialTexture, SceneSnapshot, SceneTexture, TextureSlot};
use render_core::settings::RenderSettings;
use render_core::{blake3_tagged, Camera, Projection, Vec3};
use render_service::frame_graph::FrameGraph;

const WIDTH: u32 = 1920;
const HEIGHT: u32 = 1080;

fn vec3(value: &serde_json::Value) -> Vec3 {
    let component = |index: usize| value[index].as_f64().expect("componente numérico") as f32;
    Vec3::new(component(0), component(1), component(2))
}

/// Câmera do shot: posição/alvo do `shots.json`, `fovY` em graus convertido para radianos.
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

/// Liga uma textura ao material: slot de cor, mapeamento em metros e repetição.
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
        mime: "image/png".to_owned(),
        hash: blake3_tagged(bytes),
        uri: uri.to_owned(),
        color_space: Default::default(),
        normal_convention: Default::default(),
        width: Some(128),
        height: Some(128),
    });
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let dir = std::env::args().nth(1).map_or_else(|| root.join("tests/render/out/f22b"), PathBuf::from);
    std::fs::create_dir_all(&dir).expect("pasta de saída");

    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena REF-praca-v1");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let mut settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    // O plano sintético de fallback (F2.8, `ground.mode = project` sem terreno) é coplanar ao piso
    // `e_ref_piso` em Z = 0 e briga por profundidade; a entrega sobe o piso da cena 1 cm para que a
    // textura apareça inteira sobre o plano de fundo (o z-fighting é pré-existente, não da F2.2b).
    // Exposição fixa: com `auto`, o piso escuro do xadrez muda o histograma e a imagem inteira
    // clareia/escurece, mascarando a diferença que é só da textura (antes × depois).
    settings.atmosphere.exposure.auto = false;

    // Demo: 1 cm acima do plano sintético do chão (evita o z-fighting da REF, ver acima).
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

    let xadrez = std::fs::read(dir.join("textures/xadrez.png")).expect("gere as texturas com texturas-f22b.py");
    let tijolo = std::fs::read(dir.join("textures/tijolo.png")).expect("gere as texturas com texturas-f22b.py");
    let mut depois = snapshot.clone();
    textured(&mut depois, "m_ref_piso", "t_piso", &xadrez, "textures/xadrez.png", 2.0);
    textured(&mut depois, "m_ref_parede", "t_parede", &tijolo, "textures/tijolo.png", 0.5);

    let mut graph = FrameGraph::new(WIDTH, HEIGHT).expect("GpuContext");
    graph.set_texture_roots(vec![dir.clone()]);
    for id in ["S1-frontal", "S2-baixa"] {
        let shot = shot_list.iter().find(|shot| shot["id"] == id).expect("shot do shots.json");
        let camera = camera_of(shot);
        for (label, scene) in [("antes", &snapshot), ("depois", &depois)] {
            let frame = graph.run_capture_frame(scene, &camera, &settings).expect("frame de captura");
            let path = dir.join(format!("{id}-{label}.png"));
            render_post::write_png_atomic_srgb_overwriting(&path, frame.width, frame.height, &frame.pixels).expect("PNG");
            println!("{} | avisos de textura: {}", path.display(), frame.stats.texture_warnings.len());
            for warning in &frame.stats.texture_warnings {
                println!("  {warning:?}");
            }
        }
    }
}
