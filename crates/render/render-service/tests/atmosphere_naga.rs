//! W20a — validação na CPU (naga) dos shaders alterados pela ligação da atmosfera e do contrato
//! que a sombra de nuvem usa no `fs_direct`. Sem GPU: o portão de CPU roda este teste.

use render_raster::pipeline::SCREEN_LIGHTS_SHADER;
use render_service::atmosphere_link::{
    FOG_COMPOSE_WGSL, HDR_F16_MAX_LITERAL, IRRADIANCE_WGSL, SKY_COMPOSE_WGSL, SKY_IRRADIANCE_TO_WORKING, SKY_IRRADIANCE_TO_WORKING_LITERAL,
    SKY_RADIANCE_TO_WORKING,
};
use wgpu::naga::valid::{Capabilities, GlobalUse, ModuleInfo, ValidationFlags, Validator};
use wgpu::naga::{front::wgsl, Module, ShaderStage, TypeInner};

fn validate(name: &str, source: &str) -> (Module, ModuleInfo) {
    let module = wgsl::parse_str(source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)));
    (module, info)
}

#[test]
fn shaders_novos_parseiam_e_tem_os_pontos_de_entrada() {
    let (sky, _) = validate("atmosphere_sky_compose", SKY_COMPOSE_WGSL);
    let entries: Vec<(&str, ShaderStage)> = sky.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert!(entries.contains(&("vs_fullscreen", ShaderStage::Vertex)), "{entries:?}");
    assert!(entries.contains(&("fs_sky_compose", ShaderStage::Fragment)), "{entries:?}");

    let (fog, _) = validate("atmosphere_fog_compose", FOG_COMPOSE_WGSL);
    let entries: Vec<(&str, ShaderStage)> = fog.entry_points.iter().map(|entry| (entry.name.as_str(), entry.stage)).collect();
    assert!(entries.contains(&("fs_fog_compose", ShaderStage::Fragment)), "{entries:?}");

    let (irradiance, _) = validate("atmosphere_irradiance", IRRADIANCE_WGSL);
    assert_eq!(irradiance.entry_points.len(), 1);
    assert_eq!(irradiance.entry_points[0].name, "cs_scale_irradiance");
    assert_eq!(irradiance.entry_points[0].stage, ShaderStage::Compute);
}

/// W25a: a composição do céu precisa da view-projection inversa e da câmera para amostrar as nuvens
/// por direção; W28-N4 acrescenta o `vec4` do vento (`cloud_shift`) e W41 o fade de abertura
/// (`cloud_fade`). O uniforme passa de 16 B (escala) para 96 B, 112 B (mat4 + 3 vec4) e agora
/// 144 B (mat4 + 5 vec4). Névoa e irradiância continuam com 16 B.
#[test]
fn uniforme_da_composicao_tem_o_tamanho_do_seu_shader() {
    let (module, _) = validate("atmosphere_sky_compose", SKY_COMPOSE_WGSL);
    let ty = module
        .types
        .iter()
        .find_map(|(_, ty)| (ty.name.as_deref() == Some("ComposeFrame")).then_some(ty))
        .expect("atmosphere_sky_compose: ComposeFrame ausente");
    let TypeInner::Struct { members, span } = &ty.inner else {
        panic!("atmosphere_sky_compose: uniforme do compose não é struct");
    };
    assert_eq!(*span as usize, 144);
    assert_eq!(*span as usize, std::mem::size_of::<[[f32; 4]; 4]>() + 80);
    assert_eq!(members.len(), 6, "inv_view_proj, camera_pos, params, cloud_shift, cloud_live e cloud_fade");
    assert!(SKY_COMPOSE_WGSL.contains("fn cloud_uv"), "reprojeção do vento ausente");
    assert!(
        SKY_COMPOSE_WGSL.contains("const CLOUD_REPROJECT_MAX_TAN: f32 = 5.6712815;"),
        "tan 80° da reprojeção ausente"
    );
    for (name, source) in [("atmosphere_fog_compose", FOG_COMPOSE_WGSL), ("atmosphere_irradiance", IRRADIANCE_WGSL)] {
        let (module, _) = validate(name, source);
        let ty = module
            .types
            .iter()
            .find_map(|(_, ty)| (ty.name.as_deref() == Some("ComposeFrame") || ty.name.as_deref() == Some("ScaleFrame")).then_some(ty))
            .unwrap_or_else(|| panic!("{name}: struct do uniforme ausente"));
        let TypeInner::Struct { members, span } = &ty.inner else {
            panic!("{name}: uniforme do compose não é struct");
        };
        assert_eq!(*span as usize, 16, "{name}");
        assert_eq!(members.len(), 1, "{name}");
    }
}

