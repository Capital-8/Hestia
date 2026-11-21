//! Cabeçalho binário de 32 bytes e remontagem de blobs (`PROTOCOLO §1.4`, `§1.5`).
//!
//! Layout little-endian, sempre validado antes de alocar:
//!
//! | Offset | Tam. | Campo |
//! |---:|---:|---|
//! | 0 | 4 | `magic` = `HSR1` |
//! | 4 | 1 | `version` = 1 |
//! | 5 | 1 | `kind` (1 = cena, 2 = prévia) |
//! | 6 | 2 | `flags` (bit 0 = último chunk; bits 1–15 reservados) |
//! | 8 | 4 | `seq` da mensagem JSON |
//! | 12 | 4 | `blobId` (ou `frameId` na prévia) |
//! | 16 | 4 | `chunkIndex` |
//! | 20 | 4 | `chunkCount` |
//! | 24 | 4 | `payloadLen` |
//! | 28 | 4 | `reserved` = 0 |
//!
//! Nada aqui conhece GPU, textura ou caminho: só bytes, contadores e BLAKE3 do resultado.

use serde::{Deserialize, Serialize};

use crate::errors::ProtocolError;
use crate::limits::{ProtocolLimits, MAX_BINARY_FRAME_BYTES, MAX_BLOB_BYTES_DESKTOP};
// O hash é do `render-core` (`ARQUITETURA-RUST §2.4` regra 2): o protocolo só reexporta.
pub use render_core::blake3_hex;

/// Tamanho fixo do cabeçalho.
// spec: PROTOCOLO §1.4 — cabeçalho de 32 bytes.
pub const HEADER_LEN: usize = 32;

/// `magic` do cabeçalho.
// spec: PROTOCOLO §1.4 — bytes "H S R 1".
pub const HEADER_MAGIC: [u8; 4] = *b"HSR1";

/// Versão do cabeçalho.
// spec: PROTOCOLO §1.4 — version 1.
pub const HEADER_VERSION: u8 = 1;

/// Bit de "último chunk".
// spec: PROTOCOLO §1.4 — flags bit 0 = último chunk.
pub const FLAG_LAST_CHUNK: u16 = 0b0000_0001;

/// Máscara dos bits reservados de `flags`.
// spec: PROTOCOLO §1.4 — bits 1–15 reservados (0).
pub const FLAGS_RESERVED_MASK: u16 = 0xFFFE;

/// `kind` de blob de cena.
// spec: PROTOCOLO §1.4 — kind 1 = blob de cena.
pub const KIND_SCENE: u8 = 1;

/// `kind` de quadro de prévia (fallback WS).
// spec: PROTOCOLO §1.4 — kind 2 = prévia.
pub const KIND_PREVIEW: u8 = 2;

/// Menor payload legal de um chunk (não há mínimo na spec; 1 byte é o piso do `payloadLen`).
// spec: PROTOCOLO §1.4 — `payloadLen` é contado em bytes; não há mínimo declarado.
pub const MIN_CHUNK_BYTES: u64 = 1;

/// Maior `chunkCount` derivado do limite real: 512 MiB de blob / 1 byte por chunk.
///
/// `PROTOCOLO §1.4` não fixa teto de `chunkCount`; só limita `payloadLen ≤ 16 MiB` e o blob a
/// `§1.7`. O teto de 32 recusava chunking legal (192 MiB web em 4 MiB = 48 chunks), então ele é
/// derivado do blob máximo, não inventado.
// spec: PROTOCOLO §1.3/§1.4/§1.7 — blob 512 MiB, `payloadLen` em bytes.
pub const MAX_CHUNKS: u32 = MAX_BLOB_BYTES_DESKTOP as u32 / MIN_CHUNK_BYTES as u32;

/// `kind` do cabeçalho binário.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BlobKind {
    Scene,
    Preview,
}

impl BlobKind {
    pub fn wire(self) -> u8 {
        match self {
            Self::Scene => KIND_SCENE,
            Self::Preview => KIND_PREVIEW,
        }
    }

    pub fn from_wire(value: u8) -> Option<Self> {
        match value {
            KIND_SCENE => Some(Self::Scene),
            KIND_PREVIEW => Some(Self::Preview),
            _ => None,
        }
    }
}

/// Cabeçalho de 32 bytes já validado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlobHeader {
    pub version: u8,
    pub kind: BlobKind,
    pub flags: u16,
    pub seq: u32,
    pub blob_id: u32,
    pub chunk_index: u32,
    pub chunk_count: u32,
    pub payload_len: u32,
}

impl BlobHeader {
    /// `true` quando `flags` marca o último chunk.
    pub fn is_last(&self) -> bool {
        self.flags & FLAG_LAST_CHUNK != 0
    }

