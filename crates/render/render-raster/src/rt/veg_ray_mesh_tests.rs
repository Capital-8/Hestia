//! Troncos reais do gerador (ipê e manacá, abaixo de 2 m, nos dois níveis de detalhe): um raio que sai da casca
//! desenhada de perto não pode bater em outra superfície que o desenho não tem.

use std::collections::{BTreeMap, HashMap};

use render_core::scene::{MeshGroup, SceneAxes, SceneEntity, SceneHash, SceneMaterial, SceneMesh, SceneSnapshot, SceneUnits, Terrain, Topology, Visibility};

use super::tlas::{build_tlas_cpu, tlas_intersect_cpu};

struct Tronco {
    positions: Vec<f32>,
    indices: Vec<u32>,
}

fn tronco(todos: &serde_json::Value, nome: &str) -> Tronco {
    let lista = |k: &str| todos[nome][k].as_array().expect("lista").iter();
    Tronco {
        positions: lista("positions").map(|v| v.as_f64().expect("número") as f32).collect(),
        indices: lista("indices").map(|v| v.as_u64().expect("índice") as u32).collect(),
    }
}

fn malha(hash: &str, t: &Tronco) -> SceneMesh {
    SceneMesh {
        hash: hash.to_owned(),
        vertex_count: (t.positions.len() / 3) as u32,
        index_count: t.indices.len() as u32,
        topology: Topology::Triangles,
        positions: t.positions.clone(),
        indices: t.indices.clone(),
        groups: vec![MeshGroup {
            start: 0,
            count: t.indices.len() as u32,
            material_id: Some("casca".into()),
        }],
        ..SceneMesh::default()
    }
}

fn cena(lod0: &Tronco, lod1: Option<&Tronco>) -> SceneSnapshot {
    let casca: SceneMaterial = serde_json::from_str(r##"{"id":"casca","color":"#8a7a66","gloss":0.1}"##).expect("material");
    let mut scene = SceneSnapshot {
        contract: "render-scene/1.2".into(),
        project_id: "p".into(),
        project_name: "p".into(),
        revision: 1,
        units: SceneUnits::default(),
        axes: SceneAxes::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities: Vec::new(),
        materials: vec![casca],
        textures: Vec::new(),
        lights: Vec::new(),
        camera: render_core::Camera::default(),
        terrain: Terrain::default(),
        visibility: Visibility::default(),
        overrides: BTreeMap::new(),
    };
    let mut a0 = SceneEntity::new("a0", "vegetation_asset");
    a0.name = lod1.map(|_| "tronco|l1=l1".to_owned());
    a0.mesh = Some(malha("l0", lod0));
    scene.entities.push(a0);
    if let Some(l) = lod1 {
        let mut a1 = SceneEntity::new("a1", "vegetation_asset");
        a1.mesh = Some(malha("l1", l));
        scene.entities.push(a1);
    }
    let mut planta = SceneEntity::new("p", "vegetation");
    planta.mesh = Some(SceneMesh::shared("l0"));
    scene.entities.push(planta);
    scene
}

/// Raios curtos saindo do meio de cada face da casca próxima, pela normal: quantos batem em algo.
fn raios_presos(scene: &SceneSnapshot, t: &Tronco) -> usize {
    let tlas = build_tlas_cpu(scene, &HashMap::new());
    let p = |i: u32| -> [f32; 3] { std::array::from_fn(|k| t.positions[i as usize * 3 + k]) };
    t.indices
        .chunks_exact(3)
        .filter(|tri| {
            let (a, b, c) = (p(tri[0]), p(tri[1]), p(tri[2]));
            let u: [f32; 3] = std::array::from_fn(|k| b[k] - a[k]);
            let v: [f32; 3] = std::array::from_fn(|k| c[k] - a[k]);
            let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            if len < 1e-9 {
                return false;
            }
            let dir: [f32; 3] = std::array::from_fn(|k| n[k] / len);
            let origem: [f32; 3] = std::array::from_fn(|k| (a[k] + b[k] + c[k]) / 3.0 + dir[k] * 0.002);
            tlas_intersect_cpu(&tlas, origem, dir, 0.0005, 0.08).is_some()
        })
        .count()
}

#[test]
fn casca_de_perto_nao_nasce_dentro_do_tronco_da_estrutura_de_raios() {
    let troncos: serde_json::Value = serde_json::from_str(include_str!("../../tests/dados/troncos.json")).expect("troncos");
    let medidos = ["ipe_amarelo", "manaca_da_serra"].map(|especie| {
        let (lod0, lod1) = (&tronco(&troncos, &format!("{especie}.lod0")), &tronco(&troncos, &format!("{especie}.lod1")));
        let proprio = raios_presos(&cena(lod0, None), lod0);
        let com_niveis = raios_presos(&cena(lod0, Some(lod1)), lod0);
        eprintln!("{especie}: {proprio} raios presos só com o tronco próprio; {com_niveis} com os dois níveis");
        (especie, proprio, com_niveis)
    });
    for (especie, proprio, com_niveis) in medidos {
        assert_eq!(com_niveis, proprio, "{especie}: a malha de raios difere da casca desenhada");
    }
}
