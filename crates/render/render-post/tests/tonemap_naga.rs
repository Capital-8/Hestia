//! Validação na CPU do shader do tonemap após a ligação do bloom (W14a), sem dispositivo: `naga`
//! (a mesma crate que o wgpu usa) faz o parse e a validação completa. Também fixa o contrato do
//! uniform (`struct Tone` = 32 B, com o `vec4` do peso do bloom) e as duas texturas do grupo 1.

use render_post::{ToneParams, TONEMAP_SHADER};
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage, TypeInner};

fn validate(name: &str, source: &str) -> Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
    module
}

#[test]
fn shader_do_tonemap_parseia_e_valida_na_cpu() {
    let module = validate("tonemap", TONEMAP_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert!(entries.contains(&("vs_tonemap", ShaderStage::Vertex)), "{entries:?}");
    assert!(entries.contains(&("fs_tonemap", ShaderStage::Fragment)), "{entries:?}");
    assert_eq!(entries.len(), 2, "{entries:?}");
}

#[test]
fn struct_do_uniforme_tem_o_vec4_do_bloom_e_o_do_dither() {
    // spec: SPEC-POST-AA-LENTE §2.4 — `struct Tone`: 4 f32 + 2 vec4 (48 B), o mesmo de `ToneParams`.
    // fonte: ficha W36 (2026-11-26) — o segundo vec4 carrega o índice da amostra do dither.
    let module = validate("tonemap", TONEMAP_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("Tone")).then_some(ty))
        .expect("struct Tone");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("Tone não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<ToneParams>());
    assert_eq!(*span, 48);
    assert_eq!(members.len(), 6, "exposure, saturation, vignette, tone_map_scale, bloom, dither");
    assert_eq!(members[4].name.as_deref(), Some("bloom"));
    assert_eq!(members[5].name.as_deref(), Some("dither"));
}

#[test]
fn grupo_da_textura_tem_cor_e_bloom() {
    // `@group(1) @binding(0)` = cor HDR; `@binding(1)` = buffer do bloom (só lido com peso > 0).
    let module = validate("tonemap", TONEMAP_SHADER);
    let mut bindings = Vec::new();
    for (_, global) in module.global_variables.iter() {
        let Some(binding) = &global.binding else { continue };
        let is_texture = matches!(module.types[global.ty].inner, TypeInner::Image { .. });
        bindings.push((binding.group, binding.binding, is_texture));
    }
    assert!(bindings.contains(&(1, 0, true)), "{bindings:?}");
    assert!(bindings.contains(&(1, 1, true)), "{bindings:?}");
}
