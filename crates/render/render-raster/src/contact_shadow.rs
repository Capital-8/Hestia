//! Sombras de contato em espaço de tela (W53): sol e luzes pontuais/spot.
//!
//! Móvel encostado na parede, rodapé e objetos sobre a mesa precisam de uma sombra curta que a CSM
//! (cascatas de até 150 m) e a máscara RT não resolvem por texel. Este módulo lança um traço curto
//! (`CONTACT_SHADOW_DISTANCE_M` = 0,3 m, `CONTACT_SHADOW_STEPS` = 10) na direção da luz contra a
//! profundidade do GBuffer e grava uma visibilidade em `[0, 1]` por pixel e por luz.
//!
//! ## Rodagem e ligação no grafo
//!
//! Como o `shadow_denoise` e os computes do `rt/`, este módulo **não** mexe em `PASS_ORDER`,
//! `render-frame-graph.json`, `pipeline.rs` nem `screen.wgsl`: o coordenador liga o passe dentro do
//! nó `shadows-rt` (depois do GBuffer e antes de `direct-lighting-materials`) e adiciona a leitura
//! no `fs_direct`. A composição pretendida é `min(CSM/RT, contato)`, portanto o contato só escurece
//! onde as sombras largas deixaram passar.
//!
//! ## Saída
//!
//! Textura array `R32Float` (`D2Array`, escrita por compute, lida sem filtro) com
//! `1 + CONTACT_SHADOW_MAX_LIGHTS` camadas:
//! - camada [`SUN_LAYER`] (`0`): visibilidade do sol;
//! - camada `1 + i`: visibilidade da luz pontual/spot `i` do buffer `FrameLights`, na mesma ordem de
//!   importância de `frame_lights.rs` (as 4 primeiras).
//!
//! O `fs_direct` amostra `textureLoad(contact_shadow, coord, layer, 0).r`; cenas sem luzes têm as
//! camadas restantes em `1,0` (sem efeito).
//!
//! ## Custo
//!
//! Um dispatch de `ceil(w/8) × ceil(h/8) × layers` com no máximo 5 camadas e 10 passos por pixel:
//! o orçamento da ficha é ≤ 0,8 ms a 1280×720 (medido pelo coordenador na janela de GPU).
//!
//! O espelho CPU (valores literais) está em [`crate::contact_shadow_cpu`]; o shader é validado por
//! naga no `tests/shader_validate.rs`.

use bytemuck::{Pod, Zeroable};

use crate::gpu::GpuContext;
use crate::params::{
    CONTACT_SHADOW_DISTANCE_M, CONTACT_SHADOW_LOCAL_SIZE, CONTACT_SHADOW_MAX_LIGHTS, CONTACT_SHADOW_NORMAL_BIAS_M, CONTACT_SHADOW_STEPS,
    CONTACT_SHADOW_THICKNESS_M, CONTACT_SHADOW_THICKNESS_PER_M,
};

/// `lights.wgsl` (layout de `GpuLight` e `light_incident`) + `contact_shadow.wgsl` (o compute).
pub const CONTACT_SHADOW_SHADER: &str = concat!(include_str!("shaders/lights.wgsl"), "\n", include_str!("shaders/contact_shadow.wgsl"));
/// Formato da máscara de contato: um canal `f32` por pixel e camada (sem filtro).
pub const CONTACT_SHADOW_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;
/// Camada do sol (as luzes pontuais/spot ocupam `1 + i`).
pub const SUN_LAYER: u32 = 0;

/// Camada de contato da luz `index` do buffer `FrameLights` (`0` é a do sol).
///
/// O `fs_direct` usa `light_layer(i)` no laço das luzes; índices acima de
/// `CONTACT_SHADOW_MAX_LIGHTS − 1` não têm camada desenhada.
#[must_use]
pub const fn light_layer(index: u32) -> u32 {
    SUN_LAYER + 1 + index
}

