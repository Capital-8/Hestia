//! Gerenciador do componente opcional **Intel Open Image Denoise (OIDN)** (`G-ia-denoise`).
//!
//! O Intel OIDN (~120 MB) **não** é empacotado no instalador do Hestia:
//! - Baixa sob demanda para `<app_data_dir>/components/oidn` (fora da pasta de instalação do app,
//!   preservado entre atualizações).
//! - Verifica hash **SHA-256** fixo antes da extração/instalação.
//! - Suporta progresso, cancelamento e limpeza atômica via [`StagingGuard`] (sem lixo em falha).

use std::fs::{self, File};
use std::io::{self, BufReader, Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use flate2::read::{DeflateDecoder, GzDecoder};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tar::Archive;
use tauri::{AppHandle, Emitter, Manager};

/// Versão alvo empacotada do Intel Open Image Denoise (Apache-2.0).
pub const OIDN_VERSION: &str = "2.3.3";
/// Tamanho aproximado exibido na UI (`~120 MB`).
pub const OIDN_SIZE_ESTIMATE_MB: u32 = 120;
/// Variável de ambiente usada pelo sidecar para localizar a biblioteca dinâmica instalada.
pub const OIDN_DIR_ENV: &str = "HESTIA_OIDN_DIR";
/// Evento emitido para a webview com avanços de download/verificação/extração.
pub const OIDN_PROGRESS_EVENT: &str = "oidn-component-progress";

/// URL padrão de release do Hestia (asset empacotado por SO) e alternativa oficial da Intel.
pub const OIDN_URL_HESTIA_LINUX: &str =
    "https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-linux-x86_64.tar.gz";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub const OIDN_URL_HESTIA_WINDOWS: &str =
    "https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-windows-x86_64.zip";
pub const OIDN_URL_INTEL_LINUX: &str =
    "https://github.com/RenderKit/oidn/releases/download/v2.3.3/oidn-2.3.3.x86_64.linux.tar.gz";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub const OIDN_URL_INTEL_WINDOWS: &str =
    "https://github.com/RenderKit/oidn/releases/download/v2.3.3/oidn-2.3.3.x86_64.windows.zip";

/// SHA-256 esperado por origem/SO (64 hex minúsculos).
/// Substitua os placeholders ao publicar os pacotes da release (`docs/render/G-ia-denoise.md`),
/// ou sobrescreva via variável de ambiente `HESTIA_OIDN_SHA256` quando usar espelho próprio.
pub const OIDN_SHA256_HESTIA_LINUX: &str = "0000000000000000000000000000000000000000000000000000000000000000";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub const OIDN_SHA256_HESTIA_WINDOWS: &str = "0000000000000000000000000000000000000000000000000000000000000000";
pub const OIDN_SHA256_INTEL_LINUX: &str = "0000000000000000000000000000000000000000000000000000000000000000";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub const OIDN_SHA256_INTEL_WINDOWS: &str = "0000000000000000000000000000000000000000000000000000000000000000";

const MANIFEST_FILE: &str = "manifest.json";
const PLACEHOLDER_SHA256: &str = "0000000000000000000000000000000000000000000000000000000000000000";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentSource {
    HestiaRelease,
    IntelOfficial,
}

impl ComponentSource {
    fn from_option(raw: Option<&str>) -> Self {
        match raw {
            Some("intel") | Some("official") => Self::IntelOfficial,
            _ => Self::HestiaRelease,
        }
    }
}

/// Estado persistido dentro de `<app_data_dir>/components/oidn/manifest.json`.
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

/// Estado observável exposto para a interface web (`oidn_component_status` / eventos).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OidnComponentStatus {
    pub supported: bool,
    pub installed: bool,
    pub busy: bool,
    pub version: Option<String>,
    pub size_estimate_mb: u32,
    pub phase: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: u8,
    pub lib_dir: Option<String>,
    pub license_present: bool,
    pub error: Option<String>,
}

/// Estado interno da máquina de instalação.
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

