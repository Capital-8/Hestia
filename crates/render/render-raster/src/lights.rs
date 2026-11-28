//! Luzes artificiais pontuais e spot na GPU (E9/F6.1; `shaders/lights.wgsl`).
//!
//! Este módulo **não** está ligado no frame graph: empacota as [`SceneLight`] do espelho de cena num
//! buffer de armazenamento e publica o layout/bind group que o coordenador liga no passe de luz
//! direta depois. Só `point` e `spot` são renderizados nesta ficha; `area`, hemisférica e IES ficam
//! para as fichas seguintes e **nunca** viram erro: a luz é ignorada com aviso.
//!
//! ## Formato do buffer (`GpuLight`, 64 B, alinhado a 16)
//!
//! | offset | campo | conteúdo |
//! |---:|---|---|
//! | 0 | `pos_range` | `xyz` posição (m, mundo); `w` alcance (m), `0` = derivar |
//! | 16 | `dir_cone` | `xyz` eixo unitário do spot (`point`: `(0,0,−1)`); `w` `cos(outer/2)` |
//! | 32 | `color_int` | `rgb` cor linear; `a` intensidade (cd) |
//! | 48 | `info` | `x` flags (`1` spot, `2` castShadow); `y` índice da máscara de sombra (`0xFFFF_FFFF` = sem sombra); `z` bits de `cos(inner/2)`; `w` reservado |
//!
//! O uniform [`LightsCount`] (16 B) leva `x` = número de luzes e `y` = capacidade. O bind group
//! (grupo escolhido pelo chamador) é: `0` uniform de contagem, `1` storage somente leitura.
//!
//! ## Unidades e ordem
//!
//! Intensidade em **cd** ([`CONTRATO-CENA §3.6`](docs/render/CONTRATO-CENA.md)) e cor `#rrggbb`
//! decodificada pela EOTF exata para linear. O empacotamento ordena as luzes por `id` (bytes) de
//! forma estável e determinística, limita a `capacity` e resolve o alcance ausente por
//! [`derived_range`]. Os ângulos do contrato são a **abertura total** do cone (o modelo usa
//! `θ/2` no ângulo sólido, `LUMINARIA §3`); aqui eles viram `cos(θ/2)`.
//!
//! A matemática exata (mesma ordem de operações) está em [`crate::lights_cpu`].

use bytemuck::{Pod, Zeroable};
use render_core::params::{LIGHTS_MAX_DESKTOP, LIGHT_RANGE_MAX_M};
use render_core::scene::{LightKind, SceneLight};

use crate::params::LIGHT_DERIVED_RANGE_MIN_LUX;
use crate::upload::srgb_hex_to_linear;

/// Shader do módulo (`shaders/lights.wgsl`): só structs e funções, sem bindings.
pub const LIGHTS_SHADER: &str = include_str!("shaders/lights.wgsl");

/// Tamanho do registro de luz no WGSL (`SPEC-ILUMINACAO §8.2`, adaptado a 4 `vec4`).
pub const GPU_LIGHT_BYTES: usize = 64;

/// Aviso: tipo de luz aceito pelo contrato mas ainda não renderizado (`area`, hemisférica ou desconhecido).
pub const LIGHT_KIND_NOT_RENDERED: &str = "light_kind_not_rendered";
/// Aviso: IES ainda não avaliado nesta ficha; a luz é renderizada sem o perfil.
pub const LIGHT_IES_NOT_RENDERED: &str = "light_ies_not_rendered";
/// Aviso: luz com dado não finito/negativo ou cone invertido; ignorada para não contaminar o HDR.
pub const LIGHT_INVALID_IGNORED: &str = "light_invalid_ignored";
/// Aviso: o espelho tem mais luzes que a capacidade do buffer; o excesso (maiores ids) fica de fora.
pub const LIGHT_LIMIT_REACHED: &str = "lights_limit_reached";

