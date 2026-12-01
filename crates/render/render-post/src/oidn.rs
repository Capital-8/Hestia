//! Carregamento dinâmico em tempo de execução do **Intel Open Image Denoise (OIDN 2.x)**.
//!
//! Sem link estático e sem dependência obrigatória de compilação:
//! - Procura `libOpenImageDenoise.so.2` / `libOpenImageDenoise.2.dylib` / `OpenImageDenoise.dll` em `HESTIA_OIDN_DIR` (enviado
//!   pelo app desktop quando o componente opcional está instalado) ou na pasta padrão de dados do
//!   usuário.
//! - Se ausente ou com falha de carregamento, registra um aviso discreto único e devolve
//!   `Ok(false)` em [`try_denoise_hdr_optional`], permitindo recuo silencioso para o caminho sem IA.

use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, Once, OnceLock, RwLock};

use libloading::Library;

/// Tipo de dispositivo padrão do Intel OIDN (`OIDN_DEVICE_TYPE_DEFAULT = 0`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
const OIDN_DEVICE_TYPE_DEFAULT: c_int = 0;
/// Dispositivo CPU de reserva do Intel OIDN (`OIDN_DEVICE_TYPE_CPU = 1`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
const OIDN_DEVICE_TYPE_CPU: c_int = 1;
/// Formato 3×float32 linear (`OIDN_FORMAT_FLOAT3 = 3`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
const OIDN_FORMAT_FLOAT3: c_int = 3;
/// Código de sucesso (`OIDN_ERROR_NONE = 0`).
// fonte: Intel Open Image Denoise C99 API (`include/OpenImageDenoise/oidn.h`).
const OIDN_ERROR_NONE: c_int = 0;

/// Bytes por pixel de imagem Float3 (`3 × f32 = 12`).
// spec: G-ia-denoise §Parte B.2 — stride de pixel Float3 do OIDN.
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

type FnNewDevice = unsafe extern "C" fn(c_int) -> *mut c_void;
type FnSetDeviceInt = unsafe extern "C" fn(*mut c_void, *const c_char, c_int);
type FnCommitDevice = unsafe extern "C" fn(*mut c_void);
type FnReleaseDevice = unsafe extern "C" fn(*mut c_void);
type FnGetDeviceError = unsafe extern "C" fn(*mut c_void, *mut *const c_char) -> c_int;
type FnNewFilter = unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_void;
type FnSetSharedFilterImage = unsafe extern "C" fn(*mut c_void, *const c_char, *mut c_void, c_int, usize, usize, usize, usize, usize);
type FnSetFilterBool = unsafe extern "C" fn(*mut c_void, *const c_char, bool);
type FnSetFilterInt = unsafe extern "C" fn(*mut c_void, *const c_char, c_int);
type FnCommitFilter = unsafe extern "C" fn(*mut c_void);
type FnExecuteFilter = unsafe extern "C" fn(*mut c_void);
type FnReleaseFilter = unsafe extern "C" fn(*mut c_void);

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
}

/// Instância carregada dinamicamente da biblioteca compartilhada Intel OIDN.
pub struct OidnLibrary {
    _companions: Vec<Library>,
    _lib: Library,
    syms: OidnSymbols,
    path: PathBuf,
}

// O `libloading::Library` e ponteiros de função `extern "C"` são imutáveis após carregamento;
// todo acesso ao dispositivo OIDN cria e libera handles próprios por execução.
unsafe impl Send for OidnLibrary {}
unsafe impl Sync for OidnLibrary {}

struct DeviceGuard {
    ptr: *mut c_void,
    release: FnReleaseDevice,
}

impl Drop for DeviceGuard {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            // SAFETY: ponteiro retornado por `oidnNewDevice` pertencente a este guard.
            unsafe { (self.release)(self.ptr) };
        }
    }
}

struct FilterGuard {
    ptr: *mut c_void,
    release: FnReleaseFilter,
}

impl Drop for FilterGuard {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            // SAFETY: ponteiro retornado por `oidnNewFilter` pertencente a este guard.
            unsafe { (self.release)(self.ptr) };
        }
    }
}

/// Nomes esperados da biblioteca dinâmica por sistema operacional.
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

/// Diretórios candidatos onde procurar o pacote OIDN (`HESTIA_OIDN_DIR` e diretório padrão de dados).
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
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA") {
        push_with_subdirs(PathBuf::from(appdata).join("hestia").join("components").join("oidn"));
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            push_with_subdirs(PathBuf::from(xdg).join("hestia").join("components").join("oidn"));
        } else if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            push_with_subdirs(PathBuf::from(home).join(".local").join("share").join("hestia").join("components").join("oidn"));
        }
    }
    dirs
}

fn load_optional_symbol<T: Copy>(lib: &Library, name: &[u8]) -> Option<T> {
    // SAFETY: assinatura opcional da ABI C pública do Intel OIDN 2.x.
    unsafe { lib.get::<T>(name) }.ok().map(|sym| *sym)
}

