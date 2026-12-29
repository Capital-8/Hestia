//! Superfícies que recebem o gramado e obstáculos que o recortam, lidos uma vez por cena.

use std::collections::HashMap;
use std::sync::Arc;

use render_core::scene::{SceneMaterial, SceneSnapshot, TextureSlot, UvSource};
use render_core::{grass_params_from_override, is_vegetation_asset_kind, is_vegetation_entity_kind, GrassParams, Vec3};

use super::math::*;
use super::{GRASS_CHUNK_M, OBSTACLE_CELL_M, OBSTACLE_JITTER_M, OBSTACLE_WALL_MARGIN_M};
use crate::params::ROUGHNESS_FLOOR;
use crate::texture_cpu::CpuImage;

/// Componente vertical mínima da normal para a face receber grama (taludes inclusive; paredes não).
pub(super) const HOST_MIN_NZ: f32 = 0.35;

#[derive(Clone)]
pub(super) struct GrassHostSurface {
    pub(super) p0: [f32; 3],
    pub(super) p1: [f32; 3],
    pub(super) p2: [f32; 3],
    pub(super) uv0: [f32; 2],
    pub(super) uv1: [f32; 2],
    pub(super) uv2: [f32; 2],
    pub(super) uv_scale: [f32; 2],
    pub(super) uv_offset: [f32; 2],
    pub(super) use_mesh_uv: bool,
    pub(super) tex_mean: [f32; 3],
    pub(super) base_color_lin: [f32; 3],
    pub(super) params: GrassParams,
    pub(super) color_tex: Option<Arc<CpuImage>>,
}

#[derive(Clone, Copy)]
struct ObstacleTri {
    p0: [f32; 3],
    p1: [f32; 3],
    p2: [f32; 3],
    min_z: f32,
    max_z: f32,
    is_water: bool,
    is_vertical: bool,
}

/// Cache imutável por cena das superfícies com grama e grade 2D de obstáculos.
pub struct GrassFieldCache {
    pub scene_key: u64,
    pub any_enabled: bool,
    pub(super) surfaces: Vec<GrassHostSurface>,
    /// Superfícies hospedeiras por bloco de `GRASS_CHUNK_M`, para achar o chão de cada tufo.
    pub(super) chunks: HashMap<(i32, i32), Vec<u32>>,
    obstacles: Vec<ObstacleTri>,
    grid: HashMap<(i32, i32), Vec<u32>>,
    pub(super) avg_roughness: f32,
}

/// Material de grama da cena: material, parâmetros, cor linear, rugosidade e textura de cor.
type GrassMaterial<'a> = (&'a SceneMaterial, GrassParams, [f32; 3], f32, Option<Arc<CpuImage>>);

impl GrassFieldCache {
    /// Assinatura de tudo o que [`Self::build`] lê. Plantas ficam de fora (não hospedam nem tapam a
    /// grama) e, sem nenhum material com grama, a geometria também: editar não refaz o campo.
    ///
    /// `image_revision` é o contador de registro da textura no uploader.
    #[must_use]
    pub fn source_key(scene: &SceneSnapshot, image_revision: impl Fn(&str) -> u64) -> u64 {
        let mut key = 0xcbf2_9ce4_8422_2325_u64;
        let mut any = false;
        for mat in &scene.materials {
            let Some(params) = grass_params_from_override(scene.overrides.get(&mat.id)) else {
                continue;
            };
            any = true;
            mix_str(&mut key, &format!("{mat:?}{params:?}"));
            for t in &mat.textures {
                mix_u64(&mut key, image_revision(&t.texture_id));
            }
        }
        if !any {
            return key;
        }
        // Água (`optics`) também recorta a grama.
        for mat in &scene.materials {
            let water = mat.optics.as_ref().is_some_and(|o| o.ripple.is_some() || o.absorption.is_some());
            mix_str(&mut key, &mat.id);
            mix_u64(&mut key, u64::from(water));
        }
        for entity in &scene.entities {
            if !entity.visible || entity.kind == "lamp_diffuser" || is_vegetation_entity_kind(&entity.kind) || is_vegetation_asset_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = &entity.mesh else { continue };
            mix_str(&mut key, &entity.kind);
            mix_str(&mut key, &mesh.hash);
            mix_u64(&mut key, mesh.positions.len() as u64);
            for c in entity.transform.0 {
                mix_u64(&mut key, u64::from(c.to_bits()));
            }
            for id in &entity.material_ids {
                mix_str(&mut key, id);
            }
            for g in &mesh.groups {
                mix_u64(&mut key, u64::from(g.start));
                mix_u64(&mut key, u64::from(g.count));
                mix_str(&mut key, g.material_id.as_deref().unwrap_or(""));
            }
        }
        key
    }

