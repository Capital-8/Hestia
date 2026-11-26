//! Diagnóstico (não commitar): mesma cena com e sem luzes e com bloom 0/0,1; imprime tempo por quadro e luminância média.
use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::{LightKind, SceneEntity, SceneHash, SceneLight, SceneMaterial, SceneMesh, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_core::{Camera, Mat4, Projection, Vec3};
use render_service::frame_graph::FrameGraph;

fn media(pixels: &[u8]) -> f32 {
    let n = (pixels.len() / 4) as f32;
    pixels.chunks_exact(4).map(|p| (p[0] as f32 + p[1] as f32 + p[2] as f32) / 3.0).sum::<f32>() / n
}

fn media_ceu_topo(pixels: &[u8], width: u32, height: u32) -> f32 {
    let top_pixels = (width as usize) * (height as usize / 3);
    pixels
        .chunks_exact(4)
        .take(top_pixels)
        .map(|p| (p[0] as f32 + p[1] as f32 + p[2] as f32) / 3.0)
        .sum::<f32>()
        / top_pixels.max(1) as f32
}

fn mae_ceu_topo(a: &[u8], b: &[u8], width: u32, height: u32) -> f32 {
    let top_bytes = (width as usize) * (height as usize / 3) * 4;
    let mut sum = 0.0_f64;
    let mut count = 0_usize;
    for (pa, pb) in a[..top_bytes].chunks_exact(4).zip(b[..top_bytes].chunks_exact(4)) {
        for c in 0..3 {
            sum += f64::from((pa[c] as i32 - pb[c] as i32).abs());
            count += 1;
        }
    }
    (sum / count.max(1) as f64) as f32
}

fn make_box_entity(id: &str, mat_id: &str, lo: [f32; 3], hi: [f32; 3]) -> SceneEntity {
    let [x0, y0, z0] = lo;
    let [x1, y1, z1] = hi;
    let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
        ([0.0, 0.0, -1.0], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]),
        ([0.0, 0.0, 1.0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
        ([0.0, -1.0, 0.0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
        ([0.0, 1.0, 0.0], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]),
        ([-1.0, 0.0, 0.0], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]),
        ([1.0, 0.0, 0.0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
    ];
    let mut positions = Vec::with_capacity(24 * 3);
    let mut normals = Vec::with_capacity(24 * 3);
    let mut uvs = Vec::with_capacity(24 * 2);
    let mut indices = Vec::with_capacity(36);
    for (f, (n, corners)) in faces.into_iter().enumerate() {
        let base = (f * 4) as u32;
        for (i, c) in corners.into_iter().enumerate() {
            positions.extend_from_slice(&c);
            normals.extend_from_slice(&n);
            uvs.extend_from_slice(match i {
                0 => &[0.0, 0.0],
                1 => &[1.0, 0.0],
                2 => &[1.0, 1.0],
                _ => &[0.0, 1.0],
            });
        }
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    let mesh = SceneMesh {
        hash: format!("diag.box.{id}"),
        vertex_count: 24,
        index_count: 36,
        positions,
        normals,
        uvs,
        indices,
        aabb: Some([x0, y0, z0, x1, y1, z1]),
        ..SceneMesh::default()
    };
    let mut entity = SceneEntity::new(id, "wall");
    entity.material_ids = vec![mat_id.to_owned()];
    entity.transform = Mat4::IDENTITY;
    entity.mesh = Some(mesh);
    entity.aabb = Some([x0, y0, z0, x1, y1, z1]);
    entity
}

fn make_matte_material(id: &str, color: &str, gloss: f32) -> SceneMaterial {
    let mut mat = SceneMaterial::renderer_default();
    mat.id = id.to_owned();
    mat.color = color.to_owned();
    mat.gloss = gloss;
    mat.metalness = 0.0;
    mat
}

fn build_gi_interior_scene(template: &SceneSnapshot) -> SceneSnapshot {
    let mut snap = template.clone();
    snap.scene_hash = SceneHash::sha256("w37-gi-interior-room-v1".to_owned());
    snap.lights.clear();
    snap.overrides.clear();
    snap.textures.clear();
    snap.materials = vec![
        make_matte_material("mat.floor", "#e6dfd3", 0.25),
        make_matte_material("mat.red", "#cc2820", 0.20),
        make_matte_material("mat.white", "#dcdcdc", 0.15),
    ];
    snap.entities = vec![
        make_box_entity("room.floor", "mat.floor", [-3.25, -3.25, -0.25], [3.25, 3.25, 0.0]),
        make_box_entity("room.ceiling", "mat.white", [-3.25, -3.25, 3.0], [3.25, 3.25, 3.25]),
        make_box_entity("room.wall.red", "mat.red", [-3.25, -3.0, 0.0], [-3.0, 3.0, 3.0]),
        make_box_entity("room.wall.back", "mat.white", [-3.25, 3.0, 0.0], [3.25, 3.25, 3.0]),
        make_box_entity("room.wall.front", "mat.white", [-3.25, -3.25, 0.0], [3.25, -3.0, 3.0]),
        make_box_entity("room.win.sill", "mat.white", [3.0, -3.0, 0.0], [3.25, 3.0, 0.8]),
        make_box_entity("room.win.lintel", "mat.white", [3.0, -3.0, 2.2], [3.25, 3.0, 3.0]),
        make_box_entity("room.win.south", "mat.white", [3.0, -3.0, 0.8], [3.25, -0.6, 2.2]),
        make_box_entity("room.win.north", "mat.white", [3.0, 1.2, 0.8], [3.25, 3.0, 2.2]),
        make_box_entity("room.table", "mat.white", [-1.2, 0.8, 0.0], [-0.2, 1.8, 0.9]),
    ];
    snap.camera = Camera {
        projection: Projection::Perspective,
        position: Vec3::new(0.6, -2.4, 1.55),
        target: Vec3::new(-0.7, 2.2, 1.45),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 65.0_f32.to_radians(),
        ortho_height: 0.0,
        near: 0.05,
        far: 200.0,
    };
    snap
}

fn run_gi_diag_suite(base: &SceneSnapshot, duas: &[SceneLight]) {
    let default_settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
    let mut graph = FrameGraph::new(960, 540).expect("GpuContext GI");
    let interior = build_gi_interior_scene(base);
    let mut room_settings = default_settings.clone();
    room_settings.atmosphere.time_of_day = 7.8;
    room_settings.atmosphere.clouds.density = 0.0;

    let save = |name: &str, f: &render_service::frame_graph::Frame| {
        let out = std::env::temp_dir().join(format!("diag-{name}.png"));
        render_post::write_png_atomic_overwriting(&out, f.width, f.height, &f.pixels).unwrap();
        println!("{name}: lum={:.1}/255 -> {}", media(&f.pixels), out.display());
    };

    for (tag, gi_on) in [("gi_interior_off", false), ("gi_interior_on", true)] {
        graph.set_gi_override(Some(gi_on));
        let mut last = None;
        for _ in 0..160 {
            last = Some(graph.run_frame(&interior, &interior.camera, &room_settings).expect(tag));
        }
        save(tag, &last.unwrap());
    }
    graph.set_gi_override(Some(true));
    let cap = graph
        .run_capture_frame(&interior, &interior.camera, &room_settings)
        .expect("gi_interior_capture");
    save("gi_interior_capture", &cap);

    // Estabilidade temporal da GI com câmera andando em interior (10 quadros seguidos).
    let mut prev_lum = media(&cap.pixels);
    let mut max_step_lum = 0.0_f32;
    let mut walk_cam = interior.camera;
    for step in 0..10 {
        let t = (step as f32 + 1.0) * 0.08;
        walk_cam.position.x = interior.camera.position.x + t.sin() * 0.25;
        walk_cam.position.y = interior.camera.position.y + t * 0.4;
        let f = graph.run_frame(&interior, &walk_cam, &room_settings).expect("gi_interior_walk");
        let l = media(&f.pixels);
        if step > 0 {
            max_step_lum = max_step_lum.max((l - prev_lum).abs());
        }
        prev_lum = l;
    }
    println!("gi_interior_walk(10q): max_step_lum={max_step_lum:.2}/255");

    let exterior_cases: [(&str, Vec<SceneLight>, f64); 3] = [("h12", vec![], 12.0), ("h1730", vec![], 17.5), ("h22_luzes", duas.to_vec(), 22.0)];
    for (nome, luzes, hora) in exterior_cases {
        let mut snap = base.clone();
        snap.lights = luzes;
        let mut st = default_settings.clone();
        st.atmosphere.clouds.density = 0.0;
        st.atmosphere.time_of_day = hora;
        for (suffix, gi_on) in [("gi_off", false), ("gi_on", true)] {
            graph.set_gi_override(Some(gi_on));
            let mut last = None;
            for _ in 0..160 {
                last = Some(graph.run_frame(&snap, &snap.camera, &st).expect(nome));
            }
            save(&format!("{nome}_{suffix}"), &last.unwrap());
        }
    }

    graph.resize(1280, 720);
    let mut bench_settings = default_settings;
    bench_settings.atmosphere.clouds.density = 0.0;
    bench_settings.atmosphere.time_of_day = 12.0;
    let measure = |graph: &mut FrameGraph, gi_on: bool, move_cam: bool| -> (f64, f64) {
        graph.set_gi_override(Some(gi_on));
        let mut cam = base.camera;
        for f in 0..40 {
            if move_cam {
                let a = f as f32 * 0.04;
                cam.position.x = base.camera.position.x + a.sin() * 0.4;
                cam.position.y = base.camera.position.y + a.cos() * 0.4;
            }
            graph.run_frame(base, &cam, &bench_settings).expect("warmup 720p");
        }
        let mut ms = Vec::with_capacity(60);
        for f in 0..60 {
            if move_cam {
                let a = (40 + f) as f32 * 0.04;
                cam.position.x = base.camera.position.x + a.sin() * 0.4;
                cam.position.y = base.camera.position.y + a.cos() * 0.4;
            }
            let t = Instant::now();
            graph.run_frame(base, &cam, &bench_settings).expect("bench 720p");
            ms.push(t.elapsed().as_secs_f64() * 1000.0);
        }
        ms.sort_by(f64::total_cmp);
        (ms[30], ms[57])
    };
    let (off_med, off_p95) = measure(&mut graph, false, false);
    let (still_med, still_p95) = measure(&mut graph, true, false);
    let (move_med, move_p95) = measure(&mut graph, true, true);
    let (tex_b, buf_b) = graph.ddgi_memory_bytes();
    println!(
        "gi_720p: off={off_med:.2}ms (p95={off_p95:.2}) | on_mov={move_med:.2}ms (delta={:+.2}ms, p95={move_p95:.2}) | on_parada={still_med:.2}ms (delta={:+.2}ms, p95={still_p95:.2}) | vram={:.2}MiB ({:.2}+{:.2})",
        move_med - off_med,
        still_med - off_med,
        (tex_b + buf_b) as f64 / (1024.0 * 1024.0),
        tex_b as f64 / (1024.0 * 1024.0),
        buf_b as f64 / (1024.0 * 1024.0),
    );
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).unwrap();
    let envelope: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let base: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).unwrap();
    let cam = base.camera;
    let p = cam.position;
    let luz = |id: &str, dx: f32, cd: f32| SceneLight {
        id: id.into(),
        kind: LightKind::Point,
        position: render_core::Vec3 {
            x: p.x + dx,
            y: p.y,
            z: p.z + 1.0,
        },
        direction: None,
        color: "#ffffff".into(),
        intensity: cd,
        unit: "cd".into(),
        range: None,
        inner_cone_deg: None,
        outer_cone_deg: None,
        width: None,
        height: None,
        ..Default::default()
    };
    let em = |id: &str, x: f32, y: f32, z: f32, cd: f32| {
        let mut l = luz(id, 0.0, cd);
        l.position = render_core::Vec3 { x, y, z };
        l
    };
    let duas = vec![em("a", -4.0, -3.0, 3.0, 64.0), em("b", 4.0, -3.0, 3.0, 64.0)];
    let gi_only = std::env::args().any(|a| a == "--gi");
    if gi_only {
        run_gi_diag_suite(&base, &duas);
        return;
    }
    let mut graph = FrameGraph::new(960, 540).expect("GpuContext");
    // (nome, luzes, nuvens, hora)
    let casos: Vec<(&str, Vec<SceneLight>, f64, f64)> = vec![
        ("h07", vec![], 0.0, 7.0),
        ("h12", vec![], 0.0, 12.0),
        ("h1730", vec![], 0.0, 17.5),
        ("h19", vec![], 0.0, 19.0),
        ("h22", vec![], 0.0, 22.0),
        ("h22_luzes", duas.clone(), 0.0, 22.0),
        ("nuvens_h12", vec![], 0.4, 12.0),
        ("nuvens_h0730", vec![], 0.4, 7.5),
        ("nuvens_h1730", vec![], 0.4, 17.5),
        ("nuvens_h22", vec![], 0.4, 22.0),
    ];
    for (nome, luzes, nuvens, hora) in casos {
        let mut snap = base.clone();
        snap.lights = luzes;
        let mut settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
        settings.atmosphere.clouds.density = nuvens;
        settings.atmosphere.time_of_day = hora;
        let mut ultimo = None;
        let mut ms = Vec::new();
        for _ in 0..240 {
            // a exposição automática precisa de centenas de quadros para convergir
            let t = Instant::now();
            let f = graph.run_frame(&snap, &snap.camera, &settings).expect("frame");
            ms.push(t.elapsed().as_secs_f64() * 1000.0);
            ultimo = Some(f);
        }
        let f = ultimo.unwrap();
        let saida = std::env::temp_dir().join(format!("diag-{nome}.png"));
        render_post::write_png_atomic_srgb_overwriting(&saida, f.width, f.height, &f.pixels).unwrap();
        ms.sort_by(f64::total_cmp);
        println!(
            "{nome}: luminancia_media={:.1}/255 mediana_ms={:.0} adaptador={} -> {}",
            media(&f.pixels),
            ms[120],
            f.stats.adapter.name,
            saida.display()
        );
    }

    // W31 item 3: 60 quadros trocando a hora continuamente após estabilizar nuvens em 12h (fluxo infinito).
    let mut sweep_settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
    sweep_settings.atmosphere.clouds.density = 0.4;
    sweep_settings.atmosphere.wind.strength = 0.6;
    sweep_settings.atmosphere.time_of_day = 8.0;
    for _ in 0..80 {
        graph.run_frame(&base, &base.camera, &sweep_settings).expect("warmup");
    }
    let mut sweep_ms = Vec::with_capacity(60);
    for i in 0..60 {
        sweep_settings.atmosphere.time_of_day = 8.0 + (i as f64 / 59.0) * 9.5;
        let t = Instant::now();
        let f = graph.run_frame(&base, &base.camera, &sweep_settings).expect("sweep");
        sweep_ms.push(t.elapsed().as_secs_f64() * 1000.0);
        if i == 14 || i == 29 || i == 44 {
            let tag = i + 1;
            let out = std::env::temp_dir().join(format!("diag-nuvens_sweep_{tag}.png"));
            render_post::write_png_atomic_srgb_overwriting(&out, f.width, f.height, &f.pixels).unwrap();
        }
    }
    sweep_ms.sort_by(f64::total_cmp);
    println!("nuvens_varredura_60q: mediana_ms={:.1} pior_ms={:.1}", sweep_ms[30], sweep_ms[59]);

    // W31 item 4: 60 quadros variando a cobertura (density 0.0 -> 1.0) durante arrasto ao vivo (~30 Hz).
    let mut cov_settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
    cov_settings.atmosphere.time_of_day = 12.0;
    cov_settings.atmosphere.clouds.density = 0.45;
    for _ in 0..80 {
        graph.run_frame(&base, &base.camera, &cov_settings).expect("warmup cov");
    }
    let mut cov_ms = Vec::with_capacity(60);
    let mut topo_lums = [0.0_f32; 3];
    for i in 0..60 {
        cov_settings.atmosphere.clouds.density = i as f64 / 59.0;
        let t = Instant::now();
        let f = graph.run_frame(&base, &base.camera, &cov_settings).expect("cov sweep");
        cov_ms.push(t.elapsed().as_secs_f64() * 1000.0);
        if i == 4 {
            topo_lums[0] = media_ceu_topo(&f.pixels, f.width, f.height);
            let out = std::env::temp_dir().join("diag-nuvens_cov_05.png");
            render_post::write_png_atomic_srgb_overwriting(&out, f.width, f.height, &f.pixels).unwrap();
        } else if i == 29 {
            topo_lums[1] = media_ceu_topo(&f.pixels, f.width, f.height);
            let out = std::env::temp_dir().join("diag-nuvens_cov_30.png");
            render_post::write_png_atomic_srgb_overwriting(&out, f.width, f.height, &f.pixels).unwrap();
        } else if i == 54 {
            topo_lums[2] = media_ceu_topo(&f.pixels, f.width, f.height);
            let out = std::env::temp_dir().join("diag-nuvens_cov_55.png");
            render_post::write_png_atomic_srgb_overwriting(&out, f.width, f.height, &f.pixels).unwrap();
        }
    }
    cov_ms.sort_by(f64::total_cmp);
    println!(
        "nuvens_cobertura_60q: mediana_ms={:.1} pior_ms={:.1} topo_05={:.1} topo_30={:.1} topo_55={:.1}",
        cov_ms[30], cov_ms[59], topo_lums[0], topo_lums[1], topo_lums[2]
    );

    // W31 item 2: visão inclinada para cima perto do zênite (verifica ausência de padrão circular/radial).
    let mut zenith_settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
    zenith_settings.atmosphere.time_of_day = 12.0;
    zenith_settings.atmosphere.clouds.density = 0.5;
    let mut zenith_cam = cam;
    zenith_cam.target = render_core::Vec3 {
        x: cam.position.x,
        y: cam.position.y + 0.5,
        z: cam.position.z + 20.0,
    };
    let mut zenith_frame = None;
    for _ in 0..120 {
        zenith_frame = Some(graph.run_frame(&base, &zenith_cam, &zenith_settings).expect("zenite"));
    }
    let zf = zenith_frame.unwrap();
    let zout = std::env::temp_dir().join("diag-nuvens_zenite.png");
    render_post::write_png_atomic_srgb_overwriting(&zout, zf.width, zf.height, &zf.pixels).unwrap();
    println!("nuvens_zenite -> {}", zout.display());

    // W31 item 1: sincronia prévia vs captura (mesmo grafo e grafo novo com snapshot da prévia).
    let mut sync_settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
    sync_settings.atmosphere.time_of_day = 12.0;
    sync_settings.atmosphere.clouds.density = 0.4;
    sync_settings.atmosphere.wind.strength = 0.9;
    let mut sync_preview = None;
    for _ in 0..80 {
        std::thread::sleep(std::time::Duration::from_millis(8));
        sync_preview = Some(graph.run_frame(&base, &base.camera, &sync_settings).expect("sync preview"));
    }
    let pf = sync_preview.unwrap();
    let snap_cloud = graph.cloud_preview_snapshot().expect("snapshot das nuvens da prévia");
    let p_out = std::env::temp_dir().join("diag-previa_sync.png");
    render_post::write_png_atomic_srgb_overwriting(&p_out, pf.width, pf.height, &pf.pixels).unwrap();

    let cf_same = graph.run_capture_frame(&base, &base.camera, &sync_settings).expect("captura mesmo grafo");
    let c_out = std::env::temp_dir().join("diag-captura_sync.png");
    render_post::write_png_atomic_srgb_overwriting(&c_out, cf_same.width, cf_same.height, &cf_same.pixels).unwrap();

    let mut fresh_graph = FrameGraph::new(960, 540).expect("Fresh GpuContext");
    fresh_graph.set_capture_cloud_snapshot(Some(snap_cloud));
    let cf_fresh = fresh_graph.run_capture_frame(&base, &base.camera, &sync_settings).expect("captura novo grafo");
    let f_out = std::env::temp_dir().join("diag-captura_novo_grafo.png");
    render_post::write_png_atomic_srgb_overwriting(&f_out, cf_fresh.width, cf_fresh.height, &cf_fresh.pixels).unwrap();

    let mae_same = mae_ceu_topo(&pf.pixels, &cf_same.pixels, pf.width, pf.height);
    let mae_fresh = mae_ceu_topo(&pf.pixels, &cf_fresh.pixels, pf.width, pf.height);
    let mae_cap_cap = mae_ceu_topo(&cf_same.pixels, &cf_fresh.pixels, pf.width, pf.height);
    println!(
        "sync_nuvens: proj={:.0}s total={:.2}s wind=({:.1},{:.1}) mae_same={:.2} mae_fresh={:.2} mae_cap_cap={:.2}",
        snap_cloud.project_seconds, snap_cloud.time_seconds, snap_cloud.wind_m[0], snap_cloud.wind_m[1], mae_same, mae_fresh, mae_cap_cap
    );
    run_gi_diag_suite(&base, &duas);
}
