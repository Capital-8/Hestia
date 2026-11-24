//! Passe `grade` (W13d): nitidez contra o TAA, correção de cor e vinheta, em linear antes do tonemap.
//!
//! Três etapas pequenas no mesmo módulo, cada uma com valor neutro que não altera a imagem:
//! 1. **Nitidez** (`fs_sharpen`): unsharp de 5 taps `max(0, c·(1+k) − k·blur4)` da spec §5.5, contra
//!    o amortecimento do TAA; `k = 0` é o neutro (passe pulado no [`GradePass::encode`]).
//! 2. **Correção de cor** (`fs_grade`): balanço de branco → lift/gamma/gain → contraste no pivô de
//!    18 % → saturação Rec.709 → vibrance, tudo em linear-sRGB antes do ACES (§6.1 e
//!    `SPEC-COLOR-MANAGEMENT §7.3 item 9`). Neutros: ganho `(1,1,1)`, `lift = 0`, `gamma = 1`,
//!    contraste `1`, saturação `1`, vibrance `0`.
//! 3. **Vinheta** (`fs_vignette`): `1 − smoothstep(inner, outer, d)`, com `d` corrigido pelo aspecto
//!    da textura; a força `0` desliga (passe pulado).
//!
//! Módulo **isolado**: não conhece o frame graph. A API é [`GradePass::new`] +
//! [`GradePass::set_params`] + [`GradePass::encode`]; quem liga fornece a view HDR de entrada e a de
//! saída (`Rgba16Float` linear, ver [`GRADE_FORMAT`]). O espelho em CPU é [`crate::grade_cpu`], com a
//! mesma matemática e a mesma ordem de operações.
//!
//! O passe não faz exposição nem tonemap: a exposição já aconteceu e o ACES continua no `tonemap`,
//! conforme a cadeia canônica (bloom → nitidez → tonemap).

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

pub const GRADE_SHADER: &str = include_str!("shaders/grade.wgsl");

/// Formato das texturas de entrada, de trabalho e de saída: HDR linear em meia-precisão.
// spec: SPEC-POST-AA-LENTE §9.3 — HDR `Rgba16Float` com teto 65504 até o tonemap.
pub const GRADE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// Pivô do contraste: o cinza de 18 % é ponto fixo (`0,18·(0,18/0,18)^c = 0,18`).
// spec: SPEC-COLOR-MANAGEMENT §7.4 T7 — cinza de 18 % como referência do tonemap.
pub const GRADE_CONTRAST_PIVOT: f32 = 0.18;

/// Luma Rec.709 (coeficientes de saturação e vibrance em linear).
// spec: SPEC-COLOR-MANAGEMENT §7.2 item 1 — espaço de trabalho linear-sRGB/D65.
pub const GRADE_REC709_LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

/// Uniform do `grade` (96 B = 6 × vec4, `std140`-compatível com `struct Grade` do WGSL).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GradeParams {
    /// `x` = nitidez `k` (§5.5); `yzw` = ganho do balanço de branco (1 = neutro).
    pub sharpen_white: [f32; 4],
    /// `x` = contraste (1 = neutro), `y` = saturação (1 = neutro), `z` = vibrance (0 = neutro).
    pub look: [f32; 4],
    /// `rgb` = lift somado em linear (0 = neutro).
    pub lift: [f32; 4],
    /// `rgb` = gama de potência (1 = neutro): `c' = (c·gain + lift)^(1/gamma)`.
    pub gamma: [f32; 4],
    /// `rgb` = ganho multiplicativo do CDL (1 = neutro).
    pub gain: [f32; 4],
    /// `(inner, outer, força, 0)`; a força `0` desliga a vinheta.
    pub vignette: [f32; 4],
}

impl GradeParams {
    /// Todos os controles no neutro: a imagem sai idêntica à entrada, bit a bit.
    #[must_use]
    pub fn neutral() -> Self {
        Self {
            sharpen_white: [0.0, 1.0, 1.0, 1.0],
            look: [1.0, 1.0, 0.0, 0.0],
            lift: [0.0; 4],
            gamma: [1.0; 4],
            gain: [1.0; 4],
            // Faixa de partida do Enscape (`SPEC-POST-AA-LENTE §6.1`); a força 0 mantém o neutro.
            vignette: [0.5, 1.0, 0.0, 0.0],
        }
    }

    /// A nitidez está ligada (`k > 0`)?
    #[must_use]
    pub fn sharpen_enabled(&self) -> bool {
        self.sharpen_white[0] > 0.0
    }

    /// A vinheta está ligada (força `> 0`)?
    #[must_use]
    pub fn vignette_enabled(&self) -> bool {
        self.vignette[2] > 0.0
    }
}

/// Entradas do `grade`: a cor HDR linear do frame (`Rgba16Float`, já depois do TAA/bloom).
pub struct GradeInputs<'a> {
    pub color: &'a wgpu::TextureView,
}

/// Saídas do `grade`: a cor HDR linear corrigida (`Rgba16Float`), pronta para o `tonemap`.
pub struct GradeOutputs<'a> {
    pub color: &'a wgpu::TextureView,
}

