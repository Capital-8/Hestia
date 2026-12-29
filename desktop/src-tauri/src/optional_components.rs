//! Registro unificado de **Componentes opcionais** (`G-ia-denoise` + `G-video`):
//! - `oidn`: Intel Open Image Denoise v2.3.3 (~48 MB de download, Apache-2.0)
//! - `ffmpeg`: Codificador de vídeo MP4 · FFmpeg LGPL v7.1 (~47 MB de download, LGPL-3.0-or-later)
//!
//! Todos são baixados sob demanda para `<app_data_dir>/components/<id>` (fora da pasta de
//! instalação do Hestia, preservados entre atualizações), conferidos por **SHA-256** antes da
//! extração e limpos atomicamente via [`StagingGuard`] em qualquer falha ou cancelamento.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, BufReader, Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use flate2::read::{DeflateDecoder, GzDecoder};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tar::Archive;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

pub const COMPONENT_PROGRESS_EVENT: &str = "optional-component-progress";
pub const OIDN_LEGACY_PROGRESS_EVENT: &str = "oidn-component-progress";
pub const PLACEHOLDER_SHA256: &str =
    "0000000000000000000000000000000000000000000000000000000000000000";
const MANIFEST_FILE: &str = "manifest.json";

/// Especificação estática de um componente opcional suportado pelo instalador sob demanda.
#[derive(Debug, Clone, Copy)]
pub struct ComponentSpec {
    pub id: &'static str,
    pub display_name: &'static str,
    pub version: &'static str,
    pub size_estimate_mb: u32,
    pub license: &'static str,
    pub subdir: &'static str,
    pub url_hestia_linux: &'static str,
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub url_hestia_windows: &'static str,
    pub url_alt_linux: &'static str,
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub url_alt_windows: &'static str,
    pub sha256_hestia_linux: &'static str,
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub sha256_hestia_windows: &'static str,
    pub sha256_alt_linux: &'static str,
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub sha256_alt_windows: &'static str,
    /// Pacotes Hestia para macOS (um por arquitetura). A fonte "upstream" usa o mesmo pacote Hestia
    /// no macOS, garantindo o empacotamento em `.tar.gz` com hash verificado por arquitetura.
    pub url_hestia_macos_arm64: &'static str,
    pub url_hestia_macos_x86_64: &'static str,
    pub sha256_hestia_macos_arm64: &'static str,
    pub sha256_hestia_macos_x86_64: &'static str,
    pub url_env: &'static str,
    pub sha256_env: &'static str,
}

const REGISTRY: &[ComponentSpec] = &[
    ComponentSpec {
        id: "oidn",
        display_name: "Intel Open Image Denoise (OIDN)",
        version: "2.3.3",
        size_estimate_mb: 48,
        license: "Apache-2.0",
        subdir: "oidn",
        url_hestia_linux: "https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-linux-x86_64.tar.gz",
        url_hestia_windows: "https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-windows-x86_64.zip",
        url_alt_linux: "https://github.com/RenderKit/oidn/releases/download/v2.3.3/oidn-2.3.3.x86_64.linux.tar.gz",
        url_alt_windows: "https://github.com/RenderKit/oidn/releases/download/v2.3.3/oidn-2.3.3.x64.windows.zip",
        sha256_hestia_linux: "b408bdf57db8e2455ab21d11f5502d872be387e1586018c076c746217fa842fe",
        sha256_hestia_windows: "5afc68b10b54f5e5de6c9813075f0387339e553eb91d73ebb8d82c4144b743ec",
        sha256_alt_linux: "3c385230d9e6f63527ba72f2229594dbac5051674219d72e0044b5d0b841796f",
        sha256_alt_windows: "30e41f6fe648536ef5657b45bccd2b27c6caed6461c832bde4949b0f965be0e0",
        url_hestia_macos_arm64: "https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-macos-arm64.tar.gz",
        url_hestia_macos_x86_64: "https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-macos-x86_64.tar.gz",
        sha256_hestia_macos_arm64: "aae10eb4cb04e16236e2f105c557948da6a22b452f0e654a3111b5a152907ad2",
        sha256_hestia_macos_x86_64: "a1f3951ba44e43cbd9c850a4601a8483b08b5a2be2a27a27f7130f6fc89ace15",
        url_env: "HESTIA_OIDN_URL",
        sha256_env: "HESTIA_OIDN_SHA256",
    },
    ComponentSpec {
        id: "ffmpeg",
        display_name: "Codificador de vídeo MP4 (FFmpeg LGPL)",
        version: "7.1",
        size_estimate_mb: 47,
        license: "LGPL-3.0-or-later",
        subdir: "ffmpeg",
        url_hestia_linux: "https://github.com/hestia-bim/hestia/releases/download/ffmpeg-v7.1/hestia-ffmpeg-7.1-lgpl-linux-x86_64.tar.gz",
        url_hestia_windows: "https://github.com/hestia-bim/hestia/releases/download/ffmpeg-v7.1/hestia-ffmpeg-7.1-lgpl-windows-x86_64.zip",
        // O pacote BtbN upstream para Linux é distribuído em `.tar.xz`, mas o extrator embutido
        // suporta apenas `.tar.gz`/`.zip` (sem dependência extra de liblzma); por isso Linux alterno
        // usa o mesmo pacote `.tar.gz` assinado por SHA-256 do Hestia (como no macOS).
        url_alt_linux: "https://github.com/hestia-bim/hestia/releases/download/ffmpeg-v7.1/hestia-ffmpeg-7.1-lgpl-linux-x86_64.tar.gz",
        url_alt_windows: "https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-07-31-14-10/ffmpeg-n7.1.5-12-g1fdbca85aa-win64-lgpl-7.1.zip",
        sha256_hestia_linux: "4167e2f6ec7618b32a9a9168299b9032510836aa27f1a6d2a4b5f11b71939bc2",
        sha256_hestia_windows: "ddbde9038b1240429cf118240bad316e2b78633ef4cfd341b784d5cb6d820922",
        sha256_alt_linux: "4167e2f6ec7618b32a9a9168299b9032510836aa27f1a6d2a4b5f11b71939bc2",
        sha256_alt_windows: "b7c1c846dacca68ee4ebf5c390742c973b3d5d14a6d44b061f500d8e4ac74fc0",
        url_hestia_macos_arm64: "https://github.com/hestia-bim/hestia/releases/download/ffmpeg-v7.1/hestia-ffmpeg-7.1-lgpl-macos-arm64.tar.gz",
        url_hestia_macos_x86_64: "https://github.com/hestia-bim/hestia/releases/download/ffmpeg-v7.1/hestia-ffmpeg-7.1-lgpl-macos-x86_64.tar.gz",
        // PENDENTE: preenchido após o build do CI (.github/workflows/build-componentes.yml). Não é hex:
        // enquanto estiver assim, a verificação SHA-256 recusa a instalação no macOS (nunca instala sem hash).
        sha256_hestia_macos_arm64: "PENDENTE: preenchido após o build do CI (ffmpeg macOS arm64)",
        sha256_hestia_macos_x86_64: "PENDENTE: preenchido após o build do CI (ffmpeg macOS x86_64)",
        url_env: "HESTIA_FFMPEG_URL",
        sha256_env: "HESTIA_FFMPEG_SHA256",
    },
];

/// Registro completo dos componentes opcionais suportados.
#[must_use]
pub fn registry() -> &'static [ComponentSpec] {
    REGISTRY
}

/// Busca a definição do componente pelo identificador (`"oidn"`, `"ffmpeg"`).
#[must_use]
pub fn find_spec(id: &str) -> Option<&'static ComponentSpec> {
    REGISTRY.iter().find(|spec| spec.id == id)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentSource {
    HestiaRelease,
    UpstreamAlt,
}

impl ComponentSource {
    fn from_option(raw: Option<&str>) -> Self {
        match raw {
            Some("intel") | Some("official") | Some("upstream") | Some("alt") => Self::UpstreamAlt,
            _ => Self::HestiaRelease,
        }
    }
}

/// Estado persistido em `<app_data_dir>/components/<id>/manifest.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentManifest {
    pub id: String,
    pub version: String,
    pub sha256: String,
    pub main_lib: String,
    pub license_present: bool,
    pub installed_at_ms: u128,
}

