//! Validação na CPU do shader do bloom (W39), sem dispositivo: `naga` (a mesma crate que o wgpu
//! usa) faz o parse e a validação completa. Também fixa o contrato do uniform (`struct Bloom` = 32 B)
//! e os literais do kernel espelhados de `bloom.rs` (`BLOOM_*`).

use render_post::bloom::{
    shader_source, BloomPlan, BloomUniform, BLOOM_COMPACT_FORMAT, BLOOM_FORMAT, BLOOM_KARIS_K, BLOOM_LOCAL_SIZE, BLOOM_SHADER, BLOOM_WEIGHT_AXIAL,
    BLOOM_WEIGHT_CENTER, BLOOM_WEIGHT_CORNER, BLOOM_WEIGHT_DIAGONAL, BLOOM_WEIGHT_TENT,
};
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage, TypeInner};

fn validate(name: &str, source: &str) -> Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
    module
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

#[test]
fn shader_do_bloom_parseia_e_valida_na_cpu() {
    let module = validate("bloom", BLOOM_SHADER);
    for entry in &module.entry_points {
        assert_eq!(entry.workgroup_size[..2], [BLOOM_LOCAL_SIZE, BLOOM_LOCAL_SIZE], "{}", entry.name);
    }
}

#[test]
fn shader_do_bloom_tem_prefilter_down_up_e_up_final() {
    let module = validate("bloom", BLOOM_SHADER);
    let names = entries(&module);
    assert_eq!(names.len(), 4, "{names:?}");
    assert!(names.contains(&("cs_prefilter", ShaderStage::Compute)), "{names:?}");
    assert!(names.contains(&("cs_down", ShaderStage::Compute)), "{names:?}");
    assert!(names.contains(&("cs_up", ShaderStage::Compute)), "{names:?}");
    assert!(names.contains(&("cs_up_final", ShaderStage::Compute)), "{names:?}");
}

#[test]
fn shader_compacto_da_intermediaria_valida_na_cpu() {
    // spec: ficha W39 — a variante `Rg11b10Ufloat` (se o device suportar storage) é o mesmo WGSL
    // com outro formato de storage; a de saída continua `rgba16float`.
    let compact = shader_source(BLOOM_COMPACT_FORMAT);
    let module = validate("bloom compacto", &compact);
    assert_eq!(module.entry_points.len(), 4);
    assert!(compact.contains("texture_storage_2d<rg11b10ufloat, write>"));
    assert_eq!(shader_source(BLOOM_FORMAT), BLOOM_SHADER);
}

#[test]
fn struct_do_uniforme_bate_com_o_tamanho_rust() {
    // Bloom: 2 vec4 (32 B) = shape (f32) + flags (u32), o mesmo de `BloomUniform`.
    let module = validate("bloom", BLOOM_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("Bloom")).then_some(ty))
        .expect("struct Bloom");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("Bloom não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<BloomUniform>());
    assert_eq!(*span, 32);
    assert_eq!(members.len(), 2);
}

#[test]
fn literais_do_kernel_no_wgsl_batem_com_bloom_rs() {
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "KARIS_K"), BLOOM_KARIS_K);
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "W_CENTER"), BLOOM_WEIGHT_CENTER);
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "W_CORNER"), BLOOM_WEIGHT_CORNER);
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "W_AXIAL"), BLOOM_WEIGHT_AXIAL);
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "W_DIAGONAL"), BLOOM_WEIGHT_DIAGONAL);
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "W_TENT"), BLOOM_WEIGHT_TENT);
}

#[test]
fn uniforme_do_bloom_leva_o_limiar_so_no_prefilter() {
    let plan = BloomPlan::default();
    let down = BloomUniform::new(&plan, true);
    assert_eq!(down.shape, [0.0, 0.0, 0.5, 1.0]);
    assert_eq!(down.flags, [1, 0, 0, 0]);
    let next = BloomUniform::new(&plan, false);
    assert_eq!(next.flags, [0, 0, 0, 0]);
}
