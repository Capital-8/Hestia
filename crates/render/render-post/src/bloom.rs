//! Bloom físico barato (W39): prefilter 2×2 da tela para a metade, cadeia de downsample de 13 taps
//! (Jimenez/COD) a partir da metade, upsample tent 3×3 em quatro buscas bilineares e up final
//! bilinear (`SPEC-POST-AA-LENTE §2.2–§2.3`).
//!
//! Módulo **isolado**: não está ligado ao frame graph (o coordenador liga depois). A API é
//! [`BloomPass::new`] + [`BloomPass::encode`], independente do grafo: quem liga fornece a cor HDR e
//! a view de saída. A saída é o buffer de bloom em `Rgba16Float` na resolução da entrada; o peso da
//! composição é [`BloomPlan::intensity`] e **não** é aplicado aqui (`SPEC-POST-AA-LENTE §2.4`: a
//! composição `c + bloom·k` mora no tonemap, sem a dupla aplicação de intensidade do original).
//! Espelho em CPU com a mesma matemática: [`crate::bloom_cpu`].
//!
//! ## Fluxo (por frame)
//! 1. **Prefilter** (`cs_prefilter`): `input` (tela cheia) → `lvl[0]` (metade) em **uma** busca
//!    bilinear, que devolve a média 2×2. O limiar suave em luminância e a média de Karis entram
//!    aqui, uma vez (o limiar só vale no primeiro nível; default 0 = sem limiar, `§2.5`).
//! 2. **Down** (`cs_down`): `lvl[0]` → … → `lvl[n−1]`, cada nível com metade do anterior. Cada pixel
//!    é o kernel de 13 taps (centro 0,125; cantos ±1 texel 0,125; axiais ±2 0,0625; diagonais ±2
//!    0,03125 — soma 1) com `Karis(c) = c/(1 + luma(c)·1e-4)` por tap.
//! 3. **Up** (`cs_up`): do nível menor ao maior, `mix(tent3×3(lvl[i]), lvl[i−1], blend)`; o tent é
//!    reconstruído com 4 buscas bilineares a ±0,5 texel (peso 0,25 cada), o mesmo kernel 4/16, 2/16
//!    e 1/16 do W13a. O último passo (`cs_up_final`) leva a metade à resolução cheia com uma busca
//!    bilinear (o halo já está suavizado).
//!
//! ## Formatos
//! - Entrada: `Rgba16Float` (`HDR_FORMAT`, amostrável com filtro linear), mesmo tamanho da tela.
//! - Pirâmide e rascunhos: `Rg11b10Ufloat` quando o formato aceita `STORAGE_BINDING` no device
//!   ([`bloom_storage_format`]); no WebGPU/wgpu 30 ele **não** é formato de storage e o módulo cai
//!   para `Rgba16Float` (o fallback previsto na ficha W39).
//! - Saída: `Rgba16Float`, `STORAGE_BINDING | TEXTURE_BINDING`, mesmo tamanho da entrada.
//!
//! ## Custo
//! Bind groups e texturas são criados **uma vez** em [`BloomPass::new`]. No `encode` só nascem os
//! dois bind groups que dependem das views externas (entrada e saída). A conta de texels lidos e
//! escritos antes × depois está em `docs/render/W39-bloom.md`.

use bytemuck::{Pod, Zeroable};
use render_raster::HDR_FORMAT;
use wgpu::util::DeviceExt;