    #[must_use]
    pub fn build(scene: &SceneSnapshot, images: &HashMap<String, Arc<CpuImage>>) -> Self {
        let mut grass_mats: HashMap<&str, GrassMaterial<'_>> = HashMap::new();
        let mut key = 0xcbf2_9ce4_8422_2325_u64;
        mix_u64(&mut key, scene.entities.len() as u64);

        for mat in &scene.materials {
            let Some(params) = grass_params_from_override(scene.overrides.get(&mat.id)) else {
                continue;
            };
            {
                mix_str(&mut key, &mat.id);
                mix_str(&mut key, &mat.color);
                for f in [params.height_m, params.height_variation, params.density, params.curvature, params.dry_ratio] {
                    mix_u64(&mut key, u64::from(f.to_bits()));
                }
                let lin = parse_hex_linear(&mat.color);
                let rough = (1.0 - mat.gloss.clamp(0.0, 1.0)).powi(2).clamp(ROUGHNESS_FLOOR, 1.0);
                let tex = mat
                    .textures
                    .iter()
                    .find(|t| t.slot == TextureSlot::Color)
                    .and_then(|t| images.get(&t.texture_id).cloned());
                grass_mats.insert(mat.id.as_str(), (mat, params, lin, rough, tex));
            }
        }

        if grass_mats.is_empty() {
            return Self {
                scene_key: key,
                any_enabled: false,
                surfaces: Vec::new(),
                chunks: HashMap::new(),
                obstacles: Vec::new(),
                grid: HashMap::new(),
                avg_roughness: 0.65,
            };
        }

        let mut surfaces = Vec::new();
        let mut obstacles = Vec::new();
        let mut rough_sum = 0.0_f32;

        for entity in &scene.entities {
            if !entity.visible || entity.kind == "lamp_diffuser" || is_vegetation_entity_kind(&entity.kind) || is_vegetation_asset_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = &entity.mesh else { continue };
            if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
                continue;
            }
            mix_str(&mut key, &mesh.hash);
            for c in entity.transform.0 {
                mix_u64(&mut key, u64::from(c.to_bits()));
            }
            let v_count = mesh.positions.len() / 3;
            let world_pos: Vec<[f32; 3]> = (0..v_count)
                .map(|i| {
                    let p = entity
                        .transform
                        .transform_point(Vec3::new(mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]));
                    [p.x, p.y, p.z]
                })
                .collect();
            let indices: Vec<u32> = if mesh.indices.is_empty() {
                (0..v_count as u32 / 3 * 3).collect()
            } else {
                mesh.indices.iter().copied().filter(|&i| (i as usize) < v_count).collect()
            };
            let has_uv = mesh.uvs.len() >= v_count * 2;
            let tri_count = indices.len() / 3;
            let fallback_id = entity
                .material_ids
                .first()
                .map(String::as_str)
                .or_else(|| mesh.groups.first().and_then(|g| g.material_id.as_deref()));
            let is_water_kind = matches!(entity.kind.as_str(), "water" | "pool" | "piscina");

            let resolve_group_mat = |t_idx: usize| -> Option<&str> {
                if mesh.groups.is_empty() {
                    return fallback_id;
                }
                let idx_pos = (t_idx * 3) as u32;
                for g in &mesh.groups {
                    if idx_pos >= g.start && idx_pos < g.start + g.count {
                        return g.material_id.as_deref().or(fallback_id);
                    }
                }
                fallback_id
            };