/// Pipeline, uniform e texturas de trabalho do `grade`. Não conhece o frame graph.
pub struct GradePass {
    device: wgpu::Device,
    params: GradeParams,
    texture_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    sharpen_pipeline: wgpu::RenderPipeline,
    grade_pipeline: wgpu::RenderPipeline,
    vignette_pipeline: wgpu::RenderPipeline,
    /// `[0]` = saída da nitidez; `[1]` = saída da cor quando a vinheta ainda vai rodar.
    scratch: [wgpu::TextureView; 2],
    /// Mantém as texturas de trabalho vivas (o view sozinho não é dono do recurso).
    _textures: Vec<wgpu::Texture>,
}

impl GradePass {
    /// Cria pipelines, uniform e as duas texturas de trabalho `width × height` em [`GRADE_FORMAT`].
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32) -> Self {
        assert!(width > 0 && height > 0, "grade: tela vazia");
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.grade"),
            source: wgpu::ShaderSource::Wgsl(GRADE_SHADER.into()),
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.grade.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<GradeParams>() as u64),
                },
                count: None,
            }],
        });
        let texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.grade.texture"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: false },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            }],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.grade.layout"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&texture_layout)],
            immediate_size: 0,
        });
        let pipeline = |label: &'static str, fragment: &'static str| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &module,
                    entry_point: Some("vs_grade"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &module,
                    entry_point: Some(fragment),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState::from(GRADE_FORMAT))],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let params = GradeParams::neutral();
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.grade.params"),
            contents: bytemuck::bytes_of(&params),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.grade.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let mut textures = Vec::with_capacity(2);
        let scratch = [
            work_target(device, "hestia.grade.sharpen", width, height, &mut textures),
            work_target(device, "hestia.grade.color", width, height, &mut textures),
        ];
        Self {
            device: device.clone(),
            params,
            texture_layout,
            uniform,
            uniform_bind,
            sharpen_pipeline: pipeline("hestia.grade.sharpen", "fs_sharpen"),
            grade_pipeline: pipeline("hestia.grade.grade", "fs_grade"),
            vignette_pipeline: pipeline("hestia.grade.vignette", "fs_vignette"),
            scratch,
            _textures: textures,
        }
    }

    /// Escreve o uniform do frame (todos os controles; ver [`GradeParams::neutral`]).
    pub fn set_params(&mut self, queue: &wgpu::Queue, params: GradeParams) {
        self.params = params;
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
    }

    /// Parâmetros do último `set_params`.
    #[must_use]
    pub fn params(&self) -> GradeParams {
        self.params
    }

    /// Grava o nó `grade` no encoder: nitidez → correção de cor → vinheta (os passes neutros são
    /// pulados). `inputs.color` e `outputs.color` têm de ser views distintas: a saída é sempre
    /// escrita por um passe que lê outra textura, então a view de entrada precisa ser distinta da
    /// de saída, como nos demais passes de pós.
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &GradeInputs<'_>, outputs: &GradeOutputs<'_>) {
        let mut source = inputs.color;
        if self.params.sharpen_enabled() {
            self.draw(encoder, "grade-sharpen", &self.sharpen_pipeline, &self.scratch[0], source);
            source = &self.scratch[0];
        }
        let graded = if self.params.vignette_enabled() { &self.scratch[1] } else { outputs.color };
        self.draw(encoder, "grade-cor", &self.grade_pipeline, graded, source);
        if self.params.vignette_enabled() {
            self.draw(encoder, "grade-vinheta", &self.vignette_pipeline, outputs.color, &self.scratch[1]);
        }
    }

    /// Um passe de tela cheia: pipeline, uniform (`@group(0)`) e a view lida (`@group(1)`).
    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        label: &'static str,
        pipeline: &wgpu::RenderPipeline,
        target: &wgpu::TextureView,
        source: &wgpu::TextureView,
    ) {
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.grade.texture.bind"),
            layout: &self.texture_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(source),
            }],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some(label),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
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
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &self.uniform_bind, &[]);
        pass.set_bind_group(1, &bind, &[]);
        pass.draw(0..3, 0..1);
    }
}

/// Textura de trabalho `Rgba16Float` (lida por `textureLoad` e escrita como anexo de cor).
fn work_target(device: &wgpu::Device, label: &'static str, width: u32, height: u32, keep: &mut Vec<wgpu::Texture>) -> wgpu::TextureView {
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
        format: GRADE_FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    keep.push(texture);
    view
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniforme_tem_96_bytes_como_o_shader() {
        // 6 × vec4 = 96 B, o mesmo span de `struct Grade` no WGSL.
        assert_eq!(std::mem::size_of::<GradeParams>(), 96);
    }

    #[test]
    fn neutro_tem_todos_os_controles_desligados() {
        let params = GradeParams::neutral();
        assert!(!params.sharpen_enabled());
        assert!(!params.vignette_enabled());
        assert_eq!(params.sharpen_white, [0.0, 1.0, 1.0, 1.0]);
        assert_eq!(params.look, [1.0, 1.0, 0.0, 0.0]);
        assert_eq!(params.gamma, [1.0; 4]);
        assert_eq!(params.gain, [1.0; 4]);
        assert_eq!(params.lift, [0.0; 4]);
    }
}
