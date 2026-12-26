//! Regressão do "chão e tudo pisca em preto com a câmera em movimento" (preset Alta): o GBuffer é
//! rasterizado com a projeção deslocada pelo jitter do TAA, e os passes que reconstroem a posição de
//! mundo a partir da profundidade (sombra RT/CSM, AO) usavam o inverso da projeção **sem** jitter. A
//! posição saía do plano a metros de distância (chão rasante) e o chão inteiro virava sombra própria
//! em algumas amostras do ciclo de 8 jitters. Pula sem GPU/adaptador.

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneHash, SceneSnapshot};
use render_core::settings::{PreviewQuality, RenderSettings};
use render_core::{Camera, Vec3};
use render_service::frame_graph::{FrameGraph, PassStatus};

/// Um dispositivo wgpu por vez (vários ao mesmo tempo derrubam o driver).
static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 320;
const H: u32 = 180;

/// Cena mínima: uma placa horizontal pequena em z = 1,5 sobre o chão sintético (z = 0, `ground.mode`
/// padrão). O chão é visto de forma rasante: a profundidade varia muito de um pixel para o seguinte.
fn scene() -> SceneSnapshot {
    let positions = vec![-1.0, -1.0, 1.5, 1.0, -1.0, 1.5, 1.0, 1.0, 1.5, -1.0, 1.0, 1.5];
    let arrays = MeshArrays {
        positions,
        normals: [0.0, 0.0, 1.0].repeat(4),
        uvs: Vec::new(),
        indices: vec![0, 1, 2, 0, 2, 3],
        wind_weights: Vec::new(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: 6,
        material_id: Some("placa".to_owned()),
    }];
    let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("placa", arrays, groups)]);
    let mut material = common::material("placa");
    material.color = "#808080".to_owned();
    snapshot.materials.push(material);
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn mean_luma(pixels: &[u8]) -> f32 {
    let sum: u64 = pixels.chunks(4).map(|px| u64::from(px[0]) + u64::from(px[1]) + u64::from(px[2])).sum();
    sum as f32 / (3 * (pixels.len() / 4)) as f32
}

#[test]
fn alta_com_taa_nao_oscila_entre_amostras_de_jitter() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut graph = match FrameGraph::new(W, H) {
        Ok(graph) => graph,
        Err(error) => {
            eprintln!("rt_taa_estavel: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    let mut settings = RenderSettings::default();
    settings.quality.preview = PreviewQuality::High;
    settings.quality.temporal_aa = true;
    // W76: isola a regressão do jitter do TAA da nitidez adaptativa (ligada por padrão).
    settings.quality.sharpness = Some(render_core::settings::SharpnessSettings {
        enabled: false,
        strength: f64::from(render_post::params::SHARPEN_STRENGTH_DEFAULT),
    });
    // EV manual: a luminância média do quadro só varia se a imagem variar.
    settings.atmosphere.exposure.auto = false;
    let camera = Camera {
        fov_y: 50.0_f32.to_radians(),
        near: 0.1,
        far: 1000.0,
        ..Camera::look_at(Vec3::new(0.0, -14.0, 2.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0))
    };
    let snapshot = scene();

    // 16 quadros = dois ciclos completos de jitter (TAA_HALTON_SAMPLES = 8), câmera parada.
    let mut means = Vec::new();
    for index in 0..16 {
        let frame = graph.run_frame(&snapshot, &camera, &settings).expect("frame");
        if index == 0 {
            let status = |id: &str| frame.stats.passes.iter().find(|pass| pass.id == id).expect("nó").status;
            assert_eq!(status("shadows-rt"), PassStatus::Executed, "o preset Alta deve rodar a sombra RT");
            assert_eq!(status("taa"), PassStatus::Executed, "o TAA deve rodar");
        }
        means.push(mean_luma(&frame.pixels));
    }
    let (min, max) = means.iter().fold((f32::MAX, f32::MIN), |(lo, hi), value| (lo.min(*value), hi.max(*value)));
    // Antes da correção a média saltava mais de 100 níveis (chão inteiro em sombra em algumas amostras).
    assert!(
        max - min < 2.0,
        "luminância média oscilou {min:.2}..{max:.2} entre amostras de jitter: {means:?}"
    );
}
