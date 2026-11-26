//! Cabeçalho de slot `HSPV` e geometria da prévia (`ARQUITETURA-RUST §3.8`).
//!
//! O cabeçalho tem **256 bytes** (não 40): o slot inteiro fica múltiplo de 256, o que mantém o
//! *payload* alinhado ao mesmo `stride` que o cabeçalho anuncia e deixa espaço reservado para a v2
//! sem mudar o `magic`. O layout é little-endian e os offsets abaixo são o contrato com
//! `apps/web/src/render/preview/channel.ts` — os dois lados mudam juntos.
//!
//! O `writeSeq` é o *seqlock* de `§3.5`: escritor grava ímpar, pixels/cabeçalho, par; leitor lê
//! antes e depois e descarta se ímpar ou se mudou. `frameId` e `timestampNs` são dois `u64`
//! separados — é justamente por isso que o *seqlock* os protege.
//!
//! **Cor (W36):** o `ldr` do grafo passou a guardar sRGB já codificado com dither no tonemap, então
//! `ColorSpace::Srgb` (0) — o padrão de [`Geometry::new`]/[`Geometry::preview_1080p`] — descreve os
//! bytes de verdade. O app (`preview/channel.ts` → `present/frame.ts`) não aplica LUT em sRGB.

use std::sync::atomic::{fence, Ordering};

/// `magic` do slot (`ARQUITETURA-RUST §3.8`).
pub const MAGIC: [u8; 4] = *b"HSPV";
/// Versão do cabeçalho; mudar o layout exige versão nova (`PROTOCOLO §9`).
pub const VERSION: u8 = 1;
/// Tamanho do cabeçalho de slot; múltiplo de 256 para o slot não quebrar o alinhamento.
pub const HEADER_BYTES: usize = 256;
/// `stride` é múltiplo de 256 (`copyBufferToTexture` exige `bytesPerRow` alinhado).
pub const STRIDE_ALIGN: u32 = 256;
/// Maior prévia em shm na v1.
pub const MAX_WIDTH: u32 = 1_920;
pub const MAX_HEIGHT: u32 = 1_080;
/// Slots do ring (`§3.8`).
pub const SLOTS: u32 = 3;

pub const OFFSET_MAGIC: usize = 0;
pub const OFFSET_VERSION: usize = 4;
pub const OFFSET_FORMAT: usize = 5;
pub const OFFSET_COLOR_SPACE: usize = 6;
pub const OFFSET_WIDTH: usize = 8;
pub const OFFSET_HEIGHT: usize = 12;
pub const OFFSET_STRIDE: usize = 16;
pub const OFFSET_WRITE_SEQ: usize = 20;
pub const OFFSET_FRAME_ID: usize = 24;
pub const OFFSET_TIMESTAMP_NS: usize = 32;
pub const OFFSET_FLAGS: usize = 40;

/// Formato dos pixels (`ARQUITETURA-RUST §3.8`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Rgba8 = 0,
    Bgra8 = 1,
}

impl Format {
    #[must_use]
    pub fn from_u8(value: u8) -> Option<Self> {
        match value {
            0 => Some(Self::Rgba8),
            1 => Some(Self::Bgra8),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_u8(self) -> u8 {
        self as u8
    }

    /// Bytes por pixel (só formatos de 4 bytes na v1).
    #[must_use]
    pub fn bytes_per_pixel(self) -> u32 {
        4
    }
}

/// Espaço de cor declarado no slot. W36: os bytes do LDR já são sRGB codificado (sem LUT no app).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColorSpace {
    Srgb = 0,
    Linear = 1,
}

impl ColorSpace {
    #[must_use]
    pub fn from_u8(value: u8) -> Option<Self> {
        match value {
            0 => Some(Self::Srgb),
            1 => Some(Self::Linear),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_u8(self) -> u8 {
        self as u8
    }
}

/// Falha de validação do cabeçalho/geometria. Todas caem em `shm_invalid` no protocolo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeaderError {
    /// Cabeçalho menor que [`HEADER_BYTES`].
    TooShort,
    /// `magic` diferente de `HSPV`.
    BadMagic,
    /// Versão diferente de [`VERSION`].
    BadVersion,
    /// `format` fora de `{RGBA8, BGRA8}`.
    BadFormat,
    /// `colorSpace` fora de `{srgb, linear}`.
    BadColorSpace,
    /// Dimensões fora de `1..=1920 × 1..=1080`.
    BadGeometry,
    /// `stride` diferente de `ceil(width × 4 / 256) × 256`.
    BadStride,
}

impl HeaderError {
    /// Código estável para log/`stats` (o fio só conhece `shm_invalid`, `§3.5` #7).
    #[must_use]
    pub fn detail(self) -> &'static str {
        match self {
            Self::TooShort => "header_too_short",
            Self::BadMagic => "bad_magic",
            Self::BadVersion => "bad_version",
            Self::BadFormat => "bad_format",
            Self::BadColorSpace => "bad_color_space",
            Self::BadGeometry => "bad_geometry",
            Self::BadStride => "bad_stride",
        }
    }
}

impl std::fmt::Display for HeaderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.detail())
    }
}

