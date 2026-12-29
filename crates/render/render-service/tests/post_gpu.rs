//! W14a — bloom/grade ligados ao frame graph. Teste de GPU **ignorado** (só janela de qualidade):
//! renderiza a mesma cena com tudo neutro e com `bloom = 0,5` e confere (1) o neutro não executa
//! bloom/grade e o hash não muda entre execuções (é o caminho de antes: nenhum passe de pós além do
//! tonemap), e (2) o bloom aumenta o brilho ao redor de uma superfície muito clara.
//!
//! Rodar com `cargo test -p render-service --test post_gpu -- --ignored --test-threads=1`.

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneSnapshot};
use render_core::settings::{GroundMode, RenderSettings};
use render_core::{Camera, Vec3};
use render_service::frame_graph::{Frame, FrameGraph, PassStatus};

/// Um dispositivo wgpu por vez (criar vários ao mesmo tempo derruba o driver).
static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 96;
const H: u32 = 96;

/// Hash FNV-1a dos pixels neutros medido no binário **anterior** à W14a. Preencher na primeira
/// janela de GPU (o executor de CPU não roda GPU); enquanto 0, vale a checagem estrutural (nenhum
/// passe de pós executa no neutro).
const HASH_NEUTRO_ANTES: u64 = 0;

/// Quad (dois triângulos) de quatro cantos em ordem, normal +Z.
fn quad(corners: [[f32; 3]; 4], material: &str) -> (MeshArrays, Vec<MeshGroup>) {
    let mut positions = Vec::new();
    for corner in corners {
        positions.extend_from_slice(&corner);
    }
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
        material_id: Some(material.to_owned()),
    }];
    (arrays, groups)
}

