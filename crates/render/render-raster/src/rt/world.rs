//! Triângulos de mundo da cena para o BVH do passe `shadows-rt` (F4.3).
//!
//! A malha de cada entidade visível é assada em mundo pela `transform` (mesma regra do upload da
//! F1). O chão sintético entra pela mesma função, para que a sombra RT veja o que a CSM vê.

use std::collections::{HashMap, HashSet};

use bytemuck::{Pod, Zeroable};
use render_core::math::Vec3;
use render_core::scene::{SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot, TextureSlot};

use crate::material::{is_transparent_material, MaterialGpu};
use crate::texture_cpu::CpuImage;
use crate::upload::{slot_texture_id, srgb_hex_to_linear, srgb_to_linear};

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

/// Médias lineares de uma textura: o que um raio enxerga onde não há amostragem por texel.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MediaTextura {
    /// Média do RGB decodificado de sRGB, ponderada pelo alfa (cor e emissivo).
    pub srgb: [f32; 3],
    /// Média do RGB lido como dado linear (rugosidade em G, metalicidade em B).
    pub linear: [f32; 3],
}

impl MediaTextura {
    /// Amostras por eixo: o erro da média fica abaixo de 1 % mesmo em textura de rejunte fino.
    const LADO_MAX_AMOSTRAS: u32 = 256;

    #[must_use]
    pub fn de_imagem(image: &CpuImage) -> Self {
        let mut tabela = [0.0_f32; 256];
        for (i, v) in tabela.iter_mut().enumerate() {
            *v = srgb_to_linear(i as f32 / 255.0);
        }
        let (mut srgb, mut linear) = ([0.0_f64; 3], [0.0_f64; 3]);
        let (mut peso, mut n) = (0.0_f64, 0.0_f64);
        let passos = |lado: u32| lado.clamp(1, Self::LADO_MAX_AMOSTRAS);
        let (nx, ny) = (passos(image.width), passos(image.height));
        for j in 0..ny {
            let y = (u64::from(2 * j + 1) * u64::from(image.height) / u64::from(2 * ny)) as usize;
            for i in 0..nx {
                let x = (u64::from(2 * i + 1) * u64::from(image.width) / u64::from(2 * nx)) as usize;
                let at = (y * image.width as usize + x) * 4;
                let Some(px) = image.rgba.get(at..at + 4) else { continue };
                let a = f64::from(px[3]) / 255.0;
                for c in 0..3 {
                    srgb[c] += f64::from(tabela[px[c] as usize]) * a;
                    linear[c] += f64::from(px[c]) / 255.0;
                }
                peso += a;
                n += 1.0;
            }
        }
        let (peso, n) = (peso.max(1e-6), n.max(1.0));
        Self {
            srgb: srgb.map(|v| (v / peso) as f32),
            linear: linear.map(|v| (v / n) as f32),
        }
    }
}

/// Médias por id de textura do contrato.
pub type MediasTexturas = HashMap<String, MediaTextura>;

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

fn resolve_tri_surface(scene: &SceneSnapshot, material: Option<&SceneMaterial>, medias: &MediasTexturas) -> GpuTriSurface {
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
    let sombra = crate::grass::grass_ground_shade(scene, &mat.id);
    for (c, f) in gpu.color.iter_mut().zip(sombra) {
        *c *= f;
    }
    let foliage_trans = if !is_transparent_material(mat.alpha_mode, mat.opacity) {
        mat.optics
            .as_ref()
            .map_or(0.0, |o| o.diffuse_transmission.clamp(0.0, 1.0))
            .max(mat.subsurface.clamp(0.0, 1.0))
    } else {
        0.0
    };
    // O raio não amostra texels: leva a média da textura (cor × tinta), como o raster veria de longe.
    let media = |slot| slot_texture_id(mat, slot).map(|id| medias.get(id));
    match media(TextureSlot::Color) {
        Some(Some(m)) => {
            for (c, f) in gpu.color.iter_mut().zip(m.srgb) {
                *c *= f;
            }
        }
        // Textura ainda sem pixels: com tinta branca, o rebote de 100 % clarearia o ambiente até ela chegar.
        Some(None) if gpu.color[0] + gpu.color[1] + gpu.color[2] > 1.5 => {
            for c in &mut gpu.color[..3] {
                *c *= 0.28;
            }
        }
        _ => {}
    }
    if let Some(Some(m)) = media(TextureSlot::Roughness) {
        gpu.params[0] *= m.linear[1];
    }
    if let Some(Some(m)) = media(TextureSlot::Metalness) {
        gpu.params[1] = m.linear[2];
    }
    if let Some(Some(m)) = media(TextureSlot::Emissive) {
        for (c, f) in gpu.emissive.iter_mut().zip(m.srgb) {
            *c *= f;
        }
    }
    let e_scale = gpu.emissive[3];
    let flags_w = if foliage_trans > 0.0 {
        -10.0 - foliage_trans
    } else {
        f32::from(u8::from(mat.double_sided))
    };
    GpuTriSurface {
        albedo_metal: [gpu.color[0], gpu.color[1], gpu.color[2], gpu.params[1]],
        emissive_flags: [gpu.emissive[0] * e_scale, gpu.emissive[1] * e_scale, gpu.emissive[2] * e_scale, flags_w],
        normal_pad: [0.0, 0.0, 1.0, gpu.params[0]],
    }
}

/// Versão pública de [`resolve_tri_surface`] para construção de BLASes de vegetação.
#[must_use]
pub fn resolve_tri_surface_pub(scene: &SceneSnapshot, material: Option<&SceneMaterial>, medias: &MediasTexturas) -> GpuTriSurface {
    resolve_tri_surface(scene, material, medias)
}

/// Normal da face; `roughness` segue em `w` (o campo é partilhado: sem ela tudo o que o raio atinge viraria espelho).
fn tri_face_normal(positions: &[[f32; 3]], indices: &[u32], tri: usize, flip: bool, roughness: f32) -> [f32; 4] {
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
        [nx / len, ny / len, nz / len, roughness]
    } else {
        [0.0, 0.0, 1.0, roughness]
    }
}

