//! Cache em disco do mapa de nuvens assado (`radiance`, `transmittance` e `shadow`).
//!
//! Os mapas do cache de captura (`1024×1024` `Rgba32Float` × 2 + sombra `256×256` `Rgba32Float`,
//! ~33 MiB por chave) custam ~5,4–5,8 s de GPU numa geração fria e são compartilhados entre todos
//! os níveis de qualidade da captura (`Rascunho`, `Boa`, `Alta`, `Máxima`) e entre sessões/projetos
//! que usem os mesmos parâmetros solares, vento, cobertura, resolução e máscara de visibilidade.
//!
//! Regras:
//! - Gravação atômica (`.part` + `rename`) em `$XDG_CACHE_HOME/hestia/render/cloud-cache/`
//!   (ou `~/.cache/hestia/render/cloud-cache/`).
//! - Desligável por ambiente (`HESTIA_CLOUD_DISK_CACHE=0`) para medições a frio.
//! - Falha de E/S ou arquivo inválido nunca derruba: devolve `None` e a GPU gera normalmente.
//! - Limite LRU de [`MAX_CACHE_ENTRIES`] arquivos para conter o uso de disco.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::clouds_cache::{CloudCacheFeatures, CloudCacheKey};

/// Versão do formato do arquivo de cache de nuvens em disco.
pub const CACHE_VERSION: u32 = 1;
/// Assinatura de 8 bytes do cabeçalho (`HESTCC01`).
pub const CACHE_MAGIC: [u8; 8] = *b"HESTCC01";
/// Tamanho fixo do cabeçalho binário (bytes).
pub const HEADER_LEN: usize = 64;
/// Subpasta de cache relativa à base (`$XDG_CACHE_HOME` ou `~/.cache`).
pub const CACHE_DIR_PARTS: [&str; 3] = ["hestia", "render", "cloud-cache"];
/// Sufixo temporário da gravação atômica.
pub const PART_SUFFIX: &str = ".part";
/// Máximo de entradas mantidas simultaneamente em disco (~33 MiB cada ≈ 264 MiB no teto).
pub const MAX_CACHE_ENTRIES: usize = 8;

/// Código dos shaders das nuvens: mudou qualquer linha ⇒ hash muda e o cache antigo é ignorado.
const CLOUDS_WGSL_SOURCE: &str = include_str!("shaders/clouds.wgsl");
const CLOUDS_LAYERS_WGSL_SOURCE: &str = include_str!("shaders/clouds_layers.wgsl");

const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

fn fnv_push(hash: &mut u64, bytes: &[u8]) {
    for byte in bytes {
        *hash = (*hash ^ u64::from(*byte)).wrapping_mul(FNV_PRIME);
    }
}

/// Hash FNV-1a do conteúdo de `clouds.wgsl` e `clouds_layers.wgsl`.
#[must_use]
pub fn shader_hash() -> u64 {
    let mut hash = FNV_OFFSET;
    fnv_push(&mut hash, CLOUDS_WGSL_SOURCE.as_bytes());
    fnv_push(&mut hash, &[0xff]);
    fnv_push(&mut hash, CLOUDS_LAYERS_WGSL_SOURCE.as_bytes());
    hash
}

/// Hash FNV-1a da máscara de blocos visíveis (ou `0` quando todos os blocos usam marcha cheia).
#[must_use]
pub fn visible_mask_hash(mask: Option<&[bool]>) -> u64 {
    let Some(mask) = mask else {
        return 0;
    };
    let mut hash = FNV_OFFSET;
    fnv_push(&mut hash, &(mask.len() as u64).to_le_bytes());
    for &b in mask {
        fnv_push(&mut hash, &[u8::from(b)]);
    }
    hash
}

/// Hash FNV-1a do payload bruto (radiância + transmitância + sombra).
#[must_use]
pub fn payload_hash(radiance: &[u8], transmittance: &[u8], shadow: &[u8]) -> u64 {
    let mut hash = FNV_OFFSET;
    fnv_push(&mut hash, radiance);
    fnv_push(&mut hash, transmittance);
    fnv_push(&mut hash, shadow);
    hash
}

/// Indica se o cache de nuvens em disco está habilitado (`HESTIA_CLOUD_DISK_CACHE=0` desliga).
#[must_use]
pub fn disk_cache_enabled() -> bool {
    !matches!(std::env::var("HESTIA_CLOUD_DISK_CACHE").as_deref(), Ok("0" | "false" | "off" | "no"))
}

