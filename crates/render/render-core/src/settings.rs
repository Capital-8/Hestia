//! `RenderSettings` tipado de `SCHEMAS §1`, em snake_case; o fio é camelCase.
//!
//! Regras aplicadas:
//! - objeto **completo** (replace), nunca patch parcial na v1 (`SCHEMAS §1.3`);
//! - campo desconhecido é ignorado (aditivo), mas os conhecidos têm tipo e faixa;
//! - valores fora de faixa, `NaN` ou `Inf` são **erro** (`invalid_settings`), nunca clamp;
//! - números em `f64` porque o hash é do JSON do fio: converter para `f32` antes de canonicizar
//!   mudaria `0.1` para `0.100000001…` e quebraria a paridade com o TS (T-V1-007).
//!
//! A conversão camelCase↔snake_case é do `serde(rename_all = "camelCase")` — não existe tabela de
//! nomes duplicada em outro lugar.

use crate::params::MAX_OUTPUT_SAMPLES;
use crate::params::{OUTPUT_MAX_SIDE_DESKTOP, OUTPUT_MAX_SIDE_WEB};
use crate::validate::{Issue, IssueCode};
use serde::de::{self, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use std::fmt;

/// Objeto completo de settings (`SCHEMAS §1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderSettings {
    #[serde(deserialize_with = "de_u32")]
    pub version: u32,
    pub atmosphere: Atmosphere,
    pub quality: Quality,
    pub shadows: Shadows,
    pub ground: Ground,
    /// Lente de pós (`SPEC-POST-AA-LENTE §3/§4`). Aditivo: ausente = DOF/motion blur desligados e
    /// o JSON canônico — logo o `settingsHash` — idêntico ao de antes do campo existir.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lens: Option<LensSettings>,
    /// Iluminação geral da cena (ficha W68). Aditivo: ausente = todos os multiplicadores em 1 e o
    /// JSON canônico/hash anterior preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lighting: Option<LightingSettings>,
    /// Ajustes globais de textura (aba Texturas; G-materiais). Aditivo: ausente = normal 1,
    /// anti-repetição desligada e `settingsHash` idêntico ao de antes do campo existir.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub textures: Option<TextureSettings>,
    /// Aparência de foto (G-foto): tonemap local, AWB, AgX, looks 3D e efeitos sutis de lente.
    /// Aditivo: ausente = tudo desligado / ACES / Neutro, imagem idêntica e `settingsHash` antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub photo: Option<PhotoSettings>,
}

impl Default for RenderSettings {
    fn default() -> Self {
        Self {
            version: 1,
            atmosphere: Atmosphere::default(),
            quality: Quality::default(),
            shadows: Shadows::default(),
            ground: Ground::default(),
            lens: None,
            lighting: None,
            textures: None,
            photo: None,
        }
    }
}

impl RenderSettings {
    /// De/para o fio: `serde_json::Value` em camelCase.
    pub fn from_json_str(raw: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(raw)
    }

    pub fn to_wire_value(&self) -> serde_json::Value {
        serde_json::to_value(self).expect("RenderSettings serializa sem falha")
    }

    /// JSON canônico de `CONTRATO-CENA §5.4`: chaves ordenadas e números em forma canônica.
    #[must_use]
    pub fn to_canonical_string(&self) -> String {
        crate::hash::canonical_json(&self.to_wire_value())
    }

    /// `settingsHash`: BLAKE3 do JSON canônico (`blake3:<hex>`).
    #[must_use]
    pub fn settings_hash(&self) -> String {
        crate::hash::blake3_tagged(self.to_canonical_string().as_bytes())
    }

    /// Validação sem clamp de `SCHEMAS §1.1/§1.3`. Código `invalid_settings`.
    pub fn validate(&self) -> Vec<Issue> {
        let mut out = Vec::new();
        let mut push = |field: &str, message: String| out.push(Issue::new(IssueCode::InvalidSettings, field, None, message));
        if self.version != 1 {
            push("version", format!("version = {}; a v1 só aceita 1", self.version));
        }
        self.atmosphere.validate(&mut push);
        self.quality.validate(&mut push);
        self.shadows.validate(&mut push);
        self.ground.validate(&mut push);
        if let Some(lens) = &self.lens {
            lens.validate(&mut push);
        }
        if let Some(lighting) = &self.lighting {
            lighting.validate(&mut push);
        }
        if let Some(textures) = &self.textures {
            textures.validate(&mut push);
        }
        if let Some(photo) = &self.photo {
            photo.validate(&mut push);
        }
        out
    }

    /// Multiplicador efetivo das luminárias: `0` quando desligadas, senão o valor (padrão 1).
    // spec: ficha W68 §"Campos novos" — `lighting.artificialIntensity` 0..4 e `artificialEnabled`.
    #[must_use]
    pub fn artificial_light_scale(&self) -> f32 {
        self.lighting.as_ref().map_or(1.0, |lighting| {
            if lighting.artificial_enabled {
                lighting.artificial_intensity as f32
            } else {
                0.0
            }
        })
    }

    /// Multiplicador da luz rebatida/DDGI (padrão 1).
    // spec: ficha W68 §"Campos novos" — `lighting.giIntensity` 0..2.
    #[must_use]
    pub fn gi_intensity(&self) -> f32 {
        self.lighting.as_ref().map_or(1.0, |lighting| lighting.gi_intensity as f32)
    }

    /// Multiplicador do céu/ambiente/IBL (padrão 1).
    // spec: ficha W68 §"Campos novos" — `lighting.skyIntensity` 0..2.
    #[must_use]
    pub fn sky_intensity(&self) -> f32 {
        self.lighting.as_ref().map_or(1.0, |lighting| lighting.sky_intensity as f32)
    }

    /// Multiplicador do termo do sol (padrão 1).
    // spec: ficha W68 §"Campos novos" — `lighting.sunIntensity` 0..2.
    #[must_use]
    pub fn sun_intensity(&self) -> f32 {
        self.lighting.as_ref().map_or(1.0, |lighting| lighting.sun_intensity as f32)
    }

    /// Multiplicador do brilho emissivo das lâmpadas visíveis (padrão 1).
    // spec: G-luminarias §Objetivo.3 — brilho das lâmpadas visíveis em `lighting.lampBrightness` (0..4).
    #[must_use]
    pub fn lamp_brightness(&self) -> f32 {
        self.lighting
            .as_ref()
            .and_then(|lighting| lighting.lamp_brightness)
            .unwrap_or(LAMP_BRIGHTNESS_DEFAULT) as f32
    }

    /// Multiplicador do halo/bloom nas luzes visíveis (padrão 1).
    // spec: G-luminarias §Objetivo.3 — halo em `lighting.lampHalo` (0..2).
    #[must_use]
    pub fn lamp_halo(&self) -> f32 {
        self.lighting.as_ref().and_then(|lighting| lighting.lamp_halo).unwrap_or(LAMP_HALO_DEFAULT) as f32
    }

    /// Intensidade efetiva de bloom combinando `atmosphere.grade.bloom` com `lighting.lampHalo`.
    #[must_use]
    pub fn effective_bloom(&self) -> f32 {
        (self.atmosphere.grade.bloom * f64::from(self.lamp_halo())).max(0.0) as f32
    }

    /// Ajustes globais efetivos de textura (padrão quando ausente no fio).
    #[must_use]
    pub fn effective_textures(&self) -> TextureSettings {
        self.textures.clone().unwrap_or_default()
    }

    /// Ajustes efetivos de aparência fotográfica (padrão desligado/ACES/Neutro quando ausente).
    #[must_use]
    pub fn effective_photo(&self) -> PhotoSettings {
        self.photo.clone().unwrap_or_default()
    }

    /// `true` quando a exposição já está fixada (modo manual) — a metade estática da regra de
    /// still determinístico (`CONTRATO-CENA §4.7 regra 7` / `SCHEMAS §4`). A outra metade (EV
    /// convergido antes do frame 0 e registrado em `exposureEv`) é do job, não do settings.
    #[must_use]
    pub fn exposure_is_fixed(&self) -> bool {
        !self.atmosphere.exposure.is_auto()
    }
}

fn finite(field: &str, value: f64, push: &mut dyn FnMut(&str, String)) {
    if !value.is_finite() {
        push(field, format!("{field} não pode ser NaN nem Inf"));
    }
}

/// `skip_serializing_if` do campo aditivo `clouds.auto`: ausente/false não entra no JSON canônico.
const fn is_false(value: &bool) -> bool {
    !*value
}

/// Distância de foco usada quando o objeto `lens` existe sem o campo (`SPEC-POST-AA-LENTE §3.2`).
// spec: SPEC-POST-AA-LENTE §3.2 — `FOCAL_DEPTH` em metros (`strings:252813`).
pub const DEFAULT_FOCUS_DISTANCE_M: f64 = 10.0;

/// Abertura usada quando o objeto `lens` existe sem o campo (`SPEC-CAMERA-LENTE §3.2`).
// spec: SPEC-POST-AA-LENTE §3.2 — abertura padrão f/5,6 (lente fina sintética).
pub const DEFAULT_APERTURE_F_NUMBER: f64 = 5.6;

/// Faixa de `focusDistance` com o `0` reservado ao foco automático no centro.
// spec: SPEC-POST-AA-LENTE §3.2 — `r_dofAutoFocus` (foco automático é CPU, `strings:252797`).
pub const FOCUS_DISTANCE_MIN_M: f64 = 0.1;
// spec: SPEC-POST-AA-LENTE §3.2 — plano focal finito dentro do far de 1000 m.
pub const FOCUS_DISTANCE_MAX_M: f64 = 1000.0;
/// Faixa de `aperture` em f-number.
// spec: SPEC-POST-AA-LENTE §3.2 — abertura sintética da lente fina.
pub const APERTURE_MIN: f64 = 1.0;
// spec: SPEC-POST-AA-LENTE §3.2 — abertura sintética da lente fina.
pub const APERTURE_MAX: f64 = 32.0;

/// Lente de pós (`SPEC-POST-AA-LENTE §3/§4`): DOF e motion blur. Só existe no fio quando o objeto
/// `lens` vem no settings; os defaults abaixo valem para os campos omitidos dentro dele.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LensSettings {
    #[serde(default)]
    pub dof_enabled: bool,
    #[serde(default = "de_focus_distance_default")]
    pub focus_distance: f64,
    #[serde(default = "de_aperture_default")]
    pub aperture: f64,
    #[serde(default)]
    pub motion_blur: f64,
}

const fn de_focus_distance_default() -> f64 {
    DEFAULT_FOCUS_DISTANCE_M
}

const fn de_aperture_default() -> f64 {
    DEFAULT_APERTURE_F_NUMBER
}

impl Default for LensSettings {
    fn default() -> Self {
        Self {
            dof_enabled: false,
            focus_distance: DEFAULT_FOCUS_DISTANCE_M,
            aperture: DEFAULT_APERTURE_F_NUMBER,
            motion_blur: 0.0,
        }
    }
}

impl LensSettings {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        finite("lens.focusDistance", self.focus_distance, push);
        // `0` = foco automático no centro; fora disso, a faixa física declarada (sem clamp).
        if self.focus_distance.is_finite() && self.focus_distance != 0.0 && !(FOCUS_DISTANCE_MIN_M..=FOCUS_DISTANCE_MAX_M).contains(&self.focus_distance) {
            push(
                "lens.focusDistance",
                format!(
                    "focusDistance = {} deve ser 0 (automático) ou estar em [{FOCUS_DISTANCE_MIN_M}, {FOCUS_DISTANCE_MAX_M}] m (sem clamp)",
                    self.focus_distance
                ),
            );
        }
        range("lens.aperture", self.aperture, APERTURE_MIN, APERTURE_MAX, push);
        range("lens.motionBlur", self.motion_blur, 0.0, 1.0, push);
    }
}

