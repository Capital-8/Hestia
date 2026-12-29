//! W58 — raios de sol volumétricos (feixes pela janela, poeira no ar).
//!
//! Uma passada de tela em meia resolução marcha o raio de visão consultando o CSM a cada passo (mesmo grupo
//! de amostragem da luz direta, `RasterPipelines::shadow_sample_layout`) e grava `(inscattering,
//! transmitância)`. Uma passada de tela cheia compõe sobre o HDR com `dst·srcAlpha + src`, antes do
//! TAA, que suaviza o jitter. Densidade 0 ⇒ o passe não roda (imagem idêntica).

use bytemuck::{Pod, Zeroable};

use crate::gbuffer::HDR_FORMAT;

const VOLUMETRIC_WGSL: &str = include_str!("shaders/volumetric.wgsl");
const VOLUMETRIC_COMPOSITE_WGSL: &str = include_str!("shaders/volumetric_composite.wgsl");
/// Formato do alvo de meia resolução.
pub const VOLUMETRIC_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Densidade padrão do ar com poeira (1/m) — sutil: feixes visíveis num interior escuro sem enevoar.
// fonte: W58 (2026-11-27) — calibrado no diag `interior_dia_janela_raios`.
pub const VOLUMETRIC_DENSITY_DEFAULT: f32 = 0.012;
/// Anisotropia padrão (espalhamento para a frente, olhando contra o sol os feixes brilham mais).
// fonte: W58 (2026-11-27).
pub const VOLUMETRIC_ANISOTROPY_DEFAULT: f32 = 0.35;
/// Distância máxima da marcha (m): os feixes de interior e de entorno próximo; além disso a névoa
/// de altitude (render-atmosphere) já cuida.
// fonte: W58 (2026-11-27).
pub const VOLUMETRIC_MAX_DIST_M: f32 = 20.0;

/// Fator da densidade ao ar livre (câmera sem cobertura acima): os feixes valem dentro de casa; fora
/// o caminho longo ao sol vira véu sobre a cena.
// fonte: W58 (2026-11-27) — diag `h1730` com véus fortes no padrão de interior.
pub const VOLUMETRIC_OUTDOOR_FACTOR: f32 = 0.15;

/// Fator da densidade **dentro de casa** (cobertura acima) desde a W74.
///
/// O padrão da W58 (densidade cheia) deixava o inscattering do sol lavar a parede ao lado da janela
/// no interior de dia; à metade os feixes continuam legíveis e o véu some. Fora de casa vale o
/// [`VOLUMETRIC_OUTDOOR_FACTOR`].
// spec: ficha W74 §véu — densidade do volumétrico em interior = 0,5 × a densidade do setting.
pub const VOLUMETRIC_INDOOR_FACTOR: f32 = 0.5;

/// Densidade efetiva conforme a cobertura: `indoor` usa [`VOLUMETRIC_INDOOR_FACTOR`], fora dela o
/// [`VOLUMETRIC_OUTDOOR_FACTOR`]. Puro (CPU) para o teste literal da W74.
#[must_use]
pub fn density_for_coverage(base_density: f32, indoor: bool) -> f32 {
    if indoor {
        base_density * VOLUMETRIC_INDOOR_FACTOR
    } else {
        base_density * VOLUMETRIC_OUTDOOR_FACTOR
    }
}

/// Intensidade padrão do setting (`0,5` = densidade padrão da W58).
// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.intensity` (SCHEMAS §1.1).
pub const VOLUMETRIC_INTENSITY_DEFAULT: f32 = 0.5;
/// Teto da intensidade no contrato (`0..1`).
// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.intensity` (SCHEMAS §1.1).
pub const VOLUMETRIC_INTENSITY_MAX: f32 = 1.0;
/// Fator de densidade no topo da intensidade: `1,0` = 2× a densidade padrão (mapeamento linear).
// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.intensity` (SCHEMAS §1.1).
pub const VOLUMETRIC_INTENSITY_DENSITY_FACTOR: f32 = 2.0;

