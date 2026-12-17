//! Prévia parada: a indireta é resolvida para a superfície que cada pixel mostra no quadro (com jitter do TAA),
//! e peças mais finas que a grade traçam a própria amostra só depois que a coleta fecha.

use render_raster::idle_rt::{idle_rt_cells, idle_rt_guide_bytes, IDLE_RT_WGSL};
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

#[test]
fn resolve_por_superficie_valida_em_naga_sem_float16() {
    let module = wgsl::parse_str(&IDLE_RT_WGSL).expect("WGSL do repouso");
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .expect("naga sem capacidades extras");
    assert!(module.entry_points.iter().any(|e| e.name == "cs_idle_surface_resolve"));
}

#[test]
fn media_so_entre_visitas_da_mesma_superficie() {
    assert!(IDLE_RT_WGSL.contains("fn idle_same_surface("));
    assert!(IDLE_RT_WGSL.contains("if (opaque.w > 0.0 && idle_same_surface(here, owner))"));
    assert!(IDLE_RT_WGSL.contains("idle_cell_owner("));
}

#[test]
fn traco_proprio_so_com_a_coleta_fechada() {
    assert!(IDLE_RT_WGSL.contains("let can_fill = pt.tile.z != 0u;"));
    assert!(IDLE_RT_WGSL.contains("let fill = can_fill && w_sum < IDLE_COVER_MIN_WEIGHT;"));
}

#[test]
fn guia_tem_quatro_palavras_por_pixel_e_duas_por_celula() {
    let (cw, ch) = idle_rt_cells(1280, 720);
    assert_eq!(idle_rt_guide_bytes(1280, 720), (1280 * 720 * 4 + u64::from(cw) * u64::from(ch) * 2) * 4);
}
