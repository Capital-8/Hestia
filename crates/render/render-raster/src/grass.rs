//! Gramado 3D procedural em GPU aplicado a qualquer material com `grama.habilitada = true`.
//!
//! - Filtra faces voltadas para cima (inclinação ≤ 45°, `normal.z >= √2/2`);
//! - Constroi grade espacial de exclusão a partir dos triângulos dos obstáculos não-grama
//!   (piscinas, pisos, lajes, paredes, mobiliário) para zero invasão com transição orgânica;
//! - Adota cor e textura do próprio material hospedeiro e gera lâminas curvas ao redor da câmera;
//! - Fornece também os triângulos de captura próximos para paridade no traçador de caminhos.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::scene::{SceneMaterial, SceneSnapshot, TextureSlot, UvSource};
use render_core::{
    grass_params_from_override, is_vegetation_asset_kind, is_vegetation_entity_kind, GrassParams, Vec3, GRASS_HEIGHT_MAX_M, GRASS_HEIGHT_MIN_M,
    GRASS_MAX_SLOPE_COS,
};
use wgpu::util::DeviceExt;

use crate::gbuffer::{GBUFFER_COLOR_FORMATS, GBUFFER_DEPTH_FORMAT};
use crate::gpu::GpuContext;
use crate::params::{MATERIAL_FOLIAGE_CLASS_BASE, ROUGHNESS_FLOOR};
use crate::rt::world::GpuTriSurface;
use crate::texture_cpu::CpuImage;
use crate::upload::srgb_to_linear;

// spec: vegetação 0.3.0 §3 — raio máximo de geração do gramado 3D ao redor da câmera (m).
pub const GRASS_MAX_RADIUS_M: f32 = 32.0;
// spec: vegetação 0.3.0 §3 — início do fade suave de altura/cobertura do gramado para a textura do solo (m).
pub const GRASS_FADE_START_M: f32 = 14.0;
// spec: vegetação 0.3.0 §3 — raio de inclusão no BVH de captura (m) para paridade preview × captura.
pub const GRASS_CAPTURE_RADIUS_M: f32 = 24.0;
// spec: vegetação 0.3.0 §3 — teto de lâminas vivas na GPU (preserva orçamento de frame time).
pub const MAX_GRASS_BLADES_GPU: usize = 240_000;
// spec: vegetação 0.3.0 §3 — teto de lâminas adicionadas no BVH de captura (3 triângulos cada).
pub const MAX_GRASS_CAPTURE_BLADES: usize = 45_000;
// spec: vegetação 0.3.0 §3 — densidade nominal base (lâminas/m² quando `density = 1.0`).
const GRASS_BASE_BLADES_PER_M2: f32 = 145.0;
// spec: vegetação 0.3.0 §3 — passo da grade espacial 2D de exclusão (m).
const OBSTACLE_CELL_M: f32 = 0.25;
// spec: vegetação 0.3.0 §3 — folga horizontal de paredes e bordas de obstáculos (m) e jitter orgânico (m).
const OBSTACLE_WALL_MARGIN_M: f32 = 0.045;
// spec: vegetação 0.3.0 §3 — variação orgânica nas bordas de recorte (±2 cm, sem degrau quadrado).
const OBSTACLE_JITTER_M: f32 = 0.022;
// spec: vegetação 0.3.0 §3 — translucidez foliar aplicada às lâminas no GBuffer e BVH.
const GRASS_FOLIAGE_SUBSURFACE: f32 = 0.58;
// spec: vegetação 0.3.0 §3 — distância de deslocamento da câmera antes de regenerar o anel de lâminas (m).
const GRASS_REBUILD_MOVE_M: f32 = 2.0;

pub const GRASS_SHADER: &str = include_str!("shaders/grass.wgsl");

/// Uniforme do passe de gramado (`80` bytes, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GrassUniformGpu {
    pub wind: [f32; 4],
    pub prev_wind: [f32; 4],
    pub fade: [f32; 4],
    pub misc: [f32; 4],
    /// `x` = intensidade de rajada (`0..1`), `y` = período de loop (`s`, `0` = contínuo), `zw` = reservado.
    pub wind_extra: [f32; 4],
}

/// Uma lâmina de grama enviada para a GPU (`48` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GrassBladeGpu {
    pub pos_h: [f32; 4],
    pub geom: [f32; 4],
    pub color_dry: [f32; 4],
}