/// `stride = ceil(width × 4 / 256) × 256` (`§3.8`; 1920 → 7680, 1366 → 5632, 1000 → 4096).
#[must_use]
pub fn stride_for(width: u32) -> u32 {
    width.saturating_mul(4).div_ceil(STRIDE_ALIGN) * STRIDE_ALIGN
}

/// Geometria fixa por sessão: mudar a resolução da prévia exige segmento novo (`§3.5` #1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Geometry {
    pub width: u32,
    pub height: u32,
    pub format: Format,
    pub color_space: ColorSpace,
}

impl Geometry {
    /// Prévia RGBA8/sRGB dentro do limite de 1080p.
    pub fn new(width: u32, height: u32) -> Result<Self, HeaderError> {
        Self::with_format(width, height, Format::Rgba8, ColorSpace::Srgb)
    }

    pub fn with_format(width: u32, height: u32, format: Format, color_space: ColorSpace) -> Result<Self, HeaderError> {
        let geometry = Self {
            width,
            height,
            format,
            color_space,
        };
        geometry.validate()?;
        Ok(geometry)
    }

    /// Prévia 1920×1080 RGBA8/sRGB — o teto da v1.
    #[must_use]
    pub fn preview_1080p() -> Self {
        Self {
            width: MAX_WIDTH,
            height: MAX_HEIGHT,
            format: Format::Rgba8,
            color_space: ColorSpace::Srgb,
        }
    }

    pub fn validate(&self) -> Result<(), HeaderError> {
        if self.width == 0 || self.height == 0 || self.width > MAX_WIDTH || self.height > MAX_HEIGHT {
            return Err(HeaderError::BadGeometry);
        }
        if self.format.as_u8() > 1 || self.color_space.as_u8() > 1 {
            return Err(HeaderError::BadFormat);
        }
        Ok(())
    }

    #[must_use]
    pub fn stride(&self) -> u32 {
        stride_for(self.width)
    }

    /// Pixels com `stride` (o slot pode ter padding no fim da linha).
    #[must_use]
    pub fn payload_bytes(&self) -> usize {
        self.stride() as usize * self.height as usize
    }

    /// Pixels compactos (`width × 4 × height`), como o WebSocket de fallback exige.
    #[must_use]
    pub fn tight_bytes(&self) -> usize {
        self.width as usize * 4 * self.height as usize
    }

    #[must_use]
    pub fn slot_bytes(&self) -> usize {
        HEADER_BYTES + self.payload_bytes()
    }

    /// Tamanho fixo do segmento: `3 × (header + stride × height)`.
    #[must_use]
    pub fn segment_bytes(&self) -> usize {
        self.slot_bytes() * SLOTS as usize
    }
}

/// Cabeçalho decodificado. `write_seq` só aparece em leituras; o escritor o controla à parte.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Header {
    pub geometry: Geometry,
    pub frame_id: u64,
    pub timestamp_ns: u64,
    pub flags: u16,
    pub write_seq: u32,
}

impl Header {
    #[must_use]
    pub fn new(geometry: Geometry) -> Self {
        Self {
            geometry,
            frame_id: 0,
            timestamp_ns: 0,
            flags: 0,
            write_seq: 0,
        }
    }

    /// Campos que o escritor grava em toda publicação (o resto é estático).
    #[must_use]
    pub fn with_frame(mut self, frame_id: u64, timestamp_ns: u64, flags: u16) -> Self {
        self.frame_id = frame_id;
        self.timestamp_ns = timestamp_ns;
        self.flags = flags;
        self
    }