/// `info.y` de uma luz sem máscara de sombra (F4.3-estendido usa os índices das luzes com `castShadow`).
pub const SHADOW_MASK_NONE: u32 = 0xFFFF_FFFF;
/// `info.x` bit 0: a luz é um spot.
pub const LIGHT_FLAG_SPOT: u32 = 1;
/// `info.x` bit 1: a luz participa da máscara de sombra local (F4.3-estendido).
pub const LIGHT_FLAG_CAST_SHADOW: u32 = 2;

/// Registro de luz na GPU: espelho exato de `GpuLight` do WGSL (64 B, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GpuLight {
    /// `xyz` posição (m, mundo); `w` alcance (m) — `0` faz o shader derivar.
    pub pos_range: [f32; 4],
    /// `xyz` eixo unitário do spot; `w` `cos(outer/2)`.
    pub dir_cone: [f32; 4],
    /// `rgb` cor linear; `a` intensidade (cd).
    pub color_int: [f32; 4],
    /// `x` flags; `y` índice da máscara de sombra; `z` bits de `cos(inner/2)`; `w` reservado.
    pub info: [u32; 4],
}

const _: () = assert!(std::mem::size_of::<GpuLight>() == GPU_LIGHT_BYTES);

/// Uniform de contagem: espelho de `LightsCount` do WGSL (16 B).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Pod, Zeroable)]
pub struct LightsCount {
    /// `x` luzes válidas; `y` capacidade; `zw` zero.
    pub count: [u32; 4],
}

impl LightsCount {
    /// Contagem para um quadro.
    #[must_use]
    pub const fn new(count: u32, capacity: u32) -> Self {
        Self {
            count: [count, capacity, 0, 0],
        }
    }
}

/// Aviso de empacotamento de luzes (determinístico, na ordem dos ids ordenados).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LightWarning {
    /// Um dos códigos `LIGHT_*` deste módulo.
    pub code: &'static str,
    /// `id` da luz do contrato.
    pub light_id: String,
}

impl LightWarning {
    fn new(code: &'static str, light_id: &str) -> Self {
        Self {
            code,
            light_id: light_id.to_owned(),
        }
    }
}

/// Resultado de um empacotamento: registros, ids na mesma ordem, avisos e quantas luzes sobraram.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct LightPack {
    /// Registros prontos para o storage buffer, ordenados por `id`.
    pub lights: Vec<GpuLight>,
    /// `id` do contrato de cada registro (`ids[i]` ↔ `lights[i]`).
    pub ids: Vec<String>,
    /// Avisos na ordem dos ids ordenados.
    pub warnings: Vec<LightWarning>,
    /// Capacidade usada no empacotamento (vai no uniform).
    pub capacity: u32,
    /// Luzes válidas que não couberam na capacidade.
    pub truncated: usize,
}

impl LightPack {
    /// Número de luzes empacotadas.
    #[must_use]
    pub fn count(&self) -> u32 {
        self.lights.len() as u32
    }

    /// Bytes do storage buffer ocupados pelos registros.
    #[must_use]
    pub fn bytes(&self) -> u64 {
        (self.lights.len() * GPU_LIGHT_BYTES) as u64
    }

    /// Uniform de contagem deste pacote.
    #[must_use]
    pub fn counts(&self) -> LightsCount {
        LightsCount::new(self.count(), self.capacity)
    }
}

/// Alcance derivado quando a luz não declara `range`: raio em que a incidência cai a
/// `LIGHT_DERIVED_RANGE_MIN_LUX`, limitado ao teto do contrato. `0` para intensidade não positiva.
// spec: SPEC-ILUMINACAO-ARTIFICIAL §1.4 / docs/render/E9-LUZES.md — derivação nossa (sem BVH nesta ficha).
#[must_use]
pub fn derived_range(intensity: f32) -> f32 {
    if !intensity.is_finite() || intensity <= 0.0 {
        return 0.0;
    }
    (intensity / LIGHT_DERIVED_RANGE_MIN_LUX).sqrt().min(LIGHT_RANGE_MAX_M)
}

