//! Cobertura do gramado perto da câmera, vista de cima e à altura dos olhos.

use std::collections::HashMap;

use render_core::scene::SceneSnapshot;
use serde_json::json;

use super::field::{chunk_tufts, chunks_in_range};
use super::*;

/// Terreno plano de grama com os parâmetros aprovados do estúdio.
fn gramado() -> GrassFieldCache {
    let snap: SceneSnapshot = serde_json::from_value(json!({
        "contract": "render-scene/1.3", "projectId": "p", "projectName": "p", "revision": 1,
        "units": { "length": "m", "angle": "rad" },
        "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
        "sceneHash": { "algo": "sha256", "value": "0".repeat(64) },
        "camera": { "projection": "perspective", "position": { "x": 0, "y": -5, "z": 2 }, "target": { "x": 0, "y": 0, "z": 1 },
                    "up": { "x": 0, "y": 0, "z": 1 }, "fovY": 0.8, "near": 0.1, "far": 100 },
        "lights": [], "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } },
        "materials": [{ "id": "g", "color": "#7f9f5c", "gloss": 0.08 }],
        "overrides": { "g": { "params": { "grassEnabled": true, "grassHeightM": 0.1, "grassHeightVariation": 0.35,
                                          "grassDensity": 1.0, "grassCurvature": 0.45, "grassDryRatio": 0.08 } } },
        "entities": [{ "id": "t", "kind": "terrain", "visible": true, "transform": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], "aabb": [-20, -20, 0, 20, 20, 0.1], "materialIds": ["g"],
            "mesh": { "hash": "h", "vertexCount": 4, "indexCount": 6, "topology": "triangles",
                      "positions": [-20, -20, 0, 20, -20, 0, 20, 20, 0, -20, 20, 0], "indices": [0, 1, 2, 0, 2, 3] } }]
    }))
    .expect("cena");
    GrassFieldCache::build(&snap, &HashMap::new())
}

/// Fração do quadrado `[-lado/2, lado/2]²` encoberta por folhas, olhando reto de cima (grade de 5 mm).
fn cobertura(cache: &GrassFieldCache, camera: [f32; 3], lado: f32) -> f32 {
    let passo = 0.005_f32;
    let n = (lado / passo) as i32;
    let mut grade = vec![false; (n * n) as usize];
    for key in chunks_in_range(cache, camera, 4.0) {
        for tufo in chunk_tufts(cache, key) {
            for t in tuft_triangles(&tufo, camera, None).chunks_exact(3) {
                let q: Vec<[f32; 2]> = t.iter().map(|p| [(p[0] + lado / 2.0) / passo, (p[1] + lado / 2.0) / passo]).collect();
                let area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
                if area.abs() < 1e-6 {
                    continue;
                }
                let min = |e: usize| q.iter().map(|p| p[e]).fold(f32::MAX, f32::min).floor().max(0.0) as i32;
                let max = |e: usize| (q.iter().map(|p| p[e]).fold(f32::MIN, f32::max).ceil() as i32).min(n - 1);
                for y in min(1)..=max(1) {
                    for x in min(0)..=max(0) {
                        let (cx, cy) = (x as f32 + 0.5, y as f32 + 0.5);
                        let lado_de = |a: [f32; 2], b: [f32; 2]| ((b[0] - a[0]) * (cy - a[1]) - (b[1] - a[1]) * (cx - a[0])) * area.signum();
                        if lado_de(q[0], q[1]) >= 0.0 && lado_de(q[1], q[2]) >= 0.0 && lado_de(q[2], q[0]) >= 0.0 {
                            grade[(y * n + x) as usize] = true;
                        }
                    }
                }
            }
        }
    }
    grade.iter().filter(|&&c| c).count() as f32 / grade.len() as f32
}

#[test]
fn folhas_cobrem_o_chao_perto_da_camera() {
    let cache = gramado();
    let c = cobertura(&cache, [0.0, 0.0, 1.6], 2.0);
    println!("cobertura de cima: {:.1} %", c * 100.0);
    assert!(c >= 0.85, "cobertura de cima {:.1} % (< 85 %)", c * 100.0);
}

#[test]
fn borda_nao_passa_por_cima_do_piso_vizinho() {
    let mut snap: SceneSnapshot = serde_json::from_value(json!({
        "contract": "render-scene/1.3", "projectId": "p", "projectName": "p", "revision": 1,
        "units": { "length": "m", "angle": "rad" },
        "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
        "sceneHash": { "algo": "sha256", "value": "0".repeat(64) },
        "camera": { "projection": "perspective", "position": { "x": 0, "y": -5, "z": 2 }, "target": { "x": 0, "y": 0, "z": 1 },
                    "up": { "x": 0, "y": 0, "z": 1 }, "fovY": 0.8, "near": 0.1, "far": 100 },
        "lights": [], "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } },
        "materials": [{ "id": "g", "color": "#7f9f5c", "gloss": 0.08 }, { "id": "c", "color": "#999999", "gloss": 0.1 }],
        "overrides": { "g": { "params": { "grassEnabled": true } } },
        "entities": []
    }))
    .expect("cena");
    let quad = |id: &str, mat: &str, x0: f32, x1: f32, y: f32, z: f32| {
        serde_json::from_value(json!({ "id": id, "kind": "floor", "visible": true, "transform": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], "aabb": [-20, -20, 0, 20, 20, 0.1], "materialIds": [mat],
            "mesh": { "hash": id, "vertexCount": 4, "indexCount": 6, "topology": "triangles",
                      "positions": [x0, -y, z, x1, -y, z, x1, y, z, x0, y, z], "indices": [0, 1, 2, 0, 2, 3] } }))
        .expect("piso")
    };
    snap.entities = vec![quad("chao", "g", -3.0, 3.0, 3.0, 0.0), quad("calcada", "c", 0.0, 4.0, 4.0, 0.02)];
    let cache = GrassFieldCache::build(&snap, &HashMap::new());
    let mut pior = 0.0_f32;
    for tufo in generate_grass_blades(&cache, [-1.0, 0.0, 1.6], 4.0, 100_000) {
        for p in tuft_triangles(&tufo, [-1.0, 0.0, 1.6], None) {
            pior = pior.max(p[0]);
        }
    }
    println!("folha mais avançada sobre a calçada: {:.1} cm", pior * 100.0);
    assert!(pior <= 0.035, "folha avança {pior:.3} m sobre a calçada");
    assert!(pior >= -0.02, "a grama para antes da borda ({pior:.3} m)");
}

/// A densidade cai sem degrau: faixas de 1 m de distância diferem pouco da vizinha.
#[test]
fn densidade_cai_sem_degrau_com_a_distancia() {
    let cache = gramado();
    let camera = [0.0, 0.0, 1.6];
    let mut faixas = [0.0_f32; 16];
    for tufo in generate_grass_blades(&cache, camera, 20.0, 1_000_000) {
        let d = (tufo.pos_h[0].powi(2) + tufo.pos_h[1].powi(2) + 1.6_f32.powi(2)).sqrt();
        if d < 16.0 && tufo.extra[0] < 1.12 * super::field::density_at(d) {
            faixas[d as usize] += 1.0 / (std::f32::consts::PI * (2.0 * d.floor() + 1.0));
        }
    }
    for i in 5..15 {
        let razao = faixas[i + 1] / faixas[i];
        assert!((0.65..1.05).contains(&razao), "degrau entre {i} e {} m: {razao:.2} ({faixas:?})", i + 1);
    }
}
