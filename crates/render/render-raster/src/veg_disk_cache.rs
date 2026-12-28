//! Cache em disco atômico para malhas geradas de espécies de vegetação (`HSVG` v1, Bloco 3).
//!
//! Cada espécie + LOD é gravada uma única vez em disco com chave BLAKE3 derivada de:
//! `species_id`, `lod`, `content_hash` e `generator_version`.
//! Qualquer arquivo ausente, truncado, de versão antiga ou com hash corrompido devolve `None`
//! para disparar regeneração automática sem erro.

#[cfg(not(target_arch = "wasm32"))]
use std::fs;
#[cfg(not(target_arch = "wasm32"))]
use std::io::Write;
use std::path::{Path, PathBuf};
#[cfg(not(target_arch = "wasm32"))]
use std::sync::atomic::{AtomicU64, Ordering};

use render_core::blake3_bytes;

/// Magic de 4 bytes do cache de vegetação em disco.
pub const VEG_CACHE_MAGIC: [u8; 4] = *b"HSVG";
/// Versão do layout binário. Mudar layout invalida automaticamente caches antigos.
pub const VEG_CACHE_VERSION: u32 = 1;
/// Cabeçalho fixo: magic(4) + version(4) + blake3(32) + vcount(4) + icount(4) + flags(4) = 52 bytes.
const HEADER_LEN: usize = 52;
const FLAG_HAS_NORMALS: u32 = 1;
const FLAG_HAS_UVS: u32 = 1 << 1;
const FLAG_HAS_WIND: u32 = 1 << 2;
#[cfg(not(target_arch = "wasm32"))]
const CACHE_EXT: &str = "hsvg";
const CACHE_DIR_PARTS: [&str; 3] = ["hestia", "render", "vegetation"];

#[cfg(not(target_arch = "wasm32"))]
static PART_COUNTER: AtomicU64 = AtomicU64::new(1);

/// Malha de vegetação armazenada no cache em disco.
#[derive(Debug, Clone, PartialEq)]
pub struct CachedVegMesh {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub wind_weights: Vec<f32>,
    pub indices: Vec<u32>,
}

/// Chave determinística para uma espécie + LOD + conteúdo + versão do gerador.
#[must_use]
pub fn veg_cache_key(species_id: &str, lod: u8, content_hash: &str, generator_version: &str) -> String {
    let mut material = Vec::with_capacity(species_id.len() + content_hash.len() + generator_version.len() + 32);
    material.extend_from_slice(b"HSVG-KEY-1\0");
    material.extend_from_slice(species_id.as_bytes());
    material.push(0);
    material.push(lod);
    material.push(0);
    material.extend_from_slice(content_hash.as_bytes());
    material.push(0);
    material.extend_from_slice(generator_version.as_bytes());
    render_core::blake3_hex(&material)
}

/// Serializa uma malha no formato `HSVG` v1 com checksum BLAKE3 do corpo.
#[must_use]
pub fn encode_veg_mesh(mesh: &CachedVegMesh) -> Vec<u8> {
    let vcount = (mesh.positions.len() / 3) as u32;
    let icount = mesh.indices.len() as u32;
    let has_normals = mesh.normals.len() == mesh.positions.len();
    let has_uvs = mesh.uvs.len() == (vcount as usize) * 2;
    let has_wind = mesh.wind_weights.len() == (vcount as usize) * 4;
    let mut flags = 0_u32;
    if has_normals {
        flags |= FLAG_HAS_NORMALS;
    }
    if has_uvs {
        flags |= FLAG_HAS_UVS;
    }
    if has_wind {
        flags |= FLAG_HAS_WIND;
    }

    let payload_bytes = (mesh.positions.len()
        + if has_normals { mesh.normals.len() } else { 0 }
        + if has_uvs { mesh.uvs.len() } else { 0 }
        + if has_wind { mesh.wind_weights.len() } else { 0 }
        + mesh.indices.len())
        * 4;
    let mut payload = Vec::with_capacity(payload_bytes);
    for &v in &mesh.positions {
        payload.extend_from_slice(&v.to_le_bytes());
    }
    if has_normals {
        for &v in &mesh.normals {
            payload.extend_from_slice(&v.to_le_bytes());
        }
    }
    if has_uvs {
        for &v in &mesh.uvs {
            payload.extend_from_slice(&v.to_le_bytes());
        }
    }
    if has_wind {
        for &v in &mesh.wind_weights {
            payload.extend_from_slice(&v.to_le_bytes());
        }
    }
    for &i in &mesh.indices {
        payload.extend_from_slice(&i.to_le_bytes());
    }

    let hash = blake3_bytes(&payload);
    let mut out = Vec::with_capacity(HEADER_LEN + payload.len());
    out.extend_from_slice(&VEG_CACHE_MAGIC);
    out.extend_from_slice(&VEG_CACHE_VERSION.to_le_bytes());
    out.extend_from_slice(&hash);
    out.extend_from_slice(&vcount.to_le_bytes());
    out.extend_from_slice(&icount.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&payload);
    out
}