/// Estado observável exposto à interface web (`optional_components_list` / `optional_component_status`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OptionalComponentStatus {
    pub id: String,
    pub supported: bool,
    pub installed: bool,
    #[serde(default)]
    pub bundled: bool,
    pub busy: bool,
    pub version: Option<String>,
    pub size_estimate_mb: u32,
    pub license: String,
    pub phase: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: u8,
    pub lib_dir: Option<String>,
    pub license_present: bool,
    pub error: Option<String>,
}

/// Estado interno de instalação por componente.
#[derive(Debug, Clone, Default)]
pub struct InstallMachine {
    pub busy: bool,
    pub phase: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub last_error: Option<String>,
}

impl InstallMachine {
    pub fn start(&mut self) {
        self.busy = true;
        self.phase = "downloading".to_owned();
        self.downloaded_bytes = 0;
        self.total_bytes = None;
        self.last_error = None;
    }

    pub fn set_phase(&mut self, phase: &str) {
        self.phase = phase.to_owned();
    }

    pub fn fail(&mut self, msg: String) {
        self.busy = false;
        self.phase = "error".to_owned();
        self.last_error = Some(msg);
    }

    pub fn finish(&mut self) {
        self.busy = false;
        self.phase = "installed".to_owned();
        self.last_error = None;
    }

    pub fn reset_idle(&mut self) {
        self.busy = false;
        self.phase = "idle".to_owned();
        self.downloaded_bytes = 0;
        self.total_bytes = None;
        self.last_error = None;
    }

    #[must_use]
    pub fn percent(&self) -> u8 {
        match (self.downloaded_bytes, self.total_bytes) {
            (d, Some(t)) if t > 0 => ((d.min(t) * 100) / t) as u8,
            _ if self.phase == "verifying" => 90,
            _ if self.phase == "extracting" => 95,
            _ if self.phase == "installed" => 100,
            _ => 0,
        }
    }
}

struct ComponentRuntime {
    machine: Mutex<InstallMachine>,
    cancel: Arc<AtomicBool>,
}

fn runtimes() -> &'static Mutex<HashMap<&'static str, Arc<ComponentRuntime>>> {
    static RUNTIMES: OnceLock<Mutex<HashMap<&'static str, Arc<ComponentRuntime>>>> =
        OnceLock::new();
    RUNTIMES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn runtime_for(id: &'static str) -> Arc<ComponentRuntime> {
    let mut map = runtimes().lock().unwrap_or_else(|e| e.into_inner());
    map.entry(id)
        .or_insert_with(|| {
            Arc::new(ComponentRuntime {
                machine: Mutex::new(InstallMachine {
                    phase: "idle".to_owned(),
                    ..Default::default()
                }),
                cancel: Arc::new(AtomicBool::new(false)),
            })
        })
        .clone()
}

/// Pasta raiz de um componente (`<app_data_dir>/components/<subdir>`), fora do instalador.
pub fn component_root(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let spec = find_spec(id).ok_or_else(|| format!("componente opcional desconhecido: {id}"))?;
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("pasta de dados do app indisponível: {e}"))?;
    Ok(base.join("components").join(spec.subdir))
}

#[must_use]
pub fn expected_main_filenames_for(id: &str, os: &str) -> &'static [&'static str] {
    match (id, os) {
        ("oidn", "windows") => &["OpenImageDenoise.dll"],
        ("oidn", "macos") => &["libOpenImageDenoise.2.dylib"],
        ("oidn", _) => &["libOpenImageDenoise.so.2", "libOpenImageDenoise.so"],
        ("ffmpeg", "windows") => &["ffmpeg.exe"],
        ("ffmpeg", _) => &["ffmpeg"],
        _ => &[],
    }
}

#[must_use]
pub fn expected_main_filenames(id: &str) -> &'static [&'static str] {
    expected_main_filenames_for(id, std::env::consts::OS)
}

fn is_wanted_artifact(id: &str, name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if lower == "license.txt"
        || lower == "license"
        || lower.starts_with("copying")
        || lower == "notice"
    {
        return true;
    }
    match id {
        "oidn" => {
            lower.contains("openimagedenoise")
                || lower.starts_with("libtbb")
                || lower.starts_with("tbb12")
        }
        "ffmpeg" => {
            lower == "ffmpeg"
                || lower == "ffmpeg.exe"
                || lower.contains(".so")
                || lower.ends_with(".dll")
        }
        _ => false,
    }
}

fn normalize_license_filename(file_name: &str) -> &str {
    let lower = file_name.to_ascii_lowercase();
    if lower == "license" || lower.starts_with("copying") {
        "LICENSE.txt"
    } else {
        file_name
    }
}

/// Devolve o diretório do componente empacotado junto ao instalador (`resources/<subdir>`).
#[must_use]
pub fn bundled_component_dir(app: &AppHandle, id: &str) -> Option<PathBuf> {
    let spec = find_spec(id)?;
    let mut candidates = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join(spec.subdir));
        candidates.push(res_dir.join(spec.subdir));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("resources").join(spec.subdir));
            candidates.push(exe_dir.join("../lib/Hestia/resources").join(spec.subdir));
            candidates.push(exe_dir.join("../Resources/resources").join(spec.subdir));
        }
    }
    candidates
        .into_iter()
        .find(|cand| detect_installed_dir(id, cand).is_some())
}

/// Devolve o diretório instalado quando válido (`None` se ausente ou incompleto).
///
/// Prioriza o componente empacotado por padrão (`resources/<subdir>`) e recorre à instalação do usuário.
#[must_use]
pub fn installed_component_dir(app: &AppHandle, id: &str) -> Option<PathBuf> {
    if let Some(bundled) = bundled_component_dir(app, id) {
        return Some(bundled);
    }
    let root = component_root(app, id).ok()?;
    detect_installed_dir(id, &root).map(|_| root)
}

#[must_use]
pub fn detect_installed_dir(id: &str, root: &Path) -> Option<ComponentManifest> {
    let main_lib = expected_main_filenames(id)
        .iter()
        .find(|name| root.join(name).is_file())
        .copied()?;
    let manifest_path = root.join(MANIFEST_FILE);
    if let Ok(raw) = fs::read_to_string(&manifest_path) {
        if let Ok(parsed) = serde_json::from_str::<ComponentManifest>(&raw) {
            return Some(parsed);
        }
    }
    let spec = find_spec(id)?;
    let license_present =
        root.join("LICENSE.txt").is_file() || root.join("NOTICE-OIDN.txt").is_file();
    Some(ComponentManifest {
        id: spec.id.to_owned(),
        version: spec.version.to_owned(),
        sha256: String::new(),
        main_lib: main_lib.to_owned(),
        license_present,
        installed_at_ms: 0,
    })
}

#[must_use]
pub fn build_status(spec: &ComponentSpec, root: &Path) -> OptionalComponentStatus {
    build_status_with_bundled(spec, root, None)
}

#[must_use]
pub fn build_status_with_bundled(
    spec: &ComponentSpec,
    root: &Path,
    bundled_dir: Option<&Path>,
) -> OptionalComponentStatus {
    let rt = runtime_for(spec.id);
    let m = rt.machine.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let user_manifest = detect_installed_dir(spec.id, root);
    let bundled_manifest = bundled_dir.and_then(|dir| detect_installed_dir(spec.id, dir));
    let (installed, bundled, manifest, effective_dir) = if let Some(u) = user_manifest {
        (true, false, Some(u), Some(root))
    } else if let Some(b) = bundled_manifest {
        (true, true, Some(b), bundled_dir)
    } else {
        (false, false, None, None)
    };
    let phase = if m.busy || m.last_error.is_some() {
        m.phase.clone()
    } else if installed {
        "installed".to_owned()
    } else {
        "not_installed".to_owned()
    };
    OptionalComponentStatus {
        id: spec.id.to_owned(),
        supported: true,
        installed,
        bundled,
        busy: m.busy,
        version: manifest.as_ref().map(|x| x.version.clone()),
        size_estimate_mb: spec.size_estimate_mb,
        license: spec.license.to_owned(),
        phase,
        downloaded_bytes: m.downloaded_bytes,
        total_bytes: m.total_bytes,
        percent: if installed && !m.busy {
            100
        } else {
            m.percent()
        },
        lib_dir: effective_dir.map(|p| p.to_string_lossy().into_owned()),
        license_present: manifest.is_some_and(|x| x.license_present),
        error: m.last_error,
    }
}

