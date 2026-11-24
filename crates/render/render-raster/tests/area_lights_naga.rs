//! Validação do shader das luzes de área na CPU, sem dispositivo: `naga` (a mesma crate que o wgpu
//! usa) faz o parse e a validação completa do módulo. Também fixa o layout do `GpuAreaLight` e as
//! constantes espelhadas entre `area_lights.rs` e `shaders/area_lights.wgsl`.

use render_raster::area_lights::{
    AreaLightsCount, GpuAreaLight, AREA_LIGHTS_SHADER, AREA_LIGHT_AXIS_Z_EPS, AREA_LIGHT_DISC_SEGMENTS, AREA_LIGHT_EPS, AREA_LIGHT_FRONT_EPS_M,
    AREA_LIGHT_INV_PI, AREA_LIGHT_MAX_RADIANCE, AREA_LIGHT_MIN_ROUGHNESS, AREA_LIGHT_MIN_ROUGHNESS_DISC, AREA_LIGHT_PI, AREA_LIGHT_SHAPE_DISC,
    AREA_LIGHT_SHAPE_RECT, GPU_AREA_LIGHT_BYTES,
};
use wgpu::naga::valid::{Capabilities, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, TypeInner};

fn validate(source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("area_lights: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("area_lights: validação naga falhou:\n{}", error.emit_to_string(source)));
    (module, info)
}

/// Valor literal de `const NOME: f32 = valor;` no WGSL.
fn wgsl_const_f32(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').parse().expect("literal f32")
}

/// Valor literal de `const NOME: u32 = valor;` no WGSL.
fn wgsl_const_u32(source: &str, name: &str) -> u32 {
    let prefix = format!("const {name}: u32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').trim_end_matches('u').parse().expect("literal u32")
}

#[test]
fn area_lights_parseia_e_valida_na_cpu_com_as_funcoes_publicas() {
    let (module, _) = validate(AREA_LIGHTS_SHADER);
    for name in [
        "area_light_basis",
        "area_light_edge",
        "area_light_rect_form_factor",
        "area_light_disc_form_factor",
        "area_light_form_factor",
        "area_light_closest_point",
        "area_light_brdf",
        "area_light_sample",
    ] {
        assert!(
            module.functions.iter().any(|(_, function)| function.name.as_deref() == Some(name)),
            "função {name} ausente no WGSL"
        );
    }
    assert!(module.entry_points.is_empty(), "o módulo é só de funções, sem ponto de entrada");
}

#[test]
fn area_lights_structs_batem_com_o_tamanho_e_os_membros_do_rust() {
    let (module, _) = validate(AREA_LIGHTS_SHADER);
    let struct_info = |name: &str| {
        let ty = module
            .types
            .iter()
            .find_map(|(_, ty)| (ty.name.as_deref() == Some(name)).then_some(ty))
            .unwrap_or_else(|| panic!("struct {name} ausente"));
        let TypeInner::Struct { members, span } = &ty.inner else {
            panic!("{name} não é struct");
        };
        (*span as usize, members.len())
    };
    assert_eq!(struct_info("GpuAreaLight"), (GPU_AREA_LIGHT_BYTES, 4));
    assert_eq!(struct_info("GpuAreaLight").0, std::mem::size_of::<GpuAreaLight>());
    assert_eq!(struct_info("AreaLightsCount"), (16, 1));
    assert_eq!(struct_info("AreaLightsCount").0, std::mem::size_of::<AreaLightsCount>());
}

#[test]
fn constantes_das_luzes_de_area_no_wgsl_batem_com_o_rust() {
    assert_eq!(wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_MAX_RADIANCE"), AREA_LIGHT_MAX_RADIANCE);
    assert_eq!(wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_MIN_ROUGHNESS"), AREA_LIGHT_MIN_ROUGHNESS);
    assert_eq!(
        wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_MIN_ROUGHNESS_DISC"),
        AREA_LIGHT_MIN_ROUGHNESS_DISC
    );
    assert_eq!(wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_FRONT_EPS_M"), AREA_LIGHT_FRONT_EPS_M);
    assert_eq!(wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_EPS"), AREA_LIGHT_EPS);
    assert_eq!(wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_AXIS_Z_EPS"), AREA_LIGHT_AXIS_Z_EPS);
    assert_eq!(wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_PI"), AREA_LIGHT_PI);
    assert_eq!(wgsl_const_f32(AREA_LIGHTS_SHADER, "AREA_LIGHT_INV_PI"), AREA_LIGHT_INV_PI);
    assert_eq!(wgsl_const_u32(AREA_LIGHTS_SHADER, "AREA_LIGHT_DISC_SEGMENTS"), AREA_LIGHT_DISC_SEGMENTS);
    assert_eq!(wgsl_const_u32(AREA_LIGHTS_SHADER, "AREA_LIGHT_SHAPE_RECT"), AREA_LIGHT_SHAPE_RECT);
    assert_eq!(wgsl_const_u32(AREA_LIGHTS_SHADER, "AREA_LIGHT_SHAPE_DISC"), AREA_LIGHT_SHAPE_DISC);
}
