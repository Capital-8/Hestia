//! TLAS/BLAS e atlas de recorte alpha para vegetação instanciada no traçador de raios (SWRT).
//!
//! Cada malha única de vegetação sobe uma única vez como BLAS em espaço local (`Bvh::build`),
//! enquanto cada instância visível entra apenas com sua matriz inversa e tint no TLAS.
//! Folhas `AlphaMode::Mask` consultam um `texture_2d_array<f32>` compacto para que sombras RT e
//! o traçador de caminhos respeitem o recorte real da folhagem.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::bvh::{Aabb, Bvh};
use render_core::scene::{AlphaMode, SceneMaterial, SceneMesh, SceneSnapshot, TextureSlot};
use render_core::wind::{eval_instance_sway_matrix, WindSpeciesKind};
use render_core::{collect_lod_map, is_vegetation_asset_kind, is_vegetation_entity_kind, parse_vegetation_instance_meta, Mat4, Vec3, WindParams};
use wgpu::util::DeviceExt;

use crate::params::ALPHA_MASK_CUTOFF_DEFAULT;
use crate::rt::bvh_gpu::{pack_nodes, pack_tris, GpuNode, GpuTri};
use crate::rt::world::{resolve_tri_surface_pub, GpuTriSurface};
use crate::texture_cpu::CpuImage;
use crate::upload::srgb_to_linear;
use crate::GpuContext;

// spec: vegetação 0.3.0 §2 — lado das camadas do atlas de recorte alpha no RT (256 px preserva recortes finos em ~64 KB/camada).
pub const RT_ALPHA_ATLAS_SIDE: u32 = 256;
// spec: vegetação 0.3.0 §2 — máximo de folhas por nó folha do TLAS.
const TLAS_LEAF_MAX: usize = 4;

/// Uniforme do TLAS e atlas alpha (`16` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Pod, Zeroable, Default)]
pub struct TlasParamsGpu {
    pub instance_count: u32,
    pub tlas_node_count: u32,
    pub static_alpha_offset: u32,
    pub static_alpha_count: u32,
}

/// Instância do TLAS na GPU (`160` bytes, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct TlasInstanceGpu {
    pub inv_model: [[f32; 4]; 4],
    pub model: [[f32; 4]; 4],
    /// `rgb` = tint linear da instância, `a` = reservado.
    pub tint_flags: [f32; 4],
    /// `x` = `blas_node_offset`, `y` = `blas_tri_offset`, `z` = `blas_surf_offset`, `w` = `blas_alpha_offset`.
    pub offsets: [u32; 4],
}

/// UV + camada de recorte alpha por triângulo (`32` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable, Default)]
pub struct TriAlphaUv {
    pub uv0: [f32; 2],
    pub uv1: [f32; 2],
    pub uv2: [f32; 2],
    /// `x` = camada no atlas (`< 0` = opaco sem teste alpha), `y` = `alphaCutoff`.
    pub layer_cutoff: [f32; 2],
}

#[derive(Clone)]
struct BuiltBlas {
    node_offset: u32,
    tri_offset: u32,
    surf_offset: u32,
    alpha_offset: u32,
    local_bounds: Aabb,
}

/// Dados CPU prontos para upload do TLAS + BLAS + atlas alpha.
#[derive(Debug, Clone)]
pub struct TlasCpuData {
    pub params: TlasParamsGpu,
    /// Nós compactados: `[0..tlas_node_count]` = TLAS, `[tlas_node_count..]` = BLASes concatenados.
    pub veg_nodes: Vec<GpuNode>,
    pub tlas_instances: Vec<TlasInstanceGpu>,
    pub tlas_order: Vec<u32>,
    pub blas_tris: Vec<GpuTri>,
    pub blas_surfaces: Vec<GpuTriSurface>,
    /// UVs alpha compactadas: BLASes seguidos de `[static_alpha_offset..static_alpha_offset + static_alpha_count]`.
    pub alpha_uvs: Vec<TriAlphaUv>,
    pub atlas_layers: Vec<Vec<u8>>,
    pub key: u64,
}

impl TlasCpuData {
    /// Estrutura vazia determinística (para cenas sem vegetação nem máscaras alpha).
    #[must_use]
    pub fn empty() -> Self {
        Self {
            params: TlasParamsGpu::default(),
            veg_nodes: Vec::new(),
            tlas_instances: Vec::new(),
            tlas_order: Vec::new(),
            blas_tris: Vec::new(),
            blas_surfaces: Vec::new(),
            alpha_uvs: Vec::new(),
            atlas_layers: Vec::new(),
            key: 0,
        }
    }
}

