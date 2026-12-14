//! Handshake, negociação e capacidades (`PROTOCOLO §2`).
//!
//! `render` é opcional: um plugin 1.1 que não desenha não manda o bloco. `texture`, `web` e `shm`
//! são **aditivos** e opcionais: a ausência é válida e significa o comportamento 1.2 sem esta
//! revisão (`PROTOCOLO §2.1`, `§9.1`). Este módulo não abre socket, não lê token e não conhece
//! caminho de arquivo.

use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::envelope::{Envelope, MessageKind};
use crate::errors::ProtocolError;
use crate::limits::{ProtocolLimits, MAX_OUTPUT_PIXELS_WEB};
use crate::render::Backend;

/// Faixa de versões de protocolo aceita.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProtocolRange {
    pub min: String,
    pub max: String,
}

impl ProtocolRange {
    pub fn new(min: impl Into<String>, max: impl Into<String>) -> Self {
        Self {
            min: min.into(),
            max: max.into(),
        }
    }

    pub fn validate(&self) -> Result<(ProtocolVersion, ProtocolVersion), ProtocolError> {
        let min = ProtocolVersion::from_str(&self.min).map_err(|_| ProtocolError::bad_request(format!("protocol.min {:?} is not major.minor", self.min)))?;
        let max = ProtocolVersion::from_str(&self.max).map_err(|_| ProtocolError::bad_request(format!("protocol.max {:?} is not major.minor", self.max)))?;
        if min > max {
            return Err(ProtocolError::bad_request("protocol.min is above protocol.max"));
        }
        Ok((min, max))
    }
}

/// Versão `major.minor` do protocolo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ProtocolVersion {
    pub major: u32,
    pub minor: u32,
}

impl ProtocolVersion {
    pub const fn new(major: u32, minor: u32) -> Self {
        Self { major, minor }
    }

    pub const fn v1_1() -> Self {
        Self::new(1, 1)
    }

    pub const fn v1_2() -> Self {
        Self::new(1, 2)
    }
}

impl fmt::Display for ProtocolVersion {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}", self.major, self.minor)
    }
}

impl FromStr for ProtocolVersion {
    type Err = ();

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        let (major, minor) = value.split_once('.').ok_or(())?;
        if major.is_empty() || minor.is_empty() || minor.contains('.') {
            return Err(());
        }
        let major = major.parse().map_err(|_| ())?;
        let minor = minor.parse().map_err(|_| ())?;
        Ok(Self { major, minor })
    }
}

/// Escolhe a maior versão comum do **mesmo major** (`PROTOCOLO §2.4`).
///
/// Sem interseção de major é `unsupported_version` fatal. Host/plugin 1.1 negociam 1.1; 1.2/1.2
/// negociam 1.2; 1.2/2.x é `unsupported_version`.
pub fn negotiate_protocol(host: &ProtocolRange, plugin: &ProtocolRange) -> Result<ProtocolVersion, ProtocolError> {
    let (host_min, host_max) = host.validate()?;
    let (plugin_min, plugin_max) = plugin.validate()?;

    let first_major = host_min.major.max(plugin_min.major);
    let last_major = host_max.major.min(plugin_max.major);
    if first_major > last_major {
        return Err(ProtocolError::unsupported_version(format!(
            "no protocol major in common (host {}..{}, plugin {}..{})",
            host_min, host_max, plugin_min, plugin_max
        )));
    }

    let mut major = last_major;
    loop {
        let lower = if major == host_min.major { host_min.minor } else { 0 };
        let lower = if major == plugin_min.major { lower.max(plugin_min.minor) } else { lower };
        let upper = if major == host_max.major { host_max.minor } else { u32::MAX };
        let upper = if major == plugin_max.major { upper.min(plugin_max.minor) } else { upper };
        if lower <= upper {
            return Ok(ProtocolVersion::new(major, upper));
        }
        if major == first_major || major == 0 {
            break;
        }
        major -= 1;
    }
    Err(ProtocolError::unsupported_version("no common protocol version"))
}

/// Contrato de cena aceito por este perfil.
pub const RENDER_CONTRACT_PREFIX: &str = "render-scene/";

/// Valida o contrato de cena e devolve a versão (`render-scene/1.2`).
pub fn parse_contract(contract: &str) -> Result<ProtocolVersion, ProtocolError> {
    let version = contract
        .strip_prefix(RENDER_CONTRACT_PREFIX)
        .ok_or_else(|| ProtocolError::unsupported_contract(format!("contract {contract:?} is not render-scene/<major.minor>")))?;
    ProtocolVersion::from_str(version).map_err(|_| ProtocolError::unsupported_contract(format!("contract {contract:?} has an invalid version")))
}

