//! Detecção geométrica e matemática pura do reflexo planar em CPU (W51).
//!
//! Identifica espelhos planos visíveis na cena (materiais opacos polidos metálicos como
//! `mat_espelho_prata`: `roughness <= 0.08`, `metalness >= 0.85`, área `>= 0.15 m²`) sem
//! precisar de marcação especial no contrato. Quando não há espelho visível, devolve `None` e o
//! grafo não aloca nem executa nenhum passe planar.

use render_core::scene::{SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot};
use render_core::{Mat4, Vec3};

use crate::material::{is_transparent_material, roughness_from_gloss};
use crate::params::{PLANAR_MIRROR_ALIGN_COS, PLANAR_MIRROR_MAX_ROUGHNESS, PLANAR_MIRROR_MIN_AREA_M2, PLANAR_MIRROR_MIN_METALNESS, PLANAR_MIRROR_PLANAR_FRAC};

/// Espelho plano dominante detectado no frustum de câmera.
#[derive(Debug, Clone, PartialEq)]
pub struct PlanarMirror {
    pub entity_id: String,
    pub point: Vec3,
    pub normal: Vec3,
    pub area_m2: f32,
}

/// Critério do contrato PBR para tratar um material como candidato a espelho planar (opaco, muito
/// liso e metálico).
#[must_use]
pub fn is_planar_mirror_material(mat: &SceneMaterial, gloss_override: Option<f32>, opacity_override: Option<f32>) -> bool {
    let opacity = opacity_override.unwrap_or(mat.opacity);
    if is_transparent_material(mat.alpha_mode, opacity) {
        return false;
    }
    let gloss = gloss_override.unwrap_or(mat.gloss);
    let roughness = roughness_from_gloss(gloss);
    roughness <= PLANAR_MIRROR_MAX_ROUGHNESS && mat.metalness >= PLANAR_MIRROR_MIN_METALNESS
}

/// Matriz afim 4×4 de reflexão através do plano `(point, normal)` (`normal` unitário).
/// Coluna-major como [`Mat4`]: `det = -1` e `M * M = I`.
#[must_use]
pub fn reflection_matrix(point: Vec3, normal: Vec3) -> Mat4 {
    let n = normal.try_normalized().unwrap_or(Vec3::new(0.0, 0.0, 1.0));
    let d = -n.dot(point);
    // Linha i de R: e_i - 2 n_i n, translação t_i = -2 d n_i (coluna-major: m[col*4 + row]).
    Mat4([
        1.0 - 2.0 * n.x * n.x,
        -2.0 * n.y * n.x,
        -2.0 * n.z * n.x,
        0.0,
        -2.0 * n.x * n.y,
        1.0 - 2.0 * n.y * n.y,
        -2.0 * n.z * n.y,
        0.0,
        -2.0 * n.x * n.z,
        -2.0 * n.y * n.z,
        1.0 - 2.0 * n.z * n.z,
        0.0,
        -2.0 * n.x * d,
        -2.0 * n.y * d,
        -2.0 * n.z * d,
        1.0,
    ])
}

/// Reflete um ponto 3D através do plano `(point, normal)`.
#[must_use]
pub fn reflect_point(p: Vec3, point: Vec3, normal: Vec3) -> Vec3 {
    let n = normal.try_normalized().unwrap_or(Vec3::new(0.0, 0.0, 1.0));
    let signed = n.dot(p - point);
    p - n * (2.0 * signed)
}

/// Retorna `true` se o AABB `bounds` (`[min_x..max_z]`) tem ao menos um canto na frente do plano
/// do espelho (com tolerância `margin_m`); entidades totalmente atrás são podadas do passe planar.
#[must_use]
pub fn aabb_intersects_mirror_front(bounds: [f32; 6], point: Vec3, normal: Vec3, margin_m: f32) -> bool {
    let n = normal;
    // Ponto mais positivo do AABB na direção de `normal`:
    let px = if n.x >= 0.0 { bounds[3] } else { bounds[0] };
    let py = if n.y >= 0.0 { bounds[4] } else { bounds[1] };
    let pz = if n.z >= 0.0 { bounds[5] } else { bounds[2] };
    n.dot(Vec3::new(px, py, pz) - point) >= -margin_m
}

fn entity_fallback_material<'a>(scene: &'a SceneSnapshot, entity: &SceneEntity) -> Option<&'a SceneMaterial> {
    let by_id = entity.material_ids.first().and_then(|id| scene.materials.iter().find(|m| m.id == *id));
    let group_id = entity
        .mesh
        .as_ref()
        .and_then(|mesh| mesh.groups.first())
        .and_then(|group| group.material_id.as_deref());
    by_id.or_else(|| group_id.and_then(|id| scene.materials.iter().find(|m| m.id == *id)))
}

