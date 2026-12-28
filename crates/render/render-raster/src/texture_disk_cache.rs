//! Cache em disco atômico, verificado por BLAKE3 e limitado em tamanho (LRU por mtime)
//! para cadeias de mips prontas para a placa (`HSTC` v1).
//!
//! Suporta cadeias sem compressão (`Rgba8UnormSrgb` / `Rgba8Unorm`) e comprimidas
//! (`Bc7RgbaUnormSrgb` / `Bc7RgbaUnorm` / `Bc5RgUnorm`). Qualquer arquivo cortado, corrompido
//! ou com versão diferente é descartado e devolve `None` para ser regenerado sem erro.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use render_core::blake3_bytes;

use crate::texture_cpu::CpuImage;

/// Magic de 4 bytes do formato de cache em disco.
pub const TEXTURE_CACHE_MAGIC: [u8; 4] = *b"HSTC";
/// Versão do formato. Mudou layout ou regra de mips -> incrementa e invalida caches antigos.
pub const TEXTURE_CACHE_VERSION: u32 = 1;
/// Limite padrão do cache em disco (512 MiB).
pub const TEXTURE_CACHE_DEFAULT_MAX_BYTES: u64 = 512 * 1024 * 1024;
/// Tamanho do cabeçalho fixo: magic(4) + version(4) + format(4) + mip_count(4) + base_w(4) + base_h(4) + blake3(32).
const HEADER_LEN: usize = 56;
/// Tamanho de cada entrada na tabela de mips: w(4) + h(4) + byte_len(4).
const MIP_ENTRY_LEN: usize = 12;
/// Extensão dos arquivos no cache em disco.
const CACHE_EXT: &str = "hstc";
/// Subpasta dentro do diretório base de cache do aplicativo.
const CACHE_DIR_PARTS: [&str; 3] = ["hestia", "render", "textures"];

static PART_COUNTER: AtomicU64 = AtomicU64::new(1);

/// Formato dos bytes armazenados em cada nível de mip.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum CachedTexFormat {
    Rgba8Srgb = 0,
    Rgba8Unorm = 1,
    Bc7Srgb = 2,
    Bc7Unorm = 3,
    Bc5RgUnorm = 4,
}

impl CachedTexFormat {
    fn from_u32(v: u32) -> Option<Self> {
        match v {
            0 => Some(Self::Rgba8Srgb),
            1 => Some(Self::Rgba8Unorm),
            2 => Some(Self::Bc7Srgb),
            3 => Some(Self::Bc7Unorm),
            4 => Some(Self::Bc5RgUnorm),
            _ => None,
        }
    }

    #[must_use]
    pub const fn as_tag(self) -> &'static str {
        match self {
            Self::Rgba8Srgb => "rgba8-srgb",
            Self::Rgba8Unorm => "rgba8-unorm",
            Self::Bc7Srgb => "bc7-srgb",
            Self::Bc7Unorm => "bc7-unorm",
            Self::Bc5RgUnorm => "bc5-rg",
        }
    }
}

/// Um nível de mip bruto em disco.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CachedMipLevel {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

/// Cadeia de mips completa pronta para upload na GPU.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CachedMipChain {
    pub format: CachedTexFormat,
    pub levels: Vec<CachedMipLevel>,
}

impl CachedMipChain {
    /// Converte uma cadeia RGBA8 de CPU para o formato serializável.
    #[must_use]
    pub fn from_rgba_chain(chain: &[CpuImage], srgb: bool) -> Self {
        let format = if srgb {
            CachedTexFormat::Rgba8Srgb
        } else {
            CachedTexFormat::Rgba8Unorm
        };
        let levels = chain
            .iter()
            .map(|img| CachedMipLevel {
                width: img.width,
                height: img.height,
                data: img.rgba.clone(),
            })
            .collect();
        Self { format, levels }
    }

