//! Carregamento dinâmico em tempo de execução do **Intel Open Image Denoise (OIDN 2.x)**.
//!
//! Sem link estático e sem dependência obrigatória de compilação:
//! - Procura `libOpenImageDenoise.so.2` / `libOpenImageDenoise.2.dylib` / `OpenImageDenoise.dll` em `HESTIA_OIDN_DIR` (enviado
//!   pelo app desktop quando o componente opcional está instalado) ou na pasta padrão de dados do
//!   usuário.
//! - Se ausente ou com falha de carregamento, registra um aviso discreto único e devolve
//!   `Ok(false)` em [`try_denoise_hdr_optional`], permitindo recuo silencioso para o caminho sem IA.

#[cfg(not(target_arch = "wasm32"))]
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::fmt;
use std::path::Path;
#[cfg(not(target_arch = "wasm32"))]
use std::path::PathBuf;
use std::sync::Once;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::{Arc, Mutex, OnceLock, RwLock};

#[cfg(not(target_arch = "wasm32"))]
use libloading::Library;

/// Tipo de dispositivo padrão do Intel OIDN (`OIDN_DEVICE_TYPE_DEFAULT = 0`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
#[cfg(not(target_arch = "wasm32"))]
const OIDN_DEVICE_TYPE_DEFAULT: c_int = 0;
/// Dispositivo CPU de reserva do Intel OIDN (`OIDN_DEVICE_TYPE_CPU = 1`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
#[cfg(not(target_arch = "wasm32"))]
const OIDN_DEVICE_TYPE_CPU: c_int = 1;
/// Formato 3×float32 linear (`OIDN_FORMAT_FLOAT3 = 3`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
#[cfg(not(target_arch = "wasm32"))]
const OIDN_FORMAT_FLOAT3: c_int = 3;
/// Código de sucesso (`OIDN_ERROR_NONE = 0`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
#[cfg(not(target_arch = "wasm32"))]
const OIDN_ERROR_NONE: c_int = 0;
/// Execução interrompida pelo monitor de progresso (`OIDN_ERROR_CANCELLED = 4`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
#[cfg(not(target_arch = "wasm32"))]
const OIDN_ERROR_CANCELLED: c_int = 4;

/// Bytes por pixel de imagem Float3 (`3 × f32 = 12`).
// spec: G-ia-denoise §Parte B.2 — stride de pixel Float3 do OIDN.
#[cfg(not(target_arch = "wasm32"))]
const OIDN_FLOAT3_PIXEL_BYTES: usize = 12;

/// Variável de ambiente opcional para limitar threads do OIDN em CPU.
pub const OIDN_THREADS_ENV: &str = "HESTIA_OIDN_THREADS";
/// Variável de ambiente opcional para limitar memória de scratch do filtro OIDN (MB).
pub const OIDN_MAX_MEMORY_MB_ENV: &str = "HESTIA_OIDN_MAX_MEMORY_MB";
/// Teto padrão de memória scratch do filtro Intel OIDN (MB) para máquinas de 8 GB RAM (`G-027-final`).
// spec: OIDN C99 API (`maxMemoryMB`) — evita OOM ao filtrar 4K em máquinas com 7,7 GB de RAM.
pub const OIDN_DEFAULT_MAX_MEMORY_MB: i32 = 512;
// spec: limite mínimo razoável de scratch para não inviabilizar o RT filter em resoluções altas.
const OIDN_MIN_MEMORY_MB: i32 = 128;
// spec: teto máximo aceito pela sobrescrita de ambiente para manter o processo limitado.
const OIDN_MAX_MEMORY_MB: i32 = 4096;
/// Teto padrão de threads de CPU entregues ao OIDN para preservar fluidez do sistema/UI.
// spec: G-027-final — metade dos núcleos até 4 threads no máximo.
pub const OIDN_MAX_THREADS_CAP: i32 = 4;

/// Calcula o limite seguro de threads para o dispositivo Intel OIDN (`1..=max`).
#[must_use]
pub fn oidn_thread_limit(available_cores: usize, env_override: Option<&str>) -> i32 {
    if let Some(parsed) = env_override.and_then(|s| s.trim().parse::<i32>().ok()).filter(|&n| n > 0) {
        let cap = i32::try_from(available_cores.max(1)).unwrap_or(OIDN_MAX_THREADS_CAP).max(1);
        return parsed.min(cap);
    }
    let half = (available_cores / 2).max(1);
    i32::try_from(half).unwrap_or(OIDN_MAX_THREADS_CAP).clamp(1, OIDN_MAX_THREADS_CAP)
}

/// Threads do OIDN nos passes em que a GPU está parada e o usuário espera (filtro final): três quartos dos núcleos,
/// até 16, respeitando `HESTIA_OIDN_THREADS`. O teto de 4 de [`oidn_thread_limit`] vale para o uso em segundo plano.
#[must_use]
pub fn oidn_burst_threads(available_cores: usize, env_override: Option<&str>) -> i32 {
    if let Some(parsed) = env_override.and_then(|s| s.trim().parse::<i32>().ok()).filter(|&n| n > 0) {
        return parsed.min(i32::try_from(available_cores.max(1)).unwrap_or(16));
    }
    i32::try_from((available_cores * 3 / 4).clamp(1, 16)).unwrap_or(4)
}

/// [`oidn_burst_threads`] para esta máquina.
#[must_use]
pub fn oidn_burst_threads_here() -> i32 {
    let cores = std::thread::available_parallelism().map(std::num::NonZeroUsize::get).unwrap_or(2);
    oidn_burst_threads(cores, std::env::var(OIDN_THREADS_ENV).ok().as_deref())
}

/// Reserva mínima de threads lógicas livres para manter a interface do aplicativo responsiva.
pub const CPU_UI_RESERVE_THREADS: usize = 4;

/// Orçamento de threads de CPU para trabalho paralelo de render, sempre deixando `reserve_ui`
/// threads livres quando a máquina possui mais núcleos que a reserva (ex.: 28 → 24).
#[must_use]
pub fn cpu_worker_budget(available_cores: usize, reserve_ui: usize) -> usize {
    if available_cores <= reserve_ui {
        (available_cores / 2).max(1)
    } else {
        available_cores - reserve_ui
    }
}

/// Threads para o filtro de IA por faixas na captura: aproveita até `total - 4` núcleos na
/// máquina dedicada (em vez do teto antigo de 8/16), mantendo sempre >= 4 livres para a interface.
#[must_use]
pub fn oidn_capture_band_threads(available_cores: usize, interactive_stream: bool, env_override: Option<&str>) -> i32 {
    if let Some(parsed) = env_override.and_then(|s| s.trim().parse::<i32>().ok()).filter(|&n| n > 0) {
        return parsed.min(i32::try_from(available_cores.max(1)).unwrap_or(24)).max(1);
    }
    let budget = cpu_worker_budget(available_cores, CPU_UI_RESERVE_THREADS);
    let target = if interactive_stream {
        // Durante a captura com prévia ao vivo em andamento, mantém margem extra sem cair para 8 em máquinas grandes.
        (budget * 3 / 4).max(budget.saturating_sub(4)).max(1)
    } else {
        budget
    };
    i32::try_from(target.clamp(1, 24)).unwrap_or(4)
}