/// Negocia o contrato de cena (separado do protocolo, `PROTOCOLO §2.4`).
pub fn negotiate_contract(host: &str, plugin: &str) -> Result<String, ProtocolError> {
    let host = parse_contract(host)?;
    let plugin = parse_contract(plugin)?;
    if host.major != plugin.major {
        return Err(ProtocolError::unsupported_contract(format!(
            "contract major mismatch (host {host}, plugin {plugin})"
        )));
    }
    Ok(format!(
        "{RENDER_CONTRACT_PREFIX}{}",
        ProtocolVersion::new(host.major, host.minor.min(plugin.minor))
    ))
}

/// Nonce do pareamento (token/prova são F1.6).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HelloAuth {
    pub nonce: String,
}

/// `hello.resume` (reconexão).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelloResume {
    pub session_id: String,
    pub last_revision: u64,
}

/// `hello` (plugin → host; `PROTOCOLO §2.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelloMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub protocol: ProtocolRange,
    pub manifest: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth: Option<HelloAuth>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resume: Option<HelloResume>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub render: Option<HelloRender>,
}

impl HelloMsg {
    pub(crate) fn validate(&self, limits: &ProtocolLimits) -> Result<(), ProtocolError> {
        let (_, negotiated_max) = self.protocol.validate()?;
        if self.render.is_some() && negotiated_max < ProtocolVersion::v1_2() {
            // `PROTOCOLO §2.4`: 1.1/1.1 não anuncia `render.*`; o bloco 1.2 não pode viajar num
            // hello que só negocia 1.1.
            return Err(ProtocolError::bad_request("hello with render block must negotiate protocol >= 1.2"));
        }
        if !self.manifest.is_object() {
            return Err(ProtocolError::bad_request("hello.manifest must be an object"));
        }
        if let Some(auth) = &self.auth {
            if auth.nonce.is_empty() || auth.nonce.len() > 128 {
                return Err(ProtocolError::bad_request("hello.auth.nonce is empty or too long"));
            }
        }
        if let Some(render) = &self.render {
            render.validate(limits)?;
        }
        Ok(())
    }
}

/// `hello.render` — perfil 1.2 efetivo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelloRender {
    pub protocol: String,
    pub contract: String,
    pub features: Vec<String>,
    pub limits: HelloLimits,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub texture: Option<TextureBlock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub web: Option<WebBlock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shm: Option<ShmBlock>,
    pub preview: PreviewChannel,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gpu: Option<GpuInfo>,
    /// Perfil detectado da máquina (`hello.render.machine`, aditivo FP-30).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine: Option<MachineInfo>,
}

impl HelloRender {
    pub fn validate(&self, session: &ProtocolLimits) -> Result<(), ProtocolError> {
        if self.protocol != "1.2" {
            return Err(ProtocolError::bad_request(format!("hello.render.protocol {:?} is not 1.2", self.protocol)));
        }
        let contract = parse_contract(&self.contract)?;
        if contract.major != 1 {
            return Err(ProtocolError::unsupported_contract(format!("render contract {} is not major 1", self.contract)));
        }
        self.limits.validate(session)?;
        if self.features.iter().any(|feature| feature.is_empty()) {
            return Err(ProtocolError::bad_request("hello.render.features has an empty entry"));
        }

        if let Some(texture) = &self.texture {
            texture.validate(self.limits.max_texture_dim)?;
            if self.web.is_none() && texture.downscale != TextureDownscale::Reject {
                // `PROTOCOLO §2.1`: `announced` é só do worker web; desktop recusa.
                return Err(ProtocolError::bad_request("desktop hello requires texture.downscale = reject"));
            }
        }
        if let Some(web) = &self.web {
            web.validate()?;
            if self.limits.max_texture_dim > 4_096 {
                return Err(ProtocolError::bad_request("web hello announces limits.maxTextureDim above 4096"));
            }
            if let Some(texture) = &self.texture {
                if texture.downscale != TextureDownscale::Announced {
                    return Err(ProtocolError::bad_request("web hello requires texture.downscale = announced"));
                }
            }
        }
        if let Some(shm) = &self.shm {
            shm.validate()?;
            if self.preview != PreviewChannel::Shm {
                return Err(ProtocolError::bad_request("hello.shm only travels when hello.render.preview is shm"));
            }
            if self.web.is_some() {
                return Err(ProtocolError::bad_request("hello cannot combine shm and web"));
            }
        }
        if self.preview == PreviewChannel::Shm && self.shm.is_none() {
            return Err(ProtocolError::bad_request("hello.render.preview shm requires the shm block"));
        }
        if let Some(gpu) = &self.gpu {
            if gpu.adapter.is_empty() || gpu.vendor.is_empty() {
                return Err(ProtocolError::bad_request("hello.render.gpu fields are empty"));
            }
        }
        if let Some(machine) = &self.machine {
            if machine.ram_mb == 0 || machine.adapter.is_empty() {
                return Err(ProtocolError::bad_request("hello.render.machine fields are invalid"));
            }
        }
        Ok(())
    }

