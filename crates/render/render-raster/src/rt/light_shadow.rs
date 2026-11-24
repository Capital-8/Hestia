//! Passe `light-shadow` (W19a/F4.3-estendido): sombra por raio das luzes pontual e spot.
//!
//! Para cada light com `castShadow` (até [`crate::params::RT_LIGHT_SHADOW_MAX`], as mais relevantes
//! pela ordenação de `frame_lights.rs`), lança um raio de cada pixel visível até a posição da luz,
//! contra o **mesmo BVH de mundo** e com o **mesmo desvio de origem** (`RT_ORIGIN_OFFSET_*`) da
//! sombra do Sol. Grava uma visibilidade em [0, 1] por (pixel, luz) numa textura array `R32Float`.
//! Com [`crate::params::RT_LIGHT_SHADOW_PENUMBRA_SAMPLES`] = 1 (padrão) a máscara é 0 ou 1.
//!
//! Roda **dentro** do nó `shadows-rt` do frame graph (como o AO dentro de `ambient-ibl-ssao`), sem
//! mudar `PASS_ORDER` nem `render-frame-graph.json`. O `fs_direct` multiplica a contribuição da luz
//! pela camada `info.y` quando o `LightsCount.count.z` diz que aquele layer foi desenhado; sem BVH,
//! sem `castShadow` ou sem sombras, `count.z` fica 0 e a máscara não é lida (comportamento de hoje).
//!
//! `R32Float` porque o WebGPU core não tem `r8unorm`/`r16float` como *storage texture* em compute;
//! é o mesmo formato da máscara do Sol (`RT_SHADOW_FORMAT`), não filtrável, lido por `textureLoad`.
//!
//! `WGSL`: `lights.wgsl` (layout da luz) + `rt_core.wgsl` (travessia) + `rt_light_shadow.wgsl`.

use bytemuck::{Pod, Zeroable};

use super::bvh_gpu::GpuBvh;
use crate::gpu::GpuContext;
use crate::params::RT_LIGHT_SHADOW_LOCAL_SIZE;

/// Formato da máscara de visibilidade por luz (escrita em compute, leitura sem filtro).
pub const RT_LIGHT_SHADOW_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;

/// `lights.wgsl` define `GpuLight`; `rt_core.wgsl` a travessia; `rt_light_shadow.wgsl` o entry point.
const SHADER: &str = concat!(
    include_str!("../shaders/lights.wgsl"),
    "\n",
    include_str!("rt_core.wgsl"),
    include_str!("rt_light_shadow.wgsl")
);

/// Parâmetros do passe, espelho de `struct RtLightParams` do WGSL (48 bytes, múltiplo de 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct RtLightShadowParams {
    /// `x`: camadas a processar; `y`: largura; `z`: altura; `w`: amostras de penumbra (1 = dura).
    pub counts: [u32; 4],
    /// `x`: deslocamento base da normal; `y`: por `|p|`; `z`: por `|z_view|`; `w`: `t_min` base.
    pub offsets: [f32; 4],
    /// `x`: `t_min` por `|z_view|`; `y`: raio da fonte para a penumbra; `zw`: 0.
    pub ray: [f32; 4],
}

/// Entradas do passe: o uniform de frame, o GBuffer, o BVH, as luzes com sombra e a máscara.
pub struct RtLightShadowInputs<'a> {
    /// Uniform de frame (`FrameUniforms`), para reconstruir a posição de mundo.
    pub frame: &'a wgpu::Buffer,
    /// BVH de mundo em GPU (o mesmo da sombra do Sol).
    pub bvh: &'a GpuBvh,
    /// Profundidade reverse-Z do GBuffer.
    pub depth: &'a wgpu::TextureView,
    /// Normal geométrica (octaédrica) do GBuffer: origem deslocada.
    pub geom_normal: &'a wgpu::TextureView,
    /// Normal de sombreamento do GBuffer: decide se o pixel pode receber a luz (como o `fs_direct`).
    pub normal_rough: &'a wgpu::TextureView,
    /// Luzes com `castShadow`, na ordem das camadas (`info.y`), até `RT_LIGHT_SHADOW_MAX` registros.
    pub shadow_lights: &'a wgpu::Buffer,
    /// Máscara `R32Float` em array, uma camada por luz (visão `D2Array`).
    pub mask: &'a wgpu::TextureView,
}

