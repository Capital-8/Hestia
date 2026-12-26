//! Mensagens `render.*` e tipos de fio do job (`PROTOCOLO §3.4`–`§3.13`, `SCHEMAS §1`–`§2`).
//!
//! Forma canônica em camelCase **no fio** (`SCHEMAS §1`); o Rust mantém snake_case e converte na
//! borda. Nenhum campo de imagem/pixel existe aqui e nenhum validator toca disco ou GPU: `output.dir`
//! e `path` são apenas strings opacas que outra camada canonicaliza contra a allowlist.

use std::fmt;

pub use render_core::niveis::{EscolhaNivelMaquina, NivelQualidade, TipoGpu};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::blob::valid_blake3;
use crate::envelope::Envelope;
use crate::errors::ProtocolError;
use crate::limits::{
    LimitProfile, DEFAULT_JOB_DEADLINE_MS, MAX_BASENAME_CHARS, MAX_JOB_DEADLINE_MS, MAX_JOB_ID_CHARS, MAX_OUTPUT_DIM, MAX_OUTPUT_DIM_WEB, MAX_OUTPUT_PIXELS,
    MAX_OUTPUT_PIXELS_WEB, MIN_OUTPUT_DIM,
};

fn default_true() -> bool {
    true
}

fn default_seed() -> u32 {
    render_core::params::SEED_DEFAULT
}

fn default_deadline() -> u32 {
    DEFAULT_JOB_DEADLINE_MS
}

fn default_near() -> f64 {
    0.1
}

fn default_far() -> f64 {
    1000.0
}

fn default_layer_format() -> LayerFormat {
    LayerFormat::Exr
}

/// `skip_serializing_if` do aditivo `clouds.auto` (W28-N5): ausente/false não muda o hash antigo.
const fn is_false(value: &bool) -> bool {
    !*value
}

/// Vetor 3D do fio (metros na cena).
///
/// Dívida declarada de F1.7: este DTO repete `render-core::Camera` em `f64`; o modelo usa `f32`.
/// A conversão da borda (`render-service::settings`) deve continuar congelada por teste de
/// equivalência até a unificação (M7 da revisão de F1.2).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    #[must_use]
    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite() && self.z.is_finite()
    }
}

/// Projeção da câmera. `orthographic` é **[v2]** e é recusada na v1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Projection {
    Perspective,
    Orthographic,
}

/// Câmera pinada do job / `camera.update` (`CONTRATO-CENA §3.7`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Camera {
    pub projection: Projection,
    pub position: Vec3,
    pub target: Vec3,
    pub up: Vec3,
    pub fov_y: f64,
    #[serde(default)]
    pub ortho_height: f64,
    #[serde(default = "default_near")]
    pub near: f64,
    #[serde(default = "default_far")]
    pub far: f64,
}

impl Camera {
    pub fn validate(&self) -> Result<(), ProtocolError> {
        if self.projection != Projection::Perspective {
            return Err(ProtocolError::unsupported_feature(
                "camera.projection orthographic is v2; v1 only renders perspective",
            ));
        }
        for (name, value) in [
            ("position.x", self.position.x),
            ("position.y", self.position.y),
            ("position.z", self.position.z),
            ("target.x", self.target.x),
            ("target.y", self.target.y),
            ("target.z", self.target.z),
            ("up.x", self.up.x),
            ("up.y", self.up.y),
            ("up.z", self.up.z),
            ("fovY", self.fov_y),
            ("orthoHeight", self.ortho_height),
            ("near", self.near),
            ("far", self.far),
        ] {
            if !value.is_finite() {
                return Err(ProtocolError::bad_request(format!("camera.{name} is not finite")));
            }
        }
        if self.position == self.target {
            return Err(ProtocolError::bad_request("camera.position equals camera.target"));
        }
        if self.up == (Vec3 { x: 0.0, y: 0.0, z: 0.0 }) {
            return Err(ProtocolError::bad_request("camera.up is the zero vector"));
        }
        if !(0.0..=2.094_395_1).contains(&self.fov_y) || self.fov_y == 0.0 {
            return Err(ProtocolError::bad_request("camera.fovY outside (0, 120deg]"));
        }
        if self.ortho_height < 0.0 {
            return Err(ProtocolError::bad_request("camera.orthoHeight is negative"));
        }
        if self.near <= 0.0 || self.far <= self.near {
            return Err(ProtocolError::bad_request("camera.near/far invalid"));
        }
        Ok(())
    }
}

/// `camera.update` (30 Hz, latest-wins; `PROTOCOLO §3.4`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraUpdateMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub camera: Camera,
    pub camera_rev: u32,
    pub origin: CameraOrigin,
}

/// Quem dirige a câmera.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CameraOrigin {
    Hestia,
    Plugin,
}

