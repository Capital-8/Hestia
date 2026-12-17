//! Decodificador e analisador de mapas 360 equiretangulares HDR (.hdr e .exr) em CPU.
//!
//! Convenção de direções no espaço de mundo Hestia (Z-up, +X leste, +Y norte):
//! - `v = 0` no zênite (`+Z`), `v = 0,5` no horizonte (`Z = 0`), `v = 1` no nadir (`-Z`).
//! - `u` em `[0, 1]` mapeia o azimute `phi = (u - 0,5) * 2π + rot_rad`, alinhado ao `hdri.wgsl`.

use flate2::read::ZlibDecoder;
use std::io::Read;

/// Teto seguro para texturas `Rgba16Float` em GPU.
pub const HDRI_F16_MAX: f32 = 65_504.0;
/// Dimensão máxima aceita por eixo para proteção de memória.
pub const HDRI_MAX_DIM: u32 = 16_384;

/// Erro ao decodificar um mapa HDR equiretangular.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HdriError {
    InvalidHeader(String),
    Unsupported(String),
    Truncated,
    InvalidDimensions,
}

impl std::fmt::Display for HdriError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidHeader(msg) => write!(f, "cabeçalho HDR inválido: {msg}"),
            Self::Unsupported(msg) => write!(f, "formato HDR não suportado: {msg}"),
            Self::Truncated => write!(f, "arquivo HDR truncado ou incompleto"),
            Self::InvalidDimensions => write!(f, "dimensões de mapa HDR inválidas"),
        }
    }
}

impl std::error::Error for HdriError {}

/// Imagem HDR decodificada em RGB linear com alfa = 1,0 (4 `f32` por texel, linha 0 = topo/+Z).
#[derive(Debug, Clone, PartialEq)]
pub struct HdriImage {
    pub width: u32,
    pub height: u32,
    pub rgba_f32: Vec<f32>,
}

/// Análise estática (sem rotação) do mapa HDR 360.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HdriBaseAnalysis {
    /// Direção unitária do ponto mais brilhante no hemisfério superior (Z-up).
    pub peak_dir: [f32; 3],
    /// Cor RGB média ao redor do pico (linear no espaço do arquivo).
    pub peak_color: [f32; 3],
    /// Razão entre luminância do pico e luminância média do hemisfério superior.
    pub sun_contrast: f32,
    /// Luminância média ponderada pelo ângulo sólido no hemisfério superior.
    pub upper_mean_luma: f32,
    /// Cor média perto do zênite (linear no espaço do arquivo).
    pub zenith_color: [f32; 3],
    /// Cor média perto do horizonte (linear no espaço do arquivo).
    pub horizon_color: [f32; 3],
    /// Irradiância média aproximada do hemisfério superior (linear no espaço do arquivo).
    pub upper_irradiance: [f32; 3],
    /// Teto suave sugerido para limitar o disco solar no IBL quando o sol direcional foi extraído.
    pub ibl_peak_clamp_raw: f32,
}

/// Parâmetros derivados de um HDRI com `rotation_deg` e `brightness` aplicados, em unidades de trabalho.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HdriFrameLighting {
    pub working_scale: f32,
    pub sun_direction: [f32; 3],
    pub sun_color: [f32; 3],
    pub zenith: [f32; 3],
    pub horizon: [f32; 3],
    pub irradiance: [f32; 3],
    pub sun_contrast: f32,
    pub ibl_peak_clamp_working: f32,
}

#[inline]
fn luma(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Rotaciona uma direção unitária no plano horizontal em torno de `+Z` por `rotation_deg`.
#[must_use]
pub fn rotate_dir_z(dir: [f32; 3], rotation_deg: f32) -> [f32; 3] {
    let rad = rotation_deg.to_radians();
    let (s, c) = rad.sin_cos();
    let rx = dir[0] * c - dir[1] * s;
    let ry = dir[0] * s + dir[1] * c;
    let len = (rx * rx + ry * ry + dir[2] * dir[2]).sqrt().max(1e-12);
    [rx / len, ry / len, dir[2] / len]
}

/// Converte coordenada equiretangular `(u, v)` em direção unitária Z-up sem rotação.
#[must_use]
pub fn equirect_uv_to_dir(u: f32, v: f32) -> [f32; 3] {
    let phi = (u - 0.5) * std::f32::consts::TAU;
    let theta = v.clamp(0.0, 1.0) * std::f32::consts::PI;
    let sin_t = theta.sin();
    [sin_t * phi.cos(), sin_t * phi.sin(), theta.cos()]
}

/// Converte direção unitária Z-up para `(u, v)` equiretangular com rotação em graus.
#[must_use]
pub fn dir_to_equirect_uv(dir: [f32; 3], rotation_deg: f32) -> [f32; 2] {
    let len = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]).sqrt().max(1e-12);
    let nx = dir[0] / len;
    let ny = dir[1] / len;
    let nz = (dir[2] / len).clamp(-1.0, 1.0);
    let phi = ny.atan2(nx) - rotation_deg.to_radians();
    let u = (0.5 + phi / std::f32::consts::TAU).rem_euclid(1.0);
    let v = (nz.acos() / std::f32::consts::PI).clamp(0.0, 1.0);
    [u, v]
}

