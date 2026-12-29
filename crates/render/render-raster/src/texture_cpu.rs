//! Texturas do lado CPU: decode PNG/JPEG → RGBA8, cadeia de mips e cache LRU.
//!
//! Este módulo **não conhece `wgpu`**: entrega bytes prontos para o upload do F2.2. A cor de
//! textura chega em sRGB (`SPEC-COLOR-MANAGEMENT §1.2`) e os mips de albedo são gerados em
//! **linear** (`SPEC-COLOR-MANAGEMENT §7.3`, passo 1): decodifica pela EOTF exata, reduz e
//! reencoda uma única vez pela OETF exata (`SPEC-COLOR-MANAGEMENT §7.2`, item 4). Dados
//! lineares (roughness, máscaras) e normais têm mips por média simples; normais são
//! renormalizadas (`PLANO-F2 §2.2`). Nunca `pow(2.2)`.
//!
//! O cache é LRU por uso com orçamento em bytes (fecha `DV-67` para texturas).

use std::collections::HashMap;
use std::sync::{Arc, LazyLock};

use render_core::scene::NormalConvention;

use crate::upload::srgb_to_linear;

/// Imagem RGBA8 pronta para upload, linha a linha e sem padding.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CpuImage {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// Põe o mapa de normal na convenção OpenGL, que é a que o shader lê (`§3.5`).
///
/// Com `dx` o canal verde vem invertido (`+Y` = `-v`): aqui ele vira `255 - G`. Com `gl` nada muda.
/// Roda sobre a imagem já decodificada e **antes** da cadeia de mips, para que a média e a
/// renormalização sejam feitas na convenção final.
pub fn apply_normal_convention(image: &mut CpuImage, convention: NormalConvention) {
    if convention != NormalConvention::Dx {
        return;
    }
    for pixel in image.rgba.chunks_exact_mut(4) {
        pixel[1] = u8::MAX - pixel[1];
    }
}

/// Como a cadeia de mips trata os canais RGB.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MipKind {
    /// Cor sRGB: decodifica, reduz em linear e reencoda (EOTF/OETF exatas).
    SrgbColor,
    /// Cor sRGB com recorte alpha: preserva a fração de cobertura `alpha >= cutoff` nos níveis de mip.
    SrgbAlphaCoverage { cutoff: f32 },
    /// Dado linear (roughness, máscara, …): média simples.
    LinearData,
    /// Normal map: média, renormalização e reencode em `[0,255]`.
    Normal,
}

/// Falha ao obter uma textura na CPU.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TextureError {
    Decode(String),
    Unsupported(String),
    Empty,
}

impl std::fmt::Display for TextureError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Decode(message) => write!(f, "decode: {message}"),
            Self::Unsupported(message) => write!(f, "não suportado: {message}"),
            Self::Empty => write!(f, "imagem vazia"),
        }
    }
}

impl std::error::Error for TextureError {}

// spec: SPEC-COLOR-MANAGEMENT §7.2 (canal 8-bit normalizado)
const BYTE_MAX: f32 = 255.0;
// spec: SPEC-COLOR-MANAGEMENT §7.2 (OETF sRGB exata; a EOTF vem de `upload::srgb_to_linear`)
const SRGB_EOTF_SLOPE: f32 = 12.92;
// spec: SPEC-COLOR-MANAGEMENT §7.2 (OETF sRGB exata)
const SRGB_EOTF_OFFSET: f32 = 0.055;
// spec: SPEC-COLOR-MANAGEMENT §7.2 (OETF sRGB exata)
const SRGB_EOTF_SCALE: f32 = 1.055;
// spec: SPEC-COLOR-MANAGEMENT §7.2 (OETF sRGB exata)
const SRGB_OETF_KNEE: f32 = 0.003_130_8;
// spec: SPEC-COLOR-MANAGEMENT §7.2 (OETF sRGB exata)
const SRGB_OETF_INV_GAMMA: f32 = 1.0 / 2.4;
// spec: PLANO-F2 §2.2 (normal map: [0,255] ↔ [-1,1])
const NORMAL_DECODE_SCALE: f32 = 2.0;
// spec: PLANO-F2 §2.2 (normal map: [0,255] ↔ [-1,1])
const NORMAL_DECODE_BIAS: f32 = 1.0;
// spec: PLANO-F2 §2.2 (normal map: [-1,1] ↔ [0,255])
const NORMAL_ENCODE_HALF: f32 = 0.5;
// spec: PLANO-F2 §2.2 (comprimento degenerado cai no +Z declarado)
const NORMAL_EPSILON: f32 = 1e-6;

/// OETF sRGB exata: `c <= 0,0031308 → 12,92·c`, senão `1,055·c^(1/2,4) − 0,055`.
fn linear_to_srgb(value: f32) -> f32 {
    if value <= SRGB_OETF_KNEE {
        SRGB_EOTF_SLOPE * value
    } else {
        SRGB_EOTF_SCALE * value.powf(SRGB_OETF_INV_GAMMA) - SRGB_EOTF_OFFSET
    }
}

fn decode_error(error: png::DecodingError) -> TextureError {
    TextureError::Decode(error.to_string())
}

