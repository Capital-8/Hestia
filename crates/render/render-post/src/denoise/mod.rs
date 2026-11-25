//! Denoiser do GI (F5.4): acumulação temporal com momentos, à-trous guiado (SVGF) e
//! desmodulação do albedo. Módulo **isolado**: não está ligado ao frame graph (o coordenador liga).
//!
//! A GPU é o caminho de produção; [`temporal`], [`atrous`] e [`demodulate`] são o espelho em CPU
//! usado como oráculo dos testes e da janela de GPU. A API da GPU é [`GiDenoise`] (`new` + `encode`),
//! independente do frame graph: quem liga fornece as texturas do GBuffer e as saídas.
//!
//! ## Fluxo (por frame)
//! 1. **Temporal** (`shaders/denoise_temporal.wgsl`): reprojeta o pixel atual com `prev_view_proj`,
//!    rejeita o histórico por profundidade, normal, ID de material e desvio de luminância, e
//!    acumula os momentos de 1ª/2ª ordem (`m1`, `m2`) com `α = max(1/n, α_min)`. A variância é
//!    `σ² = max(m2 − m1², 0)`. A geometria (profundidade, normal e material) não é escrita pelo
//!    shader: `gpu.rs` copia as entradas ao histórico com `copy_texture_to_texture`.
//! 2. **À-trous** (`shaders/denoise_atrous.wgsl`): 5 iterações de kernel B3 (passo 1, 2, 4, 8, 16)
//!    com pesos de profundidade, normal e luminância normalizada pela variância.
//! 3. **Remodulação**: filtra a irradiância (já sem albedo) e reaplica o albedo no fim
//!    (`SPEC-GI-RT-SOMBRAS §4.5`, F5.5). Filtrar a irradiância em vez da cor com albedo preserva a
//!    textura dos materiais.
//!
//! ## Decisões deixadas em aberto pela ficha (registradas no relatório)
//! - `α_min = 0,1` (o mesmo piso do TAA, `params.rs`) e histórico máximo de 32 quadros.
//! - Rejeição anti-fantasma também por desvio de luminância (`3σ + 0,08`), além do que o SVGF
//!   puro faz: sem ela, uma mudança brusca levaria ~42 quadros com `α_min = 0,1`.
//! - ID de material vem de uma textura `R32Uint` própria (o `gbuffer.ids` reservado, `PLANO-F2 §43`).

pub mod atrous;
pub mod demodulate;
pub mod gpu;
pub mod temporal;

#[cfg(test)]
mod shader_tests;

pub use atrous::{atrous_filter, AtrousGuide, B3_KERNEL};
pub use demodulate::{demodulate, demodulate_image, remodulate, remodulate_image};
pub use gpu::{
    DenoiseCamera, DenoiseInputs, DenoiseOutputs, DenoiseUniform, GiDenoise, DENOISE_ATROUS_SHADER, DENOISE_FORMAT, DENOISE_LOCAL_SIZE,
    DENOISE_TEMPORAL_SHADER, DENOISE_TEMPORAL_STORAGE_BINDINGS,
};
pub use temporal::{accumulate, luminance, variance, History, TemporalSample};

/// Iterações do à-trous: 5 (passo 1, 2, 4, 8, 16).
// spec: SPEC-GI-RT-SOMBRAS §7.6 — GI denoiser à-trous temporal (SVGF-like) 3–5 iterações; ficha W11b pede 5.
pub const GI_DENOISE_ATROUS_ITERATIONS: u32 = 5;

/// Piso do peso do quadro novo na acumulação temporal (`α = max(1/n, α_min)`).
// spec: params.rs — TAA_ALPHA_STILL = 0,1 (mesmo piso do TAA); SPEC-GI-RT-SOMBRAS §4.3.
pub const GI_DENOISE_ALPHA_MIN: f32 = 0.1;

