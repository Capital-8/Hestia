//! Ligação do GI por traço em tela (F5.1) e do denoiser do GI (F5.4) ao frame graph (W22b).
//!
//! Este módulo junta o traço isolado de `render-raster` (`GiTrace`), o denoiser de `render-post`
//! (`GiDenoise`) e as conversões de formato do GBuffer, sem ganhar nó em `PASS_ORDER`: o traço e o
//! pacote do GBuffer rodam dentro de `gi-trace`, o denoise dentro de `gi-denoise`, e a composição
//! aditiva da irradiância difusa roda dentro de `ambient-ibl-ssao` (como o GTAO). Os shaders novos
//! são `gi_pack.wgsl`, `gi_beauty.wgsl`, `gi_history.wgsl` e `gi_composite.wgsl`.
//!
//! ## Formatos
//! O GBuffer guarda profundidade em `Depth32Float` e materiais em `Rgba8Unorm`/`Rgba8UnormSrgb`;
//! o traço lê `texture_2d<f32>` e o denoiser espera `R32Float`/`R32Uint`/`Rgba16Float`. O compute
//! `cs_pack` converte uma vez, na resolução do traço (cheia, meia ou um quarto), e escolhe a amostra
//! representativa do bloco `fator × fator` (cluster dominante; o índice vai em `normal.a` para a
//! origem cheia do raio). Nenhum `write_texture` é feito em `Depth32Float`; a profundidade vira
//! `R32Float` por compute e a profundidade cheia alimenta o nível 0 do Hi-Z. O pacote escreve
//! **quatro** texturas de armazenamento — o teto de `wgpu::Limits::default()` — e só formatos
//! aceitos: `R32Float`, `R32Uint` e `Rgba16Float`.
//!
//! ## Resolução
//! `draft` não cria nada; `medium` (prévia “balanced”) roda o traço em **um quarto** de resolução,
//! `high` em **meia** e `ultra`/`capture` em resolução cheia. A composição faz o upscale bilateral
//! guiado pela profundidade do GBuffer. A decisão fica em [`crate::gi_plan`], pura e testável em CPU.
//!
//! ## Histórico
//! O histórico do traço (`hdr.history`) é mantido na resolução do traço. No primeiro quadro e no
//! reset (salto de câmera/corte de cena, a mesma regra do TAA) ele é inicializado com o HDR atual,
//! e ao fim do frame é atualizado com o HDR composto (direto + ambiente + GI). O histórico do
//! denoiser reinicia pelo uniform `reset`.
//!
//! ## Ruído e semente
//! A semente do traço muda a cada quadro (a mesma do `shaders-rt` quando há TAA, mais um contador
//! próprio desta ligação que reinicia com o histórico) — com semente fixa o ruído de 2 raios é
//! perfeitamente correlacionado entre quadros e a média temporal não converge. As amostras do traço
//! são limitadas por `GI_MAX_RADIANCE` (clamp/firefly) antes de entrar na média.
//!
//! ## Regra de ouro
//! Com o GI desligado (`draft` ou falha de dispositivo) nenhuma textura é alocada, nenhum passe roda
//! e a composição não existe: a imagem é bit a bit a de hoje.

use bytemuck::{Pod, Zeroable};
use render_post::denoise::{DenoiseCamera, DenoiseInputs, DenoiseOutputs, GiDenoise, GiDenoisePlan};
use render_raster::gi_trace::{GiCamera, GiInputs, GiOutputs, GiPlan, GiTrace, GI_HIZ_FORMAT, GI_OUTPUT_FORMAT};
use render_raster::gpu::texture_bytes_for;
use render_raster::{FrameTargets, GpuContext, HDR_FORMAT};

use crate::gi_plan::GiRunPlan;

/// Empacotamento do GBuffer para o traço e o denoiser (`cs_pack`).
pub const GI_PACK_WGSL: &str = include_str!("shaders/gi_pack.wgsl");
/// `beauty = radiância × albedo` para o denoiser (`cs_beauty`).
pub const GI_BEAUTY_WGSL: &str = include_str!("shaders/gi_beauty.wgsl");
/// Histórico do traço do quadro anterior (`cs_history`).
pub const GI_HISTORY_WGSL: &str = include_str!("shaders/gi_history.wgsl");
/// Composição aditiva da irradiância difusa no HDR (`vs_composite`/`fs_composite`).
pub const GI_COMPOSITE_WGSL: &str = include_str!("shaders/gi_composite.wgsl");

/// Lado do grupo de trabalho dos computes desta ligação (o mesmo do traço e do denoiser).
// spec: docs/render/GI-F5.1.md §Parâmetros — `GI_LOCAL_SIZE = 8` (estrutural, não é orçamento).
pub const GI_LINK_LOCAL_SIZE: u32 = 8;

/// Fator máximo do traço (`medium` = 4): limita o laço de amostras de `cs_pack`.
/// spec: ficha W29 §Objetivo — bloco do traço em 1/4 de resolução no preset `medium` (escolha nossa, 4).
pub const GI_PACK_MAX_SCALE: u32 = 4;
/// Tolerância relativa de profundidade bruta para duas amostras do bloco serem a mesma superfície.
/// spec: ficha W29 §Objetivo — amostra representativa por cluster dominante (escolha nossa, 0,02).
pub const GI_PACK_DEPTH_REL: f32 = 0.02;
/// Cosseno mínimo entre normais para duas amostras do bloco serem a mesma superfície (≈ 18°).
/// spec: ficha W29 §Objetivo — amostra representativa por cluster dominante (escolha nossa, 0,95).
pub const GI_PACK_NORMAL_COS: f32 = 0.95;

