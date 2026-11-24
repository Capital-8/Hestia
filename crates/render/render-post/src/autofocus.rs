//! Foco automático do DOF (W21b): um compute 1×1 lê a profundidade do pixel central e grava a
//! distância de foco linear num alvo `R32Float` 1×1, lido pelo DOF no mesmo frame.
//!
//! Sem readback para a CPU: o `Queue::write_texture` não é usado (a profundidade do G-buffer é
//! `Depth32Float`, que a fila não aceita) e o valor nasce e morre na GPU. O alvo `R32Float` é o
//! formato de canal único com `STORAGE_BINDING` no WebGPU core. Desligado, o passe não é gravado e
//! o DOF lê o foco manual do uniform (caminho bit a bit igual ao de antes da W21b).

use bytemuck::{Pod, Zeroable};
use render_core::settings::{DEFAULT_FOCUS_DISTANCE_M, FOCUS_DISTANCE_MAX_M, FOCUS_DISTANCE_MIN_M};
use wgpu::util::DeviceExt;

/// Shader do foco automático (`shaders/autofocus.wgsl`).
pub const AUTOFOCUS_SHADER: &str = include_str!("shaders/autofocus.wgsl");

/// Formato do alvo 1×1 do foco.
// spec: SPEC-POST-AA-LENTE §3.2 — foco automático lê a profundidade central; R32Float é o canal único gravável.
pub const AUTOFOCUS_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;

/// Uso do alvo 1×1: storage (compute), textura (DOF) e cópia (testes). Nunca `COPY_DST`/
/// `RENDER_ATTACHMENT`: profundidade não sobe por `write_texture`.
// spec: SPEC-POST-AA-LENTE §3.2 — o foco nasce na GPU; nenhum pixel de profundidade trafega para a CPU.
pub const AUTOFOCUS_USAGE: wgpu::TextureUsages = wgpu::TextureUsages::STORAGE_BINDING
    .union(wgpu::TextureUsages::TEXTURE_BINDING)
    .union(wgpu::TextureUsages::COPY_SRC);

/// Lado do alvo 1×1 (um texel com a distância de foco).
// spec: SPEC-POST-AA-LENTE §3.2 — `r_dofAutoFocus` amostra o centro da tela.
pub const AUTOFOCUS_SIDE: u32 = 1;

/// Foco usado quando o pixel central não tem geometria (céu) ou a profundidade é degenerada.
// spec: SPEC-POST-AA-LENTE §3.2 — `FOCAL_DEPTH` padrão do projeto (10 m).
pub const AUTOFOCUS_FALLBACK_M: f32 = DEFAULT_FOCUS_DISTANCE_M as f32;

/// Piso do foco automático, igual à faixa de `lens.focusDistance`.
// spec: SPEC-POST-AA-LENTE §3.2 — `focusDistance` em [0,1; 1000] m (0 reservado ao automático).
pub const AUTOFOCUS_MIN_M: f32 = FOCUS_DISTANCE_MIN_M as f32;

/// Teto do foco automático, igual à faixa de `lens.focusDistance`.
// spec: SPEC-POST-AA-LENTE §3.2 — `focusDistance` em [0,1; 1000] m.
pub const AUTOFOCUS_MAX_M: f32 = FOCUS_DISTANCE_MAX_M as f32;

/// Distância linear tratada como "sem geometria" (céu/far plane).
// spec: SPEC-POST-AA-LENTE §3.2 — CoC indefinido sem profundidade; mesmo literal do DOF (1e30 m).
pub const AUTOFOCUS_FAR_M: f32 = 1.0e30;

/// Piso do denominador da reconstrução reverse-Z.
// spec: SPEC-POST-AA-LENTE §3.2 — `raw − b` pode zerar; mesmo épsilon do DOF (1e-6).
pub const AUTOFOCUS_DENOM_EPS: f32 = 1.0e-6;

/// Uniform do compute 1×1 (16 B: um `vec4`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct AutofocusUniform {
    /// `(a, b, 0, 0)` de `linear = −a/(raw − b)`.
    pub depth_ab: [f32; 4],
}

impl AutofocusUniform {
    /// Uniform do frame a partir do par da câmera.
    #[must_use]
    pub fn new(depth_ab: [f32; 2]) -> Self {
        Self {
            depth_ab: [depth_ab[0], depth_ab[1], 0.0, 0.0],
        }
    }
}

/// Pipeline e alvo 1×1 do foco automático.
pub struct AutofocusPass {
    device: wgpu::Device,
    pipeline: wgpu::ComputePipeline,
    bind_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    target: wgpu::TextureView,
    /// Mantém o alvo vivo (o view sozinho não é dono do recurso).
    _target_texture: wgpu::Texture,
}

impl AutofocusPass {
    /// Cria o pipeline e o alvo 1×1.
    #[must_use]
    pub fn new(device: &wgpu::Device, depth_ab: [f32; 2]) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.autofocus"),
            source: wgpu::ShaderSource::Wgsl(AUTOFOCUS_SHADER.into()),
        });
        let compute = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.autofocus.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<AutofocusUniform>() as u64),
                },
                count: None,
            }],
        });
        let bind_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.autofocus.texture"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: compute,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: compute,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: AUTOFOCUS_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.autofocus.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&bind_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.autofocus.pipeline"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("cs_autofocus"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.autofocus.params"),
            contents: bytemuck::bytes_of(&AutofocusUniform::new(depth_ab)),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.autofocus.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.autofocus.focus"),
            size: wgpu::Extent3d {
                width: AUTOFOCUS_SIDE,
                height: AUTOFOCUS_SIDE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: AUTOFOCUS_FORMAT,
            usage: AUTOFOCUS_USAGE,
            view_formats: &[],
        });
        let target = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Self {
            device: device.clone(),
            pipeline,
            bind_layout,
            uniform,
            uniform_bind,
            target,
            _target_texture: texture,
        }
    }

    /// Atualiza o par de profundidade do frame (a câmera pode mudar).
    pub fn update(&self, queue: &wgpu::Queue, depth_ab: [f32; 2]) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&AutofocusUniform::new(depth_ab)));
    }

    /// View 1×1 do foco; o DOF a vincula como `texture_2d<f32>`.
    #[must_use]
    pub fn focus_view(&self) -> &wgpu::TextureView {
        &self.target
    }

    /// Grava o compute 1×1 no encoder (antes dos computes do DOF).
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, depth: &wgpu::TextureView) {
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.autofocus.texture.bind"),
            layout: &self.bind_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(depth),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&self.target),
                },
            ],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("autofocus"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.uniform_bind, &[]);
        pass.set_bind_group(1, &bind, &[]);
        pass.dispatch_workgroups(1, 1, 1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniforme_tem_dezesseis_bytes_como_o_shader() {
        assert_eq!(std::mem::size_of::<AutofocusUniform>(), 16);
    }

    #[test]
    fn literais_do_modulo_batem_com_a_faixa_do_settings() {
        assert_eq!(AUTOFOCUS_FALLBACK_M, 10.0);
        assert_eq!(AUTOFOCUS_MIN_M, 0.1);
        assert_eq!(AUTOFOCUS_MAX_M, 1000.0);
        assert_eq!(AUTOFOCUS_SIDE, 1);
    }
}
