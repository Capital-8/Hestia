//! Regressão de iluminação interna (noite/dia/porta indireta): garante ausência de cantos pretos,
//! desligamento de portais à noite, WRS estratificado entre múltiplas luminárias e iluminação
//! indireta coerente em cômodo em L e cômodo iluminado apenas através de porta aberta.

mod common;

use render_core::scene::{LightKind, MeshArrays, MeshGroup, SceneHash, SceneLight, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_core::{Camera, Vec3};
use render_service::captura_blocos::TiledCaptureOptions;
use render_service::frame_graph::FrameGraph;

const PATHTRACE_WGSL: &str = include_str!("../../render-raster/src/shaders/pathtrace.wgsl");
const FRAME_GRAPH_RS: &str = include_str!("../src/frame_graph.rs");

static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn contratos_de_iluminacao_interna_e_noite_estao_ativos() {
    // Portais nunca disparam raios para o céu noturno (`daylight > 0.15`).
    assert!(
        FRAME_GRAPH_RS.contains("daylight > 0.15"),
        "portal_flag deve exigir daylight > 0.15 para não desperdiçar amostras à noite"
    );
    // WRS estratificado (4 estratos no primário, 2 nos rebatimentos) impede luz ocluída de zerar cômodo vizinho.
    assert!(
        PATHTRACE_WGSL.contains("select(2u, 4u, is_primary)") && PATHTRACE_WGSL.contains("var res_w_sum = array<f32, 4>"),
        "pt_eval_direct_nee deve usar WRS estratificado"
    );
    // Todos os rebatimentos orçados devem permanecer ativos e roleta russa imparcial.
    assert!(
        PATHTRACE_WGSL.contains("let eff_max_bounces = max_bounces;") && PATHTRACE_WGSL.contains("let surv = clamp(peak, PT_RR_MIN_PROB, PT_RR_MAX_PROB);"),
        "rebatimentos e roleta russa devem permanecer sem teto artificial"
    );
    // Luzes locais em todos os rebatimentos para propagar entre cômodos.
    assert!(
        PATHTRACE_WGSL.contains("pt_eval_direct_nee_foliage(p, n, geom_n, v, albedo, f0, rough, metal, sheen, foliage_trans, diffuse_bounces == 0u && glass_steps == 0u, true, &rng)"),
        "luzes locais devem contribuir em todos os rebatimentos"
    );
}

fn add_box(snapshot: &mut SceneSnapshot, id: &str, kind: &str, mat: &str, [x0, y0, z0]: [f32; 3], [x1, y1, z1]: [f32; 3]) {
    let positions = vec![x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1];
    let indices = vec![
        0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
    ];
    let arrays = MeshArrays {
        positions,
        normals: Vec::new(),
        uvs: Vec::new(),
        indices,
        wind_weights: Vec::new(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: 36,
        material_id: Some(mat.to_owned()),
    }];
    let mut ent = common::inline_mesh_entity(id, arrays, groups);
    ent.kind = kind.to_owned();
    snapshot.entities.push(ent);
}

fn luma_slice(rgba: &[u8]) -> Vec<f32> {
    rgba.chunks_exact(4)
        .map(|p| (0.2126 * f32::from(p[0]) + 0.7152 * f32::from(p[1]) + 0.0722 * f32::from(p[2])) / 255.0)
        .collect()
}

fn render_spp(graph: &mut FrameGraph, scene: &SceneSnapshot, cam: &Camera, settings: &RenderSettings, w: u32, h: u32, spp: u32) -> Vec<u8> {
    let mut prog = |_, _| {};
    let mut opts = TiledCaptureOptions {
        target_w: w,
        target_h: h,
        explicit_samples: Some(spp),
        live: None,
        cancel: &|| false,
        stop: &|| false,
        deadline_at: None,
        on_progress: &mut prog,
        run_final_oidn: false,
        base: None,
    };
    graph.run_tiled_capture(scene, cam, settings, &mut opts).expect("tiled capture").frame.pixels
}

fn night_settings() -> RenderSettings {
    let mut s: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings");
    s.atmosphere.time_of_day = 22.0;
    s.atmosphere.clouds.density = 0.0;
    s.quality.ai_denoise = Some(false);
    s
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn comodo_em_l_com_luminaria_no_canto_ilumina_canto_oposto_sem_descarte() {
    let _guard = GPU_LOCK.lock().unwrap();
    let (w, h) = (320, 180);
    let Ok(mut graph) = FrameGraph::new(w, h) else {
        return;
    };
    let mut scene = common::empty_snapshot(1);
    let mut mat = common::material("parede");
    mat.color = "#d6d4ce".to_owned();
    scene.materials.push(mat);

    // Cômodo em L fechado: braço sul x=[0,8], y=[0,4]; braço leste x=[4,8], y=[4,8].
    add_box(&mut scene, "f", "floor", "parede", [-0.2, -0.2, -0.2], [8.2, 8.2, 0.0]);
    add_box(&mut scene, "c", "ceiling", "parede", [-0.2, -0.2, 2.8], [8.2, 8.2, 3.0]);
    add_box(&mut scene, "w1", "wall", "parede", [-0.2, 0.0, 0.0], [0.0, 4.0, 2.8]);
    add_box(&mut scene, "w2", "wall", "parede", [0.0, 4.0, 0.0], [4.0, 4.2, 2.8]);
    add_box(&mut scene, "w3", "wall", "parede", [3.8, 4.0, 0.0], [4.0, 8.0, 2.8]);
    add_box(&mut scene, "w4", "wall", "parede", [4.0, 8.0, 0.0], [8.0, 8.2, 2.8]);
    add_box(&mut scene, "w5", "wall", "parede", [8.0, 0.0, 0.0], [8.2, 8.0, 2.8]);
    add_box(&mut scene, "w6", "wall", "parede", [0.0, -0.2, 0.0], [8.0, 0.0, 2.8]);

    // Luminária forte apenas no braço norte (sem visão direta do canto oeste x=0.2, y=1.0).
    scene.lights.push(SceneLight {
        id: "l_norte".to_owned(),
        kind: LightKind::Point,
        position: Vec3::new(6.0, 6.8, 2.2),
        color: "#ffe8b8".to_owned(),
        intensity: 600.0,
        unit: "cd".to_owned(),
        cast_shadow: true,
        ..Default::default()
    });
    let cam = Camera {
        position: Vec3::new(3.4, 2.0, 1.4),
        target: Vec3::new(0.0, 1.0, 1.2),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 0.9,
        ..Default::default()
    };
    scene.camera = cam;
    scene.scene_hash = SceneHash::sha256(render_core::scene_hash(&scene));
    let settings = night_settings();

    let test_px = render_spp(&mut graph, &scene, &cam, &settings, w, h, 103);
    let ref_px = render_spp(&mut graph, &scene, &cam, &settings, w, h, 256);
    let test_l = luma_slice(&test_px);
    let ref_l = luma_slice(&ref_px);
    let test_mean: f32 = test_l.iter().sum::<f32>() / test_l.len() as f32;
    let ref_mean: f32 = ref_l.iter().sum::<f32>() / ref_l.len() as f32;
    assert!(ref_mean > 0.02, "canto oposto deve receber luz indireta na referência: {ref_mean:.4}");
    let rel_err = (test_mean - ref_mean).abs() / ref_mean.max(1e-4);
    assert!(rel_err <= 0.05, "média 103 spp divergiu da referência 256 spp: {test_mean:.4} vs {ref_mean:.4}");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn comodo_iluminado_so_pela_porta_aberta_recebe_luz_rebatida() {
    let _guard = GPU_LOCK.lock().unwrap();
    let (w, h) = (320, 180);
    let Ok(mut graph) = FrameGraph::new(w, h) else {
        return;
    };
    let mut scene = common::empty_snapshot(1);
    let mut mat = common::material("parede");
    mat.color = "#d6d4ce".to_owned();
    scene.materials.push(mat);

    // Dois cômodos fechados separados por parede com porta aberta y=[1.5, 2.4], z=[0, 2.1].
    add_box(&mut scene, "f", "floor", "parede", [-0.2, -0.2, -0.2], [8.4, 4.2, 0.0]);
    add_box(&mut scene, "c", "ceiling", "parede", [-0.2, -0.2, 2.8], [8.4, 4.2, 3.0]);
    add_box(&mut scene, "ww", "wall", "parede", [-0.2, 0.0, 0.0], [0.0, 4.0, 2.8]);
    add_box(&mut scene, "we", "wall", "parede", [8.2, 0.0, 0.0], [8.4, 4.0, 2.8]);
    add_box(&mut scene, "ws", "wall", "parede", [0.0, -0.2, 0.0], [8.2, 0.0, 2.8]);
    add_box(&mut scene, "wn", "wall", "parede", [0.0, 4.0, 0.0], [8.2, 4.2, 2.8]);
    add_box(&mut scene, "d_s", "wall", "parede", [4.0, 0.0, 0.0], [4.2, 1.5, 2.8]);
    add_box(&mut scene, "d_n", "wall", "parede", [4.0, 2.4, 0.0], [4.2, 4.0, 2.8]);
    add_box(&mut scene, "d_h", "wall", "parede", [4.0, 1.5, 2.1], [4.2, 2.4, 2.8]);

    // Luminárias SOMENTE no cômodo A (x=[0,4]). Cômodo B (x=[4.2,8.2]) tem ZERO luzes e ZERO janelas.
    scene.lights.push(SceneLight {
        id: "l_a".to_owned(),
        kind: LightKind::Point,
        position: Vec3::new(2.9, 2.0, 1.8),
        color: "#ffdf9e".to_owned(),
        intensity: 380.0,
        unit: "cd".to_owned(),
        cast_shadow: true,
        ..Default::default()
    });
    let cam = Camera {
        position: Vec3::new(7.6, 3.5, 1.4),
        target: Vec3::new(4.0, 1.5, 1.25),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 0.95,
        ..Default::default()
    };
    scene.camera = cam;
    scene.scene_hash = SceneHash::sha256(render_core::scene_hash(&scene));
    let settings = night_settings();

    let test_px = render_spp(&mut graph, &scene, &cam, &settings, w, h, 103);
    let ref_px = render_spp(&mut graph, &scene, &cam, &settings, w, h, 256);
    let test_l = luma_slice(&test_px);
    let ref_l = luma_slice(&ref_px);
    let black_test = test_l.iter().filter(|&&v| v < 2.0 / 255.0).count();
    let black_ref = ref_l.iter().filter(|&&v| v < 2.0 / 255.0).count();
    assert!(
        black_test <= black_ref + (test_l.len() / 500),
        "cômodo via porta gerou cantos pretos extras: {black_test} vs ref {black_ref}"
    );
    let test_mean: f32 = test_l.iter().sum::<f32>() / test_l.len() as f32;
    let ref_mean: f32 = ref_l.iter().sum::<f32>() / ref_l.len() as f32;
    assert!((test_mean - ref_mean).abs() / ref_mean.max(1e-4) <= 0.05);
}