// ---------------------------------------------------------------------------
// Settings (`SCHEMAS §1`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PreviewQuality {
    Draft,
    Balanced,
    High,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AtmosphereQuality {
    Draft,
    Medium,
    High,
    Ultra,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ShadowsQuality {
    Draft,
    Medium,
    High,
    Ultra,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextureQuality {
    #[serde(rename = "auto")]
    Auto,
    #[serde(rename = "2k")]
    K2,
    #[serde(rename = "4k")]
    K4,
    #[serde(rename = "8k")]
    K8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CapturePreset {
    Draft,
    Medium,
    High,
    Ultra,
    Capture,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GroundMode {
    Project,
    Plane,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SkyMode {
    Cubemap,
    Screen,
    Hq,
}

/// Placa de horizonte: 8 assets do inventário + `off` (`SCHEMAS §1.1`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HorizonPlate {
    Off,
    White,
    Desert,
    Forest,
    Mountains,
    Site,
    Town,
    Urban,
    WhiteGround,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SunSettings {
    pub intensity: f64,
    pub moon_intensity: f64,
    pub moon_size: f64,
    pub star_brightness: f64,
    /// Escala artística do disco solar visível (1..=8, aditivo; ausente = 1,0).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_size: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSettings {
    /// Clima automático (W28-N5): aditivo, ausente = false e hash antigo preservado.
    #[serde(default, skip_serializing_if = "is_false")]
    pub auto: bool,
    pub density: f64,
    pub variety: f64,
    pub cirrus: f64,
    pub contrails: i64,
    pub base_height: f64,
    pub thickness: f64,
    pub offset_x: f64,
    pub offset_z: f64,
    /// Céu em camadas (0.2.9, aditivo): `"layered"`; ausente = o céu de sempre e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    /// Altocúmulos (0.2.9, aditivo, 0..1).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub altocumulus: Option<f64>,
    /// Predefinição de céu escolhida no painel (0.2.9, aditivo; informativo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    /// Névoa do céu em camadas (0.2.9, aditivo, 0..1).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub haze: Option<f64>,
    /// Realce do céu em camadas (0.2.9, aditivo, 0..1).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sky_boost: Option<f64>,
    /// Mistura de regimes e nuvens finas/esfumaçadas (aditivo, 0..1; `0` = céu legado).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wispiness: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindSettings {
    pub strength: f64,
    pub direction: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FogSettings {
    pub density: f64,
    pub height: f64,
    pub steps: i64,
}

/// Raios de sol volumétricos (ficha W59). Aditivo ao settings: ausente = ligado com intensidade
/// `0,5` (densidade padrão da W58) e o hash canônico antigo não muda.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumetricSettings {
    #[serde(default = "default_volumetric_enabled")]
    pub enabled: bool,
    #[serde(default = "default_volumetric_intensity")]
    pub intensity: f64,
}

// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.enabled` (SCHEMAS §1.1).
const fn default_volumetric_enabled() -> bool {
    true
}

// spec: ficha W59 (2026-11-27) — `atmosphere.volumetric.intensity` (SCHEMAS §1.1).
const fn default_volumetric_intensity() -> f64 {
    0.5
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkyboxSettings {
    /// Caminho relativo `.hdr`/`.exr`; bytes ficam fora do fio.
    pub file: Option<String>,
    pub rotation: f64,
    pub brightness: f64,
    pub sun_from_brightest: bool,
    /// Fundo visível (0.3.0, aditivo): ausente = `true`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_background: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkySettings {
    pub mode: SkyMode,
    pub update_interval: f64,
    pub horizon_plate: HorizonPlate,
    pub horizon_rotation: f64,
    pub skybox: SkyboxSettings,
}

/// Modo da exposição (ficha W52): aditivo ao legado `auto`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExposureMode {
    Auto,
    Interior,
    Manual,
}

impl ExposureMode {
    #[must_use]
    pub fn is_auto(self) -> bool {
        !matches!(self, Self::Manual)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExposureSettings {
    pub auto: bool,
    pub target: f64,
    pub ev: f64,
    pub adaptation_speed: f64,
    /// Aditivo (ficha W52): ausente = derivado de `auto`; o hash antigo não muda.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ExposureMode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GradeSettings {
    pub auto_contrast: bool,
    pub saturation: f64,
    pub color_temperature: f64,
    pub color_temperature_strength: f64,
    pub vignette: f64,
    pub bloom: f64,
    pub lens_flare: f64,
    pub chromatic_aberration: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub night_look: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtmosphereSettings {
    pub time_of_day: f64,
    pub date: String,
    pub time_zone: i64,
    pub latitude: f64,
    pub longitude: f64,
    pub true_north_offset: f64,
    pub sun: SunSettings,
    pub clouds: CloudSettings,
    pub wind: WindSettings,
    pub fog: FogSettings,
    pub sky: SkySettings,
    pub exposure: ExposureSettings,
    pub grade: GradeSettings,
    /// Raios de sol (ficha W59): aditivo, ausente = ligado com densidade padrão da W58.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volumetric: Option<VolumetricSettings>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QualitySettings {
    pub preview: PreviewQuality,
    pub atmosphere: AtmosphereQuality,
    pub shadows: ShadowsQuality,
    pub textures: TextureQuality,
    pub capture: CapturePreset,
    pub denoise: bool,
    #[serde(rename = "temporalAA")]
    pub temporal_aa: bool,
    pub max_fps: u32,
    /// Arestas arredondadas (ficha W69): aditivo, ausente = desligado e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edges: Option<EdgesSettings>,
    /// Nitidez adaptativa depois do TAA (ficha W76): aditiva, ausente = ligada com força 0,4 e hash
    /// anterior preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sharpness: Option<SharpnessSettings>,
    /// Refino em repouso (ficha G-repouso): aditivo, ausente = ligado até `capture` e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idle_refinement: Option<IdleRefinementSettings>,
    /// Escala interna de renderização em movimento (`50..=100 %`, padrão `67 %`; aditivo `G-upscale`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moving_render_scale: Option<u32>,
    /// Remoção de ruído com IA opcional (G-ia-denoise): ausente = ligada quando instalada.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ai_denoise: Option<bool>,
    /// Escolha manual do nível da máquina (`auto|basico|medio|alto|referencia`, aditivo FP-30).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine_level: Option<EscolhaNivelMaquina>,
    /// Névoa na prévia (aditivo, de sessão): `false` desliga a névoa/raios de sol só na prévia interativa; a
    /// captura segue a cena. Ausente = ligada e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preview_fog: Option<bool>,
}

/// Teto do refino progressivo em repouso (`G-repouso` / `G-pathtrace`): prévia, alto, captura
/// raster ou traçado progressivo (path tracing GPU).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IdleRefinementLevel {
    Preview,
    High,
    #[default]
    Capture,
    Pathtrace,
}

/// Ajuste do refino em repouso (`quality.idleRefinement`, ficha G-repouso). Aditivo: ausente no
/// arquivo/fio mantém o padrão (ligado até `capture`) sem alterar o hash antigo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdleRefinementSettings {
    #[serde(default = "default_idle_refinement_enabled")]
    pub enabled: bool,
    #[serde(default)]
    pub max_level: IdleRefinementLevel,
}

// spec: ficha G-repouso §Configuração — refino em repouso ligado por padrão.
const fn default_idle_refinement_enabled() -> bool {
    true
}

// spec: ficha G-upscale (2026-11-28) — escala mínima em movimento (50 %).
const MOVING_RENDER_SCALE_MIN: u32 = 50;

// spec: ficha G-upscale (2026-11-28) — escala máxima em movimento (100 % = nativa).
const MOVING_RENDER_SCALE_MAX: u32 = 100;

/// Nitidez adaptativa depois do TAA (ficha W76). Campos ausentes dentro do objeto usam o padrão
/// (ligada, 0,4) para o hash canônico bater entre as bordas.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharpnessSettings {
    #[serde(default = "default_sharpness_enabled")]
    pub enabled: bool,
    #[serde(default = "default_sharpness_strength")]
    pub strength: f64,
}

// spec: ficha W76 §Configuração — padrão ligado no subgrupo "Nitidez".
const fn default_sharpness_enabled() -> bool {
    true
}

// spec: ficha W76 §Configuração — força padrão 0,4 (0…1).
const fn default_sharpness_strength() -> f64 {
    0.4
}

// spec: ficha W76 §Configuração — teto da força da nitidez adaptativa (0…1).
const SHARPNESS_STRENGTH_MAX: f64 = 1.0;

/// Arestas arredondadas no shader (ficha W69). Campos ausentes dentro do objeto usam o padrão
/// (desligado, 5 mm) para o hash canônico bater entre as bordas.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgesSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_edges_radius_mm")]
    pub radius_mm: f64,
}

// spec: ficha W69 §Configuração — raio de fábrica ao ligar as arestas (5 mm).
const fn default_edges_radius_mm() -> f64 {
    5.0
}

// spec: ficha W69 §Configuração — faixa do raio do chanfro em mm (0…30).
const EDGES_RADIUS_MM_MAX: f64 = 30.0;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShadowSettings {
    pub enabled: bool,
    pub quality: ShadowsQuality,
    pub sharpness: f64,
    pub cloud_shadow: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroundSettings {
    pub mode: GroundMode,
    pub color: String,
    pub roughness: f64,
}

/// `RenderSettings` completo (replace, não patch).
///
/// Dívida declarada de F1.7: duplica `render-core::RenderSettings` (e as faixas de validação) em
/// `f64`; o modelo usa `f32` (`render-core/src/settings.rs`). A borda converte hoje
/// (`render-service/src/settings.rs`), com risco de drift — unificar na F1.7 (M7).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderSettings {
    pub version: u32,
    pub atmosphere: AtmosphereSettings,
    pub quality: QualitySettings,
    pub shadows: ShadowSettings,
    pub ground: GroundSettings,
    /// Lente de pós (aditivo no 1.3): ausente = DOF/motion blur desligados e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lens: Option<LensSettings>,
    /// Iluminação geral da cena (W68): ausente = multiplicadores 1 e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lighting: Option<LightingSettings>,
    /// Ajustes globais de textura (aba Texturas; G-materiais): ausente = normal 1, anti-repetição
    /// desligada e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub textures: Option<TextureSettings>,
    /// Aparência de foto (G-foto): tonemap local, AWB, AgX, looks 3D e efeitos de lente.
    /// Aditivo: ausente = tudo desligado / ACES / Neutro e hash antigo preservado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub photo: Option<PhotoSettings>,
}

/// Curva de tonemap (`aces` = atual; `agx` = fílmica AgX).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToneCurve {
    #[default]
    Aces,
    Agx,
}

/// Look 3D LUT embutido (`neutral` = identidade).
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

/// Pós-processamento fotorrealista (`G-foto`, aba Imagem).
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
    #[serde(default = "default_photo_look_strength")]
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
    /// Brilho do sol (0..1): halo suave ao redor do disco. Ausente = 0,5.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_glow: Option<f64>,
    /// Estrela do sol (0..1): raios de difração. Ausente = 0,5.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_star: Option<f64>,
    /// Reflexos coloridos do sol (0..1). Ausente = 0,25.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun_ghosts: Option<f64>,
}

// spec: G-foto §Parte A.3 — intensidade padrão do estilo 3D LUT em 0..=1.
const fn default_photo_look_strength() -> f64 {
    1.0
}

/// Ajustes gerais de iluminação da cena (W68). Os defaults de cada campo reproduzem o render
/// anterior; o objeto só entra no fio/hash quando o projeto o materializa.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LightingSettings {
    #[serde(default = "default_artificial_intensity")]
    pub artificial_intensity: f64,
    #[serde(default = "default_true")]
    pub artificial_enabled: bool,
    #[serde(default = "default_gi_intensity")]
    pub gi_intensity: f64,
    #[serde(default = "default_sky_intensity")]
    pub sky_intensity: f64,
    #[serde(default = "default_sun_intensity")]
    pub sun_intensity: f64,
    /// Brilho das lâmpadas/difusores visíveis (`0..=4`; ausente = `1`). Aditivo (`G-luminarias`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lamp_brightness: Option<f64>,
    /// Intensidade/raio do halo de bloom nas luzes (`0..=2`; ausente = `1`). Aditivo (`G-luminarias`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lamp_halo: Option<f64>,
}

// spec: ficha W68 §"Campos novos" — `lighting.artificialIntensity` (0..4), padrão 1.
const fn default_artificial_intensity() -> f64 {
    1.0
}

// spec: ficha W68 §"Campos novos" — `lighting.giIntensity` (0..2), padrão 1.
const fn default_gi_intensity() -> f64 {
    1.0
}

// spec: ficha W68 §"Campos novos" — `lighting.skyIntensity` (0..2), padrão 1.
const fn default_sky_intensity() -> f64 {
    1.0
}

// spec: ficha W68 §"Campos novos" — `lighting.sunIntensity` (0..2), padrão 1.
const fn default_sun_intensity() -> f64 {
    1.0
}

// spec: G-luminarias §Objetivo.3 — `lighting.lampBrightness` (0..4).
const LAMP_BRIGHTNESS_MAX: f64 = 4.0;

// spec: G-luminarias §Objetivo.3 — `lighting.lampHalo` (0..2).
const LAMP_HALO_MAX: f64 = 2.0;

/// Ajustes globais de textura (aba Texturas; G-materiais). Só existe no fio quando o bloco
/// `textures` é enviado; ausente = normal 1,0 e anti-repetição desligada.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextureSettings {
    #[serde(default = "default_normal_strength")]
    pub normal_strength: f64,
    #[serde(default)]
    pub anti_tiling: bool,
}

// spec: G-materiais §Objetivo.3 — intensidade global do relevo (normal) padrão 1.
const fn default_normal_strength() -> f64 {
    1.0
}

// spec: G-materiais §Objetivo.3 — intensidade global do relevo (normal) em 0..=2.
const NORMAL_STRENGTH_MAX: f64 = 2.0;

/// DOF e motion blur (`SPEC-POST-AA-LENTE §3/§4`). Campos omitidos dentro do objeto usam os
/// mesmos defaults do `render-core`, para o hash canônico bater entre as bordas.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LensSettings {
    #[serde(default)]
    pub dof_enabled: bool,
    #[serde(default = "default_focus_distance")]
    pub focus_distance: f64,
    #[serde(default = "default_aperture")]
    pub aperture: f64,
    #[serde(default)]
    pub motion_blur: f64,
}

// spec: SPEC-POST-AA-LENTE §3.2 — mesma distância de foco padrão do `render-core` (10 m).
const fn default_focus_distance() -> f64 {
    10.0
}

// spec: SPEC-POST-AA-LENTE §3.2 — mesma abertura padrão do `render-core` (f/5,6).
const fn default_aperture() -> f64 {
    5.6
}

/// `render.settings.set` (host → plugin; `PROTOCOLO §3.5`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsSetMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub settings_rev: u32,
    pub settings: RenderSettings,
}

impl RenderSettings {
    /// Hash canônico do settings do fio (`CONTRATO-CENA §5.4`, via `render-core`).
    ///
    /// Usado para conferir `settingsHash` no recebimento (`SCHEMAS §1.3`/`PROTOCOLO §3.6`) e
    /// exposto para o teste e para o serviço não reimplementarem a forma canônica.
    #[must_use]
    pub fn canonical_hash(&self) -> String {
        let wire = serde_json::to_value(self).expect("RenderSettings serializa sem falha");
        render_core::blake3_tagged(render_core::canonical_json(&wire).as_bytes())
    }