    pub fn supports(&self, feature: &str) -> bool {
        self.features.iter().any(|f| f == feature)
    }
}

/// Limites de cena anunciados pelo backend (`PROTOCOLO §2.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelloLimits {
    pub max_entities: u64,
    pub max_triangles: u64,
    pub max_vertices_per_mesh: u64,
    pub max_snapshot_bytes: u64,
    pub max_delta_bytes: u64,
    pub max_texture_dim: u32,
}

impl HelloLimits {
    pub fn validate(&self, session: &ProtocolLimits) -> Result<(), ProtocolError> {
        if self.max_entities == 0 || self.max_triangles == 0 || self.max_vertices_per_mesh == 0 || self.max_texture_dim == 0 {
            return Err(ProtocolError::bad_request("hello.render.limits has a zero limit"));
        }
        if self.max_snapshot_bytes == 0
            || self.max_snapshot_bytes > session.max_snapshot_bytes
            || self.max_delta_bytes == 0
            || self.max_delta_bytes > session.max_delta_bytes
        {
            return Err(ProtocolError::bad_request("hello.render.limits bytes exceed the session ceiling"));
        }
        Ok(())
    }
}

/// Formato de textura aceito no upload (v1: RGBA8 com/sem sRGB).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextureFormat {
    #[serde(rename = "rgba8unorm")]
    Rgba8Unorm,
    #[serde(rename = "rgba8unorm-srgb")]
    Rgba8UnormSrgb,
}

/// Política acima do limite de textura.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextureDownscale {
    Reject,
    Announced,
}

/// Bloco aditivo `hello.render.texture` (`PROTOCOLO §2.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextureBlock {
    pub max_dimension: u32,
    pub formats: Vec<TextureFormat>,
    pub mips: String,
    pub compressed: bool,
    pub decode: String,
    pub cache: String,
    pub downscale: TextureDownscale,
}

impl TextureBlock {
    fn validate(&self, max_texture_dim: u32) -> Result<(), ProtocolError> {
        if self.max_dimension == 0 {
            return Err(ProtocolError::bad_request("texture.maxDimension is zero"));
        }
        if self.max_dimension != max_texture_dim {
            return Err(ProtocolError::bad_request("texture.maxDimension must equal limits.maxTextureDim"));
        }
        if self.formats.is_empty() {
            return Err(ProtocolError::bad_request("texture.formats is empty"));
        }
        if self.compressed {
            return Err(ProtocolError::unsupported_feature("compressed textures (KTX2/BC/ASTC) are v2"));
        }
        if self.mips != "generated" || self.decode != "worker" || self.cache != "id+hash" {
            return Err(ProtocolError::bad_request("texture.mips/decode/cache outside the v1 policy"));
        }
        Ok(())
    }
}

