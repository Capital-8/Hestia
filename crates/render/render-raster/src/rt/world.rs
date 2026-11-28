//! Triângulos de mundo da cena para o BVH do passe `shadows-rt` (F4.3).
//!
//! A malha de cada entidade visível é assada em mundo pela `transform` (mesma regra do upload da
//! F1). O chão sintético entra pela mesma função, para que a sombra RT veja o que a CSM vê.

use bytemuck::{Pod, Zeroable};
use render_core::math::Vec3;
use render_core::scene::{SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot};

use crate::material::{is_transparent_material, MaterialGpu};
use crate::upload::srgb_hex_to_linear;

/// Propriedades de superfície por triângulo do BVH (`GpuTriSurface`, 48 bytes, `std430`).
///
/// Armazena `albedo.rgb + metalness`, `emissive.rgb + double_sided` e `normal.xyz` no mesmo índice
/// `prim` de [`scene_triangles`], permitindo rebote difuso colorido, teste de frente/verso e
/// emissivos reais sem texturas por hit.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GpuTriSurface {
    /// `rgb` = albedo linear, `a` = metalness em `0..1`.
    pub albedo_metal: [f32; 4],
    /// `rgb` = radiância emissiva linear (`cd/m²`), `a` = `1.0` se `double_sided`.
    pub emissive_flags: [f32; 4],
    /// `xyz` = normal geométrica unitária da face em mundo, `w` = rugosidade perceptual (`0..1`).
    pub normal_pad: [f32; 4],
}

impl GpuTriSurface {
    /// Superfície neutra de fallback (`MaterialGpu::neutral()`).
    #[must_use]
    pub fn neutral() -> Self {
        let m = MaterialGpu::neutral();
        Self {
            albedo_metal: [m.color[0], m.color[1], m.color[2], m.params[1]],
            emissive_flags: [0.0, 0.0, 0.0, 0.0],
            normal_pad: [0.0, 0.0, 1.0, m.params[0]],
        }
    }
}

/// Tabela por triângulo alinhada à ordem de [`scene_triangles`] e sua chave FNV-1a.
#[derive(Debug, Clone, PartialEq)]
pub struct WorldSurfaces {
    pub surfaces: Vec<GpuTriSurface>,
    pub key: u64,
}

/// Triângulos de mundo prontos para `Bvh::build`, mais a chave de mudança da cena.
#[derive(Debug, Clone, PartialEq)]
pub struct WorldTriangles {
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    /// AABB de mundo `(min, max)`; zero se não há triângulos.
    pub bounds: ([f32; 3], [f32; 3]),
    /// FNV-1a sobre as posições e índices de mundo: muda se e só se a geometria muda.
    pub key: u64,
}

/// Monta os triângulos de mundo das entidades visíveis com malha indexada ou sequencial.
#[must_use]
pub fn scene_triangles<'a>(entities: impl Iterator<Item = &'a SceneEntity>) -> WorldTriangles {
    let mut positions: Vec<[f32; 3]> = Vec::new();
    let mut indices: Vec<u32> = Vec::new();
    for entity in entities {
        if !entity.visible {
            continue;
        }
        let Some(mesh) = entity.mesh.as_ref() else {
            continue;
        };
        if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
            continue;
        }
        let vertex_count = mesh.positions.len() / 3;
        let base = positions.len() as u32;
        for v in 0..vertex_count {
            let local = Vec3::new(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
            let world = entity.transform.transform_point(local);
            positions.push([world.x, world.y, world.z]);
        }
        if mesh.indices.is_empty() {
            indices.extend((0..vertex_count as u32 / 3 * 3).map(|i| base + i));
        } else {
            indices.extend(mesh.indices.iter().filter(|&&i| (i as usize) < vertex_count).map(|i| base + i));
        }
    }
    let usable = indices.len() / 3 * 3;
    indices.truncate(usable);
    let bounds = positions.iter().fold(None::<([f32; 3], [f32; 3])>, |acc, p| match acc {
        None => Some((*p, *p)),
        Some((lo, hi)) => Some((
            [lo[0].min(p[0]), lo[1].min(p[1]), lo[2].min(p[2])],
            [hi[0].max(p[0]), hi[1].max(p[1]), hi[2].max(p[2])],
        )),
    });
    let key = fnv_key(&positions, &indices);
    WorldTriangles {
        positions,
        indices,
        bounds: bounds.unwrap_or(([0.0; 3], [0.0; 3])),
        key,
    }
}

