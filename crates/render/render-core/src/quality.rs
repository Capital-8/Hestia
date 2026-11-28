//! Plano numérico de qualidade derivado de `RenderSettings` (`PLANO-F2 §2.7`).
//!
//! Módulo **puro**: sem GPU, rede, arquivo ou thread. A tabela por preset segue
//! `SCHEMAS §3.2` (sombras) e `PLANO-F2 §2.5` (AO); o renderer consome este plano em vez de
//! repetir os números.
//!
//! Precedência de sombra: vale `settings.shadows.quality` (`QualityLevel`), porque
//! `PLANO-F2 §2.4` decide a precedência no F2.0 e a ficha W1-A fixa essa escolha. O campo
//! `settings.quality.shadows` **é ignorado aqui** (continua existindo no fio por compatibilidade).
//! `settings.quality.atmosphere` também não entra no plano: os passos de céu/névoa pertencem ao
//! crate de atmosfera.
//!
//! `PLANO-F2 §2.5`: o AO nunca fica "off"; só a resolução e as direções variam por preset.

use crate::settings::{CaptureQuality, PreviewQuality, QualityLevel, RenderSettings};

/// Preset efetivo de renderização, em ordem crescente de custo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Tier {
    Draft,
    Medium,
    High,
    Ultra,
    Capture,
}

/// Plano de sombras (CSM + PCSS) de `SCHEMAS §3.2`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShadowPlan {
    pub cascades: u32,
    pub resolution: u32,
    pub pcss_blocker_taps: u32,
    pub pcss_filter_taps: u32,
}

/// Plano de oclusão de ambiente (GTAO) de `PLANO-F2 §2.5`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AoPlan {
    pub half_resolution: bool,
    pub directions: u32,
    pub steps: u32,
}

/// Plano completo de qualidade: preset mais os números que o renderer consome.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QualityPlan {
    pub tier: Tier,
    pub shadow: ShadowPlan,
    /// Raios de sombra do sol por pixel no passe `shadows-rt` (F4.3); `0` = RT desligado.
    /// Liga a partir de `high` e no still (`SPEC-GI-RT-SOMBRAS §7.4`).
    pub rt_shadow_samples: u32,
    /// Amostras sobre o emissor, por pixel e por luz de área, no passe `area-shadow` (W22a);
    /// `0` = passe desligado. Poucas na prévia, a referência estocástica na captura.
    pub area_shadow_samples: u32,
    pub ao: AoPlan,
    pub texture_max_side: u32,
}

impl Tier {
    /// Preset de projeto (`draft | medium | high | ultra`) — não existe `capture` aqui.
    #[must_use]
    pub const fn from_level(level: QualityLevel) -> Self {
        match level {
            QualityLevel::Draft => Self::Draft,
            QualityLevel::Medium => Self::Medium,
            QualityLevel::High => Self::High,
            QualityLevel::Ultra => Self::Ultra,
        }
    }

    /// Preset de prévia (`draft | balanced | high`); `balanced` equivale a `medium`
    /// (`SCHEMAS §3.1`).
    #[must_use]
    pub const fn from_preview(preview: PreviewQuality) -> Self {
        match preview {
            PreviewQuality::Draft => Self::Draft,
            PreviewQuality::Balanced => Self::Medium,
            PreviewQuality::High => Self::High,
        }
    }

    /// Preset de captura (`draft | medium | high | ultra | capture`); `capture` ≠ `ultra`
    /// (`SCHEMAS §3.1`).
    #[must_use]
    pub const fn from_capture(capture: CaptureQuality) -> Self {
        match capture {
            CaptureQuality::Draft => Self::Draft,
            CaptureQuality::Medium => Self::Medium,
            CaptureQuality::High => Self::High,
            CaptureQuality::Ultra => Self::Ultra,
            CaptureQuality::Capture => Self::Capture,
        }
    }
}

/// Sombra desligada: passe pulado (`PLANO-F2 §2.4`). Os zeros são estruturais (ausência de
/// cascata/tap), não orçamento.
const SHADOW_OFF: ShadowPlan = ShadowPlan {
    cascades: 0,
    resolution: 0,
    pcss_blocker_taps: 0,
    pcss_filter_taps: 0,
};

impl QualityPlan {
    /// Tabela por preset, com sombra ligada e o teto de textura do próprio tier.
    #[must_use]
    pub fn for_tier(tier: Tier) -> Self {
        Self {
            tier,
            shadow: shadow_plan(tier),
            rt_shadow_samples: rt_shadow_samples(tier),
            area_shadow_samples: area_shadow_samples(tier),
            ao: ao_plan(tier),
            texture_max_side: tier_texture_max_side(tier),
        }
    }