/// Recursos GPU do TLAS + atlas de máscaras alpha.
pub struct TlasGpu {
    pub params_buf: wgpu::Buffer,
    pub veg_nodes_buf: wgpu::Buffer,
    pub tlas_instances_buf: wgpu::Buffer,
    pub blas_tris_buf: wgpu::Buffer,
    pub blas_surfaces_buf: wgpu::Buffer,
    pub alpha_uvs_buf: wgpu::Buffer,
    pub atlas_view: wgpu::TextureView,
    pub atlas_sampler: wgpu::Sampler,
    pub params: TlasParamsGpu,
    pub key: u64,
}

/// Constrói o TLAS + BLASes + atlas alpha em CPU a partir do snapshot e das texturas registradas.
#[must_use]
pub fn build_tlas_cpu(scene: &SceneSnapshot, images: &HashMap<String, Arc<CpuImage>>) -> TlasCpuData {
    build_tlas_cpu_with_wind(scene, images, None)
}

/// Constrói o TLAS + BLASes + atlas alpha em CPU, aplicando opcionalmente a pose de vento
/// determinística (`wind_pose = Some((wind, t_sec, dir))`) nas matrizes das instâncias.
#[must_use]
pub fn build_tlas_cpu_with_wind(
    scene: &SceneSnapshot,
    images: &HashMap<String, Arc<CpuImage>>,
    wind_pose: Option<(&WindParams, f32, [f32; 2])>,
) -> TlasCpuData {
    let mut atlas_layers: Vec<Vec<u8>> = Vec::new();
    let mut tex_to_layer: HashMap<String, u32> = HashMap::new();
    let mut mat_alpha: HashMap<&str, (f32, f32)> = HashMap::new();

    for mat in &scene.materials {
        if mat.alpha_mode == AlphaMode::Mask {
            if let Some(tex_ref) = mat.textures.iter().find(|t| t.slot == TextureSlot::Color) {
                let layer = if let Some(&existing) = tex_to_layer.get(&tex_ref.texture_id) {
                    existing
                } else if let Some(img) = images.get(&tex_ref.texture_id) {
                    let idx = atlas_layers.len() as u32;
                    atlas_layers.push(resample_alpha_mask(img, RT_ALPHA_ATLAS_SIDE));
                    tex_to_layer.insert(tex_ref.texture_id.clone(), idx);
                    idx
                } else {
                    continue;
                };
                let cutoff = mat.alpha_cutoff.unwrap_or(ALPHA_MASK_CUTOFF_DEFAULT).clamp(0.0, 1.0);
                mat_alpha.insert(mat.id.as_str(), (layer as f32, cutoff));
            }
        }
    }

    // Mapeia triângulos estáticos opacos/masked na mesma ordem de `scene_pathtrace_triangles_and_surfaces`.
    let static_alpha_uvs = collect_static_alpha_uvs(scene, &mat_alpha);

    // Coleta malhas únicas de vegetação (preferindo LOD1 para RT/sombras se disponível ou LOD0).
    let lod_map = collect_lod_map(scene);
    let mut mesh_by_hash: BTreeMap<String, &SceneMesh> = BTreeMap::new();
    for entity in &scene.entities {
        if !is_vegetation_entity_kind(&entity.kind) && !is_vegetation_asset_kind(&entity.kind) {
            continue;
        }
        if let Some(mesh) = entity.mesh.as_ref().filter(|m| !m.positions.is_empty() && !m.indices.is_empty()) {
            mesh_by_hash.entry(mesh.hash.clone()).or_insert(mesh);
        }
    }

    let mut blas_map: HashMap<String, BuiltBlas> = HashMap::new();
    let mut blas_nodes: Vec<GpuNode> = Vec::new();
    let mut blas_tris: Vec<GpuTri> = Vec::new();
    let mut blas_surfaces: Vec<GpuTriSurface> = Vec::new();
    let mut alpha_uvs: Vec<TriAlphaUv> = Vec::new();

    for (hash, mesh) in &mesh_by_hash {
        let vertex_count = mesh.positions.len() / 3;
        let positions: Vec<[f32; 3]> = (0..vertex_count)
            .map(|i| [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]])
            .collect();
        let indices: Vec<u32> = if mesh.indices.is_empty() {
            (0..vertex_count as u32 / 3 * 3).collect()
        } else {
            mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
        };
        let tri_count = indices.len() / 3;
        if tri_count == 0 {
            continue;
        }
        let Ok(bvh) = Bvh::build(&positions, &indices) else {
            continue;
        };

        let node_offset = blas_nodes.len() as u32;
        let tri_offset = blas_tris.len() as u32;
        let surf_offset = blas_surfaces.len() as u32;
        let alpha_offset = alpha_uvs.len() as u32;

        blas_nodes.extend(pack_nodes(&bvh));
        blas_tris.extend(pack_tris(&bvh, &positions, &indices));

        let mut local_surfs = vec![GpuTriSurface::neutral(); tri_count];
        let mut local_uvs = vec![TriAlphaUv::default(); tri_count];
        for uv in &mut local_uvs {
            uv.layer_cutoff = [-1.0, 0.5];
        }
        let has_uvs = mesh.uvs.len() >= vertex_count * 2;
        for tri in 0..tri_count {
            let i0 = indices[tri * 3] as usize;
            let i1 = indices[tri * 3 + 1] as usize;
            let i2 = indices[tri * 3 + 2] as usize;
            if has_uvs {
                local_uvs[tri].uv0 = [mesh.uvs[i0 * 2], mesh.uvs[i0 * 2 + 1]];
                local_uvs[tri].uv1 = [mesh.uvs[i1 * 2], mesh.uvs[i1 * 2 + 1]];
                local_uvs[tri].uv2 = [mesh.uvs[i2 * 2], mesh.uvs[i2 * 2 + 1]];
            }
            let a = positions[i0];
            let b = positions[i1];
            let c = positions[i2];
            local_surfs[tri].normal_pad = face_normal(a, b, c);
        }

        let fallback_mat = mesh.groups.first().and_then(|g| g.material_id.as_deref());
        if mesh.groups.is_empty() {
            let mat = fallback_mat.and_then(|id| scene.materials.iter().find(|m| m.id == id));
            let base_surf = resolve_tri_surface_pub(scene, mat);
            let lc = mat.and_then(|m| mat_alpha.get(m.id.as_str()).copied()).unwrap_or((-1.0, 0.5));
            for tri in 0..tri_count {
                let n = local_surfs[tri].normal_pad;
                local_surfs[tri] = base_surf;
                local_surfs[tri].normal_pad = n;
                local_uvs[tri].layer_cutoff = [lc.0, lc.1];
            }
        } else {
            for g in &mesh.groups {
                let mat_id = g.material_id.as_deref().or(fallback_mat);
                let mat = mat_id.and_then(|id| scene.materials.iter().find(|m| m.id == id));
                let base_surf = resolve_tri_surface_pub(scene, mat);
                let lc = mat.and_then(|m| mat_alpha.get(m.id.as_str()).copied()).unwrap_or((-1.0, 0.5));
                let ts = (g.start as usize / 3).min(tri_count);
                let te = ((g.start + g.count) as usize / 3).min(tri_count);
                for tri in ts..te {
                    let n = local_surfs[tri].normal_pad;
                    local_surfs[tri] = base_surf;
                    local_surfs[tri].normal_pad = n;
                    local_uvs[tri].layer_cutoff = [lc.0, lc.1];
                }
            }
        }

        blas_surfaces.extend(local_surfs);
        alpha_uvs.extend(local_uvs);

        let local_bounds = positions.iter().fold(None::<Aabb>, |acc, &p| match acc {
            None => Some(Aabb { min: p, max: p }),
            Some(a) => Some(Aabb {
                min: [a.min[0].min(p[0]), a.min[1].min(p[1]), a.min[2].min(p[2])],
                max: [a.max[0].max(p[0]), a.max[1].max(p[1]), a.max[2].max(p[2])],
            }),
        }).unwrap_or(Aabb {
            min: [0.0; 3],
            max: [0.0; 3],
        });
        blas_map.insert(
            hash.clone(),
            BuiltBlas {
                node_offset,
                tri_offset,
                surf_offset,
                alpha_offset,
                local_bounds,
            },
        );
    }

    let mut raw_instances: Vec<(Aabb, TlasInstanceGpu)> = Vec::new();
    for entity in &scene.entities {
        if !entity.visible || !is_vegetation_entity_kind(&entity.kind) {
            continue;
        }
        let Some(mesh) = &entity.mesh else { continue };
        // Para RT/sombras, usa LOD1 se disponível (mantém silhueta e economiza raios) ou LOD0.
        let chosen_hash = lod_map
            .get(&mesh.hash)
            .and_then(|r| r.lod1_hash.as_deref())
            .filter(|h| blas_map.contains_key(*h))
            .unwrap_or(&mesh.hash);
        let Some(blas) = blas_map.get(chosen_hash) else {
            continue;
        };
        let meta = parse_vegetation_instance_meta(entity.name.as_deref());
        let world_model = if let Some((wind, t_sec, dir)) = wind_pose {
            let local_h = (blas.local_bounds.max[2] - blas.local_bounds.min[2]).max(0.15) * entity.transform.0[10].abs().max(0.1);
            let species = meta
                .species_kind
                .and_then(WindSpeciesKind::from_code)
                .unwrap_or_else(|| WindSpeciesKind::infer(meta.is_palm, meta.wind_amp, local_h, None));
            let origin_xy = [entity.transform.0[12], entity.transform.0[13]];
            eval_instance_sway_matrix(&entity.transform, origin_xy, meta.wind_amp, meta.wind_phase, species, wind, t_sec, dir, 1.0)
        } else {
            entity.transform
        };
        let Some(inv_m) = world_model.inverse() else {
            continue;
        };
        let tint_lin = [
            srgb_to_linear(meta.tint_srgb[0]),
            srgb_to_linear(meta.tint_srgb[1]),
            srgb_to_linear(meta.tint_srgb[2]),
        ];
        let world_box = transform_aabb(blas.local_bounds, &world_model);
        raw_instances.push((
            world_box,
            TlasInstanceGpu {
                inv_model: cols(&inv_m),
                model: cols(&world_model),
                tint_flags: [tint_lin[0], tint_lin[1], tint_lin[2], meta.wind_amp],
                offsets: [blas.node_offset, blas.tri_offset, blas.surf_offset, blas.alpha_offset],
            },
        ));
    }

    let (tlas_nodes, mut ordered_instances, tlas_order) = build_tlas_bvh(&raw_instances);
    let tlas_node_count = tlas_nodes.len() as u32;
    for inst in &mut ordered_instances {
        inst.offsets[0] = inst.offsets[0].saturating_add(tlas_node_count);
    }
    let mut veg_nodes = Vec::with_capacity(tlas_nodes.len() + blas_nodes.len());
    veg_nodes.extend(tlas_nodes);
    veg_nodes.extend(blas_nodes);

    let static_alpha_offset = alpha_uvs.len() as u32;
    let static_alpha_count = static_alpha_uvs.len() as u32;
    let mut all_alpha_uvs = alpha_uvs;
    all_alpha_uvs.extend(static_alpha_uvs.iter().copied());

    let params = TlasParamsGpu {
        instance_count: ordered_instances.len() as u32,
        tlas_node_count,
        static_alpha_offset,
        static_alpha_count,
    };

    let key = compute_tlas_key(&params, &ordered_instances, &static_alpha_uvs);
    TlasCpuData {
        params,
        veg_nodes,
        tlas_instances: ordered_instances,
        tlas_order,
        blas_tris,
        blas_surfaces,
        alpha_uvs: all_alpha_uvs,
        atlas_layers,
        key,
    }
}

