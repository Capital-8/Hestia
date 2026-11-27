//! GTAO da F2.5 e a luz hemisférica do ambiente (`PLANO-F2 §2.5`, `SPEC-GI-RT-SOMBRAS §6.1`).
//!
//! Três passes de tela cheia rodam dentro do nó `ambient-ibl-ssao` (a ordem de `PASS_ORDER` e do
//! JSON não muda): `gtao` (meia resolução, D fatias × 4 passos), `blur` (bilateral 4×4) e `upsample`
//! (2×2 até a resolução cheia). O resultado é `ao_full` (`Rgba16Float`: `rgb` = bent normal, `a` = AO),
//! que o `fs_ambient` lê no grupo 2. O AO nunca fica desligado: o plano só escolhe a resolução e o
//! número de direções (`QualityPlan.ao`).
//!
//! Luz hemisférica provisória: os coeficientes SH9 do gradiente do céu (`ao_cpu::sh9_sky_coefficients`)
//! sobem como uniform e são recalculados só quando o céu muda.

use bytemuck::{Pod, Zeroable};
use render_core::AoPlan;

use crate::ao_cpu::sh9_sky_coefficients;
use crate::gbuffer::ColorTarget;
use crate::gpu::GpuContext;
use crate::params::{AO_FALLOFF_FRACTION, AO_RADIUS_M, AO_RADIUS_MAX_PX, SKY_SH_COUNT};
use crate::pipeline::{RasterPipelines, SkyShUniform};

/// Shader do GTAO, do filtro e do upsample (`shaders/ao.wgsl`).
pub const AO_SHADER: &str = include_str!("shaders/ao.wgsl");
/// Formato dos alvos de AO: `rgb` = bent normal, `a` = ambient occlusion.
pub const AO_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// Uniform dos passes de AO (48 B). Os campos são lidos em `ao.wgsl` como `AoParams`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct AoUniform {
    /// `(raio m, fração do falloff, foco em pixels cheios, teto do raio em pixels)`.
    pub geom: [f32; 4],
    /// `(direções, passos por lado, escala para a resolução cheia (1 ou 2), 0)`.
    pub counts: [u32; 4],
    /// `(largura, altura) da textura de AO; (0, 0)`.
    pub sizes: [u32; 4],
}

/// O que o passe de AO fez neste frame (vai para as estatísticas do frame).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AoRun {
    /// Sempre `true`: o AO não se desliga; só varia a resolução e as direções.
    pub executed: bool,
    pub half_resolution: bool,
    pub directions: u32,
    pub steps: u32,
    /// Resolução da textura de AO antes do upsample (meia ou cheia).
    pub width: u32,
    pub height: u32,
}

/// Alvos que dependem do tamanho do frame e do plano (meia resolução ou não).
struct AoTargets {
    key: (bool, u32, u32),
    raw: ColorTarget,
    blurred: ColorTarget,
    full: ColorTarget,
    /// Entrada `ao_input` = `blurred` (passes `gtao`, que não a lê, e `upsample`).
    bind_blurred_input: wgpu::BindGroup,
    /// Entrada `ao_input` = `raw` (passe `blur`).
    bind_raw_input: wgpu::BindGroup,
    /// Grupo 2 do `fs_ambient`: SH9 do céu e `ao_full`.
    ambient: wgpu::BindGroup,
}

/// Passe de AO (GTAO + filtro + upsample) e o SH9 do céu.
pub struct AoPass {
    gtao: wgpu::RenderPipeline,
    blur: wgpu::RenderPipeline,
    upsample: wgpu::RenderPipeline,
    input_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    sky_sh: wgpu::Buffer,
    sky_key: Option<[u32; 6]>,
    /// W21: IBL neutro (1×1, zero) enquanto o frame graph não publica o mapa pré-filtrado.
    _neutral_ibl: wgpu::Texture,
    neutral_ibl_view: wgpu::TextureView,
    targets: Option<AoTargets>,
    run: Option<AoRun>,
}

