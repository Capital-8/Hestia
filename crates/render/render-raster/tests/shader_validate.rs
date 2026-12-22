//! Validação dos shaders WGSL na CPU, sem dispositivo: `naga` (a mesma crate que o wgpu usa) faz o
//! parse e a validação completa de cada módulo. Também fixa o contrato do `fs_ground` (F2.8):
//! o chão lê a profundidade do projeto no grupo 2 e nenhum outro ponto de entrada depende dela.

use render_raster::contact_shadow::{ContactShadowUniform, CONTACT_SHADOW_SHADER};
use render_raster::edges::{EdgesUniform, EDGES_SHADER};
use render_raster::gi_trace::{GiUniform, GI_SHADER};
use render_raster::ground_mask::depth_step_m;
use render_raster::lights::{GpuLight as GpuLightRecord, LightsCount, LIGHTS_SHADER};
use render_raster::material::MaterialGpu;
use render_raster::params::{
    CONTACT_SHADOW_FADE_START, CONTACT_SHADOW_LOCAL_SIZE, EDGES_BLEND_STRENGTH, EDGES_DEPTH_FADE_START, EDGES_DEPTH_RADIUS_FACTOR, EDGES_DEPTH_RELATIVE_EPS,
    EDGES_LOCAL_SIZE, EDGES_NORMAL_FULL_DN, EDGES_NORMAL_MIN_DN, EDGES_RADIUS_MAX_PX, EDGES_TAPS, EMISSIVE_GBUFFER_LOG_MAX, GBUFFER_SPECULAR_UNORM,
    GI_FAR_LINEAR_M, GI_LOCAL_SIZE, GI_MAX_RADIANCE, GI_ORIGIN_OFFSET_M, GI_ORIGIN_OFFSET_PER_DEPTH, GI_THICKNESS_BASE_M, GI_THICKNESS_PER_DEPTH,
    GROUND_MASK_DEPTH_STEPS, GROUND_MASK_RECON_REL_ERROR, GROUND_MASK_TOLERANCE_M, LIGHT_CONE_HARD_EDGE_EPS, LIGHT_DERIVED_RANGE_MIN_LUX,
    LIGHT_MAX_INCIDENT_LUX, LIGHT_TO_RASTER_SCALE, SHADOW_BLOCKER_DIST_WEIGHT, SHADOW_CONTACT_FAST_TEXELS, SHADOW_DENOISE_FAR_M, SHADOW_DENOISE_LOCAL_SIZE,
    SHADOW_GEOM_FACING_FADE, SHADOW_GRAZING_FADE_COS, SHADOW_NORMAL_OFFSET_MAX_M, SHADOW_PENUMBRA_MIN_TEXELS, SHADOW_SLOPE_TAN_MAX,
};
use render_raster::pipeline::{GBUFFER_SHADER, SCREEN_LIGHTS_SHADER, SCREEN_SHADER, SHADOW_SHADER};
use render_raster::shadow_denoise::{ShadowDenoiseUniform, SHADOW_DENOISE_SHADER};
use render_raster::ShadowPassUniform;
use wgpu::naga::valid::{Capabilities, GlobalUse, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage, TypeInner};

const AO_SHADER: &str = include_str!("../src/shaders/ao.wgsl");

fn validate(name: &str, source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
    (module, info)
}

#[test]
fn shaders_do_raster_parseiam_e_validam_na_cpu() {
    for (name, source) in [
        ("gbuffer", GBUFFER_SHADER),
        ("screen", SCREEN_LIGHTS_SHADER),
        ("shadow", SHADOW_SHADER),
        ("ao", AO_SHADER),
        ("shadow_denoise", SHADOW_DENOISE_SHADER),
        ("contact_shadow", CONTACT_SHADOW_SHADER),
        ("edges", EDGES_SHADER),
    ] {
        validate(name, source);
    }
}

// --- Sombra de contato em espaço de tela (W53) ------------------------------------------------