/// Shader do bloom (`shaders/bloom.wgsl`; entradas `cs_prefilter`, `cs_down`, `cs_up` e
/// `cs_up_final`).
pub const BLOOM_SHADER: &str = include_str!("shaders/bloom.wgsl");
/// Formato do buffer de bloom e da saída (o mesmo HDR do frame).
pub const BLOOM_FORMAT: wgpu::TextureFormat = HDR_FORMAT;
/// Candidato a formato compacto das texturas intermediárias (metade dos bytes por texel).
// spec: ficha W39 — `Rg11b10Ufloat` nas intermediárias se suportado; fallback `Rgba16Float`.
pub const BLOOM_COMPACT_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rg11b10Ufloat;
/// Lado do grupo de trabalho dos computes.
pub const BLOOM_LOCAL_SIZE: u32 = 8;
/// Níveis da pirâmide por padrão (o nível 0 tem metade da tela).
// spec: SPEC-POST-AA-LENTE §2.5 — o número de mips não é determinável no dump (lacuna L1); 6 níveis cobrem ~63 px em 1080p (decisão nossa).
pub const BLOOM_MIPS_DEFAULT: u32 = 6;
/// Raio do tent de upsample, em texels do nível menor.
// spec: SPEC-POST-AA-LENTE §2.5 — `RADIUS = 1,0` fixo no shader de upsample.
pub const BLOOM_RADIUS_DEFAULT: f32 = 1.0;
/// Limiar de luminância do prefilter; 0 = sem limiar (só a média de Karis).
// spec: SPEC-POST-AA-LENTE §2.5 — o Enscape não tem limiar (só a atenuação do céu a 0,15); 0 preserva o veiling glare físico.
pub const BLOOM_THRESHOLD_DEFAULT: f32 = 0.0;
/// Janela do limiar suave: `smoothstep(limiar, limiar + knee, luma)`; 0 = degrau.
// spec: SPEC-POST-AA-LENTE §9.6 — limiar suave proposto (decisão nossa; janela 0 por padrão).
pub const BLOOM_KNEE_DEFAULT: f32 = 0.0;
/// Mistura entre o tent do nível menor e o downsample do nível maior (0 = só tent, 1 = só downsample).
// spec: SPEC-POST-AA-LENTE §2.3 — `mix(tent, BlendSource, blendFactor)`; o fator vem de um CVar no Enscape (lacuna), 0,5 é a decisão nossa.
pub const BLOOM_BLEND_DEFAULT: f32 = 0.5;
/// Constante da média de Karis (compressão dos fireflies).
// spec: SPEC-POST-AA-LENTE §2.2 — `k = 1e-4` em `c/(1 + luma(c)·k)`.
pub const BLOOM_KARIS_K: f32 = 1.0e-4;
/// Peso do tap central do kernel de downsample.
// spec: SPEC-POST-AA-LENTE §2.2 — equação efetiva: centro 0,125.
pub const BLOOM_WEIGHT_CENTER: f32 = 0.125;
/// Peso de cada canto ±1 texel do kernel de downsample.
// spec: SPEC-POST-AA-LENTE §2.2 — equação efetiva: cantos ±1 com 0,125 cada (0,5·1/4).
pub const BLOOM_WEIGHT_CORNER: f32 = 0.125;
/// Peso de cada tap axial ±2 texels do kernel de downsample.
// spec: SPEC-POST-AA-LENTE §2.2 — equação efetiva: axiais ±2 com 0,0625 cada.
pub const BLOOM_WEIGHT_AXIAL: f32 = 0.0625;
/// Peso de cada diagonal ±2 texels do kernel de downsample.
// spec: SPEC-POST-AA-LENTE §2.2 — equação efetiva: diagonais ±2 com 0,03125 cada.
pub const BLOOM_WEIGHT_DIAGONAL: f32 = 0.03125;
/// Peso de cada uma das quatro buscas bilineares do tent 3×3 (soma 1 no kernel).
// spec: SPEC-POST-AA-LENTE §2.3 — tent 3×3 (4/16, 2/16, 1/16) em quatro buscas de 0,25.
pub const BLOOM_WEIGHT_TENT: f32 = 0.25;
/// Deslocamentos do kernel na ordem do shader: 4 cantos ±1, 4 diagonais ±2, 4 axiais ±2 (texels).
// spec: SPEC-POST-AA-LENTE §2.2 — 13 taps: centro + cantos ±1 + diagonais ±2 + axiais ±2.
pub const BLOOM_OFFSETS: [[i32; 2]; 12] = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
    [-2, -2],
    [2, -2],
    [-2, 2],
    [2, 2],
    [-2, 0],
    [2, 0],
    [0, -2],
    [0, 2],
];
/// Saturação dos valores não finitos (`FIX_INFINITE_FLOATS`): ±65504.
// spec: SPEC-POST-AA-LENTE §2.2 — NaN/Inf viram ±65504 (`Color.glsl:83–94`).
pub const BLOOM_FLOAT_MAX: f32 = 65504.0;
/// Trecho do WGSL que declara o formato da textura de storage (trocado por [`shader_source`]).
const STORAGE_FORMAT_TOKEN: &str = "texture_storage_2d<rgba16float, write>";