/// Teto do comprimento do histórico (quadros efetivos).
// spec: SPEC-GI-RT-SOMBRAS §4.3 — feedback/histórico limitado; escolha nossa (32).
pub const GI_DENOISE_MAX_HISTORY: u32 = 32;

/// Rejeição de profundidade relativa: `|z_hist − z| > 0,1·|z|`.
// spec: params.rs — TAA_DEPTH_REJECT_REL = 0,1 (mesma régua do TAA).
pub const GI_DENOISE_DEPTH_REJECT_REL: f32 = 0.1;

/// Cosseno mínimo entre normais para aceitar o histórico.
// spec: SPEC-GI-RT-SOMBRAS §7.5 — similaridade de normal (escolha nossa, 0,9 ≈ 25,8°).
pub const GI_DENOISE_NORMAL_REJECT_COS: f32 = 0.9;

/// Desvio de luminância tolerado, em múltiplos do desvio-padrão do histórico.
// spec: SPEC-GI-RT-SOMBRAS §4.3 — feedback por luma (escolha nossa, 3σ).
pub const GI_DENOISE_LUMA_REJECT_SIGMA: f32 = 3.0;

/// Piso absoluto da tolerância de luminância (evita rejeitar o primeiro quadro de ruído).
// spec: SPEC-GI-RT-SOMBRAS §4.3 — piso de feedback (escolha nossa, 0,08 em irradiância linear).
pub const GI_DENOISE_LUMA_REJECT_ABS: f32 = 0.08;

/// Piso do **desvio-padrão** usado na rejeição de luminância do temporal, absoluto e relativo à
/// luminância do histórico. Sem ele, um pixel de GI de ~0,06 com dois raios oscila ±0,13 por quadro,
/// o desvio histórico começa em zero e `|Δluma| > 3σ + 0,08` reiniciava o histórico em quase todo
/// quadro (ficha W25d: o grão em todas as superfícies). O piso só segura o ruído de amostragem; uma
/// mudança real de luz (ex.: 1,0 → 0,2, Δ = 0,8) continua acima de `3·0,2 + 0,08 = 0,68` e reinicia.
/// O piso **relativo** cobre as superfícies iluminadas (radância O(1) no sol), em que o ruído cresce
/// com o sinal.
// spec: SPEC-GI-RT-SOMBRAS §4.3 — escolha nossa (W25d): σ mínimo 0,1 e 20 % da luminância.
pub const GI_DENOISE_LUMA_STD_FLOOR: f32 = 0.1;
// spec: SPEC-GI-RT-SOMBRAS §4.3 — escolha nossa (W25d): piso relativo de 20 % da luma do histórico.
pub const GI_DENOISE_LUMA_REL_STD_FLOOR: f32 = 0.2;

/// Largura relativa da guia de profundidade no à-trous: `exp(−|Δz| / (0,05·|z|))`.
// spec: SPEC-GI-RT-SOMBRAS §7.6 — edge-stopping de profundidade (escolha nossa).
pub const GI_DENOISE_SIGMA_DEPTH_REL: f32 = 0.05;

/// Expoente do peso de normal: `max(dot(n_p, n_q), 0)^16`.
// spec: SPEC-GI-RT-SOMBRAS §7.6 — edge-stopping de normal (escolha nossa; 16 corta bordas duras).
pub const GI_DENOISE_NORMAL_POWER: f32 = 16.0;

/// Escala da guia de luminância: `exp(−|Δl| / (2·σ_l + piso))`.
// spec: SPEC-GI-RT-SOMBRAS §7.6 — luminância normalizada pela variância (escolha nossa, 2σ).
pub const GI_DENOISE_SIGMA_LUMA: f32 = 2.0;

/// Piso da variância usado no denominador da guia de luminância.
// spec: SPEC-GI-RT-SOMBRAS §7.6 — evita divisão por zero em superfícies planas (escolha nossa).
pub const GI_DENOISE_VARIANCE_FLOOR: f32 = 1.0e-4;

