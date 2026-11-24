//! Validação naga do shader do clearcoat/subsurface (W15d), sem dispositivo de GPU.
//!
//! `naga` (a mesma crate que o wgpu usa) faz o parse e a validação completa de
//! `shaders/material_ext.wgsl`. Também fixa o contrato do uniform: cinco `vec4<f32>` (80 B) com os
//! deslocamentos que o `MaterialExtUniform` do Rust espera.

use render_raster::material_ext::{MaterialExtUniform, MATERIAL_EXT_SHADER};
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{Module, TypeInner};

fn validate(source: &str) -> Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("material_ext: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("material_ext: validação naga falhou:\n{}", error.emit_to_string(source)));
    module
}

#[test]
fn shader_do_material_estendido_parseia_e_valida_na_cpu() {
    let module = validate(MATERIAL_EXT_SHADER);

    let functions: Vec<&str> = module.functions.iter().filter_map(|(_, function)| function.name.as_deref()).collect();
    for required in [
        "shade",
        "clearcoat_fresnel",
        "subsurface_transmission",
        "wrap_diffuse",
        "d_ggx",
        "v_smith_ggx_correlated",
        "f_schlick",
        "alpha_from_roughness",
    ] {
        assert!(functions.contains(&required), "função ausente no WGSL: {required} (tem {functions:?})");
    }

    let entries: Vec<&str> = module.entry_points.iter().map(|entry| entry.name.as_str()).collect();
    for required in ["vs_material_ext", "fs_material_ext"] {
        assert!(entries.contains(&required), "entry point ausente: {required} (tem {entries:?})");
    }
}

#[test]
fn uniform_do_material_estendido_tem_cinco_vec4_e_oitenta_bytes() {
    let module = validate(MATERIAL_EXT_SHADER);
    let uniforms = module
        .types
        .iter()
        .find_map(|(_, ty)| match &ty.inner {
            TypeInner::Struct { members, span, .. } if ty.name.as_deref() == Some("Uniforms") => Some((members.clone(), *span)),
            _ => None,
        })
        .expect("struct `Uniforms` ausente no WGSL");

    assert_eq!(uniforms.1, 80, "tamanho do uniform no WGSL");
    assert_eq!(uniforms.0.len(), 5, "campos do uniform no WGSL");
    let offsets: Vec<u32> = uniforms.0.iter().map(|member| member.offset).collect();
    assert_eq!(offsets, [0, 16, 32, 48, 64], "deslocamentos do uniform no WGSL");
    assert_eq!(std::mem::size_of::<MaterialExtUniform>(), 80, "tamanho do uniform no Rust");
}
