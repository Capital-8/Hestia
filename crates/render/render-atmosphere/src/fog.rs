//! Névoa de altura exponencial e perspectiva aérea independentes do frame graph (W15b).
//!
//! Módulo isolado: densidade exponencial na altitude (`SPEC-ATMOSFERA-V2 §1.5`, lacuna da
//! densidade), marcha de `steps` passos com o espalhamento direcional do sol (§2.2/§2.3) e
//! transmitância de Beer–Lambert. A referência é [`crate::fog_cpu`] (mesma matemática, testada com
//! literais); aqui ficam as constantes do WGSL, o uniforme e o passe de compute. Nada aqui conhece
//! o grafo, `render-service`, `render-raster` ou `render-post`: o coordenador liga depois.
//!
//! Entradas: profundidade reverse-Z (`Depth32Float`, `0` = céu), câmera, sol e os três campos do
//! contrato (`density`, `height`, `steps`). Saída (textura própria `Rgba32Float`): `rgb` =
//! radiância em-espalhada (cd/m² linear) e `a` = transmitância; o ligador compõe
//! `cena · a + rgb`. Densidade 0 devolve exatamente `(0, 0, 0, 1)`.
//!
//! Desvios declarados nesta frente: perfil exponencial ancorado no chão (`base = 0`, o contrato não
//! expõe `fog_base`) em vez da laje `[base, base+height]` do Enscape — assim a perspectiva aérea
//! não desaparece acima da laje; sem jitter (determinismo bit a bit); só espalhamento simples do
//! sol (sem atenuação do sol dentro da névoa nem ambiente), como pede a ficha.

use bytemuck::{Pod, Zeroable};

use crate::fog_cpu::FogParams;

/// Shader da névoa (ponto de entrada `cs_fog`).
pub const FOG_WGSL: &str = include_str!("shaders/fog.wgsl");

// ---------------------------------------------------------------------------------------------
// Constantes — SPEC-ATMOSFERA-V2 §1.5/§2.2/§7.2
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §2.2 — anisotropia da fase de Henyey–Greenstein da névoa (g = 0,8).
pub const FOG_PHASE_G: f32 = 0.8;
// spec: SPEC-ATMOSFERA-V2 §7.2 — passos quando `fog_steps = 0` (auto), dentro da faixa 8…128.
pub const FOG_STEPS_DEFAULT: u32 = 32;
// spec: SPEC-ATMOSFERA-V2 §7.2 — teto de passos da névoa (128).
pub const FOG_STEPS_MAX: u32 = 128;
// spec: SPEC-ATMOSFERA-V2 §7.2 — altura mínima da camada (1 m; evita divisão por zero).
pub const FOG_HEIGHT_MIN_M: f32 = 1.0;
// spec: SPEC-ATMOSFERA-V2 §7.2 — altura máxima da camada (500 m).
pub const FOG_HEIGHT_MAX_M: f32 = 500.0;

/// Uniforme do passe de névoa (144 B), espelho de `FogFrame` em `fog.wgsl`.
///
/// `fog` guarda `(density, height_m, passos, 0)`; `screen` guarda `(largura, altura, 1/largura,
/// 1/altura)`. `sun_irradiance` é a irradiância que chega à névoa (lx na ligação física).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct FogUniform {
    /// Inversa da view-projection usada para reconstruir a posição de mundo.
    pub inv_view_proj: [[f32; 4]; 4],
    /// Posição da câmera (mundo, Z-up); `w` = 1.
    pub camera_pos: [f32; 4],
    /// Direção do sol normalizada (mundo, Z-up; aponta para o sol); `w` = 0.
    pub sun_dir: [f32; 4],
    /// Irradiância solar na névoa (RGB); `w` = 0.
    pub sun_irradiance: [f32; 4],
    /// `(densidade m⁻¹, altura m, passos, 0)` — a mesma ordem de `FogParams`.
    pub fog: [f32; 4],
    /// `(largura, altura, 1/largura, 1/altura)` do alvo.
    pub screen: [f32; 4],
}

