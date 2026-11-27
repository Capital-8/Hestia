//! PBR estendido W55: sheen de tecido, GGX anisotrópico e parallax occlusion mapping.
//!
//! Módulo **novo e isolado** (como o `material_ext` da W15d): não é ligado ao frame graph, não lê
//! o GBuffer e não muda a ordem dos passes. A matemática do WGSL [`MATERIAL_PBR_EXT_SHADER`] tem o
//! espelho CPU em [`crate::material_pbr_ext_cpu`], exercitado por testes literais.
//!
//! ## Campos aditivos do contrato
//! - [`render_core::scene::SceneSheen`]: `color`, `roughness` e `intensity` (Charlie + Estevez-Kulla).
//! - [`render_core::scene::SceneAnisotropy`]: `strength` e `rotationDeg` no plano tangente (GGX
//!   anisotrópico de Burley/Filament).
//! - `SceneMaterial::height_scale` (metros) + textura no slot `height`: POM com passos adaptativos.
//! - Sem os três campos, [`PbrExtParams::from_material`] devolve o neutro e a imagem é a de antes.
//!
//! ## G-buffer: alvos extras só quando algum material usa
//! O GBuffer v3 (W24) não tem bits livres: `albedo.a` = AO, `material.a` = emissivo + specular e
//! `ext.a` = marca do chão. Por isso o PBR estendido propõe **dois alvos `Rgba8` opcionais**, criados
//! pelo dono do grafo apenas quando a cena tem sheen/anisotropia:
//!
//! | Alvo | Formato | B/px | Conteúdo |
//! |---|---:|---:|---|
//! | `gbuffer.pbr` | `Rgba8Unorm` | 4 | `r` peso do sheen; `g` rugosidade do sheen; `b` força da anisotropia; `a` rotação `/360` |
//! | `gbuffer.sheenColor` | `Rgba8UnormSrgb` | 4 | cor linear do sheen (o hardware faz o encode sRGB); `a` = 0 |
//!
//! Custo: **8 B/px** (≈ 16,6 MB a 1920×1080 e ≈ 66,4 MB a 4K), zero quando nenhum material usa.
//! O POM não ganha alvo: ele desloca o UV **na escrita do GBuffer**, então só custa iterações no
//! material que tem textura `height` (o custo é o do [`crate::material_pbr_ext_cpu::pom_uv`]).
//!
//! A ligação dos alvos no `pipeline.rs`/`gbuffer.wgsl` é do coordenador (arquivos quentes); aqui
//! ficam os formatos, a codificação e os testes de quantização.

use bytemuck::{Pod, Zeroable};
use render_core::scene::SceneMaterial;

use crate::params::{ANISOTROPY_STRENGTH_MAX, HEIGHT_SCALE_MAX_M, POM_BASE_LAYERS, POM_LAYERS_PER_UV, POM_MAX_LAYERS, SHEEN_ROUGHNESS_DEFAULT};

/// Shader WGSL do PBR estendido (`shaders/material_pbr_ext.wgsl`).
pub const MATERIAL_PBR_EXT_SHADER: &str = include_str!("shaders/material_pbr_ext.wgsl");

/// Alvo opcional `gbuffer.pbr` (peso/rugosidade do sheen e força/rotação da anisotropia).
pub const PBR_EXT_GBUFFER_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// Alvo opcional `gbuffer.sheenColor` (cor linear do sheen; encode sRGB pelo hardware).
pub const SHEEN_COLOR_GBUFFER_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
/// Bytes por pixel dos dois alvos opcionais (4 + 4); zero quando nenhum material usa PBR estendido.
pub const PBR_EXT_BYTES_PER_PIXEL: u32 = 8;
/// Nº de alvos de cor extras quando o PBR estendido está ativo.
pub const PBR_EXT_GBUFFER_TARGETS: usize = 2;

/// Parâmetros do PBR estendido de um material (neutro = tudo desligado).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PbrExtParams {
    /// Cor linear do sheen.
    pub sheen_color: [f32; 3],
    /// Peso do sheen em `[0, 1]`; `0` desliga.
    pub sheen_weight: f32,
    /// Rugosidade perceptual do sheen (`α = r²`).
    pub sheen_roughness: f32,
    /// Força da anisotropia em `[0, 1]`; `0` desliga (GGX isotrópico).
    pub anisotropy_strength: f32,
    /// Rotação da anisotropia no plano tangente, em graus.
    pub anisotropy_rotation_deg: f32,
    /// Altura do POM em metros; `0` desliga.
    pub height_scale_m: f32,
    /// `true` quando o material tem textura no slot `height` (sem ela o POM não roda).
    pub has_height_texture: bool,
}