fn machine() -> &'static Mutex<InstallMachine> {
    static MACHINE: OnceLock<Mutex<InstallMachine>> = OnceLock::new();
    MACHINE.get_or_init(|| {
        Mutex::new(InstallMachine {
            phase: "idle".to_owned(),
            ..Default::default()
        })
    })
}

fn cancel_flag() -> &'static AtomicBool {
    static CANCEL: AtomicBool = AtomicBool::new(false);
    &CANCEL
}

/// Pasta raiz do componente (`<app_data_dir>/components/oidn`), fora da pasta de instalação.
pub fn component_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("pasta de dados do app indisponível: {e}"))?;
    Ok(base.join("components").join("oidn"))
}

fn expected_lib_filenames() -> &'static [&'static str] {
    #[cfg(target_os = "windows")]
    {
        &["OpenImageDenoise.dll"]
    }
    #[cfg(not(target_os = "windows"))]
    {
        &["libOpenImageDenoise.so.2", "libOpenImageDenoise.so"]
    }
}

/// Devolve o diretório da biblioteca instalada quando válido (usado ao subir o sidecar em `render.rs`).
#[must_use]
pub fn installed_lib_dir(app: &AppHandle) -> Option<PathBuf> {
    let root = component_root(app).ok()?;
    detect_installed_dir(&root).map(|_| root)
}

fn detect_installed_dir(root: &Path) -> Option<ComponentManifest> {
    let has_main = expected_lib_filenames().iter().any(|name| root.join(name).is_file());
    if !has_main {
        return None;
    }
    let manifest_path = root.join(MANIFEST_FILE);
    if let Ok(raw) = fs::read_to_string(&manifest_path) {
        if let Ok(parsed) = serde_json::from_str::<ComponentManifest>(&raw) {
            return Some(parsed);
        }
    }
    let main_lib = expected_lib_filenames()
        .iter()
        .find(|name| root.join(name).is_file())
        .copied()
        .unwrap_or("")
        .to_owned();
    let license_present = root.join("LICENSE.txt").is_file();
    Some(ComponentManifest {
        id: "intel-oidn".to_owned(),
        version: OIDN_VERSION.to_owned(),
        sha256: String::new(),
        main_lib,
        license_present,
        installed_at_ms: 0,
    })
}

fn build_status(root: &Path) -> OidnComponentStatus {
    let m = machine().lock().unwrap_or_else(|e| e.into_inner()).clone();
    let manifest = detect_installed_dir(root);
    let installed = manifest.is_some();
    let phase = if m.busy || m.last_error.is_some() {
        m.phase.clone()
    } else if installed {
        "installed".to_owned()
    } else {
        "not_installed".to_owned()
    };
    OidnComponentStatus {
        supported: true,
        installed,
        busy: m.busy,
        version: manifest.as_ref().map(|x| x.version.clone()),
        size_estimate_mb: OIDN_SIZE_ESTIMATE_MB,
        phase,
        downloaded_bytes: m.downloaded_bytes,
        total_bytes: m.total_bytes,
        percent: if installed && !m.busy { 100 } else { m.percent() },
        lib_dir: installed.then(|| root.to_string_lossy().into_owned()),
        license_present: manifest.is_some_and(|x| x.license_present),
        error: m.last_error,
    }
}

fn emit_status(app: &AppHandle, status: &OidnComponentStatus) {
    let _ = app.emit(OIDN_PROGRESS_EVENT, status);
}

/// Guarda RAII para pasta temporária de download/extração: remove tudo no `Drop` se não for confirmada.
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

    #[allow(dead_code)]
    pub fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for StagingGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_dir_all(&self.path);
        }
    }
}