#[test]
fn contact_shadow_parseia_com_um_compute_e_o_uniform_de_64_bytes() {
    let (module, _) = validate("contact_shadow", CONTACT_SHADOW_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(entries, vec![("cs_contact_shadow", ShaderStage::Compute)], "{entries:?}");
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("ContactShadowParams")).then_some(ty))
        .expect("struct ContactShadowParams");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("ContactShadowParams não é struct");
    };
    // 4 × vec4 = 64 B, mesmo tamanho de `ContactShadowUniform`.
    assert_eq!(*span as usize, std::mem::size_of::<ContactShadowUniform>());
    assert_eq!(*span, 64);
    assert_eq!(members.len(), 4, "ray, counts, depth e sun");
}

#[test]
fn constantes_do_contato_no_wgsl_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(CONTACT_SHADOW_SHADER, "CONTACT_SHADOW_FADE_START"), CONTACT_SHADOW_FADE_START);
    let line = CONTACT_SHADOW_SHADER
        .lines()
        .find(|line| line.starts_with("const CONTACT_SHADOW_LOCAL_SIZE: u32 = "))
        .expect("const CONTACT_SHADOW_LOCAL_SIZE");
    let valor: u32 = line["const CONTACT_SHADOW_LOCAL_SIZE: u32 = ".len()..]
        .trim_end_matches(';')
        .trim_end_matches('u')
        .parse()
        .expect("u32");
    assert_eq!(valor, CONTACT_SHADOW_LOCAL_SIZE);
    // O compute escreve a textura array e lê o sol na camada 0 (as luzes em `1 + i`).
    assert!(CONTACT_SHADOW_SHADER.contains("texture_storage_2d_array<r32float, write>"));
    assert!(CONTACT_SHADOW_SHADER.contains("layer == 0u"));
}

/// W20d/W24/W74: o `MaterialGpu` do WGSL tem de continuar do mesmo tamanho que o Rust (128 B, com o
/// emissivo da W20d e o `ext` da W21/W24) e o grupo 1 do GBuffer tem de expor as seis texturas
/// (cor, normal, roughness, metalness, AO, emissivo).
#[test]
fn material_gpu_do_gbuffer_bate_com_o_rust_e_tem_as_seis_texturas() {
    let (module, _) = validate("gbuffer", GBUFFER_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("MaterialGpu")).then_some(ty))
        .expect("struct MaterialGpu");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("MaterialGpu não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<MaterialGpu>());
    assert_eq!(*span, 128, "W74: + extents (vec4) para orientar o veio");
    assert_eq!(members.len(), 8, "cor, params, mapping, offset, flags, emissivo, ext e extents");
    let mut bindings: Vec<(u32, u32)> = module
        .global_variables
        .iter()
        .filter_map(|(_, variable)| variable.binding.map(|binding| (binding.group, binding.binding)))
        .filter(|(group, _)| *group == 1)
        .collect();
    bindings.sort_unstable();
    assert_eq!(bindings, vec![(1, 0), (1, 1), (1, 2), (1, 3), (1, 4), (1, 5), (1, 6), (1, 7)]);
    let textures: Vec<u32> = module
        .global_variables
        .iter()
        .filter_map(|(_, variable)| {
            let binding = variable.binding?;
            if binding.group != 1 {
                return None;
            }
            matches!(module.types[variable.ty].inner, TypeInner::Image { .. }).then_some(binding.binding)
        })
        .collect();
    assert_eq!(textures, vec![2, 3, 4, 5, 6, 7], "as seis texturas de slot no grupo 1");
}

#[test]
fn constantes_do_emissivo_e_do_specular_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(GBUFFER_SHADER, "EMISSIVE_LOG_MAX"), EMISSIVE_GBUFFER_LOG_MAX);
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "EMISSIVE_LOG_MAX"), EMISSIVE_GBUFFER_LOG_MAX);
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "GBUFFER_SPECULAR_UNORM"), GBUFFER_SPECULAR_UNORM);
}

