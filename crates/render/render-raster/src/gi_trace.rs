//! Traço do GI em espaço de tela (F5.1, `shaders/gi_trace.wgsl`, `SPEC-GI-RT-SOMBRAS §2`).
//!
//! Dois passes de compute por frame: (1) a hierarquia de profundidade (Hi-Z) em `Rgba32Float`, em que
//! cada célula guarda `r` = profundidade linear mínima (a superfície mais próxima) e `g` = máxima (a
//! mais distante); o nível 0 tira o mín/máx de cada bloco `fator × fator` da profundidade cheia
//! (conservador, não perde oclusor fino) e os seguintes descem 2×2; (2) o traço, que para cada pixel
//! lança `rays_per_pixel` raios com distribuição cosseno no hemisfério da normal e anda pela tela no
//! Hi-Z. Um raio que acerta uma superfície visível devolve a cor do quadro anterior naquele ponto
//! (reprojetado com `prev_view_proj`); um raio que sai da tela, passa atrás de tudo ou não acha nada
//! devolve confiança 0 e fica para o BVH (F5.2).
//!
//! ## Entradas (`GiInputs`)
//! - `depth`: `R32Float`, profundidade **bruta reverse-Z** do GBuffer (`d = near/z`; `0` = céu/far) **na
//!   resolução do traço**. Lida com `textureLoad`; a linear sai de `linear = -depth_ab.x / (raw - depth_ab.y)`,
//!   igual ao `ao.wgsl`.
//! - `hiz_depth`: `Depth32Float` da GBuffer em **resolução cheia**; o nível 0 do Hi-Z usa o mín/máx de cada
//!   bloco `fator × fator` daqui.
//! - `normal_rough`: qualquer formato float não filtrável; `xyz` (normal de mundo, normalizada no shader)
//!   e `w` = índice (0..15) do texel cheio escolhido por `cs_pack` (origem e reprojeção usam a posição cheia).
//! - `history`: `Rgba16Float`, HDR do quadro anterior (`hdr.history`); só `rgb` é lido.
//!
//! ## Entradas de câmera (`GiCamera`, via `set_frame`)
//! - `view_proj`: projeção com o jitter do TAA (a mesma que rasterizou o `depth`).
//! - `inv_view_proj`: inversa **sem** jitter (reconstrói a posição de mundo; o jitter sai do NDC).
//! - `prev_view_proj`: quadro anterior, sem jitter (reprojeção do acerto no histórico).
//! - `jitter`: deslocamento do TAA em NDC; `near`: plano próximo (m), que é também o `depth_ab.x` negado.
//!
//! ## Saída (`GiOutputs`)
//! - `radiance`: `Rgba16Float` `STORAGE_BINDING`, tamanho da tela. `rgb` = **média das cores dos raios
//!   resolvidos** (dividida pelo número de acertos; raio que erra não entra na média e é contado em
//!   `a`); `a` = **confiança** = fração dos raios resolvidos na tela. `1 − a` é a fração a enviar ao
//!   BVH, que compõe `a · rgb + (1 − a) · L_bvh` (F5.2). Cada amostra é limitada a
//!   [`crate::params::GI_MAX_RADIANCE`] antes de entrar na média (clamp/firefly). Pixel de céu ou sem
//!   normal: `(0,0,0,1)` (nada a traçar). A cor é radiância **sem albedo**; o albedo entra no passe de
//!   iluminação ambiente.
//!
//! O traço não lê o frame graph: quem liga (coordenador) cria as texturas e chama `set_frame` + `encode`.
//! Os parâmetros de qualidade vêm de [`GiPlan`]; as constantes de cada um estão em `params.rs`.

use bytemuck::{Pod, Zeroable};

use crate::gpu::texture_bytes_for;
use crate::params::{
    GI_FAR_LINEAR_M, GI_HIZ_MAX_LEVEL, GI_HIZ_START_LEVEL, GI_LOCAL_SIZE, GI_MAX_DISTANCE_M, GI_ORIGIN_OFFSET_M, GI_ORIGIN_OFFSET_PER_DEPTH, GI_RAYS_HIGH,
    GI_RAYS_ULTRA, GI_SCREEN_MAX_STEPS, GI_THICKNESS_BASE_M, GI_THICKNESS_PER_DEPTH,
};

