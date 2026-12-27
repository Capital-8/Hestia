//! Destaque de material do conta-gotas no motor: o material marcado recebe verde translúcido e
//! contorno; o resto da imagem fica idêntico. Teste de GPU: `#[ignore]`, roda só na validação de
//! qualidade (`cargo test -p render-service --test highlight_gpu -- --ignored --test-threads=1`).

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneHash, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_core::{Camera, Vec3};
use render_service::frame_graph::{FrameGraph, HighlightFrame};
use std::collections::HashSet;

static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 320;
const H: u32 = 180;

/// Duas faixas lado a lado no mesmo plano: `m_alvo` (x < 0) e `m_outro` (x > 0).
fn scene() -> SceneSnapshot {
    let positions = vec![
        -4.0, -3.0, 0.0, 0.0, -3.0, 0.0, 0.0, 3.0, 0.0, -4.0, 3.0, 0.0, //
        0.0, -3.0, 0.0, 4.0, -3.0, 0.0, 4.0, 3.0, 0.0, 0.0, 3.0, 0.0,
    ];
    let arrays = MeshArrays {
        positions,
        normals: [0.0, 0.0, 1.0].repeat(8),
        uvs: Vec::new(),
        indices: vec![0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
        wind_weights: Vec::new(),
    };
    let groups = vec![
        MeshGroup {
            start: 0,
            count: 6,
            material_id: Some("m_alvo~v1".to_owned()),
        },
        MeshGroup {
            start: 6,
            count: 6,
            material_id: Some("m_outro".to_owned()),
        },
    ];
    let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("faixas", arrays, groups)]);
    let mut a = common::material("m_alvo~v1");
    a.color = "#b04030".to_owned();
    let mut b = common::material("m_outro");
    b.color = "#3040b0".to_owned();
    snapshot.materials.push(a);
    snapshot.materials.push(b);
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn quadro(graph: &mut FrameGraph, scene: &SceneSnapshot, camera: &Camera, settings: &RenderSettings) -> Vec<u8> {
    let mut pixels = Vec::new();
    for _ in 0..8 {
        graph.run_preview_frame(scene, camera, settings).expect("quadro da prévia");
        graph.aguardar_gpu().expect("gpu");
        if let Some(ready) = graph.poll_preview_readback().expect("leitura") {
            pixels = ready.pixels;
        }
    }
    assert!(!pixels.is_empty(), "a prévia não devolveu pixels");
    pixels
}

fn px(pixels: &[u8], x: u32, y: u32) -> [u8; 3] {
    let at = ((y * W + x) * 4) as usize;
    [pixels[at], pixels[at + 1], pixels[at + 2]]
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn destaque_pinta_so_o_material_marcado_e_desliga_sem_resto() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let mut graph = match FrameGraph::new(W, H) {
        Ok(g) => g,
        Err(error) => {
            eprintln!("highlight_gpu: ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    graph.set_gi_override(Some(false));
    graph.set_ssr_override(Some(false));
    let snapshot = scene();
    let camera = Camera {
        fov_y: 50.0_f32.to_radians(),
        near: 0.1,
        far: 100.0,
        ..Camera::look_at(Vec3::new(0.0, -0.01, 9.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 1.0, 0.0))
    };
    let mut settings = RenderSettings::default();
    settings.atmosphere.exposure.auto = false;
    settings.quality.temporal_aa = false;
    settings.atmosphere.grade.bloom = 0.0;
    settings.atmosphere.clouds.density = 0.0;
    settings.atmosphere.clouds.cirrus = 0.0;

    let base = quadro(&mut graph, &snapshot, &camera, &settings);
    let (esq, dir) = (px(&base, W / 4, H / 2), px(&base, 3 * W / 4, H / 2));

    // Só preenchimento (pulso no pico): o alvo ganha verde, o outro não muda.
    let ids: HashSet<String> = ["m_alvo".to_owned()].into_iter().collect();
    graph.set_highlight(Some(HighlightFrame {
        ids,
        fill_alpha: 0.42,
        outline_alpha: 1.0,
    }));
    let com = quadro(&mut graph, &snapshot, &camera, &settings);
    let (esq2, dir2) = (px(&com, W / 4, H / 2), px(&com, 3 * W / 4, H / 2));
    assert!(
        esq2[1] > esq2[0] && esq2[0] + 40 < esq[0] && esq2[1] > esq[1],
        "o material marcado devia virar verde: {esq:?} -> {esq2:?}"
    );
    for c in 0..3 {
        assert!(dir2[c].abs_diff(dir[c]) <= 2, "o outro material não pode mudar: {dir:?} -> {dir2:?}");
    }
    // Contorno na divisa entre os dois materiais (silhueta da máscara).
    let borda = px(&com, W / 2, H / 2);
    assert!(borda[1] > borda[0] && borda[1] > borda[2] + 30, "contorno verde na divisa: {borda:?}");

    // Desligar devolve a imagem original.
    graph.set_highlight(None);
    let depois = quadro(&mut graph, &snapshot, &camera, &settings);
    assert_eq!(px(&depois, W / 4, H / 2), esq);
    assert_eq!(px(&depois, W / 2, H / 2), px(&base, W / 2, H / 2));
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn destaque_nao_derruba_o_tempo_do_quadro() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let Ok(mut graph) = FrameGraph::new(W, H) else { return };
    let snapshot = scene();
    let camera = Camera {
        fov_y: 50.0_f32.to_radians(),
        near: 0.1,
        far: 100.0,
        ..Camera::look_at(Vec3::new(0.0, -0.01, 9.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 1.0, 0.0))
    };
    let mut settings = RenderSettings::default();
    settings.atmosphere.exposure.auto = false;
    let medir = |graph: &mut FrameGraph| {
        for _ in 0..10 {
            graph.run_preview_frame(&snapshot, &camera, &settings).expect("aquece");
        }
        graph.aguardar_gpu().unwrap();
        let t0 = std::time::Instant::now();
        for _ in 0..60 {
            graph.run_preview_frame(&snapshot, &camera, &settings).expect("quadro");
            graph.aguardar_gpu().unwrap();
            let _ = graph.poll_preview_readback();
        }
        t0.elapsed().as_secs_f64() * 1000.0 / 60.0
    };
    let sem = medir(&mut graph);
    let ids: HashSet<String> = ["m_alvo".to_owned()].into_iter().collect();
    graph.set_highlight(Some(HighlightFrame {
        ids,
        fill_alpha: 0.3,
        outline_alpha: 1.0,
    }));
    let com = medir(&mut graph);
    eprintln!("highlight_gpu: quadro sem destaque {sem:.2} ms, com destaque {com:.2} ms");
    assert!(com < sem * 1.25 + 0.5, "o destaque custou demais: {sem:.2} -> {com:.2} ms");
}