/// W24: o `screen.wgsl` lê o alvo `gbuffer.ext` no grupo 1 binding 7 e o `gbuffer.wgsl` escreve a
/// sexta location (`ext`) — o layout de canais está em `docs/render/W24-material-layout.md`.
#[test]
fn screen_le_o_alvo_ext_e_o_gbuffer_escreve_a_sexta_location() {
    let (module, _) = validate("screen", SCREEN_LIGHTS_SHADER);
    let binding = module
        .global_variables
        .iter()
        .find_map(|(_, variable)| (variable.name.as_deref() == Some("gbuffer_ext")).then_some(variable.binding))
        .flatten()
        .expect("gbuffer_ext declarado no screen.wgsl");
    assert_eq!((binding.group, binding.binding), (1, 7));

    let (module, _) = validate("gbuffer", GBUFFER_SHADER);
    let out = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("GBufferOut")).then_some(ty))
        .expect("struct GBufferOut");
    let TypeInner::Struct { members, span } = &out.inner else {
        panic!("GBufferOut não é struct");
    };
    assert_eq!(members.len(), 6, "albedo, normalRough, material, geomNormal, velocity e ext");
    assert_eq!(*span, 16 * 4 + 8 + 8, "4 vec4 (albedo, normalRough, material, ext) + 2 vec2");
    let locations: Vec<u32> = members
        .iter()
        .map(|member| match member.binding.as_ref().expect("location") {
            wgpu::naga::Binding::Location { location, .. } => *location,
            other => panic!("GBufferOut com binding não-location: {other:?}"),
        })
        .collect();
    assert_eq!(locations, vec![0, 1, 2, 3, 4, 5], "ext é a location 5, no fim");
}

#[test]
fn gbuffer_tem_os_pontos_de_entrada_do_chao_e_do_projeto() {
    let (module, _) = validate("gbuffer", GBUFFER_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert!(entries.contains(&("vs_gbuffer", ShaderStage::Vertex)), "{entries:?}");
    assert!(entries.contains(&("fs_gbuffer", ShaderStage::Fragment)), "{entries:?}");
    assert!(entries.contains(&("fs_ground", ShaderStage::Fragment)), "{entries:?}");
}

/// Grupos de bind usados (de fato) por um ponto de entrada.
fn used_groups(module: &Module, info: &ModuleInfo, entry: &str) -> Vec<u32> {
    let index = module.entry_points.iter().position(|e| e.name == entry).expect("ponto de entrada");
    let function_info = info.get_entry_point(index);
    let mut groups: Vec<u32> = module
        .global_variables
        .iter()
        .filter(|(handle, _)| function_info[*handle] != GlobalUse::empty())
        .filter_map(|(_, variable)| variable.binding.map(|binding| binding.group))
        .collect();
    groups.sort_unstable();
    groups.dedup();
    groups
}

#[test]
fn so_o_fs_ground_depende_da_profundidade_do_projeto_no_grupo_2() {
    let (module, info) = validate("gbuffer", GBUFFER_SHADER);
    assert_eq!(
        used_groups(&module, &info, "fs_ground"),
        vec![0, 1, 2],
        "fs_ground: frame, materiais e profundidade do projeto"
    );
    assert_eq!(
        used_groups(&module, &info, "fs_gbuffer"),
        vec![0, 1],
        "fs_gbuffer não pode exigir o grupo 2 (layout de 2 grupos)"
    );
    assert_eq!(used_groups(&module, &info, "vs_gbuffer"), vec![0], "vertex só lê o frame");
}

/// Valor literal de `const NOME: f32 = valor;` no WGSL.
fn wgsl_const_f32(source: &str, name: &str) -> f32 {
    let prefix = format!("const {name}: f32 = ");
    let line = source
        .lines()
        .find(|line| line.starts_with(&prefix))
        .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
    line[prefix.len()..].trim_end_matches(';').parse().expect("literal f32")
}

#[test]
fn constantes_espelhadas_no_wgsl_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(GBUFFER_SHADER, "GROUND_MASK_RECON_REL_ERROR"), GROUND_MASK_RECON_REL_ERROR);
    // Tolerância base e passos chegam pelo uniform (`depth_ab.zw`), sem espelho no shader.
    assert_eq!((GROUND_MASK_TOLERANCE_M, GROUND_MASK_DEPTH_STEPS), (0.02, 8.0));
    assert!(depth_step_m(0.1, 1000.0, 10.0) > 0.0);
}

