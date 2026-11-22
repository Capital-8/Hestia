//! Pipelines e bind groups do raster.
//!
//! Um único uniform de frame (`FrameUniforms`) serve todos os passeios de tela cheia e o GBuffer.
//! A geometria é **assada em espaço de mundo no upload** (redução declarada da F1): o pipeline de
//! GBuffer não tem uniform por draw, o que elimina um bind group por entidade. Trocar o
//! `transform` de uma entidade gera novo upload (chave inclui a matriz); o contrato da F1 não
//! exige animação de transform.
//!
//! Bindings fixos (WGSL + layout em um só lugar):
//! - grupo 0, binding 0: `FrameUniforms`;
//! - grupo 1: `0` `gbuffer.albedo`, `1` `gbuffer.normalRough`, `2` `gbuffer.depth`, `3` `sky.color`,
//!   `4` `sky.irradiance`, `5` `gbuffer.material` (`r` metalness, `g` specular; PBR da F2.3), `6`
//!   `gbuffer.geomNormal` (bias das sombras, F2.4);
//! - grupo 2 (só `fs_direct`, F2.4): `0` `ShadowData` (uniform), `1` `shadow.csm` (array de profundidade),
//!   `4` `shadow.rt` (F4.3: visibilidade por raio; branca quando o RT está desligado, o `min` não muda nada).
//!   O passe de sombra usa o grupo 0 com a view-projection de uma cascata;
//! - grupo 2 (só `fs_ambient`, F2.5): `2` luz hemisférica SH9 (uniform, 9 × vec4), `3` AO com bent normal
//!   (`Rgba16Float` em resolução cheia). Os bindings 2 e 3 do grupo 2 não se misturam com os de cima: cada
//!   pipeline tem o seu layout do grupo 2, e o WGSL só declara o que o entry point usa;
//!
//! `FrameUniforms` (336 B = 21 × 16): duas mat4 (`view_proj`, `inv_view_proj`), oito vec4, a mat4
//! `prev_view_proj` (frame anterior; igual à atual no primeiro frame ⇒ velocidade zero) e o vec4
//! `jitter` (`xy` atual, `zw` anterior, em NDC; zero até o TAA).

use bytemuck::{Pod, Zeroable};

use crate::gbuffer::{FrameTargets, GBUFFER_COLOR_FORMATS, GBUFFER_DEPTH_FORMAT, HDR_FORMAT};
use crate::params::FULLSCREEN_TRIANGLE_VERTICES;
use crate::shadow::{ShadowUniform, SHADOW_DEPTH_FORMAT};
use crate::upload::Vertex;

pub const GBUFFER_SHADER: &str = include_str!("shaders/gbuffer.wgsl");
pub const SCREEN_SHADER: &str = include_str!("shaders/screen.wgsl");
pub const SHADOW_SHADER: &str = include_str!("shaders/shadow.wgsl");

/// Uniform de frame, 336 bytes (múltiplo de 16), `std140`-compatível.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct FrameUniforms {
    pub view_proj: [[f32; 4]; 4],
    pub inv_view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 4],
    pub sun_dir: [f32; 4],
    pub sun_color: [f32; 4],
    pub sky_zenith: [f32; 4],
    pub sky_horizon: [f32; 4],
    /// `(a, b)` de `z_view = a/(d−b)` e dois slots livres.
    pub depth_ab: [f32; 4],
    /// `(ambiente, ev, 0, 0)`.
    pub lighting: [f32; 4],
    /// `(largura, altura, 1/largura, 1/altura)`.
    pub screen: [f32; 4],
    /// `view_proj` do frame anterior (velocidade do GBuffer v2).
    pub prev_view_proj: [[f32; 4]; 4],
    /// `(jitter atual xy, jitter anterior zw)` em NDC; zero até o TAA (F4).
    pub jitter: [f32; 4],
}

/// Layout e pipelines do raster.
pub struct RasterPipelines {
    pub gbuffer: wgpu::RenderPipeline,
    /// Passe de profundidade do CSM (depth-only, uma cascata por vez).
    pub shadow: wgpu::RenderPipeline,
    pub sky: wgpu::RenderPipeline,
    pub direct: wgpu::RenderPipeline,
    pub ambient: wgpu::RenderPipeline,
    pub frame_layout: wgpu::BindGroupLayout,
    pub textures_layout: wgpu::BindGroupLayout,
    /// Grupo 0 do passe de sombra: a view-projection da cascata.
    pub shadow_pass_layout: wgpu::BindGroupLayout,
    /// Grupo 2 do `fs_direct`: `ShadowData` e o array de profundidade `shadow.csm`.
    pub shadow_sample_layout: wgpu::BindGroupLayout,
    /// Grupo 2 do `fs_ambient` (F2.5): SH9 do céu (binding 2) e o AO com bent normal (binding 3).
    pub ambient_sample_layout: wgpu::BindGroupLayout,
}

