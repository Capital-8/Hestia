//! Validação Naga e contratos de uniforme/constantes dos shaders DDGI (CPU, sem GPU).

use render_raster::ddgi::{DdgiUniform, DDGI_COMPOSITE_WGSL, DDGI_TRACE_WGSL, DDGI_UPDATE_WGSL};
use render_raster::params::{
    DDGI_BACKFACE_THRESHOLD, DDGI_DEPTH_INNER, DDGI_DEPTH_TILE, DDGI_EXTERNAL_PROBE_SKY_MIN, DDGI_IRRAD_INNER, DDGI_IRRAD_TILE, DDGI_MAX_AREA_LIGHTS,
    DDGI_MAX_DIST_M, DDGI_MAX_POINT_LIGHTS, DDGI_PROBE_SIDE_EPS, DDGI_RELOCATE_MAX_FRAC,
};
use render_raster::rt::GpuTriSurface;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
use wgpu::naga::{Module, TypeInner};

fn validate(name: &str, source: &str) -> Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|e| panic!("{name}: parse WGSL falhou:\n{}", e.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|e| panic!("{name}: validação naga falhou:\n{}", e.emit_to_string(source)));
    module
}

fn wgsl_u32(source: &str, name: &str) -> u32 {
    let prefix = format!("const {name}: u32 = ");
    source
        .lines()
        .find_map(|line| line.strip_prefix(&prefix))
        .unwrap_or_else(|| panic!("{name} ausente no WGSL"))
        .trim_end_matches(';')
        .trim_end_matches('u')
        .parse()
        .expect("u32")
}

fn wgsl_f32(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    source
        .lines()
        .find_map(|line| line.strip_prefix(&prefix))
        .unwrap_or_else(|| panic!("{name} ausente no WGSL"))
        .trim_end_matches(';')
        .parse()
        .expect("f32")
}

#[test]
fn shaders_ddgi_validam_em_naga_com_capacidades_vazias() {
    for (name, source) in [
        ("ddgi_trace", DDGI_TRACE_WGSL),
        ("ddgi_update", DDGI_UPDATE_WGSL),
        ("ddgi_composite", DDGI_COMPOSITE_WGSL),
    ] {
        let module = validate(name, source);
        let ty = module
            .types
            .iter()
            .find_map(|(_, ty)| (ty.name.as_deref() == Some("DdgiFrame")).then_some(ty))
            .unwrap_or_else(|| panic!("{name}: struct DdgiFrame ausente"));
        let TypeInner::Struct { members, span } = &ty.inner else {
            panic!("{name}: DdgiFrame não é struct");
        };
        assert_eq!(*span as usize, std::mem::size_of::<DdgiUniform>(), "{name}");
        assert_eq!(*span, 208, "{name}");
        assert_eq!(members.len(), 13, "{name}");
    }
    assert_eq!(std::mem::size_of::<GpuTriSurface>(), 48);
    assert!(DDGI_UPDATE_WGSL.matches("texture_storage_2d<").count() <= 4);
    let storage_bindings = DDGI_TRACE_WGSL
        .lines()
        .filter(|line| !line.trim_start().starts_with("//") && line.contains("var<storage,"))
        .count();
    assert!(storage_bindings <= 8, "storage bindings em ddgi_trace: {storage_bindings}");
}

#[test]
fn constantes_ddgi_batem_entre_rust_e_wgsl() {
    assert_eq!(wgsl_u32(DDGI_TRACE_WGSL, "DDGI_MAX_POINT_LIGHTS"), DDGI_MAX_POINT_LIGHTS);
    assert_eq!(wgsl_u32(DDGI_TRACE_WGSL, "DDGI_MAX_AREA_LIGHTS"), DDGI_MAX_AREA_LIGHTS);
    assert_eq!(wgsl_u32(DDGI_TRACE_WGSL, "DDGI_IRRAD_INNER"), DDGI_IRRAD_INNER);
    assert_eq!(wgsl_u32(DDGI_TRACE_WGSL, "DDGI_DEPTH_INNER"), DDGI_DEPTH_INNER);
    assert_eq!(wgsl_f32(DDGI_TRACE_WGSL, "DDGI_TRACE_SIDE_EPS"), DDGI_PROBE_SIDE_EPS);
    assert_eq!(wgsl_f32(DDGI_TRACE_WGSL, "DDGI_EXTERNAL_PROBE_SKY_MIN"), DDGI_EXTERNAL_PROBE_SKY_MIN);
    assert_eq!(DDGI_PROBE_SIDE_EPS, 0.005);
    assert_eq!(DDGI_EXTERNAL_PROBE_SKY_MIN, 0.1);

    assert_eq!(wgsl_u32(DDGI_UPDATE_WGSL, "DDGI_IRRAD_INNER"), DDGI_IRRAD_INNER);
    assert_eq!(wgsl_u32(DDGI_UPDATE_WGSL, "DDGI_IRRAD_TILE"), DDGI_IRRAD_TILE);
    assert_eq!(wgsl_u32(DDGI_UPDATE_WGSL, "DDGI_DEPTH_INNER"), DDGI_DEPTH_INNER);
    assert_eq!(wgsl_u32(DDGI_UPDATE_WGSL, "DDGI_DEPTH_TILE"), DDGI_DEPTH_TILE);
    assert_eq!(wgsl_f32(DDGI_UPDATE_WGSL, "DDGI_BACKFACE_THRESHOLD"), DDGI_BACKFACE_THRESHOLD);
    assert_eq!(wgsl_f32(DDGI_UPDATE_WGSL, "DDGI_RELOCATE_MAX_FRAC"), DDGI_RELOCATE_MAX_FRAC);
    // W70: o update conta o miss de céu com o mesmo alcance do traço.
    assert_eq!(wgsl_f32(DDGI_TRACE_WGSL, "DDGI_MAX_DIST"), DDGI_MAX_DIST_M);
    assert_eq!(wgsl_f32(DDGI_UPDATE_WGSL, "DDGI_MAX_DIST"), DDGI_MAX_DIST_M);

    assert_eq!(wgsl_u32(DDGI_COMPOSITE_WGSL, "DDGI_IRRAD_INNER"), DDGI_IRRAD_INNER);
    assert_eq!(wgsl_u32(DDGI_COMPOSITE_WGSL, "DDGI_DEPTH_INNER"), DDGI_DEPTH_INNER);
    // W73 (rodada 2): limiar de sonda externa do composite igual ao espelho de CPU.
    assert_eq!(wgsl_f32(DDGI_COMPOSITE_WGSL, "DDGI_EXTERNAL_PROBE_SKY_MIN"), DDGI_EXTERNAL_PROBE_SKY_MIN);
}

#[test]
fn raio_de_sonda_nao_soma_de_novo_a_luminaria_que_ja_e_luz_analitica() {
    let trace = include_str!("../src/shaders/ddgi_trace.wgsl");
    assert!(
        trace.contains("if (surf.emissive_flags.w >= -0.5) {\n            emissive = surf.emissive_flags.rgb;"),
        "o difusor de luminária (w < -0,5) não pode entrar como emissivo nos raios das sondas"
    );
}

#[test]
fn sonda_so_e_realocada_antes_de_a_irradiancia_contar() {
    let update = include_str!("../src/shaders/ddgi_update.wgsl");
    assert!(update.contains("let settling = floor(abs(probe_offsets[probe_idx].w)) < DDGI_BOUNCE_WARMUP;"));
    assert!(update.contains("if (!settling) {\n            offset = prev_offset;"));
}
