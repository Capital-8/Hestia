use std::collections::HashMap;

use render_core::scene::{SceneMaterial, UvSource};

use super::*;
use render_core::scene::{MaterialOverride, SceneEntity, SceneHash, SceneMesh, SceneSnapshot, Topology};
use serde_json::json;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

#[test]
fn grass_e_instanced_wgsl_validam_em_naga() {
    for (name, src) in [
        ("grass.wgsl", GRASS_SHADER),
        ("gbuffer_instanced.wgsl", crate::instanced::GBUFFER_INSTANCED_SHADER),
        ("shadow_instanced.wgsl", crate::instanced::SHADOW_INSTANCED_SHADER),
    ] {
        let module = wgsl::parse_str(src).unwrap_or_else(|e| panic!("{name} falhou no parser:\n{}", e.emit_to_string(src)));
        Validator::new(ValidationFlags::all(), Capabilities::empty())
            .validate(&module)
            .unwrap_or_else(|e| panic!("{name} falhou no Naga:\n{}", e.emit_to_string(src)));
    }
}

#[test]
fn grass_slope_and_exclusion() {
    use std::collections::BTreeMap;
    let mut terreno = SceneEntity::new("terreno", "terrain");
    terreno.material_ids = vec!["grama_m".to_owned()];
    terreno.mesh = Some(SceneMesh {
        hash: "t1".to_owned(),
        vertex_count: 4,
        index_count: 6,
        topology: Topology::Triangles,
        // Quad 10x10 plano em z=0.
        positions: vec![-5.0, -5.0, 0.0, 5.0, -5.0, 0.0, 5.0, 5.0, 0.0, -5.0, 5.0, 0.0],
        indices: vec![0, 1, 2, 0, 2, 3],
        ..SceneMesh::default()
    });

    let mut rampa_ingreme = SceneEntity::new("talude", "terrain");
    rampa_ingreme.material_ids = vec!["grama_m".to_owned()];
    rampa_ingreme.mesh = Some(SceneMesh {
        hash: "t2".to_owned(),
        vertex_count: 4,
        index_count: 6,
        topology: Topology::Triangles,
        // Parede vertical (~90°, >45°): NÃO pode gerar lâminas.
        positions: vec![-5.0, 6.0, 0.0, 5.0, 6.0, 0.0, 5.0, 6.0, 3.0, -5.0, 6.0, 3.0],
        indices: vec![0, 1, 2, 0, 2, 3],
        ..SceneMesh::default()
    });

    let mut piscina = SceneEntity::new("piscina", "water");
    piscina.material_ids = vec!["agua_m".to_owned()];
    piscina.mesh = Some(SceneMesh {
        hash: "p1".to_owned(),
        vertex_count: 4,
        index_count: 6,
        topology: Topology::Triangles,
        // Piscina ocupando [0..3, 0..3].
        positions: vec![0.0, 0.0, 0.02, 3.0, 0.0, 0.02, 3.0, 3.0, 0.02, 0.0, 3.0, 0.02],
        indices: vec![0, 1, 2, 0, 2, 3],
        ..SceneMesh::default()
    });

    let mat_grama = SceneMaterial {
        id: "grama_m".to_owned(),
        name: None,
        color: "#3f7a28".to_owned(),
        gloss: 0.25,
        opacity: 1.0,
        metalness: 0.0,
        alpha_mode: render_core::scene::AlphaMode::Opaque,
        double_sided: false,
        normal_scale: 1.0,
        textures: vec![],
        texture_mapping: Default::default(),
        uv_source: UvSource::World,
        emissive: None,
        alpha_cutoff: None,
        clearcoat: 0.0,
        clearcoat_roughness: 0.005,
        subsurface: 0.0,
        sheen: None,
        anisotropy: None,
        height_scale: None,
        ior: None,
        optics: None,
    };
    let mut params = BTreeMap::new();
    params.insert("grassEnabled".to_owned(), serde_json::Value::Bool(true));
    params.insert("grassHeightM".to_owned(), json!(0.12));
    params.insert("grassDensity".to_owned(), json!(1.0));
    let mut overrides = BTreeMap::new();
    overrides.insert(
        "grama_m".to_owned(),
        MaterialOverride {
            params: Some(params),
            ..Default::default()
        },
    );

    let snap = SceneSnapshot {
        contract: "render-scene/1.3".to_owned(),
        project_id: "p".to_owned(),
        project_name: "p".to_owned(),
        revision: 1,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities: vec![terreno, rampa_ingreme, piscina],
        materials: vec![mat_grama],
        textures: vec![],
        lights: vec![],
        camera: Default::default(),
        terrain: Default::default(),
        visibility: Default::default(),
        overrides,
    };
    let cache = GrassFieldCache::build(&snap, &HashMap::new());
    assert!(cache.any_enabled);
    // Só o quad plano horizontal entra (rampa de 90° foi descartada).
    assert_eq!(cache.surfaces.len(), 2);

    let blades = generate_grass_blades(&cache, [0.0, 0.0, 1.5], 20.0, 10_000);
    assert!(!blades.is_empty());
    for b in &blades {
        // Nenhuma lâmina nasce dentro do miolo da piscina [0.1..2.9, 0.1..2.9] nem na rampa em y=6.
        let inside_pool = b.pos_h[0] > 0.1 && b.pos_h[0] < 2.9 && b.pos_h[1] > 0.1 && b.pos_h[1] < 2.9;
        assert!(!inside_pool, "lâmina invadiu piscina em {:?}", b.pos_h);
        assert!(b.pos_h[2].abs() < 0.01, "lâmina fora do plano z=0: {:?}", b.pos_h);
    }
}

