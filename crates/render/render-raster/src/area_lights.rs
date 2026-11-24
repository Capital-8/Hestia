//! Luzes de área retangulares e em disco (W15; `shaders/area_lights.wgsl` + `area_lights_cpu.rs`).
//!
//! Este módulo **não** está ligado no frame graph: empacota as luzes `area` do espelho de cena num
//! buffer de armazenamento e publica o layout/bind group que o coordenador liga no passe de luz
//! direta depois. A matemática é a rota **analítica** documentada em
//! [`SPEC-ILUMINACAO-ARTIFICIAL §2.2`](docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md):
//! a spec não traz os valores das tabelas LTC de Heitz et al. (só diz que são 64×64 e geradas no
//! build), então **não inventamos tabela**: o retângulo usa a integral exata de irradiância de
//! polígono (Lambert, a mesma integral de ângulo sólido citada na §2.2) e o disco é o mesmo
//! polígono com 32 lados (erro de área < 0,7 %), com corte de horizonte. O caminho LTC com tabela
//! fica para quando a tabela for gerada (§8.6); o especular usa o ponto representativo mais próximo
//! da área, também como a §2.2 descreve para o modo 0.
//!
//! ## Formato do buffer (`GpuAreaLight`, 64 B, alinhado a 16)
//!
//! | offset | campo | conteúdo |
//! |---:|---|---|
//! | 0 | `pos_halfw` | `xyz` posição (m, mundo); `w` meia-largura (retângulo) ou raio (disco) |
//! | 16 | `dir_halfh` | `xyz` eixo unitário de emissão; `w` meia-altura (retângulo; `0` no disco) |
//! | 32 | `color_radiance` | `rgb` cor linear; `a` radiância emitida em **cd/m²** (uma face) |
//! | 48 | `info` | `x` forma (`0` retângulo, `1` disco); `y` flags (`1` castShadow, reservado); `zw` zero |
//!
//! O uniform [`AreaLightsCount`] (16 B) leva `x` = número de luzes e `y` = capacidade. O bind group
//! (grupo escolhido pelo chamador) é: `0` uniform de contagem, `1` storage somente leitura.
//!
//! ## Unidades e energia
//!
//! Radiância em **cd/m²** e cor `#rrggbb` decodificada pela EOTF exata para linear
//! ([`CONTRATO-CENA §3.6`](docs/render/CONTRATO-CENA.md)). Como a radiância já é a grandeza
//! emitida, a regra de energia do [`SPEC-ILUMINACAO-ARTIFICIAL §8.1`] vale direto:
//! `L_o = albedo/π · ∫ L_e cosθ dω`, sem o `1/(4π·A)` do Enscape (lacuna L2 fechada pela spec).
//! O espelho de cena (`SceneLight`) só modela **retângulo** (`width`/`height`); o disco existe na
//! API do módulo/shader para a extensão futura do contrato.
//!
//! A matemática exata (mesma ordem de operações) está em [`crate::area_lights_cpu`].

use bytemuck::{Pod, Zeroable};
use render_core::params::{LIGHTS_MAX_DESKTOP, LIGHT_AREA_SIDE_MAX_M, LIGHT_INTENSITY_MAX};
use render_core::scene::{LightKind, SceneLight};

use crate::upload::srgb_hex_to_linear;

/// Shader do módulo (`shaders/area_lights.wgsl`): só structs e funções, sem bindings.
pub const AREA_LIGHTS_SHADER: &str = include_str!("shaders/area_lights.wgsl");

/// Tamanho do registro de luz de área no WGSL (4 `vec4`, alinhado a 16).
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.2 — layout de 4 `vec4` (adaptação nossa do registro de 64 B).
pub const GPU_AREA_LIGHT_BYTES: usize = 64;

/// `info.x`: retângulo (`width` × `height`).
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — forma retângulo (`AREA_LIGHT_TYPE_RECT`).
pub const AREA_LIGHT_SHAPE_RECT: u32 = 0;
/// `info.x`: disco (raio; `dir_halfh.w` é ignorado).
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — forma disco (`AREA_LIGHT_TYPE_DISC`).
pub const AREA_LIGHT_SHAPE_DISC: u32 = 1;
/// `info.y` bit 0: a luz pediu sombra. Nesta ficha a sombra **não** é avaliada (fica para a ligação).
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.8 — sombra local reservada; sem avaliação nesta ficha.
pub const AREA_LIGHT_FLAG_CAST_SHADOW: u32 = 1;

