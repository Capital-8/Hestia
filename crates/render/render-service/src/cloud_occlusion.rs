//! Teste conservador de oclusão total do céu em CPU (BVH opaco).
//!
//! Usado para pular o assado do cache de nuvens em interiores totalmente fechados (sem janelas,
//! vidros, aberturas, frestas ou claraboias). Se qualquer material visível for transparente,
//! translúcido ou `mask`, ou se um único raio escapar ao céu, retorna `false`.

use std::collections::HashSet;

use render_core::bvh::Bvh;
use render_core::camera::Camera;
use render_core::math::Vec3;
use render_core::scene::{AlphaMode, SceneEntity, SceneMaterial, SceneSnapshot};

const FRUSTUM_GRID_W: usize = 16;
const FRUSTUM_GRID_H: usize = 10;
const CAMERA_HEMISPHERE_RAYS: usize = 128;
const PROBE_HEMISPHERE_RAYS: usize = 64;
const HEMISPHERE_MIN_Z: f32 = -0.05;
const MIN_PROBE_AXIS_DIST: f32 = 0.4;
const MAX_PROBE_OFFSET: f32 = 2.5;
const RAY_ORIGIN_EPS: f32 = 1e-3;
const OPAQUE_ALPHA_EPS: f32 = 0.999;

const AXIAL_DIRS: [[f32; 3]; 6] = [
    [1.0, 0.0, 0.0],
    [-1.0, 0.0, 0.0],
    [0.0, 1.0, 0.0],
    [0.0, -1.0, 0.0],
    [0.0, 0.0, 1.0],
    [0.0, 0.0, -1.0],
];

fn material_is_strictly_opaque(scene: &SceneSnapshot, mat: &SceneMaterial) -> bool {
    if mat.alpha_mode != AlphaMode::Opaque {
        return false;
    }
    let opacity = scene.overrides.get(&mat.id).and_then(|ov| ov.opacity).unwrap_or(mat.opacity);
    if !opacity.is_finite() || opacity < OPAQUE_ALPHA_EPS {
        return false;
    }
    if mat.optics.as_ref().is_some_and(|o| o.diffuse_transmission > 0.0) {
        return false;
    }
    true
}

fn entity_has_non_opaque_material(scene: &SceneSnapshot, entity: &SceneEntity) -> bool {
    let mut ids: HashSet<&str> = HashSet::new();
    for id in &entity.material_ids {
        ids.insert(id.as_str());
    }
    if let Some(mesh) = entity.mesh.as_ref() {
        for group in &mesh.groups {
            if let Some(id) = group.material_id.as_deref() {
                ids.insert(id);
            }
        }
    }
    for id in ids {
        if let Some(mat) = scene.materials.iter().find(|m| m.id == id) {
            if !material_is_strictly_opaque(scene, mat) {
                return true;
            }
        }
    }
    false
}

/// Direções em espiral de Fibonacci no hemisfério superior estendido (`z >= HEMISPHERE_MIN_Z`).
fn fibonacci_upper_hemisphere(count: usize) -> Vec<[f32; 3]> {
    let golden_angle = std::f32::consts::PI * (3.0 - 5.0_f32.sqrt());
    let mut dirs = Vec::with_capacity(count);
    if count == 0 {
        return dirs;
    }
    let z_span = 1.0 - HEMISPHERE_MIN_Z;
    for i in 0..count {
        let t = (i as f32 + 0.5) / count as f32;
        let z = HEMISPHERE_MIN_Z + z_span * t;
        let r = (1.0 - z * z).max(0.0).sqrt();
        let phi = golden_angle * i as f32;
        dirs.push([r * phi.cos(), r * phi.sin(), z]);
    }
    dirs
}

fn ray_hits_opaque(bvh: &Bvh, positions: &[[f32; 3]], indices: &[u32], origin: [f32; 3], dir: [f32; 3]) -> bool {
    let len = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]).sqrt();
    if !len.is_finite() || len <= 1e-6 {
        return false;
    }
    let nd = [dir[0] / len, dir[1] / len, dir[2] / len];
    let ro = [
        origin[0] + nd[0] * RAY_ORIGIN_EPS,
        origin[1] + nd[1] * RAY_ORIGIN_EPS,
        origin[2] + nd[2] * RAY_ORIGIN_EPS,
    ];
    bvh.intersect(positions, indices, ro, nd, f32::INFINITY).is_some()
}