fn is_mirror_mat_in_scene(scene: &SceneSnapshot, mat: &SceneMaterial) -> bool {
    let ov = scene.overrides.get(&mat.id);
    is_planar_mirror_material(mat, ov.and_then(|o| o.gloss), ov.and_then(|o| o.opacity))
}

fn analyze_mirror_triangles(entity: &SceneEntity, mesh: &SceneMesh, ranges: &[(usize, usize)], camera_pos: Vec3) -> Option<(Vec3, Vec3, f32)> {
    let vertex_count = mesh.positions.len() / 3;
    if vertex_count < 3 {
        return None;
    }
    let flip = entity.transform.determinant() < 0.0;
    let world_pos = |idx: usize| -> Vec3 {
        let local = Vec3::new(mesh.positions[idx * 3], mesh.positions[idx * 3 + 1], mesh.positions[idx * 3 + 2]);
        entity.transform.transform_point(local)
    };
    let mut tris: Vec<(Vec3, Vec3, f32)> = Vec::new();
    let raw_idx_len = if mesh.indices.is_empty() { vertex_count } else { mesh.indices.len() };
    for &(start, end) in ranges {
        let s = start.min(raw_idx_len) / 3;
        let e = end.min(raw_idx_len) / 3;
        for tri in s..e {
            let (i0, i1, i2) = if mesh.indices.is_empty() {
                (tri * 3, tri * 3 + 1, tri * 3 + 2)
            } else {
                let (a, b, c) = (
                    mesh.indices[tri * 3] as usize,
                    mesh.indices[tri * 3 + 1] as usize,
                    mesh.indices[tri * 3 + 2] as usize,
                );
                if flip {
                    (a, c, b)
                } else {
                    (a, b, c)
                }
            };
            if i0 >= vertex_count || i1 >= vertex_count || i2 >= vertex_count {
                continue;
            }
            let a = world_pos(i0);
            let b = world_pos(i1);
            let c = world_pos(i2);
            let cross = (b - a).cross(c - a);
            let dbl_area = cross.length();
            if dbl_area <= 1e-6 {
                continue;
            }
            let n = cross * (1.0 / dbl_area);
            let center = (a + b + c) * (1.0 / 3.0);
            // Apenas faces voltadas à câmera participam da escolha do plano dominante.
            if n.dot(camera_pos - center) <= 0.01 {
                continue;
            }
            tris.push((center, n, 0.5 * dbl_area));
        }
    }
    if tris.is_empty() {
        return None;
    }
    // Escolha da orientação dominante: usa o triângulo de maior área voltado à câmera como semente
    // e agrega todos os triângulos co-alinhados (caixa fina de espelho tem 2× grandes tris frontais
    // e bordas estreitas laterais que continuam abaixo de 15 % da área).
    let total_front_area: f32 = tris.iter().map(|t| t.2).sum();
    if total_front_area < PLANAR_MIRROR_MIN_AREA_M2 {
        return None;
    }
    let best_n = tris.iter().max_by(|a, b| a.2.total_cmp(&b.2)).expect("não vazio").1;
    let mut area_aligned = 0.0_f32;
    let mut sum_pos = Vec3::ZERO;
    let mut sum_n = Vec3::ZERO;
    for &(center, n, area) in &tris {
        if n.dot(best_n) >= PLANAR_MIRROR_ALIGN_COS {
            area_aligned += area;
            sum_pos = sum_pos + center * area;
            sum_n = sum_n + n * area;
        }
    }
    if area_aligned < PLANAR_MIRROR_MIN_AREA_M2 || area_aligned < total_front_area * PLANAR_MIRROR_PLANAR_FRAC {
        return None;
    }
    let unit_n = sum_n.try_normalized()?;
    let point = sum_pos * (1.0 / area_aligned);
    Some((point, unit_n, area_aligned))
}