/// Multiplicador global das luminárias, padrão `1` (fluxo do projeto).
// spec: ficha W68 §"Campos novos" — `lighting.artificialIntensity` (0..4).
pub const ARTIFICIAL_INTENSITY_DEFAULT: f64 = 1.0;
/// Faixa do multiplicador global das luminárias.
// spec: ficha W68 §"Campos novos" — `lighting.artificialIntensity` (0..4).
pub const ARTIFICIAL_INTENSITY_MAX: f64 = 4.0;
/// Multiplicador da luz rebatida/DDGI, padrão `1`.
// spec: ficha W68 §"Campos novos" — `lighting.giIntensity` (0..2).
pub const GI_INTENSITY_DEFAULT: f64 = 1.0;
/// Faixa do multiplicador da luz rebatida/DDGI.
// spec: ficha W68 §"Campos novos" — `lighting.giIntensity` (0..2).
pub const GI_INTENSITY_MAX: f64 = 2.0;
/// Multiplicador do céu/ambiente/IBL, padrão `1`.
// spec: ficha W68 §"Campos novos" — `lighting.skyIntensity` (0..2).
pub const SKY_INTENSITY_DEFAULT: f64 = 1.0;
/// Faixa do multiplicador do céu/ambiente/IBL.
// spec: ficha W68 §"Campos novos" — `lighting.skyIntensity` (0..2).
pub const SKY_INTENSITY_MAX: f64 = 2.0;
/// Multiplicador do termo do sol, padrão `1`.
// spec: ficha W68 §"Campos novos" — `lighting.sunIntensity` (0..2).
pub const SUN_INTENSITY_DEFAULT: f64 = 1.0;
/// Faixa do multiplicador do termo do sol.
// spec: ficha W68 §"Campos novos" — `lighting.sunIntensity` (0..2).
pub const SUN_INTENSITY_MAX: f64 = 2.0;
/// Multiplicador do brilho das lâmpadas visíveis, padrão `1`.
// spec: G-luminarias §Objetivo.3 — `lighting.lampBrightness` (0..4).
pub const LAMP_BRIGHTNESS_DEFAULT: f64 = 1.0;
/// Teto do brilho das lâmpadas visíveis.
// spec: G-luminarias §Objetivo.3 — `lighting.lampBrightness` (0..4).
pub const LAMP_BRIGHTNESS_MAX: f64 = 4.0;
/// Multiplicador do halo/bloom das luzes, padrão `1`.
// spec: G-luminarias §Objetivo.3 — `lighting.lampHalo` (0..2).
pub const LAMP_HALO_DEFAULT: f64 = 1.0;
/// Teto do halo/bloom das luzes.
// spec: G-luminarias §Objetivo.3 — `lighting.lampHalo` (0..2).
pub const LAMP_HALO_MAX: f64 = 2.0;

/// Ajustes gerais de iluminação da cena (ficha W68 + G-luminarias). Todos os padrões reproduzem o render anterior;
/// campos ausentes não entram no `settingsHash` antigo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LightingSettings {
    #[serde(default = "de_artificial_intensity_default")]
    pub artificial_intensity: f64,
    #[serde(default = "de_true")]
    pub artificial_enabled: bool,
    #[serde(default = "de_gi_intensity_default")]
    pub gi_intensity: f64,
    #[serde(default = "de_sky_intensity_default")]
    pub sky_intensity: f64,
    #[serde(default = "de_sun_intensity_default")]
    pub sun_intensity: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lamp_brightness: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lamp_halo: Option<f64>,
}

const fn de_artificial_intensity_default() -> f64 {
    ARTIFICIAL_INTENSITY_DEFAULT
}

const fn de_true() -> bool {
    true
}

const fn de_gi_intensity_default() -> f64 {
    GI_INTENSITY_DEFAULT
}

const fn de_sky_intensity_default() -> f64 {
    SKY_INTENSITY_DEFAULT
}

const fn de_sun_intensity_default() -> f64 {
    SUN_INTENSITY_DEFAULT
}

impl Default for LightingSettings {
    fn default() -> Self {
        Self {
            artificial_intensity: ARTIFICIAL_INTENSITY_DEFAULT,
            artificial_enabled: true,
            gi_intensity: GI_INTENSITY_DEFAULT,
            sky_intensity: SKY_INTENSITY_DEFAULT,
            sun_intensity: SUN_INTENSITY_DEFAULT,
            lamp_brightness: None,
            lamp_halo: None,
        }
    }
}

/// Faixa de `textures.normalStrength` (0 = sem relevo … 2 = dobro).
// spec: G-materiais §Objetivo.3 — intensidade global do relevo (normal) em 0..=2.
pub const NORMAL_STRENGTH_MIN: f64 = 0.0;
// spec: G-materiais §Objetivo.3 — intensidade máxima global do relevo (normal).
pub const NORMAL_STRENGTH_MAX: f64 = 2.0;

/// Ajustes globais de textura (aba Texturas; G-materiais). Só existe no fio quando o bloco
/// `textures` é enviado; ausente = normal 1,0 e anti-repetição desligada.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextureSettings {
    #[serde(default = "de_one")]
    pub normal_strength: f64,
    #[serde(default)]
    pub anti_tiling: bool,
}

const fn de_one() -> f64 {
    1.0
}

impl Default for TextureSettings {
    fn default() -> Self {
        Self {
            normal_strength: 1.0,
            anti_tiling: false,
        }
    }
}

impl LightingSettings {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("lighting.artificialIntensity", self.artificial_intensity, 0.0, ARTIFICIAL_INTENSITY_MAX, push);
        range("lighting.giIntensity", self.gi_intensity, 0.0, GI_INTENSITY_MAX, push);
        range("lighting.skyIntensity", self.sky_intensity, 0.0, SKY_INTENSITY_MAX, push);
        range("lighting.sunIntensity", self.sun_intensity, 0.0, SUN_INTENSITY_MAX, push);
        if let Some(lamp_brightness) = self.lamp_brightness {
            range("lighting.lampBrightness", lamp_brightness, 0.0, LAMP_BRIGHTNESS_MAX, push);
        }
        if let Some(lamp_halo) = self.lamp_halo {
            range("lighting.lampHalo", lamp_halo, 0.0, LAMP_HALO_MAX, push);
        }
    }
}

/// Intensidade padrão do estilo 3D LUT (1 = peso cheio quando um look != Neutral é selecionado).
// spec: G-foto §Parte A.3 — intensidade do look 3D em 0..=1.
pub const PHOTO_LOOK_STRENGTH_DEFAULT: f64 = 1.0;

/// Valor recomendado de tonemap local no preset fotorrealista (`0,5`).
// spec: G-foto §Parte A.1 — padrão 0 (desligado) e recomendado 0,5 no preset.
pub const PHOTO_LOCAL_TONEMAP_PRESET: f64 = 0.5;

/// Curva de mapeamento tonal fílmico (`aces` = Hill atual; `agx` = Troy Sobotka AgX).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToneCurve {
    #[default]
    Aces,
    Agx,
}

/// Estilo de cor por LUT 3D embutida (`neutral` = identidade).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ColorLook {
    #[default]
    Neutral,
    Natural,
    Architectural,
    Warm,
    Cool,
}

/// Pós-processamento fotorrealista (`G-foto`, aba Imagem). Aditivo: ausente = tudo desligado,
/// `aces`, look `neutral` — saída idêntica bit a bit à anterior e `settingsHash` preservado.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoSettings {
    #[serde(default)]
    pub local_tonemap: f64,
    #[serde(default)]
    pub auto_white_balance: bool,
    #[serde(default)]
    pub tone_curve: ToneCurve,
    #[serde(default)]
    pub color_look: ColorLook,
    #[serde(default = "de_one")]
    pub color_look_strength: f64,
    #[serde(default)]
    pub film_grain: f64,
    #[serde(default)]
    pub lens_flare: f64,
    #[serde(default)]
    pub chromatic_aberration: f64,
    /// Raios de luz em tela (opcional, 0..1): ausente/0 = desligado. Só vale com o sol no quadro.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub god_rays: Option<f64>,
    /// Brilho do sol (0..1): halo suave ao redor do disco. Ausente = [`SUN_GLOW_DEFAULT`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_glow: Option<f64>,
    /// Estrela do sol (0..1): raios de difração. Ausente = [`SUN_STAR_DEFAULT`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_star: Option<f64>,
    /// Reflexos coloridos do sol (0..1). Ausente = [`SUN_GHOSTS_DEFAULT`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_ghosts: Option<f64>,
}

impl Default for PhotoSettings {
    fn default() -> Self {
        Self {
            local_tonemap: 0.0,
            auto_white_balance: false,
            tone_curve: ToneCurve::Aces,
            color_look: ColorLook::Neutral,
            color_look_strength: PHOTO_LOOK_STRENGTH_DEFAULT,
            film_grain: 0.0,
            lens_flare: 0.0,
            chromatic_aberration: 0.0,
            god_rays: None,
            sun_glow: None,
            sun_star: None,
            sun_ghosts: None,
        }
    }
}

/// Padrões (quando o campo está ausente) dos três efeitos do sol em `photo.lensFlare`: brilho suave, estrela curta e
/// reflexos coloridos discretos (arquitetura: sutil por padrão). Os números do painel mostram estes valores.
pub const SUN_GLOW_DEFAULT: f64 = 0.5;
pub const SUN_STAR_DEFAULT: f64 = 0.5;
pub const SUN_GHOSTS_DEFAULT: f64 = 0.25;

impl PhotoSettings {
    /// Brilho do sol efetivo (0..1).
    #[must_use]
    pub fn effective_sun_glow(&self) -> f64 {
        self.sun_glow.unwrap_or(SUN_GLOW_DEFAULT)
    }
    /// Estrela do sol efetiva (0..1).
    #[must_use]
    pub fn effective_sun_star(&self) -> f64 {
        self.sun_star.unwrap_or(SUN_STAR_DEFAULT)
    }
    /// Reflexos coloridos efetivos (0..1).
    #[must_use]
    pub fn effective_sun_ghosts(&self) -> f64 {
        self.sun_ghosts.unwrap_or(SUN_GHOSTS_DEFAULT)
    }

    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("photo.localTonemap", self.local_tonemap, 0.0, 1.0, push);
        range("photo.colorLookStrength", self.color_look_strength, 0.0, 1.0, push);
        range("photo.filmGrain", self.film_grain, 0.0, 1.0, push);
        range("photo.lensFlare", self.lens_flare, 0.0, 1.0, push);
        range("photo.chromaticAberration", self.chromatic_aberration, 0.0, 1.0, push);
        if let Some(g) = self.god_rays {
            range("photo.godRays", g, 0.0, 1.0, push);
        }
        if let Some(g) = self.sun_glow {
            range("photo.sunGlow", g, 0.0, 1.0, push);
        }
        if let Some(g) = self.sun_star {
            range("photo.sunStar", g, 0.0, 1.0, push);
        }
        if let Some(g) = self.sun_ghosts {
            range("photo.sunGhosts", g, 0.0, 1.0, push);
        }
    }
}

impl TextureSettings {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("textures.normalStrength", self.normal_strength, NORMAL_STRENGTH_MIN, NORMAL_STRENGTH_MAX, push);
    }
}

fn range(field: &str, value: f64, min: f64, max: f64, push: &mut dyn FnMut(&str, String)) {
    finite(field, value, push);
    if value.is_finite() && (value < min || value > max) {
        push(field, format!("{field} = {value} fora da faixa [{min}, {max}] (sem clamp)"));
    }
}

/// Raios de sol volumétricos ligados por padrão quando o bloco está ausente.
// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric` (SCHEMAS §1.1); ausente preserva a W58.
pub const VOLUMETRIC_ENABLED_DEFAULT: bool = true;
/// Intensidade padrão: `0,5` = densidade padrão da W58 (o eixo 0…1 mapeia para 0…2×).
// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.intensity` (SCHEMAS §1.1).
pub const VOLUMETRIC_INTENSITY_DEFAULT: f64 = 0.5;
/// Piso da intensidade (`0` desliga o passe no serviço).
// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.intensity` (SCHEMAS §1.1).
pub const VOLUMETRIC_INTENSITY_MIN: f64 = 0.0;
/// Teto da intensidade (`1` = 2× a densidade padrão).
// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.intensity` (SCHEMAS §1.1).
pub const VOLUMETRIC_INTENSITY_MAX: f64 = 1.0;

/// Raios de sol volumétricos (ficha W59). Aditivo: ausente = ligado com intensidade `0,5` — o
/// comportamento da W58 — e o JSON canônico (logo o `settingsHash`) antigo não muda.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumetricSettings {
    #[serde(default = "de_volumetric_enabled_default")]
    pub enabled: bool,
    #[serde(default = "de_volumetric_intensity_default")]
    pub intensity: f64,
}

const fn de_volumetric_enabled_default() -> bool {
    VOLUMETRIC_ENABLED_DEFAULT
}

const fn de_volumetric_intensity_default() -> f64 {
    VOLUMETRIC_INTENSITY_DEFAULT
}

impl Default for VolumetricSettings {
    fn default() -> Self {
        Self {
            enabled: VOLUMETRIC_ENABLED_DEFAULT,
            intensity: VOLUMETRIC_INTENSITY_DEFAULT,
        }
    }
}

