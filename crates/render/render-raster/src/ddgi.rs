//! Volume DDGI (Dynamic Diffuse Global Illumination) em espaço de mundo sobre BVH GPU (W37).
//!
//! Mantém uma grade `16×16×8` (`2.048` sondas) com dois atlas ping-pong em `Rgba16Float`:
//! - irradiância octaédrica (`512×256`, tiles `8×8`, miolo `6×6` com borda espelhada, curva γ=2);
//! - visibilidade radial (`1024×512`, tiles `16×16`, miolo `14×14`, momentos `E[d], E[d²]` no rg e
//!   a visibilidade do céu da sonda no alfa, ficha W70).
//!
//! Em cada quadro da prévia apenas uma fatia cíclica de sondas é traçada e integrada; com a
//! câmera parada e na captura still o volume converge com múltiplas passadas multi-rebote sem
//! alocação extra por resolução de tela e sem depender do espaço de tela.

use bytemuck::{Pod, Zeroable};

use crate::area_lights::{resolve_area_lights, GpuAreaLight};
use crate::ddgi_cpu::{atlas_dimensions, random_rotation_quat, DdgiGrid};
use crate::gbuffer::{FrameTargets, HDR_FORMAT};
use crate::gpu::texture_bytes_for;
use crate::lights::{resolve_lights, GpuLight};
use crate::params::{
    DDGI_ATLAS_COLS, DDGI_ATLAS_ROWS, DDGI_BACKFACE_THRESHOLD, DDGI_DEPTH_SHARPNESS, DDGI_DEPTH_TILE, DDGI_GAMMA, DDGI_IRRAD_TILE, DDGI_LOCAL_SIZE,
    DDGI_MAX_AREA_LIGHTS, DDGI_MAX_POINT_LIGHTS, DDGI_MAX_RADIANCE, DDGI_MULTIBOUNCE_GAIN, DDGI_NORMAL_BIAS, DDGI_PROBES_CAPTURE, DDGI_RAYS_CAPTURE,
    DDGI_RELOCATE_MAX_FRAC, DDGI_VIEW_BIAS, HDR_F16_MAX,
};
use crate::rt::GpuBvh;
use render_core::scene::SceneLight;

/// Fonte concatenado de traço (`rt_core + lights + area_lights + ddgi_trace.wgsl`).
pub const DDGI_TRACE_WGSL: &str = concat!(
    include_str!("rt/rt_core.wgsl"),
    "\n",
    include_str!("shaders/lights.wgsl"),
    "\n",
    include_str!("shaders/area_lights.wgsl"),
    "\n",
    include_str!("shaders/ddgi_trace.wgsl"),
);
/// Shader de integração temporal/esférica das sondas (`ddgi_update.wgsl`).
pub const DDGI_UPDATE_WGSL: &str = include_str!("shaders/ddgi_update.wgsl");
/// Shader de composição cheia em `hdr` (`ddgi_composite.wgsl`).
pub const DDGI_COMPOSITE_WGSL: &str = include_str!("shaders/ddgi_composite.wgsl");

/// Formato dos atlas de irradiância e profundidade (aceito em `STORAGE_BINDING` + filtro linear).
pub const DDGI_ATLAS_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// Uniforme do DDGI (208 B, espelho de `DdgiFrame` nos três shaders `ddgi_*.wgsl`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct DdgiUniform {
    pub grid_origin: [f32; 4],
    pub grid_spacing: [f32; 4],
    pub grid_counts: [u32; 4],
    pub dispatch: [u32; 4],
    pub params: [f32; 4],
    pub bias: [f32; 4],
    pub sun_dir: [f32; 4],
    pub sun_color: [f32; 4],
    pub sky_zenith: [f32; 4],
    pub sky_horizon: [f32; 4],
    pub ground_color: [f32; 4],
    pub rotation: [f32; 4],
    pub atlas: [u32; 4],
}

/// Espelho de `Defasado` na composição.
#[repr(C)]
#[derive(Clone, Copy, Default, bytemuck::Pod, bytemuck::Zeroable)]
struct Defasado {
    caixas: [u32; 4],
    limites: [[f32; 4]; 4],
}

