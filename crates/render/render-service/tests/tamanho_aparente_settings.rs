//! Testes de persistência e validação GPU para tamanho aparente da Lua e do Sol (Frente 3).

mod common;

use render_atmosphere::astronomy::CelestialState;
use render_atmosphere::gpu_params::AstroUniform;
use render_atmosphere::sky_gpu::{SkyGpu, SKY_CAPTURE_FORMAT};
use render_core::scene::{MeshArrays, MeshGroup};
use render_core::settings::RenderSettings;
use render_core::{Camera, Vec3};
use render_raster::GpuContext;
use render_service::captura_blocos::TiledCaptureOptions;
use render_service::frame_graph::FrameGraph;

static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn base_settings() -> RenderSettings {
    serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings")
}

#[test]
fn settings_salva_e_abre_moon_size_e_sun_size_e_antigo_abre_em_1x() {
    let mut s = base_settings();
    assert_eq!(s.atmosphere.sun.effective_sun_size(), 1.0);
    s.atmosphere.sun.moon_size = 6.4;
    s.atmosphere.sun.sun_size = Some(4.2);

    let json = serde_json::to_string(&s).expect("serialize");
    let round: RenderSettings = serde_json::from_str(&json).expect("deserialize");
    assert!((round.atmosphere.sun.moon_size - 6.4).abs() < 1e-6);
    assert!((round.atmosphere.sun.effective_sun_size() - 4.2).abs() < 1e-6);

    // Projeto antigo sem `sunSize` mantém `1.0`.
    let legacy: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("legacy");
    assert!(legacy.atmosphere.sun.sun_size.is_none());
    assert_eq!(legacy.atmosphere.sun.effective_sun_size(), 1.0);
    assert_eq!(legacy.atmosphere.sun.moon_size, 1.0);
}

fn add_ground_slab(snapshot: &mut render_core::scene::SceneSnapshot) {
    let positions = vec![
        -12.0, -12.0, 0.0, 12.0, -12.0, 0.0, 12.0, 12.0, 0.0, -12.0, 12.0, 0.0, -12.0, -12.0, 0.1, 12.0, -12.0, 0.1, 12.0, 12.0, 0.1, -12.0, 12.0, 0.1,
    ];
    let indices = vec![
        0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
    ];
    let ent = common::inline_mesh_entity(
        "ground_slab",
        MeshArrays {
            positions,
            normals: Vec::new(),
            uvs: Vec::new(),
            indices,
            wind_weights: Vec::new(),
        },
        vec![MeshGroup {
            start: 0,
            count: 36,
            material_id: Some("piso".to_owned()),
        }],
    );
    snapshot.entities.push(ent);
}

fn mean_luma_region(rgba: &[u8], w: u32, y0: u32, y1: u32) -> f64 {
    let mut sum = 0.0_f64;
    let mut cnt = 0_u64;
    for y in y0..y1 {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            sum += (0.2126 * f64::from(rgba[i]) + 0.7152 * f64::from(rgba[i + 1]) + 0.0722 * f64::from(rgba[i + 2])) / 255.0;
            cnt += 1;
        }
    }
    sum / cnt.max(1) as f64
}