/// Formato WGSL de storage correspondente ao formato da textura intermediária.
///
/// # Panics
/// Formato fora dos dois suportados pelo shader (`Rgba16Float` e `Rg11b10Ufloat`).
#[must_use]
pub fn wgsl_storage_format(format: wgpu::TextureFormat) -> &'static str {
    match format {
        wgpu::TextureFormat::Rgba16Float => "rgba16float",
        wgpu::TextureFormat::Rg11b10Ufloat => "rg11b10ufloat",
        outro => panic!("bloom: formato de storage não suportado no WGSL: {outro:?}"),
    }
}

/// WGSL com o formato de storage da intermediária (o resto do shader é idêntico).
#[must_use]
pub fn shader_source(format: wgpu::TextureFormat) -> String {
    let wgsl = wgsl_storage_format(format);
    if wgsl == "rgba16float" {
        BLOOM_SHADER.to_owned()
    } else {
        BLOOM_SHADER.replace(STORAGE_FORMAT_TOKEN, &format!("texture_storage_2d<{wgsl}, write>"))
    }
}

/// `true` quando `format` aceita `STORAGE_BINDING` com as features dadas (as garantidas pelo
/// WebGPU; features específicas do adaptador não são consultáveis a partir do `Device`).
#[must_use]
pub fn format_supports_storage(format: wgpu::TextureFormat, features: wgpu::Features) -> bool {
    format
        .guaranteed_format_features(features)
        .allowed_usages
        .contains(wgpu::TextureUsages::STORAGE_BINDING)
}

/// Formato das texturas intermediárias: `Rg11b10Ufloat` se ele aceitar storage, senão
/// `Rgba16Float`. No wgpu 30/WebGPU o `Rg11b10Ufloat` não é formato de storage, então o caminho
/// real de hoje é o fallback (ficha W39: "se suportado").
#[must_use]
pub fn bloom_storage_format(features: wgpu::Features) -> wgpu::TextureFormat {
    if format_supports_storage(BLOOM_COMPACT_FORMAT, features) {
        BLOOM_COMPACT_FORMAT
    } else {
        BLOOM_FORMAT
    }
}

/// Parâmetros do bloom. O preset padrão vem das constantes acima; [`BloomPlan::from_settings`]
/// troca só o peso da composição pelo `grade.bloom` do projeto.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BloomPlan {
    /// Níveis da pirâmide (o nível 0 tem metade da tela); limitado pela tela em [`BloomPlan::levels`].
    pub mips: u32,
    /// Raio do tent de upsample, em texels do nível menor.
    pub radius: f32,
    /// Limiar de luminância do prefilter (0 = sem limiar).
    pub threshold: f32,
    /// Janela do limiar suave (0 = degrau).
    pub knee: f32,
    /// Mistura entre o tent e o downsample do nível maior.
    pub blend: f32,
    /// Peso da composição no tonemap (`c + bloom·intensity`); não é aplicado neste módulo.
    pub intensity: f32,
}

impl Default for BloomPlan {
    fn default() -> Self {
        Self {
            mips: BLOOM_MIPS_DEFAULT,
            radius: BLOOM_RADIUS_DEFAULT,
            threshold: BLOOM_THRESHOLD_DEFAULT,
            knee: BLOOM_KNEE_DEFAULT,
            blend: BLOOM_BLEND_DEFAULT,
            intensity: 0.0,
        }
    }
}

impl BloomPlan {
    /// Plano do projeto: o peso vem de `atmosphere.grade.bloom` (`SCHEMAS §1.1`); o resto mantém os
    /// padrões do módulo (limiar 0, raio 1, blend 0,5, 6 níveis). O peso default é 0 (desligado) até
    /// a ligação no grafo calibrar a intensidade.
    #[must_use]
    pub fn from_settings(settings: &render_core::settings::RenderSettings) -> Self {
        Self {
            intensity: settings.atmosphere.grade.bloom as f32,
            ..Self::default()
        }
    }

    /// Níveis efetivos para uma tela `width × height`: `mips` limitado ao número de metades até 1.
    #[must_use]
    pub fn levels(&self, width: u32, height: u32) -> u32 {
        let longest = width.max(height).max(1);
        let available = 31 - longest.leading_zeros();
        self.mips.clamp(1, available.max(1))
    }
}

/// Uniform dos computes (32 B: `struct Bloom` no WGSL).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct BloomUniform {
    /// `(limiar, knee, blend, raio)`.
    pub shape: [f32; 4],
    /// `(aplicar limiar, 0, 0, 0)`: 1 só no prefilter.
    pub flags: [u32; 4],
}

