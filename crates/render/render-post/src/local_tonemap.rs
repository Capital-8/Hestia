//! Passe de tonemap local (`G-foto`): downsample ¼ da luminância HDR + bilateral separável 9-tap.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::photo_cpu::LOCAL_TONEMAP_SIGMA_R;

pub const LOCAL_TONEMAP_SHADER: &str = include_str!("shaders/local_tonemap.wgsl");

/// Fator de redução de escala da camada base do tonemap local (`¼` da largura e altura).
// spec: G-foto §Parte A.1 — base de baixa frequência em ¼ de resolução para custo < 0,4 ms @ 1080p.
const BASE_DOWNSCALE: u32 = 4;
/// Lado do grupo compute (`8 × 8` threads por bloco).
// spec: G-foto §Parte A.1 — tamanho padrão de grupo compute 2D.
const WG_SIZE: u32 = 8;

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
struct LocalToneUniform {
    dims: [u32; 4],
    settings: [f32; 4],
}

pub struct LocalTonemapPass {
    down_pipeline: wgpu::ComputePipeline,
    bilateral_h_pipeline: wgpu::ComputePipeline,
    bilateral_v_pipeline: wgpu::ComputePipeline,
    io_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    width: u32,
    height: u32,
    base_a_tex: wgpu::Texture,
    base_a_view: wgpu::TextureView,
    base_b_tex: wgpu::Texture,
    base_b_view: wgpu::TextureView,
    _dummy_tex: wgpu::Texture,
    dummy_view: wgpu::TextureView,
}

impl LocalTonemapPass {
    #[must_use]
    pub fn new(device: &wgpu::Device) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.local_tonemap"),
            source: wgpu::ShaderSource::Wgsl(LOCAL_TONEMAP_SHADER.into()),
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.local_tonemap.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<LocalToneUniform>() as u64),
                },
                count: None,
            }],
        });
        let io_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.local_tonemap.io"),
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
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.local_tonemap.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&io_layout)],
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
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.local_tonemap.params"),
            contents: bytemuck::bytes_of(&LocalToneUniform {
                dims: [1, 1, 1, 1],
                settings: [1.0, LOCAL_TONEMAP_SIGMA_R, 0.0, 0.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.local_tonemap.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let (base_a_tex, base_a_view) = create_base_texture(device, 1, 1, "hestia.local_tonemap.a");
        let (base_b_tex, base_b_view) = create_base_texture(device, 1, 1, "hestia.local_tonemap.b");
        let (dummy_tex, dummy_view) = create_base_texture(device, 1, 1, "hestia.local_tonemap.dummy");

        Self {
            down_pipeline: make_pipeline("cs_downsample"),
            bilateral_h_pipeline: make_pipeline("cs_bilateral_h"),
            bilateral_v_pipeline: make_pipeline("cs_bilateral_v"),
            io_layout,
            uniform,
            uniform_bind,
            width: 1,
            height: 1,
            base_a_tex,
            base_a_view,
            base_b_tex,
            base_b_view,
            _dummy_tex: dummy_tex,
            dummy_view,
        }
    }

    fn ensure_size(&mut self, device: &wgpu::Device, src_w: u32, src_h: u32) -> (u32, u32) {
        let bw = (src_w.max(1) / BASE_DOWNSCALE).max(1);
        let bh = (src_h.max(1) / BASE_DOWNSCALE).max(1);
        if self.width != bw || self.height != bh {
            let (a_tex, a_view) = create_base_texture(device, bw, bh, "hestia.local_tonemap.a");
            let (b_tex, b_view) = create_base_texture(device, bw, bh, "hestia.local_tonemap.b");
            self.base_a_tex = a_tex;
            self.base_a_view = a_view;
            self.base_b_tex = b_tex;
            self.base_b_view = b_view;
            self.width = bw;
            self.height = bh;
        }
        (bw, bh)
    }

    fn io_bind(&self, device: &wgpu::Device, src: &wgpu::TextureView, dst: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.local_tonemap.io.bind"),
            layout: &self.io_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(src),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(dst),
                },
            ],
        })
    }

    /// Calcula a camada base `log2(L)` em ¼ de resolução e retorna a view pronta para o `tonemap`.
    pub fn encode(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        hdr_view: &wgpu::TextureView,
        src_w: u32,
        src_h: u32,
    ) -> &wgpu::TextureView {
        let (bw, bh) = self.ensure_size(device, src_w, src_h);
        queue.write_buffer(
            &self.uniform,
            0,
            bytemuck::bytes_of(&LocalToneUniform {
                dims: [src_w.max(1), src_h.max(1), bw, bh],
                settings: [1.0, LOCAL_TONEMAP_SIGMA_R, 0.0, 0.0],
            }),
        );
        let bind_down = self.io_bind(device, hdr_view, &self.base_a_view);
        let bind_h = self.io_bind(device, &self.base_a_view, &self.base_b_view);
        let bind_v = self.io_bind(device, &self.base_b_view, &self.base_a_view);
        let gx = bw.div_ceil(WG_SIZE);
        let gy = bh.div_ceil(WG_SIZE);

        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("local_tonemap.down"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.down_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_down, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("local_tonemap.bilateral_h"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.bilateral_h_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_h, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("local_tonemap.bilateral_v"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.bilateral_v_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_v, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        &self.base_a_view
    }

    #[must_use]
    pub fn dummy_view(&self) -> &wgpu::TextureView {
        &self.dummy_view
    }

    #[must_use]
    pub fn output_view(&self) -> &wgpu::TextureView {
        &self.base_a_view
    }
}

fn create_base_texture(device: &wgpu::Device, width: u32, height: u32, label: &str) -> (wgpu::Texture, wgpu::TextureView) {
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
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}