impl HdriBaseAnalysis {
    /// Deriva direção solar rotacionada, cores atmosféricas e escala de trabalho coerentes com o HDRI.
    #[must_use]
    pub fn for_frame(&self, rotation_deg: f32, brightness: f32, sky_intensity: f32, sun_intensity: f32) -> HdriFrameLighting {
        let base_mean = self.upper_mean_luma.max(1e-4);
        // Normaliza o céu médio para a faixa de trabalho do raster (~0,35) preservando variações de `brightness`.
        let norm_gain = (0.35 / base_mean).clamp(1e-5, 256.0);
        let working_scale = (norm_gain * brightness.max(0.0) * sky_intensity.max(0.0)).clamp(0.0, HDRI_F16_MAX);
        let sun_direction = rotate_dir_z(self.peak_dir, rotation_deg);
        // Contraste alto indica sol visível; mapa nublado entrega sol direcional bem suave para respeitar a iluminação difusa do domo.
        let contrast_t = ((self.sun_contrast - 1.5) / 8.0).clamp(0.0, 1.0);
        let peak_l = luma(self.peak_color).max(1e-6);
        let peak_tint = [
            self.peak_color[0] / peak_l,
            self.peak_color[1] / peak_l,
            self.peak_color[2] / peak_l,
        ];
        // Em sol forte, entrega intensidade solar na faixa de trabalho do raster (~0,4..2,6) escalada por brilho e contraste.
        let sun_mag = (0.20 + 2.30 * contrast_t.powf(0.75)) * brightness.max(0.0) * sun_intensity.max(0.0);
        let sun_color = [
            (peak_tint[0] * sun_mag).clamp(0.0, HDRI_F16_MAX),
            (peak_tint[1] * sun_mag).clamp(0.0, HDRI_F16_MAX),
            (peak_tint[2] * sun_mag).clamp(0.0, HDRI_F16_MAX),
        ];
        let zenith = [
            self.zenith_color[0] * working_scale,
            self.zenith_color[1] * working_scale,
            self.zenith_color[2] * working_scale,
        ];
        let horizon = [
            self.horizon_color[0] * working_scale,
            self.horizon_color[1] * working_scale,
            self.horizon_color[2] * working_scale,
        ];
        let irradiance = [
            self.upper_irradiance[0] * working_scale,
            self.upper_irradiance[1] * working_scale,
            self.upper_irradiance[2] * working_scale,
        ];
        let ibl_peak_clamp_working = if self.ibl_peak_clamp_raw > 0.0 {
            (self.ibl_peak_clamp_raw * working_scale).max(1.0)
        } else {
            0.0
        };
        HdriFrameLighting {
            working_scale,
            sun_direction,
            sun_color,
            zenith,
            horizon,
            irradiance,
            sun_contrast: self.sun_contrast,
            ibl_peak_clamp_working,
        }
    }
}

