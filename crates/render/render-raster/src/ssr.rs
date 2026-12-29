//! Passe SSR hierárquico em espaço de tela e composição conservadora de energia (W51).
//!
//! Executa após o DDGI e antes de `fog`/`alpha-pass` usando a cor HDR já iluminada do próprio
//! quadro (`ssr_color_pyr`), Hi-Z mín/máx, traço em meia resolução (prévia) ou cheia (captura),
//! filtro joint-bilateral + reprojeção temporal (prévia) e substituição proporcional do IBL.

use bytemuck::{Pod, Zeroable};

use crate::gbuffer::{FrameTargets, HDR_FORMAT};
use crate::gpu::texture_bytes_for;
use crate::params::{
    SSR_COLOR_MIPS, SSR_HIZ_MAX_LEVEL, SSR_LOCAL_SIZE, SSR_MAX_DISTANCE_M, SSR_MAX_RADIANCE, SSR_MAX_ROUGHNESS, SSR_MAX_STEPS_CAPTURE, SSR_MAX_STEPS_PREVIEW,
    SSR_TEMPORAL_ALPHA_MOVING, SSR_TEMPORAL_ALPHA_STILL,
};
use crate::pipeline::RasterPipelines;
use crate::ssr_cpu::ssr_trace_dimensions_with_downscale;

/// Shader WGSL de pirâmide de cor, Hi-Z, traço SSR e filtro temporal.
pub const SSR_SHADER: &str = include_str!("shaders/ssr.wgsl");
/// Shader WGSL de composição do SSR + reflexo planar no HDR.
pub const SSR_COMPOSITE_SHADER: &str = include_str!("shaders/ssr_composite.wgsl");
/// Formato da pirâmide HDR e das saídas do SSR.
pub const SSR_COLOR_FORMAT: wgpu::TextureFormat = HDR_FORMAT;
/// Formato da hierarquia Hi-Z (`r` = mín linear, `g` = máx linear).
pub const SSR_HIZ_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba32Float;

/// Uniform compartilhado pelos computes do SSR, composição e reflexo do vidro (`272` B).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct SsrUniform {
    pub view_proj: [[f32; 4]; 4],
    pub inv_view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 4],
    /// `(depth_a, depth_b, near, far)`.
    pub depth_ab: [f32; 4],
    /// `(full_w, full_h, 1/full_w, 1/full_h)`.
    pub full_screen: [f32; 4],
    /// `(trace_w, trace_h, 1/trace_w, 1/trace_h)`.
    pub trace_screen: [f32; 4],
    /// `(jitter.x, jitter.y, max_radiance, 0)` (max_radiance > 0 sobrescreve SSR_MAX_RADIANCE).
    pub jitter: [f32; 4],
    /// `(scale, max_steps, max_hiz_level, frame_seed)`.
    pub counts: [u32; 4],
    /// `(max_distance_m, max_roughness, temporal_alpha, max_color_mip)`.
    pub params: [f32; 4],
    /// `(mirror_point.xyz, planar_active)`.
    pub mirror_point: [f32; 4],
    /// `(mirror_normal.xyz, planar_cos_thresh)`.
    pub mirror_normal: [f32; 4],
}

/// Parâmetros de um quadro do SSR passados pelo `FrameGraph`.
#[derive(Debug, Clone, Copy)]
pub struct SsrFrameParams {
    pub view_proj: [[f32; 4]; 4],
    pub inv_view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 3],
    pub depth_ab: [f32; 2],
    pub near: f32,
    pub far: f32,
    pub jitter: [f32; 2],
    pub frame_seed: u32,
    pub full_res: bool,
    /// Divisor do traço por eixo (`2` na prévia de repouso, `4` no nível 1 do orçamento W60).
    pub downscale: u32,
    pub camera_moving: bool,
    pub reset_history: bool,
    pub mirror_plane: Option<([f32; 3], [f32; 3])>,
}