/// W26b: o chão sintético continua receptor, mas não oclusor. `fs_ground` marca o pixel em
/// `ext.a = 1` e o GTAO ignora um vizinho do chão quando o receptor está a menos da tolerância da
/// máscara (`frame.depth_ab.z`, 2 cm) dele — mesmo critério de `ground_mask::ignores_ground_occluder`.
#[test]
fn chao_nao_e_oclusor_no_gtao_e_e_marcado_no_gbuffer() {
    let (module, info) = validate("ao", AO_SHADER);
    let binding = module
        .global_variables
        .iter()
        .find_map(|(_, variable)| (variable.name.as_deref() == Some("gbuffer_ext")).then_some(variable.binding))
        .flatten()
        .expect("gbuffer_ext declarado no ao.wgsl");
    assert_eq!((binding.group, binding.binding), (1, 7));
    assert!(
        AO_SHADER.contains("fn ignores_ground_occluder(q: vec2<i32>, vertical_dz: f32) -> bool"),
        "o GTAO precisa ignorar o vizinho do chão coplanar"
    );
    assert!(
        AO_SHADER.contains("abs(vertical_dz) < frame.depth_ab.z"),
        "a tolerância do AO é a mesma da máscara (depth_ab.z)"
    );
    // O chão coplanar é exatamente o que o GTAO deixa de ocluir: o fs_gtao usa a função no horizonte.
    assert!(used_groups(&module, &info, "fs_gtao").contains(&1));
    let (gbuffer, _) = validate("gbuffer", GBUFFER_SHADER);
    assert!(gbuffer.entry_points.iter().any(|entry| entry.name == "fs_ground"));
    assert!(GBUFFER_SHADER.contains("out.ext.a = 1.0"), "fs_ground marca o pixel do chão");
}

// --- Traço do GI (F5.1) -----------------------------------------------------------------------

#[test]
fn gi_trace_parseia_e_valida_na_cpu_com_os_tres_computes() {
    let (module, _) = validate("gi_trace", GI_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    for name in ["cs_hiz_init", "cs_hiz_down", "cs_trace"] {
        assert!(entries.contains(&(name, ShaderStage::Compute)), "{name} ausente: {entries:?}");
    }
    assert_eq!(entries.len(), 3, "{entries:?}");
}

#[test]
fn gi_trace_struct_do_uniform_bate_com_o_tamanho_rust() {
    // `GiFrame` (WGSL) e `GiUniform` (Rust, `Pod`) precisam ter o mesmo tamanho e o mesmo número de campos:
    // 3 matrizes (192 B) e 8 vetores de 16 B = 320 B (o último é `hiz`: fator e resolução cheia).
    let (module, _) = validate("gi_trace", GI_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("GiFrame")).then_some(ty))
        .expect("struct GiFrame");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("GiFrame não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<GiUniform>());
    assert_eq!(*span, 320);
    assert_eq!(members.len(), 11);
}

#[test]
fn constantes_do_gi_no_wgsl_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(GI_SHADER, "GI_THICKNESS_BASE_M"), GI_THICKNESS_BASE_M);
    assert_eq!(wgsl_const_f32(GI_SHADER, "GI_THICKNESS_PER_DEPTH"), GI_THICKNESS_PER_DEPTH);
    assert_eq!(wgsl_const_f32(GI_SHADER, "GI_ORIGIN_OFFSET_M"), GI_ORIGIN_OFFSET_M);
    assert_eq!(wgsl_const_f32(GI_SHADER, "GI_ORIGIN_OFFSET_PER_DEPTH"), GI_ORIGIN_OFFSET_PER_DEPTH);
    assert_eq!(wgsl_const_f32(GI_SHADER, "GI_FAR_LINEAR_M"), GI_FAR_LINEAR_M);
    assert_eq!(wgsl_const_f32(GI_SHADER, "GI_MAX_RADIANCE"), GI_MAX_RADIANCE);
    assert_eq!(GI_MAX_RADIANCE, 2.0e4);
    let line = GI_SHADER
        .lines()
        .find(|line| line.starts_with("const GI_LOCAL_SIZE: u32 = "))
        .expect("const GI_LOCAL_SIZE");
    let valor: u32 = line["const GI_LOCAL_SIZE: u32 = ".len()..]
        .trim_end_matches(';')
        .trim_end_matches('u')
        .parse()
        .expect("u32");
    assert_eq!(valor, GI_LOCAL_SIZE);
}