impl RasterPipelines {
    #[must_use]
    pub fn new(device: &wgpu::Device) -> Self {
        let gbuffer_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.gbuffer"),
            source: wgpu::ShaderSource::Wgsl(GBUFFER_SHADER.into()),
        });
        let screen_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.screen"),
            source: wgpu::ShaderSource::Wgsl(SCREEN_SHADER.into()),
        });

        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<FrameUniforms>() as u64),
                },
                count: None,
            }],
        });
        let texture_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let textures_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.textures"),
            entries: &[
                texture_entry(0),
                texture_entry(1),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                texture_entry(3),
                texture_entry(4),
                texture_entry(5),
                texture_entry(6),
            ],
        });
        let shadow_pass_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow.pass"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<[[f32; 4]; 4]>() as u64),
                },
                count: None,
            }],
        });
        let shadow_sample_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow.sample"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<ShadowUniform>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                // F4.3: `shadow.rt` (visibilidade por raio, R32Float). Binding 4: os 2 e 3 são do AO (grupo 2 do `fs_ambient`).
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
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

        let ambient_sample_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ambient.sample"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SkyShUniform>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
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

        let gbuffer_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.gbuffer.layout"),
            bind_group_layouts: &[Some(&frame_layout)],
            immediate_size: 0,
        });
        // O `fs_direct` também lê o `shadow.csm` (grupo 2); o ambiente não.
        let direct_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.direct.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&textures_layout), Some(&shadow_sample_layout)],
            immediate_size: 0,
        });
        // O `fs_ambient` lê o SH9 e o AO (grupo 2 próprio, F2.5); não usa a sombra.
        let ambient_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.ambient.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&textures_layout), Some(&ambient_sample_layout)],
            immediate_size: 0,
        });
        let shadow_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.shadow.layout"),
            bind_group_layouts: &[Some(&shadow_pass_layout)],
            immediate_size: 0,
        });
        // O céu escreve `sky.color`: não pode ter a mesma textura no bind group do passe.
        let sky_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.sky.layout"),
            bind_group_layouts: &[Some(&frame_layout)],
            immediate_size: 0,
        });

        let gbuffer = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.gbuffer.pipeline"),
            layout: Some(&gbuffer_layout),
            vertex: wgpu::VertexState {
                module: &gbuffer_module,
                entry_point: Some("vs_gbuffer"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(Vertex::layout())],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                strip_index_format: None,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: Some(wgpu::Face::Back),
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
                entry_point: Some("fs_gbuffer"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &GBUFFER_COLOR_FORMATS.map(|format| Some(wgpu::ColorTargetState::from(format))),
            }),
            multiview_mask: None,
            cache: None,
        });

        // Sombra (F2.4): depth-only, sem corte de faces (paredes finas projetam dos dois lados),
        // reverse-Z igual ao GBuffer; o bias fica no `fs_direct`.
        let shadow_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.shadow"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_SHADER.into()),
        });
        let shadow = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.shadow.pipeline"),
            layout: Some(&shadow_layout),
            vertex: wgpu::VertexState {
                module: &shadow_module,
                entry_point: Some("vs_shadow"),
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
            fragment: None,
            multiview_mask: None,
            cache: None,
        });

        let screen_pipeline = |label: &'static str, entry: &'static str, blend: Option<wgpu::BlendState>, layout: &wgpu::PipelineLayout| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(layout),
                vertex: wgpu::VertexState {
                    module: &screen_module,
                    entry_point: Some("vs_screen"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &screen_module,
                    entry_point: Some(entry),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: HDR_FORMAT,
                        blend,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let additive = wgpu::BlendState {
            color: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::One,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
            alpha: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::One,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
        };

        Self {
            gbuffer,
            shadow,
            sky: screen_pipeline("hestia.sky.pipeline", "fs_sky", None, &sky_layout),
            direct: screen_pipeline("hestia.direct.pipeline", "fs_direct", Some(additive), &direct_layout),
            ambient: screen_pipeline("hestia.ambient.pipeline", "fs_ambient", Some(additive), &ambient_layout),
            frame_layout,
            textures_layout,
            shadow_pass_layout,
            shadow_sample_layout,
            ambient_sample_layout,
        }
    }

    /// Bind group do uniform de frame.
    #[must_use]
    pub fn frame_bind_group(&self, device: &wgpu::Device, buffer: &wgpu::Buffer) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.frame.bind"),
            layout: &self.frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: buffer.as_entire_binding(),
            }],
        })
    }

    /// Bind group das texturas de um frame.
    #[must_use]
    pub fn texture_bind_group(&self, device: &wgpu::Device, targets: &FrameTargets) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.textures.bind"),
            layout: &self.textures_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_albedo.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_normal_rough.view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&targets.sky_color.view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(&targets.sky_irradiance.view),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_material.view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_geom_normal.view),
                },
            ],
        })
    }
}

/// Uniform da luz hemisférica SH9 (F2.5): 9 vetores de cor, `rgb` = `A_l · c_k`, `w` = 0.
pub type SkyShUniform = [[f32; 4]; 9];

/// Vértices do triângulo de tela cheia (nenhum buffer é criado; o shader usa `vertex_index`).
pub const FULLSCREEN_VERTICES: u32 = FULLSCREEN_TRIANGLE_VERTICES;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniform_de_frame_tem_336_bytes_multiplo_de_16() {
        // 2 mat4 (128) + 8 vec4 (128) + mat4 (64) + vec4 (16) = 336.
        assert_eq!(std::mem::size_of::<FrameUniforms>(), 336);
        assert_eq!(std::mem::size_of::<FrameUniforms>() % 16, 0);
    }
}
