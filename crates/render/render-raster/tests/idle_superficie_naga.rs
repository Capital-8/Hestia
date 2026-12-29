//! Prévia parada: a indireta é resolvida para a superfície que cada pixel mostra no quadro (com jitter do TAA),
//! e peças mais finas que a grade traçam a própria amostra só depois que a coleta fecha.

use render_raster::idle_rt::{idle_rt_cells, idle_rt_guide_bytes, IDLE_RT_FILL_RECORD_WORDS, IDLE_RT_WGSL};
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
fn guia_e_memoria_esparsa_do_traco_cabem_em_qhd() {
    let (cw, ch) = idle_rt_cells(1280, 720);
    assert_eq!(IDLE_RT_FILL_RECORD_WORDS, 13);
    // Commit 7372ad08d: 1 registro a cada 2 pixels (`IDLE_FILL_PIXELS_PER_RECORD = 2u`).
    assert!(IDLE_RT_WGSL.contains("const IDLE_FILL_PIXELS_PER_RECORD: u32 = 2u;"));
    assert_eq!(
        idle_rt_guide_bytes(1280, 720),
        (1280 * 720 * 4 + u64::from(cw) * u64::from(ch) * 2 + (1280 * 720 / 2) * 13) * 4
    );
    // 11 palavras por pixel: ~161,1 MiB em QHD (antes eram 22 palavras, ~324 MiB).
    assert!(idle_rt_guide_bytes(2560, 1440) < 170 * 1024 * 1024);
}

#[test]
fn traco_proprio_para_quando_converge() {
    assert!(IDLE_RT_WGSL.contains("const IDLE_FILL_CONVERGED: u32 = 16u;"));
    assert!(IDLE_RT_WGSL.contains("if (n >= IDLE_FILL_CONVERGED) {\n            return out;"));
}

#[test]
fn registro_esparso_so_o_dono_escreve() {
    assert!(IDLE_RT_WGSL.contains("fn idle_fill_find("));
    assert!(IDLE_RT_WGSL.contains("if (rec == IDLE_FILL_NONE) {\n        return out;"));
}
