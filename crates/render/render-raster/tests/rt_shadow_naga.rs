//! Validação naga do passe `shadows-rt` (F4.3/W25b), sem dispositivo de GPU.
//!
//! `rt_core.wgsl` (travessia compartilhada) + `rt_shadow.wgsl` formam o módulo que a GPU compila. O
//! teste fixa: o módulo valida, o único storage texture é `r32float` (limite do WebGPU) e os números do
//! deslocamento da origem por inclinação batem com `params.rs`.

use render_raster::params::{RT_ORIGIN_OFFSET_MAX_M, RT_SLOPE_TAN_MAX};
use wgpu::naga::valid::{Capabilities, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, ImageClass, ImageDimension, Module, ShaderStage, StorageFormat, TypeInner};

const RT_SHADOW_SHADER: &str = concat!(include_str!("../src/rt/rt_core.wgsl"), include_str!("../src/rt/rt_shadow.wgsl"));

fn validate() -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(RT_SHADOW_SHADER).unwrap_or_else(|error| panic!("rt_shadow: parse WGSL falhou:\n{}", error.emit_to_string(RT_SHADOW_SHADER)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("rt_shadow: validação naga falhou:\n{}", error.emit_to_string(RT_SHADOW_SHADER)));
    (module, info)
}

#[test]
fn shader_da_sombra_por_raio_valida_na_cpu() {
    let (module, _) = validate();
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(entries, vec![("shadow_main", ShaderStage::Compute)]);
}

#[test]
fn sombra_por_raio_respeita_os_limites_de_storage_do_webgpu() {
    let (module, _) = validate();
    // Uma única storage texture, `r32float` (o único canal flutuante de escrita em compute no WebGPU).
    let mut storages: Vec<(StorageFormat, ImageDimension)> = Vec::new();
    for (_, variable) in module.global_variables.iter() {
        if let TypeInner::Image {
            class: ImageClass::Storage { format, .. },
            dim,
            ..
        } = &module.types[variable.ty].inner
        {
            storages.push((*format, *dim));
        }
    }
    assert_eq!(storages, vec![(StorageFormat::R32Float, ImageDimension::D2)], "uma storage texture por estágio");
    // Três grupos de bind (frame, cena estática e TLAS/alpha de vegetação; commit b7fb19e98).
    let mut groups: Vec<u32> = module
        .global_variables
        .iter()
        .filter_map(|(_, variable)| variable.binding.map(|binding| binding.group))
        .collect();
    groups.sort_unstable();
    groups.dedup();
    assert_eq!(groups, vec![0, 1, 2]);
}

#[test]
fn constantes_da_origem_do_raio_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32("RT_ORIGIN_OFFSET_MAX_M"), RT_ORIGIN_OFFSET_MAX_M);
    assert_eq!(wgsl_const_f32("RT_SLOPE_TAN_MAX"), RT_SLOPE_TAN_MAX);
    // A origem cresce com a inclinação da normal geométrica até o teto em metros.
    assert!(RT_SHADOW_SHADER.contains("grazing_slope_tan(dot(n, sun))"));
    assert!(RT_SHADOW_SHADER.contains("min(base_offset * (1.0 + slope_excess), RT_ORIGIN_OFFSET_MAX_M)"));
}

fn wgsl_const_f32(name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    let line = RT_SHADOW_SHADER
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').parse().expect("literal f32")
}
