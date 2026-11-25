//! API da GPU do denoiser do GI: [`GiDenoise::new`] e [`GiDenoise::encode`], independentes do frame
//! graph. O coordenador cria as texturas de entrada/saída e chama `set_frame` + `encode`.
//!
//! ## Entradas ([`DenoiseInputs`])
//! - `beauty`: `Rgba16Float`, `rgb` = irradiância × albedo (a saída do `gi-trace` combinada com o
//!   albedo; `a` = confiança, ignorado aqui).
//! - `depth`: `R32Float`, profundidade bruta reverse-Z do GBuffer (`0` = céu), `COPY_SRC`.
//! - `normal`: `Rgba16Float`, normal de mundo em `xyz` (`COPY_SRC`; `w` não é lido).
//! - `material`: `R32Uint`, índice de material (`gbuffer.ids` reservado; 12 b de material), `COPY_SRC`.
//! - `albedo`: `Rgba16Float` (ou sRGB linearizado antes); só `rgb` é lido.
//!
//! ## Saídas ([`DenoiseOutputs`]) — ambas com `STORAGE_BINDING | TEXTURE_BINDING`, `Rgba16Float`
//! - `irradiance`: irradiância filtrada, sem albedo (entra na reaplicação da BRDF/AO da F5.5).
//! - `beauty`: irradiância filtrada × albedo (cor pronta para o composto).
//!
//! O histórico (momentos, profundidade, normal e material) e o ping-pong do à-trous são internos.
//! `set_frame` recebe as matrizes; `reset` reinicia o histórico (primeiro quadro, resize, salto de
//! câmera). Reprojeção usa `prev_view_proj`, como o `gi-trace` (F5.1).
//!
//! ## Orçamento de texturas de armazenamento
//! O temporal escreve **duas** texturas de armazenamento (cor e momentos), bem abaixo do teto de
//! `max_storage_textures_per_shader_stage` do wgpu básico — o `Limits::default()` pedido em
//! produção, que é 4. A geometria do próximo quadro (profundidade bruta, normal e material) é cópia
//! exata das entradas do quadro atual: o shader não a escreve e `encode` a copia com
//! `copy_texture_to_texture` (`COPY_SRC` nas entradas, `COPY_DST` no histórico). Os escalares que
//! antes tinham textura própria dividem os alfas do histórico: a luminância da variância
//! `σ² = max(m2 − m1², 0)` vai no alpha dos momentos (calculada em f32 no shader temporal, só a
//! gravação é 16F). As entradas de leitura são `texture_2d` com `textureLoad`, que não contam nesse
//! limite.

use bytemuck::{Pod, Zeroable};

use crate::denoise::{GiDenoisePlan, GI_DENOISE_ALBEDO_FLOOR};

/// Shader da acumulação temporal (`shaders/denoise_temporal.wgsl`, entrada `cs_temporal`).
pub const DENOISE_TEMPORAL_SHADER: &str = include_str!("../shaders/denoise_temporal.wgsl");
/// Shader do à-trous e da remodulação (`shaders/denoise_atrous.wgsl`, entradas `cs_atrous` e `cs_remodulate`).
pub const DENOISE_ATROUS_SHADER: &str = include_str!("../shaders/denoise_atrous.wgsl");
/// Formato das texturas de histórico, trabalho e saída.
pub const DENOISE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Lado do grupo de trabalho dos três computes.
pub const DENOISE_LOCAL_SIZE: u32 = 8;
/// Bindings do grupo 1 com as texturas de armazenamento do temporal (contrato com o WGSL e com o
/// layout; `shader_tests` confere os dois). São só cor e momentos: a geometria vai por cópia.
pub const DENOISE_TEMPORAL_STORAGE_BINDINGS: [u32; 2] = [10, 11];

/// Matrizes e jitter do quadro (mesma convenção do `GiCamera` da F5.1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DenoiseCamera {
    /// Projeção do quadro anterior, sem jitter (reprojeta a posição de mundo no histórico).
    pub prev_view_proj: [[f32; 4]; 4],
    /// Inversa da projeção atual, sem jitter (reconstrói a posição de mundo).
    pub inv_view_proj: [[f32; 4]; 4],
    /// Jitter do TAA em NDC (o mesmo que rasterizou a profundidade).
    pub jitter: [f32; 2],
    /// Plano próximo (m); `linear = near / raw` no reverse-Z.
    pub near: f32,
}