/// [`oidn_capture_band_threads`] para esta máquina.
#[must_use]
pub fn oidn_capture_band_threads_here(interactive_stream: bool) -> i32 {
    let cores = std::thread::available_parallelism().map(std::num::NonZeroUsize::get).unwrap_or(2);
    oidn_capture_band_threads(cores, interactive_stream, std::env::var(OIDN_THREADS_ENV).ok().as_deref())
}

/// Calcula o limite de memória scratch (`maxMemoryMB`) para o filtro OIDN.
#[must_use]
pub fn oidn_memory_limit_mb(env_override: Option<&str>) -> i32 {
    env_override
        .and_then(|s| s.trim().parse::<i32>().ok())
        .map_or(OIDN_DEFAULT_MAX_MEMORY_MB, |mb| mb.clamp(OIDN_MIN_MEMORY_MB, OIDN_MAX_MEMORY_MB))
}

/// Bits de sinal/expoente/mantissa para conversão IEEE-754 half (`f16`) <-> `f32`.
// fonte: IEEE 754-2008 binary16 interchange format.
const F16_EXP_MASK: u16 = 0x7C00;
// fonte: IEEE 754-2008 binary16 interchange format.
const F16_MANT_MASK: u16 = 0x03FF;
// fonte: IEEE 754-2008 binary16 interchange format.
const F16_SIGN_MASK: u16 = 0x8000;

/// Variável de ambiente opcional com o diretório do pacote Intel OIDN instalado pelo usuário.
pub const OIDN_DIR_ENV: &str = "HESTIA_OIDN_DIR";

/// Erros de carregamento ou execução do denoiser IA.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OidnError {
    NotInstalled,
    InvalidDimensions,
    LoadFailed(String),
    SymbolMissing(String),
    DeviceFailed(String),
    FilterFailed(String),
    /// A execução foi interrompida a pedido (cancelamento da captura); o buffer fica como estava.
    Cancelled,
}

impl fmt::Display for OidnError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotInstalled => write!(f, "componente opcional Intel OIDN não instalado"),
            Self::InvalidDimensions => write!(f, "dimensões ou tamanho de buffer incompatíveis com width × height × 3"),
            Self::LoadFailed(msg) => write!(f, "falha ao carregar biblioteca OIDN: {msg}"),
            Self::SymbolMissing(sym) => write!(f, "símbolo OIDN ausente: {sym}"),
            Self::DeviceFailed(msg) => write!(f, "falha ao inicializar dispositivo OIDN: {msg}"),
            Self::FilterFailed(msg) => write!(f, "falha ao executar filtro OIDN: {msg}"),
            Self::Cancelled => write!(f, "remoção de ruído OIDN cancelada"),
        }
    }
}

impl std::error::Error for OidnError {}

/// Buffers Float3 lineares (`rgb` intercalado) entregues ao filtro RT do OIDN.
#[derive(Debug, Clone)]
pub struct OidnBuffers {
    pub width: u32,
    pub height: u32,
    /// Radiância HDR linear (`width * height * 3` floats). Recebe o resultado filtrado.
    pub color_rgb: Vec<f32>,
    /// Albedo linear opcional do GBuffer (`width * height * 3` floats em `[0, 1]`).
    pub albedo_rgb: Option<Vec<f32>>,
    /// Normal em espaço de mundo opcional do GBuffer (`width * height * 3` floats unitários).
    pub normal_rgb: Option<Vec<f32>>,
}

impl OidnBuffers {
    pub fn validate(&self) -> Result<usize, OidnError> {
        if self.width == 0 || self.height == 0 {
            return Err(OidnError::InvalidDimensions);
        }
        let expected = (self.width as usize)
            .checked_mul(self.height as usize)
            .and_then(|px| px.checked_mul(3))
            .ok_or(OidnError::InvalidDimensions)?;
        if self.color_rgb.len() != expected {
            return Err(OidnError::InvalidDimensions);
        }
        if self.albedo_rgb.as_ref().is_some_and(|v| v.len() != expected) {
            return Err(OidnError::InvalidDimensions);
        }
        if self.normal_rgb.as_ref().is_some_and(|v| v.len() != expected) {
            return Err(OidnError::InvalidDimensions);
        }
        Ok(expected)
    }
}

#[cfg(not(target_arch = "wasm32"))]
type FnNewDevice = unsafe extern "C" fn(c_int) -> *mut c_void;
#[cfg(not(target_arch = "wasm32"))]
type FnSetDeviceInt = unsafe extern "C" fn(*mut c_void, *const c_char, c_int);
#[cfg(not(target_arch = "wasm32"))]
type FnCommitDevice = unsafe extern "C" fn(*mut c_void);
#[cfg(not(target_arch = "wasm32"))]
type FnReleaseDevice = unsafe extern "C" fn(*mut c_void);
#[cfg(not(target_arch = "wasm32"))]
type FnGetDeviceError = unsafe extern "C" fn(*mut c_void, *mut *const c_char) -> c_int;
#[cfg(not(target_arch = "wasm32"))]
type FnNewFilter = unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_void;
#[cfg(not(target_arch = "wasm32"))]
type FnSetSharedFilterImage = unsafe extern "C" fn(*mut c_void, *const c_char, *mut c_void, c_int, usize, usize, usize, usize, usize);
#[cfg(not(target_arch = "wasm32"))]
type FnSetFilterBool = unsafe extern "C" fn(*mut c_void, *const c_char, bool);
#[cfg(not(target_arch = "wasm32"))]
type FnSetFilterInt = unsafe extern "C" fn(*mut c_void, *const c_char, c_int);
#[cfg(not(target_arch = "wasm32"))]
type FnCommitFilter = unsafe extern "C" fn(*mut c_void);
#[cfg(not(target_arch = "wasm32"))]
type FnExecuteFilter = unsafe extern "C" fn(*mut c_void);
#[cfg(not(target_arch = "wasm32"))]
type FnReleaseFilter = unsafe extern "C" fn(*mut c_void);
/// `bool (*OIDNProgressMonitorFunction)(void* userPtr, double n)`: devolver `false` cancela a execução.
#[cfg(not(target_arch = "wasm32"))]
type ProgressMonitorFn = unsafe extern "C" fn(*mut c_void, f64) -> bool;
#[cfg(not(target_arch = "wasm32"))]
type FnSetProgressMonitor = unsafe extern "C" fn(*mut c_void, Option<ProgressMonitorFn>, *mut c_void);

