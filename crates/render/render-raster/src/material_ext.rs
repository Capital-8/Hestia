//! Lóbulo de clearcoat e translucidez/subsurface barata (`SPEC-MATERIAIS-PBR §5.4` e `§5.5`).
//!
//! Módulo **novo e isolado** (W15d): não é ligado ao frame graph, não lê o GBuffer e não depende do
//! `FrameUniforms`. A matemática é a mesma do shader [`MATERIAL_EXT_SHADER`] e a referência em CPU
//! mora em [`crate::material_ext_cpu`], que os testes literais exercitam.
//!
//! ## O que o módulo acrescenta
//! - **Clearcoat** (`§5.4`): um segundo lóbulo GGX com Fresnel de `F0 = 0,04` e roughness própria
//!   (`0,005` por padrão). O lóbulo é somado e o base é atenuado pela energia que o coat deixa passar
//!   (`1 − clearcoat · F`); ambos os fatores ficam em `[0, 1]` para `clearcoat ∈ [0, 1]`.
//! - **Subsurface/translucidez** (`§5.5`): a difusa troca `max(N·L, 0)` pelo *wrap* `(2 + N·L)/3`
//!   conforme `subsurface`, o especular é zerado em faces traseiras e a transmissão dependente de
//!   espessura `T = 1 − exp(ln(1 − t) / max(N·V, ε))` alimenta a luz que atravessa em `N·L < 0`.
//!
//! Com `clearcoat = 0` e `subsurface = 0` a saída é **bit a bit** a do BRDF base
//! (`diffuse · max(N·L, 0) + specular`): o caminho neutro tem `return` antecipado.
//!
//! ## Entradas e saídas de [`crate::material_ext_cpu::shade`]
//! A entrada ([`ExtSample`]) carrega as duas parcelas do BRDF base já iluminadas (sem o cosseno da
//! normal na difusa), os cossenos de unidade e a radiância da luz. A saída é a radiância linear
//! (`[f32; 3]`) do ponto. Quem liga o passe (coordenador) monta o uniform [`MaterialExtUniform`] e
//! usa o entry point `fs_material_ext` de [`MATERIAL_EXT_SHADER`]; este módulo não cria passe.
//!
//! `docs/render/W15-material_ext.md` documenta entradas, saídas e limites.

use bytemuck::{Pod, Zeroable};

// spec: SPEC-MATERIAIS-PBR §5.4 — F0 fixo do lóbulo de clearcoat (`BRDFlib.glsl:225`).
pub const CLEARCOAT_F0: f32 = 0.04;
// spec: SPEC-MATERIAIS-PBR §5.4 — roughness fixa do brilho do clearcoat (`BRDFlib.glsl:221`).
pub const CLEARCOAT_ROUGHNESS_DEFAULT: f32 = 0.005;
// spec: SPEC-MATERIAIS-PBR §5.4 — a transmissão do base nunca fica negativa (limite físico).
pub const CLEARCOAT_ATTENUATION_MIN: f32 = 0.0;
// spec: SPEC-MATERIAIS-PBR §5.5 — piso de N·V no expoente da transmissão (evita divisão por zero).
pub const SUBSURFACE_NDOTV_EPS: f32 = 1.0e-4;
// spec: SPEC-MATERIAIS-PBR §5.5 — espessura de folhagem em RT (`subsurface` 0,03…0,5 m, `Gi.glsl:5815-5822`).
pub const SUBSURFACE_THICKNESS_MAX_M: f32 = 0.5;
/// Espessura normalizada default da translucidez (`t` de `§5.5`): o teto físico de folhagem levado
/// a `[0, 1]` (0,5 m / 0,5 m). O contrato 1.3 não expõe `thickness`; o chamador pode sobrescrever.
// spec: SPEC-MATERIAIS-PBR §5.5 — espessura de folhagem `0,03…0,5 m`; default no teto.
pub const SUBSURFACE_THICKNESS_DEFAULT: f32 = 0.5;

/// Shader WGSL dos dois lóbulos (`shaders/material_ext.wgsl`).
pub const MATERIAL_EXT_SHADER: &str = include_str!("shaders/material_ext.wgsl");

/// Parâmetros do material estendido (os campos do contrato 1.3 chegam aqui pelo chamador).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ExtParams {
    /// Peso do clearcoat em `[0, 1]`; `0` desliga o lóbulo.
    pub clearcoat: f32,
    /// Roughness perceptual do clearcoat (glTF direto, `α = r²`); padrão `0,005`.
    pub clearcoat_roughness: f32,
    /// Peso da translucidez/subsurface em `[0, 1]`; `0` desliga o caminho.
    pub subsurface: f32,
    /// Espessura normalizada da translucidez em `[0, 1]` (`t` da fórmula de `§5.5`).
    pub thickness: f32,
}

impl Default for ExtParams {
    fn default() -> Self {
        Self {
            clearcoat: 0.0,
            clearcoat_roughness: CLEARCOAT_ROUGHNESS_DEFAULT,
            subsurface: 0.0,
            thickness: 0.0,
        }
    }
}

/// Uniform do entry point `fs_material_ext` (80 B: cinco `vec4<f32>` de 16 B).
///
/// O layout casa com `Uniforms` de `material_ext.wgsl`; o teste de naga confere o tamanho.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct MaterialExtUniform {
    /// `rgb`: difusa do base já iluminada (sem `N·L`); `a` = 0.
    pub diffuse: [f32; 4],
    /// `rgb`: especular do base já iluminado; `a` = 0.
    pub specular: [f32; 4],
    /// `rgb`: radiância da luz; `a` = 0.
    pub light: [f32; 4],
    /// `(N·L, N·V, N·H, V·H)`: cossenos de vetores unitários.
    pub geom: [f32; 4],
    /// `(clearcoat, clearcoatRoughness, subsurface, thickness)`.
    pub params: [f32; 4],
}

impl MaterialExtUniform {
    /// Uniform a partir da amostra de referência e dos parâmetros.
    #[must_use]
    pub fn new(sample: &crate::material_ext_cpu::ExtSample, params: &ExtParams) -> Self {
        Self {
            diffuse: [sample.diffuse[0], sample.diffuse[1], sample.diffuse[2], 0.0],
            specular: [sample.specular[0], sample.specular[1], sample.specular[2], 0.0],
            light: [sample.light[0], sample.light[1], sample.light[2], 0.0],
            geom: [sample.n_dot_l, sample.n_dot_v, sample.n_dot_h, sample.v_dot_h],
            params: [params.clearcoat, params.clearcoat_roughness, params.subsurface, params.thickness],
        }
    }
}

pub use crate::material_ext_cpu::{clearcoat_fresnel, shade, subsurface_transmission, wrap_diffuse, ExtSample};
