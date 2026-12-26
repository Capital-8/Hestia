//! Contrato anti-vazamento em juntas entre entidades encostadas (parede × laje de cobertura,
//! parede × laje de piso e quina parede × parede): garante que luz interna não vaze pelo lado
//! externo nem na captura final (`pathtrace` + `DDGI`) nem na prévia parada (`idle_rt` + filtro).

mod common;

use render_core::scene::{LightKind, MeshArrays, MeshGroup, SceneHash, SceneLight, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_core::{Camera, Vec3};
use render_service::captura_blocos::TiledCaptureOptions;
use render_service::frame_graph::FrameGraph;
use render_service::orcamento_quadro::Economia;
use render_service::repouso::{RefinoConfig, RefinoRepouso, REFINO_ALVO_QUADRO_MS};

const RT_CORE_WGSL: &str = include_str!("../../render-raster/src/rt/rt_core.wgsl");
const PATHTRACE_WGSL: &str = include_str!("../../render-raster/src/shaders/pathtrace.wgsl");
const IDLE_RT_WGSL: &str = include_str!("../../render-raster/src/shaders/idle_rt.wgsl");

static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn barreiras_estancas_de_triangulo_sonda_e_filtro_estao_ativas() {
    assert!(
        RT_CORE_WGSL.contains("TRI_EDGE_EPS") && RT_CORE_WGSL.contains("1.0 + TRI_EDGE_EPS"),
        "interseção tri-raio precisa de margem estanque para juntas 0 mm"
    );
    assert!(
        PATHTRACE_WGSL.contains("vis_tr.hit.prim != MISS"),
        "cache DDGI no path tracer/repouso precisa testar oclusão no BVH contra a sonda"
    );
    assert!(
        IDLE_RT_WGSL.contains("occ.hit.prim != MISS") && IDLE_RT_WGSL.contains("mid_c"),
        "filtro da prévia parada não pode cruzar paredes entre o forro interno e o beiral externo"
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

fn closed_box_scene(light_on: bool) -> SceneSnapshot {
    let mut scene = common::empty_snapshot(if light_on { 2 } else { 1 });
    let mut mat = common::material("reboco");
    mat.color = "#dcd9d2".to_owned();
    mat.gloss = 0.15;
    scene.materials.push(mat);

    // Caixa fechada de 4 paredes + laje de piso (em z=0 com beiral externo de 1 m) + laje de cobertura
    // (em z=3 com beiral externo de 1 m): encosto exato 0,000 m, sem folga nem sobreposição.
    add_box(&mut scene, "piso", "slab", "reboco", [-1.0, -1.0, -0.35], [5.0, 5.0, 0.00]);
    add_box(&mut scene, "coberta", "slab", "reboco", [-1.0, -1.0, 3.00], [5.0, 5.0, 3.35]);
    add_box(&mut scene, "par_sul", "wall", "reboco", [0.00, 0.00, 0.00], [4.00, 0.20, 3.00]);
    add_box(&mut scene, "par_norte", "wall", "reboco", [0.00, 3.80, 0.00], [4.00, 4.00, 3.00]);
    add_box(&mut scene, "par_oeste", "wall", "reboco", [0.00, 0.20, 0.00], [0.20, 3.80, 3.00]);
    add_box(&mut scene, "par_leste", "wall", "reboco", [3.80, 0.20, 0.00], [4.00, 3.80, 3.00]);

    if light_on {
        scene.lights.push(SceneLight {
            id: "l_int".to_owned(),
            kind: LightKind::Point,
            position: Vec3::new(0.8, 0.8, 2.4),
            color: "#ffe4b5".to_owned(),
            intensity: 5000.0,
            unit: "cd".to_owned(),
            range: Some(12.0),
            cast_shadow: true,
            ..Default::default()
        });
    }
    scene.scene_hash = SceneHash::sha256(render_core::scene_hash(&scene));
    scene
}

fn pitch_black_night_settings() -> RenderSettings {
    let mut s: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings");
    s.atmosphere.time_of_day = 2.0;
    s.atmosphere.date = "2026-06-15".to_owned();
    s.atmosphere.clouds.density = 0.0;
    s.atmosphere.sun.intensity = 0.0;
    s.atmosphere.sun.moon_intensity = 0.0;
    s.atmosphere.sun.star_brightness = 0.0;
    s.atmosphere.exposure.auto = false;
    s.atmosphere.exposure.ev = 0.0;
    s.quality.ai_denoise = Some(false);
    s
}

fn max_channel(rgba: &[u8]) -> u8 {
    rgba.chunks_exact(4).map(|p| p[0].max(p[1]).max(p[2])).max().unwrap_or(0)
}

#[test]
fn caixa_fechada_com_luz_interna_e_camera_fora_nao_vaza_na_captura_nem_na_previa() {
    let _guard = GPU_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let (w, h) = (160, 120);
    let Ok(mut graph) = FrameGraph::new(w, h) else {
        return;
    };
    let cam = Camera {
        position: Vec3::new(-3.2, -3.2, 1.5),
        target: Vec3::new(0.5, 0.5, 1.5),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 55.0_f32.to_radians(),
        ..Default::default()
    };
    let settings = pitch_black_night_settings();
    let scene_off = closed_box_scene(false);
    let scene_on = closed_box_scene(true);

    // 1. Captura final (DDGI + path tracer): juntas parede×cobertura, parede×piso e parede×parede.
    let mut prog = |_, _| {};
    let cap_off = {
        let mut opts = TiledCaptureOptions {
            target_w: w,
            target_h: h,
            explicit_samples: Some(24),
            live: None,
            cancel: &|| false,
            stop: &|| false,
            deadline_at: None,
            on_progress: &mut prog,
            run_final_oidn: false,
            base: None,
        };
        graph.run_tiled_capture(&scene_off, &cam, &settings, &mut opts).expect("cap off").frame.pixels
    };
    let cap_on = {
        let mut opts = TiledCaptureOptions {
            target_w: w,
            target_h: h,
            explicit_samples: Some(24),
            live: None,
            cancel: &|| false,
            stop: &|| false,
            deadline_at: None,
            on_progress: &mut prog,
            run_final_oidn: false,
            base: None,
        };
        graph.run_tiled_capture(&scene_on, &cam, &settings, &mut opts).expect("cap on").frame.pixels
    };
    let cap_max_off = max_channel(&cap_off);
    let cap_max_on = max_channel(&cap_on);
    assert!(
        cap_max_on <= cap_max_off.saturating_add(1) && cap_max_on <= 2,
        "vazamento de luz externa na captura: ligado={cap_max_on} desligado={cap_max_off}"
    );

    // 2. Prévia parada (DDGI + coleta/filtro idle_rt): mesmo cenário e câmera externa.
    let render_idle_preview = |g: &mut FrameGraph, sc: &SceneSnapshot| -> Vec<u8> {
        let cfg = RefinoConfig::from_quality(&settings.quality);
        let mut escada = RefinoRepouso::novo();
        let mut last = vec![0_u8; (w * h * 4) as usize];
        for step in 0..80_u32 {
            let t_ms = u64::from(step) * 35;
            let plano = escada.observar(t_ms, false, &cfg).plano;
            if let Some(done) = g.poll_preview_readback().ok().flatten() {
                last = done.pixels;
            }
            let f = g
                .run_preview_frame_com_repouso(sc, &cam, &settings, plano.economia_override.unwrap_or(Economia::CHEIO), &plano)
                .expect("preview frame");
            let _ = g.aguardar_gpu();
            if f.pixels.iter().any(|&v| v > 0) || last.iter().all(|&v| v == 0) {
                last = f.pixels;
            }
            if plano.estagio.em_repouso() {
                escada.registrar_tempo_quadro(12.0, REFINO_ALVO_QUADRO_MS);
                escada.registrar_quadro_submetido();
                if g.idle_rt_frames() >= 8 {
                    break;
                }
            }
        }
        last
    };
    let prv_off = render_idle_preview(&mut graph, &scene_off);
    let prv_on = render_idle_preview(&mut graph, &scene_on);
    let prv_max_off = max_channel(&prv_off);
    let prv_max_on = max_channel(&prv_on);
    assert!(
        prv_max_on <= prv_max_off.saturating_add(1) && prv_max_on <= 2,
        "vazamento de luz externa na prévia parada: ligado={prv_max_on} desligado={prv_max_off}"
    );
}