#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy)]
struct OidnSymbols {
    new_device: FnNewDevice,
    set_device_int: Option<FnSetDeviceInt>,
    commit_device: FnCommitDevice,
    release_device: FnReleaseDevice,
    get_device_error: FnGetDeviceError,
    new_filter: FnNewFilter,
    set_shared_filter_image: FnSetSharedFilterImage,
    set_filter_bool: FnSetFilterBool,
    set_filter_int: Option<FnSetFilterInt>,
    commit_filter: FnCommitFilter,
    execute_filter: FnExecuteFilter,
    release_filter: FnReleaseFilter,
    /// Opcional: sem ele a execução não é interrompível (OIDN muito antigo).
    set_progress_monitor: Option<FnSetProgressMonitor>,
}

/// Instância carregada dinamicamente da biblioteca compartilhada Intel OIDN.
#[cfg(not(target_arch = "wasm32"))]
pub struct OidnLibrary {
    _companions: Vec<Library>,
    _lib: Library,
    syms: OidnSymbols,
    path: PathBuf,
}

// O `libloading::Library` e ponteiros de função `extern "C"` são imutáveis após carregamento;
// todo acesso ao dispositivo OIDN cria e libera handles próprios por execução.
#[cfg(not(target_arch = "wasm32"))]
unsafe impl Send for OidnLibrary {}
#[cfg(not(target_arch = "wasm32"))]
unsafe impl Sync for OidnLibrary {}

#[cfg(not(target_arch = "wasm32"))]
struct DeviceGuard {
    ptr: *mut c_void,
    release: FnReleaseDevice,
}

#[cfg(not(target_arch = "wasm32"))]
impl Drop for DeviceGuard {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            // SAFETY: ponteiro retornado por `oidnNewDevice` pertencente a este guard.
            unsafe { (self.release)(self.ptr) };
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
struct FilterGuard {
    ptr: *mut c_void,
    release: FnReleaseFilter,
}

#[cfg(not(target_arch = "wasm32"))]
impl Drop for FilterGuard {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            // SAFETY: ponteiro retornado por `oidnNewFilter` pertencente a este guard.
            unsafe { (self.release)(self.ptr) };
        }
    }
}

/// Nomes esperados da biblioteca dinâmica por sistema operacional.
#[cfg(not(target_arch = "wasm32"))]
#[must_use]
pub fn library_filenames() -> &'static [&'static str] {
    #[cfg(target_os = "windows")]
    {
        &["OpenImageDenoise.dll"]
    }
    #[cfg(target_os = "macos")]
    {
        &["libOpenImageDenoise.2.dylib"]
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        &["libOpenImageDenoise.so.2", "libOpenImageDenoise.so"]
    }
}

/// Diretórios candidatos onde procurar o pacote OIDN (`HESTIA_OIDN_DIR`, recursos empacotados
/// relativos ao executável e diretório padrão de dados).
#[cfg(not(target_arch = "wasm32"))]
#[must_use]
pub fn default_search_dirs(explicit_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let mut push_with_subdirs = |base: PathBuf| {
        dirs.push(base.join("lib"));
        dirs.push(base.join("bin"));
        dirs.push(base);
    };
    if let Some(dir) = explicit_dir {
        push_with_subdirs(dir.to_path_buf());
    }
    if let Some(env_dir) = std::env::var_os(OIDN_DIR_ENV) {
        if !env_dir.is_empty() {
            push_with_subdirs(PathBuf::from(env_dir));
        }
    }
    // Bibliotecas empacotadas junto ao aplicativo/sidecar (Windows, macOS .app e Linux AppImage/.deb).
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            push_with_subdirs(exe_dir.join("resources").join("oidn"));
            push_with_subdirs(exe_dir.join("oidn"));
            if let Some(parent) = exe_dir.parent() {
                push_with_subdirs(parent.join("resources").join("oidn"));
                push_with_subdirs(parent.join("Resources").join("resources").join("oidn"));
                push_with_subdirs(parent.join("Resources").join("oidn"));
                push_with_subdirs(parent.join("lib").join("Hestia").join("resources").join("oidn"));
                push_with_subdirs(parent.join("lib").join("hestia").join("resources").join("oidn"));
            }
            push_with_subdirs(exe_dir.to_path_buf());
        }
    }
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let base = PathBuf::from(&appdata);
        push_with_subdirs(base.join("com.hestiabim.app").join("components").join("oidn"));
        push_with_subdirs(base.join("hestia").join("components").join("oidn"));
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            let base = PathBuf::from(&xdg);
            push_with_subdirs(base.join("com.hestiabim.app").join("components").join("oidn"));
            push_with_subdirs(base.join("hestia").join("components").join("oidn"));
        } else if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            let local_share = PathBuf::from(&home).join(".local").join("share");
            push_with_subdirs(local_share.join("com.hestiabim.app").join("components").join("oidn"));
            push_with_subdirs(local_share.join("hestia").join("components").join("oidn"));
        }
    }
    dirs
}

#[cfg(not(target_arch = "wasm32"))]
fn load_optional_symbol<T: Copy>(lib: &Library, name: &[u8]) -> Option<T> {
    // SAFETY: assinatura opcional da ABI C pública do Intel OIDN 2.x.
    unsafe { lib.get::<T>(name) }.ok().map(|sym| *sym)
}

#[cfg(not(target_arch = "wasm32"))]
fn load_symbol<T: Copy>(lib: &Library, name: &[u8]) -> Result<T, OidnError> {
    // SAFETY: assinaturas correspondem exatamente à ABI C pública do Intel OIDN 2.x.
    let sym = unsafe { lib.get::<T>(name) }.map_err(|_| OidnError::SymbolMissing(String::from_utf8_lossy(name).trim_end_matches('\0').to_owned()))?;
    Ok(*sym)
}