/// Decodifica e valida um arquivo `HSVG` v1; qualquer divergência devolve `None`.
#[must_use]
pub fn decode_veg_mesh(bytes: &[u8]) -> Option<CachedVegMesh> {
    if bytes.len() < HEADER_LEN || bytes[..4] != VEG_CACHE_MAGIC {
        return None;
    }
    let read_u32 = |off: usize| -> u32 { u32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]]) };
    if read_u32(4) != VEG_CACHE_VERSION {
        return None;
    }
    let expected_hash = &bytes[8..40];
    let vcount = read_u32(40) as usize;
    let icount = read_u32(44) as usize;
    let flags = read_u32(48);
    let payload = &bytes[HEADER_LEN..];

    let has_normals = (flags & FLAG_HAS_NORMALS) != 0;
    let has_uvs = (flags & FLAG_HAS_UVS) != 0;
    let has_wind = (flags & FLAG_HAS_WIND) != 0;

    let pos_len = vcount.checked_mul(3)?;
    let nrm_len = if has_normals { pos_len } else { 0 };
    let uv_len = if has_uvs { vcount.checked_mul(2)? } else { 0 };
    let wind_len = if has_wind { vcount.checked_mul(4)? } else { 0 };
    let expected_bytes = pos_len
        .checked_add(nrm_len)?
        .checked_add(uv_len)?
        .checked_add(wind_len)?
        .checked_add(icount)?
        .checked_mul(4)?;
    if payload.len() != expected_bytes {
        return None;
    }
    if blake3_bytes(payload) != expected_hash {
        return None;
    }

    let mut cur = 0_usize;
    let mut read_f32s = |count: usize| -> Vec<f32> {
        let mut out = Vec::with_capacity(count);
        for _ in 0..count {
            let v = f32::from_le_bytes([payload[cur], payload[cur + 1], payload[cur + 2], payload[cur + 3]]);
            out.push(v);
            cur += 4;
        }
        out
    };
    let positions = read_f32s(pos_len);
    let normals = read_f32s(nrm_len);
    let uvs = read_f32s(uv_len);
    let wind_weights = read_f32s(wind_len);
    let mut indices = Vec::with_capacity(icount);
    for _ in 0..icount {
        let idx = u32::from_le_bytes([payload[cur], payload[cur + 1], payload[cur + 2], payload[cur + 3]]);
        if (idx as usize) >= vcount {
            return None;
        }
        indices.push(idx);
        cur += 4;
    }

    Some(CachedVegMesh {
        positions,
        normals,
        uvs,
        wind_weights,
        indices,
    })
}

/// Cache em disco `HSVG` v1 (no-op em `wasm32`).
#[derive(Debug, Clone)]
pub struct VegDiskCache {
    dir: PathBuf,
}

impl VegDiskCache {
    #[must_use]
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// Pasta padrão de cache de vegetação respeitando as convenções de cada sistema.
    #[must_use]
    pub fn default_location() -> Option<Self> {
        let base = if let Some(xdg) = std::env::var_os("XDG_CACHE_HOME").filter(|v| !v.is_empty()) {
            PathBuf::from(xdg)
        } else if let Some(local) = std::env::var_os("LOCALAPPDATA").filter(|v| !v.is_empty()) {
            PathBuf::from(local)
        } else {
            let home = std::env::var_os("HOME").filter(|v| !v.is_empty())?;
            PathBuf::from(home).join(".cache")
        };
        let mut dir = base;
        for part in CACHE_DIR_PARTS {
            dir.push(part);
        }
        Some(Self { dir })
    }

