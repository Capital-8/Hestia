//! W14b — validação do WGSL das nuvens por `wgpu::naga` na CPU (teste próprio, sem GPU).
//!
//! Confere que `clouds.wgsl` parseia e valida com capacidades vazias, que os dois pontos de
//! entrada existem, que o uniforme `CloudsFrame` tem o mesmo tamanho/estrutura de [`CloudsUniform`]
//! e que os literais do WGSL batem com as constantes de `clouds.rs` (o CI não roda GPU).

use render_atmosphere::clouds::{
    CloudsUniform, CIRRUS_EXTINCTION, CIRRUS_GAIN_HIGH, CIRRUS_GAIN_LOW, CIRRUS_HORIZON_EPS, CIRRUS_LIGHT_TAU, CIRRUS_NOISE_FREQ, CIRRUS_NOISE_HIGH,
    CIRRUS_NOISE_LOW, CIRRUS_NOISE_OFFSET_HIGH, CIRRUS_NOISE_OFFSET_LOW, CIRRUS_NOISE_STRETCH, CIRRUS_OCTAVES, CIRRUS_OFFSET_SCALE, CIRRUS_ROT_COS,
    CIRRUS_ROT_SIN, CIRRUS_STRETCH, CIRRUS_TEX_FREQ, CIRRUS_TEX_HIGH, CIRRUS_TEX_LOW, CIRRUS_THRESHOLD_HIGH, CIRRUS_THRESHOLD_LOW, CIRRUS_UV_SCALE,
    CIRRUS_WARP_FREQ, CIRRUS_WARP_STRENGTH, CLOUDS_WGSL, CLOUD_AERIAL_EXTINCTION, CLOUD_AMBIENT, CLOUD_AMBIENT_BASE, CLOUD_AMBIENT_BIAS, CLOUD_AMBIENT_GAIN,
    CLOUD_COVERAGE_EPSILON, CLOUD_COVERAGE_GAIN, CLOUD_COVERAGE_HEIGHT, CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_NOISE, CLOUD_CURL_SCALE, CLOUD_CURL_STRENGTH,
    CLOUD_DENSITY_BASE, CLOUD_DENSITY_SCALE, CLOUD_DETAIL_SCALE, CLOUD_DETAIL_WEIGHTS, CLOUD_EDGE_POWER, CLOUD_EROSION_BASE, CLOUD_EROSION_TOP,
    CLOUD_EVOLVE_DETAIL_RATE, CLOUD_EVOLVE_LIFE_GAIN, CLOUD_EVOLVE_LIFE_RATE, CLOUD_EVOLVE_LIFE_SCALE, CLOUD_EVOLVE_LIFE_Y_DRIFT, CLOUD_EVOLVE_SHAPE_Z_RATE,
    CLOUD_EVOLVE_WEATHER_MIX, CLOUD_EVOLVE_WEATHER_RATE, CLOUD_LIGHT_MAX_STEPS, CLOUD_LIGHT_STEPS, CLOUD_LIGHT_STEP_GROWTH, CLOUD_LIGHT_STEP_M,
    CLOUD_LIGHT_VERTICAL_FROM_H, CLOUD_LOW_SUN_FULL_SIN, CLOUD_LOW_SUN_MAX_SIN, CLOUD_MACRO_GAIN, CLOUD_MACRO_SCALE, CLOUD_MACRO_SECOND_SCALE,
    CLOUD_MACRO_SECOND_WEIGHT, CLOUD_MACRO_SHIFT_X, CLOUD_MACRO_SHIFT_Y, CLOUD_MARCH_STEPS, CLOUD_MS_ECCENTRICITY, CLOUD_MS_EXTINCTION, CLOUD_MS_OCTAVES,
    CLOUD_MS_SCATTERING, CLOUD_NOISE_CONTRAST, CLOUD_NOISE_DOMAIN, CLOUD_PHASE_CHANNEL, CLOUD_PHASE_G_BACK, CLOUD_PHASE_G_FORWARD, CLOUD_PHASE_WEIGHT,
    CLOUD_POWDER_DENSITY, CLOUD_POWDER_FLOOR, CLOUD_POWDER_STRENGTH, CLOUD_PRECIP_GAIN, CLOUD_SHADOW_STEPS, CLOUD_SHADOW_STRENGTH, CLOUD_SHAPE_GAIN,
    CLOUD_SHAPE_OCTAVE_ROT_COS, CLOUD_SHAPE_OCTAVE_ROT_SIN, CLOUD_SHAPE_OCTAVE_SCALE, CLOUD_SHAPE_OCTAVE_WARP, CLOUD_SHAPE_OCTAVE_Z,
    CLOUD_SHAPE_WORLEY_EROSION, CLOUD_SUN_ATTENUATION, CLOUD_SUN_GAIN, CLOUD_TRANSMITTANCE_EARLY, CLOUD_TYPE_DRIFT, CLOUD_WEATHER_CONTRAST, CLOUD_WEATHER_FREQ,
    CLOUD_WEATHER_OCTAVES, CLOUD_WEATHER_SCALE, CLOUD_WIND_ALTOCUMULUS_SCALE, CLOUD_WIND_CIRRUS_ROT_COS, CLOUD_WIND_CIRRUS_ROT_SIN, CLOUD_WIND_CIRRUS_SCALE,
    CLOUD_WIND_SHEAR_MAX_DOMAIN,
};
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{Module, TypeInner};

