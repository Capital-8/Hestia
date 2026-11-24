//! Validação na CPU do shader do DOF (ficha W13b), sem dispositivo: `naga` faz o parse e a
//! validação completa. Segue o padrão de `denoise/shader_tests.rs`, mas em arquivo próprio (a ficha
//! pede para não mexer no `shader_validate.rs`).
//!
//! Também fixa o contrato do uniform (`DofUniform` = 80 B) e a tabela de taps do gather que a CPU
//! espelha em `DOF_GATHER_TAPS`.

use render_post::dof::{DofUniform, DOF_GATHER_TAPS, DOF_GATHER_TAPS_V1, DOF_LOCAL_SIZE, DOF_PRESORT_TAPS, DOF_SHADER, DOF_TILE_SIZE};
use wgpu::naga::valid::{Capabilities, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage};

fn validate(source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("dof: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("dof: validação naga falhou:\n{}", error.emit_to_string(source)));
    (module, info)
}

fn entries(module: &Module) -> Vec<(&str, ShaderStage)> {
    module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect()
}

/// Valor literal de `const NOME: tipo = valor;` no WGSL (inteiro ou real).
fn wgsl_const(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}:");
    let line = source
        .lines()
        .find(|line| line.trim_start().starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    let value = line.split('=').nth(1).expect("literal").trim().trim_end_matches(';');
    value.trim_end_matches('u').parse().expect("literal numérico")
}

#[test]
fn shader_do_dof_parseia_e_valida_na_cpu() {
    let (module, _) = validate(DOF_SHADER);
    let names = entries(&module);
    assert_eq!(names.len(), 5, "{names:?}");
    for entry in &module.entry_points {
        assert_eq!(entry.stage, ShaderStage::Compute);
        assert_eq!(entry.workgroup_size[..2], [DOF_LOCAL_SIZE, DOF_LOCAL_SIZE], "{}", entry.name);
    }
    for name in ["cs_coc_tiles", "cs_presort", "cs_gather", "cs_median", "cs_upsample"] {
        assert!(names.contains(&(name, ShaderStage::Compute)), "entrada {name} ausente: {names:?}");
    }
}

#[test]
fn uniform_do_dof_bate_com_o_tamanho_rust() {
    let (module, _) = validate(DOF_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("Dof")).then_some(ty))
        .expect("struct Dof");
    let wgpu::naga::TypeInner::Struct { members, span } = &ty.inner else {
        panic!("Dof não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<DofUniform>());
    assert_eq!(*span, 80);
    assert_eq!(members.len(), 5);
}

#[test]
fn constantes_do_wgsl_batem_com_o_modulo_rust() {
    assert_eq!(wgsl_const(DOF_SHADER, "TILE"), DOF_TILE_SIZE as f32);
    assert_eq!(wgsl_const(DOF_SHADER, "PRESORT_TAPS"), DOF_PRESORT_TAPS as f32);
    assert_eq!(wgsl_const(DOF_SHADER, "GATHER_TAP_COUNT"), DOF_GATHER_TAPS_V1 as f32);
    assert_eq!(DOF_GATHER_TAPS.len(), DOF_GATHER_TAPS_V1 as usize);
    // Último tap do anel externo (24º a 2π·23/24): (cos, sin) = (0,965925826; −0,258819045).
    let last = DOF_GATHER_TAPS[32];
    assert!((last[0] - 0.965_925_8).abs() < 1e-7, "{last:?}");
    assert!((last[1] + 0.258_819_05).abs() < 1e-7, "{last:?}");
    assert_eq!(last[2], 1.0);
}

#[test]
fn tabela_de_taps_do_wgsl_tem_trinta_e_tres_entradas() {
    let block = DOF_SHADER.split("const TAPS: array<vec3<f32>, 33>").nth(1).expect("bloco const TAPS");
    let block = block.split(");").next().expect("fim do array");
    assert_eq!(block.matches("vec3<f32>(").count(), 33);
}
