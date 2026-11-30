//! Validação na CPU do shader da nitidez adaptativa (ficha W76), sem dispositivo: `naga` (a crate
//! que o wgpu usa) faz o parse e a validação completa do módulo. Também fixa o contrato do uniform
//! (`struct Sharpen` = 16 B = 1 × vec4, o mesmo de `SharpenParams`), os dois pontos de entrada, os
//! grupos de bind (cor + velocidade) e os literais espelhados de `params.rs`.

use render_post::params::{
    SHARPEN_CAS_PEAK_STRONG, SHARPEN_CAS_PEAK_WEAK, SHARPEN_HDR_EDGE_RATIO_END, SHARPEN_HDR_EDGE_RATIO_START, SHARPEN_NOISE_FLOOR, SHARPEN_OVERSHOOT_CEIL,
    SHARPEN_SIGNAL_EPS, SHARPEN_UNDERSHOOT_FLOOR, TAA_ALPHA_MAX, TAA_ALPHA_PER_PX, TAA_ALPHA_STILL,
};
use render_post::sharpen::{SharpenParams, SHARPEN_SHADER};
use wgpu::naga::valid::{Capabilities, GlobalUse, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage, TypeInner};

fn validate(name: &str, source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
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

#[test]
fn shader_do_sharpen_parseia_e_valida_na_cpu() {
    let (module, _) = validate("sharpen", SHARPEN_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(entries, vec![("vs_sharpen", ShaderStage::Vertex), ("fs_sharpen", ShaderStage::Fragment)]);
}

#[test]
fn uniform_do_sharpen_tem_um_vec4_como_o_rust() {
    let (module, _) = validate("sharpen", SHARPEN_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("Sharpen")).then_some(ty))
        .expect("struct Sharpen no WGSL");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("Sharpen não é struct");
    };
    assert_eq!(*span, 16, "span do struct Sharpen");
    assert_eq!(members.len(), 1, "membros do struct Sharpen");
    assert_eq!(std::mem::size_of::<SharpenParams>(), 16, "tamanho de SharpenParams");
}

/// O `fs_sharpen` lê o uniform (grupo 0) e as duas texturas do grupo 1: cor (0) e velocidade (1).
#[test]
fn fragmento_le_cor_e_velocidade_nos_dois_grupos() {
    let (module, info) = validate("sharpen", SHARPEN_SHADER);
    let index = module.entry_points.iter().position(|entry| entry.name == "fs_sharpen").expect("fs_sharpen");
    let function = info.get_entry_point(index);
    let mut bindings: Vec<(u32, u32)> = module
        .global_variables
        .iter()
        .filter(|(handle, _)| function[*handle] != GlobalUse::empty())
        .filter_map(|(_, variable)| variable.binding.map(|binding| (binding.group, binding.binding)))
        .collect();
    bindings.sort_unstable();
    assert_eq!(bindings, vec![(0, 0), (1, 0), (1, 1)], "{bindings:?}");
    let velocity = module
        .global_variables
        .iter()
        .find_map(|(_, variable)| (variable.name.as_deref() == Some("velocity_in")).then_some(variable.binding))
        .flatten()
        .expect("velocity_in declarado no sharpen.wgsl");
    assert_eq!((velocity.group, velocity.binding), (1, 1));
}

#[test]
fn constantes_do_sharpen_no_wgsl_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "TAA_ALPHA_STILL"), TAA_ALPHA_STILL);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "TAA_ALPHA_PER_PX"), TAA_ALPHA_PER_PX);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "TAA_ALPHA_MAX"), TAA_ALPHA_MAX);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "SHARPEN_NOISE_FLOOR"), SHARPEN_NOISE_FLOOR);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "CAS_PEAK_WEAK"), SHARPEN_CAS_PEAK_WEAK);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "CAS_PEAK_STRONG"), SHARPEN_CAS_PEAK_STRONG);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "SIGNAL_EPS"), SHARPEN_SIGNAL_EPS);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "SHARPEN_HDR_EDGE_RATIO_START"), SHARPEN_HDR_EDGE_RATIO_START);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "SHARPEN_HDR_EDGE_RATIO_END"), SHARPEN_HDR_EDGE_RATIO_END);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "SHARPEN_UNDERSHOOT_FLOOR"), SHARPEN_UNDERSHOOT_FLOOR);
    assert_eq!(wgsl_const_f32(SHARPEN_SHADER, "SHARPEN_OVERSHOOT_CEIL"), SHARPEN_OVERSHOOT_CEIL);
    // Os fatores parado/movimento vêm do uniform (`SharpenParams::new`), não de constante WGSL.
    assert!(SHARPEN_SHADER.contains("mix(still_factor, motion_factor, weight)"));
    // A amplitude do CAS e o piso de ruído são o limite de contraste local da ficha W76.
    assert!(SHARPEN_SHADER.contains("fn contrast_weight("));
    assert!(SHARPEN_SHADER.contains("fn motion_strength("));
}
