//! A1 (F2.2): o material não entra no vértice. Editar a cor/gloss do mesmo id não reenvia a malha,
//! mas precisa mudar a entrada da tabela de materiais (nunca reutilizar o valor velho).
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
    assert_eq!(recolored.upload_bytes, 0, "a malha não muda: o material saiu do vértice (F2.2)");
    // #ff0000 decodificado pela EOTF exata é (1, 0, 0) em linear.
    assert!(
        recolored.materials.iter().any(|entry| entry.gpu.color == [1.0, 0.0, 0.0, 1.0]),
        "a tabela de materiais deve trazer a cor nova (A1)"
    );

    scene.materials[0].gloss = 0.9;
    let reglossed = uploader.upload_scene(&mut gpu, &scene);
    assert_eq!(reglossed.upload_bytes, 0);
    // gloss 0,9 ⇒ roughness 1 − 0,9 = 0,1 (f32: 0,1 ± 1e-6).
    assert!(
        reglossed.materials.iter().any(|entry| (entry.gpu.params[0] - 0.1).abs() < 1e-6),
        "a tabela de materiais deve trazer o roughness novo (A1)"
    );
}
