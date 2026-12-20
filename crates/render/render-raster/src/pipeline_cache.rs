//! Cache de pipelines do `wgpu`/Vulkan entre execuções (W43).
//!
//! A compilação dos shaders grandes (nuvens, céu) em código de máquina custa centenas de ms na
//! primeira abertura. Quando o adaptador oferece [`wgpu::Features::PIPELINE_CACHE`], o dispositivo
//! cria um [`wgpu::PipelineCache`] alimentado pelo arquivo
//! `$XDG_CACHE_HOME/hestia/render/pipelines/<adaptador>-<driver>.bin` e os pipelines que aceitam
//! `cache` são criados com ele. Ao fechar a sessão os bytes devolvidos por
//! [`wgpu::PipelineCache::get_data`] são gravados de forma atômica (`.part` + `rename`).
//!
//! Regras:
//! - **Só quando a feature existe**: sem `PIPELINE_CACHE` (ou fora do Vulkan, onde `get_data`
//!   devolve `None`) o comportamento é o de hoje — nenhum arquivo é criado.
//! - **Falha de E/S nunca derruba**: ler, gravar e decodificar devolvem erro; o chamador segue sem
//!   cache.
//! - **Outro adaptador/driver**: o cabeçalho carrega o hash de `(adaptador, driver)`; um arquivo de
//!   outra máquina é recusado antes de chegar ao driver.
//! - **Nada fora da pasta de pipelines é tocado**: a única remoção possível é o `.part` ao lado do
//!   destino.
//!
//! W43 aplica o cache aos pipelines das **nuvens** ([`crate::clouds`]) e do **céu**
//! (`render-atmosphere`); os demais passes do grafo ainda criam pipelines com `cache: None` e podem
//! receber o mesmo tratamento sem mudar o contrato.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Assinatura do arquivo (`HESTPC01`): oito bytes ASCII, sem nulo.
// fonte: ficha W43 (2026-11-26) — magic do cache de pipelines.
pub const PIPELINE_CACHE_MAGIC: [u8; 8] = *b"HESTPC01";
/// Versão do formato do arquivo. Mudou o layout ⇒ incrementa e invalida os antigos.
// fonte: ficha W43 (2026-11-26) — primeira versão do cache de pipelines.
pub const PIPELINE_CACHE_VERSION: u32 = 1;
/// Bytes do cabeçalho: magic (8) + versão (4) + hash do adaptador/driver (8) + tamanho (4) +
/// hash do payload (8).
// fonte: ficha W43 (2026-11-26) — cabeçalho de identidade do dispositivo e integridade.
pub const PIPELINE_CACHE_HEADER_LEN: usize = 32;
/// Subpasta de cache relativa à base (`$XDG_CACHE_HOME` ou `~/.cache`).
// fonte: ficha W43 (2026-11-26) — `$XDG_CACHE_HOME/hestia/render/pipelines/`.
pub const PIPELINE_CACHE_DIR_PARTS: [&str; 3] = ["hestia", "render", "pipelines"];
/// Sufixo da gravação atômica (`.part` + `rename`).
// fonte: ficha W43 (2026-11-26) — nunca deixa arquivo parcial no nome definitivo.
pub const PIPELINE_CACHE_PART_SUFFIX: &str = ".part";

const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

fn fnv_push(hash: &mut u64, bytes: &[u8]) {
    for byte in bytes {
        *hash = (*hash ^ u64::from(*byte)).wrapping_mul(FNV_PRIME);
    }
}

/// Hash FNV-1a da identidade do dispositivo (`adaptador` + `driver`).
#[must_use]
pub fn device_hash(adapter: &str, driver: &str) -> u64 {
    let mut hash = FNV_OFFSET;
    fnv_push(&mut hash, adapter.as_bytes());
    fnv_push(&mut hash, b"\0");
    fnv_push(&mut hash, driver.as_bytes());
    hash
}

/// Reduz um texto a `[a-z0-9-]` (minúsculas, uma única sequência de `-` entre palavras) para
/// virar nome de arquivo portátil. Vazio ⇒ `"desconhecido"`.
#[must_use]
pub fn slug(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut pending_dash = false;
    for character in text.chars() {
        if character.is_ascii_alphanumeric() {
            if pending_dash && !out.is_empty() {
                out.push('-');
            }
            pending_dash = false;
            out.push(character.to_ascii_lowercase());
        } else {
            pending_dash = true;
        }
    }
    if out.is_empty() {
        "desconhecido".to_owned()
    } else {
        out
    }
}

