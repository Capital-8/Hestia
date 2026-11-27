//! W15c — validação do WGSL do IBL por `wgpu::naga` na CPU (teste próprio, sem GPU).
//!
//! Confere que `ibl.wgsl` parseia e valida com capacidades vazias, que os dois pontos de entrada
//! existem, que o uniforme `IblParams` tem o mesmo tamanho/estrutura de [`IblParams`], que as saídas
//! de storage são `rgba16float` de escrita (o formato de meia precisão com storage garantido no wgpu
//! básico) e que os literais do WGSL batem com as constantes de `ibl.rs` (o CI não roda GPU).

use render_atmosphere::ibl::{
    IblParams, BRDF_LUT_FORMAT, BRDF_LUT_SIZE, GGX_MIP_MAX, IBL_SAMPLE_COUNT, IBL_SEED, IBL_WGSL, PREFILTER_BASE_SIZE, PREFILTER_FORMAT, PREFILTER_MIPS,
};
use wgpu::naga::front::wgsl;
use wgpu::naga::ir::{ImageClass, StorageAccess, StorageFormat};
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{Module, TypeInner};

fn validate() -> Module {
    let module = wgsl::parse_str(IBL_WGSL).unwrap_or_else(|error| panic!("parse WGSL do IBL:\n{}", error.emit_to_string(IBL_WGSL)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("validação naga do IBL:\n{}", error.emit_to_string(IBL_WGSL)));
    module
}

fn const_f32(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').parse().expect("literal f32")
}

fn const_u32(source: &str, name: &str) -> u32 {
    let prefix = format!("const {name}: u32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    let literal = line[prefix.len()..].trim_end_matches(';').trim_end_matches('u');
    if let Some(hex) = literal.strip_prefix("0x").or_else(|| literal.strip_prefix("0X")) {
        u32::from_str_radix(hex, 16).expect("literal u32 hexadecimal")
    } else {
        literal.parse().expect("literal u32")
    }
}

#[test]
fn shader_do_ibl_parseia_e_valida_na_cpu() {
    let module = validate();
    for entry in ["cs_prefilter", "cs_brdf_lut"] {
        assert!(module.entry_points.iter().any(|point| point.name == entry), "ponto de entrada {entry} ausente");
    }
}

#[test]
fn uniforme_do_ibl_tem_o_mesmo_tamanho_e_campos_no_wgsl() {
    let module = validate();
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("IblParams")).then_some(ty))
        .expect("IblParams ausente");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("IblParams não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<IblParams>());
    // W54: quatro u32 do cabeçalho + `origin` (vec4<u32>) + `cloud` (vec4<f32>) = 48 B.
    assert_eq!(*span, 48);
    let nomes: Vec<&str> = members.iter().map(|member| member.name.as_deref().unwrap_or("")).collect();
    assert_eq!(nomes, ["mip", "sample_count", "seed", "source_size", "origin", "cloud"]);
}

#[test]
fn saidas_de_storage_sao_meia_precisao_de_escrita() {
    let module = validate();
    let mut formats = Vec::new();
    for (_, global) in module.global_variables.iter() {
        let ty = &module.types[global.ty];
        if let TypeInner::Image {
            class: ImageClass::Storage { format, access },
            ..
        } = ty.inner
        {
            assert!(
                access.contains(StorageAccess::STORE) && !access.contains(StorageAccess::LOAD),
                "storage deveria ser write-only"
            );
            formats.push(format);
        }
    }
    formats.sort_by_key(|format| format!("{format:?}"));
    // `rg16float` não tem `STORAGE_BINDING` no wgpu básico (o device recusa a textura); as duas
    // saídas usam `rgba16float`, o formato de meia precisão com storage garantido.
    assert_eq!(
        formats,
        [StorageFormat::Rgba16Float, StorageFormat::Rgba16Float],
        "as duas saídas deveriam ser rgba16float: {formats:?}"
    );
    assert_eq!(formats.len(), 2, "saídas inesperadas: {formats:?}");
}

#[test]
fn formatos_de_saida_tem_storage_de_escrita_no_wgpu_basico() {
    // O device de produção pede `Features::empty()` (`render-raster/src/gpu.rs`), então a textura
    // de armazenamento só pode usar o que o wgpu básico garante. `Rg16Float` não tem storage: a
    // janela de GPU T2 recusou a LUT com "StorageBinding are not allowed ... Rg16Float". Este
    // teste é a guarda de CPU que impede a volta (roda sem dispositivo).
    for (name, format) in [("prefiltered", PREFILTER_FORMAT), ("brdf_lut", BRDF_LUT_FORMAT)] {
        let features = format.guaranteed_format_features(wgpu::Features::empty());
        assert!(
            features.allowed_usages.contains(wgpu::TextureUsages::STORAGE_BINDING),
            "{name}: {format:?} sem STORAGE_BINDING no wgpu básico"
        );
        assert!(
            features.flags.contains(wgpu::TextureFormatFeatureFlags::STORAGE_WRITE_ONLY),
            "{name}: {format:?} sem STORAGE_WRITE_ONLY no wgpu básico"
        );
    }
    assert_eq!(PREFILTER_FORMAT, wgpu::TextureFormat::Rgba16Float);
    assert_eq!(BRDF_LUT_FORMAT, wgpu::TextureFormat::Rgba16Float);
}

#[test]
fn constantes_do_wgsl_batem_com_o_modulo_rust() {
    assert_eq!(const_u32(IBL_WGSL, "GGX_MIP_MAX"), GGX_MIP_MAX);
    assert_eq!(const_u32(IBL_WGSL, "PREFILTER_MIPS"), PREFILTER_MIPS);
    assert_eq!(const_u32(IBL_WGSL, "IBL_SAMPLE_COUNT"), IBL_SAMPLE_COUNT);
    assert_eq!(const_u32(IBL_WGSL, "IBL_SEED"), IBL_SEED);
    let pi = const_f32(IBL_WGSL, "PI");
    assert!((pi - std::f32::consts::PI).abs() <= 1e-6, "PI do WGSL = {pi}");
    // Dimensões vêm das constantes Rust (shader não as declara).
    assert_eq!(PREFILTER_BASE_SIZE, 128);
    assert_eq!(BRDF_LUT_SIZE, 64);
    assert_eq!(PREFILTER_FORMAT, wgpu::TextureFormat::Rgba16Float);
    assert_eq!(BRDF_LUT_FORMAT, wgpu::TextureFormat::Rgba16Float);
}