/// Pasta padrão de cache (`$XDG_CACHE_HOME/hestia/render/cloud-cache` ou `~/.cache/...`).
#[must_use]
pub fn default_cache_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CACHE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").filter(|v| !v.is_empty()).map(|h| PathBuf::from(h).join(".cache")))?;
    let mut dir = base;
    for part in CACHE_DIR_PARTS {
        dir.push(part);
    }
    Some(dir)
}

/// Identidade completa de uma entrada de cache de nuvens em disco.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CloudCacheDiskId {
    pub key: CloudCacheKey,
    pub cache_width: u32,
    pub cache_height: u32,
    pub shadow_size: u32,
    pub accum_samples: u32,
    pub features: CloudCacheFeatures,
    pub visible_hash: u64,
    pub shader_hash: u64,
}

impl CloudCacheDiskId {
    /// Constrói a identidade com o hash atual do shader.
    #[must_use]
    pub fn new(
        key: CloudCacheKey,
        cache_width: u32,
        cache_height: u32,
        shadow_size: u32,
        accum_samples: u32,
        features: CloudCacheFeatures,
        visible_hash: u64,
    ) -> Self {
        Self {
            key,
            cache_width,
            cache_height,
            shadow_size,
            accum_samples,
            features,
            visible_hash,
            shader_hash: shader_hash(),
        }
    }

    /// Nome determinístico do arquivo dentro da pasta de cache.
    #[must_use]
    pub fn file_name(&self) -> String {
        let mut h = FNV_OFFSET;
        fnv_push(&mut h, &self.key.value().to_le_bytes());
        fnv_push(&mut h, &self.cache_width.to_le_bytes());
        fnv_push(&mut h, &self.cache_height.to_le_bytes());
        fnv_push(&mut h, &self.shadow_size.to_le_bytes());
        fnv_push(&mut h, &self.accum_samples.to_le_bytes());
        let flags = u32::from(self.features.radiance) | (u32::from(self.features.shadow) << 1);
        fnv_push(&mut h, &flags.to_le_bytes());
        fnv_push(&mut h, &self.visible_hash.to_le_bytes());
        fnv_push(&mut h, &self.shader_hash.to_le_bytes());
        format!("cc-{h:016x}.bin")
    }

    /// Tamanhos esperados em bytes para `(radiância, transmitância, sombra)` em `Rgba32Float`.
    #[must_use]
    pub fn expected_sizes(&self) -> (usize, usize, usize) {
        let rad = (self.cache_width as usize)
            .saturating_mul(self.cache_height as usize)
            .saturating_mul(16);
        let sh = (self.shadow_size as usize)
            .saturating_mul(self.shadow_size as usize)
            .saturating_mul(16);
        (rad, rad, sh)
    }
}

/// Bytes crus (`Rgba32Float`) das três texturas do cache de nuvens.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CloudCacheDiskPayload {
    pub radiance: Vec<u8>,
    pub transmittance: Vec<u8>,
    pub shadow: Vec<u8>,
}

fn encode_header(id: &CloudCacheDiskId, p_hash: u64) -> [u8; HEADER_LEN] {
    let mut hdr = [0u8; HEADER_LEN];
    let flags = u32::from(id.features.radiance) | (u32::from(id.features.shadow) << 1);
    hdr[0..8].copy_from_slice(&CACHE_MAGIC);
    hdr[8..12].copy_from_slice(&CACHE_VERSION.to_le_bytes());
    hdr[12..16].copy_from_slice(&id.cache_width.to_le_bytes());
    hdr[16..20].copy_from_slice(&id.cache_height.to_le_bytes());
    hdr[20..24].copy_from_slice(&id.shadow_size.to_le_bytes());
    hdr[24..28].copy_from_slice(&id.accum_samples.to_le_bytes());
    hdr[28..32].copy_from_slice(&flags.to_le_bytes());
    hdr[32..40].copy_from_slice(&id.key.value().to_le_bytes());
    hdr[40..48].copy_from_slice(&id.visible_hash.to_le_bytes());
    hdr[48..56].copy_from_slice(&id.shader_hash.to_le_bytes());
    hdr[56..64].copy_from_slice(&p_hash.to_le_bytes());
    hdr
}

