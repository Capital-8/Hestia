//! Materiais na GPU (F2.2): `MaterialGpu` num storage buffer, texturas com mips e cache LRU.
//!
//! Cada grupo de índices de uma malha vira **um draw com o seu material** (fecha `DV-56`). O índice
//! do material vai no `first_instance` do draw (portável: não exige feature opcional do wgpu) e o
//! shader o lê como `instance_index`. Texturas não usam `binding_array` (feature opcional): cada
//! material tem o seu próprio bind group com as três texturas de slot (cor, normal, roughness) e o
//! sampler, todos com os **mesmos** valores de `MaterialGpu` que o storage buffer carrega.
//!
//! Convenções (`CONTRATO-CENA §2.4`, `PLANO-F2 §2.2`):
//! - `color` é `#rrggbb` sRGB decodificado pela EOTF exata; a textura de cor é `Rgba8UnormSrgb`
//!   (o hardware decodifica na amostragem) e o produto de tint é feito em linear;
//! - roughness = `1 − gloss` com piso `ROUGHNESS_FLOOR` (glTF direto); a textura de roughness lê o
//!   canal G, multiplicado pelo fator; normal map em tangente +Z, convenção OpenGL (+Y = +v);
//! - `textureMapping` é planar por eixo dominante da normal, em metros: `uv = (R(θ)·p + offset) / escala`;
//!   `repeat = false` faz o grampo em `[0,1]` (borda repetida);
//! - `alphaMode = mask` descarta com limiar do material (`ALPHA_MASK_CUTOFF_DEFAULT`); `blend` é
//!   tratado como opaco na F2.2 (a transparência é o passe alfa, F4/E9).
//!
//! Este módulo não conhece o frame graph: `texture_uv` e `roughness_from_gloss` são o espelho CPU
//! do WGSL de `gbuffer.wgsl` e são testados com valores literais.

use std::collections::HashMap;
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::scene::{AlphaMode, SceneMaterial, TextureMapping, UvSource};

use crate::gpu::GpuContext;
use crate::params::{ALPHA_MASK_CUTOFF_DEFAULT, NEUTRAL_ALBEDO_LINEAR, NEUTRAL_ROUGHNESS, ROUGHNESS_FLOOR};
use crate::texture_cpu::CpuImage;
use crate::upload::srgb_hex_to_linear;

/// Material na GPU: 96 bytes, `repr(C)`, alinhado a 16 (`std430` no WGSL, struct `MaterialGpu`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct MaterialGpu {
    /// `rgb`: cor linear do fator; `a`: opacidade do fator (cobertura do `mask`).
    pub color: [f32; 4],
    /// `x`: roughness glTF (com piso); `y`: metalness; `z`: specular (F0 = 0,08·specular); `w`: normalScale.
    pub params: [f32; 4],
    /// `x`: 1/escala (1/m); `y`: cos θ; `z`: sen θ; `w`: 1 = coordenada vem dos `uvs` da malha (W9), 0 = planar em metros.
    pub mapping: [f32; 4],
    /// `xy`: offset do mapeamento (m); `z`: limiar do `mask`; `w`: reservado (0).
    pub offset: [f32; 4],
    /// `x`: `mask` (1 = descarta); `y`: há normal map; `z`: há textura de roughness; `w`: `repeat` (1 = repete).
    pub flags: [u32; 4],
    /// `x`: clearcoat; `y`: clearcoatRoughness; `z`: subsurface; `w`: thickness normalizada.
    pub ext: [f32; 4],
}

impl MaterialGpu {
    /// Material neutro de fallback (sem material na entidade): mesmos valores da F1.
    #[must_use]
    pub fn neutral() -> Self {
        Self {
            color: [NEUTRAL_ALBEDO_LINEAR, NEUTRAL_ALBEDO_LINEAR, NEUTRAL_ALBEDO_LINEAR, 1.0],
            params: [NEUTRAL_ROUGHNESS, 0.0, crate::params::GBUFFER_SPECULAR_DEFAULT, 1.0],
            mapping: [1.0, 1.0, 0.0, 0.0],
            offset: [0.0, 0.0, ALPHA_MASK_CUTOFF_DEFAULT, 0.0],
            flags: [0, 0, 0, 1],
            ext: [
                0.0,
                crate::material_ext::CLEARCOAT_ROUGHNESS_DEFAULT,
                0.0,
                crate::material_ext::SUBSURFACE_THICKNESS_DEFAULT,
            ],
        }
    }

