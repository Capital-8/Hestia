//! IBL do céu independente do frame graph (W15c).
//!
//! Pré-filtra a radiância do céu (mapa octaédrico, a mesma convenção de
//! `render_raster::octahedral`) numa cadeia de mips por rugosidade com GGX importance-sampling
//! determinístico e gera a LUT de BRDF do split-sum. A referência é [`crate::ibl_cpu`] (mesma
//! matemática, valores literais nos testes); aqui ficam as constantes do WGSL, o uniforme e o
//! passe de compute. Nada aqui conhece o grafo, `render-service`, `render-raster` (só importa as
//! convenções de octaedro/BRDF) ou o protocolo: o coordenador liga depois.
//!
//! Saídas (texturas próprias): `prefiltered` (`Rgba16Float`, 128² com 7 mips — a `Rgba8Unorm` não
//! serve porque a radiância é linear e HDR) e `brdf_lut` (`Rgba16Float`, 64² com escala A no R e bias
//! B no G do split-sum; os outros dois canais ficam em 0 e 1). O consumo é do passe ambiente:
//! `L = mapa(mip(r)) · (F0·A + B)`.
//!
//! `Rgba16Float` nas duas saídas porque é o formato de meia precisão com `STORAGE_BINDING` garantido
//! no wgpu básico (`Rg16Float` não tem storage: a criação da textura é recusada pelo device).
//!
//! W54: cada amostra do pré-filtro pode ser composta com o **cache de direção das nuvens**
//! (`céu · transmitância + radiância · escala`, a mesma composição do `atmosphere_sky_compose`).
//! A nuvem entra no mip 6 (irradiância difusa) também. Sem nuvens o `origin.z = 0` desvia da
//! amostragem e a imagem é idêntica à de hoje. A atualização depois de uma nova geração do cache é
//! amortizada em blocos de [`IBL_CLOUD_TEXELS_PER_FRAME`] texels ([`cloud_patch_plan`]).
//!
//! Desvios declarados: o 3º canal da LUT do Enscape (Fresnel difuso − 0,5) não é gerado nesta
//! frente (só A e B; ver `docs/render/W15-ibl.md`); a captura do céu em si fica com o chamador
//! (o mapa de entrada é amostrado com bilinear/clamp, então as bordas do octaedro podem suavizar
//! 1 texel); as nuvens vêm do cache de direção (válido na captura), não do alvo de tela das nuvens
//! vivas da prévia.

use bytemuck::{Pod, Zeroable};

use crate::ibl_cpu::IblSettings;

/// Decisão do IBL especular por preset (W21): `draft` mantém o termo analítico de hoje; do
/// `medium` para cima o passe ambiente amostra o pré-filtro e a LUT.
// ficha W21 — "preset draft desliga o IBL especular (volta ao termo atual)".
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IblPlan {
    /// `true` quando o `fs_ambient` usa o mapa pré-filtrado + LUT de BRDF.
    pub specular: bool,
}

impl IblPlan {
    /// Plano a partir do preset efetivo da prévia/captura.
    #[must_use]
    pub const fn from_tier(tier: render_core::Tier) -> Self {
        Self {
            specular: !matches!(tier, render_core::Tier::Draft),
        }
    }
}

/// Chave de cache do IBL do céu: direção normalizada do sol (a única entrada física do céu GPU que
/// muda a radiância; as tabelas do Bruneton são fixas — mesma ideia da `SkyTablesKey`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SkyIblKey(u64);