impl BloomUniform {
    /// Uniform do nível: `apply_threshold` liga o limiar suave (só no prefilter).
    #[must_use]
    pub fn new(plan: &BloomPlan, apply_threshold: bool) -> Self {
        Self {
            shape: [plan.threshold, plan.knee, plan.blend, plan.radius],
            flags: [u32::from(apply_threshold), 0, 0, 0],
        }
    }
}

/// Entradas do bloom.
pub struct BloomInputs<'a> {
    /// Cor HDR do frame (`Rgba16Float`, `TEXTURE_BINDING`, filtro linear), resolução da tela.
    pub color: &'a wgpu::TextureView,
}

/// Saídas do bloom.
pub struct BloomOutputs<'a> {
    /// Buffer de realce (`Rgba16Float`, `STORAGE_BINDING | TEXTURE_BINDING`), resolução da tela.
    /// Entra no tonemap como `c + bloom·intensity`.
    pub bloom: &'a wgpu::TextureView,
}

struct Level {
    view: wgpu::TextureView,
}

/// Uniform + bind group fixos de um passe (criados uma vez; `set_plan` só regrava o buffer).
struct UniformSlot {
    buffer: wgpu::Buffer,
    bind: wgpu::BindGroup,
}

/// Prensa de bloom: pirâmide, rascunhos do upsample, bind groups e os quatro pipelines. Não conhece
/// o frame graph.
pub struct BloomPass {
    device: wgpu::Device,
    plan: BloomPlan,
    width: u32,
    height: u32,
    levels: u32,
    storage_format: wgpu::TextureFormat,
    read_layout: wgpu::BindGroupLayout,
    final_layout: wgpu::BindGroupLayout,
    prefilter_pipeline: wgpu::ComputePipeline,
    down_pipeline: wgpu::ComputePipeline,
    up_pipeline: wgpu::ComputePipeline,
    final_pipeline: wgpu::ComputePipeline,
    sampler: wgpu::Sampler,
    /// Uniform do prefilter (primeiro passo).
    prefilter_uniform: UniformSlot,
    /// Uniforms do down dos níveis `1..levels`.
    down_uniforms: Vec<UniformSlot>,
    /// Uniforms do up dos níveis `levels−1..1` (o último passo é o `final`).
    up_uniforms: Vec<UniformSlot>,
    /// Uniform do up final.
    final_uniform: UniformSlot,
    /// Bind groups fixos: `lvl[i−1] → lvl[i]` (`i = 1..levels`).
    down_binds: Vec<wgpu::BindGroup>,
    /// Bind groups fixos do up: `scratch[level] → scratch[level−1]` com `lvl[level−1]` de mistura.
    up_binds: Vec<wgpu::BindGroup>,
    pyramid: Vec<Level>,
    /// Rascunhos do upsample: `scratch[i]` tem o tamanho de `pyramid[i]` (`0..levels−1`).
    scratch: Vec<Level>,
    /// Mantém as texturas vivas (os views sozinhos não são donos do recurso na API pública).
    _textures: Vec<wgpu::Texture>,
}

