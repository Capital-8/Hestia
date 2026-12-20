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
//!   `4` `sky.irradiance`, `5` `gbuffer.material` (`r` metalness, `g`/`b` emissivo; W20d), `6`
//!   `gbuffer.geomNormal` (bias das sombras, F2.4) e `7` `gbuffer.ext` (clearcoat/subsurface, W24);
//! - grupo 2 (só `fs_direct`, F2.4): `0` `ShadowData` (uniform), `1` `shadow.csm` (array de profundidade),
//!   `4` `shadow.rt` (F4.3: visibilidade por raio; branca quando o RT está desligado, o `min` não muda nada).
//!   O passe de sombra usa o grupo 0 com a view-projection de uma cascata;
//! - grupo 2 (só `fs_ambient`, F2.5): `2` luz hemisférica SH9 (uniform, 9 × vec4), `3` AO com bent normal
//!   (`Rgba16Float` em resolução cheia). Os bindings 2 e 3 do grupo 2 não se misturam com os de cima: cada
//!   pipeline tem o seu layout do grupo 2, e o WGSL só declara o que o entry point usa;
//! - grupo 1 do **GBuffer** (F2.2, `material.rs`): `0` storage com a tabela `MaterialGpu`, `1` sampler
//!   linear com repetição, `2` cor sRGB, `3` normal, `4` roughness e, na W20d, `5` metalness (canal B),
//!   `6` AO (canal R) e `7` emissivo (RGB sRGB). Um bind group por material ([`MaterialSet`]); o draw
//!   escolhe o seu pelo `first_instance` (índice do material).
//!
//! `FrameUniforms` (336 B = 21 × 16): duas mat4 (`view_proj`, `inv_view_proj`), oito vec4, a mat4
//! `prev_view_proj` (frame anterior; igual à atual no primeiro frame ⇒ velocidade zero) e o vec4
//! `jitter` (`xy` atual, `zw` anterior, em NDC; zero até o TAA).

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::gbuffer::{FrameTargets, GBUFFER_COLOR_FORMATS, GBUFFER_DEPTH_FORMAT, HDR_FORMAT};
use crate::gpu::GpuContext;
use crate::material::{create_gpu_texture, MaterialEntry, MaterialGpu};
use crate::params::{FLAT_NORMAL_TEXEL, FULLSCREEN_TRIANGLE_VERTICES};
use crate::shadow::{ShadowPassUniform, ShadowUniform, SHADOW_DEPTH_FORMAT};
use crate::texture_cpu::CpuImage;
use crate::upload::{UploadedEntity, Vertex};

/// Bind groups de materiais de uma cena: o storage com a tabela e um grupo por material.
pub struct MaterialSet {
    /// Tabela `MaterialGpu` (storage buffer, leitura no fragmento). Viva enquanto os grupos existirem.
    pub buffer: wgpu::Buffer,
    /// Um grupo 1 por índice de material.
    pub binds: Vec<wgpu::BindGroup>,
    /// `doubleSided` por índice (escolhe o pipeline sem corte de faces).
    pub double_sided: Vec<bool>,
    /// Materiais transparentes (`alpha-pass`), pulados no GBuffer e nas sombras opacas.
    pub transparent: Vec<bool>,
    /// Materiais com recorte alpha (`alphaMode = mask`), usam `shadow_masked` no CSM.
    pub alpha_mask: Vec<bool>,
}

pub const GBUFFER_SHADER: &str = include_str!("shaders/gbuffer.wgsl");
pub const SCREEN_SHADER: &str = include_str!("shaders/screen.wgsl");
pub const SHADOW_SHADER: &str = include_str!("shaders/shadow.wgsl");
/// `screen.wgsl` com os módulos de luz (W16a): `lights.wgsl` (pontual/spot) e
/// `area_lights.wgsl` (área) concatenados **antes** do passeio de tela, porque o `fs_direct`
/// chama `light_incident`/`area_light_sample` no grupo 3. Os dois módulos não declaram bindings.
pub const SCREEN_LIGHTS_SHADER: &str = concat!(
    include_str!("shaders/ies.wgsl"),
    "\n",
    include_str!("shaders/lights.wgsl"),
    "\n",
    include_str!("shaders/area_lights.wgsl"),
    "\n",
    include_str!("shaders/screen.wgsl")
);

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
    /// `(a, b)` de `z_view = a/(d−b)`, tolerância base da máscara do chão (m) e passos de profundidade (F2.8).
    pub depth_ab: [f32; 4],
    /// `(ambiente, visibilidade do céu, IBL, noite)`.
    /// `y` (ficha W66): 1 no exterior; `INTERIOR_SKY_VISIBILITY` num interior fechado, onde pondera
    /// IBL especular, preenchimento SH, névoa de distância e o fallback do DDGI.
    pub lighting: [f32; 4],
    /// `(largura, altura, 1/largura, 1/altura)`.
    pub screen: [f32; 4],
    /// `view_proj` do frame anterior (velocidade do GBuffer v2).
    pub prev_view_proj: [[f32; 4]; 4],
    /// `(jitter atual xy, jitter anterior zw)` em NDC; zero até o TAA (F4).
    pub jitter: [f32; 4],
}

