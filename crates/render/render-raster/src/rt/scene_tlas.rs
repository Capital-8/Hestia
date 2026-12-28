//! Cache incremental BLAS/TLAS por entidade para geometria estática da cena (Bloco 1).
//!
//! Cada malha única (identificada por `mesh.hash`) constrói uma única estrutura de raios
//! local (`Bvh`). As instâncias guardam apenas a matriz `local -> mundo`, a inversa e a AABB
//! de mundo:
//! - mover ou girar um objeto: **0 rebuilds de BLAS** (só atualiza transform + TLAS);
//! - editar a forma de 1 elemento: **1 rebuild de BLAS** + TLAS;
//! - todas as demais peças são reaproveitadas sem tocar nos triângulos delas.
//!
//! O módulo é puro em CPU (sem `wgpu` e compatível com `wasm32`) para testes exatos de paridade
//! de interseção contra o `Bvh` monolítico de mundo.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use render_core::bvh::{Aabb, Bvh, Hit};
use render_core::scene::{SceneEntity, SceneSnapshot};
use render_core::{Mat4, Vec3};

/// Malha e BVH em espaço local, compartilháveis entre múltiplas entidades.
#[derive(Debug)]
pub struct CachedEntityBlas {
    pub mesh_hash: String,
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    pub local_bounds: Aabb,
    pub bvh: Bvh,
}

/// Instância de uma entidade no TLAS de cena.
#[derive(Debug, Clone)]
pub struct SceneTlasInstance {
    pub entity_id: String,
    pub mesh_hash: String,
    pub blas: Arc<CachedEntityBlas>,
    pub model: Mat4,
    pub inv_model: Mat4,
    pub world_bounds: Aabb,
    pub flip_winding: bool,
}

/// Nó simples do TLAS binário em CPU sobre AABBs de mundo das instâncias.
#[derive(Debug, Clone)]
struct TlasNode {
    bounds: Aabb,
    left: usize,
    right: usize,
    /// `count > 0` identifica folha (`left` = primeiro índice em `order`).
    count: usize,
}

/// Resultado da atualização incremental do [`SceneTlasCache`].
#[derive(Debug, Clone, PartialEq)]
pub struct SceneTlasUpdateStats {
    pub blas_rebuilt: usize,
    pub blas_reused: usize,
    pub instances_total: usize,
    pub moved_or_changed_ids: Vec<String>,
    /// AABB união do que saiu da posição anterior e do que entrou na nova.
    pub removed_bounds: Option<([f32; 3], [f32; 3])>,
    pub added_bounds: Option<([f32; 3], [f32; 3])>,
}

/// Interseção de raio devolvida pelo [`SceneTlasCache`].
#[derive(Debug, Clone, PartialEq)]
pub struct SceneTlasHit {
    pub t: f32,
    pub entity_id: String,
    pub prim: u32,
    pub u: f32,
    pub v: f32,
}

/// Cache incremental BLAS (por `mesh.hash`) + TLAS (por instância de entidade).
#[derive(Debug, Default)]
pub struct SceneTlasCache {
    blas_by_hash: HashMap<String, Arc<CachedEntityBlas>>,
    instances: Vec<SceneTlasInstance>,
    prev_bounds_by_id: HashMap<String, (String, [f32; 16], Aabb)>,
    nodes: Vec<TlasNode>,
    order: Vec<usize>,
    total_blas_builds: u64,
    total_tlas_builds: u64,
}

fn grow_point(b: &mut Aabb, p: [f32; 3]) {
    b.min[0] = b.min[0].min(p[0]);
    b.min[1] = b.min[1].min(p[1]);
    b.min[2] = b.min[2].min(p[2]);
    b.max[0] = b.max[0].max(p[0]);
    b.max[1] = b.max[1].max(p[1]);
    b.max[2] = b.max[2].max(p[2]);
}

fn aabb_center(b: &Aabb) -> [f32; 3] {
    [0.5 * (b.min[0] + b.max[0]), 0.5 * (b.min[1] + b.max[1]), 0.5 * (b.min[2] + b.max[2])]
}