impl SkyIblKey {
    /// 0.2.9: inclui o visual do céu em camadas (névoa/realce empacotados por [`crate::SkyGpu::set_look`]);
    /// o valor neutro (`1,0`, céu de sempre) não muda a chave.
    #[must_use]
    pub fn with_look(self, look: f32) -> Self {
        if look == 1.0 {
            return self;
        }
        let mut hash = self.0;
        for byte in look.to_bits().to_le_bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
        }
        Self(hash)
    }

    /// Mistura um identificador extra (ex.: assinatura de HDRI/rotação/brilho) quando `extra != 0`.
    #[must_use]
    pub fn with_extra(self, extra: u64) -> Self {
        if extra == 0 {
            return self;
        }
        let mut hash = self.0;
        for byte in extra.to_le_bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
        }
        Self(hash)
    }

    /// Assinatura FNV-1a dos bits da direção do sol (normalizada; vetor nulo cai no zênite).
    #[must_use]
    pub fn from_sun(sun_direction: [f32; 3]) -> Self {
        Self::from_sun_scaled(sun_direction, 1.0)
    }

    /// Mesma assinatura, incluindo a escala do céu (W68): mudar `skyIntensity` recaptura o IBL.
    #[must_use]
    pub fn from_sun_scaled(sun_direction: [f32; 3], sky_scale: f32) -> Self {
        let len = (sun_direction[0] * sun_direction[0] + sun_direction[1] * sun_direction[1] + sun_direction[2] * sun_direction[2]).sqrt();
        let dir = if len > 1e-12 {
            [sun_direction[0] / len, sun_direction[1] / len, sun_direction[2] / len]
        } else {
            [0.0, 0.0, 1.0]
        };
        let mut hash = 0xcbf2_9ce4_8422_2325_u64;
        for value in dir {
            for byte in value.to_bits().to_le_bytes() {
                hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
            }
        }
        for byte in sky_scale.to_bits().to_le_bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
        }
        Self(hash)
    }

    /// Valor de 64 bits (depuração/testes).
    #[must_use]
    pub const fn value(self) -> u64 {
        self.0
    }
}

/// Shader do IBL (pontos de entrada `cs_prefilter` e `cs_brdf_lut`).
pub const IBL_WGSL: &str = include_str!("shaders/ibl.wgsl");

// spec: SPEC-ATMOSFERA-V2 §6 — captura do céu em 128² (o `ibl_from_sky` do Enscape usa 128²).
pub const PREFILTER_BASE_SIZE: u32 = 128;
// spec: SPEC-MATERIAIS-PBR §2.3 — cubemap com 7 mips (mip 6 = irradiância difusa).
pub const PREFILTER_MIPS: u32 = 7;
// spec: SPEC-MATERIAIS-PBR §2.3 — `mip = sqrt(r)·5`: o GGX vai do mip 0 ao mip 5.
pub const GGX_MIP_MAX: u32 = 5;
// spec: SPEC-MATERIAIS-PBR §2.3 — LUT de BRDF do split-sum em 64² (x = NdotV², y = rugosidade).
pub const BRDF_LUT_SIZE: u32 = 64;
// spec: SPEC-MATERIAIS-PBR §2.3 — 128 amostras GGX por texel (Monte Carlo de baixa discrepância).
pub const IBL_SAMPLE_COUNT: u32 = 128;
// ficha W15c — semente fixa do jitter por texel (determinismo: sem tempo e sem aleatoriedade).
pub const IBL_SEED: u32 = 0x4845_5354;
// fonte: ficha W54 — orçamento do pré-filtro amortizado depois de uma geração nova do cache de
// nuvens: 2048 texels/quadro mantém o custo abaixo de 0,3 ms no pior mip (128²).
pub const IBL_CLOUD_TEXELS_PER_FRAME: u32 = 2048;

/// Formato do mapa pré-filtrado: meia precisão linear (7 mips, uso como textura e storage).
pub const PREFILTER_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Formato da LUT de BRDF: dois canais lineares em meia precisão (escala A no R, bias B no G; os
/// canais livres ficam em 0 e 1) com `STORAGE_BINDING` garantido no wgpu básico.
pub const BRDF_LUT_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// Uniforme do passe (48 B), espelho de `IblParams` em `ibl.wgsl`.
///
/// `mip` escolhe o nível de saída, `sample_count` em 0 é o modo **desligado** (cópia do céu),
/// `seed` fixa o jitter e `source_size` documenta a resolução da captura de entrada.
/// `origin` = `(origem_x, origem_y, nuvens_ligadas, 0)` do bloco amortizado; `cloud` =
/// `(escala_radiância→working, fade_de_abertura, 0, 0)`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct IblParams {
    pub mip: u32,
    pub sample_count: u32,
    pub seed: u32,
    pub source_size: u32,
    /// `(origem_x, origem_y, nuvens_ligadas, 0)` do bloco de texels deste dispatch.
    pub origin: [u32; 4],
    /// `(escala, fade, 0, 0)` da composição das nuvens.
    pub cloud: [f32; 4],
}

impl IblParams {
    /// Uniforme de um mip para as configurações dadas (0 amostras = desligado, sem nuvens).
    #[must_use]
    pub const fn new(mip: u32, settings: &IblSettings) -> Self {
        Self {
            mip,
            sample_count: settings.effective_samples(),
            seed: settings.seed,
            source_size: PREFILTER_BASE_SIZE,
            origin: [0; 4],
            cloud: [0.0; 4],
        }
    }