/// Nome do arquivo de cache: `<adaptador>-<driver>.bin` com os dois textos reduzidos por
/// [`slug`] (o driver entra sempre, mesmo que o adaptador já o mencione).
#[must_use]
pub fn cache_file_name(adapter: &str, driver: &str) -> String {
    format!("{}-{}.bin", slug(adapter), slug(driver))
}

/// Pasta de cache a partir de `$XDG_CACHE_HOME` e `$HOME` (pura, testável).
///
/// `xdg` só vale absoluto e não vazio (a especificação XDG exige caminho absoluto); senão cai em
/// `home/.cache`. Sem nenhum dos dois, devolve `None` e nada é gravado.
#[must_use]
pub fn cache_dir_from(xdg: Option<&str>, home: Option<&str>) -> Option<PathBuf> {
    let absolute = |value: Option<&str>| {
        value
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let base = absolute(xdg).or_else(|| absolute(home).map(|path| path.join(".cache")))?;
    let mut dir = base;
    for part in PIPELINE_CACHE_DIR_PARTS {
        dir.push(part);
    }
    Some(dir)
}

/// Pasta de cache do processo (lê o ambiente uma única vez por chamada).
#[must_use]
pub fn default_cache_dir() -> Option<PathBuf> {
    cache_dir_from(std::env::var("XDG_CACHE_HOME").ok().as_deref(), std::env::var("HOME").ok().as_deref())
}

/// Caminho do arquivo de cache de um adaptador/driver dentro de `dir`.
#[must_use]
pub fn cache_path(dir: &Path, adapter: &str, driver: &str) -> PathBuf {
    dir.join(cache_file_name(adapter, driver))
}

/// Pasta de cache de pipelines no diretório de dados do aplicativo (pura, testável).
///
/// `data_home` só vale absoluto e não vazio; senão cai em `home/.local/share`. Sem nenhum dos
/// dois, devolve `None` e nada é gravado (o comportamento segue o de hoje, sem cache).
#[must_use]
pub fn app_cache_dir_from(data_home: Option<&str>, home: Option<&str>) -> Option<PathBuf> {
    let absolute = |value: Option<&str>| {
        value
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let base = absolute(data_home).or_else(|| absolute(home).map(|path| path.join(".local").join("share")))?;
    let mut dir = base;
    for part in PIPELINE_CACHE_DIR_PARTS {
        dir.push(part);
    }
    Some(dir)
}

/// Pasta de cache de pipelines do processo no diretório de dados do aplicativo.
#[must_use]
pub fn default_app_cache_dir() -> Option<PathBuf> {
    app_cache_dir_from(
        std::env::var("XDG_DATA_HOME").ok().as_deref(),
        std::env::var("HOME").ok().as_deref(),
    )
}

/// Nome do arquivo com a chave de versão do aplicativo + adaptador + driver.
#[must_use]
pub fn cache_file_name_versioned(adapter: &str, driver: &str, app_version: &str) -> String {
    format!("{}-{}-{}.bin", slug(adapter), slug(driver), slug(app_version))
}

/// Caminho do arquivo de cache com versão do aplicativo e do adaptador na chave.
#[must_use]
pub fn cache_path_versioned(dir: &Path, adapter: &str, driver: &str, app_version: &str) -> PathBuf {
    dir.join(cache_file_name_versioned(adapter, driver, app_version))
}

/// Motivo de recusa do arquivo de cache (o chamador simplesmente segue sem cache).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PipelineCacheError {
    /// Falha de E/S ao ler/gravar.
    Io(String),
    /// Bytes de menos para o cabeçalho ou payload truncado.
    Truncated { have: usize, need: usize },
    /// Assinatura diferente de [`PIPELINE_CACHE_MAGIC`].
    Magic([u8; 8]),
    /// Versão do formato diferente de [`PIPELINE_CACHE_VERSION`].
    Version { found: u32, expected: u32 },
    /// Arquivo gerado por outro adaptador/driver.
    OtherDevice { found: u64, expected: u64 },
    /// Payload corrompido (hash não confere).
    HashMismatch,
}

impl std::fmt::Display for PipelineCacheError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(reason) => write!(formatter, "cache de pipelines: E/S: {reason}"),
            Self::Truncated { have, need } => write!(formatter, "cache de pipelines: truncado ({have} de {need} bytes)"),
            Self::Magic(found) => write!(formatter, "cache de pipelines: assinatura {found:?} != {PIPELINE_CACHE_MAGIC:?}"),
            Self::Version { found, expected } => write!(formatter, "cache de pipelines: versão {found} != {expected}"),
            Self::OtherDevice { found, expected } => {
                write!(formatter, "cache de pipelines: outro adaptador/driver ({found:#018x} != {expected:#018x})")
            }
            Self::HashMismatch => write!(formatter, "cache de pipelines: payload corrompido"),
        }
    }
}

