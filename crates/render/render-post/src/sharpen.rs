//! Passe `sharpen` (ficha W76): nitidez adaptativa por contraste (CAS) depois do TAA, em HDR
//! linear e antes do tonemap/saída.
//!
//! Na ordem canônica o nó `sharpen` vem depois de `taa`/`bloom-up` e antes de `exposure`/`tonemap`.
//! A cadeia do [`crate::grade`] continua no mesmo nó (cor e vinheta); este módulo é o afiamento, que
//! roda **antes** da grade. Ele lê a cor e a velocidade do GBuffer (pixels/frame), modula a força
//! pelo movimento e limita o peso pelo contraste local (ver `sharpen_cpu.rs`).
//!
//! Módulo **isolado**: não conhece o frame graph. A API é [`SharpenPass::new`] +
//! [`SharpenPass::set_params`] + [`SharpenPass::encode`]; quem liga fornece a cor de entrada (saída
//! do TAA) e a textura de velocidade do GBuffer. Espelho em CPU: [`crate::sharpen_cpu`].

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::params::{SHARPEN_MOTION_FACTOR, SHARPEN_STILL_FACTOR};

pub const SHARPEN_SHADER: &str = include_str!("shaders/sharpen.wgsl");

/// Formato da entrada e da saída: HDR linear em meia-precisão (o mesmo do TAA/grade).
// spec: SPEC-POST-AA-LENTE §9.3 — HDR `Rgba16Float` até o tonemap.
pub const SHARPEN_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// Uniform do `sharpen` (16 B = 1 × vec4, `std140`-compatível com `struct Sharpen` do WGSL).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct SharpenParams {
    /// `x` = força base do painel; `y` = fator parado; `z` = fator movimento;
    /// `w` = 1 quando a prévia modula pela velocidade (0 na captura still).
    pub strength: [f32; 4],
}

impl SharpenParams {
    /// Parâmetros do frame: `motion = false` fixa a força "parado" (captura still).
    #[must_use]
    pub fn new(strength: f32, motion: bool) -> Self {
        Self {
            strength: [
                strength.clamp(0.0, 1.0),
                SHARPEN_STILL_FACTOR,
                SHARPEN_MOTION_FACTOR,
                if motion { 1.0 } else { 0.0 },
            ],
        }
    }

    /// O passe faz algum trabalho (`força > 0`)?
    #[must_use]
    pub fn enabled(&self) -> bool {
        self.strength[0] > 0.0
    }
}

/// Entradas do `sharpen`: a cor HDR (saída do TAA) e a velocidade do GBuffer (UV por frame).
pub struct SharpenInputs<'a> {
    pub color: &'a wgpu::TextureView,
    pub velocity: &'a wgpu::TextureView,
}

/// Saída do `sharpen`: a cor HDR afiada (`Rgba16Float`), pronta para a grade/tonemap.
pub struct SharpenOutputs<'a> {
    pub color: &'a wgpu::TextureView,
}

/// Pipeline e uniform do `sharpen`. Não conhece o frame graph.
pub struct SharpenPass {
    device: wgpu::Device,
    params: SharpenParams,
    texture_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    pipeline: wgpu::RenderPipeline,
}

impl SharpenPass {
    /// Cria o pipeline de tela cheia e o uniform (a textura de saída é de quem chama).
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32) -> Self {
        assert!(width > 0 && height > 0, "sharpen: tela vazia");
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.sharpen"),
            source: wgpu::ShaderSource::Wgsl(SHARPEN_SHADER.into()),
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.sharpen.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SharpenParams>() as u64),
                },
                count: None,
            }],
        });
        let float_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.sharpen.texture"),
            entries: &[float_entry(0), float_entry(1)],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.sharpen.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&texture_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.sharpen.pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_sharpen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_sharpen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState::from(SHARPEN_FORMAT))],
            }),
            multiview_mask: None,
            cache: None,
        });
        let params = SharpenParams::new(0.0, false);
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.sharpen.params"),
            contents: bytemuck::bytes_of(&params),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.sharpen.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        Self {
            device: device.clone(),
            params,
            texture_layout,
            uniform,
            uniform_bind,
            pipeline,
        }
    }

    /// Escreve o uniform do frame (força e modo de movimento).
    pub fn set_params(&mut self, queue: &wgpu::Queue, params: SharpenParams) {
        self.params = params;
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
    }

    /// Parâmetros do último `set_params`.
    #[must_use]
    pub fn params(&self) -> SharpenParams {
        self.params
    }

    /// Grava o nó `sharpen` no encoder. `inputs.color` e `outputs.color` têm de ser views
    /// distintas (o passe lê outra textura enquanto escreve a saída), como nos demais pós.
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &SharpenInputs<'_>, outputs: &SharpenOutputs<'_>) {
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.sharpen.texture.bind"),
            layout: &self.texture_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.color),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(inputs.velocity),
                },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sharpen"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: outputs.color,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.uniform_bind, &[]);
        pass.set_bind_group(1, &bind, &[]);
        pass.draw(0..3, 0..1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::SHARPEN_STRENGTH_DEFAULT;

    #[test]
    fn uniforme_tem_16_bytes_como_o_shader() {
        // 1 × vec4 = 16 B, o mesmo span de `struct Sharpen` no WGSL.
        assert_eq!(std::mem::size_of::<SharpenParams>(), 16);
    }

    #[test]
    fn parametros_levam_a_forca_do_painel_e_o_modo_de_movimento() {
        // Força padrão da ficha: 0,4; fatores parado/movimento literais.
        let preview = SharpenParams::new(SHARPEN_STRENGTH_DEFAULT, true);
        assert_eq!(preview.strength, [0.4, 0.75, 1.0, 1.0]);
        assert!(preview.enabled());
        // Captura: o flag de movimento desliga (força "parado" no shader).
        let still = SharpenParams::new(SHARPEN_STRENGTH_DEFAULT, false);
        assert_eq!(still.strength, [0.4, 0.75, 1.0, 0.0]);
        assert!(still.enabled());
        // Força 0 desliga o passe; fora de faixa é presa em 0…1 só no uniform.
        assert!(!SharpenParams::new(0.0, true).enabled());
        assert_eq!(SharpenParams::new(2.0, true).strength[0], 1.0);
    }
}