/// Shader do traço (`shaders/gi_trace.wgsl`): pontos de entrada `cs_hiz_init`, `cs_hiz_down`, `cs_trace`.
pub const GI_SHADER: &str = include_str!("shaders/gi_trace.wgsl");
/// Formato da saída: `rgb` = média da radiância dos raios resolvidos (cada um limitado a
/// [`crate::params::GI_MAX_RADIANCE`]), `a` = confiança (fração resolvida).
pub const GI_OUTPUT_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Formato da hierarquia Hi-Z: `r` = linear mínima (superfície mais próxima), `g` = linear máxima (mais distante).
///
/// `Rgba32Float` (e não `Rg32Float`) porque o wgpu só aceita `R32*` e `Rgba8/16/32` como
/// `STORAGE_BINDING`; `Rg32Float` é rejeitado na criação do pipeline em GPU. Os canais `b` e `a`
/// ficam em zero e não são lidos.
pub const GI_HIZ_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba32Float;

/// Parâmetros de qualidade do traço (o coordenador mapeia o `QualityPlan` para isto).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GiPlan {
    /// Raios cosseno por pixel.
    pub rays_per_pixel: u32,
    /// Iterações máximas do laço de travessia.
    pub max_steps: u32,
    /// Nível inicial da hierarquia ao lançar o raio (limitado a `max_level`).
    pub start_level: u32,
    /// Nível máximo da hierarquia (limitado pelas dimensões da tela).
    pub max_level: u32,
}

impl GiPlan {
    /// Preset `high` (orçamento de 2 ms em 1080p na RX 580, a validar).
    #[must_use]
    pub const fn high() -> Self {
        Self::with_rays(GI_RAYS_HIGH)
    }

    /// Preset `ultra`: mais raios, mesma travessia.
    #[must_use]
    pub const fn ultra() -> Self {
        Self::with_rays(GI_RAYS_ULTRA)
    }

    /// Plano com `rays` raios por pixel e as demais constantes de `params.rs`.
    #[must_use]
    pub const fn with_rays(rays: u32) -> Self {
        Self {
            rays_per_pixel: rays,
            max_steps: GI_SCREEN_MAX_STEPS,
            start_level: GI_HIZ_START_LEVEL,
            max_level: GI_HIZ_MAX_LEVEL,
        }
    }
}

/// Matrizes e jitter do quadro (ver a documentação do módulo sobre cada uma).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GiCamera {
    pub view_proj: [[f32; 4]; 4],
    pub inv_view_proj: [[f32; 4]; 4],
    pub prev_view_proj: [[f32; 4]; 4],
    /// Jitter do TAA em NDC.
    pub jitter: [f32; 2],
    /// Plano próximo (m) da projeção reverse-Z: `linear = near / raw`.
    pub near: f32,
}

/// Uniform do traço (304 B, `GiFrame` em `gi_trace.wgsl`; o teste de naga confere o tamanho).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GiUniform {
    pub view_proj: [[f32; 4]; 4],
    pub inv_view_proj: [[f32; 4]; 4],
    pub prev_view_proj: [[f32; 4]; 4],
    /// `(jitter x, jitter y, 0, 0)` em NDC.
    pub jitter: [f32; 4],
    /// `(-near, 0, 0, 0)`: `linear = -x / (raw - y)`.
    pub depth_ab: [f32; 4],
    /// `(largura, altura, 1/largura, 1/altura)`.
    pub screen: [f32; 4],
    /// `(raios por pixel, passos máximos, nível inicial, nível máximo efetivo)`.
    pub counts: [u32; 4],
    /// `(semente do quadro, 0, 0, 0)`.
    pub seed: [u32; 4],
    /// `(distância máxima m, espessura base m, espessura por profundidade, deslocamento da origem m)`.
    pub geom: [f32; 4],
    /// `(deslocamento da origem por profundidade, 0, 0, 0)`.
    pub geom2: [f32; 4],
    /// `(fator de redução do traço, largura cheia, altura cheia, 0)`: o nível 0 do Hi-Z cobre
    /// `fator × fator` texels da profundidade cheia e a origem do raio sai da posição cheia.
    pub hiz: [u32; 4],
}

