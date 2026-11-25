//! Ligação do denoise da máscara de sombra RT (F4.4) ao nó `shadows-rt` (W22b).
//!
//! O `shadows-rt` (F4.3) entrega a visibilidade do cone solar por pixel em `R32Float`. Antes do
//! `fs_direct`, este módulo roda o denoise temporal + à-trous (`ShadowDenoise`) **só quando o RT
//! executou**; com o RT desligado nada é criado e o `fs_direct` continua lendo a visibilidade branca
//! neutra (imagem bit a bit a de hoje).
//!
//! O GBuffer fornece profundidade (`Depth32Float`), normal (`Rgba16Float`) e velocidade em UV
//! (`Rg16Float`). O denoiser espera a velocidade em **pixels** (`prev = pixel + 0,5 − velocity`), e
//! o GBuffer a guarda em UV; `shadow_velocity_px.wgsl` converte para `Rgba16Float` (formato de
//! armazenamento aceito; `Rg16Float` não é).
//!
//! O histórico da máscara é ping-pong entre duas texturas `R32Float`. No primeiro quadro (ou depois
//! de recriar), `history_mask` é a própria máscara atual — o temporal mistura o valor atual consigo
//! mesmo e a saída é a máscara do quadro. A profundidade e a normal do quadro são copiadas para o
//! histórico **depois** do temporal, para o quadro seguinte.

use bytemuck::{Pod, Zeroable};
use render_raster::gpu::texture_bytes_for;
use render_raster::shadow_denoise::{ShadowDenoise, ShadowDenoiseInputs, ShadowDenoiseOutputs, ShadowDenoiseParams};
use render_raster::{FrameTargets, GpuContext};

/// Conversão velocidade UV → pixels (`cs_velocity`).
pub const SHADOW_VELOCITY_WGSL: &str = include_str!("shaders/shadow_velocity_px.wgsl");

/// Lado do grupo de trabalho do compute de velocidade (o mesmo do denoise).
// spec: docs/render/F4.4-DENOISE-SOMBRA.md §2 — `SHADOW_DENOISE_LOCAL_SIZE = 8` (estrutural).
pub const SHADOW_LINK_LOCAL_SIZE: u32 = 8;

/// Uniform do compute de velocidade (`sizes = (largura, altura, 0, 0)`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Pod, Zeroable)]
pub struct VelocityUniform {
    pub sizes: [u32; 4],
}

struct Image {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
}

impl Image {
    fn new(gpu: &mut GpuContext, label: &str, format: wgpu::TextureFormat, width: u32, height: u32, usage: wgpu::TextureUsages) -> Self {
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
        });
        gpu.account_texture(format, width, height);
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Self { texture, view }
    }
}

/// Denoise da máscara de sombra RT com histórico ping-pong.
pub struct ShadowDenoiseLink {
    device: wgpu::Device,
    queue: wgpu::Queue,
    width: u32,
    height: u32,
    pass: ShadowDenoise,
    mask_history: Image,
    mask_current: Image,
    history_depth: Image,
    history_normal: Image,
    velocity_px: Image,
    velocity_pipeline: wgpu::ComputePipeline,
    velocity_layout: wgpu::BindGroupLayout,
    velocity_uniform: wgpu::Buffer,
    velocity_uniform_bind: wgpu::BindGroup,
    valid: bool,
    texture_bytes: u64,
    uniform_bytes: u64,
}

