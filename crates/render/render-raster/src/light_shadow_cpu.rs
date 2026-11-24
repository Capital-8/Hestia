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

use render_core::Bvh;

use crate::params::{RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DEPTH, RT_ORIGIN_OFFSET_PER_DIST, RT_T_MIN_BASE_M, RT_T_MIN_PER_DEPTH};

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
}
