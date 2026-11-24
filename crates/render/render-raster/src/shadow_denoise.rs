//! Denoise temporal + espacial da máscara de sombra RT/PCSS (F4.4).
//!
//! O passe `shadows-rt` entrega uma visibilidade por pixel com ruído de Monte Carlo (penumbra do cone
//! solar). Este módulo filtra essa máscara em duas etapas, sem depender do frame graph:
//!
//! 1. `cs_temporal` reprojeta o pixel pelo vetor de velocidade do GBuffer, rejeita o histórico quando a
//!    profundidade linear ou a normal mudam além dos limiares e mistura com `α` configurável;
//! 2. `cs_atrous` roda `iterations` (3–5) passos 5×5 com passo `2^i`, pesos B3 e guias de profundidade e
//!    normal, em ping-pong; a última iteração escreve na saída do chamador.
//!
//! A matemática é espelhada em CPU em [`crate::shadow_denoise_cpu`], que os testes literais exercitam.
//! Quem liga no grafo (coordenador) fornece as texturas de entrada e a saída `R32Float` com
//! `STORAGE_BINDING`; este módulo não lê nem escreve o grafo.
//!
//! ## Entradas (`ShadowDenoiseInputs`)
//! - `mask`: `R32Float`, máscara ruidosa deste quadro (visibilidade em `[0, 1]`).
//! - `depth`: `Depth32Float`, profundidade bruta reverse-Z do GBuffer (`0` = céu).
//! - `normal`: `texture_2d<f32>`, normal de mundo em `xyz` (mesma do `fs_direct`).
//! - `velocity`: `texture_2d<f32>`, vetor de velocidade em **pixels** (`xy`).
//! - `history_mask` / `history_depth` / `history_normal`: o quadro anterior (saída do denoise e GBuffer
//!   anterior). O chamador copia a saída deste passe para `history_mask` no quadro seguinte.
//! - `depth_ab`: par da conversão reverse-Z do quadro (`FrameUniforms.depth_ab.xy`).
//!
//! ## Saída (`ShadowDenoiseOutputs`)
//! - `denoised`: `R32Float` com `STORAGE_BINDING`, resolução cheia; é também o histórico do próximo
//!   quadro. A saída é limitada a `[0, 1]`.
//!
//! `docs/render/F4.4-DENOISE-SOMBRA.md` descreve o algoritmo, os parâmetros e os limites.

use bytemuck::{Pod, Zeroable};

use crate::gpu::GpuContext;
use crate::params::{
    SHADOW_DENOISE_DEFAULT_ALPHA, SHADOW_DENOISE_DEPTH_ABS, SHADOW_DENOISE_DEPTH_REL, SHADOW_DENOISE_ITERATIONS, SHADOW_DENOISE_LOCAL_SIZE,
    SHADOW_DENOISE_MAX_ITERATIONS, SHADOW_DENOISE_NORMAL_COS,
};

/// Shader dos dois computes (`shaders/shadow_denoise.wgsl`).
pub const SHADOW_DENOISE_SHADER: &str = include_str!("shaders/shadow_denoise.wgsl");
/// Formato da máscara denoised e das intermediárias: um canal `f32` com visibilidade.
pub const SHADOW_DENOISE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;

/// Parâmetros do filtro (o chamador mapeia do `RenderSettings`; os padrões vêm de `params.rs`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShadowDenoiseParams {
    /// Iterações do à-trous (3–5; ver `SHADOW_DENOISE_MAX_ITERATIONS`).
    pub iterations: u32,
    /// Peso do quadro atual no temporal: `0` = só histórico, `1` = sem histórico.
    pub alpha: f32,
    /// Tolerância relativa de profundidade linear (fração da profundidade).
    pub depth_rel: f32,
    /// Tolerância absoluta de profundidade linear (m).
    pub depth_abs: f32,
    /// Cosseno mínimo entre as normais do pixel e do vizinho/histórico.
    pub normal_cos: f32,
}

