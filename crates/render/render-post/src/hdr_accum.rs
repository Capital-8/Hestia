//! Acumulador linear HDR em GPU para captura still com OIDN (`G-027-final`).
//!
//! Soma as amostras rasterizadas em buffer linear `array<vec4<f32>>` (`.rgb = soma ponderada`,
//! `.a = soma dos pesos`), mantendo a média das `N` amostras em espaço HDR linear para o denoiser
//! de IA rodar **uma única vez** no fim sobre a imagem acumulada, antes da cadeia completa de pós.

use bytemuck::{Pod, Zeroable};

/// Lado do grupo de trabalho 2D do acumulador HDR (`8×8`).
// spec: ficha G-pathtrace / G-denoise — bloco 8×8 padrão de compute RDNA/GCN.
pub const HDR_ACCUM_WORKGROUP_SIZE: u32 = 8;

/// Teto seguro de valor finito IEEE-754 `rgba16float` ao resolver o acumulador para `targets.hdr`.
// fonte: IEEE 754-2008 binary16 máximo finito representável.
const HDR_F16_MAX: f32 = 65504.0;

/// Uniforme do acumulador HDR linear (`16 B`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct HdrAccumUniform {
    pub width: u32,
    pub height: u32,
    pub weight: f32,
    pub reset: u32,
}

pub const HDR_ACCUM_WGSL: &str = r#"
struct HdrAccumUniform {
    width: u32,
    height: u32,
    weight: f32,
    reset: u32,
};

@group(0) @binding(0) var<uniform> params: HdrAccumUniform;
@group(0) @binding(1) var<storage, read_write> accum: array<vec4<f32>>;
@group(0) @binding(2) var src_hdr: texture_2d<f32>;

fn finite_non_neg(v: vec3<f32>) -> vec3<f32> {
    let safe = max(v, vec3<f32>(0.0));
    let nan_mask = safe != safe;
    return select(safe, vec3<f32>(0.0), nan_mask);
}

@compute @workgroup_size(8, 8, 1)
fn cs_accum(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= params.width || gid.y >= params.height) {
        return;
    }
    let idx = gid.y * params.width + gid.x;
    let rgb = finite_non_neg(textureLoad(src_hdr, vec2<i32>(i32(gid.x), i32(gid.y)), 0).rgb);
    let sample_weighted = vec4<f32>(rgb * params.weight, params.weight);
    if (params.reset != 0u) {
        accum[idx] = sample_weighted;
    } else {
        accum[idx] = accum[idx] + sample_weighted;
    }
}
"#;

pub const HDR_RESOLVE_WGSL: &str = r#"
struct HdrAccumUniform {
    width: u32,
    height: u32,
    weight: f32,
    reset: u32,
};

@group(0) @binding(0) var<uniform> params: HdrAccumUniform;
@group(0) @binding(1) var<storage, read> accum: array<vec4<f32>>;
@group(0) @binding(2) var dst_hdr: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn cs_resolve(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= params.width || gid.y >= params.height) {
        return;
    }
    let idx = gid.y * params.width + gid.x;
    let sum = accum[idx];
    let w = max(sum.a, 1e-6);
    let avg = clamp(sum.rgb / w, vec3<f32>(0.0), vec3<f32>(65504.0));
    textureStore(dst_hdr, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(avg, 1.0));
}
"#;

/// Atualiza o peso total acumulado ao registrar ou reiniciar uma amostra.
#[must_use]
pub fn next_accum_weight(prev_weight: f32, weight: f32, reset: bool) -> f32 {
    let w = if weight.is_finite() && weight > 0.0 { weight } else { 0.0 };
    if reset {
        w
    } else {
        prev_weight + w
    }
}

/// Acumulador HDR linear `vec4<f32>` sob demanda para captura still.
pub struct StillHdrAccumPass {
    accum: wgpu::Buffer,
    uniform: wgpu::Buffer,
    accum_layout: wgpu::BindGroupLayout,
    resolve_layout: wgpu::BindGroupLayout,
    accum_pipeline: wgpu::ComputePipeline,
    resolve_pipeline: wgpu::ComputePipeline,
    width: u32,
    height: u32,
    buffer_bytes: u64,
    total_weight: f32,
}