/// Analisa um [`HdriImage`] para localizar o ponto mais brilhante e estatísticas hemisféricas.
#[must_use]
pub fn analyze_hdri(image: &HdriImage) -> HdriBaseAnalysis {
    let w = image.width.max(1) as usize;
    let h = image.height.max(1) as usize;
    let expected = w * h * 4;
    if image.rgba_f32.len() < expected {
        return HdriBaseAnalysis {
            peak_dir: [0.0, 0.0, 1.0],
            peak_color: [1.0, 1.0, 1.0],
            sun_contrast: 1.0,
            upper_mean_luma: 0.35,
            zenith_color: [0.35, 0.35, 0.35],
            horizon_color: [0.35, 0.35, 0.35],
            upper_irradiance: [0.35, 0.35, 0.35],
            ibl_peak_clamp_raw: 0.0,
        };
    }

    let step_x = (w / 512).max(1);
    let step_y = (h / 256).max(1);
    let mut upper_sum_l = 0.0_f64;
    let mut upper_sum_w = 0.0_f64;
    let mut irr_acc = [0.0_f64; 3];
    let mut irr_w = 0.0_f64;
    let mut zen_acc = [0.0_f64; 3];
    let mut zen_w = 0.0_f64;
    let mut hor_acc = [0.0_f64; 3];
    let mut hor_w = 0.0_f64;

    let mut best_lum = -1.0_f32;
    let mut best_uv = (0.5_f32, 0.25_f32);

    let mut y = 0;
    while y < h {
        let v = (y as f32 + 0.5) / h as f32;
        let theta = f64::from(v) * std::f64::consts::PI;
        let sin_t = theta.sin().max(1e-5);
        let cos_t = theta.cos();
        let mut x = 0;
        while x < w {
            let idx = (y * w + x) * 4;
            let rgb = [image.rgba_f32[idx], image.rgba_f32[idx + 1], image.rgba_f32[idx + 2]];
            let lum = luma(rgb).max(0.0);
            if cos_t >= 0.02 {
                upper_sum_l += f64::from(lum) * sin_t;
                upper_sum_w += sin_t;
                let cos_w = sin_t * cos_t;
                for c in 0..3 {
                    irr_acc[c] += f64::from(rgb[c]) * cos_w;
                }
                irr_w += cos_w;
                if lum > best_lum {
                    best_lum = lum;
                    best_uv = ((x as f32 + 0.5) / w as f32, v);
                }
            }
            if v < 0.20 {
                for c in 0..3 {
                    zen_acc[c] += f64::from(rgb[c]) * sin_t;
                }
                zen_w += sin_t;
            }
            if (0.40..=0.52).contains(&v) {
                for c in 0..3 {
                    hor_acc[c] += f64::from(rgb[c]) * sin_t;
                }
                hor_w += sin_t;
            }
            x += step_x;
        }
        y += step_y;
    }

    let upper_mean_luma = if upper_sum_w > 0.0 {
        (upper_sum_l / upper_sum_w) as f32
    } else {
        0.35
    };
    let mut peak_dir = equirect_uv_to_dir(best_uv.0, best_uv.1);
    let mut peak_color = [best_lum.max(upper_mean_luma); 3];

    if best_lum > 1e-6 {
        let seed_dir = peak_dir;
        let cos_cone = 6.0_f32.to_radians().cos();
        let lum_floor = best_lum * 0.25;
        let mut dir_acc = [0.0_f64; 3];
        let mut col_acc = [0.0_f64; 3];
        let mut w_acc = 0.0_f64;
        let mut cy = 0;
        while cy < h {
            let v = (cy as f32 + 0.5) / h as f32;
            if v <= 0.5 {
                let d_theta = f64::from(v) * std::f64::consts::PI;
                let sin_t = d_theta.sin().max(1e-5);
                let mut cx = 0;
                while cx < w {
                    let u = (cx as f32 + 0.5) / w as f32;
                    let d = equirect_uv_to_dir(u, v);
                    if d[0] * seed_dir[0] + d[1] * seed_dir[1] + d[2] * seed_dir[2] >= cos_cone {
                        let idx = (cy * w + cx) * 4;
                        let rgb = [image.rgba_f32[idx], image.rgba_f32[idx + 1], image.rgba_f32[idx + 2]];
                        let l = luma(rgb);
                        if l >= lum_floor {
                            let weight = f64::from(l) * sin_t;
                            for c in 0..3 {
                                dir_acc[c] += f64::from(d[c]) * weight;
                                col_acc[c] += f64::from(rgb[c]) * sin_t;
                            }
                            w_acc += weight;
                        }
                    }
                    cx += step_x;
                }
            }
            cy += step_y;
        }
        let d_len = (dir_acc[0] * dir_acc[0] + dir_acc[1] * dir_acc[1] + dir_acc[2] * dir_acc[2]).sqrt();
        if d_len > 1e-6 && w_acc > 0.0 {
            peak_dir = [(dir_acc[0] / d_len) as f32, (dir_acc[1] / d_len) as f32, (dir_acc[2] / d_len) as f32];
            let col_norm = col_acc[0].max(1e-9).max(col_acc[1]).max(col_acc[2]);
            peak_color = [
                ((col_acc[0] / col_norm) as f32) * best_lum,
                ((col_acc[1] / col_norm) as f32) * best_lum,
                ((col_acc[2] / col_norm) as f32) * best_lum,
            ];
        }
    }

    let sun_contrast = (best_lum.max(0.0) / upper_mean_luma.max(1e-4)).clamp(1.0, 10_000.0);
    let zenith_color = if zen_w > 0.0 {
        [(zen_acc[0] / zen_w) as f32, (zen_acc[1] / zen_w) as f32, (zen_acc[2] / zen_w) as f32]
    } else {
        [upper_mean_luma; 3]
    };
    let horizon_color = if hor_w > 0.0 {
        [(hor_acc[0] / hor_w) as f32, (hor_acc[1] / hor_w) as f32, (hor_acc[2] / hor_w) as f32]
    } else {
        [upper_mean_luma; 3]
    };
    let upper_irradiance = if irr_w > 0.0 {
        [(irr_acc[0] / irr_w) as f32, (irr_acc[1] / irr_w) as f32, (irr_acc[2] / irr_w) as f32]
    } else {
        [upper_mean_luma; 3]
    };
    let ibl_peak_clamp_raw = if sun_contrast > 6.0 { upper_mean_luma * 12.0 } else { 0.0 };

    HdriBaseAnalysis {
        peak_dir,
        peak_color,
        sun_contrast,
        upper_mean_luma,
        zenith_color,
        horizon_color,
        upper_irradiance,
        ibl_peak_clamp_raw,
    }
}