#[derive(Clone)]
struct GrassHostSurface {
    p0: [f32; 3],
    p1: [f32; 3],
    p2: [f32; 3],
    uv0: [f32; 2],
    uv1: [f32; 2],
    uv2: [f32; 2],
    uv_scale: [f32; 2],
    uv_offset: [f32; 2],
    use_mesh_uv: bool,
    area: f32,
    base_color_lin: [f32; 3],
    params: GrassParams,
    color_tex: Option<Arc<CpuImage>>,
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
    surfaces: Vec<GrassHostSurface>,
    obstacles: Vec<ObstacleTri>,
    grid: HashMap<(i32, i32), Vec<u32>>,
    avg_roughness: f32,
}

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
            if !entity.visible
                || entity.kind == "lamp_diffuser"
                || is_vegetation_entity_kind(&entity.kind)
                || is_vegetation_asset_kind(&entity.kind)
            {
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
        let mut grass_mats: HashMap<&str, (&SceneMaterial, GrassParams, [f32; 3], f32, Option<Arc<CpuImage>>)> = HashMap::new();
        let mut key = 0xcbf2_9ce4_8422_2325_u64;
        mix_u64(&mut key, scene.entities.len() as u64);

        for mat in &scene.materials {
            let Some(params) = grass_params_from_override(scene.overrides.get(&mat.id)) else {
                continue;
            };
            {
                mix_str(&mut key, &mat.id);
                mix_str(&mut key, &mat.color);
                for f in [
                    params.height_m,
                    params.height_variation,
                    params.density,
                    params.curvature,
                    params.dry_ratio,
                ] {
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
                obstacles: Vec::new(),
                grid: HashMap::new(),
                avg_roughness: 0.65,
            };
        }

        let mut surfaces = Vec::new();
        let mut obstacles = Vec::new();
        let mut rough_sum = 0.0_f32;

        for entity in &scene.entities {
            if !entity.visible
                || entity.kind == "lamp_diffuser"
                || is_vegetation_entity_kind(&entity.kind)
                || is_vegetation_asset_kind(&entity.kind)
            {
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
                    let p = entity.transform.transform_point(Vec3::new(
                        mesh.positions[i * 3],
                        mesh.positions[i * 3 + 1],
                        mesh.positions[i * 3 + 2],
                    ));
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
                        if nz >= GRASS_MAX_SLOPE_COS && area > 1e-4 {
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
                                area,
                                base_color_lin: *base_col,
                                params: *gparams,
                                color_tex: tex.clone(),
                            });
                            continue;
                        }
                    }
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

        Self {
            scene_key: key,
            any_enabled: !surfaces.is_empty(),
            surfaces,
            obstacles,
            grid,
            avg_roughness,
        }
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
        let mut seen = HashSet::new();
        for &idx in cands {
            if !seen.insert(idx) {
                continue;
            }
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
                if seg_dist2_xy(px, py, ob.p0, ob.p1) <= r * r
                    || seg_dist2_xy(px, py, ob.p1, ob.p2) <= r * r
                    || seg_dist2_xy(px, py, ob.p2, ob.p0) <= r * r
                {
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

/// Gera lâminas instanciadas ao redor da câmera dentro de `max_radius_m` (com recorte exato e textura hospedeira).
#[must_use]
pub fn generate_grass_blades(cache: &GrassFieldCache, camera_pos: [f32; 3], max_radius_m: f32, max_blades: usize) -> Vec<GrassBladeGpu> {
    if !cache.any_enabled || max_blades == 0 {
        return Vec::new();
    }
    let mut out = Vec::new();
    let r_lim = max_radius_m.max(1.0);
    let r2_lim = r_lim * r_lim;

    // Primeira passagem: estima contagem total dentro do raio para respeitar `max_blades` uniformemente.
    let mut expected_total = 0.0_f32;
    let cam_min_x = camera_pos[0] - r_lim;
    let cam_max_x = camera_pos[0] + r_lim;
    let cam_min_y = camera_pos[1] - r_lim;
    let cam_max_y = camera_pos[1] + r_lim;
    let mut active_surfs: Vec<(usize, f32, f32, f32, f32, f32, bool)> = Vec::new();
    for (i, s) in cache.surfaces.iter().enumerate() {
        let tri_min_x = s.p0[0].min(s.p1[0]).min(s.p2[0]);
        let tri_max_x = s.p0[0].max(s.p1[0]).max(s.p2[0]);
        let tri_min_y = s.p0[1].min(s.p1[1]).min(s.p2[1]);
        let tri_max_y = s.p0[1].max(s.p1[1]).max(s.p2[1]);
        let ov_min_x = tri_min_x.max(cam_min_x);
        let ov_max_x = tri_max_x.min(cam_max_x);
        let ov_min_y = tri_min_y.max(cam_min_y);
        let ov_max_y = tri_max_y.min(cam_max_y);
        if ov_max_x <= ov_min_x || ov_max_y <= ov_min_y {
            continue;
        }
        let tri_box_area = ((tri_max_x - tri_min_x) * (tri_max_y - tri_min_y)).max(1e-4);
        let ov_area = (ov_max_x - ov_min_x) * (ov_max_y - ov_min_y);
        let overlap_frac = (ov_area / tri_box_area).clamp(0.0, 1.0);
        let eff_area = s.area * overlap_frac;
        let target = eff_area * GRASS_BASE_BLADES_PER_M2 * s.params.density.clamp(0.1, 2.0);
        if target >= 0.5 {
            expected_total += target;
            active_surfs.push((i, target, ov_min_x, ov_max_x, ov_min_y, ov_max_y, overlap_frac < 0.75));
        }
    }
    let budget_scale = if expected_total > max_blades as f32 {
        (max_blades as f32 / expected_total).clamp(0.05, 1.0)
    } else {
        1.0
    };

    for (surf_idx, raw_count, ov_min_x, ov_max_x, ov_min_y, ov_max_y, use_clipped_sampling) in active_surfs {
        let s = &cache.surfaces[surf_idx];
        let count = ((raw_count * budget_scale).round() as usize).min(max_blades.saturating_sub(out.len()));
        if count == 0 {
            continue;
        }
        let seed_base = (surf_idx as u32).wrapping_mul(747_796_405).wrapping_add(131_071);
        let h_base = s.params.height_m.clamp(GRASS_HEIGHT_MIN_M, GRASS_HEIGHT_MAX_M);
        let h_var = s.params.height_variation.clamp(0.0, 0.9);
        let bend_base = s.params.curvature.clamp(0.0, 1.0);
        let dry_ratio = s.params.dry_ratio.clamp(0.0, 1.0);

        let e0x = s.p1[0] - s.p0[0];
        let e0y = s.p1[1] - s.p0[1];
        let e1x = s.p2[0] - s.p0[0];
        let e1y = s.p2[1] - s.p0[1];
        let det = e0x * e1y - e1x * e0y;
        let inv_det = if det.abs() > 1e-8 { 1.0 / det } else { 0.0 };
        let attempts_max = if use_clipped_sampling {
            count.saturating_mul(3).max(count)
        } else {
            count
        };
        let mut emitted = 0_usize;

        for k in 0..attempts_max {
            if emitted >= count {
                break;
            }
            let h0 = hash_u32(seed_base ^ (k as u32).wrapping_mul(1_597_334_677));
            let r1 = hash01(h0);
            let r2 = hash01(h0 ^ 0x68e3_1da4);
            let (wx, wy, wz, w, u, v) = if use_clipped_sampling {
                if inv_det == 0.0 {
                    break;
                }
                let wx = ov_min_x + r1 * (ov_max_x - ov_min_x);
                let wy = ov_min_y + r2 * (ov_max_y - ov_min_y);
                let rx = wx - s.p0[0];
                let ry = wy - s.p0[1];
                let u = (rx * e1y - ry * e1x) * inv_det;
                let v = (e0x * ry - e0y * rx) * inv_det;
                let w = 1.0 - u - v;
                if w < 0.0 || u < 0.0 || v < 0.0 {
                    continue;
                }
                let wz = s.p0[2] * w + s.p1[2] * u + s.p2[2] * v;
                (wx, wy, wz, w, u, v)
            } else {
                let sr1 = r1.sqrt();
                let u = 1.0 - sr1;
                let v = r2 * sr1;
                let w = 1.0 - u - v;
                let wx = s.p0[0] * w + s.p1[0] * u + s.p2[0] * v;
                let wy = s.p0[1] * w + s.p1[1] * u + s.p2[1] * v;
                let wz = s.p0[2] * w + s.p1[2] * u + s.p2[2] * v;
                (wx, wy, wz, w, u, v)
            };
            emitted += 1;

            let dx = wx - camera_pos[0];
            let dy = wy - camera_pos[1];
            let dz = wz - camera_pos[2];
            let d2 = dx * dx + dy * dy + dz * dz;
            if d2 > r2_lim {
                continue;
            }
            let dist = d2.sqrt();
            if dist > GRASS_FADE_START_M {
                let keep_prob = 1.0 - ((dist - GRASS_FADE_START_M) / (r_lim - GRASS_FADE_START_M)).clamp(0.0, 1.0);
                if hash01(h0 ^ 0xa5a5_5a5a) > keep_prob * 0.9 + 0.1 {
                    continue;
                }
            }
            if cache.is_excluded(wx, wy, wz, h0) {
                continue;
            }

            let yaw = hash01(h0 ^ 0x243f_6a88) * std::f32::consts::TAU;
            let (sin_y, cos_y) = yaw.sin_cos();
            let h_jitter = 1.0 + (hash01(h0 ^ 0x85a3_08d3) * 2.0 - 1.0) * h_var;
            let h_m = (h_base * h_jitter).clamp(GRASS_HEIGHT_MIN_M, GRASS_HEIGHT_MAX_M * 1.15);
            let bend = (0.18 + 0.72 * bend_base) * (0.7 + 0.6 * hash01(h0 ^ 0x1319_8a2e));
            let half_w = (0.0055 + 0.018 * h_m).clamp(0.0045, 0.013);

            let tex_col = sample_host_color(s, wx, wy, w, u, v);
            let patch = grass_patch_tint(wx, wy, h0);
            let col = [
                tex_col[0] * s.base_color_lin[0] * patch[0],
                tex_col[1] * s.base_color_lin[1] * patch[1],
                tex_col[2] * s.base_color_lin[2] * patch[2],
            ];
            let dry = if hash01(h0 ^ 0x0370_7344) < dry_ratio {
                0.55 + 0.45 * hash01(h0 ^ 0xa409_3822)
            } else {
                0.0
            };

            out.push(GrassBladeGpu {
                pos_h: [wx, wy, wz, h_m],
                geom: [cos_y, sin_y, bend, half_w],
                color_dry: [col[0], col[1], col[2], dry],
            });
            if out.len() >= max_blades {
                return out;
            }
        }
    }
    out
}

/// Anexa triângulos de lâminas próximas (`0..24 m`) para o BVH do traçador de caminhos na captura (pose estática).
pub fn append_grass_capture_geometry(
    cache: &GrassFieldCache,
    camera_pos: [f32; 3],
    positions: &mut Vec<[f32; 3]>,
    indices: &mut Vec<u32>,
    surfaces: &mut Vec<GpuTriSurface>,
) {
    append_grass_capture_geometry_with_wind(cache, camera_pos, None, positions, indices, surfaces);
}

/// Anexa triângulos de lâminas próximas (`0..24 m`) com vento determinístico opcional `(wind_params, time_sec, dir)`.
pub fn append_grass_capture_geometry_with_wind(
    cache: &GrassFieldCache,
    camera_pos: [f32; 3],
    wind_state: Option<(&render_core::WindParams, f32, [f32; 2])>,
    positions: &mut Vec<[f32; 3]>,
    indices: &mut Vec<u32>,
    surfaces: &mut Vec<GpuTriSurface>,
) {
    let blades = generate_grass_blades(cache, camera_pos, GRASS_CAPTURE_RADIUS_M, MAX_GRASS_CAPTURE_BLADES);
    if blades.is_empty() {
        return;
    }
    let mat_flags = -(MATERIAL_FOLIAGE_CLASS_BASE + GRASS_FOLIAGE_SUBSURFACE);
    for b in blades {
        let base_idx = positions.len() as u32;
        let dir = [b.geom[0], b.geom[1]];
        let side = [-b.geom[1], b.geom[0]];
        let h = b.pos_h[3];
        let hw = b.geom[3] * 1.15;
        let bend = b.geom[2] * h;
        let root = [b.pos_h[0], b.pos_h[1], b.pos_h[2]];
        let (w_mid, w_tip) = if let Some((wp, t_sec, w_dir)) = wind_state {
            (
                render_core::wind::eval_grass_blade_wind(root, 0.55, h, wp, t_sec, w_dir),
                render_core::wind::eval_grass_blade_wind(root, 1.0, h, wp, t_sec, w_dir),
            )
        } else {
            ([0.0; 3], [0.0; 3])
        };
        let p0 = [root[0] - side[0] * hw, root[1] - side[1] * hw, root[2]];
        let p1 = [root[0] + side[0] * hw, root[1] + side[1] * hw, root[2]];
        let p2 = [
            root[0] - side[0] * (hw * 0.65) + dir[0] * (bend * 0.35) + w_mid[0],
            root[1] - side[1] * (hw * 0.65) + dir[1] * (bend * 0.35) + w_mid[1],
            root[2] + h * 0.55 + w_mid[2],
        ];
        let p3 = [
            root[0] + side[0] * (hw * 0.65) + dir[0] * (bend * 0.35) + w_mid[0],
            root[1] + side[1] * (hw * 0.65) + dir[1] * (bend * 0.35) + w_mid[1],
            root[2] + h * 0.55 + w_mid[2],
        ];
        let p4 = [
            root[0] + dir[0] * bend + w_tip[0],
            root[1] + dir[1] * bend + w_tip[1],
            root[2] + h + w_tip[2],
        ];
        positions.extend_from_slice(&[p0, p1, p2, p3, p4]);
        indices.extend_from_slice(&[
            base_idx,
            base_idx + 1,
            base_idx + 2,
            base_idx + 1,
            base_idx + 3,
            base_idx + 2,
            base_idx + 2,
            base_idx + 3,
            base_idx + 4,
        ]);
        let col = if b.color_dry[3] > 0.0 {
            let dry = [0.58, 0.44, 0.19];
            let k = b.color_dry[3];
            [
                b.color_dry[0] * (1.0 - 0.65 * k) + dry[0] * 0.65 * k,
                b.color_dry[1] * (1.0 - 0.65 * k) + dry[1] * 0.65 * k,
                b.color_dry[2] * (1.0 - 0.65 * k) + dry[2] * 0.65 * k,
            ]
        } else {
            [b.color_dry[0], b.color_dry[1], b.color_dry[2]]
        };
        let n_up = [-(dir[0] * 0.35), -(dir[1] * 0.35), 0.93];
        let surf = GpuTriSurface {
            albedo_metal: [col[0], col[1], col[2], 0.0],
            emissive_flags: [0.0, 0.0, 0.0, mat_flags],
            normal_pad: [n_up[0], n_up[1], n_up[2], cache.avg_roughness],
        };
        surfaces.extend_from_slice(&[surf, surf, surf]);
    }
}

/// Estado persistente do gramado na GPU (reconstruído sob demanda quando cena ou câmera mudam).
pub struct GrassGpuState {
    pub scene_key: u64,
    pub built_cam: [f32; 3],
    pub blade_count: u32,
    pub blade_buffer: wgpu::Buffer,
    pub bind_group: wgpu::BindGroup,
    pub avg_roughness: f32,
}

/// Passe de renderização GPU para o gramado 3D (`GBuffer`).
pub struct GrassPass {
    pipeline: wgpu::RenderPipeline,
    grass_layout: wgpu::BindGroupLayout,
    uniform_buffer: wgpu::Buffer,
}

impl GrassPass {
    #[must_use]
    pub fn new(gpu: &GpuContext, frame_layout: &wgpu::BindGroupLayout) -> Self {
        let grass_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.grass.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<GrassUniformGpu>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.grass.shader"),
            source: wgpu::ShaderSource::Wgsl(GRASS_SHADER.into()),
        });
        let pipe_layout = gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.grass.pipe_layout"),
            bind_group_layouts: &[Some(frame_layout), Some(&grass_layout)],
            immediate_size: 0,
        });
        let pipeline = gpu.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.grass.pipeline"),
            layout: Some(&pipe_layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_grass"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                strip_index_format: None,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: None,
                unclipped_depth: false,
                polygon_mode: wgpu::PolygonMode::Fill,
                conservative: false,
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: GBUFFER_DEPTH_FORMAT,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Greater),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_grass"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &GBUFFER_COLOR_FORMATS.map(|format| Some(wgpu::ColorTargetState::from(format))),
            }),
            multiview_mask: None,
            cache: gpu.pipeline_cache(),
        });
        let uniform_buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.grass.uniform"),
            size: std::mem::size_of::<GrassUniformGpu>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            pipeline,
            grass_layout,
            uniform_buffer,
        }
    }

    /// Atualiza ou cria o estado GPU das lâminas se cena ou câmera mudaram o suficiente.
    #[must_use]
    pub fn ensure_state(
        &self,
        gpu: &GpuContext,
        cache: &GrassFieldCache,
        camera_pos: [f32; 3],
        prev: Option<GrassGpuState>,
    ) -> Option<GrassGpuState> {
        if !cache.any_enabled {
            return None;
        }
        if let Some(st) = &prev {
            if st.scene_key == cache.scene_key {
                let dx = st.built_cam[0] - camera_pos[0];
                let dy = st.built_cam[1] - camera_pos[1];
                let dz = st.built_cam[2] - camera_pos[2];
                if dx * dx + dy * dy + dz * dz < GRASS_REBUILD_MOVE_M * GRASS_REBUILD_MOVE_M {
                    return prev;
                }
            }
        }
        let blades = generate_grass_blades(cache, camera_pos, GRASS_MAX_RADIUS_M, MAX_GRASS_BLADES_GPU);
        if blades.is_empty() {
            return None;
        }
        let blade_count = blades.len() as u32;
        let blade_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.grass.blades"),
            contents: bytemuck::cast_slice(&blades),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let bind_group = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.grass.bind"),
            layout: &self.grass_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: blade_buffer.as_entire_binding(),
                },
            ],
        });
        Some(GrassGpuState {
            scene_key: cache.scene_key,
            built_cam: camera_pos,
            blade_count,
            blade_buffer,
            bind_group,
            avg_roughness: cache.avg_roughness,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn draw_gbuffer(
        &self,
        queue: &wgpu::Queue,
        pass: &mut wgpu::RenderPass<'_>,
        frame_bind: &wgpu::BindGroup,
        state: &GrassGpuState,
        camera_pos: [f32; 3],
        wind: [f32; 4],
        prev_wind: [f32; 4],
        wind_extra: [f32; 4],
    ) {
        if state.blade_count == 0 {
            return;
        }
        let uni = GrassUniformGpu {
            wind,
            prev_wind,
            fade: [camera_pos[0], camera_pos[1], camera_pos[2], GRASS_FADE_START_M],
            misc: [GRASS_MAX_RADIUS_M, state.avg_roughness, GRASS_FOLIAGE_SUBSURFACE, 0.0],
            wind_extra,
        };
        queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(&uni));
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, frame_bind, &[]);
        pass.set_bind_group(1, &state.bind_group, &[]);
        pass.draw(0..15, 0..state.blade_count);
    }
}