impl VolumetricSettings {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range(
            "atmosphere.volumetric.intensity",
            self.intensity,
            VOLUMETRIC_INTENSITY_MIN,
            VOLUMETRIC_INTENSITY_MAX,
            push,
        );
    }
}

/// Atmosfera completa (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Atmosphere {
    pub time_of_day: f64,
    pub date: String,
    #[serde(deserialize_with = "de_i32")]
    pub time_zone: i32,
    pub latitude: f64,
    pub longitude: f64,
    pub true_north_offset: f64,
    pub sun: Sun,
    pub clouds: Clouds,
    pub wind: Wind,
    pub fog: Fog,
    pub sky: Sky,
    pub exposure: Exposure,
    pub grade: Grade,
    /// Raios de sol (ficha W59). Aditivo: ausente = ligado com densidade padrão da W58 e hash antigo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volumetric: Option<VolumetricSettings>,
}

impl Default for Atmosphere {
    fn default() -> Self {
        Self {
            time_of_day: 14.0,
            date: "2026-03-21".to_owned(),
            time_zone: 0,
            latitude: 0.0,
            longitude: 0.0,
            true_north_offset: 0.0,
            sun: Sun::default(),
            clouds: Clouds::default(),
            wind: Wind::default(),
            fog: Fog::default(),
            sky: Sky::default(),
            exposure: Exposure::default(),
            grade: Grade::default(),
            volumetric: None,
        }
    }
}

impl Atmosphere {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.timeOfDay", self.time_of_day, 0.0, 24.0, push);
        if !is_valid_date(&self.date) {
            push("atmosphere.date", format!("date = {:?} não é YYYY-MM-DD válida", self.date));
        }
        if !(-12..=14).contains(&self.time_zone) {
            push("atmosphere.timeZone", format!("timeZone = {} fora de [-12, 14]", self.time_zone));
        }
        range("atmosphere.latitude", self.latitude, -90.0, 90.0, push);
        range("atmosphere.longitude", self.longitude, -180.0, 180.0, push);
        range("atmosphere.trueNorthOffset", self.true_north_offset, -180.0, 180.0, push);
        self.sun.validate(push);
        self.clouds.validate(push);
        self.wind.validate(push);
        self.fog.validate(push);
        self.sky.validate(push);
        self.exposure.validate(push);
        self.grade.validate(push);
        if let Some(volumetric) = &self.volumetric {
            volumetric.validate(push);
        }
    }

    /// Raios de sol efetivamente ligados: o campo aditivo quando presente; senão o padrão da W58.
    #[must_use]
    pub fn volumetric_enabled(&self) -> bool {
        self.volumetric.as_ref().map_or(VOLUMETRIC_ENABLED_DEFAULT, |volumetric| volumetric.enabled)
    }

    /// Intensidade efetiva (`0,5` = densidade padrão) quando o bloco está ausente.
    #[must_use]
    pub fn volumetric_intensity(&self) -> f64 {
        self.volumetric.as_ref().map_or(VOLUMETRIC_INTENSITY_DEFAULT, |volumetric| volumetric.intensity)
    }
}

/// Sol, lua e estrelas (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sun {
    pub intensity: f64,
    pub moon_intensity: f64,
    pub moon_size: f64,
    pub star_brightness: f64,
    /// Escala artística do disco solar visível (1..=8, aditivo; ausente = 1,0).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_size: Option<f64>,
}

impl Default for Sun {
    fn default() -> Self {
        Self {
            intensity: 1.0,
            moon_intensity: 1.0,
            moon_size: 1.0,
            star_brightness: 1.0,
            sun_size: None,
        }
    }
}

impl Sun {
    /// Fator efetivo de escala artística do disco solar visível (`1.0` = tamanho real).
    #[must_use]
    pub fn effective_sun_size(&self) -> f64 {
        self.sun_size.unwrap_or(1.0).clamp(1.0, 8.0)
    }

    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.sun.intensity", self.intensity, 0.0, 2.0, push);
        range("atmosphere.sun.moonIntensity", self.moon_intensity, 0.0, 2.0, push);
        range("atmosphere.sun.moonSize", self.moon_size, 0.5, 8.0, push);
        range("atmosphere.sun.starBrightness", self.star_brightness, 0.0, 3.0, push);
        if let Some(sun_size) = self.sun_size {
            range("atmosphere.sun.sunSize", sun_size, 1.0, 8.0, push);
        }
    }
}

/// Nuvens (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clouds {
    /// Clima automático (W28-N5). Aditivo: ausente/false preserva o `settingsHash` anterior; ligado,
    /// `density`/`variety`/`cirrus` viram a base que hora, data e latitude modulam.
    #[serde(default, skip_serializing_if = "is_false")]
    pub auto: bool,
    pub density: f64,
    pub variety: f64,
    pub cirrus: f64,
    #[serde(deserialize_with = "de_u32")]
    pub contrails: u32,
    pub base_height: f64,
    pub thickness: f64,
    pub offset_x: f64,
    pub offset_z: f64,
    /// Estilo do céu (0.2.9, aditivo): `"layered"` liga o céu em camadas (cúmulos, altocúmulos e cirros com
    /// iluminação física); ausente = o céu de sempre. Não entra no JSON canônico quando ausente.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    /// Quantidade de altocúmulos (0..1) do céu em camadas (0.2.9, aditivo); ausente = 0.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub altocumulus: Option<f64>,
    /// Predefinição de céu escolhida no painel (0.2.9, aditivo; informativo): `clear`, `few`, `partly`,
    /// `overcast` ou `cirrus`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    /// Névoa do céu em camadas (0.2.9, aditivo, 0..1): 0 = dia muito limpo, 0,5 = a névoa de sempre, 1 = denso.
    /// Ausente = [`LAYERED_HAZE_DEFAULT`] no céu em camadas; no céu de sempre não tem efeito.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub haze: Option<f64>,
    /// Realce do céu em camadas (0.2.9, aditivo, 0..1): saturação e contraste aplicados só ao céu visto
    /// (não à luz da cena). Ausente = [`LAYERED_SKY_BOOST_DEFAULT`] no céu em camadas.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sky_boost: Option<f64>,
    /// Mistura de regimes e nuvens finas/esfumaçadas (aditivo, 0..1): `0` reproduz o céu legado
    /// bit a bit; ausente usa [`DEFAULT_CLOUD_WISPINESS`] modulado por `variety`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wispiness: Option<f64>,
}

/// Névoa padrão do céu em camadas (dia limpo; o céu de sempre equivale a 0,5).
pub const LAYERED_HAZE_DEFAULT: f64 = 0.2;
/// Realce padrão do céu em camadas.
pub const LAYERED_SKY_BOOST_DEFAULT: f64 = 0.3;
/// Intensidade padrão da mistura de nuvens volumosas e nuvens finas/esfumaçadas.
pub const DEFAULT_CLOUD_WISPINESS: f64 = 0.6;

/// Calcula a intensidade efetiva de variedade/translucidez em `[0, 1]`.
/// Com `effective_variety == 0` ou `wispiness_override == Some(0)`, retorna exatamente `0.0`
/// (reproduzindo o céu legado bit a bit).
#[must_use]
pub fn effective_wispiness_value(effective_variety: f32, wispiness_override: Option<f32>) -> f32 {
    let v = effective_variety.clamp(0.0, 1.0);
    if v <= 0.0 {
        return 0.0;
    }
    let base = wispiness_override.unwrap_or(DEFAULT_CLOUD_WISPINESS as f32).clamp(0.0, 1.0);
    if base <= 0.0 {
        return 0.0;
    }
    let gate = (v / 0.25).clamp(0.0, 1.0);
    let smooth = gate * gate * (3.0 - 2.0 * gate);
    (base * smooth).clamp(0.0, 1.0)
}

/// Valores aceitos em `atmosphere.clouds.style`.
pub const CLOUD_STYLES: [&str; 1] = ["layered"];
/// Valores aceitos em `atmosphere.clouds.preset`.
pub const CLOUD_PRESETS: [&str; 5] = ["clear", "few", "partly", "overcast", "cirrus"];

impl Clouds {
    /// Céu em camadas ligado (0.2.9)?
    #[must_use]
    pub fn is_layered(&self) -> bool {
        self.style.as_deref() == Some("layered")
    }

    /// Altocúmulos efetivos (0 com o campo ausente).
    #[must_use]
    pub fn altocumulus_amount(&self) -> f64 {
        self.altocumulus.unwrap_or(0.0).clamp(0.0, 1.0)
    }

    /// Névoa efetiva: 0,5 (a de sempre) fora do céu em camadas; no céu em camadas o campo ou o padrão limpo.
    #[must_use]
    pub fn haze_amount(&self) -> f64 {
        if self.is_layered() {
            self.haze.unwrap_or(LAYERED_HAZE_DEFAULT).clamp(0.0, 1.0)
        } else {
            0.5
        }
    }

    /// Realce efetivo do céu: 0 fora do céu em camadas.
    #[must_use]
    pub fn sky_boost_amount(&self) -> f64 {
        if self.is_layered() {
            self.sky_boost.unwrap_or(LAYERED_SKY_BOOST_DEFAULT).clamp(0.0, 1.0)
        } else {
            0.0
        }
    }

    /// Intensidade efetiva do campo multi-regime e nuvens finas/esfumaçadas em `[0, 1]`.
    #[must_use]
    pub fn effective_wispiness(&self, effective_variety: f32) -> f32 {
        effective_wispiness_value(effective_variety, self.wispiness.map(|v| v as f32))
    }
}

impl Default for Clouds {
    fn default() -> Self {
        Self {
            auto: false,
            density: 0.4,
            variety: 0.5,
            cirrus: 0.3,
            contrails: 0,
            base_height: 1200.0,
            thickness: 800.0,
            offset_x: 0.0,
            offset_z: 0.0,
            style: None,
            altocumulus: None,
            preset: None,
            haze: None,
            sky_boost: None,
            wispiness: None,
        }
    }
}

impl Clouds {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.clouds.density", self.density, 0.0, 1.0, push);
        range("atmosphere.clouds.variety", self.variety, 0.0, 1.0, push);
        range("atmosphere.clouds.cirrus", self.cirrus, 0.0, 1.0, push);
        if self.contrails > 8 {
            push("atmosphere.clouds.contrails", format!("contrails = {} fora de [0, 8]", self.contrails));
        }
        range("atmosphere.clouds.baseHeight", self.base_height, 200.0, 5000.0, push);
        range("atmosphere.clouds.thickness", self.thickness, 100.0, 3000.0, push);
        range("atmosphere.clouds.offsetX", self.offset_x, -20_000.0, 20_000.0, push);
        range("atmosphere.clouds.offsetZ", self.offset_z, -20_000.0, 20_000.0, push);
        if let Some(style) = &self.style {
            if !CLOUD_STYLES.contains(&style.as_str()) {
                push("atmosphere.clouds.style", format!("style = {style:?} fora de {CLOUD_STYLES:?}"));
            }
        }
        if let Some(alto) = self.altocumulus {
            range("atmosphere.clouds.altocumulus", alto, 0.0, 1.0, push);
        }
        if let Some(preset) = &self.preset {
            if !CLOUD_PRESETS.contains(&preset.as_str()) {
                push("atmosphere.clouds.preset", format!("preset = {preset:?} fora de {CLOUD_PRESETS:?}"));
            }
        }
        if let Some(haze) = self.haze {
            range("atmosphere.clouds.haze", haze, 0.0, 1.0, push);
        }
        if let Some(boost) = self.sky_boost {
            range("atmosphere.clouds.skyBoost", boost, 0.0, 1.0, push);
        }
        if let Some(wispiness) = self.wispiness {
            range("atmosphere.clouds.wispiness", wispiness, 0.0, 1.0, push);
        }
    }
}

/// Vento (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wind {
    pub strength: f64,
    pub direction: f64,
}

impl Default for Wind {
    fn default() -> Self {
        Self { strength: 0.3, direction: 0.0 }
    }
}

impl Wind {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.wind.strength", self.strength, 0.0, 1.0, push);
        range("atmosphere.wind.direction", self.direction, 0.0, 360.0, push);
    }
}

/// Névoa (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Fog {
    pub density: f64,
    pub height: f64,
    #[serde(deserialize_with = "de_u32")]
    pub steps: u32,
}

impl Default for Fog {
    fn default() -> Self {
        Self {
            density: 0.0,
            height: 50.0,
            steps: 0,
        }
    }
}

impl Fog {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.fog.density", self.density, 0.0, 1.0, push);
        range("atmosphere.fog.height", self.height, 1.0, 500.0, push);
        if self.steps != 0 && !(8..=96).contains(&self.steps) {
            push("atmosphere.fog.steps", format!("steps = {} deve ser 0 (auto) ou 8…96", self.steps));
        }
    }
}