    /// Codifica o cabeçalho completo (256 bytes), com `writeSeq` par.
    pub fn encode(&self, out: &mut [u8]) -> Result<(), HeaderError> {
        if out.len() < HEADER_BYTES {
            return Err(HeaderError::TooShort);
        }
        self.geometry.validate()?;
        let bytes = &mut out[..HEADER_BYTES];
        bytes.fill(0);
        bytes[OFFSET_MAGIC..OFFSET_MAGIC + 4].copy_from_slice(&MAGIC);
        bytes[OFFSET_VERSION] = VERSION;
        bytes[OFFSET_FORMAT] = self.geometry.format.as_u8();
        bytes[OFFSET_COLOR_SPACE] = self.geometry.color_space.as_u8();
        write_u32(bytes, OFFSET_WIDTH, self.geometry.width);
        write_u32(bytes, OFFSET_HEIGHT, self.geometry.height);
        write_u32(bytes, OFFSET_STRIDE, self.geometry.stride());
        write_u32(bytes, OFFSET_WRITE_SEQ, self.write_seq & !1);
        write_u64(bytes, OFFSET_FRAME_ID, self.frame_id);
        write_u64(bytes, OFFSET_TIMESTAMP_NS, self.timestamp_ns);
        write_u16(bytes, OFFSET_FLAGS, self.flags);
        Ok(())
    }

    /// Valida magic/versão/geometria/`stride` **antes** de qualquer `mmap` (`§3.5` #7).
    pub fn decode(bytes: &[u8]) -> Result<Self, HeaderError> {
        if bytes.len() < HEADER_BYTES {
            return Err(HeaderError::TooShort);
        }
        if bytes[OFFSET_MAGIC..OFFSET_MAGIC + 4] != MAGIC {
            return Err(HeaderError::BadMagic);
        }
        if bytes[OFFSET_VERSION] != VERSION {
            return Err(HeaderError::BadVersion);
        }
        let format = Format::from_u8(bytes[OFFSET_FORMAT]).ok_or(HeaderError::BadFormat)?;
        let color_space = ColorSpace::from_u8(bytes[OFFSET_COLOR_SPACE]).ok_or(HeaderError::BadColorSpace)?;
        let width = read_u32(bytes, OFFSET_WIDTH);
        let height = read_u32(bytes, OFFSET_HEIGHT);
        let stride = read_u32(bytes, OFFSET_STRIDE);
        let geometry = Geometry::with_format(width, height, format, color_space)?;
        if stride != geometry.stride() {
            return Err(HeaderError::BadStride);
        }
        Ok(Self {
            geometry,
            frame_id: read_u64(bytes, OFFSET_FRAME_ID),
            timestamp_ns: read_u64(bytes, OFFSET_TIMESTAMP_NS),
            flags: read_u16(bytes, OFFSET_FLAGS),
            write_seq: read_u32(bytes, OFFSET_WRITE_SEQ),
        })
    }
}

/// Índice do slot no ring.
#[must_use]
pub fn slot_offset(geometry: Geometry, slot: usize) -> usize {
    let slot = slot % SLOTS as usize;
    geometry.slot_bytes() * slot
}

// ---------------------------------------------------------------------------
// Acesso ao slot mapeado
//
// O slot fica num `mmap` compartilhado entre processos: nada de `&mut [u8]` aliado — só `volatile`
// com barreiras explícitas, que é o que o *seqlock* de `§3.5` exige. `base` sempre aponta para o
// começo do slot (256-alinhado no arquivo; o `mmap` devolve página alinhada).
// ---------------------------------------------------------------------------

/// `writeSeq` corrente (leitura volátil, sem barreira: o chamador decide).
///
/// # Safety
/// `base` precisa apontar para um slot válido de pelo menos [`HEADER_BYTES`] e 4-alinhado.
#[must_use]
pub unsafe fn read_write_seq(base: *const u8) -> u32 {
    // SAFETY: contrato do chamador; offset 20 é 4-alinhado.
    unsafe { std::ptr::read_volatile(base.add(OFFSET_WRITE_SEQ).cast::<u32>()) }
}

