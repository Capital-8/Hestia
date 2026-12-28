//! Novos testes de contrato da rodada Casa Vitrine v4 (sem editar testes existentes).

use render_core::scene::{
    AlphaMode, MeshGroup, SceneAbsorption, SceneAxes, SceneEmissive, SceneEntity, SceneHash, SceneMaterial, SceneMesh, SceneOptics, SceneSnapshot, SceneUnits,
    Terrain, Visibility,
};
use render_raster::alpha::ALPHA_SSR_SHADER;
use render_raster::ddgi::{DdgiFrameDesc, DdgiUniform};
use render_raster::ddgi_cpu::DdgiGrid;
use render_raster::params::{DDGI_MAX_RADIANCE, DDGI_PROBES_CAPTURE};
use render_raster::rt::{scene_opaque_tri_surfaces, scene_opaque_triangles, scene_pathtrace_triangles_and_surfaces};
use std::collections::BTreeMap;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

fn empty_scene() -> SceneSnapshot {
    SceneSnapshot {
        contract: "render-scene/1.2".into(),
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

fn make_single_tri_entity(id: &str, kind: &str, mat_id: &str, z: f32) -> SceneEntity {
    let mut e = SceneEntity::new(id, kind);
    e.material_ids = vec![mat_id.into()];
    e.mesh = Some(SceneMesh {
        positions: vec![0.0, 0.0, z, 1.0, 0.0, z, 1.0, 1.0, z],
        indices: vec![0, 1, 2],
        groups: vec![MeshGroup {
            start: 0,
            count: 3,
            material_id: Some(mat_id.into()),
        }],
        ..SceneMesh::default()
    });
    e
}

#[test]
fn piscina_revestimento_entra_opaco_no_bvh_enquanto_agua_fica_transmissiva() {
    let mut scene = empty_scene();

    let mut liner = SceneMaterial::renderer_default();
    liner.id = "mat_vidro_verde".into();
    liner.color = "#7eb0a0".into();
    liner.alpha_mode = AlphaMode::Blend;
    liner.opacity = 0.4;
    scene.materials.push(liner);

    let mut water = SceneMaterial::renderer_default();
    water.id = "mat_agua".into();
    water.color = "#3f9fd0".into();
    water.alpha_mode = AlphaMode::Blend;
    water.opacity = 0.55;
    water.ior = Some(1.33);
    water.optics = Some(SceneOptics {
        absorption: Some(SceneAbsorption {
            color: "#89e1ed".into(),
            distance: 3.0,
        }),
        ..SceneOptics::default()
    });
    scene.materials.push(water);

    let mut pool = SceneEntity::new("PIS-01", "pool");
    pool.material_ids = vec!["mat_vidro_verde".into(), "mat_agua".into()];
    pool.mesh = Some(SceneMesh {
        positions: vec![
            0.0, 0.0, -1.4, 2.0, 0.0, -1.4, 2.0, 2.0, -1.4, 0.0, 0.0, -0.06, 2.0, 0.0, -0.06, 2.0, 2.0, -0.06,
        ],
        indices: vec![0, 1, 2, 3, 4, 5],
        groups: vec![
            MeshGroup {
                start: 0,
                count: 3,
                material_id: Some("mat_vidro_verde".into()),
            },
            MeshGroup {
                start: 3,
                count: 3,
                material_id: Some("mat_agua".into()),
            },
        ],
        ..SceneMesh::default()
    });
    scene.entities.push(pool);

    let opaque = scene_opaque_triangles(&scene);
    assert_eq!(
        opaque.indices.len(),
        3,
        "apenas o revestimento da piscina entra como opaco; a superfície d'água fica fora"
    );
    let (_, pt_surfs, has_glass) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert!(has_glass);
    assert_eq!(pt_surfs.surfaces.len(), 2);
}

#[test]
fn difusor_de_luminaria_sai_do_bvh_opaco_e_entra_marcado_no_pathtrace() {
    let mut scene = empty_scene();

    let mut wall_mat = SceneMaterial::renderer_default();
    wall_mat.id = "mat_wall".into();
    wall_mat.color = "#ffffff".into();
    scene.materials.push(wall_mat);

    let mut lamp_mat = SceneMaterial::renderer_default();
    lamp_mat.id = "mat_lamp".into();
    lamp_mat.color = "#ffae59".into();
    lamp_mat.emissive = Some(SceneEmissive {
        color: "#ffae59".into(),
        intensity: 8.0,
    });
    scene.materials.push(lamp_mat);

    scene.entities.push(make_single_tri_entity("W-1", "wall", "mat_wall", 0.0));
    scene.entities.push(make_single_tri_entity("L-1", "lamp_diffuser", "mat_lamp", 2.5));

    let opaque = scene_opaque_triangles(&scene);
    let opaque_surfs = scene_opaque_tri_surfaces(&scene);
    assert_eq!(opaque.indices.len(), 3, "difusor sintético não entra no BVH opaco/DDGI");
    assert_eq!(opaque_surfs.surfaces.len(), 1);

    let (_, pt_surfs, _) = scene_pathtrace_triangles_and_surfaces(&scene);
    assert_eq!(pt_surfs.surfaces.len(), 2);
    assert!(
        (pt_surfs.surfaces[1].emissive_flags[3] - (-2.0)).abs() < 1e-4,
        "difusor marcado para pular sombra e emissivo em rebatimento"
    );
}

#[test]
fn ddgi_uniform_escala_radiancia_noturna_e_limita_probe_count() {
    let grid = DdgiGrid::from_scene(([-5.0, -5.0, 0.0], [5.0, 5.0, 4.0]), [0.0, 0.0, 1.7]);
    let desc = DdgiFrameDesc {
        grid,
        start_probe: 0,
        probe_count: DDGI_PROBES_CAPTURE * 4,
        rays_per_probe: 96,
        seed: 7,
        hysteresis: 0.96,
        ambient_strength: 0.35,
        sun_dir: [0.0, 0.0, -1.0],
        sun_color: [0.0, 0.0, 0.0],
        sky_zenith: [0.0, 0.0, 0.0],
        sky_horizon: [0.0, 0.0, 0.0],
        night: 1.0,
        ground_enabled: true,
        ground_color: [0.2, 0.2, 0.2],
        night_boost: 100.0,
        gi_scale: 1.0,
        interior: false,
    };

    let day_u = DdgiUniform::from_desc_with_pre_exp_scale(&desc, 1.0);
    let night_u = DdgiUniform::from_desc_with_pre_exp_scale(&desc, 10.0);
    assert_eq!(day_u.params[2], DDGI_MAX_RADIANCE);
    assert!(night_u.params[2] > day_u.params[2]);
    assert!(day_u.dispatch[1] <= DDGI_PROBES_CAPTURE);
}

#[test]
fn alpha_ssr_valida_em_naga_com_luzes_submersas() {
    let module = wgsl::parse_str(ALPHA_SSR_SHADER).unwrap_or_else(|e| panic!("alpha_ssr parse falhou:\n{}", e.emit_to_string(ALPHA_SSR_SHADER)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|e| panic!("alpha_ssr naga falhou:\n{}", e.emit_to_string(ALPHA_SSR_SHADER)));
    assert!(ALPHA_SSR_SHADER.contains("point_lights_count"));
    assert!(ALPHA_SSR_SHADER.contains("point_lights"));
}