/// Decodifica um PNG 8-bit (cinza, cinza+alfa, paleta, RGB ou RGBA) para RGBA8.
///
/// `Transformations::EXPAND` expande paleta e `tRNS`; cinza vira `R=G=B` e a ausência de alfa
/// vira 255. PNG de 16 bits é recusado como [`TextureError::Unsupported`].
pub fn decode_png_rgba8(bytes: &[u8]) -> Result<CpuImage, TextureError> {
    let mut decoder = png::Decoder::new(bytes);
    decoder.set_transformations(png::Transformations::EXPAND);
    let mut reader = decoder.read_info().map_err(decode_error)?;
    let (header_width, header_height, bit_depth) = {
        let info = reader.info();
        (info.width, info.height, info.bit_depth)
    };
    if bit_depth == png::BitDepth::Sixteen {
        return Err(TextureError::Unsupported("png de 16 bits".to_owned()));
    }
    if header_width == 0 || header_height == 0 {
        return Err(TextureError::Empty);
    }

    let mut buffer = vec![0_u8; reader.output_buffer_size()];
    let frame = reader.next_frame(&mut buffer).map_err(decode_error)?;
    if frame.width == 0 || frame.height == 0 {
        return Err(TextureError::Empty);
    }
    let data = &buffer[..frame.buffer_size()];
    let mut rgba = Vec::with_capacity(frame.width as usize * frame.height as usize * 4);
    match frame.color_type {
        png::ColorType::Grayscale => {
            for &value in data {
                rgba.extend_from_slice(&[value, value, value, u8::MAX]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for pixel in data.chunks_exact(2) {
                rgba.extend_from_slice(&[pixel[0], pixel[0], pixel[0], pixel[1]]);
            }
        }
        png::ColorType::Rgb => {
            for pixel in data.chunks_exact(3) {
                rgba.extend_from_slice(&[pixel[0], pixel[1], pixel[2], u8::MAX]);
            }
        }
        png::ColorType::Rgba => rgba.extend_from_slice(data),
        png::ColorType::Indexed => {
            return Err(TextureError::Unsupported("paleta não expandida".to_owned()));
        }
    }
    Ok(CpuImage {
        width: frame.width,
        height: frame.height,
        rgba,
    })
}

/// Decodifica um JPEG 8-bit (baseline ou progressivo, cinza/RGB) para RGBA8.
///
/// O catálogo entrega `image/jpeg`; o Android/desktop/web precisam do mesmo resultado, então o
/// decoder roda sem SIMD (`zune-jpeg` com `default-features = false`) e a conversão de cinza replica
/// o valor nos três canais, com alfa 255. Cores fora de cinza/RGB (CMYK) são recusadas como
/// [`TextureError::Unsupported`]; arquivo inválido vira [`TextureError::Decode`], nunca panic.
pub fn decode_jpeg_rgba8(bytes: &[u8]) -> Result<CpuImage, TextureError> {
    let mut decoder = zune_jpeg::JpegDecoder::new(bytes);
    let pixels = decoder.decode().map_err(|error| TextureError::Decode(error.to_string()))?;
    let info = decoder.info().ok_or_else(|| TextureError::Decode("JPEG sem cabeçalho válido".to_owned()))?;
    let colorspace = decoder
        .get_output_colorspace()
        .ok_or_else(|| TextureError::Decode("JPEG sem espaço de cor".to_owned()))?;
    let width = u32::from(info.width);
    let height = u32::from(info.height);
    if width == 0 || height == 0 {
        return Err(TextureError::Empty);
    }
    let expected = width as usize * height as usize * colorspace.num_components();
    if pixels.len() != expected {
        return Err(TextureError::Decode(format!(
            "JPEG decodificou {} bytes, esperava {expected} para {width}x{height} {colorspace:?}",
            pixels.len()
        )));
    }
    let rgba = match colorspace {
        zune_jpeg::zune_core::colorspace::ColorSpace::RGB => {
            let mut rgba = Vec::with_capacity(width as usize * height as usize * 4);
            for pixel in pixels.chunks_exact(3) {
                rgba.extend_from_slice(&[pixel[0], pixel[1], pixel[2], u8::MAX]);
            }
            rgba
        }
        zune_jpeg::zune_core::colorspace::ColorSpace::Luma => {
            let mut rgba = Vec::with_capacity(width as usize * height as usize * 4);
            for &value in &pixels {
                rgba.extend_from_slice(&[value, value, value, u8::MAX]);
            }
            rgba
        }
        zune_jpeg::zune_core::colorspace::ColorSpace::RGBA => pixels,
        other => return Err(TextureError::Unsupported(format!("jpeg em {other:?} (use cinza, RGB ou RGBA)"))),
    };
    Ok(CpuImage { width, height, rgba })
}

/// Decodifica um WebP (com ou sem perdas, RGB ou RGBA) para RGBA8 em Rust puro.
///
/// Sem alfa, expande RGB para RGBA com alfa 255. Arquivo inválido ou vazio vira erro tratado,
/// nunca panic.
pub fn decode_webp_rgba8(bytes: &[u8]) -> Result<CpuImage, TextureError> {
    let cursor = std::io::Cursor::new(bytes);
    let mut decoder = image_webp::WebPDecoder::new(cursor).map_err(|error| TextureError::Decode(error.to_string()))?;
    let (width, height) = decoder.dimensions();
    if width == 0 || height == 0 {
        return Err(TextureError::Empty);
    }
    let has_alpha = decoder.has_alpha();
    let buffer_size = decoder
        .output_buffer_size()
        .ok_or_else(|| TextureError::Decode("WebP com dimensões acima do limite".to_owned()))?;
    let mut pixels = vec![0_u8; buffer_size];
    decoder.read_image(&mut pixels).map_err(|error| TextureError::Decode(error.to_string()))?;
    let rgba = if has_alpha {
        let expected = width as usize * height as usize * 4;
        if pixels.len() != expected {
            return Err(TextureError::Decode(format!(
                "WebP RGBA decodificou {} bytes, esperava {expected} para {width}x{height}",
                pixels.len()
            )));
        }
        pixels
    } else {
        let expected = width as usize * height as usize * 3;
        if pixels.len() != expected {
            return Err(TextureError::Decode(format!(
                "WebP RGB decodificou {} bytes, esperava {expected} para {width}x{height}",
                pixels.len()
            )));
        }
        let mut rgba = Vec::with_capacity(width as usize * height as usize * 4);
        for pixel in pixels.chunks_exact(3) {
            rgba.extend_from_slice(&[pixel[0], pixel[1], pixel[2], u8::MAX]);
        }
        rgba
    };
    Ok(CpuImage { width, height, rgba })
}

/// Limita a textura a `max_side` px por eixo (proporcional), usando reduções 2× e reamostragem
/// respeitando `kind` (sRGB linearizado, dado linear ou normal renormalizada). `0` ou imagem já
/// menor devolve uma cópia inalterada.
#[must_use]
pub fn downscale_to_max_side(base: &CpuImage, max_side: u32, kind: MipKind) -> CpuImage {
    if max_side == 0 || base.width == 0 || base.height == 0 || (base.width <= max_side && base.height <= max_side) {
        return base.clone();
    }
    let mut current = std::borrow::Cow::Borrowed(base);
    while (current.width / 2).max(1) >= max_side || (current.height / 2).max(1) >= max_side {
        if current.width <= max_side && current.height <= max_side {
            break;
        }
        current = std::borrow::Cow::Owned(downsample(&current, kind));
    }
    if current.width <= max_side && current.height <= max_side {
        return current.into_owned();
    }
    let (tw, th) = if current.width >= current.height {
        let th = ((u64::from(current.height) * u64::from(max_side)) / u64::from(current.width)).max(1) as u32;
        (max_side, th)
    } else {
        let tw = ((u64::from(current.width) * u64::from(max_side)) / u64::from(current.height)).max(1) as u32;
        (tw, max_side)
    };
    let mut rgba = vec![0_u8; tw as usize * th as usize * 4];
    for y in 0..th {
        let sy = ((f32::from(y as u16) + 0.5) * current.height as f32 / th as f32 - 0.5).clamp(0.0, (current.height - 1) as f32);
        let y0 = sy.floor() as u32;
        let y1 = (y0 + 1).min(current.height - 1);
        for x in 0..tw {
            let sx = ((f32::from(x as u16) + 0.5) * current.width as f32 / tw as f32 - 0.5).clamp(0.0, (current.width - 1) as f32);
            let x0 = sx.floor() as u32;
            let x1 = (x0 + 1).min(current.width - 1);
            let samples = [
                texel(&current, x0, y0),
                texel(&current, x1, y0),
                texel(&current, x0, y1),
                texel(&current, x1, y1),
            ];
            let out = match kind {
                MipKind::SrgbColor | MipKind::SrgbAlphaCoverage { .. } => mip_srgb(&samples),
                MipKind::LinearData => mip_linear(&samples),
                MipKind::Normal => mip_normal(&samples),
            };
            let off = (y as usize * tw as usize + x as usize) * 4;
            rgba[off..off + 4].copy_from_slice(&out);
        }
    }
    CpuImage { width: tw, height: th, rgba }
}

/// Cadeia de mips; o nível 0 é cópia da base e a cadeia termina em 1×1.
#[must_use]
pub fn mip_chain(base: &CpuImage, kind: MipKind) -> Vec<CpuImage> {
    mip_chain_owned(base.clone(), kind)
}

/// Como [`mip_chain`], com a base movida para o nível 0 (sem cópia).
#[must_use]
pub fn mip_chain_owned(base: CpuImage, kind: MipKind) -> Vec<CpuImage> {
    let target_cov = match kind {
        MipKind::SrgbAlphaCoverage { cutoff } => alpha_coverage_fraction(&base, cutoff),
        _ => None,
    };
    let vazia = base.width == 0 || base.height == 0;
    let mut chain = vec![base];
    if !vazia {
        loop {
            let last = &chain[chain.len() - 1];
            if last.width <= 1 && last.height <= 1 {
                break;
            }
            let mut next = downsample(last, kind);
            if let (MipKind::SrgbAlphaCoverage { cutoff }, Some(target)) = (kind, target_cov) {
                rescale_alpha_to_coverage(&mut next, cutoff, target);
            }
            chain.push(next);
        }
    }
    chain
}

fn alpha_coverage_fraction(image: &CpuImage, cutoff: f32) -> Option<f32> {
    let total = (image.width as usize) * (image.height as usize);
    if total == 0 {
        return None;
    }
    let thresh = (cutoff.clamp(0.0, 1.0) * BYTE_MAX).round();
    let covered = image.rgba.chunks_exact(4).filter(|px| f32::from(px[3]) >= thresh).count();
    let frac = covered as f32 / total as f32;
    (frac > 0.0 && frac < 1.0).then_some(frac)
}

fn rescale_alpha_to_coverage(image: &mut CpuImage, cutoff: f32, target_frac: f32) {
    let total = (image.width as usize) * (image.height as usize);
    if total == 0 {
        return;
    }
    let thresh = (cutoff.clamp(0.0, 1.0) * BYTE_MAX).round();
    // A cobertura só depende de quantos texels há de cada alfa: a busca lê o histograma, não a imagem.
    let mut histogram = [0_usize; 256];
    for px in image.rgba.chunks_exact(4) {
        histogram[usize::from(px[3])] += 1;
    }
    let mut lo = 0.1_f32;
    let mut hi = 4.0_f32;
    for _ in 0..10 {
        let mid = 0.5 * (lo + hi);
        let covered: usize = (0..=u8::MAX)
            .filter(|&alpha| (f32::from(alpha) * mid).min(BYTE_MAX) >= thresh)
            .map(|alpha| histogram[usize::from(alpha)])
            .sum();
        let frac = covered as f32 / total as f32;
        if frac < target_frac {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let scale = 0.5 * (lo + hi);
    for px in image.rgba.chunks_exact_mut(4) {
        px[3] = (f32::from(px[3]) * scale).round().clamp(0.0, BYTE_MAX) as u8;
    }
}

/// Reduz um nível: `max(1, floor(w/2))` × `max(1, floor(h/2))`, bloco 2×2 com borda repetida.
fn downsample(src: &CpuImage, kind: MipKind) -> CpuImage {
    let width = (src.width / 2).max(1);
    let height = (src.height / 2).max(1);
    let mut rgba = vec![0_u8; width as usize * height as usize * 4];
    for y in 0..height {
        for x in 0..width {
            let sx0 = 2 * x;
            let sx1 = (2 * x + 1).min(src.width - 1);
            let sy0 = 2 * y;
            let sy1 = (2 * y + 1).min(src.height - 1);
            let samples = [texel(src, sx0, sy0), texel(src, sx1, sy0), texel(src, sx0, sy1), texel(src, sx1, sy1)];
            let out = match kind {
                MipKind::SrgbColor | MipKind::SrgbAlphaCoverage { .. } => mip_srgb(&samples),
                MipKind::LinearData => mip_linear(&samples),
                MipKind::Normal => mip_normal(&samples),
            };
            let offset = (y as usize * width as usize + x as usize) * 4;
            rgba[offset..offset + 4].copy_from_slice(&out);
        }
    }
    CpuImage { width, height, rgba }
}

fn texel(image: &CpuImage, x: u32, y: u32) -> [u8; 4] {
    let offset = (y as usize * image.width as usize + x as usize) * 4;
    [image.rgba[offset], image.rgba[offset + 1], image.rgba[offset + 2], image.rgba[offset + 3]]
}

fn mip_linear(samples: &[[u8; 4]; 4]) -> [u8; 4] {
    [
        mean_channel(samples, 0),
        mean_channel(samples, 1),
        mean_channel(samples, 2),
        mean_channel(samples, 3),
    ]
}

fn mip_srgb(samples: &[[u8; 4]; 4]) -> [u8; 4] {
    [
        mean_srgb_channel(samples, 0),
        mean_srgb_channel(samples, 1),
        mean_srgb_channel(samples, 2),
        mean_channel(samples, 3),
    ]
}

fn mip_normal(samples: &[[u8; 4]; 4]) -> [u8; 4] {
    let mut sum = [0.0_f32; 3];
    for sample in samples {
        for (accumulator, channel) in sum.iter_mut().zip(&sample[..3]) {
            *accumulator += f32::from(*channel) / BYTE_MAX * NORMAL_DECODE_SCALE - NORMAL_DECODE_BIAS;
        }
    }
    // spec: PLANO-F2 §2.2 (média do bloco 2×2 antes da renormalização)
    let mut vector = [sum[0] / 4.0, sum[1] / 4.0, sum[2] / 4.0];
    let length = (vector[0] * vector[0] + vector[1] * vector[1] + vector[2] * vector[2]).sqrt();
    if length < NORMAL_EPSILON {
        // spec: PLANO-F2 §2.2 (normal degenerada → +Z declarado)
        vector = [0.0, 0.0, 1.0];
    } else {
        vector = [vector[0] / length, vector[1] / length, vector[2] / length];
    }
    let encode = |value: f32| -> u8 { ((value * NORMAL_ENCODE_HALF + NORMAL_ENCODE_HALF) * BYTE_MAX).round().clamp(0.0, BYTE_MAX) as u8 };
    [encode(vector[0]), encode(vector[1]), encode(vector[2]), mean_channel(samples, 3)]
}

fn mean_srgb_channel(samples: &[[u8; 4]; 4], channel: usize) -> u8 {
    // spec: SPEC-COLOR-MANAGEMENT §7.3 (média de 4 amostras em linear)
    let tables = &*SRGB_TABLES;
    let linear = samples.iter().map(|sample| tables.decode[usize::from(sample[channel])]).sum::<f32>() / 4.0;
    tables.encode(linear)
}

/// Divisões de `[0, 1]` no índice de partida da codificação sRGB (cada uma cobre no máximo um byte).
const SRGB_ENCODE_BINS: usize = 4096;

/// EOTF e OETF sRGB de 8 bits tabeladas. O resultado é o mesmo byte das fórmulas exatas: a
/// decodificação guarda os 256 valores e a codificação guarda, para cada byte, o menor `f32` que
/// arredonda para ele.
struct SrgbTables {
    decode: [f32; 256],
    /// `threshold[b]` = menor linear cujo byte codificado é `>= b`.
    threshold: [f32; 256],
    /// Byte do início de cada divisão de `[0, 1]`.
    start: Vec<u8>,
}

static SRGB_TABLES: LazyLock<SrgbTables> = LazyLock::new(SrgbTables::new);

/// Byte sRGB de um valor linear pela OETF exata.
fn encode_srgb_exact(linear: f32) -> u8 {
    (linear_to_srgb(linear) * BYTE_MAX).round().clamp(0.0, BYTE_MAX) as u8
}

impl SrgbTables {
    fn new() -> Self {
        let decode = std::array::from_fn(|byte| srgb_to_linear(byte as f32 / BYTE_MAX));
        // Bissecção nos bits: `f32` positivos têm a mesma ordem dos seus bits.
        let threshold = std::array::from_fn(|byte| {
            let (mut lo, mut hi) = (0_u32, 1.0_f32.to_bits());
            while lo < hi {
                let mid = lo + (hi - lo) / 2;
                if usize::from(encode_srgb_exact(f32::from_bits(mid))) >= byte {
                    hi = mid;
                } else {
                    lo = mid + 1;
                }
            }
            f32::from_bits(lo)
        });
        let start = (0..=SRGB_ENCODE_BINS)
            .map(|bin| encode_srgb_exact(bin as f32 / SRGB_ENCODE_BINS as f32))
            .collect();
        Self { decode, threshold, start }
    }

    /// Byte sRGB de `linear` em `[0, 1]` (média de valores decodificados).
    #[inline]
    fn encode(&self, linear: f32) -> u8 {
        let mut byte = self.start[(linear * SRGB_ENCODE_BINS as f32) as usize];
        while byte < u8::MAX && linear >= self.threshold[usize::from(byte) + 1] {
            byte += 1;
        }
        byte
    }
}

fn mean_channel(samples: &[[u8; 4]; 4], channel: usize) -> u8 {
    mean_byte([samples[0][channel], samples[1][channel], samples[2][channel], samples[3][channel]])
}

/// Média simples de quatro bytes, arredondando o meio para cima.
fn mean_byte(values: [u8; 4]) -> u8 {
    // spec: SPEC-COLOR-MANAGEMENT §7.2 (média de 4 amostras, meio sobe)
    let sum: u32 = values.iter().map(|&value| u32::from(value)).sum();
    ((sum + 2) / 4) as u8
}

struct CacheEntry {
    chain: Arc<Vec<CpuImage>>,
    cost: u64,
    last_used: u64,
}

/// Cache LRU de cadeias de mips com orçamento em bytes.
pub struct TextureCache {
    budget_bytes: u64,
    bytes: u64,
    clock: u64,
    entries: HashMap<String, CacheEntry>,
}

impl TextureCache {
    #[must_use]
    pub fn new(budget_bytes: u64) -> Self {
        Self {
            budget_bytes,
            bytes: 0,
            clock: 0,
            entries: HashMap::new(),
        }
    }

    /// Insere/substitui uma cadeia. Devolve `false` (sem mudança) se ela sozinha exceder o
    /// orçamento; caso contrário evicta as entradas menos recentemente usadas.
    pub fn insert(&mut self, key: &str, chain: Arc<Vec<CpuImage>>) -> bool {
        let cost: u64 = chain.iter().map(|image| image.rgba.len() as u64).sum();
        if cost > self.budget_bytes {
            return false;
        }
        if let Some(previous) = self.entries.remove(key) {
            self.bytes -= previous.cost;
        }
        while self.bytes + cost > self.budget_bytes {
            let Some(oldest) = self.entries.iter().min_by_key(|(_, entry)| entry.last_used).map(|(key, _)| key.clone()) else {
                break;
            };
            if let Some(removed) = self.entries.remove(&oldest) {
                self.bytes -= removed.cost;
            }
        }
        self.clock += 1;
        self.entries.insert(
            key.to_owned(),
            CacheEntry {
                chain,
                cost,
                last_used: self.clock,
            },
        );
        self.bytes += cost;
        true
    }

    /// Remove uma cadeia (textura substituída). Devolve `true` se a chave existia.
    pub fn remove(&mut self, key: &str) -> bool {
        match self.entries.remove(key) {
            Some(removed) => {
                self.bytes -= removed.cost;
                true
            }
            None => false,
        }
    }

    /// Remove todas as cadeias cujo identificador começa com `prefix`.
    pub fn remove_prefix(&mut self, prefix: &str) -> usize {
        let mut removed_count = 0usize;
        let mut removed_bytes = 0u64;
        self.entries.retain(|k, v| {
            if k.starts_with(prefix) {
                removed_count += 1;
                removed_bytes += v.cost;
                false
            } else {
                true
            }
        });
        self.bytes = self.bytes.saturating_sub(removed_bytes);
        removed_count
    }

    /// `true` se a chave está residente (não conta como uso).
    #[must_use]
    pub fn contains(&self, key: &str) -> bool {
        self.entries.contains_key(key)
    }

    /// Busca e marca a cadeia como usada agora.
    pub fn get(&mut self, key: &str) -> Option<Arc<Vec<CpuImage>>> {
        self.clock += 1;
        let now = self.clock;
        let entry = self.entries.get_mut(key)?;
        entry.last_used = now;
        Some(Arc::clone(&entry.chain))
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Soma de `rgba.len()` de todos os níveis de todas as cadeias residentes.
    #[must_use]
    pub fn bytes(&self) -> u64 {
        self.bytes
    }

    /// Esvazia o cache (ex.: troca do limite máximo de resolução de texturas).
    pub fn clear(&mut self) {
        self.entries.clear();
        self.bytes = 0;
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png_bytes(width: u32, height: u32, color: png::ColorType, depth: png::BitDepth, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, width, height);
            encoder.set_color(color);
            encoder.set_depth(depth);
            let mut writer = encoder.write_header().expect("header PNG");
            writer.write_image_data(data).expect("dados PNG");
        }
        out
    }

    fn chain_with_bytes(bytes: usize) -> Arc<Vec<CpuImage>> {
        Arc::new(vec![CpuImage {
            width: 1,
            height: 1,
            rgba: vec![0; bytes],
        }])
    }

    #[test]
    fn decode_rgba_preserva_os_bytes() {
        let png = png_bytes(2, 1, png::ColorType::Rgba, png::BitDepth::Eight, &[10, 20, 30, 40, 50, 60, 70, 80]);
        let image = decode_png_rgba8(&png).expect("RGBA 8-bit");
        assert_eq!(
            image,
            CpuImage {
                width: 2,
                height: 1,
                rgba: vec![10, 20, 30, 40, 50, 60, 70, 80],
            }
        );
    }

    #[test]
    fn decode_rgb_preenche_alfa_com_255() {
        let png = png_bytes(2, 1, png::ColorType::Rgb, png::BitDepth::Eight, &[1, 2, 3, 4, 5, 6]);
        let image = decode_png_rgba8(&png).expect("RGB 8-bit");
        assert_eq!(image.rgba, vec![1, 2, 3, 255, 4, 5, 6, 255]);
    }

    #[test]
    fn decode_cinza_replica_nos_tres_canais() {
        let png = png_bytes(2, 1, png::ColorType::Grayscale, png::BitDepth::Eight, &[7, 200]);
        let image = decode_png_rgba8(&png).expect("cinza 8-bit");
        assert_eq!(image.rgba, vec![7, 7, 7, 255, 200, 200, 200, 255]);
    }

    #[test]
    fn decode_cinza_com_alfa_preserva_o_alfa() {
        let png = png_bytes(2, 1, png::ColorType::GrayscaleAlpha, png::BitDepth::Eight, &[5, 100, 200, 50]);
        let image = decode_png_rgba8(&png).expect("cinza+alfa 8-bit");
        assert_eq!(image.rgba, vec![5, 5, 5, 100, 200, 200, 200, 50]);
    }

    #[test]
    fn decode_paleta_expande_para_rgb() {
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, 2, 1);
            encoder.set_color(png::ColorType::Indexed);
            encoder.set_depth(png::BitDepth::Eight);
            encoder.set_palette(vec![10, 20, 30, 40, 50, 60]);
            let mut writer = encoder.write_header().expect("header PNG");
            writer.write_image_data(&[0, 1]).expect("índices");
        }
        let image = decode_png_rgba8(&out).expect("paleta 8-bit");
        assert_eq!(image.rgba, vec![10, 20, 30, 255, 40, 50, 60, 255]);
    }

    #[test]
    fn decode_png_de_16_bits_e_unsupported() {
        let png = png_bytes(1, 1, png::ColorType::Grayscale, png::BitDepth::Sixteen, &[0, 255]);
        assert_eq!(decode_png_rgba8(&png), Err(TextureError::Unsupported("png de 16 bits".to_owned())));
    }

    #[test]
    fn decode_webp_rgb_e_rgba_preservam_pixels() {
        let mut rgb_bytes = Vec::new();
        image_webp::WebPEncoder::new(&mut rgb_bytes)
            .encode(&[10, 20, 30, 40, 50, 60], 2, 1, image_webp::ColorType::Rgb8)
            .expect("encode WebP RGB");
        let rgb = decode_webp_rgba8(&rgb_bytes).expect("decode WebP RGB");
        assert_eq!(
            rgb,
            CpuImage {
                width: 2,
                height: 1,
                rgba: vec![10, 20, 30, 255, 40, 50, 60, 255],
            }
        );

        let mut rgba_bytes = Vec::new();
        image_webp::WebPEncoder::new(&mut rgba_bytes)
            .encode(&[1, 2, 3, 128, 250, 200, 100, 64], 2, 1, image_webp::ColorType::Rgba8)
            .expect("encode WebP RGBA");
        let rgba = decode_webp_rgba8(&rgba_bytes).expect("decode WebP RGBA");
        assert_eq!(
            rgba,
            CpuImage {
                width: 2,
                height: 1,
                rgba: vec![1, 2, 3, 128, 250, 200, 100, 64],
            }
        );
    }

    #[test]
    fn decode_webp_invalido_vira_erro_de_decode() {
        assert!(matches!(decode_webp_rgba8(&[]), Err(TextureError::Decode(_))));
        assert!(matches!(decode_webp_rgba8(b"RIFF\x00\x00\x00\x00WEBPVP8 "), Err(TextureError::Decode(_))));
    }

    #[test]
    fn decode_bytes_invalidos_e_erro_de_decode() {
        assert!(matches!(decode_png_rgba8(&[]), Err(TextureError::Decode(_))));
        assert!(matches!(decode_png_rgba8(b"isto nao e um png"), Err(TextureError::Decode(_))));
    }

    #[test]
    fn mip_srgb_mede_em_linear_e_reencoda() {
        // Preto e branco alternados: média linear = 0,5; OETF(0,5)·255 = 187,5 → 188.
        let base = CpuImage {
            width: 2,
            height: 2,
            rgba: vec![0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255],
        };
        let chain = mip_chain(&base, MipKind::SrgbColor);
        assert_eq!(chain.len(), 2);
        assert_eq!((chain[1].width, chain[1].height), (1, 1));
        assert_eq!(chain[1].rgba, vec![188, 188, 188, 255]);
        assert_eq!(chain[0], base, "nível 0 é cópia da base");
    }

    #[test]
    fn mip_linear_usa_media_simples() {
        // 127,5 arredonda o meio para cima → 128.
        let base = CpuImage {
            width: 2,
            height: 2,
            rgba: vec![0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255],
        };
        let chain = mip_chain(&base, MipKind::LinearData);
        assert_eq!(chain[1].rgba, vec![128, 128, 128, 255]);
    }

    #[test]
    fn mip_normal_renormaliza_o_vetor() {
        // (128,128,255) → n ≈ (0,00392, 0,00392, 1,0); reencode volta a (128,128,255).
        let texel = [128_u8, 128, 255, 255];
        let base = CpuImage {
            width: 2,
            height: 2,
            rgba: [texel, texel, texel, texel].concat(),
        };
        let chain = mip_chain(&base, MipKind::Normal);
        assert_eq!(chain[1].rgba, vec![128, 128, 255, 255]);
    }

    #[test]
    fn dx_inverte_so_o_verde() {
        let mut image = CpuImage {
            width: 1,
            height: 1,
            rgba: vec![128, 200, 255, 255],
        };
        apply_normal_convention(&mut image, NormalConvention::Dx);
        assert_eq!(image.rgba, vec![128, 55, 255, 255]);
    }

    #[test]
    fn gl_nao_altera_a_imagem() {
        let mut image = CpuImage {
            width: 1,
            height: 1,
            rgba: vec![128, 200, 255, 255],
        };
        apply_normal_convention(&mut image, NormalConvention::Gl);
        assert_eq!(image.rgba, vec![128, 200, 255, 255]);
    }

    #[test]
    fn dx_em_textura_2x2_inverte_cada_verde_e_preserva_r_b_a() {
        let mut image = CpuImage {
            width: 2,
            height: 2,
            rgba: vec![0, 0, 0, 0, 255, 255, 255, 255, 10, 20, 30, 128, 128, 128, 128, 7],
        };
        apply_normal_convention(&mut image, NormalConvention::Dx);
        assert_eq!(image.rgba, vec![0, 255, 0, 0, 255, 0, 255, 255, 10, 235, 30, 128, 128, 127, 128, 7]);
    }

    #[test]
    fn dx_antes_dos_mips_gera_o_mesmo_mip_que_gl_e_renormaliza() {
        // Mesmos normais nas duas convenções: a versão DX tem o verde invertido.
        let gl = CpuImage {
            width: 2,
            height: 2,
            rgba: vec![200, 60, 230, 255, 60, 200, 230, 255, 128, 128, 255, 255, 180, 90, 220, 255],
        };
        let mut dx = CpuImage {
            width: 2,
            height: 2,
            rgba: vec![200, 195, 230, 255, 60, 55, 230, 255, 128, 127, 255, 255, 180, 165, 220, 255],
        };
        apply_normal_convention(&mut dx, NormalConvention::Dx);
        assert_eq!(dx.rgba, gl.rgba);

        let chain_dx = mip_chain(&dx, MipKind::Normal);
        let chain_gl = mip_chain(&gl, MipKind::Normal);
        assert_eq!(chain_dx[1].rgba, chain_gl[1].rgba);

        // O vetor do mip continua unitário (não degenera) e decodifica perto de comprimento 1.
        let mip = &chain_dx[1].rgba;
        let decode = |byte: u8| f32::from(byte) / 255.0 * 2.0 - 1.0;
        let length = (decode(mip[0]).powi(2) + decode(mip[1]).powi(2) + decode(mip[2]).powi(2)).sqrt();
        assert!((0.98..=1.02).contains(&length), "comprimento {length}");
    }

    #[test]
    fn mip_dimensoes_param_em_1x1() {
        let dimensions = |width, height| {
            let base = CpuImage {
                width,
                height,
                rgba: vec![0; width as usize * height as usize * 4],
            };
            mip_chain(&base, MipKind::LinearData)
                .iter()
                .map(|image| (image.width, image.height))
                .collect::<Vec<_>>()
        };
        assert_eq!(dimensions(8, 4), vec![(8, 4), (4, 2), (2, 1), (1, 1)]);
        assert_eq!(dimensions(5, 3), vec![(5, 3), (2, 1), (1, 1)]);
        assert_eq!(dimensions(1, 1), vec![(1, 1)]);
    }

    #[test]
    fn mip_borda_impar_em_3x1_le_apenas_x_0_e_1() {
        // 3×1 → 1×1. O único destino (0,0) lê o bloco (2x, 2y)..(2x+1, 2y+1) = x∈{0,1},
        // y∈{0,0} (h=1 limita y a h-1). O terceiro texel (200) não entra: a borda repetida
        // só aparece quando o destino tem mais de um texel naquela dimensão. Média = 0.
        let base = CpuImage {
            width: 3,
            height: 1,
            rgba: vec![0, 0, 0, 255, 0, 0, 0, 255, 200, 200, 200, 255],
        };
        let chain = mip_chain(&base, MipKind::LinearData);
        assert_eq!((chain[1].width, chain[1].height), (1, 1));
        assert_eq!(chain[1].rgba, vec![0, 0, 0, 255]);
    }

    #[test]
    fn mip_borda_repetida_em_1x2_da_media_100() {
        // 1×2 → 1×1: largura 1 repete x (0,0) e y percorre {0,1}. Bloco efetivo
        // (0, 0, 200, 200) / 4 = 100 (o texel de baixo se repete na horizontal).
        let base = CpuImage {
            width: 1,
            height: 2,
            rgba: vec![0, 0, 0, 255, 200, 200, 200, 255],
        };
        let chain = mip_chain(&base, MipKind::LinearData);
        assert_eq!(chain[1].rgba, vec![100, 100, 100, 255]);
    }

    #[test]
    fn cache_lru_respeita_orcamento_e_substitui_chave() {
        let mut cache = TextureCache::new(1000);
        assert!(cache.is_empty());
        assert_eq!(cache.bytes(), 0);

        let a = chain_with_bytes(400);
        let b = chain_with_bytes(400);
        let c = chain_with_bytes(400);
        assert!(cache.insert("A", Arc::clone(&a)));
        assert!(cache.insert("B", Arc::clone(&b)));
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.bytes(), 800);

        // A passa a ser o mais recente; C (400) cabe ao evictar B.
        assert!(cache.get("A").is_some());
        assert!(cache.insert("C", Arc::clone(&c)));
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.bytes(), 800);
        assert!(cache.get("A").is_some());
        assert!(cache.get("C").is_some());
        assert!(cache.get("B").is_none(), "B é o menos recentemente usado");

        let d = chain_with_bytes(2000);
        assert!(!cache.insert("D", d), "cadeia maior que o orçamento não entra");
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.bytes(), 800);

        // Reinserir A com 200 bytes substitui a cadeia antiga e acerta os bytes.
        assert!(cache.insert("A", chain_with_bytes(200)));
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.bytes(), 600);
    }

    #[test]
    fn downscale_respeita_teto_e_preserva_proporcao_e_normal() {
        let small = CpuImage {
            width: 4,
            height: 2,
            rgba: vec![128; 4 * 2 * 4],
        };
        assert_eq!(downscale_to_max_side(&small, 8, MipKind::LinearData), small);
        assert_eq!(downscale_to_max_side(&small, 0, MipKind::LinearData), small);

        // 8x4 com teto 4 -> 4x2 (1 redução 2x exata).
        let texel_n = [128_u8, 128, 255, 255];
        let large = CpuImage {
            width: 8,
            height: 4,
            rgba: [texel_n; 32].concat(),
        };
        let shrunk = downscale_to_max_side(&large, 4, MipKind::Normal);
        assert_eq!((shrunk.width, shrunk.height), (4, 2));
        assert_eq!(&shrunk.rgba[..4], &texel_n);

        // 6x4 com teto 3 -> preserva 3:2.
        let non_pow2 = CpuImage {
            width: 6,
            height: 4,
            rgba: vec![100; 6 * 4 * 4],
        };
        let capped = downscale_to_max_side(&non_pow2, 3, MipKind::LinearData);
        assert_eq!((capped.width, capped.height), (3, 2));
    }

    #[test]
    fn mip_alpha_coverage_preserva_cobertura_da_folhagem() {
        // 32x32 com silhueta foliar suave + fundo 0 e galho fino (~38% opaco).
        let mut rgba = vec![0_u8; 32 * 32 * 4];
        for y in 0..32 {
            for x in 0..32 {
                let off = (y * 32 + x) * 4;
                let dx = (x as f32 - 15.5) / 10.0;
                let dy = (y as f32 - 15.5) / 12.0;
                let r = (dx * dx + dy * dy).sqrt();
                let a = if r < 0.75 {
                    255
                } else if r < 1.15 {
                    ((1.15 - r) / 0.40 * 255.0).round() as u8
                } else {
                    0
                };
                rgba[off] = 60;
                rgba[off + 1] = 140;
                rgba[off + 2] = 40;
                rgba[off + 3] = a;
            }
        }
        let img = CpuImage { width: 32, height: 32, rgba };
        let cov0 = alpha_coverage_fraction(&img, 0.5).unwrap();
        let chain = mip_chain(&img, MipKind::SrgbAlphaCoverage { cutoff: 0.5 });
        let cov1 = alpha_coverage_fraction(&chain[1], 0.5).unwrap();
        let cov2 = alpha_coverage_fraction(&chain[2], 0.5).unwrap();
        assert!((cov1 - cov0).abs() <= 0.08, "cov0={cov0}, cov1={cov1}");
        assert!((cov2 - cov0).abs() <= 0.12, "cov0={cov0}, cov2={cov2}");
    }

    /// Imagem pseudoaleatória determinística.
    fn ruido(width: u32, height: u32) -> CpuImage {
        let mut x = 0x9e37_79b9_u32;
        let rgba = (0..width * height * 4)
            .map(|_| {
                x ^= x << 13;
                x ^= x >> 17;
                x ^= x << 5;
                (x >> 24) as u8
            })
            .collect();
        CpuImage { width, height, rgba }
    }

    #[test]
    fn codificacao_srgb_tabelada_da_o_mesmo_byte_da_formula() {
        let t = &*SRGB_TABLES;
        for byte in 0..=u8::MAX {
            assert_eq!(t.decode[usize::from(byte)].to_bits(), srgb_to_linear(f32::from(byte) / BYTE_MAX).to_bits());
            // Em volta de cada limiar, onde uma fórmula não monótona apareceria.
            let centro = t.threshold[usize::from(byte)].to_bits();
            for bits in centro.saturating_sub(3000)..=(centro + 3000).min(1.0_f32.to_bits()) {
                let v = f32::from_bits(bits);
                assert_eq!(t.encode(v), encode_srgb_exact(v), "linear {v}");
            }
        }
        for i in 0..=1_000_000_u32 {
            let v = i as f32 / 1_000_000.0;
            assert_eq!(t.encode(v), encode_srgb_exact(v), "linear {v}");
        }
    }

    #[test]
    fn mips_srgb_iguais_aos_da_formula_direta() {
        let base = ruido(64, 48);
        let direto = |s: &[[u8; 4]; 4], c: usize| encode_srgb_exact(s.iter().map(|p| srgb_to_linear(f32::from(p[c]) / BYTE_MAX)).sum::<f32>() / 4.0);
        let nivel = &mip_chain(&base, MipKind::SrgbColor)[1];
        for y in 0..24 {
            for x in 0..32 {
                let s = [
                    texel(&base, 2 * x, 2 * y),
                    texel(&base, 2 * x + 1, 2 * y),
                    texel(&base, 2 * x, 2 * y + 1),
                    texel(&base, 2 * x + 1, 2 * y + 1),
                ];
                assert_eq!(texel(nivel, x, y)[..3], [direto(&s, 0), direto(&s, 1), direto(&s, 2)]);
            }
        }
    }
}
