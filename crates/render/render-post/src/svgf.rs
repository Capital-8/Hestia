//! Denoiser espaço-temporal estilo SVGF (`G-denoise`) sobre sombras suaves e GI.
//!
//! Executa após a iluminação direta + ambiente/AO + composição DDGI e antes do SSR/névoa/vidro,
//! filtrando a energia luminosa desmodulada do albedo com:
//! 1. `cs_svgf_temporal`: reprojeção com rejeição por profundidade/normal/albedo e momentos `m1`/`m2`;
//! 2. `cs_svgf_atrous_{1,2,4}`: 3 níveis de filtro bilateral à-trous guiado por normal, profundidade,
//!    albedo e variância temporal, com remodulação final no último nível antes de devolver a `targets.hdr`.
//!
//! Espelho em CPU: [`crate::svgf_cpu`].

use bytemuck::{Pod, Zeroable};
use render_raster::{FrameTargets, GpuContext, GBUFFER_ALBEDO_FORMAT, GBUFFER_NORMAL_ROUGH_FORMAT, HDR_FORMAT};
use wgpu::util::DeviceExt;

pub const SVGF_SHADER: &str = include_str!("shaders/svgf.wgsl");

/// Lado do grupo de trabalho dos computes SVGF (`8×8`).
// spec: ficha G-denoise (2026-11-28) — dimensão estrutural do compute shader.
pub const SVGF_LOCAL_SIZE: u32 = 8;

/// Uniform do passe SVGF (`32 B`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct SvgfUniform {
    /// `(width, height, 1/width, 1/height)`.
    pub size: [f32; 4],
    /// `(depth_a, depth_b, strength 0..1, reset 0/1)`.
    pub config: [f32; 4],
}

impl SvgfUniform {
    #[must_use]
    pub fn new(width: u32, height: u32, depth_ab: (f32, f32), strength: f32, reset: bool) -> Self {
        let w = width.max(1) as f32;
        let h = height.max(1) as f32;
        Self {
            size: [w, h, 1.0 / w, 1.0 / h],
            config: [depth_ab.0, depth_ab.1, strength.clamp(0.0, 1.0), if reset { 1.0 } else { 0.0 }],
        }
    }
}

struct Image {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
}

impl Image {
    fn new(gpu: &mut GpuContext, label: &str, format: wgpu::TextureFormat, width: u32, height: u32, usage: wgpu::TextureUsages) -> Self {
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
        });
        gpu.account_texture(format, width, height);
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Self { texture, view }
    }
}

struct SvgfTargets {
    width: u32,
    height: u32,
    _history_color: [Image; 2],
    _history_moments: [Image; 2],
    history_normal: Image,
    history_albedo: Image,
    scratch: [Image; 2],
    temporal_binds: [wgpu::BindGroup; 2],
    atrous_1_binds: [wgpu::BindGroup; 2],
    atrous_2_binds: [wgpu::BindGroup; 2],
    atrous_4_binds: [wgpu::BindGroup; 2],
}

/// Denoiser SVGF completo com histórico ping-pong e à-trous em 3 níveis.
pub struct SvgfPass {
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    temporal_layout: wgpu::BindGroupLayout,
    temporal_pipe: wgpu::ComputePipeline,
    atrous_1_pipe: wgpu::ComputePipeline,
    atrous_2_pipe: wgpu::ComputePipeline,
    atrous_4_pipe: wgpu::ComputePipeline,
    targets: Option<SvgfTargets>,
    newest: usize,
    valid: bool,
}

