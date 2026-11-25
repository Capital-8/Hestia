//! Validação naga do shader da sombra das luzes de área (W22a), sem dispositivo de GPU.
//!
//! `naga` (a mesma crate que o wgpu usa) faz o parse e a validação completa do módulo que a GPU
//! compila: `area_lights.wgsl` + `rt_core.wgsl` + `rt_area_shadow.wgsl`. Também fixa o contrato de
//! bindings do compute, o layout de `RtAreaShadowParams` e as constantes espelhadas.

use render_raster::area_shadow_cpu::{AREA_SHADOW_GOLDEN_FRACTION, AREA_SHADOW_SECOND_FRACTION};
use render_raster::rt::area_shadow::shader_source;
use render_raster::rt::RtAreaShadowParams;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, ShaderStage, TypeInner};

#[test]
fn shader_da_sombra_das_areas_parseia_e_valida_na_cpu() {
    let source = shader_source();
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("area_shadow: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("area_shadow: validação naga falhou:\n{}", error.emit_to_string(source)));
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(entries, vec![("area_shadow_main", ShaderStage::Compute)], "um único entry point de compute");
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
    // W22a — frame no grupo 0; params + três texturas + BVH (nós/tris) + luzes de área + máscara no grupo 1.
    assert_eq!(
        bindings,
        vec![(0, 0), (1, 0), (1, 1), (1, 2), (1, 3), (1, 4), (1, 5), (1, 6), (1, 7)],
        "grupos/bindings do compute"
    );
}

#[test]
fn struct_de_parametros_bate_com_o_tamanho_rust() {
    // `RtAreaParams` (WGSL) = 3 vetores de 16 B = 48 B, mesmo tamanho de `RtAreaShadowParams`.
    let source = shader_source();
    let module = wgsl::parse_str(source).expect("WGSL válido");
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("RtAreaParams")).then_some(ty))
        .expect("struct RtAreaParams");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("RtAreaParams não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<RtAreaShadowParams>());
    assert_eq!(*span, 48);
    assert_eq!(members.len(), 3);
}

#[test]
fn constantes_da_amostragem_batem_com_o_rust() {
    let source = shader_source();
    for (nome, referencia) in [
        ("AREA_SHADOW_GOLDEN_FRACTION", AREA_SHADOW_GOLDEN_FRACTION),
        ("AREA_SHADOW_SECOND_FRACTION", AREA_SHADOW_SECOND_FRACTION),
    ] {
        let prefix = format!("const {nome}: f32 = ");
        let linha = source
            .lines()
            .find(|linha| linha.starts_with(&prefix))
            .unwrap_or_else(|| panic!("const {nome} ausente no WGSL"));
        let valor: f32 = linha[prefix.len()..].trim_end_matches(';').parse().expect("literal f32");
        assert_eq!(valor, referencia, "{nome}");
    }
}

#[test]
fn o_registro_da_luz_de_area_continua_em_64_bytes() {
    // O shader da sombra concatena `area_lights.wgsl`: o `GpuAreaLight` tem de continuar 4 × vec4.
    let source = shader_source();
    let module = wgsl::parse_str(source).expect("WGSL válido");
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("GpuAreaLight")).then_some(ty))
        .expect("struct GpuAreaLight");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("GpuAreaLight não é struct");
    };
    assert_eq!(*span, 64);
    assert_eq!(members.len(), 4);
    assert_eq!(*span as usize, std::mem::size_of::<render_raster::area_lights::GpuAreaLight>());
}