/// Empacota as luzes do espelho de cena em até `capacity` registros, em ordem estável de `id`.
///
/// Tipos fora de pontual/spot, IES e luzes inválidas não são erro: entram em [`LightPack::warnings`].
#[must_use]
pub fn resolve_lights(lights: &[SceneLight], capacity: u32) -> LightPack {
    let mut ordered: Vec<&SceneLight> = lights.iter().collect();
    // Estável por bytes do id (determinístico; ids são únicos no contrato).
    ordered.sort_by(|a, b| a.id.cmp(&b.id));

    let mut pack = LightPack {
        capacity,
        ..LightPack::default()
    };
    let mut shadow_slot = 0_u32;
    for light in ordered {
        if pack.lights.len() >= capacity as usize {
            if pack.truncated == 0 {
                pack.warnings.push(LightWarning::new(LIGHT_LIMIT_REACHED, &light.id));
            }
            pack.truncated += 1;
            continue;
        }
        if !matches!(light.kind, LightKind::Point | LightKind::Spot) {
            pack.warnings.push(LightWarning::new(LIGHT_KIND_NOT_RENDERED, &light.id));
            continue;
        }
        if light.ies.is_some() {
            pack.warnings.push(LightWarning::new(LIGHT_IES_NOT_RENDERED, &light.id));
        }
        match pack_light(light, shadow_slot) {
            Some(gpu) => {
                if gpu.info[0] & LIGHT_FLAG_CAST_SHADOW != 0 {
                    shadow_slot += 1;
                }
                pack.ids.push(light.id.clone());
                pack.lights.push(gpu);
            }
            None => pack.warnings.push(LightWarning::new(LIGHT_INVALID_IGNORED, &light.id)),
        }
    }
    pack
}

/// Um registro a partir de uma luz já validada como pontual/spot. `None` = dado inválido (NaN,
/// negativo, cone invertido, sem direção), que o chamador ignora com aviso.
fn pack_light(light: &SceneLight, shadow_slot: u32) -> Option<GpuLight> {
    let position = light.position;
    if !(position.x.is_finite() && position.y.is_finite() && position.z.is_finite()) {
        return None;
    }
    if !light.intensity.is_finite() || light.intensity < 0.0 {
        return None;
    }
    let color = parse_hex_color(&light.color)?;
    let range = match light.range {
        Some(range) if range.is_finite() && range > 0.0 => range.min(LIGHT_RANGE_MAX_M),
        Some(_) => return None,
        None => derived_range(light.intensity),
    };
    let (axis, cos_outer, cos_inner) = match light.kind {
        LightKind::Point => {
            let axis = light
                .direction
                .and_then(|d| {
                    let len = (d.x * d.x + d.y * d.y + d.z * d.z).sqrt();
                    (len.is_finite() && len > 1.0e-6).then_some([d.x / len, d.y / len, d.z / len])
                })
                .unwrap_or([0.0, 0.0, -1.0]);
            (axis, 0.0, 1.0)
        }
        LightKind::Spot => {
            let direction = light.direction?;
            let length = (direction.x * direction.x + direction.y * direction.y + direction.z * direction.z).sqrt();
            if !length.is_finite() || length <= 1.0e-6 {
                return None;
            }
            // Abertura total do contrato (LUMINARIA §3); o cosseno usa a metade do ângulo.
            // spec: LUMINARIA §3 / luzParaCena.ts — ausentes = hemisfério (180° de abertura).
            let (inner_deg, outer_deg) = match (light.inner_cone_deg, light.outer_cone_deg) {
                (Some(inner), Some(outer)) if inner.is_finite() && outer.is_finite() && inner >= 0.0 && outer <= 180.0 && inner <= outer => (inner, outer),
                (None, None) => (180.0, 180.0),
                _ => return None,
            };
            let cos_inner = (inner_deg * std::f32::consts::PI / 360.0).cos();
            let cos_outer = (outer_deg * std::f32::consts::PI / 360.0).cos();
            ([direction.x / length, direction.y / length, direction.z / length], cos_outer, cos_inner)
        }
        LightKind::Area | LightKind::Unsupported => return None,
    };
    let mut flags = 0_u32;
    if light.kind == LightKind::Spot {
        flags |= LIGHT_FLAG_SPOT;
    }
    let shadow_index = if light.cast_shadow {
        flags |= LIGHT_FLAG_CAST_SHADOW;
        shadow_slot
    } else {
        SHADOW_MASK_NONE
    };
    Some(GpuLight {
        pos_range: [position.x, position.y, position.z, range],
        dir_cone: [axis[0], axis[1], axis[2], cos_outer],
        color_int: [color[0], color[1], color[2], light.intensity],
        info: [flags, shadow_index, cos_inner.to_bits(), 0],
    })
}

