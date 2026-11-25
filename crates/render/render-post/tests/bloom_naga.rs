//! Validação na CPU do shader do bloom (W13a), sem dispositivo: `naga` (a mesma crate que o wgpu
//! usa) faz o parse e a validação completa. Também fixa o contrato do uniform (`struct Bloom` = 32 B)
//! e os literais do kernel espelhados de `bloom.rs` (`BLOOM_*`).

use render_post::bloom::{
    BloomPlan, BloomUniform, BLOOM_KARIS_K, BLOOM_LOCAL_SIZE, BLOOM_SHADER, BLOOM_WEIGHT_AXIAL, BLOOM_WEIGHT_CENTER, BLOOM_WEIGHT_CORNER, BLOOM_WEIGHT_DIAGONAL,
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
fn shader_do_bloom_tem_down_up_e_up_final() {
    let module = validate("bloom", BLOOM_SHADER);
    let names = entries(&module);
    assert_eq!(names.len(), 3, "{names:?}");
    assert!(names.contains(&("cs_down", ShaderStage::Compute)), "{names:?}");
    assert!(names.contains(&("cs_up", ShaderStage::Compute)), "{names:?}");
    assert!(names.contains(&("cs_up_final", ShaderStage::Compute)), "{names:?}");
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
}

#[test]
fn uniforme_do_bloom_leva_o_limiar_so_no_primeiro_nivel() {
    let plan = BloomPlan::default();
    let down = BloomUniform::new(&plan, true, false);
    assert_eq!(down.shape, [0.0, 0.0, 0.5, 1.0]);
    assert_eq!(down.flags, [1, 0, 0, 0]);
    let next = BloomUniform::new(&plan, false, false);
    assert_eq!(next.flags, [0, 0, 0, 0]);
    // W26c: o nível 0 do frame graph também pesa o fundo (céu 0,15; chão sintético fora).
    let fundo = BloomUniform::new(&plan, true, true);
    assert_eq!(fundo.flags, [1, 1, 0, 0]);
}

#[test]
fn shader_do_bloom_atenua_o_fundo_no_primeiro_nivel() {
    use render_post::bloom::{BLOOM_BACKGROUND_ATTENUATION, BLOOM_SYNTHETIC_GROUND_WEIGHT};
    let module = validate("bloom", BLOOM_SHADER);
    for name in ["gbuffer_depth", "gbuffer_ext"] {
        let binding = module
            .global_variables
            .iter()
            .find_map(|(_, variable)| (variable.name.as_deref() == Some(name)).then_some(variable.binding))
            .flatten()
            .unwrap_or_else(|| panic!("{name} declarado no bloom.wgsl"));
        assert_eq!((binding.group, binding.binding), (1, if name == "gbuffer_depth" { 4 } else { 5 }));
    }
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "BACKGROUND_ATTENUATION"), BLOOM_BACKGROUND_ATTENUATION);
    assert_eq!(wgsl_const_f32(BLOOM_SHADER, "SYNTHETIC_GROUND_WEIGHT"), BLOOM_SYNTHETIC_GROUND_WEIGHT);
    assert!(
        BLOOM_SHADER.contains("textureStore(dst_tex, id.xy, vec4<f32>(sanitize(acc * background_weight(id.xy)), 1.0));"),
        "o primeiro downsample precisa aplicar o peso do fundo"
    );
}
