//! W21 — validação do shader de céu alterado (`fs_sky_octa`) por `naga`, sem GPU.
//!
//! A captura octaédrica para o IBL usa o mesmo `sky_gpu.wgsl` (mais `atmos_common.wgsl`), com o
//! uniforme `SkyFrame` e o `geometry.w` como escala do raster. Este teste fixa o parse/validação,
//! os dois pontos de entrada e o formato/tamanho da captura que o frame graph cria.

use render_atmosphere::ibl::PREFILTER_BASE_SIZE;
use render_atmosphere::sky_gpu::{SKY_CAPTURE_FORMAT, SKY_CAPTURE_SIZE, SKY_WGSL};
use render_atmosphere::tables_gpu::wgsl_source;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::ShaderStage;

#[test]
fn captura_do_ceu_parseia_e_valida_na_cpu_com_as_duas_entradas() {
    let source = wgsl_source(SKY_WGSL);
    let module = wgsl::parse_str(&source).unwrap_or_else(|error| panic!("sky_gpu: parse falhou:\n{}", error.emit_to_string(&source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("sky_gpu: validação naga falhou:\n{}", error.emit_to_string(&source)));
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert!(entries.contains(&("vs_fullscreen", ShaderStage::Vertex)), "{entries:?}");
    assert!(entries.contains(&("fs_sky", ShaderStage::Fragment)), "{entries:?}");
    assert!(
        entries.contains(&("fs_sky_octa", ShaderStage::Fragment)),
        "captura octaédrica ausente: {entries:?}"
    );
}

#[test]
fn captura_usa_128_e_rgba16_float_como_a_cadeia_pre_filtrada() {
    // Literais da W15c: base do pré-filtro em 128², meia precisão linear.
    assert_eq!(SKY_CAPTURE_SIZE, 128);
    assert_eq!(SKY_CAPTURE_SIZE, PREFILTER_BASE_SIZE);
    assert_eq!(SKY_CAPTURE_FORMAT, wgpu::TextureFormat::Rgba16Float);
}
