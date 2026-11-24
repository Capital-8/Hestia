//! Diagnóstico (não commitar): mesma cena com e sem luzes e com bloom 0/0,1; imprime tempo por quadro e luminância média.
use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::{LightKind, SceneLight, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_service::frame_graph::FrameGraph;

fn media(pixels: &[u8]) -> f32 {
    let n = (pixels.len() / 4) as f32;
    pixels.chunks_exact(4).map(|p| (p[0] as f32 + p[1] as f32 + p[2] as f32) / 3.0).sum::<f32>() / n
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).unwrap();
    let envelope: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let base: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).unwrap();
    let mut graph = FrameGraph::new(960, 540).expect("GpuContext");
    let cam = base.camera.clone();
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
    let casos: Vec<(&str, Vec<SceneLight>, f64, f64)> = vec![
        ("sem_luzes_bloom0", vec![], 0.0, 12.0),
        ("noite_sem_luzes", vec![], 0.1, 0.0),
        ("noite_2x_64cd", vec![luz("a", 0.0, 64.0), luz("b", 2.0, 64.0)], 0.1, 0.0),
        ("noite_2x_1000cd", vec![luz("a", 0.0, 1000.0), luz("b", 2.0, 1000.0)], 0.1, 0.0),
        ("dia_2x_1000cd", vec![luz("a", 0.0, 1000.0), luz("b", 2.0, 1000.0)], 0.1, 12.0),
    ];
    for (nome, luzes, bloom, hora) in casos {
        let mut snap = base.clone();
        snap.lights = luzes;
        let mut settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
        settings.atmosphere.grade.bloom = bloom;
        settings.atmosphere.time_of_day = hora;
        let mut ultimo = None;
        let mut ms = Vec::new();
        for _ in 0..12 {
            let t = Instant::now();
            let f = graph.run_frame(&snap, &snap.camera, &settings).expect("frame");
            ms.push(t.elapsed().as_secs_f64() * 1000.0);
            ultimo = Some(f);
        }
        let f = ultimo.unwrap();
        let saida = std::env::temp_dir().join(format!("diag-{nome}.png"));
        render_post::write_png_atomic_overwriting(&saida, f.width, f.height, &f.pixels).unwrap();
        ms.sort_by(f64::total_cmp);
        println!(
            "{nome}: luminancia_media={:.1}/255 mediana_ms={:.0} adaptador={} -> {}",
            media(&f.pixels),
            ms[6],
            f.stats.adapter.name,
            saida.display()
        );
    }
}
