//! Contrato shader × CPU da óptica de meio (tecido translúcido, água, sheen): o WGSL do traçador de caminhos e o do
//! raster precisam parsear/validar na CPU (naga) e repetir as constantes e a codificação de `material_optics.rs`.
//! Sem dispositivo de GPU.

use render_raster::material_optics as mo;
use render_raster::pathtrace::PATHTRACE_WGSL;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

const SCREEN_WGSL: &str = include_str!("../src/shaders/screen.wgsl");
const GBUFFER_WGSL: &str = include_str!("../src/shaders/gbuffer.wgsl");

fn validate(label: &str, source: &str) -> wgpu::naga::Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|e| panic!("{label}: WGSL falhou:\n{}", e.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|e| panic!("{label}: naga falhou:\n{}", e.emit_to_string(source)));
    module
}

/// Valor escalar `f32` de `const NOME: f32 = X;`.
fn const_f32(source: &str, name: &str) -> f32 {
    let needle = format!("const {name}: f32 = ");
    let start = source.find(&needle).unwrap_or_else(|| panic!("constante ausente no WGSL: {name}")) + needle.len();
    let end = source[start..].find(';').expect("fim da constante") + start;
    source[start..end].trim().parse().unwrap_or_else(|_| panic!("{name}: não é número"))
}

/// Componentes de `const NOME: vec3<f32> = vec3<f32>(a, b, c);`.
fn const_vec3(source: &str, name: &str) -> [f32; 3] {
    let needle = format!("const {name}: vec3<f32> = vec3<f32>(");
    let start = source.find(&needle).unwrap_or_else(|| panic!("constante ausente no WGSL: {name}")) + needle.len();
    let end = source[start..].find(')').expect("fim do vec3") + start;
    let parts: Vec<f32> = source[start..end].split(',').map(|p| p.trim().parse().expect("componente")).collect();
    [parts[0], parts[1], parts[2]]
}

#[test]
fn wgsl_do_pathtrace_com_tecido_agua_e_sheen_valida_na_cpu() {
    let module = validate("pathtrace", &PATHTRACE_WGSL);
    let names: Vec<&str> = module.functions.iter().filter_map(|(_, f)| f.name.as_deref()).collect();
    for required in [
        "pt_is_fabric",
        "pt_is_water",
        "pt_ripple_gradient",
        "pt_ripple_laplacian",
        "pt_water_up_normal",
        "pt_caustic_gain",
        "pt_caustic_edge",
        "pt_cell_hash",
        "pt_sheen_brdf",
        "pt_sheen_from_ext_alpha",
        "pt_sheen_color",
    ] {
        assert!(names.contains(&required), "função ausente no pathtrace.wgsl: {required}");
    }
}

