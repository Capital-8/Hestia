//! Encode PNG 8-bit sRGB e escrita atômica do still (`PLANO-F1` F1.11, `ARQUITETURA §3.9`).
//!
//! `encode` roda **fora do frame time**: recebe `ldr.linear` RGBA8 já lido e devolve os bytes do
//! PNG. O OETF sRGB é aplicado uma única vez, com dither Bayer 4×4 determinístico de ½ LSB.
//!
//! A escrita é `<path>.part` → `write` → `fsync` → `rename` → `fsync` do diretório. Em erro, o
//! `.part` é removido; o still recusa sobrescrever o destino (M6/T-V1-043).

/// Falha ao codificar/escrever a imagem.
#[derive(Debug)]
pub enum EncodeError {
    Io(std::io::Error),
    Png(String),
    /// O destino já existe: `write_png_atomic` **não** sobrescreve (T-V1-043/M6).
    AlreadyExists(std::path::PathBuf),
}

impl std::fmt::Display for EncodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(error) => write!(f, "io: {error}"),
            Self::Png(message) => write!(f, "png: {message}"),
            Self::AlreadyExists(path) => write!(f, "destino já existe: {}", path.display()),
        }
    }
}

impl std::error::Error for EncodeError {}

impl From<std::io::Error> for EncodeError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<png::EncodingError> for EncodeError {
    fn from(error: png::EncodingError) -> Self {
        Self::Png(error.to_string())
    }
}

/// OETF sRGB (a inversa exata da EOTF do upload): `c <= 0,0031308 → 12,92·c`, senão
/// `1,055·c^(1/2,4) − 0,055`. Aplicada **uma vez**, no encode (`CONTRATO-CENA §2.4`).
#[must_use]
pub fn linear_to_srgb(value: f32) -> f32 {
    if value <= 0.003_130_8 {
        12.92 * value
    } else {
        1.055 * value.powf(1.0 / 2.4) - 0.055
    }
}

/// Matriz Bayer 4×4 (0…15) do dither determinístico de ½ LSB (`SPEC-COLOR-MANAGEMENT §7.3`,
/// passo 10: sRGB exato 1× → dither → `u8`). Padrão fixo para o PNG ser reproduzível.
const BAYER_4X4: [[u8; 4]; 4] = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

/// Deslocamento de dither em LSB, no intervalo `[-0,5, +0,4375]`.
fn dither_lsb(x: usize, y: usize) -> f32 {
    (f32::from(BAYER_4X4[y % 4][x % 4]) + 0.5) / 16.0 - 0.5
}

/// Converte `ldr.linear` RGBA8 para RGBA8 sRGB (a forma do PNG), com dither de ½ LSB.
#[must_use]
pub fn linear_rgba_to_srgb(rgba: &[u8], width: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(rgba.len());
    let width = width.max(1);
    let channel = |value: u8, x: usize, y: usize| -> u8 {
        let encoded = linear_to_srgb(f32::from(value) / 255.0) * 255.0 + dither_lsb(x, y);
        encoded.round().clamp(0.0, 255.0) as u8
    };
    for (index, pixel) in rgba.chunks_exact(4).enumerate() {
        let x = index % width;
        let y = index / width;
        out.push(channel(pixel[0], x, y));
        out.push(channel(pixel[1], x, y));
        out.push(channel(pixel[2], x, y));
        out.push(pixel[3]);
    }
    out
}

/// Codifica RGBA8 linear em PNG 8-bit sRGB (sem alfa pré-multiplicado).
pub fn encode_png(width: u32, height: u32, rgba_linear: &[u8]) -> Result<Vec<u8>, EncodeError> {
    encode_png_with_alpha(width, height, rgba_linear, true)
}

/// Codifica RGBA8 linear em PNG 8-bit sRGB, com ou sem canal alfa (`output.alpha`).
///
/// `alpha = false` produz RGB (o alfa da fonte é descartado); `true` mantém o canal A.
pub fn encode_png_with_alpha(width: u32, height: u32, rgba_linear: &[u8], alpha: bool) -> Result<Vec<u8>, EncodeError> {
    let expected = width as usize * height as usize * 4;
    if rgba_linear.len() != expected {
        return Err(EncodeError::Png(format!(
            "buffer tem {} bytes; {}×{} RGBA8 precisa de {expected}",
            rgba_linear.len(),
            width,
            height
        )));
    }
    let srgb = linear_rgba_to_srgb(rgba_linear, width as usize);
    let pixels = if alpha {
        srgb
    } else {
        let mut rgb = Vec::with_capacity(width as usize * height as usize * 3);
        for pixel in srgb.chunks_exact(4) {
            rgb.extend_from_slice(&pixel[..3]);
        }
        rgb
    };
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(if alpha { png::ColorType::Rgba } else { png::ColorType::Rgb });
        encoder.set_depth(png::BitDepth::Eight);
        // M2: o `done.icc = "sRGB2014"` só é verdade se o arquivo declarar o espaço. O chunk
        // `sRGB` (intenção perceptual, igual ao OETF aplicado acima) acompanha o `IHDR`.
        encoder.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
        let mut writer = encoder.write_header()?;
        writer.write_image_data(&pixels)?;
    }
    Ok(out)
}

