//! Instanciamento GPU de vegetação (árvores, palmeiras, arbustos, forrações, trepadeiras),
//! seleção automática de LOD com histerese e vento suave na ponta das folhas.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::scene::{AlphaMode, MeshGroup, SceneMaterial, SceneMesh, SceneSnapshot};
use render_core::wind::WindSpeciesKind;
use render_core::{
    collect_lod_map, is_vegetation_asset_kind, is_vegetation_entity_kind, parse_vegetation_instance_meta, parse_vegetation_lod_refs, Mat4, Vec3,
};
use wgpu::util::DeviceExt;

use crate::culling::Frustum;
use crate::gbuffer::{GBUFFER_COLOR_FORMATS, GBUFFER_DEPTH_FORMAT};
use crate::gpu::GpuContext;
use crate::material::{MaterialEntry, MaterialGpu, MaterialUploadConfig};
use crate::pipeline::{MaterialSet, RasterPipelines};
use crate::shadow::{ShadowFrame, SHADOW_DEPTH_FORMAT};
use crate::upload::{srgb_to_linear, world_extents, GpuMesh, MeshUploader};

// spec: vegetação 0.3.0 §1 — distância máxima de troca para LOD1 (m).
pub const VEGETATION_LOD1_DIST_M: f32 = 12.0;
// spec: vegetação 0.3.0 §1 — distância máxima de troca para LOD2 (m).
pub const VEGETATION_LOD2_DIST_M: f32 = 32.0;
// spec: vegetação 0.3.0 §1 — banda de histerese na troca de LOD (m) para evitar salto/cintilação.
pub const VEGETATION_LOD_HYSTERESIS_M: f32 = 1.5;

pub const GBUFFER_INSTANCED_SHADER: &str = include_str!("shaders/gbuffer_instanced.wgsl");
pub const SHADOW_INSTANCED_SHADER: &str = include_str!("shaders/shadow_instanced.wgsl");

/// Uniform de vento para desenho instanciado (`48` bytes, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct InstancedWindUniform {
    pub wind: [f32; 4],
    pub prev_wind: [f32; 4],
    /// `x` = intensidade de rajada (`0..1`), `y` = período de loop (`s`, `0` = contínuo), `zw` = reservado.
    pub params: [f32; 4],
}

impl Default for InstancedWindUniform {
    fn default() -> Self {
        Self {
            wind: [1.0, 0.0, 0.0, 0.0],
            prev_wind: [1.0, 0.0, 0.0, 0.0],
            params: [render_core::wind::WIND_GUST_DEFAULT, 0.0, 0.0, 0.0],
        }
    }
}

/// Vértice de vegetação instanciada com pesos hierárquicos de vento (`48` bytes).
/// `wind_weights`: `[peso_tronco, peso_galho, peso_folha, altura_norm]`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct InstancedVertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub wind_weights: [f32; 4],
}

impl InstancedVertex {
    #[must_use]
    pub const fn layout() -> wgpu::VertexBufferLayout<'static> {
        const ATTRIBUTES: [wgpu::VertexAttribute; 4] = [
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x3,
                offset: 0,
                shader_location: 0,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x3,
                offset: 12,
                shader_location: 1,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x2,
                offset: 24,
                shader_location: 2,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x4,
                offset: 32,
                shader_location: 3,
            },
        ];
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<InstancedVertex>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &ATTRIBUTES,
        }
    }
}

/// Dados por instância no storage buffer GPU (`176` bytes, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct InstanceGpu {
    pub model: [[f32; 4]; 4],
    pub normal_mat: [[f32; 4]; 4],
    /// `rgb` = tint linear por instância; `w` = fase de vento `0..1`.
    pub tint_phase: [f32; 4],
    /// `x` = amplitude de vento; `y` = `min_z` local; `z` = `1 / altura`; `w` = índice do material.
    pub extra: [f32; 4],
    /// `x` = palmeira (`0`/`1`); `y` = LOD2 simplificado (`0`/`1`); `z` = escala de vento; `w` = reservado.
    pub wind_flags: [f32; 4],
}

/// Malha local residente na GPU (compartilhada entre todas as instâncias de mesmo `hash`).
pub struct LocalAssetMesh {
    pub gpu: Arc<GpuMesh>,
    pub groups: Vec<MeshGroup>,
    pub has_uvs: bool,
}

/// Um lote instanciado pronto para `draw_indexed`.
#[derive(Clone)]
pub struct InstancedBatch {
    pub mesh: Arc<GpuMesh>,
    pub first_index: u32,
    pub index_count: u32,
    pub material_index: u32,
    pub double_sided: bool,
    pub alpha_mask: bool,
    pub first_instance: u32,
    pub instance_count: u32,
}

/// Pacote completo montado por quadro para desenho instanciado (GBuffer e CSM).
pub struct InstancedDrawList {
    pub batches: Vec<InstancedBatch>,
    pub instances: Vec<InstanceGpu>,
    pub instance_buffer: Option<wgpu::Buffer>,
    pub material_set: Arc<MaterialSet>,
    pub bind_group: Option<wgpu::BindGroup>,
}

/// Cache por revisão de cena dos metadados, matrizes e referências LOD de cada instância de vegetação.
struct CachedVegInstance {
    id: String,
    mesh_hash: String,
    lod1_hash: Option<String>,
    lod2_hash: Option<String>,
    world_bounds: [f32; 6],
    center: Vec3,
    model_cols: [[f32; 4]; 4],
    normal_mat: [[f32; 4]; 4],
    tint_lin: [f32; 3],
    wind_phase: f32,
    wind_amp: f32,
    is_palm: bool,
    species_kind: WindSpeciesKind,
    material_ids: Vec<String>,
    lod0_tris: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct LodBudgetCandidate {
    cache_idx: usize,
    dist: f32,
    lod0_tris: u32,
    has_lod1: bool,
    was_budget_promoted: bool,
    chosen_lod: u8,
    now_budget_promoted: bool,
}

/// Verdadeiro para materiais opacos de casca/capitel sem translucidez foliar (elegíveis ao teto da prévia).
#[must_use]
pub fn is_bark_like_material(mat: &SceneMaterial) -> bool {
    mat.alpha_mode == AlphaMode::Opaque && mat.subsurface <= 0.0 && !mat.double_sided
}

/// Aplica orçamento de triângulos LOD0 próximos na prévia com histerese de ±15% para evitar salto visual.
fn apply_near_tri_budget(candidates: &mut [LodBudgetCandidate], budget_tris: u32) {
    if budget_tris == u32::MAX || candidates.is_empty() {
        for c in candidates.iter_mut() {
            c.now_budget_promoted = false;
        }
        return;
    }
    let budget = u64::from(budget_tris);
    let low_watermark = (budget as f64 * 0.85).round() as u64;
    let mut used = 0_u64;
    let mut order: Vec<usize> = Vec::new();
    for (idx, c) in candidates.iter_mut().enumerate() {
        c.now_budget_promoted = false;
        if c.chosen_lod != 0 {
            continue;
        }
        if c.has_lod1 {
            order.push(idx);
        } else {
            used = used.saturating_add(u64::from(c.lod0_tris));
        }
    }
    order.sort_by(|&a, &b| {
        candidates[a]
            .dist
            .total_cmp(&candidates[b].dist)
            .then_with(|| candidates[a].cache_idx.cmp(&candidates[b].cache_idx))
    });
    for idx in order {
        let c = &mut candidates[idx];
        let tris = u64::from(c.lod0_tris);
        let limit = if c.was_budget_promoted { low_watermark } else { budget };
        if used.saturating_add(tris) <= limit {
            used = used.saturating_add(tris);
            c.now_budget_promoted = false;
        } else {
            c.chosen_lod = 1;
            c.now_budget_promoted = true;
        }
    }
}

/// Cache de malhas locais de vegetação + seleção de LOD com histerese por id de entidade.
pub struct InstancedRenderer {
    meshes: HashMap<String, LocalAssetMesh>,
    lod_state: HashMap<String, u8>,
    budget_promoted: HashSet<String>,
    pipeline_double_sided: wgpu::RenderPipeline,
    pipeline_single_sided: wgpu::RenderPipeline,
    shadow_pipeline: wgpu::RenderPipeline,
    shadow_masked_pipeline: wgpu::RenderPipeline,
    wind_layout: wgpu::BindGroupLayout,
    wind_buffer: wgpu::Buffer,
    cached_instance_buffer: Option<wgpu::Buffer>,
    cached_instance_capacity: usize,
    cached_bind_group: Option<wgpu::BindGroup>,
    cached_instances_hash: u64,
    cached_material_key: Option<u64>,
    cached_material_set: Option<Arc<MaterialSet>>,
    cached_material_lookup: HashMap<String, (u32, bool, bool, bool)>,
    /// Entrada já montada de cada material de vegetação, com a assinatura que a gerou.
    cached_material_entries: HashMap<String, (u64, MaterialEntry)>,
    cached_scene_key: Option<u64>,
    cached_instances: Vec<CachedVegInstance>,
}

#[inline]
fn fnv_bytes(h: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *h ^= u64::from(b);
        *h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
}

#[inline]
fn fnv_str(h: &mut u64, s: &str) {
    fnv_bytes(h, &(s.len() as u64).to_le_bytes());
    fnv_bytes(h, s.as_bytes());
}

#[inline]
fn fnv_f32(h: &mut u64, v: f32) {
    fnv_bytes(h, &v.to_bits().to_le_bytes());
}

fn scene_veg_cache_key(scene: &SceneSnapshot, meshes: &HashMap<String, LocalAssetMesh>) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_str(&mut h, &scene.scene_hash.value);
    fnv_bytes(&mut h, &scene.revision.to_le_bytes());
    fnv_bytes(&mut h, &(scene.entities.len() as u64).to_le_bytes());
    for e in &scene.entities {
        let is_inst = is_vegetation_entity_kind(&e.kind);
        let is_asset = is_vegetation_asset_kind(&e.kind);
        if !is_inst && !is_asset {
            continue;
        }
        fnv_bytes(&mut h, &[u8::from(e.visible), u8::from(is_inst)]);
        fnv_str(&mut h, &e.id);
        if let Some(name) = e.name.as_deref() {
            fnv_str(&mut h, name);
        }
        if let Some(mesh) = &e.mesh {
            fnv_str(&mut h, &mesh.hash);
        }
        for c in e.transform.0 {
            fnv_f32(&mut h, c);
        }
        for mid in &e.material_ids {
            fnv_str(&mut h, mid);
        }
    }
    fnv_bytes(&mut h, &(meshes.len() as u64).to_le_bytes());
    h
}