#[test]
fn constantes_do_pathtrace_batem_com_o_espelho_cpu() {
    let w: &str = &PATHTRACE_WGSL;
    assert_eq!(const_f32(w, "PT_FABRIC_CLASS_BASE"), mo::FABRIC_CLASS_BASE);
    assert_eq!(const_f32(w, "PT_WATER_CLASS_BASE"), mo::WATER_CLASS_BASE);
    assert_eq!(const_f32(w, "PT_FABRIC_OPEN_PER_TRANSPARENCY"), mo::FABRIC_OPEN_PER_TRANSPARENCY);
    assert_eq!(const_f32(w, "PT_CAUSTIC_CELLS_PER_WAVE"), mo::CAUSTIC_CELLS_PER_WAVE);
    assert_eq!(const_f32(w, "PT_CAUSTIC_LINE_WIDTH"), mo::CAUSTIC_LINE_WIDTH);
    assert_eq!(const_f32(w, "PT_CAUSTIC_LINE_MEAN"), mo::CAUSTIC_LINE_MEAN);
    assert_eq!(const_f32(w, "PT_CAUSTIC_PEAK"), mo::CAUSTIC_PEAK);
    assert_eq!(const_f32(w, "PT_CAUSTIC_DEPTH_BLUR"), mo::CAUSTIC_DEPTH_BLUR);
    assert_eq!(const_f32(w, "PT_CAUSTIC_GAIN_MAX"), mo::CAUSTIC_GAIN_MAX);
    assert_eq!(const_f32(w, "PT_SHEEN_CODE_MAX"), mo::SHEEN_CODE_MAX as f32);
    assert_eq!(const_f32(w, "PT_SHEEN_ROUGH_BASE"), mo::SHEEN_ROUGH_BASE);
    assert_eq!(const_f32(w, "PT_SHEEN_ROUGH_STEP"), mo::SHEEN_ROUGH_STEP);
    assert_eq!(const_f32(w, "PT_SHEEN_GAIN_BASE"), mo::SHEEN_GAIN_BASE);
    assert_eq!(const_f32(w, "PT_SHEEN_GAIN_STEP"), mo::SHEEN_GAIN_STEP);
    assert_eq!(const_vec3(w, "PT_RIPPLE_WEIGHTS"), mo::RIPPLE_WEIGHTS);
    assert_eq!(const_vec3(w, "PT_RIPPLE_K_RATIO"), mo::RIPPLE_K_RATIO);
    assert_eq!(const_vec3(w, "PT_RIPPLE_PHASE_MUL"), mo::RIPPLE_PHASE_MUL);
    assert_eq!(const_vec3(w, "PT_RIPPLE_PHASE_OFFSET"), mo::RIPPLE_PHASE_OFFSET);
    assert_eq!(
        const_vec3(w, "PT_RIPPLE_DIR_X"),
        [mo::RIPPLE_DIRS[0][0], mo::RIPPLE_DIRS[1][0], mo::RIPPLE_DIRS[2][0]]
    );
    assert_eq!(
        const_vec3(w, "PT_RIPPLE_DIR_Y"),
        [mo::RIPPLE_DIRS[0][1], mo::RIPPLE_DIRS[1][1], mo::RIPPLE_DIRS[2][1]]
    );
}

#[test]
fn constantes_de_sheen_do_screen_e_do_gbuffer_batem_com_o_espelho_cpu() {
    assert_eq!(const_f32(SCREEN_WGSL, "SHEEN_CODE_MAX"), mo::SHEEN_CODE_MAX as f32);
    assert_eq!(const_f32(SCREEN_WGSL, "SHEEN_ROUGH_BASE"), mo::SHEEN_ROUGH_BASE);
    assert_eq!(const_f32(SCREEN_WGSL, "SHEEN_ROUGH_STEP"), mo::SHEEN_ROUGH_STEP);
    assert_eq!(const_f32(SCREEN_WGSL, "SHEEN_GAIN_BASE"), mo::SHEEN_GAIN_BASE);
    assert_eq!(const_f32(SCREEN_WGSL, "SHEEN_GAIN_STEP"), mo::SHEEN_GAIN_STEP);
    // O gbuffer grava `código/255` no `ext.a` (sheen 0..96 e folhagem 100..127; commit b7fb19e98).
    // Mantém o valor máximo abaixo de 0,5 (o chão sintético grava 1,0 e o GTAO testa `> 0,5`).
    assert!(
        GBUFFER_WGSL.contains("clamp(m.extents.w, 0.0, 127.0) / 255.0"),
        "fórmula do gbuffer mudou: atualize `sheen_ext_alpha` e o teto de folhagem"
    );
    assert!((mo::sheen_ext_alpha(96) - 96.0 / 255.0).abs() < 1e-7);
}

// Teto documentado na fórmula do `gbuffer.wgsl`; a comparação fica registrada mesmo sendo entre literais.
#[allow(clippy::assertions_on_constants)]
const _: () = assert!(127.0_f32 / 255.0 < 0.5, "teto de folhagem abaixo de 0,5");

