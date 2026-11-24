//! Passe `motion_blur` (W13c): blur por vetor de velocidade, em três computes.
//!
//! Módulo **isolado**: não está ligado ao frame graph (o coordenador liga). O nó do grafo
//! `motion-blur` lê `hdr.dof`, `gbuffer.velocity` e a profundidade do GBuffer e escreve `hdr.mb`
//! (`render-frame-graph.json`); aqui a API recebe as texturas prontas.
//!
//! ## Entradas ([`MotionBlurInputs`])
//! - `color`: `Rgba16Float`, HDR linear (a cor que o DOF deixa para o TAA).
//! - `velocity`: `Rg16Float`, velocidade em UV/frame do GBuffer (`v = uv_atual − uv_anterior`).
//! - `depth`: `Depth32Float` reverse-Z do GBuffer (`0` = céu), usada só na reconstrução por cone.
//!
//! ## Saída ([`MotionBlurOutputs`])
//! - `color`: `Rgba16Float` com `STORAGE_BINDING | TEXTURE_BINDING`, o `hdr.mb` do grafo.
//!
//! ## Passes (`shaders/motion_blur.wgsl`, computes 8×8)
//! 1. **Classify** (`cs_classify`, §4.1): por tile de 20×20, 20 amostras determinísticas (R2);
//!    guarda a direção da maior velocidade (sinal dobrado no eixo y) e as magnitudes máxima e
//!    mínima do tile.
//! 2. **Dilate** (`cs_dilate`, §4.2): 3×3 que propaga a direção da maior velocidade e o menor
//!    mínimo, para não cortar a esteira na borda do objeto.
//! 3. **Filter** (`cs_filter`, §4.3): 7 taps sobre a velocidade do pixel; caminho barato (média
//!    com deslocamento ξ determinístico) quando o tile se move em bloco, e reconstrução por cone
//!    com rejeição por profundidade e similaridade de velocidade quando há oclusão.
//!
//! O espelho em CPU, com a mesma ordem de operações, é [`crate::motion_blur_cpu`].

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

// spec: SPEC-POST-AA-LENTE §4 — shader do motion blur (classify, dilate e filter).
pub const MOTION_BLUR_SHADER: &str = include_str!("shaders/motion_blur.wgsl");