/// Canvas/orçamento do worker web.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebCanvas {
    pub width: u32,
    pub height: u32,
    pub dpr: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebScale {
    pub min: f64,
    pub gate: f64,
    pub max: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebFps {
    pub gate: u32,
    pub target: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebMemory {
    #[serde(rename = "workingSetTargetMiB")]
    pub working_set_target_mib: u32,
    #[serde(rename = "workingSetGateMiB")]
    pub working_set_gate_mib: u32,
    #[serde(rename = "tabIdleMiB")]
    pub tab_idle_mib: u32,
    #[serde(rename = "tabPeakMiB")]
    pub tab_peak_mib: u32,
}

/// Bloco aditivo `hello.render.web` (`PROTOCOLO §2.1`, `ARQUITETURA §4.5`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebBlock {
    pub budget: String,
    pub canvas: WebCanvas,
    pub scale: WebScale,
    pub fps: WebFps,
    pub frame_p95_ms: f64,
    pub memory: WebMemory,
    pub max_still_dim: u32,
    pub max_still_mp: u32,
    pub fallback: Vec<String>,
}

impl WebBlock {
    fn validate(&self) -> Result<(), ProtocolError> {
        if !self.budget.starts_with("web-") {
            return Err(ProtocolError::bad_request("web.budget must be a web-vN token"));
        }
        if self.canvas.width == 0 || self.canvas.height == 0 || !self.canvas.dpr.is_finite() || self.canvas.dpr <= 0.0 {
            return Err(ProtocolError::bad_request("web.canvas is invalid"));
        }
        for value in [self.scale.min, self.scale.gate, self.scale.max] {
            if !value.is_finite() || !(0.0..=1.0).contains(&value) {
                return Err(ProtocolError::bad_request("web.scale outside 0..=1"));
            }
        }
        if self.scale.min > self.scale.gate || self.scale.gate > self.scale.max {
            return Err(ProtocolError::bad_request("web.scale requires min <= gate <= max"));
        }
        if self.fps.gate == 0 || self.fps.target == 0 || self.fps.gate > self.fps.target {
            return Err(ProtocolError::bad_request("web.fps requires 0 < gate <= target"));
        }
        if !self.frame_p95_ms.is_finite() || self.frame_p95_ms <= 0.0 {
            return Err(ProtocolError::bad_request("web.frameP95Ms is invalid"));
        }
        let m = &self.memory;
        if m.working_set_target_mib == 0 || m.working_set_target_mib > m.working_set_gate_mib || m.tab_idle_mib > m.tab_peak_mib {
            return Err(ProtocolError::bad_request("web.memory requires target <= gate and idle <= peak"));
        }
        if self.max_still_dim == 0 || self.max_still_dim > 4_096 {
            return Err(ProtocolError::bad_request("web.maxStillDim outside v1 (<= 4096)"));
        }
        if self.max_still_mp == 0 || u64::from(self.max_still_mp) > MAX_OUTPUT_PIXELS_WEB / 1_000_000 {
            return Err(ProtocolError::bad_request("web.maxStillMp outside v1 (<= 32)"));
        }
        let fallback = ["scale", "preset:draft", "maxFps:30", "error"];
        if self.fallback.is_empty() || self.fallback.iter().any(|step| !fallback.contains(&step.as_str())) {
            return Err(ProtocolError::bad_request(format!("web.fallback must use {:?}", fallback)));
        }
        Ok(())
    }
}

/// Segmento de memória compartilhada da prévia (`ARQUITETURA §3.8`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShmPreview {
    pub slots: u32,
    pub stride_align: u32,
    pub max_width: u32,
    pub max_height: u32,
    pub header: String,
    pub version: u32,
    pub unlink_after_first_frame: bool,
}

/// Bloco aditivo `hello.render.shm` (desktop, `PROTOCOLO §2.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShmBlock {
    pub preview: ShmPreview,
}

impl ShmBlock {
    fn validate(&self) -> Result<(), ProtocolError> {
        let p = &self.preview;
        if p.slots != 3 {
            return Err(ProtocolError::bad_request("shm.preview.slots must be 3"));
        }
        if p.stride_align == 0 || !p.stride_align.is_multiple_of(256) {
            return Err(ProtocolError::bad_request("shm.preview.strideAlign must be a multiple of 256"));
        }
        if p.max_width == 0 || p.max_width > 1_920 || p.max_height == 0 || p.max_height > 1_080 {
            return Err(ProtocolError::bad_request("shm.preview is larger than 1920x1080"));
        }
        if p.header != "HSPV" || p.version != 1 {
            return Err(ProtocolError::bad_request("shm.preview header/version must be HSPV v1"));
        }
        Ok(())
    }
}

/// Canal de prévia; campo único (`PROTOCOLO §2.1`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PreviewChannel {
    Shm,
    Ws,
    None,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub adapter: String,
    pub vendor: String,
    pub backend: Backend,
}

/// Perfil e nível detectado da máquina em `hello.render.machine` (aditivo FP-30).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MachineInfo {
    pub detected_level: render_core::niveis::NivelQualidade,
    pub gpu_type: render_core::niveis::TipoGpu,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vram_mb: Option<u32>,
    pub ram_mb: u32,
    pub adapter: String,
}

/// Modo de câmera do 1.1; no render é sempre `follow-hestia`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CameraMode {
    FollowHestia,
    PluginDrives,
}

/// `welcome` (host → plugin; `PROTOCOLO §2.2`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WelcomeMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub protocol: String,
    pub api: String,
    pub session_id: String,
    #[serde(default)]
    pub granted: Vec<String>,
    #[serde(default)]
    pub denied: Vec<String>,
    pub heartbeat_ms: u32,
    pub camera_mode: CameraMode,
    pub resumed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub render: Option<WelcomeRender>,
}

