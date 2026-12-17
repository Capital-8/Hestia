//! Novos testes de contrato (0.3.0):
//! 1. Validação CPU (Naga) de todos os shaders alterados para eliminar manchas do indireto,
//!    granulação nos reflexos de piso/esquadria e pontos pretos na entrada de luz no piso.
//! 2. Contratos estruturais: filtragem geométrica em espaço de mundo nos filtros de repouso,
//!    acumulação estendida do difuso/especular em repouso, micro-AO guiado pela normal
//!    geométrica e proteção contra inversão de normal sob ângulo rasante no pathtrace.

use render_raster::alpha::ALPHA_SSR_SHADER;
use render_raster::ddgi::DDGI_COMPOSITE_WGSL;
use render_raster::idle_rt::IDLE_RT_WGSL;
use render_raster::pathtrace::PATHTRACE_WGSL;
use render_raster::pipeline::SCREEN_LIGHTS_SHADER;
use render_raster::ssr::SSR_COMPOSITE_SHADER;
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

fn validate(label: &str, source: &str) -> wgpu::naga::Module {
    let module = wgsl::parse_str(source).unwrap_or_else(|e| panic!("{label}: WGSL falhou:\n{}", e.emit_to_string(source)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|e| panic!("{label}: naga falhou:\n{}", e.emit_to_string(source)));
    module
}

#[test]
fn shaders_corrigidos_030_validam_em_naga() {
    let pt = validate("pathtrace", &PATHTRACE_WGSL);
    let scr = validate("screen", SCREEN_LIGHTS_SHADER);
    let ddgi = validate("ddgi_composite", DDGI_COMPOSITE_WGSL);
    let idle = validate("idle_rt", &IDLE_RT_WGSL);
    let ssr = validate("ssr_composite", SSR_COMPOSITE_SHADER);
    let alpha = validate("alpha_ssr", ALPHA_SSR_SHADER);

    let pt_fns: Vec<&str> = pt.functions.iter().filter_map(|(_, f)| f.name.as_deref()).collect();
    let idle_entries: Vec<&str> = idle.entry_points.iter().map(|e| e.name.as_str()).collect();
    let ddgi_entries: Vec<&str> = ddgi.entry_points.iter().map(|e| e.name.as_str()).collect();
    let scr_fns: Vec<&str> = scr.functions.iter().filter_map(|(_, f)| f.name.as_deref()).collect();
    let ssr_fns: Vec<&str> = ssr.functions.iter().filter_map(|(_, f)| f.name.as_deref()).collect();
    let alpha_fns: Vec<&str> = alpha.functions.iter().filter_map(|(_, f)| f.name.as_deref()).collect();

    assert!(pt_fns.contains(&"pt_orient_and_clamp_normal"));
    assert!(pt_fns.contains(&"pt_primary_bias"));
    assert!(scr_fns.contains(&"micro_crevice_ao"));
    assert!(ddgi_entries.contains(&"fs_ddgi_composite"));
    assert!(idle_entries.contains(&"cs_idle_trace"));
    assert!(idle_entries.contains(&"cs_idle_filter"));
    assert!(idle_entries.contains(&"cs_idle_filter_16"));
    assert!(idle_entries.contains(&"cs_idle_spec_filter_1"));
    assert!(idle_entries.contains(&"cs_idle_spec_filter_8"));
    assert!(ssr_fns.contains(&"idle_specular_filtered"));
    assert!(alpha_fns.contains(&"idle_specular_at"));
}

#[test]
fn defeito_1_indireto_em_repouso_acumula_oito_visitas_e_usa_atrous_de_cinco_passos() {
    assert!(
        DDGI_COMPOSITE_WGSL.contains("const IDLE_DIFFUSE_FULL_SAMPLES: f32 = 8.0;"),
        "IDLE_DIFFUSE_FULL_SAMPLES deve exigir 8 visitas completas antes de desligar o DDGI"
    );
    assert!(
        IDLE_RT_WGSL.contains("for (var ri = 0u; ri < 4u; ri = ri + 1u)")
            && IDLE_RT_WGSL.contains("fn cs_idle_filter_16("),
        "prévia em repouso deve distribuir 4 raios estratificados por visita e incluir 5º passo stride=16"
    );
}

#[test]
fn defeito_2_filtro_especular_em_repouso_usa_criterio_geometrico_em_mundo() {
    assert!(
        !IDLE_RT_WGSL.contains("if (abs(t.a - center.a) > dist_tol)"),
        "comparação crua de distância à câmera vazava ou rejeitava planos inclinados; o peso geométrico em mundo deve substituir o corte"
    );
    assert!(
        IDLE_RT_WGSL.contains("let plane = abs(dot(sq.pos - s.pos, s.geom_n));")
            && IDLE_RT_WGSL.contains("fn cs_idle_spec_filter_8("),
        "filtro especular em repouso deve pesar distância ao plano tangente com 4 passos à-trous"
    );
    assert!(
        SSR_COMPOSITE_SHADER.contains("let plane = abs(dot(qw - world, n));"),
        "composição SSR deve filtrar amostra especular por plano tangente e rugosidade"
    );
    assert!(
        ALPHA_SSR_SHADER.contains("idle_specular_at"),
        "vidro em alpha_ssr deve preservar amostragem especular suave em repouso"
    );
}

#[test]
fn defeito_3_normal_map_rasante_e_micro_ao_nao_invertem_para_o_chao() {
    assert!(
        PATHTRACE_WGSL.contains("fn pt_orient_and_clamp_normal(") && PATHTRACE_WGSL.contains("fn pt_primary_bias("),
        "pathtrace deve alinhar e limitar normais mapeadas em ângulo rasante"
    );
    assert!(
        PATHTRACE_WGSL.contains("const PT_RAY_BIAS_M: f32 = 0.0012;"),
        "PT_RAY_BIAS_M literal deve permanecer inalterado"
    );
    assert!(
        SCREEN_LIGHTS_SHADER.contains("micro_crevice_ao(coord, world, geom)"),
        "micro_crevice_ao na tela deve ler a normal geométrica em vez do normal map perturbado"
    );
}