    /// Plano de prévia: sombra e AO usam `min(shadows.quality, preview)`; o AO (e o teto de
    /// textura `auto`) segue o preset de prévia.
    #[must_use]
    pub fn for_preview(settings: &RenderSettings) -> Self {
        let preview_tier = Tier::from_preview(settings.quality.preview);
        let shadow_tier = Tier::from_level(settings.shadows.quality).min(preview_tier);
        Self {
            tier: preview_tier,
            shadow: if settings.shadows.enabled { shadow_plan(shadow_tier) } else { SHADOW_OFF },
            rt_shadow_samples: if settings.shadows.enabled { rt_shadow_samples(shadow_tier) } else { 0 },
            area_shadow_samples: if settings.shadows.enabled { area_shadow_samples(shadow_tier) } else { 0 },
            ao: ao_plan(preview_tier),
            texture_max_side: texture_max_side(settings, preview_tier),
        }
    }

    /// Plano de captura: tudo segue `quality.capture`.
    #[must_use]
    pub fn for_capture(settings: &RenderSettings) -> Self {
        Self::for_settings_tier(settings, Tier::from_capture(settings.quality.capture))
    }

    /// Plano para um `Tier` específico respeitando `shadows.enabled` e o teto de texturas do projeto.
    #[must_use]
    pub fn for_settings_tier(settings: &RenderSettings, tier: Tier) -> Self {
        Self {
            tier,
            shadow: if settings.shadows.enabled { shadow_plan(tier) } else { SHADOW_OFF },
            rt_shadow_samples: if settings.shadows.enabled { rt_shadow_samples(tier) } else { 0 },
            area_shadow_samples: if settings.shadows.enabled { area_shadow_samples(tier) } else { 0 },
            ao: ao_plan(tier),
            texture_max_side: texture_max_side(settings, tier),
        }
    }
}

/// `SCHEMAS §3.2` (sombras) + `PLANO-F2 §2.4` (PCSS).
fn shadow_plan(tier: Tier) -> ShadowPlan {
    match tier {
        Tier::Draft => ShadowPlan {
            // spec: SCHEMAS §3.2 — 4 cascatas CSM em todos os presets.
            cascades: 4,
            // spec: SCHEMAS §3.2 — `draft` usa PCSS a 1024².
            resolution: 1_024,
            // spec: SCHEMAS §3.2 — `draft` usa 4 taps de bloqueador.
            pcss_blocker_taps: 4,
            // spec: SCHEMAS §3.2 — `draft` usa 4 taps de filtro espiral.
            pcss_filter_taps: 4,
        },
        Tier::Medium => ShadowPlan {
            // spec: SCHEMAS §3.2 — 4 cascatas CSM em todos os presets.
            cascades: 4,
            // spec: SCHEMAS §3.2 — `medium` usa PCSS a 1024².
            resolution: 1_024,
            // spec: SCHEMAS §3.2 — `medium` usa 8 taps de bloqueador.
            pcss_blocker_taps: 8,
            // spec: SCHEMAS §3.2 — `medium` usa 8 taps de filtro espiral.
            pcss_filter_taps: 8,
        },
        Tier::High => ShadowPlan {
            // spec: SCHEMAS §3.2 — 4 cascatas CSM em todos os presets.
            cascades: 4,
            // spec: SCHEMAS §3.2 — `high` usa PCSS a 2048².
            resolution: 2_048,
            // spec: SCHEMAS §3.2 — `high` usa 8 taps de bloqueador.
            pcss_blocker_taps: 8,
            // spec: SCHEMAS §3.2 — `high` usa 8 taps de filtro espiral.
            pcss_filter_taps: 8,
        },
        Tier::Ultra => ShadowPlan {
            // spec: SCHEMAS §3.2 — 4 cascatas CSM em todos os presets.
            cascades: 4,
            // spec: SCHEMAS §3.2 — `ultra` usa PCSS a 2048².
            resolution: 2_048,
            // spec: SCHEMAS §3.2 — `ultra` usa 8 taps de bloqueador.
            pcss_blocker_taps: 8,
            // spec: SCHEMAS §3.2 — `ultra` usa 8 taps de filtro espiral.
            pcss_filter_taps: 8,
        },
        Tier::Capture => ShadowPlan {
            // spec: SCHEMAS §3.2 — 4 cascatas CSM em todos os presets.
            cascades: 4,
            // spec: SCHEMAS §3.2 — `capture` usa PCSS a 4096².
            resolution: 4_096,
            // spec: SCHEMAS §3.2 — `capture` usa 8 taps de bloqueador.
            pcss_blocker_taps: 8,
            // spec: SCHEMAS §3.2 — `capture` usa 8 taps de filtro espiral.
            pcss_filter_taps: 8,
        },
    }
}

