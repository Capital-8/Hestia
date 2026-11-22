//! Cena do oráculo: triângulos em mundo, material por triângulo e um único BVH2.
//!
//! A geometria vem de um [`SceneSnapshot`] (`CONTRATO-CENA §3`). Cada entidade visível
//! com malha é assada no mundo pela `transform`; o material é resolvido por grupo de
//! índices (com `materialIds` da entidade como fallback). As normais são geométricas
//! (flat), como o oráculo da `SPEC-GI-RT-SOMBRAS §7` espera.

use std::collections::BTreeMap;

use render_core::bvh::{Bvh, Hit};
use render_core::math::Vec3;
use render_core::scene::{SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot};
use render_raster::srgb_hex_to_linear;

/// Material linear usado pelo path tracer.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Material {
    /// Albedo linear (EOTF exata de `#rrggbb`).
    pub albedo: [f32; 3],
    /// Roughness = `1 − gloss` (glTF direto).
    pub roughness: f32,
    pub metalness: f32,
}

impl Material {
    #[cfg(test)]
    #[must_use]
    pub const fn new(albedo: [f32; 3], roughness: f32, metalness: f32) -> Self {
        Self { albedo, roughness, metalness }
    }

    #[must_use]
    pub fn from_scene(material: &SceneMaterial) -> Self {
        Self {
            albedo: srgb_hex_to_linear(&material.color),
            roughness: (1.0 - material.gloss).clamp(0.0, 1.0),
            metalness: material.metalness.clamp(0.0, 1.0),
        }
    }
}

impl Default for Material {
    fn default() -> Self {
        Self::from_scene(&SceneMaterial::renderer_default())
    }
}

/// Triângulo com normal geométrica e material.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Triangle {
    pub p0: [f32; 3],
    pub p1: [f32; 3],
    pub p2: [f32; 3],
    pub normal: [f32; 3],
    pub material: Material,
}

impl Triangle {
    /// Triângulo com normal `normalize((p1−p0) × (p2−p0))`; `None` se degenerado.
    #[must_use]
    pub fn new(p0: [f32; 3], p1: [f32; 3], p2: [f32; 3], material: Material) -> Option<Self> {
        let normal = normalize(cross(sub(p1, p0), sub(p2, p0)))?;
        Some(Self { p0, p1, p2, normal, material })
    }
}

/// Cena nivelada: triângulos, arrays para o BVH e o BVH2 já construído.
#[derive(Debug, Clone)]
pub struct Scene {
    /// Vértices em ordem de triângulo (triângulo `i` usa `3i..3i+3`).
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    pub triangles: Vec<Triangle>,
    pub bvh: Bvh,
}

impl Scene {
    /// Monta a cena a partir de um snapshot. Entidades invisíveis ou sem malha são ignoradas.
    pub fn from_snapshot(snapshot: &SceneSnapshot) -> Result<Self, String> {
        let materials: BTreeMap<&str, Material> = snapshot
            .materials
            .iter()
            .map(|material| (material.id.as_str(), Material::from_scene(material)))
            .collect();
        let default_material = Material::default();
        let mut triangles = Vec::new();

        for entity in &snapshot.entities {
            if !entity.visible {
                continue;
            }
            let Some(mesh) = entity.mesh.as_ref() else {
                continue;
            };
            if mesh.positions.is_empty() {
                if mesh.binary.is_some() {
                    return Err(format!("entidade {}: malha binária não suportada pelo oráculo", entity.id));
                }
                continue;
            }
            if !mesh.positions.len().is_multiple_of(3) {
                return Err(format!(
                    "entidade {}: positions com {} floats (não múltiplo de 3)",
                    entity.id,
                    mesh.positions.len()
                ));
            }

            let vertex_count = mesh.positions.len() / 3;
            let indices: Vec<u32> = if mesh.indices.is_empty() {
                (0..vertex_count as u32).collect()
            } else {
                mesh.indices.clone()
            };
            if !indices.len().is_multiple_of(3) {
                return Err(format!("entidade {}: {} índices (não múltiplo de 3)", entity.id, indices.len()));
            }
            if let Some(&bad) = indices.iter().find(|&&index| index as usize >= vertex_count) {
                return Err(format!("entidade {}: índice {bad} fora de 0..{vertex_count}", entity.id));
            }

            let world: Vec<[f32; 3]> = mesh
                .positions
                .chunks_exact(3)
                .map(|p| {
                    let point = entity.transform.transform_point(Vec3::new(p[0], p[1], p[2]));
                    [point.x, point.y, point.z]
                })
                .collect();

            for tri in 0..indices.len() / 3 {
                let a = indices[tri * 3] as usize;
                let b = indices[tri * 3 + 1] as usize;
                let c = indices[tri * 3 + 2] as usize;
                let material = material_for(&materials, entity, mesh, tri, default_material);
                if let Some(triangle) = Triangle::new(world[a], world[b], world[c], material) {
                    triangles.push(triangle);
                }
            }
        }

        Self::from_triangles(triangles)
    }

