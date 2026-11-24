//! API da GPU do denoiser do GI: [`GiDenoise::new`] e [`GiDenoise::encode`], independentes do frame
//! graph. O coordenador cria as texturas de entrada/saída e chama `set_frame` + `encode`.
//!
//! ## Entradas ([`DenoiseInputs`])
//! - `beauty`: `Rgba16Float`, `rgb` = irradiância × albedo (a saída do `gi-trace` combinada com o
//!   albedo; `a` = confiança, ignorado aqui).
//! - `depth`: `R32Float`, profundidade bruta reverse-Z do GBuffer (`0` = céu).
//! - `normal`: normal de mundo em `xyz` (qualquer float não filtrável).
//! - `material`: `R32Uint`, índice de material (`gbuffer.ids` reservado; 12 b de material).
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
//! O temporal escreve exatamente 4 texturas de armazenamento (cor, momentos, normal e material) — o
//! teto de `max_storage_textures_per_shader_stage` do wgpu básico, que é o `Limits::default()` pedido
//! em produção. Por isso os dois escalares que antes tinham textura própria dividem os alfas do
//! histórico: a luminância da variância `σ² = max(m2 − m1², 0)` vai no alpha dos momentos e a
//! profundidade linear no alpha da normal (a variância continua sendo calculada em f32 no shader
//! temporal, só a gravação é 16F). As entradas de leitura são `texture_2d` com `textureLoad`, que
//! não contam nesse limite.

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

/// Uniform dos três computes (240 B; `struct DenoiseFrame` no WGSL).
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
pub struct DenoiseInputs<'a> {
    pub beauty: &'a wgpu::TextureView,
    pub depth: &'a wgpu::TextureView,
    pub normal: &'a wgpu::TextureView,
    pub material: &'a wgpu::TextureView,
    pub albedo: &'a wgpu::TextureView,
}

/// Saídas do denoiser (`Rgba16Float` com `STORAGE_BINDING | TEXTURE_BINDING`).
pub struct DenoiseOutputs<'a> {
    /// Irradiância filtrada sem albedo.
    pub irradiance: &'a wgpu::TextureView,
    /// Irradiância filtrada × albedo.
    pub beauty: &'a wgpu::TextureView,
}

struct HistorySet {
    color: wgpu::TextureView,
    moments: wgpu::TextureView,
    normal: wgpu::TextureView,
    material: wgpu::TextureView,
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
    scratch: [wgpu::TextureView; 2],
    /// Mantém as texturas vivas (os views sozinhos não são donos do recurso na API pública).
    _textures: Vec<wgpu::Texture>,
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
        let temporal_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.denoise.temporal.inputs"),
            entries: &[
                texture(0, float),
                texture(1, float),
                texture(2, uint),
                texture(3, float),
                texture(4, float),
                texture(5, float),
                texture(6, float),
                texture(7, float),
                texture(8, uint),
                storage(9, DENOISE_FORMAT),
                storage(10, DENOISE_FORMAT),
                storage(11, DENOISE_FORMAT),
                storage(12, wgpu::TextureFormat::R32Uint),
                storage(13, DENOISE_FORMAT),
            ],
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

        let mut textures = Vec::new();
        let mut history_sets = Vec::with_capacity(2);
        for _ in 0..2 {
            let color = image(device, "hestia.gi.denoise.history.color", DENOISE_FORMAT, width, height, &mut textures);
            let moments = image(device, "hestia.gi.denoise.history.moments", DENOISE_FORMAT, width, height, &mut textures);
            let normal = image(device, "hestia.gi.denoise.history.normal", DENOISE_FORMAT, width, height, &mut textures);
            let material = image(
                device,
                "hestia.gi.denoise.history.material",
                wgpu::TextureFormat::R32Uint,
                width,
                height,
                &mut textures,
            );
            history_sets.push(HistorySet {
                color,
                moments,
                normal,
                material,
            });
        }
        let history = [history_sets.remove(0), history_sets.remove(0)];
        let scratch = [
            image(device, "hestia.gi.denoise.scratch0", DENOISE_FORMAT, width, height, &mut textures),
            image(device, "hestia.gi.denoise.scratch1", DENOISE_FORMAT, width, height, &mut textures),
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
            _textures: textures,
        }
    }

    /// Plano com que o denoiser foi criado.
    #[must_use]
    pub const fn plan(&self) -> GiDenoisePlan {
        self.plan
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

        let temporal_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.denoise.temporal"),
            layout: &self.temporal_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.depth),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(inputs.normal),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(inputs.material),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(inputs.beauty),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(inputs.albedo),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.history[read].color),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&self.history[read].moments),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(&self.history[read].normal),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(&self.history[read].material),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: wgpu::BindingResource::TextureView(&self.history[write].color),
                },
                wgpu::BindGroupEntry {
                    binding: 10,
                    resource: wgpu::BindingResource::TextureView(&self.history[write].moments),
                },
                wgpu::BindGroupEntry {
                    binding: 11,
                    resource: wgpu::BindingResource::TextureView(&self.history[write].normal),
                },
                wgpu::BindGroupEntry {
                    binding: 12,
                    resource: wgpu::BindingResource::TextureView(&self.history[write].material),
                },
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

        let mut source = &self.history[write].color;
        let last = self.plan.atrous_iterations.saturating_sub(1);
        for iteration in 0..self.plan.atrous_iterations {
            let target = if iteration == last {
                outputs.irradiance
            } else {
                &self.scratch[iteration as usize % 2]
            };
            let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.gi.denoise.atrous"),
                layout: &self.atrous_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(source),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&self.history[write].moments),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(inputs.depth),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(inputs.normal),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(target),
                    },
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
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(outputs.irradiance),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(inputs.albedo),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(outputs.beauty),
                },
            ],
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

/// Cria uma textura 2D de trabalho (leitura + escrita por storage) e devolve o view.
fn image(device: &wgpu::Device, label: &'static str, format: wgpu::TextureFormat, width: u32, height: u32, keep: &mut Vec<wgpu::Texture>) -> wgpu::TextureView {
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
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    keep.push(texture);
    view
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::denoise::GiDenoisePlan;

    #[test]
    fn uniforme_tem_240_bytes_como_o_shader() {
        // 2 matrizes (128 B) + 7 × vec4 (112 B) = 240 B, o mesmo span de `struct DenoiseFrame`.
        assert_eq!(std::mem::size_of::<DenoiseUniform>(), 240);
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
    }
}
