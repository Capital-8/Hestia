//! Miniaturas de material (esfera, pano e placa) renderizadas pelo próprio motor. Teste de GPU:
//! `#[ignore]`, roda só na validação de qualidade
//! (`HESTIA_MINIATURAS_DIR=/pasta cargo test -p render-service --test miniaturas_gpu -- --ignored`).

use render_core::scene::SceneMaterial;
use render_protocol::render::StudioPreset;
use render_service::frame_graph::FrameGraph;
use render_service::material_preview::{render_studio_png, PreviewExtras, PreviewShape};

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn miniaturas_tem_forma_e_variam_com_o_estudio_e_o_giro() {
    let mut graph = match FrameGraph::new(256, 256) {
        Ok(g) => g,
        Err(error) => {
            eprintln!("miniaturas_gpu: ignorado — sem GPU/wgpu ({error})");
            return;
        }
    };
    let dir = std::env::var_os("HESTIA_MINIATURAS_DIR").map(std::path::PathBuf::from);
    let mat: SceneMaterial = serde_json::from_value(serde_json::json!({
        "id": "m_teste", "color": "#9a6b3f", "gloss": 0.4, "opacity": 1.0
    }))
    .expect("material");
    let mut hashes = Vec::new();
    for (shape, studio, yaw) in [
        (PreviewShape::Sphere, StudioPreset::Neutral, 0.0),
        (PreviewShape::Cloth, StudioPreset::Neutral, 0.0),
        (PreviewShape::Slab, StudioPreset::Neutral, 0.0),
        (PreviewShape::Slab, StudioPreset::Neutral, 60.0),
        (PreviewShape::Sphere, StudioPreset::Exterior, 0.0),
        (PreviewShape::Sphere, StudioPreset::Dark, 0.0),
    ] {
        let png = render_studio_png(&mut graph, mat.clone(), vec![], 256, studio, PreviewExtras { shape, yaw_deg: yaw }).expect("miniatura");
        assert!(png.len() > 500, "PNG vazio para {shape:?}");
        if let Some(dir) = dir.as_ref() {
            std::fs::create_dir_all(dir).unwrap();
            std::fs::write(dir.join(format!("{shape:?}_{studio:?}_{yaw}.png")), &png).unwrap();
        }
        hashes.push(png);
    }
    // Formas, estúdios e giros diferentes não podem sair idênticos.
    for i in 0..hashes.len() {
        for j in (i + 1)..hashes.len() {
            assert_ne!(hashes[i], hashes[j], "miniaturas {i} e {j} idênticas");
        }
    }
}