/// Número de níveis da hierarquia para uma tela `width × height`, com no máximo `max_level + 1`
/// níveis. Cada nível tem `ceil(dim / 2^l)` texels; para ao chegar a 1 × 1.
#[must_use]
pub fn hiz_levels(width: u32, height: u32, max_level: u32) -> u32 {
    let (mut w, mut h) = (width.max(1), height.max(1));
    let mut levels = 1;
    while (w > 1 || h > 1) && levels <= max_level {
        w = w.div_ceil(2);
        h = h.div_ceil(2);
        levels += 1;
    }
    levels
}

impl GiUniform {
    /// Monta o uniform de um quadro. `max_level` é limitado aos níveis que a tela tem.
    #[must_use]
    pub fn new(width: u32, height: u32, camera: &GiCamera, plan: GiPlan, seed: u32) -> Self {
        let levels = hiz_levels(width, height, plan.max_level);
        let max_level = levels - 1;
        let start_level = plan.start_level.min(max_level);
        let (w, h) = (width as f32, height as f32);
        Self {
            view_proj: camera.view_proj,
            inv_view_proj: camera.inv_view_proj,
            prev_view_proj: camera.prev_view_proj,
            jitter: [camera.jitter[0], camera.jitter[1], 0.0, 0.0],
            depth_ab: [-camera.near, 0.0, 0.0, 0.0],
            screen: [w, h, 1.0 / w, 1.0 / h],
            counts: [plan.rays_per_pixel, plan.max_steps, start_level, max_level],
            seed: [seed, 0, 0, 0],
            geom: [GI_MAX_DISTANCE_M, GI_THICKNESS_BASE_M, GI_THICKNESS_PER_DEPTH, GI_ORIGIN_OFFSET_M],
            geom2: [GI_ORIGIN_OFFSET_PER_DEPTH, 0.0, 0.0, 0.0],
            // Sem redução por padrão (testes de resolução cheia); a ligação usa `with_hiz`.
            hiz: [1, width, height, 0],
        }
    }

    /// Informa a resolução de origem (GBuffer cheio) e o fator de redução do traço.
    ///
    /// Para `scale = 1` e `full == (width, height)` o resultado é idêntico ao de [`Self::new`],
    /// que é o que os testes de CPU e a validação em resolução cheia usam.
    #[must_use]
    pub fn with_hiz(mut self, scale: u32, full_width: u32, full_height: u32) -> Self {
        self.hiz = [scale.max(1), full_width.max(1), full_height.max(1), 0];
        self
    }
}

/// Entradas do traço (texturas do frame; ver a documentação do módulo).
pub struct GiInputs<'a> {
    /// `R32Float`, profundidade bruta reverse-Z (0 = céu) **na resolução do traço**.
    pub depth: &'a wgpu::TextureView,
    /// `Depth32Float` da GBuffer, em **resolução cheia**: o nível 0 do Hi-Z tira o mínimo e o
    /// máximo de cada bloco `fator × fator` daqui (conservador, não perde oclusor fino).
    pub hiz_depth: &'a wgpu::TextureView,
    /// Normal de mundo em `xyz` na resolução do traço; `w` = índice do texel cheio escolhido.
    pub normal_rough: &'a wgpu::TextureView,
    /// HDR do quadro anterior (cor no ponto de acerto).
    pub history: &'a wgpu::TextureView,
}

/// Saídas do traço.
pub struct GiOutputs<'a> {
    /// `Rgba16Float` com `STORAGE_BINDING`, tamanho da tela (`rgb` = radiância, `a` = confiança).
    pub radiance: &'a wgpu::TextureView,
}