/// Lado do tile da classificação (§4.1).
// spec: SPEC-POST-AA-LENTE §4.1 — MotionBlurClassify em tiles de 20×20.
pub const MOTION_BLUR_TILE: u32 = 20;
/// Amostras por tile na classificação (§4.1).
// spec: SPEC-POST-AA-LENTE §4.1 — 20 amostras por tile (blue-noise no Enscape; R2 aqui).
pub const MOTION_BLUR_SAMPLES: u32 = 20;
/// Raio do filtro em taps para cada lado (§4.3: 3 por lado + centro).
// spec: SPEC-POST-AA-LENTE §4.3 — 7 taps (3 por lado + centro).
pub const MOTION_BLUR_TAP_RADIUS: i32 = 3;
/// Total de taps do filtro barato (§4.3: 6+1).
// spec: SPEC-POST-AA-LENTE §4.3 — normalização /(6+1).
pub const MOTION_BLUR_TAPS: u32 = 7;
/// Comprimento abaixo do qual o pixel copia a entrada (§4.3).
// spec: SPEC-POST-AA-LENTE §4.3 — early-out com |pixels| ≤ 0,8 px.
pub const MOTION_BLUR_EARLY_OUT_PX: f32 = 0.8;
/// Jitter máximo do lookup do tile e do início dos taps, em px (§4.3).
// spec: SPEC-POST-AA-LENTE §4.3 — jitter de até ±4 px no filtro.
pub const MOTION_BLUR_JITTER_PX: f32 = 4.0;
/// Tolerância relativa de profundidade na rejeição do cone (§4.3).
// spec: SPEC-POST-AA-LENTE §4.3 — rejeição por profundidade na reconstrução por cone.
pub const MOTION_BLUR_DEPTH_TOLERANCE: f32 = 0.1;
/// Obturador padrão em graus (meia-volta, o valor cinematográfico usual).
// spec: SPEC-POST-AA-LENTE §4.4 — shutter = shutterAngle/360; default 180°.
pub const MOTION_BLUR_SHUTTER_DEGREES: f32 = 180.0;
/// Fração máxima da largura que a esteira pode ocupar (`r_motionBlurScreenFraction`).
// spec: SPEC-POST-AA-LENTE §4.4 — blur máximo por `r_motionBlurScreenFraction`; default 5 %.
pub const MOTION_BLUR_SCREEN_FRACTION: f32 = 0.05;
/// Volta completa do obturador, em graus.
// spec: SPEC-POST-AA-LENTE §4.4 — shutter = shutterAngle/360.
pub const MOTION_BLUR_FULL_TURN_DEGREES: f32 = 360.0;
/// Primeiro eixo da sequência R2 das amostras do tile (substitui o blue-noise do Enscape).
// spec: SPEC-POST-AA-LENTE §9.4 — padrão 0,7548777/0,5698403 (R2) no lugar de textura de ruído.
pub const MOTION_BLUR_R2_X: f32 = 0.754_877_7;
/// Segundo eixo da sequência R2 das amostras do tile.
// spec: SPEC-POST-AA-LENTE §9.4 — padrão 0,7548777/0,5698403 (R2) no lugar de textura de ruído.
pub const MOTION_BLUR_R2_Y: f32 = 0.569_840_3;
/// Semente do hash do jitter no eixo x (determinismo, sem relógio).
// spec: SPEC-POST-AA-LENTE §4.3 — jitter determinístico por pixel (regra 10 do executor).
pub const MOTION_BLUR_HASH_SEED_X: u32 = 0x9E37_79B9;
/// Semente do hash do jitter no eixo y.
// spec: SPEC-POST-AA-LENTE §4.3 — jitter determinístico por pixel (regra 10 do executor).
pub const MOTION_BLUR_HASH_SEED_Y: u32 = 0x85EB_CA6B;
/// Multiplicador 1 do hash de inteiro (Wang).
// spec: SPEC-POST-AA-LENTE §4.3 — hash determinístico do jitter.
pub const MOTION_BLUR_HASH_MUL_1: u32 = 0x7FEB_352D;
/// Multiplicador 2 do hash de inteiro (Wang).
// spec: SPEC-POST-AA-LENTE §4.3 — hash determinístico do jitter.
pub const MOTION_BLUR_HASH_MUL_2: u32 = 0x846C_A68B;
/// Limite numérico da velocidade lida do GBuffer (protege `length` de infinito).
// spec: SPEC-POST-AA-LENTE §4.3 — rejeição de NaN/infinito na reconstrução.
pub const MOTION_BLUR_VELOCITY_LIMIT: f32 = 1.0e6;
/// Profundidade linear usada como "infinito" (céu e raw ≤ 0).
// spec: SPEC-POST-AA-LENTE §4.3 — céu/sem geometria não entra na rejeição por profundidade.
pub const MOTION_BLUR_FAR: f32 = 1.0e30;
/// Épsilon das divisões do filtro.
// spec: SPEC-POST-AA-LENTE §4.3 — evita divisão por zero no filtro.
pub const MOTION_BLUR_EPSILON: f32 = 1.0e-6;
/// Lado do grupo de trabalho dos computes.
// spec: SPEC-POST-AA-LENTE §9.1 — todos os passes de pós em compute 8×8.
pub const MOTION_BLUR_LOCAL_SIZE: u32 = 8;
/// Formato dos tiles internos (direção codificada e magnitudes).
// spec: SPEC-POST-AA-LENTE §4.1 — o tile carrega direção e comprimentos em ponto flutuante.
pub const MOTION_BLUR_TILE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Formato da cor de entrada e da saída (o HDR do frame).
// spec: SPEC-POST-AA-LENTE §4.3 — o blur roda no HDR linear de 1 quadro.
pub const MOTION_BLUR_COLOR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Formato do vetor de velocidade lido do GBuffer.
// spec: SPEC-POST-AA-LENTE §4.1 — VelocityTex do GBuffer (`Rg16Float`, UV/frame).
pub const MOTION_BLUR_VELOCITY_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rg16Float;

/// Obturador e fração de tela do motion blur.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MotionBlurSettings {
    /// Abertura em graus (180° = meia-volta).
    pub shutter_degrees: f32,
    /// Fração da largura que a esteira pode ocupar (0 desliga).
    pub screen_fraction: f32,
    /// `false` copia a entrada (no-op declarado).
    pub enabled: bool,
}

