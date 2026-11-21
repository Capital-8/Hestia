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

use crate::params::{OUTPUT_MAX_SIDE_DESKTOP, OUTPUT_MAX_SIDE_WEB, OUTPUT_SAMPLES_AUTO, OUTPUT_SAMPLES_VALID};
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
}

impl Default for RenderSettings {
    fn default() -> Self {
        Self {
            version: 1,
            atmosphere: Atmosphere::default(),
            quality: Quality::default(),
            shadows: Shadows::default(),
            ground: Ground::default(),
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
        out
    }

    /// `true` quando a exposição já está fixada (`auto = false`) — a metade estática da regra de
    /// still determinístico (`CONTRATO-CENA §4.7 regra 7` / `SCHEMAS §4`). A outra metade (EV
    /// convergido antes do frame 0 e registrado em `exposureEv`) é do job, não do settings.
    #[must_use]
    pub fn exposure_is_fixed(&self) -> bool {
        !self.atmosphere.exposure.auto
    }
}

fn finite(field: &str, value: f64, push: &mut dyn FnMut(&str, String)) {
    if !value.is_finite() {
        push(field, format!("{field} não pode ser NaN nem Inf"));
    }
}

fn range(field: &str, value: f64, min: f64, max: f64, push: &mut dyn FnMut(&str, String)) {
    finite(field, value, push);
    if value.is_finite() && (value < min || value > max) {
        push(field, format!("{field} = {value} fora da faixa [{min}, {max}] (sem clamp)"));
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
}

impl Default for Sun {
    fn default() -> Self {
        Self {
            intensity: 1.0,
            moon_intensity: 1.0,
            moon_size: 1.0,
            star_brightness: 1.0,
        }
    }
}

impl Sun {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.sun.intensity", self.intensity, 0.0, 2.0, push);
        range("atmosphere.sun.moonIntensity", self.moon_intensity, 0.0, 2.0, push);
        range("atmosphere.sun.moonSize", self.moon_size, 0.5, 5.0, push);
        range("atmosphere.sun.starBrightness", self.star_brightness, 0.0, 3.0, push);
    }
}

/// Nuvens (`SCHEMAS §1.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clouds {
    pub density: f64,
    pub variety: f64,
    pub cirrus: f64,
    #[serde(deserialize_with = "de_u32")]
    pub contrails: u32,
    pub base_height: f64,
    pub thickness: f64,
    pub offset_x: f64,
    pub offset_z: f64,
}

impl Default for Clouds {
    fn default() -> Self {
        Self {
            density: 0.4,
            variety: 0.5,
            cirrus: 0.3,
            contrails: 0,
            base_height: 1200.0,
            thickness: 800.0,
            offset_x: 0.0,
            offset_z: 0.0,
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
}

impl Default for Skybox {
    fn default() -> Self {
        Self {
            file: None,
            rotation: 0.0,
            brightness: 1.0,
            sun_from_brightest: true,
        }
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
}

impl Default for Exposure {
    fn default() -> Self {
        Self {
            auto: true,
            target: 0.18,
            ev: 0.0,
            adaptation_speed: 2.0,
        }
    }
}

impl Exposure {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        range("atmosphere.exposure.target", self.target, 0.05, 0.95, push);
        range("atmosphere.exposure.ev", self.ev, -5.0, 5.0, push);
        range("atmosphere.exposure.adaptationSpeed", self.adaptation_speed, 0.1, 10.0, push);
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
    pub lens_flare: f64,
    pub chromatic_aberration: f64,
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
        }
    }
}

impl Grade {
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
        }
    }
}

impl Quality {
    fn validate(&self, push: &mut dyn FnMut(&str, String)) {
        if !matches!(self.max_fps, 0 | 30 | 60) {
            push("quality.maxFps", format!("maxFps = {} deve ser 0, 30 ou 60", self.max_fps));
        }
        if self.denoise {
            push("quality.denoise", "denoise = true é feature não anunciada na v1 (sempre false)".to_owned());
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

/// Amostras de still válidas (`SCHEMAS §2.3`): `0` (auto) ou `32/64/128/256`; `1` não é válido.
#[must_use]
pub fn is_valid_samples(samples: u32) -> bool {
    samples == OUTPUT_SAMPLES_AUTO || OUTPUT_SAMPLES_VALID.contains(&samples)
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