/// `#rrggbb` estrito; qualquer outro texto é luz inválida (o contrato já recusaria a cena).
fn parse_hex_color(hex: &str) -> Option<[f32; 3]> {
    let bytes = hex.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(u8::is_ascii_hexdigit) {
        return None;
    }
    Some(srgb_hex_to_linear(hex))
}

/// Recursos da GPU para as luzes: storage buffer, uniform de contagem e bind group.
pub struct LightsGpu {
    capacity: u32,
    lights: wgpu::Buffer,
    count: wgpu::Buffer,
    layout: wgpu::BindGroupLayout,
    bind: wgpu::BindGroup,
}

impl std::fmt::Debug for LightsGpu {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LightsGpu").field("capacity", &self.capacity).finish_non_exhaustive()
    }
}

impl LightsGpu {
    /// Cria o buffer para até `capacity` luzes (use `Limits::desktop().max_lights`, 4.096, ou o
    /// limite efetivo da sessão). Capacidade 0 é recusada: o buffer precisa de pelo menos um registro.
    #[must_use]
    pub fn new(device: &wgpu::Device, capacity: u32) -> Self {
        assert!(capacity > 0, "LightsGpu: capacidade 0 não tem o que ligar");
        assert!(capacity <= LIGHTS_MAX_DESKTOP, "LightsGpu: capacidade acima do teto do contrato");
        let layout = Self::create_bind_group_layout(device, capacity);
        let size = u64::from(capacity) * GPU_LIGHT_BYTES as u64;
        let lights = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.lights"),
            size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let count = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.lights.count"),
            size: std::mem::size_of::<LightsCount>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.lights.bind"),
            layout: &layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: count.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: lights.as_entire_binding(),
                },
            ],
        });
        Self {
            capacity,
            lights,
            count,
            layout,
            bind,
        }
    }

    /// Layout do grupo das luzes (o coordenador escolhe o índice do grupo no `screen.wgsl`).
    #[must_use]
    pub fn create_bind_group_layout(device: &wgpu::Device, capacity: u32) -> wgpu::BindGroupLayout {
        assert!(capacity > 0, "LightsGpu: capacidade 0 não tem o que ligar");
        assert!(capacity <= LIGHTS_MAX_DESKTOP, "LightsGpu: capacidade acima do teto do contrato");
        let visibility = wgpu::ShaderStages::FRAGMENT | wgpu::ShaderStages::COMPUTE;
        device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.lights.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<LightsCount>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(u64::from(capacity) * GPU_LIGHT_BYTES as u64),
                    },
                    count: None,
                },
            ],
        })
    }

    /// Layout do grupo criado por [`Self::new`].
    #[must_use]
    pub fn bind_group_layout(&self) -> &wgpu::BindGroupLayout {
        &self.layout
    }

    /// Bind group criado por [`Self::new`] (uniform + storage).
    #[must_use]
    pub fn bind_group(&self) -> &wgpu::BindGroup {
        &self.bind
    }

    /// Capacidade do buffer (luzes).
    #[must_use]
    pub const fn capacity(&self) -> u32 {
        self.capacity
    }

    /// Empacota e envia as luzes do espelho de cena; devolve os avisos para o chamador publicar.
    #[must_use]
    pub fn upload(&self, queue: &wgpu::Queue, lights: &[SceneLight]) -> LightPack {
        let pack = resolve_lights(lights, self.capacity);
        if !pack.lights.is_empty() {
            queue.write_buffer(&self.lights, 0, bytemuck::cast_slice(&pack.lights));
        }
        queue.write_buffer(&self.count, 0, bytemuck::bytes_of(&pack.counts()));
        pack
    }
}
