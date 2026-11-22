//! F2.4: o passe `shadows-csm` executa com `shadows.enabled` e vira `NoOp("sombras desligadas")`
//! sem sombra; a prévia da cena REF-praca-v1 é determinística (3 frames, mesmo hash). Pula sem GPU,
//! como `preview_render.rs`.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_service::frame_graph::{Frame, FrameGraph, PassStatus};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn scene_and_settings() -> (SceneSnapshot, RenderSettings) {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    (snapshot, settings)
}

fn status_of(frame: &Frame, id: &str) -> PassStatus {
    frame.stats.passes.iter().find(|pass| pass.id == id).expect("nó do grafo").status
}

fn hash_of(bytes: &[u8]) -> u64 {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    hasher.finish()
}

#[test]
fn shadows_csm_executa_com_sombra_e_e_noop_sem_ela() {
    let mut graph = match FrameGraph::new(320, 180) {
        Ok(graph) => graph,
        Err(error) => {
            eprintln!("sombras: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    let (snapshot, settings) = scene_and_settings();

    let lit = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame com sombra");
    assert_eq!(status_of(&lit, "shadows-csm"), PassStatus::Executed);
    assert!(lit.stats.shadow_draw_calls > 0, "o passe de sombra deveria desenhar casters");

    let mut without = settings.clone();
    without.shadows.enabled = false;
    let dark = graph.run_frame(&snapshot, &snapshot.camera, &without).expect("frame sem sombra");
    assert_eq!(status_of(&dark, "shadows-csm"), PassStatus::NoOp("sombras desligadas"));
    assert_eq!(dark.stats.shadow_draw_calls, 0);
}

#[test]
fn previa_com_sombra_e_deterministica_em_tres_frames() {
    let mut graph = match FrameGraph::new(320, 180) {
        Ok(graph) => graph,
        Err(error) => {
            eprintln!("sombras: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    let (snapshot, settings) = scene_and_settings();
    // F4.5: com TAA ligado cada frame tem jitter próprio (acumula); o teste de determinismo de
    // quadros seguidos mede o caminho sem jitter. O determinismo do TAA está em `tests/taa.rs`.
    let mut settings = settings;
    settings.quality.temporal_aa = false;
    let first = hash_of(&graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame 1").pixels);
    let second = hash_of(&graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame 2").pixels);
    let third = hash_of(&graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame 3").pixels);
    assert_eq!(first, second, "frame 2 difere do frame 1");
    assert_eq!(first, third, "frame 3 difere do frame 1");
}