    /// Monta a cena a partir de triângulos já em mundo (usado também pelos testes).
    pub fn from_triangles(triangles: Vec<Triangle>) -> Result<Self, String> {
        let mut kept = Vec::with_capacity(triangles.len());
        let mut positions = Vec::with_capacity(triangles.len() * 3);
        let mut indices = Vec::with_capacity(triangles.len() * 3);
        for triangle in triangles {
            let Some(normal) = normalize(cross(sub(triangle.p1, triangle.p0), sub(triangle.p2, triangle.p0))) else {
                continue;
            };
            let base = positions.len() as u32;
            positions.extend_from_slice(&[triangle.p0, triangle.p1, triangle.p2]);
            indices.extend_from_slice(&[base, base + 1, base + 2]);
            kept.push(Triangle { normal, ..triangle });
        }
        if kept.is_empty() {
            return Err("cena sem triângulos válidos".to_owned());
        }
        let bvh = Bvh::build(&positions, &indices).map_err(|error| format!("BVH: {error:?}"))?;
        Ok(Self {
            positions,
            indices,
            triangles: kept,
            bvh,
        })
    }

    /// Interseção mais próxima no BVH.
    #[must_use]
    pub fn intersect(&self, origin: [f32; 3], dir: [f32; 3], t_max: f32) -> Option<Hit> {
        self.bvh.intersect(&self.positions, &self.indices, origin, dir, t_max)
    }

    /// `true` se existe qualquer interseção no raio (any-hit de sombra).
    #[must_use]
    pub fn occluded(&self, origin: [f32; 3], dir: [f32; 3]) -> bool {
        self.intersect(origin, dir, f32::INFINITY).is_some()
    }
}

fn material_for(materials: &BTreeMap<&str, Material>, entity: &SceneEntity, mesh: &SceneMesh, tri: usize, default_material: Material) -> Material {
    let index = tri * 3;
    let group_material = mesh
        .groups
        .iter()
        .find(|group| {
            let start = group.start as usize;
            let end = start + group.count as usize;
            index >= start && index < end
        })
        .and_then(|group| group.material_id.as_deref())
        .and_then(|id| materials.get(id).copied());
    group_material
        .or_else(|| entity.material_ids.first().and_then(|id| materials.get(id.as_str()).copied()))
        .unwrap_or(default_material)
}

// ---------------------------------------------------------------------------
// Álgebra de vetores pequena e local (não há dependência de GPU aqui).
// ---------------------------------------------------------------------------

#[must_use]
pub fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[must_use]
pub fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

#[must_use]
pub fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[must_use]
pub fn add(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[must_use]
pub fn mul(a: [f32; 3], s: f32) -> [f32; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

#[must_use]
pub fn mul3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] * b[0], a[1] * b[1], a[2] * b[2]]
}

/// Normaliza; `None` para vetor nulo ou não finito.
#[must_use]
pub fn normalize(v: [f32; 3]) -> Option<[f32; 3]> {
    let length = dot(v, v).sqrt();
    if !length.is_finite() || length <= 1e-20 {
        return None;
    }
    Some([v[0] / length, v[1] / length, v[2] / length])
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{SceneAxes, SceneHash, SceneUnits};

    fn empty_snapshot() -> SceneSnapshot {
        SceneSnapshot {
            contract: "render-scene/1.2".to_owned(),
            project_id: "p".to_owned(),
            project_name: String::new(),
            revision: 1,
            units: SceneUnits::default(),
            axes: SceneAxes::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities: Vec::new(),
            materials: Vec::new(),
            textures: Vec::new(),
            lights: Vec::new(),
            camera: render_core::Camera::default(),
            terrain: render_core::scene::Terrain::default(),
            visibility: render_core::scene::Visibility::default(),
            overrides: BTreeMap::new(),
        }
    }

    #[test]
    fn triangulo_plano_tem_normal_em_z() {
        let material = Material::new([0.5, 0.5, 0.5], 1.0, 0.0);
        let triangle = Triangle::new([-5.0, -5.0, 0.0], [5.0, -5.0, 0.0], [5.0, 5.0, 0.0], material).expect("triângulo");
        assert_eq!(triangle.normal, [0.0, 0.0, 1.0]);
    }

    #[test]
    fn snapshot_vazio_nao_produz_cena() {
        let error = Scene::from_snapshot(&empty_snapshot()).expect_err("sem triângulos");
        assert!(error.contains("sem triângulos"), "{error}");
    }
}