    /// Tenta converter de volta para `Vec<CpuImage>` (somente formatos RGBA8).
    #[must_use]
    pub fn into_rgba_chain(self) -> Option<Vec<CpuImage>> {
        if !matches!(self.format, CachedTexFormat::Rgba8Srgb | CachedTexFormat::Rgba8Unorm) {
            return None;
        }
        let mut out = Vec::with_capacity(self.levels.len());
        for level in self.levels {
            let expected = (level.width as usize)
                .checked_mul(level.height as usize)
                .and_then(|n| n.checked_mul(4))?;
            if level.data.len() != expected {
                return None;
            }
            out.push(CpuImage {
                width: level.width,
                height: level.height,
                rgba: level.data,
            });
        }
        Some(out)
    }

    /// Total de bytes de payload em todos os níveis.
    #[must_use]
    pub fn total_bytes(&self) -> u64 {
        self.levels.iter().map(|l| l.data.len() as u64).sum()
    }
}

/// Pasta padrão do cache de texturas prontas para a placa.
///
/// Respeita `HESTIA_TEXTURE_CACHE_DIR` (testes/configuração) e senão usa o diretório de cache
/// portátil do app (`pipeline_cache::default_app_cache_dir`).
#[must_use]
pub fn default_texture_cache_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("HESTIA_TEXTURE_CACHE_DIR") {
        let p = PathBuf::from(dir);
        if !p.as_os_str().is_empty() {
            return Some(p);
        }
    }
    let mut base = crate::pipeline_cache::default_app_cache_dir()?;
    for part in CACHE_DIR_PARTS {
        base.push(part);
    }
    Some(base)
}

/// Teto em bytes lido de `HESTIA_TEXTURE_CACHE_MAX_MB` ou o padrão de 512 MiB.
#[must_use]
pub fn default_texture_cache_max_bytes() -> u64 {
    std::env::var("HESTIA_TEXTURE_CACHE_MAX_MB")
        .ok()
        .and_then(|v| v.trim().parse::<u64>().ok())
        .filter(|&mb| mb > 0)
        .map_or(TEXTURE_CACHE_DEFAULT_MAX_BYTES, |mb| mb.saturating_mul(1024 * 1024))
}

/// Chave determinística de cache: conteúdo + versão do formato + parâmetros de geração/compressão.
#[must_use]
pub fn texture_cache_key(
    content_key: &str,
    mip_kind_tag: &str,
    max_side: u32,
    format: CachedTexFormat,
) -> String {
    let input = format!(
        "v{TEXTURE_CACHE_VERSION}|{content_key}|{mip_kind_tag}|max={max_side}|fmt={}",
        format.as_tag()
    );
    let hash = blake3_bytes(input.as_bytes());
    let mut hex = String::with_capacity(32);
    for byte in &hash[..16] {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

/// Codifica a cadeia para o formato binário `HSTC` v1.
#[must_use]
pub fn encode_cached_chain(chain: &CachedMipChain) -> Vec<u8> {
    let mip_count = chain.levels.len() as u32;
    let (base_w, base_h) = chain.levels.first().map_or((0, 0), |l| (l.width, l.height));
    let payload_len: usize = chain.levels.iter().map(|l| l.data.len()).sum();
    let mut payload = Vec::with_capacity(payload_len);
    for level in &chain.levels {
        payload.extend_from_slice(&level.data);
    }
    let digest = blake3_bytes(&payload);

    let mut out = Vec::with_capacity(HEADER_LEN + chain.levels.len() * MIP_ENTRY_LEN + payload.len());
    out.extend_from_slice(&TEXTURE_CACHE_MAGIC);
    out.extend_from_slice(&TEXTURE_CACHE_VERSION.to_le_bytes());
    out.extend_from_slice(&(chain.format as u32).to_le_bytes());
    out.extend_from_slice(&mip_count.to_le_bytes());
    out.extend_from_slice(&base_w.to_le_bytes());
    out.extend_from_slice(&base_h.to_le_bytes());
    out.extend_from_slice(&digest);
    for level in &chain.levels {
        out.extend_from_slice(&level.width.to_le_bytes());
        out.extend_from_slice(&level.height.to_le_bytes());
        out.extend_from_slice(&(level.data.len() as u32).to_le_bytes());
    }
    out.extend_from_slice(&payload);
    out
}

/// Decodifica e valida magic, versão, limites e BLAKE3 do payload.
#[must_use]
pub fn decode_cached_chain(bytes: &[u8]) -> Option<CachedMipChain> {
    if bytes.len() < HEADER_LEN {
        return None;
    }
    if bytes[0..4] != TEXTURE_CACHE_MAGIC {
        return None;
    }
    let read_u32 = |off: usize| -> u32 {
        u32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]])
    };
    let version = read_u32(4);
    if version != TEXTURE_CACHE_VERSION {
        return None;
    }
    let format = CachedTexFormat::from_u32(read_u32(8))?;
    let mip_count = read_u32(12) as usize;
    let base_w = read_u32(16);
    let base_h = read_u32(20);
    if mip_count == 0 || mip_count > 20 || base_w == 0 || base_h == 0 {
        return None;
    }
    let mut expected_hash = [0_u8; 32];
    expected_hash.copy_from_slice(&bytes[24..56]);

    let table_len = mip_count.checked_mul(MIP_ENTRY_LEN)?;
    let payload_off = HEADER_LEN.checked_add(table_len)?;
    if bytes.len() < payload_off {
        return None;
    }
    let payload = &bytes[payload_off..];
    if blake3_bytes(payload) != expected_hash {
        return None;
    }

    let mut levels = Vec::with_capacity(mip_count);
    let mut cursor = 0_usize;
    for i in 0..mip_count {
        let entry_off = HEADER_LEN + i * MIP_ENTRY_LEN;
        let w = read_u32(entry_off);
        let h = read_u32(entry_off + 4);
        let byte_len = read_u32(entry_off + 8) as usize;
        if w == 0 || h == 0 {
            return None;
        }
        let end = cursor.checked_add(byte_len)?;
        if end > payload.len() {
            return None;
        }
        levels.push(CachedMipLevel {
            width: w,
            height: h,
            data: payload[cursor..end].to_vec(),
        });
        cursor = end;
    }
    if cursor != payload.len() {
        return None;
    }
    if levels[0].width != base_w || levels[0].height != base_h {
        return None;
    }
    Some(CachedMipChain { format, levels })
}