/// Traço em tela do GI: pipelines, hierarquia Hi-Z e uniform. Não guarda nada do frame graph.
pub struct GiTrace {
    device: wgpu::Device,
    plan: GiPlan,
    width: u32,
    height: u32,
    levels: u32,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    trace_layout: wgpu::BindGroupLayout,
    init_pipeline: wgpu::ComputePipeline,
    down_pipeline: wgpu::ComputePipeline,
    trace_pipeline: wgpu::ComputePipeline,
    /// Layout do nível 0 (profundidade cheia); os níveis seguintes usam `down_binds` já criados.
    init_layout: wgpu::BindGroupLayout,
    hiz_scale: u32,
    hiz_width: u32,
    hiz_height: u32,
    /// Um view por nível (`base_mip_level = l`, um só mip), para o passe de construção.
    level_views: Vec<wgpu::TextureView>,
    /// Todos os níveis, para o traço ler qualquer célula com `textureLoad(.., level)`.
    hiz_full: wgpu::TextureView,
    /// Grupo de construção do nível `l` (lê `l − 1`, escreve `l`), para `l` em `1..levels` (índice `l − 1`).
    down_binds: Vec<wgpu::BindGroup>,
    _hiz: wgpu::Texture,
}

impl GiTrace {
    /// Cria pipelines e a hierarquia para uma tela `width × height`. Trocar de tamanho exige um `GiTrace` novo.
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32, plan: GiPlan) -> Self {
        Self::new_with_hiz(device, width, height, plan, 1, width, height)
    }

    /// Cria o traço em `width × height` lendo a profundidade de origem em `full_width × full_height`
    /// (GBuffer cheio) com fator de redução `scale`: o nível 0 do Hi-Z cobre `scale × scale` texels
    /// por célula e a origem do raio sai do texel cheio escolhido por `cs_pack`.
    #[must_use]
    pub fn new_with_hiz(device: &wgpu::Device, width: u32, height: u32, plan: GiPlan, scale: u32, full_width: u32, full_height: u32) -> Self {
        assert!(width > 0 && height > 0, "gi_trace: tela vazia");
        assert!(full_width >= width && full_height >= height, "gi_trace: origem menor que o traço");
        let scale = scale.max(1);
        let levels = hiz_levels(width, height, plan.max_level);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.gi.trace"),
            source: wgpu::ShaderSource::Wgsl(GI_SHADER.into()),
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<GiUniform>() as u64),
                },
                count: None,
            }],
        });
        let float_texture = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let storage_texture = |binding: u32, format: wgpu::TextureFormat| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let init_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.hiz.init.inputs"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                storage_texture(1, GI_HIZ_FORMAT),
            ],
        });
        let down_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.hiz.down.inputs"),
            entries: &[storage_texture(1, GI_HIZ_FORMAT), float_texture(7)],
        });
        let trace_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.gi.trace.inputs"),
            entries: &[
                float_texture(2),
                float_texture(3),
                float_texture(4),
                float_texture(5),
                storage_texture(6, GI_OUTPUT_FORMAT),
            ],
        });
        let init_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.gi.hiz.init.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&init_layout)],
            immediate_size: 0,
        });
        let down_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.gi.hiz.down.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&down_layout)],
            immediate_size: 0,
        });
        let trace_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.gi.trace.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&trace_layout)],
            immediate_size: 0,
        });
        let compute = |label: &'static str, layout: &wgpu::PipelineLayout, entry: &'static str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let init_pipeline = compute("hestia.gi.hiz.init", &init_pipeline_layout, "cs_hiz_init");
        let down_pipeline = compute("hestia.gi.hiz.down", &down_pipeline_layout, "cs_hiz_down");
        let trace_pipeline = compute("hestia.gi.trace", &trace_pipeline_layout, "cs_trace");

        let hiz = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.gi.hiz"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: levels,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: GI_HIZ_FORMAT,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let level_views: Vec<wgpu::TextureView> = (0..levels)
            .map(|level| {
                hiz.create_view(&wgpu::TextureViewDescriptor {
                    label: Some("hestia.gi.hiz.level"),
                    base_mip_level: level,
                    mip_level_count: Some(1),
                    ..Default::default()
                })
            })
            .collect();
        let hiz_full = hiz.create_view(&wgpu::TextureViewDescriptor::default());
        let down_binds: Vec<wgpu::BindGroup> = (1..levels as usize)
            .map(|level| {
                device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("hestia.gi.hiz.down"),
                    layout: &down_layout,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 7,
                            resource: wgpu::BindingResource::TextureView(&level_views[level - 1]),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::TextureView(&level_views[level]),
                        },
                    ],
                })
            })
            .collect();

        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.gi.uniform"),
            size: std::mem::size_of::<GiUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.uniform"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });

        Self {
            device: device.clone(),
            plan,
            width,
            height,
            levels,
            uniform,
            uniform_bind,
            init_layout,
            trace_layout,
            init_pipeline,
            down_pipeline,
            trace_pipeline,
            hiz_scale: scale,
            hiz_width: full_width,
            hiz_height: full_height,
            level_views,
            hiz_full,
            down_binds,
            _hiz: hiz,
        }
    }

    /// Plano de qualidade com que o traço foi criado.
    #[must_use]
    pub const fn plan(&self) -> GiPlan {
        self.plan
    }

    /// Níveis da hierarquia (o nível máximo usado é `levels() − 1`).
    #[must_use]
    pub const fn levels(&self) -> u32 {
        self.levels
    }

    /// Bytes das texturas do Hi-Z (todos os níveis, `Rgba32Float`).
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        (0..self.levels)
            .map(|level| texture_bytes_for(GI_HIZ_FORMAT, hiz_dim(self.width, level), hiz_dim(self.height, level)))
            .sum()
    }

    /// Bytes do uniform do quadro.
    #[must_use]
    pub fn buffer_bytes(&self) -> u64 {
        std::mem::size_of::<GiUniform>() as u64
    }

    /// Escreve o uniform do quadro. `seed` muda por quadro (decorrelaciona o ruído entre quadros).
    pub fn set_frame(&self, queue: &wgpu::Queue, camera: &GiCamera, seed: u32) -> GiUniform {
        let uniform = GiUniform::new(self.width, self.height, camera, self.plan, seed).with_hiz(self.hiz_scale, self.hiz_width, self.hiz_height);
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        uniform
    }

    /// Grava a construção do Hi-Z e o traço no encoder (depois de `set_frame`).
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &GiInputs, outputs: &GiOutputs) {
        let local = GI_LOCAL_SIZE;
        let init_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.hiz.init"),
            layout: &self.init_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.hiz_depth),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&self.level_views[0]),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("gi-hiz-init"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.init_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &init_bind, &[]);
            pass.dispatch_workgroups(self.width.div_ceil(local), self.height.div_ceil(local), 1);
        }
        for level in 1..self.levels {
            let w = hiz_dim(self.width, level);
            let h = hiz_dim(self.height, level);
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("gi-hiz-down"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.down_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &self.down_binds[level as usize - 1], &[]);
            pass.dispatch_workgroups(w.div_ceil(local), h.div_ceil(local), 1);
        }
        let trace_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.gi.trace.inputs"),
            layout: &self.trace_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(inputs.depth),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(inputs.normal_rough),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(inputs.history),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.hiz_full),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(outputs.radiance),
                },
            ],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("gi-trace"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.trace_pipeline);
        pass.set_bind_group(0, &self.uniform_bind, &[]);
        pass.set_bind_group(1, &trace_bind, &[]);
        pass.dispatch_workgroups(self.width.div_ceil(local), self.height.div_ceil(local), 1);
    }
}

/// Dimensão do nível `level` da hierarquia: `ceil(dim / 2^level)` (o mesmo de `hiz_levels`).
#[must_use]
pub const fn hiz_dim(dim: u32, level: u32) -> u32 {
    ((dim - 1) >> level) + 1
}

/// Profundidade linear de um valor bruto reverse-Z (`0` = céu, `GI_FAR_LINEAR_M`).
#[must_use]
pub fn linear_depth(uniform: &GiUniform, raw: f32) -> f32 {
    if raw <= 0.0 {
        return GI_FAR_LINEAR_M;
    }
    -uniform.depth_ab[0] / (raw - uniform.depth_ab[1])
}
