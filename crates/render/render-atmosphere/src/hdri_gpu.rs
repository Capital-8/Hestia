//! Passes GPU do mapa 360 equiretangular HDR (fundo, captura octaédrica de IBL e céu visto por reflexos).

use bytemuck::{Pod, Zeroable};

use crate::hdri::{pack_rgba16f, HdriImage};
use crate::ibl::{PREFILTER_BASE_SIZE, PREFILTER_FORMAT};

/// Código WGSL do HDRI.
pub const HDRI_WGSL: &str = include_str!("shaders/hdri.wgsl");

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct HdriUniform {
    pub inv_view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 4],
    pub params: [f32; 4],
    pub screen: [f32; 4],
}

/// Pipelines compartilhados do HDRI.
pub struct HdriPipelines {
    uniform_layout: wgpu::BindGroupLayout,
    tex_layout: wgpu::BindGroupLayout,
    bg_pipeline: wgpu::RenderPipeline,
    ibl_pipeline: wgpu::RenderPipeline,
    seen_pipeline: wgpu::RenderPipeline,
    sampler: wgpu::Sampler,
}

impl HdriPipelines {
    #[must_use]
    pub fn new(device: &wgpu::Device, target_format: wgpu::TextureFormat, cache: Option<&wgpu::PipelineCache>) -> Self {
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.hdri.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<HdriUniform>() as u64),
                },
                count: None,
            }],
        });
        let tex_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.hdri.tex"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.hdri"),
            source: wgpu::ShaderSource::Wgsl(HDRI_WGSL.into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.hdri"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&tex_layout)],
            immediate_size: 0,
        });
        let make = |entry: &str, format: wgpu::TextureFormat| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(entry),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("vs_fullscreen"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some(entry),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format,
                        blend: None,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache,
            })
        };
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.hdri.sampler"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        Self {
            bg_pipeline: make("fs_hdri_background", target_format),
            ibl_pipeline: make("fs_hdri_ibl_oct", PREFILTER_FORMAT),
            seen_pipeline: make("fs_hdri_sky_seen", PREFILTER_FORMAT),
            uniform_layout,
            tex_layout,
            sampler,
        }
    }
}

/// Textura equiretangular residente na GPU e uniformes de passagem para fundo, IBL e `sky_seen`.
pub struct HdriGpu {
    _texture: wgpu::Texture,
    tex_bind: wgpu::BindGroup,
    bg_uniform: wgpu::Buffer,
    bg_bind: wgpu::BindGroup,
    ibl_uniform: wgpu::Buffer,
    ibl_bind: wgpu::BindGroup,
    seen_uniform: wgpu::Buffer,
    seen_bind: wgpu::BindGroup,
    bytes: u64,
}

impl HdriGpu {
    #[must_use]
    pub fn upload(device: &wgpu::Device, queue: &wgpu::Queue, pipelines: &HdriPipelines, image: &HdriImage) -> Self {
        let packed = pack_rgba16f(&image.rgba_f32);
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.hdri.equirect"),
            size: wgpu::Extent3d {
                width: image.width,
                height: image.height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &packed,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(image.width * 8),
                rows_per_image: Some(image.height),
            },
            wgpu::Extent3d {
                width: image.width,
                height: image.height,
                depth_or_array_layers: 1,
            },
        );
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        let tex_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.hdri.tex"),
            layout: &pipelines.tex_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&pipelines.sampler),
                },
            ],
        });
        let mk_uni = |label: &str| {
            let buf = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: std::mem::size_of::<HdriUniform>() as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout: &pipelines.uniform_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buf.as_entire_binding(),
                }],
            });
            (buf, bind)
        };
        let (bg_uniform, bg_bind) = mk_uni("hestia.hdri.bg");
        let (ibl_uniform, ibl_bind) = mk_uni("hestia.hdri.ibl");
        let (seen_uniform, seen_bind) = mk_uni("hestia.hdri.seen");
        let bytes = u64::from(image.width) * u64::from(image.height) * 8;
        Self {
            _texture: tex,
            tex_bind,
            bg_uniform,
            bg_bind,
            ibl_uniform,
            ibl_bind,
            seen_uniform,
            seen_bind,
            bytes,
        }
    }

    #[must_use]
    pub const fn bytes(&self) -> u64 {
        self.bytes
    }

    fn run_pass(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        label: &str,
        pipeline: &wgpu::RenderPipeline,
        uniform_bind: &wgpu::BindGroup,
        target: &wgpu::TextureView,
    ) {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some(label),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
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
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, uniform_bind, &[]);
        pass.set_bind_group(1, &self.tex_bind, &[]);
        pass.draw(0..3, 0..1);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn encode_background(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        pipelines: &HdriPipelines,
        target: &wgpu::TextureView,
        width: u32,
        height: u32,
        inv_view_proj: [[f32; 4]; 4],
        camera_pos: [f32; 3],
        rotation_deg: f32,
        scale: f32,
    ) {
        let u = HdriUniform {
            inv_view_proj,
            camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
            params: [rotation_deg.to_radians(), scale, 0.0, 0.0],
            screen: [width as f32, height as f32, 1.0 / width.max(1) as f32, 1.0 / height.max(1) as f32],
        };
        queue.write_buffer(&self.bg_uniform, 0, bytemuck::bytes_of(&u));
        self.run_pass(encoder, "hdri-background", &pipelines.bg_pipeline, &self.bg_bind, target);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn encode_ibl_capture(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        pipelines: &HdriPipelines,
        target: &wgpu::TextureView,
        rotation_deg: f32,
        scale: f32,
        peak_clamp: f32,
    ) {
        let s = PREFILTER_BASE_SIZE;
        let u = HdriUniform {
            inv_view_proj: [[0.0; 4]; 4],
            camera_pos: [0.0; 4],
            params: [rotation_deg.to_radians(), scale, peak_clamp, 0.0],
            screen: [s as f32, s as f32, 1.0 / s as f32, 1.0 / s as f32],
        };
        queue.write_buffer(&self.ibl_uniform, 0, bytemuck::bytes_of(&u));
        self.run_pass(encoder, "hdri-ibl-capture", &pipelines.ibl_pipeline, &self.ibl_bind, target);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn encode_sky_seen(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        pipelines: &HdriPipelines,
        target: &wgpu::TextureView,
        size: u32,
        rotation_deg: f32,
        scale: f32,
    ) {
        let u = HdriUniform {
            inv_view_proj: [[0.0; 4]; 4],
            camera_pos: [0.0; 4],
            params: [rotation_deg.to_radians(), scale, 0.0, 0.0],
            screen: [size as f32, size as f32, 1.0 / size.max(1) as f32, 1.0 / size.max(1) as f32],
        };
        queue.write_buffer(&self.seen_uniform, 0, bytemuck::bytes_of(&u));
        self.run_pass(encoder, "hdri-sky-seen", &pipelines.seen_pipeline, &self.seen_bind, target);
    }
}