/// Semente do traço do quadro: mistura a base de quem chama (`rt_frame`) com o contador da ligação.
///
/// A base sozinha vale `1` quando não há TAA (prévia sem TAA, still), o que deixava o ruído de 2
/// raios idêntico em todos os quadros; o contador garante uma semente nova por quadro.
#[must_use]
pub const fn gi_seed(base: u32, frame: u32) -> u32 {
    let base = if base == 0 { 1 } else { base };
    base.wrapping_mul(0x9E37_79B1) ^ frame.wrapping_mul(0x85EB_CA77)
}

/// Próximo valor do contador de quadros da semente: reinicia em `1` com o histórico (`reset`) e
/// nunca volta a zero (zero é a semente "sem quadro", dos testes de CPU).
#[must_use]
pub const fn next_seed_frame(current: u32, reset: bool) -> u32 {
    if reset {
        1
    } else {
        let next = current.wrapping_add(1);
        if next == 0 {
            1
        } else {
            next
        }
    }
}

/// Uniform dos computes de tamanho (`sizes = (largura, altura, fator, 0)`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Pod, Zeroable)]
pub struct SizeUniform {
    pub sizes: [u32; 4],
}

/// Uniform da composição (`screen = (largura, altura, 1/largura, 1/altura)`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct CompositeUniform {
    pub screen: [f32; 4],
}

/// Textura com o view de leitura já criado (o view não é dono do recurso).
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

/// Ligação do GI: traço, denoiser, pacote do GBuffer e composição aditiva.
pub struct GiLink {
    device: wgpu::Device,
    width: u32,
    height: u32,
    trace_width: u32,
    trace_height: u32,
    scale: u32,
    rays: u32,
    /// Contador de quadros da semente do traço (reinicia com o histórico, `reset`).
    seed_frame: u32,
    trace: GiTrace,
    denoise: GiDenoise,
    raw: Image,
    beauty_in: Image,
    depth_pack: Image,
    normal_pack: Image,
    material_pack: Image,
    albedo_pack: Image,
    irradiance: Image,
    beauty_out: Image,
    history: Image,
    pack_pipeline: wgpu::ComputePipeline,
    pack_layout: wgpu::BindGroupLayout,
    pack_uniform: wgpu::Buffer,
    pack_uniform_bind: wgpu::BindGroup,
    beauty_pipeline: wgpu::ComputePipeline,
    beauty_layout: wgpu::BindGroupLayout,
    beauty_uniform: wgpu::Buffer,
    beauty_uniform_bind: wgpu::BindGroup,
    history_pipeline: wgpu::ComputePipeline,
    history_layout: wgpu::BindGroupLayout,
    history_uniform: wgpu::Buffer,
    history_uniform_bind: wgpu::BindGroup,
    composite_pipeline: wgpu::RenderPipeline,
    composite_layout: wgpu::BindGroupLayout,
    composite_uniform: wgpu::Buffer,
    uniform_bytes: u64,
}

