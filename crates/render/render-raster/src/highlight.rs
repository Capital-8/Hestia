//! Passes GPU do destaque de material (conta-gotas): máscara dos grupos destacados + composição
//! de verde translúcido e contorno sobre o `ldr`. Regras de tempo e ids em [`crate::highlight_cpu`].
//!
//! Custo zero quando não há destaque: o grafo nem chama [`HighlightPass::record`].

use crate::gbuffer::GBUFFER_DEPTH_FORMAT;
use crate::pipeline::MaterialSet;
use crate::upload::{UploadedEntity, Vertex};

/// Formato da máscara (cobertura 0/1).
pub const MASK_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R8Unorm;
/// Espessura do contorno em pixels de tela.
pub const OUTLINE_PX: f32 = 2.6;

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct ComposeUniform {
    amounts: [f32; 4],
    color: [f32; 4],
    size: [f32; 4],
}

/// Pipelines e alvo de máscara do destaque.
pub struct HighlightPass {
    mask_pipeline: wgpu::RenderPipeline,
    depth_layout: wgpu::BindGroupLayout,
    compose_pipeline: wgpu::RenderPipeline,
    compose_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    mask: wgpu::Texture,
    mask_view: wgpu::TextureView,
    mask_size: (u32, u32),
}

fn mask_texture(device: &wgpu::Device, width: u32, height: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("hestia.highlight.mask"),
        size: wgpu::Extent3d {
            width: width.max(1),
            height: height.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: MASK_FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

impl HighlightPass {
    /// Cria os pipelines; `frame_layout` é o grupo 0 do GBuffer, `ldr_format` o formato do alvo final.
    #[must_use]
    pub fn new(device: &wgpu::Device, frame_layout: &wgpu::BindGroupLayout, ldr_format: wgpu::TextureFormat, width: u32, height: u32) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.highlight"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/highlight.wgsl").into()),
        });
        let depth_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.highlight.depth"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Depth,
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            }],
        });
        let mask_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.highlight.mask.layout"),
            bind_group_layouts: &[Some(frame_layout), Some(&depth_layout)],
            immediate_size: 0,
        });
        let mask_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.highlight.mask.pipeline"),
            layout: Some(&mask_layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_mask"),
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
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_mask"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState::from(MASK_FORMAT))],
            }),
            multiview_mask: None,
            cache: None,
        });
        let compose_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.highlight.compose"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<ComposeUniform>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let compose_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.highlight.compose.layout"),
            bind_group_layouts: &[Some(&compose_layout)],
            immediate_size: 0,
        });
        let compose_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.highlight.compose.pipeline"),
            layout: Some(&compose_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_compose"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_compose"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: ldr_format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.highlight.uniform"),
            size: std::mem::size_of::<ComposeUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (mask, mask_view) = mask_texture(device, width, height);
        let _ = GBUFFER_DEPTH_FORMAT;
        Self {
            mask_pipeline,
            depth_layout,
            compose_pipeline,
            compose_layout,
            uniform,
            mask,
            mask_view,
            mask_size: (width.max(1), height.max(1)),
        }
    }

    /// Recria a máscara quando a resolução de render muda.
    pub fn resize(&mut self, device: &wgpu::Device, width: u32, height: u32) {
        if self.mask_size == (width.max(1), height.max(1)) {
            return;
        }
        let (mask, view) = mask_texture(device, width, height);
        self.mask = mask;
        self.mask_view = view;
        self.mask_size = (width.max(1), height.max(1));
    }

    /// Grava máscara + composição. `highlighted[i]` diz se o material `i` entra no destaque.
    /// Devolve o número de draws da máscara (0 = nada visível a destacar; a composição é pulada).
    #[allow(clippy::too_many_arguments)]
    pub fn record(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        frame_bind: &wgpu::BindGroup,
        depth_view: &wgpu::TextureView,
        ldr_view: &wgpu::TextureView,
        ldr_size: (u32, u32),
        entities: &[UploadedEntity],
        set: &MaterialSet,
        highlighted: &[bool],
        fill_alpha: f32,
        outline_alpha: f32,
        rgb: [f32; 3],
    ) -> u32 {
        let any = entities.iter().any(|e| {
            e.draws.iter().any(|d| {
                highlighted.get(d.material as usize).copied().unwrap_or(false)
                    && !set.transparent.get(d.material as usize).copied().unwrap_or(false)
            })
        });
        if !any {
            return 0;
        }
        let depth_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.highlight.depth.bind"),
            layout: &self.depth_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(depth_view),
            }],
        });
        let mut draws = 0_u32;
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("highlight-mask"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.mask_view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.mask_pipeline);
            pass.set_bind_group(0, frame_bind, &[]);
            pass.set_bind_group(1, &depth_bind, &[]);
            for entity in entities {
                let mut bound = false;
                for draw in &entity.draws {
                    let material = draw.material as usize;
                    if !highlighted.get(material).copied().unwrap_or(false) || set.transparent.get(material).copied().unwrap_or(false) {
                        continue;
                    }
                    if !bound {
                        pass.set_vertex_buffer(0, entity.mesh.vertex_buffer.slice(..));
                        pass.set_index_buffer(entity.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        bound = true;
                    }
                    pass.draw_indexed(draw.first_index..draw.first_index + draw.index_count, 0, 0..1);
                    draws += 1;
                }
            }
        }
        let uniform = ComposeUniform {
            amounts: [fill_alpha, outline_alpha, OUTLINE_PX * (ldr_size.1 as f32 / 1080.0).max(1.0), 0.0],
            color: [rgb[0], rgb[1], rgb[2], 0.0],
            size: [ldr_size.0 as f32, ldr_size.1 as f32, self.mask_size.0 as f32, self.mask_size.1 as f32],
        };
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        let compose_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.highlight.compose.bind"),
            layout: &self.compose_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&self.mask_view),
                },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("highlight-compose"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: ldr_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.compose_pipeline);
        pass.set_bind_group(0, &compose_bind, &[]);
        pass.draw(0..3, 0..1);
        draws
    }
}
