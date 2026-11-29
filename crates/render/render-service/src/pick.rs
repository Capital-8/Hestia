//! Pick não-bloqueante por raio/GBuffer ID (`G-materiais-vivo`).
//!
//! Responde `render.pick` imediatamente na thread de controle usando a cena aplicada em memória
//! (`SceneSnapshot` + câmera corrente), sem submeter trabalho extra nem travar a fila da prévia GPU.
//! Também fornece o mapeamento puro `resolve_gbuffer_pick_id` para consultas baseadas em tabela ID
//! de 1 pixel (`gbuffer_material` / `first_instance`).

use std::collections::HashMap;

use render_core::math::{Mat4, Vec3};
use render_core::scene::{SceneEntity, SceneSnapshot};
use render_core::{Camera, Projection};
use render_protocol::PickOrigem;

/// Entrada da tabela de IDs do GBuffer / desenho (índice `1..=N` por pixel).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PickEntry {
    pub entity_id: String,
    pub material_id: String,
    pub origem: PickOrigem,
}

/// Resultado interno do pick de cena.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PickHit {
    pub hit: bool,
    pub entity_id: Option<String>,
    pub material_id: Option<String>,
    pub raw_material_id: Option<String>,
    pub origem: Option<PickOrigem>,
    pub slot_id: Option<String>,
}

impl PickHit {
    #[must_use]
    pub const fn miss() -> Self {
        Self {
            hit: false,
            entity_id: None,
            material_id: None,
            raw_material_id: None,
            origem: None,
            slot_id: None,
        }
    }
}

/// Mapeia o ID lido de 1 pixel do GBuffer (`0` = fundo/céu) usando a tabela construída no frame.
#[must_use]
pub fn resolve_gbuffer_pick_id(pixel_id: u32, table: &[PickEntry]) -> Option<&PickEntry> {
    if pixel_id == 0 {
        return None;
    }
    table.get((pixel_id - 1) as usize)
}

/// Remove sufixo de sub-peça (`furn_1#0` -> `furn_1`) ou variante de material (`mat~abc` -> `mat`).
#[must_use]
pub fn strip_suffix_id(id: &str) -> &str {
    let without_tilde = id.split('~').next().unwrap_or(id);
    without_tilde.split('#').next().unwrap_or(without_tilde)
}

/// Classifica a origem do material atingido a partir do `SceneEntity` e do `material_id`.
#[must_use]
pub fn classify_entity_origin(entity: &SceneEntity, material_id: Option<&str>) -> PickOrigem {
    match entity.kind.as_str() {
        "furniture" => return PickOrigem::Bloco,
        "component" | "luminaire" | "lamp" | "lighting" | "decor" => return PickOrigem::Componente,
        _ => {}
    }
    if entity.id.starts_with("furn:") || entity.id.contains("#part") {
        return PickOrigem::Bloco;
    }
    if let Some(mid) = material_id {
        let base = strip_suffix_id(mid);
        if base.starts_with("comp_") {
            return PickOrigem::Componente;
        }
        if base.starts_with("b:") || mid.contains("~b_") {
            return PickOrigem::Bloco;
        }
    }
    PickOrigem::Projeto
}

fn transform_point(m: &Mat4, p: [f32; 3]) -> Vec3 {
    let c = &m.0;
    Vec3::new(
        c[0] * p[0] + c[4] * p[1] + c[8] * p[2] + c[12],
        c[1] * p[0] + c[5] * p[1] + c[9] * p[2] + c[13],
        c[2] * p[0] + c[6] * p[1] + c[10] * p[2] + c[14],
    )
}