// --- Denoise da máscara de sombra (F4.4) ------------------------------------------------------

#[test]
fn shadow_denoise_parseia_com_os_dois_computes() {
    let (module, _) = validate("shadow_denoise", SHADOW_DENOISE_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    for name in ["cs_temporal", "cs_atrous"] {
        assert!(entries.contains(&(name, ShaderStage::Compute)), "{name} ausente: {entries:?}");
    }
    assert_eq!(entries.len(), 2, "{entries:?}");
}

#[test]
fn shadow_denoise_struct_do_uniform_bate_com_o_tamanho_rust() {
    // `DenoiseParams` (WGSL) = 3 vetores de 16 B = 48 B, mesmo tamanho de `ShadowDenoiseUniform`.
    let (module, _) = validate("shadow_denoise", SHADOW_DENOISE_SHADER);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("DenoiseParams")).then_some(ty))
        .expect("struct DenoiseParams");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("DenoiseParams não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<ShadowDenoiseUniform>());
    assert_eq!(*span, 48);
    assert_eq!(members.len(), 3);
}

#[test]
fn constantes_do_denoise_no_wgsl_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(SHADOW_DENOISE_SHADER, "SHADOW_DENOISE_FAR_M"), SHADOW_DENOISE_FAR_M);
    let line = SHADOW_DENOISE_SHADER
        .lines()
        .find(|line| line.starts_with("const SHADOW_DENOISE_LOCAL_SIZE: u32 = "))
        .expect("const SHADOW_DENOISE_LOCAL_SIZE");
    let valor: u32 = line["const SHADOW_DENOISE_LOCAL_SIZE: u32 = ".len()..]
        .trim_end_matches(';')
        .trim_end_matches('u')
        .parse()
        .expect("u32");
    assert_eq!(valor, SHADOW_DENOISE_LOCAL_SIZE);
    // Pesos B3 literais, iguais aos de `shadow_denoise_cpu::B3` (1/16, 4/16, 6/16, 4/16, 1/16).
    assert!(SHADOW_DENOISE_SHADER.contains("array<f32, 5>(1.0 / 16.0, 4.0 / 16.0, 6.0 / 16.0, 4.0 / 16.0, 1.0 / 16.0)"));
}

// --- Luzes artificiais pontuais e spot (E9) ---------------------------------------------------

#[test]
fn lights_parseia_e_valida_na_cpu_com_as_funcoes_publicas() {
    let (module, _) = validate("lights", LIGHTS_SHADER);
    for name in ["derived_range", "range_window", "spot_factor", "light_incident"] {
        assert!(
            module.functions.iter().any(|(_, function)| function.name.as_deref() == Some(name)),
            "função {name} ausente no WGSL"
        );
    }
    assert!(module.entry_points.is_empty(), "o módulo é só de funções, sem ponto de entrada");
}