/// Converte `f32` em meia precisão binária de 16 bits (para envio à GPU).
#[must_use]
pub fn f32_to_f16_bits(v: f32) -> u16 {
    if !v.is_finite() {
        return if v.is_sign_negative() { 0xFC00 } else { 0x7C00 };
    }
    let b = v.to_bits();
    let sign = ((b >> 16) & 0x8000) as u16;
    let exp = ((b >> 23) & 0xFF) as i32;
    let frac = b & 0x007F_FFFF;
    if exp == 0 {
        return sign;
    }
    let new_exp = exp - 127 + 15;
    if new_exp >= 31 {
        return sign | 0x7BFF;
    }
    if new_exp <= 0 {
        if new_exp < -10 {
            return sign;
        }
        let m = (frac | 0x0080_0000) >> (14 - new_exp);
        return sign | (m as u16);
    }
    sign | ((new_exp as u16) << 10) | ((frac >> 13) as u16)
}

/// Converte meia precisão binária de 16 bits em `f32`.
#[must_use]
pub fn f16_bits_to_f32(h: u16) -> f32 {
    let sign = u32::from(h & 0x8000) << 16;
    let exp = u32::from((h >> 10) & 0x1F);
    let frac = u32::from(h & 0x03FF);
    if exp == 0 {
        if frac == 0 {
            return f32::from_bits(sign);
        }
        let mut f = frac;
        let mut e = 127 - 14;
        while (f & 0x0400) == 0 {
            f <<= 1;
            e -= 1;
        }
        f &= 0x03FF;
        return f32::from_bits(sign | (e << 23) | (f << 13));
    }
    if exp == 31 {
        let bits = sign | 0x7F80_0000 | (frac << 13);
        return f32::from_bits(bits);
    }
    let new_exp = exp + (127 - 15);
    f32::from_bits(sign | (new_exp << 23) | (frac << 13))
}

/// Converte o buffer RGBA `f32` em texels `Rgba16Float` empacotados (`u16` × 4 por texel).
#[must_use]
pub fn pack_rgba16f(rgba_f32: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(rgba_f32.len() * 2);
    for &v in rgba_f32 {
        let safe = if v.is_finite() { v.clamp(0.0, HDRI_F16_MAX) } else { 0.0 };
        bytes.extend_from_slice(&f32_to_f16_bits(safe).to_le_bytes());
    }
    bytes
}

/// Decodifica bytes de `.hdr` (RGBE/XYZE) ou `.exr` por extensão ou assinatura mágica.
pub fn decode_hdri_bytes(hint_name: &str, bytes: &[u8]) -> Result<HdriImage, HdriError> {
    if bytes.len() >= 4 && bytes[0..4] == [0x76, 0x2f, 0x31, 0x01] {
        return decode_exr(bytes);
    }
    if bytes.starts_with(b"#?") || hint_name.to_ascii_lowercase().ends_with(".hdr") {
        return decode_rgbe(bytes);
    }
    if hint_name.to_ascii_lowercase().ends_with(".exr") {
        return decode_exr(bytes);
    }
    Err(HdriError::Unsupported("apenas mapas .hdr (RGBE/XYZE) e .exr são suportados".to_owned()))
}

fn sanitize_rgb(r: f32, g: f32, b: f32) -> [f32; 4] {
    let clean = |v: f32| if v.is_finite() && v > 0.0 { v.min(HDRI_F16_MAX) } else { 0.0 };
    [clean(r), clean(g), clean(b), 1.0]
}

