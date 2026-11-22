//! F2.8 — chão (`ground.mode` project/plane/none) pelo caminho real do frame graph.
//!
//! Os testes de GPU pulam quando não há adaptador (`FrameGraph::new` falha). Os valores de
//! referência são literais, calculados à mão a partir da cena sintética descrita abaixo.

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::{GroundMode, RenderSettings};
use render_service::frame_graph::{Frame, FrameGraph};
use render_service::ground::{ground_plane, GROUND_ENTITY_ID};

const WIDTH: u32 = 256;
const HEIGHT: u32 = 144;
/// Pixel do chão: canto inferior esquerdo, abaixo do horizonte e fora da caixa.
const GROUND_X: u32 = 8;
const GROUND_Y: u32 = 134;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn default_settings() -> RenderSettings {
    let raw = std::fs::read_to_string(root().join("tests/render/contract/fixtures/settings.default.json")).expect("settings default");
    let mut settings: RenderSettings = serde_json::from_str(&raw).expect("settings canônico");
    // F4.5: com TAA ligado cada frame tem jitter próprio; estes testes comparam pixels do chão sem AA
    // temporal. O comportamento do TAA está em `tests/taa.rs`.
    settings.quality.temporal_aa = false;
    settings
}

fn with_mode(mode: GroundMode) -> RenderSettings {
    let mut settings = default_settings();
    settings.ground.mode = mode;
    settings
}

/// Cena sintética: uma caixa de 2 × 2 × 2 m, com base em z = 0, centrada em (0, 5), e câmera a
/// 1,6 m olhando para +Y (o horizonte passa pelo centro da imagem).
/// Caixa: x ∈ [−1, 1], y ∈ [4, 6], z ∈ [0, 2].
fn box_scene() -> SceneSnapshot {
    let json = serde_json::json!({
        "contract": "render-scene/1.2",
        "projectId": "teste-chao",
        "revision": 1,
        "units": { "length": "m", "angle": "rad" },
        "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
        "sceneHash": { "algo": "sha256", "value": "0" },
        "entities": [{
            "id": "caixa",
            "kind": "box",
            "materialIds": ["mat.caixa"],
            "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
            "visible": true,
            "mesh": {
                "hash": "caixa-2m",
                "positions": [-1,4,0, 1,4,0, 1,6,0, -1,6,0, -1,4,2, 1,4,2, 1,6,2, -1,6,2],
                "indices": [0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 3,7,6, 3,6,2, 0,4,7, 0,7,3, 1,2,6, 1,6,5],
                "vertexCount": 8,
                "indexCount": 36
            }
        }],
        "materials": [{ "id": "mat.caixa", "color": "#c04030", "gloss": 0.5 }],
        "camera": {
            "projection": "perspective",
            "position": { "x": 0, "y": -6, "z": 1.6 },
            "target": { "x": 0, "y": 5, "z": 1.6 },
            "up": { "x": 0, "y": 0, "z": 1 },
            "fovY": 0.8,
            "near": 0.1,
            "far": 1000
        },
        "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } }
    });
    serde_json::from_value(json).expect("cena sintética")
}

fn reference_scene() -> SceneSnapshot {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2")
}

fn graph() -> Option<FrameGraph> {
    match FrameGraph::new(WIDTH, HEIGHT) {
        Ok(graph) => Some(graph),
        Err(error) => {
            eprintln!("sem adaptador de GPU, teste pulado: {error}");
            None
        }
    }
}

fn render(graph: &mut FrameGraph, scene: &SceneSnapshot, settings: &RenderSettings) -> Frame {
    graph.run_frame(scene, &scene.camera, settings).expect("frame")
}

fn pixel(frame: &Frame, x: u32, y: u32) -> [u8; 3] {
    let index = ((y * frame.width + x) * 4) as usize;
    [frame.pixels[index], frame.pixels[index + 1], frame.pixels[index + 2]]
}

