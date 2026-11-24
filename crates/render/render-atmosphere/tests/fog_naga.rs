//! W15b — validação do WGSL da névoa por `wgpu::naga` na CPU (teste próprio, sem GPU).
//!
//! Confere que `fog.wgsl` parseia e valida com capacidades vazias, que `cs_fog` existe, que o
//! uniforme `FogFrame` tem o mesmo tamanho/campos de [`FogUniform`] e que os literais do WGSL batem
//! com as constantes de `fog.rs` (o portão de CPU não roda GPU).

use render_atmosphere::fog::{FogUniform, FOG_HEIGHT_MAX_M, FOG_HEIGHT_MIN_M, FOG_PHASE_G, FOG_STEPS_DEFAULT, FOG_STEPS_MAX, FOG_WGSL};
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{Module, TypeInner};

fn validate() -> Module {
    let module = wgsl::parse_str(FOG_WGSL).unwrap_or_else(|error| panic!("parse WGSL da névoa:\n{}", error.emit_to_string(FOG_WGSL)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("validação naga da névoa:\n{}", error.emit_to_string(FOG_WGSL)));
    module
}

fn const_f32(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').parse().expect("literal f32")
}

fn const_u32(source: &str, name: &str) -> u32 {
    let prefix = format!("const {name}: u32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').trim_end_matches('u').parse().expect("literal u32")
}

#[test]
fn shader_da_nevoa_parseia_e_valida_na_cpu() {
    let module = validate();
    assert!(
        module.entry_points.iter().any(|point| point.name == "cs_fog"),
        "ponto de entrada cs_fog ausente"
    );
}

#[test]
fn uniforme_da_nevoa_tem_o_mesmo_tamanho_e_campos_no_wgsl() {
    let module = validate();
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("FogFrame")).then_some(ty))
        .expect("FogFrame ausente");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("FogFrame não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<FogUniform>());
    assert_eq!(*span, 144);
    assert_eq!(members.len(), 6);
    let nomes: Vec<&str> = members.iter().map(|member| member.name.as_deref().unwrap_or("")).collect();
    assert_eq!(nomes, ["inv_view_proj", "camera_pos", "sun_dir", "sun_irradiance", "fog", "screen"]);
}

#[test]
fn constantes_do_wgsl_batem_com_o_modulo_rust() {
    let escalares: [(&str, f32); 3] = [
        ("FOG_PHASE_G", FOG_PHASE_G),
        ("FOG_HEIGHT_MIN_M", FOG_HEIGHT_MIN_M),
        ("FOG_HEIGHT_MAX_M", FOG_HEIGHT_MAX_M),
    ];
    for (name, esperado) in escalares {
        let valor = const_f32(FOG_WGSL, name);
        assert!((valor - esperado).abs() <= esperado.abs() * 1e-6, "WGSL {name} = {valor}, Rust = {esperado}");
    }
    assert_eq!(const_f32(FOG_WGSL, "FOG_STEPS_MAX"), FOG_STEPS_MAX as f32);
    assert_eq!(const_u32(FOG_WGSL, "FOG_STEPS_DEFAULT"), FOG_STEPS_DEFAULT);
}