/// Entrada de textura filtrável (2D, float) do grupo de material.
fn material_texture_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

/// Layout e pipelines do raster.
pub struct RasterPipelines {
    /// GBuffer com corte de faces traseiras (`doubleSided = false`).
    pub gbuffer: wgpu::RenderPipeline,
    /// GBuffer sem corte de faces (`doubleSided = true`); mesmo layout e módulo.
    pub gbuffer_double_sided: wgpu::RenderPipeline,
    /// Chão do mundo (`fs_ground`, F2.8): GBuffer com máscara por profundidade, corte de faces traseiras.
    pub gbuffer_ground: wgpu::RenderPipeline,
    /// Chão do mundo sem corte de faces (`doubleSided = true`).
    pub gbuffer_ground_double_sided: wgpu::RenderPipeline,
    /// Passe de profundidade do CSM (depth-only, uma cascata por vez).
    pub shadow: wgpu::RenderPipeline,
    /// Passe de profundidade do CSM com recorte alpha (`alphaMode = mask`).
    pub shadow_masked: wgpu::RenderPipeline,
    pub sky: wgpu::RenderPipeline,
    pub direct: wgpu::RenderPipeline,
    pub ambient: wgpu::RenderPipeline,
    pub frame_layout: wgpu::BindGroupLayout,
    pub textures_layout: wgpu::BindGroupLayout,
    /// Grupo 1 do GBuffer: tabela de materiais, sampler e as seis texturas de slot (W20d).
    pub material_layout: wgpu::BindGroupLayout,
    /// Grupo 2 do `fs_ground`: cópia da profundidade do projeto (sem o chão), só leitura por `textureLoad`.
    pub ground_depth_layout: wgpu::BindGroupLayout,
    /// Sampler linear com mips e repetição (grampo por material é feito no shader).
    pub material_sampler: wgpu::Sampler,
    /// W21: sampler do IBL do céu (linear, grampo nas bordas do octaedro).
    pub ibl_sampler: wgpu::Sampler,
    /// Grupo 0 do passe de sombra: a view-projection da cascata.
    pub shadow_pass_layout: wgpu::BindGroupLayout,
    /// Grupo 2 do `fs_direct`: `ShadowData` e o array de profundidade `shadow.csm`.
    pub shadow_sample_layout: wgpu::BindGroupLayout,
    /// Grupo 2 do `fs_ambient` (F2.5): SH9 do céu (binding 2), o AO (binding 3) e o IBL do céu
    /// (bindings 6-8, W21).
    pub ambient_sample_layout: wgpu::BindGroupLayout,
    /// Grupo 3 do `fs_direct` (W16a/W19a): contagem + storage das luzes pontual/spot e de área,
    /// mais a máscara de sombra das luzes (`R32Float` em array).
    pub frame_lights_layout: wgpu::BindGroupLayout,
    /// Texturas 1×1 padrão reutilizadas entre chamadas de [`Self::material_set`] (evita 6 uploads por quadro).
    default_material_textures: std::sync::OnceLock<[crate::material::GpuTexture; 6]>,
}

impl RasterPipelines {
    #[must_use]
    pub fn new(device: &wgpu::Device) -> Self {
        Self::new_with_cache(device, None)
    }

