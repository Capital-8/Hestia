//! A1: a chave do cache de malha inclui o material efetivo; editar a cor/gloss do mesmo id
//! precisa gerar upload novo (e não reutilizar o albedo assado no vértice).
//!
//! O teste usa o adaptador real quando existe e é **pulado** sem adaptador (`GpuError::NoAdapter`),
//! porque CI headless pode não ter Vulkan/GLES.

use render_core::scene::SceneSnapshot;
use render_raster::{GpuContext, GpuError, MeshUploader};

fn fixture() -> SceneSnapshot {
    let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../tests/render/fixtures/scene-snapshot.small.json"));
    let envelope: serde_json::Value = serde_json::from_str(raw).expect("fixture JSON");
    serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2")
}

#[test]
fn mudar_cor_do_mesmo_material_gera_upload_novo() {
    let mut gpu = match GpuContext::new_blocking() {
        Ok(gpu) => gpu,
        Err(GpuError::NoAdapter) => return,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    };
    let mut uploader = MeshUploader::new();
    let mut scene = fixture();
    assert!(!scene.materials.is_empty(), "fixture precisa de material");

    let first = uploader.upload_scene(&mut gpu, &scene);
    assert!(first.upload_bytes > 0, "primeiro upload sobe a malha");

    let repeated = uploader.upload_scene(&mut gpu, &scene);
    assert_eq!(repeated.upload_bytes, 0, "cena idêntica reutiliza o cache");

    scene.materials[0].color = "#ff0000".to_owned();
    let recolored = uploader.upload_scene(&mut gpu, &scene);
    assert!(recolored.upload_bytes > 0, "mudar a cor deve gerar upload novo (A1)");

    scene.materials[0].gloss = 0.9;
    let reglossed = uploader.upload_scene(&mut gpu, &scene);
    assert!(reglossed.upload_bytes > 0, "mudar o gloss deve gerar upload novo (A1)");
}