fn build_status_for_app(
    app: &AppHandle,
    spec: &ComponentSpec,
    root: &Path,
) -> OptionalComponentStatus {
    let bundled = bundled_component_dir(app, spec.id);
    build_status_with_bundled(spec, root, bundled.as_deref())
}

fn emit_status(app: &AppHandle, spec: &ComponentSpec, status: &OptionalComponentStatus) {
    let _ = app.emit(COMPONENT_PROGRESS_EVENT, status);
    if spec.id == "oidn" {
        let _ = app.emit(OIDN_LEGACY_PROGRESS_EVENT, status);
    }
}

/// Guarda RAII para pasta temporária de download/extração: remove tudo no `Drop`.
pub struct StagingGuard {
    path: PathBuf,
    armed: bool,
}

impl StagingGuard {
    pub fn new(path: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&path)?;
        Ok(Self { path, armed: true })
    }

    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for StagingGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_dir_all(&self.path);
        }
    }
}

fn compute_sha256_file(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("falha ao abrir arquivo para SHA-256: {e}"))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0_u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("falha de leitura no SHA-256: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// Valida hex SHA-256 (64 caracteres hex) e confere o digest do arquivo em streaming.
pub fn verify_sha256_file(path: &Path, expected_hex: &str) -> Result<String, String> {
    let clean = expected_hex.trim().to_ascii_lowercase();
    if clean.len() != 64 || !clean.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("hash SHA-256 esperado inválido (precisa de 64 dígitos hex)".to_owned());
    }
    if clean == PLACEHOLDER_SHA256 {
        return Err("hash SHA-256 oficial ainda não configurado; defina a variável de ambiente de hash ou as constantes de release".to_owned());
    }
    let actual = compute_sha256_file(path)?;
    if actual != clean {
        return Err(format!(
            "falha na verificação SHA-256 (esperado {clean}, obtido {actual})"
        ));
    }
    Ok(actual)
}

/// Mapeia erros técnicos internos para códigos estáveis sem expor status HTTP nem URLs ao usuário.
#[must_use]
pub fn classify_component_error_code(raw: &str) -> &'static str {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("cancelad") {
        return "err:cancelled";
    }
    if lower.contains("http 404")
        || lower.contains("404 not found")
        || lower.contains("http 410")
        || lower.contains("http 403")
        || lower.contains("not found")
        || lower.contains("indispon")
    {
        return "err:unavailable";
    }
    if lower.contains("sha-256") || lower.contains("checksum") || lower.contains("hash") {
        return "err:checksum";
    }
    if lower.contains("dns")
        || lower.contains("timeout")
        || lower.contains("timed out")
        || lower.contains("connect")
        || lower.contains("conectar")
        || lower.contains("tls")
        || lower.contains("ssl")
        || lower.contains("network")
        || lower.contains("falha ao baixar")
        || lower.contains("erro durante download")
        || lower.contains("servidor devolveu http")
    {
        return "err:network";
    }
    if lower.contains("zip")
        || lower.contains("tar.gz")
        || lower.contains(".tar")
        || lower.contains(".tgz")
        || lower.contains("gzip")
        || lower.contains("extens")
        || lower.contains("ausente")
        || lower.contains("truncad")
        || lower.contains("proibido")
        || lower.contains("arquivo local")
    {
        return "err:archive";
    }
    "err:install_failed"
}

/// Resolve caminho relativo seguro para extração (bloqueia `..`, raiz e drive).
pub fn safe_relative_archive_path(raw: &str) -> Result<PathBuf, String> {
    if raw.is_empty() || raw.contains('\0') {
        return Err("entrada vazia ou com NUL no pacote".to_owned());
    }
    let normalized = raw.replace('\\', "/");
    if normalized.starts_with('/') || normalized.as_bytes().get(1) == Some(&b':') {
        return Err(format!("caminho absoluto proibido no pacote: {raw}"));
    }
    let mut clean = PathBuf::new();
    for part in Path::new(&normalized).components() {
        match part {
            Component::Normal(seg) => clean.push(seg),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("travessia de diretório proibida no pacote: {raw}"));
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err(format!("caminho vazio após normalização: {raw}"));
    }
    Ok(clean)
}

fn mark_unix_executable_if_needed(dst: &Path, target_name: &str) {
    #[cfg(unix)]
    if target_name.contains(".so") || target_name.ends_with(".dylib") || target_name == "ffmpeg" {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(dst, fs::Permissions::from_mode(0o755));
    }
    #[cfg(not(unix))]
    let _ = (dst, target_name);
}

/// Resolve o destino de um link simbólico ou hardlink interno ao arquivo `.tar`,
/// rejeitando alvos absolutos, NUL ou `..` que escapem da raiz do pacote.
fn resolve_safe_archive_link(
    entry_rel: &Path,
    target_raw: &str,
    is_symlink: bool,
) -> Result<PathBuf, String> {
    if target_raw.is_empty() || target_raw.contains('\0') {
        return Err("link simbólico vazio ou com NUL proibido no pacote".to_owned());
    }
    let normalized = target_raw.replace('\\', "/");
    if normalized.starts_with('/') || normalized.as_bytes().get(1) == Some(&b':') {
        return Err(format!(
            "link simbólico absoluto proibido no pacote: {target_raw}"
        ));
    }
    let mut parts: Vec<std::ffi::OsString> = Vec::new();
    if is_symlink {
        if let Some(parent) = entry_rel.parent() {
            for comp in parent.components() {
                if let Component::Normal(seg) = comp {
                    parts.push(seg.to_os_string());
                }
            }
        }
    }
    for comp in Path::new(&normalized).components() {
        match comp {
            Component::Normal(seg) => parts.push(seg.to_os_string()),
            Component::CurDir => {}
            Component::ParentDir => {
                if parts.pop().is_none() {
                    return Err(format!(
                        "link simbólico proibido escapa da raiz do pacote: {target_raw}"
                    ));
                }
            }
            Component::RootDir | Component::Prefix(_) => {
                return Err(format!(
                    "link simbólico absoluto proibido no pacote: {target_raw}"
                ));
            }
        }
    }
    if parts.is_empty() {
        return Err(format!(
            "link simbólico sem destino válido no pacote: {target_raw}"
        ));
    }
    let mut out = PathBuf::new();
    for seg in parts {
        out.push(seg);
    }
    Ok(out)
}