    /// Origem do bloco no mip (texels) para o pré-filtro amortizado.
    #[must_use]
    pub const fn with_patch(mut self, patch: IblPrefilterPatch) -> Self {
        self.origin[0] = patch.origin[0];
        self.origin[1] = patch.origin[1];
        self
    }

    /// Liga a composição das nuvens com a escala/fade dados (sem as views: testável em CPU).
    #[must_use]
    pub const fn with_cloud_values(mut self, scale: f32, fade: f32) -> Self {
        self.origin[2] = 1;
        self.cloud[0] = scale;
        self.cloud[1] = fade;
        self
    }

    /// Liga a composição das nuvens (e guarda escala/fade); `None` mantém o caminho sem nuvens.
    #[must_use]
    pub fn with_clouds(self, clouds: Option<&IblCloudInputs<'_>>) -> Self {
        match clouds {
            Some(clouds) => self.with_cloud_values(clouds.scale, clouds.fade),
            None => self,
        }
    }
}

/// Entrada da composição céu+nuvem do IBL (W54): o cache de direção corrente e a escala/fade que a
/// ligação (`SKY_RADIANCE_TO_WORKING`/fade de abertura) entrega por quadro.
pub struct IblCloudInputs<'a> {
    /// Radiância das nuvens (`Rgba32Float`, octaedro hemisférico de `clouds_cache`).
    pub radiance: &'a wgpu::TextureView,
    /// Transmitância das nuvens (canal R; mesma convenção de `clouds_cache`).
    pub transmittance: &'a wgpu::TextureView,
    /// Escala radiância física → working space.
    pub scale: f32,
    /// Fade de abertura das nuvens em `[0, 1]`.
    pub fade: f32,
}

/// Um bloco retangular de um mip do pré-filtro (W54): origem em texels e número de linhas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IblPrefilterPatch {
    /// Mip da cadeia (`0..PREFILTER_MIPS`).
    pub mip: u32,
    /// Origem `(x, y)` do bloco no mip.
    pub origin: [u32; 2],
    /// Linhas do bloco (a largura é sempre a do mip).
    pub rows: u32,
}

impl IblPrefilterPatch {
    /// Texels cobertos pelo bloco (`largura_do_mip · rows`).
    #[must_use]
    pub const fn texels(&self) -> u32 {
        mip_size(self.mip) * self.rows
    }
}

/// Plano determinístico da atualização amortizada do pré-filtro depois de uma geração nova das
/// nuvens: linhas completas do mip 0 em diante, cada bloco com no máximo
/// [`IBL_CLOUD_TEXELS_PER_FRAME`] texels. A união dos blocos cobre a cadeia inteira uma vez.
#[must_use]
pub fn cloud_patch_plan() -> Vec<IblPrefilterPatch> {
    let mut plan = Vec::new();
    for mip in 0..PREFILTER_MIPS {
        let width = mip_size(mip);
        let rows_per_patch = (IBL_CLOUD_TEXELS_PER_FRAME / width).clamp(1, width);
        let mut y = 0;
        while y < width {
            let rows = rows_per_patch.min(width - y);
            plan.push(IblPrefilterPatch { mip, origin: [0, y], rows });
            y += rows;
        }
    }
    plan
}

/// Entradas do passe: a captura do céu em octaedro (o chamador escolhe o mip 0 dela).
pub struct IblInputs<'a> {
    /// Textura do céu `Rgba16Float` (mip 0), na convenção de `render_raster::octahedral`.
    pub sky: &'a wgpu::TextureView,
}

/// Dimensão de um mip da cadeia (`base >> mip`, mínimo 1).
#[must_use]
pub const fn mip_size(mip: u32) -> u32 {
    if mip >= 32 {
        return 1;
    }
    let size = PREFILTER_BASE_SIZE >> mip;
    if size == 0 {
        1
    } else {
        size
    }
}