/// Retorna `true` somente se a cena for 100% opaca nos materiais visíveis e todos os raios de
/// frustum, hemisfério superior da câmera e sondas auxiliares atingirem geometria opaca no BVH.
/// Qualquer dúvida, abertura, vidro ou câmera inválida retorna `false`.
#[must_use]
pub fn scene_sky_completely_occluded(scene: &SceneSnapshot, camera: &Camera, aspect: f32) -> bool {
    if scene.entities.is_empty() || camera.validate().is_err() || !aspect.is_finite() || aspect <= 1e-4 {
        return false;
    }

    let mut positions: Vec<[f32; 3]> = Vec::new();
    let mut indices: Vec<u32> = Vec::new();

    for entity in &scene.entities {
        if !entity.visible {
            continue;
        }
        let Some(mesh) = entity.mesh.as_ref() else {
            continue;
        };
        if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
            continue;
        }
        if entity_has_non_opaque_material(scene, entity) {
            return false;
        }
        let base = positions.len() as u32;
        let vertex_count = mesh.positions.len() / 3;
        positions.reserve(vertex_count);
        for v in 0..vertex_count {
            let local = Vec3::new(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
            let world = entity.transform.transform_point(local);
            positions.push([world.x, world.y, world.z]);
        }
        if mesh.indices.is_empty() {
            let tri_indices = (vertex_count / 3) * 3;
            indices.reserve(tri_indices);
            for i in 0..tri_indices {
                indices.push(base + i as u32);
            }
        } else {
            let usable = (mesh.indices.len() / 3) * 3;
            indices.reserve(usable);
            for chunk in mesh.indices[..usable].chunks_exact(3) {
                let (a, b, c) = (chunk[0] as usize, chunk[1] as usize, chunk[2] as usize);
                if a < vertex_count && b < vertex_count && c < vertex_count {
                    indices.push(base + chunk[0]);
                    indices.push(base + chunk[1]);
                    indices.push(base + chunk[2]);
                }
            }
        }
    }

    if positions.is_empty() || indices.len() < 3 {
        return false;
    }

    let origin = [camera.position.x, camera.position.y, camera.position.z];

    // Atalho rápido antes de construir o BVH: se a câmera estiver fora da AABB global opaca
    // (ex.: cena externa ou vista aérea), algum raio certamente escapa para o céu.
    let mut lo = positions[0];
    let mut hi = positions[0];
    for p in &positions[1..] {
        lo[0] = lo[0].min(p[0]);
        lo[1] = lo[1].min(p[1]);
        lo[2] = lo[2].min(p[2]);
        hi[0] = hi[0].max(p[0]);
        hi[1] = hi[1].max(p[1]);
        hi[2] = hi[2].max(p[2]);
    }
    if origin[0] <= lo[0] || origin[0] >= hi[0] || origin[1] <= lo[1] || origin[1] >= hi[1] || origin[2] <= lo[2] || origin[2] >= hi[2] {
        return false;
    }

    let Ok(bvh) = Bvh::build(&positions, &indices) else {
        return false;
    };

    // 1. Grade 16×10 no frustum da câmera (reverse-Z).
    let Some(vp) = camera.view_projection(aspect, true) else {
        return false;
    };
    let Some(inv_vp) = vp.inverse() else {
        return false;
    };
    for iy in 0..FRUSTUM_GRID_H {
        let v = (iy as f32 + 0.5) / FRUSTUM_GRID_H as f32;
        let ndc_y = 1.0 - 2.0 * v;
        for ix in 0..FRUSTUM_GRID_W {
            let u = (ix as f32 + 0.5) / FRUSTUM_GRID_W as f32;
            let ndc_x = 2.0 * u - 1.0;
            let p_near = inv_vp.mul_vec4([ndc_x, ndc_y, 1.0, 1.0]);
            let p_far = inv_vp.mul_vec4([ndc_x, ndc_y, 0.1, 1.0]);
            if p_near[3].abs() <= 1e-6 || p_far[3].abs() <= 1e-6 {
                return false;
            }
            let near = [p_near[0] / p_near[3], p_near[1] / p_near[3], p_near[2] / p_near[3]];
            let far = [p_far[0] / p_far[3], p_far[1] / p_far[3], p_far[2] / p_far[3]];
            let dir = [far[0] - near[0], far[1] - near[1], far[2] - near[2]];
            if !ray_hits_opaque(&bvh, &positions, &indices, origin, dir) {
                return false;
            }
        }
    }

    // 2. Hemisfério superior a partir da câmera (128 raios Fibonacci).
    for dir in fibonacci_upper_hemisphere(CAMERA_HEMISPHERE_RAYS) {
        if !ray_hits_opaque(&bvh, &positions, &indices, origin, dir) {
            return false;
        }
    }

    // 3. Sondas auxiliares nos pontos médios das 6 direções axiais ±X, ±Y, ±Z.
    let probe_dirs = fibonacci_upper_hemisphere(PROBE_HEMISPHERE_RAYS);
    for axis in AXIAL_DIRS {
        let ro = [
            origin[0] + axis[0] * RAY_ORIGIN_EPS,
            origin[1] + axis[1] * RAY_ORIGIN_EPS,
            origin[2] + axis[2] * RAY_ORIGIN_EPS,
        ];
        let Some(hit) = bvh.intersect(&positions, &indices, ro, axis, f32::INFINITY) else {
            return false;
        };
        if hit.t > MIN_PROBE_AXIS_DIST {
            let offset = (0.5 * hit.t).min(MAX_PROBE_OFFSET);
            let probe = [origin[0] + axis[0] * offset, origin[1] + axis[1] * offset, origin[2] + axis[2] * offset];
            for &dir in &probe_dirs {
                if !ray_hits_opaque(&bvh, &positions, &indices, probe, dir) {
                    return false;
                }
            }
        }
    }

    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::math::Mat4;
    use render_core::scene::{SceneAxes, SceneHash, SceneMesh, SceneUnits, Terrain, Visibility};
    use std::collections::BTreeMap;

    fn quad(a: [f32; 3], b: [f32; 3], c: [f32; 3], d: [f32; 3], mat: Option<&str>) -> SceneMesh {
        let mut positions = Vec::with_capacity(12);
        for p in [a, b, c, d] {
            positions.extend_from_slice(&p);
        }
        let indices = vec![0, 1, 2, 0, 2, 3];
        let groups = mat
            .map(|id| {
                vec![render_core::scene::MeshGroup {
                    start: 0,
                    count: 6,
                    material_id: Some(id.to_owned()),
                }]
            })
            .unwrap_or_default();
        SceneMesh {
            hash: "quad".to_owned(),
            vertex_count: 4,
            index_count: 6,
            positions,
            indices,
            groups,
            ..SceneMesh::default()
        }
    }

    fn face_entity(id: &str, a: [f32; 3], b: [f32; 3], c: [f32; 3], d: [f32; 3], mat: Option<&str>) -> SceneEntity {
        SceneEntity {
            id: id.to_owned(),
            kind: "wall".to_owned(),
            name: None,
            level_id: None,
            material_ids: mat.map(|m| vec![m.to_owned()]).unwrap_or_default(),
            transform: Mat4::IDENTITY,
            mesh: Some(quad(a, b, c, d, mat)),
            visible: true,
            aabb: None,
        }
    }

    fn base_camera(pos: [f32; 3], target: [f32; 3]) -> Camera {
        Camera {
            position: Vec3::new(pos[0], pos[1], pos[2]),
            target: Vec3::new(target[0], target[1], target[2]),
            up: Vec3::new(0.0, 0.0, 1.0),
            fov_y: 60.0_f32.to_radians(),
            near: 0.1,
            far: 200.0,
            projection: render_core::camera::Projection::Perspective,
            ortho_height: 0.0,
        }
    }

    fn make_scene(entities: Vec<SceneEntity>, materials: Vec<SceneMaterial>, camera: Camera) -> SceneSnapshot {
        SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "test".to_owned(),
            project_name: "test".to_owned(),
            revision: 1,
            units: SceneUnits::default(),
            axes: SceneAxes::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities,
            materials,
            textures: Vec::new(),
            lights: Vec::new(),
            camera,
            terrain: Terrain::default(),
            visibility: Visibility::default(),
            overrides: BTreeMap::new(),
        }
    }

    fn opaque_mat(id: &str) -> SceneMaterial {
        let mut m = SceneMaterial::renderer_default();
        m.id = id.to_owned();
        m.color = "#cccccc".to_owned();
        m
    }

    /// Caixa fechada `[x0..x1] × [y0..y1] × [z0..z1]`, podendo omitir teto ou abrir furo em `+Y`.
    fn box_faces(x0: f32, x1: f32, y0: f32, y1: f32, z0: f32, z1: f32, roof: bool, mat: &str) -> Vec<SceneEntity> {
        let mut out = vec![
            // piso
            face_entity("floor", [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], Some(mat)),
            // paredes -X, +X, -Y, +Y
            face_entity("wx0", [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], Some(mat)),
            face_entity("wx1", [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], Some(mat)),
            face_entity("wy0", [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], Some(mat)),
            face_entity("wy1", [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], Some(mat)),
        ];
        if roof {
            out.push(face_entity("roof", [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1], Some(mat)));
        }
        out
    }

    #[test]
    fn caixa_fechada_opaca_oculta_ceu() {
        let cam = base_camera([0.0, -2.0, 1.5], [0.0, 2.0, 1.5]);
        let scene = make_scene(box_faces(-4.0, 4.0, -4.0, 4.0, 0.0, 3.0, true, "wall"), vec![opaque_mat("wall")], cam.clone());
        assert!(scene_sky_completely_occluded(&scene, &cam, 16.0 / 9.0));
    }

    #[test]
    fn caixa_com_pequena_abertura_nao_oculta_ceu() {
        let cam = base_camera([0.0, -2.0, 1.5], [0.0, 2.0, 1.5]);
        let mut ents = box_faces(-4.0, 4.0, -4.0, 4.0, 0.0, 3.0, true, "wall");
        ents.retain(|e| e.id != "wy1");
        // Parede +Y dividida com abertura central de 1.2 m × 1.0 m (z=1.2..2.2, x=-0.6..0.6).
        ents.push(face_entity(
            "wy1_bot",
            [-4.0, 4.0, 0.0],
            [4.0, 4.0, 0.0],
            [4.0, 4.0, 1.2],
            [-4.0, 4.0, 1.2],
            Some("wall"),
        ));
        ents.push(face_entity(
            "wy1_top",
            [-4.0, 4.0, 2.2],
            [4.0, 4.0, 2.2],
            [4.0, 4.0, 3.0],
            [-4.0, 4.0, 3.0],
            Some("wall"),
        ));
        ents.push(face_entity(
            "wy1_l",
            [-4.0, 4.0, 1.2],
            [-0.6, 4.0, 1.2],
            [-0.6, 4.0, 2.2],
            [-4.0, 4.0, 2.2],
            Some("wall"),
        ));
        ents.push(face_entity(
            "wy1_r",
            [0.6, 4.0, 1.2],
            [4.0, 4.0, 1.2],
            [4.0, 4.0, 2.2],
            [0.6, 4.0, 2.2],
            Some("wall"),
        ));
        let scene = make_scene(ents, vec![opaque_mat("wall")], cam.clone());
        assert!(!scene_sky_completely_occluded(&scene, &cam, 16.0 / 9.0));
    }

    #[test]
    fn caixa_com_janela_de_vidro_nao_oculta_ceu() {
        let cam = base_camera([0.0, -2.0, 1.5], [0.0, 2.0, 1.5]);
        let mut ents = box_faces(-4.0, 4.0, -4.0, 4.0, 0.0, 3.0, true, "wall");
        ents.push(face_entity(
            "glass_pane",
            [-1.0, 3.9, 1.0],
            [1.0, 3.9, 1.0],
            [1.0, 3.9, 2.2],
            [-1.0, 3.9, 2.2],
            Some("glass"),
        ));
        let mut glass = opaque_mat("glass");
        glass.color = "#88ccee".to_owned();
        glass.alpha_mode = AlphaMode::Blend;
        glass.opacity = 0.2;
        let scene = make_scene(ents, vec![opaque_mat("wall"), glass], cam.clone());
        assert!(!scene_sky_completely_occluded(&scene, &cam, 16.0 / 9.0));
    }

    #[test]
    fn caixa_sem_teto_nao_oculta_ceu() {
        let cam = base_camera([0.0, -2.0, 1.5], [0.0, 2.0, 1.5]);
        let scene = make_scene(box_faces(-4.0, 4.0, -4.0, 4.0, 0.0, 3.0, false, "wall"), vec![opaque_mat("wall")], cam.clone());
        assert!(!scene_sky_completely_occluded(&scene, &cam, 16.0 / 9.0));
    }

    #[test]
    fn sala_em_l_com_janela_escondida_nao_oculta_ceu() {
        // Braço principal: x∈[-2, 2], y∈[-3, 3], z∈[0, 3]. Câmera em (0, -2, 1.5) olhando para -Y/-X.
        // Braço lateral escondido atrás da quina (+X): x∈[2, 6], y∈[0, 3], z∈[0, 3], aberto na face x=6!
        let cam = base_camera([0.0, -2.0, 1.5], [-1.0, -2.8, 1.5]);
        let mut ents = vec![
            // pisos e tetos
            face_entity("f1", [-2.0, -3.0, 0.0], [2.0, -3.0, 0.0], [2.0, 3.0, 0.0], [-2.0, 3.0, 0.0], Some("wall")),
            face_entity("r1", [-2.0, -3.0, 3.0], [-2.0, 3.0, 3.0], [2.0, 3.0, 3.0], [2.0, -3.0, 3.0], Some("wall")),
            face_entity("f2", [2.0, 0.0, 0.0], [6.0, 0.0, 0.0], [6.0, 3.0, 0.0], [2.0, 3.0, 0.0], Some("wall")),
            face_entity("r2", [2.0, 0.0, 3.0], [2.0, 3.0, 3.0], [6.0, 3.0, 3.0], [6.0, 0.0, 3.0], Some("wall")),
            // paredes externas
            face_entity("w_left", [-2.0, -3.0, 0.0], [-2.0, -3.0, 3.0], [-2.0, 3.0, 3.0], [-2.0, 3.0, 0.0], Some("wall")),
            face_entity("w_back", [-2.0, -3.0, 0.0], [2.0, -3.0, 0.0], [2.0, -3.0, 3.0], [-2.0, -3.0, 3.0], Some("wall")),
            face_entity("w_top", [-2.0, 3.0, 0.0], [-2.0, 3.0, 3.0], [6.0, 3.0, 3.0], [6.0, 3.0, 0.0], Some("wall")),
            face_entity("w_r_low", [2.0, -3.0, 0.0], [2.0, 0.0, 0.0], [2.0, 0.0, 3.0], [2.0, -3.0, 3.0], Some("wall")),
            face_entity("w_arm_s", [2.0, 0.0, 0.0], [6.0, 0.0, 0.0], [6.0, 0.0, 3.0], [2.0, 0.0, 3.0], Some("wall")),
            // Face x=6 propositalmente omitida (janela aberta escondida atrás da esquina!).
        ];
        // Garante que nenhuma parede fecha o braço; sonda em +Y/acima vê o vão em x=6.
        ents.push(face_entity(
            "baffle",
            [1.9, 0.0, 0.0],
            [2.0, 0.0, 0.0],
            [2.0, 0.5, 3.0],
            [1.9, 0.5, 3.0],
            Some("wall"),
        ));
        let scene = make_scene(ents, vec![opaque_mat("wall")], cam.clone());
        assert!(!scene_sky_completely_occluded(&scene, &cam, 16.0 / 9.0));
    }

    #[test]
    fn cena_externa_nao_oculta_ceu() {
        let cam = base_camera([0.0, -6.0, 1.7], [0.0, 0.0, 1.5]);
        let ents = vec![face_entity(
            "ground",
            [-50.0, -50.0, 0.0],
            [50.0, -50.0, 0.0],
            [50.0, 50.0, 0.0],
            [-50.0, 50.0, 0.0],
            Some("wall"),
        )];
        let scene = make_scene(ents, vec![opaque_mat("wall")], cam.clone());
        assert!(!scene_sky_completely_occluded(&scene, &cam, 16.0 / 9.0));
    }
}