/// Modo do céu (`SCHEMAS §1.1`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SkyMode {
    #[default]
    Cubemap,
    Screen,
    Hq,
}

impl SkyMode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Cubemap => "cubemap",
            Self::Screen => "screen",
            Self::Hq => "hq",
        }
    }
}

/// Placa de horizonte (`SCHEMAS §1.1`, os 8 assets do inventário + `off`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum HorizonPlate {
    #[default]
    #[serde(rename = "off")]
    Off,
    #[serde(rename = "white")]
    White,
    #[serde(rename = "desert")]
    Desert,
    #[serde(rename = "forest")]
    Forest,
    #[serde(rename = "mountains")]
    Mountains,
    #[serde(rename = "site")]
    Site,
    #[serde(rename = "town")]
    Town,
    #[serde(rename = "urban")]
    Urban,
    #[serde(rename = "whiteGround")]
    WhiteGround,
}

impl HorizonPlate {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::White => "white",
            Self::Desert => "desert",
            Self::Forest => "forest",
            Self::Mountains => "mountains",
            Self::Site => "site",
            Self::Town => "town",
            Self::Urban => "urban",
            Self::WhiteGround => "whiteGround",
        }
    }
}

/// Céu e skybox (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sky {
    pub mode: SkyMode,
    pub update_interval: f64,
    pub horizon_plate: HorizonPlate,
    pub horizon_rotation: f64,
    pub skybox: Skybox,
}

impl Default for Sky {
    fn default() -> Self {
        Self {
            mode: SkyMode::Cubemap,
            update_interval: 0.1,
            horizon_plate: HorizonPlate::Off,
            horizon_rotation: 0.0,
            skybox: Skybox::default(),
        }
    }
}

impl Sky {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.sky.updateInterval", self.update_interval, 0.0, 2.0, push);
        range("atmosphere.sky.horizonRotation", self.horizon_rotation, 0.0, 1.0, push);
        range("atmosphere.sky.skybox.rotation", self.skybox.rotation, 0.0, 360.0, push);
        range("atmosphere.sky.skybox.brightness", self.skybox.brightness, 0.0, 2.0, push);
        if let Some(file) = &self.skybox.file {
            let lower = file.to_ascii_lowercase();
            if !(lower.ends_with(".hdr") || lower.ends_with(".exr")) {
                push("atmosphere.sky.skybox.file", format!("file = {file:?} deve ser .hdr ou .exr"));
            }
        }
    }
}

/// Skybox (`SCHEMAS §1.1`); `file` nulo = procedural.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Skybox {
    pub file: Option<String>,
    pub rotation: f64,
    pub brightness: f64,
    pub sun_from_brightest: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub use_as_lighting: Option<bool>,
    /// Desenha a imagem como fundo (0.3.0, aditivo). `None` = `true`; `false` = fundo liso neutro.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_background: Option<bool>,
}

impl Default for Skybox {
    fn default() -> Self {
        Self {
            file: None,
            rotation: 0.0,
            brightness: 1.0,
            sun_from_brightest: true,
            use_as_lighting: None,
            show_background: None,
        }
    }
}

impl Skybox {
    /// `true` quando o mapa 360 também ilumina a cena (`useAsLighting` ausente = ligado).
    #[must_use]
    pub const fn use_as_lighting_enabled(&self) -> bool {
        match self.use_as_lighting {
            Some(v) => v,
            None => true,
        }
    }

    /// `true` quando a imagem aparece como fundo (`showBackground` ausente = ligado).
    #[must_use]
    pub const fn show_background_enabled(&self) -> bool {
        match self.show_background {
            Some(v) => v,
            None => true,
        }
    }
}

/// Modo da exposição automática (ficha W52).
///
/// Aditivo ao antigo `auto`: ausente no fio = o legado (`auto` liga/desliga). `Interior` mantém a
/// medição automática com viés de +1 EV e teto de compensação menor; `Manual` desliga o passe.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExposureMode {
    Auto,
    Interior,
    Manual,
}

impl ExposureMode {
    /// `true` para os modos que medem a cena (auto e interior).
    #[must_use]
    pub fn is_auto(self) -> bool {
        !matches!(self, Self::Manual)
    }
}

/// Exposição (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Exposure {
    pub auto: bool,
    pub target: f64,
    pub ev: f64,
    pub adaptation_speed: f64,
    /// Modo da exposição (ficha W52). Aditivo: ausente = derivado do legado `auto`, então o JSON
    /// canônico — e o `settingsHash` — dos projetos antigos não muda.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ExposureMode>,
}

impl Default for Exposure {
    fn default() -> Self {
        Self {
            auto: true,
            target: 0.18,
            ev: 0.0,
            adaptation_speed: 2.0,
            mode: None,
        }
    }
}

impl Exposure {
    /// Modo efetivo: o campo aditivo quando presente; senão o legado `auto` (ficha W52).
    #[must_use]
    pub fn effective_mode(&self) -> ExposureMode {
        self.mode.unwrap_or(if self.auto { ExposureMode::Auto } else { ExposureMode::Manual })
    }

    /// `true` enquanto a auto-exposição mede o frame (auto ou interior).
    #[must_use]
    pub fn is_auto(&self) -> bool {
        self.effective_mode().is_auto()
    }

    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.exposure.target", self.target, 0.05, 0.95, push);
        range("atmosphere.exposure.ev", self.ev, -18.0, 10.0, push);
        range("atmosphere.exposure.adaptationSpeed", self.adaptation_speed, 0.1, 10.0, push);
        if let Some(mode) = self.mode {
            if mode.is_auto() != self.auto {
                push("atmosphere.exposure.mode", format!("mode = {mode:?} exige auto = {}", mode.is_auto()));
            }
        }
    }
}

/// Grade de cor (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Grade {
    pub auto_contrast: bool,
    pub saturation: f64,
    pub color_temperature: f64,
    pub color_temperature_strength: f64,
    pub vignette: f64,
    pub bloom: f64,
    /// Campo legado, gravado e validado mas NÃO lido pelo render: o controle vivo
    /// do reflexo de lente é `photo.lens_flare` (o padrão 0.1 daqui mudaria todos
    /// os projetos antigos se passasse a valer). Mantido por compatibilidade.
    pub lens_flare: f64,
    pub chromatic_aberration: f64,
    /// Aparência perceptual noturna (padrão ligada quando ausente).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub night_look: Option<bool>,
}

impl Default for Grade {
    fn default() -> Self {
        Self {
            auto_contrast: false,
            saturation: 1.0,
            color_temperature: 6500.0,
            color_temperature_strength: 0.0,
            vignette: 0.0,
            bloom: 0.1,
            lens_flare: 0.1,
            chromatic_aberration: 0.0,
            night_look: None,
        }
    }
}

impl Grade {
    /// Aparência noturna efetiva (padrão ligada).
    #[must_use]
    pub fn effective_night_look(&self) -> bool {
        self.night_look.unwrap_or(true)
    }
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.grade.saturation", self.saturation, 0.0, 2.0, push);
        range("atmosphere.grade.colorTemperature", self.color_temperature, 2000.0, 12_000.0, push);
        range("atmosphere.grade.colorTemperatureStrength", self.color_temperature_strength, 0.0, 1.0, push);
        range("atmosphere.grade.vignette", self.vignette, 0.0, 1.0, push);
        range("atmosphere.grade.bloom", self.bloom, 0.0, 1.0, push);
        range("atmosphere.grade.lensFlare", self.lens_flare, 0.0, 1.0, push);
        range("atmosphere.grade.chromaticAberration", self.chromatic_aberration, 0.0, 1.0, push);
    }
}

/// Preset de prévia (`draft | balanced | high`, R2 — `medium` não é valor de prévia).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PreviewQuality {
    Draft,
    #[default]
    Balanced,
    High,
}

/// Preset de projeto (`draft | medium | high | ultra`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QualityLevel {
    Draft,
    Medium,
    #[default]
    High,
    Ultra,
}

/// Preset de captura (`draft | medium | high | ultra | capture`); `capture` ≠ `ultra`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CaptureQuality {
    Draft,
    Medium,
    High,
    Ultra,
    #[default]
    Capture,
}

/// Resolução de textura (`auto | 2k | 4k | 8k`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextureQuality {
    #[default]
    #[serde(rename = "auto")]
    Auto,
    #[serde(rename = "2k")]
    K2,
    #[serde(rename = "4k")]
    K4,
    #[serde(rename = "8k")]
    K8,
}

impl TextureQuality {
    /// Lado efetivo da textura para o preset; `auto` = sem teto próprio.
    #[must_use]
    pub const fn max_side(self) -> Option<u32> {
        match self {
            Self::Auto => None,
            Self::K2 => Some(2_048),
            Self::K4 => Some(4_096),
            Self::K8 => Some(8_192),
        }
    }
}

/// Raio de fábrica do chanfro de arestas (ficha W69), em mm: ao ligar o efeito sem passar raio.
// spec: ficha W69 §Configuração — padrão de 5 mm para o chanfro fino de móvel/parede.
pub const EDGES_RADIUS_MM_DEFAULT: f64 = 5.0;
/// Teto do raio do chanfro (ficha W69): 30 mm; sem clamp, valor fora da faixa é `invalid_settings`.
// spec: ficha W69 §Configuração — faixa `0…30` mm.
pub const EDGES_RADIUS_MM_MAX: f64 = 30.0;

/// Arestas arredondadas no shader (ficha W69). Aditivo: ausente = desligado e JSON canônico (logo
/// o `settingsHash`) idêntico ao de antes do campo existir.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgesSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "de_edges_radius_mm_default")]
    pub radius_mm: f64,
}

const fn de_edges_radius_mm_default() -> f64 {
    EDGES_RADIUS_MM_DEFAULT
}

impl Default for EdgesSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            radius_mm: EDGES_RADIUS_MM_DEFAULT,
        }
    }
}

impl EdgesSettings {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("quality.edges.radiusMm", self.radius_mm, 0.0, EDGES_RADIUS_MM_MAX, push);
    }
}

/// Teto do refino progressivo em repouso (`G-repouso` / `G-pathtrace`): até prévia cheia, alto,
/// captura raster ou traçado progressivo (path tracing GPU).
// fonte: ficha G-repouso + G-pathtrace — quatro patamares no painel Render › Qualidade (`preview | high | capture | pathtrace`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IdleRefinementLevel {
    Preview,
    High,
    #[default]
    Capture,
    Pathtrace,
}

/// Ajuste do refino em repouso (`quality.idleRefinement`, ficha G-repouso).
///
/// Aditivo: ausente no arquivo/fio mantém o padrão (ligado até `capture`) sem alterar o hash antigo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdleRefinementSettings {
    #[serde(default = "de_idle_refinement_enabled_default")]
    pub enabled: bool,
    #[serde(default)]
    pub max_level: IdleRefinementLevel,
}

const fn de_idle_refinement_enabled_default() -> bool {
    true
}

impl Default for IdleRefinementSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            max_level: IdleRefinementLevel::Capture,
        }
    }
}

/// Força padrão da nitidez adaptativa (ficha W76), em `0…1`.
// spec: ficha W76 §Configuração — força padrão 0,4 no subgrupo "Nitidez".
pub const SHARPNESS_STRENGTH_DEFAULT: f64 = 0.4;
/// Teto da força da nitidez adaptativa (ficha W76): 1 = força cheia do CAS.
// spec: ficha W76 §Configuração — faixa `0…1`.
pub const SHARPNESS_STRENGTH_MAX: f64 = 1.0;

/// Nitidez adaptativa depois do TAA (ficha W76). Aditiva: ausente = **ligada** com a força padrão
/// (a prévia de hoje sai mais nítida) e o JSON canônico antigo preservado, sem o bloco.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharpnessSettings {
    #[serde(default = "de_sharpness_enabled_default")]
    pub enabled: bool,
    #[serde(default = "de_sharpness_strength_default")]
    pub strength: f64,
}

const fn de_sharpness_enabled_default() -> bool {
    true
}

const fn de_sharpness_strength_default() -> f64 {
    SHARPNESS_STRENGTH_DEFAULT
}

impl Default for SharpnessSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            strength: SHARPNESS_STRENGTH_DEFAULT,
        }
    }
}