    /// Serializa o cabeçalho (32 bytes) para testes e transporte.
    pub fn encode(&self) -> [u8; HEADER_LEN] {
        let mut out = [0_u8; HEADER_LEN];
        out[0..4].copy_from_slice(&HEADER_MAGIC);
        out[4] = self.version;
        out[5] = self.kind.wire();
        out[6..8].copy_from_slice(&self.flags.to_le_bytes());
        out[8..12].copy_from_slice(&self.seq.to_le_bytes());
        out[12..16].copy_from_slice(&self.blob_id.to_le_bytes());
        out[16..20].copy_from_slice(&self.chunk_index.to_le_bytes());
        out[20..24].copy_from_slice(&self.chunk_count.to_le_bytes());
        out[24..28].copy_from_slice(&self.payload_len.to_le_bytes());
        out[28..32].copy_from_slice(&0_u32.to_le_bytes());
        out
    }

    /// Decodifica e valida o cabeçalho sem alocar o payload.
    ///
    /// `pending` é o manifesto da cena em curso; quando presente, `seq`, `blobId` e `chunkCount`
    /// precisam casar (`PROTOCOLO §1.4`). O payload devolvido é um empréstimo do quadro, nunca
    /// uma cópia.
    pub fn decode<'a>(frame: &'a [u8], limits: &ProtocolLimits, pending: Option<&BlobManifest>) -> Result<(Self, &'a [u8]), ProtocolError> {
        if frame.len() < HEADER_LEN {
            return Err(ProtocolError::bad_frame(format!(
                "binary frame has {} bytes, header needs {HEADER_LEN}",
                frame.len()
            )));
        }
        if frame[0..4] != HEADER_MAGIC {
            return Err(ProtocolError::bad_frame("binary frame magic is not HSR1"));
        }
        let version = frame[4];
        if version != HEADER_VERSION {
            return Err(ProtocolError::new(
                crate::errors::ErrorCode::UnsupportedVersion,
                format!("binary frame version {version} is not {HEADER_VERSION}"),
            ));
        }
        let kind = BlobKind::from_wire(frame[5]).ok_or_else(|| ProtocolError::bad_frame(format!("unknown binary kind {}", frame[5])))?;
        let flags = u16::from_le_bytes([frame[6], frame[7]]);
        if flags & FLAGS_RESERVED_MASK != 0 {
            return Err(ProtocolError::bad_frame("binary frame flags reserve bits 1-15"));
        }
        let seq = read_u32(frame, 8);
        let blob_id = read_u32(frame, 12);
        let chunk_index = read_u32(frame, 16);
        let chunk_count = read_u32(frame, 20);
        let payload_len = read_u32(frame, 24);
        let reserved = read_u32(frame, 28);

        if reserved != 0 {
            return Err(ProtocolError::bad_frame("binary frame reserved word is not zero"));
        }
        if chunk_count == 0 {
            return Err(ProtocolError::bad_frame("binary frame chunkCount is zero"));
        }
        if chunk_count > MAX_CHUNKS {
            return Err(ProtocolError::bad_frame(format!("binary frame chunkCount {chunk_count} exceeds {MAX_CHUNKS}")));
        }
        if chunk_index >= chunk_count {
            return Err(ProtocolError::bad_frame(format!(
                "binary frame chunkIndex {chunk_index} >= chunkCount {chunk_count}"
            )));
        }
        if payload_len as usize > MAX_BINARY_FRAME_BYTES {
            return Err(ProtocolError::bad_frame(format!(
                "binary frame payloadLen {payload_len} exceeds {MAX_BINARY_FRAME_BYTES}"
            )));
        }
        if payload_len as usize > limits.max_binary_frame_bytes {
            return Err(ProtocolError::bad_frame("binary frame payloadLen above profile limit"));
        }
        let available = frame.len() - HEADER_LEN;
        if payload_len as usize != available {
            return Err(ProtocolError::bad_frame(format!(
                "binary frame payloadLen {payload_len} != available {available}"
            )));
        }
        let last = flags & FLAG_LAST_CHUNK != 0;
        if last != (chunk_index + 1 == chunk_count) {
            return Err(ProtocolError::bad_frame("binary frame 'last' flag disagrees with chunkIndex/chunkCount"));
        }

        if let Some(manifest) = pending {
            if manifest.seq != seq {
                return Err(ProtocolError::bad_request(format!(
                    "binary frame seq {seq} does not match manifest seq {}",
                    manifest.seq
                )));
            }
            if manifest.id != blob_id {
                return Err(ProtocolError::bad_request(format!(
                    "binary frame blobId {blob_id} is not the pending blob {}",
                    manifest.id
                )));
            }
            if manifest.chunks != chunk_count {
                return Err(ProtocolError::bad_request(format!(
                    "binary frame chunkCount {chunk_count} does not match manifest {}",
                    manifest.chunks
                )));
            }
        }

        let payload = &frame[HEADER_LEN..];
        Ok((
            Self {
                version,
                kind,
                flags,
                seq,
                blob_id,
                chunk_index,
                chunk_count,
                payload_len,
            },
            payload,
        ))
    }
}