fn render_prev_and_cap(
    graph: &mut FrameGraph,
    scene: &render_core::scene::SceneSnapshot,
    cam: &Camera,
    settings: &RenderSettings,
    w: u32,
    h: u32,
) -> (Vec<u8>, Vec<u8>) {
    let mut prev = None;
    for _ in 0..8 {
        prev = Some(graph.run_frame(scene, cam, settings).expect("prev"));
    }
    let pf = prev.expect("prev");
    let mut prog = |_, _| {};
    let mut opts = TiledCaptureOptions {
        target_w: w,
        target_h: h,
        explicit_samples: Some(8),
        live: None,
        cancel: &|| false,
        stop: &|| false,
        deadline_at: None,
        on_progress: &mut prog,
        run_final_oidn: false,
        base: None,
    };
    let cap = graph.run_tiled_capture(scene, cam, settings, &mut opts).expect("cap").frame;
    (pf.pixels, cap.pixels)
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn mapa_hd_sob_demanda_previa_igual_captura_e_chao_invariante() {
    let _guard = GPU_LOCK.lock().unwrap();

    // 1. Mapa lunar HD 2048×1024 carrega exclusivamente quando moon_scale > 1×.
    {
        let gpu = GpuContext::new_blocking().expect("GPU");
        let mut sky = SkyGpu::new(&gpu.device, &gpu.queue, 128, 128, SKY_CAPTURE_FORMAT);
        assert!(!sky.moon_hd_loaded(), "em 1× não deve decodificar o mapa HD");
        sky.ensure_moon_hd(&gpu.device, &gpu.queue, 1.0);
        assert!(!sky.moon_hd_loaded(), "em 1.0× deve manter o mapa padrão");
        assert!(sky.ensure_moon_hd(&gpu.device, &gpu.queue, 3.0), "acima de 1× deve carregar o mapa HD");
        assert!(sky.moon_hd_loaded());
    }

    // 2. Luz no chão idêntica entre 1× e 5× (Lua cheia à noite e Sol de tarde) + prévia = captura.
    let (w, h) = (320_u32, 240_u32);
    let mut graph = FrameGraph::new(w, h).expect("FrameGraph");
    let mut scene = common::empty_snapshot(1);
    let mut mat = common::material("piso");
    mat.color = "#9e9c96".to_owned();
    scene.materials.push(mat);
    add_ground_slab(&mut scene);

    // Lua cheia alta.
    let mut s_moon = base_settings();
    s_moon.atmosphere.date = "2026-10-25".to_owned();
    s_moon.atmosphere.time_of_day = 21.5;
    s_moon.atmosphere.time_zone = -3;
    s_moon.atmosphere.latitude = -23.55;
    s_moon.atmosphere.longitude = -46.63;
    s_moon.atmosphere.clouds.density = 0.0;
    s_moon.atmosphere.exposure.auto = false;
    s_moon.atmosphere.exposure.ev = -8.0;
    s_moon.atmosphere.grade.bloom = 0.0;
    let c_moon = CelestialState::from_settings(&s_moon);
    let cam_moon = Camera {
        position: Vec3::new(0.0, -5.0, 1.5),
        target: Vec3::new(
            c_moon.moon.dir_world[0] * 30.0,
            -5.0 + c_moon.moon.dir_world[1] * 30.0,
            1.5 + (c_moon.moon.dir_world[2] - 0.10) * 30.0,
        ),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 0.72,
        ..Default::default()
    };

    s_moon.atmosphere.sun.moon_size = 1.0;
    let (_, cap_m1) = render_prev_and_cap(&mut graph, &scene, &cam_moon, &s_moon, w, h);
    s_moon.atmosphere.sun.moon_size = 5.0;
    let (prev_m5, cap_m5) = render_prev_and_cap(&mut graph, &scene, &cam_moon, &s_moon, w, h);

    let g_m1 = mean_luma_region(&cap_m1, w, (h * 75) / 100, h);
    let g_m5 = mean_luma_region(&cap_m5, w, (h * 75) / 100, h);
    assert!(
        (g_m1 - g_m5).abs() <= 0.005,
        "chão à noite não pode mudar entre Lua 1× ({g_m1:.4}) e 5× ({g_m5:.4})"
    );
    let g_m5_prev = mean_luma_region(&prev_m5, w, (h * 75) / 100, h);
    assert!(
        (g_m5_prev - g_m5).abs() <= 0.03,
        "prévia e captura devem bater no chão ({g_m5_prev:.4} vs {g_m5:.4})"
    );

    // Sol de dia.
    let mut s_sun = base_settings();
    s_sun.atmosphere.date = "2026-10-25".to_owned();
    s_sun.atmosphere.time_of_day = 16.0;
    s_sun.atmosphere.time_zone = -3;
    s_sun.atmosphere.latitude = -23.55;
    s_sun.atmosphere.longitude = -46.63;
    s_sun.atmosphere.clouds.density = 0.0;
    s_sun.atmosphere.exposure.auto = true;
    let c_sun = CelestialState::from_settings(&s_sun);
    let cam_sun = Camera {
        position: Vec3::new(0.0, -5.0, 1.5),
        target: Vec3::new(
            c_sun.sun.dir_world[0] * 30.0,
            -5.0 + c_sun.sun.dir_world[1] * 30.0,
            1.5 + (c_sun.sun.dir_world[2] - 0.14) * 30.0,
        ),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 0.72,
        ..Default::default()
    };

    s_sun.atmosphere.sun.sun_size = None;
    let (_, cap_s1) = render_prev_and_cap(&mut graph, &scene, &cam_sun, &s_sun, w, h);
    s_sun.atmosphere.sun.sun_size = Some(5.0);
    let (prev_s5, cap_s5) = render_prev_and_cap(&mut graph, &scene, &cam_sun, &s_sun, w, h);

    let g_s1 = mean_luma_region(&cap_s1, w, (h * 78) / 100, h);
    let g_s5 = mean_luma_region(&cap_s5, w, (h * 78) / 100, h);
    assert!(
        (g_s1 - g_s5).abs() <= 0.01,
        "chão e auto-exposição de dia devem ser invariantes entre Sol 1× ({g_s1:.4}) e 5× ({g_s5:.4})"
    );
    let g_s5_prev = mean_luma_region(&prev_s5, w, (h * 78) / 100, h);
    assert!(
        (g_s5_prev - g_s5).abs() <= 0.03,
        "prévia e captura do Sol ampliado devem bater ({g_s5_prev:.4} vs {g_s5:.4})"
    );
    let _ = std::mem::size_of::<AstroUniform>();
}
