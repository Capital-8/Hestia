//! Referência em CPU da sombra das luzes pontual e spot (W19a/F4.3-estendido).
//!
//! Espelha a decisão do compute `light_shadow_main` (`rt/rt_light_shadow.wgsl`) com
//! [`render_core::Bvh::intersect`] como oráculo: um raio any-hit da superfície até a posição da luz,
//! com a origem deslocada pela normal geométrica pelos mesmos `RT_ORIGIN_OFFSET_*` da sombra do Sol.
//! Devolve `1.0` (sem oclusão) ou `0.0` (bloqueado) — a penumbra por amostras do WGSL fica desligada
//! por padrão (`RT_LIGHT_SHADOW_PENUMBRA_SAMPLES = 1`).
//!
//! A parede **atrás** da luz não conta: o raio para em `distância − t_min` (o segmento não chega a
//! atravessar a luz). O ponto exatamente na superfície da parede, com o desvio da normal para o lado
//! da luz, não se auto-intersecta.
//!
//! Módulo puro (sem GPU, rede ou aleatoriedade): o mesmo caso sempre devolve o mesmo valor.

use render_core::{Bvh, Tier};

use crate::params::{
    RT_LIGHT_SHADOW_CAPTURE_SAMPLES, RT_LIGHT_SHADOW_PENUMBRA_SAMPLES, RT_LIGHT_SHADOW_PREVIEW_SAMPLES, RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DEPTH,
    RT_ORIGIN_OFFSET_PER_DIST, RT_T_MIN_BASE_M, RT_T_MIN_PER_DEPTH,
};

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn length(v: [f32; 3]) -> f32 {
    dot(v, v).sqrt()
}

/// Visibilidade (0 ou 1) de uma luz pontual/spot vista do ponto `surface` da cena.
///
/// `geom_normal` é a normal geométrica (a mesma do GBuffer) e `z_view` a profundidade linear
/// positiva da câmera (só entra no desvio e no `t_min`, como no WGSL). `light` é a posição de mundo
/// da luz. Sem oclusão no BVH devolve `1.0`.
#[must_use]
pub fn light_visibility(bvh: &Bvh, positions: &[[f32; 3]], indices: &[u32], surface: [f32; 3], geom_normal: [f32; 3], light: [f32; 3], z_view: f32) -> f32 {
    let to_light = [light[0] - surface[0], light[1] - surface[1], light[2] - surface[2]];
    let dist = length(to_light);
    if !dist.is_finite() || dist <= 0.0 {
        return 1.0;
    }
    let dir = [to_light[0] / dist, to_light[1] / dist, to_light[2] / dist];
    // Sem N·L a luz não contribui; o shader também não lança o raio.
    if dot(geom_normal, dir) <= 0.0 {
        return 1.0;
    }
    let offset = RT_ORIGIN_OFFSET_BASE_M + length(surface) * RT_ORIGIN_OFFSET_PER_DIST + z_view.abs() * RT_ORIGIN_OFFSET_PER_DEPTH;
    let origin = [
        surface[0] + geom_normal[0] * offset,
        surface[1] + geom_normal[1] * offset,
        surface[2] + geom_normal[2] * offset,
    ];
    let t_min = RT_T_MIN_BASE_M + z_view.abs() * RT_T_MIN_PER_DEPTH;
    let limit = dist - t_min;
    if limit <= 0.0 {
        return 1.0;
    }
    if bvh.intersect(positions, indices, origin, dir, limit).is_some() {
        0.0
    } else {
        1.0
    }
}

/// Quantidade de amostras sobre o disco emissor por pixel de cada luz com sombra.
#[must_use]
pub const fn light_shadow_samples_for(tier: Tier, still: bool) -> u32 {
    if still {
        return RT_LIGHT_SHADOW_CAPTURE_SAMPLES;
    }
    match tier {
        Tier::Draft => RT_LIGHT_SHADOW_PENUMBRA_SAMPLES,
        Tier::Medium | Tier::High => RT_LIGHT_SHADOW_PREVIEW_SAMPLES,
        Tier::Ultra | Tier::Capture => 4,
    }
}

