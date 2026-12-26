//! Do contrato da cena aos 48 bytes por triângulo do traçador de caminhos: tecido translúcido, água e vidro comum
//! recebem classes diferentes, e o sheen vira o peso que o `gbuffer` grava. Sem GPU.

use std::collections::BTreeMap;

use render_core::scene::{
    AlphaMode, MeshGroup, SceneAbsorption, SceneAxes, SceneEntity, SceneHash, SceneMaterial, SceneMesh, SceneOptics, SceneRipple, SceneSheen, SceneSnapshot,
    SceneUnits, Terrain, Visibility,
};
use render_raster::material_optics as mo;
use render_raster::rt::scene_pathtrace_triangles_and_surfaces;

fn cena() -> SceneSnapshot {
    SceneSnapshot {
        contract: "render-scene/1.3".into(),
        project_id: "p".into(),
        project_name: "p".into(),
        revision: 1,
        units: SceneUnits::default(),
        axes: SceneAxes::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities: Vec::new(),
        materials: Vec::new(),
        textures: Vec::new(),
        lights: Vec::new(),
        camera: render_core::Camera::default(),
        terrain: Terrain::default(),
        visibility: Visibility::default(),
        overrides: BTreeMap::new(),
    }
}

fn plano(id: &str, material: &str, x0: f32) -> SceneEntity {
    let mut e = SceneEntity::new(id, "piece");
    e.material_ids = vec![material.into()];
    e.mesh = Some(SceneMesh {
        positions: vec![x0, 0.0, 0.0, x0 + 1.0, 0.0, 0.0, x0 + 1.0, 1.0, 0.0],
        indices: vec![0, 1, 2],
        groups: vec![MeshGroup {
            start: 0,
            count: 3,
            material_id: Some(material.into()),
        }],
        ..SceneMesh::default()
    });
    e
}

fn material(id: &str, cor: &str, opacidade: f32) -> SceneMaterial {
    let mut m = SceneMaterial::renderer_default();
    m.id = id.into();
    m.color = cor.into();
    m.alpha_mode = AlphaMode::Blend;
    m.opacity = opacidade;
    m
}

#[test]
fn voil_com_transmissao_difusa_vira_classe_de_tecido_com_albedo_proprio() {
    let mut scene = cena();
    let mut voil = material("voil", "#f0ece4", 0.35);
    voil.double_sided = true;
    voil.optics = Some(SceneOptics {
        diffuse_transmission: 0.6,
        absorption: None,
        ripple: None,
    });
    scene.materials.push(voil);
    let mut vidro = material("vidro", "#a9d6e5", 0.35);
    vidro.double_sided = true;
    scene.materials.push(vidro);
    scene.entities = vec![plano("c", "voil", 0.0), plano("v", "vidro", 2.0)];

    let (_, surfs, has_glass) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert!(has_glass);
    let tecido = surfs.surfaces[0];
    assert!((tecido.emissive_flags[3] - 20.6).abs() < 1e-5, "classe do tecido: {:?}", tecido.emissive_flags);
    assert!((tecido.albedo_metal[3] - 0.35).abs() < 1e-6, "opacidade preservada");
    // #f0ece4 em linear: o albedo do fio NÃO leva o rebaixamento de textura (0,28) nem some no vidro.
    assert!((tecido.albedo_metal[0] - 0.871).abs() < 5e-3, "{:?}", tecido.albedo_metal);
    assert_eq!(mo::decode_fabric_transmission(tecido.emissive_flags[3]).map(|t| (t * 10.0).round()), Some(6.0));
    // O vidro comum do mesmo caso segue como lâmina fina (6 + 1,5).
    assert!((surfs.surfaces[1].emissive_flags[3] - 7.5).abs() < 1e-5);
}

#[test]
fn voil_opaco_ou_sem_optics_nao_vira_tecido_translucido() {
    let mut scene = cena();
    let mut linho = material("linho", "#bfb7ab", 1.0);
    linho.alpha_mode = AlphaMode::Opaque;
    linho.optics = Some(SceneOptics {
        diffuse_transmission: 0.5,
        absorption: None,
        ripple: None,
    });
    scene.materials.push(linho);
    scene.entities = vec![plano("l", "linho", 0.0)];
    let (_, surfs, has_glass) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert!(!has_glass, "opaco continua no GBuffer: sem transmissão no caminho");
    assert!(surfs.surfaces[0].emissive_flags[3] < 1.5);
}

