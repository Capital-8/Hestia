//! Decodificação em CPU do mosaico lunar público (albedo e mapa de normais em espaço tangente).

use std::io::Cursor;

pub const MOON_TEX_WIDTH: u32 = 1024;
pub const MOON_TEX_HEIGHT: u32 = 512;

const MOON_ALBEDO_PNG: &[u8] = include_bytes!("../assets/moon/moon_albedo.png");
const MOON_NORMAL_PNG: &[u8] = include_bytes!("../assets/moon/moon_normal.png");

fn decode_rgba8(bytes: &[u8], expected_w: u32, expected_h: u32) -> Vec<u8> {
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().expect("PNG lunar válido");
    let info = reader.info();
    assert_eq!(info.width, expected_w, "largura inesperada da textura lunar");
    assert_eq!(info.height, expected_h, "altura inesperada da textura lunar");
    let mut buf = vec![0u8; reader.output_buffer_size()];
    let out = reader.next_frame(&mut buf).expect("quadro PNG lunar válido");
    let data = &buf[..out.buffer_size()];
    match out.color_type {
        png::ColorType::Rgba => data.to_vec(),
        png::ColorType::Rgb => {
            let mut rgba = Vec::with_capacity((expected_w * expected_h * 4) as usize);
            for px in data.chunks_exact(3) {
                rgba.extend_from_slice(&[px[0], px[1], px[2], 255]);
            }
            rgba
        }
        png::ColorType::Grayscale => {
            let mut rgba = Vec::with_capacity((expected_w * expected_h * 4) as usize);
            for &g in data {
                rgba.extend_from_slice(&[g, g, g, 255]);
            }
            rgba
        }
        png::ColorType::GrayscaleAlpha => {
            let mut rgba = Vec::with_capacity((expected_w * expected_h * 4) as usize);
            for px in data.chunks_exact(2) {
                rgba.extend_from_slice(&[px[0], px[0], px[0], px[1]]);
            }
            rgba
        }
        other => panic!("formato PNG lunar não suportado: {other:?}"),
    }
}

/// Texturas lunares decodificadas em RGBA8 (`1024×512` cada).
pub struct MoonMaps {
    pub albedo_rgba: Vec<u8>,
    pub normal_rgba: Vec<u8>,
}

impl MoonMaps {
    #[must_use]
    pub fn load() -> Self {
        Self {
            albedo_rgba: decode_rgba8(MOON_ALBEDO_PNG, MOON_TEX_WIDTH, MOON_TEX_HEIGHT),
            normal_rgba: decode_rgba8(MOON_NORMAL_PNG, MOON_TEX_WIDTH, MOON_TEX_HEIGHT),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texturas_lunares_embutidas_decodificam_com_variacao() {
        let maps = MoonMaps::load();
        let expected_len = (MOON_TEX_WIDTH * MOON_TEX_HEIGHT * 4) as usize;
        assert_eq!(maps.albedo_rgba.len(), expected_len);
        assert_eq!(maps.normal_rgba.len(), expected_len);
        let a_min = maps.albedo_rgba.iter().copied().min().unwrap();
        let a_max = maps.albedo_rgba.iter().copied().max().unwrap();
        assert!(a_max > a_min + 40, "albedo lunar sem contraste: {a_min}..{a_max}");
    }
}
