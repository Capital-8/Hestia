//! Testes de contrato (0.3.0) para Céu (gradientes, nuvens em camadas, Lua) e HDRI 360:
//! 1. Validação CPU (Naga) dos shaders `hdri.wgsl`, `sky_gpu.wgsl` e `clouds.wgsl`.
//! 2. Roundtrip equiretangular Z-up, decodificação RGBE e EXR sem compressão, busca do ponto mais
//!    brilhante e rotação coerente do sol + IBL (`SkyIblKey::with_extra`).

use render_atmosphere::clouds::CLOUDS_WGSL;
use render_atmosphere::hdri::{
    analyze_hdri, decode_hdri_bytes, dir_to_equirect_uv, equirect_uv_to_dir, pack_rgba16f, rotate_dir_z, HdriImage,
};
use render_atmosphere::hdri_gpu::HDRI_WGSL;
use render_atmosphere::ibl::SkyIblKey;
use render_atmosphere::sky_gpu::SKY_WGSL;
use render_atmosphere::tables_gpu::wgsl_source;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::ShaderStage;

fn validate(label: &str, source: &str) {
    let module = wgsl::parse_str(source).unwrap_or_else(|e| panic!("{label}: WGSL falhou:\n{}", e.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|e| panic!("{label}: naga falhou:\n{}", e.emit_to_string(source)));
}

#[test]
fn shaders_ceu_nuvens_e_hdri_validam_em_naga() {
    validate("hdri", HDRI_WGSL);
    validate("clouds", CLOUDS_WGSL);
    let sky_src = wgsl_source(SKY_WGSL);
    let module = wgsl::parse_str(&sky_src).expect("sky_gpu parse");
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .expect("sky_gpu valid");
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|e| (e.name.as_str(), e.stage)).collect();
    assert!(entries.contains(&("fs_sky", ShaderStage::Fragment)));
    assert!(entries.contains(&("fs_sky_octa", ShaderStage::Fragment)));
    assert!(entries.contains(&("fs_sky_seen", ShaderStage::Fragment)));

    let hdri_mod = wgsl::parse_str(HDRI_WGSL).expect("hdri parse");
    let hdri_entries: Vec<(&str, ShaderStage)> = hdri_mod.entry_points.iter().map(|e| (e.name.as_str(), e.stage)).collect();
    assert!(hdri_entries.contains(&("fs_hdri_background", ShaderStage::Fragment)));
    assert!(hdri_entries.contains(&("fs_hdri_ibl_oct", ShaderStage::Fragment)));
    assert!(hdri_entries.contains(&("fs_hdri_sky_seen", ShaderStage::Fragment)));
}

#[test]
fn ida_e_volta_equiretangular_e_rotacao_em_z_sao_coerentes() {
    let dirs = [
        [1.0_f32, 0.0, 0.0],
        [0.0, 1.0, 0.0],
        [-0.4, 0.7, 0.58],
        [0.2, -0.3, 0.93],
    ];
    for d in dirs {
        let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        let n = [d[0] / len, d[1] / len, d[2] / len];
        let uv = dir_to_equirect_uv(n, 0.0);
        let back = equirect_uv_to_dir(uv[0], uv[1]);
        for c in 0..3 {
            assert!((n[c] - back[c]).abs() < 1e-4, "n={n:?} back={back:?}");
        }
        let rot = rotate_dir_z(n, 120.0);
        let uv_rot = dir_to_equirect_uv(rot, 120.0);
        assert!((uv[0] - uv_rot[0]).abs() < 1e-4 || (uv[0] - uv_rot[0]).abs() > 0.9999);
        assert!((uv[1] - uv_rot[1]).abs() < 1e-4);
    }
}

#[test]
fn pico_mais_brilhante_do_hdri_gira_com_rotacao() {
    let w = 32_usize;
    let h = 16_usize;
    let mut rgba = vec![0.0_f32; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let idx = (y * w + x) * 4;
            let is_upper = y < h / 2;
            rgba[idx] = if is_upper { 0.25 } else { 0.05 };
            rgba[idx + 1] = if is_upper { 0.35 } else { 0.05 };
            rgba[idx + 2] = if is_upper { 0.65 } else { 0.05 };
            rgba[idx + 3] = 1.0;
        }
    }
    // Sol sintético forte em u ~ 0,25, v ~ 0,25
    let sx = w / 4;
    let sy = h / 4;
    let sidx = (sy * w + sx) * 4;
    rgba[sidx] = 80.0;
    rgba[sidx + 1] = 65.0;
    rgba[sidx + 2] = 40.0;

    let img = HdriImage {
        width: w as u32,
        height: h as u32,
        rgba_f32: rgba,
    };
    let analysis = analyze_hdri(&img);
    let f0 = analysis.for_frame(0.0, 1.0, 1.0, 1.0);
    let f120 = analysis.for_frame(120.0, 1.0, 1.0, 1.0);
    let dot = f0.sun_direction[0] * f120.sun_direction[0]
        + f0.sun_direction[1] * f120.sun_direction[1]
        + f0.sun_direction[2] * f120.sun_direction[2];
    let z_cos_120 = f0.sun_direction[0] * f120.sun_direction[0] + f0.sun_direction[1] * f120.sun_direction[1];
    let expected = 120.0_f32.to_radians().cos()
        * (f0.sun_direction[0] * f0.sun_direction[0] + f0.sun_direction[1] * f0.sun_direction[1]);
    assert!(dot < 0.7 && (z_cos_120 - expected).abs() < 1e-4, "dot={dot} z={z_cos_120} exp={expected}");
}

#[test]
fn decodifica_rgbe_nao_comprimido_e_empacota_f16() {
    let header = b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 2\n";
    let mut bytes = header.to_vec();
    // Pixel 0: (128, 64, 64, 129) => scale = 2^(129-128-8) = 2^-7 = 1/128
    bytes.extend_from_slice(&[128, 64, 64, 129]);
    bytes.extend_from_slice(&[64, 128, 64, 129]);
    let img = decode_hdri_bytes("teste.hdr", &bytes).expect("rgbe");
    assert_eq!((img.width, img.height), (2, 1));
    assert!((img.rgba_f32[0] - 1.0).abs() < 0.02, "r={}", img.rgba_f32[0]);
    assert!((img.rgba_f32[5] - 1.0).abs() < 0.02, "g2={}", img.rgba_f32[5]);
    let packed = pack_rgba16f(&img.rgba_f32);
    assert_eq!(packed.len(), 2 * 4 * 2);
}

#[test]
fn chave_ibl_distingue_hdri_por_extra() {
    let base = SkyIblKey::from_sun_scaled([0.0, 0.5, 0.866], 1.0);
    let a = base.with_extra(0x1111);
    let b = base.with_extra(0x2222);
    assert_ne!(base, a);
    assert_ne!(a, b);
}