#[test]
fn agua_leva_sigma_ior_e_ondulacao_nos_quarenta_e_oito_bytes() {
    let mut scene = cena();
    let mut agua = material("agua", "#3f9fd0", 0.55);
    agua.ior = Some(1.33);
    agua.optics = Some(SceneOptics {
        diffuse_transmission: 0.0,
        absorption: Some(SceneAbsorption {
            color: "#2a7f8f".into(),
            distance: 2.0,
        }),
        ripple: Some(SceneRipple {
            amplitude: 0.004,
            wavelength: 0.35,
            phase: 0.5,
        }),
    });
    scene.materials.push(agua);
    scene.entities = vec![plano("a", "agua", 0.0)];
    let (_, surfs, has_glass) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert!(has_glass);
    let s = surfs.surfaces[0];
    assert!((s.emissive_flags[3] - 41.33).abs() < 1e-4, "classe da água = 40 + IOR 1,33");
    assert_eq!(s.emissive_flags[0], 0.004);
    assert!((s.emissive_flags[1] - 17.951_96).abs() < 1e-2, "número de onda 2π/0,35");
    assert_eq!(s.emissive_flags[2], 0.5);
    // Beer–Lambert: depois de 2 m a transmitância é a cor declarada (vermelho absorve mais que azul).
    let t = mo::beer_transmittance([s.albedo_metal[0], s.albedo_metal[1], s.albedo_metal[2]], 2.0);
    assert!((t[0] - 0.0231).abs() < 1.5e-3, "{t:?}"); // #2a = 42 → 0,0232 linear
    assert!(t[0] < t[1] && t[1] < t[2], "água verde-azulada: {t:?}");
    assert!((s.albedo_metal[3] - 0.55).abs() < 1e-6);
}

#[test]
fn agua_sem_ondulacao_nem_absorcao_continua_vidro_com_ior_declarado() {
    let mut scene = cena();
    let mut agua = material("agua", "#3f9fd0", 0.55);
    agua.ior = Some(1.33);
    scene.materials.push(agua);
    scene.entities = vec![plano("a", "agua", 0.0)];
    let (_, surfs, _) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert!((surfs.surfaces[0].emissive_flags[3] - 3.33).abs() < 1e-5, "sólido 2 + IOR");
}

#[test]
fn mudar_a_optics_muda_a_chave_das_superficies_e_sem_ela_nada_muda() {
    let mut scene = cena();
    let mut voil = material("voil", "#f0ece4", 0.35);
    voil.double_sided = true;
    scene.materials.push(voil);
    scene.entities = vec![plano("c", "voil", 0.0)];
    let (_, antes, _) = scene_pathtrace_triangles_and_surfaces(&scene);
    scene.materials[0].optics = Some(SceneOptics {
        diffuse_transmission: 0.6,
        absorption: None,
        ripple: None,
    });
    let (_, depois, _) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert_ne!(antes.key, depois.key);
    // A cena sem `optics` repete a chave de sempre.
    scene.materials[0].optics = None;
    let (_, de_novo, _) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert_eq!(antes.key, de_novo.key);
}

#[test]
fn codigo_de_sheen_vem_do_contrato_com_cor_e_rugosidade_do_catalogo() {
    let mut m = SceneMaterial::renderer_default();
    assert_eq!(mo::sheen_code_of_material(&m), 0);
    m.color = "#3f2a4a".into();
    m.sheen = Some(SceneSheen {
        color: "#6a4a7a".into(),
        roughness: 0.35,
        intensity: 0.95,
    });
    let c = mo::sheen_code_of_material(&m);
    let p = mo::decode_sheen_code(c).expect("veludo");
    // Peso 0,95 → nível 5 (1,0); rugosidade 0,35 → 0,30; a cor do sheen é ~2,9× o albedo → ganho alto.
    assert_eq!(p.weight, 1.0);
    assert!((p.roughness - 0.30).abs() < 1e-6);
    assert!(p.gain >= 2.4);
    assert!(mo::sheen_ext_alpha(c) < 0.5);
    // Couro (sem sheen) e chão sintético (1,0) nunca ativam o lóbulo.
    assert_eq!(mo::sheen_from_ext_alpha(1.0), None);
}