fn rgbe_to_rgb(r: u8, g: u8, b: u8, e: u8, is_xyze: bool) -> [f32; 4] {
    if e == 0 {
        return [0.0, 0.0, 0.0, 1.0];
    }
    let scale = (i32::from(e) - 128 - 8) as f32;
    let f = scale.exp2();
    let c0 = (f32::from(r) + 0.5) * f;
    let c1 = (f32::from(g) + 0.5) * f;
    let c2 = (f32::from(b) + 0.5) * f;
    if is_xyze {
        let rr = 3.240_454_2 * c0 - 1.537_138_5 * c1 - 0.498_531_4 * c2;
        let gg = -0.969_266 * c0 + 1.876_010_8 * c1 + 0.041_556 * c2;
        let bb = 0.055_643_4 * c0 - 0.204_025_9 * c1 + 1.057_225_2 * c2;
        sanitize_rgb(rr, gg, bb)
    } else {
        sanitize_rgb(c0, c1, c2)
    }
}

fn parse_rgbe_dimensions(line: &str) -> Option<(u32, u32, bool, bool)> {
    let parts: Vec<&str> = line.split_whitespace().collect();
    if parts.len() != 4 {
        return None;
    }
    let (y_tag, y_val, x_tag, x_val) = (parts[0], parts[1], parts[2], parts[3]);
    let flip_y = match y_tag {
        "-Y" => false,
        "+Y" => true,
        _ => return None,
    };
    let flip_x = match x_tag {
        "+X" => false,
        "-X" => true,
        _ => return None,
    };
    let height: u32 = y_val.parse().ok()?;
    let width: u32 = x_val.parse().ok()?;
    if width == 0 || height == 0 || width > HDRI_MAX_DIM || height > HDRI_MAX_DIM {
        return None;
    }
    Some((width, height, flip_x, flip_y))
}

/// Decodifica um arquivo `.hdr` (RGBE/XYZE, bruto ou com RLE antigo/adaptativo).
pub fn decode_rgbe(bytes: &[u8]) -> Result<HdriImage, HdriError> {
    if !bytes.starts_with(b"#?") {
        return Err(HdriError::InvalidHeader("assinatura inicial ausente".to_owned()));
    }
    let mut pos = 0_usize;
    let mut is_xyze = false;
    let mut header_end = None;
    while pos < bytes.len() {
        let rel_nl = bytes[pos..].iter().position(|&b| b == b'\n').ok_or(HdriError::Truncated)?;
        let line_bytes = &bytes[pos..pos + rel_nl];
        let trimmed = String::from_utf8_lossy(line_bytes).trim_end_matches('\r').to_owned();
        pos += rel_nl + 1;
        if let Some(fmt) = trimmed.strip_prefix("FORMAT=") {
            match fmt.trim() {
                "32-bit_rle_rgbe" => is_xyze = false,
                "32-bit_rle_xyze" => is_xyze = true,
                other => return Err(HdriError::Unsupported(format!("formato RGBE {other:?}"))),
            }
        }
        if trimmed.is_empty() {
            header_end = Some(pos);
            break;
        }
    }
    let mut cur = header_end.ok_or_else(|| HdriError::InvalidHeader("fim do cabeçalho ausente".to_owned()))?;
    let rel_nl = bytes[cur..].iter().position(|&b| b == b'\n').ok_or(HdriError::Truncated)?;
    let dim_line = String::from_utf8_lossy(&bytes[cur..cur + rel_nl]).trim().to_owned();
    cur += rel_nl + 1;
    let (width, height, flip_x, flip_y) = parse_rgbe_dimensions(&dim_line).ok_or(HdriError::InvalidDimensions)?;

    let w = width as usize;
    let h = height as usize;
    let mut rgba_f32 = vec![0.0_f32; w * h * 4];
    let mut scan = vec![0_u8; w * 4];

    for row in 0..h {
        let dst_y = if flip_y { h - 1 - row } else { row };
        if cur + 4 > bytes.len() {
            return Err(HdriError::Truncated);
        }
        let b0 = bytes[cur];
        let b1 = bytes[cur + 1];
        let b2 = bytes[cur + 2];
        let b3 = bytes[cur + 3];
        let encoded_w = (usize::from(b2) << 8) | usize::from(b3);
        let new_rle = b0 == 2 && b1 == 2 && (b2 & 0x80) == 0 && encoded_w == w && (8..=32767).contains(&w);
        if new_rle {
            cur += 4;
            for ch in 0..4 {
                let mut x = 0_usize;
                while x < w {
                    if cur >= bytes.len() {
                        return Err(HdriError::Truncated);
                    }
                    let count_byte = bytes[cur];
                    cur += 1;
                    if count_byte > 128 {
                        let count = usize::from(count_byte - 128);
                        if count == 0 || x + count > w || cur >= bytes.len() {
                            return Err(HdriError::Truncated);
                        }
                        let val = bytes[cur];
                        cur += 1;
                        for k in 0..count {
                            scan[(x + k) * 4 + ch] = val;
                        }
                        x += count;
                    } else {
                        let count = usize::from(count_byte);
                        if count == 0 || x + count > w || cur + count > bytes.len() {
                            return Err(HdriError::Truncated);
                        }
                        for k in 0..count {
                            scan[(x + k) * 4 + ch] = bytes[cur + k];
                        }
                        cur += count;
                        x += count;
                    }
                }
            }
        } else {
            let mut x = 0_usize;
            let mut rshift = 0_u32;
            while x < w {
                if cur + 4 > bytes.len() {
                    return Err(HdriError::Truncated);
                }
                let p = [bytes[cur], bytes[cur + 1], bytes[cur + 2], bytes[cur + 3]];
                cur += 4;
                if p[0] == 1 && p[1] == 1 && p[2] == 1 {
                    if x == 0 || rshift >= 24 {
                        return Err(HdriError::InvalidHeader("RLE antigo corrompido".to_owned()));
                    }
                    let rep = usize::from(p[3]) << rshift;
                    let prev = [scan[(x - 1) * 4], scan[(x - 1) * 4 + 1], scan[(x - 1) * 4 + 2], scan[(x - 1) * 4 + 3]];
                    if x + rep > w {
                        return Err(HdriError::Truncated);
                    }
                    for k in 0..rep {
                        scan[(x + k) * 4..((x + k) * 4 + 4)].copy_from_slice(&prev);
                    }
                    x += rep;
                    rshift += 8;
                } else {
                    scan[x * 4..(x * 4 + 4)].copy_from_slice(&p);
                    x += 1;
                    rshift = 0;
                }
            }
        }

        for col in 0..w {
            let dst_x = if flip_x { w - 1 - col } else { col };
            let px = rgbe_to_rgb(scan[col * 4], scan[col * 4 + 1], scan[col * 4 + 2], scan[col * 4 + 3], is_xyze);
            let out = (dst_y * w + dst_x) * 4;
            rgba_f32[out..out + 4].copy_from_slice(&px);
        }
    }

    Ok(HdriImage { width, height, rgba_f32 })
}