impl Default for PbrExtParams {
    fn default() -> Self {
        Self {
            sheen_color: [0.0; 3],
            sheen_weight: 0.0,
            sheen_roughness: SHEEN_ROUGHNESS_DEFAULT,
            anisotropy_strength: 0.0,
            anisotropy_rotation_deg: 0.0,
            height_scale_m: 0.0,
            has_height_texture: false,
        }
    }
}

impl PbrExtParams {
    /// Lê os campos aditivos do contrato; ausentes mantêm o neutro (imagem idêntica).
    #[must_use]
    pub fn from_material(material: &SceneMaterial) -> Self {
        let sheen = material.sheen.as_ref();
        let anisotropy = material.anisotropy.as_ref();
        let clamp = |value: f32, max: f32| if value.is_finite() { value.clamp(0.0, max) } else { 0.0 };
        let height_scale_m = material.height_scale.map_or(0.0, |scale| clamp(scale, HEIGHT_SCALE_MAX_M));
        let has_height_texture = material.textures.iter().any(|texture| texture.slot == render_core::scene::TextureSlot::Height);
        Self {
            sheen_color: sheen.map_or([0.0; 3], |sheen| crate::upload::srgb_hex_to_linear(&sheen.color)),
            sheen_weight: sheen.map_or(0.0, |sheen| clamp(sheen.intensity, 1.0)),
            sheen_roughness: sheen.map_or(SHEEN_ROUGHNESS_DEFAULT, |sheen| clamp(sheen.roughness, 1.0)),
            anisotropy_strength: anisotropy.map_or(0.0, |anisotropy| clamp(anisotropy.strength, ANISOTROPY_STRENGTH_MAX)),
            anisotropy_rotation_deg: anisotropy.map_or(
                0.0,
                |anisotropy| {
                    if anisotropy.rotation_deg.is_finite() {
                        anisotropy.rotation_deg
                    } else {
                        0.0
                    }
                },
            ),
            height_scale_m,
            has_height_texture,
        }
    }

    /// `true` quando nada do PBR estendido está ligado (caminho de hoje, bit a bit).
    #[must_use]
    pub fn is_neutral(&self) -> bool {
        self.sheen_weight == 0.0 && self.anisotropy_strength == 0.0 && (!self.has_height_texture || self.height_scale_m == 0.0)
    }

    /// `true` quando o material precisa dos alvos de cor extras (`gbuffer.pbr` + `gbuffer.sheenColor`).
    #[must_use]
    pub fn needs_gbuffer_targets(&self) -> bool {
        self.sheen_weight > 0.0 || self.anisotropy_strength > 0.0
    }

    /// `true` quando o POM está ativo (mapa de altura presente e escala positiva).
    #[must_use]
    pub fn uses_parallax(&self) -> bool {
        self.has_height_texture && self.height_scale_m > 0.0
    }
}

/// Uniform do entry point `fs_material_pbr_ext` (64 B: quatro `vec4<f32>`).
///
/// O layout casa com `Uniforms` de `material_pbr_ext.wgsl`; o teste de naga confere tamanho e
/// deslocamentos, e o teste unitário amarra o conteúdo.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct MaterialPbrExtUniform {
    /// `rgb`: cor linear do sheen; `a`: peso.
    pub sheen: [f32; 4],
    /// `x`: rugosidade do sheen; `y`: força da anisotropia; `z`: rotação (graus); `w`: altura do POM (m).
    pub params: [f32; 4],
    /// `xyz`: direção da visão; `w`: rugosidade do base (glTF direto, `α = r²`).
    pub geom: [f32; 4],
    /// `xyz`: direção da luz; `w`: escala da radiância.
    pub light: [f32; 4],
}

impl MaterialPbrExtUniform {
    /// Monta o uniform a partir dos campos do contrato e da geometria/luz já resolvidas pelo chamador.
    #[must_use]
    pub fn new(params: &PbrExtParams, view: [f32; 3], base_roughness: f32, light: [f32; 3], radiance_scale: f32) -> Self {
        Self {
            sheen: [params.sheen_color[0], params.sheen_color[1], params.sheen_color[2], params.sheen_weight],
            params: [
                params.sheen_roughness,
                params.anisotropy_strength,
                params.anisotropy_rotation_deg,
                params.height_scale_m,
            ],
            geom: [view[0], view[1], view[2], base_roughness],
            light: [light[0], light[1], light[2], radiance_scale],
        }
    }