#[cfg(not(target_arch = "wasm32"))]
fn preload_companions(dir: &Path) -> Vec<Library> {
    let mut loaded = Vec::new();
    // Ordem importa: a dependência (tbb) antes do core, o core antes do device_cpu.
    // No macOS os binários oficiais referenciam @rpath/<nome de instalação>. A pré-carga pelo caminho
    // completo registra cada biblioteca com esse nome, e a hipótese é que o dyld reutilize essas
    // imagens já carregadas (sem reescrever os binários, que têm assinatura de código). A validar em
    // macOS real (LEIA-ME do componente, pendência G).
    #[cfg(target_os = "macos")]
    let candidates = [
        "libtbb.12.dylib",
        "libOpenImageDenoise_core.2.3.3.dylib",
        "libOpenImageDenoise_device_cpu.2.3.3.dylib",
    ];
    #[cfg(target_os = "windows")]
    let candidates = ["tbb12.dll", "OpenImageDenoise_core.dll"];
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let candidates = ["libtbb.so.12", "libOpenImageDenoise_core.so.2"];
    // Os arquivos reais levam a versão no nome (`libOpenImageDenoise_core.so.2.3.3`); o nome sem versão
    // acima quase nunca existe. Sem pré-carregar o arquivo desta pasta, o ligador dinâmico resolve o
    // `DT_NEEDED` pelo `LD_LIBRARY_PATH` (AppImage: `usr/lib`) e o OIDN passa a procurar o módulo
    // `device_cpu` ao lado dessa cópia, onde ele não existe — o filtro falha em silêncio.
    let mut versioned: Vec<PathBuf> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_core = name.starts_with("libOpenImageDenoise_core") || name.starts_with("OpenImageDenoise_core");
            let is_device = name.starts_with("libOpenImageDenoise_device_cpu") || name.starts_with("OpenImageDenoise_device_cpu");
            if (is_core || is_device) && entry.path().is_file() {
                versioned.push(entry.path());
            }
        }
    }
    // core antes do device (o device depende do core).
    versioned.sort_by_key(|p| p.file_name().is_some_and(|n| n.to_string_lossy().contains("device")));
    let mut paths: Vec<PathBuf> = candidates.iter().map(|f| dir.join(f)).collect();
    for p in versioned {
        if !paths.contains(&p) {
            paths.push(p);
        }
    }
    for p in paths {
        if p.is_file() {
            // SAFETY: pré-carga opcional de bibliotecas irmãs na mesma pasta empacotada.
            if let Ok(lib) = unsafe { Library::new(&p) } {
                loaded.push(lib);
            }
        }
    }
    loaded
}

#[cfg(not(target_arch = "wasm32"))]
impl OidnLibrary {
    /// Carrega a biblioteca dinamicamente a partir de um arquivo `.so`/`.dll`.
    pub fn load_from_path(path: &Path) -> Result<Self, OidnError> {
        if !path.is_file() {
            return Err(OidnError::NotInstalled);
        }
        let companions = path.parent().map(preload_companions).unwrap_or_default();
        // SAFETY: carregamento dinâmico da biblioteca compartilhada validada no disco.
        let lib = unsafe { Library::new(path) }.map_err(|e| OidnError::LoadFailed(e.to_string()))?;
        let syms = OidnSymbols {
            new_device: load_symbol(&lib, b"oidnNewDevice\0")?,
            set_device_int: load_optional_symbol(&lib, b"oidnSetDeviceInt\0"),
            commit_device: load_symbol(&lib, b"oidnCommitDevice\0")?,
            release_device: load_symbol(&lib, b"oidnReleaseDevice\0")?,
            get_device_error: load_symbol(&lib, b"oidnGetDeviceError\0")?,
            new_filter: load_symbol(&lib, b"oidnNewFilter\0")?,
            set_shared_filter_image: load_symbol(&lib, b"oidnSetSharedFilterImage\0")?,
            set_filter_bool: load_symbol(&lib, b"oidnSetFilterBool\0")?,
            set_filter_int: load_optional_symbol(&lib, b"oidnSetFilterInt\0"),
            commit_filter: load_symbol(&lib, b"oidnCommitFilter\0")?,
            execute_filter: load_symbol(&lib, b"oidnExecuteFilter\0")?,
            release_filter: load_symbol(&lib, b"oidnReleaseFilter\0")?,
            set_progress_monitor: load_optional_symbol(&lib, b"oidnSetFilterProgressMonitorFunction\0"),
        };
        Ok(Self {
            _companions: companions,
            _lib: lib,
            syms,
            path: path.to_path_buf(),
        })
    }

    /// Procura e carrega o OIDN a partir de `explicit_dir` (se fornecido) ou dos caminhos padrão.
    /// Quando `explicit_dir` é `Some`, restringe a busca a ele para testes isolados.
    pub fn load_from_dir(explicit_dir: Option<&Path>) -> Result<Self, OidnError> {
        let dirs = if let Some(dir) = explicit_dir {
            vec![dir.join("lib"), dir.join("bin"), dir.to_path_buf()]
        } else {
            default_search_dirs(None)
        };
        let mut last_load_error: Option<OidnError> = None;
        for dir in dirs {
            for name in library_filenames() {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    match Self::load_from_path(&candidate) {
                        Ok(lib) => return Ok(lib),
                        Err(e @ (OidnError::LoadFailed(_) | OidnError::SymbolMissing(_))) => {
                            last_load_error = Some(e);
                        }
                        Err(_) => {}
                    }
                }
            }
        }
        Err(last_load_error.unwrap_or(OidnError::NotInstalled))
    }

    /// Caminho efetivo carregado no processo.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Executa o filtro `"RT"` em `buf.color_rgb` (HDR linear) usando `albedo_rgb` e `normal_rgb`
    /// do GBuffer como guias quando presentes.
    pub fn denoise_hdr(&self, buf: &mut OidnBuffers) -> Result<(), OidnError> {
        let mut device = self.open_device(None)?;
        let mut filter = self.open_rt_filter(&device)?;
        self.execute_rt_filter(&mut device, &mut filter, buf, None)
    }

    fn open_device(&self, threads_override: Option<i32>) -> Result<DeviceGuard, OidnError> {
        // SAFETY: `oidnNewDevice` retorna null ou um dispositivo válido liberado por `DeviceGuard`.
        let mut device_ptr = unsafe { (self.syms.new_device)(OIDN_DEVICE_TYPE_DEFAULT) };
        if device_ptr.is_null() {
            // SAFETY: fallback explícito para CPU se o backend acelerado padrão não subir.
            device_ptr = unsafe { (self.syms.new_device)(OIDN_DEVICE_TYPE_CPU) };
        }
        if device_ptr.is_null() {
            return Err(OidnError::DeviceFailed("oidnNewDevice devolveu null".to_owned()));
        }
        let device = DeviceGuard {
            ptr: device_ptr,
            release: self.syms.release_device,
        };
        if let Some(set_device_int) = self.syms.set_device_int {
            let cores = std::thread::available_parallelism().map(std::num::NonZeroUsize::get).unwrap_or(2);
            let env_threads = std::env::var(OIDN_THREADS_ENV).ok();
            let threads = match threads_override.filter(|&n| n > 0) {
                Some(n) => {
                    let cap = i32::try_from(cores.max(1)).unwrap_or(OIDN_MAX_THREADS_CAP).max(1);
                    n.min(cap)
                }
                None => oidn_thread_limit(cores, env_threads.as_deref()),
            };
            let num_threads_name = CString::new("numThreads").expect("numThreads");
            // SAFETY: `device.ptr` válido antes de `oidnCommitDevice`.
            unsafe { (set_device_int)(device.ptr, num_threads_name.as_ptr(), threads) };
        }
        // SAFETY: `device.ptr` é um dispositivo válido.
        unsafe { (self.syms.commit_device)(device.ptr) };
        check_device_error_with(&self.syms, device.ptr).map_err(OidnError::DeviceFailed)?;
        Ok(device)
    }

    fn open_rt_filter(&self, device: &DeviceGuard) -> Result<FilterGuard, OidnError> {
        let rt_name = CString::new("RT").expect("RT literal");
        // SAFETY: `device.ptr` validado acima; filtro liberado via `FilterGuard`.
        let filter_ptr = unsafe { (self.syms.new_filter)(device.ptr, rt_name.as_ptr()) };
        if filter_ptr.is_null() {
            return Err(OidnError::FilterFailed("oidnNewFilter(\"RT\") devolveu null".to_owned()));
        }
        Ok(FilterGuard {
            ptr: filter_ptr,
            release: self.syms.release_filter,
        })
    }

    fn execute_rt_filter(
        &self,
        device: &mut DeviceGuard,
        filter: &mut FilterGuard,
        buf: &mut OidnBuffers,
        cancel: Option<&CancelFn<'_>>,
    ) -> Result<(), OidnError> {
        execute_rt_filter_syms(&self.syms, device.ptr, filter.ptr, buf, cancel)
    }
}