fn sample_host_color(s: &GrassHostSurface, wx: f32, wy: f32, w: f32, u: f32, v: f32) -> [f32; 3] {
    let Some(img) = &s.color_tex else {
        return [1.0, 1.0, 1.0];
    };
    let (su, sv) = if s.use_mesh_uv {
        (
            (s.uv0[0] * w + s.uv1[0] * u + s.uv2[0] * v) * s.uv_scale[0] + s.uv_offset[0],
            (s.uv0[1] * w + s.uv1[1] * u + s.uv2[1] * v) * s.uv_scale[1] + s.uv_offset[1],
        )
    } else {
        (
            wx * s.uv_scale[0] + s.uv_offset[0],
            wy * s.uv_scale[1] + s.uv_offset[1],
        )
    };
    sample_rgba_linear(img, su, sv)
}

fn sample_rgba_linear(img: &CpuImage, u: f32, v: f32) -> [f32; 3] {
    let w = img.width.max(1);
    let h = img.height.max(1);
    let uf = u.rem_euclid(1.0) * (w as f32 - 1.0);
    let vf = v.rem_euclid(1.0) * (h as f32 - 1.0);
    let x = (uf.round() as u32).min(w - 1);
    let y = (vf.round() as u32).min(h - 1);
    let idx = ((y * w + x) * 4) as usize;
    if idx + 2 >= img.rgba.len() {
        return [1.0, 1.0, 1.0];
    }
    [
        srgb_to_linear(f32::from(img.rgba[idx]) / 255.0),
        srgb_to_linear(f32::from(img.rgba[idx + 1]) / 255.0),
        srgb_to_linear(f32::from(img.rgba[idx + 2]) / 255.0),
    ]
}