/// Passe de IBL: pipelines de compute, uniformes por mip e as duas texturas de saída.
pub struct IblGpu {
    device: wgpu::Device,
    /// Cópia do handle da fila: os uniformes do bloco amortizado são gravados por `encode_*`.
    queue: wgpu::Queue,
    /// Configuração corrente (amostras/semente) para reconstruir os uniformes por bloco.
    settings: IblSettings,
    frame_layout: wgpu::BindGroupLayout,
    outputs_layout: wgpu::BindGroupLayout,
    prefilter_pipeline: wgpu::ComputePipeline,
    brdf_pipeline: wgpu::ComputePipeline,
    sampler: wgpu::Sampler,
    mip_buffers: Vec<wgpu::Buffer>,
    lut_buffer: wgpu::Buffer,
    prefiltered: wgpu::Texture,
    prefiltered_view: wgpu::TextureView,
    mip_views: Vec<wgpu::TextureView>,
    brdf_lut: wgpu::Texture,
    brdf_lut_view: wgpu::TextureView,
    /// Texturas neutras da composição sem nuvens (radiância 0, transmitância 1).
    _cloud_zero: wgpu::Texture,
    cloud_zero_view: wgpu::TextureView,
    _cloud_one: wgpu::Texture,
    cloud_one_view: wgpu::TextureView,
}