/// Valida hex SHA-256 (64 caracteres hexadecimais) e confere o digest do arquivo em streaming.
pub fn verify_sha256_file(path: &Path, expected_hex: &str) -> Result<String, String> {
    let clean = expected_hex.trim().to_ascii_lowercase();
    if clean.len() != 64 || !clean.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("hash SHA-256 esperado inválido (precisa de 64 dígitos hex)".to_owned());
    }
    if clean == PLACEHOLDER_SHA256 {
        return Err(
            "hash SHA-256 oficial ainda não configurado; defina HESTIA_OIDN_SHA256 ou atualize as constantes de release".to_owned(),
        );
    }
    let file = File::open(path).map_err(|e| format!("falha ao abrir arquivo para SHA-256: {e}"))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0_u8; 64 * 1024];
    loop {
        let n = reader.read(&mut buf).map_err(|e| format!("falha de leitura no SHA-256: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let actual: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if actual != clean {
        return Err(format!("falha na verificação SHA-256 (esperado {clean}, obtido {actual})"));
    }
    Ok(actual)
}

/// Resolve caminho relativo seguro para extração de arquivo compactado (bloqueia `..`, raiz e drive).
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

fn is_wanted_oidn_artifact(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("openimagedenoise")
        || lower.starts_with("libtbb")
        || lower.starts_with("tbb12")
        || lower == "license.txt"
        || lower == "license"
}

fn extract_tar_gz(archive_path: &Path, staging_extract: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let file = File::open(archive_path).map_err(|e| format!("falha ao abrir tar.gz: {e}"))?;
    let gz = GzDecoder::new(BufReader::new(file));
    let mut tar = Archive::new(gz);
    let entries = tar.entries().map_err(|e| format!("pacote tar.gz inválido: {e}"))?;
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
        let Some(file_name) = rel.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if !entry.header().entry_type().is_file() || !is_wanted_oidn_artifact(file_name) {
            continue;
        }
        let target_name = if file_name.eq_ignore_ascii_case("license") {
            "LICENSE.txt"
        } else {
            file_name
        };
        let dst = staging_extract.join(target_name);
        let mut out = File::create(&dst).map_err(|e| format!("erro ao gravar {}: {e}", dst.display()))?;
        io::copy(&mut entry, &mut out).map_err(|e| format!("erro ao extrair {}: {e}", dst.display()))?;
        #[cfg(unix)]
        if target_name.contains(".so") {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&dst, fs::Permissions::from_mode(0o755));
        }
    }
    Ok(())
}

/// Extrator enxuto e autossuficiente para ZIP (Stored 0 + Deflate 8 via `flate2`), rejeitando path traversal.
fn extract_zip(archive_path: &Path, staging_extract: &Path, cancel: &AtomicBool) -> Result<(), String> {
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
        let comp_size = u32::from_le_bytes([bytes[pos + 18], bytes[pos + 19], bytes[pos + 20], bytes[pos + 21]]) as usize;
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
        let raw_name = String::from_utf8_lossy(&bytes[name_start..name_start + name_len]).into_owned();
        if !raw_name.ends_with('/') {
            let rel = safe_relative_archive_path(&raw_name)?;
            if let Some(file_name) = rel.file_name().and_then(|s| s.to_str()) {
                if is_wanted_oidn_artifact(file_name) {
                    let target_name = if file_name.eq_ignore_ascii_case("license") {
                        "LICENSE.txt"
                    } else {
                        file_name
                    };
                    let dst = staging_extract.join(target_name);
                    let payload = &bytes[data_start..data_end];
                    let mut out = File::create(&dst).map_err(|e| format!("erro ao gravar {}: {e}", dst.display()))?;
                    match method {
                        0 => out.write_all(payload).map_err(|e| format!("erro ZIP stored: {e}"))?,
                        8 => {
                            let mut dec = DeflateDecoder::new(Cursor::new(payload));
                            io::copy(&mut dec, &mut out).map_err(|e| format!("erro ZIP deflate: {e}"))?;
                        }
                        other => return Err(format!("método ZIP não suportado: {other}")),
                    }
                }
            }
        }
        pos = data_end;
    }
    Ok(())
}

