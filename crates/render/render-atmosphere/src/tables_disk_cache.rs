//! Cache em disco das tabelas físicas da CPU da atmosfera (`bruneton_cpu` e `multiplo`).
//!
//! As tabelas são puramente constantes (dependem só dos parâmetros físicos e das dimensões de grade)
//! e custam ~2,15 s numa thread (ou ~0,4 s em paralelo) na abertura. Em disco ocupam ~5,7 MiB e
//! carregam em poucos milissegundos.
//!
//! Regras:
//! - Gravação atômica (`.part` + `rename`) em `$XDG_CACHE_HOME/hestia/render/atmosphere-tables/`
//!   (ou `~/.cache/hestia/render/atmosphere-tables/`).
//! - Desligável por ambiente (`HESTIA_ATMOS_DISK_CACHE=0`) para medições a frio.
//! - Valida assinatura, versão, hash das constantes físicas e de grade, tamanho exato e finitude.
//! - Qualquer erro de E/S ou arquivo inválido devolve `None` e a CPU recalcula normalmente.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Assinatura de 8 bytes do cabeçalho (`HESTAT01`).
const MAGIC: [u8; 8] = *b"HESTAT01";
/// Versão do formato binário.
const VERSION: u32 = 1;
/// Subpasta de cache relativa à base (`$XDG_CACHE_HOME` ou `~/.cache`).
const CACHE_DIR_PARTS: [&str; 3] = ["hestia", "render", "atmosphere-tables"];
/// Cabeçalho: magic (8) + versão (4) + hash de constantes (8) + hash de payload (8) + len (8).
const HEADER_LEN: usize = 36;

const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

fn fnv_bytes(h: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *h = (*h ^ u64::from(b)).wrapping_mul(FNV_PRIME);
    }
}

fn payload_hash(payload: &[u8]) -> u64 {
    let mut h = FNV_OFFSET;
    fnv_bytes(&mut h, payload);
    h
}

/// Indica se o cache em disco das tabelas da atmosfera está habilitado.
#[must_use]
pub fn disk_cache_enabled() -> bool {
    !matches!(std::env::var("HESTIA_ATMOS_DISK_CACHE").as_deref(), Ok("0" | "false" | "off" | "no"))
}

/// Pasta padrão de cache (`$XDG_CACHE_HOME/hestia/render/atmosphere-tables` ou `~/.cache/...`).
#[must_use]
pub fn default_cache_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CACHE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").filter(|v| !v.is_empty()).map(|h| PathBuf::from(h).join(".cache")))
        .unwrap_or_else(|| std::env::temp_dir().join("hestia-cache"));
    let mut dir = base;
    for part in CACHE_DIR_PARTS {
        dir.push(part);
    }
    Some(dir)
}

/// Lê e valida um arquivo de cache binário para uma tabela identificada por `nome` e `const_hash`.
#[must_use]
pub fn load_table_bytes(dir: &Path, nome: &str, const_hash: u64, expected_len: usize) -> Option<Vec<u8>> {
    let path = dir.join(format!("{nome}-{const_hash:016x}.bin"));
    let bytes = fs::read(path).ok()?;
    if bytes.len() != HEADER_LEN + expected_len {
        return None;
    }
    if bytes[0..8] != MAGIC {
        return None;
    }
    let version = u32::from_le_bytes(bytes[8..12].try_into().ok()?);
    let stored_const_hash = u64::from_le_bytes(bytes[12..20].try_into().ok()?);
    let stored_payload_hash = u64::from_le_bytes(bytes[20..28].try_into().ok()?);
    let stored_len = u64::from_le_bytes(bytes[28..36].try_into().ok()?);
    if version != VERSION || stored_const_hash != const_hash || stored_len as usize != expected_len {
        return None;
    }
    let payload = &bytes[HEADER_LEN..];
    if payload_hash(payload) != stored_payload_hash {
        return None;
    }
    Some(payload.to_vec())
}