/// W25a: o `screen.wgsl` amostra o mapa 2D da sombra de nuvem pela posição do pixel (com filtro
/// bilinear manual), e a extensão literal bate com `render_raster::params`.
#[test]
fn sombra_de_nuvem_e_um_mapa_2d_amostrado_pela_posicao() {
    let extent = render_raster::params::CLOUD_SHADOW_EXTENT_M;
    assert_eq!(extent, 4000.0);
    assert!(SCREEN_LIGHTS_SHADER.contains("fn cloud_shadow_vis"), "amostragem por posição ausente");
    assert!(SCREEN_LIGHTS_SHADER.contains("let cloud_visibility = cloud_shadow_vis(world);"));
    assert!(SCREEN_LIGHTS_SHADER.contains("const CLOUD_SHADOW_EXTENT_M: f32 = 4000.0;"));
    assert!(
        !SCREEN_LIGHTS_SHADER.contains("cloud_shadow, vec2<i32>(0, 0), 0).r"),
        "escalar 1×1 ainda na cena"
    );
}

#[test]
fn constantes_da_composicao_batem_com_o_rust() {
    assert_eq!(HDR_F16_MAX_LITERAL, 65_504.0);
    assert_eq!(SKY_RADIANCE_TO_WORKING, 7.5e-5);
    assert!((SKY_IRRADIANCE_TO_WORKING - SKY_IRRADIANCE_TO_WORKING_LITERAL).abs() <= 5e-12);
    for (name, source) in [("atmosphere_sky_compose", SKY_COMPOSE_WGSL), ("atmosphere_fog_compose", FOG_COMPOSE_WGSL)] {
        let line = source
            .lines()
            .find(|line| line.starts_with("const HDR_F16_MAX: f32 = "))
            .unwrap_or_else(|| panic!("{name}: HDR_F16_MAX ausente"));
        let value: f32 = line["const HDR_F16_MAX: f32 = ".len()..].trim_end_matches(';').parse().expect("literal f32");
        assert_eq!(value, HDR_F16_MAX_LITERAL, "{name}");
    }
}

/// Grupos usados de fato por um ponto de entrada.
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
fn fs_direct_le_a_sombra_de_nuvem_no_grupo_2_sem_grupo_novo() {
    let (module, info) = validate("screen_lights", SCREEN_LIGHTS_SHADER);
    assert_eq!(used_groups(&module, &info, "fs_direct"), vec![0, 1, 2, 3], "nenhum grupo novo");
    let binding = module
        .global_variables
        .iter()
        .filter_map(|(_, variable)| variable.binding)
        .find(|binding| binding.group == 2 && binding.binding == 5)
        .expect("binding 5 (sombra de nuvem) no grupo 2");
    assert_eq!((binding.group, binding.binding), (2, 5));
    assert!(SCREEN_LIGHTS_SHADER.contains("cloud_shadow"), "o shader precisa ler a textura da sombra");
    assert!(SCREEN_LIGHTS_SHADER.contains("cloud_visibility"), "o termo solar direto precisa da sombra");
}