#[test]
fn classes_de_superficie_do_wgsl_separam_vidro_tecido_e_agua() {
    let w: &str = &PATHTRACE_WGSL;
    // Água e tecido entram em `pt_is_glass` (`> 1,5`) para passar pelo mesmo caminho de transparência; a fina exclui as duas.
    assert!(w.contains("return surf.emissive_flags.w > 1.5;"));
    assert!(w.contains("surf.emissive_flags.w >= 5.5 && surf.emissive_flags.w < PT_FABRIC_CLASS_BASE - 0.5"));
    assert!(w.contains("surf.emissive_flags.w >= PT_WATER_CLASS_BASE - 0.5"));
    // Codificação CPU: nenhuma classe de tecido/água cai na faixa de vidro sólido/fino (2..9).
    for ior in [1.02_f32, 1.33, 1.5, 2.5] {
        assert!(mo::water_class(ior) > 40.0);
        assert!(mo::decode_fabric_transmission(mo::water_class(ior)).is_none());
        assert!(mo::decode_fabric_transmission(2.0 + ior).is_none() && mo::decode_fabric_transmission(6.0 + ior).is_none());
    }
    for t in [0.0_f32, 0.5, 1.0] {
        assert!(mo::fabric_class(t) >= 20.0 && mo::fabric_class(t) <= 21.0);
        assert!(mo::decode_water_ior(mo::fabric_class(t)).is_none());
    }
}

fn alpha_wgsl() -> String {
    // Mesma ordem de montagem do passe alfa: luzes, luzes de área, IES e o próprio shader.
    format!(
        "{}\n{}\n{}\n{}",
        include_str!("../src/shaders/lights.wgsl"),
        include_str!("../src/shaders/area_lights.wgsl"),
        include_str!("../src/shaders/ies.wgsl"),
        include_str!("../src/shaders/alpha.wgsl")
    )
}

#[test]
fn passe_alfa_da_previa_valida_e_repete_as_constantes_da_optica() {
    let w = alpha_wgsl();
    let module = validate("alpha", &w);
    let names: Vec<&str> = module.functions.iter().filter_map(|(_, f)| f.name.as_deref()).collect();
    for f in ["al_is_water", "al_fabric_transmission", "al_water_up_normal", "fabric_back_glow"] {
        assert!(names.contains(&f), "função ausente em alpha.wgsl: {f}");
    }
    assert_eq!(const_f32(&w, "AL_WATER_CLASS"), mo::PREVIEW_WATER_CLASS);
    assert_eq!(const_f32(&w, "AL_FABRIC_CLASS_BASE"), mo::PREVIEW_FABRIC_CLASS_BASE);
    assert_eq!(const_f32(&w, "AL_WATER_DEPTH_M"), mo::PREVIEW_WATER_DEPTH_M);
    assert_eq!(const_f32(&w, "AL_FABRIC_OPEN_PER_TRANSPARENCY"), mo::FABRIC_OPEN_PER_TRANSPARENCY);
    assert_eq!(const_vec3(&w, "AL_RIPPLE_WEIGHTS"), mo::RIPPLE_WEIGHTS);
    assert_eq!(const_vec3(&w, "AL_RIPPLE_K_RATIO"), mo::RIPPLE_K_RATIO);
    assert_eq!(const_vec3(&w, "AL_RIPPLE_PHASE_MUL"), mo::RIPPLE_PHASE_MUL);
    assert_eq!(const_vec3(&w, "AL_RIPPLE_PHASE_OFFSET"), mo::RIPPLE_PHASE_OFFSET);
    assert_eq!(
        const_vec3(&w, "AL_RIPPLE_DIR_X"),
        [mo::RIPPLE_DIRS[0][0], mo::RIPPLE_DIRS[1][0], mo::RIPPLE_DIRS[2][0]]
    );
    assert_eq!(
        const_vec3(&w, "AL_RIPPLE_DIR_Y"),
        [mo::RIPPLE_DIRS[0][1], mo::RIPPLE_DIRS[1][1], mo::RIPPLE_DIRS[2][1]]
    );
}
