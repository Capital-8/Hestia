//! Validação naga do shader dos perfis IES (W22a), sem dispositivo de GPU.
//!
//! `naga` faz o parse e a validação completa de `shaders/ies.wgsl` (só constantes e funções, sem
//! bindings) e compara as constantes espelhadas com `params.rs`/`ies_cpu.rs`.

use render_raster::area_lights::AREA_LIGHT_AXIS_Z_EPS;
use render_raster::ies_cpu::IES_RAD_TO_DEG;
use render_raster::ies_lights::IES_SHADER;
use render_raster::params::{IES_TEXTURE_HEIGHT, IES_TEXTURE_WIDTH};
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, TypeInner};

fn validate() -> Module {
    let source = IES_SHADER;
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("ies: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("ies: validação naga falhou:\n{}", error.emit_to_string(source)));
    module
}

#[test]
fn shader_ies_parseia_e_valida_com_as_funcoes_publicas() {
    let module = validate();
    for name in ["ies_basis", "ies_lerp", "ies_texel", "ies_profile_factor"] {
        assert!(
            module.functions.iter().any(|(_, function)| function.name.as_deref() == Some(name)),
            "função {name} ausente no WGSL"
        );
    }
    assert!(module.entry_points.is_empty(), "o módulo é só de funções, sem ponto de entrada");
    assert!(module.global_variables.is_empty(), "o chamador declara as bindings (textura e grupos)");
}

#[test]
fn constantes_do_ies_batem_com_o_rust() {
    let source = IES_SHADER;
    let texto = |nome: &str, tipo: &str| {
        let prefix = format!("const {nome}: {tipo} = ");
        let linha = source
            .lines()
            .find(|linha| linha.starts_with(&prefix))
            .unwrap_or_else(|| panic!("const {nome} ausente no WGSL"));
        linha[prefix.len()..].trim_end_matches(';').trim_end_matches('u').to_owned()
    };
    assert_eq!(texto("IES_TEXTURE_WIDTH", "u32").parse::<u32>().unwrap(), IES_TEXTURE_WIDTH);
    assert_eq!(texto("IES_TEXTURE_HEIGHT", "u32").parse::<u32>().unwrap(), IES_TEXTURE_HEIGHT);
    assert_eq!(texto("IES_RAD_TO_DEG", "f32").parse::<f32>().unwrap(), IES_RAD_TO_DEG);
    assert_eq!(texto("IES_AXIS_Z_EPS", "f32").parse::<f32>().unwrap(), AREA_LIGHT_AXIS_Z_EPS);
}

#[test]
fn a_funcao_de_fator_recebe_textura_direcao_eixo_e_camada() {
    let module = validate();
    let (_, function) = module
        .functions
        .iter()
        .find(|(_, function)| function.name.as_deref() == Some("ies_profile_factor"))
        .expect("função ies_profile_factor");
    assert_eq!(function.arguments.len(), 4, "textura, direção, eixo e camada + 1");
    let TypeInner::Image { dim, .. } = &module.types[function.arguments[0].ty].inner else {
        panic!("o primeiro argumento não é textura");
    };
    assert_eq!(*dim, wgpu::naga::ImageDimension::D2);
    assert_eq!(
        function.result.as_ref().map(|result| &module.types[result.ty].inner),
        Some(&TypeInner::Scalar(wgpu::naga::Scalar {
            kind: wgpu::naga::ScalarKind::Float,
            width: 4
        }))
    );
}