    /// Como [`Self::new`], alimentando os pipelines que aceitam o cache do dispositivo.
    #[must_use]
    pub fn new_with_cache(device: &wgpu::Device, cache: Option<&wgpu::PipelineCache>) -> Self {
        let cache = cache;
        let gbuffer_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.gbuffer"),
            source: wgpu::ShaderSource::Wgsl(GBUFFER_SHADER.into()),
        });
        let screen_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.screen"),
            source: wgpu::ShaderSource::Wgsl(SCREEN_LIGHTS_SHADER.into()),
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
                // W24: `gbuffer.ext` (clearcoat, √coatRoughness, subsurface) no fim da ordem dos alvos.
                texture_entry(7),
                // W69: normal de sombreamento curvada do chanfro (Rgba16Float; `w` = confiança).
                // O `fs_direct`/`fs_ambient` só a usam quando `w > 0` (desligado = normal do GBuffer).
                texture_entry(8),
            ],
        });
        let material_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.material"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                material_texture_entry(2),
                material_texture_entry(3),
                material_texture_entry(4),
                // W20d: metalness (B), AO (R) e emissivo (RGB sRGB). Continuam no grupo 1; o limite de
                // 4 grupos de bind não muda e não é preciso empacotar ORM (cada slot lê o seu canal).
                material_texture_entry(5),
                material_texture_entry(6),
                material_texture_entry(7),
            ],
        });
        let material_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.material.sampler"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            anisotropy_clamp: crate::params::MATERIAL_SAMPLER_ANISOTROPY,
            ..Default::default()
        });
        // W21: IBL do céu. Grampo nas bordas (o octaedro não repete) e mip linear (o
        // `mip = round(√r·5)` também interpola entre dois níveis).
        let ibl_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.ibl.sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        let shadow_pass_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow.pass"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                // W63: matriz + bias do caster no mesmo uniform; o `fs_shadow` também o lê.
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<ShadowPassUniform>() as u64),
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
                // W20a: sombra de nuvem 1×1 (Rgba32Float); multiplica só o termo solar direto.
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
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
                // W21: IBL do céu no `fs_ambient` — mapa pré-filtrado (7 mips), LUT de BRDF e o
                // amostrador filtrável. Bindings 6-8 do grupo 2 (o `fs_direct` não os usa).
                wgpu::BindGroupLayoutEntry {
                    binding: 6,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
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
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let gbuffer_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.gbuffer.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&material_layout)],
            immediate_size: 0,
        });
        // O `fs_direct` também lê o `shadow.csm` (grupo 2) e as luzes artificiais (grupo 3).
        let frame_lights_layout = crate::frame_lights::FrameLights::create_bind_group_layout(device, crate::frame_lights::FRAME_LIGHTS_CAPACITY);
        let direct_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.direct.layout"),
            bind_group_layouts: &[
                Some(&frame_layout),
                Some(&textures_layout),
                Some(&shadow_sample_layout),
                Some(&frame_lights_layout),
            ],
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
        let shadow_masked_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.shadow.masked.layout"),
            bind_group_layouts: &[Some(&shadow_pass_layout), Some(&material_layout)],
            immediate_size: 0,
        });
        // O céu escreve `sky.color`: não pode ter a mesma textura no bind group do passe.
        let sky_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.sky.layout"),
            bind_group_layouts: &[Some(&frame_layout)],
            immediate_size: 0,
        });

        // F2.8: o chão lê a profundidade do projeto (grupo 2) e se descarta onde ela é coplanar.
        let ground_depth_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ground.depth"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Depth,
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            }],
        });
        let ground_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.gbuffer.ground.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&material_layout), Some(&ground_depth_layout)],
            immediate_size: 0,
        });

        let gbuffer_pipeline = |label: &'static str, cull_mode: Option<wgpu::Face>, layout: &wgpu::PipelineLayout, fragment: &'static str| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(layout),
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
                    module: &gbuffer_module,
                    entry_point: Some(fragment),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &GBUFFER_COLOR_FORMATS.map(|format| Some(wgpu::ColorTargetState::from(format))),
                }),
                multiview_mask: None,
                cache,
            })
        };
        let gbuffer = gbuffer_pipeline("hestia.gbuffer.pipeline", Some(wgpu::Face::Back), &gbuffer_layout, "fs_gbuffer");
        let gbuffer_double_sided = gbuffer_pipeline("hestia.gbuffer.double_sided.pipeline", None, &gbuffer_layout, "fs_gbuffer");
        let gbuffer_ground = gbuffer_pipeline("hestia.gbuffer.ground.pipeline", Some(wgpu::Face::Back), &ground_layout, "fs_ground");
        let gbuffer_ground_double_sided = gbuffer_pipeline("hestia.gbuffer.ground.double_sided.pipeline", None, &ground_layout, "fs_ground");

        // Sombra (F2.4): depth-only, sem corte de faces (paredes finas projetam dos dois lados),
        // reverse-Z igual ao GBuffer. W63: o `fs_shadow` grava o bias do caster
        // (`const·texel + slopeScale·|dFdx,dFdy|`) em `frag_depth`; o bias do receptor fica no
        // `screen.wgsl`.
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
            fragment: Some(wgpu::FragmentState {
                module: &shadow_module,
                entry_point: Some("fs_shadow"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[],
            }),
            multiview_mask: None,
            cache,
        });

        let shadow_masked = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.shadow.masked.pipeline"),
            layout: Some(&shadow_masked_layout),
            vertex: wgpu::VertexState {
                module: &shadow_module,
                entry_point: Some("vs_shadow_masked"),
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
            fragment: Some(wgpu::FragmentState {
                module: &shadow_module,
                entry_point: Some("fs_shadow_masked"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[],
            }),
            multiview_mask: None,
            cache,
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
                cache,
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
            gbuffer_double_sided,
            gbuffer_ground,
            gbuffer_ground_double_sided,
            shadow,
            shadow_masked,
            sky: screen_pipeline("hestia.sky.pipeline", "fs_sky", None, &sky_layout),
            direct: screen_pipeline("hestia.direct.pipeline", "fs_direct", Some(additive), &direct_layout),
            ambient: screen_pipeline("hestia.ambient.pipeline", "fs_ambient", Some(additive), &ambient_layout),
            frame_layout,
            textures_layout,
            material_layout,
            ground_depth_layout,
            material_sampler,
            ibl_sampler,
            shadow_pass_layout,
            shadow_sample_layout,
            ambient_sample_layout,
            frame_lights_layout,
            default_material_textures: std::sync::OnceLock::new(),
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

    /// Bind group das texturas de um frame. `bent_normal` é a normal curvada do chanfro de arestas
    /// (W69, grupo 1 binding 8); sem o efeito o `EdgesPass` ainda a mantém igual à do GBuffer.
    #[must_use]
    pub fn texture_bind_group(&self, device: &wgpu::Device, targets: &FrameTargets, bent_normal: &wgpu::TextureView) -> wgpu::BindGroup {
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
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_ext.view),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(bent_normal),
                },
            ],
        })
    }
}

