//! Instanciamento GPU de vegetação (árvores, palmeiras, arbustos, forrações, trepadeiras),
//! seleção automática de LOD com histerese e vento suave na ponta das folhas.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::scene::{MeshGroup, SceneMesh, SceneSnapshot};
use render_core::{
    collect_lod_map, is_vegetation_asset_kind, is_vegetation_entity_kind, parse_vegetation_instance_meta, Mat4, Vec3,
};
use wgpu::util::DeviceExt;

use crate::culling::Frustum;
use crate::gbuffer::{GBUFFER_COLOR_FORMATS, GBUFFER_DEPTH_FORMAT};
use crate::gpu::GpuContext;
use crate::material::{MaterialEntry, MaterialGpu, MaterialUploadConfig};
use crate::pipeline::{MaterialSet, RasterPipelines};
use crate::shadow::{ShadowFrame, SHADOW_DEPTH_FORMAT};
use crate::upload::{srgb_to_linear, world_extents, GpuMesh, MeshUploader, Vertex};

// spec: vegetação 0.3.0 §1 — distância máxima de troca para LOD1 (m).
pub const VEGETATION_LOD1_DIST_M: f32 = 12.0;
// spec: vegetação 0.3.0 §1 — distância máxima de troca para LOD2 (m).
pub const VEGETATION_LOD2_DIST_M: f32 = 32.0;
// spec: vegetação 0.3.0 §1 — banda de histerese na troca de LOD (m) para evitar salto/cintilação.
pub const VEGETATION_LOD_HYSTERESIS_M: f32 = 1.5;

pub const GBUFFER_INSTANCED_SHADER: &str = include_str!("shaders/gbuffer_instanced.wgsl");
pub const SHADOW_INSTANCED_SHADER: &str = include_str!("shaders/shadow_instanced.wgsl");

/// Uniform de vento para desenho instanciado (`32` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct InstancedWindUniform {
    pub wind: [f32; 4],
    pub prev_wind: [f32; 4],
}

impl Default for InstancedWindUniform {
    fn default() -> Self {
        Self {
            wind: [1.0, 0.0, 0.0, 0.0],
            prev_wind: [1.0, 0.0, 0.0, 0.0],
        }
    }
}

/// Dados por instância no storage buffer GPU (`160` bytes, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct InstanceGpu {
    pub model: [[f32; 4]; 4],
    pub normal_mat: [[f32; 4]; 4],
    /// `rgb` = tint linear por instância; `w` = fase de vento `0..1`.
    pub tint_phase: [f32; 4],
    /// `x` = amplitude de vento; `y` = `min_z` local; `z` = `1 / altura`; `w` = índice do material.
    pub extra: [f32; 4],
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
    pub material_set: MaterialSet,
    pub bind_group: Option<wgpu::BindGroup>,
}