impl std::error::Error for PipelineCacheError {}

fn read_u32(bytes: &[u8], offset: usize) -> u32 {
    let mut raw = [0_u8; 4];
    raw.copy_from_slice(&bytes[offset..offset + 4]);
    u32::from_le_bytes(raw)
}

fn read_u64(bytes: &[u8], offset: usize) -> u64 {
    let mut raw = [0_u8; 8];
    raw.copy_from_slice(&bytes[offset..offset + 8]);
    u64::from_le_bytes(raw)
}

/// Cabeçalho do arquivo (32 B, little-endian).
///
/// | Offset | Bytes | Campo |
/// |---|---|---|
/// | 0 | 8 | magic `HESTPC01` |
/// | 8 | 4 | versão |
/// | 12 | 8 | hash do adaptador/driver |
/// | 20 | 4 | bytes do payload |
/// | 24 | 8 | hash FNV-1a do payload |
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PipelineCacheHeader {
    pub version: u32,
    pub device_hash: u64,
    pub payload_bytes: u32,
    pub payload_hash: u64,
}

impl PipelineCacheHeader {
    /// Cabeçalho do blob de um dispositivo.
    #[must_use]
    pub fn for_device(adapter: &str, driver: &str, payload: &[u8]) -> Self {
        Self {
            version: PIPELINE_CACHE_VERSION,
            device_hash: device_hash(adapter, driver),
            payload_bytes: payload.len() as u32,
            payload_hash: payload_hash(payload),
        }
    }

    /// Serializa o cabeçalho nos 32 bytes do formato.
    #[must_use]
    pub fn encode(&self) -> [u8; PIPELINE_CACHE_HEADER_LEN] {
        let mut bytes = [0_u8; PIPELINE_CACHE_HEADER_LEN];
        bytes[0..8].copy_from_slice(&PIPELINE_CACHE_MAGIC);
        bytes[8..12].copy_from_slice(&self.version.to_le_bytes());
        bytes[12..20].copy_from_slice(&self.device_hash.to_le_bytes());
        bytes[20..24].copy_from_slice(&self.payload_bytes.to_le_bytes());
        bytes[24..32].copy_from_slice(&self.payload_hash.to_le_bytes());
        bytes
    }

    /// Lê o cabeçalho sem validar versão/hash (papel de [`decode_blob`]).
    ///
    /// # Errors
    /// Bytes de menos para o cabeçalho ou magic diferente.
    pub fn decode(bytes: &[u8]) -> Result<Self, PipelineCacheError> {
        if bytes.len() < PIPELINE_CACHE_HEADER_LEN {
            return Err(PipelineCacheError::Truncated {
                have: bytes.len(),
                need: PIPELINE_CACHE_HEADER_LEN,
            });
        }
        let mut magic = [0_u8; 8];
        magic.copy_from_slice(&bytes[0..8]);
        if magic != PIPELINE_CACHE_MAGIC {
            return Err(PipelineCacheError::Magic(magic));
        }
        Ok(Self {
            version: read_u32(bytes, 8),
            device_hash: read_u64(bytes, 12),
            payload_bytes: read_u32(bytes, 20),
            payload_hash: read_u64(bytes, 24),
        })
    }
}