#[derive(Debug, Clone)]
struct ExrChannel {
    name: String,
    pixel_type: u32,
}

fn read_cstr(bytes: &[u8], cur: &mut usize) -> Result<String, HdriError> {
    let rel = bytes[*cur..].iter().position(|&b| b == 0).ok_or(HdriError::Truncated)?;
    let s = String::from_utf8_lossy(&bytes[*cur..*cur + rel]).into_owned();
    *cur += rel + 1;
    Ok(s)
}

fn read_u32_le(bytes: &[u8], cur: &mut usize) -> Result<u32, HdriError> {
    if *cur + 4 > bytes.len() {
        return Err(HdriError::Truncated);
    }
    let v = u32::from_le_bytes([bytes[*cur], bytes[*cur + 1], bytes[*cur + 2], bytes[*cur + 3]]);
    *cur += 4;
    Ok(v)
}

fn read_i32_le(bytes: &[u8], cur: &mut usize) -> Result<i32, HdriError> {
    Ok(read_u32_le(bytes, cur)? as i32)
}

fn read_u64_le(bytes: &[u8], cur: &mut usize) -> Result<u64, HdriError> {
    if *cur + 8 > bytes.len() {
        return Err(HdriError::Truncated);
    }
    let v = u64::from_le_bytes([
        bytes[*cur],
        bytes[*cur + 1],
        bytes[*cur + 2],
        bytes[*cur + 3],
        bytes[*cur + 4],
        bytes[*cur + 5],
        bytes[*cur + 6],
        bytes[*cur + 7],
    ]);
    *cur += 8;
    Ok(v)
}

fn exr_undo_predictor_and_reorder(buf: &mut [u8]) -> Vec<u8> {
    for i in 1..buf.len() {
        let p = i32::from(buf[i - 1]) + i32::from(buf[i]) - 128;
        buf[i] = p.rem_euclid(256) as u8;
    }
    let n = buf.len();
    let half = n.div_ceil(2);
    let mut out = vec![0_u8; n];
    for i in 0..half {
        out[i * 2] = buf[i];
        if i * 2 + 1 < n {
            out[i * 2 + 1] = buf[half + i];
        }
    }
    out
}