/// Inicia a escrita: grava `writeSeq` ímpar e **depois** a barreira `Release`, para que os pixels
/// escritos na sequência não sejam observados antes do marcador ímpar (padrão Linux
/// `seq++; smp_wmb();`). Devolve o `seq` ímpar para o fechamento.
///
/// # Safety
/// Idem [`read_write_seq`]; só o escritor do segmento chama.
pub unsafe fn begin_write_seq(base: *mut u8) -> u32 {
    let seq = unsafe { read_write_seq(base) };
    let odd = seq | 1;
    // SAFETY: contrato do chamador; offset 20 é 4-alinhado.
    unsafe { std::ptr::write_volatile(base.add(OFFSET_WRITE_SEQ).cast::<u32>(), odd) };
    fence(Ordering::Release);
    odd
}

/// Fecha a escrita: barreira `Release` **antes** do marcador par. Sem isso, um observador em
/// aarch64 poderia ver `writeSeq` par antes dos pixels/cabeçalho do frame (MÉDIO-4).
///
/// # Safety
/// Idem [`read_write_seq`]; `odd` precisa vir de [`begin_write_seq`] do mesmo slot.
pub unsafe fn end_write_seq(base: *mut u8, odd: u32) {
    fence(Ordering::Release);
    // SAFETY: contrato do chamador; offset 20 é 4-alinhado.
    unsafe { std::ptr::write_volatile(base.add(OFFSET_WRITE_SEQ).cast::<u32>(), odd.wrapping_add(1)) };
}

/// Grava os campos que mudam por frame (`frameId`, `timestampNs`, `flags`).
///
/// # Safety
/// Idem [`write_write_seq`].
pub unsafe fn write_frame_meta(base: *mut u8, frame_id: u64, timestamp_ns: u64, flags: u16) {
    // SAFETY: offsets 24/32 são 8-alinhados e 40 é 2-alinhado dentro do slot 256-alinhado.
    unsafe {
        std::ptr::write_volatile(base.add(OFFSET_FRAME_ID).cast::<u64>(), frame_id);
        std::ptr::write_volatile(base.add(OFFSET_TIMESTAMP_NS).cast::<u64>(), timestamp_ns);
        std::ptr::write_volatile(base.add(OFFSET_FLAGS).cast::<u16>(), flags);
    }
}

/// Lê `(frameId, timestampNs, flags)` de um slot.
///
/// # Safety
/// Idem [`read_write_seq`].
#[must_use]
pub unsafe fn read_frame_meta(base: *const u8) -> (u64, u64, u16) {
    // SAFETY: contrato do chamador.
    unsafe {
        (
            std::ptr::read_volatile(base.add(OFFSET_FRAME_ID).cast::<u64>()),
            std::ptr::read_volatile(base.add(OFFSET_TIMESTAMP_NS).cast::<u64>()),
            std::ptr::read_volatile(base.add(OFFSET_FLAGS).cast::<u16>()),
        )
    }
}

/// Escreve os campos estáticos do cabeçalho (uma vez, na criação do segmento).
///
/// # Safety
/// `base` precisa apontar para um slot válido e ninguém pode estar lendo durante a criação.
pub unsafe fn init_slot(base: *mut u8, header: &Header) {
    let mut encoded = [0u8; HEADER_BYTES];
    if header.encode(&mut encoded).is_err() {
        return;
    }
    // SAFETY: contrato do chamador; `base` tem pelo menos HEADER_BYTES.
    unsafe { std::ptr::copy_nonoverlapping(encoded.as_ptr(), base, HEADER_BYTES) };
    fence(Ordering::Release);
}

pub(crate) fn read_u16(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
}

pub(crate) fn read_u32(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]])
}

pub(crate) fn read_u64(bytes: &[u8], offset: usize) -> u64 {
    let mut raw = [0u8; 8];
    raw.copy_from_slice(&bytes[offset..offset + 8]);
    u64::from_le_bytes(raw)
}

pub(crate) fn write_u16(bytes: &mut [u8], offset: usize, value: u16) {
    bytes[offset..offset + 2].copy_from_slice(&value.to_le_bytes());
}

pub(crate) fn write_u32(bytes: &mut [u8], offset: usize, value: u32) {
    bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
}

