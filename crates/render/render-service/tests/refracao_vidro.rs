//! Regressão de refração em vidro: evita degrau vertical próximo à borda esquerda da tela e
//! vazamento/tracejado junto a montantes escuros de esquadria. Teste de GPU (`#[ignore]`).

mod common;

use render_core::scene::{AlphaMode, MeshArrays, MeshGroup, SceneEntity, SceneHash, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_core::{Camera, Vec3};
use render_service::frame_graph::FrameGraph;

static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 640;
const H: u32 = 360;

fn quad_entity(id: &str, mat_id: &str, corners: [[f32; 3]; 4], normal: [f32; 3]) -> SceneEntity {
    let mut positions = Vec::with_capacity(12);
    for c in corners {
        positions.extend_from_slice(&c);
    }
    let arrays = MeshArrays {
        positions,
        normals: normal.repeat(4),
        uvs: Vec::new(),
        indices: vec![0, 1, 2, 0, 2, 3],
        wind_weights: Vec::new(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: 6,
        material_id: Some(mat_id.to_owned()),
    }];
    common::inline_mesh_entity(id, arrays, groups)
}

fn cena_vidro_esquadria() -> SceneSnapshot {
    // Parede clara de fundo ao longo do plano y = 4,0 m.
    let fundo = quad_entity(
        "parede.fundo",
        "m_parede",
        [[-8.0, 4.0, -4.0], [8.0, 4.0, -4.0], [8.0, 4.0, 6.0], [-8.0, 4.0, 6.0]],
        [0.0, -1.0, 0.0],
    );
    // Vidro oblíquo cobrindo a borda esquerda e boa parte da vista (y entre 1,4 e 2,6 m).
    let vidro = quad_entity(
        "esquadria.vidro",
        "m_vidro",
        [[-4.5, 1.4, -1.0], [3.5, 2.6, -1.0], [3.5, 2.6, 3.5], [-4.5, 1.4, 3.5]],
        [0.148, -0.989, 0.0],
    );
    // Montante escuro vertical levemente inclinado em perspectiva, 2 cm à frente do vidro.
    let montante = quad_entity(
        "esquadria.montante",
        "m_montante",
        [[-0.08, 2.02, -1.0], [0.06, 2.04, -1.0], [0.16, 2.06, 3.5], [0.02, 2.04, 3.5]],
        [0.148, -0.989, 0.0],
    );
    let mut snapshot = common::inline_snapshot(1, vec![fundo, vidro, montante]);
    let mut m_parede = common::material("m_parede");
    m_parede.color = "#e8e4dc".to_owned();
    let mut m_vidro = common::material("m_vidro");
    m_vidro.color = "#d6e2e4".to_owned();
    m_vidro.opacity = 0.25;
    m_vidro.ior = Some(1.5);
    m_vidro.gloss = 0.95;
    m_vidro.alpha_mode = AlphaMode::Blend;
    let mut m_montante = common::material("m_montante");
    m_montante.color = "#101010".to_owned();
    m_montante.gloss = 0.1;
    snapshot.materials.extend([m_parede, m_vidro, m_montante]);
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn luma(pixels: &[u8], x: u32, y: u32) -> f32 {
    let at = ((y * W + x) * 4) as usize;
    0.2126 * f32::from(pixels[at]) + 0.7152 * f32::from(pixels[at + 1]) + 0.0722 * f32::from(pixels[at + 2])
}

#[test]
#[ignore = "gpu: regressao de refracao em vidro"]
fn vidro_sem_degrau_na_borda_esquerda_nem_tracejado_junto_ao_montante() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let mut graph = match FrameGraph::new(W, H) {
        Ok(g) => g,
        Err(error) => {
            eprintln!("refracao_vidro: ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    graph.set_gi_override(Some(false));
    graph.set_ssr_override(Some(true));
    let snapshot = cena_vidro_esquadria();
    let camera = Camera {
        fov_y: 48.0_f32.to_radians(),
        near: 0.1,
        far: 100.0,
        ..Camera::look_at(Vec3::new(-0.8, -0.5, 1.3), Vec3::new(0.0, 2.0, 1.2), Vec3::new(0.0, 0.0, 1.0))
    };
    let mut settings = RenderSettings::default();
    settings.atmosphere.exposure.auto = false;
    settings.quality.temporal_aa = false;
    settings.atmosphere.grade.bloom = 0.0;
    settings.atmosphere.clouds.density = 0.0;
    settings.atmosphere.clouds.cirrus = 0.0;

    let mut pixels = Vec::new();
    for _ in 0..4 {
        graph.run_preview_frame(&snapshot, &camera, &settings).expect("quadro da prévia");
        graph.aguardar_gpu().expect("gpu");
        if let Some(ready) = graph.poll_preview_readback().expect("leitura") {
            pixels = ready.pixels;
        }
    }
    assert!(!pixels.is_empty(), "a prévia não devolveu pixels");

    // 1) Sem degrau vertical perto da borda esquerda da imagem (faixa horizontal central).
    let y_mid = H / 2;
    let mut max_step_borda = 0.0_f32;
    for x in 3..(W / 4) {
        let step = (luma(&pixels, x, y_mid) - luma(&pixels, x - 1, y_mid)).abs();
        max_step_borda = max_step_borda.max(step);
    }
    assert!(
        max_step_borda < 8.0,
        "degrau vertical detectado perto da borda esquerda: Δluma={max_step_borda:.2}"
    );

    // 2) Localiza o montante escuro na linha central e verifica ausência de vazamento/tracejado ao lado.
    let mut montante_x = None;
    for x in (W / 4)..(3 * W / 4) {
        if luma(&pixels, x, y_mid) < 60.0 {
            montante_x = Some(x);
            break;
        }
    }
    let mx = montante_x.expect("montante escuro deveria estar visível na linha central");
    let mut max_step_vert = 0.0_f32;
    for dx in 3..=10_u32 {
        let x = mx.saturating_sub(dx);
        for y in (H / 3)..(2 * H / 3) {
            let l_cur = luma(&pixels, x, y);
            let l_prev = luma(&pixels, x, y - 1);
            assert!(l_cur > 70.0, "vazamento escuro do montante no vidro em ({x}, {y}): luma={l_cur:.1}");
            max_step_vert = max_step_vert.max((l_cur - l_prev).abs());
        }
    }
    assert!(
        max_step_vert < 10.0,
        "tracejado vertical detectado ao lado do montante: Δluma={max_step_vert:.2}"
    );
}