/// Recursos do passe: pipeline de compute, layouts e o uniform de parâmetros.
pub struct RtLightShadowPass {
    pipeline: wgpu::ComputePipeline,
    frame_layout: wgpu::BindGroupLayout,
    scene_layout: wgpu::BindGroupLayout,
    params: wgpu::Buffer,
}

impl RtLightShadowPass {
    /// Compila o passe (a máscara é do `FrameLights`, que também manda no grupo 3 do `fs_direct`).
    #[must_use]
    pub fn new(gpu: &GpuContext) -> Self {
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.rt.light_shadow"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.rt.light_shadow.frame"),
            entries: &[uniform_entry(0, std::mem::size_of::<crate::pipeline::FrameUniforms>() as u64)],
        });
        let scene_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.rt.light_shadow.scene"),
            entries: &[
                uniform_entry(0, std::mem::size_of::<RtLightShadowParams>() as u64),
                texture_entry(1, wgpu::TextureSampleType::Depth),
                texture_entry(2, wgpu::TextureSampleType::Float { filterable: false }),
                texture_entry(3, wgpu::TextureSampleType::Float { filterable: false }),
                storage_entry(4),
                storage_entry(5),
                storage_entry(6),
                wgpu::BindGroupLayoutEntry {
                    binding: 7,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: RT_LIGHT_SHADOW_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                    },
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.rt.light_shadow.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&scene_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.rt.light_shadow.pipeline"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("light_shadow_main"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let params = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.rt.light_shadow.params"),
            size: std::mem::size_of::<RtLightShadowParams>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            pipeline,
            frame_layout,
            scene_layout,
            params,
        }
    }

    /// Grava o dispatch no `encoder`. Devolve o número de raios lançados (limite superior:
    /// `pixels × camadas × amostras de penumbra`).
    pub fn record(&self, gpu: &GpuContext, encoder: &mut wgpu::CommandEncoder, inputs: &RtLightShadowInputs<'_>, params: &RtLightShadowParams) -> u64 {
        gpu.queue.write_buffer(&self.params, 0, bytemuck::bytes_of(params));
        let frame_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.light_shadow.frame.bind"),
            layout: &self.frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: inputs.frame.as_entire_binding(),
            }],
        });
        let scene_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.light_shadow.scene.bind"),
            layout: &self.scene_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.params.as_entire_binding(),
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
                    resource: wgpu::BindingResource::TextureView(inputs.normal_rough),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: inputs.bvh.nodes.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: inputs.bvh.tris.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: inputs.shadow_lights.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(inputs.mask),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("light-shadow"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &frame_bind, &[]);
            pass.set_bind_group(1, &scene_bind, &[]);
            let local = RT_LIGHT_SHADOW_LOCAL_SIZE;
            pass.dispatch_workgroups(params.counts[1].div_ceil(local), params.counts[2].div_ceil(local), params.counts[0].max(1));
        }
        u64::from(params.counts[1]) * u64::from(params.counts[2]) * u64::from(params.counts[0]) * u64::from(params.counts[3].max(1))
    }
}

fn uniform_entry(binding: u32, min_size: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(min_size),
        },
        count: None,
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
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

/// Texto do shader (o teste de naga valida o mesmo módulo que a GPU compila).
#[must_use]
pub const fn shader_source() -> &'static str {
    SHADER
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parametros_do_passe_tem_48_bytes() {
        assert_eq!(std::mem::size_of::<RtLightShadowParams>(), 48);
        assert_eq!(std::mem::size_of::<RtLightShadowParams>() % 16, 0);
    }
}