impl ShadowDenoiseLink {
    /// Cria o denoiser e as texturas de histórico/conversão para `width × height`.
    ///
    /// # Errors
    /// Texto do shader de velocidade se ele não validar na CPU.
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32) -> Result<Self, String> {
        assert!(width > 0 && height > 0, "shadow_denoise_link: tela vazia");
        validate("shadow_velocity_px", SHADOW_VELOCITY_WGSL)?;
        for format in [wgpu::TextureFormat::R32Float, wgpu::TextureFormat::Rgba16Float] {
            let usages = gpu.adapter.get_texture_format_features(format).allowed_usages;
            if !usages.contains(wgpu::TextureUsages::STORAGE_BINDING) {
                return Err(format!("shadow_denoise_link: {format:?} não aceita STORAGE_BINDING neste adaptador"));
            }
        }
        let pass = ShadowDenoise::new(gpu, width, height, ShadowDenoiseParams::default());
        let mask_usage = wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC;
        let mask_format = render_raster::SHADOW_DENOISE_FORMAT;
        let mask_history = Image::new(gpu, "hestia.shadow.denoise.history", mask_format, width, height, mask_usage);
        let mask_current = Image::new(gpu, "hestia.shadow.denoise.current", mask_format, width, height, mask_usage);
        let history_depth = Image::new(
            gpu,
            "hestia.shadow.denoise.depth",
            wgpu::TextureFormat::Depth32Float,
            width,
            height,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let history_normal = Image::new(
            gpu,
            "hestia.shadow.denoise.normal",
            wgpu::TextureFormat::Rgba16Float,
            width,
            height,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let velocity_px = Image::new(
            gpu,
            "hestia.shadow.denoise.velocity",
            wgpu::TextureFormat::Rgba16Float,
            width,
            height,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        );

        let compute = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow.velocity.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<VelocityUniform>() as u64),
                },
                count: None,
            }],
        });
        let velocity_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.shadow.velocity"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: compute,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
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
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.shadow.velocity"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_VELOCITY_WGSL.into()),
        });
        let layout = gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.shadow.velocity"),
            bind_group_layouts: &[Some(&uniform_layout), Some(&velocity_layout)],
            immediate_size: 0,
        });
        let velocity_pipeline = gpu.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.shadow.velocity"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("cs_velocity"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let velocity_uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.shadow.velocity.uniform"),
            size: std::mem::size_of::<VelocityUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let velocity_uniform_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.shadow.velocity.uniform"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: velocity_uniform.as_entire_binding(),
            }],
        });
        let texture_bytes = texture_bytes_for(mask_format, width, height) * 2
            + texture_bytes_for(wgpu::TextureFormat::Depth32Float, width, height)
            + texture_bytes_for(wgpu::TextureFormat::Rgba16Float, width, height) * 2;
        let uniform_bytes = std::mem::size_of::<VelocityUniform>() as u64;
        gpu.account_buffer(uniform_bytes);
        Ok(Self {
            device: gpu.device.clone(),
            queue: gpu.queue.clone(),
            width,
            height,
            pass,
            mask_history,
            mask_current,
            history_depth,
            history_normal,
            velocity_px,
            velocity_pipeline,
            velocity_layout,
            velocity_uniform,
            velocity_uniform_bind,
            valid: false,
            texture_bytes,
            uniform_bytes,
        })
    }

    /// Bytes de textura/buffer desta ligação (inclui o ping-pong interno do `ShadowDenoise`).
    #[must_use]
    pub fn bytes(&self) -> u64 {
        self.texture_bytes + self.uniform_bytes + self.pass.bytes()
    }

    /// Bytes de textura (o que precisa sair de `GpuContext::texture_bytes` ao descartar a ligação).
    #[must_use]
    pub fn texture_bytes_total(&self) -> u64 {
        self.texture_bytes + self.pass.bytes()
    }

    #[must_use]
    pub const fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    /// Roda a conversão de velocidade e o denoise; devolve a máscara filtrada do frame (clone do view).
    pub fn encode(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        targets: &FrameTargets,
        rt_mask: &wgpu::TextureView,
        depth_ab: [f32; 2],
        reset: bool,
    ) -> wgpu::TextureView {
        if reset {
            self.valid = false;
        }
        let uniform = VelocityUniform {
            sizes: [self.width, self.height, 0, 0],
        };
        self.queue.write_buffer(&self.velocity_uniform, 0, bytemuck::bytes_of(&uniform));
        let velocity_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.shadow.velocity"),
            layout: &self.velocity_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&targets.gbuffer_velocity.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&self.velocity_px.view),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("shadow-velocity"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.velocity_pipeline);
            pass.set_bind_group(0, &self.velocity_uniform_bind, &[]);
            pass.set_bind_group(1, &velocity_bind, &[]);
            pass.dispatch_workgroups(self.width.div_ceil(SHADOW_LINK_LOCAL_SIZE), self.height.div_ceil(SHADOW_LINK_LOCAL_SIZE), 1);
        }

        let history = if self.valid { &self.mask_history.view } else { rt_mask };
        self.pass.encode(
            encoder,
            &ShadowDenoiseInputs {
                mask: rt_mask,
                depth: &targets.gbuffer_depth_view,
                normal: &targets.gbuffer_normal_rough.view,
                velocity: &self.velocity_px.view,
                history_mask: history,
                history_depth: &self.history_depth.view,
                history_normal: &self.history_normal.view,
                depth_ab,
            },
            &ShadowDenoiseOutputs {
                denoised: &self.mask_current.view,
            },
        );

        // Profundidade/normal do quadro → histórico do próximo (depois do temporal, que lê o anterior).
        let extent = wgpu::Extent3d {
            width: self.width,
            height: self.height,
            depth_or_array_layers: 1,
        };
        encoder.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.gbuffer_depth,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::DepthOnly,
            },
            wgpu::TexelCopyTextureInfo {
                texture: &self.history_depth.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::DepthOnly,
            },
            extent,
        );
        encoder.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.gbuffer_normal_rough.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyTextureInfo {
                texture: &self.history_normal.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            extent,
        );

        let output = self.mask_current.view.clone();
        std::mem::swap(&mut self.mask_history, &mut self.mask_current);
        self.valid = true;
        output
    }
}