/// Uniform dos três computes (256 B; `struct DenoiseFrame` no WGSL).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct DenoiseUniform {
    pub prev_view_proj: [[f32; 4]; 4],
    pub inv_view_proj: [[f32; 4]; 4],
    /// `(largura, altura, 1/largura, 1/altura)`.
    pub screen: [f32; 4],
    /// `(-near, 0, 0, 0)`: `linear = -x / (raw - y)`.
    pub depth_ab: [f32; 4],
    /// `(α mínimo, histórico máximo, rejeição relativa de profundidade, cosseno mínimo de normal)`.
    pub temporal: [f32; 4],
    /// `(sigma de profundidade relativo, expoente da normal, sigma de luma, piso de variância)`.
    pub spatial: [f32; 4],
    /// `(passo do à-trous, iteração, 0, 0)`.
    pub pass: [u32; 4],
    /// `(reset, sigma de luma da rejeição, piso absoluto de luma, piso do albedo)`.
    pub flags: [f32; 4],
    /// `(jitter x, jitter y, 0, 0)` em NDC.
    pub jitter: [f32; 4],
    /// `(piso relativo da luma na guia do à-trous, 0, 0, 0)`.
    pub guide: [f32; 4],
}

impl DenoiseUniform {
    /// Uniform do quadro; o passo do à-trous é preenchido por [`DenoiseUniform::with_pass`].
    #[must_use]
    pub fn new(width: u32, height: u32, camera: &DenoiseCamera, plan: &GiDenoisePlan, reset: bool) -> Self {
        let (w, h) = (width.max(1) as f32, height.max(1) as f32);
        Self {
            prev_view_proj: camera.prev_view_proj,
            inv_view_proj: camera.inv_view_proj,
            screen: [w, h, 1.0 / w, 1.0 / h],
            depth_ab: [-camera.near, 0.0, 0.0, 0.0],
            temporal: [plan.alpha_min, plan.max_history as f32, plan.depth_reject_rel, plan.normal_reject_cos],
            spatial: [plan.sigma_depth_rel, plan.normal_power, plan.sigma_luma, plan.variance_floor],
            pass: [0, 0, 0, 0],
            flags: [
                if reset { 1.0 } else { 0.0 },
                plan.luma_reject_sigma,
                plan.luma_reject_abs,
                GI_DENOISE_ALBEDO_FLOOR,
            ],
            jitter: [camera.jitter[0], camera.jitter[1], 0.0, 0.0],
            guide: [plan.luma_floor_rel, 0.0, 0.0, 0.0],
        }
    }

    /// Mesmo uniform com a iteração do à-trous (`step = 2^iteration`).
    #[must_use]
    pub fn with_pass(self, iteration: u32) -> Self {
        Self {
            pass: [1_u32 << iteration, iteration, 0, 0],
            ..self
        }
    }
}

/// Entradas do denoiser (texturas do GBuffer e do GI; ver a documentação do módulo).
///
/// `encode` cria as views de leitura. As texturas de geometria (`depth`, `normal` e `material`) são
/// também copiadas ao histórico do próximo quadro e por isso precisam de `COPY_SRC` e do mesmo
/// formato/tamanho do histórico (`R32Float`, `Rgba16Float` e `R32Uint`).
pub struct DenoiseInputs<'a> {
    pub beauty: &'a wgpu::Texture,
    pub depth: &'a wgpu::Texture,
    pub normal: &'a wgpu::Texture,
    pub material: &'a wgpu::Texture,
    pub albedo: &'a wgpu::Texture,
}

/// Saídas do denoiser (`Rgba16Float` com `STORAGE_BINDING | TEXTURE_BINDING`).
pub struct DenoiseOutputs<'a> {
    /// Irradiância filtrada sem albedo.
    pub irradiance: &'a wgpu::TextureView,
    /// Irradiância filtrada × albedo.
    pub beauty: &'a wgpu::TextureView,
}

/// Textura com o view de leitura/escrita já criado (o view não é dono do recurso).
struct Image {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
}

impl Image {
    fn new(device: &wgpu::Device, label: &str, format: wgpu::TextureFormat, width: u32, height: u32, usage: wgpu::TextureUsages) -> Self {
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
            usage,
            view_formats: &[],
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Self { texture, view }
    }
}

