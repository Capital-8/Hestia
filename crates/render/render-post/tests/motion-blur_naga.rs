//! Validação na CPU do shader do motion blur (W13c), sem dispositivo: `naga` faz o parse e a
//! validação completa. Também fixa o contrato do uniform (`MotionBlur` = 64 B), os pontos de
//! entrada e os literais das constantes espelhadas de `motion_blur.rs`.

use render_post::motion_blur::{
    MotionBlurParams, MOTION_BLUR_EPSILON, MOTION_BLUR_FAR, MOTION_BLUR_HASH_MUL_1, MOTION_BLUR_HASH_MUL_2, MOTION_BLUR_HASH_SEED_X, MOTION_BLUR_HASH_SEED_Y,
    MOTION_BLUR_JITTER_PX, MOTION_BLUR_LOCAL_SIZE, MOTION_BLUR_R2_X, MOTION_BLUR_R2_Y, MOTION_BLUR_SAMPLES, MOTION_BLUR_SHADER, MOTION_BLUR_TAPS,
    MOTION_BLUR_TAP_RADIUS, MOTION_BLUR_TILE, MOTION_BLUR_VELOCITY_LIMIT,
};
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

/// Valor literal de `const NOME: u32 = valor;` no WGSL (aceita sufixo `u` e hexadecimal).
fn wgsl_const_u32(source: &str, name: &str) -> u32 {
    let prefix = format!("const {name}: u32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    let token = line[prefix.len()..].trim_end_matches(';').trim_end_matches('u');
    if let Some(hex) = token.strip_prefix("0x") {
        u32::from_str_radix(hex, 16).expect("literal u32 hexadecimal")
    } else {
        token.parse().expect("literal u32")
    }
}

/// Valor literal de `const NOME: i32 = valor;` no WGSL.
fn wgsl_const_i32(source: &str, name: &str) -> i32 {
    let prefix = format!("const {name}: i32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').parse().expect("literal i32")
}

fn struct_span(module: &Module, name: &str) -> (u32, usize) {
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
fn shader_parseia_e_valida_na_cpu() {
    let (module, _) = validate("motion_blur", MOTION_BLUR_SHADER);
    assert_eq!(
        entries(&module),
        vec![
            ("cs_classify", ShaderStage::Compute),
            ("cs_dilate", ShaderStage::Compute),
            ("cs_filter", ShaderStage::Compute),
        ]
    );
    for entry in &module.entry_points {
        assert_eq!(entry.workgroup_size[..2], [MOTION_BLUR_LOCAL_SIZE, MOTION_BLUR_LOCAL_SIZE], "{}", entry.name);
    }
}

#[test]
fn struct_do_uniforme_bate_com_o_tamanho_rust() {
    let (module, _) = validate("motion_blur", MOTION_BLUR_SHADER);
    let (span, members) = struct_span(&module, "MotionBlur");
    assert_eq!(span as usize, std::mem::size_of::<MotionBlurParams>());
    assert_eq!(span, 64);
    assert_eq!(members, 4);
}

#[test]
fn constantes_do_wgsl_batem_com_motion_blur_rs() {
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "TILE"), MOTION_BLUR_TILE);
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "SAMPLES"), MOTION_BLUR_SAMPLES);
    assert_eq!(wgsl_const_i32(MOTION_BLUR_SHADER, "TAP_RADIUS"), MOTION_BLUR_TAP_RADIUS);
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "TAPS"), MOTION_BLUR_TAPS);
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "LOCAL_SIZE"), MOTION_BLUR_LOCAL_SIZE);
    assert_eq!(wgsl_const_f32(MOTION_BLUR_SHADER, "R2_X"), MOTION_BLUR_R2_X);
    assert_eq!(wgsl_const_f32(MOTION_BLUR_SHADER, "R2_Y"), MOTION_BLUR_R2_Y);
    assert_eq!(wgsl_const_f32(MOTION_BLUR_SHADER, "VELOCITY_LIMIT"), MOTION_BLUR_VELOCITY_LIMIT);
    assert_eq!(wgsl_const_f32(MOTION_BLUR_SHADER, "FAR"), MOTION_BLUR_FAR);
    assert_eq!(wgsl_const_f32(MOTION_BLUR_SHADER, "EPSILON"), MOTION_BLUR_EPSILON);
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "HASH_SEED_X"), MOTION_BLUR_HASH_SEED_X);
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "HASH_SEED_Y"), MOTION_BLUR_HASH_SEED_Y);
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "HASH_MUL_1"), MOTION_BLUR_HASH_MUL_1);
    assert_eq!(wgsl_const_u32(MOTION_BLUR_SHADER, "HASH_MUL_2"), MOTION_BLUR_HASH_MUL_2);
    // O jitter do filtro é uniforme (`mb.motion.w`); o literal fica no Rust e no default.
    assert_eq!(MOTION_BLUR_JITTER_PX, 4.0);
}

#[test]
fn bindings_do_grupo_um_nao_colidem() {
    let (module, _) = validate("motion_blur", MOTION_BLUR_SHADER);
    let mut group1 = Vec::new();
    for (_, variable) in module.global_variables.iter() {
        if let Some(binding) = &variable.binding {
            if binding.group == 1 {
                group1.push(binding.binding);
            }
        }
    }
    group1.sort_unstable();
    let before = group1.len();
    group1.dedup();
    assert_eq!(before, group1.len(), "binding repetido no grupo 1: {group1:?}");
    assert_eq!(group1, (0..8).collect::<Vec<_>>());
}