/// Escreve o PNG de forma atômica: `<path>.part` → `write` → `fsync` → `rename` → `fsync` do
/// diretório (`ARQUITETURA §3.9`), **recusando sobrescrever** o destino (M6/F1.10).
///
/// Em erro, o `.part` é removido. Quem precisa substituir um arquivo de rascunho (ex.: o bench)
/// chama [`write_png_atomic_overwriting`] explicitamente.
pub fn write_png_atomic(path: &std::path::Path, width: u32, height: u32, rgba_linear: &[u8]) -> Result<u64, EncodeError> {
    if path.exists() {
        return Err(EncodeError::AlreadyExists(path.to_path_buf()));
    }
    let bytes = encode_png(width, height, rgba_linear)?;
    let part = path.with_extension("png.part");
    let written = write_part(&part, &bytes).and_then(|()| {
        std::fs::rename(&part, path)?;
        fsync_parent(path)?;
        Ok(())
    });
    if written.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    written.map(|()| bytes.len() as u64)
}

/// Substitui o destino de forma atômica: remove o arquivo antigo e chama [`write_png_atomic`].
///
/// É para rascunho/bench, onde o caminho é escolhido pelo operador. O still usa a variante que
/// recusa sobrescrita (T-V1-043).
pub fn write_png_atomic_overwriting(path: &std::path::Path, width: u32, height: u32, rgba_linear: &[u8]) -> Result<u64, EncodeError> {
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(EncodeError::Io(error)),
    }
    write_png_atomic(path, width, height, rgba_linear)
}

pub(crate) fn write_part(part: &std::path::Path, bytes: &[u8]) -> Result<(), EncodeError> {
    use std::io::Write;

    // `.part` órfão de uma execução interrompida é descartado antes do `create_new`.
    match std::fs::remove_file(part) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(EncodeError::Io(error)),
    }
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(part)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}

pub(crate) fn fsync_parent(path: &std::path::Path) -> Result<(), EncodeError> {
    // fsync do diretório garante que o `rename` sobreviva a queda (ARQUITETURA §3.9).
    #[cfg(unix)]
    {
        let parent = path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
            .unwrap_or(std::path::Path::new("."));
        std::fs::File::open(parent)?.sync_all()?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oetf_roda_a_eotf_do_contrato() {
        for linear in [0.0_f32, 0.01, 0.25, 0.5, 1.0] {
            let encoded = linear_to_srgb(linear);
            let decoded = render_raster::srgb_to_linear(encoded);
            assert!((decoded - linear).abs() < 5e-4, "{linear} → {encoded} → {decoded}");
        }
    }

    #[test]
    fn png_do_fumaca_tem_assinatura_e_tamanho() {
        let pixels = vec![0_u8; 16 * 8 * 4];
        let png = encode_png(16, 8, &pixels).expect("PNG válido");
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        assert!(png.len() > 8);
        assert!(encode_png(16, 8, &pixels[..10]).is_err());
    }

    /// M2: o `done.icc = "sRGB2014"` precisa de metadado no arquivo. O PNG declara `sRGB`
    /// (intenção perceptual) além de `IHDR`/`IDAT`/`IEND`.
    #[test]
    fn png_declara_srgb_no_chunk() {
        let png = encode_png(8, 4, &[64_u8; 8 * 4 * 4]).expect("PNG válido");
        let mut offset = 8;
        let mut chunks = Vec::new();
        while offset + 8 <= png.len() {
            let len = u32::from_be_bytes(png[offset..offset + 4].try_into().expect("len")) as usize;
            let kind = png[offset + 4..offset + 8].to_vec();
            let data = png[offset + 8..offset + 8 + len].to_vec();
            chunks.push((kind, data));
            offset += 12 + len;
        }
        assert_eq!(chunks.first().expect("IHDR").0, b"IHDR");
        let srgb = chunks.iter().find(|(kind, _)| kind == b"sRGB").expect("chunk sRGB ausente");
        assert_eq!(srgb.1, vec![0], "intenção perceptual (0)");
        assert!(chunks.iter().any(|(kind, _)| kind == b"IDAT"));
        assert_eq!(chunks.last().expect("IEND").0, b"IEND");
    }

    #[test]
    fn dither_fica_dentro_de_meio_lsb() {
        // B4: o encode promete dither de ½ LSB; a média de um bloco 16×16 não pode desviar
        // mais que ½ LSB do valor sRGB exato.
        let linear = 64_u8;
        let pixels = vec![linear; 16 * 16 * 4];
        let out = linear_rgba_to_srgb(&pixels, 16);
        let exact = f64::from(linear_to_srgb(f64::from(linear) as f32 / 255.0) * 255.0);
        let mean = out.chunks_exact(4).map(|pixel| f64::from(pixel[0])).sum::<f64>() / 256.0;
        assert!((mean - exact).abs() <= 0.5, "média {mean} vs exato {exact}");
        let min = out.chunks_exact(4).map(|pixel| pixel[0]).min().unwrap();
        let max = out.chunks_exact(4).map(|pixel| pixel[0]).max().unwrap();
        assert!(max - min <= 1, "dither deve ser no máximo ±1 LSB");
    }

    #[test]
    fn escrita_atomica_recusa_sobrescrita_e_nao_deixa_part() {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("relógio").as_nanos();
        let dir = std::env::temp_dir().join(format!("hestia-png-{}-{stamp}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("dir temporário");
        let path = dir.join("frame.png");
        let pixels = vec![128_u8; 8 * 4 * 4];

        write_png_atomic(&path, 8, 4, &pixels).expect("primeira escrita");
        let original = std::fs::read(&path).expect("PNG");
        let second = write_png_atomic(&path, 8, 4, &pixels);
        assert!(matches!(second, Err(EncodeError::AlreadyExists(_))), "{second:?}");
        assert_eq!(std::fs::read(&path).expect("PNG preservado"), original);
        assert!(!dir.join("frame.png.part").exists(), ".part órfão");

        write_png_atomic_overwriting(&path, 8, 4, &pixels).expect("substituição explícita");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