fn validate() -> Module {
    let module = wgsl::parse_str(CLOUDS_WGSL).unwrap_or_else(|error| panic!("parse WGSL das nuvens:\n{}", error.emit_to_string(CLOUDS_WGSL)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("validação naga das nuvens:\n{}", error.emit_to_string(CLOUDS_WGSL)));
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
    line[prefix.len()..].trim_end_matches(';').trim_end_matches('u').parse().expect("literal u32")
}

#[test]
fn shader_das_nuvens_parseia_e_valida_na_cpu() {
    let module = validate();
    for entry in ["cs_clouds", "cs_cloud_shadow"] {
        assert!(module.entry_points.iter().any(|point| point.name == entry), "ponto de entrada {entry} ausente");
    }
}

/// W25a: o shader deixou de reconstruir o raio pelo far clip do reverse-Z (que anulava o `w`) e
/// passou a mapear cada texel do hemisfério a uma direção, com limite de distância e fade.
#[test]
fn cache_por_direcao_nao_usa_far_clip_nem_escalar_unico() {
    assert!(CLOUDS_WGSL.contains("fn texel_to_direction"), "mapeamento texel→direção ausente");
    assert!(CLOUDS_WGSL.contains("fn horizon_fade"), "fade do horizonte ausente");
    assert!(CLOUDS_WGSL.contains("frame.cache.z"), "limite de distância ausente");
    // W49: só as nuvens vivas (seção própria, no fim do arquivo) usam a tela; o cache não.
    let cache_part = CLOUDS_WGSL.split("// W49 — nuvens vivas").next().unwrap_or(CLOUDS_WGSL);
    assert!(!cache_part.contains("inv_view_proj"), "a marcha do cache ainda usa a view-projection");
    assert!(CLOUDS_WGSL.contains("fn cs_clouds_live"), "nuvens vivas (W49) ausentes");
    assert!(!CLOUDS_WGSL.contains("fn ray_direction"), "a marcha ainda reconstrói o raio da tela");
    assert!(!CLOUDS_WGSL.contains("shadow_point"), "a sombra ainda é um ponto escalar");
}

/// W28-N3: a densidade amostra forma, detalhe e curl do grupo 2 — o módulo concatenado tem de
/// expor as quatro variáveis do ruído e as funções do modelo Nubis (tipo, erosão, detalhe).
#[test]
fn densidade_amostra_o_ruido_do_grupo_2_e_os_tipos() {
    let module = validate();
    for nome in ["cloud_shape_texture", "cloud_detail_texture", "cloud_curl_texture", "cloud_noise_sampler"] {
        assert!(
            module.global_variables.iter().any(|(_, variable)| variable.name.as_deref() == Some(nome)),
            "variável {nome} do grupo 2 ausente no módulo concatenado"
        );
    }
    for funcao in [
        "sample_cloud_shape",
        "sample_cloud_detail",
        "sample_cloud_curl",
        "type_kind",
        "erode_coverage",
        "detail_at",
        "density_at",
        // W61: vento por camada, clima macro, ciclo de vida e forma em duas oitavas.
        "weather_offset",
        "macro_value_at",
        "life_value_at",
        "shape_value",
    ] {
        assert!(
            module.functions.iter().any(|(_, function)| function.name.as_deref() == Some(funcao)),
            "função {funcao} ausente"
        );
    }
}

#[test]
fn uniforme_das_nuvens_tem_o_mesmo_tamanho_e_campos_no_wgsl() {
    let module = validate();
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("CloudsFrame")).then_some(ty))
        .expect("CloudsFrame ausente");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("CloudsFrame não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<CloudsUniform>());
    assert_eq!(*span, 240);
    assert_eq!(members.len(), 15);
    let nomes: Vec<&str> = members.iter().map(|member| member.name.as_deref().unwrap_or("")).collect();
    assert_eq!(
        nomes,
        [
            "camera_pos",
            "sun_dir",
            "sun_light",
            "sky_light",
            "sky_light_top",
            "ground_light",
            "cloud",
            "cloud_offset",
            "cirrus",
            "march",
            "block",
            "cache",
            "shadow",
            "cloud_offset_top",
            "cloud_offset_cirrus"
        ]
    );
}