fn tri_area_and_nz(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> Option<(f32, f32)> {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let len = (cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2]).sqrt();
    if len <= 1e-8 {
        return None;
    }
    Some((len * 0.5, cr[2] / len))
}

fn point_in_tri_xy(px: f32, py: f32, a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> bool {
    let s1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
    let s2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]);
    let s3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
    let has_neg = s1 < -1e-5 || s2 < -1e-5 || s3 < -1e-5;
    let has_pos = s1 > 1e-5 || s2 > 1e-5 || s3 > 1e-5;
    !(has_neg && has_pos)
}

fn bary_z(px: f32, py: f32, a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> f32 {
    let det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if det.abs() < 1e-8 {
        return (a[2] + b[2] + c[2]) / 3.0;
    }
    let w0 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / det;
    let w1 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / det;
    let w2 = 1.0 - w0 - w1;
    a[2] * w0 + b[2] * w1 + c[2] * w2
}

fn seg_dist2_xy(px: f32, py: f32, a: [f32; 3], b: [f32; 3]) -> f32 {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let len2 = dx * dx + dy * dy;
    if len2 <= 1e-9 {
        let ex = px - a[0];
        let ey = py - a[1];
        return ex * ex + ey * ey;
    }
    let t = (((px - a[0]) * dx + (py - a[1]) * dy) / len2).clamp(0.0, 1.0);
    let qx = a[0] + t * dx - px;
    let qy = a[1] + t * dy - py;
    qx * qx + qy * qy
}

fn parse_hex_linear(hex: &str) -> [f32; 3] {
    let s = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    if s.len() >= 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&s[0..2], 16),
            u8::from_str_radix(&s[2..4], 16),
            u8::from_str_radix(&s[4..6], 16),
        ) {
            return [
                srgb_to_linear(f32::from(r) / 255.0),
                srgb_to_linear(f32::from(g) / 255.0),
                srgb_to_linear(f32::from(b) / 255.0),
            ];
        }
    }
    [0.12, 0.28, 0.06]
}