/// Densidade efetiva a partir do setting (`0` ⇒ o `record` devolve cedo e o passe não roda).
#[must_use]
pub fn density_for_setting(enabled: bool, intensity: f32) -> f32 {
    if !enabled || !intensity.is_finite() || intensity <= 0.0 {
        0.0
    } else {
        VOLUMETRIC_DENSITY_DEFAULT * VOLUMETRIC_INTENSITY_DENSITY_FACTOR * intensity.min(VOLUMETRIC_INTENSITY_MAX)
    }
}

/// `true` quando há uma cobertura (teto/laje) acima da câmera: alguma caixa `[minx,miny,minz,maxx,maxy,maxz]`
/// cobre o XY da câmera e começa entre 0,3 m e 15 m acima dela.
#[must_use]
pub fn camera_under_roof(camera: [f32; 3], boxes: impl IntoIterator<Item = [f32; 6]>) -> bool {
    boxes
        .into_iter()
        .any(|b| camera[0] >= b[0] && camera[0] <= b[3] && camera[1] >= b[1] && camera[1] <= b[4] && b[2] > camera[2] + 0.3 && b[2] < camera[2] + 15.0)
}

/// Uniforme do passe (espelho de `VolFrame`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct VolumetricUniform {
    pub inv_view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 4],
    pub sun_dir: [f32; 4],
    pub sun_color: [f32; 4],
    pub params: [f32; 4],
    pub screen: [f32; 4],
}

/// Alvos que dependem do tamanho da tela.
struct VolumetricTargets {
    width: u32,
    height: u32,
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    composite_bind: wgpu::BindGroup,
}

/// Passe dos raios de sol.
pub struct VolumetricPass {
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    io_layout: wgpu::BindGroupLayout,
    compute: wgpu::RenderPipeline,
    composite_layout: wgpu::BindGroupLayout,
    composite: wgpu::RenderPipeline,
    sampler: wgpu::Sampler,
    targets: Option<VolumetricTargets>,
}

/// Divisor da resolução da marcha (½ por eixo): ¼ deixava o feixe granulado; o custo medido no banco
/// de prova ficou dentro do ruído (< 1 fps).
// fonte: W58 (2026-11-27).
pub const VOLUMETRIC_DOWNSCALE: u32 = 2;

/// Resolução reduzida (arredondada para cima, nunca zero).
#[must_use]
pub const fn size_with_downscale(width: u32, height: u32, downscale: u32) -> (u32, u32) {
    let scale = if downscale == 0 { 1 } else { downscale };
    (width.div_ceil(scale), height.div_ceil(scale))
}

/// Resolução reduzida com o divisor padrão da prévia (meia por eixo).
#[must_use]
pub const fn half_size(width: u32, height: u32) -> (u32, u32) {
    size_with_downscale(width, height, VOLUMETRIC_DOWNSCALE)
}