#[test]
fn lights_structs_batem_com_o_tamanho_e_os_membros_do_rust() {
    let (module, _) = validate("lights", LIGHTS_SHADER);
    let struct_info = |name: &str| {
        let ty = module
            .types
            .iter()
            .find_map(|(_, ty)| (ty.name.as_deref() == Some(name)).then_some(ty))
            .unwrap_or_else(|| panic!("struct {name} ausente"));
        let TypeInner::Struct { members, span } = &ty.inner else {
            panic!("{name} não é struct");
        };
        (*span as usize, members.len())
    };
    // `GpuLight` = 4 vec4 = 64 B, alinhado a 16 (array<GpuLight> tem stride 64).
    assert_eq!(struct_info("GpuLight"), (64, 4));
    assert_eq!(struct_info("GpuLight").0, std::mem::size_of::<GpuLightRecord>());
    // `LightsCount` = 1 vec4 = 16 B.
    assert_eq!(struct_info("LightsCount"), (16, 1));
    assert_eq!(struct_info("LightsCount").0, std::mem::size_of::<LightsCount>());
}

#[test]
fn constantes_das_luzes_no_wgsl_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(LIGHTS_SHADER, "LIGHT_MAX_INCIDENT_LUX"), LIGHT_MAX_INCIDENT_LUX);
    assert_eq!(wgsl_const_f32(LIGHTS_SHADER, "LIGHT_DERIVED_RANGE_MIN_LUX"), LIGHT_DERIVED_RANGE_MIN_LUX);
    assert_eq!(wgsl_const_f32(LIGHTS_SHADER, "LIGHT_CONE_HARD_EDGE_EPS"), LIGHT_CONE_HARD_EDGE_EPS);
    assert_eq!(wgsl_const_f32(LIGHTS_SHADER, "LIGHT_RANGE_MAX_M"), render_core::params::LIGHT_RANGE_MAX_M);
}

// --- Luzes ligadas ao passe direto (W16a) -----------------------------------------------------

#[test]
fn screen_com_luzes_parseia_e_o_direto_usa_o_grupo_3() {
    // `SCREEN_LIGHTS_SHADER` = `lights.wgsl` + `area_lights.wgsl` + `screen.wgsl`: o `fs_direct`
    // precisa enxergar os quatro bindings do grupo 3 (contagem e storage dos dois tipos).
    let (module, info) = validate("screen_lights", SCREEN_LIGHTS_SHADER);
    assert_eq!(
        used_groups(&module, &info, "fs_direct"),
        vec![0, 1, 2, 3],
        "fs_direct: frame, texturas, sombra do sol e luzes artificiais"
    );
    // O ambiente não toca nas luzes: continua nos grupos 0, 1 e 2.
    assert_eq!(used_groups(&module, &info, "fs_ambient"), vec![0, 1, 2]);
    let group_three: Vec<u32> = module
        .global_variables
        .iter()
        .filter_map(|(_, variable)| variable.binding)
        .filter(|binding| binding.group == 3)
        .map(|binding| binding.binding)
        .collect();
    // W19a + G-luminarias: binding 4 é a máscara de sombra e binding 6 é o array de perfis IES.
    assert_eq!(
        group_three,
        vec![0, 1, 2, 3, 4, 6],
        "contagem/storage de pontual e de área + máscara de sombra + perfis IES"
    );
    // As funções dos três módulos continuam disponíveis no mesmo módulo WGSL.
    for name in ["light_incident", "area_light_sample", "ies_profile_factor"] {
        assert!(
            module.functions.iter().any(|(_, function)| function.name.as_deref() == Some(name)),
            "função {name} ausente no shader combinado"
        );
    }
}