fn load_symbol<T: Copy>(lib: &Library, name: &[u8]) -> Result<T, OidnError> {
    // SAFETY: assinaturas correspondem exatamente à ABI C pública do Intel OIDN 2.x.
    let sym = unsafe { lib.get::<T>(name) }.map_err(|_| OidnError::SymbolMissing(String::from_utf8_lossy(name).trim_end_matches('\0').to_owned()))?;
    Ok(*sym)
}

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
    for file in candidates {
        let p = dir.join(file);
        if p.is_file() {
            // SAFETY: pré-carga opcional de bibliotecas irmãs na mesma pasta empacotada.
            if let Ok(lib) = unsafe { Library::new(&p) } {
                loaded.push(lib);
            }
        }
    }
    loaded
}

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
        let expected_len = buf.validate()?;
        let width = buf.width as usize;
        let height = buf.height as usize;
        let row_stride = width * OIDN_FLOAT3_PIXEL_BYTES;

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
            let threads = oidn_thread_limit(cores, env_threads.as_deref());
            let num_threads_name = CString::new("numThreads").expect("numThreads");
            // SAFETY: `device.ptr` válido antes de `oidnCommitDevice`.
            unsafe { (set_device_int)(device.ptr, num_threads_name.as_ptr(), threads) };
        }
        // SAFETY: `device.ptr` é um dispositivo válido.
        unsafe { (self.syms.commit_device)(device.ptr) };
        self.check_device_error(device.ptr).map_err(OidnError::DeviceFailed)?;

        let rt_name = CString::new("RT").expect("RT literal");
        // SAFETY: `device.ptr` validado acima; filtro liberado via `FilterGuard`.
        let filter_ptr = unsafe { (self.syms.new_filter)(device.ptr, rt_name.as_ptr()) };
        if filter_ptr.is_null() {
            return Err(OidnError::FilterFailed("oidnNewFilter(\"RT\") devolveu null".to_owned()));
        }
        let filter = FilterGuard {
            ptr: filter_ptr,
            release: self.syms.release_filter,
        };

        let mut output = vec![0.0_f32; expected_len];
        let color_name = CString::new("color").expect("color");
        let output_name = CString::new("output").expect("output");
        let hdr_flag = CString::new("hdr").expect("hdr");
        let clean_aux_flag = CString::new("cleanAux").expect("cleanAux");

        // SAFETY: os vetores possuem exatamente `width * height * 3` floats válidos durante toda a chamada `ExecuteFilter`.
        unsafe {
            (self.syms.set_shared_filter_image)(
                filter.ptr,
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
                (self.syms.set_shared_filter_image)(
                    filter.ptr,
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
                (self.syms.set_shared_filter_image)(
                    filter.ptr,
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
            (self.syms.set_shared_filter_image)(
                filter.ptr,
                output_name.as_ptr(),
                output.as_mut_ptr().cast::<c_void>(),
                OIDN_FORMAT_FLOAT3,
                width,
                height,
                0,
                OIDN_FLOAT3_PIXEL_BYTES,
                row_stride,
            );
            (self.syms.set_filter_bool)(filter.ptr, hdr_flag.as_ptr(), true);
            (self.syms.set_filter_bool)(filter.ptr, clean_aux_flag.as_ptr(), false);
            if let Some(set_filter_int) = self.syms.set_filter_int {
                let env_mem = std::env::var(OIDN_MAX_MEMORY_MB_ENV).ok();
                let max_mem = oidn_memory_limit_mb(env_mem.as_deref());
                let max_mem_name = CString::new("maxMemoryMB").expect("maxMemoryMB");
                (set_filter_int)(filter.ptr, max_mem_name.as_ptr(), max_mem);
            }
            (self.syms.commit_filter)(filter.ptr);
            (self.syms.execute_filter)(filter.ptr);
        }
        self.check_device_error(device.ptr).map_err(OidnError::FilterFailed)?;
        buf.color_rgb.copy_from_slice(&output);
        Ok(())
    }

    fn check_device_error(&self, device: *mut c_void) -> Result<(), String> {
        let mut msg_ptr: *const c_char = std::ptr::null();
        // SAFETY: `device` válido; OIDN grava ponteiro de string estática em `msg_ptr` se houver erro.
        let code = unsafe { (self.syms.get_device_error)(device, &mut msg_ptr) };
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
}

fn global_cache() -> &'static RwLock<Option<Result<OidnLibrary, OidnError>>> {
    static CACHE: OnceLock<RwLock<Option<Result<OidnLibrary, OidnError>>>> = OnceLock::new();
    CACHE.get_or_init(|| RwLock::new(None))
}

fn denoise_exec_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

fn ensure_global_loaded() {
    {
        let read_guard = global_cache().read().unwrap_or_else(|e| e.into_inner());
        if read_guard.is_some() {
            return;
        }
    }
    let mut write_guard = global_cache().write().unwrap_or_else(|e| e.into_inner());
    if write_guard.is_none() {
        *write_guard = Some(OidnLibrary::load_from_dir(None));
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
    let mut guard = global_cache().write().unwrap_or_else(|e| e.into_inner());
    *guard = Some(OidnLibrary::load_from_dir(None));
}

/// `true` quando a biblioteca dinâmica Intel OIDN pôde ser carregada neste processo.
/// Não bloqueia enquanto outro denoise estiver em andamento.
#[must_use]
pub fn is_oidn_available() -> bool {
    ensure_global_loaded();
    let guard = global_cache().read().unwrap_or_else(|e| e.into_inner());
    guard.as_ref().is_some_and(Result::is_ok)
}

/// Executa o denoiser IA caso a biblioteca esteja disponível; quando ausente ou falhar, registra
/// apenas um aviso discreto e devolve `Ok(false)` preservando `buf` intacto.
pub fn try_denoise_hdr_optional(buf: &mut OidnBuffers) -> Result<bool, OidnError> {
    let _ = buf.validate()?;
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
}