/// Cache de malhas locais de vegetação + seleção de LOD com histerese por id de entidade.
pub struct InstancedRenderer {
    meshes: HashMap<String, LocalAssetMesh>,
    lod_state: HashMap<String, u8>,
    pipeline_double_sided: wgpu::RenderPipeline,
    pipeline_single_sided: wgpu::RenderPipeline,
    shadow_pipeline: wgpu::RenderPipeline,
    shadow_masked_pipeline: wgpu::RenderPipeline,
    wind_layout: wgpu::BindGroupLayout,
    wind_buffer: wgpu::Buffer,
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
                    buffers: &[Some(Vertex::layout())],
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
            bind_group_layouts: &[
                Some(&pipelines.shadow_pass_layout),
                Some(&pipelines.material_layout),
                Some(&wind_layout),
            ],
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
                    buffers: &[Some(Vertex::layout())],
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
            pipeline_double_sided,
            pipeline_single_sided,
            shadow_pipeline,
            shadow_masked_pipeline,
            wind_layout,
            wind_buffer,
        }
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

        let lod_map = collect_lod_map(scene);
        let mut materials = vec![MaterialEntry::plain(MaterialGpu::neutral(), false)];
        let mut mat_index_by_id: HashMap<String, u32> = HashMap::new();

        // Agrupa instâncias visíveis por (mesh_hash, group_idx)
        #[derive(Hash, PartialEq, Eq)]
        struct BatchKey {
            mesh_hash: String,
            group_idx: usize,
        }
        let mut grouped: HashMap<BatchKey, (Arc<GpuMesh>, u32, u32, u32, bool, bool, Vec<InstanceGpu>)> = HashMap::new();
        let mut active_ids = HashSet::new();

        for entity in &scene.entities {
            if !entity.visible || !is_vegetation_entity_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = &entity.mesh else { continue };
            let Some(base_asset) = self.meshes.get(&mesh.hash) else {
                continue;
            };
            let world_bounds = transform_bounds(base_asset.gpu.bounds, &entity.transform);
            if !frustum.intersects_aabb(world_bounds) {
                continue;
            }
            active_ids.insert(entity.id.clone());

            let center = Vec3::new(
                0.5 * (world_bounds[0] + world_bounds[3]),
                0.5 * (world_bounds[1] + world_bounds[4]),
                0.5 * (world_bounds[2] + world_bounds[5]),
            );
            let dist = (center - camera_pos).length();
            let prev_lod = self.lod_state.get(&entity.id).copied().unwrap_or(0);
            let chosen_lod = select_lod_with_hysteresis(dist, prev_lod);
            self.lod_state.insert(entity.id.clone(), chosen_lod);

            let chosen_hash = match chosen_lod {
                2 => lod_map
                    .get(&mesh.hash)
                    .and_then(|r| r.lod2_hash.as_ref())
                    .filter(|h| self.meshes.contains_key(h.as_str()))
                    .or_else(|| {
                        lod_map
                            .get(&mesh.hash)
                            .and_then(|r| r.lod1_hash.as_ref())
                            .filter(|h| self.meshes.contains_key(h.as_str()))
                    })
                    .unwrap_or(&mesh.hash),
                1 => lod_map
                    .get(&mesh.hash)
                    .and_then(|r| r.lod1_hash.as_ref())
                    .filter(|h| self.meshes.contains_key(h.as_str()))
                    .unwrap_or(&mesh.hash),
                _ => &mesh.hash,
            };

            let Some(asset) = self.meshes.get(chosen_hash) else {
                continue;
            };

            let meta = parse_vegetation_instance_meta(entity.name.as_deref());
            let tint_lin = [
                srgb_to_linear(meta.tint_srgb[0]),
                srgb_to_linear(meta.tint_srgb[1]),
                srgb_to_linear(meta.tint_srgb[2]),
            ];
            let normal_mat = normal_matrix_cols(&entity.transform);
            let model_cols = cols_from_mat4(&entity.transform);
            let min_z = asset.gpu.bounds[2];
            let height = (asset.gpu.bounds[5] - asset.gpu.bounds[2]).max(0.15);

            let fallback_mat_id = entity
                .material_ids
                .first()
                .map(String::as_str)
                .or_else(|| asset.groups.first().and_then(|g| g.material_id.as_deref()));

            let groups: Vec<(usize, u32, u32, Option<&str>)> = if asset.groups.is_empty() {
                vec![(0, 0, asset.gpu.index_count, fallback_mat_id)]
            } else {
                asset
                    .groups
                    .iter()
                    .enumerate()
                    .filter(|(_, g)| g.count > 0)
                    .map(|(gi, g)| (gi, g.start, g.count, g.material_id.as_deref().or(fallback_mat_id)))
                    .collect()
            };

            let extents = world_extents(asset.gpu.bounds);
            for (gi, first_index, index_count, mat_id_opt) in groups {
                let mat_idx = match mat_id_opt {
                    Some(mat_id) => {
                        if let Some(&idx) = mat_index_by_id.get(mat_id) {
                            idx
                        } else if let Some(mat) = scene.materials.iter().find(|m| m.id == mat_id) {
                            let entry = uploader.material_entry(gpu, mat, config, extents);
                            let idx = materials.len() as u32;
                            materials.push(entry);
                            mat_index_by_id.insert(mat_id.to_owned(), idx);
                            idx
                        } else {
                            0
                        }
                    }
                    None => 0,
                };
                let entry_ref = &materials[mat_idx as usize];
                if entry_ref.transparent {
                    continue;
                }
                let double_sided = entry_ref.double_sided;
                let alpha_mask = entry_ref.gpu.flags[0] == 1;
                let inst_gpu = InstanceGpu {
                    model: model_cols,
                    normal_mat,
                    tint_phase: [tint_lin[0], tint_lin[1], tint_lin[2], meta.wind_phase],
                    extra: [meta.wind_amp, min_z, 1.0 / height, mat_idx as f32],
                };
                let key = BatchKey {
                    mesh_hash: chosen_hash.clone(),
                    group_idx: gi,
                };
                grouped
                    .entry(key)
                    .or_insert_with(|| (Arc::clone(&asset.gpu), first_index, index_count, mat_idx, double_sided, alpha_mask, Vec::new()))
                    .6
                    .push(inst_gpu);
            }
        }
        self.lod_state.retain(|id, _| active_ids.contains(id));

        let material_set = pipelines.material_set(gpu, &materials);
        let mut keys: Vec<BatchKey> = grouped.keys().map(|k| BatchKey { mesh_hash: k.mesh_hash.clone(), group_idx: k.group_idx }).collect();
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

        let instance_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.instanced.instances"),
            contents: bytemuck::cast_slice(&instances),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let bind_group = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.instanced.bind"),
            layout: &self.wind_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.wind_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: instance_buffer.as_entire_binding(),
                },
            ],
        });

        InstancedDrawList {
            batches,
            instances,
            instance_buffer: Some(instance_buffer),
            material_set,
            bind_group: Some(bind_group),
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

    pub fn draw_shadow_cascade(
        &self,
        pass: &mut wgpu::RenderPass<'_>,
        shadow_pass_bind: &wgpu::BindGroup,
        list: &InstancedDrawList,
    ) -> u32 {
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

/// Seleção de LOD (`0`, `1` ou `2`) com histerese de `VEGETATION_LOD_HYSTERESIS_M` para evitar saltos.
#[must_use]
pub fn select_lod_with_hysteresis(distance_m: f32, prev_lod: u8) -> u8 {
    let h = VEGETATION_LOD_HYSTERESIS_M;
    match prev_lod {
        0 => {
            if distance_m > VEGETATION_LOD2_DIST_M + h {
                2
            } else if distance_m > VEGETATION_LOD1_DIST_M + h {
                1
            } else {
                0
            }
        }
        1 => {
            if distance_m < VEGETATION_LOD1_DIST_M - h {
                0
            } else if distance_m > VEGETATION_LOD2_DIST_M + h {
                2
            } else {
                1
            }
        }
        _ => {
            if distance_m < VEGETATION_LOD1_DIST_M - h {
                0
            } else if distance_m < VEGETATION_LOD2_DIST_M - h {
                1
            } else {
                2
            }
        }
    }
}

fn upload_local_mesh(gpu: &GpuContext, mesh: &SceneMesh) -> LocalAssetMesh {
    let vertex_count = mesh.positions.len() / 3;
    let has_uvs = mesh.uvs.len() >= vertex_count * 2;
    let mut vertices = Vec::with_capacity(vertex_count);
    for i in 0..vertex_count {
        let position = [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]];
        let normal = if mesh.normals.len() >= (i + 1) * 3 {
            [mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2]]
        } else {
            [0.0, 0.0, 1.0]
        };
        let uv = if has_uvs { [mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]] } else { [0.0, 0.0] };
        vertices.push(Vertex { position, normal, uv });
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
    fn validacao_naga_dos_shaders_instanciados() {
        for (nome, src) in [("gbuffer_instanced", GBUFFER_INSTANCED_SHADER), ("shadow_instanced", SHADOW_INSTANCED_SHADER)] {
            let module = wgpu::naga::front::wgsl::parse_str(src).unwrap_or_else(|e| panic!("{nome}: {}", e.emit_to_string(src)));
            let mut validator = wgpu::naga::valid::Validator::new(
                wgpu::naga::valid::ValidationFlags::all(),
                wgpu::naga::valid::Capabilities::empty(),
            );
            validator.validate(&module).unwrap_or_else(|e| panic!("{nome} valid: {e}"));
        }
    }
}