impl TlasGpu {
    /// Envia o TLAS + BLAS + atlas alpha para a GPU (com buffers mínimos de 1 elemento quando vazio).
    #[must_use]
    pub fn upload(gpu: &GpuContext, data: &TlasCpuData) -> Self {
        let params_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.tlas.params"),
            contents: bytemuck::bytes_of(&data.params),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let dummy_node = [GpuNode {
            left_min: [0.0; 3],
            left_child: 0,
            left_max: [0.0; 3],
            left_count: 0,
            right_min: [0.0; 3],
            right_child: 0,
            right_max: [0.0; 3],
            right_count: 0,
        }];
        let veg_nodes_slice = if data.veg_nodes.is_empty() { &dummy_node[..] } else { &data.veg_nodes };
        let veg_nodes_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.veg.nodes"),
            contents: bytemuck::cast_slice(veg_nodes_slice),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let dummy_inst = [TlasInstanceGpu {
            inv_model: cols(&Mat4::IDENTITY),
            model: cols(&Mat4::IDENTITY),
            tint_flags: [1.0; 4],
            offsets: [0; 4],
        }];
        let inst_slice = if data.tlas_instances.is_empty() {
            &dummy_inst[..]
        } else {
            &data.tlas_instances
        };
        let tlas_instances_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.tlas.instances"),
            contents: bytemuck::cast_slice(inst_slice),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let dummy_tri = [GpuTri {
            v0: [0.0; 3],
            prim: 0,
            e1: [0.0; 3],
            pad1: 0,
            e2: [0.0; 3],
            pad2: 0,
        }];
        let blas_tris_slice = if data.blas_tris.is_empty() { &dummy_tri[..] } else { &data.blas_tris };
        let blas_tris_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.blas.tris"),
            contents: bytemuck::cast_slice(blas_tris_slice),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let dummy_surf = [GpuTriSurface::neutral()];
        let blas_surf_slice = if data.blas_surfaces.is_empty() {
            &dummy_surf[..]
        } else {
            &data.blas_surfaces
        };
        let blas_surfaces_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.blas.surfaces"),
            contents: bytemuck::cast_slice(blas_surf_slice),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let dummy_uv = [TriAlphaUv {
            uv0: [0.0; 2],
            uv1: [0.0; 2],
            uv2: [0.0; 2],
            layer_cutoff: [-1.0, 0.5],
        }];
        let uv_slice = if data.alpha_uvs.is_empty() { &dummy_uv[..] } else { &data.alpha_uvs };
        let alpha_uvs_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.alpha_uvs"),
            contents: bytemuck::cast_slice(uv_slice),
            usage: wgpu::BufferUsages::STORAGE,
        });

        let (side, layers): (u32, Vec<&[u8]>) = if data.atlas_layers.is_empty() {
            (1, vec![&[255, 255, 255, 255]])
        } else {
            (RT_ALPHA_ATLAS_SIDE, data.atlas_layers.iter().map(Vec::as_slice).collect())
        };
        let atlas_tex = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.rt.alpha_atlas"),
            size: wgpu::Extent3d {
                width: side,
                height: side,
                depth_or_array_layers: layers.len() as u32,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        for (layer_idx, bytes) in layers.iter().enumerate() {
            gpu.queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &atlas_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d {
                        x: 0,
                        y: 0,
                        z: layer_idx as u32,
                    },
                    aspect: wgpu::TextureAspect::All,
                },
                bytes,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(4 * side),
                    rows_per_image: Some(side),
                },
                wgpu::Extent3d {
                    width: side,
                    height: side,
                    depth_or_array_layers: 1,
                },
            );
        }
        let atlas_view = atlas_tex.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        let atlas_sampler = gpu.device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.rt.alpha_atlas.sampler"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        Self {
            params_buf,
            veg_nodes_buf,
            tlas_instances_buf,
            blas_tris_buf,
            blas_surfaces_buf,
            alpha_uvs_buf,
            atlas_view,
            atlas_sampler,
            params: data.params,
            key: data.key,
        }
    }

    /// Cria um recurso TLAS mínimo e vazio (quando não há vegetação nem máscaras alpha).
    #[must_use]
    pub fn empty(gpu: &GpuContext) -> Self {
        Self::upload(gpu, &TlasCpuData::empty())
    }
}