impl BloomPass {
    /// Cria pipelines, pirâmide, bind groups e uniforms para uma tela `width × height`. Trocar de
    /// tamanho exige um [`BloomPass`] novo.
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32, plan: BloomPlan) -> Self {
        assert!(width > 0 && height > 0, "bloom: tela vazia");
        let storage_format = bloom_storage_format(device.features());
        let intermediate_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.bloom.intermediario"),
            source: wgpu::ShaderSource::Wgsl(shader_source(storage_format).into()),
        });
        let output_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.bloom.saida"),
            source: wgpu::ShaderSource::Wgsl(shader_source(BLOOM_FORMAT).into()),
        });
        let compute = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.bloom.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<BloomUniform>() as u64),
                },
                count: None,
            }],
        });
        let texture = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let sampler_entry = wgpu::BindGroupLayoutEntry {
            binding: 1,
            visibility: compute,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
            count: None,
        };
        let storage = |format: wgpu::TextureFormat| wgpu::BindGroupLayoutEntry {
            binding: 2,
            visibility: compute,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let read_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.bloom.read"),
            entries: &[texture(0), sampler_entry, storage(storage_format)],
        });
        let up_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.bloom.up"),
            entries: &[texture(0), sampler_entry, storage(storage_format), texture(3)],
        });
        let final_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.bloom.final"),
            entries: &[texture(0), sampler_entry, storage(BLOOM_FORMAT)],
        });
        let pipeline = |label: &'static str, group: &wgpu::BindGroupLayout, module: &wgpu::ShaderModule, entry: &'static str| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: &[Some(&uniform_layout), Some(group)],
                immediate_size: 0,
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let prefilter_pipeline = pipeline("hestia.bloom.prefilter", &read_layout, &intermediate_module, "cs_prefilter");
        let down_pipeline = pipeline("hestia.bloom.down", &read_layout, &intermediate_module, "cs_down");
        let up_pipeline = pipeline("hestia.bloom.up", &up_layout, &intermediate_module, "cs_up");
        let final_pipeline = pipeline("hestia.bloom.final", &final_layout, &output_module, "cs_up_final");

        let levels = plan.levels(width, height);
        let mut textures = Vec::new();
        let mut pyramid = Vec::with_capacity(levels as usize);
        for level in 0..levels {
            let (w, h) = level_size(width, height, level);
            pyramid.push(Level {
                view: image(device, "hestia.bloom.pyramid", w, h, storage_format, &mut textures),
            });
        }
        let mut scratch = Vec::with_capacity(levels.saturating_sub(1) as usize);
        for level in 0..levels.saturating_sub(1) {
            let (w, h) = level_size(width, height, level);
            scratch.push(Level {
                view: image(device, "hestia.bloom.scratch", w, h, storage_format, &mut textures),
            });
        }

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.bloom"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let uniform = |label: &'static str, apply_threshold: bool| {
            let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some(label),
                contents: bytemuck::bytes_of(&BloomUniform::new(&plan, apply_threshold)),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout: &uniform_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            UniformSlot { buffer, bind }
        };
        let prefilter_uniform = uniform("hestia.bloom.prefilter.uniform", true);
        let mut down_uniforms = Vec::with_capacity(levels.saturating_sub(1) as usize);
        for _ in 1..levels {
            down_uniforms.push(uniform("hestia.bloom.down.uniform", false));
        }
        let mut up_uniforms = Vec::with_capacity(levels.saturating_sub(1) as usize);
        for _ in 1..levels {
            up_uniforms.push(uniform("hestia.bloom.up.uniform", false));
        }
        let final_uniform = uniform("hestia.bloom.final.uniform", false);

        let mut down_binds = Vec::with_capacity(levels.saturating_sub(1) as usize);
        for level in 1..levels as usize {
            down_binds.push(bind_read(
                device,
                &read_layout,
                &sampler,
                &pyramid[level - 1].view,
                &pyramid[level].view,
                "hestia.bloom.down",
            ));
        }
        let mut up_binds = Vec::with_capacity(levels.saturating_sub(1) as usize);
        for level in (1..levels as usize).rev() {
            let source = if level == levels as usize - 1 {
                &pyramid[level].view
            } else {
                &scratch[level].view
            };
            up_binds.push(device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.bloom.up"),
                layout: &up_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(source),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&scratch[level - 1].view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&pyramid[level - 1].view),
                    },
                ],
            }));
        }

        Self {
            device: device.clone(),
            plan,
            width,
            height,
            levels,
            storage_format,
            read_layout,
            final_layout,
            prefilter_pipeline,
            down_pipeline,
            up_pipeline,
            final_pipeline,
            sampler,
            prefilter_uniform,
            down_uniforms,
            up_uniforms,
            final_uniform,
            down_binds,
            up_binds,
            pyramid,
            scratch,
            _textures: textures,
        }
    }

    /// Plano com que o passe foi criado.
    #[must_use]
    pub fn plan(&self) -> BloomPlan {
        self.plan
    }

    /// Níveis efetivos da pirâmide (`min(plan.mips, metades até 1)`).
    #[must_use]
    pub fn levels(&self) -> u32 {
        self.levels
    }

    /// Tamanho da saída (o mesmo da entrada).
    #[must_use]
    pub fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    /// Formato efetivo das texturas intermediárias neste device ([`bloom_storage_format`]).
    #[must_use]
    pub fn storage_format(&self) -> wgpu::TextureFormat {
        self.storage_format
    }

    /// Regrava os uniforms com um plano novo (mesmo tamanho de tela); a pirâmide é mantida.
    pub fn set_plan(&self, queue: &wgpu::Queue, plan: BloomPlan) {
        write_uniform(queue, &self.prefilter_uniform.buffer, &plan, true);
        for slot in &self.down_uniforms {
            write_uniform(queue, &slot.buffer, &plan, false);
        }
        for slot in &self.up_uniforms {
            write_uniform(queue, &slot.buffer, &plan, false);
        }
        write_uniform(queue, &self.final_uniform.buffer, &plan, false);
    }

    /// Grava o prefilter, o down completo, o up encadeado e o up final no encoder.
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &BloomInputs<'_>, outputs: &BloomOutputs<'_>) {
        // Só estes dois bind groups dependem das views externas (entrada e saída).
        let prefilter_bind = bind_read(
            &self.device,
            &self.read_layout,
            &self.sampler,
            inputs.color,
            &self.pyramid[0].view,
            "hestia.bloom.prefilter",
        );
        dispatch(
            encoder,
            "bloom-prefilter",
            &self.prefilter_pipeline,
            &self.prefilter_uniform.bind,
            &prefilter_bind,
            level_size(self.width, self.height, 0),
        );

        for level in 1..self.levels as usize {
            let (w, h) = level_size(self.width, self.height, level as u32);
            dispatch(
                encoder,
                "bloom-down",
                &self.down_pipeline,
                &self.down_uniforms[level - 1].bind,
                &self.down_binds[level - 1],
                (w, h),
            );
        }

        // Up: do nível menor ao 0, misturando com o downsample do nível maior.
        let last = self.levels as usize - 1;
        for step in 0..last {
            let level = last - step;
            let (w, h) = level_size(self.width, self.height, level as u32 - 1);
            dispatch(
                encoder,
                "bloom-up",
                &self.up_pipeline,
                &self.up_uniforms[step].bind,
                &self.up_binds[step],
                (w, h),
            );
        }

        // Up final: nível 0 (metade) → resolução cheia, uma busca bilinear.
        let source = if last == 0 { &self.pyramid[0].view } else { &self.scratch[0].view };
        let final_bind = device_bind_final(&self.device, &self.final_layout, &self.sampler, source, outputs.bloom);
        dispatch(
            encoder,
            "bloom-up-final",
            &self.final_pipeline,
            &self.final_uniform.bind,
            &final_bind,
            (self.width, self.height),
        );
    }
}