/// Hash FNV-1a do blob do driver.
#[must_use]
pub fn payload_hash(payload: &[u8]) -> u64 {
    let mut hash = FNV_OFFSET;
    fnv_push(&mut hash, payload);
    hash
}

/// Monta o arquivo completo (cabeçalho + blob do driver).
#[must_use]
pub fn encode_blob(adapter: &str, driver: &str, payload: &[u8]) -> Vec<u8> {
    let header = PipelineCacheHeader::for_device(adapter, driver, payload);
    let mut bytes = Vec::with_capacity(PIPELINE_CACHE_HEADER_LEN + payload.len());
    bytes.extend_from_slice(&header.encode());
    bytes.extend_from_slice(payload);
    bytes
}

/// Valida o arquivo e devolve o blob do driver (sem o cabeçalho).
///
/// # Errors
/// Truncado, magic/versão errados, arquivo de **outro adaptador/driver** ou payload corrompido.
pub fn decode_blob<'a>(data: &'a [u8], adapter: &str, driver: &str) -> Result<&'a [u8], PipelineCacheError> {
    let header = PipelineCacheHeader::decode(data)?;
    if header.version != PIPELINE_CACHE_VERSION {
        return Err(PipelineCacheError::Version {
            found: header.version,
            expected: PIPELINE_CACHE_VERSION,
        });
    }
    let expected = device_hash(adapter, driver);
    if header.device_hash != expected {
        return Err(PipelineCacheError::OtherDevice {
            found: header.device_hash,
            expected,
        });
    }
    let payload = &data[PIPELINE_CACHE_HEADER_LEN..];
    if payload.len() != header.payload_bytes as usize {
        return Err(PipelineCacheError::Truncated {
            have: payload.len(),
            need: header.payload_bytes as usize,
        });
    }
    if payload_hash(payload) != header.payload_hash {
        return Err(PipelineCacheError::HashMismatch);
    }
    Ok(payload)
}

/// Grava `bytes` de forma atômica em `path` (`.part` + `rename`), criando só a pasta de destino.
///
/// # Errors
/// Falha de E/S; o `.part` desta pasta é removido e o arquivo anterior continua intacto.
pub fn write_blob_atomic(path: &Path, bytes: &[u8]) -> Result<(), PipelineCacheError> {
    let mut part = path.as_os_str().to_owned();
    part.push(PIPELINE_CACHE_PART_SUFFIX);
    let part = PathBuf::from(part);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|error| PipelineCacheError::Io(error.to_string()))?;
        }
    }
    let result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&part)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&part, path)?;
        Ok(())
    })();
    if let Err(error) = result {
        let _ = fs::remove_file(&part);
        return Err(PipelineCacheError::Io(error.to_string()));
    }
    Ok(())
}

/// Lê o arquivo de cache e devolve o blob do driver, recusando outro adaptador/driver.
///
/// # Errors
/// Arquivo ausente/ilegível ou inválido (ver [`PipelineCacheError`]).
pub fn read_blob(path: &Path, adapter: &str, driver: &str) -> Result<Vec<u8>, PipelineCacheError> {
    let data = fs::read(path).map_err(|error| PipelineCacheError::Io(error.to_string()))?;
    decode_blob(&data, adapter, driver).map(<[u8]>::to_vec)
}

/// Cache de pipelines ligado ao dispositivo, com o caminho do arquivo por adaptador/driver.
///
/// Criado por [`GpuContext`](crate::gpu::GpuContext) só quando a feature existe; o arquivo é
/// gravado no `Drop` (fim da sessão), depois de todos os pipelines terem sido compilados.
pub struct PipelineCacheStore {
    cache: wgpu::PipelineCache,
    adapter: String,
    driver: String,
    path: Option<PathBuf>,
}

impl PipelineCacheStore {
    /// Cria o cache do dispositivo se [`wgpu::Features::PIPELINE_CACHE`] estiver ligada.
    ///
    /// Lê o arquivo de `dir` (se houver e conferir) para alimentar o driver; arquivo ausente ou
    /// inválido ⇒ cache vazio (`fallback: true`). Devolve `None` sem a feature.
    #[must_use]
    pub fn create(device: &wgpu::Device, adapter: &str, driver: &str, dir: Option<&Path>) -> Option<Self> {
        let path = dir.map(|dir| cache_path(dir, adapter, driver));
        Self::create_em(device, adapter, driver, path)
    }