impl GiLink {
    /// Cria o traço, o denoiser, as texturas e os pipelines do GI para `width × height`.
    ///
    /// `rays` é o número de raios por pixel do preset ([`crate::gi_plan::gi_rays`]).
    ///
    /// Devolve `Err` quando o dispositivo não comporta o pacote (quatro texturas de armazenamento
    /// por estágio) ou um dos shaders não valida; o frame graph então declara o nó como `NoOp` e
    /// mantém a imagem de hoje.
    ///
    /// # Errors
    /// Texto do limite ausente ou do primeiro shader inválido.
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32, plan: GiRunPlan, rays: u32) -> Result<Self, String> {
        assert!(width > 0 && height > 0, "gi_link: tela vazia");
        assert!(plan.enabled, "gi_link: criado com o GI desligado");
        if gpu.device.limits().max_storage_textures_per_shader_stage < 4 {
            return Err(format!(
                "gi_link: max_storage_textures_per_shader_stage = {}, precisa de 4",
                gpu.device.limits().max_storage_textures_per_shader_stage
            ));
        }
        // Formatos de armazenamento usados por esta ligação (o Hi-Z inclusive): se o adaptador não
        // os aceitar como `STORAGE_BINDING`, o nó fica `NoOp` em vez de falhar na criação do pipeline.
        for format in [
            GI_HIZ_FORMAT,
            GI_OUTPUT_FORMAT,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureFormat::R32Float,
            wgpu::TextureFormat::R32Uint,
        ] {
            let usages = gpu.adapter.get_texture_format_features(format).allowed_usages;
            if !usages.contains(wgpu::TextureUsages::STORAGE_BINDING) {
                return Err(format!("gi_link: {format:?} não aceita STORAGE_BINDING neste adaptador"));
            }
        }
        for (name, source) in [
            ("gi_pack", GI_PACK_WGSL),
            ("gi_beauty", GI_BEAUTY_WGSL),
            ("gi_history", GI_HISTORY_WGSL),
            ("gi_composite", GI_COMPOSITE_WGSL),
        ] {
            validate(name, source)?;
        }

        let scale = plan.scale();
        let trace_width = width.div_ceil(scale);
        let trace_height = height.div_ceil(scale);
        let trace = GiTrace::new_with_hiz(&gpu.device, trace_width, trace_height, GiPlan::with_rays(rays.max(1)), scale, width, height);
        let denoise = GiDenoise::new(&gpu.device, trace_width, trace_height, GiDenoisePlan::high());
        gpu.texture_bytes += trace.texture_bytes() + denoise.texture_bytes();
        gpu.buffer_bytes += trace.buffer_bytes() + denoise.buffer_bytes();

        let storage_sampled = wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING;
        let storage_sampled_copy = storage_sampled | wgpu::TextureUsages::COPY_SRC;
        let raw = Image::new(
            gpu,
            "hestia.gi.raw",
            wgpu::TextureFormat::Rgba16Float,
            trace_width,
            trace_height,
            storage_sampled_copy,
        );
        let beauty_in = Image::new(
            gpu,
            "hestia.gi.beauty.raw",
            wgpu::TextureFormat::Rgba16Float,
            trace_width,
            trace_height,
            storage_sampled,
        );
        let depth_pack = Image::new(
            gpu,
            "hestia.gi.depth",
            wgpu::TextureFormat::R32Float,
            trace_width,
            trace_height,
            storage_sampled_copy,
        );
        let normal_pack = Image::new(
            gpu,
            "hestia.gi.normal",
            wgpu::TextureFormat::Rgba16Float,
            trace_width,
            trace_height,
            storage_sampled_copy,
        );
        let material_pack = Image::new(
            gpu,
            "hestia.gi.material",
            wgpu::TextureFormat::R32Uint,
            trace_width,
            trace_height,
            storage_sampled_copy,
        );
        let albedo_pack = Image::new(
            gpu,
            "hestia.gi.albedo",
            wgpu::TextureFormat::Rgba16Float,
            trace_width,
            trace_height,
            storage_sampled_copy,
        );
        let irradiance = Image::new(
            gpu,
            "hestia.gi.irradiance",
            wgpu::TextureFormat::Rgba16Float,
            trace_width,
            trace_height,
            storage_sampled,
        );
        let beauty_out = Image::new(
            gpu,
            "hestia.gi.beauty",
            wgpu::TextureFormat::Rgba16Float,
            trace_width,
            trace_height,
            storage_sampled,
        );
        let history = Image::new(
            gpu,
            "hestia.gi.history",
            wgpu::TextureFormat::Rgba16Float,
            trace_width,
            trace_height,
            storage_sampled,
        );

        let compute = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.link.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SizeUniform>() as u64),
                },
                count: None,
            }],
        });
        let texture_entry = |binding: u32, visibility, sample_type, view_dimension| wgpu::BindGroupLayoutEntry {
            binding,
            visibility,
            ty: wgpu::BindingType::Texture {
                sample_type,
                view_dimension,
                multisampled: false,
            },
            count: None,
        };
        let storage_entry = |binding: u32, format| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let non_filterable = wgpu::TextureSampleType::Float { filterable: false };
        let pack_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.pack"),
            entries: &[
                texture_entry(0, compute, wgpu::TextureSampleType::Depth, wgpu::TextureViewDimension::D2),
                texture_entry(1, compute, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(2, compute, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(3, compute, non_filterable, wgpu::TextureViewDimension::D2),
                storage_entry(4, wgpu::TextureFormat::R32Float),
                storage_entry(5, wgpu::TextureFormat::Rgba16Float),
                storage_entry(6, wgpu::TextureFormat::R32Uint),
                storage_entry(7, wgpu::TextureFormat::Rgba16Float),
            ],
        });
        let beauty_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.beauty"),
            entries: &[
                texture_entry(0, compute, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(1, compute, non_filterable, wgpu::TextureViewDimension::D2),
                storage_entry(2, wgpu::TextureFormat::Rgba16Float),
            ],
        });
        let history_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.history"),
            entries: &[
                texture_entry(0, compute, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(1, compute, wgpu::TextureSampleType::Depth, wgpu::TextureViewDimension::D2),
                storage_entry(2, wgpu::TextureFormat::Rgba16Float),
            ],
        });
        let composite_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.composite"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<CompositeUniform>() as u64),
                    },
                    count: None,
                },
                texture_entry(1, wgpu::ShaderStages::FRAGMENT, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(2, wgpu::ShaderStages::FRAGMENT, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(3, wgpu::ShaderStages::FRAGMENT, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(4, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Depth, wgpu::TextureViewDimension::D2),
                texture_entry(5, wgpu::ShaderStages::FRAGMENT, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(6, wgpu::ShaderStages::FRAGMENT, non_filterable, wgpu::TextureViewDimension::D2),
                texture_entry(7, wgpu::ShaderStages::FRAGMENT, non_filterable, wgpu::TextureViewDimension::D2),
            ],
        });

        let pipeline_layout = |label: &'static str, layouts: &[&wgpu::BindGroupLayout]| {
            let options: Vec<Option<&wgpu::BindGroupLayout>> = layouts.iter().map(|layout| Some(*layout)).collect();
            gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: &options,
                immediate_size: 0,
            })
        };
        let compute_pipeline = |label: &'static str, module: &wgpu::ShaderModule, entry: &'static str, layout: &wgpu::PipelineLayout| {
            gpu.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(layout),
                module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let pack_module = shader_module(&gpu.device, "hestia.gi.pack", GI_PACK_WGSL);
        let beauty_module = shader_module(&gpu.device, "hestia.gi.beauty", GI_BEAUTY_WGSL);
        let history_module = shader_module(&gpu.device, "hestia.gi.history", GI_HISTORY_WGSL);
        let composite_module = shader_module(&gpu.device, "hestia.gi.composite", GI_COMPOSITE_WGSL);
        let pack_pipeline = compute_pipeline(
            "hestia.gi.pack",
            &pack_module,
            "cs_pack",
            &pipeline_layout("hestia.gi.pack", &[&uniform_layout, &pack_layout]),
        );
        let beauty_pipeline = compute_pipeline(
            "hestia.gi.beauty",
            &beauty_module,
            "cs_beauty",
            &pipeline_layout("hestia.gi.beauty", &[&uniform_layout, &beauty_layout]),
        );
        let history_pipeline = compute_pipeline(
            "hestia.gi.history",
            &history_module,
            "cs_history",
            &pipeline_layout("hestia.gi.history", &[&uniform_layout, &history_layout]),
        );
        let composite_pipeline = gpu.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.gi.composite"),
            layout: Some(&pipeline_layout("hestia.gi.composite", &[&composite_layout])),
            vertex: wgpu::VertexState {
                module: &composite_module,
                entry_point: Some("vs_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &composite_module,
                entry_point: Some("fs_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR_FORMAT,
                    blend: Some(additive_blend()),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let pack_uniform = size_uniform(&gpu.device, "hestia.gi.pack.uniform");
        let beauty_uniform = size_uniform(&gpu.device, "hestia.gi.beauty.uniform");
        let history_uniform = size_uniform(&gpu.device, "hestia.gi.history.uniform");
        let composite_uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.gi.composite.uniform"),
            size: std::mem::size_of::<CompositeUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let pack_uniform_bind = uniform_bind(&gpu.device, "hestia.gi.pack.uniform", &uniform_layout, &pack_uniform);
        let beauty_uniform_bind = uniform_bind(&gpu.device, "hestia.gi.beauty.uniform", &uniform_layout, &beauty_uniform);
        let history_uniform_bind = uniform_bind(&gpu.device, "hestia.gi.history.uniform", &uniform_layout, &history_uniform);
        let uniform_bytes = 4 * std::mem::size_of::<SizeUniform>() as u64;
        gpu.account_buffer(uniform_bytes);

        Ok(Self {
            device: gpu.device.clone(),
            width,
            height,
            trace_width,
            trace_height,
            scale,
            rays: rays.max(1),
            seed_frame: 0,
            trace,
            denoise,
            raw,
            beauty_in,
            depth_pack,
            normal_pack,
            material_pack,
            albedo_pack,
            irradiance,
            beauty_out,
            history,
            pack_pipeline,
            pack_layout,
            pack_uniform,
            pack_uniform_bind,
            beauty_pipeline,
            beauty_layout,
            beauty_uniform,
            beauty_uniform_bind,
            history_pipeline,
            history_layout,
            history_uniform,
            history_uniform_bind,
            composite_pipeline,
            composite_layout,
            composite_uniform,
            uniform_bytes,
        })
    }

    /// Chave do estado (redução + raios + tela), para recriar só quando o preset/tamanho muda.
    #[must_use]
    pub const fn key(&self) -> (u32, u32, u32, u32) {
        (self.scale, self.rays, self.width, self.height)
    }

    /// Resolução do traço (meia ou cheia).
    #[must_use]
    pub const fn trace_size(&self) -> (u32, u32) {
        (self.trace_width, self.trace_height)
    }

    /// Irradiância filtrada que a composição consome.
    #[must_use]
    pub fn irradiance_view(&self) -> &wgpu::TextureView {
        &self.irradiance.view
    }

    /// Bytes de textura/buffer desta ligação (inclui o traço e o denoiser internos).
    #[must_use]
    pub fn bytes(&self) -> u64 {
        self.texture_bytes() + self.uniform_bytes
    }

    /// Bytes de textura (o que precisa sair de `GpuContext::texture_bytes` ao descartar a ligação).
    #[must_use]
    pub fn texture_bytes_total(&self) -> u64 {
        self.texture_bytes()
    }

    fn texture_bytes(&self) -> u64 {
        let (w, h) = (self.trace_width, self.trace_height);
        let rgba = |w, h| texture_bytes_for(wgpu::TextureFormat::Rgba16Float, w, h);
        let our = rgba(w, h) // raw
            + rgba(w, h) // beauty_in
            + texture_bytes_for(wgpu::TextureFormat::R32Float, w, h) // depth
            + rgba(w, h) // normal
            + texture_bytes_for(wgpu::TextureFormat::R32Uint, w, h) // material
            + rgba(w, h) // albedo
            + rgba(w, h) // irradiance
            + rgba(w, h) // beauty_out
            + rgba(w, h); // history
        self.trace.texture_bytes() + self.denoise.texture_bytes() + our
    }

    /// Grava o pacote do GBuffer, o histórico inicial e o traço no encoder (`gi-trace`).
    ///
    /// `seed` é o contador de quadros de quem chama (a base do TAA); esta ligação o mistura com um
    /// contador próprio, de modo que a semente mude **a cada quadro** mesmo sem TAA (semente fixa =
    /// ruído de 2 raios perfeitamente correlacionado, que a média temporal não reduz) e reinicie com
    /// o histórico (o still continua determinístico).
    pub fn encode_trace(&mut self, encoder: &mut wgpu::CommandEncoder, queue: &wgpu::Queue, targets: &FrameTargets, camera: &GiCamera, seed: u32, reset: bool) {
        self.seed_frame = next_seed_frame(self.seed_frame, reset);
        self.trace.set_frame(queue, camera, gi_seed(seed, self.seed_frame));
        if reset {
            self.encode_history(encoder, queue, targets);
        }

        let pack = SizeUniform {
            sizes: [self.trace_width, self.trace_height, self.scale(), 0],
        };
        queue.write_buffer(&self.pack_uniform, 0, bytemuck::bytes_of(&pack));
        let pack_bind = self.pack_bind(targets);
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("gi-pack"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pack_pipeline);
            pass.set_bind_group(0, &self.pack_uniform_bind, &[]);
            pass.set_bind_group(1, &pack_bind, &[]);
            pass.dispatch_workgroups(self.trace_width.div_ceil(GI_LINK_LOCAL_SIZE), self.trace_height.div_ceil(GI_LINK_LOCAL_SIZE), 1);
        }

        self.trace.encode(
            encoder,
            &GiInputs {
                depth: &self.depth_pack.view,
                hiz_depth: &targets.gbuffer_depth_view,
                normal_rough: &self.normal_pack.view,
                history: &self.history.view,
            },
            &GiOutputs { radiance: &self.raw.view },
        );

        let beauty = SizeUniform {
            sizes: [self.trace_width, self.trace_height, 0, 0],
        };
        queue.write_buffer(&self.beauty_uniform, 0, bytemuck::bytes_of(&beauty));
        let beauty_bind = self.device_bind(
            &self.beauty_layout,
            &[entry(0, &self.raw.view), entry(1, &self.albedo_pack.view), entry(2, &self.beauty_in.view)],
        );
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("gi-beauty"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.beauty_pipeline);
            pass.set_bind_group(0, &self.beauty_uniform_bind, &[]);
            pass.set_bind_group(1, &beauty_bind, &[]);
            pass.dispatch_workgroups(self.trace_width.div_ceil(GI_LINK_LOCAL_SIZE), self.trace_height.div_ceil(GI_LINK_LOCAL_SIZE), 1);
        }
    }

    /// Grava o denoise temporal + à-trous + remodulação no encoder (`gi-denoise`).
    pub fn encode_denoise(&mut self, encoder: &mut wgpu::CommandEncoder, queue: &wgpu::Queue, camera: &DenoiseCamera, reset: bool) {
        self.denoise.set_frame(queue, camera, reset);
        self.denoise.encode(
            encoder,
            &DenoiseInputs {
                beauty: &self.beauty_in.texture,
                depth: &self.depth_pack.texture,
                normal: &self.normal_pack.texture,
                material: &self.material_pack.texture,
                albedo: &self.albedo_pack.texture,
            },
            &DenoiseOutputs {
                irradiance: &self.irradiance.view,
                beauty: &self.beauty_out.view,
            },
        );
    }

    /// Composição aditiva da irradiância difusa no HDR (`ambient-ibl-ssao`).
    pub fn encode_composite(&self, encoder: &mut wgpu::CommandEncoder, queue: &wgpu::Queue, targets: &FrameTargets) {
        let uniform = CompositeUniform {
            screen: [self.width as f32, self.height as f32, 1.0 / self.width as f32, 1.0 / self.height as f32],
        };
        queue.write_buffer(&self.composite_uniform, 0, bytemuck::bytes_of(&uniform));
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.composite"),
            layout: &self.composite_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.composite_uniform.as_entire_binding(),
                },
                entry(1, &self.irradiance.view),
                entry(2, &targets.gbuffer_albedo.view),
                entry(3, &targets.gbuffer_material.view),
                entry(4, &targets.gbuffer_depth_view),
                entry(5, &targets.gbuffer_normal_rough.view),
                entry(6, &self.depth_pack.view),
                entry(7, &self.normal_pack.view),
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("gi-composite"),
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
        pass.set_pipeline(&self.composite_pipeline);
        pass.set_bind_group(0, &bind, &[]);
        pass.draw(0..3, 0..1);
    }

    /// Atualiza o histórico do traço com o HDR do frame (`hdr` = direto no reset, composto no fim).
    ///
    /// A profundidade do GBuffer entra junto para o downsample descartar os texels de fundo (céu): o
    /// traço nunca resolve um raio no céu, e a radância do céu no bloco 4×4 de um texel de silhueta
    /// virava ponto branco no histórico.
    pub fn encode_history(&self, encoder: &mut wgpu::CommandEncoder, queue: &wgpu::Queue, targets: &FrameTargets) {
        let uniform = SizeUniform {
            sizes: [self.trace_width, self.trace_height, self.scale(), 0],
        };
        queue.write_buffer(&self.history_uniform, 0, bytemuck::bytes_of(&uniform));
        let bind = self.device_bind(
            &self.history_layout,
            &[entry(0, &targets.hdr.view), entry(1, &targets.gbuffer_depth_view), entry(2, &self.history.view)],
        );
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("gi-history"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.history_pipeline);
        pass.set_bind_group(0, &self.history_uniform_bind, &[]);
        pass.set_bind_group(1, &bind, &[]);
        pass.dispatch_workgroups(self.trace_width.div_ceil(GI_LINK_LOCAL_SIZE), self.trace_height.div_ceil(GI_LINK_LOCAL_SIZE), 1);
    }

    const fn scale(&self) -> u32 {
        self.scale
    }

    fn pack_bind(&self, targets: &FrameTargets) -> wgpu::BindGroup {
        self.device_bind(
            &self.pack_layout,
            &[
                entry(0, &targets.gbuffer_depth_view),
                entry(1, &targets.gbuffer_normal_rough.view),
                entry(2, &targets.gbuffer_material.view),
                entry(3, &targets.gbuffer_albedo.view),
                entry(4, &self.depth_pack.view),
                entry(5, &self.normal_pack.view),
                entry(6, &self.material_pack.view),
                entry(7, &self.albedo_pack.view),
            ],
        )
    }

    fn device_bind<'a>(&self, layout: &wgpu::BindGroupLayout, entries: &[wgpu::BindGroupEntry<'a>]) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.bind"),
            layout,
            entries,
        })
    }
}