impl Default for ShadowDenoiseParams {
    fn default() -> Self {
        Self {
            iterations: SHADOW_DENOISE_ITERATIONS,
            alpha: SHADOW_DENOISE_DEFAULT_ALPHA,
            depth_rel: SHADOW_DENOISE_DEPTH_REL,
            depth_abs: SHADOW_DENOISE_DEPTH_ABS,
            normal_cos: SHADOW_DENOISE_NORMAL_COS,
        }
    }
}

/// Uniform dos computes (48 B, `DenoiseParams` em `shadow_denoise.wgsl`; o teste de naga confere).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ShadowDenoiseUniform {
    /// `(a, b)` do reverse-Z; `zw` = 0.
    pub depth_ab: [f32; 4],
    /// `(α, tolerância relativa, tolerância absoluta, cosseno mínimo)`.
    pub filter: [f32; 4],
    /// `(largura, altura, índice da iteração, total de iterações)`.
    pub sizes: [u32; 4],
}

impl ShadowDenoiseUniform {
    /// Uniform do passe `iteration` (`iteration = 0..iterations`).
    #[must_use]
    pub fn new(width: u32, height: u32, iteration: u32, params: &ShadowDenoiseParams, depth_ab: [f32; 2]) -> Self {
        Self {
            depth_ab: [depth_ab[0], depth_ab[1], 0.0, 0.0],
            filter: [params.alpha, params.depth_rel, params.depth_abs, params.normal_cos],
            sizes: [width, height, iteration, params.iterations],
        }
    }
}

/// Entradas do denoise (ver a documentação do módulo).
pub struct ShadowDenoiseInputs<'a> {
    pub mask: &'a wgpu::TextureView,
    pub depth: &'a wgpu::TextureView,
    pub normal: &'a wgpu::TextureView,
    pub velocity: &'a wgpu::TextureView,
    pub history_mask: &'a wgpu::TextureView,
    pub history_depth: &'a wgpu::TextureView,
    pub history_normal: &'a wgpu::TextureView,
    /// Par `(a, b)` da conversão reverse-Z do quadro.
    pub depth_ab: [f32; 2],
}

/// Saída do denoise: `R32Float` com `STORAGE_BINDING`, resolução cheia.
pub struct ShadowDenoiseOutputs<'a> {
    pub denoised: &'a wgpu::TextureView,
}

/// Denoise da sombra: pipelines, uniforms e as duas texturas de ping-pong.
pub struct ShadowDenoise {
    device: wgpu::Device,
    queue: wgpu::Queue,
    width: u32,
    height: u32,
    params: ShadowDenoiseParams,
    uniform_layout: wgpu::BindGroupLayout,
    temporal_layout: wgpu::BindGroupLayout,
    atrous_layout: wgpu::BindGroupLayout,
    temporal_pipeline: wgpu::ComputePipeline,
    atrous_pipeline: wgpu::ComputePipeline,
    temporal_uniform: wgpu::Buffer,
    atrous_uniforms: Vec<wgpu::Buffer>,
    ping: wgpu::Texture,
    pong: wgpu::Texture,
    ping_view: wgpu::TextureView,
    pong_view: wgpu::TextureView,
}