    /// Como [`Self::create`], com a versão do aplicativo no nome do arquivo (diretório de dados).
    #[must_use]
    pub fn create_versioned(
        device: &wgpu::Device,
        adapter: &str,
        driver: &str,
        app_version: &str,
        dir: Option<&Path>,
    ) -> Option<Self> {
        let path = dir.map(|dir| cache_path_versioned(dir, adapter, driver, app_version));
        Self::create_em(device, adapter, driver, path)
    }

    fn create_em(device: &wgpu::Device, adapter: &str, driver: &str, path: Option<PathBuf>) -> Option<Self> {
        if !device.features().contains(wgpu::Features::PIPELINE_CACHE) {
            return None;
        }
        let data = path.as_deref().and_then(|path| read_blob(path, adapter, driver).ok());
        // SAFETY: `data` veio de um arquivo gravado por `PipelineCache::get_data` deste mesmo
        // `(adaptador, driver)` (o hash do cabeçalho confere) e `fallback: true` cobre o caso de o
        // driver recusar o blob; sem dados é o mesmo que criar um cache vazio.
        let cache = unsafe {
            device.create_pipeline_cache(&wgpu::PipelineCacheDescriptor {
                label: Some("hestia.pipeline-cache"),
                data: data.as_deref(),
                fallback: true,
            })
        };
        Some(Self {
            cache,
            adapter: adapter.to_owned(),
            driver: driver.to_owned(),
            path,
        })
    }

    /// Handle para passar em `cache` dos descritores de pipeline.
    #[must_use]
    pub const fn handle(&self) -> &wgpu::PipelineCache {
        &self.cache
    }

    /// Caminho do arquivo (ou `None` sem pasta de cache).
    #[must_use]
    pub fn path(&self) -> Option<&Path> {
        self.path.as_deref()
    }

    /// Serializa o cache atual e grava atomicamente. Devolve `true` quando o arquivo foi escrito.
    ///
    /// Sem dados (backend não-Vulkan, cache vazio) ou sem pasta, não grava nada.
    #[must_use]
    pub fn save(&self) -> bool {
        let Some(path) = self.path.as_deref() else {
            return false;
        };
        let Some(payload) = self.cache.get_data() else {
            return false;
        };
        if payload.is_empty() {
            return false;
        }
        let bytes = encode_blob(&self.adapter, &self.driver, &payload);
        write_blob_atomic(path, &bytes).is_ok()
    }
}

impl Drop for PipelineCacheStore {
    fn drop(&mut self) {
        // Fim da sessão: grava o que foi compilado. Falha de E/S é ignorada (sem cache na próxima).
        let _ = self.save();
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;

    static NEXT_DIR: AtomicU32 = AtomicU32::new(0);

    fn temporary_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-w43-{name}-{}-{}", std::process::id(), NEXT_DIR.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&dir).expect("pasta temporária de teste");
        dir
    }

    fn remove(dir: &Path) {
        let _ = fs::remove_dir_all(dir);
    }

    /// Cabeçalho: magic, versão 1, 32 B e offsets fixos (little-endian).
    #[test]
    fn cabecalho_tem_o_formato_literal() {
        assert_eq!(PIPELINE_CACHE_MAGIC, *b"HESTPC01");
        assert_eq!(PIPELINE_CACHE_VERSION, 1);
        assert_eq!(PIPELINE_CACHE_HEADER_LEN, 32);
        assert_eq!(PIPELINE_CACHE_PART_SUFFIX, ".part");
        let payload = [0xde_u8, 0xad, 0xbe, 0xef];
        let header = PipelineCacheHeader::for_device("AMD Radeon RX 580", "radv", &payload);
        assert_eq!(header.payload_bytes, 4);
        let bytes = header.encode();
        assert_eq!(&bytes[0..8], b"HESTPC01");
        assert_eq!(read_u32(&bytes, 8), 1);
        assert_eq!(read_u64(&bytes, 12), device_hash("AMD Radeon RX 580", "radv"));
        assert_eq!(read_u32(&bytes, 20), 4);
        assert_eq!(read_u64(&bytes, 24), payload_hash(&payload));
        assert_eq!(PipelineCacheHeader::decode(&bytes), Ok(header));
    }

