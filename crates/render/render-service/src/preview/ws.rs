//! Fallback de prévia por WebSocket binário (`PROTOCOLO §1.4/§1.6`, `ARQUITETURA-RUST §6.5`).
//!
//! O quadro é o cabeçalho de 32 bytes do protocolo com `kind = 2`, `blobId = frameId`,
//! `chunkCount = 1` e o payload = **pixels crus compactos** (`stride = width × 4`, RGBA8/BGRA8).
//! Nada de JSON, nada de `data:image` (`PROTOCOLO §1.1`). O quadro é transiente: sem `seq`, sem
//! `ack`, *latest-wins* (`§1.6`) — um frame velho é substituído pelo novo, nunca enfileirado.
//!
//! Este caminho existe para: (a) fallback quando o shm falha (`§3.5` #8), (b) navegador comum +
//! sidecar externo, (c) testes. O teste `F1-S3` exige `ws_preview_bytes == 0` quando o canal é
//! `shm`; por isso o contador de bytes enviados vive aqui e é lido em `stats`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use super::header::{Geometry, Header, HEADER_BYTES as HSPV_HEADER_BYTES, MAGIC as HSPV_MAGIC};
use super::Frame;

/// Cabeçalho binário do protocolo (`PROTOCOLO §1.4`).
pub const PROTOCOL_HEADER_BYTES: usize = 32;
/// `magic` do quadro binário do protocolo.
pub const MAGIC: [u8; 4] = *b"HSR1";
/// Versão do quadro binário.
pub const VERSION: u8 = 1;
/// `kind = 2`: prévia (fallback).
pub const KIND_PREVIEW: u8 = 2;
/// Teto de quadro binário do perfil 1.2 (`PROTOCOLO §1.7`).
pub const MAX_BINARY_FRAME_BYTES: usize = 16 * 1024 * 1024;

/// Falha ao montar o quadro de fallback.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WsError {
    /// Frame maior que o teto de 16 MiB do protocolo (1080p RGBA = 8,29 MB cabe; 4K não).
    TooLarge,
    /// `pixels` não tem `width × 4 × height` bytes.
    FrameSize,
    /// Geometria fora de 1080p/v1.
    Geometry,
}

impl WsError {
    #[must_use]
    pub fn detail(self) -> &'static str {
        match self {
            Self::TooLarge => "ws_frame_too_large",
            Self::FrameSize => "ws_frame_size",
            Self::Geometry => "ws_geometry",
        }
    }
}

impl std::fmt::Display for WsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.detail())
    }
}

/// `blobId` do quadro é `u32`; o `frameId` do slot é `u64` (truncado, como no `§6.5`).
#[must_use]
pub fn frame_id_no_fio(frame_id: u64) -> u32 {
    u32::try_from(frame_id & u64::from(u32::MAX)).unwrap_or(u32::MAX)
}

/// Monta o quadro binário: cabeçalho de 32 bytes + pixels compactos.
pub fn encode(frame_id: u32, geometry: Geometry, pixels: &[u8]) -> Result<Vec<u8>, WsError> {
    geometry.validate().map_err(|_| WsError::Geometry)?;
    if pixels.len() != geometry.tight_bytes() {
        return Err(WsError::FrameSize);
    }
    let payload = pixels.len();
    if payload > MAX_BINARY_FRAME_BYTES {
        return Err(WsError::TooLarge);
    }
    let folga = if crate::medida_quadro::ATIVA { crate::medida_quadro::BYTES_SUFIXO } else { 0 };
    let mut bytes = Vec::with_capacity(PROTOCOL_HEADER_BYTES + payload + folga);
    bytes.extend_from_slice(&MAGIC);
    bytes.push(VERSION);
    bytes.push(KIND_PREVIEW);
    // `flags`: bit 0 = último chunk; é o único chunk.
    bytes.extend_from_slice(&1u16.to_le_bytes());
    // `seq`: quadro de prévia é transiente (`PROTOCOLO §1.6`) — sem número.
    bytes.extend_from_slice(&0u32.to_le_bytes());
    bytes.extend_from_slice(&frame_id.to_le_bytes());
    bytes.extend_from_slice(&0u32.to_le_bytes()); // chunkIndex
    bytes.extend_from_slice(&1u32.to_le_bytes()); // chunkCount
    bytes.extend_from_slice(&(payload as u32).to_le_bytes());
    bytes.extend_from_slice(&0u32.to_le_bytes()); // reserved
    bytes.extend_from_slice(pixels);
    Ok(bytes)
}

/// Monta o quadro a partir do frame + cabeçalho do slot (o `frameId`/`timestampNs` vêm do HSPV).
pub fn encode_frame(header: &Header, frame: &Frame<'_>) -> Result<Vec<u8>, WsError> {
    encode(frame_id_no_fio(header.frame_id), frame.geometry(), frame.pixels)
}

/// Contadores do caminho de fallback.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WsStats {
    /// Frames oferecidos ao canal.
    pub published: u64,
    /// Frames substituídos antes de serem enviados (*latest-wins*).
    pub dropped: u64,
    /// Bytes de prévia realmente escritos no WebSocket (`ws_preview_bytes`).
    pub bytes_sent: u64,
}

/// Fila de profundidade 1 do fallback: publicar substitui; o laço de controle retira quando pode.
#[derive(Debug, Default)]
pub struct WsSink {
    latest: Mutex<Option<Vec<u8>>>,
    published: AtomicU64,
    dropped: AtomicU64,
    bytes_sent: AtomicU64,
}