/// Raio do filtro bilateral (0 = desligado, 1 = 3×3, 2 = 5×5) aplicado à máscara no `fs_direct`.
#[must_use]
pub const fn light_shadow_filter_radius(samples: u32, still: bool, taa_on: bool) -> u32 {
    if still {
        return 0;
    }
    if samples <= 1 {
        if taa_on {
            2
        } else {
            0
        }
    } else {
        1
    }
}

/// Raio efetivo do disco emissor limitado a 45 % da distância até o receptor (sem artefato dentro da lâmpada).
#[must_use]
pub fn effective_emitter_radius_m(base_radius_m: f32, dist_m: f32) -> f32 {
    if !base_radius_m.is_finite() || !dist_m.is_finite() {
        return 0.0;
    }
    base_radius_m.max(0.0).min(dist_m.max(0.0) * 0.45)
}

/// Largura física da penumbra (m) de uma luminária esférica/disco:
/// `r · d_occ_ao_receptor / d_luz_ao_oclusor`, zero no contato e crescente ao afastar o oclusor.
#[must_use]
pub fn light_penumbra_width_m(emitter_radius_m: f32, dist_light_m: f32, dist_blocker_to_light_m: f32) -> f32 {
    if !emitter_radius_m.is_finite() || !dist_light_m.is_finite() || !dist_blocker_to_light_m.is_finite() {
        return 0.0;
    }
    let gap = (dist_light_m - dist_blocker_to_light_m).max(0.0);
    let denom = dist_blocker_to_light_m.max(1e-4);
    emitter_radius_m.max(0.0) * (gap / denom)
}

/// `true` quando o pixel está fora do alcance ou fora do cone externo do spot (pula traço BVH).
#[must_use]
pub fn light_pixel_culled(dist_m: f32, range_m: f32, is_spot: bool, cos_angle: f32, cos_outer: f32) -> bool {
    if !dist_m.is_finite() || !range_m.is_finite() || dist_m <= 0.0 || range_m <= 0.0 || dist_m >= range_m {
        return true;
    }
    is_spot && cos_angle <= cos_outer
}