/// Grava atomicamente (`.part` + `rename`) o payload validado da tabela.
pub fn store_table_bytes(dir: &Path, nome: &str, const_hash: u64, payload: &[u8]) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let final_path = dir.join(format!("{nome}-{const_hash:016x}.bin"));
    let part_path = dir.join(format!("{nome}-{const_hash:016x}.{}.part", std::process::id()));
    let mut header = [0_u8; HEADER_LEN];
    header[0..8].copy_from_slice(&MAGIC);
    header[8..12].copy_from_slice(&VERSION.to_le_bytes());
    header[12..20].copy_from_slice(&const_hash.to_le_bytes());
    header[20..28].copy_from_slice(&payload_hash(payload).to_le_bytes());
    header[28..36].copy_from_slice(&(payload.len() as u64).to_le_bytes());
    let ok = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&part_path)?;
        f.write_all(&header)?;
        f.write_all(payload)?;
        f.sync_data()?;
        Ok(())
    })();
    if ok.is_ok() {
        let _ = fs::rename(&part_path, &final_path);
    } else {
        let _ = fs::remove_file(&part_path);
    }
}

/// Hash estável das constantes físicas e dimensões da LUT de transmitância.
#[must_use]
pub fn transmittance_const_hash() -> u64 {
    use super::bruneton_cpu as b;
    let mut h = FNV_OFFSET;
    for v in [
        b::R_BOTTOM_KM,
        b::R_TOP_KM,
        b::H_RAYLEIGH_KM,
        b::BETA_MIE_SCATTER_KM,
        b::BETA_MIE_EXTINCTION_KM,
        b::H_MIE_KM,
        b::G_MIE,
    ] {
        fnv_bytes(&mut h, &v.to_bits().to_le_bytes());
    }
    for arr in [b::BETA_RAYLEIGH_KM, b::BETA_OZONE_KM] {
        for v in arr {
            fnv_bytes(&mut h, &v.to_bits().to_le_bytes());
        }
    }
    for n in [b::TRANSMITTANCE_WIDTH, b::TRANSMITTANCE_HEIGHT, b::TRANSMITTANCE_STEPS] {
        fnv_bytes(&mut h, &(n as u64).to_le_bytes());
    }
    h
}

/// Hash estável das constantes físicas e dimensões das tabelas de espalhamento múltiplo.
#[must_use]
pub fn multiplo_const_hash() -> u64 {
    use super::multiplo as m;
    let mut h = transmittance_const_hash();
    fnv_bytes(&mut h, &m::ALBEDO_SOLO.to_bits().to_le_bytes());
    for n in [
        m::ORDENS_MAX,
        m::GRADE_R,
        m::GRADE_MU,
        m::GRADE_MU_S,
        m::GRADE_NU,
        m::QUAD_THETA,
        m::QUAD_PHI,
        m::QUAD_E_MU,
        m::QUAD_E_PHI,
        m::PASSOS_NO,
        m::PASSOS_RAIO,
    ] {
        fnv_bytes(&mut h, &(n as u64).to_le_bytes());
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_e_deteccao_de_corrupcao() {
        let dir = std::env::temp_dir().join(format!("hestia-atmos-cache-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let payload: Vec<u8> = (0_u8..128).collect();
        let ch = 0x1234_5678_9abc_def0_u64;
        store_table_bytes(&dir, "teste", ch, &payload);
        assert_eq!(load_table_bytes(&dir, "teste", ch, payload.len()).as_deref(), Some(payload.as_slice()));
        // Tamanho divergente ou hash de constantes diferente são rejeitados.
        assert!(load_table_bytes(&dir, "teste", ch, payload.len() + 4).is_none());
        assert!(load_table_bytes(&dir, "teste", ch ^ 1, payload.len()).is_none());
        // Byte corrompido no payload é rejeitado.
        let path = dir.join(format!("teste-{ch:016x}.bin"));
        let mut raw = fs::read(&path).expect("ler arquivo de cache");
        raw[HEADER_LEN + 5] ^= 0xff;
        fs::write(&path, &raw).expect("corromper arquivo");
        assert!(load_table_bytes(&dir, "teste", ch, payload.len()).is_none());
        let _ = fs::remove_dir_all(&dir);
    }
}