    /// Nome do arquivo por adaptador/driver: literais do banco de prova e dos casos de borda.
    #[test]
    fn nome_do_arquivo_por_adaptador_e_driver() {
        assert_eq!(
            cache_file_name("AMD Radeon RX 580 (RADV POLARIS10)", "radv"),
            "amd-radeon-rx-580-radv-polaris10-radv.bin"
        );
        assert_eq!(
            cache_file_name("NVIDIA GeForce RTX 4070", "NVIDIA 550.54.14"),
            "nvidia-geforce-rtx-4070-nvidia-550-54-14.bin"
        );
        assert_eq!(cache_file_name("", ""), "desconhecido-desconhecido.bin");
        assert_eq!(cache_file_name("  ", "  "), "desconhecido-desconhecido.bin");
        assert_eq!(cache_file_name("llvmpipe (LLVM 18.1)", "Mesa"), "llvmpipe-llvm-18-1-mesa.bin");
    }

    /// Pasta: `$XDG_CACHE_HOME` absoluto vence; vazio/relativo cai em `~/.cache`; sem nada, sem cache.
    #[test]
    fn pasta_de_cache_segue_xdg_e_home() {
        assert_eq!(
            cache_dir_from(Some("/var/cache/ana"), Some("/home/ana")),
            Some(PathBuf::from("/var/cache/ana/hestia/render/pipelines"))
        );
        assert_eq!(
            cache_dir_from(None, Some("/home/ana")),
            Some(PathBuf::from("/home/ana/.cache/hestia/render/pipelines"))
        );
        assert_eq!(
            cache_dir_from(Some("relativo"), Some("/home/ana")),
            Some(PathBuf::from("/home/ana/.cache/hestia/render/pipelines"))
        );
        assert_eq!(cache_dir_from(None, None), None);
        assert_eq!(
            cache_path(Path::new("/home/ana/.cache/hestia/render/pipelines"), "AMD Radeon RX 580", "radv"),
            PathBuf::from("/home/ana/.cache/hestia/render/pipelines/amd-radeon-rx-580-radv.bin")
        );
    }

    /// A leitura recusa arquivo de outro adaptador/driver antes de chegar ao driver.
    #[test]
    fn leitura_recusa_arquivo_de_outro_adaptador() {
        let payload = [1_u8, 2, 3, 4, 5];
        let bytes = encode_blob("AMD Radeon RX 580", "radv", &payload);
        assert_eq!(decode_blob(&bytes, "AMD Radeon RX 580", "radv"), Ok(&payload[..]));
        assert_eq!(
            decode_blob(&bytes, "NVIDIA GeForce RTX 4070", "radv"),
            Err(PipelineCacheError::OtherDevice {
                found: device_hash("AMD Radeon RX 580", "radv"),
                expected: device_hash("NVIDIA GeForce RTX 4070", "radv"),
            })
        );
        assert_eq!(
            decode_blob(&bytes, "AMD Radeon RX 580", "amdgpu"),
            Err(PipelineCacheError::OtherDevice {
                found: device_hash("AMD Radeon RX 580", "radv"),
                expected: device_hash("AMD Radeon RX 580", "amdgpu"),
            })
        );
    }

    /// Truncado, magic, versão e payload corrompido são recusados com motivo próprio.
    #[test]
    fn leitura_recusa_arquivo_invalido() {
        let payload = [7_u8; 16];
        let valid = encode_blob("llvmpipe", "Mesa", &payload);
        assert!(decode_blob(&valid, "llvmpipe", "Mesa").is_ok());
        assert_eq!(
            decode_blob(&valid[..20], "llvmpipe", "Mesa"),
            Err(PipelineCacheError::Truncated { have: 20, need: 32 })
        );
        let mut wrong_magic = valid.clone();
        wrong_magic[0] = b'X';
        assert_eq!(decode_blob(&wrong_magic, "llvmpipe", "Mesa"), Err(PipelineCacheError::Magic(*b"XESTPC01")));
        let mut wrong_version = valid.clone();
        wrong_version[8..12].copy_from_slice(&2_u32.to_le_bytes());
        assert_eq!(
            decode_blob(&wrong_version, "llvmpipe", "Mesa"),
            Err(PipelineCacheError::Version { found: 2, expected: 1 })
        );
        let mut truncated = valid.clone();
        truncated.truncate(truncated.len() - 1);
        assert_eq!(
            decode_blob(&truncated, "llvmpipe", "Mesa"),
            Err(PipelineCacheError::Truncated { have: 15, need: 16 })
        );
        let mut corrupt = valid;
        let last = corrupt.len() - 1;
        corrupt[last] ^= 0xff;
        assert_eq!(decode_blob(&corrupt, "llvmpipe", "Mesa"), Err(PipelineCacheError::HashMismatch));
    }