/// Cache em disco com gravação atômica, validação de integridade e limpeza LRU.
#[derive(Debug, Clone)]
pub struct TextureDiskCache {
    dir: PathBuf,
    max_bytes: u64,
}

impl TextureDiskCache {
    #[must_use]
    pub fn new(dir: PathBuf, max_bytes: u64) -> Self {
        Self { dir, max_bytes }
    }

    #[must_use]
    pub fn default_location() -> Option<Self> {
        let dir = default_texture_cache_dir()?;
        Some(Self::new(dir, default_texture_cache_max_bytes()))
    }

    #[must_use]
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn path_for(&self, key: &str) -> PathBuf {
        self.dir.join(format!("{key}.{CACHE_EXT}"))
    }

    /// Lê uma entrada validada. Se estiver cortada/corrompida, apaga o arquivo e devolve `None`.
    #[must_use]
    pub fn load(&self, key: &str) -> Option<CachedMipChain> {
        let path = self.path_for(key);
        let bytes = fs::read(&path).ok()?;
        match decode_cached_chain(&bytes) {
            Some(chain) => {
                // Atualiza mtime para o LRU (melhor esforço, ignora erro).
                let _ = fs::File::options().write(true).open(&path).and_then(|f| f.set_modified(SystemTime::now()));
                Some(chain)
            }
            None => {
                let _ = fs::remove_file(&path);
                None
            }
        }
    }

    /// Grava atomicamente (`.part` + `rename`) e aciona a limpeza LRU quando passa do limite.
    pub fn store(&self, key: &str, chain: &CachedMipChain) -> std::io::Result<()> {
        if self.max_bytes == 0 {
            return Ok(());
        }
        let encoded = encode_cached_chain(chain);
        if encoded.len() as u64 > self.max_bytes {
            return Ok(());
        }
        fs::create_dir_all(&self.dir)?;
        let dest = self.path_for(key);
        let seq = PART_COUNTER.fetch_add(1, Ordering::Relaxed);
        let part = self.dir.join(format!(".{key}.{}.{seq}.part", std::process::id()));
        let mut file = fs::File::create(&part)?;
        if let Err(err) = file.write_all(&encoded).and_then(|()| file.flush()) {
            drop(file);
            let _ = fs::remove_file(&part);
            return Err(err);
        }
        drop(file);
        #[cfg(windows)]
        let _ = fs::remove_file(&dest);
        if let Err(err) = fs::rename(&part, &dest) {
            let _ = fs::remove_file(&part);
            return Err(err);
        }
        self.evict_if_needed();
        Ok(())
    }