/// Interseção Möller–Trumbore com distância mínima `t > 1e-4`.
fn intersect_triangle(origin: Vec3, dir: Vec3, v0: Vec3, v1: Vec3, v2: Vec3) -> Option<f32> {
    let e1 = v1 - v0;
    let e2 = v2 - v0;
    let pvec = dir.cross(e2);
    let det = e1.dot(pvec);
    if det.abs() < 1e-8 {
        return None;
    }
    let inv_det = 1.0 / det;
    let tvec = origin - v0;
    let u = tvec.dot(pvec) * inv_det;
    if !(0.0..=1.0).contains(&u) {
        return None;
    }
    let qvec = tvec.cross(e1);
    let v = dir.dot(qvec) * inv_det;
    if v < 0.0 || u + v > 1.0 {
        return None;
    }
    let t = e2.dot(qvec) * inv_det;
    (t > 1e-4).then_some(t)
}

fn camera_ray(camera: &Camera, norm_x: f32, norm_y: f32, aspect: f32) -> Option<(Vec3, Vec3)> {
    if !norm_x.is_finite() || !norm_y.is_finite() || !aspect.is_finite() || aspect <= 0.0 {
        return None;
    }
    let basis = camera.basis()?;
    let ndc_x = norm_x.clamp(0.0, 1.0) * 2.0 - 1.0;
    let ndc_y = 1.0 - norm_y.clamp(0.0, 1.0) * 2.0;

    match camera.projection {
        Projection::Perspective => {
            let tan_half_y = (camera.fov_y * 0.5).tan().max(1e-4);
            let dir = (basis.forward + basis.right * (ndc_x * tan_half_y * aspect) + basis.up * (ndc_y * tan_half_y)).try_normalized()?;
            Some((camera.position, dir))
        }
        Projection::Orthographic => {
            let half_h = (camera.ortho_height * 0.5).max(0.1);
            let half_w = half_h * aspect;
            let origin = camera.position + basis.right * (ndc_x * half_w) + basis.up * (ndc_y * half_h);
            Some((origin, basis.forward))
        }
    }
}