    /// Gravação atômica: nenhum `.part` sobra, arquivo alheio intacto e leitura devolve os mesmos bytes.
    #[test]
    fn gravacao_e_atomica_e_le_de_volta() {
        let dir = temporary_dir("atômica");
        let path = cache_path(&dir, "AMD Radeon RX 580", "radv");
        let alheio = dir.join("outro.bin");
        fs::write(&alheio, b"nao-apague").expect("arquivo alheio");
        let blob = encode_blob("AMD Radeon RX 580", "radv", &[9_u8; 100]);
        write_blob_atomic(&path, &blob).expect("gravação");
        assert_eq!(fs::read(&alheio).expect("alheio intacto"), b"nao-apague");
        let restos: Vec<PathBuf> = fs::read_dir(&dir)
            .expect("pasta")
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|entry| entry.to_string_lossy().ends_with(PIPELINE_CACHE_PART_SUFFIX))
            .collect();
        assert!(restos.is_empty(), "sobrou arquivo parcial: {restos:?}");
        assert_eq!(read_blob(&path, "AMD Radeon RX 580", "radv").expect("leitura"), vec![9_u8; 100]);
        assert!(read_blob(&path, "NVIDIA GeForce RTX 4070", "radv").is_err());
        remove(&dir);
    }

    /// Diretório de dados e chave com versão do app + adaptador (literais).
    #[test]
    fn cache_no_diretorio_de_dados_tem_versao_do_app_e_adaptador() {
        assert_eq!(
            app_cache_dir_from(Some("/dados/ana"), Some("/home/ana")),
            Some(PathBuf::from("/dados/ana/hestia/render/pipelines"))
        );
        assert_eq!(
            app_cache_dir_from(None, Some("/home/ana")),
            Some(PathBuf::from("/home/ana/.local/share/hestia/render/pipelines"))
        );
        assert_eq!(
            app_cache_dir_from(Some("relativo"), Some("/home/ana")),
            Some(PathBuf::from("/home/ana/.local/share/hestia/render/pipelines"))
        );
        assert_eq!(app_cache_dir_from(None, None), None);
        assert_eq!(
            cache_file_name_versioned("AMD Radeon RX 580", "radv", "0.2.9"),
            "amd-radeon-rx-580-radv-0-2-9.bin"
        );
        assert_eq!(
            cache_path_versioned(Path::new("/home/ana/.local/share/hestia/render/pipelines"), "llvmpipe", "Mesa", "0.2.9"),
            PathBuf::from("/home/ana/.local/share/hestia/render/pipelines/llvmpipe-mesa-0-2-9.bin")
        );
        assert_ne!(
            cache_file_name_versioned("AMD Radeon RX 580", "radv", "0.2.9"),
            cache_file_name_versioned("AMD Radeon RX 580", "radv", "0.3.0")
        );
    }

    /// Falha de E/S devolve erro, nunca pânico (o chamador segue sem cache).
    #[test]
    fn falha_de_es_devolve_erro_sem_panico() {
        let dir = temporary_dir("io");
        let blocker = dir.join("bloqueio");
        fs::write(&blocker, b"x").expect("arquivo de bloqueio");
        let path = blocker.join("sub").join("cache.bin");
        assert!(matches!(write_blob_atomic(&path, &encode_blob("a", "b", &[1])), Err(PipelineCacheError::Io(_))));
        assert!(matches!(read_blob(&path, "a", "b"), Err(PipelineCacheError::Io(_))));
        remove(&dir);
    }
}
