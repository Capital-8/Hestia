//! Materiais na GPU (F2.2): `MaterialGpu` num storage buffer, texturas com mips e cache LRU.
//!
//! Cada grupo de índices de uma malha vira **um draw com o seu material** (fecha `DV-56`). O índice
//! do material vai no `first_instance` do draw (portável: não exige feature opcional do wgpu) e o
//! shader o lê como `instance_index`. Texturas não usam `binding_array` (feature opcional): cada
//! material tem o seu próprio bind group com as seis texturas de slot (cor, normal, roughness,
//! metalness, AO e emissivo) e o sampler, todos com os **mesmos** valores de `MaterialGpu` que o
//! storage buffer carrega.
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
use crate::params::{
    ALPHA_MASK_CUTOFF_DEFAULT, EMISSIVE_GBUFFER_LOG_MAX, FOLIAGE_EXT_CODE, GLASS_TRANSPARENT_OPACITY_MAX, MATERIAL_FLAG_ANTI_TILING, MATERIAL_FLAG_AO_TEXTURE,
    MATERIAL_FLAG_EMISSIVE_TEXTURE, MATERIAL_FLAG_FOLIAGE, MATERIAL_FLAG_METALNESS_TEXTURE, MATERIAL_FLAG_REPEAT, NEUTRAL_ALBEDO_LINEAR, NEUTRAL_ROUGHNESS,
    ROUGHNESS_FLOOR, TRIPLANAR_AXIS_ALIGN_COS, TRIPLANAR_BLEND_POWER,
};

/// Configuração global aplicada ao upload dos materiais (qualidade máxima de textura, relevo e
/// anti-repetição global da aba Texturas + multiplicador de emissivo das lâmpadas).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MaterialUploadConfig {
    pub texture_max_side: u32,
    pub normal_strength: f32,
    pub global_anti_tiling: bool,
    pub emissive_scale: f32,
    /// Teto de resolução das texturas de casca/capitel da vegetação (prévia usa `<= 512`; captura usa `u32::MAX`).
    pub veg_bark_max_side: u32,
    /// Orçamento máximo de triângulos LOD0 próximos na prévia (`u32::MAX` na captura).
    pub veg_near_tri_budget: u32,
    /// Multiplicador das distâncias de troca LOD da vegetação (`1.0` na prévia; `2.5` em vídeo/captura).
    pub veg_lod_dist_scale: f32,
}

impl Default for MaterialUploadConfig {
    fn default() -> Self {
        Self {
            texture_max_side: u32::MAX,
            normal_strength: 1.0,
            global_anti_tiling: false,
            emissive_scale: 1.0,
            veg_bark_max_side: u32::MAX,
            veg_near_tri_budget: u32::MAX,
            veg_lod_dist_scale: 1.0,
        }
    }
}

/// Intensidade efetiva do mapa normal combinando o fator do material e o controle global (0..8).
#[must_use]
pub fn effective_normal_scale(material_scale: f32, global_strength: f32) -> f32 {
    if !material_scale.is_finite() || !global_strength.is_finite() {
        return 1.0;
    }
    (material_scale * global_strength).clamp(0.0, 8.0)
}

/// Liga anti-repetição estocástica quando há repetição em coordenadas do mundo (`uvSource = world`)
/// e o material ou o ajuste global pediu variação.
#[must_use]
pub fn effective_anti_tiling(repeat: bool, uv_source: UvSource, material_variation: bool, global_anti_tiling: bool) -> bool {
    repeat && uv_source == UvSource::World && (material_variation || global_anti_tiling)
}
use crate::texture_cpu::CpuImage;
use crate::texture_disk_cache::{CachedMipChain, CachedTexFormat};
use crate::upload::{srgb_hex_to_linear, srgb_to_linear};

/// Material na GPU: 128 bytes, `repr(C)`, alinhado a 16 (`std430` no WGSL, struct `MaterialGpu`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct MaterialGpu {
    /// `rgb`: cor linear do fator; `a`: opacidade do fator (cobertura do `mask`).
    pub color: [f32; 4],
    /// `x`: roughness glTF (com piso); `y`: metalness (fator); `z`: specular (0 desliga; outro valor vira
    /// o 0,5 que o GBuffer v2 guardava, W20d); `w`: normalScale.
    pub params: [f32; 4],
    /// `x`: 1/escala (1/m); `y`: cos θ; `z`: sen θ; `w`: 1 = coordenada vem dos `uvs` da malha (W9), 0 = planar em metros.
    pub mapping: [f32; 4],
    /// `xy`: offset do mapeamento (m); `z`: limiar do `mask`; `w`: índice de refração dielétrico (1,0..=3,0; 0 = padrão 1,5).
    pub offset: [f32; 4],
    /// `x`: `mask` (1 = descarta); `y`: há normal map; `z`: há textura de roughness;
    /// `w`: bitfield — bit 0 = `repeat`, bit 1 = metalness, bit 2 = AO, bit 3 = emissivo (W20d).
    pub flags: [u32; 4],
    /// `rgb`: cor linear do fator emissivo; `a`: intensidade (`cd/m² = rgb · a · textura`). Zero desliga (W20d).
    pub emissive: [f32; 4],
    /// `x`: clearcoat; `y`: clearcoatRoughness; `z`: subsurface; `w`: thickness normalizada (W21/W24).
    pub ext: [f32; 4],
    /// `xyz`: extensões de mundo da malha (m) usadas para ordenar U/V da projeção planar (W74: o veio
    /// segue o maior lado do painel, nunca a espessura); `w`: reservado (0). Zero/iguais = ordem histórica.
    pub extents: [f32; 4],
}

impl MaterialGpu {
    /// Material neutro de fallback (sem material na entidade): mesmos valores da F1.
    #[must_use]
    pub fn neutral() -> Self {
        Self {
            color: [NEUTRAL_ALBEDO_LINEAR, NEUTRAL_ALBEDO_LINEAR, NEUTRAL_ALBEDO_LINEAR, 1.0],
            params: [NEUTRAL_ROUGHNESS, 0.0, crate::params::GBUFFER_SPECULAR_DEFAULT, 1.0],
            mapping: [1.0, 1.0, 0.0, 0.0],
            offset: [0.0, 0.0, ALPHA_MASK_CUTOFF_DEFAULT, 1.5],
            flags: [0, 0, 0, MATERIAL_FLAG_REPEAT],
            emissive: [0.0; 4],
            ext: [
                0.0,
                crate::material_ext::CLEARCOAT_ROUGHNESS_DEFAULT,
                0.0,
                crate::material_ext::SUBSURFACE_THICKNESS_DEFAULT,
            ],
            extents: [0.0; 4],
        }
    }

