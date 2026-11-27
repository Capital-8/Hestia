//! Validação naga do shader do PBR estendido (W55), sem dispositivo de GPU.
//!
//! `naga` (a mesma crate que o wgpu usa) faz o parse e a validação completa de
//! `shaders/material_pbr_ext.wgsl`. Também fixa o contrato do uniform: quatro `vec4<f32>` (64 B).

use render_raster::material_pbr_ext::MATERIAL_PBR_EXT_SHADER;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{Module, TypeInner};

fn validate(source: &str) -> Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("material_pbr_ext: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("material_pbr_ext: validação naga falhou:\n{}", error.emit_to_string(source)));
    module
}

#[test]
fn shader_do_pbr_estendido_parseia_e_valida_na_cpu() {
    let module = validate(MATERIAL_PBR_EXT_SHADER);

    let functions: Vec<&str> = module.functions.iter().filter_map(|(_, function)| function.name.as_deref()).collect();
    for required in [
        "d_charlie",
        "v_neubelt",
        "sheen_lobe",
        "aniso_alpha",
        "d_ggx_anisotropic",
        "v_smith_ggx_anisotropic",
        "aniso_axes",
        "pom_delta_uv",
        "pom_adaptive_layers",
        "pom_uv",
    ] {
        assert!(functions.contains(&required), "função ausente no WGSL: {required} (tem {functions:?})");
    }

    let entries: Vec<&str> = module.entry_points.iter().map(|entry| entry.name.as_str()).collect();
    for required in ["vs_material_pbr_ext", "fs_material_pbr_ext"] {
        assert!(entries.contains(&required), "entry point ausente: {required} (tem {entries:?})");
    }
}

#[test]
fn uniform_do_pbr_estendido_tem_quatro_vec4_e_sessenta_e_quatro_bytes() {
    let module = validate(MATERIAL_PBR_EXT_SHADER);
    let uniforms = module
        .types
        .iter()
        .find_map(|(_, ty)| match &ty.inner {
            TypeInner::Struct { members, span, .. } if ty.name.as_deref() == Some("Uniforms") => Some((members.clone(), *span)),
            _ => None,
        })
        .expect("struct `Uniforms` ausente no WGSL");

    assert_eq!(uniforms.1, 64, "tamanho do uniform no WGSL");
    assert_eq!(uniforms.0.len(), 4, "campos do uniform no WGSL");
    let offsets: Vec<u32> = uniforms.0.iter().map(|member| member.offset).collect();
    assert_eq!(offsets, [0, 16, 32, 48], "deslocamentos do uniform no WGSL");
}