impl ShadowDenoise {
    /// Cria pipelines, uniforms e as texturas intermediárias `width × height`.
    ///
    /// `params.iterations` precisa estar em `1..=SHADOW_DENOISE_MAX_ITERATIONS`.
    #[must_use]
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32, params: ShadowDenoiseParams) -> Self {
        assert!(width > 0 && height > 0, "shadow_denoise: tela vazia");
        assert!(
            (1..=SHADOW_DENOISE_MAX_ITERATIONS).contains(&params.iterations),
            "shadow_denoise: iterações fora de 1..={SHADOW_DENOISE_MAX_ITERATIONS}"
        );
        let (ping, ping_view) = create_target(gpu, width, height, "shadow.denoise.ping");
        let (pong, pong_view) = create_target(gpu, width, height, "shadow.denoise.pong");
        let queue = gpu.queue.clone();
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.shadow_denoise"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_DENOISE_SHADER.into()),
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow_denoise.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<ShadowDenoiseUniform>() as u64),
                },
                count: None,
            }],
        });
        let float_texture = |binding: u32| texture_entry(binding, wgpu::TextureSampleType::Float { filterable: false });
        let depth_texture = |binding: u32| texture_entry(binding, wgpu::TextureSampleType::Depth);
        let temporal_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow_denoise.temporal"),
            entries: &[
                float_texture(0),
                depth_texture(1),
                float_texture(2),
                float_texture(3),
                float_texture(4),
                depth_texture(5),
                float_texture(6),
                storage_entry(7),
            ],
        });
        let atrous_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow_denoise.atrous"),
            entries: &[float_texture(0), depth_texture(1), float_texture(2), storage_entry(7)],
        });
        let temporal_pipeline = pipeline(
            device,
            &module,
            "cs_temporal",
            &uniform_layout,
            &temporal_layout,
            "hestia.shadow_denoise.temporal.pipeline",
        );
        let atrous_pipeline = pipeline(
            device,
            &module,
            "cs_atrous",
            &uniform_layout,
            &atrous_layout,
            "hestia.shadow_denoise.atrous.pipeline",
        );
        let temporal_uniform = uniform_buffer(device, "hestia.shadow_denoise.temporal.uniform");
        let atrous_uniforms = (0..params.iterations)
            .map(|_| uniform_buffer(device, "hestia.shadow_denoise.atrous.uniform"))
            .collect();
        Self {
            device: device.clone(),
            queue,
            width,
            height,
            params,
            uniform_layout,
            temporal_layout,
            atrous_layout,
            temporal_pipeline,
            atrous_pipeline,
            temporal_uniform,
            atrous_uniforms,
            ping,
            pong,
            ping_view,
            pong_view,
        }
    }

    /// Parâmetros ativos do filtro.
    #[must_use]
    pub const fn params(&self) -> ShadowDenoiseParams {
        self.params
    }

    /// Resolução das texturas intermediárias.
    #[must_use]
    pub const fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    /// Bytes das duas texturas intermediárias (já contados em `GpuContext`).
    #[must_use]
    pub fn bytes(&self) -> u64 {
        u64::from(self.width) * u64::from(self.height) * 4 * 2
    }

    /// Recria as texturas intermediárias quando a resolução muda.
    pub fn resize(&mut self, gpu: &mut GpuContext, width: u32, height: u32) {
        if self.width == width && self.height == height {
            return;
        }
        assert!(width > 0 && height > 0, "shadow_denoise: tela vazia");
        gpu.texture_bytes = gpu.texture_bytes.saturating_sub(self.bytes());
        let (ping, ping_view) = create_target(gpu, width, height, "shadow.denoise.ping");
        let (pong, pong_view) = create_target(gpu, width, height, "shadow.denoise.pong");
        self.ping = ping;
        self.ping_view = ping_view;
        self.pong = pong;
        self.pong_view = pong_view;
        self.width = width;
        self.height = height;
    }

    /// Grava o temporal e as `iterations` passagens à-trous no `encoder`.
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &ShadowDenoiseInputs<'_>, outputs: &ShadowDenoiseOutputs<'_>) {
        let temporal_uniform = ShadowDenoiseUniform::new(self.width, self.height, 0, &self.params, inputs.depth_ab);
        self.queue.write_buffer(&self.temporal_uniform, 0, bytemuck::bytes_of(&temporal_uniform));
        let temporal_uniform_bind = self.temporal_uniform_bind();
        let temporal_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.shadow_denoise.temporal.bind"),
            layout: &self.temporal_layout,
            entries: &[
                texture_bind(0, inputs.mask),
                texture_bind(1, inputs.depth),
                texture_bind(2, inputs.normal),
                texture_bind(3, inputs.velocity),
                texture_bind(4, inputs.history_mask),
                texture_bind(5, inputs.history_depth),
                texture_bind(6, inputs.history_normal),
                texture_bind(7, &self.ping_view),
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("shadow-denoise-temporal"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.temporal_pipeline);
            pass.set_bind_group(0, &temporal_uniform_bind, &[]);
            pass.set_bind_group(1, &temporal_bind, &[]);
            pass.dispatch_workgroups(
                self.width.div_ceil(SHADOW_DENOISE_LOCAL_SIZE),
                self.height.div_ceil(SHADOW_DENOISE_LOCAL_SIZE),
                1,
            );
        }
        for iteration in 0..self.params.iterations {
            let source = if iteration % 2 == 0 { &self.ping_view } else { &self.pong_view };
            let destination = if iteration + 1 == self.params.iterations {
                outputs.denoised
            } else if iteration % 2 == 0 {
                &self.pong_view
            } else {
                &self.ping_view
            };
            let uniform = ShadowDenoiseUniform::new(self.width, self.height, iteration, &self.params, inputs.depth_ab);
            self.queue
                .write_buffer(&self.atrous_uniforms[iteration as usize], 0, bytemuck::bytes_of(&uniform));
            let uniform_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.shadow_denoise.atrous.uniform.bind"),
                layout: &self.uniform_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.atrous_uniforms[iteration as usize].as_entire_binding(),
                }],
            });
            let atrous_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.shadow_denoise.atrous.bind"),
                layout: &self.atrous_layout,
                entries: &[
                    texture_bind(0, source),
                    texture_bind(1, inputs.depth),
                    texture_bind(2, inputs.normal),
                    texture_bind(7, destination),
                ],
            });
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("shadow-denoise-atrous"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.atrous_pipeline);
            pass.set_bind_group(0, &uniform_bind, &[]);
            pass.set_bind_group(1, &atrous_bind, &[]);
            pass.dispatch_workgroups(
                self.width.div_ceil(SHADOW_DENOISE_LOCAL_SIZE),
                self.height.div_ceil(SHADOW_DENOISE_LOCAL_SIZE),
                1,
            );
        }
    }

    fn temporal_uniform_bind(&self) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.shadow_denoise.temporal.uniform.bind"),
            layout: &self.uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: self.temporal_uniform.as_entire_binding(),
            }],
        })
    }
}