/// Histórico de um quadro. Cor e momentos são escritos pelo temporal; profundidade, normal e
/// material são cópias exatas das entradas do quadro (destino de `copy_texture_to_texture`).
struct HistorySet {
    color: Image,
    moments: Image,
    normal: Image,
    material: Image,
    depth: Image,
}

/// Denoiser do GI: pipelines, histórico ping-pong e o ping-pong do à-trous. Não conhece o frame graph.
pub struct GiDenoise {
    device: wgpu::Device,
    plan: GiDenoisePlan,
    width: u32,
    height: u32,
    temporal_layout: wgpu::BindGroupLayout,
    atrous_layout: wgpu::BindGroupLayout,
    remodulate_layout: wgpu::BindGroupLayout,
    temporal_pipeline: wgpu::ComputePipeline,
    atrous_pipeline: wgpu::ComputePipeline,
    remodulate_pipeline: wgpu::ComputePipeline,
    /// Uniforms: `[0]` temporal/remodulação e `[1..=5]` as iterações do à-trous.
    uniforms: Vec<wgpu::Buffer>,
    uniform_binds: Vec<wgpu::BindGroup>,
    history: [HistorySet; 2],
    /// Índice do histórico com o último resultado.
    newest: usize,
    scratch: [Image; 2],
}

