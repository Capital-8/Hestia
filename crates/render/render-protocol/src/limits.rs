//! Limites do perfil 1.2, validados **antes de alocar** (`PROTOCOLO §1.3`, `§1.4`, `§1.7`).
//!
//! A ordem importa: primeiro o tamanho do quadro, depois a profundidade do JSON e só então o
//! `serde` constrói os tipos. No binário, `magic`/`version`/`kind`/`chunkIndex`/`payloadLen`
//! são conferidos antes de qualquer `Vec` de payload.

use serde_json::Value;

use crate::errors::ProtocolError;

/// Perfil de limites: desktop ou worker web v1 (`PROTOCOLO §1.7`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LimitProfile {
    Desktop,
    Web,
}

/// Maior profundidade de JSON aceita, nos dois perfis.
// spec: PROTOCOLO §1.7 — profundidade JSON 32.
pub const MAX_JSON_DEPTH: usize = 32;

/// Mensagens de controle numeradas em voo.
// spec: PROTOCOLO §1.7/§6.2 — janela de 8 mensagens.
pub const MAX_CONTROL_IN_FLIGHT: usize = 8;

/// Quadro de controle (texto JSON).
// spec: PROTOCOLO §1.3 — 1 MiB por quadro de controle.
pub const MAX_CONTROL_FRAME_BYTES: usize = 1_048_576;

/// Quadro de cena inline (texto JSON).
// spec: PROTOCOLO §1.3 — 64 MiB por quadro de cena inline.
pub const MAX_SCENE_FRAME_BYTES: usize = 67_108_864;

/// Quadro binário (um chunk por quadro).
// spec: PROTOCOLO §1.3/§1.4 — 16 MiB por quadro binário.
pub const MAX_BINARY_FRAME_BYTES: usize = 16_777_216;

/// Blob no desktop.
// spec: PROTOCOLO §1.7 — blob 512 MiB no desktop.
pub const MAX_BLOB_BYTES_DESKTOP: u64 = 536_870_912;

/// Blob no web v1.
// spec: PROTOCOLO §1.7 — blob 192 MiB no web v1.
pub const MAX_BLOB_BYTES_WEB: u64 = 201_326_592;

/// Snapshot total no desktop.
// spec: PROTOCOLO §1.7 — snapshot 512 MiB no desktop.
pub const MAX_SNAPSHOT_BYTES_DESKTOP: u64 = 536_870_912;

/// Snapshot total no web v1.
// spec: PROTOCOLO §1.7 — snapshot 192 MiB no web v1.
pub const MAX_SNAPSHOT_BYTES_WEB: u64 = 201_326_592;

/// Delta total no desktop.
// spec: PROTOCOLO §1.7 — delta 32 MiB no desktop.
pub const MAX_DELTA_BYTES_DESKTOP: u64 = 33_554_432;

/// Delta total no web v1.
// spec: PROTOCOLO §1.7 — delta 16 MiB no web v1.
pub const MAX_DELTA_BYTES_WEB: u64 = 16_777_216;

/// Timeout do ack de cena com blobs.
// spec: PROTOCOLO §1.5 — 120 s para ack de cena com blobs.
pub const BLOB_ACK_TIMEOUT_MS: u32 = 120_000;

/// Timeout normal de ack.
// spec: PROTOCOLO §6.2 — 5 s para mensagens numeradas sem blob.
pub const ACK_TIMEOUT_MS: u32 = 5_000;

/// Menor lado de um still/panorama/vídeo.
// spec: SCHEMAS §2.3/PROTOCOLO §3.6 — 320 px.
pub const MIN_OUTPUT_DIM: u32 = 320;

/// Maior lado de um still/panorama/vídeo.
// spec: SCHEMAS §2.3/PROTOCOLO §3.6 — 8192 px.
pub const MAX_OUTPUT_DIM: u32 = 8_192;

/// Teto de pixels de um still.
// spec: SCHEMAS §2.3/PROTOCOLO §3.6 — 64 MP.
pub const MAX_OUTPUT_PIXELS: u64 = 64_000_000;

/// Maior lado de um still/panorama/vídeo no web v1.
// spec: SCHEMAS §2.3/PROTOCOLO §3.6 — web ≤ 4096 px por lado.
pub const MAX_OUTPUT_DIM_WEB: u32 = 4_096;

/// Teto de pixels no web v1.
// spec: PROTOCOLO §3.6/ARQUITETURA §4.5 — 32 MP no web v1.
pub const MAX_OUTPUT_PIXELS_WEB: u64 = 32_000_000;

/// Deadline default de um job.
// spec: SCHEMAS §2.1/PROTOCOLO §3.6 — default 300000 ms.
pub const DEFAULT_JOB_DEADLINE_MS: u32 = 300_000;