/// Fundo escuro + quadrado branco pequeno (a "luz forte" que o bloom espalha).
fn bright_scene() -> SceneSnapshot {
    let ground = quad([[-30.0, -30.0, 0.0], [30.0, -30.0, 0.0], [30.0, 30.0, 0.0], [-30.0, 30.0, 0.0]], "escuro");
    let light = quad([[-0.4, -0.4, 1.5], [0.4, -0.4, 1.5], [0.4, 0.4, 1.5], [-0.4, 0.4, 1.5]], "luz");
    let mut entities = Vec::new();
    for (name, (arrays, groups)) in [("chao", ground), ("luz", light)] {
        entities.push(common::inline_mesh_entity(name, arrays, groups));
    }
    let mut snapshot = common::inline_snapshot(1, entities);
    for (id, color) in [("escuro", "#080808"), ("luz", "#ffffff")] {
        let mut material = common::material(id);
        material.color = color.to_owned();
        // Superfície lisa: o quadrado branco devolve o sol quase especular.
        material.gloss = 0.9;
        snapshot.materials.push(material);
    }
    snapshot.scene_hash = render_core::scene::SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn camera() -> Camera {
    Camera {
        fov_y: 35.0_f32.to_radians(),
        near: 0.1,
        far: 500.0,
        ..Camera::look_at(Vec3::new(0.0, -6.0, 3.0), Vec3::new(0.0, 0.0, 1.0), Vec3::new(0.0, 0.0, 1.0))
    }
}

/// Tudo neutro: sem bloom, vinheta, saturação, temperatura e auto-contraste; exposição manual.
fn neutral_settings() -> RenderSettings {
    let mut settings = RenderSettings::default();
    settings.ground.mode = GroundMode::None;
    settings.shadows.enabled = false;
    settings.quality.temporal_aa = false;
    settings.atmosphere.exposure.auto = false;
    settings.atmosphere.exposure.ev = 0.0;
    settings.atmosphere.clouds.density = 0.0;
    settings.atmosphere.clouds.cirrus = 0.0;
    settings.atmosphere.grade.bloom = 0.0;
    settings.atmosphere.grade.vignette = 0.0;
    settings.atmosphere.grade.saturation = 1.0;
    settings.atmosphere.grade.color_temperature = 6500.0;
    settings.atmosphere.grade.color_temperature_strength = 0.0;
    settings.atmosphere.grade.auto_contrast = false;
    // W76: a nitidez adaptativa nasce ligada; o caso "neutro" desta janela é o de antes da ficha
    // (nenhum passe de pós além do tonemap), então ela é desligada aqui de propósito.
    settings.quality.sharpness = Some(render_core::settings::SharpnessSettings {
        enabled: false,
        strength: f64::from(render_post::params::SHARPEN_STRENGTH_DEFAULT),
    });
    settings
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn status(frame: &Frame, id: &str) -> PassStatus {
    frame
        .stats
        .passes
        .iter()
        .find(|pass| pass.id == id)
        .unwrap_or_else(|| panic!("passe {id} ausente"))
        .status
}

fn luma(frame: &Frame, x: u32, y: u32) -> f32 {
    let offset = ((y * frame.width + x) * 4) as usize;
    0.2126 * f32::from(frame.pixels[offset]) + 0.7152 * f32::from(frame.pixels[offset + 1]) + 0.0722 * f32::from(frame.pixels[offset + 2])
}

/// Ponto mais claro do frame (o quadrado branco) e a média de um quadrado `2r+1` em volta dele.
fn brightest_window_mean(frame: &Frame, radius: u32) -> f64 {
    let mut best = (0, 0, f32::MIN);
    for y in 0..frame.height {
        for x in 0..frame.width {
            let value = luma(frame, x, y);
            if value > best.2 {
                best = (x, y, value);
            }
        }
    }
    let (cx, cy) = (best.0, best.1);
    let mut sum = 0.0_f64;
    let mut count = 0_u32;
    for y in cy.saturating_sub(radius)..=(cy + radius).min(frame.height - 1) {
        for x in cx.saturating_sub(radius)..=(cx + radius).min(frame.width - 1) {
            sum += f64::from(luma(frame, x, y));
            count += 1;
        }
    }
    sum / f64::from(count)
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn neutro_nao_executa_pos_e_bloom_acende_ao_redor_da_luz() {
    let _lock = GPU_LOCK.lock().expect("lock da GPU");
    let mut graph = match FrameGraph::new(W, H) {
        Ok(graph) => graph,
        Err(error) => {
            eprintln!("post_gpu: sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    graph.set_gi_override(Some(false));
    graph.set_ssr_override(Some(false));
    let scene = bright_scene();
    let camera = camera();

    // (1) Neutro: nenhum passe de pós além do tonemap; hash estável entre execuções.
    let neutral = graph.run_frame(&scene, &camera, &neutral_settings()).expect("frame neutro");
    for id in ["bloom-down", "bloom-up", "sharpen"] {
        assert!(matches!(status(&neutral, id), PassStatus::NoOp(_)), "{id} executou no neutro");
    }
    let neutral_hash = fnv1a(&neutral.pixels);
    if HASH_NEUTRO_ANTES != 0 {
        assert_eq!(neutral_hash, HASH_NEUTRO_ANTES, "o caminho neutro mudou os bytes");
    }
    let neutral_again = graph.run_frame(&scene, &camera, &neutral_settings()).expect("segundo frame neutro");
    assert_eq!(neutral_hash, fnv1a(&neutral_again.pixels), "neutro não é determinístico");

    // (2) Bloom 0,5: os dois nós executam e a vizinhança da luz fica mais clara.
    let mut bloom_settings = neutral_settings();
    bloom_settings.atmosphere.grade.bloom = 0.5;
    let bloom = graph.run_frame(&scene, &camera, &bloom_settings).expect("frame com bloom");
    assert!(matches!(status(&bloom, "bloom-down"), PassStatus::Executed));
    assert!(matches!(status(&bloom, "bloom-up"), PassStatus::Executed));
    // A grade continua neutra: só o bloom entrou.
    assert!(matches!(status(&bloom, "sharpen"), PassStatus::NoOp(_)));
    assert_ne!(neutral_hash, fnv1a(&bloom.pixels), "bloom 0,5 mudou a imagem");

    let before = brightest_window_mean(&neutral, 12);
    let after = brightest_window_mean(&bloom, 12);
    // O peso 0,5 soma a pirâmide borrada ao HDR: a janela em volta da luz tem de clarear.
    assert!(after > before + 1.0, "bloom não clareou ao redor da luz: {before} → {after}");
}