impl WsSink {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Guarda o quadro mais novo; um quadro ainda não enviado é descartado (contado).
    pub fn publish(&self, bytes: Vec<u8>) {
        self.published.fetch_add(1, Ordering::Release);
        let mut latest = self.latest.lock().unwrap_or_else(|envenenado| envenenado.into_inner());
        if latest.replace(bytes).is_some() {
            self.dropped.fetch_add(1, Ordering::Relaxed);
        }
    }

    /// Anota o quadro ainda não retirado com as medidas (campos opcionais).
    pub fn anotar_pendente(&self, medida: &crate::medida_quadro::MedidaQuadro) {
        let mut latest = self.latest.lock().unwrap_or_else(|envenenado| envenenado.into_inner());
        if let Some(bytes) = latest.as_mut() {
            crate::medida_quadro::anotar(bytes, medida);
        }
    }

    /// Retira o quadro pendente (no máximo um por chamada).
    pub fn take_latest(&self) -> Option<Vec<u8>> {
        self.latest.lock().unwrap_or_else(|envenenado| envenenado.into_inner()).take()
    }

    /// Registra o que de fato foi escrito no socket (`ws_preview_bytes`).
    pub fn note_sent(&self, bytes: usize) {
        self.bytes_sent.fetch_add(bytes as u64, Ordering::Relaxed);
    }

    #[must_use]
    pub fn stats(&self) -> WsStats {
        WsStats {
            published: self.published.load(Ordering::Acquire),
            dropped: self.dropped.load(Ordering::Acquire),
            bytes_sent: self.bytes_sent.load(Ordering::Acquire),
        }
    }
}

/// `true` quando o quadro começa com o cabeçalho binário de prévia válido (usado em teste/inspeção
/// do fio — `F1-S3`). Não valida o tamanho dos pixels; isso é do consumidor geométrico.
#[must_use]
pub fn is_preview_frame(bytes: &[u8]) -> bool {
    bytes.len() > PROTOCOL_HEADER_BYTES
        && bytes[0..4] == MAGIC
        && bytes[4] == VERSION
        && bytes[5] == KIND_PREVIEW
        && bytes[16..20] == 0u32.to_le_bytes()
        && bytes[20..24] == 1u32.to_le_bytes()
}

/// `true` quando o quadro é um **slot HSPV** e não um frame de fallback.
#[must_use]
pub fn is_hspv_slot(bytes: &[u8]) -> bool {
    bytes.len() >= HSPV_HEADER_BYTES && bytes[0..4] == HSPV_MAGIC
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::preview::header::Geometry;

    fn pixels(geo: Geometry) -> Vec<u8> {
        (0..geo.tight_bytes()).map(|i| (i % 251) as u8).collect()
    }

    #[test]
    fn quadro_tem_cabecalho_do_protocolo_e_pixels_crus() {
        let geo = Geometry::new(32, 4).unwrap();
        let pixels = pixels(geo);
        let bytes = encode(7, geo, &pixels).unwrap();
        assert_eq!(&bytes[0..4], b"HSR1");
        assert_eq!(bytes[4], 1);
        assert_eq!(bytes[5], 2);
        assert_eq!(u16::from_le_bytes([bytes[6], bytes[7]]), 1, "bit 0: último chunk");
        assert_eq!(u32::from_le_bytes(bytes[8..12].try_into().unwrap()), 0, "prévia é transiente");
        assert_eq!(u32::from_le_bytes(bytes[12..16].try_into().unwrap()), 7, "blobId = frameId");
        assert_eq!(u32::from_le_bytes(bytes[16..20].try_into().unwrap()), 0);
        assert_eq!(u32::from_le_bytes(bytes[20..24].try_into().unwrap()), 1, "chunkCount = 1");
        assert_eq!(u32::from_le_bytes(bytes[24..28].try_into().unwrap()) as usize, pixels.len(), "payloadLen");
        assert_eq!(&bytes[PROTOCOL_HEADER_BYTES..], &pixels[..]);
        assert!(is_preview_frame(&bytes));
        assert!(!is_hspv_slot(&bytes), "frame de fallback não é slot HSPV");
    }

    #[test]
    fn previa_1080p_cabe_no_teto_de_16_mib() {
        let geo = Geometry::preview_1080p();
        assert_eq!(geo.tight_bytes(), 8_294_400);
        assert!(geo.tight_bytes() + PROTOCOL_HEADER_BYTES <= MAX_BINARY_FRAME_BYTES);
        let bytes = encode(1, geo, &pixels(geo)).unwrap();
        assert_eq!(bytes.len(), PROTOCOL_HEADER_BYTES + 8_294_400);
    }

    #[test]
    fn recusa_tamanho_errado_e_geometria_invalida() {
        let geo = Geometry::new(32, 4).unwrap();
        assert_eq!(encode(1, geo, &[0u8; 10]).unwrap_err(), WsError::FrameSize);
        let mut ruim = geo;
        ruim.width = 0;
        assert_eq!(encode(1, ruim, &[]).unwrap_err(), WsError::Geometry);
    }

    #[test]
    fn sink_e_latest_wins_e_conta_bytes() {
        let sink = WsSink::new();
        sink.publish(vec![1, 2, 3]);
        sink.publish(vec![4, 5]);
        let stats = sink.stats();
        assert_eq!(stats.published, 2);
        assert_eq!(stats.dropped, 1);
        assert_eq!(sink.take_latest(), Some(vec![4, 5]));
        assert_eq!(sink.take_latest(), None);
        assert_eq!(sink.stats().bytes_sent, 0, "sem envio, zero bytes no WebSocket");
        sink.note_sent(5);
        assert_eq!(sink.stats().bytes_sent, 5);
    }
}