#[test]
fn escala_das_luzes_no_screen_wgsl_bate_com_params_rs() {
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "LIGHT_TO_RASTER_SCALE"), LIGHT_TO_RASTER_SCALE);
}

/// W25b: os números da sombra rasante no `screen.wgsl` são os mesmos de `params.rs`.
#[test]
fn constantes_da_sombra_rasante_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "SHADOW_SLOPE_TAN_MAX"), SHADOW_SLOPE_TAN_MAX);
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "SHADOW_NORMAL_OFFSET_MAX_M"), SHADOW_NORMAL_OFFSET_MAX_M);
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "SHADOW_GRAZING_FADE_COS"), SHADOW_GRAZING_FADE_COS);
    // A terminação suave entra no termo do sol e o PCSS usa o gap de plano direcional por centro de texel.
    assert!(SCREEN_SHADER.contains("visibility * cloud_visibility * term_eff * facing"));
    assert!(SCREEN_SHADER.contains("shadow_plane_gap(length(delta)"));
    assert!(SCREEN_SHADER.contains("caster_slope"));
}

/// W63: o passe do CSM grava o bias do caster em `frag_depth` (constante + `slopeScale` do
/// `dFdx/dFdy`), e o `ShadowPass` do WGSL tem o mesmo tamanho do `ShadowPassUniform` do Rust.
#[test]
fn passe_de_sombra_grava_bias_do_caster_em_frag_depth() {
    let (module, _) = validate("shadow", SHADOW_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    // Commit b7fb19e98 adicionou o par com recorte alpha para folhas e copas.
    assert_eq!(
        entries,
        vec![
            ("vs_shadow", ShaderStage::Vertex),
            ("fs_shadow", ShaderStage::Fragment),
            ("vs_shadow_masked", ShaderStage::Vertex),
            ("fs_shadow_masked", ShaderStage::Fragment),
        ],
        "{entries:?}"
    );
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("ShadowPass")).then_some(ty))
        .expect("struct ShadowPass");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("ShadowPass não é struct");
    };
    assert_eq!(*span as usize, std::mem::size_of::<ShadowPassUniform>());
    assert_eq!(*span, 80);
    assert_eq!(members.len(), 2, "mat4x4 + vec4 de bias");
    assert!(SHADOW_SHADER.contains("pass_data.bias.x + pass_data.bias.y * slope"));
    assert!(SHADOW_SHADER.contains("@builtin(frag_depth)"));
    assert!(SHADOW_SHADER.contains("max(abs(dpdx(in.depth)), abs(dpdy(in.depth)))"));
}

/// W63: o gate geométrico (`gn·sol`) esmaece a luz do sol na face vista pelo lado de trás; o mesmo
/// número vale no Rust (`shadow_receiver_cpu::geom_facing`).
#[test]
fn gate_geometrico_da_sombra_bate_com_params_rs() {
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "SHADOW_GEOM_FACING_FADE"), SHADOW_GEOM_FACING_FADE);
    assert!(SCREEN_SHADER.contains("let facing = smoothstep(0.0, SHADOW_GEOM_FACING_FADE, geom_sun_cos)"));
    assert!(SCREEN_SHADER.contains("term_eff * facing"));
    assert!(include_str!("../src/rt/rt_shadow.wgsl").contains("geom_sun_cos > 0.0"));
}

#[test]
fn constantes_do_pcss_contact_hardening_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "SHADOW_PENUMBRA_MIN_TEXELS"), SHADOW_PENUMBRA_MIN_TEXELS);
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "SHADOW_CONTACT_FAST_TEXELS"), SHADOW_CONTACT_FAST_TEXELS);
    assert_eq!(wgsl_const_f32(SCREEN_SHADER, "SHADOW_BLOCKER_DIST_WEIGHT"), SHADOW_BLOCKER_DIST_WEIGHT);
}

// --- Arestas arredondadas (W69) ---------------------------------------------------------------