/// Offsets e tamanhos por membro: um erro de padding/ordem no `repr(C)` do Rust ou no WGSL dobra
/// ou desloca um campo e o compute lê lixo (o `span` sozinho não pega isso). O `offset_of!` vem do
/// layout real de [`CloudsUniform`]; o offset do membro vem do naga.
#[test]
fn uniforme_das_nuvens_tem_offset_e_tamanho_por_membro_no_wgsl() {
    let module = validate();
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("CloudsFrame")).then_some(ty))
        .expect("CloudsFrame ausente");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("CloudsFrame não é struct");
    };
    // (membro, offset do campo no `repr(C)`, tamanho em bytes do membro no WGSL).
    let esperados: [(&str, usize, usize); 15] = [
        ("camera_pos", std::mem::offset_of!(CloudsUniform, camera_pos), 16),
        ("sun_dir", std::mem::offset_of!(CloudsUniform, sun_dir), 16),
        ("sun_light", std::mem::offset_of!(CloudsUniform, sun_light), 16),
        ("sky_light", std::mem::offset_of!(CloudsUniform, sky_light), 16),
        ("sky_light_top", std::mem::offset_of!(CloudsUniform, sky_light_top), 16),
        ("ground_light", std::mem::offset_of!(CloudsUniform, ground_light), 16),
        ("cloud", std::mem::offset_of!(CloudsUniform, cloud), 16),
        ("cloud_offset", std::mem::offset_of!(CloudsUniform, cloud_offset), 16),
        ("cirrus", std::mem::offset_of!(CloudsUniform, cirrus), 16),
        ("march", std::mem::offset_of!(CloudsUniform, march), 16),
        ("block", std::mem::offset_of!(CloudsUniform, block), 16),
        ("cache", std::mem::offset_of!(CloudsUniform, cache), 16),
        ("shadow", std::mem::offset_of!(CloudsUniform, shadow), 16),
        ("cloud_offset_top", std::mem::offset_of!(CloudsUniform, cloud_offset_top), 16),
        ("cloud_offset_cirrus", std::mem::offset_of!(CloudsUniform, cloud_offset_cirrus), 16),
    ];
    assert_eq!(members.len(), esperados.len());
    for (index, (member, (nome, offset, tamanho))) in members.iter().zip(esperados).enumerate() {
        let proximo = members.get(index + 1).map_or(*span as usize, |next| next.offset as usize);
        assert_eq!(member.name.as_deref(), Some(nome), "membro {index}");
        assert_eq!(member.offset as usize, offset, "offset de {nome}");
        assert_eq!(proximo - member.offset as usize, tamanho, "tamanho de {nome}");
    }
    assert_eq!(*span as usize, std::mem::size_of::<CloudsUniform>(), "tamanho total");
}

