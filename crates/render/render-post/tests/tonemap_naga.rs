//! Validação na CPU do shader do tonemap após a ligação do bloom (W14a), sem dispositivo: `naga`
//! (a mesma crate que o wgpu usa) faz o parse e a validação completa. Também fixa o contrato do
//! uniform (`struct Tone` = 32 B, com o `vec4` do peso do bloom) e as duas texturas do grupo 1.

use render_post::{awb::AWB_SHADER, ToneParams, LOCAL_TONEMAP_SHADER, TONEMAP_SHADER};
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
    // spec: SPEC-POST-AA-LENTE §2.4 + G-foto — `struct Tone`: 4 f32 + 5 vec4 (96 B), o mesmo de `ToneParams`.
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
    assert_eq!(*span, 96);
    assert_eq!(
        members.len(),
        9,
        "exposure, saturation, vignette, tone_map_scale, bloom, dither, awb_gain, photo, lens_fx"
    );
    assert_eq!(members[4].name.as_deref(), Some("bloom"));
    assert_eq!(members[5].name.as_deref(), Some("dither"));
    assert_eq!(members[6].name.as_deref(), Some("awb_gain"));
    assert_eq!(members[7].name.as_deref(), Some("photo"));
    assert_eq!(members[8].name.as_deref(), Some("lens_fx"));
}

#[test]
fn grupo_da_textura_tem_cor_bloom_base_e_lut_3d() {
    // `@group(1) @binding(0)` = cor HDR; `@binding(1)` = bloom; `@binding(2)` = base_luma; `@binding(3)` = look_lut 3D.
    let module = validate("tonemap", TONEMAP_SHADER);
    let mut bindings = Vec::new();
    for (_, global) in module.global_variables.iter() {
        let Some(binding) = &global.binding else { continue };
        let is_texture = matches!(module.types[global.ty].inner, TypeInner::Image { .. });
        bindings.push((binding.group, binding.binding, is_texture));
    }
    assert!(bindings.contains(&(1, 0, true)), "{bindings:?}");
    assert!(bindings.contains(&(1, 1, true)), "{bindings:?}");
    assert!(bindings.contains(&(1, 2, true)), "{bindings:?}");
    assert!(bindings.contains(&(1, 3, true)), "{bindings:?}");
}

#[test]
fn shaders_local_tonemap_e_awb_validam_na_cpu() {
    let lt = validate("local_tonemap", LOCAL_TONEMAP_SHADER);
    let lt_entries: Vec<&str> = lt.entry_points.iter().map(|e| e.name.as_str()).collect();
    assert!(lt_entries.contains(&"cs_downsample"));
    assert!(lt_entries.contains(&"cs_bilateral_h"));
    assert!(lt_entries.contains(&"cs_bilateral_v"));

    let awb = validate("awb", AWB_SHADER);
    let awb_entries: Vec<&str> = awb.entry_points.iter().map(|e| e.name.as_str()).collect();
    assert!(awb_entries.contains(&"cs_clear"));
    assert!(awb_entries.contains(&"cs_accumulate"));
    assert!(awb_entries.contains(&"cs_solve"));
}
