//! Validação Naga e contratos de uniform/constantes dos shaders de SSR, composição,
//! reflexo planar e vidro com SSR (CPU, sem GPU).

use render_raster::params::{
    GLASS_INTERIOR_IBL_FLOOR, PLANAR_CLIP_EPS_M, PLANAR_MATCH_DIST_M, PLANAR_MIRROR_MAX_ROUGHNESS, PLANAR_MIRROR_MIN_METALNESS,
    SSR_COPLANAR_MIN_HEIGHT_M, SSR_DIST_FADE_START, SSR_EDGE_FADE, SSR_GLASS_MAX_STEPS, SSR_MAX_RADIANCE, SSR_MAX_ROUGHNESS,
    SSR_ORIGIN_OFFSET_M, SSR_ORIGIN_OFFSET_PER_DEPTH, SSR_ROUGH_FADE_START, SSR_THICKNESS_BASE_M, SSR_THICKNESS_FADE_START,
    SSR_THICKNESS_PER_DEPTH,
};
use render_raster::{PlanarUniform, SsrUniform, ALPHA_SSR_SHADER, PLANAR_SHADER, SSR_COMPOSITE_SHADER, SSR_SHADER};
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{Module, TypeInner};

fn validate(name: &str, source: &str) -> Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|e| panic!("{name}: parse WGSL falhou:\n{}", e.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|e| panic!("{name}: validação naga falhou:\n{}", e.emit_to_string(source)));
    module
}

fn wgsl_f32(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    source
        .lines()
        .find_map(|line| line.strip_prefix(&prefix))
        .unwrap_or_else(|| panic!("{name} ausente no WGSL"))
        .trim_end_matches(';')
        .parse()
        .expect("f32")
}

fn wgsl_u32(source: &str, name: &str) -> u32 {
    let prefix = format!("const {name}: u32 = ");
    source
        .lines()
        .find_map(|line| line.strip_prefix(&prefix))
        .unwrap_or_else(|| panic!("{name} ausente no WGSL"))
        .trim_end_matches(';')
        .trim_end_matches('u')
        .parse()
        .expect("u32")
}

fn check_struct_size(module: &Module, label: &str, name: &str, expected: usize) {
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some(name)).then_some(ty))
        .unwrap_or_else(|| panic!("{label}: struct {name} ausente"));
    let TypeInner::Struct { span, .. } = &ty.inner else {
        panic!("{label}: {name} não é struct");
    };
    assert_eq!(*span as usize, expected, "{label}: tamanho de {name}");
}

#[test]
fn shaders_ssr_planar_e_vidro_validam_em_naga() {
    let ssr_mod = validate("ssr", SSR_SHADER);
    check_struct_size(&ssr_mod, "ssr", "SsrFrame", std::mem::size_of::<SsrUniform>());
    assert_eq!(std::mem::size_of::<SsrUniform>(), 272);

    let comp_mod = validate("ssr_composite", SSR_COMPOSITE_SHADER);
    check_struct_size(&comp_mod, "ssr_composite", "SsrFrame", std::mem::size_of::<SsrUniform>());

    let planar_mod = validate("planar", PLANAR_SHADER);
    check_struct_size(&planar_mod, "planar", "PlanarFrame", std::mem::size_of::<PlanarUniform>());
    assert_eq!(std::mem::size_of::<PlanarUniform>(), 272);

    let alpha_ssr_mod = validate("alpha_ssr", ALPHA_SSR_SHADER);
    check_struct_size(&alpha_ssr_mod, "alpha_ssr", "SsrFrame", std::mem::size_of::<SsrUniform>());
    assert!(alpha_ssr_mod.entry_points.iter().any(|ep| ep.name == "fs_alpha_env_ssr"));
}

#[test]
fn constantes_ssr_e_planar_batem_entre_rust_e_wgsl() {
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_DIST_FADE_START"), SSR_DIST_FADE_START);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_THICKNESS_BASE_M"), SSR_THICKNESS_BASE_M);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_THICKNESS_PER_DEPTH"), SSR_THICKNESS_PER_DEPTH);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_THICKNESS_FADE_START"), SSR_THICKNESS_FADE_START);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_ORIGIN_OFFSET_M"), SSR_ORIGIN_OFFSET_M);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_ORIGIN_OFFSET_PER_DEPTH"), SSR_ORIGIN_OFFSET_PER_DEPTH);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_COPLANAR_MIN_HEIGHT_M"), SSR_COPLANAR_MIN_HEIGHT_M);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_ROUGH_FADE_START"), SSR_ROUGH_FADE_START);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_MAX_ROUGHNESS"), SSR_MAX_ROUGHNESS);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_EDGE_FADE"), SSR_EDGE_FADE);
    assert_eq!(wgsl_f32(SSR_SHADER, "SSR_MAX_RADIANCE"), SSR_MAX_RADIANCE);

    assert_eq!(wgsl_f32(SSR_COMPOSITE_SHADER, "PLANAR_MIRROR_MAX_ROUGHNESS"), PLANAR_MIRROR_MAX_ROUGHNESS);
    assert_eq!(wgsl_f32(SSR_COMPOSITE_SHADER, "PLANAR_MIRROR_MIN_METALNESS"), PLANAR_MIRROR_MIN_METALNESS);
    assert_eq!(wgsl_f32(SSR_COMPOSITE_SHADER, "PLANAR_MATCH_DIST_M"), PLANAR_MATCH_DIST_M);
    assert_eq!(wgsl_f32(SSR_COMPOSITE_SHADER, "SSR_ROUGH_FADE_START"), SSR_ROUGH_FADE_START);
    assert_eq!(wgsl_f32(SSR_COMPOSITE_SHADER, "SSR_MAX_ROUGHNESS"), SSR_MAX_ROUGHNESS);

    assert_eq!(wgsl_f32(PLANAR_SHADER, "PLANAR_CLIP_EPS_M"), PLANAR_CLIP_EPS_M);
    assert_eq!(wgsl_u32(ALPHA_SSR_SHADER, "SSR_GLASS_MAX_STEPS"), SSR_GLASS_MAX_STEPS);
    assert_eq!(SSR_GLASS_MAX_STEPS, 64);
    assert_eq!(wgsl_f32(ALPHA_SSR_SHADER, "SSR_DIST_FADE_START"), SSR_DIST_FADE_START);
    assert_eq!(wgsl_f32(ALPHA_SSR_SHADER, "SSR_THICKNESS_BASE_M"), SSR_THICKNESS_BASE_M);
    assert_eq!(wgsl_f32(ALPHA_SSR_SHADER, "SSR_THICKNESS_PER_DEPTH"), SSR_THICKNESS_PER_DEPTH);
    assert_eq!(wgsl_f32(ALPHA_SSR_SHADER, "SSR_THICKNESS_FADE_START"), SSR_THICKNESS_FADE_START);
    assert_eq!(wgsl_f32(ALPHA_SSR_SHADER, "SSR_EDGE_FADE"), SSR_EDGE_FADE);
    assert_eq!(wgsl_f32(ALPHA_SSR_SHADER, "SSR_MAX_RADIANCE"), SSR_MAX_RADIANCE);
    assert_eq!(wgsl_f32(ALPHA_SSR_SHADER, "GLASS_INTERIOR_IBL_FLOOR"), GLASS_INTERIOR_IBL_FLOOR);
}