    /// Mesmo layout que o WGSL (64 B), conferido pelo teste.
    #[must_use]
    pub const fn byte_len() -> usize {
        64
    }
}

/// `true` quando pelo menos um material da cena usa sheen/anisotropia (alvos extras) ou POM.
#[must_use]
pub fn scene_uses_pbr_ext(materials: impl IntoIterator<Item = PbrExtParams>) -> bool {
    materials.into_iter().any(|params| !params.is_neutral())
}

/// Quantização `0..1 → u8` do alvo `Rgba8Unorm` (`round(v·255)`).
#[must_use]
pub fn encode_unit(value: f32) -> u8 {
    if !value.is_finite() {
        return 0;
    }
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Leitura `u8 → 0..1` do alvo `Rgba8Unorm` (`byte/255`).
#[must_use]
pub fn decode_unit(byte: u8) -> f32 {
    f32::from(byte) / 255.0
}

/// Bytes `r`/`g` de `gbuffer.pbr`: peso e rugosidade do sheen.
#[must_use]
pub fn encode_sheen(weight: f32, roughness: f32) -> [u8; 2] {
    [encode_unit(weight), encode_unit(roughness)]
}

/// Bytes `b`/`a` de `gbuffer.pbr`: força e rotação da anisotropia (uma volta = 360°).
#[must_use]
pub fn encode_anisotropy(strength: f32, rotation_deg: f32) -> [u8; 2] {
    let rotation = if rotation_deg.is_finite() {
        (rotation_deg.rem_euclid(360.0)) / 360.0
    } else {
        0.0
    };
    [encode_unit(strength), encode_unit(rotation)]
}

/// Rotação em graus lida do byte `a` de `gbuffer.pbr` (0…360).
#[must_use]
pub fn decode_anisotropy_rotation(byte: u8) -> f32 {
    decode_unit(byte) * 360.0
}

/// Passos adaptativos do POM: base fixa mais um passo por fração de UV percorrida.
///
/// `delta_uv` é o deslocamento total da textura (módulo); `POM_LAYERS_PER_UV` converte o
/// deslocamento em passos para o detalhe não ser engolido pela camada grossa.
#[must_use]
pub fn pom_adaptive_layers(delta_uv: [f32; 2]) -> u32 {
    let length = (delta_uv[0] * delta_uv[0] + delta_uv[1] * delta_uv[1]).sqrt();
    let extra = if length.is_finite() { (length * POM_LAYERS_PER_UV).ceil() } else { 0.0 };
    (POM_BASE_LAYERS as f32 + extra).clamp(POM_BASE_LAYERS as f32, POM_MAX_LAYERS as f32) as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{SceneAnisotropy, SceneSheen, TextureSlot};

    fn material_base() -> SceneMaterial {
        SceneMaterial::renderer_default()
    }

    #[test]
    fn material_sem_campos_novos_e_neutro_e_nao_pede_alvo() {
        let params = PbrExtParams::from_material(&material_base());
        assert!(params.is_neutral(), "material de antes não pode ligar o PBR estendido");
        assert!(!params.needs_gbuffer_targets());
        assert!(!params.uses_parallax());
        assert!(!scene_uses_pbr_ext([params]));
    }

    #[test]
    fn sheen_do_contrato_vira_cor_linear_e_pesos_literais() {
        let mut material = material_base();
        material.sheen = Some(SceneSheen {
            color: "#808080".to_owned(),
            roughness: 0.25,
            intensity: 0.75,
        });
        let params = PbrExtParams::from_material(&material);
        // EOTF exata de 128/255: 0,2158605 (nunca pow(2.2)).
        assert!((params.sheen_color[0] - 0.215_860_5).abs() <= 1e-6);
        assert!((params.sheen_weight - 0.75).abs() <= 1e-6);
        assert!((params.sheen_roughness - 0.25).abs() <= 1e-6);
        assert!(params.needs_gbuffer_targets());
        assert!(!params.uses_parallax());
    }

    #[test]
    fn anisotropia_e_pom_do_contrato_com_limites() {
        let mut material = material_base();
        material.anisotropy = Some(SceneAnisotropy {
            strength: 1.5,
            rotation_deg: 90.0,
        });
        material.height_scale = Some(0.05);
        material.textures.push(render_core::scene::MaterialTexture {
            slot: TextureSlot::Height,
            texture_id: "t_height".to_owned(),
        });
        let params = PbrExtParams::from_material(&material);
        assert!((params.anisotropy_strength - 1.0).abs() <= 1e-6, "força saturada em 1");
        assert!((params.anisotropy_rotation_deg - 90.0).abs() <= 1e-6);
        assert!((params.height_scale_m - 0.05).abs() <= 1e-6);
        assert!(params.uses_parallax());
        assert!(params.needs_gbuffer_targets());
        // Sem o mapa de altura, a escala sozinha não liga o POM.
        material.textures.clear();
        assert!(!PbrExtParams::from_material(&material).uses_parallax());
    }

    #[test]
    fn quantizacao_do_alvo_pbr_bate_nos_bytes_literais() {
        // 0,5 ⇒ round(127,5) = 128 ⇒ 128/255 = 0,5019608; 0 ⇒ 0; 1 ⇒ 255.
        assert_eq!(encode_sheen(0.5, 1.0), [128, 255]);
        assert_eq!(encode_sheen(0.0, 0.25), [0, 64]);
        assert!((decode_unit(128) - 0.501_960_8).abs() <= 1e-7);
        assert_eq!(encode_unit(f32::NAN), 0);
        // Rotação: 90° ⇒ 0,25 ⇒ 64; 360° volta a 0; −90° ⇒ 270° ⇒ 0,75 ⇒ 191.
        assert_eq!(encode_anisotropy(1.0, 90.0), [255, 64]);
        assert_eq!(encode_anisotropy(0.5, 360.0), [128, 0]);
        assert_eq!(encode_anisotropy(0.5, -90.0), [128, 191]);
        assert!((decode_anisotropy_rotation(191) - 269.647).abs() <= 1e-2);
    }

    #[test]
    fn passos_adaptativos_do_pom_crescem_com_o_deslocamento() {
        // Sem deslocamento: base 8. 0,02 UV ⇒ 0,02·512 = 10,24 ⇒ ceil 11 ⇒ 19 passos.
        assert_eq!(pom_adaptive_layers([0.0, 0.0]), POM_BASE_LAYERS);
        assert_eq!(pom_adaptive_layers([0.02, 0.0]), 19);
        assert_eq!(pom_adaptive_layers([1.0, 0.0]), POM_MAX_LAYERS, "teto de 32");
    }

    #[test]
    fn uniform_bate_no_layout_de_quatro_vec4_do_wgsl() {
        let params = PbrExtParams {
            sheen_color: [0.25, 0.5, 0.75],
            sheen_weight: 0.8,
            sheen_roughness: 0.3,
            anisotropy_strength: 0.6,
            anisotropy_rotation_deg: 90.0,
            height_scale_m: 0.02,
            has_height_texture: true,
        };
        let uniform = MaterialPbrExtUniform::new(&params, [0.0, 0.0, 1.0], 0.4, [0.0, 1.0, 0.0], 2.0);
        assert_eq!(uniform.sheen, [0.25, 0.5, 0.75, 0.8]);
        assert_eq!(uniform.params, [0.3, 0.6, 90.0, 0.02]);
        assert_eq!(uniform.geom, [0.0, 0.0, 1.0, 0.4]);
        assert_eq!(uniform.light, [0.0, 1.0, 0.0, 2.0]);
        assert_eq!(std::mem::size_of::<MaterialPbrExtUniform>(), 64);
        assert_eq!(MaterialPbrExtUniform::byte_len(), 64);
    }

    #[test]
    fn formatos_dos_alvos_extras_custam_oito_bytes() {
        assert_eq!(PBR_EXT_GBUFFER_FORMAT.block_copy_size(None), Some(4));
        assert_eq!(SHEEN_COLOR_GBUFFER_FORMAT.block_copy_size(None), Some(4));
        assert!(SHEEN_COLOR_GBUFFER_FORMAT.is_srgb());
        assert_eq!(PBR_EXT_BYTES_PER_PIXEL, 8);
        assert_eq!(PBR_EXT_GBUFFER_TARGETS, 2);
        assert_eq!(PBR_EXT_GBUFFER_FORMAT, wgpu::TextureFormat::Rgba8Unorm);
    }
}