#[allow(dead_code)]
struct SsrTargets {
    full_w: u32,
    full_h: u32,
    trace_w: u32,
    trace_h: u32,
    scale: u32,
    hiz_levels: u32,
    color_pyr: wgpu::Texture,
    color_mip_views: Vec<wgpu::TextureView>,
    color_full_view: wgpu::TextureView,
    hiz: wgpu::Texture,
    hiz_mip_views: Vec<wgpu::TextureView>,
    hiz_full_view: wgpu::TextureView,
    raw: wgpu::Texture,
    raw_view: wgpu::TextureView,
    scratch: wgpu::Texture,
    scratch_view: wgpu::TextureView,
    history: [wgpu::Texture; 2],
    history_views: [wgpu::TextureView; 2],
    color_down_binds: Vec<wgpu::BindGroup>,
    hiz_init_bind: wgpu::BindGroup,
    hiz_down_binds: Vec<wgpu::BindGroup>,
    trace_bind: wgpu::BindGroup,
    resolve_binds: [wgpu::BindGroup; 2],
    atrous_1_binds: [wgpu::BindGroup; 2],
    atrous_2_bind: wgpu::BindGroup,
    atrous_4_bind: wgpu::BindGroup,
    comp_no_planar_binds: [wgpu::BindGroup; 2],
    comp_raw_no_planar_bind: wgpu::BindGroup,
    bytes: u64,
}

/// Passe completo de SSR (alocação lazy sob demanda, pirâmides e composição).
pub struct SsrPass {
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    color_down_layout: wgpu::BindGroupLayout,
    hiz_init_layout: wgpu::BindGroupLayout,
    hiz_down_layout: wgpu::BindGroupLayout,
    trace_layout: wgpu::BindGroupLayout,
    resolve_layout: wgpu::BindGroupLayout,
    comp_layout: wgpu::BindGroupLayout,
    /// Layout `@group(3)` usado pelo passe de vidro (`alpha.rs`) para ler Hi-Z e pirâmide de cor do SSR.
    pub glass_layout: wgpu::BindGroupLayout,
    color_down_pipe: wgpu::ComputePipeline,
    hiz_init_pipe: wgpu::ComputePipeline,
    hiz_down_pipe: wgpu::ComputePipeline,
    trace_pipe: wgpu::ComputePipeline,
    resolve_pipe: wgpu::ComputePipeline,
    atrous_1_pipe: wgpu::ComputePipeline,
    atrous_2_pipe: wgpu::ComputePipeline,
    atrous_4_pipe: wgpu::ComputePipeline,
    composite_pipe: wgpu::RenderPipeline,
    sampler: wgpu::Sampler,
    _dummy_planar: wgpu::Texture,
    dummy_planar_view: wgpu::TextureView,
    targets: Option<SsrTargets>,
    glass_bind: Option<wgpu::BindGroup>,
    /// Céu exibido com nuvens para o reflexo (`None` = mapa neutro 1×1 com alfa 0).
    sky_seen_view: Option<wgpu::TextureView>,
    /// Reflexos traçados no repouso: lâmina de vidro/água e superfície opaca (`None` = 1×1 com alfa 0).
    idle_spec_view: Option<wgpu::TextureView>,
    idle_opaque_view: Option<wgpu::TextureView>,
    history_index: usize,
    last_resolved: usize,
    spatial_denoise_enabled: bool,
    max_radiance: f32,
}