    /// Faixa/tipo são recusados com `invalid_settings`, sem clamp (`SCHEMAS §1.3`).
    pub fn validate(&self) -> Result<(), ProtocolError> {
        if self.version != 1 {
            return Err(ProtocolError::invalid_settings(format!("settings.version {} is not 1", self.version)));
        }
        let a = &self.atmosphere;
        range("timeOfDay", a.time_of_day, 0.0, 24.0)?;
        validate_date(&a.date)?;
        int_range("timeZone", a.time_zone, -12, 14)?;
        range("latitude", a.latitude, -90.0, 90.0)?;
        range("longitude", a.longitude, -180.0, 180.0)?;
        range("trueNorthOffset", a.true_north_offset, -180.0, 180.0)?;

        range("sun.intensity", a.sun.intensity, 0.0, 2.0)?;
        range("sun.moonIntensity", a.sun.moon_intensity, 0.0, 2.0)?;
        range("sun.moonSize", a.sun.moon_size, 0.5, 8.0)?;
        range("sun.starBrightness", a.sun.star_brightness, 0.0, 3.0)?;
        if let Some(sun_size) = a.sun.sun_size {
            range("sun.sunSize", sun_size, 1.0, 8.0)?;
        }

        range("clouds.density", a.clouds.density, 0.0, 1.0)?;
        range("clouds.variety", a.clouds.variety, 0.0, 1.0)?;
        range("clouds.cirrus", a.clouds.cirrus, 0.0, 1.0)?;
        int_range("clouds.contrails", a.clouds.contrails, 0, 8)?;
        range("clouds.baseHeight", a.clouds.base_height, 200.0, 5000.0)?;
        range("clouds.thickness", a.clouds.thickness, 100.0, 3000.0)?;
        range("clouds.offsetX", a.clouds.offset_x, -20_000.0, 20_000.0)?;
        range("clouds.offsetZ", a.clouds.offset_z, -20_000.0, 20_000.0)?;
        if let Some(wispiness) = a.clouds.wispiness {
            range("clouds.wispiness", wispiness, 0.0, 1.0)?;
        }

        range("wind.strength", a.wind.strength, 0.0, 1.0)?;
        range("wind.direction", a.wind.direction, 0.0, 360.0)?;

        range("fog.density", a.fog.density, 0.0, 1.0)?;
        range("fog.height", a.fog.height, 1.0, 500.0)?;
        if a.fog.steps != 0 && !(8..=96).contains(&a.fog.steps) {
            return Err(ProtocolError::invalid_settings("settings.fog.steps must be 0 (auto) or 8..=96"));
        }

        if let Some(volumetric) = &a.volumetric {
            range("volumetric.intensity", volumetric.intensity, 0.0, 1.0)?;
        }

        range("sky.updateInterval", a.sky.update_interval, 0.0, 2.0)?;
        range("sky.horizonRotation", a.sky.horizon_rotation, 0.0, 1.0)?;
        if let Some(file) = &a.sky.skybox.file {
            validate_skybox_file(file)?;
        }
        range("sky.skybox.rotation", a.sky.skybox.rotation, 0.0, 360.0)?;
        range("sky.skybox.brightness", a.sky.skybox.brightness, 0.0, 2.0)?;

        range("exposure.target", a.exposure.target, 0.05, 0.95)?;
        range("exposure.ev", a.exposure.ev, -18.0, 10.0)?;
        range("exposure.adaptationSpeed", a.exposure.adaptation_speed, 0.1, 10.0)?;
        if let Some(mode) = a.exposure.mode {
            if mode.is_auto() != a.exposure.auto {
                return Err(ProtocolError::invalid_settings(format!(
                    "settings.exposure.mode = {mode:?} requires auto = {}",
                    mode.is_auto()
                )));
            }
        }

        range("grade.saturation", a.grade.saturation, 0.0, 2.0)?;
        range("grade.colorTemperature", a.grade.color_temperature, 2000.0, 12_000.0)?;
        range("grade.colorTemperatureStrength", a.grade.color_temperature_strength, 0.0, 1.0)?;
        range("grade.vignette", a.grade.vignette, 0.0, 1.0)?;
        range("grade.bloom", a.grade.bloom, 0.0, 1.0)?;
        range("grade.lensFlare", a.grade.lens_flare, 0.0, 1.0)?;
        range("grade.chromaticAberration", a.grade.chromatic_aberration, 0.0, 1.0)?;

        if self.quality.denoise {
            return Err(ProtocolError::unsupported_feature("quality.denoise is reserved (F6); v1 requires false"));
        }
        if !matches!(self.quality.max_fps, 0 | 30 | 60) {
            return Err(ProtocolError::invalid_settings("quality.maxFps must be 0, 30 or 60"));
        }
        if let Some(edges) = &self.quality.edges {
            range("quality.edges.radiusMm", edges.radius_mm, 0.0, EDGES_RADIUS_MM_MAX)?;
        }
        if let Some(sharpness) = &self.quality.sharpness {
            range("quality.sharpness.strength", sharpness.strength, 0.0, SHARPNESS_STRENGTH_MAX)?;
        }
        if let Some(scale) = self.quality.moving_render_scale {
            if !(MOVING_RENDER_SCALE_MIN..=MOVING_RENDER_SCALE_MAX).contains(&scale) {
                return Err(ProtocolError::invalid_settings(format!(
                    "quality.movingRenderScale = {scale} fora de {MOVING_RENDER_SCALE_MIN}..={MOVING_RENDER_SCALE_MAX}"
                )));
            }
        }

        range("shadows.sharpness", self.shadows.sharpness, 0.0, 1.0)?;

        if !is_hex_color(&self.ground.color) {
            return Err(ProtocolError::invalid_settings("ground.color must be #rrggbb"));
        }
        range("ground.roughness", self.ground.roughness, 0.0, 1.0)?;

        if let Some(lens) = &self.lens {
            focus_distance(lens.focus_distance)?;
            range("lens.aperture", lens.aperture, 1.0, 32.0)?;
            range("lens.motionBlur", lens.motion_blur, 0.0, 1.0)?;
        }
        if let Some(lighting) = &self.lighting {
            range("lighting.artificialIntensity", lighting.artificial_intensity, 0.0, 4.0)?;
            range("lighting.giIntensity", lighting.gi_intensity, 0.0, 2.0)?;
            range("lighting.skyIntensity", lighting.sky_intensity, 0.0, 2.0)?;
            range("lighting.sunIntensity", lighting.sun_intensity, 0.0, 2.0)?;
            if let Some(lamp_brightness) = lighting.lamp_brightness {
                range("lighting.lampBrightness", lamp_brightness, 0.0, LAMP_BRIGHTNESS_MAX)?;
            }
            if let Some(lamp_halo) = lighting.lamp_halo {
                range("lighting.lampHalo", lamp_halo, 0.0, LAMP_HALO_MAX)?;
            }
        }
        if let Some(textures) = &self.textures {
            range("textures.normalStrength", textures.normal_strength, 0.0, NORMAL_STRENGTH_MAX)?;
        }
        if let Some(photo) = &self.photo {
            range("photo.localTonemap", photo.local_tonemap, 0.0, 1.0)?;
            range("photo.colorLookStrength", photo.color_look_strength, 0.0, 1.0)?;
            range("photo.filmGrain", photo.film_grain, 0.0, 1.0)?;
            range("photo.lensFlare", photo.lens_flare, 0.0, 1.0)?;
            range("photo.chromaticAberration", photo.chromatic_aberration, 0.0, 1.0)?;
        }
        Ok(())
    }
}

/// `0` = foco automático no centro; fora disso, `0,1…1000` m (`SPEC-POST-AA-LENTE §3.2`).
fn focus_distance(value: f64) -> Result<(), ProtocolError> {
    if !value.is_finite() || (value != 0.0 && !(0.1..=1000.0).contains(&value)) {
        return Err(ProtocolError::invalid_settings(format!(
            "settings.lens.focusDistance = {value} must be 0 (auto) or inside 0.1..=1000"
        )));
    }
    Ok(())
}

/// `skybox.file` é caminho **relativo** `.hdr`/`.exr` (`SCHEMAS §1.1`; mesma regra do modelo em
/// `packages/model/src/renderSettings.ts`): recusa absoluto, `..`, unidade/UNC, esquema e NUL.
fn validate_skybox_file(file: &str) -> Result<(), ProtocolError> {
    let invalid = file.trim().is_empty()
        || file.contains('\0')
        || file.starts_with('/')
        || file.contains('\\')
        || file.contains(':')
        || file.split('/').any(|part| part == "..");
    if invalid {
        return Err(ProtocolError::invalid_settings(
            "sky.skybox.file must be a relative path without '..', drive, UNC or scheme",
        ));
    }
    let lower = file.to_ascii_lowercase();
    if !(lower.ends_with(".hdr") || lower.ends_with(".exr")) {
        return Err(ProtocolError::invalid_settings("sky.skybox.file must be .hdr or .exr"));
    }
    Ok(())
}

fn range(name: &str, value: f64, min: f64, max: f64) -> Result<(), ProtocolError> {
    if !value.is_finite() || !(min..=max).contains(&value) {
        return Err(ProtocolError::invalid_settings(format!("settings.{name} = {value} outside {min}..={max}")));
    }
    Ok(())
}

fn int_range(name: &str, value: i64, min: i64, max: i64) -> Result<(), ProtocolError> {
    if !(min..=max).contains(&value) {
        return Err(ProtocolError::invalid_settings(format!("settings.{name} = {value} outside {min}..={max}")));
    }
    Ok(())
}

