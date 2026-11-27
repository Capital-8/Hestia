//! Passe forward transparente (`alpha-pass`, W47): vidro arquitetônico e materiais `blend`.
//!
//! Executa após `ambient-ibl-ssao` (+ DDGI + névoa) e antes de `dof`/`motion-blur`/`taa`:
//! - Lê `gbuffer_depth` em reverse-Z (`GreaterEqual`, sem escrita de profundidade nem velocidade);
//! - Ordena os grupos transparentes de trás para frente pelo centro da malha em mundo;
//! - Compõe transmissão colorida (`Zero, Src`) seguida de reflexo Fresnel + luzes (`One, One`)
//!   usando os mesmos 4 grupos de bind do raster (`0` frame, `1` material, `2` IBL/SH9, `3` luzes).

use crate::alpha_cpu::{sort_transparent_draws, TransparentDrawRef};
use crate::gbuffer::{GBUFFER_DEPTH_FORMAT, HDR_FORMAT};
use crate::pipeline::{MaterialSet, RasterPipelines};
use crate::upload::{UploadedEntity, Vertex};

/// Shader WGSL do passe transparente com funções de luzes pontuais/spot/área concatenadas.
pub const ALPHA_SHADER: &str = concat!(
    include_str!("shaders/lights.wgsl"),
    "\n",
    include_str!("shaders/area_lights.wgsl"),
    "\n",
    include_str!("shaders/alpha.wgsl"),
);

/// Pipelines de transmissão e reflexo do vidro (cull back e double-sided).
pub struct AlphaPipelines {
    /// `[false = Back cull, true = None]` para transmissão multiplicativa (`Zero, Src`).
    transmit: [wgpu::RenderPipeline; 2],
    /// `[false = Back cull, true = None]` para reflexo + especular aditivo (`One, One`).
    reflect: [wgpu::RenderPipeline; 2],
}

impl AlphaPipelines {
    /// Cria os pipelines do passe transparente reaproveitando os 4 layouts do `RasterPipelines`.
    #[must_use]
    pub fn new(device: &wgpu::Device, raster: &RasterPipelines) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.alpha"),
            source: wgpu::ShaderSource::Wgsl(ALPHA_SHADER.into()),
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
        let make = |label: &'static str, entry: &'static str, blend: wgpu::BlendState, cull_mode: Option<wgpu::Face>| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &module,
                    entry_point: Some("vs_alpha"),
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
                    module: &module,
                    entry_point: Some(entry),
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
                make("hestia.alpha.transmit", "fs_alpha_transmit", transmit_blend, Some(wgpu::Face::Back)),
                make("hestia.alpha.transmit.ds", "fs_alpha_transmit", transmit_blend, None),
            ],
            reflect: [
                make("hestia.alpha.reflect", "fs_alpha_reflect", reflect_blend, Some(wgpu::Face::Back)),
                make("hestia.alpha.reflect.ds", "fs_alpha_reflect", reflect_blend, None),
            ],
        }
    }

    /// Ordena os draws transparentes de trás para frente e os compõe no alvo `hdr_view` usando
    /// `depth_view` como leitura-only. Devolve o número de draw calls emitidos.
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
        pass.set_bind_group(3, lights_bind, &[]);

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
            pass.set_pipeline(&self.transmit[double_idx]);
            pass.draw_indexed(range.clone(), 0, item.material..item.material + 1);
            pass.set_pipeline(&self.reflect[double_idx]);
            pass.draw_indexed(range, 0, item.material..item.material + 1);
            draw_calls += 2;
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