impl Default for MotionBlurSettings {
    fn default() -> Self {
        Self {
            shutter_degrees: MOTION_BLUR_SHUTTER_DEGREES,
            screen_fraction: MOTION_BLUR_SCREEN_FRACTION,
            enabled: true,
        }
    }
}

/// Uniform dos três computes (64 B = 4 × vec4, `std140`-compatível).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct MotionBlurParams {
    /// `(largura, altura, 1/largura, 1/altura)`.
    pub screen: [f32; 4],
    /// `(fração do obturador, blur máximo em px, early-out em px, jitter em px)`.
    pub motion: [f32; 4],
    /// `(raio em taps, tolerância de profundidade, ligado, reservado)`.
    pub filter: [f32; 4],
    /// `(a, b)` de `z = −a/(d − b)`; `a = 0` = sem profundidade (só velocidade).
    pub depth: [f32; 4],
}

impl MotionBlurParams {
    /// Uniform do frame; `depth_ab` é o `(a, b)` de `Camera::depth_reconstruction`.
    #[must_use]
    pub fn new(width: u32, height: u32, settings: MotionBlurSettings, depth_ab: Option<(f32, f32)>) -> Self {
        let w = width.max(1) as f32;
        let h = height.max(1) as f32;
        let shutter = (settings.shutter_degrees / MOTION_BLUR_FULL_TURN_DEGREES).clamp(0.0, 1.0);
        let max_blur = (settings.screen_fraction.clamp(0.0, 1.0) * w).max(0.0);
        let depth = depth_ab.map_or([0.0; 4], |(a, b)| [a, b, 0.0, 0.0]);
        Self {
            screen: [w, h, 1.0 / w, 1.0 / h],
            motion: [shutter, max_blur, MOTION_BLUR_EARLY_OUT_PX, MOTION_BLUR_JITTER_PX],
            filter: [
                MOTION_BLUR_TAP_RADIUS as f32,
                MOTION_BLUR_DEPTH_TOLERANCE,
                if settings.enabled { 1.0 } else { 0.0 },
                0.0,
            ],
            depth,
        }
    }
}

/// Entradas do passe (views das texturas do frame; ver a documentação do módulo).
pub struct MotionBlurInputs<'a> {
    pub color: &'a wgpu::TextureView,
    pub velocity: &'a wgpu::TextureView,
    pub depth: &'a wgpu::TextureView,
}

/// Saída do passe (`Rgba16Float` com `STORAGE_BINDING | TEXTURE_BINDING`).
pub struct MotionBlurOutputs<'a> {
    pub color: &'a wgpu::TextureView,
}

/// Pipelines, tiles ping-pong e uniform do motion blur. Não conhece o frame graph.
pub struct MotionBlurPass {
    device: wgpu::Device,
    width: u32,
    height: u32,
    tiles_w: u32,
    tiles_h: u32,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    classify_layout: wgpu::BindGroupLayout,
    dilate_layout: wgpu::BindGroupLayout,
    filter_layout: wgpu::BindGroupLayout,
    classify_pipeline: wgpu::ComputePipeline,
    dilate_pipeline: wgpu::ComputePipeline,
    filter_pipeline: wgpu::ComputePipeline,
    tiles: [wgpu::TextureView; 2],
    /// Mantém as texturas dos tiles vivas (o view sozinho não é dono na API pública).
    _textures: Vec<wgpu::Texture>,
}