/// Deadline máximo de um job.
// spec: SCHEMAS §2.1/PROTOCOLO §3.6 — máximo 900000 ms.
pub const MAX_JOB_DEADLINE_MS: u32 = 900_000;

/// Caracteres máximos de `jobId`/`id` de correlação.
// spec: SCHEMAS §2.1/PROTOCOLO §3.6 — jobId ≤ 64.
pub const MAX_JOB_ID_CHARS: usize = 64;

/// Caracteres máximos de `output.basename`.
// spec: SCHEMAS §2.3/PROTOCOLO §3.6 — basename de 1..120.
pub const MAX_BASENAME_CHARS: usize = 120;

/// Frequência máxima com que o sidecar APLICA `camera.update` (o app já envia a 60 Hz).
// spec: PROTOCOLO §3.4/§6.1 — 30 Hz na v1; desvio DV-80 (2026-11-26): 60 Hz, meta de fluidez da prévia
// medida no banco de prova (W38) — com 30 Hz a prévia nunca passava de 30 fps.
pub const CAMERA_MAX_HZ: u32 = 60;

/// Frequência máxima de `render.settings.set`.
// spec: PROTOCOLO §3.5/§6.1 — 20/s.
pub const SETTINGS_MAX_PER_SECOND: u32 = 20;

/// Debounce do host para settings.
// spec: PROTOCOLO §3.5/§6.1 — 80 ms.
pub const SETTINGS_DEBOUNCE_MS: u64 = 80;

/// Frequência máxima de `render.job.progress`.
// spec: PROTOCOLO §3.10/§6.1 — 10 Hz.
pub const JOB_PROGRESS_MAX_HZ: u32 = 10;

/// Limites efetivos de uma sessão.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProtocolLimits {
    pub profile: LimitProfile,
    pub max_control_frame_bytes: usize,
    pub max_scene_frame_bytes: usize,
    pub max_binary_frame_bytes: usize,
    pub max_blob_bytes: u64,
    pub max_snapshot_bytes: u64,
    pub max_delta_bytes: u64,
    pub max_json_depth: usize,
    pub max_control_in_flight: usize,
}

impl ProtocolLimits {
    /// Limites do sidecar desktop.
    pub fn desktop() -> Self {
        Self {
            profile: LimitProfile::Desktop,
            max_control_frame_bytes: MAX_CONTROL_FRAME_BYTES,
            max_scene_frame_bytes: MAX_SCENE_FRAME_BYTES,
            max_binary_frame_bytes: MAX_BINARY_FRAME_BYTES,
            max_blob_bytes: MAX_BLOB_BYTES_DESKTOP,
            max_snapshot_bytes: MAX_SNAPSHOT_BYTES_DESKTOP,
            max_delta_bytes: MAX_DELTA_BYTES_DESKTOP,
            max_json_depth: MAX_JSON_DEPTH,
            max_control_in_flight: MAX_CONTROL_IN_FLIGHT,
        }
    }

    /// Limites do worker web v1.
    pub fn web() -> Self {
        Self {
            profile: LimitProfile::Web,
            max_blob_bytes: MAX_BLOB_BYTES_WEB,
            max_snapshot_bytes: MAX_SNAPSHOT_BYTES_WEB,
            max_delta_bytes: MAX_DELTA_BYTES_WEB,
            ..Self::desktop()
        }
    }

    pub fn for_profile(profile: LimitProfile) -> Self {
        match profile {
            LimitProfile::Desktop => Self::desktop(),
            LimitProfile::Web => Self::web(),
        }
    }
}

impl Default for ProtocolLimits {
    fn default() -> Self {
        Self::desktop()
    }
}

/// Tamanho máximo absoluto de um quadro de texto antes do parse.
///
/// O tipo (`scene.snapshot`/`scene.delta`) só é conhecido depois de ler `"t"`; por isso o teto
/// absoluto é o de cena e o limite de controle é aplicado logo em seguida, ainda antes de
/// desserializar os tipos (`PROTOCOLO §1.7`).
pub fn check_text_frame(bytes: usize, limits: &ProtocolLimits) -> Result<(), ProtocolError> {
    if bytes > limits.max_scene_frame_bytes {
        return Err(ProtocolError::bad_frame(format!(
            "frame has {bytes} bytes, above the {} byte ceiling",
            limits.max_scene_frame_bytes
        )));
    }
    Ok(())
}

/// Aplica o limite de controle depois de identificar um tipo que não é de cena.
pub fn check_control_frame(bytes: usize, limits: &ProtocolLimits) -> Result<(), ProtocolError> {
    if bytes > limits.max_control_frame_bytes {
        return Err(ProtocolError::bad_frame(format!(
            "control frame has {bytes} bytes, above {}",
            limits.max_control_frame_bytes
        )));
    }
    Ok(())
}

