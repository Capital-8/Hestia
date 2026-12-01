//! Passe `taa` (F4.5) e upscaler temporal estilo FSR 2 (`G-upscale`).
//!
//! Lê a cor HDR do frame (depois da luz direta e do ambiente), a velocidade e a profundidade do
//! GBuffer, e o histórico em resolução de saída. Dois alvos `Rgba16Float` em ping-pong guardam
//! `(cor, profundidade linear)`: a cor é o histórico temporal puro (o RCAS leve roda direto no
//! `tonemap` para evitar custo de passada extra e manter zero realimentação).
//! Espelhos em CPU: [`crate::taa_cpu`] e [`crate::upscale_cpu`].

use render_raster::{FrameTargets, GpuContext, HDR_FORMAT};
use wgpu::util::DeviceExt;

use crate::params::TaaParams;

pub const TAA_SHADER: &str = include_str!("shaders/taa.wgsl");

/// Pipeline, uniform e histórico ping-pong do TAA/upscaler.
pub struct TaaPass {
    device: wgpu::Device,
    pipeline: wgpu::RenderPipeline,
    texture_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    sampler: wgpu::Sampler,
    /// `gbuffer.velocity` e `gbuffer.depth` do frame (resolução de render).
    velocity: wgpu::TextureView,
    depth: wgpu::TextureView,
    /// Históricos na resolução de saída (`display_width × display_height`).
    history: [wgpu::TextureView; 2],
    display_width: u32,
    display_height: u32,
    /// `texture_binds[r]` lê a cor de entrada, `history[r]` e o G-buffer.
    texture_binds: [wgpu::BindGroup; 2],
    /// Índice do histórico mais recente (saída do último `render`).
    newest: usize,
}

impl TaaPass {
    /// Cria o passe com históricos no tamanho de `targets` (uso padrão 1:1).
    #[must_use]
    pub fn new(gpu: &mut GpuContext, targets: &FrameTargets) -> Self {
        Self::new_with_display(gpu, targets, targets.width, targets.height)
    }

