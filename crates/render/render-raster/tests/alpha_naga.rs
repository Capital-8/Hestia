//! Validação Naga e espelho de constantes/structs de `shaders/alpha.wgsl` (CPU, sem GPU).

use render_raster::material::MaterialGpu;
use render_raster::params::{
    GLASS_DIFFUSE_BASE, GLASS_ENV_HORIZON_MIN, GLASS_F0_DIELECTRIC, GLASS_FROST_HIGH, GLASS_FROST_LOW, GLASS_FROST_TRANSMIT_CUT, GLASS_INTERIOR_IBL_FLOOR,
    GLASS_SPECULAR_MAX_RADIANCE, HDR_F16_MAX, ROUGHNESS_FLOOR,
};
use render_raster::pipeline::FrameUniforms;
use render_raster::ALPHA_SHADER;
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

#[test]
fn shader_alpha_valida_em_naga_com_capacidades_vazias() {
    let module = validate("alpha", ALPHA_SHADER);
    for (name, expected_size) in [
        ("Frame", std::mem::size_of::<FrameUniforms>()),
        ("MaterialGpu", std::mem::size_of::<MaterialGpu>()),
    ] {
        let ty = module
            .types
            .iter()
            .find_map(|(_, ty)| (ty.name.as_deref() == Some(name)).then_some(ty))
            .unwrap_or_else(|| panic!("struct {name} ausente em ALPHA_SHADER"));
        let TypeInner::Struct { span, .. } = &ty.inner else {
            panic!("{name} não é struct");
        };
        assert_eq!(*span as usize, expected_size, "tamanho de {name}");
    }
    let has_entry = |name: &str| module.entry_points.iter().any(|ep| ep.name == name);
    assert!(has_entry("vs_alpha"));
    assert!(has_entry("fs_alpha_transmit"));
    assert!(has_entry("fs_alpha_reflect"));
}

#[test]
fn constantes_do_vidro_batem_entre_rust_e_wgsl() {
    assert_eq!(wgsl_f32(ALPHA_SHADER, "ROUGHNESS_FLOOR"), ROUGHNESS_FLOOR);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "HDR_F16_MAX"), HDR_F16_MAX);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_F0_DIELECTRIC"), GLASS_F0_DIELECTRIC);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_FROST_LOW"), GLASS_FROST_LOW);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_FROST_HIGH"), GLASS_FROST_HIGH);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_FROST_TRANSMIT_CUT"), GLASS_FROST_TRANSMIT_CUT);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_DIFFUSE_BASE"), GLASS_DIFFUSE_BASE);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_ENV_HORIZON_MIN"), GLASS_ENV_HORIZON_MIN);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_SPECULAR_MAX_RADIANCE"), GLASS_SPECULAR_MAX_RADIANCE);
    assert_eq!(wgsl_f32(ALPHA_SHADER, "GLASS_INTERIOR_IBL_FLOOR"), GLASS_INTERIOR_IBL_FLOOR);
}