/// Encontra o maior espelho plano visível em frente à câmera; devolve `None` quando não há espelhos.
#[must_use]
pub fn detect_planar_mirror(scene: &SceneSnapshot, visible_ids: &[&str], camera_pos: Vec3) -> Option<PlanarMirror> {
    let mut best: Option<(f32, PlanarMirror)> = None;
    for entity in &scene.entities {
        if !entity.visible || !visible_ids.iter().any(|&id| id == entity.id) {
            continue;
        }
        let Some(mesh) = entity.mesh.as_ref() else {
            continue;
        };
        let fallback = entity_fallback_material(scene, entity);
        let index_total = if mesh.indices.is_empty() {
            mesh.positions.len() / 3
        } else {
            mesh.indices.len()
        };
        let mut ranges = Vec::new();
        if mesh.groups.is_empty() {
            if fallback.is_some_and(|m| is_mirror_mat_in_scene(scene, m)) {
                ranges.push((0, index_total));
            }
        } else {
            for group in &mesh.groups {
                let start = (group.start as usize).min(index_total);
                let count = (group.count as usize).min(index_total - start);
                if count == 0 {
                    continue;
                }
                let mat = group
                    .material_id
                    .as_deref()
                    .and_then(|id| scene.materials.iter().find(|m| m.id == id))
                    .or(fallback);
                if mat.is_some_and(|m| is_mirror_mat_in_scene(scene, m)) {
                    ranges.push((start, start + count));
                }
            }
        }
        if ranges.is_empty() {
            continue;
        }
        let Some((point, normal, area_m2)) = analyze_mirror_triangles(entity, mesh, &ranges, camera_pos) else {
            continue;
        };
        // Pontuação por área dividida por distância para priorizar o espelho relevante diante da câmera.
        let dist = (camera_pos - point).length().max(0.5);
        let score = area_m2 / dist;
        if best.as_ref().is_none_or(|(best_score, _)| score > *best_score) {
            best = Some((
                score,
                PlanarMirror {
                    entity_id: entity.id.clone(),
                    point,
                    normal,
                    area_m2,
                },
            ));
        }
    }
    best.map(|(_, mirror)| mirror)
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{AlphaMode, MeshGroup, SceneAxes, SceneHash, SceneUnits, Terrain, Visibility};
    use std::collections::BTreeMap;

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

    #[test]
    fn matriz_de_reflexao_e_involucao_com_determinante_menos_um() {
        let point = Vec3::new(0.0, 2.5, 1.0);
        let normal = Vec3::new(0.0, -1.0, 0.0);
        let m = reflection_matrix(point, normal);
        assert!((m.determinant() + 1.0).abs() < 1e-5, "det={}", m.determinant());
        let p = Vec3::new(1.3, 1.0, 1.7);
        let r = m.transform_point(p);
        assert!((r.x - 1.3).abs() < 1e-5 && (r.y - 4.0).abs() < 1e-5 && (r.z - 1.7).abs() < 1e-5, "r={r:?}");
        let back = m.transform_point(r);
        assert!((back - p).length() < 1e-5);
        assert!((reflect_point(p, point, normal) - r).length() < 1e-5);
    }

    #[test]
    fn detecta_espelho_plano_grande_e_ignora_macaneta_pequena() {
        let mut scene = empty_scene();
        let mut silver = SceneMaterial::renderer_default();
        silver.id = "mat_espelho_prata".into();
        silver.color = "#dfe6ea".into();
        silver.gloss = 0.98;
        silver.metalness = 0.95;
        silver.alpha_mode = AlphaMode::Opaque;
        scene.materials.push(silver);

        let mut handle = SceneEntity::new("macaneta", "component");
        handle.material_ids = vec!["mat_espelho_prata".into()];
        handle.mesh = Some(SceneMesh {
            positions: vec![0.0, 0.0, 0.0, 0.05, 0.0, 0.0, 0.05, 0.0, 0.05, 0.0, 0.0, 0.05],
            indices: vec![0, 2, 1, 0, 3, 2],
            ..SceneMesh::default()
        });
        scene.entities.push(handle);

        let cam = Vec3::new(0.0, -3.0, 1.5);
        assert!(
            detect_planar_mirror(&scene, &["macaneta"], cam).is_none(),
            "maçaneta de 0,0025 m² não pode ativar reflexo planar"
        );

        let mut wall_mirror = SceneEntity::new("espelho", "component");
        wall_mirror.material_ids = vec!["mat_espelho_prata".into()];
        wall_mirror.mesh = Some(SceneMesh {
            positions: vec![-1.0, 2.0, 0.5, 1.0, 2.0, 0.5, 1.0, 2.0, 2.5, -1.0, 2.0, 2.5],
            // Normal apontando -Y vista de frente pela câmera em y = -3.
            indices: vec![0, 1, 2, 0, 2, 3],
            groups: vec![MeshGroup {
                start: 0,
                count: 6,
                material_id: Some("mat_espelho_prata".into()),
            }],
            ..SceneMesh::default()
        });
        scene.entities.push(wall_mirror);

        let detected = detect_planar_mirror(&scene, &["macaneta", "espelho"], cam).expect("deve detectar espelho");
        assert_eq!(detected.entity_id, "espelho");
        assert!((detected.area_m2 - 4.0).abs() < 1e-4);
        assert!(detected.normal.y < -0.99);
    }
}