/// Tamanho do nível `level` da pirâmide (o nível 0 tem metade da tela; mínimo 1 × 1).
#[must_use]
pub fn level_size(width: u32, height: u32, level: u32) -> (u32, u32) {
    let shift = level.saturating_add(1).min(31);
    ((width >> shift).max(1), (height >> shift).max(1))
}

fn write_uniform(queue: &wgpu::Queue, buffer: &wgpu::Buffer, plan: &BloomPlan, apply_threshold: bool) {
    let uniform = BloomUniform::new(plan, apply_threshold);
    queue.write_buffer(buffer, 0, bytemuck::bytes_of(&uniform));
}

fn bind_read(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    sampler: &wgpu::Sampler,
    source: &wgpu::TextureView,
    destination: &wgpu::TextureView,
    label: &str,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(source),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::Sampler(sampler),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::TextureView(destination),
            },
        ],
    })
}

fn device_bind_final(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    sampler: &wgpu::Sampler,
    source: &wgpu::TextureView,
    destination: &wgpu::TextureView,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("hestia.bloom.final"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(source),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::Sampler(sampler),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::TextureView(destination),
            },
        ],
    })
}

fn dispatch(
    encoder: &mut wgpu::CommandEncoder,
    label: &'static str,
    pipeline: &wgpu::ComputePipeline,
    uniform: &wgpu::BindGroup,
    bind: &wgpu::BindGroup,
    size: (u32, u32),
) {
    let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
        label: Some(label),
        timestamp_writes: None,
    });
    pass.set_pipeline(pipeline);
    pass.set_bind_group(0, uniform, &[]);
    pass.set_bind_group(1, bind, &[]);
    pass.dispatch_workgroups(size.0.div_ceil(BLOOM_LOCAL_SIZE), size.1.div_ceil(BLOOM_LOCAL_SIZE), 1);
}

fn image(device: &wgpu::Device, label: &str, width: u32, height: u32, format: wgpu::TextureFormat, keep: &mut Vec<wgpu::Texture>) -> wgpu::TextureView {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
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
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    keep.push(texture);
    view
}