/// Uniform da luz hemisférica SH9 (F2.5): 9 vetores de cor, `rgb` = `A_l · c_k`, `w` = 0.
pub type SkyShUniform = [[f32; 4]; 9];

impl RasterPipelines {
    /// Monta a tabela de materiais na GPU: storage com `MaterialGpu` e um bind group por material.
    /// Slot sem textura usa 1×1 padrão (branco para cor e roughness, normal plana); o `flags` do
    /// material diz ao shader quando normal e roughness devem ser aplicados.
    #[must_use]
    pub fn material_set(&self, gpu: &GpuContext, entries: &[MaterialEntry]) -> MaterialSet {
        let defaults = self.default_material_textures.get_or_init(|| {
            let white = CpuImage {
                width: 1,
                height: 1,
                rgba: vec![255; 4],
            };
            let flat = CpuImage {
                width: 1,
                height: 1,
                rgba: FLAT_NORMAL_TEXEL.to_vec(),
            };
            let black = CpuImage {
                width: 1,
                height: 1,
                rgba: vec![0, 0, 0, 255],
            };
            [
                create_gpu_texture(gpu, "hestia.material.default.color", std::slice::from_ref(&white), true),
                create_gpu_texture(gpu, "hestia.material.default.normal", std::slice::from_ref(&flat), false),
                create_gpu_texture(gpu, "hestia.material.default.rough", std::slice::from_ref(&white), false),
                // Padrões neutros dos slots avançados (o `flags` desliga a amostragem quando não há textura).
                create_gpu_texture(gpu, "hestia.material.default.metal", std::slice::from_ref(&white), false),
                create_gpu_texture(gpu, "hestia.material.default.ao", std::slice::from_ref(&white), false),
                create_gpu_texture(gpu, "hestia.material.default.emissive", std::slice::from_ref(&black), true),
            ]
        });
        let [default_color, default_normal, default_rough, default_metal, default_ao, default_emissive] = defaults;

        let mut gpus: Vec<MaterialGpu> = entries.iter().map(|entry| entry.gpu).collect();
        if gpus.is_empty() {
            gpus.push(MaterialGpu::neutral());
        }
        let buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.materials"),
            contents: bytemuck::cast_slice(&gpus),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let binds = entries
            .iter()
            .map(|entry| {
                let color = entry.color.as_ref().map_or(&default_color.view, |texture| &texture.view);
                let normal = entry.normal.as_ref().map_or(&default_normal.view, |texture| &texture.view);
                let rough = entry.rough.as_ref().map_or(&default_rough.view, |texture| &texture.view);
                let metal = entry.metal.as_ref().map_or(&default_metal.view, |texture| &texture.view);
                let ao = entry.ao.as_ref().map_or(&default_ao.view, |texture| &texture.view);
                let emissive = entry.emissive.as_ref().map_or(&default_emissive.view, |texture| &texture.view);
                gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("hestia.material.bind"),
                    layout: &self.material_layout,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: buffer.as_entire_binding(),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::Sampler(&self.material_sampler),
                        },
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: wgpu::BindingResource::TextureView(color),
                        },
                        wgpu::BindGroupEntry {
                            binding: 3,
                            resource: wgpu::BindingResource::TextureView(normal),
                        },
                        wgpu::BindGroupEntry {
                            binding: 4,
                            resource: wgpu::BindingResource::TextureView(rough),
                        },
                        wgpu::BindGroupEntry {
                            binding: 5,
                            resource: wgpu::BindingResource::TextureView(metal),
                        },
                        wgpu::BindGroupEntry {
                            binding: 6,
                            resource: wgpu::BindingResource::TextureView(ao),
                        },
                        wgpu::BindGroupEntry {
                            binding: 7,
                            resource: wgpu::BindingResource::TextureView(emissive),
                        },
                    ],
                })
            })
            .collect();
        let double_sided = entries.iter().map(|entry| entry.double_sided).collect();
        let transparent = entries.iter().map(|entry| entry.transparent).collect();
        let alpha_mask = entries.iter().map(|entry| entry.gpu.flags[0] == 1).collect();
        MaterialSet {
            buffer,
            binds,
            double_sided,
            transparent,
            alpha_mask,
        }
    }

    /// Atualiza somente o buffer `MaterialGpu` de um [`MaterialSet`] existente (ex.: editar cor/rugosidade
    /// sem mudar texturas nem quantidade de materiais), evitando realocar bind groups e texturas.
    pub fn update_material_buffer(&self, queue: &wgpu::Queue, set: &MaterialSet, entries: &[MaterialEntry]) -> bool {
        if entries.len() != set.binds.len() || entries.is_empty() {
            return false;
        }
        let gpus: Vec<MaterialGpu> = entries.iter().map(|entry| entry.gpu).collect();
        let bytes = bytemuck::cast_slice(&gpus);
        if bytes.len() as u64 != set.buffer.size() {
            return false;
        }
        queue.write_buffer(&set.buffer, 0, bytes);
        true
    }

    /// Desenha o GBuffer: um draw por grupo de índices, com o pipeline e o grupo de material do grupo.
    /// O índice do material vai no `first_instance` (`instance_index` no shader).
    pub fn draw_gbuffer(&self, pass: &mut wgpu::RenderPass<'_>, frame: &wgpu::BindGroup, set: &MaterialSet, entities: &[UploadedEntity]) {
        pass.set_bind_group(0, frame, &[]);
        Self::draw_entities(pass, set, entities, [&self.gbuffer, &self.gbuffer_double_sided]);
    }

    /// Desenha o chão do mundo (F2.8) num passe posterior ao do projeto: `fs_ground` consulta `project_depth`
    /// (grupo 2, de [`Self::ground_depth_bind_group`]) e se descarta onde o projeto é coplanar.
    pub fn draw_gbuffer_ground(
        &self,
        pass: &mut wgpu::RenderPass<'_>,
        frame: &wgpu::BindGroup,
        set: &MaterialSet,
        project_depth: &wgpu::BindGroup,
        entities: &[UploadedEntity],
    ) {
        pass.set_bind_group(0, frame, &[]);
        pass.set_bind_group(2, project_depth, &[]);
        Self::draw_entities(pass, set, entities, [&self.gbuffer_ground, &self.gbuffer_ground_double_sided]);
    }

    /// Bind group (grupo 2 do `fs_ground`) com a cópia da profundidade do projeto.
    #[must_use]
    pub fn ground_depth_bind_group(&self, device: &wgpu::Device, project_depth: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ground.depth.bind"),
            layout: &self.ground_depth_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(project_depth),
            }],
        })
    }

    /// Um draw por grupo de índices; `pipelines` = `[face única, dupla face]`.
    fn draw_entities(pass: &mut wgpu::RenderPass<'_>, set: &MaterialSet, entities: &[UploadedEntity], pipelines: [&wgpu::RenderPipeline; 2]) {
        for entity in entities {
            let mut bound = false;
            for draw in &entity.draws {
                let material = draw.material as usize;
                if set.transparent.get(material).copied().unwrap_or(false) {
                    continue;
                }
                if !bound {
                    pass.set_vertex_buffer(0, entity.mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(entity.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    bound = true;
                }
                let double_sided = set.double_sided.get(material).copied().unwrap_or(false);
                pass.set_pipeline(pipelines[usize::from(double_sided)]);
                pass.set_bind_group(1, &set.binds[material], &[]);
                pass.draw_indexed(draw.first_index..draw.first_index + draw.index_count, 0, draw.material..draw.material + 1);
            }
        }
    }
}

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