fn read_u32(frame: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([frame[offset], frame[offset + 1], frame[offset + 2], frame[offset + 3]])
}

/// Entrada de `blobs[]` no manifesto JSON (`PROTOCOLO §1.5`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlobManifest {
    pub id: u32,
    pub kind: String,
    pub byte_length: u64,
    pub chunks: u32,
    pub hash: String,
    /// `seq` da mensagem que carrega o manifesto. Não viaja em `blobs[]` (já está no envelope);
    /// a borda preenche depois de decodificar a mensagem e antes de remontar.
    #[serde(skip)]
    pub seq: u32,
}

impl BlobManifest {
    /// Valida o manifesto contra os limites **antes** de reservar o buffer.
    pub fn validate(&self, limits: &ProtocolLimits) -> Result<(), ProtocolError> {
        if self.id == 0 {
            return Err(ProtocolError::bad_request("blob id 0 is reserved"));
        }
        if self.kind != "mesh" {
            return Err(ProtocolError::bad_request(format!(
                "unsupported blob kind {:?}; v1 only carries mesh geometry",
                self.kind
            )));
        }
        if self.byte_length == 0 {
            return Err(ProtocolError::bad_request("blob byteLength is zero"));
        }
        if self.byte_length > limits.max_blob_bytes {
            return Err(ProtocolError::scene_too_large(format!(
                "blob {} has {} bytes, above {}",
                self.id, self.byte_length, limits.max_blob_bytes
            )));
        }
        if self.chunks == 0 || self.chunks > MAX_CHUNKS {
            return Err(ProtocolError::bad_request(format!("blob {} has invalid chunk count {}", self.id, self.chunks)));
        }
        let capacity = u64::from(self.chunks) * MAX_BINARY_FRAME_BYTES as u64;
        if self.byte_length > capacity {
            return Err(ProtocolError::bad_request(format!(
                "blob {} byteLength {} does not fit {} chunks",
                self.id, self.byte_length, self.chunks
            )));
        }
        if !valid_blake3(&self.hash) {
            return Err(ProtocolError::bad_request(format!("blob {} hash is not blake3:<64 hex>", self.id)));
        }
        Ok(())
    }
}