/// Parâmetros de iluminação de um despacho DDGI.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DdgiFrameDesc {
    pub grid: DdgiGrid,
    pub start_probe: u32,
    pub probe_count: u32,
    pub rays_per_probe: u32,
    pub seed: u32,
    pub hysteresis: f32,
    pub ambient_strength: f32,
    pub sun_dir: [f32; 3],
    pub sun_color: [f32; 3],
    pub sky_zenith: [f32; 3],
    pub sky_horizon: [f32; 3],
    pub night: f32,
    pub ground_enabled: bool,
    pub ground_color: [f32; 3],
    pub night_boost: f32,
    /// Multiplicador da luz rebatida na composição (W68); `1` = comportamento anterior.
    // spec: ficha W68 §"Campos novos" — `lighting.giIntensity` (0..2).
    pub gi_scale: f32,
    /// Câmera em volume fechado: além da borda da grade vale a luz das sondas da borda que o ponto enxerga, não a do céu.
    pub interior: bool,
}

impl DdgiUniform {
    #[must_use]
    pub fn from_desc(desc: &DdgiFrameDesc) -> Self {
        Self::from_desc_with_pre_exp_scale(desc, 1.0)
    }

    /// Constrói o uniforme escalando o teto de radiância por `pre_exp_scale` para não esmagar
    /// cenas noturnas pré-expostas durante o traço das sondas DDGI.
    #[must_use]
    pub fn from_desc_with_pre_exp_scale(desc: &DdgiFrameDesc, pre_exp_scale: f32) -> Self {
        let total = desc.grid.total_probes();
        let scale = if pre_exp_scale.is_finite() && pre_exp_scale > 1.0 {
            pre_exp_scale
        } else {
            1.0
        };
        let max_radiance = (DDGI_MAX_RADIANCE * scale).clamp(DDGI_MAX_RADIANCE, HDR_F16_MAX * 0.5);
        Self {
            grid_origin: [desc.grid.origin[0], desc.grid.origin[1], desc.grid.origin[2], 0.0],
            grid_spacing: [
                desc.grid.spacing[0],
                desc.grid.spacing[1],
                desc.grid.spacing[2],
                f32::from(u8::from(desc.interior)),
            ],
            grid_counts: [desc.grid.counts[0], desc.grid.counts[1], desc.grid.counts[2], total],
            dispatch: [
                desc.start_probe % total.max(1),
                desc.probe_count.min(DDGI_PROBES_CAPTURE).min(total),
                desc.rays_per_probe.clamp(1, DDGI_RAYS_CAPTURE),
                desc.seed,
            ],
            params: [desc.hysteresis, DDGI_MULTIBOUNCE_GAIN, max_radiance, desc.ambient_strength],
            bias: [DDGI_NORMAL_BIAS, DDGI_VIEW_BIAS, DDGI_DEPTH_SHARPNESS, DDGI_GAMMA],
            sun_dir: [desc.sun_dir[0], desc.sun_dir[1], desc.sun_dir[2], f32::from(u8::from(desc.ground_enabled))],
            sun_color: [desc.sun_color[0], desc.sun_color[1], desc.sun_color[2], 0.0],
            sky_zenith: [desc.sky_zenith[0], desc.sky_zenith[1], desc.sky_zenith[2], desc.night],
            // W68: o `w` (antes sempre 0) carrega o multiplicador da composição do DDGI.
            sky_horizon: [desc.sky_horizon[0], desc.sky_horizon[1], desc.sky_horizon[2], desc.gi_scale],
            ground_color: [desc.ground_color[0], desc.ground_color[1], desc.ground_color[2], 1.0 + desc.night_boost],
            rotation: random_rotation_quat(desc.seed),
            atlas: [DDGI_ATLAS_COLS, DDGI_ATLAS_ROWS, DDGI_IRRAD_TILE, DDGI_DEPTH_TILE],
        }
    }
}

/// Entradas do despacho de traço/integração das sondas.
pub struct DdgiTraceInputs<'a> {
    pub bvh: &'a GpuBvh,
    pub tri_surfaces: &'a wgpu::Buffer,
}

/// Entradas da composição em tela cheia (`hdr`).
pub struct DdgiCompositeInputs<'a> {
    pub frame_bind: &'a wgpu::BindGroup,
    pub targets: &'a FrameTargets,
    pub ao_view: &'a wgpu::TextureView,
    pub sky_sh: &'a wgpu::Buffer,
}