fn collect_static_alpha_uvs(scene: &SceneSnapshot, mat_alpha: &HashMap<&str, (f32, f32)>) -> Vec<TriAlphaUv> {
    if mat_alpha.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut any_masked = false;
    for entity in &scene.entities {
        if !entity.visible || entity.kind == "lamp_diffuser" || is_vegetation_entity_kind(&entity.kind) || is_vegetation_asset_kind(&entity.kind) {
            continue;
        }
        let Some(mesh) = &entity.mesh else { continue };
        if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
            continue;
        }
        let vertex_count = mesh.positions.len() / 3;
        let raw_indices: Vec<u32> = if mesh.indices.is_empty() {
            (0..vertex_count as u32 / 3 * 3).collect()
        } else {
            mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
        };
        let has_uvs = mesh.uvs.len() >= vertex_count * 2;
        let fallback_mat = entity
            .material_ids
            .first()
            .map(String::as_str)
            .or_else(|| mesh.groups.first().and_then(|g| g.material_id.as_deref()));
        let ranges: Vec<(usize, usize, Option<&SceneMaterial>)> = if mesh.groups.is_empty() {
            vec![(0, raw_indices.len(), fallback_mat.and_then(|id| scene.materials.iter().find(|m| m.id == id)))]
        } else {
            mesh.groups
                .iter()
                .filter_map(|g| {
                    let s = (g.start as usize).min(raw_indices.len());
                    let c = (g.count as usize).min(raw_indices.len() - s);
                    if c == 0 {
                        return None;
                    }
                    let mid = g.material_id.as_deref().or(fallback_mat);
                    Some((s, s + c, mid.and_then(|id| scene.materials.iter().find(|m| m.id == id))))
                })
                .collect()
        };
        for (start, end, mat) in ranges {
            let opaque = mat.is_none_or(|m| m.alpha_mode == AlphaMode::Mask || m.opacity >= crate::params::GLASS_TRANSPARENT_OPACITY_MAX);
            if !opaque && entity.kind != "pool" {
                continue;
            }
            let lc = mat.and_then(|m| mat_alpha.get(m.id.as_str()).copied()).unwrap_or((-1.0, 0.5));
            if lc.0 >= 0.0 {
                any_masked = true;
            }
            for tri in (start / 3)..(end / 3) {
                let mut uv = TriAlphaUv {
                    uv0: [0.0; 2],
                    uv1: [0.0; 2],
                    uv2: [0.0; 2],
                    layer_cutoff: [lc.0, lc.1],
                };
                if has_uvs {
                    let i0 = raw_indices[tri * 3] as usize;
                    let i1 = raw_indices[tri * 3 + 1] as usize;
                    let i2 = raw_indices[tri * 3 + 2] as usize;
                    uv.uv0 = [mesh.uvs[i0 * 2], mesh.uvs[i0 * 2 + 1]];
                    uv.uv1 = [mesh.uvs[i1 * 2], mesh.uvs[i1 * 2 + 1]];
                    uv.uv2 = [mesh.uvs[i2 * 2], mesh.uvs[i2 * 2 + 1]];
                }
                out.push(uv);
            }
        }
    }
    if !any_masked {
        return Vec::new();
    }
    out
}

