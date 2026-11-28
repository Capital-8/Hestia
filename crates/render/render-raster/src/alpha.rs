//! Passe forward transparente (`alpha-pass`, W47/W51): vidro arquitetônico e materiais `blend`.
//!
//! Executa após `ambient-ibl-ssao` (+ DDGI + SSR + névoa) e antes de `dof`/`motion-blur`/`taa`:
//! - Lê `gbuffer_depth` em reverse-Z (`GreaterEqual`, sem escrita de profundidade nem velocidade);
//! - Ordena os grupos transparentes de trás para frente pelo centro da malha em mundo;
//! - Compõe transmissão colorida (`Zero, Src`) seguida de reflexo (IBL ou SSR Hi-Z + IBL quando o
//!   SSR da cena está ativo) + sol/luzes/emissivo (`One, One`).

use crate::alpha_cpu::{sort_transparent_draws, TransparentDrawRef};
use crate::gbuffer::{GBUFFER_DEPTH_FORMAT, HDR_FORMAT};
use crate::pipeline::{MaterialSet, RasterPipelines};
use crate::upload::{UploadedEntity, Vertex};

/// Shader WGSL do passe transparente com funções de luzes pontuais/spot/área concatenadas.
pub const ALPHA_SHADER: &str = concat!(
    include_str!("shaders/ies.wgsl"),
    "\n",
    include_str!("shaders/lights.wgsl"),
    "\n",
    include_str!("shaders/area_lights.wgsl"),
    "\n",
    include_str!("shaders/alpha.wgsl"),
);

/// Shader WGSL adicional do vidro com reflexo de cena por SSR Hi-Z (W51).
pub const ALPHA_SSR_SHADER: &str = include_str!("shaders/alpha_ssr.wgsl");

/// Pipelines de transmissão e reflexo do vidro (cull back e double-sided).
pub struct AlphaPipelines {
    /// `[false = Back cull, true = None]` para transmissão multiplicativa (`Zero, Src`).
    transmit: [wgpu::RenderPipeline; 2],
    /// `[false = Back cull, true = None]` fallback IBL-only (`One, One`) quando SSR está desligado.
    reflect: [wgpu::RenderPipeline; 2],
    /// `[false = Back cull, true = None]` sol + luzes + SH9 + emissivo sem ambiente (`One, One`).
    direct: [wgpu::RenderPipeline; 2],
    /// `[false = Back cull, true = None]` reflexo Fresnel por SSR Hi-Z + IBL (`One, One`).
    env_ssr: [wgpu::RenderPipeline; 2],
}