impl GiDenoise {
    /// Cria pipelines, histórico e ping-pong para uma tela `width × height`. Trocar de tamanho exige
    /// um `GiDenoise` novo.
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32, plan: GiDenoisePlan) -> Self {
        assert!(width > 0 && height > 0, "gi_denoise: tela vazia");
        let temporal_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.gi.denoise.temporal"),
            source: wgpu::ShaderSource::Wgsl(DENOISE_TEMPORAL_SHADER.into()),
        });
        let atrous_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.gi.denoise.atrous"),
            source: wgpu::ShaderSource::Wgsl(DENOISE_ATROUS_SHADER.into()),
        });
        let compute = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.denoise.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<DenoiseUniform>() as u64),
                },
                count: None,
            }],
        });
        let texture = |binding: u32, sample_type: wgpu::TextureSampleType| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::Texture {
                sample_type,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let float = wgpu::TextureSampleType::Float { filterable: false };
        let uint = wgpu::TextureSampleType::Uint;
        let storage = |binding: u32, format: wgpu::TextureFormat| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let mut temporal_entries: Vec<_> = (0..=9)
            .map(|binding| texture(binding, if binding == 2 || binding == 8 { uint } else { float }))
            .collect();
        temporal_entries.extend(DENOISE_TEMPORAL_STORAGE_BINDINGS.iter().map(|binding| storage(*binding, DENOISE_FORMAT)));
        let temporal_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.denoise.temporal.inputs"),
            entries: &temporal_entries,
        });
        let atrous_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.denoise.atrous.inputs"),
            entries: &[
                texture(0, float),
                texture(1, float),
                texture(2, float),
                texture(3, float),
                storage(4, DENOISE_FORMAT),
            ],
        });
        let remodulate_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.denoise.remodulate.inputs"),
            entries: &[texture(0, float), texture(5, float), storage(6, DENOISE_FORMAT)],
        });
        let pipeline = |label: &'static str, layout: &wgpu::BindGroupLayout, module: &wgpu::ShaderModule, entry: &'static str| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: &[Some(&uniform_layout), Some(layout)],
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
        let temporal_pipeline = pipeline("hestia.gi.denoise.temporal", &temporal_layout, &temporal_module, "cs_temporal");
        let atrous_pipeline = pipeline("hestia.gi.denoise.atrous", &atrous_layout, &atrous_module, "cs_atrous");
        let remodulate_pipeline = pipeline("hestia.gi.denoise.remodulate", &remodulate_layout, &atrous_module, "cs_remodulate");

        let sampled_storage = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING;
        let sampled_copy = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST;
        let mut history_sets = Vec::with_capacity(2);
        for set in 0..2 {
            history_sets.push(HistorySet {
                color: Image::new(
                    device,
                    &format!("hestia.gi.denoise.history{set}.color"),
                    DENOISE_FORMAT,
                    width,
                    height,
                    sampled_storage,
                ),
                moments: Image::new(
                    device,
                    &format!("hestia.gi.denoise.history{set}.moments"),
                    DENOISE_FORMAT,
                    width,
                    height,
                    sampled_storage,
                ),
                normal: Image::new(
                    device,
                    &format!("hestia.gi.denoise.history{set}.normal"),
                    DENOISE_FORMAT,
                    width,
                    height,
                    sampled_copy,
                ),
                material: Image::new(
                    device,
                    &format!("hestia.gi.denoise.history{set}.material"),
                    wgpu::TextureFormat::R32Uint,
                    width,
                    height,
                    sampled_copy,
                ),
                depth: Image::new(
                    device,
                    &format!("hestia.gi.denoise.history{set}.depth"),
                    wgpu::TextureFormat::R32Float,
                    width,
                    height,
                    sampled_copy,
                ),
            });
        }
        let history = [history_sets.remove(0), history_sets.remove(0)];
        let scratch = [
            Image::new(device, "hestia.gi.denoise.scratch0", DENOISE_FORMAT, width, height, sampled_storage),
            Image::new(device, "hestia.gi.denoise.scratch1", DENOISE_FORMAT, width, height, sampled_storage),
        ];

        let mut uniforms = Vec::new();
        let mut uniform_binds = Vec::new();
        for _ in 0..=plan.atrous_iterations {
            let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("hestia.gi.denoise.uniform"),
                size: std::mem::size_of::<DenoiseUniform>() as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.gi.denoise.uniform"),
                layout: &uniform_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            uniforms.push(buffer);
            uniform_binds.push(bind);
        }

        Self {
            device: device.clone(),
            plan,
            width,
            height,
            temporal_layout,
            atrous_layout,
            remodulate_layout,
            temporal_pipeline,
            atrous_pipeline,
            remodulate_pipeline,
            uniforms,
            uniform_binds,
            history,
            newest: 0,
            scratch,
        }
    }

    /// Plano com que o denoiser foi criado.
    #[must_use]
    pub const fn plan(&self) -> GiDenoisePlan {
        self.plan
    }

    /// Bytes das texturas internas: dois conjuntos de histórico (`Rgba16Float` cor/momentos/
    /// normal = 8 B/px cada, `R32Uint` material e `R32Float` profundidade = 4 B/px cada) e dois
    /// `scratch` `Rgba16Float`.
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        let px = u64::from(self.width) * u64::from(self.height);
        let history_set = (8 + 8 + 8 + 4 + 4) * px;
        let scratch = 2 * 8 * px;
        2 * history_set + scratch
    }

    /// Bytes dos uniforms (um por quadro + um por iteração do à-trous).
    #[must_use]
    pub fn buffer_bytes(&self) -> u64 {
        self.uniforms.len() as u64 * std::mem::size_of::<DenoiseUniform>() as u64
    }

    /// Escreve os uniforms do quadro (um por iteração do à-trous). `reset` reinicia o histórico.
    pub fn set_frame(&self, queue: &wgpu::Queue, camera: &DenoiseCamera, reset: bool) {
        let base = DenoiseUniform::new(self.width, self.height, camera, &self.plan, reset);
        queue.write_buffer(&self.uniforms[0], 0, bytemuck::bytes_of(&base));
        for iteration in 0..self.plan.atrous_iterations {
            let uniform = base.with_pass(iteration);
            queue.write_buffer(&self.uniforms[iteration as usize + 1], 0, bytemuck::bytes_of(&uniform));
        }
    }

    /// Grava a acumulação temporal, as `plan.atrous_iterations` iterações do à-trous e a
    /// remodulação no encoder (depois de `set_frame`).
    pub fn encode(&mut self, encoder: &mut wgpu::CommandEncoder, inputs: &DenoiseInputs<'_>, outputs: &DenoiseOutputs<'_>) {
        let local = DENOISE_LOCAL_SIZE;
        let groups = (self.width.div_ceil(local), self.height.div_ceil(local), 1);
        let read = self.newest;
        let write = 1 - read;
        // Views de leitura das entradas; a cópia para o histórico usa as texturas (`COPY_SRC`).
        let depth = inputs.depth.create_view(&wgpu::TextureViewDescriptor::default());
        let normal = inputs.normal.create_view(&wgpu::TextureViewDescriptor::default());
        let material = inputs.material.create_view(&wgpu::TextureViewDescriptor::default());
        let beauty = inputs.beauty.create_view(&wgpu::TextureViewDescriptor::default());
        let albedo = inputs.albedo.create_view(&wgpu::TextureViewDescriptor::default());

        let temporal_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.denoise.temporal"),
            layout: &self.temporal_layout,
            entries: &[
                entry(0, &depth),
                entry(1, &normal),
                entry(2, &material),
                entry(3, &beauty),
                entry(4, &albedo),
                entry(5, &self.history[read].color.view),
                entry(6, &self.history[read].moments.view),
                entry(7, &self.history[read].normal.view),
                entry(8, &self.history[read].material.view),
                entry(9, &self.history[read].depth.view),
                entry(10, &self.history[write].color.view),
                entry(11, &self.history[write].moments.view),
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("gi-denoise-temporal"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.temporal_pipeline);
            pass.set_bind_group(0, &self.uniform_binds[0], &[]);
            pass.set_bind_group(1, &temporal_bind, &[]);
            pass.dispatch_workgroups(groups.0, groups.1, 1);
        }

        // Geometria do quadro → histórico do próximo frame: cópia exata das entradas, feita fora do
        // shader para o temporal ficar com duas texturas de armazenamento (cor e momentos).
        let extent = wgpu::Extent3d {
            width: self.width,
            height: self.height,
            depth_or_array_layers: 1,
        };
        for (source, target) in [
            (inputs.depth, &self.history[write].depth.texture),
            (inputs.normal, &self.history[write].normal.texture),
            (inputs.material, &self.history[write].material.texture),
        ] {
            encoder.copy_texture_to_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: source,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                wgpu::TexelCopyTextureInfo {
                    texture: target,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                extent,
            );
        }

        let mut source = &self.history[write].color.view;
        let last = self.plan.atrous_iterations.saturating_sub(1);
        for iteration in 0..self.plan.atrous_iterations {
            let target = if iteration == last {
                outputs.irradiance
            } else {
                &self.scratch[iteration as usize % 2].view
            };
            let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.gi.denoise.atrous"),
                layout: &self.atrous_layout,
                entries: &[
                    entry(0, source),
                    entry(1, &self.history[write].moments.view),
                    entry(2, &depth),
                    entry(3, &normal),
                    entry(4, target),
                ],
            });
            {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("gi-denoise-atrous"),
                    timestamp_writes: None,
                });
                pass.set_pipeline(&self.atrous_pipeline);
                pass.set_bind_group(0, &self.uniform_binds[iteration as usize + 1], &[]);
                pass.set_bind_group(1, &bind, &[]);
                pass.dispatch_workgroups(groups.0, groups.1, 1);
            }
            source = target;
        }

        let remodulate_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.denoise.remodulate"),
            layout: &self.remodulate_layout,
            entries: &[entry(0, outputs.irradiance), entry(5, &albedo), entry(6, outputs.beauty)],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("gi-denoise-remodulate"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.remodulate_pipeline);
            pass.set_bind_group(0, &self.uniform_binds[0], &[]);
            pass.set_bind_group(1, &remodulate_bind, &[]);
            pass.dispatch_workgroups(groups.0, groups.1, 1);
        }
        self.newest = write;
    }
}