fn validate_date(date: &str) -> Result<(), ProtocolError> {
    let bytes = date.as_bytes();
    let shaped = bytes.len() == 10 && bytes[4] == b'-' && bytes[7] == b'-' && bytes.iter().enumerate().all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit());
    if !shaped {
        return Err(ProtocolError::invalid_settings("settings.atmosphere.date must be YYYY-MM-DD"));
    }
    let month: u32 = date[5..7].parse().unwrap_or(0);
    let day: u32 = date[8..10].parse().unwrap_or(0);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return Err(ProtocolError::invalid_settings("settings.atmosphere.date is not a calendar date"));
    }
    Ok(())
}

fn is_hex_color(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

// ---------------------------------------------------------------------------
// Job still
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StillFormat {
    Png,
    Exr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Layer {
    Alpha,
    Depth,
    ObjectId,
    MaterialId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LayerFormat {
    Exr,
    Png,
}

/// Teto das amostras livres da captura (W35a). `0` continua sendo o auto legado.
// spec: ficha W35a (2026-11-26) — amostras de 1 a 65 536, mais "até eu parar".
pub const MAX_STILL_SAMPLES: u32 = 65_536;

/// `output` do pedido (`SCHEMAS §2.3`). `outputs[]` só existe no `done`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputSpec {
    /// Desktop; omitido no web (`dir` é opaco aqui: allowlist/canonicalização é outra camada).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dir: Option<String>,
    pub basename: String,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub formats: Vec<StillFormat>,
    #[serde(default)]
    pub samples: u32,
    /// "Até eu parar": sem alvo de amostras; acumula até `render.job.stop` (aditivo, W35a).
    #[serde(default, skip_serializing_if = "is_false")]
    pub until_stopped: bool,
    #[serde(default)]
    pub alpha: bool,
    #[serde(default)]
    pub layers: Vec<Layer>,
    #[serde(default = "default_layer_format")]
    pub layer_format: LayerFormat,
    #[serde(default)]
    pub object_id_map: bool,
}

impl OutputSpec {
    /// Valida contra o perfil desktop (compatibilidade): `dir` é obrigatório (`SCHEMAS §2.3`).
    pub fn validate(&self) -> Result<(), ProtocolError> {
        self.validate_for(LimitProfile::Desktop)
    }

    /// Valida forma e admissão por perfil (`SCHEMAS §2.3`, `PROTOCOLO §3.13`).
    ///
    /// Nome/caminho inválido é `bad_output` (camada de job, nunca `invalid_settings`); resolução
    /// acima do teto web é `unsupported`; faixas genéricas continuam `invalid_settings`. O desktop
    /// exige `dir`; no web ele é omitido.
    pub fn validate_for(&self, profile: LimitProfile) -> Result<(), ProtocolError> {
        if self.basename.is_empty()
            || self.basename.chars().count() > MAX_BASENAME_CHARS
            || !self.basename.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
            || self.basename.contains("..")
            || self.basename == "."
        {
            return Err(ProtocolError::bad_output("output.basename must match [A-Za-z0-9._-]{1,120} without '..'"));
        }
        if !(MIN_OUTPUT_DIM..=MAX_OUTPUT_DIM).contains(&self.width) || !(MIN_OUTPUT_DIM..=MAX_OUTPUT_DIM).contains(&self.height) {
            return Err(ProtocolError::invalid_settings(format!(
                "output.width/height outside {MIN_OUTPUT_DIM}..={MAX_OUTPUT_DIM}"
            )));
        }
        let pixels = u64::from(self.width) * u64::from(self.height);
        if pixels > MAX_OUTPUT_PIXELS {
            return Err(ProtocolError::invalid_settings("output exceeds 64 MP"));
        }
        if profile == LimitProfile::Web && (self.width > MAX_OUTPUT_DIM_WEB || self.height > MAX_OUTPUT_DIM_WEB || pixels > MAX_OUTPUT_PIXELS_WEB) {
            return Err(ProtocolError::new(
                crate::errors::ErrorCode::Unsupported,
                "output resolution is above hello.render.web.maxStillDim/maxStillMp",
            ));
        }
        if self.formats.is_empty() {
            return Err(ProtocolError::invalid_settings("output.formats needs at least one format"));
        }
        // W35a: 0 = auto (legado) e 1..=65536 = alvo livre; `untilStopped` dispensa o alvo.
        if self.samples > MAX_STILL_SAMPLES {
            return Err(ProtocolError::invalid_settings(format!("output.samples must be 0 or 1..={MAX_STILL_SAMPLES}")));
        }
        if !self.layers.is_empty() {
            return Err(ProtocolError::unsupported_feature("output.layers is contract-only in v1 and is refused (C16)"));
        }
        if self.object_id_map {
            return Err(ProtocolError::unsupported_feature("output.objectIdMap is v2 and is refused in v1 (C16)"));
        }
        if self.layer_format == LayerFormat::Png {
            return Err(ProtocolError::invalid_settings("output.layerFormat requires layers"));
        }
        if profile == LimitProfile::Desktop && self.dir.is_none() {
            return Err(ProtocolError::bad_output("output.dir is required on the desktop profile"));
        }
        if let Some(dir) = &self.dir {
            if dir.is_empty() || dir.contains('\0') {
                return Err(ProtocolError::bad_output("output.dir is empty or has NUL"));
            }
        }
        Ok(())
    }
}

/// Request de still (`SCHEMAS §2.1`); panorama/vídeo são F5.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StillRequest {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
    pub scene_revision: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera_rev: Option<u32>,
    pub camera: Camera,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings_rev: Option<u32>,
    pub settings: RenderSettings,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings_hash: Option<String>,
    pub output: OutputSpec,
    #[serde(default = "default_true")]
    pub deterministic: bool,
    #[serde(default = "default_seed")]
    pub seed: u32,
    #[serde(default = "default_deadline")]
    pub deadline_ms: u32,
}

impl StillRequest {
    pub(crate) fn validate(&self, limits: &crate::limits::ProtocolLimits) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)?;
        if let Some(id) = &self.envelope.id {
            if id != &self.job_id {
                return Err(ProtocolError::bad_request("jobId must equal the envelope id"));
            }
        }
        if let Some(hash) = &self.settings_hash {
            if !valid_blake3(hash) {
                return Err(ProtocolError::bad_request("settingsHash is not blake3:<64 hex>"));
            }
            // `SCHEMAS §1.3`/`PROTOCOLO §3.6`: hash presente tem de casar com o canônico do
            // settings. O hash zero cai aqui também. A forma canônica é a de `render-core`
            // (`CONTRATO-CENA §5.4`), a mesma que o TS usa em `renderSettingsHash`.
            let canonical = self.settings.canonical_hash();
            if hash != &canonical {
                return Err(ProtocolError::bad_request(format!(
                    "settingsHash does not match canonical settings ({canonical})"
                )));
            }
        }
        self.camera.validate()?;
        self.settings.validate()?;
        self.output.validate_for(limits.profile)?;
        if self.deadline_ms == 0 || self.deadline_ms > MAX_JOB_DEADLINE_MS {
            return Err(ProtocolError::invalid_settings(format!("deadlineMs must be 1..={MAX_JOB_DEADLINE_MS}")));
        }
        Ok(())
    }
}

fn validate_job_id(job_id: &str) -> Result<(), ProtocolError> {
    if job_id.is_empty()
        || job_id.chars().count() > MAX_JOB_ID_CHARS
        || !job_id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b':'))
    {
        return Err(ProtocolError::bad_request("jobId must be 1..=64 of [A-Za-z0-9._:-]"));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Job protocol
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobKind {
    Still,
    Panorama,
    Video,
}

/// Fase do job. Desconhecida é preservada (enum extensível, `PROTOCOLO §9.1 #6`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Phase(String);

impl Phase {
    pub const QUEUED: &'static str = "queued";
    pub const PREPARING: &'static str = "preparing";
    pub const BUILDING_BVH: &'static str = "building_bvh";
    pub const RENDERING: &'static str = "rendering";
    pub const DENOISING: &'static str = "denoising";
    pub const ENCODING: &'static str = "encoding";
    pub const WRITING: &'static str = "writing";
    pub const DONE: &'static str = "done";

    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn is_known(&self) -> bool {
        matches!(
            self.0.as_str(),
            Self::QUEUED | Self::PREPARING | Self::BUILDING_BVH | Self::RENDERING | Self::DENOISING | Self::ENCODING | Self::WRITING | Self::DONE
        )
    }
}

impl fmt::Display for Phase {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// `render.job.accepted` (plugin → host, opcional).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobAcceptedMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
    pub kind: JobKind,
    pub scene_revision: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimated_ms: Option<u64>,
}

/// `render.job.progress` (transiente, ≤ 10 Hz).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobProgressMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
    pub phase: Phase,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub done: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fraction: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub eta_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub samples_done: Option<u64>,
    /// W75: etapa da preparação que antecede as amostras (`pipelines | clouds | gi`). Aditivo:
    /// backend antigo omite o campo e o front mostra só a fase; desconhecida é preservada.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frame: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_frames: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub face: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strip: Option<u64>,
}

/// Um arquivo de `outputs[]` (`SCHEMAS §2.2`). Sem pixels: caminho/handle + hash + bytes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputFile {
    /// `color`, `exr`, `alpha`, `depth`, `objectId`, `materialId`, `panorama`, `video`,
    /// `objectIdMap`, `thumbnail`; desconhecido é preservado (extensível).
    pub kind: String,
    pub format: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handle: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    pub width: u32,
    pub height: u32,
    pub bytes: u64,
    pub hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_space: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icc: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fps: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frames: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

impl OutputFile {
    fn validate(&self) -> Result<(), ProtocolError> {
        if self.kind.is_empty() || self.format.is_empty() {
            return Err(ProtocolError::bad_request("outputs[].kind/format is empty"));
        }
        if self.path.is_none() && self.handle.is_none() {
            return Err(ProtocolError::bad_request("outputs[] needs path (desktop) or handle (web)"));
        }
        if self.width == 0 || self.height == 0 {
            return Err(ProtocolError::bad_request("outputs[].width/height is zero"));
        }
        if !valid_blake3(&self.hash) {
            return Err(ProtocolError::bad_request("outputs[].hash is not blake3:<64 hex>"));
        }
        Ok(())
    }
}

