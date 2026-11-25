//! W28-N1 — validação do WGSL do ruído das nuvens por `wgpu::naga` na CPU (sem GPU).
//!
//! Confere que `cloud_noise.wgsl` parseia e valida com capacidades vazias, que as três funções de
//! amostragem existem, que os quatro bindings ficam no grupo 2 e que os literais/dimensões batem
//! com `cloud_noise_cpu`/`cloud_noise`. O CI não roda GPU.

use render_atmosphere::cloud_noise::{CloudNoise, CLOUD_CURL_FORMAT, CLOUD_DETAIL_FORMAT, CLOUD_NOISE_BIND_GROUP, CLOUD_NOISE_WGSL, CLOUD_SHAPE_FORMAT};
use render_atmosphere::cloud_noise_cpu::{CURL_SIZE, DETAIL_FREQUENCIES, DETAIL_SIZE, PERLIN_BASE_PERIOD, PERLIN_OCTAVES, SHAPE_FREQUENCIES, SHAPE_SIZE};
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{ImageClass, ImageDimension, Module, TypeInner};

fn validate() -> Module {
    let module = wgsl::parse_str(CLOUD_NOISE_WGSL).unwrap_or_else(|error| panic!("parse WGSL do ruído:\n{}", error.emit_to_string(CLOUD_NOISE_WGSL)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("validação naga do ruído:\n{}", error.emit_to_string(CLOUD_NOISE_WGSL)));
    module
}

#[test]
fn shader_do_ruido_parseia_e_valida_na_cpu() {
    let module = validate();
    for entry in ["sample_cloud_shape", "sample_cloud_detail", "sample_cloud_curl"] {
        assert!(
            module.functions.iter().any(|(_, function)| function.name.as_deref() == Some(entry)),
            "função {entry} ausente"
        );
    }
    assert!(module.entry_points.is_empty(), "o ruído é um módulo a concatenar, sem ponto de entrada próprio");
}

/// Grupo 2, bindings 0..3: duas `texture_3d<f32>` (forma e detalhe), uma `texture_2d<f32>` (curl) e
/// um sampler. É o grupo seguinte ao uniforme (0) e às saídas (1) do `clouds.wgsl`; nenhum grupo novo
/// é criado antes dele.
#[test]
fn bindings_do_ruido_ficam_no_grupo_2() {
    let module = validate();
    assert_eq!(CLOUD_NOISE_BIND_GROUP, 2);
    let mut bindings: Vec<(u32, u32, String)> = Vec::new();
    let mut images: Vec<(u32, ImageDimension)> = Vec::new();
    let mut sampler = None;
    for (_, variable) in module.global_variables.iter() {
        let Some(binding) = variable.binding else { continue };
        let name = variable.name.clone().unwrap_or_default();
        bindings.push((binding.group, binding.binding, name.clone()));
        match &module.types[variable.ty].inner {
            TypeInner::Image { dim, class, .. } => {
                assert_eq!(
                    *class,
                    ImageClass::Sampled {
                        kind: wgpu::naga::ScalarKind::Float,
                        multi: false
                    }
                );
                images.push((binding.binding, *dim));
            }
            TypeInner::Sampler { .. } => sampler = Some(name),
            other => panic!("{name}: tipo de binding inesperado: {other:?}"),
        }
    }
    bindings.sort_by_key(|(group, binding, _)| (*group, *binding));
    assert_eq!(
        bindings,
        [
            (2, 0, "cloud_shape_texture".to_owned()),
            (2, 1, "cloud_detail_texture".to_owned()),
            (2, 2, "cloud_curl_texture".to_owned()),
            (2, 3, "cloud_noise_sampler".to_owned()),
        ]
    );
    images.sort_by_key(|(binding, _)| *binding);
    assert_eq!(images, [(0, ImageDimension::D3), (1, ImageDimension::D3), (2, ImageDimension::D2)]);
    assert_eq!(sampler.as_deref(), Some("cloud_noise_sampler"));
}

/// Em compute não existe derivada implícita: a amostragem tem de ser `textureSampleLevel`.
#[test]
fn amostragem_usa_texture_sample_level() {
    assert!(CLOUD_NOISE_WGSL.contains("textureSampleLevel"));
    assert!(
        !CLOUD_NOISE_WGSL.contains("textureSample("),
        "textureSample sem nível exige derivadas (só fragment)"
    );
}

/// Dimensões, frequências e bytes das texturas são os literais da ficha (CPU e GPU leem o mesmo).
#[test]
fn dimensoes_e_formatos_batem_com_a_ficha() {
    assert_eq!(SHAPE_SIZE, 128);
    assert_eq!(DETAIL_SIZE, 32);
    assert_eq!(CURL_SIZE, 128);
    assert_eq!(SHAPE_FREQUENCIES, [8, 16, 32]);
    assert_eq!(DETAIL_FREQUENCIES, [2, 4, 8]);
    assert_eq!(PERLIN_OCTAVES, 4);
    assert_eq!(PERLIN_BASE_PERIOD, 4);
    assert_eq!(CloudNoise::texture_bytes(), 8_552_448);
    assert_eq!(CLOUD_SHAPE_FORMAT, wgpu::TextureFormat::Rgba8Unorm);
    assert_eq!(CLOUD_DETAIL_FORMAT, wgpu::TextureFormat::Rgba8Unorm);
    assert_eq!(CLOUD_CURL_FORMAT, wgpu::TextureFormat::Rg8Snorm);
}
