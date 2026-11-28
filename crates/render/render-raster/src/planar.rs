//! Passe de reflexo planar para espelhos planos metálicos (W51).
//!
//! Só aloca textura e renderiza quando `planar_cpu::detect_planar_mirror` encontra um espelho
//! plano visível diante da câmera (ex.: `mat_espelho_prata`). Caso contrário custa zero em VRAM e GPU.

use bytemuck::{Pod, Zeroable};

use crate::culling::Frustum;
use crate::gbuffer::{GBUFFER_DEPTH_FORMAT, HDR_FORMAT};
use crate::gpu::texture_bytes_for;
use crate::pipeline::{MaterialSet, RasterPipelines};
use crate::planar_cpu::{aabb_intersects_mirror_front, reflect_point, reflection_matrix, PlanarMirror};
use crate::ssr_cpu::ssr_trace_dimensions;
use crate::upload::{UploadedEntity, Vertex};

/// Shader WGSL da cena espelhada concatenado com luzes pontuais/spot e área.
pub const PLANAR_SHADER: &str = concat!(
    include_str!("shaders/ies.wgsl"),
    "\n",
    include_str!("shaders/lights.wgsl"),
    "\n",
    include_str!("shaders/area_lights.wgsl"),
    "\n",
    include_str!("shaders/planar.wgsl"),
);

/// Uniform do passe planar (`272` B).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct PlanarUniform {
    pub mirror_view_proj: [[f32; 4]; 4],
    pub inv_mirror_view_proj: [[f32; 4]; 4],
    pub plane_point: [f32; 4],
    pub plane_normal: [f32; 4],
    pub camera_pos: [f32; 4],
    pub sun_dir: [f32; 4],
    pub sun_color: [f32; 4],
    pub sky_zenith: [f32; 4],
    pub sky_horizon: [f32; 4],
    pub lighting: [f32; 4],
    pub screen: [f32; 4],
}

/// Parâmetros de um quadro do reflexo planar.
#[derive(Debug, Clone, Copy)]
pub struct PlanarRenderParams {
    pub view_proj: render_core::Mat4,
    pub camera_pos: [f32; 3],
    pub sun_dir: [f32; 3],
    pub sun_color: [f32; 3],
    pub sky_zenith: [f32; 3],
    pub sky_horizon: [f32; 3],
    pub lighting: [f32; 4],
    pub full_width: u32,
    pub full_height: u32,
    pub full_res: bool,
}

#[allow(dead_code)]
struct PlanarTargets {
    width: u32,
    height: u32,
    color: wgpu::Texture,
    color_view: wgpu::TextureView,
    depth: wgpu::Texture,
    depth_view: wgpu::TextureView,
    bytes: u64,
}

/// Pipelines e alvos lazy do reflexo planar.
pub struct PlanarPass {
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    empty_bind: wgpu::BindGroup,
    sky_pipe: wgpu::RenderPipeline,
    scene_pipe: [wgpu::RenderPipeline; 2],
    targets: Option<PlanarTargets>,
}