/// O chão sob a grama é sombreado como na prévia, sem degrau entre as faces do terreno.
fn shade_grass_ground(scene: &SceneSnapshot, material: Option<&SceneMaterial>, normal: &mut [f32; 4]) {
    let grama = material.is_some_and(|m| render_core::grass_params_from_override(scene.overrides.get(&m.id)).is_some());
    if grama && normal[2] > 0.35 {
        let [x, y, z] = crate::grass::canopy_normal([normal[0], normal[1], normal[2]]);
        *normal = [x, y, z, normal[3]];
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
    let medias = MediasTexturas::new();
    let fallback = resolve_tri_surface(scene, entity_fallback_material(scene, entity), &medias);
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
                .map_or(fallback, |m| resolve_tri_surface(scene, Some(m), &medias));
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
            let roughness = out[base_out + t].normal_pad[3];
            out[base_out + t].normal_pad = tri_face_normal(&world_pos, &local_indices, t, flip, roughness);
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

fn is_lamp_diffuser_entity(entity: &SceneEntity) -> bool {
    entity.kind == "lamp_diffuser"
}

fn is_pool_liner_opaque(entity: &SceneEntity, material: Option<&SceneMaterial>) -> bool {
    entity.kind == "pool" && material.is_none_or(|m| crate::material_optics::water_params(m).is_none())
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
    resolved_entity_ranges_with_extras(scene, &[], entity, mesh, index_total)
}

fn resolved_entity_ranges_with_extras<'a>(
    scene: &'a SceneSnapshot,
    extra_materials: &'a [SceneMaterial],
    entity: &SceneEntity,
    mesh: &SceneMesh,
    index_total: usize,
) -> Vec<(usize, usize, Option<&'a SceneMaterial>)> {
    let find_mat = |id: &str| {
        scene
            .materials
            .iter()
            .find(|m| m.id == id)
            .or_else(|| extra_materials.iter().find(|m| m.id == id))
    };
    let fallback = entity
        .material_ids
        .first()
        .and_then(|id| find_mat(id))
        .or_else(|| {
            entity
                .mesh
                .as_ref()
                .and_then(|m| m.groups.first())
                .and_then(|g| g.material_id.as_deref())
                .and_then(find_mat)
        })
        .or_else(|| entity_fallback_material(scene, entity));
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
            let mat = group.material_id.as_deref().and_then(find_mat).or(fallback);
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
        if !entity.visible
            || is_lamp_diffuser_entity(entity)
            || render_core::is_vegetation_entity_kind(&entity.kind)
            || render_core::is_vegetation_asset_kind(&entity.kind)
        {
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
            if !is_pool_liner_opaque(entity, mat) && !is_material_opaque_with_override(scene, mat) {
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
        if !entity.visible
            || is_lamp_diffuser_entity(entity)
            || render_core::is_vegetation_entity_kind(&entity.kind)
            || render_core::is_vegetation_asset_kind(&entity.kind)
        {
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
            if !is_pool_liner_opaque(entity, mat) && !is_material_opaque_with_override(scene, mat) {
                continue;
            }
            let mut surf = resolve_tri_surface(scene, mat, &MediasTexturas::new());
            let tri_start = start / 3;
            let tri_end = end / 3;
            for tri in tri_start..tri_end {
                surf.normal_pad = tri_face_normal(&world_pos, &raw_indices, tri, flip, surf.normal_pad[3]);
                shade_grass_ground(scene, mat, &mut surf.normal_pad);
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

fn mix_bytes(hash: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *hash = (*hash ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
    }
}

fn mix_mat_state(hash: &mut u64, scene: &SceneSnapshot, mat_id: &str, medias: &MediasTexturas) {
    mix_bytes(hash, mat_id.as_bytes());
    if let Some(m) = scene.materials.iter().find(|m| m.id == mat_id) {
        mix_bytes(hash, m.color.as_bytes());
        mix_bytes(hash, &m.opacity.to_bits().to_le_bytes());
        mix_bytes(hash, &m.gloss.to_bits().to_le_bytes());
        mix_bytes(hash, &m.metalness.to_bits().to_le_bytes());
        mix_bytes(hash, &m.subsurface.to_bits().to_le_bytes());
        mix_bytes(hash, &[u8::from(m.double_sided), m.alpha_mode as u8]);
        if let Some(ior) = m.ior {
            mix_bytes(hash, &ior.to_bits().to_le_bytes());
        }
        for t in &m.textures {
            mix_bytes(hash, t.texture_id.as_bytes());
            mix_bytes(hash, &[t.slot as u8]);
            if let Some(media) = medias.get(&t.texture_id) {
                for v in media.srgb.iter().chain(&media.linear) {
                    mix_bytes(hash, &v.to_bits().to_le_bytes());
                }
            }
        }
        // 0.2.9: a óptica de meio muda a superfície do caminho (tecido translúcido, água); só entra quando presente.
        if let Some(op) = &m.optics {
            mix_bytes(hash, b"optics");
            mix_bytes(hash, &op.diffuse_transmission.to_bits().to_le_bytes());
            if let Some(a) = &op.absorption {
                mix_bytes(hash, a.color.as_bytes());
                mix_bytes(hash, &a.distance.to_bits().to_le_bytes());
            }
            if let Some(r) = &op.ripple {
                mix_bytes(hash, &r.amplitude.to_bits().to_le_bytes());
                mix_bytes(hash, &r.wavelength.to_bits().to_le_bytes());
                mix_bytes(hash, &r.phase.to_bits().to_le_bytes());
            }
        }
        if let Some(em) = &m.emissive {
            mix_bytes(hash, em.color.as_bytes());
            mix_bytes(hash, &em.intensity.to_bits().to_le_bytes());
        }
    }
    mix_bytes(hash, &crate::grass::grass_ground_shade(scene, mat_id)[1].to_bits().to_le_bytes());
    if let Some(ov) = scene.overrides.get(mat_id) {
        if let Some(color) = ov.color.as_deref() {
            mix_bytes(hash, &[1]);
            mix_bytes(hash, color.as_bytes());
        }
        if let Some(opacity) = ov.opacity {
            mix_bytes(hash, &[2]);
            mix_bytes(hash, &opacity.to_bits().to_le_bytes());
        }
    }
}

fn entity_opaque_signature(scene: &SceneSnapshot, entity: &SceneEntity, medias: &MediasTexturas) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    mix_bytes(&mut hash, &[u8::from(entity.visible)]);
    mix_bytes(&mut hash, entity.kind.as_bytes());
    for f in entity.transform.0 {
        mix_bytes(&mut hash, &f.to_bits().to_le_bytes());
    }
    let Some(mesh) = entity.mesh.as_ref() else {
        mix_bytes(&mut hash, b"nomesh");
        return hash;
    };
    if mesh.hash.is_empty() {
        for &p in &mesh.positions {
            mix_bytes(&mut hash, &p.to_bits().to_le_bytes());
        }
        for &i in &mesh.indices {
            mix_bytes(&mut hash, &i.to_le_bytes());
        }
    } else {
        mix_bytes(&mut hash, mesh.hash.as_bytes());
    }
    for id in &entity.material_ids {
        mix_mat_state(&mut hash, scene, id, medias);
    }
    for g in &mesh.groups {
        mix_bytes(&mut hash, &g.start.to_le_bytes());
        mix_bytes(&mut hash, &g.count.to_le_bytes());
        if let Some(id) = g.material_id.as_deref() {
            mix_mat_state(&mut hash, scene, id, medias);
        }
    }
    hash
}

#[derive(Debug, Clone)]
struct CachedEntityOpaque {
    sig: u64,
    positions: Vec<[f32; 3]>,
    local_indices: Vec<u32>,
    surfaces: Vec<GpuTriSurface>,
}

fn resolve_pt_surface(scene: &SceneSnapshot, material: Option<&SceneMaterial>, medias: &MediasTexturas) -> (GpuTriSurface, bool) {
    let mut surf = resolve_tri_surface(scene, material, medias);
    let Some(mat) = material else {
        return (surf, false);
    };
    let opacity = scene.overrides.get(&mat.id).and_then(|ov| ov.opacity).unwrap_or(mat.opacity).clamp(0.0, 1.0);
    if is_transparent_material(mat.alpha_mode, opacity) {
        // 0.2.9: água (absorção por profundidade + ondulação) e tecido translúcido (voil) têm classe própria; os
        // parâmetros viajam nos mesmos 48 bytes (ver `material_optics`). Vidro e película seguem como antes.
        if let Some(w) = crate::material_optics::water_params(mat) {
            surf.albedo_metal = [w.sigma[0], w.sigma[1], w.sigma[2], opacity];
            surf.emissive_flags = [w.amplitude_m, w.wavenumber, w.phase, crate::material_optics::water_class(w.ior)];
            return (surf, true);
        }
        if let Some(t) = crate::material_optics::fabric_transmission(mat.optics.as_ref()) {
            let hex = scene.overrides.get(&mat.id).and_then(|ov| ov.color.as_deref()).unwrap_or(&mat.color);
            let linear = srgb_hex_to_linear(hex);
            surf.albedo_metal = [linear[0], linear[1], linear[2], opacity];
            surf.emissive_flags = [0.0, 0.0, 0.0, crate::material_optics::fabric_class(t)];
            return (surf, true);
        }
        let ior = mat.ior.unwrap_or(1.5).clamp(1.02, 2.5);
        // `emissive_flags.w > 1.5` marca dielétrico/vidro: `[2..5]` = sólido fechando entrada/saída,
        // `>= 6.0` = lâmina fina (`double_sided`) sem refração de saída dupla; `albedo_metal.a` = opacidade.
        surf.emissive_flags[3] = if mat.double_sided { 6.0 + ior } else { 2.0 + ior };
        surf.albedo_metal[3] = opacity;
        return (surf, true);
    }
    (surf, false)
}

fn extract_entity_triangles(
    scene: &SceneSnapshot,
    entity: &SceneEntity,
    include_transparent: bool,
    medias: &MediasTexturas,
) -> Option<(CachedEntityOpaque, bool)> {
    extract_entity_triangles_with_extras(scene, &[], entity, include_transparent, 1.0, medias)
}

fn extract_entity_triangles_with_extras(
    scene: &SceneSnapshot,
    extra_materials: &[SceneMaterial],
    entity: &SceneEntity,
    include_transparent: bool,
    lamp_emissive_scale: f32,
    medias: &MediasTexturas,
) -> Option<(CachedEntityOpaque, bool)> {
    if !entity.visible || render_core::is_vegetation_entity_kind(&entity.kind) || render_core::is_vegetation_asset_kind(&entity.kind) {
        return None;
    }
    let is_lamp_diffuser = is_lamp_diffuser_entity(entity);
    if is_lamp_diffuser && !include_transparent {
        return None;
    }
    let mesh = entity.mesh.as_ref()?;
    if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
        return None;
    }
    let vertex_count = mesh.positions.len() / 3;
    let raw_indices: Vec<u32> = if mesh.indices.is_empty() {
        (0..vertex_count as u32 / 3 * 3).collect()
    } else {
        mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
    };
    let ranges = resolved_entity_ranges_with_extras(scene, extra_materials, entity, mesh, raw_indices.len());
    let mut positions: Vec<[f32; 3]> = Vec::new();
    let mut local_indices: Vec<u32> = Vec::new();
    let mut surfaces: Vec<GpuTriSurface> = Vec::new();
    let mut remap = vec![u32::MAX; vertex_count];
    let flip = entity.transform.determinant() < 0.0;
    let mut has_glass = false;

    for (start, end, mat) in ranges {
        let pool_opaque = is_pool_liner_opaque(entity, mat);
        if !include_transparent && !pool_opaque && !is_material_opaque_with_override(scene, mat) {
            continue;
        }
        let (mut surf, glass) = if include_transparent && !pool_opaque {
            resolve_pt_surface(scene, mat, medias)
        } else {
            (resolve_tri_surface(scene, mat, medias), false)
        };
        if is_lamp_diffuser {
            // Marca difusor sintético com w = -2.0: visível por transmissão em vidro, mas ignorado por raios de sombra e emissivo indireto.
            surf.emissive_flags[0] *= lamp_emissive_scale;
            surf.emissive_flags[1] *= lamp_emissive_scale;
            surf.emissive_flags[2] *= lamp_emissive_scale;
            surf.emissive_flags[3] = -2.0;
        }
        has_glass |= glass;
        let tri_start = start / 3;
        let tri_end = end / 3;
        for tri in tri_start..tri_end {
            let mut tri_local = [0_u32; 3];
            for (c, dst_slot) in tri_local.iter_mut().enumerate() {
                let local_idx = raw_indices[tri * 3 + c] as usize;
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
                *dst_slot = mapped;
                local_indices.push(mapped);
            }
            let base = (local_indices.len() / 3) - 1;
            surf.normal_pad = tri_face_normal(&positions, &local_indices, base, flip, surf.normal_pad[3]);
            shade_grass_ground(scene, mat, &mut surf.normal_pad);
            surfaces.push(surf);
        }
    }
    Some((
        CachedEntityOpaque {
            sig: 0,
            positions,
            local_indices,
            surfaces,
        },
        has_glass,
    ))
}

/// Cache incremental por entidade dos triângulos opacos e superfícies em coordenadas de mundo.
///
/// Mantém a saída bit a bit idêntica a [`scene_opaque_triangles`] e [`scene_opaque_tri_surfaces`],
/// recalculando apenas entidades cuja malha, transformação ou material mudou.
#[derive(Debug, Default)]
pub struct WorldTriCache {
    entries: HashMap<String, CachedEntityOpaque>,
    pt_entries: HashMap<String, (CachedEntityOpaque, bool)>,
    pub cache_hits: usize,
    pub cache_misses: usize,
    /// Médias das texturas da cena (cor, rugosidade…) usadas nas superfícies atingidas por raio.
    medias: MediasTexturas,
    /// Assinatura da última montagem (ordem, ids e assinaturas das entidades; com ou sem superfícies) e a chave
    /// resultante. Permite saber, sem remontar 100 mil+ triângulos, que a geometria de mundo não mudou.
    ultima_montagem: Option<UltimaMontagem>,
}

#[derive(Debug, Clone, Copy)]
struct UltimaMontagem {
    assinatura: u64,
    com_superficies: bool,
    key: u64,
}

impl WorldTriCache {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Atualiza as médias das texturas; a entidade cuja textura mudou é remontada na próxima chamada.
    pub fn definir_medias(&mut self, medias: &MediasTexturas) {
        if self.medias != *medias {
            self.medias.clone_from(medias);
        }
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.pt_entries.clear();
        self.cache_hits = 0;
        self.cache_misses = 0;
        self.ultima_montagem = None;
    }

    /// Assinatura barata (uma passada pelas entidades, sem tocar nos vértices) de tudo que decide a
    /// geometria opaca de mundo: ordem, ids e a assinatura de cada entidade.
    fn assinatura_da_cena(&self, scene: &SceneSnapshot) -> u64 {
        let mut hash = 0xcbf2_9ce4_8422_2325_u64;
        mix_bytes(&mut hash, &(scene.entities.len() as u64).to_le_bytes());
        for entity in &scene.entities {
            mix_bytes(&mut hash, entity.id.as_bytes());
            mix_bytes(&mut hash, &entity_opaque_signature(scene, entity, &self.medias).to_le_bytes());
        }
        hash
    }

    /// Chave de mundo da última montagem de [`Self::opaque_triangles_and_surfaces`] **se a cena não mudou
    /// desde então** (e, com `need_surfaces`, se a montagem já levou superfícies); `None` caso contrário.
    ///
    /// Custa uma passada pelas entidades, em vez de remontar e fazer hash de todos os vértices e índices
    /// a cada quadro da prévia (≈ 120 ms por quadro numa cena de 300 mil triângulos).
    #[must_use]
    pub fn chave_se_inalterada(&self, scene: &SceneSnapshot, need_surfaces: bool) -> Option<u64> {
        let ultima = self.ultima_montagem?;
        if need_surfaces && !ultima.com_superficies {
            return None;
        }
        (ultima.assinatura == self.assinatura_da_cena(scene)).then_some(ultima.key)
    }

    /// Monta os triângulos opacos (e superfícies quando `need_surfaces = true`) reaproveitando
    /// entidades inalteradas e podando ids removidos.
    pub fn opaque_triangles_and_surfaces(&mut self, scene: &SceneSnapshot, need_surfaces: bool) -> (WorldTriangles, Option<WorldSurfaces>) {
        let mut active_ids: HashSet<String> = HashSet::with_capacity(scene.entities.len());
        let mut positions: Vec<[f32; 3]> = Vec::new();
        let mut indices: Vec<u32> = Vec::new();
        let mut surfaces: Vec<GpuTriSurface> = Vec::new();

        for entity in &scene.entities {
            active_ids.insert(entity.id.clone());
            let sig = entity_opaque_signature(scene, entity, &self.medias);
            let cached = if let Some(existing) = self.entries.get(&entity.id).filter(|entry| entry.sig == sig) {
                self.cache_hits += 1;
                existing
            } else {
                self.cache_misses += 1;
                let (mut rebuilt, _) = extract_entity_triangles(scene, entity, false, &self.medias).unwrap_or_else(|| {
                    (
                        CachedEntityOpaque {
                            sig,
                            positions: Vec::new(),
                            local_indices: Vec::new(),
                            surfaces: Vec::new(),
                        },
                        false,
                    )
                });
                rebuilt.sig = sig;
                self.entries.insert(entity.id.clone(), rebuilt);
                self.entries.get(&entity.id).expect("cached entry inserted")
            };
            if cached.positions.is_empty() || cached.local_indices.is_empty() {
                continue;
            }
            let base = positions.len() as u32;
            positions.extend_from_slice(&cached.positions);
            indices.extend(cached.local_indices.iter().map(|&idx| base + idx));
            if need_surfaces {
                surfaces.extend_from_slice(&cached.surfaces);
            }
        }

        if self.entries.len() != active_ids.len() {
            self.entries.retain(|id, _| active_ids.contains(id));
        }

        let bounds = positions.iter().fold(None::<([f32; 3], [f32; 3])>, |acc, p| match acc {
            None => Some((*p, *p)),
            Some((lo, hi)) => Some((
                [lo[0].min(p[0]), lo[1].min(p[1]), lo[2].min(p[2])],
                [hi[0].max(p[0]), hi[1].max(p[1]), hi[2].max(p[2])],
            )),
        });
        let key = fnv_key(&positions, &indices);
        self.ultima_montagem = Some(UltimaMontagem {
            assinatura: self.assinatura_da_cena(scene),
            com_superficies: need_surfaces,
            key,
        });
        let world = WorldTriangles {
            positions,
            indices,
            bounds: bounds.unwrap_or(([0.0; 3], [0.0; 3])),
            key,
        };
        let world_surfaces = need_surfaces.then(|| {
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
        });
        (world, world_surfaces)
    }

    /// Monta triângulos e superfícies para o path tracer (inclui vidro/transparência com IOR e
    /// transmissão codificados em `GpuTriSurface`), retornando também se a cena possui vidro.
    pub fn pathtrace_triangles_and_surfaces(&mut self, scene: &SceneSnapshot) -> (WorldTriangles, WorldSurfaces, bool) {
        let mut active_ids: HashSet<String> = HashSet::with_capacity(scene.entities.len());
        let mut positions: Vec<[f32; 3]> = Vec::new();
        let mut indices: Vec<u32> = Vec::new();
        let mut surfaces: Vec<GpuTriSurface> = Vec::new();
        let mut any_glass = false;

        for entity in &scene.entities {
            active_ids.insert(entity.id.clone());
            let sig = entity_opaque_signature(scene, entity, &self.medias);
            let (cached, entity_glass) = if let Some(existing) = self.pt_entries.get(&entity.id).filter(|entry| entry.0.sig == sig) {
                existing
            } else {
                let (mut rebuilt, glass) = extract_entity_triangles(scene, entity, true, &self.medias).unwrap_or_else(|| {
                    (
                        CachedEntityOpaque {
                            sig,
                            positions: Vec::new(),
                            local_indices: Vec::new(),
                            surfaces: Vec::new(),
                        },
                        false,
                    )
                });
                rebuilt.sig = sig;
                self.pt_entries.insert(entity.id.clone(), (rebuilt, glass));
                self.pt_entries.get(&entity.id).expect("cached pt entry inserted")
            };
            any_glass |= *entity_glass;
            if cached.positions.is_empty() || cached.local_indices.is_empty() {
                continue;
            }
            let base = positions.len() as u32;
            positions.extend_from_slice(&cached.positions);
            indices.extend(cached.local_indices.iter().map(|&idx| base + idx));
            surfaces.extend_from_slice(&cached.surfaces);
        }

        if self.pt_entries.len() != active_ids.len() {
            self.pt_entries.retain(|id, _| active_ids.contains(id));
        }

        let bounds = positions.iter().fold(None::<([f32; 3], [f32; 3])>, |acc, p| match acc {
            None => Some((*p, *p)),
            Some((lo, hi)) => Some((
                [lo[0].min(p[0]), lo[1].min(p[1]), lo[2].min(p[2])],
                [hi[0].max(p[0]), hi[1].max(p[1]), hi[2].max(p[2])],
            )),
        });
        let key = fnv_key(&positions, &indices);
        let world = WorldTriangles {
            positions,
            indices,
            bounds: bounds.unwrap_or(([0.0; 3], [0.0; 3])),
            key,
        };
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
        (world, WorldSurfaces { surfaces, key: hash }, any_glass)
    }

    /// Igual a [`Self::pathtrace_triangles_and_surfaces`], anexando os difusores sintéticos de
    /// luminárias (`lamp_diffuser`) com o mesmo fator de pré-exposição usado no raster.
    pub fn pathtrace_triangles_and_surfaces_with_lamps(
        &mut self,
        scene: &SceneSnapshot,
        lamp_entities: &[SceneEntity],
        lamp_materials: &[SceneMaterial],
        lamp_emissive_scale: f32,
    ) -> (WorldTriangles, WorldSurfaces, bool) {
        let (mut world, mut surfs, any_glass) = self.pathtrace_triangles_and_surfaces(scene);
        if lamp_entities.is_empty() {
            return (world, surfs, any_glass);
        }
        let mut added_any = false;
        let mut bounds_set = !world.positions.is_empty();
        for entity in lamp_entities {
            let Some((cached, _)) = extract_entity_triangles_with_extras(scene, lamp_materials, entity, true, lamp_emissive_scale, &self.medias) else {
                continue;
            };
            if cached.positions.is_empty() || cached.local_indices.is_empty() {
                continue;
            }
            added_any = true;
            let base = world.positions.len() as u32;
            for p in &cached.positions {
                if !bounds_set {
                    world.bounds = (*p, *p);
                    bounds_set = true;
                } else {
                    world.bounds.0 = [world.bounds.0[0].min(p[0]), world.bounds.0[1].min(p[1]), world.bounds.0[2].min(p[2])];
                    world.bounds.1 = [world.bounds.1[0].max(p[0]), world.bounds.1[1].max(p[1]), world.bounds.1[2].max(p[2])];
                }
            }
            world.positions.extend_from_slice(&cached.positions);
            world.indices.extend(cached.local_indices.iter().map(|&idx| base + idx));
            surfs.surfaces.extend_from_slice(&cached.surfaces);
        }
        if added_any {
            let mut wk = fnv_key(&world.positions, &world.indices);
            for b in lamp_emissive_scale.to_bits().to_le_bytes() {
                wk = (wk ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
            }
            world.key = wk;
            let mut sh = 0xcbf2_9ce4_8422_2325_u64;
            for s in &surfs.surfaces {
                for v in s.albedo_metal.iter().chain(s.emissive_flags.iter()).chain(s.normal_pad.iter()) {
                    for byte in v.to_bits().to_le_bytes() {
                        sh = (sh ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3);
                    }
                }
            }
            surfs.key = sh;
        }
        (world, surfs, any_glass)
    }
}

/// Construtor direto (sem cache) de triângulos + superfícies do path tracer (inclui vidro/IOR).
#[must_use]
pub fn scene_pathtrace_triangles_and_surfaces(scene: &SceneSnapshot) -> (WorldTriangles, WorldSurfaces, bool) {
    WorldTriCache::new().pathtrace_triangles_and_surfaces(scene)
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

    fn cena_com_madeira() -> SceneSnapshot {
        let mut scene = empty_scene();
        let mut m = SceneMaterial::renderer_default();
        m.id = "madeira".into();
        m.color = "#ffffff".into();
        m.gloss = 0.0;
        m.textures.push(render_core::scene::MaterialTexture {
            slot: TextureSlot::Color,
            texture_id: "tx".into(),
        });
        scene.materials.push(m);
        let mut e = SceneEntity::new("deck", "slab");
        e.material_ids = vec!["madeira".into()];
        e.mesh = Some(SceneMesh {
            positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0],
            indices: vec![0, 1, 2],
            ..SceneMesh::default()
        });
        scene.entities.push(e);
        scene
    }

    #[test]
    fn superficie_atingida_por_raio_guarda_a_rugosidade_do_material() {
        let scene = cena_com_madeira();
        let esperada = MaterialGpu::from_material(&scene.materials[0]).params[0];
        assert!(esperada > 0.5, "material fosco de teste: {esperada}");
        let (_, opacas) = WorldTriCache::new().opaque_triangles_and_surfaces(&scene, true);
        let (_, tracado, _) = scene_pathtrace_triangles_and_surfaces(&scene);
        for surfs in [scene_tri_surfaces(&scene), scene_opaque_tri_surfaces(&scene), opacas.unwrap(), tracado] {
            assert_eq!(surfs.surfaces[0].normal_pad[3], esperada);
        }
    }

    #[test]
    fn superficie_com_textura_leva_a_cor_media_dela_e_muda_quando_a_textura_chega() {
        let scene = cena_com_madeira();
        let mut cache = WorldTriCache::new();
        let (antes, s_antes, _) = cache.pathtrace_triangles_and_surfaces(&scene);
        // Metade vermelha pura, metade preta: média linear 0,5 só no vermelho.
        let img = CpuImage {
            width: 2,
            height: 1,
            rgba: vec![255, 0, 0, 255, 0, 0, 0, 255],
        };
        cache.definir_medias(&MediasTexturas::from([("tx".to_owned(), MediaTextura::de_imagem(&img))]));
        let (depois, s_depois, _) = cache.pathtrace_triangles_and_surfaces(&scene);
        let c = s_depois.surfaces[0].albedo_metal;
        assert!((c[0] - 0.5).abs() < 1e-5 && c[1] == 0.0 && c[2] == 0.0, "{c:?}");
        assert_eq!(antes.key, depois.key, "a geometria não mudou");
        assert_ne!(s_antes.key, s_depois.key, "a chave das superfícies tem de mudar");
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

    #[test]
    fn world_tri_cache_bate_bit_a_bit_e_reaproveita_entidades_inalteradas() {
        let mut scene = empty_scene();
        let mut wall_mat = SceneMaterial::renderer_default();
        wall_mat.id = "alvenaria".into();
        wall_mat.color = "#cccccc".into();
        scene.materials.push(wall_mat);

        for k in 0..4_u32 {
            let x = k as f32 * 3.0;
            let mut e = SceneEntity::new(format!("e{k}"), "wall");
            e.material_ids = vec!["alvenaria".into()];
            e.mesh = Some(SceneMesh {
                positions: vec![x, 0.0, 0.0, x + 1.0, 0.0, 0.0, x + 1.0, 0.0, 1.0, x, 0.0, 1.0],
                indices: vec![0, 1, 2, 0, 2, 3],
                groups: vec![MeshGroup {
                    start: 0,
                    count: 6,
                    material_id: Some("alvenaria".into()),
                }],
                hash: format!("blake3:{k:064}"),
                ..SceneMesh::default()
            });
            scene.entities.push(e);
        }

        let mut cache = WorldTriCache::new();
        let (w1, s1) = cache.opaque_triangles_and_surfaces(&scene, true);
        let ref_w1 = scene_opaque_triangles(&scene);
        let ref_s1 = scene_opaque_tri_surfaces(&scene);
        assert_eq!(w1, ref_w1);
        assert_eq!(s1.as_ref().unwrap(), &ref_s1);
        assert_eq!(cache.cache_misses, 4);

        // Alterar 1 entidade gera 3 acertos e 1 falta, mantendo equivalência com reconstrução total.
        cache.cache_hits = 0;
        cache.cache_misses = 0;
        scene.entities[1].transform.0[12] = 10.0;
        let (w2, s2) = cache.opaque_triangles_and_surfaces(&scene, true);
        assert_eq!(cache.cache_hits, 3);
        assert_eq!(cache.cache_misses, 1);
        assert_eq!(w2, scene_opaque_triangles(&scene));
        assert_eq!(s2.as_ref().unwrap(), &scene_opaque_tri_surfaces(&scene));

        // Remover uma entidade poda a entrada do cache.
        scene.entities.pop();
        let _ = cache.opaque_triangles_and_surfaces(&scene, false);
        assert_eq!(cache.len(), 3);
    }

    #[test]
    fn chave_se_inalterada_so_responde_com_a_cena_igual_a_ultima_montagem() {
        let mut scene = empty_scene();
        let mut wall_mat = SceneMaterial::renderer_default();
        wall_mat.id = "alvenaria".into();
        scene.materials.push(wall_mat);
        for k in 0..3_u32 {
            let x = k as f32 * 3.0;
            let mut e = SceneEntity::new(format!("e{k}"), "wall");
            e.material_ids = vec!["alvenaria".into()];
            e.mesh = Some(SceneMesh {
                positions: vec![x, 0.0, 0.0, x + 1.0, 0.0, 0.0, x + 1.0, 0.0, 1.0, x, 0.0, 1.0],
                indices: vec![0, 1, 2, 0, 2, 3],
                groups: vec![MeshGroup {
                    start: 0,
                    count: 6,
                    material_id: Some("alvenaria".into()),
                }],
                hash: format!("blake3:{k:064}"),
                ..SceneMesh::default()
            });
            scene.entities.push(e);
        }
        let mut cache = WorldTriCache::new();
        assert_eq!(cache.chave_se_inalterada(&scene, false), None, "sem montagem prévia não há chave");
        let (w, _) = cache.opaque_triangles_and_surfaces(&scene, false);
        assert_eq!(cache.chave_se_inalterada(&scene, false), Some(w.key));
        assert_eq!(cache.chave_se_inalterada(&scene, true), None, "pediu superfícies que a montagem não levou");
        let (w_s, s) = cache.opaque_triangles_and_surfaces(&scene, true);
        assert!(s.is_some());
        assert_eq!(w_s.key, w.key);
        assert_eq!(cache.chave_se_inalterada(&scene, true), Some(w.key));
        assert_eq!(cache.chave_se_inalterada(&scene, false), Some(w.key), "com superfícies também vale sem pedir");

        // Mover uma entidade, esconder, trocar a ordem ou remover: a chave some até remontar.
        let original = scene.clone();
        scene.entities[1].transform.0[12] = 10.0;
        assert_eq!(cache.chave_se_inalterada(&scene, false), None);
        let (w2, _) = cache.opaque_triangles_and_surfaces(&scene, false);
        assert_ne!(w2.key, w.key);
        assert_eq!(cache.chave_se_inalterada(&scene, false), Some(w2.key));
        scene = original;
        assert_eq!(cache.chave_se_inalterada(&scene, false), None, "voltar à cena antiga também exige remontar");
        scene.entities.swap(0, 2);
        let _ = cache.opaque_triangles_and_surfaces(&scene, false);
        scene.entities.swap(0, 2);
        assert_eq!(cache.chave_se_inalterada(&scene, false), None, "a ordem das entidades conta");
        scene.entities.pop();
        assert_eq!(cache.chave_se_inalterada(&scene, false), None);
        cache.clear();
        assert_eq!(cache.chave_se_inalterada(&scene, false), None);
    }

    #[test]
    fn pathtrace_codifica_vidro_solido_e_fino_com_ior_e_opacidade() {
        use render_core::scene::AlphaMode;

        let mut scene = empty_scene();
        let mut solid_glass = SceneMaterial::renderer_default();
        solid_glass.id = "vidro-solido".into();
        solid_glass.color = "#88ddee".into();
        solid_glass.alpha_mode = AlphaMode::Blend;
        solid_glass.opacity = 0.25;
        solid_glass.ior = Some(1.52);
        solid_glass.double_sided = false;
        scene.materials.push(solid_glass);

        let mut thin_glass = SceneMaterial::renderer_default();
        thin_glass.id = "vidro-fino".into();
        thin_glass.color = "#cceeff".into();
        thin_glass.alpha_mode = AlphaMode::Blend;
        thin_glass.opacity = 0.4;
        thin_glass.ior = Some(1.45);
        thin_glass.double_sided = true;
        scene.materials.push(thin_glass);

        let mut emissive = SceneMaterial::renderer_default();
        emissive.id = "led".into();
        emissive.color = "#ffffff".into();
        emissive.emissive = Some(render_core::scene::SceneEmissive {
            color: "#ffaa44".into(),
            intensity: 5.0,
        });
        scene.materials.push(emissive);

        let mut e1 = SceneEntity::new("g1", "glass");
        e1.material_ids = vec!["vidro-solido".into()];
        e1.mesh = Some(SceneMesh {
            positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0],
            indices: vec![0, 1, 2],
            groups: vec![MeshGroup {
                start: 0,
                count: 3,
                material_id: Some("vidro-solido".into()),
            }],
            ..SceneMesh::default()
        });

        let mut e2 = SceneEntity::new("g2", "glass");
        e2.material_ids = vec!["vidro-fino".into()];
        e2.mesh = Some(SceneMesh {
            positions: vec![2.0, 0.0, 0.0, 3.0, 0.0, 0.0, 3.0, 1.0, 0.0],
            indices: vec![0, 1, 2],
            groups: vec![MeshGroup {
                start: 0,
                count: 3,
                material_id: Some("vidro-fino".into()),
            }],
            ..SceneMesh::default()
        });

        let mut e3 = SceneEntity::new("em", "light");
        e3.material_ids = vec!["led".into()];
        e3.mesh = Some(SceneMesh {
            positions: vec![4.0, 0.0, 0.0, 5.0, 0.0, 0.0, 5.0, 1.0, 0.0],
            indices: vec![0, 1, 2],
            groups: vec![MeshGroup {
                start: 0,
                count: 3,
                material_id: Some("led".into()),
            }],
            ..SceneMesh::default()
        });

        scene.entities = vec![e1, e2, e3];
        let mut cache = WorldTriCache::new();
        let (tris, surfs, has_glass) = cache.pathtrace_triangles_and_surfaces(&scene);
        assert!(has_glass);
        assert_eq!(tris.indices.len(), 9);
        assert_eq!(surfs.surfaces.len(), 3);

        // Vidro sólido: emissive_flags[3] = 2.0 + ior, albedo_metal[3] = opacidade.
        assert!((surfs.surfaces[0].emissive_flags[3] - 3.52).abs() < 1e-4);
        assert!((surfs.surfaces[0].albedo_metal[3] - 0.25).abs() < 1e-4);

        // Vidro fino double_sided: emissive_flags[3] = 6.0 + ior.
        assert!((surfs.surfaces[1].emissive_flags[3] - 7.45).abs() < 1e-4);
        assert!((surfs.surfaces[1].albedo_metal[3] - 0.4).abs() < 1e-4);

        // Emissivo preservado e não classificado como vidro.
        assert!(surfs.surfaces[2].emissive_flags[0] > 2.0);
        assert!(surfs.surfaces[2].emissive_flags[3] <= 1.0);
    }

    #[test]
    fn pathtrace_triangles_and_surfaces_with_lamps_anexa_difusores_emissivos() {
        let mut scene = empty_scene();
        let mut wall_mat = SceneMaterial::renderer_default();
        wall_mat.id = "parede".into();
        wall_mat.color = "#cccccc".into();
        scene.materials.push(wall_mat);

        let mut wall = SceneEntity::new("w1", "wall");
        wall.material_ids = vec!["parede".into()];
        wall.mesh = Some(SceneMesh {
            positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0],
            indices: vec![0, 1, 2],
            groups: vec![MeshGroup {
                start: 0,
                count: 3,
                material_id: Some("parede".into()),
            }],
            ..SceneMesh::default()
        });
        scene.entities.push(wall);

        let mut lamp_mat = SceneMaterial::renderer_default();
        lamp_mat.id = "mat_lamp_1".into();
        lamp_mat.emissive = Some(render_core::scene::SceneEmissive {
            color: "#ffffff".into(),
            intensity: 4.0,
        });
        let mut lamp = SceneEntity::new("lamp_1", "lamp_diffuser");
        lamp.material_ids = vec!["mat_lamp_1".into()];
        lamp.mesh = Some(SceneMesh {
            positions: vec![0.2, 0.2, 1.0, 0.4, 0.2, 1.0, 0.3, 0.4, 1.0],
            indices: vec![0, 1, 2],
            groups: vec![MeshGroup {
                start: 0,
                count: 3,
                material_id: Some("mat_lamp_1".into()),
            }],
            ..SceneMesh::default()
        });

        let mut cache = WorldTriCache::new();
        let (w_only, _, _) = cache.pathtrace_triangles_and_surfaces(&scene);
        assert_eq!(w_only.indices.len(), 3);

        let (w_lamps, s_lamps, _) = cache.pathtrace_triangles_and_surfaces_with_lamps(&scene, &[lamp], &[lamp_mat], 10.0);
        assert_eq!(w_lamps.indices.len(), 6);
        assert_eq!(s_lamps.surfaces.len(), 2);
        assert!((s_lamps.surfaces[1].emissive_flags[3] - (-2.0)).abs() < 1e-4);
        assert!(s_lamps.surfaces[1].emissive_flags[0] >= 39.0);
        assert_ne!(w_lamps.key, w_only.key);
    }

    #[test]
    fn juncao_caixa_fechada_sem_frestas_para_raios_em_emendas() {
        let mut scene = empty_scene();
        let mut mat = SceneMaterial::renderer_default();
        mat.id = "concreto".into();
        mat.color = "#cccccc".into();
        scene.materials.push(mat);

        let push_box = |sc: &mut SceneSnapshot, id: &str, x0: f32, x1: f32, y0: f32, y1: f32, z0: f32, z1: f32| {
            let mut e = SceneEntity::new(id, "wall");
            e.material_ids = vec!["concreto".into()];
            e.mesh = Some(SceneMesh {
                positions: vec![x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1],
                indices: vec![
                    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
                ],
                groups: vec![MeshGroup {
                    start: 0,
                    count: 36,
                    material_id: Some("concreto".into()),
                }],
                ..SceneMesh::default()
            });
            sc.entities.push(e);
        };
        push_box(&mut scene, "piso", -1.0, 5.0, -1.0, 5.0, -0.35, 0.0);
        push_box(&mut scene, "laje", -1.0, 5.0, -1.0, 5.0, 6.900, 7.250);
        push_box(&mut scene, "s1", 0.0, 4.0, 0.0, 0.2, 0.0, 6.900);
        push_box(&mut scene, "s2", 0.0, 4.0, 3.8, 4.0, 0.0, 6.900);
        push_box(&mut scene, "w1", 0.0, 0.2, 0.2, 3.8, 0.0, 6.900);
        push_box(&mut scene, "w2", 3.8, 4.0, 0.2, 3.8, 0.0, 6.900);

        let (tris, _, _) = scene_pathtrace_triangles_and_surfaces(&scene);
        // Mesmo predicado `TRI_EDGE_EPS` do núcleo WGSL (`rt_core.wgsl`).
        const TRI_EDGE_EPS: f32 = 1e-5;
        let to_vec = |p: [f32; 3]| Vec3::new(p[0], p[1], p[2]);
        let hits_box = |origin: Vec3, dir: Vec3| -> bool {
            tris.indices.chunks_exact(3).any(|tri| {
                let v0 = to_vec(tris.positions[tri[0] as usize]);
                let v1 = to_vec(tris.positions[tri[1] as usize]);
                let v2 = to_vec(tris.positions[tri[2] as usize]);
                let e1 = v1 - v0;
                let e2 = v2 - v0;
                let pvec = dir.cross(e2);
                let det = e1.dot(pvec);
                if det.abs() <= 1e-9 {
                    return false;
                }
                let inv_det = 1.0 / det;
                let tvec = origin - v0;
                let u = tvec.dot(pvec) * inv_det;
                if !(-TRI_EDGE_EPS..=1.0 + TRI_EDGE_EPS).contains(&u) {
                    return false;
                }
                let qvec = tvec.cross(e1);
                let v = dir.dot(qvec) * inv_det;
                v >= -TRI_EDGE_EPS && (u + v) <= 1.0 + TRI_EDGE_EPS && e2.dot(qvec) * inv_det > 1e-4
            })
        };

        // Raios partindo de fora ou de dentro exatamente na emenda (z=6.900, z=0.000 e quina x=0.2,y=0.2) são interceptados.
        let targets = [
            Vec3::new(1.5, 0.0, 6.900),
            Vec3::new(0.0, 1.5, 6.900),
            Vec3::new(1.5, 0.0, 0.000),
            Vec3::new(0.0, 0.200, 3.450),
            Vec3::new(0.200, 0.0, 3.450),
        ];
        for tgt in targets {
            let outside = Vec3::new(-1.5, -1.5, tgt.z * 0.8 + 0.5);
            let dir = (tgt - outside).try_normalized().unwrap();
            assert!(hits_box(outside, dir), "raio escapou pela junta exata {tgt:?}");
        }
    }
}