impl WelcomeMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        let version = ProtocolVersion::from_str(&self.protocol).map_err(|_| ProtocolError::bad_request("welcome.protocol is not major.minor"))?;
        if self.render.is_some() && version < ProtocolVersion::v1_2() {
            // `PROTOCOLO §2.4`: `welcome.render` só existe quando a sessão negociou 1.2.
            return Err(ProtocolError::bad_request("welcome with render block must be protocol >= 1.2"));
        }
        if self.api.is_empty() || self.session_id.is_empty() {
            return Err(ProtocolError::bad_request("welcome.api/sessionId is empty"));
        }
        if self.heartbeat_ms == 0 || self.heartbeat_ms > 120_000 {
            return Err(ProtocolError::bad_request("welcome.heartbeatMs outside 1..=120000"));
        }
        if let Some(render) = &self.render {
            render.validate()?;
        }
        Ok(())
    }
}

/// `welcome.render` (estado inicial do backend).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WelcomeRender {
    pub contract: String,
    pub scene_revision: u64,
    pub settings_rev: u64,
    #[serde(default)]
    pub output_roots: Vec<String>,
    pub preview: PreviewChannel,
}

impl WelcomeRender {
    fn validate(&self) -> Result<(), ProtocolError> {
        parse_contract(&self.contract)?;
        if self.output_roots.iter().any(|root| root.is_empty() || root.contains('\0')) {
            return Err(ProtocolError::bad_request("welcome.render.outputRoots has an invalid entry"));
        }
        if self.preview == PreviewChannel::Shm && self.output_roots.is_empty() {
            return Err(ProtocolError::bad_request("welcome.render with shm requires desktop outputRoots"));
        }
        Ok(())
    }

    /// `shm` só pode ser confirmado se o `hello` trouxe `shm.preview`; senão o host confirma `ws`
    /// (`PROTOCOLO §2.2`).
    pub fn validate_against_hello(&self, hello: &HelloRender) -> Result<(), ProtocolError> {
        self.validate()?;
        if self.preview == PreviewChannel::Shm && hello.shm.is_none() {
            return Err(ProtocolError::bad_request("welcome cannot confirm shm when hello did not offer it"));
        }
        Ok(())
    }
}

/// Concessões exigidas por uma mensagem (`PROTOCOLO §2.3`, `§3.2`).
///
/// `scene.delta` exige **duas**: `scene.read` e `events.subscribe`; as demais mensagens exigem uma
/// ou nenhuma. Vazio significa sem exigência.
pub fn required_capabilities(kind: MessageKind) -> &'static [&'static str] {
    match kind {
        MessageKind::SceneDelta => &["scene.read", "events.subscribe"],
        MessageKind::SceneSnapshot | MessageKind::SceneResync | MessageKind::SceneMaterialsUpdate => &["scene.read"],
        MessageKind::CameraUpdate => &["camera.read"],
        MessageKind::RenderSettingsSet
        | MessageKind::RenderPerfSet
        | MessageKind::RenderHighlightSet
        | MessageKind::RenderCancel
        | MessageKind::RenderJobStop
        | MessageKind::RenderJobPause
        | MessageKind::RenderJobResume
        | MessageKind::RenderPreviewPause
        | MessageKind::RenderPreviewResume
        | MessageKind::RenderPick
        | MessageKind::RenderMaterialPreview
        | MessageKind::ViewportRect => &["render.control"],
        MessageKind::RenderStillRequest => &["render.still"],
        MessageKind::RenderVideoRequest => &["render.video"],
        _ => &[],
    }
}

/// Primeira capacidade exigida (compatibilidade); use [`required_capabilities`] quando a
/// mensagem puder exigir uma conjunção.
pub fn required_capability(kind: MessageKind) -> Option<&'static str> {
    required_capabilities(kind).first().copied()
}

/// Recusa com `permission_denied` quando a mensagem exige uma concessão ausente.
pub fn check_capability(kind: MessageKind, granted: &[String]) -> Result<(), ProtocolError> {
    for capability in required_capabilities(kind) {
        if !granted.iter().any(|g| g == capability) {
            return Err(ProtocolError::permission_denied(format!("{} requires capability {capability}", kind.as_str())));
        }
    }
    Ok(())
}

/// Recusa usada quando o hello anuncia uma feature ausente no pedido.
pub fn require_feature(hello: &HelloRender, feature: &str, field: &str) -> Result<(), ProtocolError> {
    if hello.supports(feature) {
        Ok(())
    } else {
        Err(ProtocolError::unsupported_feature(format!("{field} requires announced feature {feature}")))
    }
}