/// Backend de `stats`/`hello.gpu`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Backend {
    Vulkan,
    Metal,
    Dx12,
    Webgpu,
}

/// `stats` do `done` (diagnóstico; chaves extras são ignoradas).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub ms: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wall_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gpu_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub oidn_ms: Option<f64>,
    /// `true` quando a remoção de ruído (OIDN) rodou na imagem final; `false` quando foi pedida e não
    /// rodou (ver `denoise_warning`); ausente quando o usuário a desligou.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub denoised: Option<bool>,
    /// `"unavailable"` (biblioteca não carregou) ou `"failed"` (o filtro falhou): a UI avisa
    /// "Remoção de ruído indisponível" em vez de deixar a imagem crua passar despercebida.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub denoise_warning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub encode_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub write_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub samples: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub triangles: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draw_calls: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peak_vram_mb: Option<f64>,
    pub backend: Backend,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<CapturePreset>,
    /// Perfil de tempo por etapa da captura/vídeo (aditivo): objeto com `schema`, `totalMs`,
    /// `etapas` e, no vídeo, `quadros`. Ausente em clientes/versões antigas.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub perfil_etapas: Option<Value>,
}

/// `render.job.done` (terminal, plugin → host).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobDoneMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
    pub kind: JobKind,
    pub scene_revision: u32,
    pub settings_hash: String,
    pub seed: u32,
    #[serde(default)]
    pub frame_index: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exposure_ev: Option<f64>,
    pub outputs: Vec<OutputFile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<OutputFile>,
    pub stats: Stats,
}

/// `render.job.error` (terminal do job, sempre não fatal).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobErrorMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub job_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phase: Option<Phase>,
    pub code: crate::errors::JobErrorCode,
    pub message: String,
    pub retryable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<Value>,
}

/// `render.cancel` (host → plugin; idempotente).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderCancelMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
}

/// `render.job.stop` (host → plugin): encerra a acumulação e grava o still com as amostras
/// já feitas (W35a). Aditivo ao 1.2; idempotente como o `render.cancel`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderJobStopMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
}

impl CameraUpdateMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        self.camera.validate()
    }
}

impl SettingsSetMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        self.settings.validate()
    }
}

impl JobAcceptedMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)
    }
}

impl JobProgressMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)?;
        if let Some(fraction) = self.fraction {
            if !fraction.is_finite() || !(0.0..=1.0).contains(&fraction) {
                return Err(ProtocolError::bad_request("progress.fraction outside 0..=1"));
            }
        }
        if let (Some(done), Some(total)) = (self.done, self.total) {
            if done > total {
                return Err(ProtocolError::bad_request("progress.done is above total"));
            }
        }
        Ok(())
    }
}

impl JobDoneMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)?;
        if !valid_blake3(&self.settings_hash) {
            return Err(ProtocolError::bad_request("done.settingsHash is not blake3:<64 hex>"));
        }
        if let Some(ev) = self.exposure_ev {
            if !ev.is_finite() {
                return Err(ProtocolError::bad_request("done.exposureEv is not finite"));
            }
        }
        if self.outputs.is_empty() {
            return Err(ProtocolError::bad_request("done.outputs is empty"));
        }
        for output in &self.outputs {
            output.validate()?;
        }
        if !self.stats.ms.is_finite() || self.stats.ms < 0.0 {
            return Err(ProtocolError::bad_request("done.stats.ms is invalid"));
        }
        for value in [self.stats.wall_ms, self.stats.gpu_ms, self.stats.peak_vram_mb].into_iter().flatten() {
            if !value.is_finite() || value < 0.0 {
                return Err(ProtocolError::bad_request("done.stats has a negative or NaN timing"));
            }
        }
        Ok(())
    }
}

impl JobErrorMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if let Some(job_id) = &self.job_id {
            validate_job_id(job_id)?;
        }
        if self.message.is_empty() || self.message.len() > 4_096 {
            return Err(ProtocolError::bad_request("render.job.error message is empty or too long"));
        }
        Ok(())
    }
}

impl RenderCancelMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)
    }
}

impl RenderJobStopMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)
    }
}

/// Pausar o job em execução (vídeo entre quadros, `G-video`). Aditivo; idempotente.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderJobPauseMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
}

impl RenderJobPauseMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)
    }
}

/// Retomar o job pausado (`G-video`). Aditivo; idempotente.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderJobResumeMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
}

impl RenderJobResumeMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)
    }
}

/// Pausa a prévia ao vivo enquanto a aba fica inativa, fechada ou minimizada (aditivo).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPreviewPauseMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
}

impl RenderPreviewPauseMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        Ok(())
    }
}

/// Retoma a prévia ao vivo ao voltar para a aba ou restaurar o foco da janela (aditivo).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPreviewResumeMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
}

impl RenderPreviewResumeMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Pedido de vídeo por cenas (`render.video.request`, aditivo, G-video)
// ---------------------------------------------------------------------------

// spec: G-video — teto de FPS de saída para vídeo.
const MAX_VIDEO_FPS: u32 = 120;
// spec: G-video — duração máxima de um vídeo por cenas em segundos (1 hora).
const MAX_VIDEO_DURATION_S: f64 = 3_600.0;
// spec: G-video — teto de amostras por quadro do vídeo offline.
const MAX_VIDEO_SAMPLES_PER_FRAME: u32 = 1_024;
// spec: G-video — deadline máximo para geração de sequência de quadros de vídeo (2 horas).
pub const MAX_VIDEO_DEADLINE_MS: u32 = 7_200_000;

fn default_video_codec() -> String {
    "auto".to_owned()
}

fn default_video_bitrate() -> String {
    "maximum".to_owned()
}

fn default_video_format() -> String {
    "mp4".to_owned()
}

/// Tipo de transição entre dois pontos-chave do vídeo (`G-video`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VideoTransition {
    #[default]
    Smooth,
    Cut,
    Hold,
}

/// Qualidade por quadro do vídeo offline (`fast` = prévia, `final` = captura).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VideoQualityMode {
    Fast,
    #[default]
    Final,
}

/// Um ponto-chave na linha do tempo de `render.video.request`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoKeyframe {
    pub timestamp_seconds: f64,
    pub position: Vec3,
    pub look_at: Vec3,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub up: Option<Vec3>,
    pub fov_y: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hour: Option<f64>,
    /// Data opcional `AAAA-MM-DD` para interpolação contínua entre dias e meses. Aditivo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(default = "default_easing")]
    pub easing: String,
    #[serde(default = "default_true")]
    pub smooth_start_stop: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<VideoTransition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub animate_hour: Option<bool>,
    /// Trilha opcional de foco (m; `0` = auto, `0.1..=1000`). Aditivo (`G-profissional`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focus_distance_m: Option<f64>,
    /// Trilha opcional de abertura f-stop (`1..=32`). Aditivo (`G-profissional`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aperture_f_stop: Option<f64>,
}

fn default_easing() -> String {
    "smooth".to_owned()
}

fn is_valid_iso_date(date: &str) -> bool {
    let mut parts = date.trim().split('-');
    let (Some(ys), Some(ms), Some(ds), None) = (parts.next(), parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    if ys.len() != 4 || ms.len() != 2 || ds.len() != 2 {
        return false;
    }
    let (Ok(y), Ok(m), Ok(d)) = (ys.parse::<i32>(), ms.parse::<u32>(), ds.parse::<u32>()) else {
        return false;
    };
    if !(1..=12).contains(&m) {
        return false;
    }
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let max_day = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if leap {
                29
            } else {
                28
            }
        }
        _ => return false,
    };
    (1..=max_day).contains(&d)
}

/// Linha do tempo do vídeo por cenas.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoPath {
    pub fps: u32,
    pub duration_seconds: f64,
    #[serde(default = "default_video_bitrate")]
    pub bitrate: String,
    #[serde(default = "default_video_format")]
    pub format: String,
    #[serde(default = "default_video_codec")]
    pub codec: String,
    pub keyframes: Vec<VideoKeyframe>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quality_mode: Option<VideoQualityMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub samples_per_frame: Option<u32>,
}

/// Especificação de saída de vídeo (`<dir>/<basename>/frame_00001.png`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoOutputSpec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dir: Option<String>,
    pub basename: String,
    pub width: u32,
    pub height: u32,
    #[serde(default = "default_video_format")]
    pub format: String,
    #[serde(default)]
    pub alpha: bool,
}

impl VideoOutputSpec {
    pub fn validate_for(&self, profile: LimitProfile) -> Result<(), ProtocolError> {
        if self.basename.is_empty()
            || self.basename.chars().count() > MAX_BASENAME_CHARS
            || !self.basename.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
            || self.basename.contains("..")
            || self.basename == "."
        {
            return Err(ProtocolError::bad_output("output.basename must match [A-Za-z0-9._-]{1,120} without '..'"));
        }
        if !(MIN_OUTPUT_DIM..=MAX_OUTPUT_DIM).contains(&self.width) || !(MIN_OUTPUT_DIM..=MAX_OUTPUT_DIM).contains(&self.height) {
            return Err(ProtocolError::invalid_settings(format!(
                "output.width/height outside {MIN_OUTPUT_DIM}..={MAX_OUTPUT_DIM}"
            )));
        }
        let pixels = u64::from(self.width) * u64::from(self.height);
        if pixels > MAX_OUTPUT_PIXELS {
            return Err(ProtocolError::invalid_settings("output exceeds 64 MP"));
        }
        if profile == LimitProfile::Web && (self.width > MAX_OUTPUT_DIM_WEB || self.height > MAX_OUTPUT_DIM_WEB || pixels > MAX_OUTPUT_PIXELS_WEB) {
            return Err(ProtocolError::new(
                crate::errors::ErrorCode::Unsupported,
                "output resolution is above web limit",
            ));
        }
        if !matches!(self.format.as_str(), "mp4" | "mov" | "png") {
            return Err(ProtocolError::invalid_settings("video output.format must be mp4, mov or png"));
        }
        if self.alpha {
            return Err(ProtocolError::invalid_settings("video output.alpha must be false"));
        }
        if profile == LimitProfile::Desktop && self.dir.is_none() {
            return Err(ProtocolError::bad_output("output.dir is required on the desktop profile"));
        }
        if let Some(dir) = &self.dir {
            if dir.is_empty() || dir.contains('\0') {
                return Err(ProtocolError::bad_output("output.dir is empty or has NUL"));
            }
        }
        Ok(())
    }
}