impl VolumetricPass {
    #[must_use]
    pub fn new(device: &wgpu::Device, shadow_sample_layout: &wgpu::BindGroupLayout) -> Self {
        let compute_vis = wgpu::ShaderStages::FRAGMENT;
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.volumetric.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute_vis,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<VolumetricUniform>() as u64),
                },
                count: None,
            }],
        });
        let io_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.volumetric.io"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute_vis,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Depth,
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            }],
        });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.volumetric.uniform"),
            size: std::mem::size_of::<VolumetricUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.volumetric.frame"),
            layout: &frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.volumetric"),
            source: wgpu::ShaderSource::Wgsl(VOLUMETRIC_WGSL.into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.volumetric.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&io_layout), Some(shadow_sample_layout)],
            immediate_size: 0,
        });
        let compute = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.volumetric"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs_volumetric"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs_volumetric"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: VOLUMETRIC_FORMAT,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let composite_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.volumetric.composite"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let composite_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.volumetric.composite"),
            source: wgpu::ShaderSource::Wgsl(VOLUMETRIC_COMPOSITE_WGSL.into()),
        });
        let composite_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.volumetric.composite.layout"),
            bind_group_layouts: &[Some(&composite_layout)],
            immediate_size: 0,
        });
        let composite = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.volumetric.composite"),
            layout: Some(&composite_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &composite_module,
                entry_point: Some("vs_vol_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module: &composite_module,
                entry_point: Some("fs_vol_composite"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR_FORMAT,
                    // HDR = HDR · transmitância + inscattering.
                    blend: Some(wgpu::BlendState {
                        color: wgpu::BlendComponent {
                            src_factor: wgpu::BlendFactor::One,
                            dst_factor: wgpu::BlendFactor::SrcAlpha,
                            operation: wgpu::BlendOperation::Add,
                        },
                        alpha: wgpu::BlendComponent {
                            src_factor: wgpu::BlendFactor::Zero,
                            dst_factor: wgpu::BlendFactor::One,
                            operation: wgpu::BlendOperation::Add,
                        },
                    }),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.volumetric.sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        Self {
            uniform,
            frame_bind,
            io_layout,
            compute,
            composite_layout,
            composite,
            sampler,
            targets: None,
        }
    }

    fn ensure(&mut self, device: &wgpu::Device, width: u32, height: u32, downscale: u32) {
        let (w, h) = size_with_downscale(width, height, downscale);
        if self.targets.as_ref().is_some_and(|t| t.width == w && t.height == h) {
            return;
        }
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.volumetric.target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: VOLUMETRIC_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        let composite_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.volumetric.composite"),
            layout: &self.composite_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
            ],
        });
        self.targets = Some(VolumetricTargets {
            width: w,
            height: h,
            texture,
            view,
            composite_bind,
        });
    }

    /// Bytes de textura (meia resolução RGBA16F).
    #[must_use]
    pub fn texture_bytes(width: u32, height: u32) -> u64 {
        Self::texture_bytes_with_downscale(width, height, VOLUMETRIC_DOWNSCALE)
    }

    /// Bytes de textura para um divisor explícito (W60: 4 no nível 1 da prévia).
    #[must_use]
    pub fn texture_bytes_with_downscale(width: u32, height: u32, downscale: u32) -> u64 {
        let (w, h) = size_with_downscale(width, height, downscale);
        u64::from(w) * u64::from(h) * 8
    }

    /// Grava o compute e a composição sobre `hdr_view`. `frame.params.x <= 0` não grava nada.
    /// `downscale` é o divisor por eixo do alvo (`2` no repouso, `4` no nível 1 do orçamento W60).
    #[allow(clippy::too_many_arguments)]
    pub fn record(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        depth_view: &wgpu::TextureView,
        hdr_view: &wgpu::TextureView,
        shadow_bind: &wgpu::BindGroup,
        width: u32,
        height: u32,
        downscale: u32,
        frame: VolumetricUniform,
    ) -> bool {
        if self
            .record_layer(device, queue, encoder, depth_view, shadow_bind, width, height, downscale, frame)
            .is_none()
        {
            return false;
        }
        let Some(targets) = self.targets.as_ref() else {
            return false;
        };
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("volumetric-composite"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.composite);
        pass.set_bind_group(0, &targets.composite_bind, &[]);
        pass.draw(0..3, 0..1);
        true
    }

    /// Só a marcha, sem compor: devolve a camada (`rgb` = inscattering, `a` = transmitância) do tamanho
    /// reduzido. A captura a lê e aplica sobre o HDR traçado. `None` = névoa desligada ou sol posto.
    #[allow(clippy::too_many_arguments)]
    pub fn record_layer(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        depth_view: &wgpu::TextureView,
        shadow_bind: &wgpu::BindGroup,
        width: u32,
        height: u32,
        downscale: u32,
        mut frame: VolumetricUniform,
    ) -> Option<&wgpu::Texture> {
        if frame.params[0] <= 0.0 || frame.sun_dir[3] < 0.5 {
            return None;
        }
        self.ensure(device, width, height, downscale);
        let targets = self.targets.as_ref()?;
        frame.screen = [targets.width as f32, targets.height as f32, width as f32, height as f32];
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&frame));
        let io = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.volumetric.io"),
            layout: &self.io_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(depth_view),
            }],
        });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("volumetric"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &targets.view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.0,
                            g: 0.0,
                            b: 0.0,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.compute);
            pass.set_bind_group(0, &self.frame_bind, &[]);
            pass.set_bind_group(1, &io, &[]);
            pass.set_bind_group(2, shadow_bind, &[]);
            pass.draw(0..3, 0..1);
        }
        Some(&targets.texture)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interior_e_detectado_pela_cobertura_acima() {
        let laje = [-3.0, -3.0, 3.0, 3.0, 3.0, 3.25];
        assert!(camera_under_roof([0.0, 0.0, 1.6], [laje]));
        assert!(!camera_under_roof([5.0, 0.0, 1.6], [laje]), "fora da projeção da laje");
        assert!(!camera_under_roof([0.0, 0.0, 4.0], [laje]), "acima da laje");
        assert!(!camera_under_roof([0.0, 0.0, 1.6], [[-3.0, -3.0, 0.0, 3.0, 3.0, 0.2]]), "piso não é teto");
    }

    #[test]
    fn meia_resolucao_arredonda_para_cima() {
        assert_eq!(half_size(1920, 1080), (960, 540));
        assert_eq!(half_size(1281, 721), (641, 361));
        assert_eq!(half_size(1, 1), (1, 1));
        // W60: nível 1 em ¼ por eixo.
        assert_eq!(size_with_downscale(1920, 1080, 4), (480, 270));
        assert_eq!(size_with_downscale(1, 1, 4), (1, 1));
        assert_eq!(VolumetricPass::texture_bytes(1920, 1080), 960 * 540 * 8);
    }

    #[test]
    fn intensidade_mapeia_linear_para_0_a_2x_e_zero_nao_roda() {
        // Valores literais: densidade padrão da W58 = 0,012/m; 0,5 = 1×; 1 = 2×; 0,25 = 0,5×.
        assert_eq!(density_for_setting(true, 0.5), 0.012);
        assert_eq!(density_for_setting(true, 1.0), 0.024);
        assert_eq!(density_for_setting(true, 0.25), 0.006);
        assert_eq!(density_for_setting(true, 0.0), 0.0, "intensidade 0 desliga o passe");
        assert_eq!(density_for_setting(false, 0.5), 0.0, "interruptor desligado desliga o passe");
        assert_eq!(density_for_setting(true, 2.0), 0.024, "acima de 1 fica no teto de 2×");
        assert_eq!(density_for_setting(true, f32::NAN), 0.0, "NaN não liga o passe");
        assert_eq!(density_for_setting(true, f32::INFINITY), 0.0, "Inf não liga o passe");
        assert_eq!(VOLUMETRIC_INTENSITY_DEFAULT, 0.5);
        assert_eq!(VOLUMETRIC_INTENSITY_MAX, 1.0);
    }

    #[test]
    fn w74_cobertura_reduz_a_densidade_do_volumetrico_no_interior() {
        // Setting padrão (0,5) = 0,012/m. Interior: 0,5 × 0,012 = 0,006; exterior: 0,15 × 0,012 = 0,0018.
        let base = density_for_setting(true, 0.5);
        assert_eq!(base, 0.012);
        assert_eq!(density_for_coverage(base, true), 0.006);
        assert!((density_for_coverage(base, false) - 0.0018).abs() < 1e-9);
        assert_eq!(density_for_coverage(0.0, true), 0.0, "sem densidade o passe não roda");
    }

    #[test]
    fn os_shaders_validam_no_naga() {
        for (nome, fonte) in [("volumetric", VOLUMETRIC_WGSL), ("volumetric_composite", VOLUMETRIC_COMPOSITE_WGSL)] {
            let module = wgpu::naga::front::wgsl::parse_str(fonte).unwrap_or_else(|e| panic!("{nome}: {}", e.emit_to_string(fonte)));
            wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::empty())
                .validate(&module)
                .unwrap_or_else(|e| panic!("{nome}: {}", e.emit_to_string(fonte)));
        }
    }
}