pub(crate) fn write_u64(bytes: &mut [u8], offset: usize, value: u64) {
    bytes[offset..offset + 8].copy_from_slice(&value.to_le_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stride_arredonda_para_256() {
        assert_eq!(stride_for(1920), 7680);
        assert_eq!(stride_for(1366), 5632);
        assert_eq!(stride_for(1000), 4096);
        assert_eq!(stride_for(1), 256);
        assert_eq!(stride_for(1920) % STRIDE_ALIGN, 0);
    }

    #[test]
    fn geometria_1080p_bate_com_o_tamanho_do_segmento_do_documento() {
        let geo = Geometry::preview_1080p();
        assert_eq!(geo.payload_bytes(), 1920 * 1080 * 4);
        assert_eq!(geo.slot_bytes(), HEADER_BYTES + 1920 * 1080 * 4);
        // §3.5 #1: 3 × (1920×1080×4) + 3 × header ≈ 23,7 MiB.
        assert_eq!(geo.segment_bytes(), 3 * (HEADER_BYTES + 1920 * 1080 * 4));
        let mib = geo.segment_bytes() as f64 / (1024.0 * 1024.0);
        assert!((23.7..24.0).contains(&mib), "segmento de 1080p ≈ 23,7 MiB, veio {mib}");
    }

    #[test]
    fn cabecalho_ida_e_volta() {
        let geo = Geometry::new(1366, 768).unwrap();
        let header = Header::new(geo).with_frame(7, 123_456, 1);
        let mut bytes = [0u8; HEADER_BYTES];
        header.encode(&mut bytes).unwrap();
        let decoded = Header::decode(&bytes).unwrap();
        assert_eq!(decoded.geometry, geo);
        assert_eq!(decoded.frame_id, 7);
        assert_eq!(decoded.timestamp_ns, 123_456);
        assert_eq!(decoded.flags, 1);
        assert_eq!(decoded.write_seq, 0);
        assert_eq!(decoded.geometry.stride(), 5632);
    }

    #[test]
    fn decode_recusa_magic_versao_stride_e_geometria_ruins() {
        let geo = Geometry::preview_1080p();
        let mut bytes = [0u8; HEADER_BYTES];
        Header::new(geo).encode(&mut bytes).unwrap();

        let mut ruim = bytes;
        ruim[OFFSET_MAGIC] = b'X';
        assert_eq!(Header::decode(&ruim), Err(HeaderError::BadMagic));

        let mut ruim = bytes;
        ruim[OFFSET_VERSION] = 9;
        assert_eq!(Header::decode(&ruim), Err(HeaderError::BadVersion));

        let mut ruim = bytes;
        write_u32(&mut ruim, OFFSET_STRIDE, 7600);
        assert_eq!(Header::decode(&ruim), Err(HeaderError::BadStride));

        let mut ruim = bytes;
        write_u32(&mut ruim, OFFSET_WIDTH, MAX_WIDTH + 1);
        assert_eq!(Header::decode(&ruim), Err(HeaderError::BadGeometry));

        let mut ruim = bytes;
        ruim[OFFSET_FORMAT] = 7;
        assert_eq!(Header::decode(&ruim), Err(HeaderError::BadFormat));

        assert_eq!(Header::decode(&bytes[..100]), Err(HeaderError::TooShort));
    }

    #[test]
    fn geometria_recusa_zero_e_acima_de_1080p() {
        assert_eq!(Geometry::new(0, 1080), Err(HeaderError::BadGeometry));
        assert_eq!(Geometry::new(1920, 0), Err(HeaderError::BadGeometry));
        assert_eq!(Geometry::new(1921, 1080), Err(HeaderError::BadGeometry));
        assert_eq!(Geometry::new(1920, 1081), Err(HeaderError::BadGeometry));
        assert!(Geometry::new(1920, 1080).is_ok());
    }

    #[test]
    fn offsets_do_cabecalho_sao_o_contrato_com_o_ts() {
        // Alterar estes números quebra `channel.ts` sem quebrar o Rust: o teste trava o layout.
        assert_eq!(HEADER_BYTES, 256);
        assert_eq!((OFFSET_MAGIC, OFFSET_VERSION, OFFSET_FORMAT, OFFSET_COLOR_SPACE), (0, 4, 5, 6));
        assert_eq!((OFFSET_WIDTH, OFFSET_HEIGHT, OFFSET_STRIDE, OFFSET_WRITE_SEQ), (8, 12, 16, 20));
        assert_eq!((OFFSET_FRAME_ID, OFFSET_TIMESTAMP_NS, OFFSET_FLAGS), (24, 32, 40));
    }
}
