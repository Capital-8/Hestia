//! Passe de céu físico independente do frame graph (E6b).
//!
//! [`SkyGpu::new`] gera as tabelas ([`crate::tables_gpu::AtmosTables`]), cria o uniforme do céu e os
//! pipelines; [`SkyGpu::set_frame`] grava a direção do sol de [`SkyParams`]; [`SkyGpu::encode`]
//! executa o compute 1×1 (irradiância difusa + oclusão do sol) e desenha céu + disco solar no alvo
//! informado. Nada aqui conhece `render-service`, o grafo ou os alvos do raster: o coordenador liga
//! o módulo depois, trocando o passe `sky-atmosphere`.
//!
//! O alvo do passe é escolhido pelo chamador (`Rgba16Float` no HDR do grafo ou `Rgba32Float` nos
//! testes): a radiância sai em **cd/m² linear** (a escala `L/30,6` do Enscape, se desejada, é
//! aplicada na ligação). O compute 1×1 grava `rgb` = irradiância difusa (lx, tabela) e
//! `a` = visibilidade do sol pela atmosfera.

use std::sync::Mutex;

use crate::gpu_params::{AstroUniform, SkyUniform, LUT_HDR_SCALE};
use crate::moon_textures::{generate_mip_chain_rgba8, MoonMaps};
use crate::nishita_cpu;
use crate::tables_gpu::{wgsl_source, AtmosTables};
use crate::SkyParams;

const NISHITA_TEX_WIDTH: u32 = 128;
const NISHITA_TEX_HEIGHT: u32 = 128;

/// Descrição de uma textura `RGBA8` com cadeia de mips gerada na CPU.
struct MipTexture<'a> {
    label: &'a str,
    format: wgpu::TextureFormat,
    width: u32,
    height: u32,
    is_normal_height: bool,
    is_srgb: bool,
}

fn upload_rgba_tex_mipmapped(device: &wgpu::Device, queue: &wgpu::Queue, desc: MipTexture<'_>, rgba: &[u8]) -> (wgpu::Texture, wgpu::TextureView) {
    let MipTexture {
        label,
        format,
        width,
        height,
        is_normal_height,
        is_srgb,
    } = desc;
    let mips = generate_mip_chain_rgba8(rgba, width, height, is_normal_height, is_srgb);
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: mips.len() as u32,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    for (level, (mw, mh, bytes)) in mips.iter().enumerate() {
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &tex,
                mip_level: level as u32,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(*mw * 4),
                rows_per_image: Some(*mh),
            },
            wgpu::Extent3d {
                width: *mw,
                height: *mh,
                depth_or_array_layers: 1,
            },
        );
    }
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

fn create_sky_bind_group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    tables: &AtmosTables,
    nishita_view: &wgpu::TextureView,
    astro_uniform: &wgpu::Buffer,
    moon_albedo_view: &wgpu::TextureView,
    moon_normal_view: &wgpu::TextureView,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("hestia.sky.inputs"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(tables.rayleigh_view()),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(tables.mie_view()),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::TextureView(tables.sky_multi_view()),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: wgpu::BindingResource::TextureView(tables.transmittance_view()),
            },
            wgpu::BindGroupEntry {
                binding: 4,
                resource: wgpu::BindingResource::Sampler(tables.sampler()),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: wgpu::BindingResource::TextureView(nishita_view),
            },
            wgpu::BindGroupEntry {
                binding: 6,
                resource: astro_uniform.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 7,
                resource: wgpu::BindingResource::TextureView(moon_albedo_view),
            },
            wgpu::BindGroupEntry {
                binding: 8,
                resource: wgpu::BindingResource::TextureView(moon_normal_view),
            },
        ],
    })
}

/// Shader do céu (ponto de entrada `vs_fullscreen` + `fs_sky`).
pub const SKY_WGSL: &str = include_str!("shaders/sky_gpu.wgsl");
/// Shader da irradiância difusa/oclusão 1×1 (`cs_sun_occlusion`).
pub const SUN_OCCLUSION_WGSL: &str = include_str!("shaders/sky_sun_occlusion.wgsl");
/// Lado da captura octaédrica do céu para o IBL (mesma base da cadeia pré-filtrada, W15c).
pub const SKY_CAPTURE_SIZE: u32 = crate::ibl::PREFILTER_BASE_SIZE;
/// Formato da captura octaédrica: `Rgba16Float` (filtrável, o mesmo do mapa pré-filtrado).
pub const SKY_CAPTURE_FORMAT: wgpu::TextureFormat = crate::ibl::PREFILTER_FORMAT;