/// Escala mínima de renderização em movimento (% por eixo).
// spec: ficha G-upscale (2026-11-28) — faixa 50..=100 %.
pub const MOVING_RENDER_SCALE_MIN: u32 = 50;
/// Escala máxima de renderização em movimento (% por eixo).
// spec: ficha G-upscale (2026-11-28) — 100 % = resolução nativa sem upscale.
pub const MOVING_RENDER_SCALE_MAX: u32 = 100;
/// Escala padrão de renderização em movimento (% por eixo).
// fonte: medição de 2026-12-28 na RX 580 — 50 % leva o atraso do gesto de 142 para 59 ms (transporte do quadro até a tela).
pub const MOVING_RENDER_SCALE_DEFAULT: u32 = 50;
impl SharpnessSettings {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("quality.sharpness.strength", self.strength, 0.0, SHARPNESS_STRENGTH_MAX, push);
    }
}

/// Qualidade (`SCHEMAS §1.1`). `preview`/`temporalAA`/`maxFps` são de sessão; o resto do projeto.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quality {
    pub preview: PreviewQuality,
    pub atmosphere: QualityLevel,
    pub shadows: QualityLevel,
    pub textures: TextureQuality,
    pub capture: CaptureQuality,
    pub denoise: bool,
    /// No fio é `temporalAA` (AA maiúsculo), fora do `camelCase` mecânico de `temporal_aa`.
    #[serde(rename = "temporalAA")]
    pub temporal_aa: bool,
    #[serde(deserialize_with = "de_u32")]
    pub max_fps: u32,
    /// Arestas arredondadas (ficha W69): aditivo, ausente = desligado e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edges: Option<EdgesSettings>,
    /// Refino em repouso (ficha G-repouso): aditivo, ausente = ligado até `capture` e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idle_refinement: Option<IdleRefinementSettings>,
    /// Escala interna de renderização em movimento (`50..=100 %`, padrão `50 %`; aditivo `G-upscale`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moving_render_scale: Option<u32>,
    /// Nitidez adaptativa depois do TAA (ficha W76): aditiva, ausente = ligada com força 0,4 e
    /// hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sharpness: Option<SharpnessSettings>,
    /// Remoção de ruído com IA opcional (Intel OIDN, G-ia-denoise): aditivo, ausente = ligado
    /// quando o componente opcional estiver instalado (fallback silencioso se ausente).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ai_denoise: Option<bool>,
    /// Escolha manual do nível da máquina (`auto|basico|medio|alto|referencia`, aditivo FP-30);
    /// ausente = `auto` e preserva o `settingsHash` existente.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine_level: Option<crate::niveis::EscolhaNivelMaquina>,
    /// Névoa na prévia (aditivo, de sessão): `false` desliga a névoa/raios de sol só na prévia interativa; a
    /// captura segue a cena. Ausente = ligada e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preview_fog: Option<bool>,
}

impl Default for Quality {
    fn default() -> Self {
        Self {
            preview: PreviewQuality::Balanced,
            atmosphere: QualityLevel::High,
            shadows: QualityLevel::High,
            textures: TextureQuality::Auto,
            capture: CaptureQuality::Capture,
            denoise: false,
            temporal_aa: true,
            max_fps: 60,
            edges: None,
            idle_refinement: None,
            moving_render_scale: None,
            sharpness: None,
            ai_denoise: None,
            machine_level: None,
            preview_fog: None,
        }
    }
}

impl Quality {
    /// Névoa na prévia interativa (ausente = ligada). Não vale para a captura.
    #[must_use]
    pub fn preview_fog_enabled(&self) -> bool {
        self.preview_fog.unwrap_or(true)
    }

    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        if !matches!(self.max_fps, 0 | 30 | 60) {
            push("quality.maxFps", format!("maxFps = {} deve ser 0, 30 ou 60", self.max_fps));
        }
        if self.denoise {
            push("quality.denoise", "denoise = true é feature não anunciada na v1 (sempre false)".to_owned());
        }
        if let Some(edges) = &self.edges {
            edges.validate(push);
        }
        if let Some(scale) = self.moving_render_scale {
            if !(MOVING_RENDER_SCALE_MIN..=MOVING_RENDER_SCALE_MAX).contains(&scale) {
                push(
                    "quality.movingRenderScale",
                    format!("movingRenderScale = {scale} fora de {MOVING_RENDER_SCALE_MIN}..={MOVING_RENDER_SCALE_MAX}"),
                );
            }
        }
        if let Some(sharpness) = &self.sharpness {
            sharpness.validate(push);
        }
    }

    /// Arestas arredondadas ligadas? Ausente no projeto/fio = desligado (imagem de hoje).
    #[must_use]
    pub fn edges_enabled(&self) -> bool {
        self.edges.as_ref().is_some_and(|edges| edges.enabled)
    }

    /// Raio efetivo do chanfro em mm; ausente = o padrão de 5 mm (só vale quando ligado).
    #[must_use]
    pub fn edges_radius_mm(&self) -> f64 {
        self.edges.as_ref().map_or(EDGES_RADIUS_MM_DEFAULT, |edges| edges.radius_mm)
    }

    /// Refino em repouso ativo? Ausente no projeto/fio = ligado por padrão (ficha G-repouso).
    #[must_use]
    pub fn idle_refinement_enabled(&self) -> bool {
        self.idle_refinement.as_ref().is_none_or(|refinement| refinement.enabled)
    }

    /// Patamar máximo do refino em repouso; ausente = `Capture` (ficha G-repouso).
    #[must_use]
    pub fn idle_refinement_max_level(&self) -> IdleRefinementLevel {
        self.idle_refinement
            .as_ref()
            .map_or(IdleRefinementLevel::Capture, |refinement| refinement.max_level)
    }

    /// Traceador de caminhos GPU ativo como etapa final/captura (`G-pathtrace`)?
    #[must_use]
    pub fn pathtrace_enabled(&self) -> bool {
        self.idle_refinement_enabled() && self.idle_refinement_max_level() == IdleRefinementLevel::Pathtrace
    }

    /// Escala interna de renderização em movimento (`50..=100 %`; ausente = `50 %`).
    #[must_use]
    pub fn moving_render_scale_pct(&self) -> u32 {
        self.moving_render_scale
            .unwrap_or(MOVING_RENDER_SCALE_DEFAULT)
            .clamp(MOVING_RENDER_SCALE_MIN, MOVING_RENDER_SCALE_MAX)
    }

    /// Nitidez adaptativa ligada? Ausente no projeto/fio = **ligada** (padrão da W76).
    #[must_use]
    pub fn sharpness_enabled(&self) -> bool {
        self.sharpness.as_ref().is_none_or(|sharpness| sharpness.enabled)
    }

    /// Força efetiva da nitidez (`0…1`); ausente = o padrão de 0,4.
    #[must_use]
    pub fn sharpness_strength(&self) -> f64 {
        self.sharpness.as_ref().map_or(SHARPNESS_STRENGTH_DEFAULT, |sharpness| sharpness.strength)
    }

    /// Remoção de ruído com IA habilitada? Ausente no projeto/fio = ligada quando instalada.
    #[must_use]
    pub fn ai_denoise_enabled(&self) -> bool {
        self.ai_denoise.unwrap_or(true)
    }

    /// Escolha manual do nível da máquina (`auto` quando ausente no fio/settings, FP-30).
    #[must_use]
    pub const fn machine_level_choice(&self) -> crate::niveis::EscolhaNivelMaquina {
        match self.machine_level {
            Some(choice) => choice,
            None => crate::niveis::EscolhaNivelMaquina::Auto,
        }
    }
}

/// Sombras (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shadows {
    pub enabled: bool,
    pub quality: QualityLevel,
    pub sharpness: f64,
    pub cloud_shadow: bool,
}

impl Default for Shadows {
    fn default() -> Self {
        Self {
            enabled: true,
            quality: QualityLevel::High,
            sharpness: 0.5,
            cloud_shadow: true,
        }
    }
}

impl Shadows {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("shadows.sharpness", self.sharpness, 0.0, 1.0, push);
    }
}

/// Modo do piso (`project | plane | none`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GroundMode {
    #[default]
    Project,
    Plane,
    None,
}

/// Piso (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ground {
    pub mode: GroundMode,
    pub color: String,
    pub roughness: f64,
}

impl Default for Ground {
    fn default() -> Self {
        Self {
            mode: GroundMode::Project,
            color: "#9d9c96".to_owned(),
            roughness: 0.95,
        }
    }
}

impl Ground {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        if !is_hex_color(&self.color) {
            push("ground.color", format!("color = {:?} não é #rrggbb", self.color));
        }
        range("ground.roughness", self.roughness, 0.0, 1.0, push);
    }
}

/// `#rrggbb` sRGB (`CONTRATO-CENA §7.3`): fora disso é erro, não adivinhação.
#[must_use]
pub fn is_hex_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

/// `YYYY-MM-DD` válida o suficiente para recusar lixo (`SCHEMAS §1.1`).
#[must_use]
pub fn is_valid_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    if !bytes.iter().all(|b| b.is_ascii_digit() || *b == b'-') {
        return false;
    }
    let year = value[0..4].parse::<u32>();
    let month = value[5..7].parse::<u32>();
    let day = value[8..10].parse::<u32>();
    matches!((year, month, day), (Ok(0..=9999), Ok(1..=12), Ok(1..=31)))
}

/// Amostras de still válidas (W35a): `0` (auto) ou inteiro de `1` a `65 536`.
// spec: ficha W35a (2026-11-26) — 1..=65 536; `0` continua auto e aceita o enum antigo.
#[must_use]
pub fn is_valid_samples(samples: u32) -> bool {
    samples <= MAX_OUTPUT_SAMPLES
}

/// Limite de lado da saída por backend (`SCHEMAS §2.3`).
#[must_use]
pub const fn output_max_side(web: bool) -> u32 {
    if web {
        OUTPUT_MAX_SIDE_WEB
    } else {
        OUTPUT_MAX_SIDE_DESKTOP
    }
}

// ---------------------------------------------------------------------------
// Inteiros tolerantes na borda: o TS não distingue `1` de `1.0`.
// ---------------------------------------------------------------------------

struct IntegerVisitor;

impl Visitor<'_> for IntegerVisitor {
    type Value = f64;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("um número inteiro (o TS pode enviar 1.0)")
    }

    fn visit_u64<E: de::Error>(self, value: u64) -> Result<Self::Value, E> {
        Ok(value as f64)
    }

    fn visit_i64<E: de::Error>(self, value: i64) -> Result<Self::Value, E> {
        Ok(value as f64)
    }

    fn visit_f64<E: de::Error>(self, value: f64) -> Result<Self::Value, E> {
        Ok(value)
    }
}

fn de_integral<'de, D: Deserializer<'de>>(deserializer: D) -> Result<f64, D::Error> {
    let value = deserializer.deserialize_any(IntegerVisitor)?;
    if !value.is_finite() || value.fract() != 0.0 {
        return Err(de::Error::custom(format!("{value} não é inteiro")));
    }
    Ok(value)
}

fn de_u32<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u32, D::Error> {
    let value = de_integral(deserializer)?;
    if !(0.0..=f64::from(u32::MAX)).contains(&value) {
        return Err(de::Error::custom(format!("{value} fora de u32")));
    }
    Ok(value as u32)
}

fn de_i32<'de, D: Deserializer<'de>>(deserializer: D) -> Result<i32, D::Error> {
    let value = de_integral(deserializer)?;
    if !(f64::from(i32::MIN)..=f64::from(i32::MAX)).contains(&value) {
        return Err(de::Error::custom(format!("{value} fora de i32")));
    }
    Ok(value as i32)
}