/// Piso **relativo** do denominador da guia de luminância do à-trous: `0,2 · |luma do centro|`.
///
/// A variância temporal tende a zero numa face plana convergida (o estimador deixa de oscilar), e aí a
/// guia de luma só aceitava o próprio texel: o erro de baixa frequência que sobrou do traço (2 raios em
/// um quarto de resolução) ficava **congelado** como mancha. Com o piso relativo, uma variação de até
/// 20 % da luma ainda mistura vizinhos (peso `exp(−1) = 0,37`); a guia de normal e de profundidade é
/// quem preserva as bordas de geometria (no canto parede×piso o peso normal é zero).
// spec: ficha W26a §Objetivo (manchas = filtro curto demais) — escolha nossa: 20 % da luma, o mesmo piso
// relativo da rejeição temporal (`GI_DENOISE_LUMA_REL_STD_FLOOR`).
pub const GI_DENOISE_LUMA_FLOOR_REL: f32 = 0.2;

/// Piso do albedo na desmodulação (`beauty / max(albedo, piso)`).
// spec: SPEC-GI-RT-SOMBRAS §4.5 — reaplicação da BRDF depois do denoiser (escolha nossa, 1e-3).
pub const GI_DENOISE_ALBEDO_FLOOR: f32 = 1.0e-3;

/// Parâmetros do denoiser do GI. O preset `high` usa os valores de `params.rs` acima.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GiDenoisePlan {
    /// Piso do peso do quadro novo.
    pub alpha_min: f32,
    /// Teto do histórico.
    pub max_history: u32,
    /// Iterações do à-trous.
    pub atrous_iterations: u32,
    /// Rejeição relativa de profundidade.
    pub depth_reject_rel: f32,
    /// Cosseno mínimo entre normais.
    pub normal_reject_cos: f32,
    /// Desvio de luminância tolerado em `σ`.
    pub luma_reject_sigma: f32,
    /// Piso absoluto da tolerância de luminância.
    pub luma_reject_abs: f32,
    /// Largura relativa da guia de profundidade.
    pub sigma_depth_rel: f32,
    /// Expoente da guia de normal.
    pub normal_power: f32,
    /// Escala da guia de luminância.
    pub sigma_luma: f32,
    /// Piso da variância da guia de luminância.
    pub variance_floor: f32,
    /// Piso relativo da guia de luminância (fração da luma do centro).
    pub luma_floor_rel: f32,
    /// Piso do albedo na desmodulação.
    pub albedo_floor: f32,
}

impl GiDenoisePlan {
    /// Preset `high`: 5 iterações de à-trous, orçamento de 2 ms em 1080p na RX 580 (a medir).
    #[must_use]
    pub const fn high() -> Self {
        Self {
            alpha_min: GI_DENOISE_ALPHA_MIN,
            max_history: GI_DENOISE_MAX_HISTORY,
            atrous_iterations: GI_DENOISE_ATROUS_ITERATIONS,
            depth_reject_rel: GI_DENOISE_DEPTH_REJECT_REL,
            normal_reject_cos: GI_DENOISE_NORMAL_REJECT_COS,
            luma_reject_sigma: GI_DENOISE_LUMA_REJECT_SIGMA,
            luma_reject_abs: GI_DENOISE_LUMA_REJECT_ABS,
            sigma_depth_rel: GI_DENOISE_SIGMA_DEPTH_REL,
            normal_power: GI_DENOISE_NORMAL_POWER,
            sigma_luma: GI_DENOISE_SIGMA_LUMA,
            variance_floor: GI_DENOISE_VARIANCE_FLOOR,
            luma_floor_rel: GI_DENOISE_LUMA_FLOOR_REL,
            albedo_floor: GI_DENOISE_ALBEDO_FLOOR,
        }
    }
}

impl Default for GiDenoisePlan {
    fn default() -> Self {
        Self::high()
    }
}