fn resample_alpha_mask(img: &CpuImage, side: u32) -> Vec<u8> {
    let mut out = vec![255_u8; side as usize * side as usize * 4];
    for y in 0..side {
        let sy = ((y as f32 + 0.5) * img.height as f32 / side as f32).floor().clamp(0.0, (img.height - 1) as f32) as u32;
        for x in 0..side {
            let sx = ((x as f32 + 0.5) * img.width as f32 / side as f32).floor().clamp(0.0, (img.width - 1) as f32) as u32;
            let src_off = (sy as usize * img.width as usize + sx as usize) * 4;
            let a = img.rgba[src_off + 3];
            let dst_off = (y as usize * side as usize + x as usize) * 4;
            out[dst_off] = a;
            out[dst_off + 1] = a;
            out[dst_off + 2] = a;
            out[dst_off + 3] = a;
        }
    }
    out
}

fn build_tlas_bvh(items: &[(Aabb, TlasInstanceGpu)]) -> (Vec<GpuNode>, Vec<TlasInstanceGpu>, Vec<u32>) {
    if items.is_empty() {
        return (Vec::new(), Vec::new(), Vec::new());
    }
    let mut indices: Vec<usize> = (0..items.len()).collect();
    let mut nodes: Vec<GpuNode> = Vec::new();
    let mut ordered_instances: Vec<TlasInstanceGpu> = Vec::with_capacity(items.len());
    let mut order: Vec<u32> = Vec::with_capacity(items.len());

    // Caso de 1..=TLAS_LEAF_MAX instâncias: cria um nó raiz que aponta direto para folha esquerda.
    if items.len() <= TLAS_LEAF_MAX {
        let bounds = items.iter().fold(items[0].0, |acc, x| acc.union(&x.0));
        for &(.., inst) in items {
            ordered_instances.push(inst);
        }
        for i in 0..items.len() {
            order.push(i as u32);
        }
        nodes.push(GpuNode {
            left_min: bounds.min,
            left_child: 0,
            left_max: bounds.max,
            left_count: items.len() as u32,
            right_min: [0.0; 3],
            right_child: 0,
            right_max: [0.0; 3],
            right_count: 0,
        });
        return (nodes, ordered_instances, order);
    }

    fn build_rec(
        items: &[(Aabb, TlasInstanceGpu)],
        indices: &mut [usize],
        nodes: &mut Vec<GpuNode>,
        ordered: &mut Vec<TlasInstanceGpu>,
        order: &mut Vec<u32>,
    ) -> (u32, u32, Aabb) {
        let bounds = indices.iter().fold(items[indices[0]].0, |acc, &idx| acc.union(&items[idx].0));
        if indices.len() <= TLAS_LEAF_MAX {
            let start = ordered.len() as u32;
            for &idx in indices.iter() {
                ordered.push(items[idx].1);
                order.push(idx as u32);
            }
            return (start, indices.len() as u32, bounds);
        }
        let ext = [
            bounds.max[0] - bounds.min[0],
            bounds.max[1] - bounds.min[1],
            bounds.max[2] - bounds.min[2],
        ];
        let axis = if ext[0] >= ext[1] && ext[0] >= ext[2] {
            0
        } else if ext[1] >= ext[2] {
            1
        } else {
            2
        };
        indices.sort_by(|&a, &b| {
            let ca = items[a].0.min[axis] + items[a].0.max[axis];
            let cb = items[b].0.min[axis] + items[b].0.max[axis];
            ca.total_cmp(&cb)
        });
        let mid = indices.len() / 2;
        let node_idx = nodes.len() as u32;
        nodes.push(GpuNode {
            left_min: [0.0; 3],
            left_child: 0,
            left_max: [0.0; 3],
            left_count: 0,
            right_min: [0.0; 3],
            right_child: 0,
            right_max: [0.0; 3],
            right_count: 0,
        });
        let (left_part, right_part) = indices.split_at_mut(mid);
        let (lc, lcnt, lb) = build_rec(items, left_part, nodes, ordered, order);
        let (rc, rcnt, rb) = build_rec(items, right_part, nodes, ordered, order);
        nodes[node_idx as usize] = GpuNode {
            left_min: lb.min,
            left_child: lc,
            left_max: lb.max,
            left_count: lcnt,
            right_min: rb.min,
            right_child: rc,
            right_max: rb.max,
            right_count: rcnt,
        };
        (node_idx, 0, bounds)
    }

    build_rec(items, &mut indices, &mut nodes, &mut ordered_instances, &mut order);
    (nodes, ordered_instances, order)
}