// ---------------------------------------------------------------------------
// Testes da lente (rodam em `cargo test -p render-core --lib`)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// `settings.default.json` **sem** `lens`: o vetor de ouro do hash anterior ao campo.
    const LEGACY_JSON: &str = include_str!("../../../../docs/render/fixtures/settings.default.json");
    /// BLAKE3 do JSON canônico da fixture sem `lens` (T-V1-007, imutável por ser aditivo).
    const LEGACY_HASH: &str = "blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7";
    /// Fixture com o objeto `lens` completo (campos fora dos defaults).
    const LENS_JSON: &str = include_str!("../../../../tests/render/contract/fixtures/settings.lens.json");

    fn legacy() -> RenderSettings {
        RenderSettings::from_json_str(LEGACY_JSON).expect("fixture sem lens decodifica")
    }

    #[test]
    fn sem_lens_e_desligado_e_preserva_o_hash_de_ouro() {
        let settings = legacy();
        assert_eq!(settings.lens, None, "campo ausente = DOF/motion blur desligados");
        assert_eq!(settings.settings_hash(), LEGACY_HASH, "settingsHash sem lens não muda");
        assert!(!settings.to_canonical_string().contains("\"lens\""), "ausente não entra no canônico");
        assert_eq!(settings.validate(), Vec::new());
    }

    #[test]
    fn lens_parcial_completa_com_os_defaults_do_spec() {
        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["lens"] = serde_json::json!({ "dofEnabled": true });
        let settings = RenderSettings::from_json_str(&value.to_string()).expect("lens parcial");
        let lens = settings.lens.clone().expect("lens presente");
        assert!(lens.dof_enabled);
        assert_eq!(lens.focus_distance, DEFAULT_FOCUS_DISTANCE_M);
        assert_eq!(lens.aperture, DEFAULT_APERTURE_F_NUMBER);
        assert_eq!(lens.motion_blur, 0.0);
        assert!(settings
            .to_canonical_string()
            .contains("\"lens\":{\"aperture\":5.6,\"dofEnabled\":true,\"focusDistance\":10,\"motionBlur\":0}"));
    }

    #[test]
    fn lens_completo_serializa_camel_case_e_hash_muda() {
        let settings = RenderSettings::from_json_str(LENS_JSON).expect("fixture com lens decodifica");
        let lens = settings.lens.as_ref().expect("lens presente");
        assert!(lens.dof_enabled);
        assert_eq!(lens.focus_distance, 4.25);
        assert_eq!(lens.aperture, 2.8);
        assert_eq!(lens.motion_blur, 0.35);
        let wire = settings.to_wire_value();
        assert_eq!(wire["lens"]["dofEnabled"], true);
        assert_eq!(wire["lens"]["focusDistance"], 4.25);
        assert_eq!(wire["lens"]["aperture"], 2.8);
        assert_eq!(wire["lens"]["motionBlur"], 0.35);
        assert!(wire["lens"].get("dof_enabled").is_none(), "o fio é camelCase");
        assert_ne!(settings.settings_hash(), LEGACY_HASH, "lens presente entra no hash");
        assert_eq!(settings.validate(), Vec::new());
    }

    #[test]
    fn lens_sem_faixa_e_recusado_sem_clamp() {
        let base = RenderSettings::from_json_str(LENS_JSON).expect("fixture");

        let mut low_aperture = base.clone();
        low_aperture.lens.as_mut().expect("lens").aperture = 0.95;
        let issues = low_aperture.validate();
        assert!(issues
            .iter()
            .any(|issue| issue.field == "lens.aperture" && issue.code == IssueCode::InvalidSettings));
        assert_eq!(low_aperture.lens.as_ref().expect("lens").aperture, 0.95, "não há clamp");

        let mut high_aperture = base.clone();
        high_aperture.lens.as_mut().expect("lens").aperture = 32.5;
        assert!(high_aperture.validate().iter().any(|issue| issue.field == "lens.aperture"));

        let mut near_focus = base.clone();
        near_focus.lens.as_mut().expect("lens").focus_distance = 0.05;
        assert!(near_focus.validate().iter().any(|issue| issue.field == "lens.focusDistance"));

        let mut far_focus = base.clone();
        far_focus.lens.as_mut().expect("lens").focus_distance = 1000.5;
        assert!(far_focus.validate().iter().any(|issue| issue.field == "lens.focusDistance"));

        let mut nan_focus = base.clone();
        nan_focus.lens.as_mut().expect("lens").focus_distance = f64::NAN;
        assert!(nan_focus.validate().iter().any(|issue| issue.field == "lens.focusDistance"));

        let mut blur = base.clone();
        blur.lens.as_mut().expect("lens").motion_blur = 1.5;
        assert!(blur.validate().iter().any(|issue| issue.field == "lens.motionBlur"));

        // Extremos aceitos: `0` = autofoco no centro, `0,1`/`1000` m, `1`/`32` f-number, `0`/`1` blur.
        let mut accepted = base.clone();
        {
            let lens = accepted.lens.as_mut().expect("lens");
            lens.focus_distance = 0.0;
            lens.aperture = APERTURE_MIN;
            lens.motion_blur = 0.0;
        }
        assert_eq!(accepted.validate(), Vec::new());
        {
            let lens = accepted.lens.as_mut().expect("lens");
            lens.focus_distance = FOCUS_DISTANCE_MIN_M;
            lens.aperture = APERTURE_MAX;
            lens.motion_blur = 1.0;
        }
        assert_eq!(accepted.validate(), Vec::new());
        accepted.lens.as_mut().expect("lens").focus_distance = FOCUS_DISTANCE_MAX_M;
        assert_eq!(accepted.validate(), Vec::new());
    }

    /// W28-N5: `atmosphere.clouds.auto` é aditivo; ausente/false não muda o hash de ouro e `true`
    /// entra no canônico de forma determinística.
    #[test]
    fn clima_automatico_e_aditivo_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert!(!settings.atmosphere.clouds.auto, "ausente = false");
        assert!(
            !settings.to_canonical_string().contains("\"clouds\":{\"auto\""),
            "ausente não entra no canônico"
        );
        assert_eq!(settings.settings_hash(), LEGACY_HASH);

        let mut explicit_false: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        explicit_false["atmosphere"]["clouds"]["auto"] = serde_json::json!(false);
        let explicit_false = RenderSettings::from_json_str(&explicit_false.to_string()).expect("auto false");
        assert!(!explicit_false.atmosphere.clouds.auto);
        assert_eq!(explicit_false.settings_hash(), LEGACY_HASH, "false explícito também não muda o hash");

        let mut auto: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        auto["atmosphere"]["clouds"]["auto"] = serde_json::json!(true);
        let auto = RenderSettings::from_json_str(&auto.to_string()).expect("auto true");
        assert!(auto.atmosphere.clouds.auto);
        assert_eq!(auto.validate(), Vec::new());
        assert!(auto.to_canonical_string().contains("\"clouds\":{\"auto\":true"), "true entra no canônico");
        assert_ne!(auto.settings_hash(), LEGACY_HASH, "ligar o clima muda o hash");
        let reparsed = RenderSettings::from_json_str(&auto.to_wire_value().to_string()).expect("round-trip");
        assert_eq!(reparsed, auto);
        assert_eq!(reparsed.settings_hash(), auto.settings_hash());
    }

    /// 0.2.9: `haze`/`skyBoost` são aditivos: ausentes não mudam o hash; o padrão limpo só vale no céu em
    /// camadas; fora dele a névoa é a de sempre (0,5) e o realce é 0; valores fora de 0..1 são recusados.
    #[test]
    fn nevoa_e_realce_do_ceu_sao_aditivos_e_so_valem_no_ceu_em_camadas() {
        let settings = legacy();
        assert_eq!(settings.settings_hash(), LEGACY_HASH);
        assert_eq!(settings.atmosphere.clouds.haze_amount(), 0.5);
        assert_eq!(settings.atmosphere.clouds.sky_boost_amount(), 0.0);
        for campo in ["haze", "skyBoost"] {
            assert!(!settings.to_canonical_string().contains(campo), "{campo} ausente não entra no canônico");
        }
        let mut json: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        json["atmosphere"]["clouds"]["haze"] = serde_json::json!(0.8);
        let sem_camadas = RenderSettings::from_json_str(&json.to_string()).expect("lê");
        assert_eq!(sem_camadas.atmosphere.clouds.haze_amount(), 0.5, "sem camadas a névoa é a de sempre");
        json["atmosphere"]["clouds"]["style"] = serde_json::json!("layered");
        let camadas = RenderSettings::from_json_str(&json.to_string()).expect("lê");
        assert_eq!(camadas.atmosphere.clouds.haze_amount(), 0.8);
        assert_eq!(camadas.atmosphere.clouds.sky_boost_amount(), LAYERED_SKY_BOOST_DEFAULT);
        assert!(camadas.to_canonical_string().contains("\"haze\":0.8"));
        let reparsed = RenderSettings::from_json_str(&camadas.to_wire_value().to_string()).expect("ida e volta");
        assert_eq!(reparsed, camadas);
        json["atmosphere"]["clouds"].as_object_mut().expect("objeto").remove("haze");
        let padrao = RenderSettings::from_json_str(&json.to_string()).expect("lê");
        assert_eq!(padrao.atmosphere.clouds.haze_amount(), LAYERED_HAZE_DEFAULT);
        json["atmosphere"]["clouds"]["haze"] = serde_json::json!(1.5);
        json["atmosphere"]["clouds"]["skyBoost"] = serde_json::json!(-0.1);
        let ruim = RenderSettings::from_json_str(&json.to_string()).expect("lê");
        let campos: Vec<String> = ruim.validate().into_iter().map(|issue| issue.field).collect();
        for campo in ["atmosphere.clouds.haze", "atmosphere.clouds.skyBoost"] {
            assert!(campos.iter().any(|f| f == campo), "{campo} deveria ser recusado: {campos:?}");
        }
    }

    /// 0.2.9: `style`/`altocumulus`/`preset` das nuvens são aditivos: ausentes não mudam o hash de ouro,
    /// presentes entram no canônico, fazem ida e volta e valores inválidos são recusados.
    #[test]
    fn ceu_em_camadas_e_aditivo_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert!(!settings.atmosphere.clouds.is_layered(), "ausente = céu de sempre");
        assert_eq!(settings.atmosphere.clouds.altocumulus_amount(), 0.0);
        assert_eq!(settings.settings_hash(), LEGACY_HASH);
        for campo in ["style", "altocumulus", "preset"] {
            assert!(!settings.to_canonical_string().contains(campo), "{campo} ausente não entra no canônico");
        }

        let mut json: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        json["atmosphere"]["clouds"]["style"] = serde_json::json!("layered");
        json["atmosphere"]["clouds"]["altocumulus"] = serde_json::json!(0.25);
        json["atmosphere"]["clouds"]["preset"] = serde_json::json!("partly");
        let layered = RenderSettings::from_json_str(&json.to_string()).expect("camadas");
        assert!(layered.atmosphere.clouds.is_layered());
        assert_eq!(layered.atmosphere.clouds.altocumulus_amount(), 0.25);
        assert_eq!(layered.validate(), Vec::new());
        assert_ne!(layered.settings_hash(), LEGACY_HASH, "ligar as camadas muda o hash");
        let reparsed = RenderSettings::from_json_str(&layered.to_wire_value().to_string()).expect("ida e volta");
        assert_eq!(reparsed, layered);

        json["atmosphere"]["clouds"]["style"] = serde_json::json!("fofo");
        json["atmosphere"]["clouds"]["altocumulus"] = serde_json::json!(1.5);
        json["atmosphere"]["clouds"]["preset"] = serde_json::json!("tempestade");
        let ruim = RenderSettings::from_json_str(&json.to_string()).expect("lê");
        let campos: Vec<String> = ruim.validate().into_iter().map(|issue| issue.field).collect();
        for campo in ["atmosphere.clouds.style", "atmosphere.clouds.altocumulus", "atmosphere.clouds.preset"] {
            assert!(campos.iter().any(|f| f == campo), "{campo} deveria ser recusado: {campos:?}");
        }
    }

    #[test]
    fn modo_de_exposicao_e_aditivo_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.atmosphere.exposure.mode, None, "ausente no fio");
        assert_eq!(settings.atmosphere.exposure.effective_mode(), ExposureMode::Auto);
        assert!(settings.atmosphere.exposure.is_auto());
        assert_eq!(settings.settings_hash(), LEGACY_HASH, "sem mode o hash de ouro não muda");
        assert!(
            settings.to_wire_value()["atmosphere"]["exposure"].get("mode").is_none(),
            "ausente não entra no canônico"
        );

        // Legado `auto = false` continua manual sem o campo novo.
        let mut manual = settings.clone();
        manual.atmosphere.exposure.auto = false;
        assert_eq!(manual.atmosphere.exposure.effective_mode(), ExposureMode::Manual);
        assert!(!manual.atmosphere.exposure.is_auto());
        assert!(
            manual.to_wire_value()["atmosphere"]["exposure"].get("mode").is_none(),
            "auto = false antigo não materializa mode"
        );
        assert_eq!(manual.validate(), Vec::new());

        // `interior` é aditivo, mede a cena e entra no canônico.
        let mut interior = settings;
        interior.atmosphere.exposure.mode = Some(ExposureMode::Interior);
        assert!(interior.atmosphere.exposure.is_auto());
        assert_eq!(interior.validate(), Vec::new());
        assert!(interior.to_canonical_string().contains("\"mode\":\"interior\""), "interior entra no canônico");
        assert_ne!(interior.settings_hash(), LEGACY_HASH, "interior muda o hash");
        let reparsed = RenderSettings::from_json_str(&interior.to_wire_value().to_string()).expect("round-trip");
        assert_eq!(reparsed.atmosphere.exposure.mode, Some(ExposureMode::Interior));

        // `mode = interior` com `auto = false` é contraditório e é recusado sem clamp.
        let mut contradictory = RenderSettings::from_json_str(LEGACY_JSON).expect("fixture");
        contradictory.atmosphere.exposure.auto = false;
        contradictory.atmosphere.exposure.mode = Some(ExposureMode::Interior);
        assert!(contradictory.validate().iter().any(|issue| issue.field == "atmosphere.exposure.mode"));
    }

    #[test]
    fn nevoa_na_previa_e_aditiva_e_ausente_fica_ligada() {
        let mut settings = RenderSettings::default();
        assert!(settings.quality.preview_fog_enabled());
        let fio = serde_json::to_value(&settings).expect("serializa");
        assert!(fio["quality"].get("previewFog").is_none(), "ausente não entra no fio nem no hash");
        settings.quality.preview_fog = Some(false);
        let fio = serde_json::to_value(&settings).expect("serializa");
        assert_eq!(fio["quality"]["previewFog"], false);
        let volta: RenderSettings = serde_json::from_value(fio).expect("lê");
        assert!(!volta.quality.preview_fog_enabled());
        assert!(volta.atmosphere.volumetric_enabled(), "a névoa da cena (captura) não muda");
    }

    /// W59: `atmosphere.volumetric` é aditivo; ausente = ligado com intensidade 0,5 (densidade
    /// padrão da W58) e o hash de ouro continua o mesmo.
    #[test]
    fn volumetrico_e_aditivo_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.atmosphere.volumetric, None, "ausente no fio");
        assert!(settings.atmosphere.volumetric_enabled(), "ausente = ligado");
        assert_eq!(settings.atmosphere.volumetric_intensity(), 0.5, "ausente = densidade padrão");
        assert_eq!(settings.settings_hash(), LEGACY_HASH, "sem volumetric o hash de ouro não muda");
        assert!(!settings.to_canonical_string().contains("\"volumetric\""), "ausente não entra no canônico");
        assert_eq!(settings.validate(), Vec::new());

        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["atmosphere"]["volumetric"] = serde_json::json!({ "enabled": true, "intensity": 0.25 });
        let quarter = RenderSettings::from_json_str(&value.to_string()).expect("volumetric presente");
        let volumetric = quarter.atmosphere.volumetric.clone().expect("bloco presente");
        assert!(volumetric.enabled);
        assert_eq!(volumetric.intensity, 0.25);
        assert_eq!(quarter.validate(), Vec::new());
        assert!(quarter.to_canonical_string().contains("\"volumetric\":{\"enabled\":true,\"intensity\":0.25}"));
        assert_ne!(quarter.settings_hash(), LEGACY_HASH, "volumetric presente muda o hash");

        // Objeto presente sem campos usa os defaults do schema (mesmo comportamento da W58).
        let mut partial: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        partial["atmosphere"]["volumetric"] = serde_json::json!({});
        let partial = RenderSettings::from_json_str(&partial.to_string()).expect("bloco vazio");
        assert!(partial.atmosphere.volumetric_enabled());
        assert_eq!(partial.atmosphere.volumetric_intensity(), 0.5);
        assert_eq!(partial.validate(), Vec::new());

        // `intensity = 0` é válido e desliga o passe no serviço; 1,5 é recusado sem clamp.
        let mut zero: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        zero["atmosphere"]["volumetric"] = serde_json::json!({ "enabled": true, "intensity": 0.0 });
        let zero = RenderSettings::from_json_str(&zero.to_string()).expect("intensity 0");
        assert_eq!(zero.atmosphere.volumetric_intensity(), 0.0);
        assert_eq!(zero.validate(), Vec::new());

        let mut out_of_range: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        out_of_range["atmosphere"]["volumetric"] = serde_json::json!({ "enabled": true, "intensity": 1.5 });
        let out_of_range = RenderSettings::from_json_str(&out_of_range.to_string()).expect("decodifica");
        assert_eq!(out_of_range.atmosphere.volumetric_intensity(), 1.5, "não há clamp");
        assert!(out_of_range.validate().iter().any(|issue| issue.field == "atmosphere.volumetric.intensity"));
    }

    /// W69: `quality.edges` é aditivo; ausente = desligado e o hash de ouro continua o mesmo.
    #[test]
    fn arestas_arredondadas_sao_aditivas_e_preservam_o_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.quality.edges, None, "ausente no fio");
        assert!(!settings.quality.edges_enabled(), "ausente = desligado");
        assert_eq!(settings.quality.edges_radius_mm(), 5.0, "raio padrão só vale quando ligado");
        assert_eq!(settings.settings_hash(), LEGACY_HASH, "sem edges o hash de ouro não muda");
        assert!(!settings.to_canonical_string().contains("\"edges\""), "ausente não entra no canônico");
        assert_eq!(settings.validate(), Vec::new());

        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["quality"]["edges"] = serde_json::json!({ "enabled": true, "radiusMm": 12.0 });
        let on = RenderSettings::from_json_str(&value.to_string()).expect("edges presente");
        assert!(on.quality.edges_enabled());
        assert_eq!(on.quality.edges_radius_mm(), 12.0);
        assert_eq!(on.validate(), Vec::new());
        assert!(on.to_canonical_string().contains("\"edges\":{\"enabled\":true,\"radiusMm\":12}"));
        assert_ne!(on.settings_hash(), LEGACY_HASH, "edges ligado muda o hash");

        // Objeto presente sem campos usa o padrão do schema: desligado e 5 mm.
        let mut partial: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        partial["quality"]["edges"] = serde_json::json!({});
        let partial = RenderSettings::from_json_str(&partial.to_string()).expect("bloco vazio");
        assert!(!partial.quality.edges_enabled());
        assert_eq!(partial.quality.edges_radius_mm(), 5.0);
        assert_eq!(partial.validate(), Vec::new());

        // Faixa 0…30 mm: os extremos valem; 30,5 é recusado sem clamp.
        let mut high: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        high["quality"]["edges"] = serde_json::json!({ "enabled": true, "radiusMm": 30.0 });
        let high = RenderSettings::from_json_str(&high.to_string()).expect("30 mm");
        assert_eq!(high.quality.edges_radius_mm(), 30.0);
        assert_eq!(high.validate(), Vec::new());

        let mut out_of_range: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        out_of_range["quality"]["edges"] = serde_json::json!({ "enabled": true, "radiusMm": 30.5 });
        let out_of_range = RenderSettings::from_json_str(&out_of_range.to_string()).expect("decodifica");
        assert_eq!(out_of_range.quality.edges_radius_mm(), 30.5, "não há clamp");
        assert!(out_of_range.validate().iter().any(|issue| issue.field == "quality.edges.radiusMm"));
    }

    /// G-repouso: `quality.idleRefinement` é aditivo; ausente = ligado até `capture` e preserva o hash antigo.
    #[test]
    fn refino_em_repouso_e_aditivo_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.quality.idle_refinement, None, "ausente no fio");
        assert!(settings.quality.idle_refinement_enabled(), "ausente = ligado por padrão");
        assert_eq!(settings.quality.idle_refinement_max_level(), IdleRefinementLevel::Capture);
        assert_eq!(settings.settings_hash(), LEGACY_HASH, "sem idleRefinement o hash de ouro não muda");
        assert!(!settings.to_canonical_string().contains("\"idleRefinement\""));
        assert_eq!(settings.validate(), Vec::new());

        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["quality"]["idleRefinement"] = serde_json::json!({ "enabled": false, "maxLevel": "high" });
        let off = RenderSettings::from_json_str(&value.to_string()).expect("idleRefinement presente");
        assert!(!off.quality.idle_refinement_enabled());
        assert_eq!(off.quality.idle_refinement_max_level(), IdleRefinementLevel::High);
        assert_eq!(off.validate(), Vec::new());
        assert!(off
            .to_canonical_string()
            .contains("\"idleRefinement\":{\"enabled\":false,\"maxLevel\":\"high\"}"));
        assert_ne!(off.settings_hash(), LEGACY_HASH);

        // Objeto vazio cai nos padrões: ligado + capture.
        let mut partial: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        partial["quality"]["idleRefinement"] = serde_json::json!({});
        let partial = RenderSettings::from_json_str(&partial.to_string()).expect("bloco vazio");
        assert!(partial.quality.idle_refinement_enabled());
        assert_eq!(partial.quality.idle_refinement_max_level(), IdleRefinementLevel::Capture);
        assert_eq!(partial.validate(), Vec::new());
    }

    /// W76: `quality.sharpness` é aditivo e **ausente = ligado** com a força padrão; o hash de ouro
    /// continua o mesmo sem o bloco.
    #[test]
    fn nitidez_adaptativa_e_aditiva_ligada_por_padrao() {
        let settings = legacy();
        assert_eq!(settings.quality.sharpness, None, "ausente no fio");
        assert!(settings.quality.sharpness_enabled(), "ausente = ligada");
        assert_eq!(settings.quality.sharpness_strength(), 0.4, "força padrão da ficha W76");
        assert_eq!(settings.settings_hash(), LEGACY_HASH, "sem sharpness o hash de ouro não muda");
        assert!(settings.to_wire_value()["quality"].get("sharpness").is_none(), "ausente não entra no canônico");
        assert_eq!(settings.validate(), Vec::new());

        // Bloco presente sem campos usa o padrão do schema: ligado e 0,4.
        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["quality"]["sharpness"] = serde_json::json!({});
        let partial = RenderSettings::from_json_str(&value.to_string()).expect("bloco vazio");
        assert!(partial.quality.sharpness_enabled());
        assert_eq!(partial.quality.sharpness_strength(), 0.4);
        assert_eq!(partial.validate(), Vec::new());
        assert!(partial.to_canonical_string().contains("\"sharpness\":{\"enabled\":true,\"strength\":0.4}"));

        // Desligar e a força 0,8 sobrevivem ao round-trip e mudam o hash.
        let mut off: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        off["quality"]["sharpness"] = serde_json::json!({ "enabled": false, "strength": 0.8 });
        let off = RenderSettings::from_json_str(&off.to_string()).expect("sharpness presente");
        assert!(!off.quality.sharpness_enabled());
        assert_eq!(off.quality.sharpness_strength(), 0.8);
        assert_eq!(off.validate(), Vec::new());
        assert_ne!(off.settings_hash(), LEGACY_HASH, "sharpness presente muda o hash");

        // Faixa 0…1: 1,5 é recusado sem clamp.
        let mut out_of_range: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        out_of_range["quality"]["sharpness"] = serde_json::json!({ "enabled": true, "strength": 1.5 });
        let out_of_range = RenderSettings::from_json_str(&out_of_range.to_string()).expect("decodifica");
        assert_eq!(out_of_range.quality.sharpness_strength(), 1.5, "não há clamp");
        assert!(out_of_range.validate().iter().any(|issue| issue.field == "quality.sharpness.strength"));
    }

    #[test]
    fn lens_round_trip_e_estavel() {
        let settings = RenderSettings::from_json_str(LENS_JSON).expect("fixture");
        let reparsed = RenderSettings::from_json_str(&settings.to_wire_value().to_string()).expect("round-trip");
        assert_eq!(reparsed, settings);
        assert_eq!(reparsed.settings_hash(), settings.settings_hash());
        assert_eq!(reparsed.to_canonical_string(), settings.to_canonical_string());
        // Três canonicizações do mesmo objeto produzem o mesmo texto (determinismo).
        let first = settings.to_canonical_string();
        assert_eq!(settings.to_canonical_string(), first);
        assert_eq!(settings.to_canonical_string(), first);
    }

    /// W68: `lighting` é aditivo; ausente = multiplicadores 1 e hash de ouro preservado.
    #[test]
    fn iluminacao_geral_e_aditiva_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.lighting, None);
        assert_eq!(settings.artificial_light_scale(), 1.0);
        assert_eq!(settings.gi_intensity(), 1.0);
        assert_eq!(settings.sky_intensity(), 1.0);
        assert_eq!(settings.sun_intensity(), 1.0);
        assert_eq!(settings.settings_hash(), LEGACY_HASH, "sem lighting o hash de ouro não muda");
        assert!(!settings.to_canonical_string().contains("\"lighting\""));
        assert_eq!(settings.validate(), Vec::new());
    }

    #[test]
    fn iluminacao_geral_multiplica_com_literais() {
        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["lighting"] = serde_json::json!({
            "artificialIntensity": 2.0,
            "artificialEnabled": true,
            "giIntensity": 2.0,
            "skyIntensity": 0.0,
            "sunIntensity": 0.0
        });
        let settings = RenderSettings::from_json_str(&value.to_string()).expect("lighting presente");
        let lighting = settings.lighting.as_ref().expect("bloco presente");
        assert_eq!(lighting.artificial_intensity, 2.0);
        assert!(lighting.artificial_enabled);
        assert_eq!(settings.artificial_light_scale(), 2.0, "2 dobra");
        assert_eq!(settings.gi_intensity(), 2.0, "2 dobra");
        assert_eq!(settings.sky_intensity(), 0.0, "0 apaga");
        assert_eq!(settings.sun_intensity(), 0.0, "0 apaga");
        assert_ne!(settings.settings_hash(), LEGACY_HASH, "presente muda o hash");
        assert_eq!(settings.validate(), Vec::new());

        let reparsed = RenderSettings::from_json_str(&settings.to_wire_value().to_string()).expect("round-trip");
        assert_eq!(reparsed, settings);
        assert_eq!(reparsed.settings_hash(), settings.settings_hash());
    }

    #[test]
    fn iluminacao_desligada_zera_as_luminarias() {
        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["lighting"] = serde_json::json!({ "artificialIntensity": 2.0, "artificialEnabled": false });
        let settings = RenderSettings::from_json_str(&value.to_string()).expect("lighting");
        assert_eq!(settings.artificial_light_scale(), 0.0);
        // Objeto parcial completa com os padrões do schema.
        let lighting = settings.lighting.as_ref().expect("bloco");
        assert_eq!(lighting.gi_intensity, 1.0);
        assert_eq!(lighting.sky_intensity, 1.0);
        assert_eq!(lighting.sun_intensity, 1.0);
        assert_eq!(settings.validate(), Vec::new());
    }

    #[test]
    fn iluminacao_fora_da_faixa_e_recusada_sem_clamp() {
        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["lighting"] = serde_json::json!({
            "artificialIntensity": 4.5,
            "giIntensity": 2.5,
            "skyIntensity": -0.1,
            "sunIntensity": 3.0
        });
        let settings = RenderSettings::from_json_str(&value.to_string()).expect("decodifica");
        assert_eq!(settings.artificial_light_scale(), 4.5, "não há clamp");
        let issues = settings.validate();
        let fields: Vec<&str> = issues.iter().map(|issue| issue.field.as_str()).collect();
        assert!(fields.contains(&"lighting.artificialIntensity"));
        assert!(fields.contains(&"lighting.giIntensity"));
        assert!(fields.contains(&"lighting.skyIntensity"));
        assert!(fields.contains(&"lighting.sunIntensity"));
    }

    #[test]
    fn textures_e_aditivo_e_preserva_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.textures, None);
        assert_eq!(
            settings.effective_textures(),
            TextureSettings {
                normal_strength: 1.0,
                anti_tiling: false
            }
        );
        assert_eq!(settings.settings_hash(), LEGACY_HASH);
        assert!(settings.to_wire_value().get("textures").is_none());
        assert!(!settings.to_canonical_string().contains("\"textures\":{"));

        let mut partial: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        partial["textures"] = serde_json::json!({ "antiTiling": true });
        let partial = RenderSettings::from_json_str(&partial.to_string()).expect("textures parcial");
        assert_eq!(
            partial.textures,
            Some(TextureSettings {
                normal_strength: 1.0,
                anti_tiling: true
            })
        );
        assert_eq!(partial.validate(), Vec::new());
        assert!(partial
            .to_canonical_string()
            .contains("\"textures\":{\"antiTiling\":true,\"normalStrength\":1}"));
        assert_ne!(partial.settings_hash(), LEGACY_HASH);

        let mut bad = partial;
        bad.textures.as_mut().expect("textures").normal_strength = 2.5;
        assert!(bad.validate().iter().any(|issue| issue.field == "textures.normalStrength"));

        let mut bad_lights = RenderSettings::from_json_str(LEGACY_JSON).expect("JSON");
        assert_eq!(bad_lights.lamp_brightness(), 1.0);
        assert_eq!(bad_lights.lamp_halo(), 1.0);
        bad_lights.lighting = Some(LightingSettings {
            lamp_brightness: Some(5.0),
            lamp_halo: Some(-0.5),
            ..LightingSettings::default()
        });
        let light_issues = bad_lights.validate();
        let light_fields: Vec<&str> = light_issues.iter().map(|i| i.field.as_str()).collect();
        assert!(light_fields.contains(&"lighting.lampBrightness"));
        assert!(light_fields.contains(&"lighting.lampHalo"));
        assert_eq!(bad_lights.lamp_brightness(), 5.0);

        let mut halo = RenderSettings::from_json_str(LEGACY_JSON).expect("JSON");
        halo.atmosphere.grade.bloom = 0.1;
        assert!((halo.effective_bloom() - 0.1).abs() < 1e-6);
        halo.lighting = Some(LightingSettings {
            lamp_halo: Some(0.0),
            ..LightingSettings::default()
        });
        assert_eq!(halo.effective_bloom(), 0.0);
        halo.lighting = Some(LightingSettings {
            lamp_halo: Some(2.0),
            ..LightingSettings::default()
        });
        assert!((halo.effective_bloom() - 0.2).abs() < 1e-6);
    }

    #[test]
    fn moving_render_scale_e_aditivo_e_valida_faixa_50_100() {
        let mut s = legacy();
        assert_eq!(s.quality.moving_render_scale, None);
        assert_eq!(s.quality.moving_render_scale_pct(), 50);
        assert_eq!(s.settings_hash(), LEGACY_HASH);

        s.quality.moving_render_scale = Some(80);
        assert_eq!(s.quality.moving_render_scale_pct(), 80);
        assert_eq!(s.validate(), Vec::new());
        assert_ne!(s.settings_hash(), LEGACY_HASH);

        s.quality.moving_render_scale = Some(40);
        assert!(s.validate().iter().any(|i| i.field == "quality.movingRenderScale"));
        assert_eq!(s.quality.moving_render_scale_pct(), 50);
    }

    #[test]
    fn pathtrace_max_level_e_aditivo_e_preserva_hash_antigo() {
        let mut s = legacy();
        assert!(!s.quality.pathtrace_enabled());
        assert_eq!(s.settings_hash(), LEGACY_HASH);

        s.quality.idle_refinement = Some(IdleRefinementSettings {
            enabled: true,
            max_level: IdleRefinementLevel::Pathtrace,
        });
        assert!(s.quality.pathtrace_enabled());
        assert_eq!(s.validate(), Vec::new());
        assert!(s.to_canonical_string().contains("\"maxLevel\":\"pathtrace\""));
        let decoded = RenderSettings::from_json_str(&s.to_canonical_string()).expect("roundtrip pathtrace");
        assert_eq!(decoded.quality.idle_refinement_max_level(), IdleRefinementLevel::Pathtrace);
    }

    #[test]
    fn photo_e_aditivo_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.photo, None);
        assert_eq!(settings.effective_photo(), PhotoSettings::default());
        assert_eq!(settings.settings_hash(), LEGACY_HASH);
        assert!(settings.to_wire_value().get("photo").is_none());
        assert!(!settings.to_canonical_string().contains("\"photo\":"));
        assert_eq!(settings.validate(), Vec::new());

        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["photo"] = serde_json::json!({
            "localTonemap": 0.5,
            "autoWhiteBalance": true,
            "toneCurve": "agx",
            "colorLook": "architectural",
            "colorLookStrength": 0.65,
            "filmGrain": 0.08,
            "lensFlare": 0.15,
            "chromaticAberration": 0.12
        });
        let with_photo = RenderSettings::from_json_str(&value.to_string()).expect("photo presente");
        let photo = with_photo.photo.as_ref().expect("bloco photo presente");
        assert_eq!(photo.local_tonemap, 0.5);
        assert!(photo.auto_white_balance);
        assert_eq!(photo.tone_curve, ToneCurve::Agx);
        assert_eq!(photo.color_look, ColorLook::Architectural);
        assert_eq!(photo.color_look_strength, 0.65);
        assert_eq!(photo.film_grain, 0.08);
        assert_eq!(photo.lens_flare, 0.15);
        assert_eq!(photo.chromatic_aberration, 0.12);
        assert_eq!(with_photo.validate(), Vec::new());
        assert_ne!(with_photo.settings_hash(), LEGACY_HASH);

        // Objeto vazio completa com padrões seguros (desligado / ACES / Neutro).
        let mut partial: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        partial["photo"] = serde_json::json!({});
        let partial = RenderSettings::from_json_str(&partial.to_string()).expect("bloco vazio");
        assert_eq!(partial.effective_photo(), PhotoSettings::default());
        assert_eq!(partial.validate(), Vec::new());

        // Faixas 0..1 são recusadas sem clamp.
        let mut bad = with_photo;
        bad.photo.as_mut().expect("photo").local_tonemap = 1.5;
        bad.photo.as_mut().expect("photo").film_grain = -0.1;
        bad.photo.as_mut().expect("photo").lens_flare = 2.0;
        bad.photo.as_mut().expect("photo").chromatic_aberration = 1.1;
        bad.photo.as_mut().expect("photo").color_look_strength = -0.5;
        let issues = bad.validate();
        let fields: Vec<&str> = issues.iter().map(|i| i.field.as_str()).collect();
        assert!(fields.contains(&"photo.localTonemap"));
        assert!(fields.contains(&"photo.colorLookStrength"));
        assert!(fields.contains(&"photo.filmGrain"));
        assert!(fields.contains(&"photo.lensFlare"));
        assert!(fields.contains(&"photo.chromaticAberration"));
    }

    #[test]
    fn ai_denoise_e_aditivo_e_preserva_o_hash_antigo() {
        let settings = legacy();
        assert_eq!(settings.quality.ai_denoise, None);
        assert!(settings.quality.ai_denoise_enabled());
        assert_eq!(settings.settings_hash(), LEGACY_HASH);
        assert!(!settings.to_canonical_string().contains("\"aiDenoise\""));

        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["quality"]["aiDenoise"] = serde_json::json!(false);
        let off = RenderSettings::from_json_str(&value.to_string()).expect("aiDenoise false");
        assert_eq!(off.quality.ai_denoise, Some(false));
        assert!(!off.quality.ai_denoise_enabled());
        assert_eq!(off.validate(), Vec::new());
        assert_ne!(off.settings_hash(), LEGACY_HASH);
    }

    #[test]
    fn night_look_e_aditivo_e_ev_aceita_faixa_noturna() {
        let legacy_s = legacy();
        assert!(legacy_s.atmosphere.grade.effective_night_look());
        assert_eq!(legacy_s.settings_hash(), LEGACY_HASH);
        assert!(!legacy_s.to_canonical_string().contains("\"nightLook\""));

        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["atmosphere"]["exposure"]["ev"] = serde_json::json!(-15.0);
        value["atmosphere"]["grade"]["nightLook"] = serde_json::json!(false);
        let night = RenderSettings::from_json_str(&value.to_string()).expect("config noturna");
        assert!(!night.atmosphere.grade.effective_night_look());
        assert_eq!(night.atmosphere.exposure.ev, -15.0);
        assert_eq!(night.validate(), Vec::new());
    }

    #[test]
    fn wispiness_e_aditivo_valida_faixa_e_zera_com_variety_zero() {
        let base = legacy();
        assert_eq!(base.atmosphere.clouds.wispiness, None);
        assert_eq!(base.settings_hash(), LEGACY_HASH);
        assert!(!base.to_canonical_string().contains("\"wispiness\""));
        assert_eq!(base.atmosphere.clouds.effective_wispiness(0.0), 0.0);
        assert!((base.atmosphere.clouds.effective_wispiness(0.5) - DEFAULT_CLOUD_WISPINESS as f32).abs() < 1e-6);

        let mut value: serde_json::Value = serde_json::from_str(LEGACY_JSON).expect("JSON");
        value["atmosphere"]["clouds"]["wispiness"] = serde_json::json!(0.0);
        let zero = RenderSettings::from_json_str(&value.to_string()).expect("wispiness 0");
        assert_eq!(zero.atmosphere.clouds.effective_wispiness(0.5), 0.0);
        assert_eq!(zero.validate(), Vec::new());
        assert_ne!(zero.settings_hash(), LEGACY_HASH);

        value["atmosphere"]["clouds"]["wispiness"] = serde_json::json!(1.4);
        let bad = RenderSettings::from_json_str(&value.to_string()).expect("wispiness inválida");
        assert!(bad.validate().iter().any(|e| e.field == "atmosphere.clouds.wispiness"));
    }
}