fn texture_entry(binding: u32, sample_type: wgpu::TextureSampleType) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Texture {
            sample_type,
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn storage_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::StorageTexture {
            access: wgpu::StorageTextureAccess::WriteOnly,
            format: SHADOW_DENOISE_FORMAT,
            view_dimension: wgpu::TextureViewDimension::D2,
        },
        count: None,
    }
}

fn texture_bind<'a>(binding: u32, view: &'a wgpu::TextureView) -> wgpu::BindGroupEntry<'a> {
    wgpu::BindGroupEntry {
        binding,
        resource: wgpu::BindingResource::TextureView(view),
    }
}

fn pipeline(
    device: &wgpu::Device,
    module: &wgpu::ShaderModule,
    entry_point: &'static str,
    uniform_layout: &wgpu::BindGroupLayout,
    io_layout: &wgpu::BindGroupLayout,
    label: &'static str,
) -> wgpu::ComputePipeline {
    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some(label),
        bind_group_layouts: &[Some(uniform_layout), Some(io_layout)],
        immediate_size: 0,
    });
    device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some(label),
        layout: Some(&layout),
        module,
        entry_point: Some(entry_point),
        compilation_options: wgpu::PipelineCompilationOptions::default(),
        cache: None,
    })
}

fn uniform_buffer(device: &wgpu::Device, label: &'static str) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size: std::mem::size_of::<ShadowDenoiseUniform>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn create_target(gpu: &mut GpuContext, width: u32, height: u32, label: &'static str) -> (wgpu::Texture, wgpu::TextureView) {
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
        format: SHADOW_DENOISE_FORMAT,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    gpu.account_texture(SHADOW_DENOISE_FORMAT, width, height);
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniform_tem_48_bytes() {
        assert_eq!(std::mem::size_of::<ShadowDenoiseUniform>(), 48);
        assert_eq!(std::mem::size_of::<ShadowDenoiseUniform>() % 16, 0);
    }

    #[test]
    fn uniform_leva_o_passo_e_os_parametros() {
        let params = ShadowDenoiseParams::default();
        let uniform = ShadowDenoiseUniform::new(320, 200, 2, &params, [-0.1, 0.0]);
        assert_eq!(uniform.depth_ab, [-0.1, 0.0, 0.0, 0.0]);
        assert_eq!(uniform.filter, [params.alpha, params.depth_rel, params.depth_abs, params.normal_cos]);
        assert_eq!(uniform.sizes, [320, 200, 2, params.iterations]);
    }
}