impl AlphaPipelines {
    /// Cria os pipelines do passe transparente reaproveitando os layouts do `RasterPipelines` e do `SsrPass`.
    #[must_use]
    pub fn new(device: &wgpu::Device, raster: &RasterPipelines, ssr_glass_layout: &wgpu::BindGroupLayout) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.alpha"),
            source: wgpu::ShaderSource::Wgsl(ALPHA_SHADER.into()),
        });
        let ssr_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.alpha.ssr"),
            source: wgpu::ShaderSource::Wgsl(ALPHA_SSR_SHADER.into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.alpha.layout"),
            bind_group_layouts: &[
                Some(&raster.frame_layout),
                Some(&raster.material_layout),
                Some(&raster.ambient_sample_layout),
                Some(&raster.frame_lights_layout),
            ],
            immediate_size: 0,
        });
        let ssr_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.alpha.ssr.layout"),
            bind_group_layouts: &[
                Some(&raster.frame_layout),
                Some(&raster.material_layout),
                Some(&raster.ambient_sample_layout),
                Some(ssr_glass_layout),
            ],
            immediate_size: 0,
        });
        let transmit_blend = wgpu::BlendState {
            color: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::Zero,
                dst_factor: wgpu::BlendFactor::Src,
                operation: wgpu::BlendOperation::Add,
            },
            alpha: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::Zero,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
        };
        let reflect_blend = wgpu::BlendState {
            color: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::One,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
            alpha: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::Zero,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
        };
        let make_on = |mod_ref: &wgpu::ShaderModule,
                       p_layout: &wgpu::PipelineLayout,
                       label: &'static str,
                       vs_entry: &'static str,
                       fs_entry: &'static str,
                       blend: wgpu::BlendState,
                       cull_mode: Option<wgpu::Face>| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(p_layout),
                vertex: wgpu::VertexState {
                    module: mod_ref,
                    entry_point: Some(vs_entry),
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
                    depth_write_enabled: Some(false),
                    depth_compare: Some(wgpu::CompareFunction::GreaterEqual),
                    stencil: wgpu::StencilState::default(),
                    bias: wgpu::DepthBiasState::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: mod_ref,
                    entry_point: Some(fs_entry),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: HDR_FORMAT,
                        blend: Some(blend),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        Self {
            transmit: [
                make_on(
                    &module,
                    &layout,
                    "hestia.alpha.transmit",
                    "vs_alpha",
                    "fs_alpha_transmit",
                    transmit_blend,
                    Some(wgpu::Face::Back),
                ),
                make_on(
                    &module,
                    &layout,
                    "hestia.alpha.transmit.ds",
                    "vs_alpha",
                    "fs_alpha_transmit",
                    transmit_blend,
                    None,
                ),
            ],
            reflect: [
                make_on(
                    &module,
                    &layout,
                    "hestia.alpha.reflect",
                    "vs_alpha",
                    "fs_alpha_reflect",
                    reflect_blend,
                    Some(wgpu::Face::Back),
                ),
                make_on(&module, &layout, "hestia.alpha.reflect.ds", "vs_alpha", "fs_alpha_reflect", reflect_blend, None),
            ],
            direct: [
                make_on(
                    &module,
                    &layout,
                    "hestia.alpha.direct",
                    "vs_alpha",
                    "fs_alpha_direct",
                    reflect_blend,
                    Some(wgpu::Face::Back),
                ),
                make_on(&module, &layout, "hestia.alpha.direct.ds", "vs_alpha", "fs_alpha_direct", reflect_blend, None),
            ],
            env_ssr: [
                make_on(
                    &ssr_module,
                    &ssr_layout,
                    "hestia.alpha.env_ssr",
                    "vs_alpha_ssr",
                    "fs_alpha_env_ssr",
                    reflect_blend,
                    Some(wgpu::Face::Back),
                ),
                make_on(
                    &ssr_module,
                    &ssr_layout,
                    "hestia.alpha.env_ssr.ds",
                    "vs_alpha_ssr",
                    "fs_alpha_env_ssr",
                    reflect_blend,
                    None,
                ),
            ],
        }
    }

    /// Ordena os draws transparentes de trás para frente e os compõe no alvo `hdr_view` usando
    /// `depth_view` como leitura-only. Se `ssr_glass_bind` existir, o vidro recebe reflexo SSR da cena.
    #[allow(clippy::too_many_arguments)]
    pub fn render(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        hdr_view: &wgpu::TextureView,
        depth_view: &wgpu::TextureView,
        frame_bind: &wgpu::BindGroup,
        materials: &MaterialSet,
        ambient_bind: &wgpu::BindGroup,
        lights_bind: &wgpu::BindGroup,
        ssr_glass_bind: Option<&wgpu::BindGroup>,
        entities: &[UploadedEntity],
        camera_pos: [f32; 3],
    ) -> u32 {
        let mut sorted = collect_transparent_draws(entities, materials, camera_pos);
        if sorted.is_empty() {
            return 0;
        }
        sort_transparent_draws(&mut sorted);

        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("alpha-pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: depth_view,
                depth_ops: None,
                stencil_ops: None,
            }),
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_bind_group(0, frame_bind, &[]);
        pass.set_bind_group(2, ambient_bind, &[]);

        let mut draw_calls = 0_u32;
        let mut last_entity = usize::MAX;
        for item in sorted {
            let entity = &entities[item.entity_index];
            let draw = &entity.draws[item.draw_index];
            if item.entity_index != last_entity {
                pass.set_vertex_buffer(0, entity.mesh.vertex_buffer.slice(..));
                pass.set_index_buffer(entity.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                last_entity = item.entity_index;
            }
            let double_idx = usize::from(item.double_sided);
            let mat_idx = item.material as usize;
            let range = draw.first_index..draw.first_index + draw.index_count;
            pass.set_bind_group(1, &materials.binds[mat_idx], &[]);
            pass.set_bind_group(3, lights_bind, &[]);
            pass.set_pipeline(&self.transmit[double_idx]);
            pass.draw_indexed(range.clone(), 0, item.material..item.material + 1);
            if let Some(glass_bind) = ssr_glass_bind {
                pass.set_pipeline(&self.direct[double_idx]);
                pass.draw_indexed(range.clone(), 0, item.material..item.material + 1);
                pass.set_bind_group(3, glass_bind, &[]);
                pass.set_pipeline(&self.env_ssr[double_idx]);
                pass.draw_indexed(range, 0, item.material..item.material + 1);
                draw_calls += 3;
            } else {
                pass.set_pipeline(&self.reflect[double_idx]);
                pass.draw_indexed(range, 0, item.material..item.material + 1);
                draw_calls += 2;
            }
        }
        draw_calls
    }
}

/// Retorna `true` se há ao menos um grupo transparente visível na lista de entidades.
#[must_use]
pub fn has_transparent_draws(entities: &[UploadedEntity], transparent: &[bool]) -> bool {
    entities.iter().any(|entity| {
        entity
            .draws
            .iter()
            .any(|draw| transparent.get(draw.material as usize).copied().unwrap_or(false))
    })
}

fn collect_transparent_draws(entities: &[UploadedEntity], materials: &MaterialSet, camera_pos: [f32; 3]) -> Vec<TransparentDrawRef> {
    let mut out = Vec::new();
    for (entity_index, entity) in entities.iter().enumerate() {
        let cx = 0.5 * (entity.bounds_world[0] + entity.bounds_world[3]) - camera_pos[0];
        let cy = 0.5 * (entity.bounds_world[1] + entity.bounds_world[4]) - camera_pos[1];
        let cz = 0.5 * (entity.bounds_world[2] + entity.bounds_world[5]) - camera_pos[2];
        let dist2 = cx * cx + cy * cy + cz * cz;
        for (draw_index, draw) in entity.draws.iter().enumerate() {
            let mat_idx = draw.material as usize;
            if !materials.transparent.get(mat_idx).copied().unwrap_or(false) {
                continue;
            }
            out.push(TransparentDrawRef {
                entity_index,
                draw_index,
                material: draw.material,
                double_sided: materials.double_sided.get(mat_idx).copied().unwrap_or(false),
                dist2,
            });
        }
    }
    out
}