/// Raios de sombra RT por pixel (`SPEC-GI-RT-SOMBRAS §7.4`, F4.3): `draft` e `medium` não usam RT;
/// `high` liga com 1 raio, `ultra` com 4 e a captura (still) com 8. A sombra híbrida é `min(RT, CSM)`.
fn rt_shadow_samples(tier: Tier) -> u32 {
    match tier {
        // spec: SPEC-GI-RT-SOMBRAS §7.4 — prévia `draft` sem RT (só CSM + PCSS).
        Tier::Draft => 0,
        // spec: SPEC-GI-RT-SOMBRAS §7.4 — prévia `medium` sem RT (só CSM + PCSS).
        Tier::Medium => 0,
        // spec: SPEC-GI-RT-SOMBRAS §7.4 — `high` com 1 raio por pixel (orçamento de 1080p em ~7 ms na RX 580).
        Tier::High => 1,
        // spec: SPEC-GI-RT-SOMBRAS §7.4 — `ultra` com 4 raios (a tabela §7.4 lista 1/4/8/16).
        Tier::Ultra => 4,
        // spec: SPEC-GI-RT-SOMBRAS §7.4 — still (`capture`) com 8 raios.
        Tier::Capture => 8,
    }
}

/// Amostras sobre o emissor das luzes de área (W22a): poucas na prévia e a referência estocástica
/// (32, o modo 2 do `SPEC-ILUMINACAO-ARTIFICIAL §2.1`) na captura. O custo é `amostras × pixels ×
/// luzes de área com sombra` (`RT_AREA_SHADOW_MAX` camadas).
fn area_shadow_samples(tier: Tier) -> u32 {
    match tier {
        // spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — a prévia usa poucas amostras (escolha nossa: 2 no `draft`).
        Tier::Draft => 2,
        // spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — a prévia usa poucas amostras (escolha nossa: 4 no `medium`).
        Tier::Medium => 4,
        // spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — 8 amostras no `high` (escolha nossa).
        Tier::High => 8,
        // spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — 16 amostras no `ultra` (escolha nossa).
        Tier::Ultra => 16,
        // spec: SPEC-ILUMINACAO-ARTIFICIAL §2.1 — o modo 2 de referência estocástica usa 32 amostras.
        Tier::Capture => 32,
    }
}

/// `PLANO-F2 §2.5`: GTAO em meia resolução (4×4 bilateral + upsample 2×2), com resolução e
/// direções variando por preset.
fn ao_plan(tier: Tier) -> AoPlan {
    match tier {
        Tier::Draft => AoPlan {
            // spec: PLANO-F2 §2.5 — prévia roda o GTAO em meia resolução até `high`.
            half_resolution: true,
            // spec: PLANO-F2 §2.5 — `draft` usa 4 direções (metade da base de 8).
            directions: 4,
            // spec: PLANO-F2 §2.5 — 4 passos fixos em todos os presets.
            steps: 4,
        },
        Tier::Medium => AoPlan {
            // spec: PLANO-F2 §2.5 — prévia roda o GTAO em meia resolução até `high`.
            half_resolution: true,
            // spec: PLANO-F2 §2.5 — 8 direções no preset base.
            directions: 8,
            // spec: PLANO-F2 §2.5 — 4 passos fixos em todos os presets.
            steps: 4,
        },
        Tier::High => AoPlan {
            // spec: PLANO-F2 §2.5 — prévia roda o GTAO em meia resolução até `high`.
            half_resolution: true,
            // spec: PLANO-F2 §2.5 — 8 direções no preset base.
            directions: 8,
            // spec: PLANO-F2 §2.5 — 4 passos fixos em todos os presets.
            steps: 4,
        },
        Tier::Ultra => AoPlan {
            // spec: PLANO-F2 §2.5 — `ultra` e `capture` usam o GTAO em resolução cheia.
            half_resolution: false,
            // spec: PLANO-F2 §2.5 — 8 direções no preset base.
            directions: 8,
            // spec: PLANO-F2 §2.5 — 4 passos fixos em todos os presets.
            steps: 4,
        },
        Tier::Capture => AoPlan {
            // spec: PLANO-F2 §2.5 — `ultra` e `capture` usam o GTAO em resolução cheia.
            half_resolution: false,
            // spec: PLANO-F2 §2.5 — 8 direções no preset base.
            directions: 8,
            // spec: PLANO-F2 §2.5 — 4 passos fixos em todos os presets.
            steps: 4,
        },
    }
}