fn transform_aabb(local: Aabb, m: &Mat4) -> Aabb {
    let mut lo = [f32::INFINITY; 3];
    let mut hi = [f32::NEG_INFINITY; 3];
    for x in [local.min[0], local.max[0]] {
        for y in [local.min[1], local.max[1]] {
            for z in [local.min[2], local.max[2]] {
                let p = m.transform_point(Vec3::new(x, y, z));
                lo[0] = lo[0].min(p.x);
                lo[1] = lo[1].min(p.y);
                lo[2] = lo[2].min(p.z);
                hi[0] = hi[0].max(p.x);
                hi[1] = hi[1].max(p.y);
                hi[2] = hi[2].max(p.z);
            }
        }
    }
    Aabb { min: lo, max: hi }
}

fn cols(m: &Mat4) -> [[f32; 4]; 4] {
    let a = m.0;
    [
        [a[0], a[1], a[2], a[3]],
        [a[4], a[5], a[6], a[7]],
        [a[8], a[9], a[10], a[11]],
        [a[12], a[13], a[14], a[15]],
    ]
}

fn face_normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 4] {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if len > 1e-12 {
        [n[0] / len, n[1] / len, n[2] / len, 0.0]
    } else {
        [0.0, 0.0, 1.0, 0.0]
    }
}