fn default_source_spec(source: ComponentSource, custom_url: Option<&str>) -> (String, String) {
    if let Ok(env_url) = std::env::var("HESTIA_OIDN_URL") {
        if !env_url.trim().is_empty() {
            let hash = std::env::var("HESTIA_OIDN_SHA256").unwrap_or_else(|_| PLACEHOLDER_SHA256.to_owned());
            return (env_url, hash);
        }
    }
    if let Some(url) = custom_url.filter(|u| !u.trim().is_empty()) {
        let hash = std::env::var("HESTIA_OIDN_SHA256").unwrap_or_else(|_| PLACEHOLDER_SHA256.to_owned());
        return (url.to_owned(), hash);
    }
    #[cfg(target_os = "windows")]
    let (url, hash) = match source {
        ComponentSource::HestiaRelease => (OIDN_URL_HESTIA_WINDOWS, OIDN_SHA256_HESTIA_WINDOWS),
        ComponentSource::IntelOfficial => (OIDN_URL_INTEL_WINDOWS, OIDN_SHA256_INTEL_WINDOWS),
    };
    #[cfg(not(target_os = "windows"))]
    let (url, hash) = match source {
        ComponentSource::HestiaRelease => (OIDN_URL_HESTIA_LINUX, OIDN_SHA256_HESTIA_LINUX),
        ComponentSource::IntelOfficial => (OIDN_URL_INTEL_LINUX, OIDN_SHA256_INTEL_LINUX),
    };
    let final_hash = std::env::var("HESTIA_OIDN_SHA256")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| hash.to_owned());
    (url.to_owned(), final_hash)
}

fn install_staging_atomically(staging_unpacked: &Path, dest_root: &Path, sha256: &str) -> Result<(), String> {
    let main_lib = expected_lib_filenames()
        .iter()
        .find(|name| staging_unpacked.join(name).is_file())
        .copied()
        .ok_or_else(|| "biblioteca principal do Intel OIDN ausente no pacote extraído".to_owned())?;
    let license_present = staging_unpacked.join("LICENSE.txt").is_file();
    let now_ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let manifest = ComponentManifest {
        id: "intel-oidn".to_owned(),
        version: OIDN_VERSION.to_owned(),
        sha256: sha256.to_owned(),
        main_lib: main_lib.to_owned(),
        license_present,
        installed_at_ms: now_ms,
    };
    let manifest_bytes = serde_json::to_vec_pretty(&manifest).map_err(|e| format!("erro ao serializar manifest: {e}"))?;
    fs::write(staging_unpacked.join(MANIFEST_FILE), manifest_bytes).map_err(|e| format!("erro ao gravar manifest: {e}"))?;

    if let Some(parent) = dest_root.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("erro ao criar pasta de componentes: {e}"))?;
    }
    let backup = dest_root.with_extension(format!("bak-{now_ms}"));
    let had_old = dest_root.exists();
    if had_old {
        fs::rename(dest_root, &backup).map_err(|e| format!("erro ao preparar substituição da versão anterior: {e}"))?;
    }
    if let Err(err) = fs::rename(staging_unpacked, dest_root) {
        if had_old {
            let _ = fs::rename(&backup, dest_root);
        }
        return Err(format!("erro ao ativar componente OIDN: {err}"));
    }
    if had_old {
        let _ = fs::remove_dir_all(&backup);
    }
    Ok(())
}

#[tauri::command]
pub fn oidn_component_status(app: AppHandle) -> Result<OidnComponentStatus, String> {
    let root = component_root(&app)?;
    Ok(build_status(&root))
}

