//! Validação naga do shader da sombra das luzes pontual/spot (W19a), sem dispositivo de GPU.
//!
//! `naga` (a mesma crate que o wgpu usa) faz o parse e a validação completa do módulo que a GPU
//! compila: `lights.wgsl` + `rt_core.wgsl` + `rt_light_shadow.wgsl`. Também fixa o contrato de
//! bindings do compute e o layout de `RtLightParams`.

use render_raster::rt::light_shadow::shader_source;
use render_raster::rt::RtLightShadowParams;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, ShaderStage, TypeInner};

#[test]
fn shader_da_sombra_das_luzes_parseia_e_valida_na_cpu() {
    let source = shader_source();
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("light_shadow: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("light_shadow: validação naga falhou:\n{}", error.emit_to_string(source)));
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(entries, vec![("light_shadow_main", ShaderStage::Compute)], "um único entry point de compute");
}

#[test]
fn bindings_do_compute_sao_os_esperados() {
    let source = shader_source();
    let module = wgsl::parse_str(source).expect("WGSL válido");
    let mut bindings: Vec<(u32, u32)> = module
        .global_variables
        .iter()
        .filter_map(|(_, variable)| variable.binding.map(|binding| (binding.group, binding.binding)))
        .collect();
    bindings.sort_unstable();
    // spec: W19a — frame no grupo 0; params + três texturas + BVH (nós/tris) + luzes + máscara no grupo 1.
    assert_eq!(
        bindings,
        vec![(0, 0), (1, 0), (1, 1), (1, 2), (1, 3), (1, 4), (1, 5), (1, 6), (1, 7)],
        "grupos/bindings do compute"
    );
}

#[test]
fn struct_de_parametros_bate_com_o_tamanho_rust() {
    // `RtLightParams` (WGSL) = 3 vetores de 16 B = 48 B, mesmo tamanho de `RtLightShadowParams`.
    let source = shader_source();
    let module = wgsl::parse_str(source).expect("WGSL válido");
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("RtLightParams")).then_some(ty))
        .expect("struct RtLightParams");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("RtLightParams não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<RtLightShadowParams>());
    assert_eq!(*span, 48);
    assert_eq!(members.len(), 3);
}