/// Aviso: tipo de luz que não é `area`; ignorada sem erro.
pub const AREA_LIGHT_KIND_NOT_AREA: &str = "area_light_kind_not_area";
/// Aviso: dado não finito/negativo, lado fora de `(0, 1000] m` ou sem direção; ignorada.
pub const AREA_LIGHT_INVALID_IGNORED: &str = "area_light_invalid_ignored";
/// Aviso: sombra pedida pela luz, mas ainda não avaliada nesta ficha (fica para a ligação).
pub const AREA_LIGHT_SHADOW_NOT_RENDERED: &str = "area_light_shadow_not_rendered";
/// Aviso: o espelho tem mais luzes de área que a capacidade; o excesso (maiores ids) fica de fora.
pub const AREA_LIGHT_LIMIT_REACHED: &str = "area_light_limit_reached";

// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do alvo `Rgba16Float` (65.504); a contribuição é limitada a ele.
pub const AREA_LIGHT_MAX_RADIANCE: f32 = 65_504.0;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.3 — `MIN_AREA_LIGHT_ROUGHNESS` para retângulo.
pub const AREA_LIGHT_MIN_ROUGHNESS: f32 = 0.001_4;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.3 — `MIN_AREA_LIGHT_ROUGHNESS_SPHERE_DISC` para disco.
pub const AREA_LIGHT_MIN_ROUGHNESS_DISC: f32 = 0.003_2;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — disco analítico; aqui tessellado em 32 lados (escolha nossa, erro < 0,7 %).
pub const AREA_LIGHT_DISC_SEGMENTS: u32 = 32;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.3 — corte de horizonte (`z > 0`); margem em metros para o ponto não pousar no plano.
pub const AREA_LIGHT_FRONT_EPS_M: f32 = 1.0e-5;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — aresta degenerada (vértice coincidente) não contribui.
pub const AREA_LIGHT_EPS: f32 = 1.0e-6;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.2 — base ortonormal determinística; limiar do eixo de referência (escolha nossa).
pub const AREA_LIGHT_AXIS_Z_EPS: f32 = 0.999;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — π e 1/π da integral de ângulo sólido e do Lambert.
pub const AREA_LIGHT_PI: f32 = std::f32::consts::PI;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — 1/π aplicado uma única vez no difuso (regra ratificada).
pub const AREA_LIGHT_INV_PI: f32 = 0.318_309_87;

/// Registro de luz de área na GPU: espelho exato de `GpuAreaLight` do WGSL (64 B, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GpuAreaLight {
    /// `xyz` posição (m, mundo); `w` meia-largura (retângulo) ou raio (disco).
    pub pos_halfw: [f32; 4],
    /// `xyz` eixo unitário de emissão; `w` meia-altura (retângulo; `0` no disco).
    pub dir_halfh: [f32; 4],
    /// `rgb` cor linear; `a` radiância emitida (cd/m², uma face).
    pub color_radiance: [f32; 4],
    /// `x` forma (`AREA_LIGHT_SHAPE_*`); `y` flags; `zw` reservado (zero).
    pub info: [u32; 4],
}

const _: () = assert!(std::mem::size_of::<GpuAreaLight>() == GPU_AREA_LIGHT_BYTES);

impl GpuAreaLight {
    /// Retângulo validado: posição, eixo de emissão normalizado, meias-extensões e radiância cd/m².
    ///
    /// `None` para dado não finito/negativo ou eixo degenerado (o chamador ignora com aviso).
    #[must_use]
    pub fn rect(position: [f32; 3], direction: [f32; 3], half_w: f32, half_h: f32, color: [f32; 3], radiance: f32) -> Option<Self> {
        if !(half_w.is_finite() && half_h.is_finite() && half_w > 0.0 && half_h > 0.0) {
            return None;
        }
        Self::new(position, direction, half_w, half_h, color, radiance, AREA_LIGHT_SHAPE_RECT)
    }

    /// Disco validado: posição, eixo de emissão normalizado, raio e radiância cd/m².
    #[must_use]
    pub fn disc(position: [f32; 3], direction: [f32; 3], radius: f32, color: [f32; 3], radiance: f32) -> Option<Self> {
        if !(radius.is_finite() && radius > 0.0) {
            return None;
        }
        Self::new(position, direction, radius, 0.0, color, radiance, AREA_LIGHT_SHAPE_DISC)
    }

