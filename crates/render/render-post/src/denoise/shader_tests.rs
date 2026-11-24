//! Validação na CPU dos shaders do denoiser (F5.4), sem dispositivo: `naga` faz o parse e a
//! validação completa. Também fixa o contrato do uniform (`DenoiseFrame` = 240 B) e as constantes
//! do kernel B3 espelhadas de `atrous.rs`.

use crate::denoise::atrous::B3_KERNEL;
use crate::denoise::gpu::{DenoiseUniform, DENOISE_ATROUS_SHADER, DENOISE_LOCAL_SIZE, DENOISE_TEMPORAL_SHADER};
use wgpu::naga::valid::{Capabilities, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage, TypeInner};

fn validate(name: &str, source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
    (module, info)
}

fn entries(module: &Module) -> Vec<(&str, ShaderStage)> {
    module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect()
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

fn frame_span(module: &Module, name: &str) -> (u32, usize) {
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some(name)).then_some(ty))
        .unwrap_or_else(|| panic!("struct {name}"));
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("{name} não é struct");
    };
    (*span, members.len())
}

#[test]
fn shaders_do_denoiser_parseiam_e_validam_na_cpu() {
    for (name, source) in [("denoise_temporal", DENOISE_TEMPORAL_SHADER), ("denoise_atrous", DENOISE_ATROUS_SHADER)] {
        let (module, _) = validate(name, source);
        for entry in module.entry_points {
            assert_eq!(entry.workgroup_size[..2], [DENOISE_LOCAL_SIZE, DENOISE_LOCAL_SIZE], "{name}: {}", entry.name);
        }
    }
}

#[test]
fn temporal_tem_um_compute_e_atrous_tem_dois() {
    let (temporal, _) = validate("denoise_temporal", DENOISE_TEMPORAL_SHADER);
    assert_eq!(entries(&temporal), vec![("cs_temporal", ShaderStage::Compute)]);
    let (atrous, _) = validate("denoise_atrous", DENOISE_ATROUS_SHADER);
    let names = entries(&atrous);
    assert_eq!(names.len(), 2, "{names:?}");
    assert!(names.contains(&("cs_atrous", ShaderStage::Compute)), "{names:?}");
    assert!(names.contains(&("cs_remodulate", ShaderStage::Compute)), "{names:?}");
}

#[test]
fn struct_do_uniforme_bate_com_o_tamanho_rust() {
    // DenoiseFrame: 2 matrizes (128 B) + 7 vetores de 16 B (112 B) = 240 B, o mesmo de `DenoiseUniform`.
    for (name, source) in [("denoise_temporal", DENOISE_TEMPORAL_SHADER), ("denoise_atrous", DENOISE_ATROUS_SHADER)] {
        let (module, _) = validate(name, source);
        let (span, members) = frame_span(&module, "DenoiseFrame");
        assert_eq!(span as usize, std::mem::size_of::<DenoiseUniform>(), "{name}");
        assert_eq!(span, 240, "{name}");
        assert_eq!(members, 9, "{name}");
    }
}

#[test]
fn constantes_do_kernel_b3_no_wgsl_batem_com_atrous_rs() {
    assert_eq!(wgsl_const_f32(DENOISE_ATROUS_SHADER, "K0"), B3_KERNEL[0]);
    assert_eq!(wgsl_const_f32(DENOISE_ATROUS_SHADER, "K1"), B3_KERNEL[1]);
    assert_eq!(wgsl_const_f32(DENOISE_ATROUS_SHADER, "K2"), B3_KERNEL[2]);
}