/// Material de vegetação que o quadro precisa, com tudo o que a montagem da entrada lê.
struct VegMaterialItem<'a> {
    material: &'a SceneMaterial,
    extents: [f32; 4],
    max_side_cap: Option<u32>,
    /// Muda quando muda o resultado da entrada (exceto `extents`, reaplicado sem remontar).
    signature: u64,
}

/// Lista os materiais usados pelas malhas de vegetação presentes (entidades e grupos de cada malha),
/// ordenados por id. Mover, inserir ou apagar plantas de espécies já presentes não altera o resultado.
///
/// `mesh_info` devolve grupos e limites da malha residente; `image_revision`, o contador de registro
/// da textura no uploader (`0` = sem imagem).
fn veg_material_plan<'a, 'm>(
    scene: &'a SceneSnapshot,
    mesh_info: impl Fn(&str) -> Option<(&'m [MeshGroup], [f32; 6])>,
    config: MaterialUploadConfig,
    image_revision: impl Fn(&str) -> u64,
) -> Vec<VegMaterialItem<'a>> {
    let by_id: HashMap<&str, &SceneMaterial> = scene.materials.iter().rev().map(|m| (m.id.as_str(), m)).collect();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut plan: Vec<VegMaterialItem<'a>> = Vec::new();
    for entity in &scene.entities {
        if !is_vegetation_entity_kind(&entity.kind) && !is_vegetation_asset_kind(&entity.kind) {
            continue;
        }
        let Some(mesh) = &entity.mesh else { continue };
        let Some((groups, bounds)) = mesh_info(&mesh.hash) else {
            continue;
        };
        let group_ids = groups.iter().filter_map(|g| g.material_id.as_deref());
        for mat_id in entity.material_ids.iter().map(String::as_str).chain(group_ids) {
            let Some(&material) = by_id.get(mat_id) else { continue };
            if !seen.insert(material.id.as_str()) {
                continue;
            }
            let max_side_cap = is_bark_like_material(material).then_some(config.veg_bark_max_side).filter(|&m| m < u32::MAX);
            plan.push(VegMaterialItem {
                material,
                extents: world_extents(bounds),
                max_side_cap,
                signature: veg_material_signature(material, config, max_side_cap, &image_revision),
            });
        }
    }
    plan.sort_by(|a, b| a.material.id.cmp(&b.material.id));
    plan
}

/// Assinatura de um material: o material inteiro (`Debug`, nenhum campo fica de fora), os
/// controles de upload que o alcançam e a revisão de cada textura referenciada.
fn veg_material_signature(material: &SceneMaterial, config: MaterialUploadConfig, max_side_cap: Option<u32>, image_revision: &impl Fn(&str) -> u64) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_str(&mut h, &format!("{material:?}"));
    fnv_bytes(&mut h, &config.texture_max_side.to_le_bytes());
    fnv_bytes(&mut h, &max_side_cap.unwrap_or(u32::MAX).to_le_bytes());
    fnv_f32(&mut h, config.normal_strength);
    fnv_bytes(&mut h, &[u8::from(config.global_anti_tiling)]);
    // A escala emissiva acompanha a hora do dia: só interessa a quem emite.
    if material.emissive.is_some() {
        fnv_f32(&mut h, config.emissive_scale);
    }
    for t in &material.textures {
        fnv_bytes(&mut h, &image_revision(&t.texture_id).to_le_bytes());
    }
    h
}