/// Peso bilateral edge-preserving no `fs_direct::light_shadow_visibility`.
#[must_use]
pub fn bilateral_shadow_weight(plane_dist_m: f32, z_view: f32, normal_dot: f32, dx: i32, dy: i32, radius: i32) -> f32 {
    if radius <= 0 {
        return 0.0;
    }
    let plane_tolerance = 0.01 + 0.004 * z_view.max(0.0);
    let w_plane = (-plane_dist_m.abs() / plane_tolerance).exp();
    let w_normal = normal_dot.clamp(0.0, 1.0).powi(16);
    let inv_sigma2 = if radius > 1 { 1.0 / 4.5 } else { 1.0 / 1.8 };
    let d2 = (dx * dx + dy * dy) as f32;
    let w_space = (-d2 * inv_sigma2).exp();
    w_plane * w_normal * w_space
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Parede no plano `x = 0`, 4 × 4 m, dois triângulos.
    fn parede_em_x0() -> (Vec<[f32; 3]>, Vec<u32>) {
        let positions = vec![[0.0, -2.0, -2.0], [0.0, 2.0, -2.0], [0.0, 2.0, 2.0], [0.0, -2.0, 2.0]];
        (positions, vec![0, 1, 2, 0, 2, 3])
    }

    #[test]
    fn caso_literal_parede_entre_a_luz_e_o_ponto_bloqueia() {
        let (positions, indices) = parede_em_x0();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
        // Ponto à esquerda da parede, luz à direita a 3 m; normal do ponto para a luz (+X).
        let visible = light_visibility(&bvh, &positions, &indices, [-1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0], 1.0);
        assert_eq!(visible, 0.0);
    }

    #[test]
    fn caso_literal_sem_parede_entre_os_dois_ve() {
        let (positions, indices) = parede_em_x0();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
        // Mesmo lado da parede: nada entre o ponto e a luz.
        let visible = light_visibility(&bvh, &positions, &indices, [1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0], 1.0);
        assert_eq!(visible, 1.0);
    }

    #[test]
    fn caso_literal_parede_atras_da_luz_nao_bloqueia() {
        let (positions, indices) = parede_em_x0();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
        // Ponto e luz à esquerda; a parede (x = 0) está além da luz (x = 2).
        let visible = light_visibility(&bvh, &positions, &indices, [-1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [-0.5, 0.0, 0.0], 1.0);
        assert_eq!(visible, 1.0);
    }

    #[test]
    fn caso_literal_ponto_na_parede_com_desvio_nao_se_auto_bloqueia() {
        let (positions, indices) = parede_em_x0();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
        // Ponto exatamente em x = 0 com a normal para o lado da luz (luz em +X).
        let visible = light_visibility(&bvh, &positions, &indices, [0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0], 1.0);
        assert_eq!(visible, 1.0);
    }

    #[test]
    fn penumbra_da_luz_cresce_com_distancia_ao_oclusor() {
        let r = effective_emitter_radius_m(0.08, 3.0);
        assert!((r - 0.08).abs() < 1e-6);
        assert!((effective_emitter_radius_m(0.08, 0.10) - 0.045).abs() < 1e-6);

        let no_contato = light_penumbra_width_m(r, 3.0, 3.0);
        let perto = light_penumbra_width_m(r, 3.0, 2.5);
        let longe = light_penumbra_width_m(r, 3.0, 1.0);
        assert!(no_contato.abs() < 1e-6);
        assert!(no_contato < perto && perto < longe);
    }

    #[test]
    fn culling_descarta_fora_do_alcance_e_fora_do_cone() {
        assert!(light_pixel_culled(6.0, 5.0, false, 1.0, 0.5));
        assert!(!light_pixel_culled(3.0, 5.0, false, 0.0, 0.5));
        assert!(light_pixel_culled(3.0, 5.0, true, 0.4, 0.5));
        assert!(!light_pixel_culled(3.0, 5.0, true, 0.8, 0.5));
    }

    #[test]
    fn peso_bilateral_preserva_quinas_e_degraus() {
        let centro = bilateral_shadow_weight(0.0, 2.0, 1.0, 0, 0, 1);
        let vizinho_plano = bilateral_shadow_weight(0.002, 2.0, 1.0, 1, 0, 1);
        let degrau = bilateral_shadow_weight(0.5, 2.0, 1.0, 1, 0, 1);
        let quina = bilateral_shadow_weight(0.0, 2.0, 0.0, 1, 0, 1);
        assert!((centro - 1.0).abs() < 1e-6);
        assert!(vizinho_plano > 0.4);
        assert!(degrau < 1e-4);
        assert!(quina < 1e-4);
    }

    #[test]
    fn amostras_e_filtro_seguem_tier_e_captura() {
        assert_eq!(light_shadow_samples_for(Tier::Draft, false), 1);
        assert_eq!(light_shadow_samples_for(Tier::Medium, false), RT_LIGHT_SHADOW_PREVIEW_SAMPLES);
        assert_eq!(light_shadow_samples_for(Tier::High, false), RT_LIGHT_SHADOW_PREVIEW_SAMPLES);
        assert_eq!(light_shadow_samples_for(Tier::Medium, true), RT_LIGHT_SHADOW_CAPTURE_SAMPLES);
        assert_eq!(light_shadow_filter_radius(8, true, false), 0);
        assert_eq!(light_shadow_filter_radius(1, false, true), 2);
        assert_eq!(light_shadow_filter_radius(2, false, true), 1);
    }
}