    /// Converte um material do contrato (sem texturas; `MaterialEntry::with_textures` as liga).
    #[must_use]
    pub fn from_material(material: &SceneMaterial) -> Self {
        let color = srgb_hex_to_linear(&material.color);
        let scale = safe_scale(material.texture_mapping.scale_meters);
        let (sin, cos) = material.texture_mapping.rotation_deg.to_radians().sin_cos();
        Self {
            color: [color[0], color[1], color[2], material.opacity.clamp(0.0, 1.0)],
            params: [
                roughness_from_gloss(material.gloss),
                material.metalness.clamp(0.0, 1.0),
                crate::params::GBUFFER_SPECULAR_DEFAULT,
                material.normal_scale,
            ],
            mapping: [1.0 / scale, cos, sin, f32::from(u8::from(material.uv_source == UvSource::Mesh))],
            offset: [
                material.texture_mapping.offset_meters[0],
                material.texture_mapping.offset_meters[1],
                ALPHA_MASK_CUTOFF_DEFAULT,
                0.0,
            ],
            flags: [
                u32::from(material.alpha_mode == AlphaMode::Mask),
                0,
                0,
                u32::from(material.texture_mapping.repeat),
            ],
            ext: [
                material.clearcoat.clamp(0.0, 1.0),
                if material.clearcoat_roughness.is_finite() {
                    material.clearcoat_roughness.clamp(0.0, 1.0)
                } else {
                    crate::material_ext::CLEARCOAT_ROUGHNESS_DEFAULT
                },
                material.subsurface.clamp(0.0, 1.0),
                crate::material_ext::SUBSURFACE_THICKNESS_DEFAULT,
            ],
        }
    }
}

/// Níveis do peso do clearcoat e da rugosidade do coat no pacote de 8 bits do GBuffer.
// spec: SPEC-MATERIAIS-PBR §5.4 — o GBuffer não tem canal livre para três escalares; peso e α do
// coat cabem em dois nibbles (15 níveis cada) e a rugosidade é guardada como √r (não linear, para
// não perder 0,005 no zero). O `subsurface` usa o canal A inteiro.
pub const EXT_QUANT_LEVELS: f32 = 15.0;

/// Empacota `(clearcoat, clearcoat_roughness)` nos dois nibbles do canal B do `gbuffer.material`.
///
/// `clearcoat = 0` zera o byte inteiro (material neutro); a rugosidade é codificada como
/// `round(√r·15)` e decodificada como `(nibble/15)²`, então `0,005` vira o nível 1 (0,004444).
#[must_use]
pub fn pack_clearcoat(clearcoat: f32, clearcoat_roughness: f32) -> f32 {
    let clearcoat = if clearcoat.is_finite() { clearcoat.clamp(0.0, 1.0) } else { 0.0 };
    if clearcoat <= 0.0 {
        return 0.0;
    }
    let roughness = if clearcoat_roughness.is_finite() {
        clearcoat_roughness.clamp(0.0, 1.0)
    } else {
        crate::material_ext::CLEARCOAT_ROUGHNESS_DEFAULT
    };
    let high = (clearcoat * EXT_QUANT_LEVELS).round();
    let low = (roughness.sqrt() * EXT_QUANT_LEVELS).round();
    (high * 16.0 + low) / 255.0
}

/// Nibble alto do canal B: peso do clearcoat (`0..1` em passos de `1/15`).
#[must_use]
pub fn decode_clearcoat(channel_b: f32) -> f32 {
    let byte = (channel_b * 255.0).round();
    (byte / 16.0).floor() / EXT_QUANT_LEVELS
}

/// Nibble baixo do canal B: `√r` quantizado; a rugosidade é o quadrado.
#[must_use]
pub fn decode_clearcoat_roughness(channel_b: f32) -> f32 {
    let byte = (channel_b * 255.0).round();
    let low = byte - (byte / 16.0).floor() * 16.0;
    let normalized = (low / EXT_QUANT_LEVELS).clamp(0.0, 1.0);
    normalized * normalized
}

/// Escala de textura válida (metros, > 0); o contrato já recusa valores inválidos, o fallback é 1 m.
fn safe_scale(scale_meters: f32) -> f32 {
    if scale_meters.is_finite() && scale_meters > 0.0 {
        scale_meters
    } else {
        1.0
    }
}

/// `gloss → roughness = 1 − gloss` com piso `ROUGHNESS_FLOOR` (`SPEC-MATERIAIS-PBR §2.1`).
#[must_use]
pub fn roughness_from_gloss(gloss: f32) -> f32 {
    (1.0 - gloss.clamp(0.0, 1.0)).max(ROUGHNESS_FLOOR)
}

