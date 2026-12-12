//! Passe de balanço de branco automático (`G-foto`) em compute leve.
//!
//! Amostra 1 em cada 16 pixels do HDR, descarta céu (`depth == 0`) e emissivos extremos, resolve
//! o ganho gray-world normalizado por luminância Rec.709 e grava os 16 B diretamente para o
//! `TonemapPass::copy_awb_from`, sem readback na CPU.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::photo_cpu::{AWB_CHANNEL_MAX, AWB_LUMA_MAX};

pub const AWB_SHADER: &str = include_str!("shaders/awb.wgsl");

/// Passo de subamostragem espacial do AWB (`4 × 4` = 1 amostra por 16 pixels).
// spec: G-foto §Parte A.2 — amostragem subamostrada para custo < 0,15 ms @ 1080p.
const AWB_STRIDE: u32 = 4;
/// Lado do grupo compute (`8 × 8` threads = cobre 32 × 32 px por workgroup).
// spec: G-foto §Parte A.2 — redução por grupo compute.
const AWB_WG_SIZE: u32 = 8;
/// Retenção temporal do ganho AWB na prévia ao vivo (suaviza transições de exposição/câmera).
// spec: G-foto §Parte A.2 — amortecimento suave de ~15 frames a 60 fps.
const AWB_RETENTION_PREVIEW: f32 = 0.88;

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
struct AwbUniform {
    params: [f32; 4],
    // x = fração da cor da luz preservada (0 = neutraliza tudo, como sempre); yzw livres.
    extra: [f32; 4],
}

pub struct AwbPass {
    clear_pipeline: wgpu::ComputePipeline,
    accum_pipeline: wgpu::ComputePipeline,
    solve_pipeline: wgpu::ComputePipeline,
    texture_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    result: wgpu::Buffer,
    group0: wgpu::BindGroup,
}

/// Entradas de uma passada do balanço de branco automático (AWB).
#[derive(Clone, Copy)]
pub struct AwbInputs<'a> {
    pub hdr_view: &'a wgpu::TextureView,
    pub depth_view: &'a wgpu::TextureView,
    pub width: u32,
    pub height: u32,
    pub fresh: bool,
    /// 0.2.9 — fração (0..1) da dominante de cor que o AWB deixa passar (pôr do sol dourado). 0 = como sempre.
    pub keep_cast: f32,
}

impl AwbPass {
    #[must_use]
    pub fn new(device: &wgpu::Device) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.awb"),
            source: wgpu::ShaderSource::Wgsl(AWB_SHADER.into()),
        });
        let rw_storage = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Storage { read_only: false },
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };
        let group0_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.awb.buffers"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<AwbUniform>() as u64),
                    },
                    count: None,
                },
                rw_storage(1),
                rw_storage(2),
                rw_storage(3),
            ],
        });
        let texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.awb.textures"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.awb.layout"),
            bind_group_layouts: &[Some(&group0_layout), Some(&texture_layout)],
            immediate_size: 0,
        });
        let make_pipeline = |entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: Some(&layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.awb.uniform"),
            size: std::mem::size_of::<AwbUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let accum = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.awb.accum"),
            size: 16,
            usage: wgpu::BufferUsages::STORAGE,
            mapped_at_creation: false,
        });
        let state = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.awb.state"),
            contents: bytemuck::cast_slice(&[1.0_f32, 1.0, 1.0, 0.0]),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let result = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.awb.result"),
            contents: bytemuck::cast_slice(&[1.0_f32, 1.0, 1.0, 1.0]),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST,
        });
        let group0 = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.awb.buffers.bind"),
            layout: &group0_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: accum.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: state.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: result.as_entire_binding(),
                },
            ],
        });
        Self {
            clear_pipeline: make_pipeline("cs_clear"),
            accum_pipeline: make_pipeline("cs_accumulate"),
            solve_pipeline: make_pipeline("cs_solve"),
            texture_layout,
            uniform,
            result,
            group0,
        }
    }

    /// Executa os 3 passes do AWB e grava `[r, g, b, 1]` em [`Self::result_buffer`].
    pub fn encode(&self, device: &wgpu::Device, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, inputs: AwbInputs<'_>) {
        queue.write_buffer(
            &self.uniform,
            0,
            bytemuck::bytes_of(&AwbUniform {
                params: [AWB_RETENTION_PREVIEW, if inputs.fresh { 1.0 } else { 0.0 }, AWB_LUMA_MAX, AWB_CHANNEL_MAX],
                extra: [inputs.keep_cast.clamp(0.0, 1.0), 0.0, 0.0, 0.0],
            }),
        );
        let tex_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.awb.textures.bind"),
            layout: &self.texture_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.hdr_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(inputs.depth_view),
                },
            ],
        });
        let samples_x = inputs.width.max(1).div_ceil(AWB_STRIDE);
        let samples_y = inputs.height.max(1).div_ceil(AWB_STRIDE);
        let gx = samples_x.div_ceil(AWB_WG_SIZE);
        let gy = samples_y.div_ceil(AWB_WG_SIZE);

        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("awb.clear"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.clear_pipeline);
            pass.set_bind_group(0, &self.group0, &[]);
            pass.set_bind_group(1, &tex_bind, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("awb.accumulate"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.accum_pipeline);
            pass.set_bind_group(0, &self.group0, &[]);
            pass.set_bind_group(1, &tex_bind, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("awb.solve"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.solve_pipeline);
            pass.set_bind_group(0, &self.group0, &[]);
            pass.set_bind_group(1, &tex_bind, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
    }

    /// Buffer GPU de 16 B (`vec4<f32>`) com `[gain_r, gain_g, gain_b, 1.0]`.
    #[must_use]
    pub fn result_buffer(&self) -> &wgpu::Buffer {
        &self.result
    }

    /// Restaura os 16 bytes do ganho AWB no buffer GPU (usado no estágio de tonemap da linha de montagem).
    pub fn write_result_bytes(&self, queue: &wgpu::Queue, bytes: &[u8; 16]) {
        queue.write_buffer(&self.result, 0, bytes);
    }
}