/// Entrada de bind group que liga uma view de textura.
fn entry<'a>(binding: u32, view: &'a wgpu::TextureView) -> wgpu::BindGroupEntry<'a> {
    wgpu::BindGroupEntry {
        binding,
        resource: wgpu::BindingResource::TextureView(view),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::denoise::GiDenoisePlan;

    #[test]
    fn uniforme_tem_256_bytes_como_o_shader() {
        // 2 matrizes (128 B) + 8 × vec4 (128 B) = 256 B, o mesmo span de `struct DenoiseFrame`.
        assert_eq!(std::mem::size_of::<DenoiseUniform>(), 256);
    }

    #[test]
    fn uniforme_do_passo_do_atrous_codifica_dois_elevado_a_iteracao() {
        let camera = DenoiseCamera {
            prev_view_proj: [[0.0; 4]; 4],
            inv_view_proj: [[0.0; 4]; 4],
            jitter: [0.0, 0.0],
            near: 0.1,
        };
        let uniform = DenoiseUniform::new(1920, 1080, &camera, &GiDenoisePlan::high(), true).with_pass(4);
        assert_eq!(uniform.pass, [16, 4, 0, 0]);
        assert_eq!(uniform.depth_ab[0], -0.1);
        assert_eq!(uniform.temporal, [0.1, 32.0, 0.1, 0.9]);
        assert_eq!(uniform.flags[0], 1.0);
        assert_eq!(uniform.guide[0], 0.2);
    }
}