fn header_matches(bytes: &[u8], id: &CloudCacheDiskId) -> Option<u64> {
    if bytes.len() < HEADER_LEN {
        return None;
    }
    if bytes[0..8] != CACHE_MAGIC {
        return None;
    }
    let version = u32::from_le_bytes(bytes[8..12].try_into().ok()?);
    let cw = u32::from_le_bytes(bytes[12..16].try_into().ok()?);
    let ch = u32::from_le_bytes(bytes[16..20].try_into().ok()?);
    let ss = u32::from_le_bytes(bytes[20..24].try_into().ok()?);
    let acc = u32::from_le_bytes(bytes[24..28].try_into().ok()?);
    let flags = u32::from_le_bytes(bytes[28..32].try_into().ok()?);
    let key = u64::from_le_bytes(bytes[32..40].try_into().ok()?);
    let vis = u64::from_le_bytes(bytes[40..48].try_into().ok()?);
    let shd = u64::from_le_bytes(bytes[48..56].try_into().ok()?);
    let p_hash = u64::from_le_bytes(bytes[56..64].try_into().ok()?);
    let expected_flags = u32::from(id.features.radiance) | (u32::from(id.features.shadow) << 1);
    if version != CACHE_VERSION
        || cw != id.cache_width
        || ch != id.cache_height
        || ss != id.shadow_size
        || acc != id.accum_samples
        || flags != expected_flags
        || key != id.key.value()
        || vis != id.visible_hash
        || shd != id.shader_hash
    {
        return None;
    }
    Some(p_hash)
}

/// Carrega a entrada do cache em disco, validando cabeçalho, dimensões e hash do payload.
#[must_use]
pub fn load_from_dir(dir: &Path, id: &CloudCacheDiskId) -> Option<CloudCacheDiskPayload> {
    let path = dir.join(id.file_name());
    let bytes = fs::read(&path).ok()?;
    let expected_payload_hash = header_matches(&bytes, id)?;
    let (rad_len, tr_len, sh_len) = id.expected_sizes();
    let total = HEADER_LEN.checked_add(rad_len)?.checked_add(tr_len)?.checked_add(sh_len)?;
    if bytes.len() != total {
        return None;
    }
    let rad_end = HEADER_LEN + rad_len;
    let tr_end = rad_end + tr_len;
    let rad = &bytes[HEADER_LEN..rad_end];
    let tr = &bytes[rad_end..tr_end];
    let sh = &bytes[tr_end..total];
    if payload_hash(rad, tr, sh) != expected_payload_hash {
        return None;
    }
    // Atualiza mtime para manter LRU simples (melhor esforço).
    let _ = fs::OpenOptions::new().write(true).open(&path).and_then(|f| f.set_len(total as u64));
    Some(CloudCacheDiskPayload {
        radiance: rad.to_vec(),
        transmittance: tr.to_vec(),
        shadow: sh.to_vec(),
    })
}

/// Grava a entrada atomicamente (`.part` + `rename`) e aplica poda LRU (`max_entries`).
pub fn save_to_dir(dir: &Path, id: &CloudCacheDiskId, payload: &CloudCacheDiskPayload, max_entries: usize) -> Result<PathBuf, String> {
    let (rad_len, tr_len, sh_len) = id.expected_sizes();
    if payload.radiance.len() != rad_len || payload.transmittance.len() != tr_len || payload.shadow.len() != sh_len {
        return Err("tamanho do payload do cache de nuvens divergente".to_owned());
    }
    fs::create_dir_all(dir).map_err(|e| format!("criar pasta de cache de nuvens: {e}"))?;
    let p_hash = payload_hash(&payload.radiance, &payload.transmittance, &payload.shadow);
    let hdr = encode_header(id, p_hash);
    let final_path = dir.join(id.file_name());
    let part_path = dir.join(format!("{}-{}{PART_SUFFIX}", id.file_name(), std::process::id()));
    let write_res = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&part_path)?;
        f.write_all(&hdr)?;
        f.write_all(&payload.radiance)?;
        f.write_all(&payload.transmittance)?;
        f.write_all(&payload.shadow)?;
        f.flush()?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&part_path);
        return Err(format!("gravar cache de nuvens: {err}"));
    }
    if let Err(err) = fs::rename(&part_path, &final_path) {
        let _ = fs::remove_file(&part_path);
        return Err(format!("renomear cache de nuvens: {err}"));
    }
    evict_lru(dir, max_entries.max(1));
    Ok(final_path)
}