impl AoPass {
    /// Cria pipelines e buffers. Os alvos nascem no primeiro [`AoPass::prepare`].
    #[must_use]
    pub fn new(gpu: &mut GpuContext, pipelines: &RasterPipelines) -> Self {
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.ao"),
            source: wgpu::ShaderSource::Wgsl(AO_SHADER.into()),
        });
        let input_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.ao.input"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<AoUniform>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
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
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.ao.layout"),
            bind_group_layouts: &[Some(&pipelines.frame_layout), Some(&pipelines.textures_layout), Some(&input_layout)],
            immediate_size: 0,
        });
        let pipeline = |label: &'static str, entry: &'static str| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &module,
                    entry_point: Some("vs_ao"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &module,
                    entry_point: Some(entry),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: AO_FORMAT,
                        blend: None,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let gtao = pipeline("hestia.ao.gtao", "fs_gtao");
        let blur = pipeline("hestia.ao.blur", "fs_ao_blur");
        let upsample = pipeline("hestia.ao.upsample", "fs_ao_upsample");

        let uniform_size = std::mem::size_of::<AoUniform>() as u64;
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ao.uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sky_size = std::mem::size_of::<SkyShUniform>() as u64;
        let sky_sh = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.ambient.sh9"),
            size: sky_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        gpu.account_buffer(uniform_size + sky_size);
        let neutral_ibl = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.ambient.ibl.neutral"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let neutral_ibl_view = neutral_ibl.create_view(&wgpu::TextureViewDescriptor::default());
        gpu.account_buffer(8);
        Self {
            gtao,
            blur,
            upsample,
            input_layout,
            uniform,
            sky_sh,
            sky_key: None,
            _neutral_ibl: neutral_ibl,
            neutral_ibl_view,
            targets: None,
            run: None,
        }
    }

    /// Recalcula o SH9 do céu quando `zenith`/`horizon` mudam (bits exatos da chave). Sem mudança, nada sobe.
    pub fn update_sky(&mut self, queue: &wgpu::Queue, zenith: [f32; 3], horizon: [f32; 3]) {
        let key = [zenith[0], zenith[1], zenith[2], horizon[0], horizon[1], horizon[2]].map(f32::to_bits);
        if self.sky_key == Some(key) {
            return;
        }
        let coefficients = sh9_sky_coefficients(zenith, horizon);
        let mut uniform: SkyShUniform = [[0.0; 4]; SKY_SH_COUNT];
        for (slot, value) in uniform.iter_mut().zip(coefficients.iter()) {
            *slot = [value[0], value[1], value[2], 0.0];
        }
        queue.write_buffer(&self.sky_sh, 0, bytemuck::bytes_of(&uniform));
        self.sky_key = Some(key);
    }

    /// Prepara o frame: alvos para `(plano, resolução)`, uniform do AO e o registro do passe.
    ///
    /// `focal_px` é `(altura/2) / tan(fovY/2)`: converte o raio do mundo em pixels.
    pub fn prepare(&mut self, gpu: &mut GpuContext, pipelines: &RasterPipelines, plan: AoPlan, width: u32, height: u32, focal_px: f32) -> AoRun {
        self.prepare_rotated(gpu, pipelines, plan, width, height, focal_px, 0)
    }

    /// Como [`Self::prepare`], com a rotação da fatia do GTAO (W62): `0` mantém o padrão 4×4 da
    /// prévia e cada amostra da captura usa um índice diferente; a média em LDR converge o AO.
    #[allow(clippy::too_many_arguments)]
    pub fn prepare_rotated(
        &mut self,
        gpu: &mut GpuContext,
        pipelines: &RasterPipelines,
        plan: AoPlan,
        width: u32,
        height: u32,
        focal_px: f32,
        rotation: u32,
    ) -> AoRun {
        let half = plan.half_resolution;
        let (ao_width, ao_height, scale) = if half {
            (width.div_ceil(2), height.div_ceil(2), 2)
        } else {
            (width, height, 1)
        };
        let key = (half, width, height);
        if self.targets.as_ref().map(|targets| targets.key) != Some(key) {
            self.targets = Some(self.build_targets(gpu, pipelines, key, (ao_width, ao_height)));
        }
        let uniform = AoUniform {
            geom: [AO_RADIUS_M, AO_FALLOFF_FRACTION, focal_px, AO_RADIUS_MAX_PX],
            // W62: `w` é a rotação da fatia por amostra (0 = prévia, padrão 4×4 de sempre).
            counts: [plan.directions, plan.steps, scale, rotation],
            sizes: [ao_width, ao_height, 0, 0],
        };
        gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        let run = AoRun {
            executed: true,
            half_resolution: half,
            directions: plan.directions,
            steps: plan.steps,
            width: ao_width,
            height: ao_height,
        };
        self.run = Some(run);
        run
    }

    /// Grava os três passes do AO no encoder (depois de `prepare`).
    pub fn record(&self, encoder: &mut wgpu::CommandEncoder, frame: &wgpu::BindGroup, textures: &wgpu::BindGroup) {
        let Some(targets) = self.targets.as_ref() else {
            return;
        };
        let steps = [
            ("ao-gtao", &self.gtao, &targets.raw, &targets.bind_blurred_input),
            ("ao-blur", &self.blur, &targets.blurred, &targets.bind_raw_input),
            ("ao-upsample", &self.upsample, &targets.full, &targets.bind_blurred_input),
        ];
        for (label, pipeline, target, input) in steps {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some(label),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &target.view,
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
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, frame, &[]);
            pass.set_bind_group(1, textures, &[]);
            pass.set_bind_group(2, input, &[]);
            pass.draw(0..3, 0..1);
        }
    }

    /// Grupo 2 do `fs_ambient` (SH9 + `ao_full`). Válido depois de `prepare`.
    #[must_use]
    pub fn ambient_bind_group(&self) -> Option<&wgpu::BindGroup> {
        self.targets.as_ref().map(|targets| &targets.ambient)
    }

    /// Buffer uniform com os coeficientes SH9 do céu (usado pelo fallback fora do volume DDGI).
    #[must_use]
    pub fn sky_sh_buffer(&self) -> &wgpu::Buffer {
        &self.sky_sh
    }

    /// View do `ao_full` em resolução cheia (`rgb` = bent normal, `a` = AO). Válido depois de `prepare`.
    #[must_use]
    pub fn ao_full_view(&self) -> Option<&wgpu::TextureView> {
        self.targets.as_ref().map(|targets| &targets.full.view)
    }

    /// Último registro de `prepare` (para as estatísticas do frame).
    #[must_use]
    pub fn last_run(&self) -> Option<AoRun> {
        self.run
    }

    /// Bytes de textura do AO (meia ou cheia resolução, mais o `ao_full`).
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        self.targets.as_ref().map_or(0, |targets| {
            [&targets.raw, &targets.blurred, &targets.full]
                .iter()
                .map(|target| crate::gpu::texture_bytes_for(target.format, target.width, target.height))
                .sum()
        })
    }

    fn build_targets(&self, gpu: &mut GpuContext, pipelines: &RasterPipelines, key: (bool, u32, u32), ao_size: (u32, u32)) -> AoTargets {
        let usage = wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING;
        let (ao_width, ao_height) = ao_size;
        let raw = ColorTarget::new(gpu, "ao.raw", AO_FORMAT, ao_width, ao_height, usage);
        let blurred = ColorTarget::new(gpu, "ao.blurred", AO_FORMAT, ao_width, ao_height, usage);
        let full = ColorTarget::new(gpu, "ao.full", AO_FORMAT, key.1, key.2, usage);
        let device = &gpu.device;
        let input_bind = |label: &str, view: &wgpu::TextureView| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout: &self.input_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: self.uniform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(view),
                    },
                ],
            })
        };
        let bind_blurred_input = input_bind("hestia.ao.input.blurred", &blurred.view);
        let bind_raw_input = input_bind("hestia.ao.input.raw", &raw.view);
        let ambient = ambient_bind_group(
            device,
            &pipelines.ambient_sample_layout,
            &self.sky_sh,
            &full.view,
            &self.neutral_ibl_view,
            &self.neutral_ibl_view,
            &pipelines.ibl_sampler,
        );
        AoTargets {
            key,
            raw,
            blurred,
            full,
            bind_blurred_input,
            bind_raw_input,
            ambient,
        }
    }

    /// W21: publica o IBL do céu no grupo 2 do `fs_ambient` (mapa pré-filtrado + LUT + sampler).
    ///
    /// Reconstrói o bind group só quando o chamador decide (mudou a chave do céu ou o frame graph
    /// redimensionou); com o IBL desligado, [`Self::clear_ibl`] volta ao 1×1 neutro.
    pub fn set_ibl(&mut self, device: &wgpu::Device, pipelines: &RasterPipelines, prefiltered: &wgpu::TextureView, lut: &wgpu::TextureView) {
        let Some(targets) = self.targets.as_mut() else {
            return;
        };
        targets.ambient = ambient_bind_group(
            device,
            &pipelines.ambient_sample_layout,
            &self.sky_sh,
            &targets.full.view,
            prefiltered,
            lut,
            &pipelines.ibl_sampler,
        );
    }

    /// W21: caminho neutro do IBL (preset `draft`): o grupo 2 aponta para o 1×1 zero.
    pub fn clear_ibl(&mut self, device: &wgpu::Device, pipelines: &RasterPipelines) {
        let Some(targets) = self.targets.as_mut() else {
            return;
        };
        targets.ambient = ambient_bind_group(
            device,
            &pipelines.ambient_sample_layout,
            &self.sky_sh,
            &targets.full.view,
            &self.neutral_ibl_view,
            &self.neutral_ibl_view,
            &pipelines.ibl_sampler,
        );
    }
}

/// Grupo 2 do `fs_ambient`: SH9 (binding 2), AO/bent normal (binding 3) e o IBL do céu
/// (bindings 6-8, W21). O 1×1 zero é o caminho neutro do preset `draft`.
fn ambient_bind_group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    sky_sh: &wgpu::Buffer,
    ao_full: &wgpu::TextureView,
    ibl_prefiltered: &wgpu::TextureView,
    ibl_lut: &wgpu::TextureView,
    ibl_sampler: &wgpu::Sampler,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("hestia.ambient.bind"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 2,
                resource: sky_sh.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: wgpu::BindingResource::TextureView(ao_full),
            },
            wgpu::BindGroupEntry {
                binding: 6,
                resource: wgpu::BindingResource::TextureView(ibl_prefiltered),
            },
            wgpu::BindGroupEntry {
                binding: 7,
                resource: wgpu::BindingResource::TextureView(ibl_lut),
            },
            wgpu::BindGroupEntry {
                binding: 8,
                resource: wgpu::BindingResource::Sampler(ibl_sampler),
            },
        ],
    })
}