impl MotionBlurPass {
    /// Cria pipelines e os dois tiles internos para uma tela `width × height`.
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32, params: MotionBlurParams) -> Self {
        assert!(width > 0 && height > 0, "motion_blur: tela vazia");
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.motion_blur"),
            source: wgpu::ShaderSource::Wgsl(MOTION_BLUR_SHADER.into()),
        });
        let compute = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.motion_blur.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<MotionBlurParams>() as u64),
                },
                count: None,
            }],
        });
        let texture = |binding: u32, sample_type: wgpu::TextureSampleType| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::Texture {
                sample_type,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let float = wgpu::TextureSampleType::Float { filterable: false };
        let storage = |binding: u32, format: wgpu::TextureFormat| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let classify_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.motion_blur.classify"),
            entries: &[texture(0, float), storage(1, MOTION_BLUR_TILE_FORMAT)],
        });
        let dilate_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.motion_blur.dilate"),
            entries: &[texture(2, float), storage(3, MOTION_BLUR_TILE_FORMAT)],
        });
        let filter_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.motion_blur.filter"),
            entries: &[
                texture(0, float),
                texture(4, float),
                texture(5, float),
                wgpu::BindGroupLayoutEntry {
                    binding: 6,
                    visibility: compute,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                storage(7, MOTION_BLUR_COLOR_FORMAT),
            ],
        });
        let pipeline = |label: &'static str, layout: &wgpu::BindGroupLayout, entry: &'static str| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: &[Some(&uniform_layout), Some(layout)],
                immediate_size: 0,
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let classify_pipeline = pipeline("hestia.motion_blur.classify", &classify_layout, "cs_classify");
        let dilate_pipeline = pipeline("hestia.motion_blur.dilate", &dilate_layout, "cs_dilate");
        let filter_pipeline = pipeline("hestia.motion_blur.filter", &filter_layout, "cs_filter");

        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.motion_blur.params"),
            contents: bytemuck::bytes_of(&params),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.motion_blur.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let tiles_w = width.div_ceil(MOTION_BLUR_TILE);
        let tiles_h = height.div_ceil(MOTION_BLUR_TILE);
        let mut textures = Vec::new();
        let tiles = [
            tile_target(device, "hestia.motion_blur.tile_a", tiles_w, tiles_h, &mut textures),
            tile_target(device, "hestia.motion_blur.tile_b", tiles_w, tiles_h, &mut textures),
        ];
        Self {
            device: device.clone(),
            width,
            height,
            tiles_w,
            tiles_h,
            uniform,
            uniform_bind,
            classify_layout,
            dilate_layout,
            filter_layout,
            classify_pipeline,
            dilate_pipeline,
            filter_pipeline,
            tiles,
            _textures: textures,
        }
    }

    /// Atualiza o uniform do frame (obturador, blur máximo, profundidade e chave on/off).
    pub fn update(&self, queue: &wgpu::Queue, params: MotionBlurParams) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&params));
    }

    /// Grava classificação, dilatação e filtro no encoder (depois de `update`).
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, inputs: &MotionBlurInputs<'_>, outputs: &MotionBlurOutputs<'_>) {
        let groups_tiles = (self.tiles_w.div_ceil(MOTION_BLUR_LOCAL_SIZE), self.tiles_h.div_ceil(MOTION_BLUR_LOCAL_SIZE), 1);
        let groups_pixels = (self.width.div_ceil(MOTION_BLUR_LOCAL_SIZE), self.height.div_ceil(MOTION_BLUR_LOCAL_SIZE), 1);

        let classify_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.motion_blur.classify.bind"),
            layout: &self.classify_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.velocity),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&self.tiles[0]),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("motion-blur-classify"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.classify_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &classify_bind, &[]);
            pass.dispatch_workgroups(groups_tiles.0, groups_tiles.1, 1);
        }

        let dilate_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.motion_blur.dilate.bind"),
            layout: &self.dilate_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&self.tiles[0]),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&self.tiles[1]),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("motion-blur-dilate"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.dilate_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &dilate_bind, &[]);
            pass.dispatch_workgroups(groups_tiles.0, groups_tiles.1, 1);
        }

        let filter_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.motion_blur.filter.bind"),
            layout: &self.filter_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(inputs.velocity),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(&self.tiles[1]),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(inputs.color),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(inputs.depth),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(outputs.color),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("motion-blur-filter"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.filter_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &filter_bind, &[]);
            pass.dispatch_workgroups(groups_pixels.0, groups_pixels.1, 1);
        }
    }
}

fn tile_target(device: &wgpu::Device, label: &'static str, width: u32, height: u32, keep: &mut Vec<wgpu::Texture>) -> wgpu::TextureView {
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
        format: MOTION_BLUR_TILE_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING,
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
    fn uniforme_tem_64_bytes_como_o_shader() {
        // 4 × vec4 (64 B), o mesmo span de `struct MotionBlur` no WGSL.
        assert_eq!(std::mem::size_of::<MotionBlurParams>(), 64);
    }

    #[test]
    fn desligado_grava_a_chave_em_zero() {
        let params = MotionBlurParams::new(
            1920,
            1080,
            MotionBlurSettings {
                enabled: false,
                ..MotionBlurSettings::default()
            },
            None,
        );
        assert_eq!(params.filter[2], 0.0);
        assert_eq!(params.motion[0], 0.5);
        assert_eq!(params.motion[1], 96.0);
    }
}