/// Matiz em graus (0..360) de um pixel sRGB de 8 bits.
fn hue(rgb: [u8; 3]) -> f32 {
    let [r, g, b] = rgb.map(f32::from);
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    if max == min {
        return 0.0;
    }
    let delta = max - min;
    let sector = if max == r {
        ((g - b) / delta).rem_euclid(6.0)
    } else if max == g {
        (b - r) / delta + 2.0
    } else {
        (r - g) / delta + 4.0
    };
    60.0 * sector
}

fn luma(rgb: [u8; 3]) -> f32 {
    let [r, g, b] = rgb.map(f32::from);
    0.2126 * r + 0.7152 * g + 0.0722 * b
}

#[test]
fn plane_pinta_chao_que_nao_e_cor_de_ceu_e_tem_matiz_do_ground() {
    let Some(mut graph) = graph() else { return };
    let scene = box_scene();
    let plane = render(&mut graph, &scene, &with_mode(GroundMode::Plane));
    let none = render(&mut graph, &scene, &with_mode(GroundMode::None));

    let on_ground = pixel(&plane, GROUND_X, GROUND_Y);
    let on_sky = pixel(&none, GROUND_X, GROUND_Y);
    assert_ne!(on_ground, on_sky, "com plane o pixel abaixo do horizonte é chão, não céu");
    assert!(luma(on_ground) > 0.0, "chão iluminado pelo sol tem luminância > 0");
    // #9d9c96 tem matiz 51,4°; a iluminação do sol pode deslocar um pouco o matiz.
    assert!((hue(on_ground) - 51.4).abs() < 15.0, "matiz do chão {:?} ≈ 51,4°", on_ground);
}

#[test]
fn none_mostra_o_mesmo_pixel_como_ceu_e_nao_como_chao() {
    let Some(mut graph) = graph() else { return };
    let scene = box_scene();
    let none = render(&mut graph, &scene, &with_mode(GroundMode::None));
    let plane = render(&mut graph, &scene, &with_mode(GroundMode::Plane));
    assert_ne!(pixel(&none, GROUND_X, GROUND_Y), pixel(&plane, GROUND_X, GROUND_Y));
    assert!(!none.stats.terrain_missing, "none nunca avisa terreno ausente");
}

#[test]
fn project_sem_terreno_renderiza_igual_ao_plane_e_marca_aviso() {
    let Some(mut graph) = graph() else { return };
    let scene = box_scene();
    let project = render(&mut graph, &scene, &with_mode(GroundMode::Project));
    let plane = render(&mut graph, &scene, &with_mode(GroundMode::Plane));
    assert_eq!(project.pixels, plane.pixels, "project sem terreno usa o mesmo plano de fallback");
    assert!(project.stats.terrain_missing, "project sem terreno registra terrain_missing");
    assert!(!plane.stats.terrain_missing);
}

#[test]
fn plane_e_deterministico_em_dois_frames_identicos() {
    let Some(mut graph) = graph() else { return };
    let scene = box_scene();
    let settings = with_mode(GroundMode::Plane);
    let first = render(&mut graph, &scene, &settings);
    let second = render(&mut graph, &scene, &settings);
    assert_eq!(first.pixels, second.pixels);
}

#[test]
fn cena_de_referencia_com_terreno_marcado_nao_adiciona_plano() {
    // CPU apenas: REF-praca-v1 traz um piso (`e_ref_piso`); marcado como terreno, não entra plano.
    let mut scene = reference_scene();
    scene.terrain.entity_id = Some("e_ref_piso".to_owned());
    let plan = ground_plane(&default_settings(), &scene, scene.camera.far);
    assert!(plan.entity.is_none(), "terreno marcado: nenhum plano extra");
    assert!(!plan.terrain_missing);
    assert!(scene.entities.iter().any(|entity| entity.id == "e_ref_piso"));
}

#[test]
fn cena_de_referencia_sem_terreno_marcado_recebe_plano_de_fallback() {
    // A REF traz `terrain.entityId = null`: no modo padrão `project` entra o plano de fallback.
    let scene = reference_scene();
    assert!(scene.terrain.entity_id.is_none());
    let plan = ground_plane(&default_settings(), &scene, scene.camera.far);
    let entity = plan.entity.expect("plano de fallback");
    assert_eq!(entity.id, GROUND_ENTITY_ID);
    assert!(plan.terrain_missing);
}