fn transform_aabb(m: &Mat4, b: Aabb) -> Aabb {
    let corners = [
        Vec3::new(b.min[0], b.min[1], b.min[2]),
        Vec3::new(b.max[0], b.min[1], b.min[2]),
        Vec3::new(b.min[0], b.max[1], b.min[2]),
        Vec3::new(b.max[0], b.max[1], b.min[2]),
        Vec3::new(b.min[0], b.min[1], b.max[2]),
        Vec3::new(b.max[0], b.min[1], b.max[2]),
        Vec3::new(b.min[0], b.max[1], b.max[2]),
        Vec3::new(b.max[0], b.max[1], b.max[2]),
    ];
    let mut out = Aabb::empty();
    for c in corners {
        let w = m.transform_point(c);
        grow_point(&mut out, [w.x, w.y, w.z]);
    }
    out
}

fn union_opt(acc: Option<([f32; 3], [f32; 3])>, b: Aabb) -> ([f32; 3], [f32; 3]) {
    match acc {
        None => (b.min, b.max),
        Some((lo, hi)) => (
            [lo[0].min(b.min[0]), lo[1].min(b.min[1]), lo[2].min(b.min[2])],
            [hi[0].max(b.max[0]), hi[1].max(b.max[1]), hi[2].max(b.max[2])],
        ),
    }
}

fn intersect_aabb(b: &Aabb, origin: [f32; 3], inv_dir: [f32; 3], t_max: f32) -> bool {
    let mut t0 = 0.0_f32;
    let mut t1 = t_max;
    for axis in 0..3 {
        let mut a = (b.min[axis] - origin[axis]) * inv_dir[axis];
        let mut c = (b.max[axis] - origin[axis]) * inv_dir[axis];
        if a > c {
            std::mem::swap(&mut a, &mut c);
        }
        t0 = t0.max(a);
        t1 = t1.min(c);
        if t1 < t0 {
            return false;
        }
    }
    true
}

fn transform_dir(m: &Mat4, d: [f32; 3]) -> [f32; 3] {
    let c = m.0;
    [
        c[0] * d[0] + c[4] * d[1] + c[8] * d[2],
        c[1] * d[0] + c[5] * d[1] + c[9] * d[2],
        c[2] * d[0] + c[6] * d[1] + c[10] * d[2],
    ]
}

fn build_tlas_recursive(instances: &[SceneTlasInstance], order: &mut [usize], nodes: &mut Vec<TlasNode>, start: usize, len: usize) -> usize {
    let mut bounds = Aabb::empty();
    let mut centroids = Aabb::empty();
    for &idx in &order[start..start + len] {
        let b = instances[idx].world_bounds;
        bounds = bounds.union(&b);
        grow_point(&mut centroids, aabb_center(&b));
    }
    let node_idx = nodes.len();
    nodes.push(TlasNode {
        bounds,
        left: start,
        right: 0,
        count: len,
    });
    if len <= 2 {
        return node_idx;
    }
    let ext = [
        centroids.max[0] - centroids.min[0],
        centroids.max[1] - centroids.min[1],
        centroids.max[2] - centroids.min[2],
    ];
    let axis = if ext[1] > ext[0] && ext[1] >= ext[2] {
        1
    } else if ext[2] > ext[0] && ext[2] >= ext[1] {
        2
    } else {
        0
    };
    if ext[axis] <= 1e-6 {
        return node_idx;
    }
    let mid = start + len / 2;
    let slice = &mut order[start..start + len];
    slice.select_nth_unstable_by(len / 2, |&a, &b| {
        let ca = aabb_center(&instances[a].world_bounds)[axis];
        let cb = aabb_center(&instances[b].world_bounds)[axis];
        ca.total_cmp(&cb)
    });
    let left = build_tlas_recursive(instances, order, nodes, start, mid - start);
    let right = build_tlas_recursive(instances, order, nodes, mid, start + len - mid);
    nodes[node_idx] = TlasNode { bounds, left, right, count: 0 };
    node_idx
}

fn entity_local_key(entity: &SceneEntity) -> Option<String> {
    let mesh = entity.mesh.as_ref()?;
    if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
        return None;
    }
    if !mesh.hash.is_empty() {
        Some(mesh.hash.clone())
    } else {
        Some(format!("inline:{}", entity.id))
    }
}