fn validate(name: &str, source: &str) -> Result<(), String> {
    let module = wgpu::naga::front::wgsl::parse_str(source).map_err(|error| format!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)))?;
    wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::empty())
        .validate(&module)
        .map(|_| ())
        .map_err(|error| format!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniforme_da_velocidade_tem_16_bytes() {
        assert_eq!(std::mem::size_of::<VelocityUniform>(), 16);
    }

    #[test]
    fn shader_da_velocidade_valida_na_cpu() {
        validate("shadow_velocity_px", SHADOW_VELOCITY_WGSL).unwrap_or_else(|error| panic!("{error}"));
    }

    #[test]
    fn shader_da_velocidade_usa_um_storage_aceito() {
        assert_eq!(SHADOW_VELOCITY_WGSL.matches("texture_storage_2d<").count(), 1);
        assert!(SHADOW_VELOCITY_WGSL.contains("texture_storage_2d<rgba16float, write>"));
    }

    #[test]
    #[ignore = "gpu: roda só na validação de qualidade"]
    fn denoise_da_sombra_ligado_bate_com_a_referencia_em_cpu() {
        use bytemuck::cast_slice;
        use render_raster::readback::{fill_depth_texture, read_texture};
        use render_raster::shadow_denoise_cpu::{denoise_frame, ShadowDenoiseFrame};

        const SIDE: u32 = 16;
        const NEAR: f32 = 0.1;
        const Z: f32 = 5.0;
        let mut gpu = match GpuContext::new_blocking() {
            Ok(gpu) => gpu,
            Err(error) => {
                eprintln!("teste de GPU do denoise da sombra pulado: {error}");
                return;
            }
        };
        let count = (SIDE * SIDE) as usize;
        let targets = FrameTargets::new(&mut gpu, SIDE, SIDE);
        let raw = NEAR / Z;
        fill_depth_texture(&gpu, &targets.gbuffer_depth, &vec![raw; count]);
        // Normal (0, 0, 1) e velocidade zero.
        let normal: Vec<[u16; 4]> = vec![[0x0000, 0x0000, 0x3c00, 0x0000]; count];
        gpu.queue.write_texture(
            targets.gbuffer_normal_rough.texture.as_image_copy(),
            cast_slice(&normal),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SIDE * 8),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );
        let velocity: Vec<[u16; 2]> = vec![[0x0000, 0x0000]; count];
        gpu.queue.write_texture(
            targets.gbuffer_velocity.texture.as_image_copy(),
            cast_slice(&velocity),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SIDE * 4),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );

        // Máscara ruidosa determinística, a mesma do teste do módulo de denoise.
        let ruido = |x: u32, y: u32| {
            let mut h = x.wrapping_mul(374_761_393).wrapping_add(y.wrapping_mul(668_265_263));
            h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
            h ^= h >> 16;
            h as f32 * (1.0 / 4_294_967_296.0)
        };
        let mut mask = vec![0.0_f32; count];
        for y in 0..SIDE {
            for x in 0..SIDE {
                let base = 0.4 + 0.2 * (x as f32) / (SIDE as f32 - 1.0);
                mask[(y * SIDE + x) as usize] = base + 0.2 * (2.0 * ruido(x, y) - 1.0);
            }
        }
        let mask_texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("teste.shadow.mask"),
            size: wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::R32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        gpu.queue.write_texture(
            mask_texture.as_image_copy(),
            cast_slice(&mask),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SIDE * 4),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );
        let mask_view = mask_texture.create_view(&wgpu::TextureViewDescriptor::default());

        let normals = vec![[0.0_f32, 0.0, 1.0]; count];
        let velocity_cpu = vec![[0.0_f32, 0.0]; count];
        let depth = vec![raw; count];
        let frame = ShadowDenoiseFrame {
            width: SIDE,
            height: SIDE,
            mask: &mask,
            depth: &depth,
            normals: &normals,
            velocity: &velocity_cpu,
            history_mask: &mask,
            history_depth: &depth,
            history_normals: &normals,
            depth_ab: [-NEAR, 0.0],
        };
        let reference = denoise_frame(&frame, &render_raster::ShadowDenoiseParams::default());

        let mut link = ShadowDenoiseLink::new(&mut gpu, SIDE, SIDE).expect("ligação do denoise da sombra");
        let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("teste.shadow.link"),
        });
        let output = link.encode(&mut encoder, &targets, &mask_view, [-NEAR, 0.0], true);
        gpu.queue.submit(Some(encoder.finish()));
        let bytes = read_texture(&gpu, output.texture(), SIDE, SIDE).expect("leitura da máscara denoised");
        let got: Vec<f32> = bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        assert_eq!(got.len(), reference.len());
        let mut divergentes = 0;
        for (i, expected) in reference.iter().enumerate() {
            if (got[i] - expected).abs() >= 1e-3 {
                divergentes += 1;
                eprintln!("pixel {i}: gpu {} cpu {expected}", got[i]);
            }
        }
        assert_eq!(divergentes, 0, "{divergentes} pixels divergentes de {}", reference.len());
    }
}