/// Passo de céu da E6b: tabelas, pipelines, uniforme e a textura 1×1.
pub struct SkyGpu {
    width: u32,
    height: u32,
    tables: AtmosTables,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    sky_bind: wgpu::BindGroup,
    occlusion_bind: wgpu::BindGroup,
    sky_pipeline: wgpu::RenderPipeline,
    occlusion_pipeline: wgpu::ComputePipeline,
    /// W21: uniforme e pipeline da captura octaédrica do céu para o IBL.
    capture_uniform: wgpu::Buffer,
    capture_uniform_bind: wgpu::BindGroup,
    capture_pipeline: wgpu::RenderPipeline,
    /// Céu visto por vidros e espelhos (`fs_sky_seen`): uniforme próprio, para gravar no mesmo quadro que a captura do IBL.
    seen_uniform: wgpu::Buffer,
    seen_uniform_bind: wgpu::BindGroup,
    seen_pipeline: wgpu::RenderPipeline,
    sky_irradiance: wgpu::Texture,
    sky_irradiance_view: wgpu::TextureView,
    nishita_tex: wgpu::Texture,
    nishita_view: wgpu::TextureView,
    sky_layout: wgpu::BindGroupLayout,
    astro_uniform: wgpu::Buffer,
    _moon_albedo_tex: wgpu::Texture,
    _moon_normal_tex: wgpu::Texture,
    moon_hd_loaded: bool,
    nishita_mode: bool,
    /// 0.2.9: visual do céu em camadas empacotado em `camera_pos.w` (1,0 = céu de sempre).
    look: std::cell::Cell<f32>,
    /// Ganho de exposição do quadro (`2^(-(EV - pre_exp_stops))`), gravado em `geometry.w` para controle tonal próprio dos discos solares/lunares ampliados (sem alterar iluminação nem IBL).
    exposure_gain: std::cell::Cell<f32>,
    nishita_scale_to_lut: f32,
    nishita_baked_elev_mdeg: Mutex<Option<i32>>,
}