/// Função de cancelamento consultada pelo OIDN durante a execução (pode vir de várias threads).
pub type CancelFn<'a> = dyn Fn() -> bool + Sync + 'a;

/// Monitor de progresso entregue ao OIDN: `false` cancela a execução em curso.
#[cfg(not(target_arch = "wasm32"))]
unsafe extern "C" fn monitor_de_cancelamento(user: *mut c_void, _progresso: f64) -> bool {
    // SAFETY: `user` aponta para um `&CancelFn` que vive na pilha de `execute_rt_filter_syms` durante o
    // `oidnExecuteFilter`; o monitor é desligado antes de a função retornar.
    let cancel = unsafe { &*user.cast::<&CancelFn<'_>>() };
    !cancel()
}

/// Erro do dispositivo: `Ok` sem erro; `Err((código, mensagem))` caso contrário.
#[cfg(not(target_arch = "wasm32"))]
fn device_error_code(syms: &OidnSymbols, device: *mut c_void) -> Result<(), (c_int, String)> {
    let mut msg_ptr: *const c_char = std::ptr::null();
    // SAFETY: `device` válido; OIDN grava ponteiro de string estática em `msg_ptr` se houver erro.
    let code = unsafe { (syms.get_device_error)(device, &mut msg_ptr) };
    if code == OIDN_ERROR_NONE {
        return Ok(());
    }
    let msg = if msg_ptr.is_null() {
        format!("erro OIDN código {code}")
    } else {
        // SAFETY: ponteiro NUL-terminated retornado pelo OIDN.
        unsafe { CStr::from_ptr(msg_ptr) }.to_string_lossy().into_owned()
    };
    Err((code, msg))
}

#[cfg(not(target_arch = "wasm32"))]
fn check_device_error_with(syms: &OidnSymbols, device: *mut c_void) -> Result<(), String> {
    let mut msg_ptr: *const c_char = std::ptr::null();
    // SAFETY: `device` válido; OIDN grava ponteiro de string estática em `msg_ptr` se houver erro.
    let code = unsafe { (syms.get_device_error)(device, &mut msg_ptr) };
    if code == OIDN_ERROR_NONE {
        return Ok(());
    }
    let msg = if msg_ptr.is_null() {
        format!("erro OIDN código {code}")
    } else {
        // SAFETY: ponteiro NUL-terminated retornado pelo OIDN.
        unsafe { CStr::from_ptr(msg_ptr) }.to_string_lossy().into_owned()
    };
    Err(msg)
}

#[cfg(not(target_arch = "wasm32"))]
fn execute_rt_filter_syms(
    syms: &OidnSymbols,
    device_ptr: *mut c_void,
    filter_ptr: *mut c_void,
    buf: &mut OidnBuffers,
    cancel: Option<&CancelFn<'_>>,
) -> Result<(), OidnError> {
    let expected_len = buf.validate()?;
    let width = buf.width as usize;
    let height = buf.height as usize;
    let row_stride = width * OIDN_FLOAT3_PIXEL_BYTES;

    let mut output = vec![0.0_f32; expected_len];
    let color_name = CString::new("color").expect("color");
    let output_name = CString::new("output").expect("output");
    let hdr_flag = CString::new("hdr").expect("hdr");
    let clean_aux_flag = CString::new("cleanAux").expect("cleanAux");

    // SAFETY: os vetores possuem exatamente `width * height * 3` floats válidos durante toda a chamada `ExecuteFilter`.
    unsafe {
        (syms.set_shared_filter_image)(
            filter_ptr,
            color_name.as_ptr(),
            buf.color_rgb.as_mut_ptr().cast::<c_void>(),
            OIDN_FORMAT_FLOAT3,
            width,
            height,
            0,
            OIDN_FLOAT3_PIXEL_BYTES,
            row_stride,
        );
        if let Some(albedo) = buf.albedo_rgb.as_mut() {
            let name = CString::new("albedo").expect("albedo");
            (syms.set_shared_filter_image)(
                filter_ptr,
                name.as_ptr(),
                albedo.as_mut_ptr().cast::<c_void>(),
                OIDN_FORMAT_FLOAT3,
                width,
                height,
                0,
                OIDN_FLOAT3_PIXEL_BYTES,
                row_stride,
            );
        }
        if let Some(normal) = buf.normal_rgb.as_mut() {
            let name = CString::new("normal").expect("normal");
            (syms.set_shared_filter_image)(
                filter_ptr,
                name.as_ptr(),
                normal.as_mut_ptr().cast::<c_void>(),
                OIDN_FORMAT_FLOAT3,
                width,
                height,
                0,
                OIDN_FLOAT3_PIXEL_BYTES,
                row_stride,
            );
        }
        (syms.set_shared_filter_image)(
            filter_ptr,
            output_name.as_ptr(),
            output.as_mut_ptr().cast::<c_void>(),
            OIDN_FORMAT_FLOAT3,
            width,
            height,
            0,
            OIDN_FLOAT3_PIXEL_BYTES,
            row_stride,
        );
        (syms.set_filter_bool)(filter_ptr, hdr_flag.as_ptr(), true);
        (syms.set_filter_bool)(filter_ptr, clean_aux_flag.as_ptr(), false);
        if let Some(set_filter_int) = syms.set_filter_int {
            let env_mem = std::env::var(OIDN_MAX_MEMORY_MB_ENV).ok();
            let max_mem = oidn_memory_limit_mb(env_mem.as_deref());
            let max_mem_name = CString::new("maxMemoryMB").expect("maxMemoryMB");
            (set_filter_int)(filter_ptr, max_mem_name.as_ptr(), max_mem);
        }
        (syms.commit_filter)(filter_ptr);
        // O monitor aponta para `cancel_ref` (pilha desta função) e é desligado logo depois do execute.
        let cancel_ref: Option<&CancelFn<'_>> = cancel;
        let monitor = syms.set_progress_monitor.zip(cancel_ref.as_ref());
        if let Some((set_monitor, cancel_ref)) = monitor {
            let user = std::ptr::from_ref::<&CancelFn<'_>>(cancel_ref).cast_mut().cast::<c_void>();
            (set_monitor)(filter_ptr, Some(monitor_de_cancelamento), user);
        }
        (syms.execute_filter)(filter_ptr);
        if let Some((set_monitor, _)) = monitor {
            (set_monitor)(filter_ptr, None, std::ptr::null_mut());
        }
    }
    match device_error_code(syms, device_ptr) {
        Ok(()) => {}
        Err((OIDN_ERROR_CANCELLED, _)) => return Err(OidnError::Cancelled),
        Err((_, msg)) => return Err(OidnError::FilterFailed(msg)),
    }
    buf.color_rgb.copy_from_slice(&output);
    Ok(())
}

/// Sessão persistente do dispositivo Intel OIDN e filtro `"RT"`, reutilizada entre blocos 64×64
/// sem pagar a inicialização repetida de dispositivo/filtro por bloco.
///
/// A ordem dos campos importa (o Rust solta na ordem de declaração): filtro e dispositivo chamam
/// funções da biblioteca ao serem liberados, então precisam cair **antes** de `lib`. Com a
/// biblioteca isolada (`open_with_dir`) a última referência fechava o `.so` antes de o dispositivo
/// ser liberado e o processo morria com SIGSEGV.
pub struct OidnSession {
    #[cfg(not(target_arch = "wasm32"))]
    filter: FilterGuard,
    #[cfg(not(target_arch = "wasm32"))]
    device: DeviceGuard,
    #[cfg(not(target_arch = "wasm32"))]
    lib: Arc<OidnLibrary>,
}

#[cfg(not(target_arch = "wasm32"))]
// SAFETY: `OidnSession` encapsula seu próprio dispositivo e filtro OIDN sem compartilhamento concorrente
// (todas as mutações exigem `&mut self`), podendo ser movido com segurança para o worker de blocos.
unsafe impl Send for OidnSession {}

impl OidnSession {
    /// Abre uma sessão persistente usando o catálogo global do processo.
    pub fn open(num_threads: Option<i32>) -> Result<Self, OidnError> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = num_threads;
            Err(OidnError::NotInstalled)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            ensure_global_loaded();
            let lib = {
                let guard = global_cache().read().unwrap_or_else(|e| e.into_inner());
                match guard.as_ref() {
                    Some(Ok(lib)) => Arc::clone(lib),
                    Some(Err(err)) => return Err(err.clone()),
                    None => return Err(OidnError::NotInstalled),
                }
            };
            let device = lib.open_device(num_threads)?;
            let filter = lib.open_rt_filter(&device)?;
            Ok(Self { lib, device, filter })
        }
    }

    /// Abre uma sessão isolada a partir de `explicit_dir` (útil em testes).
    pub fn open_with_dir(explicit_dir: Option<&Path>, num_threads: Option<i32>) -> Result<Self, OidnError> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (explicit_dir, num_threads);
            Err(OidnError::NotInstalled)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let lib = Arc::new(OidnLibrary::load_from_dir(explicit_dir)?);
            let device = lib.open_device(num_threads)?;
            let filter = lib.open_rt_filter(&device)?;
            Ok(Self { lib, device, filter })
        }
    }

    /// Executa o filtro `"RT"` reaproveitando dispositivo e filtro já inicializados nesta sessão.
    pub fn denoise_hdr(&mut self, buf: &mut OidnBuffers) -> Result<(), OidnError> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = buf;
            Err(OidnError::NotInstalled)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.lib.execute_rt_filter(&mut self.device, &mut self.filter, buf, None)
        }
    }

    /// Como [`Self::denoise_hdr`], mas interrompível: `cancel` é consultado várias vezes por segundo
    /// durante a execução e, devolvendo `true`, a chamada termina logo com [`OidnError::Cancelled`]
    /// (o filtro de 1080p leva ~3 s na CPU; sem isto o cancelamento da captura esperava tudo).
    pub fn denoise_hdr_cancellable(&mut self, buf: &mut OidnBuffers, cancel: &CancelFn<'_>) -> Result<(), OidnError> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (buf, cancel);
            Err(OidnError::NotInstalled)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.lib.execute_rt_filter(&mut self.device, &mut self.filter, buf, Some(cancel))
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
type OidnLibrarySlot = RwLock<Option<Result<Arc<OidnLibrary>, OidnError>>>;

#[cfg(not(target_arch = "wasm32"))]
fn global_cache() -> &'static OidnLibrarySlot {
    static CACHE: OnceLock<OidnLibrarySlot> = OnceLock::new();
    CACHE.get_or_init(|| RwLock::new(None))
}