/// Teto de textura do preset (`SCHEMAS §3.2`, linha "Texturas").
fn tier_texture_max_side(tier: Tier) -> u32 {
    match tier {
        // spec: SCHEMAS §3.2 — `draft` usa base 512.
        Tier::Draft => 512,
        // spec: SCHEMAS §3.2 — `medium` usa 2K.
        Tier::Medium => 2_048,
        // spec: SCHEMAS §3.2 — `high` usa 4K.
        Tier::High => 4_096,
        // spec: SCHEMAS §3.2 — `ultra` usa 8K.
        Tier::Ultra => 8_192,
        // spec: SCHEMAS §3.2 — `capture` admite 4K/8K; o plano usa o teto de 8K.
        Tier::Capture => 8_192,
    }
}

/// Teto explícito de `quality.textures` vence o do preset; `Auto` devolve o do tier
/// (`SCHEMAS §3.2`).
fn texture_max_side(settings: &RenderSettings, tier: Tier) -> u32 {
    settings.quality.textures.max_side().unwrap_or_else(|| tier_texture_max_side(tier))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::TextureQuality;

    fn shadow_of(plan: QualityPlan) -> (u32, u32, u32, u32) {
        (
            plan.shadow.cascades,
            plan.shadow.resolution,
            plan.shadow.pcss_blocker_taps,
            plan.shadow.pcss_filter_taps,
        )
    }

    fn ao_of(plan: QualityPlan) -> (bool, u32, u32) {
        (plan.ao.half_resolution, plan.ao.directions, plan.ao.steps)
    }

    #[test]
    fn high_matches_the_table() {
        let plan = QualityPlan::for_tier(Tier::High);
        assert_eq!(plan.tier, Tier::High);
        assert_eq!(shadow_of(plan), (4, 2_048, 8, 8));
        assert_eq!(ao_of(plan), (true, 8, 4));
        assert_eq!(plan.texture_max_side, 4_096);
    }

    #[test]
    fn draft_matches_the_table() {
        let plan = QualityPlan::for_tier(Tier::Draft);
        assert_eq!(plan.tier, Tier::Draft);
        assert_eq!(shadow_of(plan), (4, 1_024, 4, 4));
        assert_eq!(ao_of(plan), (true, 4, 4));
        assert_eq!(plan.texture_max_side, 512);
    }

    #[test]
    fn medium_matches_the_table() {
        let plan = QualityPlan::for_tier(Tier::Medium);
        assert_eq!(shadow_of(plan), (4, 1_024, 8, 8));
        assert_eq!(ao_of(plan), (true, 8, 4));
        assert_eq!(plan.texture_max_side, 2_048);
    }

    #[test]
    fn ultra_matches_the_table() {
        let plan = QualityPlan::for_tier(Tier::Ultra);
        assert_eq!(shadow_of(plan), (4, 2_048, 8, 8));
        assert_eq!(ao_of(plan), (false, 8, 4));
        assert_eq!(plan.texture_max_side, 8_192);
    }

    #[test]
    fn capture_matches_the_table() {
        let plan = QualityPlan::for_tier(Tier::Capture);
        assert_eq!(plan.tier, Tier::Capture);
        assert_eq!(shadow_of(plan), (4, 4_096, 8, 8));
        assert_eq!(ao_of(plan), (false, 8, 4));
        assert_eq!(plan.texture_max_side, 8_192);
    }

    #[test]
    fn area_shadow_cresce_do_preview_para_a_captura_e_desliga_com_a_sombra() {
        // W22a: poucas amostras na prévia, a referência estocástica (32) na captura.
        assert_eq!(QualityPlan::for_tier(Tier::Draft).area_shadow_samples, 2);
        assert_eq!(QualityPlan::for_tier(Tier::Medium).area_shadow_samples, 4);
        assert_eq!(QualityPlan::for_tier(Tier::High).area_shadow_samples, 8);
        assert_eq!(QualityPlan::for_tier(Tier::Ultra).area_shadow_samples, 16);
        assert_eq!(QualityPlan::for_tier(Tier::Capture).area_shadow_samples, 32);

        // Segue a mesma precedência de sombra do RT e o on/off de `shadows.enabled`.
        let mut settings = RenderSettings::default();
        assert_eq!(QualityPlan::for_preview(&settings).area_shadow_samples, 4);
        settings.quality.preview = PreviewQuality::High;
        settings.shadows.quality = QualityLevel::Draft;
        assert_eq!(QualityPlan::for_preview(&settings).area_shadow_samples, 2);
        settings.shadows.enabled = false;
        assert_eq!(QualityPlan::for_preview(&settings).area_shadow_samples, 0);
        assert_eq!(QualityPlan::for_capture(&settings).area_shadow_samples, 0);
    }

    #[test]
    fn enum_mappings() {
        assert_eq!(Tier::from_preview(PreviewQuality::Balanced), Tier::Medium);
        assert_eq!(Tier::from_level(QualityLevel::Ultra), Tier::Ultra);
        assert_eq!(Tier::from_capture(CaptureQuality::Capture), Tier::Capture);
        assert_eq!(Tier::from_preview(PreviewQuality::Draft), Tier::Draft);
        assert_eq!(Tier::from_preview(PreviewQuality::High), Tier::High);
        assert_eq!(Tier::from_level(QualityLevel::Draft), Tier::Draft);
        assert_eq!(Tier::from_capture(CaptureQuality::Medium), Tier::Medium);
    }

    #[test]
    fn tier_order_is_crescente() {
        assert!(Tier::Draft < Tier::Medium);
        assert!(Tier::Medium < Tier::High);
        assert!(Tier::High < Tier::Ultra);
        assert!(Tier::Ultra < Tier::Capture);
    }

    #[test]
    fn default_settings_preview_and_capture() {
        let settings = RenderSettings::default();

        let preview = QualityPlan::for_preview(&settings);
        assert_eq!(preview.tier, Tier::Medium);
        assert_eq!(preview.shadow.resolution, 1_024);

        let capture = QualityPlan::for_capture(&settings);
        assert_eq!(capture.tier, Tier::Capture);
        assert_eq!(capture.shadow.resolution, 4_096);
    }

    #[test]
    fn preview_high_with_low_shadow_quality_uses_the_lower_tier() {
        let mut settings = RenderSettings::default();
        settings.quality.preview = PreviewQuality::High;
        settings.shadows.quality = QualityLevel::Draft;

        let plan = QualityPlan::for_preview(&settings);
        assert_eq!(plan.tier, Tier::High);
        assert_eq!(plan.shadow.resolution, 1_024);
        assert_eq!(plan.shadow.pcss_blocker_taps, 4);
        assert_eq!(plan.shadow.pcss_filter_taps, 4);
        // O AO continua no tier da prévia.
        assert_eq!(ao_of(plan), (true, 8, 4));
    }

    #[test]
    fn disabled_shadows_zero_both_paths() {
        let mut settings = RenderSettings::default();
        settings.shadows.enabled = false;

        let preview = QualityPlan::for_preview(&settings);
        assert_eq!(shadow_of(preview), (0, 0, 0, 0));

        let capture = QualityPlan::for_capture(&settings);
        assert_eq!(shadow_of(capture), (0, 0, 0, 0));
    }

    #[test]
    fn rt_shadow_liga_a_partir_de_high_e_no_still() {
        assert_eq!(QualityPlan::for_tier(Tier::Draft).rt_shadow_samples, 0);
        assert_eq!(QualityPlan::for_tier(Tier::Medium).rt_shadow_samples, 0);
        assert_eq!(QualityPlan::for_tier(Tier::High).rt_shadow_samples, 1);
        assert_eq!(QualityPlan::for_tier(Tier::Ultra).rt_shadow_samples, 4);
        assert_eq!(QualityPlan::for_tier(Tier::Capture).rt_shadow_samples, 8);
    }

    #[test]
    fn rt_shadow_segue_a_precedencia_de_sombra_e_o_on_off() {
        let mut settings = RenderSettings::default();
        settings.quality.preview = PreviewQuality::High;
        settings.shadows.quality = QualityLevel::Draft;
        // Sombra `draft` na prévia `high`: o RT segue o tier efetivo da sombra (sem RT).
        assert_eq!(QualityPlan::for_preview(&settings).rt_shadow_samples, 0);
        settings.shadows.quality = QualityLevel::High;
        assert_eq!(QualityPlan::for_preview(&settings).rt_shadow_samples, 1);
        settings.shadows.enabled = false;
        assert_eq!(QualityPlan::for_preview(&settings).rt_shadow_samples, 0);
        assert_eq!(QualityPlan::for_capture(&settings).rt_shadow_samples, 0);
    }

    #[test]
    fn explicit_texture_quality_wins() {
        let mut settings = RenderSettings::default();
        settings.quality.textures = TextureQuality::K2;

        let capture = QualityPlan::for_capture(&settings);
        assert_eq!(capture.texture_max_side, 2_048);

        settings.quality.textures = TextureQuality::Auto;
        let capture = QualityPlan::for_capture(&settings);
        assert_eq!(capture.texture_max_side, 8_192);
    }
}