fn build_local_blas(mesh_hash: String, entity: &SceneEntity) -> Option<CachedEntityBlas> {
    let mesh = entity.mesh.as_ref()?;
    let vertex_count = mesh.positions.len() / 3;
    let mut positions = Vec::with_capacity(vertex_count);
    let mut local_bounds = Aabb::empty();
    for v in 0..vertex_count {
        let p = [mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]];
        grow_point(&mut local_bounds, p);
        positions.push(p);
    }
    let mut indices: Vec<u32> = if mesh.indices.is_empty() {
        (0..vertex_count as u32 / 3 * 3).collect()
    } else {
        mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
    };
    indices.truncate(indices.len() / 3 * 3);
    if indices.is_empty() {
        return None;
    }
    let bvh = Bvh::build(&positions, &indices).ok()?;
    Some(CachedEntityBlas {
        mesh_hash,
        positions,
        indices,
        local_bounds,
        bvh,
    })
}

impl SceneTlasCache {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn total_blas_builds(&self) -> u64 {
        self.total_blas_builds
    }

    #[must_use]
    pub fn total_tlas_builds(&self) -> u64 {
        self.total_tlas_builds
    }

    #[must_use]
    pub fn blas_count(&self) -> usize {
        self.blas_by_hash.len()
    }

    #[must_use]
    pub fn instance_count(&self) -> usize {
        self.instances.len()
    }

    pub fn clear(&mut self) {
        self.blas_by_hash.clear();
        self.instances.clear();
        self.prev_bounds_by_id.clear();
        self.nodes.clear();
        self.order.clear();
    }

    /// Atualiza o TLAS a partir de `scene`: reaproveita cada BLAS cujo `mesh.hash` não mudou e
    /// poda BLASes órfãos. Devolve estatísticas exatas e as AABBs de mudança para `caixas_mudanca`.
    pub fn sync_scene(&mut self, scene: &SceneSnapshot) -> SceneTlasUpdateStats {
        let mut blas_rebuilt = 0_usize;
        let mut blas_reused = 0_usize;
        let mut active_hashes: HashSet<String> = HashSet::new();
        let mut seen_ids: HashSet<String> = HashSet::new();
        let mut next_instances: Vec<SceneTlasInstance> = Vec::with_capacity(scene.entities.len());
        let mut next_bounds: HashMap<String, (String, [f32; 16], Aabb)> = HashMap::with_capacity(scene.entities.len());
        let mut moved_or_changed_ids: Vec<String> = Vec::new();
        let mut removed_bounds: Option<([f32; 3], [f32; 3])> = None;
        let mut added_bounds: Option<([f32; 3], [f32; 3])> = None;

        for entity in &scene.entities {
            if !entity.visible || render_core::is_vegetation_entity_kind(&entity.kind) || render_core::is_vegetation_asset_kind(&entity.kind) {
                continue;
            }
            let Some(mesh_hash) = entity_local_key(entity) else {
                continue;
            };
            let Some(inv_model) = entity.transform.inverse() else {
                continue;
            };
            let blas = if let Some(cached) = self.blas_by_hash.get(&mesh_hash) {
                blas_reused += 1;
                Arc::clone(cached)
            } else if let Some(built) = build_local_blas(mesh_hash.clone(), entity) {
                blas_rebuilt += 1;
                self.total_blas_builds += 1;
                let arc = Arc::new(built);
                self.blas_by_hash.insert(mesh_hash.clone(), Arc::clone(&arc));
                arc
            } else {
                continue;
            };
            active_hashes.insert(mesh_hash.clone());
            let world_bounds = transform_aabb(&entity.transform, blas.local_bounds);
            let flip_winding = entity.transform.determinant() < 0.0;
            seen_ids.insert(entity.id.clone());

            match self.prev_bounds_by_id.get(&entity.id) {
                Some((prev_hash, prev_xf, prev_box)) if prev_hash == &mesh_hash && *prev_xf == entity.transform.0 => {
                    let _ = prev_box;
                }
                Some((_, _, prev_box)) => {
                    moved_or_changed_ids.push(entity.id.clone());
                    removed_bounds = Some(union_opt(removed_bounds, *prev_box));
                    added_bounds = Some(union_opt(added_bounds, world_bounds));
                }
                None => {
                    moved_or_changed_ids.push(entity.id.clone());
                    added_bounds = Some(union_opt(added_bounds, world_bounds));
                }
            }
            next_bounds.insert(entity.id.clone(), (mesh_hash.clone(), entity.transform.0, world_bounds));
            next_instances.push(SceneTlasInstance {
                entity_id: entity.id.clone(),
                mesh_hash,
                blas,
                model: entity.transform,
                inv_model,
                world_bounds,
                flip_winding,
            });
        }

        for (old_id, (_, _, old_box)) in &self.prev_bounds_by_id {
            if !seen_ids.contains(old_id) {
                moved_or_changed_ids.push(old_id.clone());
                removed_bounds = Some(union_opt(removed_bounds, *old_box));
            }
        }

        self.blas_by_hash.retain(|k, _| active_hashes.contains(k));
        self.instances = next_instances;
        self.prev_bounds_by_id = next_bounds;
        self.order = (0..self.instances.len()).collect();
        self.nodes.clear();
        if !self.instances.is_empty() {
            build_tlas_recursive(&self.instances, &mut self.order, &mut self.nodes, 0, self.instances.len());
        }
        self.total_tlas_builds += 1;

        SceneTlasUpdateStats {
            blas_rebuilt,
            blas_reused,
            instances_total: self.instances.len(),
            moved_or_changed_ids,
            removed_bounds,
            added_bounds,
        }
    }

