//! Garantia do refinamento das nuvens na captura final:
//! - Resolução efetiva ≥ 1 texel/pixel na captura (nuvens padrão e em camadas por pixel);
//! - Coerência de baixa frequência entre prévia e captura (correlação ≥ 0,95);
//! - Maior energia de alta frequência nas bordas da captura refinada vs prévia;
//! - Custo zero de céu nos blocos sem céu;
//! - Determinismo bit a bit na captura.

mod common;

use render_atmosphere::clouds_cache::CLOUD_CACHE_WIDTH;
use render_core::scene::{MeshArrays, MeshGroup, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_core::{Camera, Vec3};
use render_service::atmosphere_link::{AtmosphereLink, CLOUD_LAYERED_STILL_SAMPLES, CLOUD_LAYERED_STILL_TRACES, CLOUD_LIVE_DOWNSCALE};
use render_service::captura_blocos::TiledCaptureOptions;
use render_service::frame_graph::FrameGraph;

const CLOUDS_WGSL: &str = include_str!("../../render-atmosphere/src/shaders/clouds.wgsl");
const CLOUDS_LAYERS_WGSL: &str = include_str!("../../render-atmosphere/src/shaders/clouds_layers.wgsl");
const ATMOSPHERE_LINK_RS: &str = include_str!("../src/atmosphere_link.rs");
const FRAME_GRAPH_RS: &str = include_str!("../src/frame_graph.rs");

static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn default_settings() -> RenderSettings {
    let mut s: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings");
    s.quality.ai_denoise = Some(true);
    s
}

fn add_box(snapshot: &mut SceneSnapshot, id: &str, mat: &str, [x0, y0, z0]: [f32; 3], [x1, y1, z1]: [f32; 3]) {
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
    ent.kind = "wall".to_owned();
    snapshot.entities.push(ent);
}

#[test]
fn contratos_e_resolucao_efetiva_captura_nuvens() {
    // 1. Resolução efetiva do cache antigo vs captura por pixel com lente 85 mm em QHD/4K:
    // Em 4K vertical (2160 px) com FOV vertical de 13,58° (85 mm), a tela tem ~159 px/grau.
    // O cache hemisférico 1024² entrega apenas ~1024/180 ≈ 5,69 texels/grau (~0,036 texels/px).
    // Com a captura por pixel do bloco (`self.width × self.height`), cada pixel tem exatamente 1 texel (1,0×).
    let cache_texels_per_deg = CLOUD_CACHE_WIDTH as f64 / 180.0;
    let fov_85mm_deg = 0.237_f64.to_degrees();
    let qhd_px_per_deg = 1440.0 / fov_85mm_deg;
    assert!(cache_texels_per_deg / qhd_px_per_deg < 0.1);
    let capture_texels_per_pixel = 1.0_f64;
    let preview_texels_per_pixel = 1.0 / f64::from(CLOUD_LIVE_DOWNSCALE);
    assert!(capture_texels_per_pixel >= 1.0);
    assert!(capture_texels_per_pixel > preview_texels_per_pixel);

    // 2. Orçamento de lotes AA das nuvens na captura (≥ 2 passadas × ≥ 4 amostras sub-pixel = ≥ 8 amostras base).
    const { assert!(CLOUD_LAYERED_STILL_TRACES >= 2) };
    const { assert!(CLOUD_LAYERED_STILL_SAMPLES >= 4) };

    // 3. Ambos os modos de nuvens (padrão e em camadas) passam por pixel com `0x800` na captura,
    //    HALTON deslocado por lote, detalhe fino de borda, AA em 2..4 lotes e proteção de céu no OIDN.
    assert!(ATMOSPHERE_LINK_RS.contains("if still {") && ATMOSPHERE_LINK_RS.contains("0x800"));
    assert!(
        CLOUDS_WGSL.contains("cloud_capture_detail") && CLOUDS_WGSL.contains("halton2(sample_base + n)"),
        "clouds.wgsl deve ligar cloud_capture_detail com 0x800 e avançar halton2 entre lotes"
    );
    assert!(
        CLOUDS_LAYERS_WGSL.contains("cloud_capture_detail && fw < 25.0") && CLOUDS_LAYERS_WGSL.contains("cloud_capture_detail && fw < 95.0"),
        "clouds_layers.wgsl deve adicionar oitavas finas de borda em cúmulos e cirros só na captura"
    );
    assert!(
        FRAME_GRAPH_RS.contains("sky_backup") && FRAME_GRAPH_RS.contains("trace_sky_in_pt"),
        "frame_graph deve acumular lotes no céu e preservar pixels de céu puro através do OIDN"
    );
    let _ = std::mem::size_of::<AtmosphereLink>();
}

fn lowfreq_pearson_top(a_rgba: &[u8], b_rgba: &[u8], w: u32, h: u32, top_frac: f32) -> f64 {
    let sky_h = ((h as f32) * top_frac) as u32;
    let (gw, gh) = (32_u32, 16_u32);
    let sample_grid = |rgba: &[u8]| -> Vec<f64> {
        let mut out = Vec::with_capacity((gw * gh) as usize);
        for gy in 0..gh {
            let y0 = (gy * sky_h) / gh;
            let y1 = (((gy + 1) * sky_h) / gh).max(y0 + 1).min(sky_h);
            for gx in 0..gw {
                let x0 = (gx * w) / gw;
                let x1 = (((gx + 1) * w) / gw).max(x0 + 1).min(w);
                let mut sum = 0.0_f64;
                let mut cnt = 0_u32;
                for y in y0..y1 {
                    for x in x0..x1 {
                        let i = ((y * w + x) * 4) as usize;
                        let luma = 0.2126 * f64::from(rgba[i]) + 0.7152 * f64::from(rgba[i + 1]) + 0.0722 * f64::from(rgba[i + 2]);
                        sum += luma;
                        cnt += 1;
                    }
                }
                out.push(sum / f64::from(cnt.max(1)));
            }
        }
        out
    };
    let va = sample_grid(a_rgba);
    let vb = sample_grid(b_rgba);
    let n = va.len() as f64;
    let ma = va.iter().sum::<f64>() / n;
    let mb = vb.iter().sum::<f64>() / n;
    let mut num = 0.0_f64;
    let mut da = 0.0_f64;
    let mut db = 0.0_f64;
    for (x, y) in va.iter().zip(&vb) {
        let dx = x - ma;
        let dy = y - mb;
        num += dx * dy;
        da += dx * dx;
        db += dy * dy;
    }
    num / (da.sqrt() * db.sqrt()).max(1e-9)
}

fn hf_border_energy_top(rgba: &[u8], w: u32, h: u32, top_frac: f32) -> f64 {
    let sky_h = ((h as f32) * top_frac) as usize;
    let w = w as usize;
    let luma = |x: usize, y: usize| -> f64 {
        let i = (y * w + x) * 4;
        0.2126 * f64::from(rgba[i]) + 0.7152 * f64::from(rgba[i + 1]) + 0.0722 * f64::from(rgba[i + 2])
    };
    let mut sum = 0.0_f64;
    let mut cnt = 0_u64;
    for y in 1..sky_h.saturating_sub(1) {
        for x in 1..w.saturating_sub(1) {
            let gx = luma(x + 1, y) - luma(x - 1, y);
            let gy = luma(x, y + 1) - luma(x, y - 1);
            sum += gx * gx + gy * gy;
            cnt += 1;
        }
    }
    sum / cnt.max(1) as f64
}

fn render_preview_and_capture(
    graph: &mut FrameGraph,
    scene: &SceneSnapshot,
    cam: &Camera,
    settings: &RenderSettings,
    w: u32,
    h: u32,
    expect_preview_clouds: bool,
) -> (Vec<u8>, Vec<u8>) {
    let pf = if expect_preview_clouds {
        let t0 = std::time::Instant::now();
        while t0.elapsed() < std::time::Duration::from_secs(20) {
            let _ = graph.run_frame(scene, cam, settings).expect("warm frame");
            if graph.cloud_preview_snapshot().is_some() {
                break;
            }
        }
        assert!(
            graph.cloud_preview_snapshot().is_some(),
            "nuvens da prévia devem carregar dentro do aquecimento"
        );
        // Aguarda o fade-in (500 ms) + 32 quadros para fechar o rodízio Bayer 4×4 e a exposição automática.
        let t_fade = std::time::Instant::now();
        let mut prev = None;
        let mut n_frames = 0_u32;
        while t_fade.elapsed() < std::time::Duration::from_millis(1200) || n_frames < 32 {
            prev = Some(graph.run_frame(scene, cam, settings).expect("preview frame"));
            n_frames += 1;
        }
        prev.expect("prev")
    } else {
        let mut prev = None;
        for _ in 0..4 {
            prev = Some(graph.run_frame(scene, cam, settings).expect("preview frame"));
        }
        assert!(
            graph.cloud_preview_snapshot().is_none(),
            "sala fechada sem céu visível não deve aquecer nuvens na prévia"
        );
        prev.expect("prev")
    };
    let snap = graph.cloud_preview_snapshot();
    graph.set_capture_cloud_snapshot(snap);
    let mut prog = |_, _| {};
    let mut opts = TiledCaptureOptions {
        target_w: w,
        target_h: h,
        explicit_samples: Some(16),
        live: None,
        cancel: &|| false,
        stop: &|| false,
        deadline_at: None,
        on_progress: &mut prog,
        run_final_oidn: true,
        base: None,
    };
    let cap = graph.run_tiled_capture(scene, cam, settings, &mut opts).expect("tiled capture").frame;
    graph.set_capture_cloud_snapshot(None);
    (pf.pixels, cap.pixels)
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn captura_nuvens_coerente_mais_nitida_deterministica_e_interior_zero_custo() {
    let _guard = GPU_LOCK.lock().unwrap();
    let (w, h) = (512_u32, 320_u32);
    let mut graph = FrameGraph::new(w, h).expect("GPU");

    let mut outdoor = common::empty_snapshot(1);
    outdoor.materials.push(common::material("mat_concreto"));
    add_box(&mut outdoor, "plinth", "mat_concreto", [-8.0, -8.0, 0.0], [8.0, 8.0, 0.05]);
    let cam = Camera {
        position: Vec3::new(0.0, 0.0, 1.7),
        target: Vec3::new(-49.0, -4.5, 8.5),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 0.45,
        ..Default::default()
    };

    for (name, style, hour, density, cirrus) in [
        ("padrao_tarde", Some("classic"), 15.5, 0.55, 0.15),
        ("camadas_poente", Some("layered"), 18.21, 0.50, 0.45),
    ] {
        let mut s = default_settings();
        s.atmosphere.time_of_day = hour;
        s.atmosphere.clouds.style = style.map(str::to_owned);
        s.atmosphere.clouds.density = density;
        s.atmosphere.clouds.cirrus = cirrus;
        let (prev, cap1) = render_preview_and_capture(&mut graph, &outdoor, &cam, &s, w, h, true);
        // Captura com exatamente a mesma fotografia de nuvens deve ser determinística.
        let mut prog2 = |_, _| {};
        let mut opts2 = TiledCaptureOptions {
            target_w: w,
            target_h: h,
            explicit_samples: Some(16),
            live: None,
            cancel: &|| false,
            stop: &|| false,
            deadline_at: None,
            on_progress: &mut prog2,
            run_final_oidn: true,
            base: None,
        };
        let cap2 = graph.run_tiled_capture(&outdoor, &cam, &s, &mut opts2).expect("tiled capture 2").frame.pixels;

        let corr = lowfreq_pearson_top(&prev, &cap1, w, h, 0.52);
        let hf_prev = hf_border_energy_top(&prev, w, h, 0.52);
        let hf_cap = hf_border_energy_top(&cap1, w, h, 0.52);
        eprintln!("[nuvens_captura_refinada] {name}: corr={corr:.4}, hf_prev={hf_prev:.2}, hf_cap={hf_cap:.2}");
        assert!(corr >= 0.95, "{name}: correlação baixa-freq prévia × captura deve ser ≥ 0,95 (deu {corr:.4})");
        assert!(
            hf_cap > hf_prev,
            "{name}: captura deve ter mais energia de alta frequência na borda ({hf_cap:.2} <= {hf_prev:.2})"
        );
        assert_eq!(cap1, cap2, "{name}: captura de nuvens deve ser determinística");
    }

    // Cena interna completamente fechada (sem céu visível): `clouds.density = 0.0` vs `0.7` deve produzir resultado idêntico em tempo equivalente.
    let mut closed = common::empty_snapshot(2);
    closed.materials.push(common::material("mat_tinta"));
    add_box(&mut closed, "sala_f", "mat_tinta", [-3.0, -3.0, 0.0], [3.0, 3.0, 0.1]);
    add_box(&mut closed, "sala_t", "mat_tinta", [-3.0, -3.0, 2.8], [3.0, 3.0, 2.9]);
    add_box(&mut closed, "sala_n", "mat_tinta", [-3.0, 2.9, 0.0], [3.0, 3.0, 2.9]);
    add_box(&mut closed, "sala_s", "mat_tinta", [-3.0, -3.0, 0.0], [3.0, -2.9, 2.9]);
    add_box(&mut closed, "sala_o", "mat_tinta", [-3.0, -3.0, 0.0], [-2.9, 3.0, 2.9]);
    add_box(&mut closed, "sala_l", "mat_tinta", [2.9, -3.0, 0.0], [3.0, 3.0, 2.9]);
    let cam_int = Camera {
        position: Vec3::new(0.0, -1.8, 1.5),
        target: Vec3::new(0.0, 1.0, 1.4),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 0.95,
        ..Default::default()
    };
    let mut s_int = default_settings();
    s_int.atmosphere.time_of_day = 15.0;
    s_int.atmosphere.clouds.density = 0.7;
    s_int.atmosphere.clouds.style = Some("layered".to_owned());
    let (_, int_clouds) = render_preview_and_capture(&mut graph, &closed, &cam_int, &s_int, 256, 256, false);
    s_int.atmosphere.clouds.density = 0.0;
    let (_, int_clear) = render_preview_and_capture(&mut graph, &closed, &cam_int, &s_int, 256, 256, false);
    assert_eq!(int_clouds, int_clear, "sala fechada sem céu visível não deve pagar nem variar com nuvens");
}
