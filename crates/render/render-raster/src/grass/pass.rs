//! Passe de GPU do gramado (GBuffer): um desenho por sequência de blocos visíveis.

use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use super::cache::GrassFieldCache;
use super::field::{assemble, Block, Field, Range};
use super::{
    GRASS_FADE_START_M, GRASS_FOLIAGE_SUBSURFACE, GRASS_GROUND_SHADE, GRASS_MAX_RADIUS_M, GRASS_REBUILD_MOVE_M, GRASS_SHADER,
    MAX_GRASS_BLADES_GPU,
};
use crate::culling::Frustum;
use crate::gbuffer::{GBUFFER_COLOR_FORMATS, GBUFFER_DEPTH_FORMAT};
use crate::gpu::GpuContext;

/// Uniforme do passe de gramado (`80` bytes, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GrassUniformGpu {
    pub wind: [f32; 4],
    pub prev_wind: [f32; 4],
    pub fade: [f32; 4],
    /// `x` = fim da grama, `y` = rugosidade, `z` = translucidez, `w` = cor do chão sob a grama.
    pub misc: [f32; 4],
    /// `x` = intensidade de rajada (`0..1`), `y` = período de loop (`s`, `0` = contínuo), `zw` = reservado.
    pub wind_extra: [f32; 4],
}

/// Estado persistente do gramado na GPU (reconstruído sob demanda quando cena ou câmera mudam).
pub struct GrassGpuState {
    pub scene_key: u64,
    pub built_cam: [f32; 3],
    pub blade_count: u32,
    pub blade_buffer: wgpu::Buffer,
    pub bind_group: wgpu::BindGroup,
    pub avg_roughness: f32,
    /// Faixas por bloco, para desenhar só o que está à vista.
    ranges: Vec<Range>,
    /// Blocos já gerados, reaproveitados quando a câmera anda.
    chunks: HashMap<(i32, i32), Block>,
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
    pub fn ensure_state(&self, gpu: &GpuContext, cache: &GrassFieldCache, camera_pos: [f32; 3], prev: Option<GrassGpuState>) -> Option<GrassGpuState> {
        if !cache.any_enabled {
            return None;
        }
        let mut chunks = HashMap::new();
        if let Some(st) = prev {
            if st.scene_key == cache.scene_key {
                let dx = st.built_cam[0] - camera_pos[0];
                let dy = st.built_cam[1] - camera_pos[1];
                let dz = st.built_cam[2] - camera_pos[2];
                if dx * dx + dy * dy + dz * dz < GRASS_REBUILD_MOVE_M * GRASS_REBUILD_MOVE_M {
                    return Some(st);
                }
                chunks = st.chunks;
            }
        }
        let Field { tufts: blades, ranges } = assemble(cache, camera_pos, &mut chunks, MAX_GRASS_BLADES_GPU);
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
            ranges,
            chunks,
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
        frustum: Option<&Frustum>,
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
            misc: [GRASS_MAX_RADIUS_M, state.avg_roughness, GRASS_FOLIAGE_SUBSURFACE, GRASS_GROUND_SHADE],
            wind_extra,
        };
        queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(&uni));
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, frame_bind, &[]);
        pass.set_bind_group(1, &state.bind_group, &[]);
        // Blocos vizinhos na memória e à vista viram um desenho só.
        let desenhar = |pass: &mut wgpu::RenderPass<'_>, (folhas, a, b): (u32, u32, u32)| pass.draw(0..folhas * 9, a..b);
        let mut aberto: Option<(u32, u32, u32)> = None;
        for &(folhas, first, count, caixa) in &state.ranges {
            if frustum.is_some_and(|f| !f.intersects_aabb(caixa)) {
                continue;
            }
            match aberto {
                Some((t, a, b)) if t == folhas && b == first => aberto = Some((t, a, first + count)),
                _ => {
                    if let Some(anterior) = aberto.replace((folhas, first, first + count)) {
                        desenhar(pass, anterior);
                    }
                }
            }
        }
        if let Some(ultimo) = aberto {
            desenhar(pass, ultimo);
        }
    }
}