struct AtlasTex {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
}

/// Volume completo de sondas DDGI na GPU.
pub struct DdgiPass {
    irradiance: [AtlasTex; 2],
    depth: [AtlasTex; 2],
    current: usize,
    /// Cópia do volume mostrada enquanto o vivo é refeito do zero.
    irradiance_exibida: AtlasTex,
    depth_exibida: AtlasTex,
    offsets_exibidos: wgpu::Buffer,
    recomeco_pendente: bool,
    exibindo_copia: bool,
    /// Uniforme da composição com as caixas do que mudou (vazio = volume em dia).
    defasado: wgpu::Buffer,
    irrad_dims: [u32; 2],
    depth_dims: [u32; 2],
    uniform: wgpu::Buffer,
    probe_offsets: wgpu::Buffer,
    ray_hits: wgpu::Buffer,
    /// Luzes das sondas (contagem e registros, pontuais e de área), independentes da câmera.
    light_count: wgpu::Buffer,
    light_storage: wgpu::Buffer,
    area_count: wgpu::Buffer,
    area_storage: wgpu::Buffer,
    total_probes: u32,
    texture_bytes: u64,
    buffer_bytes: u64,
    _sampler: wgpu::Sampler,
    trace_pipeline: wgpu::ComputePipeline,
    trace_bvh_layout: wgpu::BindGroupLayout,
    trace_lights_layout: wgpu::BindGroupLayout,
    trace_atlas_binds: [wgpu::BindGroup; 2],
    irrad_pipeline: wgpu::ComputePipeline,
    depth_pipeline: wgpu::ComputePipeline,
    update_binds: [wgpu::BindGroup; 2],
    composite_pipeline: wgpu::RenderPipeline,
    composite_gbuf_layout: wgpu::BindGroupLayout,
    composite_atlas_binds: [wgpu::BindGroup; 3],
    pre_exp_scale: f32,
    max_radiance_override: Option<f32>,
    /// Coleta difusa do repouso (`IdleRtPass::diffuse_view`); sem ela vale a textura neutra 1×1.
    idle_diffuse: Option<wgpu::TextureView>,
    idle_none: wgpu::TextureView,
}