    fn new(position: [f32; 3], direction: [f32; 3], half_w: f32, half_h: f32, color: [f32; 3], radiance: f32, shape: u32) -> Option<Self> {
        if !(position[0].is_finite() && position[1].is_finite() && position[2].is_finite()) {
            return None;
        }
        if !(color[0].is_finite() && color[1].is_finite() && color[2].is_finite()) {
            return None;
        }
        if !radiance.is_finite() || !(0.0..=LIGHT_INTENSITY_MAX).contains(&radiance) {
            return None;
        }
        let length = (direction[0] * direction[0] + direction[1] * direction[1] + direction[2] * direction[2]).sqrt();
        if !length.is_finite() || length <= 1.0e-6 {
            return None;
        }
        Some(Self {
            pos_halfw: [position[0], position[1], position[2], half_w],
            dir_halfh: [direction[0] / length, direction[1] / length, direction[2] / length, half_h],
            color_radiance: [color[0], color[1], color[2], radiance],
            info: [shape, 0, 0, 0],
        })
    }

    /// Forma (`AREA_LIGHT_SHAPE_*`).
    #[must_use]
    pub const fn shape(&self) -> u32 {
        self.info[0]
    }

    /// Radiância emitida em cd/m².
    #[must_use]
    pub const fn radiance(&self) -> f32 {
        self.color_radiance[3]
    }
}

/// Uniform de contagem: espelho de `AreaLightsCount` do WGSL (16 B).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Pod, Zeroable)]
pub struct AreaLightsCount {
    /// `x` luzes válidas; `y` capacidade; `zw` zero.
    pub count: [u32; 4],
}

impl AreaLightsCount {
    /// Contagem para um quadro.
    #[must_use]
    pub const fn new(count: u32, capacity: u32) -> Self {
        Self {
            count: [count, capacity, 0, 0],
        }
    }
}

/// Aviso de empacotamento de luzes de área (determinístico, na ordem dos ids ordenados).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AreaLightWarning {
    /// Um dos códigos `AREA_LIGHT_*` deste módulo.
    pub code: &'static str,
    /// `id` da luz do contrato.
    pub light_id: String,
}

impl AreaLightWarning {
    fn new(code: &'static str, light_id: &str) -> Self {
        Self {
            code,
            light_id: light_id.to_owned(),
        }
    }
}

/// Resultado de um empacotamento: registros, ids na mesma ordem, avisos e quantas luzes sobraram.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct AreaLightPack {
    /// Registros prontos para o storage buffer, ordenados por `id`.
    pub lights: Vec<GpuAreaLight>,
    /// `id` do contrato de cada registro (`ids[i]` ↔ `lights[i]`).
    pub ids: Vec<String>,
    /// Avisos na ordem dos ids ordenados.
    pub warnings: Vec<AreaLightWarning>,
    /// Capacidade usada no empacotamento (vai no uniform).
    pub capacity: u32,
    /// Luzes válidas que não couberam na capacidade.
    pub truncated: usize,
}

impl AreaLightPack {
    /// Número de luzes empacotadas.
    #[must_use]
    pub fn count(&self) -> u32 {
        self.lights.len() as u32
    }

    /// Bytes do storage buffer ocupados pelos registros.
    #[must_use]
    pub fn bytes(&self) -> u64 {
        (self.lights.len() * GPU_AREA_LIGHT_BYTES) as u64
    }

    /// Uniform de contagem deste pacote.
    #[must_use]
    pub fn counts(&self) -> AreaLightsCount {
        AreaLightsCount::new(self.count(), self.capacity)
    }
}

/// Empacota as luzes `area` do espelho de cena em até `capacity` registros, em ordem estável de `id`.
///
/// Tipos diferentes de `area`, luzes inválidas e sombras ainda não avaliadas não são erro: entram
/// em [`AreaLightPack::warnings`].
#[must_use]
pub fn resolve_area_lights(lights: &[SceneLight], capacity: u32) -> AreaLightPack {
    let mut ordered: Vec<&SceneLight> = lights.iter().collect();
    // Estável por bytes do id (determinístico; ids são únicos no contrato).
    ordered.sort_by(|a, b| a.id.cmp(&b.id));

    let mut pack = AreaLightPack {
        capacity,
        ..AreaLightPack::default()
    };
    for light in ordered {
        if pack.lights.len() >= capacity as usize {
            if pack.truncated == 0 {
                pack.warnings.push(AreaLightWarning::new(AREA_LIGHT_LIMIT_REACHED, &light.id));
            }
            pack.truncated += 1;
            continue;
        }
        if light.kind != LightKind::Area {
            pack.warnings.push(AreaLightWarning::new(AREA_LIGHT_KIND_NOT_AREA, &light.id));
            continue;
        }
        if light.cast_shadow {
            pack.warnings.push(AreaLightWarning::new(AREA_LIGHT_SHADOW_NOT_RENDERED, &light.id));
        }
        match pack_area_light(light) {
            Some(gpu) => {
                pack.ids.push(light.id.clone());
                pack.lights.push(gpu);
            }
            None => pack.warnings.push(AreaLightWarning::new(AREA_LIGHT_INVALID_IGNORED, &light.id)),
        }
    }
    pack
}