impl FogUniform {
    /// Monta o uniforme do quadro a partir dos parâmetros do contrato e da iluminação.
    ///
    /// `steps = 0` (auto) vira [`FOG_STEPS_DEFAULT`]; a altura é limitada a
    /// [`FOG_HEIGHT_MIN_M`]…[`FOG_HEIGHT_MAX_M`] para a marcha nunca dividir por zero.
    ///
    /// # Panics
    /// Se `width` ou `height` forem zero (alvo vazio).
    #[must_use]
    pub fn new(
        width: u32,
        height: u32,
        inv_view_proj: [[f32; 4]; 4],
        camera_pos: [f32; 3],
        params: &FogParams,
        sun_dir: [f32; 3],
        sun_irradiance: [f32; 3],
    ) -> Self {
        assert!(width > 0 && height > 0, "FogUniform: alvo vazio");
        let steps = params.effective_steps();
        let (w, h) = (width as f32, height as f32);
        Self {
            inv_view_proj,
            camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
            sun_dir: [sun_dir[0], sun_dir[1], sun_dir[2], 0.0],
            sun_irradiance: [sun_irradiance[0], sun_irradiance[1], sun_irradiance[2], 0.0],
            fog: [params.density, params.height.clamp(FOG_HEIGHT_MIN_M, FOG_HEIGHT_MAX_M), steps as f32, 0.0],
            screen: [w, h, 1.0 / w, 1.0 / h],
        }
    }
}

/// Entradas do passe: a profundidade reverse-Z do GBuffer (`0` = céu).
pub struct FogInputs<'a> {
    /// `Depth32Float` reverse-Z, resolução cheia.
    pub depth: &'a wgpu::TextureView,
}

/// Saída do passe: `rgba32float` com `rgb` = radiância e `a` = transmitância.
pub struct FogOutputs<'a> {
    /// Textura de destino (`Rgba32Float`, escrita por storage).
    pub result: &'a wgpu::TextureView,
}

/// Passe de névoa (W15b): uniforme, pipeline de compute e a textura de saída própria.
pub struct FogGpu {
    device: wgpu::Device,
    width: u32,
    height: u32,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    inputs_layout: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    result: wgpu::Texture,
    result_view: wgpu::TextureView,
}

impl FogGpu {
    /// Cria o pipeline de compute e a textura de saída para um alvo `width × height`.
    ///
    /// # Panics
    /// Se `width` ou `height` forem zero.
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32) -> Self {
        assert!(width > 0 && height > 0, "FogGpu: alvo vazio");
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.fog.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<FogUniform>() as u64),
                },
                count: None,
            }],
        });
        let inputs_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.fog.inputs"),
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
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba32Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let result = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.fog.result"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let result_view = result.create_view(&wgpu::TextureViewDescriptor::default());
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.fog.uniform"),
            size: std::mem::size_of::<FogUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.fog.frame"),
            layout: &frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.fog.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&inputs_layout)],
            immediate_size: 0,
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.fog"),
            source: wgpu::ShaderSource::Wgsl(FOG_WGSL.into()),
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.fog.march"),
            layout: Some(&pipeline_layout),
            module: &module,
            entry_point: Some("cs_fog"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        Self {
            device: device.clone(),
            width,
            height,
            uniform,
            frame_bind,
            inputs_layout,
            pipeline,
            result,
            result_view,
        }
    }

    /// Textura de saída (`rgb` radiância, `a` transmitância).
    #[must_use]
    pub const fn result(&self) -> &wgpu::Texture {
        &self.result
    }

    /// View da textura de saída.
    #[must_use]
    pub const fn result_view(&self) -> &wgpu::TextureView {
        &self.result_view
    }

    /// Atalho para [`Self::encode`] com a saída interna.
    #[must_use]
    pub const fn outputs(&self) -> FogOutputs<'_> {
        FogOutputs { result: &self.result_view }
    }

    /// Grava o uniforme do quadro (entradas do passe).
    pub fn set_frame(&self, queue: &wgpu::Queue, frame: &FogUniform) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(frame));
    }

    /// Executa a marcha da névoa sobre a profundidade informada (depois de [`Self::set_frame`]).
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &FogInputs<'_>, outputs: &FogOutputs<'_>) {
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.fog.inputs"),
            layout: &self.inputs_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.depth),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(outputs.result),
                },
            ],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("fog-march"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.frame_bind, &[]);
        pass.set_bind_group(1, &bind, &[]);
        pass.dispatch_workgroups(self.width.div_ceil(8), self.height.div_ceil(8), 1);
    }
}