/// Request de vídeo (`render.video.request`, `SCHEMAS §2` + `G-video`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoRequest {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub job_id: String,
    pub scene_revision: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera_rev: Option<u32>,
    pub camera: Camera,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings_rev: Option<u32>,
    pub settings: RenderSettings,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings_hash: Option<String>,
    pub path: VideoPath,
    pub output: VideoOutputSpec,
    #[serde(default = "default_true")]
    pub deterministic: bool,
    #[serde(default = "default_seed")]
    pub seed: u32,
    #[serde(default = "default_deadline")]
    pub deadline_ms: u32,
}

impl VideoRequest {
    pub(crate) fn validate(&self, limits: &crate::limits::ProtocolLimits) -> Result<(), ProtocolError> {
        validate_job_id(&self.job_id)?;
        if let Some(id) = &self.envelope.id {
            if id != &self.job_id {
                return Err(ProtocolError::bad_request("jobId must equal the envelope id"));
            }
        }
        if let Some(hash) = &self.settings_hash {
            if !valid_blake3(hash) {
                return Err(ProtocolError::bad_request("settingsHash is not blake3:<64 hex>"));
            }
            let canonical = self.settings.canonical_hash();
            if hash != &canonical {
                return Err(ProtocolError::bad_request(format!(
                    "settingsHash does not match canonical settings ({canonical})"
                )));
            }
        }
        self.camera.validate()?;
        self.settings.validate()?;
        self.output.validate_for(limits.profile)?;
        if self.path.fps == 0 || self.path.fps > MAX_VIDEO_FPS {
            return Err(ProtocolError::invalid_settings(format!("path.fps must be 1..={MAX_VIDEO_FPS}")));
        }
        if !self.path.duration_seconds.is_finite() || self.path.duration_seconds <= 0.0 || self.path.duration_seconds > MAX_VIDEO_DURATION_S {
            return Err(ProtocolError::invalid_settings(format!(
                "path.durationSeconds must be > 0 and <= {MAX_VIDEO_DURATION_S}"
            )));
        }
        if self.path.keyframes.len() < 2 {
            return Err(ProtocolError::invalid_settings("path.keyframes needs at least 2 entries"));
        }
        let mut last_t = -1.0_f64;
        for kf in &self.path.keyframes {
            if !kf.timestamp_seconds.is_finite() || kf.timestamp_seconds < 0.0 || kf.timestamp_seconds < last_t {
                return Err(ProtocolError::invalid_settings("path.keyframes[].timestampSeconds must be monotonic >= 0"));
            }
            last_t = kf.timestamp_seconds;
            if !kf.position.is_finite() || !kf.look_at.is_finite() || kf.up.as_ref().is_some_and(|u| !u.is_finite()) {
                return Err(ProtocolError::invalid_settings("path.keyframes[] has non-finite vector"));
            }
            if !kf.fov_y.is_finite() || kf.fov_y <= 0.0 || kf.fov_y > std::f64::consts::PI {
                return Err(ProtocolError::invalid_settings("path.keyframes[].fovY out of range"));
            }
            if let Some(h) = kf.hour {
                if !h.is_finite() || !(0.0..=24.0).contains(&h) {
                    return Err(ProtocolError::invalid_settings("path.keyframes[].hour must be 0..=24"));
                }
            }
            if let Some(date) = kf.date.as_deref() {
                if !is_valid_iso_date(date) {
                    return Err(ProtocolError::invalid_settings("path.keyframes[].date must be YYYY-MM-DD"));
                }
            }
            if let Some(dist) = kf.focus_distance_m {
                focus_distance(dist)?;
            }
            if let Some(aperture) = kf.aperture_f_stop {
                range("path.keyframes[].apertureFStop", aperture, 1.0, 32.0)?;
            }
        }
        if let Some(samples) = self.path.samples_per_frame {
            if samples == 0 || samples > MAX_VIDEO_SAMPLES_PER_FRAME {
                return Err(ProtocolError::invalid_settings(format!(
                    "path.samplesPerFrame must be 1..={MAX_VIDEO_SAMPLES_PER_FRAME}"
                )));
            }
        }
        if self.deadline_ms == 0 || self.deadline_ms > MAX_VIDEO_DEADLINE_MS {
            return Err(ProtocolError::invalid_settings(format!("deadlineMs must be 1..={MAX_VIDEO_DEADLINE_MS}")));
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Conta-gotas não-bloqueante (`render.pick` / `render.pick.result`) & esferas PBR
// ---------------------------------------------------------------------------

/// `render.pick` (host → plugin, `G-materiais-vivo`): consulta 1 pixel por coordenadas normalizadas `0..1`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPickMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub x: f32,
    pub y: f32,
}

impl RenderPickMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if !self.x.is_finite() || !(0.0..=1.0).contains(&self.x) || !self.y.is_finite() || !(0.0..=1.0).contains(&self.y) {
            return Err(ProtocolError::bad_request("render.pick coordinates x/y must be finite in 0..=1"));
        }
        Ok(())
    }
}

/// Origem do material retornado pelo pick.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PickOrigem {
    #[default]
    Projeto,
    Bloco,
    Componente,
}

/// `render.pick.result` (plugin → host, `G-materiais-vivo`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPickResultMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub hit: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entity_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub material_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw_material_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origem: Option<PickOrigem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot_id: Option<String>,
}

impl RenderPickResultMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        Ok(())
    }
}

/// Ambiente de iluminação/fundo da esfera de prévia PBR (`G-profissional`, aditivo).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StudioPreset {
    #[default]
    Neutral,
    Light,
    Dark,
    /// Céu aberto e chão de grama (aditivo 0.2.9).
    Exterior,
}

/// `render.materialPreview` (host → plugin, `G-materiais-vivo`): renderiza esfera PBR em cena fixa "estúdio".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderMaterialPreviewMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub hash: String,
    pub size: u32,
    pub material: serde_json::Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub textures: Option<Vec<serde_json::Value>>,
    /// Fundo/iluminação do estúdio (`neutral` por omissão). Aditivo (`G-profissional`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub studio: Option<StudioPreset>,
}

impl RenderMaterialPreviewMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        let valid_hash = self.hash.len() >= 4 && self.hash.len() <= 64 && self.hash.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
        if !valid_hash {
            return Err(ProtocolError::bad_request("render.materialPreview.hash invalid"));
        }
        if self.size != 96 && self.size != 256 {
            return Err(ProtocolError::bad_request("render.materialPreview.size must be 96 or 256"));
        }
        if !self.material.is_object() {
            return Err(ProtocolError::bad_request("render.materialPreview.material must be an object"));
        }
        Ok(())
    }
}

/// `render.materialPreview.result` (plugin → host, `G-materiais-vivo`).
/// Carrega `thumbBase64` (PNG sem prefixo `data:image/` para manter o portão anti-imagem dos pedidos).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderMaterialPreviewResultMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub hash: String,
    pub size: u32,
    pub mime: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumb_base64: Option<String>,
    #[serde(default)]
    pub cached: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl RenderMaterialPreviewResultMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if self.hash.is_empty() || self.mime.is_empty() || (self.size != 96 && self.size != 256) {
            return Err(ProtocolError::bad_request("render.materialPreview.result invalid fields"));
        }
        Ok(())
    }
}

/// Etapas reais de preparo no servidor até o primeiro quadro estabilizar (Pilar 3 / G-estabilidade).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PrepareStage {
    MateriaisShaders,
    Iluminacao,
    Pronto,
}

/// Notificação aditiva de progresso do preparo da prévia (`t = "render.prepare.stage"`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPrepareStageMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub stage: PrepareStage,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warmup_hit: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub elapsed_ms: Option<f64>,
}

/// Estado do pré-aquecimento da captura (`render.warmup`): pendente, pronto ou falhou.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WarmupState {
    Pendente,
    Pronto,
    Falhou,
}

/// Notificação aditiva e opcional do pré-aquecimento da captura (`t = "render.warmup"`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderWarmupMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub state: WarmupState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub elapsed_ms: Option<f64>,
}

impl RenderWarmupMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if let Some(ms) = self.elapsed_ms {
            if !ms.is_finite() || ms < 0.0 {
                return Err(ProtocolError::bad_request("render.warmup.elapsedMs invalid"));
            }
        }
        Ok(())
    }
}

impl RenderPrepareStageMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if let Some(ms) = self.elapsed_ms {
            if !ms.is_finite() || ms < 0.0 {
                return Err(ProtocolError::bad_request("render.prepare.stage.elapsedMs invalid"));
            }
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Contrato v2 do render (aditivo): viewport, estado e estatísticas da prévia
// ---------------------------------------------------------------------------

/// `viewport.rect` (interface → render, contrato v2): retângulo visível do palco em pixels CSS.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewportRectMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub scale: f64,
    pub visible: bool,
}

impl ViewportRectMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        for (name, value) in [
            ("x", self.x),
            ("y", self.y),
            ("width", self.width),
            ("height", self.height),
            ("scale", self.scale),
        ] {
            if !value.is_finite() {
                return Err(ProtocolError::bad_request(format!("viewport.rect.{name} is not finite")));
            }
        }
        if self.width < 0.0 || self.height < 0.0 {
            return Err(ProtocolError::bad_request("viewport.rect width/height must not be negative"));
        }
        if self.scale <= 0.0 {
            return Err(ProtocolError::bad_request("viewport.rect.scale must be positive"));
        }
        Ok(())
    }
}

/// Modo do renderizador no contrato v2 (`render.state.mode`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RenderStateMode {
    Interactive,
    Refining,
    Converged,
}