fn decode_exr_rle(src: &[u8], expected_len: usize) -> Result<Vec<u8>, HdriError> {
    let mut out = Vec::with_capacity(expected_len);
    let mut cur = 0_usize;
    while cur < src.len() && out.len() < expected_len {
        let count = src[cur] as i8;
        cur += 1;
        if count < 0 {
            let n = usize::try_from(-i32::from(count)).map_err(|_| HdriError::Truncated)?;
            if cur + n > src.len() {
                return Err(HdriError::Truncated);
            }
            out.extend_from_slice(&src[cur..cur + n]);
            cur += n;
        } else {
            let n = usize::from(count as u8) + 1;
            if cur >= src.len() {
                return Err(HdriError::Truncated);
            }
            let val = src[cur];
            cur += 1;
            out.resize((out.len() + n).min(expected_len), val);
        }
    }
    if out.len() != expected_len {
        return Err(HdriError::Truncated);
    }
    Ok(exr_undo_predictor_and_reorder(&mut out))
}

fn decode_exr_zip(src: &[u8], expected_len: usize) -> Result<Vec<u8>, HdriError> {
    let mut decoder = ZlibDecoder::new(src);
    let mut out = Vec::with_capacity(expected_len);
    decoder.read_to_end(&mut out).map_err(|_| HdriError::Truncated)?;
    if out.len() != expected_len {
        return Err(HdriError::Truncated);
    }
    Ok(exr_undo_predictor_and_reorder(&mut out))
}