fn compute_tlas_key(params: &TlasParamsGpu, instances: &[TlasInstanceGpu], static_uvs: &[TriAlphaUv]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for w in [
        params.instance_count,
        params.tlas_node_count,
        params.static_alpha_offset,
        params.static_alpha_count,
    ] {
        for b in w.to_le_bytes() {
            hash = (hash ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    for inst in instances {
        for b in bytemuck::bytes_of(inst) {
            hash = (hash ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    for uv in static_uvs.iter().take(64) {
        for b in bytemuck::bytes_of(uv) {
            hash = (hash ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    hash
}

/// Travessia CPU de referência do TLAS + BLAS (para testes unitários determinísticos).
#[must_use]
pub fn tlas_intersect_cpu(data: &TlasCpuData, origin: [f32; 3], dir: [f32; 3], t_min: f32, t_max: f32) -> Option<(u32, f32)> {
    if data.params.instance_count == 0 || data.params.tlas_node_count == 0 || data.veg_nodes.is_empty() {
        return None;
    }
    let mut best_t = t_max;
    let mut best_inst = None;
    let mut stack = vec![0_u32];
    let inv_dir = [
        1.0 / if dir[0].abs() < 1e-5 { 1e-5_f32.copysign(dir[0]) } else { dir[0] },
        1.0 / if dir[1].abs() < 1e-5 { 1e-5_f32.copysign(dir[1]) } else { dir[1] },
        1.0 / if dir[2].abs() < 1e-5 { 1e-5_f32.copysign(dir[2]) } else { dir[2] },
    ];
    while let Some(entry) = stack.pop() {
        let count = entry >> 29;
        let index = (entry & 0x1fff_ffff) as usize;
        if count > 0 {
            for i in 0..count as usize {
                let inst = &data.tlas_instances[index + i];
                let inv = Mat4([
                    inst.inv_model[0][0],
                    inst.inv_model[0][1],
                    inst.inv_model[0][2],
                    inst.inv_model[0][3],
                    inst.inv_model[1][0],
                    inst.inv_model[1][1],
                    inst.inv_model[1][2],
                    inst.inv_model[1][3],
                    inst.inv_model[2][0],
                    inst.inv_model[2][1],
                    inst.inv_model[2][2],
                    inst.inv_model[2][3],
                    inst.inv_model[3][0],
                    inst.inv_model[3][1],
                    inst.inv_model[3][2],
                    inst.inv_model[3][3],
                ]);
                let lo = inv.transform_point(Vec3::new(origin[0], origin[1], origin[2]));
                let ld = inv.transform_vector(Vec3::new(dir[0], dir[1], dir[2]));
                if let Some(t_hit) = blas_intersect_cpu(
                    &data.veg_nodes,
                    &data.blas_tris,
                    inst.offsets[0],
                    inst.offsets[1],
                    [lo.x, lo.y, lo.z],
                    [ld.x, ld.y, ld.z],
                    t_min,
                    best_t,
                ) {
                    best_t = t_hit;
                    best_inst = Some((index + i) as u32);
                }
            }
            continue;
        }
        let node = &data.veg_nodes[index];
        let nl = slab_cpu(node.left_min, node.left_max, origin, inv_dir, best_t);
        let nr = if node.right_count != 0 || node.right_child != 0 {
            slab_cpu(node.right_min, node.right_max, origin, inv_dir, best_t)
        } else {
            -1.0
        };
        if nl >= 0.0 {
            stack.push((node.left_count << 29) | node.left_child);
        }
        if nr >= 0.0 {
            stack.push((node.right_count << 29) | node.right_child);
        }
    }
    best_inst.map(|i| (i, best_t))
}

#[allow(clippy::too_many_arguments)]
fn blas_intersect_cpu(
    nodes: &[GpuNode],
    tris: &[GpuTri],
    node_off: u32,
    tri_off: u32,
    origin: [f32; 3],
    dir: [f32; 3],
    t_min: f32,
    t_max: f32,
) -> Option<f32> {
    let mut best_t = t_max;
    let mut hit = false;
    let mut stack = vec![0_u32];
    let inv_dir = [
        1.0 / if dir[0].abs() < 1e-5 { 1e-5_f32.copysign(dir[0]) } else { dir[0] },
        1.0 / if dir[1].abs() < 1e-5 { 1e-5_f32.copysign(dir[1]) } else { dir[1] },
        1.0 / if dir[2].abs() < 1e-5 { 1e-5_f32.copysign(dir[2]) } else { dir[2] },
    ];
    while let Some(entry) = stack.pop() {
        let count = entry >> 29;
        let idx = (entry & 0x1fff_ffff) as usize;
        if count > 0 {
            for i in 0..count as usize {
                let tri = &tris[tri_off as usize + idx + i];
                if let Some(t) = tri_hit_cpu(tri, origin, dir, t_min, best_t) {
                    best_t = t;
                    hit = true;
                }
            }
            continue;
        }
        let node = &nodes[node_off as usize + idx];
        if slab_cpu(node.left_min, node.left_max, origin, inv_dir, best_t) >= 0.0 {
            stack.push((node.left_count << 29) | node.left_child);
        }
        if (node.right_count != 0 || node.right_child != 0)
            && slab_cpu(node.right_min, node.right_max, origin, inv_dir, best_t) >= 0.0
        {
            stack.push((node.right_count << 29) | node.right_child);
        }
    }
    hit.then_some(best_t)
}

fn slab_cpu(bmin: [f32; 3], bmax: [f32; 3], o: [f32; 3], inv: [f32; 3], limit: f32) -> f32 {
    let mut t_near = 0.0_f32;
    let mut t_far = limit;
    for a in 0..3 {
        let t1 = (bmin[a] - o[a]) * inv[a];
        let t2 = (bmax[a] - o[a]) * inv[a];
        t_near = t_near.max(t1.min(t2));
        t_far = t_far.min(t1.max(t2));
    }
    if t_near > t_far { -1.0 } else { t_near }
}

fn tri_hit_cpu(tri: &GpuTri, o: [f32; 3], d: [f32; 3], t_min: f32, limit: f32) -> Option<f32> {
    let cross = |a: [f32; 3], b: [f32; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let dot = |a: [f32; 3], b: [f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let pvec = cross(d, tri.e2);
    let det = dot(tri.e1, pvec);
    if det.abs() <= 1e-9 {
        return None;
    }
    let inv_det = 1.0 / det;
    let tvec = [o[0] - tri.v0[0], o[1] - tri.v0[1], o[2] - tri.v0[2]];
    let u = dot(tvec, pvec) * inv_det;
    if !(-1e-5..=1.0 + 1e-5).contains(&u) {
        return None;
    }
    let qvec = cross(tvec, tri.e1);
    let v = dot(d, qvec) * inv_det;
    if v < -1e-5 || u + v > 1.0 + 1e-5 {
        return None;
    }
    let t = dot(tri.e2, qvec) * inv_det;
    (t > t_min && t <= limit).then_some(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{SceneEntity, SceneHash, SceneMesh, SceneSnapshot, Topology};
    use render_core::{mesh_hash, MeshParts};

    #[test]
    fn tlas_intersect_cpu_acerta_multiplas_instancias_sem_duplicar_blas() {
        let pos = vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];
        let idx = vec![0, 1, 2];
        let hash = mesh_hash(&MeshParts {
            vertex_count: 3,
            index_count: 3,
            positions: &pos,
            normals: &[],
            uvs: &[],
            indices: &idx,
            groups: &[],
        });
        let mut e1 = SceneEntity::new("v1", "vegetation");
        e1.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 2.0, 1.0]);
        e1.mesh = Some(SceneMesh {
            hash: hash.clone(),
            vertex_count: 3,
            index_count: 3,
            topology: Topology::Triangles,
            positions: pos,
            indices: idx,
            ..SceneMesh::default()
        });
        let mut e2 = SceneEntity::new("v2", "vegetation");
        e2.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 10.0, 0.0, 5.0, 1.0]);
        e2.mesh = Some(SceneMesh::shared(hash));

        let snap = SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p".to_owned(),
            project_name: "p".to_owned(),
            revision: 1,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities: vec![e1, e2],
            materials: vec![],
            textures: vec![],
            lights: vec![],
            camera: Default::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides: Default::default(),
        };
        let tlas = build_tlas_cpu(&snap, &HashMap::new());
        assert_eq!(tlas.params.instance_count, 2);
        // 1 BLAS para 2 instâncias (1 triângulo)!
        assert_eq!(tlas.blas_tris.len(), 1);
        let hit1 = tlas_intersect_cpu(&tlas, [0.2, 0.2, 10.0], [0.0, 0.0, -1.0], 0.001, 100.0).expect("hit e1");
        assert!((hit1.1 - 8.0).abs() < 1e-4);
        let hit2 = tlas_intersect_cpu(&tlas, [10.2, 0.2, 10.0], [0.0, 0.0, -1.0], 0.001, 100.0).expect("hit e2");
        assert!((hit2.1 - 5.0).abs() < 1e-4);
    }
}