/// `render.state` (render → interface, contrato v2): modo e progresso do refino.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderStateMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub mode: RenderStateMode,
    pub samples: u32,
    pub target_samples: u32,
}

impl RenderStateMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if self.target_samples > 0 && self.samples > self.target_samples {
            return Err(ProtocolError::bad_request("render.state.samples is above targetSamples"));
        }
        Ok(())
    }
}

/// `render.stats` (render → interface, contrato v2): medição por quadro da prévia.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderStatsMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub fps: f64,
    pub frame_ms: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gpu_ms: Option<f64>,
    pub render_scale: f64,
    pub width: u32,
    pub height: u32,
    /// Nível efetivo da máquina (`basico|medio|alto|referencia`, aditivo FP-29).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<NivelQualidade>,
    /// Nível de economia do controlador (`0..=3`, aditivo FP-29).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub economy: Option<u8>,
}

impl RenderStatsMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if !self.fps.is_finite() || self.fps < 0.0 {
            return Err(ProtocolError::bad_request("render.stats.fps invalid"));
        }
        if !self.frame_ms.is_finite() || self.frame_ms < 0.0 {
            return Err(ProtocolError::bad_request("render.stats.frameMs invalid"));
        }
        if let Some(gpu_ms) = self.gpu_ms {
            if !gpu_ms.is_finite() || gpu_ms < 0.0 {
                return Err(ProtocolError::bad_request("render.stats.gpuMs invalid"));
            }
        }
        if !self.render_scale.is_finite() || self.render_scale <= 0.0 {
            return Err(ProtocolError::bad_request("render.stats.renderScale invalid"));
        }
        if let Some(economy) = self.economy {
            if economy > 3 {
                return Err(ProtocolError::bad_request("render.stats.economy invalid"));
            }
        }
        Ok(())
    }
}

/// `render.perf.set` (interface → render, aditivo FP-30): preferência manual da máquina fora do hash.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPerfSetMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<EscolhaNivelMaquina>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_scale_pct: Option<u32>,
}

impl RenderPerfSetMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if let Some(pct) = self.min_scale_pct {
            if !(MOVING_RENDER_SCALE_MIN..=MOVING_RENDER_SCALE_MAX).contains(&pct) {
                return Err(ProtocolError::bad_request(format!(
                    "render.perf.set.minScalePct = {pct} outside {MOVING_RENDER_SCALE_MIN}..={MOVING_RENDER_SCALE_MAX}"
                )));
            }
        }
        Ok(())
    }
}

/// `render.highlight.set` (interface → render, aditivo 0.2.9): materiais a destacar no palco (conta-gotas).
///
/// Overlay do motor: não altera cena, materiais nem hash de settings. Lista vazia desliga o destaque.
/// `modo` `pulse` mistura verde translúcido pulsando por ~1 s e depois vira contorno; `outline` vai
/// direto ao contorno (painel já aberto).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderHighlightSetMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub material_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<HighlightMode>,
}

/// Modo inicial do destaque.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HighlightMode {
    Pulse,
    Outline,
}

/// Teto de materiais num destaque (defesa contra mensagens enormes).
pub const HIGHLIGHT_MAX_MATERIALS: usize = 256;