/// Remove os arquivos `cc-*.bin` mais antigos acima de `max_entries`.
pub fn evict_lru(dir: &Path, max_entries: usize) {
    let Ok(read) = fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<(SystemTime, PathBuf)> = read
        .filter_map(Result::ok)
        .filter_map(|e| {
            let name = e.file_name();
            let s = name.to_str()?;
            if !s.starts_with("cc-") || !s.ends_with(".bin") {
                return None;
            }
            let modified = e.metadata().ok()?.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            Some((modified, e.path()))
        })
        .collect();
    if entries.len() <= max_entries {
        return;
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));
    let remove_count = entries.len() - max_entries;
    for (_, path) in entries.into_iter().take(remove_count) {
        let _ = fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let d = std::env::temp_dir().join(format!("hestia-cloud-cache-test-{tag}-{}-{nanos}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn sample_id(key: u64, vis: u64) -> CloudCacheDiskId {
        CloudCacheDiskId::new(CloudCacheKey::from_raw(key), 4, 4, 2, 4, CloudCacheFeatures::ALL, vis)
    }

    fn sample_payload(seed: u8) -> CloudCacheDiskPayload {
        CloudCacheDiskPayload {
            radiance: (0..4 * 4 * 16).map(|i| seed.wrapping_add(i as u8)).collect(),
            transmittance: (0..4 * 4 * 16).map(|i| seed.wrapping_add((i * 3) as u8)).collect(),
            shadow: (0..2 * 2 * 16).map(|i| seed.wrapping_add((i * 5) as u8)).collect(),
        }
    }

    #[test]
    fn ida_e_volta_do_cache_em_disco_e_exata() {
        let dir = temp_dir("roundtrip");
        let id = sample_id(0x1234_5678, 0xaa);
        let payload = sample_payload(7);
        save_to_dir(&dir, &id, &payload, MAX_CACHE_ENTRIES).unwrap();
        let loaded = load_from_dir(&dir, &id).expect("deve carregar o cache salvo");
        assert_eq!(loaded, payload);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn arquivo_corrompido_ou_truncado_retorna_none() {
        let dir = temp_dir("corrupt");
        let id = sample_id(0x9999, 0);
        let payload = sample_payload(3);
        let path = save_to_dir(&dir, &id, &payload, MAX_CACHE_ENTRIES).unwrap();
        let mut bytes = fs::read(&path).unwrap();
        bytes[HEADER_LEN + 5] ^= 0xff;
        fs::write(&path, &bytes).unwrap();
        assert!(load_from_dir(&dir, &id).is_none());
        bytes.truncate(HEADER_LEN + 10);
        fs::write(&path, &bytes).unwrap();
        assert!(load_from_dir(&dir, &id).is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn chave_e_mascara_de_visibilidade_diferenciam_entradas() {
        let dir = temp_dir("keys");
        let id_a = sample_id(1, 0);
        let id_b = sample_id(2, 0);
        let id_c = sample_id(1, visible_mask_hash(Some(&[true, false, true])));
        save_to_dir(&dir, &id_a, &sample_payload(1), MAX_CACHE_ENTRIES).unwrap();
        assert!(load_from_dir(&dir, &id_a).is_some());
        assert!(load_from_dir(&dir, &id_b).is_none());
        assert!(load_from_dir(&dir, &id_c).is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn poda_lru_respeita_limite_maximo_de_arquivos() {
        let dir = temp_dir("lru");
        for i in 0..5_u64 {
            let id = sample_id(i + 1, 0);
            save_to_dir(&dir, &id, &sample_payload(i as u8), 3).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        let count = fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_str().is_some_and(|s| s.starts_with("cc-") && s.ends_with(".bin")))
            .count();
        assert_eq!(count, 3);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn shader_hash_inclui_clouds_layers_wgsl() {
        let mut only_clouds = FNV_OFFSET;
        fnv_push(&mut only_clouds, CLOUDS_WGSL_SOURCE.as_bytes());
        assert_ne!(shader_hash(), only_clouds);
        assert_eq!(shader_hash(), shader_hash());
    }
}