impl SsrPass {
    /// Cria pipelines e sampler do SSR; os alvos são criados sob demanda no primeiro quadro com reflexão.
    #[must_use]
    pub fn new(device: &wgpu::Device, raster: &RasterPipelines) -> Self {
        let ssr_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.ssr"),
            source: wgpu::ShaderSource::Wgsl(SSR_SHADER.into()),
        });
        let comp_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.ssr.composite"),
            source: wgpu::ShaderSource::Wgsl(SSR_COMPOSITE_SHADER.into()),
        });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ssr.uniform"),
            size: std::mem::size_of::<SsrUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.uniform.layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SsrUniform>() as u64),
                },
                count: None,
            }],
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ssr.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.ssr.sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });

        let tex_float = |binding: u32, filterable: bool, visibility: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding,
            visibility,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let tex_depth = |binding: u32, visibility: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding,
            visibility,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Depth,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let tex_storage = |binding: u32, format: wgpu::TextureFormat| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let cs = wgpu::ShaderStages::COMPUTE;
        let fs = wgpu::ShaderStages::FRAGMENT;

        let color_down_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.color_down"),
            entries: &[
                tex_float(0, true, cs),
                tex_storage(1, SSR_COLOR_FORMAT),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: cs,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let hiz_init_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.hiz_init"),
            entries: &[tex_depth(0, cs), tex_storage(1, SSR_HIZ_FORMAT)],
        });
        let hiz_down_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.hiz_down"),
            entries: &[tex_float(2, false, cs), tex_storage(1, SSR_HIZ_FORMAT)],
        });
        let trace_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.trace"),
            entries: &[
                tex_depth(0, cs),
                tex_float(1, false, cs),
                tex_float(2, false, cs),
                tex_float(3, true, cs),
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: cs,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_storage(5, SSR_COLOR_FORMAT),
                tex_float(6, false, cs),
            ],
        });
        let resolve_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.resolve"),
            entries: &[
                tex_float(0, false, cs),
                tex_float(1, true, cs),
                tex_depth(2, cs),
                tex_float(3, false, cs),
                tex_float(4, false, cs),
                tex_storage(5, SSR_COLOR_FORMAT),
                wgpu::BindGroupLayoutEntry {
                    binding: 6,
                    visibility: cs,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_float(7, false, cs),
            ],
        });

        let make_compute = |label: &'static str, entry: &'static str, layout1: &wgpu::BindGroupLayout| {
            let p_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: &[Some(&uniform_layout), Some(layout1)],
                immediate_size: 0,
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&p_layout),
                module: &ssr_module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let color_down_pipe = make_compute("hestia.ssr.color_down.pipe", "cs_color_down", &color_down_layout);
        let hiz_init_pipe = make_compute("hestia.ssr.hiz_init.pipe", "cs_hiz_init", &hiz_init_layout);
        let hiz_down_pipe = make_compute("hestia.ssr.hiz_down.pipe", "cs_hiz_down", &hiz_down_layout);
        let trace_pipe = make_compute("hestia.ssr.trace.pipe", "cs_ssr_trace", &trace_layout);
        let resolve_pipe = make_compute("hestia.ssr.resolve.pipe", "cs_ssr_resolve", &resolve_layout);
        let atrous_1_pipe = make_compute("hestia.ssr.atrous1.pipe", "cs_ssr_atrous_1", &resolve_layout);
        let atrous_2_pipe = make_compute("hestia.ssr.atrous2.pipe", "cs_ssr_atrous_2", &resolve_layout);
        let atrous_4_pipe = make_compute("hestia.ssr.atrous4.pipe", "cs_ssr_atrous_4", &resolve_layout);

        let comp_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.comp.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: fs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SsrUniform>() as u64),
                    },
                    count: None,
                },
                tex_float(1, false, fs),
                tex_float(2, false, fs),
                tex_float(3, true, fs),
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: fs,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_float(5, false, fs),
            ],
        });
        let comp_p_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.ssr.comp.pipeline_layout"),
            bind_group_layouts: &[
                Some(&raster.frame_layout),
                Some(&raster.textures_layout),
                Some(&raster.ambient_sample_layout),
                Some(&comp_layout),
            ],
            immediate_size: 0,
        });
        let composite_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.ssr.composite.pipe"),
            layout: Some(&comp_p_layout),
            vertex: wgpu::VertexState {
                module: &comp_module,
                entry_point: Some("vs_ssr_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &comp_module,
                entry_point: Some("fs_ssr_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState::from(HDR_FORMAT))],
            }),
            multiview_mask: None,
            cache: None,
        });

        let glass_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ssr.glass.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: fs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SsrUniform>() as u64),
                    },
                    count: None,
                },
                tex_float(1, false, fs),
                tex_float(2, true, fs),
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: fs,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: fs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(16),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: fs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(64),
                    },
                    count: None,
                },
                tex_float(6, true, fs),
                tex_float(7, false, fs),
            ],
        });

        let dummy_planar = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.ssr.dummy_planar"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: SSR_COLOR_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let dummy_planar_view = dummy_planar.create_view(&wgpu::TextureViewDescriptor::default());

        Self {
            uniform,
            uniform_bind,
            color_down_layout,
            hiz_init_layout,
            hiz_down_layout,
            trace_layout,
            resolve_layout,
            comp_layout,
            glass_layout,
            color_down_pipe,
            hiz_init_pipe,
            hiz_down_pipe,
            trace_pipe,
            resolve_pipe,
            atrous_1_pipe,
            atrous_2_pipe,
            atrous_4_pipe,
            composite_pipe,
            sampler,
            _dummy_planar: dummy_planar,
            dummy_planar_view,
            targets: None,
            glass_bind: None,
            sky_seen_view: None,
            idle_spec_view: None,
            idle_opaque_view: None,
            history_index: 0,
            last_resolved: 0,
            spatial_denoise_enabled: true,
            max_radiance: SSR_MAX_RADIANCE,
        }
    }

    /// Ajusta o teto de radiância do SSR/vidro para preservar faixa dinâmica em noites pré-expostas.
    pub fn set_max_radiance(&mut self, max_radiance: f32) {
        self.max_radiance = if max_radiance.is_finite() && max_radiance > SSR_MAX_RADIANCE {
            max_radiance
        } else {
            SSR_MAX_RADIANCE
        };
    }

    /// Controla o filtro à-trous de 3 níveis para reflexos em rugosidade média (A/B em benchmarks).
    pub fn set_spatial_denoise(&mut self, enabled: bool) {
        self.spatial_denoise_enabled = enabled;
    }

    /// Bytes de GPU alocados pelas texturas do SSR (0 quando ainda não alocado).
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        self.targets.as_ref().map_or(0, |t| t.bytes)
    }

    /// Libera os alvos de tela no `resize` ou quando a cena não precisa mais de SSR.
    pub fn release(&mut self) {
        self.targets = None;
        self.glass_bind = None;
        self.history_index = 0;
        self.last_resolved = 0;
    }

    /// Liga o mapa do céu visto (chamado uma vez, antes do primeiro quadro; a vista é estável).
    pub fn set_sky_seen_view(&mut self, view: wgpu::TextureView) {
        self.sky_seen_view = Some(view);
        self.release();
    }

    /// Liga (ou desliga, com `None`) o reflexo por raio do repouso; troca só quando o alvo é recriado.
    pub fn set_idle_specular_views(&mut self, glass: Option<wgpu::TextureView>, opaque: Option<wgpu::TextureView>) {
        self.idle_spec_view = glass;
        self.idle_opaque_view = opaque;
        self.release();
    }

    /// Copia o HDR corrente para o mip 0 da pirâmide e refaz os mips.
    fn encode_color_pyramid(&self, encoder: &mut wgpu::CommandEncoder, targets: &FrameTargets, t: &SsrTargets) {
        let (width, height) = (targets.width, targets.height);
        encoder.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.hdr.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyTextureInfo {
                texture: &t.color_pyr,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        {
            let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("ssr.color_pyramid"),
                timestamp_writes: None,
            });
            cpass.set_bind_group(0, &self.uniform_bind, &[]);
            cpass.set_pipeline(&self.color_down_pipe);
            for (idx, bind) in t.color_down_binds.iter().enumerate() {
                let m = idx + 1;
                let mw = (width >> m).max(1);
                let mh = (height >> m).max(1);
                cpass.set_bind_group(1, bind, &[]);
                cpass.dispatch_workgroups(mw.div_ceil(SSR_LOCAL_SIZE), mh.div_ceil(SSR_LOCAL_SIZE), 1);
            }
        }
    }

    /// Refaz a pirâmide com o HDR corrente: o vidro da próxima camada enxerga a água e os vidros já compostos.
    pub fn refresh_color_pyramid(&self, encoder: &mut wgpu::CommandEncoder, targets: &FrameTargets) {
        if let Some(t) = &self.targets {
            self.encode_color_pyramid(encoder, targets, t);
        }
    }

    /// Bind group `@group(3)` para o passe de vidro (`alpha-pass`) amostrar o SSR da cena opaca.
    #[must_use]
    pub fn glass_bind_group(&self) -> Option<&wgpu::BindGroup> {
        self.glass_bind.as_ref()
    }

    fn ensure_targets(
        &mut self,
        device: &wgpu::Device,
        targets: &FrameTargets,
        downscale: u32,
        point_lights_count: &wgpu::Buffer,
        point_lights: &wgpu::Buffer,
    ) {
        let width = targets.width;
        let height = targets.height;
        let (trace_w, trace_h, scale) = ssr_trace_dimensions_with_downscale(width, height, downscale);
        if let Some(t) = &self.targets {
            if t.full_w == width && t.full_h == height && t.trace_w == trace_w && t.trace_h == trace_h {
                return;
            }
        }
        let color_mips = max_mips_for(width, height, SSR_COLOR_MIPS);
        let hiz_levels = crate::gi_trace::hiz_levels(trace_w, trace_h, SSR_HIZ_MAX_LEVEL);
        let color_pyr = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.ssr.color_pyr"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: color_mips,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: SSR_COLOR_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let color_mip_views: Vec<_> = (0..color_mips)
            .map(|mip| {
                color_pyr.create_view(&wgpu::TextureViewDescriptor {
                    base_mip_level: mip,
                    mip_level_count: Some(1),
                    ..Default::default()
                })
            })
            .collect();
        let color_full_view = color_pyr.create_view(&wgpu::TextureViewDescriptor::default());

        let hiz = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.ssr.hiz"),
            size: wgpu::Extent3d {
                width: trace_w,
                height: trace_h,
                depth_or_array_layers: 1,
            },
            mip_level_count: hiz_levels,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: SSR_HIZ_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING,
            view_formats: &[],
        });
        let hiz_mip_views: Vec<_> = (0..hiz_levels)
            .map(|lvl| {
                hiz.create_view(&wgpu::TextureViewDescriptor {
                    base_mip_level: lvl,
                    mip_level_count: Some(1),
                    ..Default::default()
                })
            })
            .collect();
        let hiz_full_view = hiz.create_view(&wgpu::TextureViewDescriptor::default());

        let trace_usage = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING;
        let make_trace_tex = |label: &'static str| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: trace_w,
                    height: trace_h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: SSR_COLOR_FORMAT,
                usage: trace_usage,
                view_formats: &[],
            })
        };
        let raw = make_trace_tex("hestia.ssr.raw");
        let raw_view = raw.create_view(&wgpu::TextureViewDescriptor::default());
        let scratch = make_trace_tex("hestia.ssr.scratch");
        let scratch_view = scratch.create_view(&wgpu::TextureViewDescriptor::default());
        let h0 = make_trace_tex("hestia.ssr.hist0");
        let h1 = make_trace_tex("hestia.ssr.hist1");
        let hv0 = h0.create_view(&wgpu::TextureViewDescriptor::default());
        let hv1 = h1.create_view(&wgpu::TextureViewDescriptor::default());

        let mut bytes = 0_u64;
        for m in 0..color_mips {
            bytes += texture_bytes_for(SSR_COLOR_FORMAT, (width >> m).max(1), (height >> m).max(1));
        }
        for l in 0..hiz_levels {
            bytes += texture_bytes_for(SSR_HIZ_FORMAT, (trace_w >> l).max(1), (trace_h >> l).max(1));
        }
        bytes += 4 * texture_bytes_for(SSR_COLOR_FORMAT, trace_w, trace_h);

        let glass_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ssr.glass.bind"),
            layout: &self.glass_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&hiz_full_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&color_full_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: point_lights_count.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: point_lights.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(self.sky_seen_view.as_ref().unwrap_or(&self.dummy_planar_view)),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(self.idle_spec_view.as_ref().unwrap_or(&self.dummy_planar_view)),
                },
            ],
        });

        let color_down_binds: Vec<_> = (1..color_mip_views.len())
            .map(|m| {
                device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("ssr.color_down.bind"),
                    layout: &self.color_down_layout,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: wgpu::BindingResource::TextureView(&color_mip_views[m - 1]),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::TextureView(&color_mip_views[m]),
                        },
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: wgpu::BindingResource::Sampler(&self.sampler),
                        },
                    ],
                })
            })
            .collect();

        let hiz_init_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("ssr.hiz_init.bind"),
            layout: &self.hiz_init_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&hiz_mip_views[0]),
                },
            ],
        });

        let hiz_down_binds: Vec<_> = (1..hiz_mip_views.len())
            .map(|l| {
                device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("ssr.hiz_down.bind"),
                    layout: &self.hiz_down_layout,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: wgpu::BindingResource::TextureView(&hiz_mip_views[l - 1]),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::TextureView(&hiz_mip_views[l]),
                        },
                    ],
                })
            })
            .collect();

        let trace_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("ssr.trace.bind"),
            layout: &self.trace_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_normal_rough.view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&hiz_full_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&color_full_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&raw_view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_ext.view),
                },
            ],
        });

        let history_views = [hv0, hv1];
        let make_resolve_bind = |prev_idx: usize, dst_idx: usize| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("ssr.resolve.bind"),
                layout: &self.resolve_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&raw_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&history_views[prev_idx]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_depth_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_normal_rough.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_velocity.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(&history_views[dst_idx]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 6,
                        resource: wgpu::BindingResource::Sampler(&self.sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 7,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_ext.view),
                    },
                ],
            })
        };
        let resolve_binds = [make_resolve_bind(0, 1), make_resolve_bind(1, 0)];
        let make_atrous_bind = |label: &'static str, src: &wgpu::TextureView, dst: &wgpu::TextureView| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout: &self.resolve_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(src),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(src),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_depth_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_normal_rough.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_velocity.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(dst),
                    },
                    wgpu::BindGroupEntry {
                        binding: 6,
                        resource: wgpu::BindingResource::Sampler(&self.sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 7,
                        resource: wgpu::BindingResource::TextureView(&targets.gbuffer_ext.view),
                    },
                ],
            })
        };
        let atrous_1_binds = [
            make_atrous_bind("ssr.atrous1.h0", &history_views[0], &raw_view),
            make_atrous_bind("ssr.atrous1.h1", &history_views[1], &raw_view),
        ];
        let atrous_2_bind = make_atrous_bind("ssr.atrous2", &raw_view, &scratch_view);
        let atrous_4_bind = make_atrous_bind("ssr.atrous4", &scratch_view, &raw_view);

        let make_comp_bind = |view: &wgpu::TextureView| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.ssr.comp.bind.cached"),
                layout: &self.comp_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: self.uniform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&color_mip_views[0]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&self.dummy_planar_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::Sampler(&self.sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(self.idle_opaque_view.as_ref().unwrap_or(&self.dummy_planar_view)),
                    },
                ],
            })
        };
        let comp_no_planar_binds = [make_comp_bind(&history_views[0]), make_comp_bind(&history_views[1])];
        let comp_raw_no_planar_bind = make_comp_bind(&raw_view);

        self.glass_bind = Some(glass_bind);
        self.history_index = 0;
        self.last_resolved = 0;
        self.targets = Some(SsrTargets {
            full_w: width,
            full_h: height,
            trace_w,
            trace_h,
            scale,
            hiz_levels,
            color_pyr,
            color_mip_views,
            color_full_view,
            hiz,
            hiz_mip_views,
            hiz_full_view,
            raw,
            raw_view,
            scratch,
            scratch_view,
            history: [h0, h1],
            history_views,
            color_down_binds,
            hiz_init_bind,
            hiz_down_binds,
            trace_bind,
            resolve_binds,
            atrous_1_binds,
            atrous_2_bind,
            atrous_4_bind,
            comp_no_planar_binds,
            comp_raw_no_planar_bind,
            bytes,
        });
    }

    /// Executa pirâmide HDR, Hi-Z, traço, resolve e composição no HDR opaco do `FrameTargets`.
    #[allow(clippy::too_many_arguments)]
    pub fn encode(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        targets: &FrameTargets,
        frame_bind: &wgpu::BindGroup,
        texture_bind: &wgpu::BindGroup,
        ambient_bind: &wgpu::BindGroup,
        planar_view: Option<&wgpu::TextureView>,
        point_lights_count: &wgpu::Buffer,
        point_lights: &wgpu::Buffer,
        params: &SsrFrameParams,
    ) {
        let width = targets.width;
        let height = targets.height;
        self.ensure_targets(device, targets, params.downscale, point_lights_count, point_lights);
        let t = self.targets.as_ref().expect("alvos SSR criados acima");

        let max_steps = if params.full_res {
            SSR_MAX_STEPS_CAPTURE
        } else if params.camera_moving {
            (SSR_MAX_STEPS_PREVIEW / 2).max(8)
        } else {
            SSR_MAX_STEPS_PREVIEW
        };
        let temporal_alpha = if params.full_res || params.reset_history {
            0.0
        } else if params.camera_moving {
            SSR_TEMPORAL_ALPHA_MOVING
        } else {
            SSR_TEMPORAL_ALPHA_STILL
        };
        let (mirror_pt, mirror_n) = match params.mirror_plane {
            Some((p, n)) => ([p[0], p[1], p[2], 1.0], [n[0], n[1], n[2], crate::params::PLANAR_MATCH_NORMAL_COS]),
            None => ([0.0; 4], [0.0, 0.0, 1.0, 1.0]),
        };
        let uniform = SsrUniform {
            view_proj: params.view_proj,
            inv_view_proj: params.inv_view_proj,
            camera_pos: [params.camera_pos[0], params.camera_pos[1], params.camera_pos[2], 1.0],
            depth_ab: [params.depth_ab[0], params.depth_ab[1], params.near, params.far],
            full_screen: [width as f32, height as f32, 1.0 / width as f32, 1.0 / height as f32],
            trace_screen: [t.trace_w as f32, t.trace_h as f32, 1.0 / t.trace_w as f32, 1.0 / t.trace_h as f32],
            jitter: [params.jitter[0], params.jitter[1], self.max_radiance, 0.0],
            counts: [t.scale, max_steps, t.hiz_levels.saturating_sub(1), params.frame_seed],
            params: [
                SSR_MAX_DISTANCE_M,
                SSR_MAX_ROUGHNESS,
                temporal_alpha,
                t.color_mip_views.len().saturating_sub(1) as f32,
            ],
            mirror_point: mirror_pt,
            mirror_normal: mirror_n,
        };
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));

        // 1. HDR atual -> pirâmide (mip 0 + cone por rugosidade).
        self.encode_color_pyramid(encoder, targets, t);
        let run_atrous = !params.full_res && !params.camera_moving && self.spatial_denoise_enabled;
        {
            let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("ssr.hiz_and_trace"),
                timestamp_writes: None,
            });
            cpass.set_bind_group(0, &self.uniform_bind, &[]);
            // 2. Hi-Z nível 0 + níveis seguintes.
            cpass.set_pipeline(&self.hiz_init_pipe);
            cpass.set_bind_group(1, &t.hiz_init_bind, &[]);
            cpass.dispatch_workgroups(t.trace_w.div_ceil(SSR_LOCAL_SIZE), t.trace_h.div_ceil(SSR_LOCAL_SIZE), 1);

            cpass.set_pipeline(&self.hiz_down_pipe);
            for (idx, bind) in t.hiz_down_binds.iter().enumerate() {
                let l = idx + 1;
                let lw = (t.trace_w >> l).max(1);
                let lh = (t.trace_h >> l).max(1);
                cpass.set_bind_group(1, bind, &[]);
                cpass.dispatch_workgroups(lw.div_ceil(SSR_LOCAL_SIZE), lh.div_ceil(SSR_LOCAL_SIZE), 1);
            }

            // 3. Traço Hi-Z em `trace_w × trace_h`.
            cpass.set_pipeline(&self.trace_pipe);
            cpass.set_bind_group(1, &t.trace_bind, &[]);
            cpass.dispatch_workgroups(t.trace_w.div_ceil(SSR_LOCAL_SIZE), t.trace_h.div_ceil(SSR_LOCAL_SIZE), 1);

            // 4. Filtro bilateral + reprojeção temporal ping-pong + 3 níveis à-trous em rugosidade média.
            let prev_idx = self.history_index;
            let dst_idx = 1 - prev_idx;
            cpass.set_pipeline(&self.resolve_pipe);
            cpass.set_bind_group(1, &t.resolve_binds[prev_idx], &[]);
            cpass.dispatch_workgroups(t.trace_w.div_ceil(SSR_LOCAL_SIZE), t.trace_h.div_ceil(SSR_LOCAL_SIZE), 1);
            if run_atrous {
                let wg_x = t.trace_w.div_ceil(SSR_LOCAL_SIZE);
                let wg_y = t.trace_h.div_ceil(SSR_LOCAL_SIZE);
                cpass.set_pipeline(&self.atrous_1_pipe);
                cpass.set_bind_group(1, &t.atrous_1_binds[dst_idx], &[]);
                cpass.dispatch_workgroups(wg_x, wg_y, 1);

                cpass.set_pipeline(&self.atrous_2_pipe);
                cpass.set_bind_group(1, &t.atrous_2_bind, &[]);
                cpass.dispatch_workgroups(wg_x, wg_y, 1);

                cpass.set_pipeline(&self.atrous_4_pipe);
                cpass.set_bind_group(1, &t.atrous_4_bind, &[]);
                cpass.dispatch_workgroups(wg_x, wg_y, 1);
            }
            self.history_index = dst_idx;
            self.last_resolved = dst_idx;
        }

        // 5. Composição seletiva (`LoadOp::Load` + `discard` em pixels sem SSR/espelho) sobre `targets.hdr`.
        let resolved_view = if run_atrous { &t.raw_view } else { &t.history_views[self.last_resolved] };
        let comp_dynamic = planar_view.map(|planar| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.ssr.comp.bind"),
                layout: &self.comp_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: self.uniform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&t.color_mip_views[0]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(resolved_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(planar),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::Sampler(&self.sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(self.idle_opaque_view.as_ref().unwrap_or(&self.dummy_planar_view)),
                    },
                ],
            })
        });
        let comp_bind = comp_dynamic.as_ref().unwrap_or(if run_atrous {
            &t.comp_raw_no_planar_bind
        } else {
            &t.comp_no_planar_binds[self.last_resolved]
        });
        let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("ssr-composite"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &targets.hdr.view,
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
        rpass.set_pipeline(&self.composite_pipe);
        rpass.set_bind_group(0, frame_bind, &[]);
        rpass.set_bind_group(1, texture_bind, &[]);
        rpass.set_bind_group(2, ambient_bind, &[]);
        rpass.set_bind_group(3, comp_bind, &[]);
        rpass.draw(0..3, 0..1);
        drop(rpass);
        // O vidro lê o fundo desta pirâmide: sem refazê-la, piso e tampos vistos através dele ficavam com o
        // reflexo de céu não ocluído que a composição acabou de corrigir (mais claros só atrás do vidro).
        self.encode_color_pyramid(encoder, targets, t);
    }
}

fn max_mips_for(width: u32, height: u32, max_mips: u32) -> u32 {
    let mut w = width.max(1);
    let mut h = height.max(1);
    let mut mips = 1;
    while (w > 1 || h > 1) && mips < max_mips {
        w = w.div_ceil(2);
        h = h.div_ceil(2);
        mips += 1;
    }
    mips
}