impl SkyGpu {
    /// Cria as tabelas (uma vez, custo de boot) e os pipelines para um alvo `target_format`.
    #[must_use]
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, target_format: wgpu::TextureFormat) -> Self {
        Self::new_with_cache(device, queue, width, height, target_format, None)
    }

    /// Igual a [`Self::new`], reaproveitando o cache de pipelines do Vulkan (W43) quando existe
    /// (céu, oclusão do sol, captura do IBL e tabelas do Bruneton).
    #[must_use]
    pub fn new_with_cache(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        width: u32,
        height: u32,
        target_format: wgpu::TextureFormat,
        cache: Option<&wgpu::PipelineCache>,
    ) -> Self {
        assert!(width > 0 && height > 0, "SkyGpu: tela vazia");
        let tables = AtmosTables::build_with_cache(device, queue, cache);
        let uniform_stage = wgpu::ShaderStages::VERTEX_FRAGMENT | wgpu::ShaderStages::COMPUTE;
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.sky.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: uniform_stage,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SkyUniform>() as u64),
                },
                count: None,
            }],
        });
        let sky_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.sky.inputs"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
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
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 6,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<AstroUniform>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 7,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 8,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let occlusion_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.sky.occlusion"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba32Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });

        let sky_irradiance = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.sky.irradiance"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let sky_irradiance_view = sky_irradiance.create_view(&wgpu::TextureViewDescriptor::default());

        let nishita_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.sky.nishita"),
            size: wgpu::Extent3d {
                width: NISHITA_TEX_WIDTH,
                height: NISHITA_TEX_HEIGHT,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let nishita_view = nishita_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.sky.uniform"),
            size: std::mem::size_of::<SkyUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.sky.uniform"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        // W21: uniforme separado da captura (a escala do raster entra em `geometry.w` sem tocar no
        // uniforme do céu de tela).
        let capture_uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.sky.capture.uniform"),
            size: std::mem::size_of::<SkyUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let capture_uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.sky.capture.uniform"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: capture_uniform.as_entire_binding(),
            }],
        });
        let seen_uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.sky.seen.uniform"),
            size: std::mem::size_of::<SkyUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let seen_uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.sky.seen.uniform"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: seen_uniform.as_entire_binding(),
            }],
        });
        let astro_uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.sky.astro"),
            size: std::mem::size_of::<AstroUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        queue.write_buffer(&astro_uniform, 0, bytemuck::bytes_of(&AstroUniform::disabled()));
        let moon_maps = MoonMaps::load();
        let (moon_albedo_tex, moon_albedo_view) = upload_rgba_tex_mipmapped(
            device,
            queue,
            MipTexture {
                label: "hestia.sky.moon.albedo",
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                width: moon_maps.width,
                height: moon_maps.height,
                is_normal_height: false,
                is_srgb: true,
            },
            &moon_maps.albedo_rgba,
        );
        let (moon_normal_tex, moon_normal_view) = upload_rgba_tex_mipmapped(
            device,
            queue,
            MipTexture {
                label: "hestia.sky.moon.normal",
                format: wgpu::TextureFormat::Rgba8Unorm,
                width: moon_maps.width,
                height: moon_maps.height,
                is_normal_height: true,
                is_srgb: false,
            },
            &moon_maps.normal_rgba,
        );
        let sky_bind = create_sky_bind_group(
            device,
            &sky_layout,
            &tables,
            &nishita_view,
            &astro_uniform,
            &moon_albedo_view,
            &moon_normal_view,
        );
        let occlusion_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.sky.occlusion"),
            layout: &occlusion_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: tables.e_buffer().as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&sky_irradiance_view),
                },
            ],
        });

        let pipeline_layout = |layouts: &[&wgpu::BindGroupLayout]| {
            let mut options: Vec<Option<&wgpu::BindGroupLayout>> = Vec::with_capacity(layouts.len());
            options.extend(layouts.iter().map(|layout| Some(*layout)));
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("hestia.sky.layout"),
                bind_group_layouts: &options,
                immediate_size: 0,
            })
        };
        let sky_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.sky"),
            source: wgpu::ShaderSource::Wgsl(wgsl_source(SKY_WGSL).into()),
        });
        let occlusion_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.sky.occlusion"),
            source: wgpu::ShaderSource::Wgsl(wgsl_source(SUN_OCCLUSION_WGSL).into()),
        });
        let sky_pipeline_layout = pipeline_layout(&[&uniform_layout, &sky_layout]);
        let sky_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.sky.pipeline"),
            layout: Some(&sky_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &sky_module,
                entry_point: Some("vs_fullscreen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &sky_module,
                entry_point: Some("fs_sky"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: target_format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache,
        });
        let occlusion_pipeline_layout = pipeline_layout(&[&uniform_layout, &occlusion_layout]);
        let occlusion_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.sky.occlusion"),
            layout: Some(&occlusion_pipeline_layout),
            module: &occlusion_module,
            entry_point: Some("cs_sun_occlusion"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache,
        });
        let capture_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.sky.capture.pipeline"),
            layout: Some(&sky_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &sky_module,
                entry_point: Some("vs_fullscreen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &sky_module,
                entry_point: Some("fs_sky_octa"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: SKY_CAPTURE_FORMAT,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache,
        });
        let seen_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.sky.seen.pipeline"),
            layout: Some(&sky_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &sky_module,
                entry_point: Some("vs_fullscreen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &sky_module,
                entry_point: Some("fs_sky_seen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: SKY_CAPTURE_FORMAT,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache,
        });

        Self {
            width,
            height,
            tables,
            uniform,
            uniform_bind,
            sky_bind,
            occlusion_bind,
            sky_pipeline,
            occlusion_pipeline,
            capture_uniform,
            capture_uniform_bind,
            capture_pipeline,
            seen_uniform,
            seen_uniform_bind,
            seen_pipeline,
            sky_irradiance,
            sky_irradiance_view,
            nishita_tex,
            nishita_view,
            sky_layout,
            astro_uniform,
            _moon_albedo_tex: moon_albedo_tex,
            _moon_normal_tex: moon_normal_tex,
            moon_hd_loaded: false,
            nishita_mode: false,
            look: std::cell::Cell::new(1.0),
            exposure_gain: std::cell::Cell::new(0.0),
            nishita_scale_to_lut: 1.0,
            nishita_baked_elev_mdeg: Mutex::new(None),
        }
    }

    /// Define o ganho de exposição pós-céu do quadro para preservação de relevo nos discos visíveis.
    pub fn set_exposure_gain(&self, gain: f32) {
        self.exposure_gain.set(if gain.is_finite() && gain > 0.0 { gain } else { 0.0 });
    }

    /// Ativa ou desativa a amostragem do mapa físico Nishita assado uma vez quando a elevação do sol muda.
    ///
    /// `working_to_cd` converte a unidade de trabalho da cena em cd/m² físicos antes da divisão
    /// por [`LUT_HDR_SCALE`] dentro da textura `Rgba16Float`.
    pub fn set_nishita_mode(&mut self, enabled: bool, working_to_cd: f32) {
        self.nishita_mode = enabled;
        self.nishita_scale_to_lut = working_to_cd / LUT_HDR_SCALE;
        if let Ok(mut cached) = self.nishita_baked_elev_mdeg.lock() {
            *cached = None;
        }
    }

    fn ensure_nishita_baked(&self, queue: &wgpu::Queue, sun_dir: [f32; 3]) {
        let len = (sun_dir[0] * sun_dir[0] + sun_dir[1] * sun_dir[1] + sun_dir[2] * sun_dir[2]).sqrt();
        let sun_z = if len > 1e-6 { sun_dir[2] / len } else { 1.0 };
        let elev_rad = sun_z.clamp(-1.0, 1.0).asin();
        let quant = (elev_rad.to_degrees() * 20.0).round() as i32;
        if let Ok(cached) = self.nishita_baked_elev_mdeg.lock() {
            if *cached == Some(quant) {
                return;
            }
        }
        let texels = nishita_cpu::bake_nishita_equirect_f16(elev_rad, NISHITA_TEX_WIDTH, NISHITA_TEX_HEIGHT, self.nishita_scale_to_lut);
        let bytes = bytemuck::cast_slice(&texels);
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.nishita_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(NISHITA_TEX_WIDTH * 8),
                rows_per_image: Some(NISHITA_TEX_HEIGHT),
            },
            wgpu::Extent3d {
                width: NISHITA_TEX_WIDTH,
                height: NISHITA_TEX_HEIGHT,
                depth_or_array_layers: 1,
            },
        );
        if let Ok(mut cached) = self.nishita_baked_elev_mdeg.lock() {
            *cached = Some(quant);
        }
    }

    /// Atualiza só o tamanho de tela usado no uniforme do céu (W33c). As tabelas de Bruneton, os
    /// pipelines e a textura 1×1 de irradiância não dependem da resolução: um `resize` do grafo
    /// não as recria (nuvens e céu não piscam ao trocar 0,5↔1,0 na prévia).
    pub fn resize(&mut self, width: u32, height: u32) {
        assert!(width > 0 && height > 0, "SkyGpu: tela vazia");
        self.width = width;
        self.height = height;
    }

    /// Tabelas geradas (transmitância, espalhamento, irradiância, céu combinado).
    #[must_use]
    pub fn tables(&self) -> &AtmosTables {
        &self.tables
    }

    /// Textura 1×1 da irradiância difusa/oclusão do sol (escrita por [`SkyGpu::encode`]).
    #[must_use]
    pub fn sky_irradiance(&self) -> &wgpu::Texture {
        &self.sky_irradiance
    }

    /// View da textura 1×1 (para o grafo consumir, futuramente).
    #[must_use]
    pub fn sky_irradiance_view(&self) -> &wgpu::TextureView {
        &self.sky_irradiance_view
    }

    /// 0.2.9: visual do céu em camadas. `layered = false` volta ao céu de sempre (bit a bit).
    /// `haze` 0..1 (0,5 = névoa de sempre) e `boost` 0..1 (realce só do céu visto) vão empacotados em
    /// `camera_pos.w` como `2 + q(haze) + 1000·q(boost)`, `q(x) = round(100·x)`; o valor `1,0` é o neutro.
    pub fn set_look(&self, layered: bool, haze: f64, boost: f64) {
        let v = if layered {
            let q = |x: f64| (x.clamp(0.0, 1.0) * 100.0).round() as f32;
            2.0 + q(haze) + 1000.0 * q(boost)
        } else {
            1.0
        };
        self.look.set(v);
    }

    /// Valor empacotado do visual (para a chave do IBL).
    #[must_use]
    pub fn look(&self) -> f32 {
        self.look.get()
    }

    /// Atualiza os parâmetros astronômicos (Lua, Sol real, eclipses e estrelas) para o próximo passe.
    pub fn set_astronomy(&self, queue: &wgpu::Queue, astro: &AstroUniform) {
        queue.write_buffer(&self.astro_uniform, 0, bytemuck::bytes_of(astro));
    }

    /// Indica se o mapa lunar de alta resolução (`2048×1024`) já foi carregado na GPU sob demanda.
    #[must_use]
    pub const fn moon_hd_loaded(&self) -> bool {
        self.moon_hd_loaded
    }

    /// Carrega na GPU o mosaico lunar de alta resolução (`2048×1024`, albedo + normais/altura com mipmaps)
    /// exclusivamente quando a escala visual da Lua exceder `1×`.
    pub fn ensure_moon_hd(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, moon_scale: f32) -> bool {
        if self.moon_hd_loaded || moon_scale <= 1.001 || std::env::var_os("HESTIA_MOON_FORCE_SD").is_some() {
            return false;
        }
        let maps = MoonMaps::load_hd();
        let (alb_tex, alb_view) = upload_rgba_tex_mipmapped(
            device,
            queue,
            MipTexture {
                label: "hestia.sky.moon.albedo.hd",
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                width: maps.width,
                height: maps.height,
                is_normal_height: false,
                is_srgb: true,
            },
            &maps.albedo_rgba,
        );
        let (nrm_tex, nrm_view) = upload_rgba_tex_mipmapped(
            device,
            queue,
            MipTexture {
                label: "hestia.sky.moon.normal.hd",
                format: wgpu::TextureFormat::Rgba8Unorm,
                width: maps.width,
                height: maps.height,
                is_normal_height: true,
                is_srgb: false,
            },
            &maps.normal_rgba,
        );
        self.sky_bind = create_sky_bind_group(
            device,
            &self.sky_layout,
            &self.tables,
            &self.nishita_view,
            &self.astro_uniform,
            &alb_view,
            &nrm_view,
        );
        self._moon_albedo_tex = alb_tex;
        self._moon_normal_tex = nrm_tex;
        self.moon_hd_loaded = true;
        true
    }

    /// Grava o uniforme do quadro a partir de [`SkyParams`] (direção do sol normalizada).
    pub fn set_frame(&self, queue: &wgpu::Queue, params: &SkyParams, inv_view_proj: [[f32; 4]; 4], camera_pos: [f32; 3]) -> SkyUniform {
        let mut uniform = SkyUniform::new(self.width, self.height, inv_view_proj, camera_pos, params);
        uniform.camera_pos[3] = self.look.get();
        uniform.geometry[3] = self.exposure_gain.get();
        if self.nishita_mode {
            self.ensure_nishita_baked(queue, params.sun_direction);
            uniform.sun_dir[3] = 1.0;
        }
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        uniform
    }

    /// Executa o compute 1×1 e desenha o céu no alvo (depois de [`SkyGpu::set_frame`]).
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView) {
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sky-irradiance"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.occlusion_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &self.occlusion_bind, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("sky-atmosphere-gpu"),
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
            pass.set_pipeline(&self.sky_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &self.sky_bind, &[]);
            pass.draw(0..3, 0..1);
        }
    }

    /// Céu exibido no hemisfério superior (`size²`, `SKY_CAPTURE_FORMAT`), para reflexo e transmissão de vidro.
    pub fn encode_seen(&self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView, size: u32, params: &SkyParams, scale: f32) {
        let mut uniform = SkyUniform::new(size, size, [[0.0; 4]; 4], [0.0, 0.0, 0.0], params);
        uniform.geometry[3] = scale;
        uniform.camera_pos[3] = self.look.get();
        if self.nishita_mode {
            self.ensure_nishita_baked(queue, params.sun_direction);
            uniform.sun_dir[3] = 1.0;
        }
        queue.write_buffer(&self.seen_uniform, 0, bytemuck::bytes_of(&uniform));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sky-seen"),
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
        pass.set_pipeline(&self.seen_pipeline);
        pass.set_bind_group(0, &self.seen_uniform_bind, &[]);
        pass.set_bind_group(1, &self.sky_bind, &[]);
        pass.draw(0..3, 0..1);
    }

    /// W21: captura octaédrica do céu (`SKY_CAPTURE_SIZE²`, `Rgba16Float`) na escala do raster.
    ///
    /// Roda só quando a chave do IBL muda; o disco solar não entra (o `fs_direct` já o ilumina) e a
    /// escala (`SKY_RADIANCE_TO_WORKING`) vai em `geometry.w` do uniforme próprio da captura.
    pub fn encode_capture(&self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView, params: &SkyParams, scale: f32) {
        let size = SKY_CAPTURE_SIZE;
        let mut uniform = SkyUniform::new(size, size, [[0.0; 4]; 4], [0.0, 0.0, 0.0], params);
        uniform.geometry[3] = scale;
        uniform.camera_pos[3] = self.look.get();
        if self.nishita_mode {
            self.ensure_nishita_baked(queue, params.sun_direction);
            uniform.sun_dir[3] = 1.0;
        }
        queue.write_buffer(&self.capture_uniform, 0, bytemuck::bytes_of(&uniform));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sky-atmosphere-capture"),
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
        pass.set_pipeline(&self.capture_pipeline);
        pass.set_bind_group(0, &self.capture_uniform_bind, &[]);
        pass.set_bind_group(1, &self.sky_bind, &[]);
        pass.draw(0..3, 0..1);
    }
}