    /// Cria o passe com históricos na resolução de saída `(display_width, display_height)` e
    /// entrada ligada a `targets`.
    #[must_use]
    pub fn new_with_display(gpu: &mut GpuContext, targets: &FrameTargets, display_width: u32, display_height: u32) -> Self {
        let display_width = display_width.max(1);
        let display_height = display_height.max(1);
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.taa"),
            source: wgpu::ShaderSource::Wgsl(TAA_SHADER.into()),
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.taa.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<TaaParams>() as u64),
                },
                count: None,
            }],
        });
        let float_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.taa.texture"),
            entries: &[
                float_entry(0),
                float_entry(1),
                float_entry(2),
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.taa.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&texture_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.taa.pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_taa"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_taa"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState::from(HDR_FORMAT))],
            }),
            multiview_mask: None,
            cache: None,
        });
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.taa.params"),
            contents: bytemuck::bytes_of(&TaaParams::new(display_width, display_height, (0.0, 1.0), true, [[0.0; 4]; 4])),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.taa.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.taa.history"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let history = [
            history_target(gpu, display_width, display_height),
            history_target(gpu, display_width, display_height),
        ];
        let texture_binds = [
            texture_bind(
                &gpu.device,
                &texture_layout,
                &sampler,
                &targets.hdr.view,
                &targets.gbuffer_velocity.view,
                &targets.gbuffer_depth_view,
                &history[0],
            ),
            texture_bind(
                &gpu.device,
                &texture_layout,
                &sampler,
                &targets.hdr.view,
                &targets.gbuffer_velocity.view,
                &targets.gbuffer_depth_view,
                &history[1],
            ),
        ];
        Self {
            device: gpu.device.clone(),
            pipeline,
            texture_layout,
            uniform,
            uniform_bind,
            sampler,
            velocity: targets.gbuffer_velocity.view.clone(),
            depth: targets.gbuffer_depth_view.clone(),
            history,
            display_width,
            display_height,
            texture_binds,
            newest: 0,
        }
    }

    /// Recria históricos e bindings para novos alvos (resize 1:1).
    pub fn resize(&mut self, gpu: &mut GpuContext, targets: &FrameTargets) {
        self.resize_with_display(gpu, targets, targets.width, targets.height);
    }

    /// Recria históricos só quando o tamanho de saída mudou; quando apenas `targets` (escala de
    /// render) muda, reaproveita `history` trocando apenas as bindings de entrada.
    pub fn resize_with_display(&mut self, gpu: &mut GpuContext, targets: &FrameTargets, display_width: u32, display_height: u32) {
        let display_width = display_width.max(1);
        let display_height = display_height.max(1);
        let display_changed = display_width != self.display_width || display_height != self.display_height;
        if display_changed {
            self.history = [
                history_target(gpu, display_width, display_height),
                history_target(gpu, display_width, display_height),
            ];
            self.display_width = display_width;
            self.display_height = display_height;
            self.newest = 0;
        } else {
            gpu.account_texture(HDR_FORMAT, self.display_width, self.display_height);
            gpu.account_texture(HDR_FORMAT, self.display_width, self.display_height);
        }
        self.velocity = targets.gbuffer_velocity.view.clone();
        self.depth = targets.gbuffer_depth_view.clone();
        self.set_color(&targets.hdr.view);
    }

    /// Troca a cor de entrada do TAA (W21b): `hdr.mb` (ou `hdr.dof`) quando DOF/motion blur
    /// executam; volta a `targets.hdr` quando desligam. Recria só as duas bindings.
    pub fn set_color(&mut self, color: &wgpu::TextureView) {
        self.texture_binds = [
            texture_bind(
                &self.device,
                &self.texture_layout,
                &self.sampler,
                color,
                &self.velocity,
                &self.depth,
                &self.history[0],
            ),
            texture_bind(
                &self.device,
                &self.texture_layout,
                &self.sampler,
                color,
                &self.velocity,
                &self.depth,
                &self.history[1],
            ),
        ];
    }

    /// Atualiza o uniform do frame (reprojeção, α, σ, upscale, reset).
    pub fn update(&self, queue: &wgpu::Queue, params: TaaParams) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
    }

    /// Views dos dois históricos (para o bind group do `tonemap`, que lê o mais recente).
    #[must_use]
    pub fn history_views(&self) -> [&wgpu::TextureView; 2] {
        [&self.history[0], &self.history[1]]
    }

    /// View final da saída do TAA.
    #[must_use]
    pub fn output_view(&self) -> &wgpu::TextureView {
        &self.history[self.newest]
    }

    /// Índice do histórico com o último resultado.
    #[must_use]
    pub fn newest(&self) -> usize {
        self.newest
    }

    /// Dimensões de saída do histórico do TAA (`display_width × display_height`).
    #[must_use]
    pub const fn dimensions(&self) -> (u32, u32) {
        (self.display_width, self.display_height)
    }

    /// Executa o nó `taa`.
    pub fn render(&mut self, encoder: &mut wgpu::CommandEncoder) {
        let read = self.newest;
        let write = 1 - read;
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("taa"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.history[write],
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &self.texture_binds[read], &[]);
            pass.draw(0..3, 0..1);
        }
        self.newest = write;
    }

    /// Compatibilidade explícita com chamadas em escala reduzida.
    pub fn render_with_upscale(&mut self, encoder: &mut wgpu::CommandEncoder, _upscale: bool) {
        self.render(encoder);
    }
}

fn history_target(gpu: &mut GpuContext, width: u32, height: u32) -> wgpu::TextureView {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("taa.history"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: HDR_FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    gpu.account_texture(HDR_FORMAT, width, height);
    texture.create_view(&wgpu::TextureViewDescriptor::default())
}

fn texture_bind(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    sampler: &wgpu::Sampler,
    color: &wgpu::TextureView,
    velocity: &wgpu::TextureView,
    depth: &wgpu::TextureView,
    history: &wgpu::TextureView,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("hestia.taa.texture.bind"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(color),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(history),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::TextureView(velocity),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: wgpu::BindingResource::TextureView(depth),
            },
            wgpu::BindGroupEntry {
                binding: 4,
                resource: wgpu::BindingResource::Sampler(sampler),
            },
        ],
    })
}