    #[must_use]
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn path_for(&self, key: &str) -> PathBuf {
        self.dir.join(format!("{key}.{CACHE_EXT}"))
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[must_use]
    pub fn load(&self, key: &str) -> Option<CachedVegMesh> {
        let path = self.path_for(key);
        let bytes = fs::read(&path).ok()?;
        let decoded = decode_veg_mesh(&bytes);
        if decoded.is_none() {
            let _ = fs::remove_file(&path);
        }
        decoded
    }

    #[cfg(target_arch = "wasm32")]
    #[must_use]
    pub fn load(&self, _key: &str) -> Option<CachedVegMesh> {
        None
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn store(&self, key: &str, mesh: &CachedVegMesh) -> std::io::Result<()> {
        fs::create_dir_all(&self.dir)?;
        let dest = self.path_for(key);
        let n = PART_COUNTER.fetch_add(1, Ordering::Relaxed);
        let part = self.dir.join(format!("{key}.{}.{n}.part", std::process::id()));
        let encoded = encode_veg_mesh(mesh);
        let mut file = fs::File::create(&part)?;
        file.write_all(&encoded)?;
        file.flush()?;
        drop(file);
        #[cfg(windows)]
        let _ = fs::remove_file(&dest);
        if let Err(err) = fs::rename(&part, &dest) {
            let _ = fs::remove_file(&part);
            return Err(err);
        }
        Ok(())
    }

    #[cfg(target_arch = "wasm32")]
    pub fn store(&self, _key: &str, _mesh: &CachedVegMesh) -> std::io::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_mesh() -> CachedVegMesh {
        CachedVegMesh {
            positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.5],
            normals: vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0],
            uvs: vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0],
            wind_weights: vec![0.0, 0.0, 0.0, 0.0, 0.5, 0.2, 0.1, 0.5, 1.0, 0.5, 0.8, 1.0],
            indices: vec![0, 1, 2],
        }
    }

    #[test]
    fn chave_muda_com_especie_lod_conteudo_ou_versao_do_gerador() {
        let k0 = veg_cache_key("ipe_amarelo", 0, "abc", "v1");
        assert_eq!(k0, veg_cache_key("ipe_amarelo", 0, "abc", "v1"));
        assert_ne!(k0, veg_cache_key("mangueira", 0, "abc", "v1"));
        assert_ne!(k0, veg_cache_key("ipe_amarelo", 1, "abc", "v1"));
        assert_ne!(k0, veg_cache_key("ipe_amarelo", 0, "def", "v1"));
        assert_ne!(k0, veg_cache_key("ipe_amarelo", 0, "abc", "v2"));
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn ida_e_volta_em_disco_e_recuperacao_automatica_em_arquivo_corrompido() {
        let dir = std::env::temp_dir().join(format!("hestia-veg-cache-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let cache = VegDiskCache::new(dir.clone());
        let key = veg_cache_key("oiti", 0, "hash123", "gen-1");
        assert!(cache.load(&key).is_none());

        let mesh = sample_mesh();
        cache.store(&key, &mesh).expect("gravar hsvg");
        assert_eq!(cache.load(&key).as_ref(), Some(&mesh));

        // Corrompe 1 byte no payload: deve retornar None e remover o arquivo quebrado.
        let path = cache.path_for(&key);
        let mut raw = fs::read(&path).expect("ler");
        let last = raw.len() - 1;
        raw[last] ^= 0xff;
        fs::write(&path, &raw).expect("corromper");
        assert!(cache.load(&key).is_none());
        assert!(!path.exists(), "arquivo corrompido deve ser limpo");

        // Arquivo truncado também deve devolver None.
        assert!(decode_veg_mesh(&raw[..10]).is_none());

        let _ = fs::remove_dir_all(&dir);
    }
}