/// `hash` no formato canônico `blake3:<64 hex minúsculo>`.
pub fn valid_blake3(hash: &str) -> bool {
    let Some(hex) = hash.strip_prefix("blake3:") else {
        return false;
    };
    hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

/// Remontagem em ordem de um blob de cena.
///
/// Um blob por vez (`PROTOCOLO §1.5`): chunk fora de ordem, troca de blob ou `seq` divergente é
/// `bad_request`; hash final divergente é `bad_blob` (não fatal) e o parcial deve ser descartado.
#[derive(Debug, Clone)]
pub struct BlobReassembler {
    manifest: BlobManifest,
    buffer: Vec<u8>,
    next_chunk: u32,
    complete: bool,
}

impl BlobReassembler {
    /// Valida o manifesto e começa **sem** reservar o `byteLength` inteiro.
    ///
    /// Um manifesto de ~200 B não pode reservar 512 MiB antes do primeiro chunk (amplificação de
    /// capacidade, sobretudo no wasm): a reserva é incremental em [`Self::push`], sempre com
    /// `payload.len()` e nunca acima de `byteLength` (validado antes de crescer).
    pub fn new(manifest: BlobManifest, limits: &ProtocolLimits) -> Result<Self, ProtocolError> {
        manifest.validate(limits)?;
        // `usize` precisa caber no perfil, mas nenhuma alocação acontece aqui.
        usize::try_from(manifest.byte_length).map_err(|_| ProtocolError::scene_too_large("blob byteLength does not fit memory"))?;
        Ok(Self {
            manifest,
            buffer: Vec::new(),
            next_chunk: 0,
            complete: false,
        })
    }

    pub fn manifest(&self) -> &BlobManifest {
        &self.manifest
    }

    /// `true` depois do último chunk com hash conferido.
    pub fn is_complete(&self) -> bool {
        self.complete
    }

    /// Capacidade já reservada (diagnóstico e teste de "sem alocação absurda").
    pub fn buffer_capacity(&self) -> usize {
        self.buffer.capacity()
    }

    /// Recebe um chunk. Devolve `true` quando o blob fica completo e o hash casa.
    pub fn push(&mut self, header: &BlobHeader, payload: &[u8]) -> Result<bool, ProtocolError> {
        if self.complete {
            return Err(ProtocolError::bad_request("blob is already complete"));
        }
        if header.kind != BlobKind::Scene {
            return Err(ProtocolError::bad_request("reassembler only accepts scene blobs"));
        }
        if header.seq != self.manifest.seq {
            return Err(ProtocolError::bad_request("chunk seq does not match the manifest"));
        }
        if header.blob_id != self.manifest.id {
            return Err(ProtocolError::bad_request("chunk blobId does not match the pending blob"));
        }
        if header.chunk_count != self.manifest.chunks {
            return Err(ProtocolError::bad_request("chunk chunkCount does not match the manifest"));
        }
        if header.chunk_index != self.next_chunk {
            return Err(ProtocolError::bad_request(format!(
                "chunk index {} out of order (expected {})",
                header.chunk_index, self.next_chunk
            )));
        }
        if payload.len() != header.payload_len as usize {
            return Err(ProtocolError::bad_request("chunk payloadLen does not match payload"));
        }
        let total = self.buffer.len().saturating_add(payload.len());
        if total as u64 > self.manifest.byte_length {
            return Err(ProtocolError::bad_blob("chunks exceed byteLength"));
        }
        // Reserva exata pelo chunk: o teto é `byteLength` (já conferido acima), nunca o manifesto
        // inteiro. Falha de alocação vira `internal`, sem panic.
        self.buffer
            .try_reserve_exact(payload.len())
            .map_err(|_| ProtocolError::internal("could not reserve the blob buffer"))?;
        self.buffer.extend_from_slice(payload);
        self.next_chunk += 1;

        if self.next_chunk < header.chunk_count {
            return Ok(false);
        }
        if self.buffer.len() as u64 != self.manifest.byte_length {
            return Err(ProtocolError::bad_blob(format!(
                "blob has {} bytes, manifest says {}",
                self.buffer.len(),
                self.manifest.byte_length
            )));
        }
        let actual = format!("blake3:{}", blake3_hex(&self.buffer));
        if actual != self.manifest.hash {
            return Err(ProtocolError::bad_blob("blob BLAKE3 does not match the manifest"));
        }
        self.complete = true;
        Ok(true)
    }

    /// Bytes remontados (só válidos após `push` devolver `true`).
    pub fn bytes(&self) -> &[u8] {
        &self.buffer
    }

    /// Consome o reassembler devolvendo o buffer completo.
    pub fn into_bytes(self) -> Vec<u8> {
        self.buffer
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(seq: u32, data: &[u8], chunks: u32) -> BlobManifest {
        BlobManifest {
            id: 1,
            kind: "mesh".to_owned(),
            byte_length: data.len() as u64,
            chunks,
            hash: format!("blake3:{}", blake3_hex(data)),
            seq,
        }
    }

    #[test]
    fn cabecalho_de_ida_e_volta() {
        let header = BlobHeader {
            version: HEADER_VERSION,
            kind: BlobKind::Scene,
            flags: FLAG_LAST_CHUNK,
            seq: 7,
            blob_id: 1,
            chunk_index: 0,
            chunk_count: 1,
            payload_len: 4,
        };
        let mut frame = header.encode().to_vec();
        frame.extend_from_slice(b"mesh");
        let (decoded, payload) = BlobHeader::decode(&frame, &ProtocolLimits::desktop(), None).unwrap();
        assert_eq!(decoded, header);
        assert_eq!(payload, b"mesh");
        assert!(decoded.is_last());
    }

    #[test]
    fn remonta_dois_chunks_e_confere_hash() {
        let data = b"mesh-bytes";
        let manifest = manifest(7, data, 2);
        let mut reassembler = BlobReassembler::new(manifest, &ProtocolLimits::desktop()).unwrap();
        let first = BlobHeader {
            version: HEADER_VERSION,
            kind: BlobKind::Scene,
            flags: 0,
            seq: 7,
            blob_id: 1,
            chunk_index: 0,
            chunk_count: 2,
            payload_len: 5,
        };
        let mut frame = first.encode().to_vec();
        frame.extend_from_slice(&data[..5]);
        let (header, payload) = BlobHeader::decode(&frame, &ProtocolLimits::desktop(), Some(reassembler.manifest())).unwrap();
        assert!(!reassembler.push(&header, payload).unwrap());
        let second = BlobHeader {
            chunk_index: 1,
            flags: FLAG_LAST_CHUNK,
            payload_len: 5,
            ..first
        };
        let mut frame = second.encode().to_vec();
        frame.extend_from_slice(&data[5..]);
        let (header, payload) = BlobHeader::decode(&frame, &ProtocolLimits::desktop(), Some(reassembler.manifest())).unwrap();
        assert!(reassembler.push(&header, payload).unwrap());
        assert_eq!(reassembler.bytes(), data);
    }
}