fn is_container(value: &Value) -> bool {
    matches!(value, Value::Array(_) | Value::Object(_))
}

/// `true` quando a profundidade de `value` passa de `max` (iterativo; nunca recursivo nem empilha
/// escalares — um array de 1,5 M de números não pode custar memória proporcional aos elementos).
pub fn json_depth_exceeds(value: &Value, max: usize) -> bool {
    let mut stack = vec![(value, 1_usize)];
    while let Some((node, depth)) = stack.pop() {
        if depth > max {
            return true;
        }
        match node {
            Value::Array(items) => {
                // Um filho qualquer (inclusive escalar) já ocupa `depth + 1`.
                if depth == max && !items.is_empty() {
                    return true;
                }
                for item in items.iter().filter(|item| is_container(item)) {
                    stack.push((item, depth + 1));
                }
            }
            Value::Object(map) => {
                if depth == max && !map.is_empty() {
                    return true;
                }
                for item in map.values().filter(|item| is_container(item)) {
                    stack.push((item, depth + 1));
                }
            }
            _ => {}
        }
    }
    false
}

/// Profundidade máxima real de `value` (limitada por `max`, para diagnóstico).
pub fn json_depth(value: &Value, max: usize) -> usize {
    let mut deepest = 1_usize;
    let mut stack = vec![(value, 1_usize)];
    while let Some((node, depth)) = stack.pop() {
        deepest = deepest.max(depth);
        if depth >= max {
            continue;
        }
        match node {
            Value::Array(items) => {
                if !items.is_empty() {
                    deepest = deepest.max(depth + 1);
                }
                for item in items.iter().filter(|item| is_container(item)) {
                    stack.push((item, depth + 1));
                }
            }
            Value::Object(map) => {
                if !map.is_empty() {
                    deepest = deepest.max(depth + 1);
                }
                for item in map.values().filter(|item| is_container(item)) {
                    stack.push((item, depth + 1));
                }
            }
            _ => {}
        }
    }
    deepest
}

/// Confere o total (JSON + blobs) de um snapshot/delta.
///
/// Erros: `scene_too_large` (snapshot/blob) e `delta_too_large` (delta), ambos fatais para a
/// sessão de render mas não para o app (`PROTOCOLO §7.1`).
pub fn check_scene_total(json_len: usize, blob_bytes: u64, is_delta: bool, limits: &ProtocolLimits) -> Result<(), ProtocolError> {
    if blob_bytes > limits.max_blob_bytes {
        return Err(ProtocolError::scene_too_large(format!(
            "blob has {blob_bytes} bytes, above {}",
            limits.max_blob_bytes
        )));
    }
    let json_len = u64::try_from(json_len).unwrap_or(u64::MAX);
    let total = json_len.saturating_add(blob_bytes);
    let cap = if is_delta { limits.max_delta_bytes } else { limits.max_snapshot_bytes };
    if total > cap {
        return if is_delta {
            Err(ProtocolError::delta_too_large(format!("delta has {total} bytes, above {cap}")))
        } else {
            Err(ProtocolError::scene_too_large(format!("snapshot has {total} bytes, above {cap}")))
        };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perfis_web_nao_excedem_desktop() {
        let desktop = ProtocolLimits::desktop();
        let web = ProtocolLimits::web();
        assert!(web.max_blob_bytes <= desktop.max_blob_bytes);
        assert!(web.max_snapshot_bytes <= desktop.max_snapshot_bytes);
        assert!(web.max_delta_bytes <= desktop.max_delta_bytes);
        assert_eq!(desktop.max_json_depth, MAX_JSON_DEPTH);
        assert_eq!(desktop.max_control_in_flight, MAX_CONTROL_IN_FLIGHT);
        assert_eq!(desktop.max_binary_frame_bytes, MAX_BINARY_FRAME_BYTES);
    }

    #[test]
    fn profundidade_conta_aninhamento() {
        let shallow = serde_json::json!({"a": {"b": 1}});
        assert!(!json_depth_exceeds(&shallow, 3));
        assert!(json_depth_exceeds(&shallow, 2));
        assert_eq!(json_depth(&shallow, MAX_JSON_DEPTH), 3);
    }

    #[test]
    fn total_de_cena_respeita_perfil() {
        let desktop = ProtocolLimits::desktop();
        assert!(check_scene_total(0, desktop.max_snapshot_bytes, false, &desktop).is_ok());
        assert_eq!(
            check_scene_total(0, desktop.max_snapshot_bytes + 1, false, &desktop).unwrap_err().code,
            crate::errors::ErrorCode::SceneTooLarge
        );
        assert_eq!(
            check_scene_total(0, desktop.max_delta_bytes + 1, true, &desktop).unwrap_err().code,
            crate::errors::ErrorCode::DeltaTooLarge
        );
    }
}
