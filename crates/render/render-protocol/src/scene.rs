//! Mensagens de cena (`PROTOCOLO §3.1`–`§3.3`).
//!
//! A crate transporta o snapshot/delta como JSON opaco: a forma da cena é
//! `CONTRATO-CENA`/`render-core` (F1.3). Aqui só ficam o envelope, a lista de blobs e as regras
//! de protocolo: delta vazio é proibido, manifesto é validado antes de alocar e ids de blob são
//! únicos dentro da mensagem.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::blob::BlobManifest;
use crate::envelope::Envelope;
use crate::errors::ProtocolError;
use crate::limits::ProtocolLimits;

/// `scene.snapshot` (host → plugin). Numerada, com blobs opcionais.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SceneSnapshotMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub snapshot: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blobs: Option<Vec<BlobManifest>>,
}

/// `scene.delta` (host → plugin). Numerada, com blobs opcionais.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SceneDeltaMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub delta: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blobs: Option<Vec<BlobManifest>>,
}

/// Motivo de `scene.resync` (`PROTOCOLO §3.3`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ResyncReason {
    BaseRevisionMismatch,
    BlobHash,
    BlobTimeout,
    CacheLost,
    Limit,
    ResumeMismatch,
}

/// `scene.resync` (plugin → host). Numerada.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SceneResyncMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub reason: ResyncReason,
}

/// `scene.materials.update` (host → plugin, `G-materiais-vivo`): caminho rápido "uniforme" para
/// edição ao vivo sem reconstruir geometria ou malhas na GPU.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneMaterialsUpdateMsg {
    #[serde(flatten)]
    pub envelope: Envelope,
    pub materials: Vec<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub textures: Option<Vec<Value>>,
}

impl SceneMaterialsUpdateMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if self.materials.is_empty() {
            return Err(ProtocolError::bad_request("scene.materials.update requires at least one material"));
        }
        if self.materials.len() > 256 {
            return Err(ProtocolError::bad_request("scene.materials.update accepts at most 256 materials per batch"));
        }
        for (idx, m) in self.materials.iter().enumerate() {
            let Some(obj) = m.as_object() else {
                return Err(ProtocolError::bad_request(format!("scene.materials.update.materials[{idx}] must be an object")));
            };
            if !obj.get("id").and_then(Value::as_str).is_some_and(|s| !s.is_empty()) {
                return Err(ProtocolError::bad_request(format!("scene.materials.update.materials[{idx}].id is required")));
            }
        }
        if let Some(textures) = &self.textures {
            for (idx, tx) in textures.iter().enumerate() {
                if !tx.is_object() {
                    return Err(ProtocolError::bad_request(format!("scene.materials.update.textures[{idx}] must be an object")));
                }
            }
        }
        Ok(())
    }
}

impl SceneSnapshotMsg {
    /// Manifestos com o `seq` do envelope aplicado, prontos para o reassembler.
    pub fn pending_blobs(&self) -> Vec<BlobManifest> {
        self.blobs
            .as_deref()
            .unwrap_or_default()
            .iter()
            .map(|blob| {
                let mut blob = blob.clone();
                blob.seq = self.envelope.seq.unwrap_or_default();
                blob
            })
            .collect()
    }

    pub(crate) fn validate(&self, limits: &ProtocolLimits) -> Result<u64, ProtocolError> {
        if !self.snapshot.is_object() {
            return Err(ProtocolError::bad_request("scene.snapshot requires a snapshot object"));
        }
        validate_blobs(self.blobs.as_deref(), limits)
    }
}

impl SceneDeltaMsg {
    pub(crate) fn validate(&self, limits: &ProtocolLimits) -> Result<u64, ProtocolError> {
        let delta = self
            .delta
            .as_object()
            .ok_or_else(|| ProtocolError::bad_request("scene.delta requires a delta object"))?;
        let ops = delta
            .get("ops")
            .and_then(Value::as_array)
            .ok_or_else(|| ProtocolError::bad_request("scene.delta requires an ops array"))?;
        if ops.is_empty() {
            return Err(ProtocolError::bad_request("scene.delta with no ops is forbidden"));
        }
        validate_blobs(self.blobs.as_deref(), limits)
    }
}

impl SceneResyncMsg {
    pub(crate) fn validate(&self) -> Result<(), ProtocolError> {
        if let Some(id) = &self.envelope.id {
            if id.is_empty() || id.chars().count() > 64 {
                return Err(ProtocolError::bad_request("scene.resync id must be 1..=64 characters"));
            }
        }
        Ok(())
    }
}

/// Valida ids únicos, manifesto e soma de bytes; devolve o total de blobs.
fn validate_blobs(blobs: Option<&[BlobManifest]>, limits: &ProtocolLimits) -> Result<u64, ProtocolError> {
    let Some(blobs) = blobs else {
        return Ok(0);
    };
    let mut ids = std::collections::BTreeSet::new();
    let mut total = 0_u64;
    for blob in blobs {
        blob.validate(limits)?;
        if !ids.insert(blob.id) {
            return Err(ProtocolError::bad_request(format!("duplicate blob id {} in one message", blob.id)));
        }
        total = total.saturating_add(blob.byte_length);
    }
    Ok(total)
}