fn veg_material_set_key(plan: &[VegMaterialItem<'_>]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_bytes(&mut h, &(plan.len() as u64).to_le_bytes());
    for item in plan {
        fnv_str(&mut h, &item.material.id);
        fnv_bytes(&mut h, &item.signature.to_le_bytes());
        for v in item.extents {
            fnv_f32(&mut h, v);
        }
    }
    h
}

impl InstancedRenderer {
    #[must_use]
    pub fn new(gpu: &GpuContext, pipelines: &RasterPipelines) -> Self {
        let device = &gpu.device;
        let wind_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.instanced.wind.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<InstancedWindUniform>() as u64),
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

        let gbuffer_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.gbuffer.instanced"),
            source: wgpu::ShaderSource::Wgsl(GBUFFER_INSTANCED_SHADER.into()),
        });
        let gbuffer_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.gbuffer.instanced.layout"),
            bind_group_layouts: &[Some(&pipelines.frame_layout), Some(&pipelines.material_layout), Some(&wind_layout)],
            immediate_size: 0,
        });
        let make_gb = |label: &'static str, cull_mode: Option<wgpu::Face>| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&gbuffer_layout),
                vertex: wgpu::VertexState {
                    module: &gbuffer_module,
                    entry_point: Some("vs_gbuffer_instanced"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[Some(InstancedVertex::layout())],
                },
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    strip_index_format: None,
                    front_face: wgpu::FrontFace::Ccw,
                    cull_mode,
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
                    module: &gbuffer_module,
                    entry_point: Some("fs_gbuffer_instanced"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &GBUFFER_COLOR_FORMATS.map(|format| Some(wgpu::ColorTargetState::from(format))),
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let pipeline_single_sided = make_gb("hestia.gbuffer.instanced.single", Some(wgpu::Face::Back));
        let pipeline_double_sided = make_gb("hestia.gbuffer.instanced.double", None);

        let shadow_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.shadow.instanced"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_INSTANCED_SHADER.into()),
        });
        let shadow_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.shadow.instanced.layout"),
            bind_group_layouts: &[Some(&pipelines.shadow_pass_layout), Some(&pipelines.material_layout), Some(&wind_layout)],
            immediate_size: 0,
        });
        let make_sh = |label: &'static str, fs: &'static str| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&shadow_layout),
                vertex: wgpu::VertexState {
                    module: &shadow_module,
                    entry_point: Some("vs_shadow_instanced"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[Some(InstancedVertex::layout())],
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
                    format: SHADOW_DEPTH_FORMAT,
                    depth_write_enabled: Some(true),
                    depth_compare: Some(wgpu::CompareFunction::Greater),
                    stencil: wgpu::StencilState::default(),
                    bias: wgpu::DepthBiasState::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &shadow_module,
                    entry_point: Some(fs),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let shadow_pipeline = make_sh("hestia.shadow.instanced.opaque", "fs_shadow_instanced");
        let shadow_masked_pipeline = make_sh("hestia.shadow.instanced.masked", "fs_shadow_instanced_masked");

        let wind_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.instanced.wind.uniform"),
            contents: bytemuck::bytes_of(&InstancedWindUniform::default()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        Self {
            meshes: HashMap::new(),
            lod_state: HashMap::new(),
            budget_promoted: HashSet::new(),
            pipeline_double_sided,
            pipeline_single_sided,
            shadow_pipeline,
            shadow_masked_pipeline,
            wind_layout,
            wind_buffer,
            cached_instance_buffer: None,
            cached_instance_capacity: 0,
            cached_bind_group: None,
            cached_instances_hash: 0,
            cached_material_key: None,
            cached_material_set: None,
            cached_material_lookup: HashMap::new(),
            cached_material_entries: HashMap::new(),
            cached_scene_key: None,
            cached_instances: Vec::new(),
        }
    }

    /// Bytes de buffers GPU mantidos pelo instanciador (malhas locais + buffer de instâncias).
    #[must_use]
    pub fn gpu_bytes(&self) -> u64 {
        let mesh_bytes: u64 = self.meshes.values().map(|m| m.gpu.bytes).sum();
        let inst_bytes = (self.cached_instance_capacity * std::mem::size_of::<InstanceGpu>()) as u64;
        mesh_bytes + inst_bytes
    }

    /// Reconstrói o cache de metadados/LOD por instância apenas quando a revisão da vegetação muda.
    fn sync_instance_cache(&mut self, scene: &SceneSnapshot) {
        let key = scene_veg_cache_key(scene, &self.meshes);
        if self.cached_scene_key == Some(key) {
            return;
        }
        let lod_map = collect_lod_map(scene);
        let mut items = Vec::new();
        for entity in &scene.entities {
            if !entity.visible || !is_vegetation_entity_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = &entity.mesh else { continue };
            let Some(base_asset) = self.meshes.get(&mesh.hash) else {
                continue;
            };
            let world_bounds = transform_bounds(base_asset.gpu.bounds, &entity.transform);
            let center = Vec3::new(
                0.5 * (world_bounds[0] + world_bounds[3]),
                0.5 * (world_bounds[1] + world_bounds[4]),
                0.5 * (world_bounds[2] + world_bounds[5]),
            );
            let asset_refs = lod_map.get(&mesh.hash);
            let name_refs = parse_vegetation_lod_refs(entity.name.as_deref());
            let lod1_hash = asset_refs
                .and_then(|r| r.lod1_hash.clone())
                .or(name_refs.lod1_hash)
                .filter(|h| self.meshes.contains_key(h.as_str()));
            let lod2_hash = asset_refs
                .and_then(|r| r.lod2_hash.clone())
                .or(name_refs.lod2_hash)
                .filter(|h| self.meshes.contains_key(h.as_str()));
            let meta = parse_vegetation_instance_meta(entity.name.as_deref());
            let tint_lin = [
                srgb_to_linear(meta.tint_srgb[0]),
                srgb_to_linear(meta.tint_srgb[1]),
                srgb_to_linear(meta.tint_srgb[2]),
            ];
            let height = (base_asset.gpu.bounds[5] - base_asset.gpu.bounds[2]).max(0.15);
            let species_kind = meta
                .species_kind
                .and_then(WindSpeciesKind::from_code)
                .unwrap_or_else(|| WindSpeciesKind::infer(meta.is_palm, meta.wind_amp, height * entity.transform.0[10].abs().max(0.1), None));
            items.push(CachedVegInstance {
                id: entity.id.clone(),
                mesh_hash: mesh.hash.clone(),
                lod1_hash,
                lod2_hash,
                world_bounds,
                center,
                model_cols: cols_from_mat4(&entity.transform),
                normal_mat: normal_matrix_cols(&entity.transform),
                tint_lin,
                wind_phase: meta.wind_phase,
                wind_amp: meta.wind_amp,
                is_palm: meta.is_palm || species_kind == WindSpeciesKind::Palm,
                species_kind,
                material_ids: entity.material_ids.clone(),
                lod0_tris: base_asset.gpu.index_count / 3,
            });
        }
        self.cached_instances = items;
        self.cached_scene_key = Some(key);
    }

    /// Garante que todas as malhas locais (`vegetation` / `vine` / `vegetation_asset`) estejam residentes.
    pub fn sync_meshes(&mut self, gpu: &GpuContext, scene: &SceneSnapshot) {
        let mut active_hashes = HashSet::new();
        for entity in &scene.entities {
            if !is_vegetation_entity_kind(&entity.kind) && !is_vegetation_asset_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = &entity.mesh else { continue };
            active_hashes.insert(mesh.hash.clone());
            if self.meshes.contains_key(&mesh.hash) {
                continue;
            }
            if mesh.positions.is_empty() || mesh.indices.is_empty() {
                continue;
            }
            let local_mesh = upload_local_mesh(gpu, mesh);
            self.meshes.insert(mesh.hash.clone(), local_mesh);
        }
        self.meshes.retain(|h, _| active_hashes.contains(h));
    }

    /// União dos bounding boxes em mundo das instâncias de vegetação ativas (para sombras CSM).
    #[must_use]
    pub fn visible_world_bounds(&self, scene: &SceneSnapshot) -> Option<[f32; 6]> {
        let mut out: Option<[f32; 6]> = None;
        for entity in &scene.entities {
            if !entity.visible || !is_vegetation_entity_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = &entity.mesh else { continue };
            let Some(asset) = self.meshes.get(&mesh.hash) else {
                continue;
            };
            let wb = transform_bounds(asset.gpu.bounds, &entity.transform);
            out = Some(match out {
                None => wb,
                Some(acc) => [
                    acc[0].min(wb[0]),
                    acc[1].min(wb[1]),
                    acc[2].min(wb[2]),
                    acc[3].max(wb[3]),
                    acc[4].max(wb[4]),
                    acc[5].max(wb[5]),
                ],
            });
        }
        out
    }

    /// Prepara os lotes visíveis no frustum com seleção de LOD automática e histerese.
    #[allow(clippy::too_many_arguments)]
    pub fn prepare(
        &mut self,
        gpu: &GpuContext,
        pipelines: &RasterPipelines,
        uploader: &mut MeshUploader,
        scene: &SceneSnapshot,
        config: MaterialUploadConfig,
        camera_pos: Vec3,
        frustum: &Frustum,
        wind: InstancedWindUniform,
    ) -> InstancedDrawList {
        self.sync_meshes(gpu, scene);
        gpu.queue.write_buffer(&self.wind_buffer, 0, bytemuck::bytes_of(&wind));

        let meshes = &self.meshes;
        let plan = veg_material_plan(
            scene,
            |hash| meshes.get(hash).map(|m| (m.groups.as_slice(), m.gpu.bounds)),
            config,
            |texture_id| uploader.image_revision(texture_id),
        );
        let mat_key = veg_material_set_key(&plan);
        if self.cached_material_key != Some(mat_key) || self.cached_material_set.is_none() {
            let mut materials = vec![MaterialEntry::plain(MaterialGpu::neutral(), false)];
            let mut lookup: HashMap<String, (u32, bool, bool, bool)> = HashMap::new();
            let mut entries = HashMap::with_capacity(plan.len());
            let cached = &self.cached_material_entries;
            uploader.prepare_chains(
                plan.iter()
                    .filter(|item| cached.get(&item.material.id).is_none_or(|(signature, _)| *signature != item.signature))
                    .map(|item| (item.material, item.max_side_cap)),
            );
            for item in &plan {
                // Só o material novo ou alterado volta a resolver texturas; os demais saem do cache.
                let mut entry = match self.cached_material_entries.remove(&item.material.id) {
                    Some((signature, entry)) if signature == item.signature => entry,
                    _ => {
                        let mut entry = uploader.material_entry_with_max_side(gpu, item.material, config, item.extents, item.max_side_cap);
                        // Texturas botânicas (uvSource = mesh) carregam a cor média do mapa em `color`
                        // como reserva; com o mapa carregado, o fator deve ficar branco para não elevar
                        // o albedo ao quadrado.
                        if entry.color.is_some() {
                            entry.gpu.color[0] = 1.0;
                            entry.gpu.color[1] = 1.0;
                            entry.gpu.color[2] = 1.0;
                        }
                        entry
                    }
                };
                // `extents.w` carrega o código de sheen/folha e não vem da malha.
                entry.gpu.extents[..3].copy_from_slice(&item.extents[..3]);
                let idx = materials.len() as u32;
                lookup.insert(item.material.id.clone(), (idx, entry.transparent, entry.double_sided, entry.gpu.flags[0] == 1));
                entries.insert(item.material.id.clone(), (item.signature, entry.clone()));
                materials.push(entry);
            }
            uploader.finish_chains();
            self.cached_material_entries = entries;
            self.cached_material_set = Some(Arc::new(pipelines.material_set(gpu, &materials)));
            self.cached_material_lookup = lookup;
            self.cached_material_key = Some(mat_key);
        }
        let material_set = Arc::clone(self.cached_material_set.as_ref().expect("cached_material_set preenchido acima"));

        self.sync_instance_cache(scene);

        // Agrupa instâncias visíveis por (mesh_hash, group_idx)
        #[derive(Hash, PartialEq, Eq)]
        struct BatchKey {
            mesh_hash: String,
            group_idx: usize,
        }
        // Malha, faixa de índices (início e quantidade), material, dupla face, máscara alfa e instâncias.
        type BatchData = (Arc<GpuMesh>, u32, u32, u32, bool, bool, Vec<InstanceGpu>);
        let mut grouped: HashMap<BatchKey, BatchData> = HashMap::new();
        let mut active_ids = HashSet::new();
        let mut candidates: Vec<LodBudgetCandidate> = Vec::new();

        for (cache_idx, inst) in self.cached_instances.iter().enumerate() {
            if !frustum.intersects_aabb(inst.world_bounds) {
                continue;
            }
            active_ids.insert(inst.id.clone());
            let dist = (inst.center - camera_pos).length();
            let prev_lod = self.lod_state.get(&inst.id).copied().unwrap_or(0);
            let chosen_lod = select_lod_with_hysteresis_scaled(dist, prev_lod, config.veg_lod_dist_scale);
            candidates.push(LodBudgetCandidate {
                cache_idx,
                dist,
                lod0_tris: inst.lod0_tris,
                has_lod1: inst.lod1_hash.is_some(),
                was_budget_promoted: self.budget_promoted.contains(&inst.id),
                chosen_lod,
                now_budget_promoted: false,
            });
        }

        apply_near_tri_budget(&mut candidates, config.veg_near_tri_budget);

        let mut next_budget_promoted = HashSet::new();
        for cand in &candidates {
            let inst = &self.cached_instances[cand.cache_idx];
            if cand.now_budget_promoted {
                next_budget_promoted.insert(inst.id.clone());
            }
            self.lod_state.insert(inst.id.clone(), cand.chosen_lod);

            let chosen_hash = match cand.chosen_lod {
                2 => inst.lod2_hash.as_deref().or(inst.lod1_hash.as_deref()).unwrap_or(&inst.mesh_hash),
                1 => inst.lod1_hash.as_deref().unwrap_or(&inst.mesh_hash),
                _ => &inst.mesh_hash,
            };

            let Some(asset) = self.meshes.get(chosen_hash) else {
                continue;
            };
            let min_z = asset.gpu.bounds[2];
            let height = (asset.gpu.bounds[5] - asset.gpu.bounds[2]).max(0.15);
            let fallback_mat_id = inst
                .material_ids
                .first()
                .map(String::as_str)
                .or_else(|| asset.groups.first().and_then(|g| g.material_id.as_deref()));

            if asset.groups.is_empty() {
                let (mat_idx, transparent, double_sided, alpha_mask) = fallback_mat_id
                    .and_then(|mat_id| self.cached_material_lookup.get(mat_id).copied())
                    .unwrap_or((0, false, false, false));
                if !transparent {
                    let inst_gpu = InstanceGpu {
                        model: inst.model_cols,
                        normal_mat: inst.normal_mat,
                        tint_phase: [inst.tint_lin[0], inst.tint_lin[1], inst.tint_lin[2], inst.wind_phase],
                        extra: [inst.wind_amp, min_z, 1.0 / height, mat_idx as f32],
                        wind_flags: [
                            if inst.is_palm { 1.0 } else { 0.0 },
                            if cand.chosen_lod >= 2 { 1.0 } else { 0.0 },
                            1.0,
                            f32::from(inst.species_kind.code()),
                        ],
                    };
                    let key = BatchKey {
                        mesh_hash: chosen_hash.to_owned(),
                        group_idx: 0,
                    };
                    grouped
                        .entry(key)
                        .or_insert_with(|| (Arc::clone(&asset.gpu), 0, asset.gpu.index_count, mat_idx, double_sided, alpha_mask, Vec::new()))
                        .6
                        .push(inst_gpu);
                }
            } else {
                for (gi, g) in asset.groups.iter().enumerate() {
                    if g.count == 0 {
                        continue;
                    }
                    let mat_id_opt = g.material_id.as_deref().or(fallback_mat_id);
                    let (mat_idx, transparent, double_sided, alpha_mask) = mat_id_opt
                        .and_then(|mat_id| self.cached_material_lookup.get(mat_id).copied())
                        .unwrap_or((0, false, false, false));
                    if transparent {
                        continue;
                    }
                    let inst_gpu = InstanceGpu {
                        model: inst.model_cols,
                        normal_mat: inst.normal_mat,
                        tint_phase: [inst.tint_lin[0], inst.tint_lin[1], inst.tint_lin[2], inst.wind_phase],
                        extra: [inst.wind_amp, min_z, 1.0 / height, mat_idx as f32],
                        wind_flags: [
                            if inst.is_palm { 1.0 } else { 0.0 },
                            if cand.chosen_lod >= 2 { 1.0 } else { 0.0 },
                            1.0,
                            f32::from(inst.species_kind.code()),
                        ],
                    };
                    let key = BatchKey {
                        mesh_hash: chosen_hash.to_owned(),
                        group_idx: gi,
                    };
                    grouped
                        .entry(key)
                        .or_insert_with(|| (Arc::clone(&asset.gpu), g.start, g.count, mat_idx, double_sided, alpha_mask, Vec::new()))
                        .6
                        .push(inst_gpu);
                }
            }
        }
        self.budget_promoted = next_budget_promoted;
        self.lod_state.retain(|id, _| active_ids.contains(id));

        let mut keys: Vec<BatchKey> = grouped
            .keys()
            .map(|k| BatchKey {
                mesh_hash: k.mesh_hash.clone(),
                group_idx: k.group_idx,
            })
            .collect();
        keys.sort_by(|a, b| a.mesh_hash.cmp(&b.mesh_hash).then_with(|| a.group_idx.cmp(&b.group_idx)));

        let mut instances = Vec::new();
        let mut batches = Vec::with_capacity(keys.len());
        for key in keys {
            let Some((mesh, first_index, index_count, material_index, double_sided, alpha_mask, list)) = grouped.remove(&key) else {
                continue;
            };
            if list.is_empty() {
                continue;
            }
            let first_instance = instances.len() as u32;
            let instance_count = list.len() as u32;
            instances.extend(list);
            batches.push(InstancedBatch {
                mesh,
                first_index,
                index_count,
                material_index,
                double_sided,
                alpha_mask,
                first_instance,
                instance_count,
            });
        }

        if instances.is_empty() {
            return InstancedDrawList {
                batches,
                instances,
                instance_buffer: None,
                material_set,
                bind_group: None,
            };
        }

        let raw_bytes: &[u8] = bytemuck::cast_slice(&instances);
        let mut h = 0xcbf2_9ce4_8422_2325_u64;
        for &b in raw_bytes {
            h = (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
        let need_alloc = self.cached_instance_buffer.is_none() || instances.len() > self.cached_instance_capacity;
        if need_alloc {
            let cap = instances.len().max(self.cached_instance_capacity.saturating_mul(2)).max(64);
            let buf = gpu.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("hestia.instanced.instances"),
                size: (cap * std::mem::size_of::<InstanceGpu>()) as wgpu::BufferAddress,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            gpu.queue.write_buffer(&buf, 0, raw_bytes);
            let bg = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.instanced.bind"),
                layout: &self.wind_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: self.wind_buffer.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: buf.as_entire_binding(),
                    },
                ],
            });
            self.cached_instance_capacity = cap;
            self.cached_instance_buffer = Some(buf);
            self.cached_bind_group = Some(bg);
            self.cached_instances_hash = h;
        } else if h != self.cached_instances_hash {
            if let Some(buf) = self.cached_instance_buffer.as_ref() {
                gpu.queue.write_buffer(buf, 0, raw_bytes);
            }
            self.cached_instances_hash = h;
        }

        InstancedDrawList {
            batches,
            instances,
            instance_buffer: self.cached_instance_buffer.clone(),
            material_set,
            bind_group: self.cached_bind_group.clone(),
        }
    }

    pub fn draw_gbuffer(&self, pass: &mut wgpu::RenderPass<'_>, frame_bind: &wgpu::BindGroup, list: &InstancedDrawList) -> u32 {
        let Some(inst_bind) = list.bind_group.as_ref() else {
            return 0;
        };
        pass.set_bind_group(0, frame_bind, &[]);
        pass.set_bind_group(2, inst_bind, &[]);
        let mut draws = 0;
        for batch in &list.batches {
            let pipe = if batch.double_sided {
                &self.pipeline_double_sided
            } else {
                &self.pipeline_single_sided
            };
            pass.set_pipeline(pipe);
            pass.set_bind_group(1, &list.material_set.binds[batch.material_index as usize], &[]);
            pass.set_vertex_buffer(0, batch.mesh.vertex_buffer.slice(..));
            pass.set_index_buffer(batch.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(
                batch.first_index..batch.first_index + batch.index_count,
                0,
                batch.first_instance..batch.first_instance + batch.instance_count,
            );
            draws += 1;
        }
        draws
    }

    pub fn draw_shadow_cascade(&self, pass: &mut wgpu::RenderPass<'_>, shadow_pass_bind: &wgpu::BindGroup, list: &InstancedDrawList) -> u32 {
        let Some(inst_bind) = list.bind_group.as_ref() else {
            return 0;
        };
        pass.set_bind_group(0, shadow_pass_bind, &[]);
        pass.set_bind_group(2, inst_bind, &[]);
        let mut draws = 0;
        for batch in &list.batches {
            let pipe = if batch.alpha_mask {
                &self.shadow_masked_pipeline
            } else {
                &self.shadow_pipeline
            };
            pass.set_pipeline(pipe);
            pass.set_bind_group(1, &list.material_set.binds[batch.material_index as usize], &[]);
            pass.set_vertex_buffer(0, batch.mesh.vertex_buffer.slice(..));
            pass.set_index_buffer(batch.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(
                batch.first_index..batch.first_index + batch.index_count,
                0,
                batch.first_instance..batch.first_instance + batch.instance_count,
            );
            draws += 1;
        }
        draws
    }

    /// Atualiza as cascatas CSM do mapa de sombra já limpo/desenhado pela cena estática (LoadOp::Load).
    pub fn render_shadows(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        shadow_map: &crate::shadow::ShadowMap,
        frame: Option<&ShadowFrame>,
        list: &InstancedDrawList,
        cascade_mask: u32,
    ) -> u32 {
        if list.batches.is_empty() {
            return 0;
        }
        let Some(frame) = frame else {
            return 0;
        };
        let mut draws = 0;
        for (index, _cascade) in frame.cascades.iter().enumerate() {
            if index < 32 && (cascade_mask & (1_u32 << index)) == 0 {
                continue;
            }
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("shadows-csm-instanced"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: shadow_map.layer_view(index),
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            draws += self.draw_shadow_cascade(&mut pass, shadow_map.pass_bind(index), list);
        }
        draws
    }
}

/// Seleção de LOD (`0`, `1` ou `2`) com histerese de `VEGETATION_LOD_HYSTERESIS_M` escalada por `dist_scale`.
#[must_use]
pub fn select_lod_with_hysteresis_scaled(distance_m: f32, prev_lod: u8, dist_scale: f32) -> u8 {
    let s = dist_scale.max(0.25);
    let d1 = VEGETATION_LOD1_DIST_M * s;
    let d2 = VEGETATION_LOD2_DIST_M * s;
    let h = VEGETATION_LOD_HYSTERESIS_M * s;
    match prev_lod {
        0 => {
            if distance_m > d2 + h {
                2
            } else if distance_m > d1 + h {
                1
            } else {
                0
            }
        }
        1 => {
            if distance_m < d1 - h {
                0
            } else if distance_m > d2 + h {
                2
            } else {
                1
            }
        }
        _ => {
            if distance_m < d1 - h {
                0
            } else if distance_m < d2 - h {
                1
            } else {
                2
            }
        }
    }
}

/// Seleção de LOD (`0`, `1` ou `2`) com histerese de `VEGETATION_LOD_HYSTERESIS_M` para evitar saltos.
#[must_use]
pub fn select_lod_with_hysteresis(distance_m: f32, prev_lod: u8) -> u8 {
    select_lod_with_hysteresis_scaled(distance_m, prev_lod, 1.0)
}

fn upload_local_mesh(gpu: &GpuContext, mesh: &SceneMesh) -> LocalAssetMesh {
    let vertex_count = mesh.positions.len() / 3;
    let has_uvs = mesh.uvs.len() >= vertex_count * 2;
    let has_weights = mesh.wind_weights.len() >= vertex_count * 4;
    let mut min_z = f32::INFINITY;
    let mut max_z = f32::NEG_INFINITY;
    let mut max_r = 0.25_f32;
    if !has_weights {
        for i in 0..vertex_count {
            let x = mesh.positions[i * 3];
            let y = mesh.positions[i * 3 + 1];
            let z = mesh.positions[i * 3 + 2];
            min_z = min_z.min(z);
            max_z = max_z.max(z);
            max_r = max_r.max((x * x + y * y).sqrt());
        }
    }
    let h_span = (max_z - min_z).max(0.15);
    let mut vertices = Vec::with_capacity(vertex_count);
    for i in 0..vertex_count {
        let position = [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]];
        let normal = if mesh.normals.len() >= (i + 1) * 3 {
            [mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2]]
        } else {
            [0.0, 0.0, 1.0]
        };
        let uv = if has_uvs { [mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]] } else { [0.0, 0.0] };
        let wind_weights = if has_weights {
            [
                mesh.wind_weights[i * 4],
                mesh.wind_weights[i * 4 + 1],
                mesh.wind_weights[i * 4 + 2],
                mesh.wind_weights[i * 4 + 3],
            ]
        } else {
            let h_norm = ((position[2] - min_z) / h_span).clamp(0.0, 1.0);
            let r_norm = ((position[0] * position[0] + position[1] * position[1]).sqrt() / max_r).clamp(0.0, 1.0);
            let trunk_w = h_norm * h_norm * 0.85;
            let branch_w = h_norm * r_norm * 0.75;
            let leaf_w = h_norm * r_norm;
            [trunk_w, branch_w, leaf_w, h_norm]
        };
        vertices.push(InstancedVertex {
            position,
            normal,
            uv,
            wind_weights,
        });
    }
    let points: Vec<Vec3> = vertices.iter().map(|v| Vec3::new(v.position[0], v.position[1], v.position[2])).collect();
    let bounds = Mat4::bounds_of_points(&points).unwrap_or([0.0; 6]);
    let vertex_bytes = bytemuck::cast_slice(&vertices);
    let index_bytes = bytemuck::cast_slice(&mesh.indices);
    let vertex_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("hestia.instanced.vertices"),
        contents: vertex_bytes,
        usage: wgpu::BufferUsages::VERTEX,
    });
    let index_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("hestia.instanced.indices"),
        contents: index_bytes,
        usage: wgpu::BufferUsages::INDEX,
    });
    LocalAssetMesh {
        gpu: Arc::new(GpuMesh {
            vertex_buffer,
            index_buffer,
            index_count: mesh.indices.len() as u32,
            bounds,
            bytes: (vertex_bytes.len() + index_bytes.len()) as u64,
        }),
        groups: mesh.groups.clone(),
        has_uvs,
    }
}

