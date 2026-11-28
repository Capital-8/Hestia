//! Passe de tonemap (`tonemap` do frame graph).
//!
//! Lê o HDR acumulado (direto + ambiente, com o céu no fundo) e escreve `ldr.linear` com **sRGB
//! codificado + dither de ½ LSB** (W36). Desde a W14a soma o buffer de bloom com o peso `k` do
//! uniform (`c + bloom·k`, `SPEC-POST-AA-LENTE §2.4`); em `k = 0` a segunda textura não é lida e o
//! caminho é bit a bit o anterior.

use render_core::settings::ColorLook;
use render_raster::{FrameTargets, LDR_FORMAT};
use wgpu::util::DeviceExt;

use crate::params::ToneParams;
use crate::photo_cpu::{generate_look_lut, LOOK_LUT_SIZE};

pub const TONEMAP_SHADER: &str = include_str!("shaders/tonemap.wgsl");

/// Bytes de um ganho RGB vec4 (`4 × f32`) copiado do AWB para o uniform do tonemap.
// spec: G-foto §Parte A.2 — `awb_gain: [f32; 4]` em 16 B.
const AWB_COPY_BYTES: u64 = 16;

/// Pipeline, uniform e recursos de LUT 3D / base local do tonemap.
pub struct TonemapPass {
    pipeline: wgpu::RenderPipeline,
    uniform_layout: wgpu::BindGroupLayout,
    texture_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    linear_sampler: wgpu::Sampler,
    _dummy_base_tex: wgpu::Texture,
    dummy_base_view: wgpu::TextureView,
    look_lut_tex: wgpu::Texture,
    look_lut_view: wgpu::TextureView,
    active_look: Option<ColorLook>,
}

impl TonemapPass {
    #[must_use]
    pub fn new(device: &wgpu::Device, params: ToneParams) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.tonemap"),
            source: wgpu::ShaderSource::Wgsl(TONEMAP_SHADER.into()),
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.tonemap.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<ToneParams>() as u64),
                },
                count: None,
            }],
        });
        let texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.tonemap.texture"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                // Buffer de bloom (`bloom-up`); em `k = 0` e sem flare o shader não o lê.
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
                // Camada base `log2(L)` do tonemap local (`G-foto`); fallback 1×1 quando desligado.
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                // LUT 3D `16³` RGBA8 do estilo selecionado (`G-foto`).
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D3,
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
            label: Some("hestia.tonemap.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&texture_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.tonemap.pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_tonemap"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_tonemap"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState::from(LDR_FORMAT))],
            }),
            multiview_mask: None,
            cache: None,
        });
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.tonemap.params"),
            contents: bytemuck::bytes_of(&params),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let linear_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.tonemap.linear_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });
        let dummy_base_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.tonemap.base_luma.dummy"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let dummy_base_view = dummy_base_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let lut_side = LOOK_LUT_SIZE as u32;
        let look_lut_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.tonemap.look_lut"),
            size: wgpu::Extent3d {
                width: lut_side,
                height: lut_side,
                depth_or_array_layers: lut_side,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D3,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let look_lut_view = look_lut_tex.create_view(&wgpu::TextureViewDescriptor::default());

        Self {
            pipeline,
            uniform_layout,
            texture_layout,
            uniform,
            linear_sampler,
            _dummy_base_tex: dummy_base_tex,
            dummy_base_view,
            look_lut_tex,
            look_lut_view,
            active_look: None,
        }
    }

    /// Atualiza exposição/saturação/vinheta/escala do ACES/parâmetros foto sem recriar o pipeline.
    pub fn update(&self, queue: &wgpu::Queue, params: ToneParams) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
    }

    /// Atualiza a LUT 3D na GPU apenas quando o estilo selecionado muda (16 KiB sob demanda).
    pub fn ensure_look_lut(&mut self, queue: &wgpu::Queue, look: ColorLook) {
        if self.active_look == Some(look) {
            return;
        }
        let texels = generate_look_lut(look);
        let bytes = bytemuck::cast_slice(&texels);
        let side = LOOK_LUT_SIZE as u32;
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.look_lut_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(side * 4),
                rows_per_image: Some(side),
            },
            wgpu::Extent3d {
                width: side,
                height: side,
                depth_or_array_layers: side,
            },
        );
        self.active_look = Some(look);
    }

    /// Copia o multiplicador de exposição medido na GPU (`exposure`, bytes 0..4 de `source`) para
    /// o campo `exposure` do uniform, no mesmo encoder, antes do `render`.
    pub fn copy_exposure_from(&self, encoder: &mut wgpu::CommandEncoder, source: &wgpu::Buffer) {
        encoder.copy_buffer_to_buffer(source, 0, &self.uniform, 0, 4);
    }

    /// Copia o ganho RGB resolvido pelo AWB (`16 B`) diretamente para `ToneParams::awb_gain`.
    pub fn copy_awb_from(&self, encoder: &mut wgpu::CommandEncoder, source: &wgpu::Buffer) {
        let offset = std::mem::offset_of!(ToneParams, awb_gain) as u64;
        encoder.copy_buffer_to_buffer(source, 0, &self.uniform, offset, AWB_COPY_BYTES);
    }

    /// Bind group do uniform (`@group(0)`).
    #[must_use]
    pub fn uniform_bind_group(&self, device: &wgpu::Device) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.tonemap.uniform.bind"),
            layout: &self.uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: self.uniform.as_entire_binding(),
            }],
        })
    }

    /// Bind group que lê o HDR do frame (`@group(1)`).
    #[must_use]
    pub fn texture_bind_group(&self, device: &wgpu::Device, targets: &FrameTargets) -> wgpu::BindGroup {
        self.texture_bind_group_for_view(device, &targets.hdr.view)
    }

    /// Bind group que lê uma view HDR qualquer (o HDR do frame ou a saída do TAA). O binding de
    /// bloom aponta para a mesma view: com `k = 0` o shader não a lê.
    #[must_use]
    pub fn texture_bind_group_for_view(&self, device: &wgpu::Device, view: &wgpu::TextureView) -> wgpu::BindGroup {
        self.texture_bind_group_for_views(device, view, view)
    }

    /// Bind group com a cor do frame (binding 0) e o buffer de bloom (binding 1).
    #[must_use]
    pub fn texture_bind_group_for_views(&self, device: &wgpu::Device, color: &wgpu::TextureView, bloom: &wgpu::TextureView) -> wgpu::BindGroup {
        self.texture_bind_group_for_photo_views(device, color, bloom, None)
    }

    /// Bind group completo incluindo a camada base opcional do tonemap local (`G-foto`).
    #[must_use]
    pub fn texture_bind_group_for_photo_views(
        &self,
        device: &wgpu::Device,
        color: &wgpu::TextureView,
        bloom: &wgpu::TextureView,
        base_luma: Option<&wgpu::TextureView>,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.tonemap.texture.bind"),
            layout: &self.texture_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(color),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(bloom),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(base_luma.unwrap_or(&self.dummy_base_view)),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&self.look_lut_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&self.linear_sampler),
                },
            ],
        })
    }

    /// Executa o nó `tonemap`: HDR → `ldr.linear` (sRGB 8-bit com dither desde a W36).
    pub fn render(&self, encoder: &mut wgpu::CommandEncoder, targets: &FrameTargets, uniform: &wgpu::BindGroup, texture: &wgpu::BindGroup) {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("tonemap"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &targets.ldr.view,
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
        pass.set_bind_group(0, uniform, &[]);
        pass.set_bind_group(1, texture, &[]);
        pass.draw(0..3, 0..1);
    }
}