impl RenderHighlightSetMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if self.material_ids.len() > HIGHLIGHT_MAX_MATERIALS {
            return Err(ProtocolError::bad_request(format!(
                "render.highlight.set.materialIds excede {HIGHLIGHT_MAX_MATERIALS}"
            )));
        }
        if self.material_ids.iter().any(|id| id.is_empty() || id.len() > 256) {
            return Err(ProtocolError::bad_request("render.highlight.set.materialIds contém id vazio ou longo demais"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod highlight_tests {
    use super::*;

    #[test]
    fn highlight_roundtrip_e_validacao() {
        let ok = r#"{"t":"render.highlight.set","seq":3,"materialIds":["mat_tinta"],"mode":"pulse"}"#;
        let msg = crate::envelope::decode_str(ok, &crate::ProtocolLimits::desktop()).unwrap();
        let raw = msg.encode_canonical_string().unwrap();
        assert!(raw.contains("\"t\":\"render.highlight.set\""));
        assert_eq!(crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap(), msg);
        let vazio = r#"{"t":"render.highlight.set","seq":4,"materialIds":[]}"#;
        assert!(crate::envelope::decode_str(vazio, &crate::ProtocolLimits::desktop()).is_ok());
        let ruim = r#"{"t":"render.highlight.set","seq":5,"materialIds":[""]}"#;
        assert!(crate::envelope::decode_str(ruim, &crate::ProtocolLimits::desktop()).is_err());
        let sem = r#"{"t":"render.highlight.set","seq":6}"#;
        assert!(crate::envelope::decode_str(sem, &crate::ProtocolLimits::desktop()).is_err());
    }
}

#[cfg(test)]
mod samples_tests {
    use super::*;

    fn spec(samples: u32, until_stopped: bool) -> OutputSpec {
        OutputSpec {
            dir: Some("/tmp/render".to_owned()),
            basename: "captura".to_owned(),
            width: 320,
            height: 320,
            formats: vec![StillFormat::Png],
            samples,
            until_stopped,
            alpha: false,
            layers: Vec::new(),
            layer_format: LayerFormat::Exr,
            object_id_map: false,
        }
    }

    #[test]
    fn amostras_aceitam_enum_legado_e_inteiro_livre_ate_65536() {
        for samples in [0, 1, 16, 32, 64, 128, 256, 1_000, MAX_STILL_SAMPLES] {
            spec(samples, false).validate().unwrap_or_else(|error| panic!("{samples}: {error}"));
        }
        assert_eq!(MAX_STILL_SAMPLES, 65_536);
        let error = spec(MAX_STILL_SAMPLES + 1, false).validate().expect_err("acima do teto");
        assert!(error.message.contains("65536"), "{}", error.message);
    }

    #[test]
    fn ate_parar_dispensa_o_alvo_mas_o_campo_continua_valido() {
        spec(1, true).validate().unwrap();
        // `untilStopped` falso não vai ao fio (contrato antigo preservado).
        let json = serde_json::to_value(spec(64, false)).unwrap();
        assert!(json.get("untilStopped").is_none());
        let json = serde_json::to_value(spec(64, true)).unwrap();
        assert_eq!(json["untilStopped"], true);
    }

    /// W75: `stage` é aditivo. O backend novo o envia quando presente; o antigo (sem o campo)
    /// continua desserializando/montando a mesma mensagem.
    #[test]
    fn etapa_da_preparacao_e_aditiva_no_progresso() {
        let envelope = Envelope { seq: None, id: None, re: None };
        let novo = JobProgressMsg {
            envelope: envelope.clone(),
            job_id: "job_w75".to_owned(),
            phase: Phase::new(Phase::PREPARING),
            unit: None,
            done: None,
            total: None,
            fraction: Some(0.125),
            eta_ms: None,
            samples_done: None,
            stage: Some("clouds".to_owned()),
            frame: None,
            total_frames: None,
            face: None,
            strip: None,
        };
        novo.validate().unwrap();
        let json = serde_json::to_value(&novo).unwrap();
        assert_eq!(json["stage"], "clouds");
        let voltou: JobProgressMsg = serde_json::from_value(json).unwrap();
        assert_eq!(voltou.stage.as_deref(), Some("clouds"));

        let antigo: JobProgressMsg = serde_json::from_value(serde_json::json!({
            "t": "render.job.progress",
            "jobId": "job_w75",
            "phase": "rendering",
            "fraction": 0.53,
            "samplesDone": 1
        }))
        .unwrap();
        assert_eq!(antigo.stage, None);
        // Omitido no fio: um consumidor antigo não vê o campo.
        assert!(serde_json::to_value(&antigo).unwrap().get("stage").is_none());
    }

    #[test]
    fn render_prepare_stage_round_trips_com_etapas_reais() {
        let msg = crate::envelope::Message::RenderPrepareStage(RenderPrepareStageMsg {
            envelope: Envelope::default(),
            stage: PrepareStage::MateriaisShaders,
            warmup_hit: Some(true),
            elapsed_ms: Some(12.5),
        });
        let raw = serde_json::to_string(&msg).unwrap();
        assert!(raw.contains("\"render.prepare.stage\""));
        assert!(raw.contains("\"materiais-shaders\""));
        let decoded = crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap();
        assert_eq!(decoded.kind(), crate::envelope::MessageKind::RenderPrepareStage);
    }

    #[test]
    fn render_warmup_round_trips_com_estados_opcionais() {
        for (state, texto) in [
            (WarmupState::Pendente, "pendente"),
            (WarmupState::Pronto, "pronto"),
            (WarmupState::Falhou, "falhou"),
        ] {
            let msg = crate::envelope::Message::RenderWarmup(RenderWarmupMsg {
                envelope: Envelope::default(),
                state,
                elapsed_ms: Some(25.0),
            });
            let raw = serde_json::to_string(&msg).unwrap();
            assert!(raw.contains("\"render.warmup\""));
            assert!(raw.contains(&format!("\"{texto}\"")));
            let decoded = crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap();
            assert_eq!(decoded.kind(), crate::envelope::MessageKind::RenderWarmup);
            assert!(!decoded.kind().requires_ack());
            assert!(decoded.kind().is_transient());
        }
        let sem_tempo: RenderWarmupMsg = serde_json::from_value(serde_json::json!({
            "t": "render.warmup",
            "state": "falhou"
        }))
        .unwrap();
        assert_eq!(sem_tempo.elapsed_ms, None);
        assert!(serde_json::to_value(&sem_tempo).unwrap().get("elapsedMs").is_none());
    }

    #[test]
    fn video_request_e_pause_roundtrip_validam() {
        let limits = crate::limits::ProtocolLimits::desktop();
        let camera: Camera = serde_json::from_value(serde_json::json!({
            "projection": "perspective",
            "position": { "x": 0.0, "y": 2.0, "z": 5.0 },
            "target": { "x": 0.0, "y": 1.0, "z": 0.0 },
            "up": { "x": 0.0, "y": 1.0, "z": 0.0 },
            "fovY": 1.0
        }))
        .unwrap();
        let settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
        let req = VideoRequest {
            envelope: Envelope {
                seq: Some(4),
                id: Some("video-1".to_owned()),
                re: None,
            },
            job_id: "video-1".to_owned(),
            scene_revision: 1,
            camera_rev: Some(1),
            camera,
            settings_rev: Some(1),
            settings,
            settings_hash: None,
            path: VideoPath {
                fps: 30,
                duration_seconds: 4.0,
                bitrate: "maximum".to_owned(),
                format: "mp4".to_owned(),
                codec: "auto".to_owned(),
                keyframes: vec![
                    VideoKeyframe {
                        timestamp_seconds: 0.0,
                        position: Vec3 { x: 0.0, y: 2.0, z: 5.0 },
                        look_at: Vec3 { x: 0.0, y: 1.0, z: 0.0 },
                        up: Some(Vec3 { x: 0.0, y: 1.0, z: 0.0 }),
                        fov_y: 1.0,
                        hour: Some(9.0),
                        date: None,
                        easing: "ease-in-out".to_owned(),
                        smooth_start_stop: true,
                        transition: Some(VideoTransition::Smooth),
                        animate_hour: Some(true),
                        focus_distance_m: Some(4.5),
                        aperture_f_stop: Some(2.8),
                    },
                    VideoKeyframe {
                        timestamp_seconds: 4.0,
                        position: Vec3 { x: 4.0, y: 2.0, z: 5.0 },
                        look_at: Vec3 { x: 0.0, y: 1.0, z: 0.0 },
                        up: Some(Vec3 { x: 0.0, y: 1.0, z: 0.0 }),
                        fov_y: 1.0,
                        hour: Some(17.0),
                        date: None,
                        easing: "linear".to_owned(),
                        smooth_start_stop: true,
                        transition: Some(VideoTransition::Smooth),
                        animate_hour: Some(false),
                        focus_distance_m: Some(10.0),
                        aperture_f_stop: Some(5.6),
                    },
                ],
                quality_mode: Some(VideoQualityMode::Final),
                samples_per_frame: Some(16),
            },
            output: VideoOutputSpec {
                dir: Some("/tmp/render".to_owned()),
                basename: "tour".to_owned(),
                width: 1280,
                height: 720,
                format: "mp4".to_owned(),
                alpha: false,
            },
            deterministic: true,
            seed: 42,
            deadline_ms: 300_000,
        };
        req.validate(&limits).unwrap();
        let pause = RenderJobPauseMsg {
            envelope: Envelope {
                seq: Some(5),
                id: None,
                re: None,
            },
            job_id: "video-1".to_owned(),
        };
        pause.validate().unwrap();

        let pick = RenderPickMsg {
            envelope: Envelope {
                seq: Some(6),
                id: Some("pick-1".to_owned()),
                re: None,
            },
            x: 0.5,
            y: 0.25,
        };
        pick.validate().unwrap();
        let bad_pick = RenderPickMsg {
            envelope: Envelope {
                seq: Some(7),
                id: None,
                re: None,
            },
            x: 1.5,
            y: 0.5,
        };
        assert!(bad_pick.validate().is_err());

        let preview = RenderMaterialPreviewMsg {
            envelope: Envelope {
                seq: Some(8),
                id: Some("mp-1".to_owned()),
                re: None,
            },
            hash: "0123456789abcdef".to_owned(),
            size: 256,
            material: serde_json::json!({ "id": "mat_1", "name": "Carvalho", "color": "#b09065", "gloss": 0.4, "opacity": 1.0 }),
            textures: None,
            studio: Some(StudioPreset::Dark),
        };
        preview.validate().unwrap();
        let preview_json = serde_json::to_value(&preview).unwrap();
        assert_eq!(preview_json["studio"], "dark");
    }

    fn envelope(seq: u32) -> Envelope {
        Envelope {
            seq: Some(seq),
            id: None,
            re: None,
        }
    }

    #[test]
    fn viewport_rect_round_trips_e_valida() {
        let msg = crate::envelope::Message::ViewportRect(ViewportRectMsg {
            envelope: envelope(11),
            x: 0.0,
            y: 64.5,
            width: 1280.0,
            height: 720.0,
            scale: 1.5,
            visible: true,
        });
        let raw = msg.encode_canonical_string().unwrap();
        assert!(raw.contains("\"t\":\"viewport.rect\""));
        assert!(raw.contains("\"scale\":1.5"));
        assert!(raw.contains("\"visible\":true"));
        let decoded = crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap();
        assert_eq!(decoded.kind(), crate::envelope::MessageKind::ViewportRect);
        assert_eq!(decoded, msg);

        let bad = crate::envelope::Message::ViewportRect(ViewportRectMsg {
            envelope: envelope(12),
            x: 0.0,
            y: 0.0,
            width: -1.0,
            height: 720.0,
            scale: 1.0,
            visible: true,
        });
        assert_eq!(
            crate::envelope::decode_str(&bad.encode_canonical_string().unwrap(), &crate::ProtocolLimits::desktop())
                .unwrap_err()
                .code,
            crate::errors::ErrorCode::BadRequest
        );
    }

    #[test]
    fn render_state_e_render_stats_round_trip() {
        let state = crate::envelope::Message::RenderState(RenderStateMsg {
            envelope: envelope(13),
            mode: RenderStateMode::Refining,
            samples: 64,
            target_samples: 256,
        });
        let raw = state.encode_canonical_string().unwrap();
        assert!(raw.contains("\"t\":\"render.state\""));
        assert!(raw.contains("\"mode\":\"refining\""));
        let decoded = crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap();
        assert_eq!(decoded, state);

        let stats = crate::envelope::Message::RenderStats(RenderStatsMsg {
            envelope: envelope(14),
            fps: 59.94,
            frame_ms: 16.7,
            gpu_ms: Some(9.5),
            render_scale: 0.67,
            width: 1280,
            height: 720,
            level: Some(NivelQualidade::Alto),
            economy: Some(2),
        });
        let raw = stats.encode_canonical_string().unwrap();
        assert!(raw.contains("\"t\":\"render.stats\""));
        assert!(raw.contains("\"frameMs\":16.7"));
        assert!(raw.contains("\"gpuMs\":9.5"));
        assert!(raw.contains("\"level\":\"alto\""));
        assert!(raw.contains("\"economy\":2"));
        let decoded = crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap();
        assert_eq!(decoded, stats);

        let sem_gpu = crate::envelope::Message::RenderStats(RenderStatsMsg {
            envelope: envelope(15),
            fps: 30.0,
            frame_ms: 33.3,
            gpu_ms: None,
            render_scale: 0.5,
            width: 640,
            height: 360,
            level: None,
            economy: None,
        });
        let raw = sem_gpu.encode_canonical_string().unwrap();
        assert!(!raw.contains("gpuMs"));
        assert!(!raw.contains("\"level\""));
        assert!(!raw.contains("\"economy\""));
        assert_eq!(crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap(), sem_gpu);

        let errado = r#"{"t":"render.stats","fps":60,"frameMs":16,"renderScale":1,"width":10,"height":10,"economy":4}"#;
        assert!(crate::envelope::decode_str(errado, &crate::ProtocolLimits::desktop()).is_err());

        let perf = crate::envelope::Message::RenderPerfSet(RenderPerfSetMsg {
            envelope: envelope(16),
            level: Some(EscolhaNivelMaquina::Basico),
            min_scale_pct: Some(67),
        });
        let raw = perf.encode_canonical_string().unwrap();
        assert!(raw.contains("\"t\":\"render.perf.set\""));
        assert!(raw.contains("\"level\":\"basico\""));
        assert!(raw.contains("\"minScalePct\":67"));
        assert_eq!(crate::envelope::decode_str(&raw, &crate::ProtocolLimits::desktop()).unwrap(), perf);

        let perf_bad = r#"{"t":"render.perf.set","seq":17,"minScalePct":40}"#;
        assert!(crate::envelope::decode_str(perf_bad, &crate::ProtocolLimits::desktop()).is_err());
    }

    #[test]
    fn preview_pause_resume_roundtrip_and_capabilities() {
        let pause = crate::envelope::Message::PreviewPause(RenderPreviewPauseMsg { envelope: envelope(18) });
        let raw_pause = pause.encode_canonical_string().unwrap();
        assert!(raw_pause.contains("\"t\":\"render.preview.pause\""));
        let dec_pause = crate::envelope::decode_str(&raw_pause, &crate::ProtocolLimits::desktop()).unwrap();
        assert_eq!(dec_pause, pause);
        assert!(dec_pause.check_capability(&["render.control".to_owned()]).is_ok());
        assert!(dec_pause.check_capability(&[]).is_err());

        let resume = crate::envelope::Message::PreviewResume(RenderPreviewResumeMsg { envelope: envelope(19) });
        let raw_resume = resume.encode_canonical_string().unwrap();
        assert!(raw_resume.contains("\"t\":\"render.preview.resume\""));
        let dec_resume = crate::envelope::decode_str(&raw_resume, &crate::ProtocolLimits::desktop()).unwrap();
        assert_eq!(dec_resume, resume);
        assert!(dec_resume.check_capability(&["render.control".to_owned()]).is_ok());
        assert!(dec_resume.check_capability(&[]).is_err());
    }

    #[test]
    fn cloud_wispiness_optional_and_validated() {
        let raw = include_str!("../../../../tests/render/contract/fixtures/settings.default.json");
        let mut settings: RenderSettings = serde_json::from_str(raw).unwrap();
        assert_eq!(settings.atmosphere.clouds.wispiness, None);
        assert!(settings.validate().is_ok());
        settings.atmosphere.clouds.wispiness = Some(0.65);
        let encoded = serde_json::to_string(&settings).unwrap();
        assert!(encoded.contains("\"wispiness\":0.65"));
        let decoded: RenderSettings = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded.atmosphere.clouds.wispiness, Some(0.65));
        assert!(decoded.validate().is_ok());
        settings.atmosphere.clouds.wispiness = Some(1.25);
        assert!(settings.validate().is_err());
    }
}