fn transform_bounds(local: [f32; 6], model: &Mat4) -> [f32; 6] {
    let xs = [local[0], local[3]];
    let ys = [local[1], local[4]];
    let zs = [local[2], local[5]];
    let mut lo = [f32::INFINITY; 3];
    let mut hi = [f32::NEG_INFINITY; 3];
    for &x in &xs {
        for &y in &ys {
            for &z in &zs {
                let p = model.transform_point(Vec3::new(x, y, z));
                lo[0] = lo[0].min(p.x);
                lo[1] = lo[1].min(p.y);
                lo[2] = lo[2].min(p.z);
                hi[0] = hi[0].max(p.x);
                hi[1] = hi[1].max(p.y);
                hi[2] = hi[2].max(p.z);
            }
        }
    }
    [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]]
}

fn cols_from_mat4(m: &Mat4) -> [[f32; 4]; 4] {
    let a = m.0;
    [
        [a[0], a[1], a[2], a[3]],
        [a[4], a[5], a[6], a[7]],
        [a[8], a[9], a[10], a[11]],
        [a[12], a[13], a[14], a[15]],
    ]
}

fn normal_matrix_cols(m: &Mat4) -> [[f32; 4]; 4] {
    let inv = m.inverse().unwrap_or(Mat4::IDENTITY).0;
    // Transposta da submatriz 3x3 inversa
    [
        [inv[0], inv[4], inv[8], 0.0],
        [inv[1], inv[5], inv[9], 0.0],
        [inv[2], inv[6], inv[10], 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ]
}

/// Avalia exatamente o deslocamento de vento hierárquico em 3 níveis (espelho de `apply_wind_local` WGSL).
#[must_use]
pub fn eval_wind_local_cpu(pos: [f32; 3], weights: [f32; 4], inst: &InstanceGpu, w: [f32; 4]) -> [f32; 3] {
    let strength = w[2] * inst.extra[0] * inst.wind_flags[2];
    if strength <= 1e-4 {
        return pos;
    }
    let h = ((pos[2] - inst.extra[1]) * inst.extra[2]).clamp(0.0, 1.0);
    let trunk_w = weights[0];
    let branch_w = weights[1];
    let leaf_w = weights[2];
    if h <= 0.01 && trunk_w <= 1e-4 && branch_w <= 1e-4 && leaf_w <= 1e-4 {
        return pos;
    }

    let t = w[3];
    let phase = inst.tint_phase[3] * std::f32::consts::TAU;
    let dir = [w[0], w[1]];
    let perp = [-dir[1], dir[0]];

    let wx = inst.model[3][0] + pos[0];
    let wy = inst.model[3][1] + pos[1];
    let along = wx * dir[0] + wy * dir[1];
    let cross_v = wx * perp[0] + wy * perp[1];
    let gust = 0.72 + 0.28 * (along * 0.14 - t * 0.95 + (cross_v * 0.09 + t * 0.42).sin() * 0.8).sin();

    let lean_mag = (strength * strength * 0.14).min(0.55) * gust;
    let trunk_osc = (t * 0.85 + phase).sin() * 0.045 * strength * gust;
    let trunk_along = (lean_mag + trunk_osc) * trunk_w;

    if inst.wind_flags[1] > 0.5 {
        let lod2_along = lean_mag * (trunk_w + 0.55 * branch_w) + trunk_osc * (trunk_w + 0.35 * branch_w);
        let dz = -0.35 * (lod2_along * lod2_along) / h.max(0.25);
        return [pos[0] + dir[0] * lod2_along, pos[1] + dir[1] * lod2_along, pos[2] + dz];
    }

    let branch_phase = phase + pos[0] * 1.15 + pos[1] * 0.95;
    let is_palm = if inst.wind_flags[0] >= 0.5 { 1.0_f32 } else { 0.0 };
    let palm_fold = is_palm * (strength * 0.55).clamp(0.0, 0.85) * 0.16 * branch_w;
    let branch_osc = (t * 2.1 + branch_phase).sin() * 0.032 * strength * gust * branch_w;
    let branch_perp = (t * 1.75 + branch_phase * 1.3).cos() * 0.020 * strength * gust * branch_w;

    let leaf_phase = phase + pos[0] * 4.3 + pos[1] * 3.7 + pos[2] * 2.5;
    let leaf_flutter = (t * 5.2 + leaf_phase).sin() * 0.018 * strength * gust * leaf_w;
    let leaf_lift = (t * 4.7 + leaf_phase * 1.17).cos() * 0.008 * strength * leaf_w;

    let total_along = trunk_along + branch_osc + palm_fold + 0.35 * lean_mag * branch_w;
    let total_perp = branch_perp + leaf_flutter;
    let dx = dir[0] * total_along + perp[0] * total_perp;
    let dy = dir[1] * total_along + perp[1] * total_perp;
    let horiz2 = dx * dx + dy * dy;
    let palm_droop = -is_palm * (strength * 0.45).clamp(0.0, 0.6) * 0.08 * branch_w;
    let dz = -0.35 * horiz2 / h.max(0.25) + leaf_lift + palm_droop;
    [pos[0] + dx, pos[1] + dy, pos[2] + dz]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lod_hysteresis_evita_oscilacao_na_fronteira() {
        assert_eq!(select_lod_with_hysteresis(5.0, 0), 0);
        assert_eq!(select_lod_with_hysteresis(12.5, 0), 0);
        assert_eq!(select_lod_with_hysteresis(14.0, 0), 1);
        assert_eq!(select_lod_with_hysteresis(11.5, 1), 1);
        assert_eq!(select_lod_with_hysteresis(10.0, 1), 0);
        assert_eq!(select_lod_with_hysteresis(34.0, 1), 2);
        assert_eq!(select_lod_with_hysteresis(31.0, 2), 2);
        assert_eq!(select_lod_with_hysteresis(29.0, 2), 1);
    }

    #[test]
    fn lod_escala_video_e_orcamento_ilimitado_evitam_troca_proxima() {
        assert_eq!(select_lod_with_hysteresis_scaled(11.0, 0, 1.0), 0);
        assert_eq!(select_lod_with_hysteresis_scaled(13.6, 0, 1.0), 1);
        assert_eq!(select_lod_with_hysteresis_scaled(30.0, 1, 1.0), 1);
        assert_eq!(select_lod_with_hysteresis_scaled(34.0, 1, 1.0), 2);
        assert_eq!(select_lod_with_hysteresis_scaled(13.0, 0, 2.5), 0);
        assert_eq!(select_lod_with_hysteresis_scaled(25.0, 0, 2.5), 0);
        assert_eq!(select_lod_with_hysteresis_scaled(34.0, 0, 2.5), 1);
        assert_eq!(select_lod_with_hysteresis_scaled(85.0, 1, 2.5), 2);

        let mut cands = [
            LodBudgetCandidate {
                cache_idx: 0,
                dist: 8.0,
                lod0_tris: 900_000,
                has_lod1: true,
                was_budget_promoted: false,
                chosen_lod: 0,
                now_budget_promoted: false,
            },
            LodBudgetCandidate {
                cache_idx: 1,
                dist: 10.0,
                lod0_tris: 900_000,
                has_lod1: true,
                was_budget_promoted: false,
                chosen_lod: 0,
                now_budget_promoted: false,
            },
        ];
        apply_near_tri_budget(&mut cands, u32::MAX);
        assert_eq!(cands[0].chosen_lod, 0);
        assert_eq!(cands[1].chosen_lod, 0);
        apply_near_tri_budget(&mut cands, 1_200_000);
        assert_eq!(cands[0].chosen_lod, 0);
        assert_eq!(cands[1].chosen_lod, 1);
    }

    #[test]
    fn validacao_naga_dos_shaders_instanciados() {
        for (nome, src) in [("gbuffer_instanced", GBUFFER_INSTANCED_SHADER), ("shadow_instanced", SHADOW_INSTANCED_SHADER)] {
            let module = wgpu::naga::front::wgsl::parse_str(src).unwrap_or_else(|e| panic!("{nome}: {}", e.emit_to_string(src)));
            let mut validator = wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::empty());
            validator.validate(&module).unwrap_or_else(|e| panic!("{nome} valid: {e}"));
        }
    }

    fn sample_instance(wx: f32, wy: f32, is_palm: bool, lod2: bool) -> InstanceGpu {
        InstanceGpu {
            model: [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [wx, wy, 0.0, 1.0]],
            normal_mat: [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]],
            tint_phase: [1.0, 1.0, 1.0, 0.25],
            extra: [1.0, 0.0, 0.1, 0.0],
            wind_flags: [if is_palm { 1.0 } else { 0.0 }, if lod2 { 1.0 } else { 0.0 }, 1.0, 0.0],
        }
    }

    #[test]
    fn vento_zero_produz_deslocamento_exatamente_nulo() {
        let inst = sample_instance(2.0, 3.0, false, false);
        let pos = [1.4, -0.8, 7.5];
        let weights = [0.65, 0.80, 1.0, 0.75];
        let out = eval_wind_local_cpu(pos, weights, &inst, [1.0, 0.0, 0.0, 12.34]);
        assert_eq!(out, pos);
    }

    #[test]
    fn vento_e_deterministico_para_o_mesmo_tempo() {
        let inst = sample_instance(4.0, -1.5, false, false);
        let pos = [1.2, 0.9, 6.0];
        let weights = [0.55, 0.75, 0.95, 0.60];
        let wind_a = [0.8, 0.6, 1.1, 3.75];
        let wind_b = [0.8, 0.6, 1.1, 3.75];
        let wind_c = [0.8, 0.6, 1.1, 4.40];
        assert_eq!(
            eval_wind_local_cpu(pos, weights, &inst, wind_a),
            eval_wind_local_cpu(pos, weights, &inst, wind_b)
        );
        assert_ne!(
            eval_wind_local_cpu(pos, weights, &inst, wind_a),
            eval_wind_local_cpu(pos, weights, &inst, wind_c)
        );
    }

    #[test]
    fn vento_forte_gera_inclinacao_constante_e_rajadas_assincronas() {
        let inst_a = sample_instance(0.0, 0.0, false, false);
        let inst_b = sample_instance(12.0, 3.0, false, false);
        let pos = [0.0, 0.0, 8.0];
        let weights = [0.8, 0.6, 0.2, 0.8];
        // Em vento forte (+X), media temporal inclina para +X constantemente
        let mut sum_dx = 0.0_f32;
        for step in 0..16 {
            let t = step as f32 * 0.6;
            let p = eval_wind_local_cpu(pos, weights, &inst_a, [1.0, 0.0, 1.8, t]);
            sum_dx += p[0] - pos[0];
        }
        assert!(sum_dx / 16.0 > 0.15, "inclinacao media esperada em +X");
        // Plantas em locais diferentes nao balancam em sincronia perfeita
        let pa = eval_wind_local_cpu(pos, weights, &inst_a, [1.0, 0.0, 1.8, 2.5]);
        let pb = eval_wind_local_cpu(pos, weights, &inst_b, [1.0, 0.0, 1.8, 2.5]);
        assert!((pa[0] - pb[0]).abs() > 1e-3);
    }

    #[test]
    fn palmeira_fecha_copa_a_favor_do_vento_forte() {
        let tree = sample_instance(0.0, 0.0, false, false);
        let palm = sample_instance(0.0, 0.0, true, false);
        let pos = [3.5, 0.0, 15.0];
        let weights = [0.6, 0.9, 0.4, 0.85];
        let wind = [1.0, 0.0, 1.7, 1.2];
        let p_tree = eval_wind_local_cpu(pos, weights, &tree, wind);
        let p_palm = eval_wind_local_cpu(pos, weights, &palm, wind);
        assert!(p_palm[0] > p_tree[0], "palmeira deve dobrar frondes a favor do vento");
        assert!(p_palm[2] < p_tree[2], "frondes de palmeira descem ligeiramente sob vento forte");
    }

    #[test]
    fn orcamento_triangulos_proximos_promove_distantes_com_histerese() {
        let mut cands = vec![
            LodBudgetCandidate {
                cache_idx: 0,
                dist: 3.0,
                lod0_tris: 500,
                has_lod1: true,
                was_budget_promoted: false,
                chosen_lod: 0,
                now_budget_promoted: false,
            },
            LodBudgetCandidate {
                cache_idx: 1,
                dist: 6.0,
                lod0_tris: 500,
                has_lod1: true,
                was_budget_promoted: false,
                chosen_lod: 0,
                now_budget_promoted: false,
            },
            LodBudgetCandidate {
                cache_idx: 2,
                dist: 9.0,
                lod0_tris: 500,
                has_lod1: true,
                was_budget_promoted: false,
                chosen_lod: 0,
                now_budget_promoted: false,
            },
        ];
        // Orçamento de 1100 mantém as 2 mais próximas em LOD0 e promove a 3ª para LOD1.
        apply_near_tri_budget(&mut cands, 1100);
        assert_eq!(cands[0].chosen_lod, 0);
        assert_eq!(cands[1].chosen_lod, 0);
        assert_eq!(cands[2].chosen_lod, 1);
        assert!(cands[2].now_budget_promoted);

        // Com histerese (85% de 1100 = 935), mesmo com as 2 primeiras ocupando 1000, a 2ª ainda promove se já estava marcada.
        let mut hyst = vec![
            LodBudgetCandidate {
                cache_idx: 0,
                dist: 3.0,
                lod0_tris: 500,
                has_lod1: true,
                was_budget_promoted: false,
                chosen_lod: 0,
                now_budget_promoted: false,
            },
            LodBudgetCandidate {
                cache_idx: 1,
                dist: 6.0,
                lod0_tris: 500,
                has_lod1: true,
                was_budget_promoted: true,
                chosen_lod: 0,
                now_budget_promoted: false,
            },
        ];
        apply_near_tri_budget(&mut hyst, 1100);
        assert_eq!(hyst[0].chosen_lod, 0);
        assert_eq!(hyst[1].chosen_lod, 1);
    }

    #[test]
    fn classificacao_casca_ignora_folha_com_recorte_ou_subsuperficie() {
        let casca = SceneMaterial {
            id: "casca".to_owned(),
            name: None,
            color: "#716555".to_owned(),
            gloss: 0.22,
            opacity: 1.0,
            metalness: 0.0,
            alpha_mode: AlphaMode::Opaque,
            double_sided: false,
            normal_scale: 1.0,
            textures: vec![],
            texture_mapping: Default::default(),
            uv_source: render_core::scene::UvSource::Mesh,
            emissive: None,
            alpha_cutoff: None,
            clearcoat: 0.0,
            clearcoat_roughness: 0.0,
            subsurface: 0.0,
            sheen: None,
            anisotropy: None,
            height_scale: None,
            ior: None,
            optics: None,
        };
        assert!(is_bark_like_material(&casca));
        let mut folha = casca.clone();
        folha.alpha_mode = AlphaMode::Mask;
        folha.double_sided = true;
        folha.subsurface = 0.5;
        assert!(!is_bark_like_material(&folha));
    }

    use render_core::scene::{MaterialTexture, SceneEntity, TextureSlot};

    const BOUNDS: [f32; 6] = [-1.0, -1.0, 0.0, 1.0, 1.0, 2.0];

    fn grupo(material: &str) -> MeshGroup {
        MeshGroup {
            start: 0,
            count: 3,
            material_id: Some(material.to_owned()),
        }
    }

    fn planta(id: &str, mesh: &str) -> SceneEntity {
        let mut e = SceneEntity::new(id, "vegetation");
        e.mesh = Some(SceneMesh::shared(mesh));
        e
    }

    fn material(id: &str, textura: &str) -> SceneMaterial {
        let mut m: SceneMaterial = serde_json::from_value(serde_json::json!({ "id": id, "color": "#336633", "gloss": 0.2 })).expect("material");
        m.textures = vec![MaterialTexture {
            slot: TextureSlot::Color,
            texture_id: textura.to_owned(),
        }];
        m
    }

    fn cena() -> SceneSnapshot {
        let mut s: SceneSnapshot = serde_json::from_value(serde_json::json!({
            "contract": "render-scene/1.3",
            "projectId": "p", "projectName": "p", "revision": 1,
            "units": { "length": "m", "angle": "rad" },
            "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
            "sceneHash": { "algo": "sha256", "value": "0".repeat(64) },
            "camera": { "projection": "perspective", "position": { "x": 0, "y": -5, "z": 2 }, "target": { "x": 0, "y": 0, "z": 1 },
                        "up": { "x": 0, "y": 0, "z": 1 }, "fovY": 0.8, "near": 0.1, "far": 100 },
            "entities": [], "materials": [], "lights": [],
            "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } }
        }))
        .expect("cena");
        s.entities = vec![planta("v1", "ipe"), planta("v2", "ipe")];
        s.materials = vec![material("folha", "t_folha"), material("palha", "t_palha")];
        s
    }

    /// Chave do conjunto com duas espécies conhecidas (`ipe` usa `folha`; `jeriva` usa `palha`).
    fn chave(s: &SceneSnapshot, uploader: &MeshUploader, config: MaterialUploadConfig) -> u64 {
        let malhas: HashMap<&str, Vec<MeshGroup>> = [("ipe", vec![grupo("folha")]), ("jeriva", vec![grupo("palha")])].into();
        veg_material_set_key(&veg_material_plan(
            s,
            |h| malhas.get(h).map(|g| (g.as_slice(), BOUNDS)),
            config,
            |t| uploader.image_revision(t),
        ))
    }

    fn pixel(v: u8) -> crate::texture_cpu::CpuImage {
        crate::texture_cpu::CpuImage {
            width: 1,
            height: 1,
            rgba: vec![v; 4],
        }
    }

    #[test]
    fn editar_plantas_de_especie_presente_nao_refaz_materiais() {
        let mut s = cena();
        let up = MeshUploader::new();
        let cfg = MaterialUploadConfig::default();
        let base = chave(&s, &up, cfg);
        s.scene_hash = render_core::scene::SceneHash::sha256("f".repeat(64));
        s.revision += 1;
        s.entities[0].transform.0[12] += 1.2;
        assert_eq!(base, chave(&s, &up, cfg), "mover");
        s.entities.push(planta("v3", "ipe"));
        assert_eq!(base, chave(&s, &up, cfg), "inserir");
        s.entities.remove(0);
        assert_eq!(base, chave(&s, &up, cfg), "apagar");
        s.entities.push(SceneEntity::new("parede", "wall"));
        assert_eq!(base, chave(&s, &up, cfg), "editar parede");
        let mut noite = cfg;
        noite.emissive_scale = 7.0;
        assert_eq!(base, chave(&s, &up, noite), "hora do dia não alcança material sem emissivo");
    }

    #[test]
    fn primeira_planta_de_especie_nova_refaz_materiais() {
        let mut s = cena();
        let up = MeshUploader::new();
        let cfg = MaterialUploadConfig::default();
        let base = chave(&s, &up, cfg);
        s.entities.push(planta("j1", "jeriva"));
        assert_ne!(base, chave(&s, &up, cfg));
    }

    #[test]
    fn trocar_material_refaz_materiais() {
        let mut s = cena();
        let up = MeshUploader::new();
        let cfg = MaterialUploadConfig::default();
        let base = chave(&s, &up, cfg);
        type Muda = fn(&mut SceneSnapshot);
        let casos: [(&str, Muda); 6] = [
            ("cor", |s| s.materials[0].color = "#ff0000".to_owned()),
            ("subsuperfície", |s| s.materials[0].subsurface = 0.4),
            ("refração", |s| s.materials[0].ior = Some(1.3)),
            ("mapeamento", |s| s.materials[0].texture_mapping.scale_meters = 3.0),
            ("textura referenciada", |s| s.materials[0].textures[0].texture_id = "t_outra".to_owned()),
            ("vínculo da entidade", |s| s.entities[0].material_ids = vec!["palha".to_owned()]),
        ];
        for (nome, muda) in casos {
            let mut editada = s.clone();
            muda(&mut editada);
            assert_ne!(base, chave(&editada, &up, cfg), "{nome}");
        }
        s.materials[1].color = "#ff0000".to_owned();
        assert_eq!(base, chave(&s, &up, cfg), "material que nenhuma planta usa");
    }

    #[test]
    fn trocar_textura_ou_configuracao_refaz_materiais() {
        let s = cena();
        let mut up = MeshUploader::new();
        let cfg = MaterialUploadConfig::default();
        let sem_imagem = chave(&s, &up, cfg);
        up.register_image("t_folha", pixel(10));
        let carregada = chave(&s, &up, cfg);
        assert_ne!(sem_imagem, carregada, "textura carregada");
        up.register_image("t_folha", pixel(200));
        let trocada = chave(&s, &up, cfg);
        assert_ne!(carregada, trocada, "mesmo id, outros pixels, mesma contagem de imagens");
        up.unregister_image("t_folha");
        assert_ne!(trocada, chave(&s, &up, cfg), "textura removida");
        up.register_image("t_palha", pixel(1));
        let base = chave(&s, &up, cfg);
        let mut menor = cfg;
        menor.texture_max_side = 512;
        assert_ne!(base, chave(&s, &up, menor), "teto de textura");
    }

    #[test]
    fn chave_cache_vegetacao_muda_com_visibilidade_ou_transform() {
        let mut s = SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p".to_owned(),
            project_name: "p".to_owned(),
            revision: 1,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: render_core::scene::SceneHash::sha256("a".repeat(64)),
            entities: vec![render_core::scene::SceneEntity::new("v1", "vegetation")],
            materials: vec![],
            textures: vec![],
            lights: vec![],
            camera: Default::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides: Default::default(),
        };
        let empty = HashMap::new();
        let k1 = scene_veg_cache_key(&s, &empty);
        assert_eq!(k1, scene_veg_cache_key(&s, &empty));
        s.entities[0].visible = false;
        let k2 = scene_veg_cache_key(&s, &empty);
        assert_ne!(k1, k2);
    }
}