#[cfg(not(target_arch = "wasm32"))]
fn denoise_exec_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

#[cfg(not(target_arch = "wasm32"))]
fn ensure_global_loaded() {
    {
        let read_guard = global_cache().read().unwrap_or_else(|e| e.into_inner());
        if read_guard.is_some() {
            return;
        }
    }
    let mut write_guard = global_cache().write().unwrap_or_else(|e| e.into_inner());
    if write_guard.is_none() {
        *write_guard = Some(OidnLibrary::load_from_dir(None).map(Arc::new));
    }
}

fn warn_once(msg: &str) {
    static WARNED: Once = Once::new();
    WARNED.call_once(|| {
        eprintln!("[hestia-render] aviso: {msg}");
    });
}

/// Força reconsulta de `HESTIA_OIDN_DIR`/caminhos padrão (útil após instalação em runtime/testes).
pub fn refresh_global_oidn() {
    #[cfg(not(target_arch = "wasm32"))]
    {
        let mut guard = global_cache().write().unwrap_or_else(|e| e.into_inner());
        *guard = Some(OidnLibrary::load_from_dir(None).map(Arc::new));
    }
}

/// `true` quando a biblioteca dinâmica Intel OIDN pôde ser carregada neste processo.
/// Não bloqueia enquanto outro denoise estiver em andamento.
#[must_use]
pub fn is_oidn_available() -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        false
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        ensure_global_loaded();
        let guard = global_cache().read().unwrap_or_else(|e| e.into_inner());
        guard.as_ref().is_some_and(Result::is_ok)
    }
}

