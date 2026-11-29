//! Cache em disco de esferas PBR renderizadas em estúdio (`G-materiais-vivo`).
//!
//! Armazena PNGs pequenos (96 px para grades e 256 px para editor) em
//! `<app_data_dir>/cache/material-spheres/<hash>_<size>.png`, evitando re-renderizar o mesmo
//! material entre sessões. Nunca aceita caminhos arbitrários: `hash` precisa ter 8..=64 caracteres
//! ASCII hex/seguros e `size` é restrito a `96 | 256`.

use std::path::{Path, PathBuf};

use base64::Engine as _;
use tauri::Manager;

/// Subdiretório relativo a `app_data_dir()`.
const CACHE_SUBDIR: &str = "cache/material-spheres";
/// Limite defensivo por esfera PNG (2 MiB — esferas 256×256 ocupam ~30–120 KiB).
const MAX_SPHERE_BYTES: usize = 2 * 1024 * 1024;

#[must_use]
pub fn valid_sphere_hash(hash: &str) -> bool {
    (8..=64).contains(&hash.len()) && hash.bytes().all(|b| b.is_ascii_hexdigit() || b == b'_' || b == b'-')
}

#[must_use]
pub fn valid_sphere_size(size: u32) -> bool {
    size == 96 || size == 256
}

pub fn sphere_file_path(dir: &Path, hash: &str, size: u32) -> Result<PathBuf, String> {
    if !valid_sphere_hash(hash) {
        return Err("hash de esfera inválido".to_owned());
    }
    if !valid_sphere_size(size) {
        return Err("tamanho de esfera permitido: 96 ou 256".to_owned());
    }
    Ok(dir.join(format!("{hash}_{size}.png")))
}

pub fn read_sphere_base64(dir: &Path, hash: &str, size: u32) -> Result<Option<String>, String> {
    let path = sphere_file_path(dir, hash, size)?;
    match std::fs::read(&path) {
        Ok(bytes) if bytes.len() <= MAX_SPHERE_BYTES => {
            Ok(Some(base64::engine::general_purpose::STANDARD.encode(bytes)))
        }
        Ok(_) => Err("esfera em cache excede o limite".to_owned()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("falha ao ler cache de esfera: {err}")),
    }
}

pub fn write_sphere_base64(dir: &Path, hash: &str, size: u32, data_base64: &str) -> Result<bool, String> {
    let path = sphere_file_path(dir, hash, size)?;
    let clean = data_base64
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(data_base64)
        .trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(clean)
        .map_err(|e| format!("base64 da esfera inválido: {e}"))?;
    if bytes.is_empty() || bytes.len() > MAX_SPHERE_BYTES {
        return Err("tamanho da esfera fora do permitido".to_owned());
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("criar diretório de cache: {e}"))?;
    let part = path.with_extension("png.part");
    std::fs::write(&part, &bytes).map_err(|e| format!("gravar arquivo temporário: {e}"))?;
    std::fs::rename(&part, &path).map_err(|e| format!("mover esfera para cache: {e}"))?;
    Ok(true)
}

fn cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|base| base.join(CACHE_SUBDIR))
        .map_err(|e| format!("app_data_dir indisponível: {e}"))
}

#[tauri::command]
pub fn render_sphere_cache_get(app: tauri::AppHandle, hash: String, size: u32) -> Result<Option<String>, String> {
    let dir = cache_dir(&app)?;
    read_sphere_base64(&dir, &hash, size)
}

#[tauri::command]
pub fn render_sphere_cache_put(
    app: tauri::AppHandle,
    hash: String,
    size: u32,
    data_base64: String,
) -> Result<bool, String> {
    let dir = cache_dir(&app)?;
    write_sphere_base64(&dir, &hash, size, &data_base64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_e_validacao_cache_esfera() {
        let dir = std::env::temp_dir().join(format!("hestia_tauri_sphere_cache_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(sphere_file_path(&dir, "../evil", 96).is_err());
        assert!(sphere_file_path(&dir, "0123abcd", 128).is_err());

        assert_eq!(read_sphere_base64(&dir, "0123abcd", 96).unwrap(), None);
        let b64 = base64::engine::general_purpose::STANDARD.encode(b"\x89PNG\r\n\x1a\nTEST");
        assert!(write_sphere_base64(&dir, "0123abcd", 96, &b64).unwrap());
        assert_eq!(read_sphere_base64(&dir, "0123abcd", 96).unwrap(), Some(b64));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