/// Consulta 1 pixel `(norm_x, norm_y)` na cena sem tocar na fila de renderização da GPU.
#[must_use]
pub fn pick_scene_pixel(scene: &SceneSnapshot, camera: &Camera, norm_x: f32, norm_y: f32, aspect: f32) -> PickHit {
    let Some((origin, dir)) = camera_ray(camera, norm_x, norm_y, aspect) else {
        return PickHit::miss();
    };

    // Indexa geometrias completas pelo hash para resolver malhas `shared`.
    let mut shared_meshes: HashMap<&str, (&[f32], &[u32])> = HashMap::new();
    for entity in &scene.entities {
        let Some(mesh) = &entity.mesh else { continue };
        if !mesh.positions.is_empty() && !mesh.indices.is_empty() {
            shared_meshes
                .entry(mesh.hash.as_str())
                .or_insert((mesh.positions.as_slice(), mesh.indices.as_slice()));
        }
    }

    let mut best_t = f32::INFINITY;
    let mut best: Option<(usize, Option<String>)> = None;

    for (e_idx, entity) in scene.entities.iter().enumerate() {
        if !entity.visible {
            continue;
        }
        let Some(mesh) = &entity.mesh else { continue };
        let (positions, indices) = if !mesh.positions.is_empty() && !mesh.indices.is_empty() {
            (mesh.positions.as_slice(), mesh.indices.as_slice())
        } else if let Some(found) = shared_meshes.get(mesh.hash.as_str()) {
            *found
        } else {
            continue;
        };

        let world_verts: Vec<Vec3> = positions
            .chunks_exact(3)
            .map(|p| transform_point(&entity.transform, [p[0], p[1], p[2]]))
            .collect();

        if mesh.groups.is_empty() {
            let fallback_mat = entity.material_ids.first().cloned();
            for tri in indices.chunks_exact(3) {
                let (Some(&a), Some(&b), Some(&c)) = (
                    world_verts.get(tri[0] as usize),
                    world_verts.get(tri[1] as usize),
                    world_verts.get(tri[2] as usize),
                ) else {
                    continue;
                };
                if let Some(t) = intersect_triangle(origin, dir, a, b, c) {
                    if t < best_t {
                        best_t = t;
                        best = Some((e_idx, fallback_mat.clone()));
                    }
                }
            }
        } else {
            for group in &mesh.groups {
                let start = group.start as usize;
                let end = start.saturating_add(group.count as usize).min(indices.len());
                let slice = &indices[start..end];
                let mat = group.material_id.clone().or_else(|| entity.material_ids.first().cloned());
                for tri in slice.chunks_exact(3) {
                    let (Some(&a), Some(&b), Some(&c)) = (
                        world_verts.get(tri[0] as usize),
                        world_verts.get(tri[1] as usize),
                        world_verts.get(tri[2] as usize),
                    ) else {
                        continue;
                    };
                    if let Some(t) = intersect_triangle(origin, dir, a, b, c) {
                        if t < best_t {
                            best_t = t;
                            best = Some((e_idx, mat.clone()));
                        }
                    }
                }
            }
        }
    }

    let Some((e_idx, mat_opt)) = best else {
        return PickHit::miss();
    };
    let entity = &scene.entities[e_idx];
    let origem = classify_entity_origin(entity, mat_opt.as_deref());
    let raw_material_id = mat_opt.clone();
    let material_id = mat_opt.as_deref().map(|m| strip_suffix_id(m).to_owned());
    let slot_id = match (origem, material_id.as_deref()) {
        (PickOrigem::Componente, Some(mid)) if mid.starts_with("comp_") => Some(format!("c:{mid}")),
        _ => None,
    };
    PickHit {
        hit: true,
        entity_id: Some(strip_suffix_id(&entity.id).to_owned()),
        material_id,
        raw_material_id,
        origem: Some(origem),
        slot_id,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::hash::mesh_hash;
    use render_core::scene::{MeshGroup, MeshParts, SceneAxes, SceneHash, SceneMesh, SceneUnits, Terrain, Visibility};

    fn quad_scene() -> SceneSnapshot {
        let pos = vec![-1.0_f32, 0.0, -1.0, 1.0, 0.0, -1.0, 1.0, 0.0, 1.0, -1.0, 0.0, 1.0];
        let idx = vec![0_u32, 1, 2, 0, 2, 3];
        let groups = vec![MeshGroup {
            start: 0,
            count: 6,
            material_id: Some("mat_carvalho~abcd1234".to_owned()),
        }];
        let parts = MeshParts {
            vertex_count: 4,
            index_count: 6,
            positions: &pos,
            normals: &[],
            uvs: &[],
            indices: &idx,
            groups: &groups,
        };
        let wall = SceneEntity {
            id: "wall_1".to_owned(),
            kind: "wall".to_owned(),
            name: None,
            level_id: None,
            material_ids: vec!["mat_carvalho".to_owned()],
            transform: Mat4::IDENTITY,
            mesh: Some(SceneMesh {
                hash: mesh_hash(&parts),
                vertex_count: 4,
                index_count: 6,
                positions: pos,
                indices: idx,
                groups,
                ..SceneMesh::default()
            }),
            visible: true,
            aabb: None,
        };
        SceneSnapshot {
            contract: "render-scene/1.2".to_owned(),
            project_id: "p1".to_owned(),
            project_name: "Teste".to_owned(),
            revision: 1,
            units: SceneUnits::default(),
            axes: SceneAxes::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities: vec![wall],
            materials: Vec::new(),
            textures: Vec::new(),
            lights: Vec::new(),
            camera: Camera::look_at(Vec3::new(0.0, -4.0, 0.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0)),
            terrain: Terrain::default(),
            visibility: Visibility::default(),
            overrides: Default::default(),
        }
    }

    #[test]
    fn gbuffer_id_lookup_maps_0_to_none_and_1_based_index() {
        let entries = vec![
            PickEntry {
                entity_id: "w1".to_owned(),
                material_id: "mat_tinta".to_owned(),
                origem: PickOrigem::Projeto,
            },
            PickEntry {
                entity_id: "f1".to_owned(),
                material_id: "mat_freijo".to_owned(),
                origem: PickOrigem::Bloco,
            },
        ];
        assert_eq!(resolve_gbuffer_pick_id(0, &entries), None);
        assert_eq!(resolve_gbuffer_pick_id(1, &entries).map(|e| e.entity_id.as_str()), Some("w1"));
        assert_eq!(resolve_gbuffer_pick_id(2, &entries).map(|e| e.origem), Some(PickOrigem::Bloco));
        assert_eq!(resolve_gbuffer_pick_id(9, &entries), None);
    }

    #[test]
    fn pixel_pick_hits_triangle_and_classifies_origins() {
        let mut scene = quad_scene();
        let cam = scene.camera;
        let hit = pick_scene_pixel(&scene, &cam, 0.5, 0.5, 16.0 / 9.0);
        assert!(hit.hit);
        assert_eq!(hit.entity_id.as_deref(), Some("wall_1"));
        assert_eq!(hit.material_id.as_deref(), Some("mat_carvalho"));
        assert_eq!(hit.origem, Some(PickOrigem::Projeto));

        // Móvel importado e componente classificam corretamente
        scene.entities[0].id = "furn_1#0".to_owned();
        scene.entities[0].kind = "furniture".to_owned();
        let hit_bloco = pick_scene_pixel(&scene, &cam, 0.5, 0.5, 16.0 / 9.0);
        assert_eq!(hit_bloco.entity_id.as_deref(), Some("furn_1"));
        assert_eq!(hit_bloco.origem, Some(PickOrigem::Bloco));

        scene.entities[0].id = "comp_armario_1".to_owned();
        scene.entities[0].kind = "component".to_owned();
        if let Some(mesh) = scene.entities[0].mesh.as_mut() {
            mesh.groups[0].material_id = Some("comp_vidro_incolor~lum_ffffff_18.00".to_owned());
        }
        let hit_comp = pick_scene_pixel(&scene, &cam, 0.5, 0.5, 16.0 / 9.0);
        assert_eq!(hit_comp.origem, Some(PickOrigem::Componente));
        assert_eq!(hit_comp.material_id.as_deref(), Some("comp_vidro_incolor"));
        assert_eq!(hit_comp.raw_material_id.as_deref(), Some("comp_vidro_incolor~lum_ffffff_18.00"));
        assert_eq!(hit_comp.slot_id.as_deref(), Some("c:comp_vidro_incolor"));

        // Miss no canto fora do quad
        let miss = pick_scene_pixel(&scene, &cam, 0.02, 0.02, 16.0 / 9.0);
        assert!(!miss.hit);
    }

    #[test]
    fn pixel_pick_preserva_sufixo_vidro_e_bloco_importado() {
        let mut scene = quad_scene();
        let cam = scene.camera;
        if let Some(mesh) = scene.entities[0].mesh.as_mut() {
            mesh.groups[0].material_id = Some("mat_vidro#smoke".to_owned());
        }
        let hit_vidro = pick_scene_pixel(&scene, &cam, 0.5, 0.5, 16.0 / 9.0);
        assert_eq!(hit_vidro.material_id.as_deref(), Some("mat_vidro"));
        assert_eq!(hit_vidro.raw_material_id.as_deref(), Some("mat_vidro#smoke"));
        assert_eq!(hit_vidro.origem, Some(PickOrigem::Projeto));

        scene.entities[0].id = "furn_sofa#2".to_owned();
        scene.entities[0].kind = "furniture".to_owned();
        if let Some(mesh) = scene.entities[0].mesh.as_mut() {
            mesh.groups[0].material_id = Some("mat_bloco_tecido#ds".to_owned());
        }
        let hit_bloco = pick_scene_pixel(&scene, &cam, 0.5, 0.5, 16.0 / 9.0);
        assert_eq!(hit_bloco.entity_id.as_deref(), Some("furn_sofa"));
        assert_eq!(hit_bloco.material_id.as_deref(), Some("mat_bloco_tecido"));
        assert_eq!(hit_bloco.raw_material_id.as_deref(), Some("mat_bloco_tecido#ds"));
        assert_eq!(hit_bloco.origem, Some(PickOrigem::Bloco));
    }
}