    /// Converte um material do contrato (sem texturas; `MaterialEntry::with_textures` as liga).
    #[must_use]
    pub fn from_material(material: &SceneMaterial) -> Self {
        Self::from_material_with_config(material, MaterialUploadConfig::default())
    }

    /// Converte um material do contrato aplicando a configuração global da aba Texturas.
    #[must_use]
    pub fn from_material_with_config(material: &SceneMaterial, config: MaterialUploadConfig) -> Self {
        let color = srgb_hex_to_linear(&material.color);
        let scale = safe_scale(material.texture_mapping.scale_meters);
        let (sin, cos) = material.texture_mapping.rotation_deg.to_radians().sin_cos();
        let emissive_scale = if config.emissive_scale.is_finite() {
            config.emissive_scale.max(0.0)
        } else {
            1.0
        };
        let emissive = match &material.emissive {
            Some(emissive) => {
                let linear = srgb_hex_to_linear(&emissive.color);
                [
                    linear[0],
                    linear[1],
                    linear[2],
                    (emissive.intensity * emissive_scale).clamp(0.0, render_core::params::EMISSIVE_INTENSITY_MAX),
                ]
            }
            None => [0.0; 4],
        };
        let anti_tiling = effective_anti_tiling(
            material.texture_mapping.repeat,
            material.uv_source,
            material.texture_mapping.variation,
            config.global_anti_tiling,
        );
        let foliage_trans = if !is_transparent_material(material.alpha_mode, material.opacity) {
            material.optics.as_ref().map_or(0.0, |o| o.diffuse_transmission.clamp(0.0, 1.0))
        } else {
            0.0
        };
        let is_foliage = foliage_trans > 0.0;
        let subsurface = material.subsurface.clamp(0.0, 1.0).max(foliage_trans);
        let cutoff = material
            .alpha_cutoff
            .filter(|v| v.is_finite())
            .map_or(ALPHA_MASK_CUTOFF_DEFAULT, |v| v.clamp(0.0, 1.0));
        Self {
            color: [color[0], color[1], color[2], material.opacity.clamp(0.0, 1.0)],
            params: [
                roughness_from_gloss(material.gloss),
                material.metalness.clamp(0.0, 1.0),
                crate::params::GBUFFER_SPECULAR_DEFAULT,
                effective_normal_scale(material.normal_scale, config.normal_strength),
            ],
            mapping: [1.0 / scale, cos, sin, f32::from(u8::from(material.uv_source == UvSource::Mesh))],
            offset: [
                material.texture_mapping.offset_meters[0],
                material.texture_mapping.offset_meters[1],
                cutoff,
                material.ior.filter(|v| v.is_finite() && *v > 0.5).map_or(1.5, |v| v.clamp(1.0, 3.0)),
            ],
            flags: [
                u32::from(material.alpha_mode == AlphaMode::Mask),
                0,
                0,
                u32::from(material.texture_mapping.repeat)
                    | if anti_tiling { MATERIAL_FLAG_ANTI_TILING } else { 0 }
                    | if is_foliage { MATERIAL_FLAG_FOLIAGE } else { 0 },
            ],
            emissive,
            ext: [
                material.clearcoat.clamp(0.0, 1.0),
                if material.clearcoat_roughness.is_finite() {
                    material.clearcoat_roughness.clamp(0.0, 1.0)
                } else {
                    crate::material_ext::CLEARCOAT_ROUGHNESS_DEFAULT
                },
                subsurface,
                crate::material_ext::SUBSURFACE_THICKNESS_DEFAULT,
            ],
            // Preenchido pelo upload com o AABB da malha (W74); sem malha, mantém a ordem histórica.
            extents: [0.0, 0.0, 0.0, if is_foliage { FOLIAGE_EXT_CODE } else { 0.0 }],
        }
    }
}

/// Bitfield de `MaterialGpu::flags.w`: `repeat` + os três slots avançados (W20d).
///
/// Bits 1–3 dizem ao shader que a textura correspondente está ligada; sem ela, o canal cai no fator
/// (metalness), em 1,0 (AO) ou em zero (emissivo). Normal e roughness continuam em `flags.y`/`flags.z`.
#[must_use]
pub fn gbuffer_texture_flags(repeat: bool, metalness: bool, ao: bool, emissive: bool) -> u32 {
    gbuffer_texture_flags_ext(repeat, metalness, ao, emissive, false)
}

/// Bitfield completo de `MaterialGpu::flags.w`, incluindo bit 4 (`anti_tiling`).
#[must_use]
pub fn gbuffer_texture_flags_ext(repeat: bool, metalness: bool, ao: bool, emissive: bool, anti_tiling: bool) -> u32 {
    let bit = |enabled: bool, flag: u32| if enabled { flag } else { 0 };
    bit(repeat, MATERIAL_FLAG_REPEAT)
        | bit(metalness, MATERIAL_FLAG_METALNESS_TEXTURE)
        | bit(ao, MATERIAL_FLAG_AO_TEXTURE)
        | bit(emissive, MATERIAL_FLAG_EMISSIVE_TEXTURE)
        | bit(anti_tiling, MATERIAL_FLAG_ANTI_TILING)
}

/// Metalness do slot (`canal B`; ORM: AO=R, roughness=G, metal=B) ou o fator quando não há textura.
///
/// Espelho CPU de `gbuffer.wgsl::shade_gbuffer` (W20d): a textura **substitui** o fator (não multiplica),
/// porque o `metalness` do contrato é 0 por omissão e zeraria qualquer mapa.
#[must_use]
pub fn metalness_value(factor: f32, texel: Option<[u8; 4]>) -> f32 {
    match texel {
        Some(texel) => f32::from(texel[2]) / 255.0,
        None => factor,
    }
}

/// Multiplicador de roughness do slot (`canal G`); sem textura = 1,0. Espelho de `gbuffer.wgsl`.
#[must_use]
pub fn roughness_multiplier(texel: Option<[u8; 4]>) -> f32 {
    texel.map_or(1.0, |texel| f32::from(texel[1]) / 255.0)
}

/// Oclusão do slot (`canal R`); sem textura = 1,0 (neutro, multiplica só o ambiente). Espelho de `gbuffer.wgsl`.
#[must_use]
pub fn ao_value(texel: Option<[u8; 4]>) -> f32 {
    texel.map_or(1.0, |texel| f32::from(texel[0]) / 255.0)
}