fn fnv_key(positions: &[[f32; 3]], indices: &[u32]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |word: u32| {
        for byte in word.to_le_bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    for p in positions {
        mix(p[0].to_bits());
        mix(p[1].to_bits());
        mix(p[2].to_bits());
    }
    for &i in indices {
        mix(i);
    }
    hash
}

fn resolve_tri_surface(scene: &SceneSnapshot, material: Option<&SceneMaterial>) -> GpuTriSurface {
    let Some(mat) = material else {
        return GpuTriSurface::neutral();
    };
    let mut gpu = MaterialGpu::from_material(mat);
    if let Some(ov) = scene.overrides.get(&mat.id) {
        if let Some(hex) = ov.color.as_deref() {
            let linear = srgb_hex_to_linear(hex);
            gpu.color[0] = linear[0];
            gpu.color[1] = linear[1];
            gpu.color[2] = linear[2];
        }
    }
    let e_scale = gpu.emissive[3];
    GpuTriSurface {
        albedo_metal: [gpu.color[0], gpu.color[1], gpu.color[2], gpu.params[1]],
        emissive_flags: [
            gpu.emissive[0] * e_scale,
            gpu.emissive[1] * e_scale,
            gpu.emissive[2] * e_scale,
            f32::from(u8::from(mat.double_sided)),
        ],
        normal_pad: [0.0, 0.0, 1.0, gpu.params[0]],
    }
}

fn tri_face_normal(positions: &[[f32; 3]], indices: &[u32], tri: usize, flip: bool) -> [f32; 4] {
    let base = tri * 3;
    let a = positions[indices[base] as usize];
    let b = positions[indices[base + 1] as usize];
    let c = positions[indices[base + 2] as usize];
    let e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let mut nx = e1[1] * e2[2] - e1[2] * e2[1];
    let mut ny = e1[2] * e2[0] - e1[0] * e2[2];
    let mut nz = e1[0] * e2[1] - e1[1] * e2[0];
    if flip {
        nx = -nx;
        ny = -ny;
        nz = -nz;
    }
    let len = (nx * nx + ny * ny + nz * nz).sqrt();
    if len > 1e-12 {
        [nx / len, ny / len, nz / len, 0.0]
    } else {
        [0.0, 0.0, 1.0, 0.0]
    }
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

fn append_mesh_surfaces(scene: &SceneSnapshot, entity: &SceneEntity, mesh: &SceneMesh, raw_idx_start: usize, out: &mut Vec<GpuTriSurface>) -> usize {
    let vertex_count = mesh.positions.len() / 3;
    let mut world_pos = Vec::with_capacity(vertex_count);
    for v in 0..vertex_count {
        let local = Vec3::new(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
        let world = entity.transform.transform_point(local);
        world_pos.push([world.x, world.y, world.z]);
    }
    let local_indices: Vec<u32> = if mesh.indices.is_empty() {
        (0..vertex_count as u32 / 3 * 3).collect()
    } else {
        mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
    };
    let idx_count = local_indices.len();
    let fallback = resolve_tri_surface(scene, entity_fallback_material(scene, entity));
    let start_tri = raw_idx_start / 3;
    let end_tri = (raw_idx_start + idx_count) / 3;
    let added = end_tri.saturating_sub(start_tri);
    let base_out = out.len();
    let flip = entity.transform.determinant() < 0.0;
    out.resize(base_out + added, fallback);
    if !mesh.groups.is_empty() {
        let index_total = mesh.indices.len() as u32;
        for group in &mesh.groups {
            let start = group.start.min(index_total);
            let count = group.count.min(index_total - start);
            if count == 0 {
                continue;
            }
            let surf = group
                .material_id
                .as_deref()
                .and_then(|id| scene.materials.iter().find(|m| m.id == *id))
                .map_or(fallback, |m| resolve_tri_surface(scene, Some(m)));
            let g_start_tri = (start as usize) / 3;
            let g_end_tri = ((start + count) as usize) / 3;
            for t in g_start_tri..g_end_tri.min(added) {
                out[base_out + t] = surf;
            }
        }
    }
    let carryover = raw_idx_start % 3;
    if carryover == 0 {
        for t in 0..added {
            out[base_out + t].normal_pad = tri_face_normal(&world_pos, &local_indices, t, flip);
        }
    }
    raw_idx_start + idx_count
}

/// Constrói [`GpuTriSurface`] para cada triângulo de [`scene_triangles`] na mesma ordem de `prim`.
#[must_use]
pub fn scene_tri_surfaces(scene: &SceneSnapshot) -> WorldSurfaces {
    let mut surfaces = Vec::new();
    let mut raw_idx = 0_usize;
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
        raw_idx = append_mesh_surfaces(scene, entity, mesh, raw_idx, &mut surfaces);
    }
    let usable_tris = raw_idx / 3;
    surfaces.truncate(usable_tris);
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |word: u32| {
        for byte in word.to_le_bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    for s in &surfaces {
        for v in s.albedo_metal.iter().chain(s.emissive_flags.iter()).chain(s.normal_pad.iter()) {
            mix(v.to_bits());
        }
    }
    WorldSurfaces { surfaces, key: hash }
}

fn is_material_opaque_with_override(scene: &SceneSnapshot, material: Option<&SceneMaterial>) -> bool {
    let Some(mat) = material else {
        return true;
    };
    let opacity = scene.overrides.get(&mat.id).and_then(|ov| ov.opacity).unwrap_or(mat.opacity);
    !is_transparent_material(mat.alpha_mode, opacity)
}

fn resolved_entity_ranges<'a>(
    scene: &'a SceneSnapshot,
    entity: &SceneEntity,
    mesh: &SceneMesh,
    index_total: usize,
) -> Vec<(usize, usize, Option<&'a SceneMaterial>)> {
    let fallback = entity_fallback_material(scene, entity);
    if mesh.groups.is_empty() {
        return vec![(0, index_total, fallback)];
    }
    mesh.groups
        .iter()
        .filter_map(|group| {
            let start = (group.start as usize).min(index_total);
            let count = (group.count as usize).min(index_total - start);
            if count == 0 {
                return None;
            }
            let mat = group
                .material_id
                .as_deref()
                .and_then(|id| scene.materials.iter().find(|m| m.id == id))
                .or(fallback);
            Some((start, start + count, mat))
        })
        .collect()
}

/// Triângulos opacos de mundo para sombras RT (`shadows-rt`, `light-shadow`) e DDGI: grupos de vidro
/// (`is_transparent_material`) ficam de fora para a luz do sol/céu atravessar janelas (W47).
#[must_use]
pub fn scene_opaque_triangles(scene: &SceneSnapshot) -> WorldTriangles {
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
        let vertex_count = mesh.positions.len() / 3;
        let raw_indices: Vec<u32> = if mesh.indices.is_empty() {
            (0..vertex_count as u32 / 3 * 3).collect()
        } else {
            mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
        };
        let ranges = resolved_entity_ranges(scene, entity, mesh, raw_indices.len());
        let mut remap = vec![u32::MAX; vertex_count];
        for (start, end, mat) in ranges {
            if !is_material_opaque_with_override(scene, mat) {
                continue;
            }
            let tri_start = start / 3;
            let tri_end = end / 3;
            for tri in tri_start..tri_end {
                for corner in 0..3 {
                    let local_idx = raw_indices[tri * 3 + corner] as usize;
                    let mapped = if remap[local_idx] == u32::MAX {
                        let local = Vec3::new(
                            mesh.positions[local_idx * 3],
                            mesh.positions[local_idx * 3 + 1],
                            mesh.positions[local_idx * 3 + 2],
                        );
                        let world = entity.transform.transform_point(local);
                        let dst = positions.len() as u32;
                        positions.push([world.x, world.y, world.z]);
                        remap[local_idx] = dst;
                        dst
                    } else {
                        remap[local_idx]
                    };
                    indices.push(mapped);
                }
            }
        }
    }
    let bounds = positions.iter().fold(None::<([f32; 3], [f32; 3])>, |acc, p| match acc {
        None => Some((*p, *p)),
        Some((lo, hi)) => Some((
            [lo[0].min(p[0]), lo[1].min(p[1]), lo[2].min(p[2])],
            [hi[0].max(p[0]), hi[1].max(p[1]), hi[2].max(p[2])],
        )),
    });
    let key = fnv_key(&positions, &indices);
    WorldTriangles {
        positions,
        indices,
        bounds: bounds.unwrap_or(([0.0; 3], [0.0; 3])),
        key,
    }
}

/// Superfícies por triângulo alinhadas 1:1 com [`scene_opaque_triangles`] para o traço do DDGI (W47).
#[must_use]
pub fn scene_opaque_tri_surfaces(scene: &SceneSnapshot) -> WorldSurfaces {
    let mut surfaces = Vec::new();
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
        let vertex_count = mesh.positions.len() / 3;
        let world_pos: Vec<[f32; 3]> = (0..vertex_count)
            .map(|v| {
                let local = Vec3::new(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
                let world = entity.transform.transform_point(local);
                [world.x, world.y, world.z]
            })
            .collect();
        let raw_indices: Vec<u32> = if mesh.indices.is_empty() {
            (0..vertex_count as u32 / 3 * 3).collect()
        } else {
            mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
        };
        let flip = entity.transform.determinant() < 0.0;
        let ranges = resolved_entity_ranges(scene, entity, mesh, raw_indices.len());
        for (start, end, mat) in ranges {
            if !is_material_opaque_with_override(scene, mat) {
                continue;
            }
            let mut surf = resolve_tri_surface(scene, mat);
            let tri_start = start / 3;
            let tri_end = end / 3;
            for tri in tri_start..tri_end {
                surf.normal_pad = tri_face_normal(&world_pos, &raw_indices, tri, flip);
                surfaces.push(surf);
            }
        }
    }
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |word: u32| {
        for byte in word.to_le_bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    for s in &surfaces {
        for v in s.albedo_metal.iter().chain(s.emissive_flags.iter()).chain(s.normal_pad.iter()) {
            mix(v.to_bits());
        }
    }
    WorldSurfaces { surfaces, key: hash }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{MaterialOverride, MeshGroup, SceneAxes, SceneHash, SceneSnapshot, SceneUnits, Terrain, Visibility};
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
    fn superficies_alinham_com_triangulos_e_aplicam_override() {
        let mut scene = empty_scene();
        let mut red = SceneMaterial::renderer_default();
        red.id = "red".into();
        red.color = "#ff0000".into();
        red.double_sided = true;
        scene.materials.push(red);

        let mut e = SceneEntity::new("wall", "wall");
        e.material_ids = vec!["red".into()];
        e.mesh = Some(SceneMesh {
            positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 1.0],
            indices: vec![0, 1, 2, 0, 2, 3],
            groups: vec![MeshGroup {
                start: 0,
                count: 6,
                material_id: Some("red".into()),
            }],
            ..SceneMesh::default()
        });
        scene.entities.push(e);

        let tris = scene_triangles(scene.entities.iter());
        let surfs = scene_tri_surfaces(&scene);
        assert_eq!(surfs.surfaces.len(), tris.indices.len() / 3);
        assert_eq!(surfs.surfaces.len(), 2);
        assert!(surfs.surfaces[0].albedo_metal[0] > 0.9);
        assert!(surfs.surfaces[0].albedo_metal[1] < 1e-4);
        assert_eq!(surfs.surfaces[0].emissive_flags[3], 1.0);

        let old_key = surfs.key;
        scene.overrides.insert(
            "red".into(),
            MaterialOverride {
                color: Some("#00ff00".into()),
                ..MaterialOverride::default()
            },
        );
        let ov_surfs = scene_tri_surfaces(&scene);
        assert_ne!(ov_surfs.key, old_key);
        assert!(ov_surfs.surfaces[0].albedo_metal[1] > 0.9);
        assert!(ov_surfs.surfaces[0].albedo_metal[0] < 1e-4);
    }

    #[test]
    fn bvh_opaco_exclui_grupos_de_vidro_e_preserva_caixilho() {
        let mut scene = empty_scene();
        let mut frame_mat = SceneMaterial::renderer_default();
        frame_mat.id = "aluminio".into();
        frame_mat.color = "#222222".into();
        let mut glass_mat = SceneMaterial::renderer_default();
        glass_mat.id = "vidro".into();
        glass_mat.color = "#a9d6e5".into();
        glass_mat.opacity = 0.35;
        glass_mat.alpha_mode = render_core::scene::AlphaMode::Blend;
        scene.materials.push(frame_mat);
        scene.materials.push(glass_mat);

        let mut win = SceneEntity::new("janela", "window");
        win.mesh = Some(SceneMesh {
            positions: vec![
                0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.1, 0.5, 0.1, 0.9, 0.5, 0.1, 0.9, 0.5, 0.9, 0.1, 0.5, 0.9,
            ],
            indices: vec![0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
            groups: vec![
                MeshGroup {
                    start: 0,
                    count: 6,
                    material_id: Some("aluminio".into()),
                },
                MeshGroup {
                    start: 6,
                    count: 6,
                    material_id: Some("vidro".into()),
                },
            ],
            ..SceneMesh::default()
        });
        scene.entities.push(win);

        let tris = scene_opaque_triangles(&scene);
        let surfs = scene_opaque_tri_surfaces(&scene);
        assert_eq!(tris.indices.len(), 6, "apenas os 2 triângulos do caixilho ficam no BVH");
        assert_eq!(surfs.surfaces.len(), 2);
        assert!(tris.bounds.1[1] < 0.01, "vértices do vidro (y=0.5) não inflam o AABB opaco");

        // Override de opacidade parcial também tira o caixilho quando aplicável.
        scene.overrides.insert(
            "aluminio".into(),
            MaterialOverride {
                opacity: Some(0.4),
                ..MaterialOverride::default()
            },
        );
        let tris_ov = scene_opaque_triangles(&scene);
        assert!(tris_ov.indices.is_empty());
        assert!(scene_opaque_tri_surfaces(&scene).surfaces.is_empty());
    }
}