    /// Remove os arquivos mais antigos até o cache ficar abaixo de 85% do limite.
    pub fn evict_if_needed(&self) {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return;
        };
        let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        let mut total = 0_u64;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some(CACHE_EXT) {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if !meta.is_file() {
                continue;
            }
            let len = meta.len();
            let modified = meta.modified().unwrap_or(UNIX_EPOCH);
            total = total.saturating_add(len);
            files.push((path, len, modified));
        }
        if total <= self.max_bytes {
            return;
        }
        let target = (self.max_bytes / 100) * 85;
        files.sort_by_key(|(_, _, mtime)| *mtime);
        for (path, len, _) in files {
            if total <= target {
                break;
            }
            if fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(len);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-tex-cache-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("criar pasta de teste");
        dir
    }

    fn sample_chain() -> CachedMipChain {
        CachedMipChain {
            format: CachedTexFormat::Rgba8Srgb,
            levels: vec![
                CachedMipLevel {
                    width: 2,
                    height: 2,
                    data: vec![1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255],
                },
                CachedMipLevel {
                    width: 1,
                    height: 1,
                    data: vec![5, 6, 7, 255],
                },
            ],
        }
    }

    #[test]
    fn roundtrip_gravacao_atomica_e_leitura() {
        let dir = sample_dir("roundtrip");
        let cache = TextureDiskCache::new(dir.clone(), 1024 * 1024);
        let key = texture_cache_key("abc", "srgb", 4096, CachedTexFormat::Rgba8Srgb);
        let chain = sample_chain();
        cache.store(&key, &chain).expect("store");
        assert_eq!(cache.load(&key), Some(chain));
        let entries: Vec<_> = fs::read_dir(&dir).unwrap().flatten().collect();
        assert_eq!(entries.len(), 1, "nenhum arquivo .part deve sobrar");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn arquivo_cortado_ou_corrompido_e_descartado() {
        let dir = sample_dir("corrupt");
        let cache = TextureDiskCache::new(dir.clone(), 1024 * 1024);
        let key = "deadbeef";
        let path = cache.path_for(key);

        let encoded = encode_cached_chain(&sample_chain());
        fs::write(&path, &encoded[..encoded.len() - 3]).unwrap();
        assert!(cache.load(key).is_none());
        assert!(!path.exists(), "arquivo cortado deve ser removido");

        let mut flipped = encoded;
        *flipped.last_mut().unwrap() ^= 0xFF;
        fs::write(&path, &flipped).unwrap();
        assert!(cache.load(key).is_none());
        assert!(!path.exists(), "arquivo corrompido deve ser removido");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn limpeza_lru_remove_os_mais_antigos() {
        let dir = sample_dir("lru");
        let chain = sample_chain();
        let entry_size = encode_cached_chain(&chain).len() as u64;
        // Cabe ~2 entradas confortavelmente; a 3ª dispara limpeza.
        let cache = TextureDiskCache::new(dir.clone(), entry_size * 2 + 10);

        cache.store("k1", &chain).unwrap();
        let f1 = cache.path_for("k1");
        fs::File::options()
            .write(true)
            .open(&f1)
            .unwrap()
            .set_modified(UNIX_EPOCH + std::time::Duration::from_secs(10))
            .unwrap();

        cache.store("k2", &chain).unwrap();
        let f2 = cache.path_for("k2");
        fs::File::options()
            .write(true)
            .open(&f2)
            .unwrap()
            .set_modified(UNIX_EPOCH + std::time::Duration::from_secs(20))
            .unwrap();

        cache.store("k3", &chain).unwrap();
        assert!(!f1.exists(), "entrada mais antiga (k1) deve ser removida");
        assert!(cache.path_for("k3").exists(), "entrada mais nova (k3) deve permanecer");
        let _ = fs::remove_dir_all(&dir);
    }
}