/// Executa o denoiser IA caso a biblioteca esteja disponível; quando ausente ou falhar, registra
/// apenas um aviso discreto e devolve `Ok(false)` preservando `buf` intacto.
pub fn try_denoise_hdr_optional(buf: &mut OidnBuffers) -> Result<bool, OidnError> {
    let _ = buf.validate()?;
    #[cfg(target_arch = "wasm32")]
    {
        warn_once("denoiser Intel OIDN indisponível no alvo WebAssembly; usando caminho sem IA");
        Ok(false)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        ensure_global_loaded();
        let _exec = denoise_exec_lock().lock().unwrap_or_else(|e| e.into_inner());
        let guard = global_cache().read().unwrap_or_else(|e| e.into_inner());
        match guard.as_ref() {
            Some(Ok(lib)) => match lib.denoise_hdr(buf) {
                Ok(()) => Ok(true),
                Err(err) => {
                    warn_once(&format!("denoiser IA falhou ({err}); mantendo saída padrão"));
                    Ok(false)
                }
            },
            Some(Err(OidnError::NotInstalled)) | None => {
                warn_once("componente opcional Intel OIDN não instalado; usando caminho sem IA");
                Ok(false)
            }
            Some(Err(err)) => {
                warn_once(&format!("não foi possível carregar Intel OIDN ({err}); usando caminho sem IA"));
                Ok(false)
            }
        }
    }
}

/// Converte 16 bits IEEE-754 `f16` para `f32`.
#[must_use]
pub fn f16_bits_to_f32(bits: u16) -> f32 {
    let sign = u32::from(bits & F16_SIGN_MASK) << 16;
    let exp = bits & F16_EXP_MASK;
    let mant = bits & F16_MANT_MASK;

    if exp == 0 {
        if mant == 0 {
            return f32::from_bits(sign);
        }
        // Subnormal: normaliza para f32.
        let mut m = u32::from(mant);
        let mut e = 127_u32 - 14_u32;
        while (m & 0x0400) == 0 {
            m <<= 1;
            e -= 1;
        }
        m &= 0x03FF;
        return f32::from_bits(sign | (e << 23) | (m << 13));
    }
    if exp == F16_EXP_MASK {
        let f_mant = if mant == 0 { 0 } else { u32::from(mant) << 13 };
        return f32::from_bits(sign | 0x7F80_0000 | f_mant);
    }
    let f_exp = u32::from(exp >> 10) + (127 - 15);
    let f_mant = u32::from(mant) << 13;
    f32::from_bits(sign | (f_exp << 23) | f_mant)
}

/// Converte `f32` para 16 bits IEEE-754 `f16` (arredondamento ao mais próximo, satura acima do teto `f16`).
#[must_use]
pub fn f32_to_f16_bits(val: f32) -> u16 {
    let bits = val.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let exp = ((bits >> 23) & 0xFF) as i32;
    let mant = bits & 0x007F_FFFF;

    if exp == 255 {
        return sign | F16_EXP_MASK | if mant == 0 { 0 } else { 0x0200 };
    }
    let half_exp = exp - 127 + 15;
    if half_exp >= 31 {
        // Satura para o maior finito em f16 (`0x7BFF`) para não injetar Inf em HDR.
        return sign | 0x7BFF;
    }
    if half_exp <= 0 {
        if half_exp < -10 {
            return sign;
        }
        let m = mant | 0x0080_0000;
        let shift = (14 - half_exp) as u32;
        return sign | ((m >> shift) as u16);
    }
    sign | ((half_exp as u16) << 10) | ((mant >> 13) as u16)
}