#[test]
fn assinatura_da_grama_ignora_plantas_e_segue_o_hospedeiro() {
    let mut snap: SceneSnapshot = serde_json::from_value(json!({
        "contract": "render-scene/1.3",
        "projectId": "p", "projectName": "p", "revision": 1,
        "units": { "length": "m", "angle": "rad" },
        "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
        "sceneHash": { "algo": "sha256", "value": "0".repeat(64) },
        "camera": { "projection": "perspective", "position": { "x": 0, "y": -5, "z": 2 }, "target": { "x": 0, "y": 0, "z": 1 },
                    "up": { "x": 0, "y": 0, "z": 1 }, "fovY": 0.8, "near": 0.1, "far": 100 },
        "entities": [], "lights": [],
        "materials": [{ "id": "g", "color": "#3f6528", "gloss": 0.1, "textures": [{ "slot": "color", "textureId": "t" }] }],
        "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } }
    }))
    .expect("cena");
    let mut chao = SceneEntity::new("chao", "floor");
    chao.material_ids = vec!["g".to_owned()];
    chao.mesh = Some(SceneMesh::shared("h_chao"));
    snap.entities = vec![chao];
    let sem_grama = GrassFieldCache::source_key(&snap, |_| 0);
    snap.entities[0].transform.0[12] = 1.0;
    assert_eq!(sem_grama, GrassFieldCache::source_key(&snap, |_| 0), "sem grama, geometria não conta");

    let ov: MaterialOverride = serde_json::from_value(json!({ "params": { "grassEnabled": true } })).expect("override");
    snap.overrides.insert("g".to_owned(), ov);
    let base = GrassFieldCache::source_key(&snap, |_| 0);
    assert_ne!(sem_grama, base);
    let mut planta = SceneEntity::new("v1", "vegetation");
    planta.mesh = Some(SceneMesh::shared("h_planta"));
    snap.entities.push(planta);
    snap.revision += 1;
    assert_eq!(base, GrassFieldCache::source_key(&snap, |_| 0), "planta não conta");
    assert_ne!(base, GrassFieldCache::source_key(&snap, |_| 1), "textura trocada");
    let mut movido = snap.clone();
    movido.entities[0].transform.0[12] = 2.0;
    assert_ne!(base, GrassFieldCache::source_key(&movido, |_| 0), "hospedeiro movido");
    let mut cor = snap.clone();
    cor.materials[0].color = "#ff0000".to_owned();
    assert_ne!(base, GrassFieldCache::source_key(&cor, |_| 0), "material trocado");
}

#[test]
fn geracao_em_terreno_grande_mantem_densidade_perto_da_camera() {
    use std::collections::BTreeMap;
    let mut terreno = SceneEntity::new("ter_grande", "floor");
    terreno.material_ids = vec!["grama_m".to_owned()];
    terreno.mesh = Some(SceneMesh {
        hash: "h_ter_grande".to_owned(),
        vertex_count: 4,
        index_count: 6,
        topology: Topology::Triangles,
        positions: vec![-52.0, -52.0, 0.0, 52.0, -52.0, 0.0, 52.0, 52.0, 0.0, -52.0, 52.0, 0.0],
        normals: [0.0, 0.0, 1.0].repeat(4),
        uvs: vec![0.0, 0.0, 20.0, 0.0, 20.0, 20.0, 0.0, 20.0],
        indices: vec![0, 1, 2, 0, 2, 3],
        ..SceneMesh::default()
    });
    let mat_grama = SceneMaterial {
        id: "grama_m".to_owned(),
        name: None,
        color: "#3f6528".to_owned(),
        gloss: 0.16,
        opacity: 1.0,
        metalness: 0.0,
        alpha_mode: render_core::scene::AlphaMode::Opaque,
        double_sided: false,
        normal_scale: 1.0,
        textures: vec![],
        texture_mapping: Default::default(),
        uv_source: UvSource::World,
        emissive: None,
        alpha_cutoff: None,
        clearcoat: 0.0,
        clearcoat_roughness: 0.005,
        subsurface: 0.0,
        sheen: None,
        anisotropy: None,
        height_scale: None,
        ior: None,
        optics: None,
    };
    let mut params = BTreeMap::new();
    params.insert("grassEnabled".to_owned(), serde_json::Value::Bool(true));
    params.insert("grassHeightM".to_owned(), json!(0.16));
    params.insert("grassDensity".to_owned(), json!(1.65));
    let mut overrides = BTreeMap::new();
    overrides.insert(
        "grama_m".to_owned(),
        MaterialOverride {
            params: Some(params),
            ..Default::default()
        },
    );
    let snap = SceneSnapshot {
        contract: "render-scene/1.3".to_owned(),
        project_id: "p".to_owned(),
        project_name: "p".to_owned(),
        revision: 1,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: SceneHash::sha256("1".repeat(64)),
        entities: vec![terreno],
        materials: vec![mat_grama],
        textures: vec![],
        lights: vec![],
        camera: Default::default(),
        terrain: Default::default(),
        visibility: Default::default(),
        overrides,
    };
    let cache = GrassFieldCache::build(&snap, &HashMap::new());
    let blades = generate_grass_blades(&cache, [0.0, -14.0, 2.0], GRASS_MAX_RADIUS_M, MAX_GRASS_BLADES_GPU);
    let near_count = blades
        .iter()
        .filter(|b| {
            let dx = b.pos_h[0];
            let dy = b.pos_h[1] + 14.0;
            let dz = b.pos_h[2] - 2.0;
            dx * dx + dy * dy + dz * dz <= 14.0 * 14.0
        })
        .count();
    assert!(
        near_count >= 25_000,
        "terreno 104x104 m deve manter >= 25 000 lâminas a até 14 m (obteve {near_count}, total {})",
        blades.len()
    );
}