/// Radiância emissiva em `cd/m²` (`CONTRATO-CENA §3.4`): cor linear do fator × intensidade × textura sRGB.
///
/// `texel` é o RGB 8-bit da textura emissiva; `None` deixa o fator puro (queda quando a textura falha).
#[must_use]
pub fn emissive_radiance(color_hex: &str, intensity: f32, texel: Option<[u8; 4]>) -> [f32; 3] {
    let color = srgb_hex_to_linear(color_hex);
    let texture = match texel {
        Some(texel) => [
            srgb_to_linear(f32::from(texel[0]) / 255.0),
            srgb_to_linear(f32::from(texel[1]) / 255.0),
            srgb_to_linear(f32::from(texel[2]) / 255.0),
        ],
        None => [1.0; 3],
    };
    let intensity = intensity.max(0.0);
    [
        color[0] * intensity * texture[0],
        color[1] * intensity * texture[1],
        color[2] * intensity * texture[2],
    ]
}

/// Codifica uma radiância emissiva nos 8 bits do GBuffer (log1p; espelho de `gbuffer.wgsl::emissive_encode`).
#[must_use]
pub fn encode_emissive(radiance: [f32; 3]) -> [u8; 3] {
    radiance.map(|value| {
        let encoded = (1.0 + value.max(0.0)).ln() / EMISSIVE_GBUFFER_LOG_MAX;
        (encoded.clamp(0.0, 1.0) * 255.0).round() as u8
    })
}

/// Decodifica o emissivo do GBuffer (espelho de `screen.wgsl::emissive_decode`).
#[must_use]
pub fn decode_emissive(encoded: [u8; 3]) -> [f32; 3] {
    encoded.map(|value| (f32::from(value) / 255.0 * EMISSIVE_GBUFFER_LOG_MAX).exp() - 1.0)
}

/// Byte do canal `a` de `gbuffer.material` (W20d): 7 bits do emissivo B + bit 0 = specular desligado.
///
/// O bit 1 é ligado quando o material pede specular 0 (os testes de sombra/AO da F2 usam isso para
/// medir só a difusa); qualquer outro valor reconstrói o 0,5 que o GBuffer v2 guardava no canal G.
#[must_use]
pub fn gbuffer_material_alpha(emissive_b_encoded: u8, specular: f32) -> u8 {
    ((emissive_b_encoded >> 1) << 1) | u8::from(specular <= 0.0)
}

/// Specular reconstruído do canal `a` de `gbuffer.material` (espelho de `screen.wgsl`).
#[must_use]
pub fn specular_from_gbuffer_alpha(alpha: u8) -> f32 {
    if alpha & 1 == 0 {
        crate::params::GBUFFER_SPECULAR_UNORM
    } else {
        0.0
    }
}

/// Emissivo B (0…1 no espaço log1p) reconstruído dos 7 bits altos do canal `a` do material.
#[must_use]
pub fn emissive_b_from_gbuffer_alpha(alpha: u8) -> f32 {
    f32::from(alpha >> 1) / 127.0
}

// --- W24: clearcoat/subsurface no alvo próprio `gbuffer.ext` (Rgba8Unorm) ------------------------
//
// A W21 empacotava os três escalares no `gbuffer.material` (nibbles em `b`, subsurface em `a`), mas
// a W20d já usava esses canais para o emissivo. A W24 deu-lhes um alvo: `r` = clearcoat, `g` =
// √clearcoatRoughness (não linear, para preservar 0,005), `b` = subsurface, `a` = 0. As funções
// abaixo são o espelho CPU do que `gbuffer.wgsl` escreve e `screen.wgsl` lê (quantização do alvo
// 8 bits: `round(v · 255)`, leitura `byte / 255`).
// spec: SPEC-MATERIAIS-PBR §5.4 — clearcoat em [0,1] e rugosidade `α = r²` (glTF direto).