fn srgb_byte_to_linear(b: u8) -> f32 {
    let c = f32::from(b) / 255.0;
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// Decodifica `Rgba16Float` (8 B/px) em `width * height * 3` floats RGB lineares.
pub fn unpack_rgba16f_to_rgb32(bytes: &[u8], width: u32, height: u32) -> Result<Vec<f32>, OidnError> {
    let px = (width as usize).checked_mul(height as usize).ok_or(OidnError::InvalidDimensions)?;
    if bytes.len() < px * 8 {
        return Err(OidnError::InvalidDimensions);
    }
    let mut out = Vec::with_capacity(px * 3);
    for chunk in bytes[..px * 8].chunks_exact(8) {
        for c in 0..3 {
            let v = f16_bits_to_f32(u16::from_le_bytes([chunk[c * 2], chunk[c * 2 + 1]]));
            out.push(if v.is_finite() && v > 0.0 { v } else { 0.0 });
        }
    }
    Ok(out)
}

/// Decodifica `gbuffer.albedo` (`Rgba8UnormSrgb`, 4 B/px) para albedo linear `[0, 1]`.
pub fn unpack_rgba8_srgb_to_rgb32(bytes: &[u8], width: u32, height: u32) -> Result<Vec<f32>, OidnError> {
    let px = (width as usize).checked_mul(height as usize).ok_or(OidnError::InvalidDimensions)?;
    if bytes.len() < px * 4 {
        return Err(OidnError::InvalidDimensions);
    }
    let mut out = Vec::with_capacity(px * 3);
    for chunk in bytes[..px * 4].chunks_exact(4) {
        out.push(srgb_byte_to_linear(chunk[0]));
        out.push(srgb_byte_to_linear(chunk[1]));
        out.push(srgb_byte_to_linear(chunk[2]));
    }
    Ok(out)
}

/// Decodifica `gbuffer.normalRough` (`Rgba16Float`, 8 B/px) para normais unitárias `xyz`.
pub fn unpack_normal_rgba16f_to_rgb32(bytes: &[u8], width: u32, height: u32) -> Result<Vec<f32>, OidnError> {
    let px = (width as usize).checked_mul(height as usize).ok_or(OidnError::InvalidDimensions)?;
    if bytes.len() < px * 8 {
        return Err(OidnError::InvalidDimensions);
    }
    let mut out = Vec::with_capacity(px * 3);
    for chunk in bytes[..px * 8].chunks_exact(8) {
        let nx = f16_bits_to_f32(u16::from_le_bytes([chunk[0], chunk[1]]));
        let ny = f16_bits_to_f32(u16::from_le_bytes([chunk[2], chunk[3]]));
        let nz = f16_bits_to_f32(u16::from_le_bytes([chunk[4], chunk[5]]));
        let len2 = nx * nx + ny * ny + nz * nz;
        if nx.is_finite() && ny.is_finite() && nz.is_finite() && len2 > 1e-8 {
            let inv = len2.sqrt().recip();
            out.push(nx * inv);
            out.push(ny * inv);
            out.push(nz * inv);
        } else {
            out.push(0.0);
            out.push(0.0);
            out.push(0.0);
        }
    }
    Ok(out)
}

/// Reempacota `width * height * 3` floats RGB denoised em `Rgba16Float` preservando o alfa original.
pub fn pack_rgb32_into_rgba16f(rgb: &[f32], original_rgba16f: &[u8]) -> Result<Vec<u8>, OidnError> {
    if !rgb.len().is_multiple_of(3) {
        return Err(OidnError::InvalidDimensions);
    }
    let px = rgb.len() / 3;
    if original_rgba16f.len() < px * 8 {
        return Err(OidnError::InvalidDimensions);
    }
    let mut out = Vec::with_capacity(px * 8);
    for i in 0..px {
        let base_rgb = i * 3;
        let base_orig = i * 8;
        for c in 0..3 {
            let val = rgb[base_rgb + c];
            let safe = if val.is_finite() && val >= 0.0 { val } else { 0.0 };
            out.extend_from_slice(&f32_to_f16_bits(safe).to_le_bytes());
        }
        out.extend_from_slice(&original_rgba16f[base_orig + 6..base_orig + 8]);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn biblioteca_ausente_faz_fallback_silencioso_sem_panico() {
        let missing = std::env::temp_dir().join("hestia_oidn_nao_existe_teste");
        let err = OidnLibrary::load_from_dir(Some(&missing)).err().expect("ausente");
        assert_eq!(err, OidnError::NotInstalled);

        let mut bufs = OidnBuffers {
            width: 2,
            height: 2,
            color_rgb: vec![0.4; 12],
            albedo_rgb: Some(vec![0.5; 12]),
            normal_rgb: Some([0.0, 0.0, 1.0].repeat(4)),
        };
        let original = bufs.color_rgb.clone();
        // Caso o sistema não tenha OIDN instalado, devolve Ok(false) e preserva os dados;
        // se OIDN estiver instalado no sistema, valida execução limpa com Ok(true).
        let ran = try_denoise_hdr_optional(&mut bufs).expect("fallback sem erro fatal");
        if !ran {
            assert_eq!(bufs.color_rgb, original);
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn arquivo_corrompido_devolve_load_failed() {
        let dir = std::env::temp_dir().join("hestia_oidn_corrupt_test");
        let _ = std::fs::create_dir_all(&dir);
        let file = dir.join(library_filenames()[0]);
        std::fs::write(&file, b"not-a-shared-library").expect("grava arquivo falso");
        let res = OidnLibrary::load_from_dir(Some(&dir));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(matches!(res, Err(OidnError::LoadFailed(_))));
    }

    #[test]
    fn valida_dimensoes_e_conversoes_f16_gbuffer() {
        let bad = OidnBuffers {
            width: 4,
            height: 2,
            color_rgb: vec![0.0; 10],
            albedo_rgb: None,
            normal_rgb: None,
        };
        assert_eq!(bad.validate(), Err(OidnError::InvalidDimensions));

        for &v in &[0.0_f32, 0.18, 1.0, 12.5, 100.0] {
            let bits = f32_to_f16_bits(v);
            let round = f16_bits_to_f32(bits);
            assert!((round - v).abs() <= v * 0.002 + 1e-4, "v={v} round={round}");
        }

        // Round-trip HDR RGBA16Float preservando canal alfa.
        let orig = [
            f32_to_f16_bits(2.0).to_le_bytes(),
            f32_to_f16_bits(1.0).to_le_bytes(),
            f32_to_f16_bits(0.5).to_le_bytes(),
            f32_to_f16_bits(1.0).to_le_bytes(),
        ]
        .concat();
        let unpacked = unpack_rgba16f_to_rgb32(&orig, 1, 1).expect("unpack");
        let packed = pack_rgb32_into_rgba16f(&unpacked, &orig).expect("pack");
        assert_eq!(packed, orig);
    }

    #[test]
    fn threads_de_rajada_usam_tres_quartos_dos_nucleos() {
        assert_eq!(oidn_burst_threads(1, None), 1);
        assert_eq!(oidn_burst_threads(8, None), 6);
        assert_eq!(oidn_burst_threads(24, None), 16);
        assert_eq!(oidn_burst_threads(24, Some("10")), 10);
        assert_eq!(oidn_burst_threads(4, Some("10")), 4);
    }

    #[test]
    fn limites_de_threads_e_memoria_do_oidn_respeitam_tetos_e_env() {
        assert_eq!(oidn_thread_limit(1, None), 1);
        assert_eq!(oidn_thread_limit(4, None), 2);
        assert_eq!(oidn_thread_limit(8, None), 4);
        assert_eq!(oidn_thread_limit(16, None), 4);
        assert_eq!(oidn_thread_limit(8, Some("6")), 6);
        assert_eq!(oidn_thread_limit(8, Some("99")), 8);
        assert_eq!(oidn_thread_limit(8, Some("invalido")), 4);

        assert_eq!(oidn_memory_limit_mb(None), OIDN_DEFAULT_MAX_MEMORY_MB);
        assert_eq!(oidn_memory_limit_mb(Some("32")), 128);
        assert_eq!(oidn_memory_limit_mb(Some("1024")), 1024);
        assert_eq!(oidn_memory_limit_mb(Some("99999")), 4096);
        assert_eq!(oidn_memory_limit_mb(Some("abc")), OIDN_DEFAULT_MAX_MEMORY_MB);
    }

    #[test]
    fn orcamento_de_threads_cpu_reserva_quatro_para_interface() {
        assert_eq!(cpu_worker_budget(2, CPU_UI_RESERVE_THREADS), 1);
        assert_eq!(cpu_worker_budget(4, CPU_UI_RESERVE_THREADS), 2);
        assert_eq!(cpu_worker_budget(8, CPU_UI_RESERVE_THREADS), 4);
        assert_eq!(cpu_worker_budget(16, CPU_UI_RESERVE_THREADS), 12);
        assert_eq!(cpu_worker_budget(28, CPU_UI_RESERVE_THREADS), 24);
        assert_eq!(cpu_worker_budget(64, CPU_UI_RESERVE_THREADS), 60);

        assert_eq!(oidn_capture_band_threads(28, false, None), 24);
        assert_eq!(oidn_capture_band_threads(28, true, None), 20);
        assert_eq!(oidn_capture_band_threads(28, true, Some("12")), 12);
        assert_eq!(oidn_capture_band_threads(4, true, Some("12")), 4);
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn sessao_oidn_reaproveita_dispositivo_ou_recusa_quando_ausente() {
        let missing = std::env::temp_dir().join("hestia_oidn_sessao_ausente");
        let err = OidnSession::open_with_dir(Some(&missing), Some(2)).err().expect("ausente");
        assert_eq!(err, OidnError::NotInstalled);

        if is_oidn_available() {
            let mut session = OidnSession::open(Some(2)).expect("abre sessão OIDN");
            let mut bufs = OidnBuffers {
                width: 8,
                height: 8,
                color_rgb: vec![0.35; 8 * 8 * 3],
                albedo_rgb: Some(vec![0.5; 8 * 8 * 3]),
                normal_rgb: Some([0.0, 0.0, 1.0].repeat(8 * 8)),
            };
            session.denoise_hdr(&mut bufs).expect("primeiro bloco");
            session.denoise_hdr(&mut bufs).expect("segundo bloco na mesma sessão");
            assert!(bufs.color_rgb.iter().all(|v| v.is_finite() && *v >= 0.0));
        }
    }
}