    /// Interseção mais próxima contra o TLAS + BLASes em espaço local.
    #[must_use]
    pub fn intersect(&self, origin: [f32; 3], dir: [f32; 3], t_max: f32) -> Option<SceneTlasHit> {
        if self.nodes.is_empty() {
            return None;
        }
        let inv_dir = [1.0 / dir[0], 1.0 / dir[1], 1.0 / dir[2]];
        let mut best_t = t_max;
        let mut best: Option<SceneTlasHit> = None;
        let mut stack = Vec::with_capacity(64);
        stack.push(0_usize);
        while let Some(ni) = stack.pop() {
            let node = &self.nodes[ni];
            if !intersect_aabb(&node.bounds, origin, inv_dir, best_t) {
                continue;
            }
            if node.count > 0 {
                for &inst_idx in &self.order[node.left..node.left + node.count] {
                    let inst = &self.instances[inst_idx];
                    if !intersect_aabb(&inst.world_bounds, origin, inv_dir, best_t) {
                        continue;
                    }
                    let lo = inst.inv_model.transform_point(Vec3::new(origin[0], origin[1], origin[2]));
                    let ld = transform_dir(&inst.inv_model, dir);
                    if let Some(Hit { t, tri, u, v }) = inst
                        .blas
                        .bvh
                        .intersect(&inst.blas.positions, &inst.blas.indices, [lo.x, lo.y, lo.z], ld, best_t)
                    {
                        if t < best_t {
                            best_t = t;
                            best = Some(SceneTlasHit {
                                t,
                                entity_id: inst.entity_id.clone(),
                                prim: tri,
                                u,
                                v,
                            });
                        }
                    }
                }
            } else {
                stack.push(node.left);
                stack.push(node.right);
            }
        }
        best
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rt::world::scene_triangles;
    use render_core::scene::SceneMesh;

    fn cube_mesh(hash: &str) -> SceneMesh {
        let positions = vec![
            0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 1.0,
        ];
        let indices = vec![
            0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5,
        ];
        let mut mesh = SceneMesh::shared(hash);
        mesh.shared = false;
        mesh.vertex_count = 8;
        mesh.index_count = 36;
        mesh.positions = positions;
        mesh.indices = indices;
        mesh
    }

    fn scene_with(entities: Vec<SceneEntity>) -> SceneSnapshot {
        let mut s: SceneSnapshot = serde_json::from_str(
            r##"{
              "contract": "render-scene/1.3",
              "projectId": "p",
              "projectName": "p",
              "units": { "length": "m", "angle": "rad" },
              "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
              "revision": 1,
              "sceneHash": { "algo": "sha256", "value": "0000000000000000000000000000000000000000000000000000000000000000" },
              "camera": {
                "projection": "perspective",
                "position": { "x": 0, "y": -5, "z": 2 },
                "target": { "x": 0, "y": 0, "z": 1 },
                "up": { "x": 0, "y": 0, "z": 1 },
                "fovY": 0.8,
                "near": 0.1,
                "far": 100
              },
              "entities": [],
              "materials": [],
              "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } }
            }"##,
        )
        .expect("snapshot");
        s.entities = entities;
        s
    }