fn extract_tar_gz(
    id: &str,
    archive_path: &Path,
    staging_extract: &Path,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let file = File::open(archive_path).map_err(|e| format!("falha ao abrir tar.gz: {e}"))?;
    let gz = GzDecoder::new(BufReader::new(file));
    let mut tar = Archive::new(gz);
    let entries = tar
        .entries()
        .map_err(|e| format!("pacote tar.gz inválido: {e}"))?;
    let mut extracted_files: HashMap<PathBuf, String> = HashMap::new();
    let mut link_map: HashMap<PathBuf, PathBuf> = HashMap::new();
    let mut pending_links: Vec<(PathBuf, String, PathBuf)> = Vec::new();

    for entry in entries {
        if cancel.load(Ordering::Relaxed) {
            return Err("instalação cancelada".to_owned());
        }
        let mut entry = entry.map_err(|e| format!("entrada tar.gz corrompida: {e}"))?;
        let raw_path = entry
            .path()
            .map_err(|e| format!("caminho tar inválido: {e}"))?
            .to_string_lossy()
            .into_owned();
        let rel = safe_relative_archive_path(&raw_path)?;
        let Some(file_name) = rel.file_name().and_then(|s| s.to_str()).map(str::to_owned) else {
            continue;
        };
        let entry_type = entry.header().entry_type();
        if entry_type.is_symlink() || entry_type.is_hard_link() {
            let link_raw = entry
                .link_name()
                .map_err(|e| format!("link tar inválido: {e}"))?
                .ok_or_else(|| format!("link tar sem destino em {raw_path}"))?
                .to_string_lossy()
                .into_owned();
            let resolved_target =
                resolve_safe_archive_link(&rel, &link_raw, entry_type.is_symlink())?;
            link_map.insert(rel.clone(), resolved_target.clone());
            if is_wanted_artifact(id, &file_name) {
                let target_name = normalize_license_filename(&file_name).to_owned();
                pending_links.push((rel, target_name, resolved_target));
            }
            continue;
        }
        if !entry_type.is_file() || !is_wanted_artifact(id, &file_name) {
            continue;
        }
        let target_name = normalize_license_filename(&file_name).to_owned();
        let dst = staging_extract.join(&target_name);
        let mut out =
            File::create(&dst).map_err(|e| format!("erro ao gravar {}: {e}", dst.display()))?;
        io::copy(&mut entry, &mut out)
            .map_err(|e| format!("erro ao extrair {}: {e}", dst.display()))?;
        mark_unix_executable_if_needed(&dst, &target_name);
        extracted_files.insert(rel, target_name);
    }

    for (entry_rel, target_name, first_target) in pending_links {
        if cancel.load(Ordering::Relaxed) {
            return Err("instalação cancelada".to_owned());
        }
        let mut current = first_target;
        let mut visited: HashSet<PathBuf> = HashSet::new();
        visited.insert(entry_rel);
        for _ in 0..16 {
            if let Some(src_name) = extracted_files.get(&current) {
                let dst = staging_extract.join(&target_name);
                if !dst.exists() {
                    let src = staging_extract.join(src_name);
                    fs::copy(&src, &dst)
                        .map_err(|e| format!("erro ao materializar link {}: {e}", dst.display()))?;
                    mark_unix_executable_if_needed(&dst, &target_name);
                }
                break;
            }
            if !visited.insert(current.clone()) {
                return Err("ciclo de links simbólicos proibido no pacote tar.gz".to_owned());
            }
            match link_map.get(&current) {
                Some(next) => current = next.clone(),
                None => break,
            }
        }
    }
    Ok(())
}

/// Extrator ZIP enxuto (Stored 0 + Deflate 8 via `flate2`), rejeitando path traversal.
fn extract_zip(
    id: &str,
    archive_path: &Path,
    staging_extract: &Path,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let bytes = fs::read(archive_path).map_err(|e| format!("falha ao ler zip: {e}"))?;
    let mut pos = 0_usize;
    while pos + 4 <= bytes.len() {
        if cancel.load(Ordering::Relaxed) {
            return Err("instalação cancelada".to_owned());
        }
        let sig = u32::from_le_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]);
        if sig != 0x0403_4B50 {
            break;
        }
        if pos + 30 > bytes.len() {
            return Err("cabeçalho local ZIP truncado".to_owned());
        }
        let flags = u16::from_le_bytes([bytes[pos + 6], bytes[pos + 7]]);
        let method = u16::from_le_bytes([bytes[pos + 8], bytes[pos + 9]]);
        let comp_size = u32::from_le_bytes([
            bytes[pos + 18],
            bytes[pos + 19],
            bytes[pos + 20],
            bytes[pos + 21],
        ]) as usize;
        let name_len = u16::from_le_bytes([bytes[pos + 26], bytes[pos + 27]]) as usize;
        let extra_len = u16::from_le_bytes([bytes[pos + 28], bytes[pos + 29]]) as usize;
        if flags & 0x0008 != 0 {
            return Err("entradas ZIP com data descriptor pós-dados não suportadas".to_owned());
        }
        let name_start = pos + 30;
        let data_start = name_start + name_len + extra_len;
        let data_end = data_start.saturating_add(comp_size);
        if data_end > bytes.len() {
            return Err("entrada ZIP truncada".to_owned());
        }
        let raw_name =
            String::from_utf8_lossy(&bytes[name_start..name_start + name_len]).into_owned();
        if !raw_name.ends_with('/') {
            let rel = safe_relative_archive_path(&raw_name)?;
            if let Some(file_name) = rel.file_name().and_then(|s| s.to_str()) {
                if is_wanted_artifact(id, file_name) {
                    let target_name = normalize_license_filename(file_name);
                    let dst = staging_extract.join(target_name);
                    let payload = &bytes[data_start..data_end];
                    let mut out = File::create(&dst)
                        .map_err(|e| format!("erro ao gravar {}: {e}", dst.display()))?;
                    match method {
                        0 => out
                            .write_all(payload)
                            .map_err(|e| format!("erro ZIP stored: {e}"))?,
                        8 => {
                            let mut dec = DeflateDecoder::new(Cursor::new(payload));
                            io::copy(&mut dec, &mut out)
                                .map_err(|e| format!("erro ZIP deflate: {e}"))?;
                        }
                        other => return Err(format!("método ZIP não suportado: {other}")),
                    }
                    mark_unix_executable_if_needed(&dst, target_name);
                }
            }
        }
        pos = data_end;
    }
    Ok(())
}

/// Escolhe o pacote (URL, SHA-256) do componente para o SO e a arquitetura informados.
/// Função pura (sem estado do processo) para ser testada em qualquer plataforma.
/// `os` e `arch` seguem `std::env::consts::{OS, ARCH}` (ex.: "macos" / "aarch64").
pub fn select_package(
    spec: &ComponentSpec,
    source: ComponentSource,
    os: &str,
    arch: &str,
) -> Result<(&'static str, &'static str), String> {
    let hestia = source == ComponentSource::HestiaRelease;
    match (os, arch) {
        ("windows", "x86_64") if hestia => {
            Ok((spec.url_hestia_windows, spec.sha256_hestia_windows))
        }
        ("windows", "x86_64") => Ok((spec.url_alt_windows, spec.sha256_alt_windows)),
        ("linux", "x86_64") if hestia => Ok((spec.url_hestia_linux, spec.sha256_hestia_linux)),
        ("linux", "x86_64") => Ok((spec.url_alt_linux, spec.sha256_alt_linux)),
        // macOS: sempre o pacote Hestia da arquitetura (o universal do app escolhe a fatia em tempo de execução).
        ("macos", "aarch64") => Ok((spec.url_hestia_macos_arm64, spec.sha256_hestia_macos_arm64)),
        ("macos", "x86_64") => Ok((
            spec.url_hestia_macos_x86_64,
            spec.sha256_hestia_macos_x86_64,
        )),
        _ => Err(format!(
            "componente opcional '{}' não tem pacote para {os}/{arch}",
            spec.id
        )),
    }
}

fn default_source_spec(
    spec: &ComponentSpec,
    source: ComponentSource,
    custom_url: Option<&str>,
) -> Result<(String, String), String> {
    if let Ok(env_url) = std::env::var(spec.url_env) {
        if !env_url.trim().is_empty() {
            let hash =
                std::env::var(spec.sha256_env).unwrap_or_else(|_| PLACEHOLDER_SHA256.to_owned());
            return Ok((env_url, hash));
        }
    }
    if let Some(url) = custom_url.filter(|u| !u.trim().is_empty()) {
        let hash = std::env::var(spec.sha256_env).unwrap_or_else(|_| PLACEHOLDER_SHA256.to_owned());
        return Ok((url.to_owned(), hash));
    }
    let (url, hash) = select_package(spec, source, std::env::consts::OS, std::env::consts::ARCH)?;
    let final_hash = std::env::var(spec.sha256_env)
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| hash.to_owned());
    Ok((url.to_owned(), final_hash))
}