/// Uniform do compute (64 B, `ContactShadowParams` no WGSL; o teste de naga confere).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ContactShadowUniform {
    /// `(distância m, espessura m, espessura por metro, deslocamento da normal m)`.
    pub ray: [f32; 4],
    /// `(passos, camadas, largura, altura)`.
    pub counts: [u32; 4],
    /// `(a, b)` do reverse-Z; `zw` = 0.
    pub depth: [f32; 4],
    /// Direção do sol (`xyz`) e `w` = 1 quando há sol para traçar (0 = noite/abaixo do horizonte).
    pub sun: [f32; 4],
}

/// O que o passe fez neste frame (estatísticas do frame).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContactShadowRun {
    pub executed: bool,
    /// Camadas efetivamente desenhadas (sol + luzes), no máximo `1 + CONTACT_SHADOW_MAX_LIGHTS`.
    pub layers: u32,
    pub steps: u32,
    pub width: u32,
    pub height: u32,
}

struct ContactTargets {
    key: (u32, u32),
    view: wgpu::TextureView,
}

/// Passe compute da sombra de contato.
pub struct ContactShadowPass {
    device: wgpu::Device,
    pipeline: wgpu::ComputePipeline,
    frame_layout: wgpu::BindGroupLayout,
    bind_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    targets: Option<ContactTargets>,
    run: Option<ContactShadowRun>,
}

/// Entradas de [`ContactShadowPass::record`].
pub struct ContactShadowInputs<'a> {
    /// `FrameUniforms` (o mesmo buffer do `fs_direct`; o passe monta o bind group com o layout de compute).
    pub frame: &'a wgpu::Buffer,
    /// Profundidade reverse-Z do GBuffer.
    pub depth: &'a wgpu::TextureView,
    /// Normal geométrica octaédrica do GBuffer (origem e teste de `n·l`).
    pub geom_normal: &'a wgpu::TextureView,
    /// `LightsCount` das luzes pontuais/spot (`FrameLights::point_count_buffer`).
    pub lights_count: &'a wgpu::Buffer,
    /// `array<GpuLight>` (`FrameLights::point_storage_buffer`).
    pub lights: &'a wgpu::Buffer,
}