    fn entity(id: &str, hash: &str, tx: f32, ty: f32, yaw: f32) -> SceneEntity {
        let (s, c) = yaw.sin_cos();
        let mut e = SceneEntity::new(id, "component");
        e.transform = Mat4([c, s, 0.0, 0.0, -s, c, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, tx, ty, 0.0, 1.0]);
        e.mesh = Some(cube_mesh(hash));
        e
    }

    #[test]
    fn mover_entidade_reaproveita_blas_com_zero_rebuilds_e_editar_malha_refaz_so_uma() {
        let mut cache = SceneTlasCache::new();
        let s0 = scene_with(vec![
            entity("a", "h_cube", 0.0, 0.0, 0.0),
            entity("b", "h_cube", 5.0, 0.0, 0.0),
            entity("c", "h_other", 10.0, 0.0, 0.0),
        ]);
        let st0 = cache.sync_scene(&s0);
        assert_eq!(st0.blas_rebuilt, 2, "a e b compartilham o mesmo BLAS");
        assert_eq!(st0.blas_reused, 1);

        // Move e gira apenas `a`: 0 BLAS reconstruídos.
        let s1 = scene_with(vec![
            entity("a", "h_cube", 2.0, 1.0, 0.5),
            entity("b", "h_cube", 5.0, 0.0, 0.0),
            entity("c", "h_other", 10.0, 0.0, 0.0),
        ]);
        let st1 = cache.sync_scene(&s1);
        assert_eq!(st1.blas_rebuilt, 0);
        assert_eq!(st1.blas_reused, 3);
        assert_eq!(st1.moved_or_changed_ids, vec!["a"]);
        assert!(st1.removed_bounds.is_some());
        assert!(st1.added_bounds.is_some());

        // Edita a forma de `c`: apenas 1 BLAS reconstruído.
        let s2 = scene_with(vec![
            entity("a", "h_cube", 2.0, 1.0, 0.5),
            entity("b", "h_cube", 5.0, 0.0, 0.0),
            entity("c", "h_other_v2", 10.0, 0.0, 0.0),
        ]);
        let st2 = cache.sync_scene(&s2);
        assert_eq!(st2.blas_rebuilt, 1);
        assert_eq!(st2.blas_reused, 2);
        assert_eq!(st2.moved_or_changed_ids, vec!["c"]);
    }

    #[test]
    fn paridade_de_intersecao_com_bvh_monolitico_de_mundo() {
        let s = scene_with(vec![
            entity("a", "h_cube", 0.0, 0.0, 0.0),
            entity("b", "h_cube", 4.0, 1.0, 0.4),
            entity("c", "h_cube", -3.0, 2.0, -0.7),
        ]);
        let mut cache = SceneTlasCache::new();
        cache.sync_scene(&s);
        let flat = scene_triangles(s.entities.iter());
        let flat_bvh = Bvh::build(&flat.positions, &flat.indices).expect("bvh plano");

        for i in 0..40 {
            let oy = -2.0 + (i as f32) * 0.15;
            let origin = [-6.0, oy, 0.5];
            let dir: [f32; 3] = [1.0, 0.02, 0.0];
            let len = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]).sqrt();
            let dir = [dir[0] / len, dir[1] / len, dir[2] / len];
            let h_flat = flat_bvh.intersect(&flat.positions, &flat.indices, origin, dir, 50.0);
            let h_tlas = cache.intersect(origin, dir, 50.0);
            match (h_flat, h_tlas) {
                (None, None) => {}
                (Some(a), Some(b)) => {
                    assert!((a.t - b.t).abs() < 1e-4, "ray {i}: flat t={} vs tlas t={}", a.t, b.t);
                }
                (a, b) => panic!("ray {i}: divergência hit/miss flat={a:?} tlas={b:?}"),
            }
        }
    }
}