impl IblGpu {
    /// Cria as texturas de saída (128² com 7 mips e 64² da LUT) e os dois pipelines de compute.
    ///
    /// Os uniformes já saem gravados com [`IblSettings::default`]; troque com [`Self::set_settings`].
    #[must_use]
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        let usage = wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC;
        let prefiltered = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.ibl.prefiltered"),
            size: wgpu::Extent3d {
                width: PREFILTER_BASE_SIZE,
                height: PREFILTER_BASE_SIZE,
                depth_or_array_layers: 1,
            },
            mip_level_count: PREFILTER_MIPS,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: PREFILTER_FORMAT,
            usage,
            view_formats: &[],
        });
        let prefiltered_view = prefiltered.create_view(&wgpu::TextureViewDescriptor::default());
        let mip_views = (0..PREFILTER_MIPS)
            .map(|mip| {
                prefiltered.create_view(&wgpu::TextureViewDescriptor {
                    label: Some("hestia.ibl.mip"),
                    format: None,
                    dimension: Some(wgpu::TextureViewDimension::D2),
                    usage: None,
                    aspect: wgpu::TextureAspect::All,
                    base_mip_level: mip,
                    mip_level_count: Some(1),
                    base_array_layer: 0,
                    array_layer_count: Some(1),
                })
            })
            .collect();
        let brdf_lut = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.ibl.brdf_lut"),
            size: wgpu::Extent3d {
                width: BRDF_LUT_SIZE,
                height: BRDF_LUT_SIZE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: BRDF_LUT_FORMAT,
            usage,
            view_formats: &[],
        });
        let brdf_lut_view = brdf_lut.create_view(&wgpu::TextureViewDescriptor::default());
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.ibl.sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..wgpu::SamplerDescriptor::default()
        });

        // W54: texturas neutras do caminho sem nuvens (o shader não as amostra com `cloud_flags=0`).
        let cloud_texture = |label: &str| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: 1,
                    height: 1,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba32Float,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            })
        };
        let cloud_zero = cloud_texture("hestia.ibl.cloud.zero");
        let cloud_one = cloud_texture("hestia.ibl.cloud.one");
        let cloud_zero_view = cloud_zero.create_view(&wgpu::TextureViewDescriptor::default());
        let cloud_one_view = cloud_one.create_view(&wgpu::TextureViewDescriptor::default());
        for (texture, texels) in [(&cloud_zero, [0.0_f32, 0.0, 0.0, 0.0]), (&cloud_one, [1.0_f32, 1.0, 1.0, 1.0])] {
            queue.write_texture(
                texture.as_image_copy(),
                bytemuck::cast_slice::<f32, u8>(&texels),
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(16),
                    rows_per_image: Some(1),
                },
                wgpu::Extent3d {
                    width: 1,
                    height: 1,
                    depth_or_array_layers: 1,
                },
            );
        }

        let compute = wgpu::ShaderStages::COMPUTE;
        let cloud_texture_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ibl.frame"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: compute,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: compute,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: compute,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<IblParams>() as u64),
                    },
                    count: None,
                },
                // W54: cache de direção das nuvens (radiância e transmitância, `Rgba32Float`).
                cloud_texture_entry(3),
                cloud_texture_entry(4),
            ],
        });
        let outputs_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ibl.outputs"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: compute,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: PREFILTER_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: compute,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: BRDF_LUT_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.ibl.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&outputs_layout)],
            immediate_size: 0,
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.ibl"),
            source: wgpu::ShaderSource::Wgsl(IBL_WGSL.into()),
        });
        let pipeline = |label: &str, entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&pipeline_layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let prefilter_pipeline = pipeline("hestia.ibl.prefilter", "cs_prefilter");
        let brdf_pipeline = pipeline("hestia.ibl.brdf", "cs_brdf_lut");

        let buffer = |label: &str| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: std::mem::size_of::<IblParams>() as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let mip_buffers: Vec<wgpu::Buffer> = (0..PREFILTER_MIPS).map(|mip| buffer(&format!("hestia.ibl.mip.{mip}"))).collect();
        let lut_buffer = buffer("hestia.ibl.brdf.params");

        let mut out = Self {
            device: device.clone(),
            queue: queue.clone(),
            settings: IblSettings::default(),
            frame_layout,
            outputs_layout,
            prefilter_pipeline,
            brdf_pipeline,
            sampler,
            mip_buffers,
            lut_buffer,
            prefiltered,
            prefiltered_view,
            mip_views,
            brdf_lut,
            brdf_lut_view,
            _cloud_zero: cloud_zero,
            cloud_zero_view,
            _cloud_one: cloud_one,
            cloud_one_view,
        };
        out.set_settings(queue, &IblSettings::default());
        out
    }

    /// Grava os uniformes: um por mip da cadeia e o da LUT (esta sempre com 128 amostras).
    pub fn set_settings(&mut self, queue: &wgpu::Queue, settings: &IblSettings) {
        self.settings = *settings;
        for (mip, buffer) in self.mip_buffers.iter().enumerate() {
            queue.write_buffer(buffer, 0, bytemuck::bytes_of(&IblParams::new(mip as u32, settings)));
        }
        let lut = IblParams {
            mip: 0,
            sample_count: crate::ibl::IBL_SAMPLE_COUNT,
            seed: settings.seed,
            source_size: BRDF_LUT_SIZE,
            origin: [0; 4],
            cloud: [0.0; 4],
        };
        queue.write_buffer(&self.lut_buffer, 0, bytemuck::bytes_of(&lut));
    }

    /// Textura do mapa pré-filtrado (7 mips, `Rgba16Float`).
    #[must_use]
    pub const fn prefiltered(&self) -> &wgpu::Texture {
        &self.prefiltered
    }

    /// View completa do mapa pré-filtrado (todos os mips, para o passe ambiente amostrar).
    #[must_use]
    pub const fn prefiltered_view(&self) -> &wgpu::TextureView {
        &self.prefiltered_view
    }

    /// View de um mip específico (storage de escrita de [`Self::encode`]).
    ///
    /// # Panics
    /// Se `mip` não existir na cadeia (`mip >= PREFILTER_MIPS`).
    #[must_use]
    pub fn prefiltered_mip_view(&self, mip: u32) -> &wgpu::TextureView {
        &self.mip_views[mip as usize]
    }

    /// Textura da LUT de BRDF (escala A no R, bias B no G).
    #[must_use]
    pub const fn brdf_lut(&self) -> &wgpu::Texture {
        &self.brdf_lut
    }

    /// View da LUT de BRDF.
    #[must_use]
    pub const fn brdf_lut_view(&self) -> &wgpu::TextureView {
        &self.brdf_lut_view
    }

    /// Bytes de GPU das duas saídas (cadeia de mips + LUT) e das duas texturas neutras de nuvens,
    /// para a contabilidade do frame graph.
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        let chain: u32 = (0..PREFILTER_MIPS).map(|mip| mip_size(mip) * mip_size(mip)).sum();
        u64::from(chain) * 8 + u64::from(BRDF_LUT_SIZE) * u64::from(BRDF_LUT_SIZE) * 8 + 2 * 16
    }

    /// Executa os 7 mips do pré-filtro e a LUT de 64² (depois de [`Self::set_settings`]).
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &IblInputs<'_>) {
        self.encode_prefilter(encoder, inputs);
        self.encode_brdf_lut(encoder, inputs);
    }

    /// Executa apenas os 7 mips do pré-filtro GGX sobre a captura octaédrica do céu.
    pub fn encode_prefilter(&self, encoder: &mut wgpu::CommandEncoder, inputs: &IblInputs<'_>) {
        self.encode_prefilter_clouds(encoder, inputs, None);
    }

    /// Executa os 7 mips compondo cada amostra com o cache de nuvens (W54). `None` é o caminho de
    /// hoje (sem nuvens, bit a bit).
    pub fn encode_prefilter_clouds(&self, encoder: &mut wgpu::CommandEncoder, inputs: &IblInputs<'_>, clouds: Option<&IblCloudInputs<'_>>) {
        for mip in 0..PREFILTER_MIPS {
            self.encode_prefilter_patch(
                encoder,
                inputs,
                clouds,
                IblPrefilterPatch {
                    mip,
                    origin: [0, 0],
                    rows: mip_size(mip),
                },
            );
        }
    }

    /// Executa **um bloco** de um mip (atualização amortizada, W54). A origem vem do uniforme do mip;
    /// o shader soma a origem ao `global_invocation_id` e mantém a UV do mip inteiro.
    ///
    /// # Panics
    /// Se `patch.mip` não existir na cadeia (`>= PREFILTER_MIPS`).
    pub fn encode_prefilter_patch(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        inputs: &IblInputs<'_>,
        clouds: Option<&IblCloudInputs<'_>>,
        patch: IblPrefilterPatch,
    ) {
        let width = mip_size(patch.mip);
        let rows = patch.rows.clamp(1, width);
        let buffer = &self.mip_buffers[patch.mip as usize];
        let params = IblParams::new(patch.mip, &self.settings).with_patch(patch).with_clouds(clouds);
        self.queue.write_buffer(buffer, 0, bytemuck::bytes_of(&params));
        let frame = self.frame_bind(inputs, buffer, clouds);
        let outputs = self.outputs(&self.mip_views[patch.mip as usize]);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("ibl-prefilter"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.prefilter_pipeline);
        pass.set_bind_group(0, &frame, &[]);
        pass.set_bind_group(1, &outputs, &[]);
        pass.dispatch_workgroups(width.div_ceil(8), rows.div_ceil(8), 1);
    }

    /// Executa apenas a LUT de BRDF 64² (constante, independente da posição do sol).
    pub fn encode_brdf_lut(&self, encoder: &mut wgpu::CommandEncoder, inputs: &IblInputs<'_>) {
        let frame = self.frame_bind(inputs, &self.lut_buffer, None);
        let outputs = self.outputs(&self.mip_views[0]);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("ibl-brdf-lut"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.brdf_pipeline);
        pass.set_bind_group(0, &frame, &[]);
        pass.set_bind_group(1, &outputs, &[]);
        pass.dispatch_workgroups(BRDF_LUT_SIZE.div_ceil(8), BRDF_LUT_SIZE.div_ceil(8), 1);
    }

    fn frame_bind(&self, inputs: &IblInputs<'_>, uniform: &wgpu::Buffer, clouds: Option<&IblCloudInputs<'_>>) -> wgpu::BindGroup {
        let (radiance, transmittance) = match clouds {
            Some(clouds) => (clouds.radiance, clouds.transmittance),
            None => (&self.cloud_zero_view, &self.cloud_one_view),
        };
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ibl.frame"),
            layout: &self.frame_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.sky),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(radiance),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(transmittance),
                },
            ],
        })
    }

    fn outputs(&self, prefiltered_mip: &wgpu::TextureView) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.ibl.outputs"),
            layout: &self.outputs_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(prefiltered_mip),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&self.brdf_lut_view),
                },
            ],
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 0.2.9: o visual neutro (céu de sempre) não muda a chave do IBL; outro visual muda.
    #[test]
    fn visual_do_ceu_em_camadas_entra_na_chave_do_ibl_so_quando_ligado() {
        let base = SkyIblKey::from_sun_scaled([0.3, 0.2, 0.9], 1.0);
        assert_eq!(base.with_look(1.0), base);
        assert_ne!(base.with_look(2.0 + 20.0 + 30_000.0), base);
        assert_ne!(base.with_look(2.0 + 20.0 + 30_000.0), base.with_look(2.0 + 50.0 + 30_000.0));
    }

    #[test]
    fn dims_dos_mips_batem_com_a_cadeia_de_128() {
        let sizes: Vec<u32> = (0..PREFILTER_MIPS).map(mip_size).collect();
        assert_eq!(sizes, [128, 64, 32, 16, 8, 4, 2]);
        assert_eq!(mip_size(31), 1);
    }

    #[test]
    fn uniforme_tem_doze_campos_e_48_bytes() {
        assert_eq!(std::mem::size_of::<IblParams>(), 48);
        let params = IblParams::new(3, &IblSettings::default());
        assert_eq!(params.mip, 3);
        assert_eq!(params.sample_count, 128);
        assert_eq!(IblParams::new(3, &IblSettings::disabled()).sample_count, 0);
        assert_eq!(params.source_size, 128);
        // Sem nuvens e sem bloco: origem/campos de nuvem zerados (caminho de hoje).
        assert_eq!(params.origin, [0; 4]);
        assert_eq!(params.cloud, [0.0; 4]);
        let patch = IblPrefilterPatch {
            mip: 1,
            origin: [0, 32],
            rows: 16,
        };
        let patched = IblParams::new(1, &IblSettings::default()).with_patch(patch);
        assert_eq!(patched.origin, [0, 32, 0, 0]);
        let composed = patched.with_cloud_values(7.5e-5, 0.5);
        assert_eq!(composed.origin, [0, 32, 1, 0]);
        assert_eq!(composed.cloud, [7.5e-5, 0.5, 0.0, 0.0]);
    }

    #[test]
    fn plano_amortizado_cobre_a_cadeia_em_blocos_de_2048_texels() {
        let plan = cloud_patch_plan();
        // 128² em 8 blocos de 16 linhas + 64² em 2 de 32 + um por mip menor = 15 blocos.
        assert_eq!(plan.len(), 15);
        assert_eq!(
            plan[0],
            IblPrefilterPatch {
                mip: 0,
                origin: [0, 0],
                rows: 16
            }
        );
        assert_eq!(
            plan[7],
            IblPrefilterPatch {
                mip: 0,
                origin: [0, 112],
                rows: 16
            }
        );
        assert_eq!(
            plan[8],
            IblPrefilterPatch {
                mip: 1,
                origin: [0, 0],
                rows: 32
            }
        );
        assert_eq!(
            plan[14],
            IblPrefilterPatch {
                mip: 6,
                origin: [0, 0],
                rows: 2
            }
        );
        for patch in &plan {
            assert!(patch.texels() <= IBL_CLOUD_TEXELS_PER_FRAME, "{patch:?} estoura o orçamento");
        }
        // A soma dos blocos é exatamente a área da cadeia (128²+64²+…+2² = 21844).
        let covered: u32 = plan.iter().map(IblPrefilterPatch::texels).sum();
        assert_eq!(covered, 21_844);
        // Cada mip é coberto uma única vez, em linha-maior.
        for mip in 0..PREFILTER_MIPS {
            let mut next_y = 0;
            for patch in plan.iter().filter(|patch| patch.mip == mip) {
                assert_eq!(patch.origin, [0, next_y]);
                next_y += patch.rows;
            }
            assert_eq!(next_y, mip_size(mip), "mip {mip} incompleto");
        }
    }

    #[test]
    fn plano_do_ibl_desliga_no_draft_e_liga_do_medium_para_cima() {
        use render_core::Tier;
        assert!(!IblPlan::from_tier(Tier::Draft).specular, "draft volta ao termo analítico");
        assert!(IblPlan::from_tier(Tier::Medium).specular);
        assert!(IblPlan::from_tier(Tier::High).specular);
        assert!(IblPlan::from_tier(Tier::Ultra).specular);
        assert!(IblPlan::from_tier(Tier::Capture).specular);
    }

    #[test]
    fn chave_do_ibl_muda_com_o_sol_e_e_estavel_em_tres_execucoes() {
        let sun = [0.2, 0.3, 0.932_737_9];
        let a = SkyIblKey::from_sun(sun);
        let b = SkyIblKey::from_sun(sun);
        let c = SkyIblKey::from_sun(sun);
        assert_eq!(a, b);
        assert_eq!(b, c);
        assert_ne!(a, SkyIblKey::from_sun([0.2, 0.3, 0.9]));
        // O comprimento não muda a chave (a direção é normalizada).
        assert_eq!(a, SkyIblKey::from_sun([0.4, 0.6, 1.865_475_8]));
        // Vetor nulo cai no zênite; a chave é finita e estável.
        assert_eq!(SkyIblKey::from_sun([0.0, 0.0, 0.0]), SkyIblKey::from_sun([0.0, 0.0, 2.0]));
        assert_ne!(a.value(), 0);
        // W68: a escala do céu entra na chave para o IBL recapturar quando o painel muda.
        assert_eq!(a, SkyIblKey::from_sun_scaled(sun, 1.0));
        assert_ne!(a, SkyIblKey::from_sun_scaled(sun, 2.0));
    }
}