            for t in 0..tri_count {
                let i0 = indices[t * 3] as usize;
                let i1 = indices[t * 3 + 1] as usize;
                let i2 = indices[t * 3 + 2] as usize;
                let p0 = world_pos[i0];
                let p1 = world_pos[i1];
                let p2 = world_pos[i2];
                let mid = resolve_group_mat(t);

                if let Some((mat, gparams, base_col, rough, tex)) = mid.and_then(|id| grass_mats.get(id)) {
                    if let Some((area, nz)) = tri_area_and_nz(p0, p1, p2) {
                        if nz >= HOST_MIN_NZ && area > 1e-4 {
                            let uv0 = if has_uv { [mesh.uvs[i0 * 2], mesh.uvs[i0 * 2 + 1]] } else { [p0[0], p0[1]] };
                            let uv1 = if has_uv { [mesh.uvs[i1 * 2], mesh.uvs[i1 * 2 + 1]] } else { [p1[0], p1[1]] };
                            let uv2 = if has_uv { [mesh.uvs[i2 * 2], mesh.uvs[i2 * 2 + 1]] } else { [p2[0], p2[1]] };
                            let inv_scale = if mat.texture_mapping.scale_meters > 1e-4 {
                                1.0 / mat.texture_mapping.scale_meters
                            } else {
                                1.0
                            };
                            rough_sum += *rough;
                            surfaces.push(GrassHostSurface {
                                p0,
                                p1,
                                p2,
                                uv0,
                                uv1,
                                uv2,
                                uv_scale: [inv_scale, inv_scale],
                                uv_offset: mat.texture_mapping.offset_meters,
                                use_mesh_uv: mat.uv_source == UvSource::Mesh && has_uv,
                                tex_mean: tex.as_deref().map_or([1.0; 3], mean_linear),
                                base_color_lin: *base_col,
                                params: *gparams,
                                color_tex: tex.clone(),
                            });
                            continue;
                        }
                    }
                    // Lateral íngreme do próprio gramado: não hospeda nem recorta.
                    continue;
                }

                // Caso contrário, registra como obstáculo não-grama para recorte exato em pisos/paredes/piscinas/móveis.
                let min_z = p0[2].min(p1[2]).min(p2[2]);
                let max_z = p0[2].max(p1[2]).max(p2[2]);
                let mat_water = mid
                    .and_then(|id| scene.materials.iter().find(|m| m.id == id))
                    .is_some_and(|m| m.optics.as_ref().is_some_and(|o| o.ripple.is_some() || o.absorption.is_some()));
                let area_xy = ((p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1])).abs() * 0.5;
                obstacles.push(ObstacleTri {
                    p0,
                    p1,
                    p2,
                    min_z,
                    max_z,
                    is_water: is_water_kind || mat_water,
                    is_vertical: area_xy < 1e-3,
                });
            }
        }

        let mut grid: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        for (idx, ob) in obstacles.iter().enumerate() {
            let min_x = ob.p0[0].min(ob.p1[0]).min(ob.p2[0]) - OBSTACLE_WALL_MARGIN_M - OBSTACLE_JITTER_M;
            let max_x = ob.p0[0].max(ob.p1[0]).max(ob.p2[0]) + OBSTACLE_WALL_MARGIN_M + OBSTACLE_JITTER_M;
            let min_y = ob.p0[1].min(ob.p1[1]).min(ob.p2[1]) - OBSTACLE_WALL_MARGIN_M - OBSTACLE_JITTER_M;
            let max_y = ob.p0[1].max(ob.p1[1]).max(ob.p2[1]) + OBSTACLE_WALL_MARGIN_M + OBSTACLE_JITTER_M;
            let cx0 = (min_x / OBSTACLE_CELL_M).floor() as i32;
            let cx1 = (max_x / OBSTACLE_CELL_M).floor() as i32;
            let cy0 = (min_y / OBSTACLE_CELL_M).floor() as i32;
            let cy1 = (max_y / OBSTACLE_CELL_M).floor() as i32;
            // Evita explosão caso haja um triângulo gigante de entorno distante; apenas cobertura relevante.
            if (cx1 - cx0).saturating_mul(cy1 - cy0) > 4096 {
                continue;
            }
            for cy in cy0..=cy1 {
                for cx in cx0..=cx1 {
                    grid.entry((cx, cy)).or_default().push(idx as u32);
                }
            }
        }

        let avg_roughness = if surfaces.is_empty() {
            0.65
        } else {
            (rough_sum / surfaces.len() as f32).clamp(ROUGHNESS_FLOOR, 1.0)
        };

        let chunks = index_surfaces(&surfaces);
        Self {
            scene_key: key,
            any_enabled: !surfaces.is_empty(),
            surfaces,
            chunks,
            obstacles,
            grid,
            avg_roughness,
        }
    }

    /// Há algum obstáculo registrado nas células a até `r` metros de `(x, y)`?
    pub(super) fn has_obstacle_near(&self, x: f32, y: f32, r: f32) -> bool {
        let cel = |v: f32| (v / OBSTACLE_CELL_M).floor() as i32;
        (cel(x - r)..=cel(x + r)).any(|cx| (cel(y - r)..=cel(y + r)).any(|cy| self.grid.contains_key(&(cx, cy))))
    }

    #[must_use]
    pub fn is_excluded(&self, x: f32, y: f32, z: f32, seed: u32) -> bool {
        let jx = (hash01(seed ^ 0x1357_2468) * 2.0 - 1.0) * OBSTACLE_JITTER_M;
        let jy = (hash01(seed ^ 0x9abc_def0) * 2.0 - 1.0) * OBSTACLE_JITTER_M;
        let px = x + jx;
        let py = y + jy;
        let cx = (px / OBSTACLE_CELL_M).floor() as i32;
        let cy = (py / OBSTACLE_CELL_M).floor() as i32;
        let Some(cands) = self.grid.get(&(cx, cy)) else {
            return false;
        };
        for &idx in cands {
            let ob = &self.obstacles[idx as usize];
            if ob.is_water {
                if ob.max_z >= z - 1.5 && ob.min_z <= z + 1.5 && point_in_tri_xy(px, py, ob.p0, ob.p1, ob.p2) {
                    return true;
                }
                continue;
            }
            if ob.max_z < z - 0.08 || ob.min_z > z + 0.85 {
                continue;
            }
            if ob.is_vertical {
                let r = OBSTACLE_WALL_MARGIN_M;
                if seg_dist2_xy(px, py, ob.p0, ob.p1) <= r * r || seg_dist2_xy(px, py, ob.p1, ob.p2) <= r * r || seg_dist2_xy(px, py, ob.p2, ob.p0) <= r * r {
                    return true;
                }
            } else if point_in_tri_xy(px, py, ob.p0, ob.p1, ob.p2) {
                let z_obs = bary_z(px, py, ob.p0, ob.p1, ob.p2);
                if z_obs >= z - 0.08 && z_obs <= z + 0.85 {
                    return true;
                }
            }
        }
        false
    }
}