impl PlanarPass {
    /// Cria os pipelines do reflexo planar; os alvos só nascem quando há espelho visível.
    #[must_use]
    pub fn new(device: &wgpu::Device, raster: &RasterPipelines) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.planar"),
            source: wgpu::ShaderSource::Wgsl(PLANAR_SHADER.into()),
        });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.planar.uniform"),
            size: std::mem::size_of::<PlanarUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.planar.uniform.layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<PlanarUniform>() as u64),
                },
                count: None,
            }],
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.planar.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let empty_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.planar.empty.layout"),
            entries: &[],
        });
        let empty_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.planar.empty.bind"),
            layout: &empty_layout,
            entries: &[],
        });
        let sky_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.planar.sky.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&empty_layout), Some(&raster.ambient_sample_layout)],
            immediate_size: 0,
        });
        let sky_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.planar.sky.pipe"),
            layout: Some(&sky_layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_planar_sky"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_planar_sky"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState::from(HDR_FORMAT))],
            }),
            multiview_mask: None,
            cache: None,
        });

        let scene_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.planar.scene.layout"),
            bind_group_layouts: &[
                Some(&uniform_layout),
                Some(&raster.material_layout),
                Some(&raster.ambient_sample_layout),
                Some(&raster.frame_lights_layout),
            ],
            immediate_size: 0,
        });
        let make_scene = |label: &'static str, cull_mode: Option<wgpu::Face>| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&scene_layout),
                vertex: wgpu::VertexState {
                    module: &module,
                    entry_point: Some("vs_planar"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[Some(Vertex::layout())],
                },
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    strip_index_format: None,
                    // Reflexão tem det = -1: winding CCW vira CW.
                    front_face: wgpu::FrontFace::Cw,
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
                    module: &module,
                    entry_point: Some("fs_planar"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState::from(HDR_FORMAT))],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        Self {
            uniform,
            uniform_bind,
            empty_bind,
            sky_pipe,
            scene_pipe: [
                make_scene("hestia.planar.scene", Some(wgpu::Face::Back)),
                make_scene("hestia.planar.scene.ds", None),
            ],
            targets: None,
        }
    }

    /// Bytes de GPU atualmente alocados pelos alvos planares.
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        self.targets.as_ref().map_or(0, |t| t.bytes)
    }

    /// Libera os alvos quando não há espelho visível ou ao redimensionar.
    pub fn release(&mut self) {
        self.targets = None;
    }

    fn ensure_targets(&mut self, device: &wgpu::Device, width: u32, height: u32) {
        if let Some(t) = &self.targets {
            if t.width == width && t.height == height {
                return;
            }
        }
        let color = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.planar.color"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: HDR_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let depth = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.planar.depth"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: GBUFFER_DEPTH_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        let color_view = color.create_view(&wgpu::TextureViewDescriptor::default());
        let depth_view = depth.create_view(&wgpu::TextureViewDescriptor::default());
        let bytes = texture_bytes_for(HDR_FORMAT, width, height) + texture_bytes_for(GBUFFER_DEPTH_FORMAT, width, height);
        self.targets = Some(PlanarTargets {
            width,
            height,
            color,
            color_view,
            depth,
            depth_view,
            bytes,
        });
    }

    /// Renderiza a cena espelhada vista pelo espelho `mirror` e devolve a `TextureView` do alvo.
    #[allow(clippy::too_many_arguments)]
    pub fn render(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        mirror: &PlanarMirror,
        materials: &MaterialSet,
        ambient_bind: &wgpu::BindGroup,
        lights_bind: &wgpu::BindGroup,
        entities: &[UploadedEntity],
        params: &PlanarRenderParams,
    ) -> &wgpu::TextureView {
        let (pw, ph, _) = ssr_trace_dimensions(params.full_width, params.full_height, params.full_res);
        self.ensure_targets(device, pw, ph);
        let t = self.targets.as_ref().expect("alvos planares criados acima");

        let refl = reflection_matrix(mirror.point, mirror.normal);
        let mirror_vp = params.view_proj.mul_mat4(&refl);
        let inv_mirror_vp = mirror_vp.inverse().unwrap_or(render_core::Mat4::IDENTITY);
        let cam_v = render_core::Vec3::new(params.camera_pos[0], params.camera_pos[1], params.camera_pos[2]);
        let mirrored_cam = reflect_point(cam_v, mirror.point, mirror.normal);
        let uniform = PlanarUniform {
            mirror_view_proj: mat4_cols(&mirror_vp),
            inv_mirror_view_proj: mat4_cols(&inv_mirror_vp),
            plane_point: [mirror.point.x, mirror.point.y, mirror.point.z, 1.0],
            plane_normal: [mirror.normal.x, mirror.normal.y, mirror.normal.z, 0.0],
            // Para calcular `view = normalize(mirrored_cam - world)` no mundo real, usamos a posição espelhada?
            // Não: `world` já é posição real não espelhada e a câmera que olha para `world` via reflexão
            // está exatamente em `mirrored_cam` (ou seja, `view` em mundo real vindo do espelho parte de `mirrored_cam`!).
            camera_pos: [mirrored_cam.x, mirrored_cam.y, mirrored_cam.z, 1.0],
            sun_dir: [params.sun_dir[0], params.sun_dir[1], params.sun_dir[2], 0.0],
            sun_color: [params.sun_color[0], params.sun_color[1], params.sun_color[2], 1.0],
            sky_zenith: [params.sky_zenith[0], params.sky_zenith[1], params.sky_zenith[2], 1.0],
            sky_horizon: [params.sky_horizon[0], params.sky_horizon[1], params.sky_horizon[2], 1.0],
            lighting: params.lighting,
            screen: [pw as f32, ph as f32, 1.0 / pw as f32, 1.0 / ph as f32],
        };
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));

        // 1. Céu espelhado no fundo.
        {
            let mut sky_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("planar-sky"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &t.color_view,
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
            sky_pass.set_pipeline(&self.sky_pipe);
            sky_pass.set_bind_group(0, &self.uniform_bind, &[]);
            sky_pass.set_bind_group(1, &self.empty_bind, &[]);
            sky_pass.set_bind_group(2, ambient_bind, &[]);
            sky_pass.draw(0..3, 0..1);
        }

        // 2. Geometria opaca à frente do plano do espelho (culling no frustum espelhado para incluir trás da câmera).
        let mirror_frustum = Frustum::from_view_projection(&mirror_vp);
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("planar-scene"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &t.color_view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &t.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(0.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(2, ambient_bind, &[]);
            pass.set_bind_group(3, lights_bind, &[]);
            for entity in entities {
                if entity.id == mirror.entity_id
                    || !mirror_frustum.intersects_aabb(entity.bounds_world)
                    || !aabb_intersects_mirror_front(entity.bounds_world, mirror.point, mirror.normal, 0.05)
                {
                    continue;
                }
                let mut bound = false;
                for draw in &entity.draws {
                    let mat_idx = draw.material as usize;
                    if materials.transparent.get(mat_idx).copied().unwrap_or(false) {
                        continue;
                    }
                    if !bound {
                        pass.set_vertex_buffer(0, entity.mesh.vertex_buffer.slice(..));
                        pass.set_index_buffer(entity.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        bound = true;
                    }
                    let ds = usize::from(materials.double_sided.get(mat_idx).copied().unwrap_or(false));
                    pass.set_pipeline(&self.scene_pipe[ds]);
                    pass.set_bind_group(1, &materials.binds[mat_idx], &[]);
                    pass.draw_indexed(draw.first_index..draw.first_index + draw.index_count, 0, draw.material..draw.material + 1);
                }
            }
        }
        &t.color_view
    }
}

fn mat4_cols(m: &render_core::Mat4) -> [[f32; 4]; 4] {
    [
        [m.0[0], m.0[1], m.0[2], m.0[3]],
        [m.0[4], m.0[5], m.0[6], m.0[7]],
        [m.0[8], m.0[9], m.0[10], m.0[11]],
        [m.0[12], m.0[13], m.0[14], m.0[15]],
    ]
}