/// Espelho CPU de `material_uv` do `gbuffer.wgsl`: coordenada de textura (adimensional) do ponto de
/// mundo `world` com normal `normal`, pelo eixo dominante da normal (planar em metros).
#[must_use]
pub fn texture_uv(world: [f32; 3], normal: [f32; 3], mapping: &TextureMapping) -> [f32; 2] {
    let a = [normal[0].abs(), normal[1].abs(), normal[2].abs()];
    let plane = if a[2] >= a[0] && a[2] >= a[1] {
        [world[0], world[1]]
    } else if a[0] >= a[1] {
        [world[1], world[2]]
    } else {
        [world[0], world[2]]
    };
    let (sin, cos) = mapping.rotation_deg.to_radians().sin_cos();
    let rotated = [plane[0] * cos - plane[1] * sin, plane[0] * sin + plane[1] * cos];
    let inv_scale = 1.0 / safe_scale(mapping.scale_meters);
    [
        (rotated[0] + mapping.offset_meters[0]) * inv_scale,
        (rotated[1] + mapping.offset_meters[1]) * inv_scale,
    ]
}

/// Textura residente na GPU, com todos os níveis de mip de uma cadeia.
pub struct GpuTexture {
    pub view: wgpu::TextureView,
    /// Bytes de todos os níveis (orçamento do cache LRU).
    pub bytes: u64,
    /// Mantida viva junto da `view`.
    pub texture: wgpu::Texture,
}

/// Sobe uma cadeia de mips para a GPU. Cor sRGB usa `Rgba8UnormSrgb`; normal e roughness, `Rgba8Unorm`.
#[must_use]
pub fn create_gpu_texture(gpu: &GpuContext, label: &str, chain: &[CpuImage], srgb: bool) -> GpuTexture {
    let format = if srgb {
        wgpu::TextureFormat::Rgba8UnormSrgb
    } else {
        wgpu::TextureFormat::Rgba8Unorm
    };
    let base = &chain[0];
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: base.width,
            height: base.height,
            depth_or_array_layers: 1,
        },
        mip_level_count: chain.len() as u32,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    for (level, image) in chain.iter().enumerate() {
        gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &texture,
                mip_level: level as u32,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &image.rgba,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(4 * image.width),
                rows_per_image: Some(image.height),
            },
            wgpu::Extent3d {
                width: image.width,
                height: image.height,
                depth_or_array_layers: 1,
            },
        );
    }
    let bytes = chain.iter().map(|image| image.rgba.len() as u64).sum();
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    GpuTexture { view, bytes, texture }
}

/// Material pronto para o draw: parâmetros e as três texturas de slot (ausentes ⇒ padrão do pipeline).
#[derive(Clone)]
pub struct MaterialEntry {
    pub gpu: MaterialGpu,
    /// `doubleSided`: `true` desenha as faces de trás (pipeline sem corte de faces).
    pub double_sided: bool,
    pub color: Option<Arc<GpuTexture>>,
    pub normal: Option<Arc<GpuTexture>>,
    pub rough: Option<Arc<GpuTexture>>,
}

impl MaterialEntry {
    /// Entrada sem texturas.
    #[must_use]
    pub fn plain(gpu: MaterialGpu, double_sided: bool) -> Self {
        Self {
            gpu,
            double_sided,
            color: None,
            normal: None,
            rough: None,
        }
    }

    /// Liga as texturas e marca no `flags` o que o shader deve aplicar (normal e roughness).
    #[must_use]
    pub fn with_textures(mut self, color: Option<Arc<GpuTexture>>, normal: Option<Arc<GpuTexture>>, rough: Option<Arc<GpuTexture>>) -> Self {
        self.gpu.flags[1] = u32::from(normal.is_some());
        self.gpu.flags[2] = u32::from(rough.is_some());
        self.color = color;
        self.normal = normal;
        self.rough = rough;
        self
    }
}

/// Cache LRU com orçamento em bytes, genérico no valor (usado pela textura da GPU).
///
/// Inserir acima do orçamento evicta as entradas menos recentemente usadas; uma entrada maior que o
/// orçamento inteiro não entra. A ordem de evicção é determinística (o relógio é único por uso).
pub struct ByteLru<V> {
    budget: u64,
    bytes: u64,
    clock: u64,
    entries: HashMap<String, LruEntry<V>>,
}

struct LruEntry<V> {
    value: V,
    cost: u64,
    last_used: u64,
}

impl<V: Clone> ByteLru<V> {
    #[must_use]
    pub fn new(budget: u64) -> Self {
        Self {
            budget,
            bytes: 0,
            clock: 0,
            entries: HashMap::new(),
        }
    }