/// Média linear da textura (amostra em grade): a cor do tufo segue a cor média do chão, não o texel.
fn mean_linear(img: &CpuImage) -> [f32; 3] {
    let mut soma = [0.0_f32; 3];
    for j in 0..16 {
        for i in 0..16 {
            let c = sample_rgba_linear(img, (i as f32 + 0.5) / 16.0, (j as f32 + 0.5) / 16.0);
            soma = [soma[0] + c[0], soma[1] + c[1], soma[2] + c[2]];
        }
    }
    [soma[0] / 256.0, soma[1] / 256.0, soma[2] / 256.0]
}

fn index_surfaces(surfaces: &[GrassHostSurface]) -> HashMap<(i32, i32), Vec<u32>> {
    let mut out: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
    let cel = |v: f32| (v / GRASS_CHUNK_M).floor() as i32;
    for (i, s) in surfaces.iter().enumerate() {
        let (x0, x1) = (s.p0[0].min(s.p1[0]).min(s.p2[0]), s.p0[0].max(s.p1[0]).max(s.p2[0]));
        let (y0, y1) = (s.p0[1].min(s.p1[1]).min(s.p2[1]), s.p0[1].max(s.p1[1]).max(s.p2[1]));
        // Triângulo gigante de entorno não explode o índice.
        if (cel(x1) - cel(x0)).saturating_mul(cel(y1) - cel(y0)) > 65_536 {
            continue;
        }
        for cy in cel(y0)..=cel(y1) {
            for cx in cel(x0)..=cel(x1) {
                out.entry((cx, cy)).or_default().push(i as u32);
            }
        }
    }
    out
}

fn mix_u64(acc: &mut u64, v: u64) {
    for b in v.to_le_bytes() {
        *acc = (*acc ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
    }
}

fn mix_str(acc: &mut u64, s: &str) {
    for b in s.as_bytes() {
        *acc = (*acc ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3);
    }
}