/// Entrada de bind group que liga uma view de textura.
fn entry<'a>(binding: u32, view: &'a wgpu::TextureView) -> wgpu::BindGroupEntry<'a> {
    wgpu::BindGroupEntry {
        binding,
        resource: wgpu::BindingResource::TextureView(view),
    }
}

fn shader_module(device: &wgpu::Device, label: &'static str, source: &'static str) -> wgpu::ShaderModule {
    device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(source.into()),
    })
}

fn validate(name: &str, source: &str) -> Result<(), String> {
    let module = wgpu::naga::front::wgsl::parse_str(source).map_err(|error| format!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)))?;
    wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::empty())
        .validate(&module)
        .map(|_| ())
        .map_err(|error| format!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)))
}

fn size_uniform(device: &wgpu::Device, label: &'static str) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size: std::mem::size_of::<SizeUniform>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn uniform_bind(device: &wgpu::Device, label: &'static str, layout: &wgpu::BindGroupLayout, buffer: &wgpu::Buffer) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: buffer.as_entire_binding(),
        }],
    })
}

fn additive_blend() -> wgpu::BlendState {
    wgpu::BlendState {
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
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constantes_do_pacote_batem_com_o_wgsl() {
        assert_eq!(wgsl_const_f32(GI_PACK_WGSL, "PACK_DEPTH_REL"), GI_PACK_DEPTH_REL);
        assert_eq!(wgsl_const_f32(GI_PACK_WGSL, "PACK_NORMAL_COS"), GI_PACK_NORMAL_COS);
        assert_eq!(wgsl_const_u32(GI_PACK_WGSL, "PACK_MAX_SCALE"), GI_PACK_MAX_SCALE);
        // Literais da ficha/da escolha: a distância separa 1 m de 10 m (relativa 0,9) e a normal
        // aceita até ≈ 18° (cos 0,95) entre amostras do mesmo bloco.
        assert_eq!((GI_PACK_DEPTH_REL, GI_PACK_NORMAL_COS, GI_PACK_MAX_SCALE), (0.02, 0.95, 4));
    }

    #[test]
    fn pacote_escolhe_a_amostra_dominante_numa_borda_com_um_e_dez_metros() {
        // Near 0,1 (reverse-Z): 1 m → bruto 0,1; 10 m → 0,01. Normais +z (parede) e +x (quina).
        let perto = 0.1_f32;
        let longe = 0.01_f32;
        let z = [0.0_f32, 0.0, 1.0];
        let x = [1.0_f32, 0.0, 0.0];
        // Bloco 2 × 2 com uma amostra a 1 m e três a 10 m: vence o cluster de 10 m (índice 1).
        let raws = [perto, longe, longe, longe];
        let normals = [z, z, z, z];
        assert_eq!(representative_sample(&raws, &normals), 1);
        assert_eq!(raws[representative_sample(&raws, &normals)], 0.01);
        // Bloco com maioria de céu e uma amostra de geometria: o pacote NUNCA escolhe céu (o céu não
        // recebe GI); a geometria fica no índice 3.
        let raws = [0.0, 0.0, 0.0, perto];
        let normals = [[0.0; 3], [0.0; 3], [0.0; 3], z];
        assert_eq!(representative_sample(&raws, &normals), 3);
        // Empate de profundidade: vence a superfície mais próxima e, no mesmo bruto, o menor índice.
        let raws = [perto, perto, longe, longe];
        assert_eq!(representative_sample(&raws, &normals_of(&[z, z, z, z])), 0);
        let raws = [longe, longe, perto, perto];
        assert_eq!(representative_sample(&raws, &normals_of(&[z, z, z, z])), 2);
        // Mesma profundidade, normais opostas (quina): cada par é um cluster; empate → menor índice.
        let raws = [perto; 4];
        let normals = [z, z, x, x];
        assert_eq!(representative_sample(&raws, &normals), 0);
        // Cluster dominante de 3 amostras: duas na parede a 10 m (+z) e uma no piso a 10 m (+y), mais
        // uma amostra a 1 m (+z). O cluster maior é a parede; entre as duas de 10 m +z, menor índice 1.
        let y = [0.0_f32, 1.0, 0.0];
        let raws = [perto, longe, longe, longe];
        let normals = [z, z, y, z];
        assert_eq!(representative_sample(&raws, &normals), 1);
    }

    fn normals_of(normals: &[[f32; 3]; 4]) -> [[f32; 3]; 4] {
        *normals
    }

    /// Espelho em CPU de `cs_pack` (escolha da amostra representativa do bloco).
    fn representative_sample(raws: &[f32], normals: &[[f32; 3]]) -> usize {
        let same = |a: usize, b: usize| {
            if (raws[a] > 0.0) != (raws[b] > 0.0) {
                return false;
            }
            if raws[a] <= 0.0 {
                return true;
            }
            let rel = (raws[a] - raws[b]).abs() / raws[a].max(raws[b]);
            if rel > GI_PACK_DEPTH_REL {
                return false;
            }
            let dot = normals[a][0] * normals[b][0] + normals[a][1] * normals[b][1] + normals[a][2] * normals[b][2];
            dot >= GI_PACK_NORMAL_COS
        };
        let mut best = 0;
        let mut best_score = 0;
        let mut found = false;
        for i in 0..raws.len() {
            if raws[i] <= 0.0 {
                continue;
            }
            let score = (0..raws.len()).filter(|&j| same(i, j)).count();
            let better = score > best_score || (found && score == best_score && (raws[i] > raws[best] || (raws[i] == raws[best] && i < best)));
            if !found || better {
                best = i;
                best_score = score;
                found = true;
            }
        }
        best
    }

    fn wgsl_const_f32(source: &str, name: &str) -> f32 {
        let prefix = format!("const {name}: f32 = ");
        source
            .lines()
            .find_map(|line| line.strip_prefix(&prefix))
            .unwrap_or_else(|| panic!("const {name} ausente no WGSL"))
            .trim_end_matches(';')
            .parse()
            .expect("literal f32")
    }

    fn wgsl_const_u32(source: &str, name: &str) -> u32 {
        let prefix = format!("const {name}: u32 = ");
        source
            .lines()
            .find_map(|line| line.strip_prefix(&prefix))
            .unwrap_or_else(|| panic!("const {name} ausente no WGSL"))
            .trim_end_matches(';')
            .trim_end_matches('u')
            .parse()
            .expect("literal u32")
    }

    #[test]
    fn uniformes_tem_16_bytes() {
        assert_eq!(std::mem::size_of::<SizeUniform>(), 16);
        assert_eq!(std::mem::size_of::<CompositeUniform>(), 16);
    }

    #[test]
    fn semente_do_traco_muda_por_quadro_e_reinicia_com_o_historico() {
        // Progressão do contador: 0 → 1 → 2 → 3; reset volta a 1; nunca zero.
        assert_eq!(next_seed_frame(0, false), 1);
        assert_eq!(next_seed_frame(1, false), 2);
        assert_eq!(next_seed_frame(3, true), 1);
        assert_eq!(next_seed_frame(u32::MAX, false), 1);
        // Sem TAA a base é sempre 1 (era o caso da semente fixa): a semente ainda muda por quadro.
        let mut vistas = Vec::new();
        let mut frame = 0;
        for _ in 0..64 {
            frame = next_seed_frame(frame, false);
            vistas.push(gi_seed(1, frame));
        }
        for (i, a) in vistas.iter().enumerate() {
            for b in &vistas[i + 1..] {
                assert_ne!(a, b, "semente repetida: {a:#010x}");
            }
        }
        // Literal: gi_seed(1, 1) = 0x9E3779B1 ^ 0x85EBCA77 = 0x1BDCB3C6.
        assert_eq!(gi_seed(1, 1), 0x1BDC_B3C6);
        // A base 0 é tratada como 1 (o contador de quem chama nunca é zero em produção).
        assert_eq!(gi_seed(0, 1), gi_seed(1, 1));
        // 3 execuções do mesmo caso dão a mesma sequência (determinismo).
        for _ in 0..3 {
            let mut frame = 0;
            let mut seq = Vec::new();
            for _ in 0..8 {
                frame = next_seed_frame(frame, false);
                seq.push(gi_seed(9, frame));
            }
            assert_eq!(
                seq,
                [
                    gi_seed(9, 1),
                    gi_seed(9, 2),
                    gi_seed(9, 3),
                    gi_seed(9, 4),
                    gi_seed(9, 5),
                    gi_seed(9, 6),
                    gi_seed(9, 7),
                    gi_seed(9, 8)
                ]
            );
        }
    }

    #[test]
    fn formatos_de_armazenamento_sao_aceitos_pelo_wgpu() {
        // Lista normativa do wgpu/WebGPU para `STORAGE_BINDING`: `R32*` e `Rgba8/16/32`, mais os
        // `Rgba8*` normalizados. `Rg32Float` e `Depth32Float` NÃO entram; o Hi-Z do traço usa
        // `Rgba32Float` por isso.
        let aceitos = [
            wgpu::TextureFormat::R32Float,
            wgpu::TextureFormat::R32Uint,
            wgpu::TextureFormat::R32Sint,
            wgpu::TextureFormat::Rgba8Unorm,
            wgpu::TextureFormat::Rgba8Snorm,
            wgpu::TextureFormat::Rgba8Uint,
            wgpu::TextureFormat::Rgba8Sint,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureFormat::Rgba16Uint,
            wgpu::TextureFormat::Rgba16Sint,
            wgpu::TextureFormat::Rgba32Float,
            wgpu::TextureFormat::Rgba32Uint,
            wgpu::TextureFormat::Rgba32Sint,
        ];
        // Os formatos que esta ligação escreve como `STORAGE_BINDING` (quatro no `gi_pack`, um no
        // `gi_beauty` e um no `gi_history`; o `gi-denoise` usa `Rgba16Float`).
        let usados = [wgpu::TextureFormat::R32Float, wgpu::TextureFormat::R32Uint, wgpu::TextureFormat::Rgba16Float];
        for format in usados {
            assert!(aceitos.contains(&format), "{format:?} não é formato de armazenamento");
        }
        assert!(!aceitos.contains(&wgpu::TextureFormat::Rg32Float), "Rg32Float não é armazenamento");
        assert!(!aceitos.contains(&wgpu::TextureFormat::Depth32Float), "Depth32Float não é armazenamento");
        assert!(!aceitos.contains(&render_raster::GBUFFER_DEPTH_FORMAT));
        // A profundidade que vai por `write_texture`/cópia nunca é armazenamento; o pacote a
        // converte para `R32Float` por compute.
        assert_eq!(
            wgpu::TextureFormat::Depth32Float,
            render_raster::GBUFFER_DEPTH_FORMAT,
            "o GBuffer precisa continuar em Depth32Float (reverse-Z)"
        );
    }

    #[test]
    fn shaders_do_gi_parseiam_e_validam_na_cpu() {
        for (name, source) in [
            ("gi_pack", GI_PACK_WGSL),
            ("gi_beauty", GI_BEAUTY_WGSL),
            ("gi_history", GI_HISTORY_WGSL),
            ("gi_composite", GI_COMPOSITE_WGSL),
        ] {
            validate(name, source).unwrap_or_else(|error| panic!("{error}"));
        }
    }

    #[test]
    fn nenhum_shader_usa_mais_de_quatro_storage_textures_por_estagio() {
        // O teto de `wgpu::Limits::default()`; o `gi_pack` usa exatamente 4.
        assert_eq!(wgpu::Limits::default().max_storage_textures_per_shader_stage, 4);
        assert_eq!(storage_textures(GI_PACK_WGSL), 4);
        assert_eq!(storage_textures(GI_BEAUTY_WGSL), 1);
        assert_eq!(storage_textures(GI_HISTORY_WGSL), 1);
        assert_eq!(storage_textures(GI_COMPOSITE_WGSL), 0);
    }

    fn storage_textures(source: &str) -> usize {
        source.matches("texture_storage_2d<").count()
    }

    fn gpu() -> Option<GpuContext> {
        match GpuContext::new_blocking() {
            Ok(gpu) => Some(gpu),
            Err(error) => {
                eprintln!("teste de GPU do GI pulado: {error}");
                None
            }
        }
    }

    /// GPU (ignorado): o pacote do GBuffer converte profundidade, normal, material e albedo com os
    /// valores literais da CPU (a `Rgba8UnormSrgb` decodifica pela EOTF exata).
    #[test]
    #[ignore = "gpu: roda só na validação de qualidade"]
    fn pacote_do_gbuffer_bate_com_os_literais_em_cpu() {
        use render_raster::readback::{f16_to_f32, fill_depth_texture, read_texture};

        const SIDE: u32 = 4;
        const NEAR: f32 = 0.1;
        const Z: f32 = 5.0;
        let Some(mut gpu) = gpu() else { return };
        let targets = FrameTargets::new(&mut gpu, SIDE, SIDE);
        let count = (SIDE * SIDE) as usize;
        fill_depth_texture(&gpu, &targets.gbuffer_depth, &vec![NEAR / Z; count]);
        // Normal de mundo (0, 0, 1) em f16 (Rgba16Float).
        let normal: Vec<[u16; 4]> = vec![[0x0000, 0x0000, 0x3c00, 0x0000]; count];
        gpu.queue.write_texture(
            targets.gbuffer_normal_rough.texture.as_image_copy(),
            bytemuck::cast_slice(&normal),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SIDE * 8),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );
        // Material: metalness 128/255, specular 64/255, shading 0, flags 255/255.
        let material: Vec<[u8; 4]> = vec![[128, 64, 0, 255]; count];
        gpu.queue.write_texture(
            targets.gbuffer_material.texture.as_image_copy(),
            bytemuck::cast_slice(&material),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SIDE * 4),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );
        // Albedo sRGB 128 (cinza médio).
        let albedo: Vec<[u8; 4]> = vec![[128, 128, 128, 255]; count];
        gpu.queue.write_texture(
            targets.gbuffer_albedo.texture.as_image_copy(),
            bytemuck::cast_slice(&albedo),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SIDE * 4),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );

        let plan = GiRunPlan { enabled: true, scale: 1 };
        let mut link = GiLink::new(&mut gpu, SIDE, SIDE, plan, 2).expect("ligação do GI");
        let identity = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]];
        let camera = GiCamera {
            view_proj: identity,
            inv_view_proj: identity,
            prev_view_proj: identity,
            jitter: [0.0, 0.0],
            near: NEAR,
        };
        let mut encoder = gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.gi.link") });
        link.encode_trace(&mut encoder, &gpu.queue, &targets, &camera, 1, true);
        gpu.queue.submit(Some(encoder.finish()));

        let depth = read_texture(&gpu, &link.depth_pack.texture, SIDE, SIDE).expect("leitura da profundidade");
        let depth0 = f32::from_le_bytes([depth[0], depth[1], depth[2], depth[3]]);
        assert!((depth0 - NEAR / Z).abs() < 1e-6, "profundidade = {depth0}");

        let material = read_texture(&gpu, &link.material_pack.texture, SIDE, SIDE).expect("leitura do material");
        let key = u32::from_le_bytes([material[0], material[1], material[2], material[3]]);
        // Literais: 128 | (64 << 8) | (0 << 16) | (255 << 24).
        assert_eq!(key, 0xff00_4080, "material = {key:#010x}");

        let albedo = read_texture(&gpu, &link.albedo_pack.texture, SIDE, SIDE).expect("leitura do albedo");
        let linear = f16_to_f32(u16::from_le_bytes([albedo[0], albedo[1]]));
        // EOTF sRGB exata de 128/255: ((c + 0,055)/1,055)^2,4 = 0,21586053…
        let c = 128.0_f32 / 255.0;
        let expected = ((c + 0.055) / 1.055).powf(2.4);
        assert!((linear - expected).abs() < 2e-3, "albedo linear = {linear}, esperado {expected}");
    }
}