impl SvgfPass {
    #[must_use]
    pub fn new(device: &wgpu::Device) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.svgf"),
            source: wgpu::ShaderSource::Wgsl(SVGF_SHADER.into()),
        });
        let cs = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.svgf.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: cs,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SvgfUniform>() as u64),
                },
                count: None,
            }],
        });
        let tex_float = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: cs,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let tex_depth = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: cs,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Depth,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let storage_hdr = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: cs,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format: HDR_FORMAT,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let temporal_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.svgf.group1"),
            entries: &[
                tex_float(0),
                tex_float(1),
                tex_float(2),
                tex_float(3),
                tex_depth(4),
                tex_float(5),
                tex_float(6),
                tex_float(7),
                tex_float(8),
                tex_float(9),
                storage_hdr(10),
                storage_hdr(11),
            ],
        });
        let p_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.svgf.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&temporal_layout)],
            immediate_size: 0,
        });
        let make_pipe = |label: &'static str, entry: &'static str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&p_layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.svgf.params"),
            contents: bytemuck::bytes_of(&SvgfUniform::new(1, 1, (0.0, 1.0), 1.0, true)),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.svgf.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });

        Self {
            uniform,
            uniform_bind,
            temporal_layout,
            temporal_pipe: make_pipe("hestia.svgf.temporal", "cs_svgf_temporal"),
            atrous_1_pipe: make_pipe("hestia.svgf.atrous1", "cs_svgf_atrous_1"),
            atrous_2_pipe: make_pipe("hestia.svgf.atrous2", "cs_svgf_atrous_2"),
            atrous_4_pipe: make_pipe("hestia.svgf.atrous4", "cs_svgf_atrous_4"),
            targets: None,
            newest: 0,
            valid: false,
        }
    }

    pub fn invalidate(&mut self) {
        self.valid = false;
    }

    pub fn release(&mut self) {
        self.targets = None;
        self.newest = 0;
        self.valid = false;
    }

    /// Re-aloca ou atualiza bindings para os `targets` correntes (`resize` / troca de escala).
    pub fn prepare(&mut self, gpu: &mut GpuContext, targets: &FrameTargets) {
        let w = targets.width;
        let h = targets.height;
        if let Some(t) = &self.targets {
            if t.width == w && t.height == h {
                return;
            }
        }
        let rw_usage = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC;
        let history_color = [
            Image::new(gpu, "svgf.hist_color.0", HDR_FORMAT, w, h, rw_usage),
            Image::new(gpu, "svgf.hist_color.1", HDR_FORMAT, w, h, rw_usage),
        ];
        let history_moments = [
            Image::new(gpu, "svgf.hist_moments.0", HDR_FORMAT, w, h, rw_usage),
            Image::new(gpu, "svgf.hist_moments.1", HDR_FORMAT, w, h, rw_usage),
        ];
        let history_normal = Image::new(
            gpu,
            "svgf.hist_normal",
            GBUFFER_NORMAL_ROUGH_FORMAT,
            w,
            h,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let history_albedo = Image::new(
            gpu,
            "svgf.hist_albedo",
            GBUFFER_ALBEDO_FORMAT,
            w,
            h,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let scratch = [
            Image::new(gpu, "svgf.scratch.0", HDR_FORMAT, w, h, rw_usage),
            Image::new(gpu, "svgf.scratch.1", HDR_FORMAT, w, h, rw_usage),
        ];

        let make_bind = |label: &'static str,
                         in_hdr: &wgpu::TextureView,
                         in_hc: &wgpu::TextureView,
                         in_hm: &wgpu::TextureView,
                         out_c: &wgpu::TextureView,
                         out_m: &wgpu::TextureView| {
            gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout: &self.temporal_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(in_hdr),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_albedo.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_normal_rough.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_material.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_depth_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_velocity.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 6,
                        resource: wgpu::BindingResource::TextureView(in_hc),
                    },
                    wgpu::BindGroupEntry {
                        binding: 7,
                        resource: wgpu::BindingResource::TextureView(in_hm),
                    },
                    wgpu::BindGroupEntry {
                        binding: 8,
                        resource: wgpu::BindingResource::TextureView(&history_normal.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 9,
                        resource: wgpu::BindingResource::TextureView(&history_albedo.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 10,
                        resource: wgpu::BindingResource::TextureView(out_c),
                    },
                    wgpu::BindGroupEntry {
                        binding: 11,
                        resource: wgpu::BindingResource::TextureView(out_m),
                    },
                ],
            })
        };

        let temporal_binds = [
            make_bind(
                "svgf.temporal.0",
                &targets.hdr.view,
                &history_color[0].view,
                &history_moments[0].view,
                &history_color[1].view,
                &history_moments[1].view,
            ),
            make_bind(
                "svgf.temporal.1",
                &targets.hdr.view,
                &history_color[1].view,
                &history_moments[1].view,
                &history_color[0].view,
                &history_moments[0].view,
            ),
        ];
        // Nota: `atrous` lê `in_hdr` (slot 0) e `in_hm` = `history_moments[write]` (slot 7), escrevendo `out_c` (slot 10).
        // Slot 11 precisa apontar para uma storage diferente do slot 7 para não criar conflito de acesso.
        let atrous_1_binds = [
            make_bind(
                "svgf.atrous1.w1",
                &history_color[1].view,
                &history_color[0].view,
                &history_moments[1].view,
                &scratch[0].view,
                &scratch[1].view,
            ),
            make_bind(
                "svgf.atrous1.w0",
                &history_color[0].view,
                &history_color[1].view,
                &history_moments[0].view,
                &scratch[0].view,
                &scratch[1].view,
            ),
        ];
        let atrous_2_binds = [
            make_bind(
                "svgf.atrous2.w1",
                &scratch[0].view,
                &history_color[1].view,
                &history_moments[1].view,
                &scratch[1].view,
                &history_moments[0].view,
            ),
            make_bind(
                "svgf.atrous2.w0",
                &scratch[0].view,
                &history_color[0].view,
                &history_moments[0].view,
                &scratch[1].view,
                &history_moments[1].view,
            ),
        ];
        let atrous_4_binds = [
            make_bind(
                "svgf.atrous4.w1",
                &scratch[1].view,
                &history_color[1].view,
                &history_moments[1].view,
                &scratch[0].view,
                &history_moments[0].view,
            ),
            make_bind(
                "svgf.atrous4.w0",
                &scratch[1].view,
                &history_color[0].view,
                &history_moments[0].view,
                &scratch[0].view,
                &history_moments[1].view,
            ),
        ];

        self.targets = Some(SvgfTargets {
            width: w,
            height: h,
            _history_color: history_color,
            _history_moments: history_moments,
            history_normal,
            history_albedo,
            scratch,
            temporal_binds,
            atrous_1_binds,
            atrous_2_binds,
            atrous_4_binds,
        });
        self.newest = 0;
        self.valid = false;
    }

    /// Executa SVGF (temporal + 3 níveis à-trous) e copia o HDR filtrado de volta para `targets.hdr`.
    pub fn encode(
        &mut self,
        gpu: &mut GpuContext,
        encoder: &mut wgpu::CommandEncoder,
        targets: &FrameTargets,
        depth_ab: (f32, f32),
        strength: f32,
        reset: bool,
    ) {
        if strength <= 0.0 {
            self.valid = false;
            return;
        }
        self.prepare(gpu, targets);
        let t = self.targets.as_ref().expect("alvos SVGF criados acima");
        let reset_now = reset || !self.valid;
        let uniform = SvgfUniform::new(t.width, t.height, depth_ab, strength, reset_now);
        gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));

        let read = self.newest;
        let write = 1 - read;
        let wg_x = t.width.div_ceil(SVGF_LOCAL_SIZE);
        let wg_y = t.height.div_ceil(SVGF_LOCAL_SIZE);

        {
            let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("svgf.denoise"),
                timestamp_writes: None,
            });
            cpass.set_bind_group(0, &self.uniform_bind, &[]);

            cpass.set_pipeline(&self.temporal_pipe);
            cpass.set_bind_group(1, &t.temporal_binds[read], &[]);
            cpass.dispatch_workgroups(wg_x, wg_y, 1);

            cpass.set_pipeline(&self.atrous_1_pipe);
            cpass.set_bind_group(1, &t.atrous_1_binds[read], &[]);
            cpass.dispatch_workgroups(wg_x, wg_y, 1);

            cpass.set_pipeline(&self.atrous_2_pipe);
            cpass.set_bind_group(1, &t.atrous_2_binds[read], &[]);
            cpass.dispatch_workgroups(wg_x, wg_y, 1);

            cpass.set_pipeline(&self.atrous_4_pipe);
            cpass.set_bind_group(1, &t.atrous_4_binds[read], &[]);
            cpass.dispatch_workgroups(wg_x, wg_y, 1);
        }

        let extent = wgpu::Extent3d {
            width: t.width,
            height: t.height,
            depth_or_array_layers: 1,
        };
        encoder.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &t.scratch[0].texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyTextureInfo {
                texture: &targets.hdr.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            extent,
        );
        encoder.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.gbuffer_normal_rough.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyTextureInfo {
                texture: &t.history_normal.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            extent,
        );
        encoder.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.gbuffer_albedo.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyTextureInfo {
                texture: &t.history_albedo.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            extent,
        );

        self.newest = write;
        self.valid = true;
    }
}