#[test]
fn constantes_do_wgsl_batem_com_o_modulo_rust() {
    let escalares: [(&str, f32); 102] = [
        ("CLOUD_DENSITY_BASE", CLOUD_DENSITY_BASE),
        ("CLOUD_DENSITY_SCALE", CLOUD_DENSITY_SCALE),
        ("CLOUD_EDGE_POWER", CLOUD_EDGE_POWER),
        ("CLOUD_EVOLVE_SHAPE_Z_RATE", CLOUD_EVOLVE_SHAPE_Z_RATE),
        ("CLOUD_EVOLVE_DETAIL_RATE", CLOUD_EVOLVE_DETAIL_RATE),
        ("CLOUD_EVOLVE_WEATHER_RATE", CLOUD_EVOLVE_WEATHER_RATE),
        ("CLOUD_EVOLVE_WEATHER_MIX", CLOUD_EVOLVE_WEATHER_MIX),
        ("CLOUD_WEATHER_SCALE", CLOUD_WEATHER_SCALE),
        ("CLOUD_NOISE_DOMAIN", CLOUD_NOISE_DOMAIN),
        ("CLOUD_COVERAGE_NOISE", CLOUD_COVERAGE_NOISE),
        ("CLOUD_COVERAGE_MIN", CLOUD_COVERAGE_MIN),
        ("CLOUD_COVERAGE_GAIN", CLOUD_COVERAGE_GAIN),
        ("CLOUD_COVERAGE_EPSILON", CLOUD_COVERAGE_EPSILON),
        ("CLOUD_COVERAGE_HEIGHT", CLOUD_COVERAGE_HEIGHT),
        ("CLOUD_AERIAL_EXTINCTION", CLOUD_AERIAL_EXTINCTION),
        ("CLOUD_SUN_ATTENUATION_R", CLOUD_SUN_ATTENUATION[0]),
        ("CLOUD_SUN_ATTENUATION_G", CLOUD_SUN_ATTENUATION[1]),
        ("CLOUD_SUN_ATTENUATION_B", CLOUD_SUN_ATTENUATION[2]),
        ("CLOUD_SUN_GAIN_R", CLOUD_SUN_GAIN[0]),
        ("CLOUD_SUN_GAIN_G", CLOUD_SUN_GAIN[1]),
        ("CLOUD_SUN_GAIN_B", CLOUD_SUN_GAIN[2]),
        ("CLOUD_POWDER_DENSITY", CLOUD_POWDER_DENSITY),
        ("CLOUD_POWDER_STRENGTH", CLOUD_POWDER_STRENGTH),
        ("CLOUD_POWDER_FLOOR", CLOUD_POWDER_FLOOR),
        ("CLOUD_PHASE_G_BACK", CLOUD_PHASE_G_BACK),
        ("CLOUD_PHASE_G_FORWARD", CLOUD_PHASE_G_FORWARD),
        ("CLOUD_PHASE_WEIGHT", CLOUD_PHASE_WEIGHT),
        ("CLOUD_PHASE_CHANNEL_R", CLOUD_PHASE_CHANNEL[0]),
        ("CLOUD_PHASE_CHANNEL_G", CLOUD_PHASE_CHANNEL[1]),
        ("CLOUD_PHASE_CHANNEL_B", CLOUD_PHASE_CHANNEL[2]),
        ("CLOUD_MS_EXTINCTION", CLOUD_MS_EXTINCTION),
        ("CLOUD_MS_SCATTERING", CLOUD_MS_SCATTERING),
        ("CLOUD_MS_ECCENTRICITY", CLOUD_MS_ECCENTRICITY),
        ("CLOUD_AMBIENT", CLOUD_AMBIENT),
        ("CLOUD_AMBIENT_BASE", CLOUD_AMBIENT_BASE),
        ("CLOUD_AMBIENT_GAIN", CLOUD_AMBIENT_GAIN),
        ("CLOUD_AMBIENT_BIAS", CLOUD_AMBIENT_BIAS),
        ("CLOUD_LIGHT_STEP_M", CLOUD_LIGHT_STEP_M),
        ("CLOUD_LIGHT_STEP_GROWTH", CLOUD_LIGHT_STEP_GROWTH),
        ("CLOUD_LIGHT_VERTICAL_FROM_H", CLOUD_LIGHT_VERTICAL_FROM_H),
        ("CLOUD_LOW_SUN_MAX_SIN", CLOUD_LOW_SUN_MAX_SIN),
        ("CLOUD_LOW_SUN_FULL_SIN", CLOUD_LOW_SUN_FULL_SIN),
        ("CLOUD_TRANSMITTANCE_EARLY", CLOUD_TRANSMITTANCE_EARLY),
        ("CLOUD_SHADOW_STRENGTH", CLOUD_SHADOW_STRENGTH),
        ("CIRRUS_GAIN_LOW", CIRRUS_GAIN_LOW),
        ("CIRRUS_GAIN_HIGH", CIRRUS_GAIN_HIGH),
        ("CIRRUS_THRESHOLD_LOW", CIRRUS_THRESHOLD_LOW),
        ("CIRRUS_THRESHOLD_HIGH", CIRRUS_THRESHOLD_HIGH),
        ("CIRRUS_LIGHT_TAU", CIRRUS_LIGHT_TAU),
        ("CIRRUS_EXTINCTION", CIRRUS_EXTINCTION),
        ("CIRRUS_UV_SCALE", CIRRUS_UV_SCALE),
        ("CIRRUS_HORIZON_EPS", CIRRUS_HORIZON_EPS),
        ("CIRRUS_OFFSET_SCALE", CIRRUS_OFFSET_SCALE),
        ("CIRRUS_NOISE_LOW", CIRRUS_NOISE_LOW),
        ("CIRRUS_NOISE_HIGH", CIRRUS_NOISE_HIGH),
        ("CIRRUS_NOISE_OFFSET_LOW", CIRRUS_NOISE_OFFSET_LOW),
        ("CIRRUS_NOISE_OFFSET_HIGH", CIRRUS_NOISE_OFFSET_HIGH),
        ("CIRRUS_TEX_LOW", CIRRUS_TEX_LOW),
        ("CIRRUS_TEX_HIGH", CIRRUS_TEX_HIGH),
        ("CIRRUS_WARP_FREQ", CIRRUS_WARP_FREQ),
        ("CIRRUS_WARP_STRENGTH", CIRRUS_WARP_STRENGTH),
        ("CIRRUS_STRETCH", CIRRUS_STRETCH),
        ("CIRRUS_NOISE_STRETCH", CIRRUS_NOISE_STRETCH),
        ("CIRRUS_ROT_COS", CIRRUS_ROT_COS),
        ("CIRRUS_ROT_SIN", CIRRUS_ROT_SIN),
        ("CLOUD_WEATHER_FREQ", CLOUD_WEATHER_FREQ),
        ("CLOUD_WEATHER_CONTRAST", CLOUD_WEATHER_CONTRAST),
        ("CLOUD_TYPE_DRIFT", CLOUD_TYPE_DRIFT),
        ("CLOUD_SHAPE_GAIN", CLOUD_SHAPE_GAIN),
        ("CLOUD_SHAPE_WORLEY_EROSION", CLOUD_SHAPE_WORLEY_EROSION),
        ("CLOUD_DETAIL_SCALE", CLOUD_DETAIL_SCALE),
        ("CLOUD_DETAIL_WEIGHT_R", CLOUD_DETAIL_WEIGHTS[0]),
        ("CLOUD_DETAIL_WEIGHT_G", CLOUD_DETAIL_WEIGHTS[1]),
        ("CLOUD_DETAIL_WEIGHT_B", CLOUD_DETAIL_WEIGHTS[2]),
        ("CLOUD_CURL_SCALE", CLOUD_CURL_SCALE),
        ("CLOUD_CURL_STRENGTH", CLOUD_CURL_STRENGTH),
        ("CLOUD_EROSION_BASE", CLOUD_EROSION_BASE),
        ("CLOUD_EROSION_TOP", CLOUD_EROSION_TOP),
        ("CLOUD_PRECIP_GAIN", CLOUD_PRECIP_GAIN),
        ("CLOUD_NOISE_CONTRAST", CLOUD_NOISE_CONTRAST),
        ("CIRRUS_NOISE_FREQ", CIRRUS_NOISE_FREQ),
        ("CIRRUS_TEX_FREQ", CIRRUS_TEX_FREQ),
        // W61 — vento por camada, clima macro e evolução.
        ("CLOUD_WIND_ALTOCUMULUS_SCALE", CLOUD_WIND_ALTOCUMULUS_SCALE),
        ("CLOUD_WIND_CIRRUS_SCALE", CLOUD_WIND_CIRRUS_SCALE),
        ("CLOUD_WIND_SHEAR_MAX_DOMAIN", CLOUD_WIND_SHEAR_MAX_DOMAIN),
        ("CLOUD_WIND_CIRRUS_ROT_COS", CLOUD_WIND_CIRRUS_ROT_COS),
        ("CLOUD_WIND_CIRRUS_ROT_SIN", CLOUD_WIND_CIRRUS_ROT_SIN),
        ("CLOUD_MACRO_SCALE", CLOUD_MACRO_SCALE),
        ("CLOUD_MACRO_SECOND_SCALE", CLOUD_MACRO_SECOND_SCALE),
        ("CLOUD_MACRO_SECOND_WEIGHT", CLOUD_MACRO_SECOND_WEIGHT),
        ("CLOUD_MACRO_SHIFT_X", CLOUD_MACRO_SHIFT_X),
        ("CLOUD_MACRO_SHIFT_Y", CLOUD_MACRO_SHIFT_Y),
        ("CLOUD_MACRO_GAIN", CLOUD_MACRO_GAIN),
        ("CLOUD_EVOLVE_LIFE_SCALE", CLOUD_EVOLVE_LIFE_SCALE),
        ("CLOUD_EVOLVE_LIFE_RATE", CLOUD_EVOLVE_LIFE_RATE),
        ("CLOUD_EVOLVE_LIFE_GAIN", CLOUD_EVOLVE_LIFE_GAIN),
        ("CLOUD_EVOLVE_LIFE_Y_DRIFT", CLOUD_EVOLVE_LIFE_Y_DRIFT),
        ("CLOUD_SHAPE_OCTAVE_SCALE", CLOUD_SHAPE_OCTAVE_SCALE),
        ("CLOUD_SHAPE_OCTAVE_ROT_COS", CLOUD_SHAPE_OCTAVE_ROT_COS),
        ("CLOUD_SHAPE_OCTAVE_ROT_SIN", CLOUD_SHAPE_OCTAVE_ROT_SIN),
        ("CLOUD_SHAPE_OCTAVE_WARP", CLOUD_SHAPE_OCTAVE_WARP),
        ("CLOUD_SHAPE_OCTAVE_Z", CLOUD_SHAPE_OCTAVE_Z),
    ];
    for (name, esperado) in escalares {
        let valor = const_f32(CLOUDS_WGSL, name);
        assert!((valor - esperado).abs() <= esperado.abs() * 1e-6, "WGSL {name} = {valor}, Rust = {esperado}");
    }
    let dimensoes: [(&str, u32); 7] = [
        ("CLOUD_LIGHT_STEPS", CLOUD_LIGHT_STEPS),
        ("CLOUD_LIGHT_MAX_STEPS", CLOUD_LIGHT_MAX_STEPS),
        ("CLOUD_MARCH_STEPS", CLOUD_MARCH_STEPS),
        ("CLOUD_SHADOW_STEPS", CLOUD_SHADOW_STEPS),
        ("CLOUD_WEATHER_OCTAVES", CLOUD_WEATHER_OCTAVES),
        ("CLOUD_MS_OCTAVES", CLOUD_MS_OCTAVES),
        ("CIRRUS_OCTAVES", CIRRUS_OCTAVES),
    ];
    for (name, esperado) in dimensoes {
        assert_eq!(const_u32(CLOUDS_WGSL, name), esperado, "WGSL {name}");
    }
}