impl StillHdrAccumPass {
    /// Aloca buffer linear `width × height × 16 B` e pipelines de soma/resolução.
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32) -> Self {
        let width = width.max(1);
        let height = height.max(1);
        let cs = wgpu::ShaderStages::COMPUTE;

        let accum_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.still.hdr_accum.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: cs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<HdrAccumUniform>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: cs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: cs,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });

        let resolve_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.still.hdr_resolve.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: cs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<HdrAccumUniform>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: cs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: cs,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: render_raster::HDR_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });

        let accum_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.still.hdr_accum"),
            source: wgpu::ShaderSource::Wgsl(HDR_ACCUM_WGSL.into()),
        });
        let resolve_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.still.hdr_resolve"),
            source: wgpu::ShaderSource::Wgsl(HDR_RESOLVE_WGSL.into()),
        });

        let accum_pipe_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.still.hdr_accum.pipe_layout"),
            bind_group_layouts: &[Some(&accum_layout)],
            immediate_size: 0,
        });
        let resolve_pipe_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.still.hdr_resolve.pipe_layout"),
            bind_group_layouts: &[Some(&resolve_layout)],
            immediate_size: 0,
        });

        let accum_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.still.hdr_accum.pipe"),
            layout: Some(&accum_pipe_layout),
            module: &accum_mod,
            entry_point: Some("cs_accum"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let resolve_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.still.hdr_resolve.pipe"),
            layout: Some(&resolve_pipe_layout),
            module: &resolve_mod,
            entry_point: Some("cs_resolve"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });

        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.still.hdr_accum.uniform"),
            size: std::mem::size_of::<HdrAccumUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let buffer_bytes = u64::from(width) * u64::from(height) * 16;
        let accum = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.still.hdr_accum.buf"),
            size: buffer_bytes,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        Self {
            accum,
            uniform,
            accum_layout,
            resolve_layout,
            accum_pipeline,
            resolve_pipeline,
            width,
            height,
            buffer_bytes,
            total_weight: 0.0,
        }
    }

    #[must_use]
    pub const fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    #[must_use]
    pub const fn buffer_bytes(&self) -> u64 {
        self.buffer_bytes
    }

    #[must_use]
    pub const fn total_weight(&self) -> f32 {
        self.total_weight
    }

    /// Acumula `src_view` (HDR linear pré-TAA ou histórico TAA) no buffer linear com peso `weight`.
    pub fn accumulate_view(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        src_view: &wgpu::TextureView,
        weight: f32,
        reset: bool,
    ) {
        let w = if weight.is_finite() && weight > 0.0 { weight } else { 0.0 };
        if w <= 0.0 && !reset {
            return;
        }
        let params = HdrAccumUniform {
            width: self.width,
            height: self.height,
            weight: w,
            reset: u32::from(reset),
        };
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.still.hdr_accum.bind"),
            layout: &self.accum_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.accum.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(src_view),
                },
            ],
        });
        let wg_x = self.width.div_ceil(HDR_ACCUM_WORKGROUP_SIZE);
        let wg_y = self.height.div_ceil(HDR_ACCUM_WORKGROUP_SIZE);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("still.hdr_accum"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.accum_pipeline);
        pass.set_bind_group(0, &bind, &[]);
        pass.dispatch_workgroups(wg_x, wg_y, 1);
        self.total_weight = next_accum_weight(self.total_weight, w, reset);
    }

    /// Resolve a média ponderada acumulada para `dst_hdr` (`rgba16float` storage write).
    pub fn resolve_to_hdr(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        dst_hdr: &wgpu::TextureView,
    ) {
        let _ = HDR_F16_MAX;
        let params = HdrAccumUniform {
            width: self.width,
            height: self.height,
            weight: self.total_weight,
            reset: 0,
        };
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.still.hdr_resolve.bind"),
            layout: &self.resolve_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.accum.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(dst_hdr),
                },
            ],
        });
        let wg_x = self.width.div_ceil(HDR_ACCUM_WORKGROUP_SIZE);
        let wg_y = self.height.div_ceil(HDR_ACCUM_WORKGROUP_SIZE);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("still.hdr_resolve"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.resolve_pipeline);
        pass.set_bind_group(0, &bind, &[]);
        pass.dispatch_workgroups(wg_x, wg_y, 1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wgpu::naga::front::wgsl;
    use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

    #[test]
    fn wgsl_shaders_validam_em_naga() {
        for (nome, src) in [("HDR_ACCUM_WGSL", HDR_ACCUM_WGSL), ("HDR_RESOLVE_WGSL", HDR_RESOLVE_WGSL)] {
            let module = wgsl::parse_str(src).unwrap_or_else(|e| panic!("{nome} parse falhou: {}", e.emit_to_string(src)));
            let mut validator = Validator::new(ValidationFlags::all(), Capabilities::all());
            validator.validate(&module).unwrap_or_else(|e| panic!("{nome} validação falhou: {e}"));
        }
    }

    #[test]
    fn uniform_layout_tem_16_bytes() {
        assert_eq!(std::mem::size_of::<HdrAccumUniform>(), 16);
    }

    #[test]
    fn next_accum_weight_soma_e_reinicia_deterministico() {
        let mut w = 0.0;
        w = next_accum_weight(w, 64.0, true);
        assert_eq!(w, 64.0);
        w = next_accum_weight(w, 1.0, false);
        assert_eq!(w, 65.0);
        w = next_accum_weight(w, f32::NAN, false);
        assert_eq!(w, 65.0);
        w = next_accum_weight(w, 1.0, true);
        assert_eq!(w, 1.0);
    }
}