pub fn install_staging_atomically(
    spec: &ComponentSpec,
    staging_unpacked: &Path,
    dest_root: &Path,
    sha256: &str,
) -> Result<(), String> {
    let main_lib = expected_main_filenames(spec.id)
        .iter()
        .find(|name| staging_unpacked.join(name).is_file())
        .copied()
        .ok_or_else(|| {
            format!(
                "artefato principal de {} ausente no pacote extraído",
                spec.display_name
            )
        })?;
    let license_present = staging_unpacked.join("LICENSE.txt").is_file();
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let manifest = ComponentManifest {
        id: spec.id.to_owned(),
        version: spec.version.to_owned(),
        sha256: sha256.to_owned(),
        main_lib: main_lib.to_owned(),
        license_present,
        installed_at_ms: now_ms,
    };
    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|e| format!("erro ao serializar manifest: {e}"))?;
    fs::write(staging_unpacked.join(MANIFEST_FILE), manifest_bytes)
        .map_err(|e| format!("erro ao gravar manifest: {e}"))?;

    if let Some(parent) = dest_root.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("erro ao criar pasta de componentes: {e}"))?;
    }
    let backup = dest_root.with_extension(format!("bak-{now_ms}"));
    let had_old = dest_root.exists();
    if had_old {
        fs::rename(dest_root, &backup)
            .map_err(|e| format!("erro ao preparar substituição da versão anterior: {e}"))?;
    }
    if let Err(err) = fs::rename(staging_unpacked, dest_root) {
        if had_old {
            let _ = fs::rename(&backup, dest_root);
        }
        return Err(format!("erro ao ativar componente {}: {err}", spec.id));
    }
    if had_old {
        let _ = fs::remove_dir_all(&backup);
    }
    Ok(())
}

async fn run_install_pipeline(
    app: &AppHandle,
    spec: &'static ComponentSpec,
    rt: &Arc<ComponentRuntime>,
    root: &Path,
    source: Option<&str>,
    custom_url: Option<&str>,
) -> Result<(), String> {
    let src = ComponentSource::from_option(source);
    let (url, expected_sha256) = default_source_spec(spec, src, custom_url)?;
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let staging_dir = root
        .parent()
        .unwrap_or(root)
        .join(format!(".{}-staging-{now_ms}", spec.subdir));
    let guard = StagingGuard::new(staging_dir)
        .map_err(|e| format!("erro ao criar pasta temporária: {e}"))?;

    let is_zip = url.to_ascii_lowercase().ends_with(".zip");
    let archive_path = guard.path().join(if is_zip {
        "package.zip"
    } else {
        "package.tar.gz"
    });
    let unpacked_dir = guard.path().join("unpacked");
    fs::create_dir_all(&unpacked_dir)
        .map_err(|e| format!("erro ao criar pasta de extração: {e}"))?;

    let client = reqwest::Client::builder()
        .user_agent(concat!("Hestia/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("erro ao iniciar cliente HTTP: {e}"))?;
    let mut resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("falha ao baixar {} de {url}: {e}", spec.id))?;
    if !resp.status().is_success() {
        return Err(format!(
            "servidor devolveu HTTP {} para {url}",
            resp.status()
        ));
    }
    let total = resp.content_length();
    rt.machine
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .total_bytes = total;

    let mut out = File::create(&archive_path)
        .map_err(|e| format!("erro ao criar arquivo temporário: {e}"))?;
    let mut downloaded = 0_u64;
    let mut last_emit = 0_u64;
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("erro durante download de {}: {e}", spec.id))?
    {
        if rt.cancel.load(Ordering::Relaxed) {
            return Err("instalação cancelada pelo usuário".to_owned());
        }
        out.write_all(&chunk)
            .map_err(|e| format!("erro ao gravar download: {e}"))?;
        downloaded += chunk.len() as u64;
        if downloaded.saturating_sub(last_emit) >= 256 * 1024
            || total.is_some_and(|t| downloaded >= t)
        {
            rt.machine
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .downloaded_bytes = downloaded;
            emit_status(app, spec, &build_status(spec, root));
            last_emit = downloaded;
        }
    }
    out.flush()
        .map_err(|e| format!("erro ao finalizar arquivo baixado: {e}"))?;
    drop(out);

    {
        let mut m = rt.machine.lock().unwrap_or_else(|e| e.into_inner());
        m.downloaded_bytes = downloaded;
        m.set_phase("verifying");
    }
    emit_status(app, spec, &build_status(spec, root));

    let verify_path = archive_path.clone();
    let verified_sha256 = tauri::async_runtime::spawn_blocking(move || {
        verify_sha256_file(&verify_path, &expected_sha256)
    })
    .await
    .map_err(|e| format!("falha interna na verificação SHA-256: {e}"))??;

    rt.machine
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .set_phase("extracting");
    emit_status(app, spec, &build_status(spec, root));

    let comp_id = spec.id;
    let extract_src = archive_path.clone();
    let extract_dst = unpacked_dir.clone();
    let cancel = rt.cancel.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if is_zip {
            extract_zip(comp_id, &extract_src, &extract_dst, &cancel)
        } else {
            extract_tar_gz(comp_id, &extract_src, &extract_dst, &cancel)
        }
    })
    .await
    .map_err(|e| format!("falha interna na extração do pacote: {e}"))??;

    if rt.cancel.load(Ordering::Relaxed) {
        return Err("instalação cancelada pelo usuário".to_owned());
    }
    install_staging_atomically(spec, &unpacked_dir, root, &verified_sha256)?;
    let _ = guard;
    Ok(())
}

#[tauri::command]
pub fn optional_components_list(app: AppHandle) -> Result<Vec<OptionalComponentStatus>, String> {
    registry()
        .iter()
        .map(|spec| {
            component_root(&app, spec.id).map(|root| build_status_for_app(&app, spec, &root))
        })
        .collect()
}

#[tauri::command]
pub fn optional_component_status(
    app: AppHandle,
    id: String,
) -> Result<OptionalComponentStatus, String> {
    let spec = find_spec(&id).ok_or_else(|| format!("componente desconhecido: {id}"))?;
    let root = component_root(&app, spec.id)?;
    Ok(build_status_for_app(&app, spec, &root))
}