/// Byte `r` do `gbuffer.ext`: peso do clearcoat quantizado em 8 bits (`0` desliga).
#[must_use]
pub fn encode_clearcoat(clearcoat: f32) -> u8 {
    if !clearcoat.is_finite() {
        return 0;
    }
    (clearcoat.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Byte `g` do `gbuffer.ext`: `√clearcoatRoughness` quantizado; `0` quando o clearcoat está desligado.
///
/// A raiz preserva a rugosidade pequena (0,005): `√0,005 · 255 = 18,03` ⇒ byte 18 ⇒ `(18/255)² =
/// 0,0049827`, erro de 0,35 % em vez dos 22 % do valor linear (`1/255 = 0,0039216`).
#[must_use]
pub fn encode_clearcoat_roughness(clearcoat: f32, clearcoat_roughness: f32) -> u8 {
    if !clearcoat.is_finite() || clearcoat <= 0.0 {
        return 0;
    }
    let roughness = if clearcoat_roughness.is_finite() {
        clearcoat_roughness.clamp(0.0, 1.0)
    } else {
        crate::material_ext::CLEARCOAT_ROUGHNESS_DEFAULT
    };
    (roughness.sqrt() * 255.0).round() as u8
}

/// Byte `b` do `gbuffer.ext`: peso do subsurface/translucidez quantizado em 8 bits.
#[must_use]
pub fn encode_subsurface(subsurface: f32) -> u8 {
    if !subsurface.is_finite() {
        return 0;
    }
    (subsurface.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Peso do clearcoat lido do byte `r` (espelho de `screen.wgsl::ext_clearcoat`).
#[must_use]
pub fn decode_clearcoat(byte: u8) -> f32 {
    f32::from(byte) / 255.0
}

/// Rugosidade do clearcoat lida do byte `g` (raiz quadrada reversa; espelho de `screen.wgsl`).
#[must_use]
pub fn decode_clearcoat_roughness(byte: u8) -> f32 {
    let root = f32::from(byte) / 255.0;
    root * root
}

/// Peso do subsurface lido do byte `b` (espelho de `screen.wgsl::ext_subsurface`).
#[must_use]
pub fn decode_subsurface(byte: u8) -> f32 {
    f32::from(byte) / 255.0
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
///
/// Sem extensões conhecidas, mantém a ordem histórica dos eixos do plano (W74: compatibilidade).
#[must_use]
pub fn texture_uv(world: [f32; 3], normal: [f32; 3], mapping: &TextureMapping) -> [f32; 2] {
    texture_uv_with_extents(world, normal, mapping, [1.0, 1.0, 1.0])
}

/// Projeção planar com o **veio no maior lado do painel** (ficha W74 §1–§2).
///
/// O plano vem do eixo dominante da normal (nunca a espessura, que é o eixo da normal); dentro desse
/// plano, `U` recebe o eixo de maior extensão da malha (`extents = [sx, sy, sz]`, em metros) e `V` o
/// outro. Uma tábua de 0,018 × 0,4 × 1,8 m projetada na face de normal X vira `U = z / escala` (veio
/// ao longo dos 1,8 m). Empate ou extensões desconhecidas (0) preserva a ordem histórica.
#[must_use]
pub fn texture_uv_with_extents(world: [f32; 3], normal: [f32; 3], mapping: &TextureMapping, extents: [f32; 3]) -> [f32; 2] {
    let a = [normal[0].abs(), normal[1].abs(), normal[2].abs()];
    let (first, second) = if a[2] >= a[0] && a[2] >= a[1] {
        (0, 1)
    } else if a[0] >= a[1] {
        (1, 2)
    } else {
        (0, 2)
    };
    // W74: o veio (U) segue o maior lado da face; a espessura fica de fora porque é o eixo da normal.
    let plane = if extents[second] > extents[first] {
        [world[second], world[first]]
    } else {
        [world[first], world[second]]
    };
    let (sin, cos) = mapping.rotation_deg.to_radians().sin_cos();
    let rotated = [plane[0] * cos - plane[1] * sin, plane[0] * sin + plane[1] * cos];
    let inv_scale = 1.0 / safe_scale(mapping.scale_meters);
    [
        (rotated[0] + mapping.offset_meters[0]) * inv_scale,
        (rotated[1] + mapping.offset_meters[1]) * inv_scale,
    ]
}

/// Pesos de mistura triplanar suaves (espelho CPU de `gbuffer.wgsl::triplanar_weights`):
/// faces ortogonais (`max(|n|) >= 0,98`) mantêm peso unitário em um eixo; faces inclinadas/curvas
/// misturam suavemente por `|n|^4` normalizado.
#[must_use]
pub fn triplanar_weights(normal: [f32; 3]) -> [f32; 3] {
    let len = (normal[0] * normal[0] + normal[1] * normal[1] + normal[2] * normal[2]).sqrt();
    if len <= 1e-12 {
        return [0.0, 0.0, 1.0];
    }
    let ax = (normal[0] / len).abs();
    let ay = (normal[1] / len).abs();
    let az = (normal[2] / len).abs();
    let max_a = ax.max(ay.max(az));
    if max_a >= TRIPLANAR_AXIS_ALIGN_COS {
        if az >= ax && az >= ay {
            return [0.0, 0.0, 1.0];
        }
        if ax >= ay {
            return [1.0, 0.0, 0.0];
        }
        return [0.0, 1.0, 0.0];
    }
    let wx = ax.powf(TRIPLANAR_BLEND_POWER);
    let wy = ay.powf(TRIPLANAR_BLEND_POWER);
    let wz = az.powf(TRIPLANAR_BLEND_POWER);
    let sum = (wx + wy + wz).max(1e-6);
    [wx / sum, wy / sum, wz / sum]
}

/// Hash determinístico 2D→2D para deslocamento de blocos na malha simplex (espelho de `gbuffer.wgsl`).
fn hash22_tile(p: [f32; 2]) -> [f32; 2] {
    let s = [p[0] * 127.1 + p[1] * 311.7, p[0] * 269.5 + p[1] * 183.3];
    [(s[0].sin() * 43758.547).fract().abs(), (s[1].sin() * 43758.547).fract().abs()]
}

/// Três amostras estocásticas em malha triangular (Delone/Burley-style) e seus pesos normalizados,
/// espelho CPU de `gbuffer.wgsl::sample_slot`.
#[must_use]
pub fn stochastic_simplex_taps(uv: [f32; 2]) -> ([[f32; 2]; 3], [f32; 3]) {
    // Escala ~3,464 (= 2√3) para ladrilhos ~0,5 do período mantendo variação frequente sem esticar.
    let p = [uv[0] * 3.464_101_6, uv[1] * 3.464_101_6];
    let skewed = [p[0] - 0.577_350_26 * p[1], 1.154_700_5 * p[1]];
    let i = [skewed[0].floor(), skewed[1].floor()];
    let f = [skewed[0] - i[0], skewed[1] - i[1]];
    let v0 = i;
    let v1 = if f[0] > f[1] { [i[0] + 1.0, i[1]] } else { [i[0], i[1] + 1.0] };
    let v2 = [i[0] + 1.0, i[1] + 1.0];
    let w1 = (f[0] - f[1]).abs();
    let w2 = f[0].min(f[1]);
    let w0 = (1.0 - w1 - w2).max(0.0);
    // Mistura mais nítida em regiões centrais e transição curta nas emendas.
    let b0 = w0 * w0;
    let b1 = w1 * w1;
    let b2 = w2 * w2;
    let sum = (b0 + b1 + b2).max(1e-6);
    let weights = [b0 / sum, b1 / sum, b2 / sum];
    let o0 = hash22_tile(v0);
    let o1 = hash22_tile(v1);
    let o2 = hash22_tile(v2);
    let taps = [[uv[0] + o0[0], uv[1] + o0[1]], [uv[0] + o1[0], uv[1] + o1[1]], [uv[0] + o2[0], uv[1] + o2[1]]];
    (taps, weights)
}

/// Textura residente na GPU, com todos os níveis de mip de uma cadeia.
pub struct GpuTexture {
    pub view: wgpu::TextureView,
    /// Bytes de todos os níveis (orçamento do cache LRU).
    pub bytes: u64,
    /// `true` quando o normal map está em `BC5_RG_UNORM` (shader reconstrói o Z unitário).
    pub normal_bc5: bool,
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
    GpuTexture {
        view,
        bytes,
        normal_bc5: false,
        texture,
    }
}

/// Sobe uma cadeia já comprimida em blocos (`BC7` ou `BC5`) para a GPU.
/// Devolve `None` se o dispositivo não aceitar compressão BC ou se a cadeia for inválida.
#[must_use]
pub fn create_gpu_texture_compressed(gpu: &GpuContext, label: &str, chain: &CachedMipChain) -> Option<GpuTexture> {
    if !gpu.supports_bc || chain.levels.is_empty() {
        return None;
    }
    let format = match chain.format {
        CachedTexFormat::Bc7Srgb => wgpu::TextureFormat::Bc7RgbaUnormSrgb,
        CachedTexFormat::Bc7Unorm => wgpu::TextureFormat::Bc7RgbaUnorm,
        CachedTexFormat::Bc5RgUnorm => wgpu::TextureFormat::Bc5RgUnorm,
        CachedTexFormat::Rgba8Srgb | CachedTexFormat::Rgba8Unorm => return None,
    };
    let base = &chain.levels[0];
    if !crate::texture_bc::is_bc_compatible_size(base.width, base.height) {
        return None;
    }
    for level in &chain.levels {
        if level.data.len() != crate::texture_bc::bc_level_byte_len(level.width, level.height) {
            return None;
        }
    }
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: base.width,
            height: base.height,
            depth_or_array_layers: 1,
        },
        mip_level_count: chain.levels.len() as u32,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    for (level_idx, level) in chain.levels.iter().enumerate() {
        let blocks_x = level.width.div_ceil(4);
        let blocks_y = level.height.div_ceil(4);
        // No wgpu, a cópia em textura comprimida precisa de extensão múltipla de bloco (4×4).
        let copy_w = blocks_x * 4;
        let copy_h = blocks_y * 4;
        gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &texture,
                mip_level: level_idx as u32,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &level.data,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(blocks_x * 16),
                rows_per_image: Some(blocks_y),
            },
            wgpu::Extent3d {
                width: copy_w,
                height: copy_h,
                depth_or_array_layers: 1,
            },
        );
    }
    let bytes = chain.total_bytes();
    let normal_bc5 = chain.format == CachedTexFormat::Bc5RgUnorm;
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    Some(GpuTexture {
        view,
        bytes,
        normal_bc5,
        texture,
    })
}

/// Classifica um material para o passe forward transparente (`alpha-pass`, W47).
///
/// `alphaMode = blend` sempre vai para o passe transparente; `opaque` com `opacity < 0,999`
/// também (materiais de vidro do projeto com `opacity` parcial sem `alphaMode` explícito).
/// `alphaMode = mask` fica no GBuffer (recorte por cobertura).
#[must_use]
pub fn is_transparent_material(alpha_mode: AlphaMode, opacity: f32) -> bool {
    match alpha_mode {
        AlphaMode::Blend => true,
        AlphaMode::Opaque => opacity.is_finite() && opacity < GLASS_TRANSPARENT_OPACITY_MAX,
        AlphaMode::Mask => false,
    }
}

/// Material pronto para o draw: parâmetros e as seis texturas de slot (ausentes ⇒ padrão do pipeline).
#[derive(Clone)]
pub struct MaterialEntry {
    pub gpu: MaterialGpu,
    /// `doubleSided`: `true` desenha as faces de trás (pipeline sem corte de faces).
    pub double_sided: bool,
    /// `true` quando o material sai do GBuffer/sombras opacas e entra no passe transparente (`alpha-pass`).
    pub transparent: bool,
    pub color: Option<Arc<GpuTexture>>,
    pub normal: Option<Arc<GpuTexture>>,
    pub rough: Option<Arc<GpuTexture>>,
    pub metal: Option<Arc<GpuTexture>>,
    pub ao: Option<Arc<GpuTexture>>,
    pub emissive: Option<Arc<GpuTexture>>,
}

/// Código do campo `MaterialGpu::flags[1]` para o normal map: `0` ausente, `1` RGBA8, `2` BC5 (reconstrói Z).
#[must_use]
pub(crate) const fn normal_texture_flag(normal_bc5: Option<bool>) -> u32 {
    match normal_bc5 {
        Some(true) => 2,
        Some(false) => 1,
        None => 0,
    }
}

impl MaterialEntry {
    /// Entrada sem texturas.
    #[must_use]
    pub fn plain(gpu: MaterialGpu, double_sided: bool) -> Self {
        Self {
            gpu,
            double_sided,
            transparent: false,
            color: None,
            normal: None,
            rough: None,
            metal: None,
            ao: None,
            emissive: None,
        }
    }

    /// Marca o material como transparente (`alpha-pass`) ou opaco (GBuffer).
    #[must_use]
    pub fn with_transparent(mut self, transparent: bool) -> Self {
        self.transparent = transparent;
        self
    }

    /// Liga as texturas e marca no `flags` o que o shader deve aplicar (normal, roughness e W20d).
    #[must_use]
    pub fn with_textures(
        mut self,
        color: Option<Arc<GpuTexture>>,
        normal: Option<Arc<GpuTexture>>,
        rough: Option<Arc<GpuTexture>>,
        metal: Option<Arc<GpuTexture>>,
        ao: Option<Arc<GpuTexture>>,
        emissive: Option<Arc<GpuTexture>>,
    ) -> Self {
        let repeat = self.gpu.flags[3] & MATERIAL_FLAG_REPEAT != 0;
        let anti_tiling = self.gpu.flags[3] & MATERIAL_FLAG_ANTI_TILING != 0;
        let foliage = self.gpu.flags[3] & MATERIAL_FLAG_FOLIAGE;
        self.gpu.flags[1] = normal_texture_flag(normal.as_deref().map(|tex| tex.normal_bc5));
        self.gpu.flags[2] = u32::from(rough.is_some());
        self.gpu.flags[3] = gbuffer_texture_flags_ext(repeat, metal.is_some(), ao.is_some(), emissive.is_some(), anti_tiling) | foliage;
        // Texturas planares (uvSource = world, mapping.w == 0) carregam a cor de amostra do material
        // como fallback e não devem ser tingidas em dobro; texturas embutidas de malha
        // (uvSource = mesh, mapping.w == 1) já chegam brancas por padrão e preservam o fator de cor
        // quando há ajuste de tint explícito no contrato.
        if color.is_some() && self.gpu.mapping[3] < 0.5 {
            self.gpu.color[0] = 1.0;
            self.gpu.color[1] = 1.0;
            self.gpu.color[2] = 1.0;
        }
        self.color = color;
        self.normal = normal;
        self.rough = rough;
        self.metal = metal;
        self.ao = ao;
        self.emissive = emissive;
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

    /// `true` se a chave está residente (não conta como uso).
    #[must_use]
    pub fn contains(&self, key: &str) -> bool {
        self.entries.contains_key(key)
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

    /// Remove todas as entradas cujo identificador começa com `prefix`.
    pub fn remove_prefix(&mut self, prefix: &str) -> usize {
        let mut removed_count = 0usize;
        let mut removed_bytes = 0u64;
        self.entries.retain(|k, v| {
            if k.starts_with(prefix) {
                removed_count += 1;
                removed_bytes += v.cost;
                false
            } else {
                true
            }
        });
        self.bytes = self.bytes.saturating_sub(removed_bytes);
        removed_count
    }

    /// Remove todas as entradas residentes no cache GPU.
    pub fn clear(&mut self) {
        self.entries.clear();
        self.bytes = 0;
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
            ..Default::default()
        };
        let uv = texture_uv([1.0, 0.0, 0.0], [0.0, 0.0, 1.0], &mapping);
        assert!((uv[0] - 2.0).abs() < 1e-6, "u = {}", uv[0]);
        assert!(uv[1].abs() < 1e-6, "v = {}", uv[1]);
    }

    #[test]
    fn w74_uv_da_malha_vence_a_projecao_quando_o_material_pede_mesh() {
        // CONTRATO-CENA §2.4: `uvSource = mesh` usa `mesh.uvs` (mapping.w = 1); `world` projeta em
        // metros (mapping.w = 0). A escala em metros só vale no caminho planar.
        let mut m = material("#ffffff", 0.5);
        m.uv_source = UvSource::Mesh;
        let mesh = MaterialGpu::from_material(&m);
        assert_eq!(mesh.mapping[3], 1.0);
        m.uv_source = UvSource::World;
        let world = MaterialGpu::from_material(&m);
        assert_eq!(world.mapping[3], 0.0);
        assert_eq!(world.extents, [0.0; 4], "sem upload da malha: ordem histórica");
    }

    #[test]
    fn mapeamento_usa_o_plano_do_eixo_dominante_e_offset_em_metros() {
        // Parede com normal +X: projeção em (y,z). Offset de 0,25 m em u antes da escala de 0,5 m.
        let mapping = TextureMapping {
            scale_meters: 0.5,
            rotation_deg: 0.0,
            offset_meters: [0.25, 0.0],
            repeat: true,
            ..Default::default()
        };
        // y = 1 m, z = 0 m: u = (1 + 0,25)·2 = 2,5; v = 0.
        let uv = texture_uv([9.0, 1.0, 0.0], [1.0, 0.0, 0.0], &mapping);
        assert!((uv[0] - 2.5).abs() < 1e-6, "u = {}", uv[0]);
        assert!(uv[1].abs() < 1e-6, "v = {}", uv[1]);
    }

    #[test]
    fn w74_painel_fino_projeta_o_veio_no_maior_lado_e_na_espessura_nunca() {
        // Painel de 0,018 × 0,4 × 1,8 m (espessura, profundidade, comprimento), escala 1,2 m.
        // Face normal +X (a grande, 0,4 × 1,8): U = z = 1,8/1,2 = 1,5; V = y = 0,4/1,2 = 0,333333.
        let mapping = TextureMapping {
            scale_meters: 1.2,
            rotation_deg: 0.0,
            offset_meters: [0.0, 0.0],
            repeat: true,
            ..Default::default()
        };
        let extents = [0.018, 0.4, 1.8];
        let uv = texture_uv_with_extents([0.018, 0.4, 1.8], [1.0, 0.0, 0.0], &mapping, extents);
        assert!((uv[0] - 1.5).abs() < 1e-6, "u = {} (veio em z)", uv[0]);
        assert!((uv[1] - 1.0 / 3.0).abs() < 1e-6, "v = {}", uv[1]);
        // Ponto na espessura (y = 0,018) não muda o veio: U continua z/1,2 e V = y/1,2 = 0,015.
        let uv_fino = texture_uv_with_extents([0.018, 0.018, 1.8], [1.0, 0.0, 0.0], &mapping, extents);
        assert!((uv_fino[0] - 1.5).abs() < 1e-6, "u = {}", uv_fino[0]);
        assert!((uv_fino[1] - 0.015).abs() < 1e-6, "v = {}", uv_fino[1]);
        // Face normal +Y (0,018 × 1,8): o maior lado no plano é z; U = 1,5, V = 0,015.
        let uv_y = texture_uv_with_extents([0.018, 0.4, 1.8], [0.0, 1.0, 0.0], &mapping, extents);
        assert!((uv_y[0] - 1.5).abs() < 1e-6, "u = {}", uv_y[0]);
        assert!((uv_y[1] - 0.015).abs() < 1e-6, "v = {}", uv_y[1]);
    }

    #[test]
    fn w74_prateleira_1_8_por_0_4_por_0_018_projeta_o_veio_no_comprimento() {
        // Prateleira 1,8 (x) × 0,4 (y) × 0,018 (z), escala 1,2 m. Face de cima (+Z, 1,8 × 0,4):
        // U = x/1,2 e V = y/1,2 — o veio acompanha o comprimento, não a espessura.
        let mapping = TextureMapping {
            scale_meters: 1.2,
            rotation_deg: 0.0,
            offset_meters: [0.0, 0.0],
            repeat: true,
            ..Default::default()
        };
        let extents = [1.8, 0.4, 0.018];
        let uv = texture_uv_with_extents([1.8, 0.4, 0.018], [0.0, 0.0, 1.0], &mapping, extents);
        assert!((uv[0] - 1.5).abs() < 1e-6, "u = {}", uv[0]);
        assert!((uv[1] - 1.0 / 3.0).abs() < 1e-6, "v = {}", uv[1]);
        // Face da borda (+Y, 1,8 × 0,018): o comprimento continua em U.
        let uv_borda = texture_uv_with_extents([1.8, 0.4, 0.018], [0.0, 1.0, 0.0], &mapping, extents);
        assert!((uv_borda[0] - 1.5).abs() < 1e-6, "u = {}", uv_borda[0]);
        assert!((uv_borda[1] - 0.015).abs() < 1e-6, "v = {}", uv_borda[1]);
    }

    #[test]
    fn w74_sem_extensoes_mantem_a_ordem_historica_dos_eixos() {
        // Extensões iguais/desconhecidas: a face +X continua (y,z) e a face +Y continua (x,z).
        let mapping = TextureMapping {
            scale_meters: 1.0,
            rotation_deg: 0.0,
            offset_meters: [0.0, 0.0],
            repeat: true,
            ..Default::default()
        };
        let uv_x = texture_uv_with_extents([0.0, 0.4, 1.8], [1.0, 0.0, 0.0], &mapping, [1.0, 1.0, 1.0]);
        assert!((uv_x[0] - 0.4).abs() < 1e-6 && (uv_x[1] - 1.8).abs() < 1e-6);
        let uv_y = texture_uv_with_extents([0.0, 0.4, 1.8], [0.0, 1.0, 0.0], &mapping, [0.0; 3]);
        assert!(uv_y[0].abs() < 1e-6 && (uv_y[1] - 1.8).abs() < 1e-6);
    }

    #[test]
    fn material_gpu_tem_128_bytes_e_neutro_da_f1() {
        // 5 vec4 (color, params, mapping, offset, flags) = 80 B + emissivo (W20d) + ext (W21) +
        // extents da malha (W74) = 128 B.
        assert_eq!(std::mem::size_of::<MaterialGpu>(), 128);
        let neutral = MaterialGpu::neutral();
        assert!((neutral.color[0] - 0.6).abs() < 1e-6);
        assert!((neutral.params[0] - 1.0).abs() < 1e-6);
        assert_eq!(neutral.flags, [0, 0, 0, 1]);
        assert_eq!(neutral.emissive, [0.0; 4], "sem fator emissivo");
        assert_eq!(neutral.ext, [0.0, 0.005, 0.0, 0.5]);
        assert_eq!(neutral.extents, [0.0; 4], "sem malha: ordem histórica dos eixos");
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

    // --- W20d: slots avançados (metal, oclusão, emissivo) ---------------------------------------

    #[test]
    fn metalness_le_o_canal_b_e_ao_le_o_canal_r_com_valores_literais() {
        // ORM: AO=R, rugosidade=G, metal=B. Texel (R=51, G=102, B=153): AO = 51/255 = 0,2;
        // roughness = 102/255 = 0,4; metal = 153/255 = 0,6.
        let texel = [51, 102, 153, 255];
        assert!((ao_value(Some(texel)) - 0.2).abs() < 1e-6);
        assert!((roughness_multiplier(Some(texel)) - 0.4).abs() < 1e-6);
        assert!((metalness_value(0.0, Some(texel)) - 0.6).abs() < 1e-6);
        // A textura substitui o fator (metalness do contrato é 0 por omissão); R e G não entram.
        assert!((metalness_value(0.9, Some([255, 255, 0, 255]))).abs() < 1e-6);
    }

    #[test]
    fn slots_avancados_ausentes_caem_no_fator_neutro() {
        // Sem textura: metal = fator; AO = 1,0; emissivo = cor·intensidade.
        assert!((metalness_value(0.35, None) - 0.35).abs() < 1e-6);
        assert!((ao_value(None) - 1.0).abs() < 1e-9);
        assert!((roughness_multiplier(None) - 1.0).abs() < 1e-9);
        // #ff0000 ⇒ linear (1, 0, 0); intensidade 2 ⇒ 2 cd/m² no canal R.
        assert_eq!(emissive_radiance("#ff0000", 2.0, None), [2.0, 0.0, 0.0]);
    }

    #[test]
    fn emissivo_multiplica_a_textura_srgb_pelo_fator() {
        // Textura (128, 51, 0): EOTF exata ⇒ R ≈ 0,21586, G ≈ 0,03310, B = 0. Fator #ffffff × 2.
        let radiance = emissive_radiance("#ffffff", 2.0, Some([128, 51, 0, 255]));
        assert!((radiance[0] - 0.431_72).abs() < 1e-4, "R = {}", radiance[0]);
        assert!((radiance[1] - 0.066_20).abs() < 1e-4, "G = {}", radiance[1]);
        assert_eq!(radiance[2], 0.0);
    }

    #[test]
    fn codificacao_log_do_emissivo_bate_com_os_bytes_literais() {
        // ln(1+0)=0 ⇒ 0; ln(1+1)/ln(1001) = 0,693147/6,908755 = 0,100343 ⇒ 25,59 ⇒ byte 26;
        // ln(1+1000)/ln(1001) = 1 ⇒ 255.
        assert_eq!(encode_emissive([0.0, 0.0, 0.0]), [0, 0, 0]);
        assert_eq!(encode_emissive([1.0, 0.0, 0.0]), [26, 0, 0]);
        assert_eq!(encode_emissive([0.0, 0.0, 1000.0]), [0, 0, 255]);
        // Decodificação: exp(26/255 · ln(1001)) − 1 = exp(0,704416) − 1 ≈ 1,02272.
        let decoded = decode_emissive([26, 0, 0]);
        assert!((decoded[0] - 1.022_72).abs() < 1e-4, "decodificado = {}", decoded[0]);
        assert_eq!((decoded[1], decoded[2]), (0.0, 0.0));
        assert_eq!(decode_emissive([0, 0, 0]), [0.0, 0.0, 0.0], "zero é exato (rama neutra)");
    }

    #[test]
    fn alfa_do_material_empacota_emissivo_b_e_o_bit_de_specular() {
        // Specular de produção (0,5) não liga o bit: byte = (emissivo B >> 1) << 1.
        assert_eq!(gbuffer_material_alpha(26, 0.5), 26);
        assert!((specular_from_gbuffer_alpha(26) - 0.501_960_8).abs() < 1e-9);
        // Specular 0 (testes de sombra/AO) liga o bit 0.
        assert_eq!(gbuffer_material_alpha(0, 0.0), 1);
        assert_eq!(specular_from_gbuffer_alpha(1), 0.0);
        // Emissivo B: 26 (8 bits) ⇒ 13 nos 7 bits (26 >> 1) ⇒ 13/127 ≈ 0,102362.
        assert!((emissive_b_from_gbuffer_alpha(26) - 0.102_362).abs() < 1e-6);
        // O byte máximo do emissivo B (255) vira 254 nos 7 bits altos (127 << 1).
        assert_eq!(gbuffer_material_alpha(255, 0.5), 254);
        assert!((emissive_b_from_gbuffer_alpha(254) - 1.0).abs() < 1e-9);
    }

    #[test]
    fn flags_w_guardam_repeat_nos_bits_dos_slots_avancados() {
        // Sem textura avançada, o valor é o de hoje (0/1). Com as três: 1 | 2 | 4 | 8 = 15.
        assert_eq!(gbuffer_texture_flags(false, false, false, false), 0);
        assert_eq!(gbuffer_texture_flags(true, false, false, false), 1);
        assert_eq!(gbuffer_texture_flags(true, true, false, false), 3);
        assert_eq!(gbuffer_texture_flags(true, true, true, true), 15);
        let mut material = SceneMaterial::renderer_default();
        material.emissive = Some(render_core::scene::SceneEmissive {
            color: "#ffffff".to_owned(),
            intensity: 4.0,
        });
        let gpu = MaterialGpu::from_material(&material);
        assert_eq!(gpu.flags[3], 1, "só o bit de repeat sem texturas");
        assert_eq!(gpu.emissive, [1.0, 1.0, 1.0, 4.0]);
    }

    // --- W21/W24: clearcoat e subsurface no alvo próprio `gbuffer.ext` --------------------------

    #[test]
    fn clearcoat_e_subsurface_vao_para_bytes_literais_do_alvo_ext() {
        // clearcoat = 0 desliga o coat e zera a rugosidade (material neutro: ext = [0, 0, 0, 0]).
        assert_eq!(encode_clearcoat(0.0), 0);
        assert_eq!(encode_clearcoat_roughness(0.0, 0.005), 0);
        // clearcoat = 1 e r = 0,005: peso 255; √0,005·255 = 18,0312 → 18; decode (18/255)² = 0,0049827.
        assert_eq!(encode_clearcoat(1.0), 255);
        let rough = encode_clearcoat_roughness(1.0, 0.005);
        assert_eq!(rough, 18);
        assert!((decode_clearcoat_roughness(rough) - 0.004_982_7).abs() <= 1e-7);
        // clearcoat = 0,5 ⇒ round(127,5) = 128 ⇒ 128/255 = 0,5019608; subsurface 0,5 ⇒ 128.
        assert_eq!(encode_clearcoat(0.5), 128);
        assert!((decode_clearcoat(128) - 0.501_960_8).abs() <= 1e-7);
        assert_eq!(encode_subsurface(0.5), 128);
        assert!((decode_subsurface(128) - 0.501_960_8).abs() <= 1e-7);
        // Limites: fora de [0,1] satura; NaN cai em 0; rugosidade inválida usa 0,005 (⇒ 18).
        assert_eq!((encode_clearcoat(2.0), encode_clearcoat(f32::NAN)), (255, 0));
        assert_eq!((encode_subsurface(-1.0), encode_subsurface(f32::NAN)), (0, 0));
        assert_eq!(encode_clearcoat_roughness(1.0, f32::NAN), 18);
    }

    #[test]
    fn material_do_contrato_leva_clearcoat_e_subsurface_para_o_ext() {
        let mut material = SceneMaterial::renderer_default();
        assert_eq!(MaterialGpu::from_material(&material).ext, [0.0, 0.005, 0.0, 0.5], "neutro");
        material.clearcoat = 1.0;
        material.clearcoat_roughness = 0.005;
        material.subsurface = 0.5;
        let gpu = MaterialGpu::from_material(&material);
        assert_eq!(gpu.ext, [1.0, 0.005, 0.5, 0.5]);
        // Os bytes que o `gbuffer.wgsl` grava em `gbuffer.ext` (r, g, b, a = 0).
        assert_eq!(
            (
                encode_clearcoat(gpu.ext[0]),
                encode_clearcoat_roughness(gpu.ext[0], gpu.ext[1]),
                encode_subsurface(gpu.ext[2]),
            ),
            (255, 18, 128)
        );
    }

    #[test]
    fn transparencia_reconhece_blend_e_opaque_com_opacidade_parcial() {
        assert!(!is_transparent_material(AlphaMode::Opaque, 1.0));
        assert!(!is_transparent_material(AlphaMode::Opaque, 0.9995));
        assert!(is_transparent_material(AlphaMode::Opaque, 0.35));
        assert!(is_transparent_material(AlphaMode::Opaque, 0.0));
        assert!(!is_transparent_material(AlphaMode::Opaque, f32::NAN));
        assert!(is_transparent_material(AlphaMode::Blend, 1.0));
        assert!(is_transparent_material(AlphaMode::Blend, 0.35));
        assert!(!is_transparent_material(AlphaMode::Mask, 0.3));
    }

    #[test]
    fn normal_strength_e_anti_tiling_efetivos() {
        assert!((effective_normal_scale(1.0, 1.5) - 1.5).abs() < 1e-6);
        assert!((effective_normal_scale(2.0, 0.0)).abs() < 1e-6);
        assert!(!effective_anti_tiling(false, UvSource::World, true, true));
        assert!(!effective_anti_tiling(true, UvSource::Mesh, true, true));
        assert!(effective_anti_tiling(true, UvSource::World, true, false));
        assert!(effective_anti_tiling(true, UvSource::World, false, true));
    }

    #[test]
    fn triplanar_preserva_eixos_ortogonais_e_suaviza_obliquos() {
        assert_eq!(triplanar_weights([0.0, 0.0, 1.0]), [0.0, 0.0, 1.0]);
        assert_eq!(triplanar_weights([1.0, 0.0, 0.0]), [1.0, 0.0, 0.0]);
        assert_eq!(triplanar_weights([0.0, -1.0, 0.0]), [0.0, 1.0, 0.0]);
        let diag = triplanar_weights([1.0, 1.0, 1.0]);
        let sum: f32 = diag.iter().sum();
        assert!((sum - 1.0).abs() < 1e-5);
        assert!((diag[0] - diag[1]).abs() < 1e-5 && (diag[1] - diag[2]).abs() < 1e-5);
    }

    #[test]
    fn stochastic_simplex_soma_um_e_gera_taps_estaveis() {
        let (taps_a, weights_a) = stochastic_simplex_taps([1.37, 2.84]);
        let (taps_b, weights_b) = stochastic_simplex_taps([1.37, 2.84]);
        assert_eq!(taps_a, taps_b);
        assert_eq!(weights_a, weights_b);
        let sum: f32 = weights_a.iter().sum();
        assert!((sum - 1.0).abs() < 1e-5);
        assert!(weights_a.iter().all(|w| *w >= 0.0 && *w <= 1.0));
        assert!(taps_a[0] != taps_a[1] || taps_a[1] != taps_a[2]);
    }

    #[test]
    fn normal_texture_flag_diferencia_ausente_rgba8_e_bc5() {
        assert_eq!(normal_texture_flag(None), 0);
        assert_eq!(normal_texture_flag(Some(false)), 1);
        assert_eq!(normal_texture_flag(Some(true)), 2);
    }

    #[test]
    fn material_gpu_paridade_com_regras_canonicas_da_biblioteca() {
        // Valores produzidos por `glossDoContratoCanonico` / `metalDoMaterial` / `opacity`.
        let casos: &[(&str, &str, f32, f32, f32, AlphaMode)] = &[
            ("tinta_fosca", "#eae8e2", 0.075, 0.0, 1.0, AlphaMode::Opaque),
            ("metal_aluminio", "#edeff2", 0.525, 1.0, 1.0, AlphaMode::Opaque),
            ("vidro_incolor", "#cfe3ee", 0.9, 0.0, 0.25, AlphaMode::Blend),
            ("espelho_polido", "#f4f6f8", 0.98, 1.0, 1.0, AlphaMode::Opaque),
            ("laca_brilhante", "#f0f1f3", 0.6, 0.0, 1.0, AlphaMode::Opaque),
        ];
        for &(id, hex, gloss, metal, opacity, alpha_mode) in casos {
            let mat = SceneMaterial {
                id: id.to_owned(),
                name: Some(id.to_owned()),
                color: hex.to_owned(),
                gloss,
                opacity,
                metalness: metal,
                alpha_mode,
                ..SceneMaterial::renderer_default()
            };
            let gpu = MaterialGpu::from_material(&mat);
            let expected_rough = (1.0 - gloss.clamp(0.0, 1.0)).max(ROUGHNESS_FLOOR);
            assert!((gpu.params[0] - expected_rough).abs() < 1e-6, "{id}: roughness");
            assert!((gpu.params[1] - metal).abs() < 1e-6, "{id}: metalness");
            assert!((gpu.color[3] - opacity).abs() < 1e-6, "{id}: opacity");
        }
    }
}