fn hash_u32(x: u32) -> u32 {
    let s = x.wrapping_mul(747_796_405).wrapping_add(2_891_336_453);
    let w = ((s >> ((s >> 28).wrapping_add(4))) ^ s).wrapping_mul(277_803_737);
    (w >> 22) ^ w
}

fn hash01(x: u32) -> f32 {
    f32::from_bits(0x3f80_0000 | (hash_u32(x) >> 9)) - 1.0
}

fn value_noise_2d(x: f32, y: f32, seed: u32) -> f32 {
    let ix = x.floor() as i32;
    let iy = y.floor() as i32;
    let fx = x - x.floor();
    let fy = y - y.floor();
    let ux = fx * fx * (3.0 - 2.0 * fx);
    let uy = fy * fy * (3.0 - 2.0 * fy);
    let h = |gx: i32, gy: i32| -> f32 {
        let k = (gx as u32)
            .wrapping_mul(374_761_393)
            .wrapping_add((gy as u32).wrapping_mul(668_265_263))
            ^ seed;
        hash01(k)
    };
    let a = h(ix, iy);
    let b = h(ix + 1, iy);
    let c = h(ix, iy + 1);
    let d = h(ix + 1, iy + 1);
    (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy
}

fn grass_patch_tint(wx: f32, wy: f32, seed: u32) -> [f32; 3] {
    // Macro manchas orgânicas (~3–7 m) quebrando a uniformidade sem padrão repetitivo.
    let n_broad = value_noise_2d(wx * 0.14, wy * 0.14, 0x51a7_3d21) * 2.0 - 1.0;
    let n_mid = value_noise_2d(wx * 0.31 + 11.7, wy * 0.31 - 5.3, 0x9c4e_21b7) * 2.0 - 1.0;
    let n_hue = value_noise_2d(wx * 0.22 - 3.9, wy * 0.22 + 8.4, 0x2f81_c653) * 2.0 - 1.0;
    let blade_j = (hash01(seed ^ 0x7a3b_19d5) * 2.0 - 1.0) * 0.08;
    let lum = (1.0 + 0.14 * n_broad + 0.08 * n_mid + blade_j).clamp(0.74, 1.28);
    let warm = n_hue * 0.10;
    [
        (lum * (1.0 + warm)).clamp(0.0, 1.5),
        (lum * (1.0 - warm * 0.35 + 0.03 * n_mid)).clamp(0.0, 1.5),
        (lum * (1.0 - warm * 0.85)).clamp(0.0, 1.5),
    ]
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

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{MaterialOverride, SceneEntity, SceneHash, SceneMesh, SceneSnapshot, Topology};
    use serde_json::json;
    use wgpu::naga::front::wgsl;
    use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

    #[test]
    fn grass_e_instanced_wgsl_validam_em_naga() {
        for (name, src) in [
            ("grass.wgsl", GRASS_SHADER),
            ("gbuffer_instanced.wgsl", crate::instanced::GBUFFER_INSTANCED_SHADER),
            ("shadow_instanced.wgsl", crate::instanced::SHADOW_INSTANCED_SHADER),
        ] {
            let module = wgsl::parse_str(src).unwrap_or_else(|e| panic!("{name} falhou no parser:\n{}", e.emit_to_string(src)));
            Validator::new(ValidationFlags::all(), Capabilities::empty())
                .validate(&module)
                .unwrap_or_else(|e| panic!("{name} falhou no Naga:\n{}", e.emit_to_string(src)));
        }
    }

    #[test]
    fn grass_slope_and_exclusion() {
        use std::collections::BTreeMap;
        let mut terreno = SceneEntity::new("terreno", "terrain");
        terreno.material_ids = vec!["grama_m".to_owned()];
        terreno.mesh = Some(SceneMesh {
            hash: "t1".to_owned(),
            vertex_count: 4,
            index_count: 6,
            topology: Topology::Triangles,
            // Quad 10x10 plano em z=0.
            positions: vec![-5.0, -5.0, 0.0, 5.0, -5.0, 0.0, 5.0, 5.0, 0.0, -5.0, 5.0, 0.0],
            indices: vec![0, 1, 2, 0, 2, 3],
            ..SceneMesh::default()
        });

        let mut rampa_ingreme = SceneEntity::new("talude", "terrain");
        rampa_ingreme.material_ids = vec!["grama_m".to_owned()];
        rampa_ingreme.mesh = Some(SceneMesh {
            hash: "t2".to_owned(),
            vertex_count: 4,
            index_count: 6,
            topology: Topology::Triangles,
            // Parede vertical (~90°, >45°): NÃO pode gerar lâminas.
            positions: vec![-5.0, 6.0, 0.0, 5.0, 6.0, 0.0, 5.0, 6.0, 3.0, -5.0, 6.0, 3.0],
            indices: vec![0, 1, 2, 0, 2, 3],
            ..SceneMesh::default()
        });

        let mut piscina = SceneEntity::new("piscina", "water");
        piscina.material_ids = vec!["agua_m".to_owned()];
        piscina.mesh = Some(SceneMesh {
            hash: "p1".to_owned(),
            vertex_count: 4,
            index_count: 6,
            topology: Topology::Triangles,
            // Piscina ocupando [0..3, 0..3].
            positions: vec![0.0, 0.0, 0.02, 3.0, 0.0, 0.02, 3.0, 3.0, 0.02, 0.0, 3.0, 0.02],
            indices: vec![0, 1, 2, 0, 2, 3],
            ..SceneMesh::default()
        });

        let mat_grama = SceneMaterial {
            id: "grama_m".to_owned(),
            name: None,
            color: "#3f7a28".to_owned(),
            gloss: 0.25,
            opacity: 1.0,
            metalness: 0.0,
            alpha_mode: render_core::scene::AlphaMode::Opaque,
            double_sided: false,
            normal_scale: 1.0,
            textures: vec![],
            texture_mapping: Default::default(),
            uv_source: UvSource::World,
            emissive: None,
            alpha_cutoff: None,
            clearcoat: 0.0,
            clearcoat_roughness: 0.005,
            subsurface: 0.0,
            sheen: None,
            anisotropy: None,
            height_scale: None,
            ior: None,
            optics: None,
        };
        let mut params = BTreeMap::new();
        params.insert("grassEnabled".to_owned(), serde_json::Value::Bool(true));
        params.insert("grassHeightM".to_owned(), json!(0.12));
        params.insert("grassDensity".to_owned(), json!(1.0));
        let mut overrides = BTreeMap::new();
        overrides.insert(
            "grama_m".to_owned(),
            MaterialOverride {
                params: Some(params),
                ..Default::default()
            },
        );

        let snap = SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p".to_owned(),
            project_name: "p".to_owned(),
            revision: 1,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities: vec![terreno, rampa_ingreme, piscina],
            materials: vec![mat_grama],
            textures: vec![],
            lights: vec![],
            camera: Default::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides,
        };
        let cache = GrassFieldCache::build(&snap, &HashMap::new());
        assert!(cache.any_enabled);
        // Só o quad plano horizontal entra (rampa de 90° foi descartada).
        assert_eq!(cache.surfaces.len(), 2);

        let blades = generate_grass_blades(&cache, [0.0, 0.0, 1.5], 20.0, 10_000);
        assert!(!blades.is_empty());
        for b in &blades {
            // Nenhuma lâmina nasce dentro do miolo da piscina [0.1..2.9, 0.1..2.9] nem na rampa em y=6.
            let inside_pool = b.pos_h[0] > 0.1 && b.pos_h[0] < 2.9 && b.pos_h[1] > 0.1 && b.pos_h[1] < 2.9;
            assert!(!inside_pool, "lâmina invadiu piscina em {:?}", b.pos_h);
            assert!(b.pos_h[2].abs() < 0.01, "lâmina fora do plano z=0: {:?}", b.pos_h);
        }
    }

    #[test]
    fn assinatura_da_grama_ignora_plantas_e_segue_o_hospedeiro() {
        let mut snap: SceneSnapshot = serde_json::from_value(json!({
            "contract": "render-scene/1.3",
            "projectId": "p", "projectName": "p", "revision": 1,
            "units": { "length": "m", "angle": "rad" },
            "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
            "sceneHash": { "algo": "sha256", "value": "0".repeat(64) },
            "camera": { "projection": "perspective", "position": { "x": 0, "y": -5, "z": 2 }, "target": { "x": 0, "y": 0, "z": 1 },
                        "up": { "x": 0, "y": 0, "z": 1 }, "fovY": 0.8, "near": 0.1, "far": 100 },
            "entities": [], "lights": [],
            "materials": [{ "id": "g", "color": "#3f6528", "gloss": 0.1, "textures": [{ "slot": "color", "textureId": "t" }] }],
            "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } }
        }))
        .expect("cena");
        let mut chao = SceneEntity::new("chao", "floor");
        chao.material_ids = vec!["g".to_owned()];
        chao.mesh = Some(SceneMesh::shared("h_chao"));
        snap.entities = vec![chao];
        let sem_grama = GrassFieldCache::source_key(&snap, |_| 0);
        snap.entities[0].transform.0[12] = 1.0;
        assert_eq!(sem_grama, GrassFieldCache::source_key(&snap, |_| 0), "sem grama, geometria não conta");

        let ov: MaterialOverride = serde_json::from_value(json!({ "params": { "grassEnabled": true } })).expect("override");
        snap.overrides.insert("g".to_owned(), ov);
        let base = GrassFieldCache::source_key(&snap, |_| 0);
        assert_ne!(sem_grama, base);
        let mut planta = SceneEntity::new("v1", "vegetation");
        planta.mesh = Some(SceneMesh::shared("h_planta"));
        snap.entities.push(planta);
        snap.revision += 1;
        assert_eq!(base, GrassFieldCache::source_key(&snap, |_| 0), "planta não conta");
        assert_ne!(base, GrassFieldCache::source_key(&snap, |_| 1), "textura trocada");
        let mut movido = snap.clone();
        movido.entities[0].transform.0[12] = 2.0;
        assert_ne!(base, GrassFieldCache::source_key(&movido, |_| 0), "hospedeiro movido");
        let mut cor = snap.clone();
        cor.materials[0].color = "#ff0000".to_owned();
        assert_ne!(base, GrassFieldCache::source_key(&cor, |_| 0), "material trocado");
    }

    #[test]
    fn geracao_em_terreno_grande_mantem_densidade_perto_da_camera() {
        use std::collections::BTreeMap;
        let mut terreno = SceneEntity::new("ter_grande", "floor");
        terreno.material_ids = vec!["grama_m".to_owned()];
        terreno.mesh = Some(SceneMesh {
            hash: "h_ter_grande".to_owned(),
            vertex_count: 4,
            index_count: 6,
            topology: Topology::Triangles,
            positions: vec![-52.0, -52.0, 0.0, 52.0, -52.0, 0.0, 52.0, 52.0, 0.0, -52.0, 52.0, 0.0],
            normals: vec![0.0, 0.0, 1.0].repeat(4),
            uvs: vec![0.0, 0.0, 20.0, 0.0, 20.0, 20.0, 0.0, 20.0],
            indices: vec![0, 1, 2, 0, 2, 3],
            ..SceneMesh::default()
        });
        let mat_grama = SceneMaterial {
            id: "grama_m".to_owned(),
            name: None,
            color: "#3f6528".to_owned(),
            gloss: 0.16,
            opacity: 1.0,
            metalness: 0.0,
            alpha_mode: render_core::scene::AlphaMode::Opaque,
            double_sided: false,
            normal_scale: 1.0,
            textures: vec![],
            texture_mapping: Default::default(),
            uv_source: UvSource::World,
            emissive: None,
            alpha_cutoff: None,
            clearcoat: 0.0,
            clearcoat_roughness: 0.005,
            subsurface: 0.0,
            sheen: None,
            anisotropy: None,
            height_scale: None,
            ior: None,
            optics: None,
        };
        let mut params = BTreeMap::new();
        params.insert("grassEnabled".to_owned(), serde_json::Value::Bool(true));
        params.insert("grassHeightM".to_owned(), json!(0.16));
        params.insert("grassDensity".to_owned(), json!(1.65));
        let mut overrides = BTreeMap::new();
        overrides.insert(
            "grama_m".to_owned(),
            MaterialOverride {
                params: Some(params),
                ..Default::default()
            },
        );
        let snap = SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p".to_owned(),
            project_name: "p".to_owned(),
            revision: 1,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: SceneHash::sha256("1".repeat(64)),
            entities: vec![terreno],
            materials: vec![mat_grama],
            textures: vec![],
            lights: vec![],
            camera: Default::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides,
        };
        let cache = GrassFieldCache::build(&snap, &HashMap::new());
        let blades = generate_grass_blades(&cache, [0.0, -14.0, 2.0], GRASS_MAX_RADIUS_M, MAX_GRASS_BLADES_GPU);
        let near_count = blades
            .iter()
            .filter(|b| {
                let dx = b.pos_h[0];
                let dy = b.pos_h[1] + 14.0;
                let dz = b.pos_h[2] - 2.0;
                dx * dx + dy * dy + dz * dz <= 14.0 * 14.0
            })
            .count();
        assert!(
            near_count >= 25_000,
            "terreno 104x104 m deve manter >= 25 000 lâminas a até 14 m (obteve {near_count}, total {})",
            blades.len()
        );
    }
}