#[tauri::command]
pub fn optional_component_cancel(id: String) -> Result<(), String> {
    let spec = find_spec(&id).ok_or_else(|| format!("componente desconhecido: {id}"))?;
    runtime_for(spec.id).cancel.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn optional_component_remove(
    app: AppHandle,
    id: String,
) -> Result<OptionalComponentStatus, String> {
    let spec = find_spec(&id).ok_or_else(|| format!("componente desconhecido: {id}"))?;
    let rt = runtime_for(spec.id);
    if rt.machine.lock().unwrap_or_else(|e| e.into_inner()).busy {
        return Err("aguarde ou cancele o download atual antes de remover".to_owned());
    }
    let root = component_root(&app, spec.id)?;
    if root.exists() {
        fs::remove_dir_all(&root)
            .map_err(|e| format!("falha ao remover componente {}: {e}", spec.id))?;
    }
    rt.machine
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .reset_idle();
    let status = build_status_for_app(&app, spec, &root);
    emit_status(&app, spec, &status);
    Ok(status)
}

#[tauri::command]
pub async fn optional_component_install(
    app: AppHandle,
    id: String,
    source: Option<String>,
    custom_url: Option<String>,
) -> Result<OptionalComponentStatus, String> {
    let spec = find_spec(&id).ok_or_else(|| format!("componente desconhecido: {id}"))?;
    let root = component_root(&app, spec.id)?;
    let rt = runtime_for(spec.id);
    {
        let mut m = rt.machine.lock().unwrap_or_else(|e| e.into_inner());
        if m.busy {
            return Err(format!("download de {} já está em andamento", spec.id));
        }
        rt.cancel.store(false, Ordering::Relaxed);
        m.start();
    }
    emit_status(&app, spec, &build_status_for_app(&app, spec, &root));

    match run_install_pipeline(
        &app,
        spec,
        &rt,
        &root,
        source.as_deref(),
        custom_url.as_deref(),
    )
    .await
    {
        Ok(()) => {
            rt.machine
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .finish();
            let status = build_status_for_app(&app, spec, &root);
            emit_status(&app, spec, &status);
            Ok(status)
        }
        Err(err) => {
            eprintln!("[optional_components] {} install error: {err}", spec.id);
            let code = classify_component_error_code(&err).to_owned();
            rt.machine
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .fail(code.clone());
            let status = build_status_for_app(&app, spec, &root);
            emit_status(&app, spec, &status);
            Err(code)
        }
    }
}

/// Instala pacote `.tar.gz`/`.tgz`/`.zip` escolhido localmente pelo usuário, validando SHA-256 quando fixado.
pub fn install_component_from_local_file(
    spec: &ComponentSpec,
    archive_path: &Path,
    dest_root: &Path,
    cancel: &AtomicBool,
) -> Result<String, String> {
    if !archive_path.is_file() {
        return Err("arquivo local inexistente".to_owned());
    }
    let name_lower = archive_path
        .file_name()
        .and_then(|s| s.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let is_zip = name_lower.ends_with(".zip");
    let is_tar_gz = name_lower.ends_with(".tar.gz") || name_lower.ends_with(".tgz");
    if !is_zip && !is_tar_gz {
        return Err("extensão de arquivo inválida (use .tar.gz, .tgz ou .zip)".to_owned());
    }

    let (_, expected_sha256) = default_source_spec(spec, ComponentSource::HestiaRelease, None)?;
    let alt_sha256 = select_package(
        spec,
        ComponentSource::UpstreamAlt,
        std::env::consts::OS,
        std::env::consts::ARCH,
    )
    .ok()
    .map(|(_, hash)| hash)
    .filter(|h| {
        h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()) && *h != PLACEHOLDER_SHA256
    });
    let verified_sha256 = if expected_sha256
        .trim()
        .eq_ignore_ascii_case(PLACEHOLDER_SHA256)
    {
        compute_sha256_file(archive_path)?
    } else {
        match verify_sha256_file(archive_path, &expected_sha256) {
            Ok(actual) => actual,
            Err(primary_err) => match alt_sha256 {
                Some(alt) => verify_sha256_file(archive_path, alt).map_err(|_| primary_err)?,
                None => return Err(primary_err),
            },
        }
    };
    if cancel.load(Ordering::Relaxed) {
        return Err("instalação cancelada pelo usuário".to_owned());
    }

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let staging_dir = dest_root
        .parent()
        .unwrap_or(dest_root)
        .join(format!(".{}-local-{now_ms}", spec.subdir));
    let guard = StagingGuard::new(staging_dir)
        .map_err(|e| format!("erro ao criar pasta temporária: {e}"))?;
    let unpacked_dir = guard.path().join("unpacked");
    fs::create_dir_all(&unpacked_dir)
        .map_err(|e| format!("erro ao criar pasta de extração: {e}"))?;

    if is_zip {
        extract_zip(spec.id, archive_path, &unpacked_dir, cancel)?;
    } else {
        extract_tar_gz(spec.id, archive_path, &unpacked_dir, cancel)?;
    }
    if cancel.load(Ordering::Relaxed) {
        return Err("instalação cancelada pelo usuário".to_owned());
    }
    install_staging_atomically(spec, &unpacked_dir, dest_root, &verified_sha256)?;
    let _ = guard;
    Ok(verified_sha256)
}

#[tauri::command]
pub async fn optional_component_install_from_file(
    app: AppHandle,
    id: String,
    path: Option<String>,
) -> Result<OptionalComponentStatus, String> {
    let spec = find_spec(&id).ok_or_else(|| format!("componente desconhecido: {id}"))?;
    let root = component_root(&app, spec.id)?;
    let archive_path = if let Some(raw_path) = path.filter(|p| !p.trim().is_empty()) {
        PathBuf::from(raw_path)
    } else {
        let picker_app = app.clone();
        let chosen = tauri::async_runtime::spawn_blocking(move || {
            picker_app
                .dialog()
                .file()
                .add_filter("Package", &["tar.gz", "tgz", "zip", "gz"])
                .blocking_pick_file()
        })
        .await
        .map_err(|e| format!("seletor de arquivos falhou: {e}"))?;
        let Some(file) = chosen else {
            return Ok(build_status_for_app(&app, spec, &root));
        };
        file.into_path()
            .map_err(|e| format!("caminho inválido: {e}"))?
    };

    let rt = runtime_for(spec.id);
    {
        let mut m = rt.machine.lock().unwrap_or_else(|e| e.into_inner());
        if m.busy {
            return Err(format!("instalação de {} já está em andamento", spec.id));
        }
        rt.cancel.store(false, Ordering::Relaxed);
        m.start();
        m.set_phase("extracting");
    }
    emit_status(&app, spec, &build_status_for_app(&app, spec, &root));

    let root_bg = root.clone();
    let cancel = rt.cancel.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        install_component_from_local_file(spec, &archive_path, &root_bg, &cancel)
    })
    .await
    .map_err(|e| format!("falha interna na instalação local: {e}"))
    .and_then(|inner| inner);

    match res {
        Ok(_) => {
            rt.machine
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .finish();
            let status = build_status_for_app(&app, spec, &root);
            emit_status(&app, spec, &status);
            Ok(status)
        }
        Err(err) => {
            eprintln!(
                "[optional_components] {} local install error: {err}",
                spec.id
            );
            let code = classify_component_error_code(&err).to_owned();
            rt.machine
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .fail(code.clone());
            let status = build_status_for_app(&app, spec, &root);
            emit_status(&app, spec, &status);
            Err(code)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_tmp(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("hestia_opt_comp_{tag}_{nanos}"))
    }

    #[test]
    fn registro_tem_oidn_e_ffmpeg() {
        let ids: Vec<&str> = registry().iter().map(|s| s.id).collect();
        assert_eq!(ids, vec!["oidn", "ffmpeg"]);
        assert_eq!(find_spec("ffmpeg").unwrap().license, "LGPL-3.0-or-later");
        assert_eq!(find_spec("oidn").unwrap().license, "Apache-2.0");
    }

    #[test]
    fn sha256_aceita_e_recusa_hash() {
        let dir = unique_tmp("sha");
        fs::create_dir_all(&dir).expect("mkdir");
        let file = dir.join("blob.bin");
        fs::write(&file, b"hestia-component-payload").expect("write");
        let mut hasher = Sha256::new();
        hasher.update(b"hestia-component-payload");
        let expected: String = hasher
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();

        assert_eq!(
            verify_sha256_file(&file, &expected).expect("hash ok"),
            expected
        );
        assert!(verify_sha256_file(&file, &"a".repeat(64)).is_err());
        assert!(verify_sha256_file(&file, PLACEHOLDER_SHA256).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn staging_guard_limpa_em_falha() {
        let dir = unique_tmp("staging");
        let leaked = dir.join("parcial.tmp");
        {
            let _guard = StagingGuard::new(dir.clone()).expect("guard");
            fs::write(&leaked, b"partial").expect("write");
            assert!(leaked.exists());
        }
        assert!(
            !dir.exists(),
            "StagingGuard deve remover tudo ao falhar/sair"
        );
    }

    #[test]
    fn safe_rel_path_rejeita_traversal() {
        assert!(safe_relative_archive_path("ffmpeg/bin/ffmpeg").is_ok());
        assert!(safe_relative_archive_path("../evil.so").is_err());
        assert!(safe_relative_archive_path("/etc/passwd").is_err());
        assert!(safe_relative_archive_path("C:\\Windows\\system32.dll").is_err());
    }

    #[test]
    fn manifest_roundtrip_para_oidn_e_ffmpeg() {
        for id in ["oidn", "ffmpeg"] {
            let spec = find_spec(id).unwrap();
            let root = unique_tmp(&format!("manifest_{id}"));
            fs::create_dir_all(&root).expect("mkdir");
            assert!(detect_installed_dir(id, &root).is_none());

            let main_name = expected_main_filenames(id)[0];
            let src_stage = unique_tmp(&format!("stage_{id}"));
            fs::create_dir_all(&src_stage).expect("mkdir stage");
            fs::write(src_stage.join(main_name), b"stub").expect("write main");
            fs::write(src_stage.join("LICENSE.txt"), b"license").expect("write license");

            let sha = "b".repeat(64);
            install_staging_atomically(spec, &src_stage, &root, &sha).expect("install");
            let detected = detect_installed_dir(id, &root).expect("detected");
            assert_eq!(detected.id, id);
            assert_eq!(detected.sha256, sha);
            assert!(detected.license_present);

            let _ = fs::remove_dir_all(&root);
            let _ = fs::remove_dir_all(&src_stage);
        }
    }

    #[test]
    fn classificacao_erro_nunca_expoe_http_404() {
        let code = classify_component_error_code(
            "servidor devolveu HTTP 404 Not Found para https://exemplo.com/oidn.tar.gz",
        );
        assert_eq!(code, "err:unavailable");
        assert!(!code.contains("404") && !code.to_ascii_lowercase().contains("http"));
        assert_eq!(
            classify_component_error_code("falha na verificação SHA-256"),
            "err:checksum"
        );
        assert_eq!(
            classify_component_error_code("pacote tar.gz inválido"),
            "err:archive"
        );
        assert_eq!(
            classify_component_error_code("instalação cancelada pelo usuário"),
            "err:cancelled"
        );
        assert_eq!(
            classify_component_error_code("timeout DNS ao conectar"),
            "err:network"
        );
    }

    #[test]
    fn instalar_de_arquivo_local_rejeita_hash_e_extensao() {
        let spec = find_spec("oidn").unwrap();
        let tmp = unique_tmp("local_pkg");
        let root = tmp.join("installed");
        fs::create_dir_all(&tmp).expect("mkdir tmp");

        let archive_path = tmp.join("oidn-local.tar.gz");
        {
            let file = File::create(&archive_path).expect("create tgz");
            let gz = flate2::write::GzEncoder::new(file, flate2::Compression::default());
            let mut builder = tar::Builder::new(gz);
            let main_name = expected_main_filenames("oidn")[0];
            let main_bytes = b"oidn-bin-stub";
            let mut header = tar::Header::new_gnu();
            header.set_size(main_bytes.len() as u64);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(
                    &mut header,
                    format!("oidn/lib/{main_name}"),
                    &main_bytes[..],
                )
                .expect("append lib");

            let lic_bytes = b"Apache-2.0";
            let mut lic_hdr = tar::Header::new_gnu();
            lic_hdr.set_size(lic_bytes.len() as u64);
            lic_hdr.set_mode(0o644);
            lic_hdr.set_cksum();
            builder
                .append_data(&mut lic_hdr, "oidn/LICENSE.txt", &lic_bytes[..])
                .expect("append lic");
            builder
                .into_inner()
                .expect("finish tar")
                .finish()
                .expect("finish gz");
        }

        // O registro fixa o SHA-256 do pacote oficial: um tar.gz de teste deve ser recusado por checksum.
        let cancel = AtomicBool::new(false);
        let err =
            install_component_from_local_file(spec, &archive_path, &root, &cancel).unwrap_err();
        assert_eq!(classify_component_error_code(&err), "err:checksum");
        assert!(
            !root.exists(),
            "nada deve ser ativado quando o hash não confere"
        );

        let bad_file = tmp.join("nao_suportado.txt");
        fs::write(&bad_file, b"invalid").expect("write txt");
        let err = install_component_from_local_file(spec, &bad_file, &root, &cancel).unwrap_err();
        assert_eq!(classify_component_error_code(&err), "err:archive");

        let _ = fs::remove_dir_all(&tmp);
    }

    /// Pacotes reais (opcional): `HESTIA_TEST_OIDN_PKG` / `HESTIA_TEST_FFMPEG_PKG` apontam para os `.tar.gz`
    /// montados. Sem a variável o teste é ignorado. Usa o caminho de código de "Instalar de arquivo".
    #[test]
    fn instala_pacotes_reais_de_arquivo_local() {
        for (id, env_var) in [
            ("oidn", "HESTIA_TEST_OIDN_PKG"),
            ("ffmpeg", "HESTIA_TEST_FFMPEG_PKG"),
        ] {
            let Ok(pkg) = std::env::var(env_var) else {
                continue;
            };
            let spec = find_spec(id).unwrap();
            let tmp = unique_tmp(&format!("real_{id}"));
            let root = tmp.join("installed");
            fs::create_dir_all(&tmp).expect("mkdir tmp");
            let cancel = AtomicBool::new(false);
            let sha = install_component_from_local_file(spec, Path::new(&pkg), &root, &cancel)
                .expect("pacote real deve instalar");
            assert_eq!(
                sha, spec.sha256_hestia_linux,
                "SHA-256 do pacote deve bater com o registro"
            );
            let detected = detect_installed_dir(id, &root).expect("componente detectado");
            assert!(
                detected.license_present,
                "{id}: LICENSE.txt deve ser extraído"
            );
            assert_eq!(detected.main_lib.as_str(), expected_main_filenames(id)[0]);
            let _ = fs::remove_dir_all(&tmp);
        }
    }

    /// Extrator ZIP contra os pacotes Windows reais (`HESTIA_TEST_OIDN_WIN_PKG` / `HESTIA_TEST_FFMPEG_WIN_PKG`).
    #[test]
    fn extrai_zips_reais_windows() {
        let cases = [
            ("oidn", "HESTIA_TEST_OIDN_WIN_PKG", "OpenImageDenoise.dll"),
            ("ffmpeg", "HESTIA_TEST_FFMPEG_WIN_PKG", "ffmpeg.exe"),
        ];
        for (id, env_var, main) in cases {
            let Ok(pkg) = std::env::var(env_var) else {
                continue;
            };
            let dir = unique_tmp(&format!("zipwin_{id}"));
            fs::create_dir_all(&dir).expect("mkdir");
            let cancel = AtomicBool::new(false);
            extract_zip(id, Path::new(&pkg), &dir, &cancel).expect("zip real deve extrair");
            assert!(dir.join(main).is_file(), "{id}: {main} extraído");
            assert!(
                dir.join("LICENSE.txt").is_file(),
                "{id}: LICENSE.txt extraído"
            );
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn pacote_macos_segue_a_arquitetura() {
        let oidn = find_spec("oidn").unwrap();
        let (url, sha) =
            select_package(oidn, ComponentSource::HestiaRelease, "macos", "aarch64").unwrap();
        assert!(url.ends_with("hestia-oidn-2.3.3-macos-arm64.tar.gz"));
        assert_eq!(
            sha,
            "aae10eb4cb04e16236e2f105c557948da6a22b452f0e654a3111b5a152907ad2"
        );
        let (url, sha) =
            select_package(oidn, ComponentSource::HestiaRelease, "macos", "x86_64").unwrap();
        assert!(url.ends_with("hestia-oidn-2.3.3-macos-x86_64.tar.gz"));
        assert_eq!(
            sha,
            "a1f3951ba44e43cbd9c850a4601a8483b08b5a2be2a27a27f7130f6fc89ace15"
        );
        // A fonte "intel" no macOS usa o mesmo pacote Hestia (o oficial não instala, pendência B).
        let (url_intel, _) =
            select_package(oidn, ComponentSource::UpstreamAlt, "macos", "aarch64").unwrap();
        assert_eq!(
            url_intel,
            select_package(oidn, ComponentSource::HestiaRelease, "macos", "aarch64")
                .unwrap()
                .0
        );
    }

    #[test]
    fn pacote_recusa_plataforma_sem_build() {
        let oidn = find_spec("oidn").unwrap();
        assert!(select_package(oidn, ComponentSource::HestiaRelease, "linux", "aarch64").is_err());
        assert!(select_package(oidn, ComponentSource::HestiaRelease, "macos", "riscv64").is_err());
        assert!(select_package(oidn, ComponentSource::HestiaRelease, "freebsd", "x86_64").is_err());
        let (url, _) =
            select_package(oidn, ComponentSource::HestiaRelease, "linux", "x86_64").unwrap();
        assert!(url.ends_with("hestia-oidn-2.3.3-linux-x86_64.tar.gz"));
    }

    #[test]
    fn hash_ffmpeg_macos_pendente_nunca_e_aceito() {
        let ffmpeg = find_spec("ffmpeg").unwrap();
        for sha in [
            ffmpeg.sha256_hestia_macos_arm64,
            ffmpeg.sha256_hestia_macos_x86_64,
        ] {
            // Marcador não-hex: verify_sha256_file recusa antes de comparar qualquer arquivo.
            assert!(
                sha.len() != 64 || !sha.bytes().all(|b| b.is_ascii_hexdigit()),
                "hash pendente deve ser marcador: {sha}"
            );
            assert_ne!(sha, PLACEHOLDER_SHA256);
        }
        let dir = unique_tmp("ffmpeg_macos_pendente");
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("pacote.tar.gz");
        fs::write(&file, b"qualquer conteudo").unwrap();
        assert!(verify_sha256_file(&file, ffmpeg.sha256_hestia_macos_arm64).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn oidn_macos_mantem_dylib_principal_e_extensao_executavel() {
        assert_eq!(
            expected_main_filenames_for("oidn", "macos"),
            &["libOpenImageDenoise.2.dylib"][..]
        );
        assert_eq!(
            expected_main_filenames_for("ffmpeg", "macos"),
            &["ffmpeg"][..]
        );
        assert_eq!(
            expected_main_filenames_for("oidn", "linux"),
            &["libOpenImageDenoise.so.2", "libOpenImageDenoise.so"][..]
        );
        assert_eq!(
            expected_main_filenames_for("oidn", "windows"),
            &["OpenImageDenoise.dll"][..]
        );
    }

    #[test]
    fn extrai_tar_gz_com_symlinks_relativos_oidn() {
        let tmp = unique_tmp("oidn_symlink_chain");
        let unpacked = tmp.join("unpacked");
        let installed = tmp.join("installed");
        fs::create_dir_all(&unpacked).unwrap();

        let archive_path = tmp.join("oidn-intel.tar.gz");
        {
            let file = File::create(&archive_path).unwrap();
            let gz = flate2::write::GzEncoder::new(file, flate2::Compression::default());
            let mut builder = tar::Builder::new(gz);

            // Symlinks listados ANTES do arquivo real versionado `.so.2.3.3`
            let mut sym1 = tar::Header::new_gnu();
            sym1.set_entry_type(tar::EntryType::Symlink);
            sym1.set_size(0);
            sym1.set_mode(0o777);
            builder
                .append_link(
                    &mut sym1,
                    "oidn/lib/libOpenImageDenoise.so",
                    "libOpenImageDenoise.so.2",
                )
                .unwrap();

            let mut sym2 = tar::Header::new_gnu();
            sym2.set_entry_type(tar::EntryType::Symlink);
            sym2.set_size(0);
            sym2.set_mode(0o777);
            builder
                .append_link(
                    &mut sym2,
                    "oidn/lib/libOpenImageDenoise.so.2",
                    "libOpenImageDenoise.so.2.3.3",
                )
                .unwrap();

            let so_bytes = b"ELF-oidn-2.3.3-stub";
            let mut real_hdr = tar::Header::new_gnu();
            real_hdr.set_size(so_bytes.len() as u64);
            real_hdr.set_mode(0o755);
            real_hdr.set_cksum();
            builder
                .append_data(
                    &mut real_hdr,
                    "oidn/lib/libOpenImageDenoise.so.2.3.3",
                    &so_bytes[..],
                )
                .unwrap();

            let lic_bytes = b"Apache-2.0";
            let mut lic_hdr = tar::Header::new_gnu();
            lic_hdr.set_size(lic_bytes.len() as u64);
            lic_hdr.set_mode(0o644);
            lic_hdr.set_cksum();
            builder
                .append_data(&mut lic_hdr, "oidn/LICENSE.txt", &lic_bytes[..])
                .unwrap();

            builder.into_inner().unwrap().finish().unwrap();
        }

        let cancel = AtomicBool::new(false);
        extract_tar_gz("oidn", &archive_path, &unpacked, &cancel)
            .expect("symlinks relativos devem extrair");
        assert_eq!(
            fs::read(unpacked.join("libOpenImageDenoise.so.2.3.3")).unwrap(),
            b"ELF-oidn-2.3.3-stub"
        );
        assert_eq!(
            fs::read(unpacked.join("libOpenImageDenoise.so.2")).unwrap(),
            b"ELF-oidn-2.3.3-stub"
        );
        assert_eq!(
            fs::read(unpacked.join("libOpenImageDenoise.so")).unwrap(),
            b"ELF-oidn-2.3.3-stub"
        );

        let spec = find_spec("oidn").unwrap();
        install_staging_atomically(spec, &unpacked, &installed, &"c".repeat(64))
            .expect("manifest valido");
        let detected = detect_installed_dir("oidn", &installed).unwrap();
        assert!(detected.license_present);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn extrai_tar_gz_rejeita_symlink_inseguro_e_ciclo() {
        let cancel = AtomicBool::new(false);
        let write_sym_tar = |path: &Path, name: &str, target: &str| {
            let file = File::create(path).unwrap();
            let gz = flate2::write::GzEncoder::new(file, flate2::Compression::default());
            let mut builder = tar::Builder::new(gz);
            let mut hdr = tar::Header::new_gnu();
            hdr.set_entry_type(tar::EntryType::Symlink);
            hdr.set_size(0);
            hdr.set_mode(0o777);
            builder.append_link(&mut hdr, name, target).unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        };

        let tmp = unique_tmp("oidn_bad_sym");
        let out = tmp.join("out");
        fs::create_dir_all(&out).unwrap();

        let abs_tar = tmp.join("abs.tar.gz");
        write_sym_tar(&abs_tar, "oidn/lib/libOpenImageDenoise.so.2", "/etc/passwd");
        let err_abs = extract_tar_gz("oidn", &abs_tar, &out, &cancel).unwrap_err();
        assert_eq!(classify_component_error_code(&err_abs), "err:archive");

        let esc_tar = tmp.join("esc.tar.gz");
        write_sym_tar(
            &esc_tar,
            "oidn/lib/libOpenImageDenoise.so.2",
            "../../../etc/passwd",
        );
        let err_esc = extract_tar_gz("oidn", &esc_tar, &out, &cancel).unwrap_err();
        assert_eq!(classify_component_error_code(&err_esc), "err:archive");

        let cyc_tar = tmp.join("cyc.tar.gz");
        {
            let file = File::create(&cyc_tar).unwrap();
            let gz = flate2::write::GzEncoder::new(file, flate2::Compression::default());
            let mut builder = tar::Builder::new(gz);
            let mut h1 = tar::Header::new_gnu();
            h1.set_entry_type(tar::EntryType::Symlink);
            h1.set_size(0);
            builder
                .append_link(
                    &mut h1,
                    "oidn/lib/libOpenImageDenoise.so",
                    "libOpenImageDenoise.so.2",
                )
                .unwrap();
            let mut h2 = tar::Header::new_gnu();
            h2.set_entry_type(tar::EntryType::Symlink);
            h2.set_size(0);
            builder
                .append_link(
                    &mut h2,
                    "oidn/lib/libOpenImageDenoise.so.2",
                    "libOpenImageDenoise.so",
                )
                .unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        }
        let err_cyc = extract_tar_gz("oidn", &cyc_tar, &out, &cancel).unwrap_err();
        assert_eq!(classify_component_error_code(&err_cyc), "err:archive");

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ffmpeg_linux_alt_usa_tar_gz_suportado() {
        let ffmpeg = find_spec("ffmpeg").unwrap();
        let (url, sha) =
            select_package(ffmpeg, ComponentSource::UpstreamAlt, "linux", "x86_64").unwrap();
        assert!(
            url.ends_with(".tar.gz"),
            "url alt linux deve ser .tar.gz: {url}"
        );
        assert_eq!(sha.len(), 64);
        assert!(sha.bytes().all(|b| b.is_ascii_hexdigit()));
    }

    #[test]
    fn oidn_empacotado_reporta_instalado_e_bundled_sem_download() {
        let oidn = find_spec("oidn").unwrap();
        let tmp = unique_tmp("oidn_bundled");
        let empty_user = tmp.join("user");
        let bundled = tmp.join("bundled");
        fs::create_dir_all(&empty_user).unwrap();
        fs::create_dir_all(&bundled).unwrap();

        let main_lib = expected_main_filenames("oidn")[0];
        fs::write(bundled.join(main_lib), b"oidn-bundled").unwrap();
        fs::write(bundled.join("NOTICE-OIDN.txt"), b"Apache-2.0").unwrap();

        let st = build_status_with_bundled(oidn, &empty_user, Some(&bundled));
        assert!(st.installed);
        assert!(st.bundled);
        assert!(st.license_present);
        assert_eq!(st.phase, "installed");
        assert_eq!(st.percent, 100);
        assert_eq!(
            st.lib_dir.as_deref(),
            Some(bundled.to_string_lossy().as_ref())
        );

        let st_absent = build_status_with_bundled(oidn, &empty_user, None);
        assert!(!st_absent.bundled);

        let _ = fs::remove_dir_all(&tmp);
    }
}
