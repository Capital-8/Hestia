//! Regressão da "textura do piso brigando com a do mundo": o plano do chão sintético fica em Z = 0,
//! a mesma cota do topo do piso do Térreo, e os dois competiam em profundidade (z-fighting, pior
//! com o jitter do TAA). O chão do mundo precisa ficar sempre atrás de qualquer superfície do
//! projeto. Pula sem GPU/adaptador.

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneHash, SceneSnapshot};
use render_core::settings::{GroundMode, RenderSettings};
use render_core::{Camera, Vec3};
use render_service::frame_graph::FrameGraph;

/// Um dispositivo wgpu por vez (vários ao mesmo tempo derrubam o driver).
static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 320;
const H: u32 = 180;

/// Piso de 40 × 40 m cujo topo está exatamente em z = 0 (cota do chão do mundo).
fn scene() -> SceneSnapshot {
    let positions = vec![-20.0, -20.0, 0.0, 20.0, -20.0, 0.0, 20.0, 20.0, 0.0, -20.0, 20.0, 0.0];
    let arrays = MeshArrays {
        positions,
        normals: [0.0, 0.0, 1.0].repeat(4),
        uvs: Vec::new(),
        indices: vec![0, 1, 2, 0, 2, 3],
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: 6,
        material_id: Some("piso".to_owned()),
    }];
    let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("piso", arrays, groups)]);
    let mut material = common::material("piso");
    material.color = "#c04030".to_owned();
    snapshot.materials.push(material);
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn center_pixel(pixels: &[u8]) -> [u8; 3] {
    let at = (((H / 2) * W + W / 2) * 4) as usize;
    [pixels[at], pixels[at + 1], pixels[at + 2]]
}

/// Maior diferença por canal numa janela 9 × 9 em torno do centro entre dois quadros.
fn window_max_diff(a: &[u8], b: &[u8]) -> u8 {
    let mut worst = 0u8;
    for y in (H / 2 - 4)..=(H / 2 + 4) {
        for x in (W / 2 - 4)..=(W / 2 + 4) {
            let at = ((y * W + x) * 4) as usize;
            for c in 0..3 {
                worst = worst.max(a[at + c].abs_diff(b[at + c]));
            }
        }
    }
    worst
}

#[test]
fn piso_na_cota_do_chao_do_mundo_nao_briga_em_profundidade() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut graph = match FrameGraph::new(W, H) {
        Ok(graph) => graph,
        Err(error) => {
            eprintln!("piso_sobre_chao: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    let snapshot = scene();
    // (posição da câmera): ~6 m (de cima), ~25 m e ~90 m (rasante), todas olhando o centro do piso.
    let cameras = [Vec3::new(0.0, -2.0, 6.0), Vec3::new(0.0, -22.0, 12.0), Vec3::new(0.0, -85.0, 30.0)];
    for (index, eye) in cameras.iter().enumerate() {
        let camera = Camera {
            fov_y: 40.0_f32.to_radians(),
            near: 0.1,
            far: 1000.0,
            ..Camera::look_at(*eye, Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0))
        };
        for taa in [false, true] {
            let mut settings = RenderSettings::default();
            settings.atmosphere.exposure.auto = false;
            settings.quality.temporal_aa = taa;

            // Referência: o mesmo piso sem chão do mundo.
            settings.ground.mode = GroundMode::None;
            let reference = graph.run_frame(&snapshot, &camera, &settings).expect("frame sem chão").pixels;
            let expected = center_pixel(&reference);
            assert!(expected[0] > expected[2] + 20, "o piso deve ser avermelhado: {expected:?}");

            // Com o chão do mundo (padrão): 3 quadros consecutivos = 3 jitters diferentes.
            settings.ground.mode = GroundMode::Project;
            for jitter in 0..3 {
                let frame = graph.run_frame(&snapshot, &camera, &settings).expect("frame com chão").pixels;
                let got = center_pixel(&frame);
                for c in 0..3 {
                    assert!(
                        got[c].abs_diff(expected[c]) <= 2,
                        "câmera {index} taa={taa} jitter {jitter}: piso {got:?} ≠ referência {expected:?} (chão do mundo vazou)"
                    );
                }
                let diff = window_max_diff(&frame, &reference);
                assert!(
                    diff <= 2,
                    "câmera {index} taa={taa} jitter {jitter}: janela central difere {diff}/255 da referência"
                );
            }
        }
    }
}