impl DdgiPass {
    /// Cria o volume DDGI na GPU; devolve `Err` se algum shader não validar ou faltar limite.
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, frame_layout: &wgpu::BindGroupLayout) -> Result<Self, String> {
        let limits = device.limits();
        if limits.max_storage_textures_per_shader_stage < 2 || limits.max_storage_buffers_per_shader_stage < 7 {
            return Err("DDGI: limites de storage insuficientes no dispositivo".to_owned());
        }
        let _ = (DDGI_BACKFACE_THRESHOLD, DDGI_RELOCATE_MAX_FRAC);
        let (irrad_dims, depth_dims) = atlas_dimensions();
        let total_probes = DDGI_ATLAS_COLS * DDGI_ATLAS_ROWS;

        let make_atlas = |label: &str, dims: [u32; 2]| -> AtlasTex {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: dims[0],
                    height: dims[1],
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: DDGI_ATLAS_FORMAT,
                usage: wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::STORAGE_BINDING
                    | wgpu::TextureUsages::COPY_SRC
                    | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
            AtlasTex { texture, view }
        };
        let irradiance = [
            make_atlas("hestia.ddgi.irradiance.0", irrad_dims),
            make_atlas("hestia.ddgi.irradiance.1", irrad_dims),
        ];
        let depth = [make_atlas("hestia.ddgi.depth.0", depth_dims), make_atlas("hestia.ddgi.depth.1", depth_dims)];
        let irradiance_exibida = make_atlas("hestia.ddgi.irradiance.exibida", irrad_dims);
        let depth_exibida = make_atlas("hestia.ddgi.depth.exibida", depth_dims);
        let texture_bytes =
            3 * texture_bytes_for(DDGI_ATLAS_FORMAT, irrad_dims[0], irrad_dims[1]) + 3 * texture_bytes_for(DDGI_ATLAS_FORMAT, depth_dims[0], depth_dims[1]);

        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ddgi.uniform"),
            size: std::mem::size_of::<DdgiUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let offsets_bytes = u64::from(total_probes) * 16;
        let probe_offsets = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ddgi.probe_offsets"),
            size: offsets_bytes,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let offsets_exibidos = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ddgi.probe_offsets.exibidos"),
            size: offsets_bytes,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let ray_hits_bytes = u64::from(DDGI_PROBES_CAPTURE * DDGI_RAYS_CAPTURE) * 32;
        let ray_hits = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ddgi.ray_hits"),
            size: ray_hits_bytes,
            usage: wgpu::BufferUsages::STORAGE,
            mapped_at_creation: false,
        });
        let buffer_bytes = std::mem::size_of::<DdgiUniform>() as u64 + 2 * offsets_bytes + ray_hits_bytes;

        let light_buffer = |label, size, usage: wgpu::BufferUsages| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage: usage | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let light_count = light_buffer("hestia.ddgi.lights.count", 16, wgpu::BufferUsages::UNIFORM);
        let area_count = light_buffer("hestia.ddgi.area.count", 16, wgpu::BufferUsages::UNIFORM);
        let light_bytes = u64::from(DDGI_MAX_POINT_LIGHTS) * std::mem::size_of::<GpuLight>() as u64;
        let area_bytes = u64::from(DDGI_MAX_AREA_LIGHTS) * std::mem::size_of::<GpuAreaLight>() as u64;
        let light_storage = light_buffer("hestia.ddgi.lights", light_bytes, wgpu::BufferUsages::STORAGE);
        let area_storage = light_buffer("hestia.ddgi.area", area_bytes, wgpu::BufferUsages::STORAGE);
        let buffer_bytes = buffer_bytes + 32 + light_bytes + area_bytes;

        let zeros = vec![0_u8; offsets_bytes as usize];
        queue.write_buffer(&probe_offsets, 0, &zeros);

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.ddgi.sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });

        let trace_bvh_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ddgi.trace.bvh"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE, std::mem::size_of::<DdgiUniform>() as u64),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, true),
                storage_entry(2, wgpu::ShaderStages::COMPUTE, true),
                storage_entry(3, wgpu::ShaderStages::COMPUTE, true),
                storage_entry(4, wgpu::ShaderStages::COMPUTE, true),
                storage_entry(5, wgpu::ShaderStages::COMPUTE, false),
            ],
        });
        let trace_lights_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ddgi.trace.lights"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE, 16),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, true),
                uniform_entry(2, wgpu::ShaderStages::COMPUTE, 16),
                storage_entry(3, wgpu::ShaderStages::COMPUTE, true),
            ],
        });
        let trace_atlas_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ddgi.trace.atlas"),
            entries: &[
                tex_entry(0, wgpu::ShaderStages::COMPUTE, wgpu::TextureSampleType::Float { filterable: true }),
                tex_entry(1, wgpu::ShaderStages::COMPUTE, wgpu::TextureSampleType::Float { filterable: true }),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let trace_atlas_binds = [0, 1].map(|idx| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.ddgi.trace.atlas"),
                layout: &trace_atlas_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&irradiance[idx].view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&depth[idx].view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                ],
            })
        });

        let update_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ddgi.update"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE, std::mem::size_of::<DdgiUniform>() as u64),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, true),
                storage_entry(2, wgpu::ShaderStages::COMPUTE, false),
                storage_tex_entry(3, DDGI_ATLAS_FORMAT),
                tex_entry(4, wgpu::ShaderStages::COMPUTE, wgpu::TextureSampleType::Float { filterable: false }),
                storage_tex_entry(5, DDGI_ATLAS_FORMAT),
                tex_entry(6, wgpu::ShaderStages::COMPUTE, wgpu::TextureSampleType::Float { filterable: false }),
            ],
        });
        let update_binds = [0, 1].map(|prev_idx| {
            let next_idx = 1 - prev_idx;
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.ddgi.update"),
                layout: &update_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: uniform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: ray_hits.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: probe_offsets.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&irradiance[next_idx].view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&irradiance[prev_idx].view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(&depth[next_idx].view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 6,
                        resource: wgpu::BindingResource::TextureView(&depth[prev_idx].view),
                    },
                ],
            })
        });

        let idle_none = device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("hestia.ddgi.idle_none"),
                size: wgpu::Extent3d {
                    width: 1,
                    height: 1,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: crate::gbuffer::HDR_FORMAT,
                usage: wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
            .create_view(&wgpu::TextureViewDescriptor::default());
        let composite_gbuf_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ddgi.composite.gbuf"),
            entries: &[
                tex_entry(0, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: false }),
                tex_entry(1, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: false }),
                tex_entry(2, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Depth),
                tex_entry(3, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: false }),
                tex_entry(4, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: false }),
                tex_entry(5, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: false }),
                uniform_entry(6, wgpu::ShaderStages::FRAGMENT, 144),
                tex_entry(7, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: false }),
                uniform_entry(8, wgpu::ShaderStages::FRAGMENT, std::mem::size_of::<Defasado>() as u64),
            ],
        });
        let defasado = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ddgi.composite.defasado"),
            size: std::mem::size_of::<Defasado>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let composite_atlas_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ddgi.composite.atlas"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::FRAGMENT, std::mem::size_of::<DdgiUniform>() as u64),
                tex_entry(1, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: true }),
                tex_entry(2, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: true }),
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                storage_entry(4, wgpu::ShaderStages::FRAGMENT, true),
            ],
        });
        // Os dois primeiros leem o volume vivo (ping-pong); o terceiro, a cópia mostrada durante um recomeço.
        let composite_atlas_binds = [
            (&irradiance[0], &depth[0], &probe_offsets),
            (&irradiance[1], &depth[1], &probe_offsets),
            (&irradiance_exibida, &depth_exibida, &offsets_exibidos),
        ]
        .map(|(irradiancia, profundidade, offsets)| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.ddgi.composite.atlas"),
                layout: &composite_atlas_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: uniform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&irradiancia.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&profundidade.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: offsets.as_entire_binding(),
                    },
                ],
            })
        });

        let trace_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.ddgi.trace"),
            source: wgpu::ShaderSource::Wgsl(DDGI_TRACE_WGSL.into()),
        });
        let trace_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.ddgi.trace"),
            bind_group_layouts: &[Some(&trace_bvh_layout), Some(&trace_lights_layout), Some(&trace_atlas_layout)],
            immediate_size: 0,
        });
        let trace_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.ddgi.trace"),
            layout: Some(&trace_layout),
            module: &trace_module,
            entry_point: Some("cs_ddgi_trace"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });

        let update_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.ddgi.update"),
            source: wgpu::ShaderSource::Wgsl(DDGI_UPDATE_WGSL.into()),
        });
        let update_pipe_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.ddgi.update"),
            bind_group_layouts: &[Some(&update_layout)],
            immediate_size: 0,
        });
        let irrad_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.ddgi.irradiance"),
            layout: Some(&update_pipe_layout),
            module: &update_module,
            entry_point: Some("cs_ddgi_irradiance"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let depth_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.ddgi.depth"),
            layout: Some(&update_pipe_layout),
            module: &update_module,
            entry_point: Some("cs_ddgi_depth"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });

        let composite_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.ddgi.composite"),
            source: wgpu::ShaderSource::Wgsl(DDGI_COMPOSITE_WGSL.into()),
        });
        let composite_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.ddgi.composite"),
            bind_group_layouts: &[Some(frame_layout), Some(&composite_gbuf_layout), Some(&composite_atlas_layout)],
            immediate_size: 0,
        });
        let composite_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.ddgi.composite"),
            layout: Some(&composite_layout),
            vertex: wgpu::VertexState {
                module: &composite_module,
                entry_point: Some("vs_ddgi_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &composite_module,
                entry_point: Some("fs_ddgi_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR_FORMAT,
                    blend: Some(wgpu::BlendState {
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
                    }),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        Ok(Self {
            irradiance,
            depth,
            current: 0,
            irrad_dims,
            depth_dims,
            uniform,
            probe_offsets,
            irradiance_exibida,
            depth_exibida,
            offsets_exibidos,
            recomeco_pendente: false,
            exibindo_copia: false,
            defasado,
            ray_hits,
            light_count,
            light_storage,
            area_count,
            area_storage,
            total_probes,
            texture_bytes,
            buffer_bytes,
            _sampler: sampler,
            trace_pipeline,
            trace_bvh_layout,
            trace_lights_layout,
            trace_atlas_binds,
            irrad_pipeline,
            depth_pipeline,
            update_binds,
            composite_pipeline,
            composite_gbuf_layout,
            composite_atlas_binds,
            pre_exp_scale: 1.0,
            max_radiance_override: None,
            idle_diffuse: None,
            idle_none,
        })
    }

    /// Ajusta a escala de pré-exposição do quadro para o teto de radiância nas sondas DDGI.
    pub fn set_pre_exp_scale(&mut self, scale: f32) {
        self.pre_exp_scale = if scale.is_finite() && scale > 1.0 { scale } else { 1.0 };
    }

    /// Sobrescreve o teto de radiância por sonda para alinhar o indireto noturno com o path tracer.
    pub fn set_max_radiance_override(&mut self, max_rad: Option<f32>) {
        self.max_radiance_override = max_rad.filter(|v| v.is_finite() && *v > 0.0);
    }

    /// Memória de texturas (atlas duplos de irradiância + profundidade).
    #[must_use]
    pub const fn texture_bytes(&self) -> u64 {
        self.texture_bytes
    }

    /// Memória de buffers (uniforme, offsets de sondas e hits por despacho).
    #[must_use]
    pub const fn buffer_bytes(&self) -> u64 {
        self.buffer_bytes
    }

    /// Buffer uniforme do volume DDGI (208 B) para reuso em leitura no path tracer.
    #[must_use]
    pub const fn uniform_buffer(&self) -> &wgpu::Buffer {
        &self.uniform
    }

    /// Storage de deslocamento/ativação das sondas (`vec4<f32>` com `.w > 0.5` ativo).
    #[must_use]
    pub const fn probe_offsets_buffer(&self) -> &wgpu::Buffer {
        &self.probe_offsets
    }

    /// Atlas de irradiância octaédrica mais recente.
    #[must_use]
    pub fn irradiance_view(&self) -> &wgpu::TextureView {
        &self.irradiance[self.current].view
    }

    /// Atlas de visibilidade radial / momentos de distância mais recente.
    #[must_use]
    pub fn depth_view(&self) -> &wgpu::TextureView {
        &self.depth[self.current].view
    }

    /// Textura do atlas de irradiância vivo mais recente (leitura em teste).
    #[must_use]
    pub fn irradiance_texture(&self) -> &wgpu::Texture {
        &self.irradiance[self.current].texture
    }

    /// Zera os offsets/flags das sondas (troca de cena ou reposicionamento de grade).
    pub fn reset_probes(&mut self, queue: &wgpu::Queue) {
        let zeros = vec![0_u8; self.total_probes as usize * 16];
        queue.write_buffer(&self.probe_offsets, 0, &zeros);
    }

    /// Caixas do que mudou na geometria enquanto a composição ainda usa a luz anterior; lista vazia = em dia.
    pub fn definir_defasagem(&self, queue: &wgpu::Queue, caixas: &[([f32; 3], [f32; 3])]) {
        let mut dados = Defasado::default();
        for (i, (lo, hi)) in caixas.iter().take(2).enumerate() {
            dados.limites[2 * i] = [lo[0], lo[1], lo[2], 0.0];
            dados.limites[2 * i + 1] = [hi[0], hi[1], hi[2], 0.0];
            dados.caixas[0] += 1;
        }
        queue.write_buffer(&self.defasado, 0, bytemuck::bytes_of(&dados));
    }

    /// Recomeça o volume do zero, como numa abertura: no próximo traço as sondas voltam ao lugar de origem e deixam de
    /// valer, sem nada da luz anterior na conta. Até [`Self::terminar_exibicao`] a imagem usa uma cópia do volume antigo.
    pub fn recomecar(&mut self) {
        self.recomeco_pendente = true;
    }

    /// Volta a mostrar o volume vivo (ele terminou de ser refeito, ou a grade mudou).
    pub fn terminar_exibicao(&mut self) {
        self.recomeco_pendente = false;
        self.exibindo_copia = false;
    }

    /// `true` enquanto a imagem usa a cópia do volume anterior.
    #[must_use]
    pub const fn exibindo_copia(&self) -> bool {
        self.exibindo_copia
    }

    fn encode_recomeco(&mut self, encoder: &mut wgpu::CommandEncoder) {
        if !std::mem::take(&mut self.recomeco_pendente) {
            return;
        }
        if !self.exibindo_copia {
            let atual = self.current;
            for (origem, destino, dims) in [
                (&self.irradiance[atual], &self.irradiance_exibida, self.irrad_dims),
                (&self.depth[atual], &self.depth_exibida, self.depth_dims),
            ] {
                encoder.copy_texture_to_texture(
                    origem.texture.as_image_copy(),
                    destino.texture.as_image_copy(),
                    wgpu::Extent3d {
                        width: dims[0],
                        height: dims[1],
                        depth_or_array_layers: 1,
                    },
                );
            }
            encoder.copy_buffer_to_buffer(&self.probe_offsets, 0, &self.offsets_exibidos, 0, u64::from(self.total_probes) * 16);
            self.exibindo_copia = true;
        }
        encoder.clear_buffer(&self.probe_offsets, 0, None);
    }

    /// Envia às sondas todas as luzes do projeto (a lista não depende de para onde a câmera olha).
    pub fn upload_probe_lights(&self, queue: &wgpu::Queue, lights: &[SceneLight]) {
        let point = resolve_lights(lights, DDGI_MAX_POINT_LIGHTS);
        if !point.lights.is_empty() {
            queue.write_buffer(&self.light_storage, 0, bytemuck::cast_slice(&point.lights));
        }
        queue.write_buffer(&self.light_count, 0, bytemuck::bytes_of(&point.counts()));
        let area = resolve_area_lights(lights, DDGI_MAX_AREA_LIGHTS);
        if !area.lights.is_empty() {
            queue.write_buffer(&self.area_storage, 0, bytemuck::cast_slice(&area.lights));
        }
        queue.write_buffer(&self.area_count, 0, bytemuck::bytes_of(&area.counts()));
    }

    /// Grava o traço das sondas atualizadas neste despacho (`gi-trace`).
    pub fn encode_trace(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        desc: &DdgiFrameDesc,
        inputs: &DdgiTraceInputs,
    ) {
        let mut uniform = DdgiUniform::from_desc_with_pre_exp_scale(desc, self.pre_exp_scale);
        if let Some(cap) = self.max_radiance_override {
            uniform.params[2] = cap.clamp(1.0, HDR_F16_MAX * 0.5);
        }
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        self.encode_recomeco(encoder);

        let bvh_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ddgi.trace.bvh"),
            layout: &self.trace_bvh_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: inputs.bvh.nodes.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: inputs.bvh.tris.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: inputs.tri_surfaces.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: self.probe_offsets.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: self.ray_hits.as_entire_binding(),
                },
            ],
        });
        let lights_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ddgi.trace.lights"),
            layout: &self.trace_lights_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.light_count.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.light_storage.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.area_count.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: self.area_storage.as_entire_binding(),
                },
            ],
        });
        let total_rays = uniform.dispatch[1] * uniform.dispatch[2];
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("ddgi-trace"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.trace_pipeline);
        pass.set_bind_group(0, &bvh_bind, &[]);
        pass.set_bind_group(1, &lights_bind, &[]);
        pass.set_bind_group(2, &self.trace_atlas_binds[self.current], &[]);
        pass.dispatch_workgroups(total_rays.div_ceil(DDGI_LOCAL_SIZE).max(1), 1, 1);
    }

    /// Copia o atlas anterior e integra as sondas atualizadas em irradiância + profundidade (`gi-denoise`).
    pub fn encode_integrate(&mut self, encoder: &mut wgpu::CommandEncoder, probe_count: u32) {
        let prev = self.current;
        let next = 1 - prev;
        let copy_atlas = |src: &wgpu::Texture, dst: &wgpu::Texture, dims: [u32; 2], encoder: &mut wgpu::CommandEncoder| {
            encoder.copy_texture_to_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: src,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                wgpu::TexelCopyTextureInfo {
                    texture: dst,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                wgpu::Extent3d {
                    width: dims[0],
                    height: dims[1],
                    depth_or_array_layers: 1,
                },
            );
        };
        copy_atlas(&self.irradiance[prev].texture, &self.irradiance[next].texture, self.irrad_dims, encoder);
        copy_atlas(&self.depth[prev].texture, &self.depth[next].texture, self.depth_dims, encoder);

        let count = probe_count.clamp(1, DDGI_PROBES_CAPTURE.min(self.total_probes).max(1));
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("ddgi-irradiance"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.irrad_pipeline);
            pass.set_bind_group(0, &self.update_binds[prev], &[]);
            pass.dispatch_workgroups(count, 1, 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("ddgi-depth"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.depth_pipeline);
            pass.set_bind_group(0, &self.update_binds[prev], &[]);
            pass.dispatch_workgroups(count, 1, 1);
        }
        self.current = next;
    }

    /// Liga (ou desliga, com `None`) a coleta difusa por raio da prévia parada.
    pub fn set_idle_diffuse_view(&mut self, view: Option<wgpu::TextureView>) {
        self.idle_diffuse = view;
    }

    /// Compõe a irradiância DDGI difusa sobre `targets.hdr` em resolução cheia (`ambient-ibl-ssao`).
    pub fn encode_composite(&self, device: &wgpu::Device, encoder: &mut wgpu::CommandEncoder, inputs: &DdgiCompositeInputs) {
        let gbuf_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ddgi.composite.gbuf"),
            layout: &self.composite_gbuf_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_albedo.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_material.view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_normal_rough.view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_geom_normal.view),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(inputs.ao_view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: inputs.sky_sh.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(self.idle_diffuse.as_ref().unwrap_or(&self.idle_none)),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: self.defasado.as_entire_binding(),
                },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("ddgi-composite"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &inputs.targets.hdr.view,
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
        pass.set_pipeline(&self.composite_pipeline);
        pass.set_bind_group(0, inputs.frame_bind, &[]);
        pass.set_bind_group(1, &gbuf_bind, &[]);
        pass.set_bind_group(2, &self.composite_atlas_binds[if self.exibindo_copia { 2 } else { self.current }], &[]);
        pass.draw(0..3, 0..1);
    }
}