/// Decodifica um arquivo `.exr` single-part por scanline (NONE, RLE, ZIPS, ZIP; canais HALF/FLOAT).
pub fn decode_exr(bytes: &[u8]) -> Result<HdriImage, HdriError> {
    if bytes.len() < 8 || bytes[0..4] != [0x76, 0x2f, 0x31, 0x01] {
        return Err(HdriError::InvalidHeader("assinatura EXR ausente".to_owned()));
    }
    let version = bytes[4];
    let flags = u32::from_le_bytes([bytes[5], bytes[6], bytes[7], 0]);
    if version != 2 || (flags & (0x02 | 0x08 | 0x10)) != 0 {
        return Err(HdriError::Unsupported("apenas EXR single-part por scanline é suportado".to_owned()));
    }
    let mut cur = 8_usize;
    let mut channels: Vec<ExrChannel> = Vec::new();
    let mut compression: Option<u8> = None;
    let mut data_window: Option<[i32; 4]> = None;
    let mut decreasing_y = false;

    loop {
        if cur >= bytes.len() {
            return Err(HdriError::Truncated);
        }
        if bytes[cur] == 0 {
            cur += 1;
            break;
        }
        let attr_name = read_cstr(bytes, &mut cur)?;
        let _attr_type = read_cstr(bytes, &mut cur)?;
        let attr_size = read_u32_le(bytes, &mut cur)? as usize;
        if cur + attr_size > bytes.len() {
            return Err(HdriError::Truncated);
        }
        let attr_end = cur + attr_size;
        match attr_name.as_str() {
            "channels" => {
                while cur < attr_end && bytes[cur] != 0 {
                    let ch_name = read_cstr(bytes, &mut cur)?;
                    let pixel_type = read_u32_le(bytes, &mut cur)?;
                    cur += 12; // pLinear + reserved + xSampling + ySampling
                    channels.push(ExrChannel { name: ch_name, pixel_type });
                }
            }
            "compression" => {
                compression = Some(bytes[cur]);
            }
            "lineOrder" => {
                decreasing_y = bytes[cur] == 1;
            }
            "dataWindow" => {
                let x_min = read_i32_le(bytes, &mut cur)?;
                let y_min = read_i32_le(bytes, &mut cur)?;
                let x_max = read_i32_le(bytes, &mut cur)?;
                let y_max = read_i32_le(bytes, &mut cur)?;
                data_window = Some([x_min, y_min, x_max, y_max]);
            }
            _ => {}
        }
        cur = attr_end;
    }

    let [x_min, y_min, x_max, y_max] = data_window.ok_or_else(|| HdriError::InvalidHeader("dataWindow ausente".to_owned()))?;
    if x_max < x_min || y_max < y_min {
        return Err(HdriError::InvalidDimensions);
    }
    let width = u32::try_from(x_max - x_min + 1).map_err(|_| HdriError::InvalidDimensions)?;
    let height = u32::try_from(y_max - y_min + 1).map_err(|_| HdriError::InvalidDimensions)?;
    if width == 0 || height == 0 || width > HDRI_MAX_DIM || height > HDRI_MAX_DIM {
        return Err(HdriError::InvalidDimensions);
    }
    let comp = compression.ok_or_else(|| HdriError::InvalidHeader("compression ausente".to_owned()))?;
    let lines_per_chunk: usize = match comp {
        0..=2 => 1,
        3 => 16,
        other => return Err(HdriError::Unsupported(format!("compressão EXR #{other}"))),
    };
    if channels.is_empty() {
        return Err(HdriError::InvalidHeader("lista de canais vazia".to_owned()));
    }
    let bytes_per_sample = |pt: u32| -> Result<usize, HdriError> {
        match pt {
            1 => Ok(2),     // HALF
            2 | 0 => Ok(4), // FLOAT | UINT
            other => Err(HdriError::Unsupported(format!("tipo de pixel EXR #{other}"))),
        }
    };
    let mut scanline_stride = 0_usize;
    let mut ch_r = None;
    let mut ch_g = None;
    let mut ch_b = None;
    let mut ch_y = None;
    let mut ch_offsets = Vec::with_capacity(channels.len());
    for (idx, ch) in channels.iter().enumerate() {
        let bps = bytes_per_sample(ch.pixel_type)?;
        ch_offsets.push((scanline_stride, bps, ch.pixel_type));
        scanline_stride += (width as usize) * bps;
        match ch.name.as_str() {
            "R" => ch_r = Some(idx),
            "G" => ch_g = Some(idx),
            "B" => ch_b = Some(idx),
            "Y" => ch_y = Some(idx),
            _ => {}
        }
    }
    let (ir, ig, ib) = match (ch_r, ch_g, ch_b, ch_y) {
        (Some(r), Some(g), Some(b), _) => (r, g, b),
        (None, None, None, Some(y)) => (y, y, y),
        _ => return Err(HdriError::Unsupported("EXR sem canais RGB ou luminância Y".to_owned())),
    };

    let h = height as usize;
    let w = width as usize;
    let num_chunks = h.div_ceil(lines_per_chunk);
    let mut offsets = Vec::with_capacity(num_chunks);
    for _ in 0..num_chunks {
        offsets.push(read_u64_le(bytes, &mut cur)? as usize);
    }

    let read_channel_val = |row_bytes: &[u8], ch_idx: usize, x: usize| -> f32 {
        let (off, bps, ptype) = ch_offsets[ch_idx];
        let p = off + x * bps;
        if ptype == 1 {
            f16_bits_to_f32(u16::from_le_bytes([row_bytes[p], row_bytes[p + 1]]))
        } else if ptype == 2 {
            f32::from_le_bytes([row_bytes[p], row_bytes[p + 1], row_bytes[p + 2], row_bytes[p + 3]])
        } else {
            0.0
        }
    };

    let mut rgba_f32 = vec![0.0_f32; w * h * 4];
    for &offset in &offsets {
        if offset + 8 > bytes.len() {
            return Err(HdriError::Truncated);
        }
        let mut p = offset;
        let y_coord = read_i32_le(bytes, &mut p)?;
        let data_size = read_u32_le(bytes, &mut p)? as usize;
        if p + data_size > bytes.len() {
            return Err(HdriError::Truncated);
        }
        let row_start = (y_coord - y_min).max(0) as usize;
        if row_start >= h {
            continue;
        }
        let chunk_rows = lines_per_chunk.min(h - row_start);
        let expected_len = chunk_rows * scanline_stride;
        let raw_chunk = match comp {
            0 => {
                if data_size < expected_len {
                    return Err(HdriError::Truncated);
                }
                bytes[p..p + expected_len].to_vec()
            }
            1 => decode_exr_rle(&bytes[p..p + data_size], expected_len)?,
            2 | 3 => {
                if data_size == expected_len {
                    bytes[p..p + expected_len].to_vec()
                } else {
                    decode_exr_zip(&bytes[p..p + data_size], expected_len)?
                }
            }
            _ => unreachable!(),
        };

        for r in 0..chunk_rows {
            let line_y = row_start + r;
            let dst_y = if decreasing_y { h - 1 - line_y } else { line_y };
            let row_slice = &raw_chunk[r * scanline_stride..(r + 1) * scanline_stride];
            for x in 0..w {
                let rv = read_channel_val(row_slice, ir, x);
                let gv = read_channel_val(row_slice, ig, x);
                let bv = read_channel_val(row_slice, ib, x);
                let px = sanitize_rgb(rv, gv, bv);
                let dst = (dst_y * w + x) * 4;
                rgba_f32[dst..dst + 4].copy_from_slice(&px);
            }
        }
    }

    Ok(HdriImage { width, height, rgba_f32 })
}
