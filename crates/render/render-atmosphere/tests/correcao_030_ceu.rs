//! Correções 0.3.0 do céu: estrelas finas na densidade da 0.2.9, auréola lunar pequena e shaders válidos.

use render_atmosphere::clouds::CLOUDS_WGSL;
use render_atmosphere::sky_gpu::SKY_WGSL;
use render_atmosphere::tables_gpu::wgsl_source;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

fn valida(src: &str) {
    let m = wgsl::parse_str(src).expect("WGSL");
    Validator::new(ValidationFlags::all(), Capabilities::empty()).validate(&m).expect("naga");
}

#[test]
fn ceu_e_nuvens_validam() {
    valida(&wgsl_source(SKY_WGSL));
    valida(CLOUDS_WGSL);
}

#[test]
fn estrelas_mantem_escalas_e_densidades_da_029() {
    // O último argumento é o fluxo, recalibrado de propósito com o céu noturno: d943e9e91 (estrelas mais
    // nítidas, docs/render/RODADA7-031.md) e cd303d021 (noite física, RODADA7-D-031.md, item 2).
    // Grades e densidades não mudaram.
    let src = wgsl_source(SKY_WGSL);
    assert!(src.contains("star_layer(uv01, face, 88.0, 1u, 0.20, 5.0)"));
    assert!(src.contains("star_layer(uv01, face, 180.0, 2u, 0.28 + 0.14 * galactic, 2.0)"));
    assert!(src.contains("star_layer(uv01, face, 350.0, 3u, 0.22 + 0.24 * galactic, 0.65)"));
    assert!(src.contains("pow(fract(rnd.y * 19.3), 2.8)"));
}

#[test]
fn auréola_lunar_cai_rapido_e_termina_cedo() {
    let src = wgsl_source(SKY_WGSL);
    assert!(src.contains("* 4.4) * smoothstep(0.96, 1.04, halo_r) * (1.0 - smoothstep(1.6, 2.6, halo_r))"));
}