fn uniform_entry(binding: u32, visibility: wgpu::ShaderStages, min_bytes: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(min_bytes),
        },
        count: None,
    }
}

fn storage_entry(binding: u32, visibility: wgpu::ShaderStages, read_only: bool) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn tex_entry(binding: u32, visibility: wgpu::ShaderStages, sample_type: wgpu::TextureSampleType) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Texture {
            sample_type,
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn storage_tex_entry(binding: u32, format: wgpu::TextureFormat) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::StorageTexture {
            access: wgpu::StorageTextureAccess::WriteOnly,
            format,
            view_dimension: wgpu::TextureViewDimension::D2,
        },
        count: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn desc(gi_scale: f32) -> DdgiFrameDesc {
        DdgiFrameDesc {
            grid: DdgiGrid::from_scene(([-1.0, -1.0, 0.0], [1.0, 1.0, 2.0]), [0.0, 0.0, 1.0]),
            start_probe: 0,
            probe_count: 1,
            rays_per_probe: 1,
            seed: 0,
            hysteresis: 0.9,
            ambient_strength: 0.35,
            sun_dir: [0.0, 0.0, 1.0],
            sun_color: [2.0, 2.4, 2.2],
            sky_zenith: [0.2, 0.4, 0.8],
            sky_horizon: [0.6, 0.7, 0.9],
            night: 0.0,
            ground_enabled: false,
            ground_color: [0.5, 0.5, 0.5],
            night_boost: 0.0,
            gi_scale,
            interior: false,
        }
    }

    #[test]
    fn multiplicador_do_gi_chega_ao_uniforme_com_literais() {
        let identidade = DdgiUniform::from_desc(&desc(1.0));
        assert_eq!(identidade.sky_horizon, [0.6, 0.7, 0.9, 1.0], "1 = comportamento anterior");

        let apagado = DdgiUniform::from_desc(&desc(0.0));
        assert_eq!(apagado.sky_horizon[3], 0.0, "0 apaga a luz rebatida");

        let dobro = DdgiUniform::from_desc(&desc(2.0));
        assert_eq!(dobro.sky_horizon[3], 2.0, "2 dobra a luz rebatida");
    }

    #[test]
    fn shader_de_composicao_do_gi_valida_no_naga() {
        let module = wgpu::naga::front::wgsl::parse_str(DDGI_COMPOSITE_WGSL)
            .unwrap_or_else(|error| panic!("ddgi_composite.wgsl: {}", error.emit_to_string(DDGI_COMPOSITE_WGSL)));
        wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::empty())
            .validate(&module)
            .expect("validação naga do ddgi_composite.wgsl");
    }
}