#[tauri::command]
pub fn oidn_component_cancel() -> Result<(), String> {
    cancel_flag().store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn oidn_component_remove(app: AppHandle) -> Result<OidnComponentStatus, String> {
    if machine().lock().unwrap_or_else(|e| e.into_inner()).busy {
        return Err("aguarde ou cancele o download atual antes de remover".to_owned());
    }
    let root = component_root(&app)?;
    if root.exists() {
        fs::remove_dir_all(&root).map_err(|e| format!("falha ao remover componente OIDN: {e}"))?;
    }
    machine().lock().unwrap_or_else(|e| e.into_inner()).reset_idle();
    let status = build_status(&root);
    emit_status(&app, &status);
    Ok(status)
}

#[tauri::command]
pub async fn oidn_component_install(
    app: AppHandle,
    source: Option<String>,
    custom_url: Option<String>,
) -> Result<OidnComponentStatus, String> {
    let root = component_root(&app)?;
    {
        let mut m = machine().lock().unwrap_or_else(|e| e.into_inner());
        if m.busy {
            return Err("download do componente OIDN já está em andamento".to_owned());
        }
        cancel_flag().store(false, Ordering::Relaxed);
        m.start();
    }
    emit_status(&app, &build_status(&root));

    let res = run_install_pipeline(&app, &root, source.as_deref(), custom_url.as_deref()).await;
    match res {
        Ok(()) => {
            machine().lock().unwrap_or_else(|e| e.into_inner()).finish();
            let status = build_status(&root);
            emit_status(&app, &status);
            Ok(status)
        }
        Err(err) => {
            machine().lock().unwrap_or_else(|e| e.into_inner()).fail(err.clone());
            let status = build_status(&root);
            emit_status(&app, &status);
            Err(err)
        }
    }
}

async fn run_install_pipeline(
    app: &AppHandle,
    root: &Path,
    source: Option<&str>,
    custom_url: Option<&str>,
) -> Result<(), String> {
    let src = ComponentSource::from_option(source);
    let (url, expected_sha256) = default_source_spec(src, custom_url);
    let now_ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let staging_dir = root.parent().unwrap_or(root).join(format!(".oidn-staging-{now_ms}"));
    let guard = StagingGuard::new(staging_dir).map_err(|e| format!("erro ao criar pasta temporária: {e}"))?;

    let is_zip = url.to_ascii_lowercase().ends_with(".zip");
    let archive_path = guard.path().join(if is_zip { "package.zip" } else { "package.tar.gz" });
    let unpacked_dir = guard.path().join("unpacked");
    fs::create_dir_all(&unpacked_dir).map_err(|e| format!("erro ao criar pasta de extração: {e}"))?;

    let client = reqwest::Client::builder()
        .user_agent("Hestia/0.2.8")
        .build()
        .map_err(|e| format!("erro ao iniciar cliente HTTP: {e}"))?;
    let mut resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("falha ao baixar OIDN de {url}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("servidor devolveu HTTP {} para {url}", resp.status()));
    }
    let total = resp.content_length();
    {
        let mut m = machine().lock().unwrap_or_else(|e| e.into_inner());
        m.total_bytes = total;
    }

    let mut out = File::create(&archive_path).map_err(|e| format!("erro ao criar arquivo temporário: {e}"))?;
    let mut downloaded = 0_u64;
    let mut last_emit = 0_u64;
    while let Some(chunk) = resp.chunk().await.map_err(|e| format!("erro durante download do OIDN: {e}"))? {
        if cancel_flag().load(Ordering::Relaxed) {
            return Err("instalação cancelada pelo usuário".to_owned());
        }
        out.write_all(&chunk).map_err(|e| format!("erro ao gravar download: {e}"))?;
        downloaded += chunk.len() as u64;
        if downloaded.saturating_sub(last_emit) >= 256 * 1024 || total.is_some_and(|t| downloaded >= t) {
            {
                let mut m = machine().lock().unwrap_or_else(|e| e.into_inner());
                m.downloaded_bytes = downloaded;
            }
            emit_status(app, &build_status(root));
            last_emit = downloaded;
        }
    }
    out.flush().map_err(|e| format!("erro ao finalizar arquivo baixado: {e}"))?;
    drop(out);

    {
        let mut m = machine().lock().unwrap_or_else(|e| e.into_inner());
        m.downloaded_bytes = downloaded;
        m.set_phase("verifying");
    }
    emit_status(app, &build_status(root));

    let verify_path = archive_path.clone();
    let verified_sha256 = tauri::async_runtime::spawn_blocking(move || verify_sha256_file(&verify_path, &expected_sha256))
        .await
        .map_err(|e| format!("falha interna na verificação SHA-256: {e}"))??;

    {
        machine().lock().unwrap_or_else(|e| e.into_inner()).set_phase("extracting");
    }
    emit_status(app, &build_status(root));

    let extract_src = archive_path.clone();
    let extract_dst = unpacked_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let cancel = cancel_flag();
        if is_zip {
            extract_zip(&extract_src, &extract_dst, cancel)
        } else {
            extract_tar_gz(&extract_src, &extract_dst, cancel)
        }
    })
    .await
    .map_err(|e| format!("falha interna na extração do pacote: {e}"))??;

    if cancel_flag().load(Ordering::Relaxed) {
        return Err("instalação cancelada pelo usuário".to_owned());
    }

    install_staging_atomically(&unpacked_dir, root, &verified_sha256)?;
    let _ = guard;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_tmp(tag: &str) -> PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        std::env::temp_dir().join(format!("hestia_oidn_comp_{tag}_{nanos}"))
    }

    #[test]
    fn sha256_aceita_e_recusa_hash() {
        let dir = unique_tmp("sha");
        fs::create_dir_all(&dir).expect("mkdir");
        let file = dir.join("blob.bin");
        fs::write(&file, b"hestia-oidn-payload").expect("write");
        let mut hasher = Sha256::new();
        hasher.update(b"hestia-oidn-payload");
        let expected: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();

        assert_eq!(verify_sha256_file(&file, &expected).expect("hash ok"), expected);
        let wrong = "a".repeat(64);
        assert!(verify_sha256_file(&file, &wrong).is_err());
        assert!(verify_sha256_file(&file, PLACEHOLDER_SHA256).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn maquina_de_estados_e_cancelamento() {
        let mut m = InstallMachine::default();
        m.start();
        assert!(m.busy);
        assert_eq!(m.phase, "downloading");
        m.total_bytes = Some(1000);
        m.downloaded_bytes = 500;
        assert_eq!(m.percent(), 50);
        m.set_phase("verifying");
        m.downloaded_bytes = 1000;
        assert_eq!(m.percent(), 100);
        m.fail("cancelado".to_owned());
        assert!(!m.busy);
        assert_eq!(m.phase, "error");
        assert_eq!(m.last_error.as_deref(), Some("cancelado"));
        m.finish();
        assert!(!m.busy);
        assert_eq!(m.phase, "installed");
        assert_eq!(m.last_error, None);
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
        assert!(!dir.exists(), "StagingGuard deve remover tudo ao falhar/sair");
    }

    #[test]
    fn safe_rel_path_rejeita_traversal() {
        assert!(safe_relative_archive_path("oidn/lib/libOpenImageDenoise.so.2").is_ok());
        assert!(safe_relative_archive_path("../evil.so").is_err());
        assert!(safe_relative_archive_path("/etc/passwd").is_err());
        assert!(safe_relative_archive_path("C:\\Windows\\system32.dll").is_err());
    }

    #[test]
    fn manifest_roundtrip_e_deteccao() {
        let root = unique_tmp("manifest");
        fs::create_dir_all(&root).expect("mkdir");
        assert!(detect_installed_dir(&root).is_none());

        let lib_name = expected_lib_filenames()[0];
        let src_stage = unique_tmp("manifest_stage");
        fs::create_dir_all(&src_stage).expect("mkdir stage");
        fs::write(src_stage.join(lib_name), b"stub").expect("write lib");
        fs::write(src_stage.join("LICENSE.txt"), b"Apache-2.0").expect("write license");

        let sha = "b".repeat(64);
        install_staging_atomically(&src_stage, &root, &sha).expect("install");
        let detected = detect_installed_dir(&root).expect("detected");
        assert_eq!(detected.version, OIDN_VERSION);
        assert_eq!(detected.sha256, sha);
        assert!(detected.license_present);

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&src_stage);
    }
}