/// Um registro a partir de uma luz `area` do contrato 1.3 (só retângulo).
fn pack_area_light(light: &SceneLight) -> Option<GpuAreaLight> {
    let width = light.width?;
    let height = light.height?;
    if !(width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0) {
        return None;
    }
    if width > LIGHT_AREA_SIDE_MAX_M || height > LIGHT_AREA_SIDE_MAX_M {
        return None;
    }
    let direction = light.direction?;
    let color = parse_hex_color(&light.color)?;
    let mut gpu = GpuAreaLight::rect(
        [light.position.x, light.position.y, light.position.z],
        [direction.x, direction.y, direction.z],
        width * 0.5,
        height * 0.5,
        color,
        light.intensity,
    )?;
    if light.cast_shadow {
        gpu.info[1] |= AREA_LIGHT_FLAG_CAST_SHADOW;
    }
    Some(gpu)
}

/// `#rrggbb` estrito; qualquer outro texto é luz inválida (o contrato já recusaria a cena).
fn parse_hex_color(hex: &str) -> Option<[f32; 3]> {
    let bytes = hex.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(u8::is_ascii_hexdigit) {
        return None;
    }
    Some(srgb_hex_to_linear(hex))
}

/// Recursos da GPU para as luzes de área: storage buffer, uniform de contagem e bind group.
pub struct AreaLightsGpu {
    capacity: u32,
    lights: wgpu::Buffer,
    count: wgpu::Buffer,
    layout: wgpu::BindGroupLayout,
    bind: wgpu::BindGroup,
}

impl std::fmt::Debug for AreaLightsGpu {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AreaLightsGpu").field("capacity", &self.capacity).finish_non_exhaustive()
    }
}

