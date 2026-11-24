//! Validação na CPU dos shaders da ligação DOF/motion blur (W21b): naga faz parse e validação
//! completa do foco automático e confere que o DOF ganhou o binding 13 do foco sem mudar o
//! contrato do uniform (80 B). Nenhum dispositivo é criado.

use render_post::autofocus::{
    AutofocusUniform, AUTOFOCUS_DENOM_EPS, AUTOFOCUS_FALLBACK_M, AUTOFOCUS_FAR_M, AUTOFOCUS_MAX_M, AUTOFOCUS_MIN_M, AUTOFOCUS_SHADER,
};
use render_post::dof::{DofUniform, DOF_SHADER};
use wgpu::naga::valid::{Capabilities, ModuleInfo, ValidationFlags, Validator};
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
fn shader_do_foco_automatico_parseia_e_valida_na_cpu() {
    let (module, _) = validate("autofocus", AUTOFOCUS_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(entries, vec![("cs_autofocus", ShaderStage::Compute)]);
    assert_eq!(module.entry_points[0].workgroup_size, [1, 1, 1]);
}

#[test]
fn uniforme_do_foco_tem_dezesseis_bytes_como_o_shader() {
    let (module, _) = validate("autofocus", AUTOFOCUS_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("Autofocus")).then_some(ty))
        .expect("struct Autofocus");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("Autofocus não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<AutofocusUniform>());
    assert_eq!(*span, 16);
    assert_eq!(members.len(), 1);
}

#[test]
fn constantes_do_foco_batem_com_o_modulo_rust() {
    assert_eq!(wgsl_const_f32(AUTOFOCUS_SHADER, "FAR_M"), AUTOFOCUS_FAR_M);
    assert_eq!(wgsl_const_f32(AUTOFOCUS_SHADER, "DENOM_EPS"), AUTOFOCUS_DENOM_EPS);
    assert_eq!(wgsl_const_f32(AUTOFOCUS_SHADER, "MIN_FOCUS_M"), AUTOFOCUS_MIN_M);
    assert_eq!(wgsl_const_f32(AUTOFOCUS_SHADER, "MAX_FOCUS_M"), AUTOFOCUS_MAX_M);
    assert_eq!(wgsl_const_f32(AUTOFOCUS_SHADER, "FALLBACK_M"), AUTOFOCUS_FALLBACK_M);
}

#[test]
fn alvo_do_foco_e_r32float_com_storage_write() {
    // `R32Float` é o formato de canal único com storage write no WebGPU core; o alvo é lido pelo
    // DOF como `texture_2d<f32>`. A profundidade do GBuffer continua `texture_depth_2d` (nunca
    // sobe por `write_texture`).
    assert!(AUTOFOCUS_SHADER.contains("texture_storage_2d<r32float, write>"));
    assert!(AUTOFOCUS_SHADER.contains("var depth_tex: texture_depth_2d;"));
    let _ = &AutofocusUniform::new([-0.1, 0.0]).depth_ab;
}

#[test]
fn dof_ganhou_o_binding_do_foco_sem_mudar_o_uniform() {
    let (module, _) = validate("dof", DOF_SHADER);
    let mut group1 = Vec::new();
    for (_, variable) in module.global_variables.iter() {
        if let Some(binding) = &variable.binding {
            if binding.group == 1 {
                group1.push(binding.binding);
            }
        }
    }
    group1.sort_unstable();
    assert!(group1.contains(&13), "binding 13 do foco ausente: {group1:?}");
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("Dof")).then_some(ty))
        .expect("struct Dof");
    let TypeInner::Struct { span, .. } = &ty.inner else {
        panic!("Dof não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<DofUniform>());
    assert_eq!(*span, 80, "o foco automático usa depth_ab.z; o uniform continua com 80 B");
}