#[cfg(test)]
mod tests {
    use super::*;
    use wgpu::Features;

    #[test]
    fn uniforme_tem_32_bytes_como_o_shader() {
        // spec: SPEC-POST-AA-LENTE §9.6 — `struct Bloom`: 2 × vec4 (32 B), mesmo layout de `BloomUniform`.
        assert_eq!(std::mem::size_of::<BloomUniform>(), 32);
    }

    #[test]
    fn niveis_sao_limitados_pela_metade_ate_1() {
        // 8×8: 8→4 (nível 0), 4→2 (1), 2→1 (2) ⇒ 3 níveis, mesmo pedindo 6.
        let plan = BloomPlan {
            mips: 6,
            ..BloomPlan::default()
        };
        assert_eq!(plan.levels(8, 8), 3);
        // 1920×1080: floor(log2 1920) = 10 níveis disponíveis; o pedido (6) manda.
        assert_eq!(plan.levels(1920, 1080), 6);
        // Tela 1×1 não tem metade: vale 1 nível de 1×1.
        assert_eq!(plan.levels(1, 1), 1);
        assert_eq!(level_size(8, 8, 0), (4, 4));
        assert_eq!(level_size(8, 8, 2), (1, 1));
        assert_eq!(level_size(8, 8, 9), (1, 1));
    }

    #[test]
    fn pesos_do_kernel_somam_um() {
        // spec: SPEC-POST-AA-LENTE §2.2 — 0,125 + 0,5 + 0,25 + 0,125 = 1.
        let sum = BLOOM_WEIGHT_CENTER + 4.0 * BLOOM_WEIGHT_CORNER + 4.0 * BLOOM_WEIGHT_AXIAL + 4.0 * BLOOM_WEIGHT_DIAGONAL;
        assert_eq!(sum, 1.0);
        assert_eq!(BLOOM_WEIGHT_CORNER, 0.125);
        assert_eq!(BLOOM_WEIGHT_AXIAL, 0.0625);
        assert_eq!(BLOOM_WEIGHT_DIAGONAL, 0.03125);
        // spec: SPEC-POST-AA-LENTE §2.3 — 4 buscas do tent a 0,25 cada somam 1.
        assert_eq!(4.0 * BLOOM_WEIGHT_TENT, 1.0);
    }

    #[test]
    fn formato_intermediario_cai_para_rgba16float_no_webgpu() {
        // spec: ficha W39 — `Rg11b10Ufloat` só se aceitar storage; no WebGPU ele não aceita.
        assert!(!format_supports_storage(BLOOM_COMPACT_FORMAT, Features::empty()));
        assert!(!format_supports_storage(BLOOM_COMPACT_FORMAT, Features::RG11B10UFLOAT_RENDERABLE));
        assert!(format_supports_storage(BLOOM_FORMAT, Features::empty()));
        assert_eq!(bloom_storage_format(Features::empty()), wgpu::TextureFormat::Rgba16Float);
        assert_eq!(bloom_storage_format(Features::RG11B10UFLOAT_RENDERABLE), wgpu::TextureFormat::Rgba16Float);
    }

    #[test]
    fn shader_troca_apenas_o_formato_da_intermediaria() {
        // O WGSL de saída continua `rgba16float`; o da intermediária pode virar `rg11b10ufloat`.
        assert_eq!(shader_source(BLOOM_FORMAT), BLOOM_SHADER);
        let compact = shader_source(BLOOM_COMPACT_FORMAT);
        assert!(compact.contains("texture_storage_2d<rg11b10ufloat, write>"));
        assert!(!compact.contains(STORAGE_FORMAT_TOKEN));
        assert_eq!(wgsl_storage_format(BLOOM_COMPACT_FORMAT), "rg11b10ufloat");
    }

    #[test]
    fn plano_do_projeto_usa_o_peso_da_grade() {
        let mut settings = render_core::settings::RenderSettings::default();
        settings.atmosphere.grade.bloom = 0.25;
        let plan = BloomPlan::from_settings(&settings);
        assert_eq!(plan.intensity, 0.25);
        // Os demais campos mantêm os padrões do módulo (limiar 0 = sem limiar, §2.5).
        assert_eq!(plan.threshold, 0.0);
        assert_eq!(plan.radius, 1.0);
        assert_eq!(plan.blend, 0.5);
        assert_eq!(plan.mips, BLOOM_MIPS_DEFAULT);
    }
}