#[test]
fn edges_parseia_com_um_compute_e_uniform_de_48_bytes() {
    let (module, _) = validate("edges", EDGES_SHADER);
    let entries: Vec<(&str, ShaderStage)> = module.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert_eq!(entries, vec![("cs_edges", ShaderStage::Compute)], "{entries:?}");
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("EdgesParams")).then_some(ty))
        .expect("struct EdgesParams");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("EdgesParams não é struct");
    };
    // 3 × vec4 = 48 B, mesmo tamanho de `EdgesUniform`.
    assert_eq!(*span as usize, std::mem::size_of::<EdgesUniform>());
    assert_eq!(*span, 48);
    assert_eq!(members.len(), 3, "info, depth e size");
}

#[test]
fn constantes_das_arestas_no_wgsl_batem_com_params_rs() {
    assert_eq!(wgsl_const_f32(EDGES_SHADER, "EDGES_RADIUS_MAX_PX"), EDGES_RADIUS_MAX_PX);
    assert_eq!(wgsl_const_f32(EDGES_SHADER, "EDGES_DEPTH_RADIUS_FACTOR"), EDGES_DEPTH_RADIUS_FACTOR);
    assert_eq!(wgsl_const_f32(EDGES_SHADER, "EDGES_DEPTH_RELATIVE_EPS"), EDGES_DEPTH_RELATIVE_EPS);
    assert_eq!(wgsl_const_f32(EDGES_SHADER, "EDGES_NORMAL_MIN_DN"), EDGES_NORMAL_MIN_DN);
    assert_eq!(wgsl_const_f32(EDGES_SHADER, "EDGES_NORMAL_FULL_DN"), EDGES_NORMAL_FULL_DN);
    assert_eq!(wgsl_const_f32(EDGES_SHADER, "EDGES_DEPTH_FADE_START"), EDGES_DEPTH_FADE_START);
    assert_eq!(wgsl_const_f32(EDGES_SHADER, "EDGES_BLEND_STRENGTH"), EDGES_BLEND_STRENGTH);
    assert!(EDGES_SHADER.contains("const EDGES_TAPS: u32 = 8u;"));
    assert!(EDGES_SHADER.contains("const EDGES_LOCAL_SIZE: u32 = 8;"));
    assert_eq!(EDGES_TAPS, EDGES_LOCAL_SIZE);
}

/// W69 rodada 2: a iluminação lê a normal curvada da saída do `EdgesPass` no grupo 1 binding 8, e
/// os dois pontos de entrada (`fs_direct` e `fs_ambient`) realmente a consomem.
#[test]
fn screen_le_a_normal_curvada_do_chanfro_no_grupo_1_binding_8() {
    let (module, info) = validate("screen_lights", SCREEN_LIGHTS_SHADER);
    let binding = module
        .global_variables
        .iter()
        .find_map(|(_, variable)| (variable.name.as_deref() == Some("gbuffer_bent_normal")).then_some(variable.binding))
        .flatten()
        .expect("gbuffer_bent_normal declarado no screen.wgsl");
    assert_eq!((binding.group, binding.binding), (1, 8));
    for entry in ["fs_direct", "fs_ambient"] {
        let index = module.entry_points.iter().position(|e| e.name == entry).expect("ponto de entrada");
        let function_info = info.get_entry_point(index);
        let used = module
            .global_variables
            .iter()
            .filter(|(handle, _)| function_info[*handle] != GlobalUse::empty())
            .any(|(_, variable)| variable.name.as_deref() == Some("gbuffer_bent_normal"));
        assert!(used, "{entry} precisa ler gbuffer_bent_normal (grupo 1 binding 8)");
    }
    // O gate de confiança preserva a normal do GBuffer quando o efeito está desligado.
    assert!(SCREEN_SHADER.contains("if (edges.w > 0.0)"));
    assert!(SCREEN_SHADER.contains("normal = normalize(edges.xyz)"));
}