    /// Insere ou substitui; `false` (sem mudança) se o custo sozinho excede o orçamento.
    pub fn insert(&mut self, key: &str, value: V, cost: u64) -> bool {
        if cost > self.budget {
            return false;
        }
        if let Some(previous) = self.entries.remove(key) {
            self.bytes -= previous.cost;
        }
        while self.bytes + cost > self.budget {
            let Some(oldest) = self.entries.iter().min_by_key(|(_, entry)| entry.last_used).map(|(key, _)| key.clone()) else {
                break;
            };
            if let Some(removed) = self.entries.remove(&oldest) {
                self.bytes -= removed.cost;
            }
        }
        self.clock += 1;
        self.entries.insert(
            key.to_owned(),
            LruEntry {
                value,
                cost,
                last_used: self.clock,
            },
        );
        self.bytes += cost;
        true
    }

    /// Busca e marca a entrada como usada agora.
    pub fn get(&mut self, key: &str) -> Option<V> {
        self.clock += 1;
        let now = self.clock;
        let entry = self.entries.get_mut(key)?;
        entry.last_used = now;
        Some(entry.value.clone())
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Soma dos custos das entradas residentes.
    #[must_use]
    pub fn bytes(&self) -> u64 {
        self.bytes
    }

    /// Remove uma entrada. Devolve `true` se a chave existia.
    pub fn remove(&mut self, key: &str) -> bool {
        match self.entries.remove(key) {
            Some(removed) => {
                self.bytes -= removed.cost;
                true
            }
            None => false,
        }
    }

    /// Verdadeiro se a chave está residente (sem marcar como usada).
    #[must_use]
    pub fn contains(&self, key: &str) -> bool {
        self.entries.contains_key(key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn material(color: &str, gloss: f32) -> SceneMaterial {
        let mut material = SceneMaterial::renderer_default();
        material.id = "m".to_owned();
        material.color = color.to_owned();
        material.gloss = gloss;
        material
    }

    #[test]
    fn gloss_vira_roughness_um_menos_gloss() {
        // gloss 0,2 ⇒ roughness 0,8; gloss 0 ⇒ 1; gloss 1 ⇒ piso 2e-4 (ROUGHNESS_FLOOR).
        assert!((roughness_from_gloss(0.2) - 0.8).abs() < 1e-6);
        assert!((roughness_from_gloss(0.0) - 1.0).abs() < 1e-6);
        assert!((roughness_from_gloss(1.0) - 2e-4).abs() < 1e-9);
        assert!((MaterialGpu::from_material(&material("#808080", 0.6)).params[0] - 0.4).abs() < 1e-6);
    }

    #[test]
    fn mapeamento_tile_de_0_5_m_leva_1_m_a_u_2() {
        // Ponto (1,0,0) m, normal +Z (eixo xy), escala 0,5 m ⇒ u = 1/0,5 = 2,0; v = 0.
        let mapping = TextureMapping {
            scale_meters: 0.5,
            rotation_deg: 0.0,
            offset_meters: [0.0, 0.0],
            repeat: true,
        };
        let uv = texture_uv([1.0, 0.0, 0.0], [0.0, 0.0, 1.0], &mapping);
        assert!((uv[0] - 2.0).abs() < 1e-6, "u = {}", uv[0]);
        assert!(uv[1].abs() < 1e-6, "v = {}", uv[1]);
    }

    #[test]
    fn mapeamento_usa_o_plano_do_eixo_dominante_e_offset_em_metros() {
        // Parede com normal +X: projeção em (y,z). Offset de 0,25 m em u antes da escala de 0,5 m.
        let mapping = TextureMapping {
            scale_meters: 0.5,
            rotation_deg: 0.0,
            offset_meters: [0.25, 0.0],
            repeat: true,
        };
        // y = 1 m, z = 0 m: u = (1 + 0,25)·2 = 2,5; v = 0.
        let uv = texture_uv([9.0, 1.0, 0.0], [1.0, 0.0, 0.0], &mapping);
        assert!((uv[0] - 2.5).abs() < 1e-6, "u = {}", uv[0]);
        assert!(uv[1].abs() < 1e-6, "v = {}", uv[1]);
    }

    #[test]
    fn material_gpu_tem_96_bytes_e_neutro_da_f1() {
        // 6 vec4 de 16 B (o `ext` do clearcoat/subsurface entrou na W21).
        assert_eq!(std::mem::size_of::<MaterialGpu>(), 96);
        let neutral = MaterialGpu::neutral();
        assert!((neutral.color[0] - 0.6).abs() < 1e-6);
        assert!((neutral.params[0] - 1.0).abs() < 1e-6);
        assert_eq!(neutral.flags, [0, 0, 0, 1]);
        assert_eq!(neutral.ext, [0.0, 0.005, 0.0, 0.5]);
    }

    #[test]
    fn mask_e_repeat_vem_do_material() {
        let mut masked = material("#ffffff", 0.2);
        masked.alpha_mode = AlphaMode::Mask;
        masked.opacity = 0.3;
        masked.texture_mapping.repeat = false;
        let gpu = MaterialGpu::from_material(&masked);
        assert_eq!(gpu.flags, [1, 0, 0, 0]);
        assert!((gpu.color[3] - 0.3).abs() < 1e-6);
        assert!((gpu.offset[2] - 0.5).abs() < 1e-6, "limiar padrão do mask");
    }

    #[test]
    fn lru_evicta_o_menos_recente_ao_passar_do_orcamento() {
        // Orçamento 1000; A(400), B(400); usar A; C(400) expulsa B (o menos recente).
        let mut lru: ByteLru<u32> = ByteLru::new(1000);
        assert!(lru.insert("A", 1, 400));
        assert!(lru.insert("B", 2, 400));
        assert_eq!(lru.get("A"), Some(1));
        assert!(lru.insert("C", 3, 400));
        assert!(!lru.contains("B"), "B é o menos recentemente usado");
        assert_eq!(lru.get("A"), Some(1));
        assert_eq!(lru.get("C"), Some(3));
        assert_eq!(lru.bytes(), 800);
        assert_eq!(lru.len(), 2);
    }

    #[test]
    fn lru_recusa_entrada_maior_que_o_orcamento_e_substitui_chave() {
        let mut lru: ByteLru<u32> = ByteLru::new(1000);
        assert!(!lru.insert("D", 9, 2000), "maior que o orçamento não entra");
        assert!(lru.is_empty());
        assert!(lru.insert("A", 1, 600));
        assert!(lru.insert("A", 2, 300), "substitui a entrada antiga");
        assert_eq!(lru.bytes(), 300);
        assert_eq!(lru.get("A"), Some(2));
    }

    #[test]
    fn pacote_do_clearcoat_usa_os_dois_nibbles_com_valores_literais() {
        // clearcoat = 0 zera o byte inteiro (material neutro, caminho de hoje).
        assert_eq!(pack_clearcoat(0.0, 0.005), 0.0);
        // clearcoat = 1 e r = 0,005: peso 15 (0xF), √0,005·15 = 1,0607 → 1 ⇒ byte 0xF1 = 241.
        let full = pack_clearcoat(1.0, 0.005);
        assert_eq!((full * 255.0).round(), 241.0);
        assert_eq!(decode_clearcoat(full), 1.0);
        // √0,005·15 arredonda para 1; decodificar dá (1/15)² = 0,00444444.
        assert!((decode_clearcoat_roughness(full) - 0.004_444_444_5).abs() <= 1e-7);
        // clearcoat = 0,5 e r = 0,25: 0,5·15 = 7,5 → 8; √0,25·15 = 7,5 → 8 ⇒ byte 0x88 = 136.
        let half = pack_clearcoat(0.5, 0.25);
        assert_eq!((half * 255.0).round(), 136.0);
        assert!((decode_clearcoat(half) - 8.0 / 15.0).abs() <= 1e-7);
        assert!((decode_clearcoat_roughness(half) - (8.0_f32 / 15.0).powi(2)).abs() <= 1e-7);
        // O peso nunca passa de 1 e o byte fica em [0, 1].
        assert!((0.0..=1.0).contains(&pack_clearcoat(2.0, 2.0)));
    }

    #[test]
    fn material_do_contrato_leva_clearcoat_e_subsurface_para_o_pacote() {
        let mut material = SceneMaterial::renderer_default();
        assert_eq!(MaterialGpu::from_material(&material).ext, [0.0, 0.005, 0.0, 0.5], "neutro");
        material.clearcoat = 1.0;
        material.clearcoat_roughness = 0.005;
        material.subsurface = 0.5;
        let gpu = MaterialGpu::from_material(&material);
        assert_eq!(gpu.ext[0], 1.0);
        assert_eq!(gpu.ext[1], 0.005);
        assert_eq!(gpu.ext[2], 0.5);
        // O pacote que o `gbuffer.wgsl` grava em `material.b`/`material.a`.
        assert_eq!((pack_clearcoat(gpu.ext[0], gpu.ext[1]) * 255.0).round(), 241.0);
        assert_eq!((gpu.ext[2] * 255.0).round(), 128.0);
    }
}