impl ContactShadowPass {
    /// Compila o compute e cria o uniform. A textura nasce no primeiro [`Self::prepare`].
    #[must_use]
    pub fn new(gpu: &mut GpuContext) -> Self {
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.contact_shadow"),
            source: wgpu::ShaderSource::Wgsl(CONTACT_SHADOW_SHADER.into()),
        });
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.contact_shadow.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<crate::pipeline::FrameUniforms>() as u64),
                },
                count: None,
            }],
        });
        let texture_entry = |binding: u32, sample_type: wgpu::TextureSampleType| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::Texture {
                sample_type,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let bind_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.contact_shadow.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<ContactShadowUniform>() as u64),
                    },
                    count: None,
                },
                texture_entry(1, wgpu::TextureSampleType::Depth),
                texture_entry(2, wgpu::TextureSampleType::Float { filterable: false }),
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<crate::lights::LightsCount>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: CONTACT_SHADOW_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                    },
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.contact_shadow.pipeline_layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&bind_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.contact_shadow.pipeline"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("cs_contact_shadow"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let uniform_size = std::mem::size_of::<ContactShadowUniform>() as u64;
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.contact_shadow.uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        gpu.account_buffer(uniform_size);
        Self {
            device: gpu.device.clone(),
            pipeline,
            frame_layout,
            bind_layout,
            uniform,
            targets: None,
            run: None,
        }
    }

    /// Prepara o frame: alvos para `(width, height)`, uniform e o registro do passe.
    ///
    /// `light_count` é o número de luzes pontuais/spot no buffer; só as
    /// [`CONTACT_SHADOW_MAX_LIGHTS`] primeiras (as mais importantes) ganham camada. `sun_dir` é a
    /// direção unitária da superfície para o sol; com `z ≤ 0` a camada do sol fica livre (1,0).
    pub fn prepare(&mut self, gpu: &mut GpuContext, width: u32, height: u32, light_count: u32, sun_dir: [f32; 3], depth_ab: [f32; 2]) -> ContactShadowRun {
        let key = (width.max(1), height.max(1));
        if self.targets.as_ref().map(|targets| targets.key) != Some(key) {
            self.targets = Some(self.build_targets(gpu, key));
        }
        let lights = light_count.min(CONTACT_SHADOW_MAX_LIGHTS);
        let layers = 1 + lights;
        let sun_enabled = sun_dir[2].is_finite() && sun_dir[2] > 0.0;
        let uniform = ContactShadowUniform {
            ray: [
                CONTACT_SHADOW_DISTANCE_M,
                CONTACT_SHADOW_THICKNESS_M,
                CONTACT_SHADOW_THICKNESS_PER_M,
                CONTACT_SHADOW_NORMAL_BIAS_M,
            ],
            counts: [CONTACT_SHADOW_STEPS, layers, key.0, key.1],
            depth: [depth_ab[0], depth_ab[1], 0.0, 0.0],
            sun: [sun_dir[0], sun_dir[1], sun_dir[2], if sun_enabled { 1.0 } else { 0.0 }],
        };
        gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        let run = ContactShadowRun {
            executed: true,
            layers,
            steps: CONTACT_SHADOW_STEPS,
            width: key.0,
            height: key.1,
        };
        self.run = Some(run);
        run
    }

    /// Grava o compute no encoder (depois de `prepare`).
    pub fn record(&self, encoder: &mut wgpu::CommandEncoder, inputs: &ContactShadowInputs<'_>) {
        let (Some(targets), Some(run)) = (self.targets.as_ref(), self.run) else {
            return;
        };
        let frame_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.contact_shadow.frame.bind"),
            layout: &self.frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: inputs.frame.as_entire_binding(),
            }],
        });
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.contact_shadow.bind"),
            layout: &self.bind_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(inputs.depth),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(inputs.geom_normal),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: inputs.lights_count.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: inputs.lights.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&targets.view),
                },
            ],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("contact-shadow"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &frame_bind, &[]);
        pass.set_bind_group(1, &bind, &[]);
        pass.dispatch_workgroups(
            run.width.div_ceil(CONTACT_SHADOW_LOCAL_SIZE),
            run.height.div_ceil(CONTACT_SHADOW_LOCAL_SIZE),
            run.layers,
        );
    }

    /// Visão `D2Array` da máscara (camada 0 = sol), para o grupo 2 do `fs_direct`.
    #[must_use]
    pub fn view(&self) -> Option<&wgpu::TextureView> {
        self.targets.as_ref().map(|targets| &targets.view)
    }

    /// Último registro de `prepare` (estatísticas do frame).
    #[must_use]
    pub fn last_run(&self) -> Option<ContactShadowRun> {
        self.run
    }

    /// Bytes de textura da máscara (todas as camadas).
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        self.targets.as_ref().map_or(0, |targets| {
            crate::gpu::texture_bytes_for(CONTACT_SHADOW_FORMAT, targets.key.0, targets.key.1) * u64::from(1 + CONTACT_SHADOW_MAX_LIGHTS)
        })
    }

    fn build_targets(&self, gpu: &mut GpuContext, key: (u32, u32)) -> ContactTargets {
        let layers = 1 + CONTACT_SHADOW_MAX_LIGHTS;
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("contact.shadow"),
            size: wgpu::Extent3d {
                width: key.0,
                height: key.1,
                depth_or_array_layers: layers,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: CONTACT_SHADOW_FORMAT,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        gpu.texture_bytes += crate::gpu::texture_bytes_for(CONTACT_SHADOW_FORMAT, key.0, key.1) * u64::from(layers);
        let view = texture.create_view(&wgpu::TextureViewDescriptor {
            label: Some("contact.shadow.view"),
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        ContactTargets { key, view }
    }
}
