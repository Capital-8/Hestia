//! Saída do oráculo: PNG sRGB tonemapeado, `.f32` HDR cru e `.json` de metadados.

use std::fs;
use std::path::Path;

use render_post::encode_png;

/// Metadados do render gravados em `oraculo.json`.
#[derive(Debug, Clone, Copy)]
pub struct OutputMeta {
    pub spp: u32,
    pub bounces: u32,
    pub seed: u32,
    pub ms: f64,
    pub max_luminance: f32,
    pub mean_luminance: f32,
    /// `EV` de exposição do settings (`atmosphere.exposure.ev`).
    pub ev: f64,
}

/// ACES Narkowicz (o mesmo do `tonemap.wgsl` atual).
#[must_use]
pub fn aces_narkowicz(color: [f32; 3]) -> [f32; 3] {
    let curve = |value: f32| {
        let a = 2.51;
        let b = 0.03;
        let c = 2.43;
        let d = 0.59;
        let e = 0.14;
        ((value * (a * value + b)) / (value * (c * value + d) + e)).clamp(0.0, 1.0)
    };
    [curve(color[0]), curve(color[1]), curve(color[2])]
}

/// Exposição linear do settings: `1/(1,2·2^EV)`.
#[must_use]
pub fn exposure_scale(ev: f64) -> f32 {
    // spec: SPEC-POST-AA-LENTE §9.3 — multiplicador linear `1/(1,2·2^EV)`.
    (1.0 / (1.2 * 2.0f64.powf(ev))) as f32
}

/// Converte radiância HDR em RGBA8 **linear** (o `encode_png` aplica o OETF sRGB).
#[must_use]
pub fn tonemap_rgba8(pixels: &[[f32; 3]], ev: f64) -> Vec<u8> {
    let exposure = exposure_scale(ev);
    let mut out = Vec::with_capacity(pixels.len() * 4);
    for &pixel in pixels {
        let display = aces_narkowicz([pixel[0] * exposure, pixel[1] * exposure, pixel[2] * exposure]);
        for channel in display {
            out.push((channel * 255.0).round().clamp(0.0, 255.0) as u8);
        }
        out.push(255);
    }
    out
}

/// Grava os três arquivos em `out_dir` (cria a pasta).
pub fn write_outputs(out_dir: &Path, width: u32, height: u32, pixels: &[[f32; 3]], meta: &OutputMeta) -> Result<(), String> {
    if pixels.len() != width as usize * height as usize {
        return Err(format!(
            "buffer com {} pixels; {width}×{height} precisa de {}",
            pixels.len(),
            width as usize * height as usize
        ));
    }
    fs::create_dir_all(out_dir).map_err(|error| format!("criar {}: {error}", out_dir.display()))?;

    let rgba = tonemap_rgba8(pixels, meta.ev);
    let png = encode_png(width, height, &rgba).map_err(|error| format!("PNG: {error}"))?;
    fs::write(out_dir.join("oraculo.png"), png).map_err(|error| format!("oraculo.png: {error}"))?;

    let mut raw = Vec::with_capacity(12 + pixels.len() * 12);
    raw.extend_from_slice(b"ORAC");
    raw.extend_from_slice(&width.to_le_bytes());
    raw.extend_from_slice(&height.to_le_bytes());
    for pixel in pixels {
        for channel in pixel {
            raw.extend_from_slice(&channel.to_le_bytes());
        }
    }
    fs::write(out_dir.join("oraculo.f32"), raw).map_err(|error| format!("oraculo.f32: {error}"))?;

    let json = serde_json::json!({
        "spp": meta.spp,
        "bounces": meta.bounces,
        "seed": meta.seed,
        "ms": meta.ms,
        "maxLuminance": meta.max_luminance,
        "meanLuminance": meta.mean_luminance,
    });
    let text = serde_json::to_string_pretty(&json).map_err(|error| format!("JSON: {error}"))?;
    fs::write(out_dir.join("oraculo.json"), text).map_err(|error| format!("oraculo.json: {error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("relógio").as_nanos();
        std::env::temp_dir().join(format!("hestia-oraculo-{name}-{}-{stamp}", std::process::id()))
    }

    #[test]
    fn aces_e_exposicao_tem_valores_literais() {
        // ACES Narkowicz em 0 e 1: f(0) = 0 e f(1) = 2,54/3,16 ≈ 0,8038.
        assert!((aces_narkowicz([0.0; 3])[0] - 0.0).abs() < 1e-9);
        assert!((aces_narkowicz([1.0; 3])[0] - 0.803_797_5).abs() < 1e-5);
        // EV 0 → 1/1,2 ≈ 0,8333; EV 1 → 1/2,4 ≈ 0,4167.
        assert!((exposure_scale(0.0) - 0.833_333_3).abs() < 1e-6);
        assert!((exposure_scale(1.0) - 0.416_666_7).abs() < 1e-6);
    }

    #[test]
    fn f32_tem_cabecalho_orac_e_tamanho_esperado() {
        let dir = temp_dir("f32");
        let width = 4_u32;
        let height = 3_u32;
        let pixels: Vec<[f32; 3]> = (0..width * height).map(|i| [i as f32, 0.5, 1.0]).collect();
        let meta = OutputMeta {
            spp: 7,
            bounces: 4,
            seed: 42,
            ms: 12.5,
            max_luminance: 3.0,
            mean_luminance: 0.7,
            ev: 0.0,
        };
        write_outputs(&dir, width, height, &pixels, &meta).expect("saída");

        let raw = fs::read(dir.join("oraculo.f32")).expect("oraculo.f32");
        assert_eq!(&raw[..4], b"ORAC");
        assert_eq!(u32::from_le_bytes(raw[4..8].try_into().expect("largura")), width);
        assert_eq!(u32::from_le_bytes(raw[8..12].try_into().expect("altura")), height);
        assert_eq!(raw.len(), 12 + width as usize * height as usize * 12);

        let json = fs::read_to_string(dir.join("oraculo.json")).expect("oraculo.json");
        assert!(json.contains("\"spp\": 7"), "{json}");
        assert!(dir.join("oraculo.png").is_file(), "PNG ausente");
        let _ = fs::remove_dir_all(&dir);
    }
}