impl AreaLightsGpu {
    /// Cria o buffer para até `capacity` luzes de área. Capacidade 0 é recusada: o buffer precisa
    /// de pelo menos um registro.
    #[must_use]
    pub fn new(device: &wgpu::Device, capacity: u32) -> Self {
        assert!(capacity > 0, "AreaLightsGpu: capacidade 0 não tem o que ligar");
        assert!(capacity <= LIGHTS_MAX_DESKTOP, "AreaLightsGpu: capacidade acima do teto do contrato");
        let layout = Self::create_bind_group_layout(device, capacity);
        let size = u64::from(capacity) * GPU_AREA_LIGHT_BYTES as u64;
        let lights = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.area_lights"),
            size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let count = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.area_lights.count"),
            size: std::mem::size_of::<AreaLightsCount>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.area_lights.bind"),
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

    /// Layout do grupo das luzes de área (o coordenador escolhe o índice do grupo).
    #[must_use]
    pub fn create_bind_group_layout(device: &wgpu::Device, capacity: u32) -> wgpu::BindGroupLayout {
        assert!(capacity > 0, "AreaLightsGpu: capacidade 0 não tem o que ligar");
        assert!(capacity <= LIGHTS_MAX_DESKTOP, "AreaLightsGpu: capacidade acima do teto do contrato");
        let visibility = wgpu::ShaderStages::FRAGMENT | wgpu::ShaderStages::COMPUTE;
        device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.area_lights.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<AreaLightsCount>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(u64::from(capacity) * GPU_AREA_LIGHT_BYTES as u64),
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

    /// Capacidade do buffer (luzes de área).
    #[must_use]
    pub const fn capacity(&self) -> u32 {
        self.capacity
    }

    /// Empacota e envia as luzes de área do espelho de cena; devolve os avisos para o chamador publicar.
    #[must_use]
    pub fn upload(&self, queue: &wgpu::Queue, lights: &[SceneLight]) -> AreaLightPack {
        let pack = resolve_area_lights(lights, self.capacity);
        if !pack.lights.is_empty() {
            queue.write_buffer(&self.lights, 0, bytemuck::cast_slice(&pack.lights));
        }
        queue.write_buffer(&self.count, 0, bytemuck::bytes_of(&pack.counts()));
        pack
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn area(id: &str, width: f32, height: f32) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Area,
            position: render_core::Vec3::new(0.0, 0.0, 2.0),
            direction: Some(render_core::Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffffff".to_owned(),
            intensity: 1.0,
            unit: "cd/m2".to_owned(),
            width: Some(width),
            height: Some(height),
            ..SceneLight::default()
        }
    }

    #[test]
    fn registros_de_area_tem_64_bytes_e_forma_explicita() {
        let rect = GpuAreaLight::rect([0.0, 0.0, 2.0], [0.0, 0.0, -2.0], 1.0, 0.5, [1.0, 1.0, 1.0], 10.0).unwrap();
        assert_eq!(std::mem::size_of::<GpuAreaLight>(), 64);
        assert_eq!(rect.shape(), AREA_LIGHT_SHAPE_RECT);
        assert_eq!(rect.pos_halfw[3], 1.0);
        assert_eq!(rect.dir_halfh[3], 0.5);
        assert_eq!(rect.dir_halfh[2], -1.0, "eixo normalizado");
        assert_eq!(rect.radiance(), 10.0);
        let disc = GpuAreaLight::disc([0.0, 0.0, 2.0], [0.0, 0.0, -1.0], 1.5, [1.0, 1.0, 1.0], 2.0).unwrap();
        assert_eq!(disc.shape(), AREA_LIGHT_SHAPE_DISC);
        assert_eq!(disc.pos_halfw[3], 1.5);
        assert_eq!(disc.dir_halfh[3], 0.0);
    }

    #[test]
    fn retangulo_do_contrato_empacota_e_ordena_por_id() {
        let pack = resolve_area_lights(&[area("b", 2.0, 1.0), area("a", 4.0, 2.0)], 8);
        assert_eq!(pack.count(), 2);
        assert_eq!(pack.ids, vec!["a".to_owned(), "b".to_owned()]);
        assert_eq!(pack.lights[0].pos_halfw[3], 2.0);
        assert_eq!(pack.lights[0].dir_halfh[3], 1.0);
        assert_eq!(pack.counts().count, [2, 8, 0, 0]);
        assert_eq!(pack.bytes(), 128);
    }

    #[test]
    fn tipo_nao_area_e_invalido_viram_aviso() {
        let mut point = area("p", 2.0, 1.0);
        point.kind = LightKind::Point;
        let pack = resolve_area_lights(&[point], 8);
        assert!(pack.lights.is_empty());
        assert_eq!(pack.warnings[0].code, AREA_LIGHT_KIND_NOT_AREA);

        let mut no_width = area("w", 2.0, 1.0);
        no_width.width = None;
        let pack = resolve_area_lights(&[no_width], 8);
        assert!(pack.lights.is_empty());
        assert_eq!(pack.warnings[0].code, AREA_LIGHT_INVALID_IGNORED);

        let mut huge = area("h", 2.0, 1.0);
        huge.width = Some(LIGHT_AREA_SIDE_MAX_M + 1.0);
        let pack = resolve_area_lights(&[huge], 8);
        assert_eq!(pack.warnings[0].code, AREA_LIGHT_INVALID_IGNORED);
    }

    #[test]
    fn sombra_pedida_entra_como_aviso_e_nao_e_avaliada() {
        let mut light = area("s", 2.0, 1.0);
        light.cast_shadow = true;
        let pack = resolve_area_lights(&[light], 8);
        assert_eq!(pack.count(), 1);
        assert_eq!(pack.warnings.len(), 1);
        assert_eq!(pack.warnings[0].code, AREA_LIGHT_SHADOW_NOT_RENDERED);
        assert_eq!(pack.lights[0].info[1] & AREA_LIGHT_FLAG_CAST_SHADOW, AREA_LIGHT_FLAG_CAST_SHADOW);
    }

    #[test]
    fn limite_de_capacidade_e_deterministico() {
        let lights: Vec<SceneLight> = (0..3).map(|i| area(&format!("l{i}"), 2.0, 1.0)).collect();
        let pack = resolve_area_lights(&lights, 2);
        assert_eq!(pack.count(), 2);
        assert_eq!(pack.truncated, 1);
        assert_eq!(pack.ids, vec!["l0".to_owned(), "l1".to_owned()]);
        assert_eq!(pack.warnings[0].code, AREA_LIGHT_LIMIT_REACHED);
        let first = bytemuck::cast_slice::<GpuAreaLight, u8>(&pack.lights).to_vec();
        for _ in 0..2 {
            let again = resolve_area_lights(&lights, 2);
            assert_eq!(bytemuck::cast_slice::<GpuAreaLight, u8>(&again.lights), first.as_slice());
        }
    }
}
