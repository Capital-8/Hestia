//! Filtro à-trous guiado por profundidade, normal e luminância normalizada pela variância (SVGF),
//! espelho em CPU de `shaders/denoise_atrous.wgsl`.
//!
//! Cada iteração usa o kernel B3 separável de 5 taps (`1/16, 1/4, 3/8, 1/4, 1/16`) com passo
//! `2^i`: 1, 2, 4, 8, 16 nas 5 iterações. Os pesos de borda são multiplicados ao kernel; uma normal
//! ortogonal (parede × piso) zera o peso e preserva o canto. Qualquer mudança de número aqui exige
//! a mesma mudança no WGSL.

use crate::denoise::{temporal::luminance, GiDenoisePlan};

/// Kernel B3 de 5 taps (soma 1).
pub const B3_KERNEL: [f32; 5] = [1.0 / 16.0, 1.0 / 4.0, 3.0 / 8.0, 1.0 / 4.0, 1.0 / 16.0];

/// Guias por pixel do à-trous (mesmo tamanho da imagem).
pub struct AtrousGuide<'a> {
    /// Profundidade linear (m) por pixel.
    pub depth: &'a [f32],
    /// Normal de mundo (unitária) por pixel.
    pub normal: &'a [[f32; 3]],
    /// Variância RGB estimada pelo temporal, por pixel.
    pub variance: &'a [[f32; 3]],
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Amostra de um pixel para o cálculo do peso de borda.
#[derive(Clone, Copy)]
struct EdgeSample {
    luma: f32,
    depth: f32,
    normal: [f32; 3],
}

/// Pesos da iteração para um par de pixels: `w_depth · w_normal · w_luma` (o kernel entra fora).
fn edge_weight(plan: &GiDenoisePlan, p: EdgeSample, q: EdgeSample, variance_p: f32) -> f32 {
    let depth_scale = (plan.sigma_depth_rel * p.depth.abs()).max(1.0e-3);
    let depth = (-(q.depth - p.depth).abs() / depth_scale).exp();
    let normal = dot(p.normal, q.normal).clamp(0.0, 1.0).powf(plan.normal_power);
    let sigma = variance_p.max(0.0).sqrt();
    let luma = (-(q.luma - p.luma).abs() / (plan.sigma_luma * sigma + plan.variance_floor)).exp();
    depth * normal * luma
}

/// Filtra `color` (RGB, `width × height`) com as guias. Devolve a imagem filtrada.
#[must_use]
pub fn atrous_filter(color: &[[f32; 3]], guide: &AtrousGuide<'_>, width: usize, height: usize, plan: &GiDenoisePlan) -> Vec<[f32; 3]> {
    assert_eq!(color.len(), width * height, "atrous: cor com tamanho errado");
    assert_eq!(guide.depth.len(), width * height, "atrous: profundidade com tamanho errado");
    assert_eq!(guide.normal.len(), width * height, "atrous: normal com tamanho errado");
    assert_eq!(guide.variance.len(), width * height, "atrous: variância com tamanho errado");
    let mut src = color.to_vec();
    let mut dst = vec![[0.0_f32; 3]; width * height];
    let clamp = |value: i32, limit: usize| value.clamp(0, limit as i32 - 1) as usize;
    for iteration in 0..plan.atrous_iterations {
        let step = 1_i32 << iteration;
        for y in 0..height {
            for x in 0..width {
                let p = y * width + x;
                let center = EdgeSample {
                    luma: luminance(src[p]),
                    depth: guide.depth[p],
                    normal: guide.normal[p],
                };
                let variance_p = luminance(guide.variance[p]);
                let mut sum = [0.0_f32; 3];
                let mut weight_sum = 0.0_f32;
                for ky in -2_i32..=2 {
                    let qy = clamp(y as i32 + ky * step, height);
                    for kx in -2_i32..=2 {
                        let qx = clamp(x as i32 + kx * step, width);
                        let q = qy * width + qx;
                        let kernel = B3_KERNEL[(kx + 2) as usize] * B3_KERNEL[(ky + 2) as usize];
                        let neighbor = EdgeSample {
                            luma: luminance(src[q]),
                            depth: guide.depth[q],
                            normal: guide.normal[q],
                        };
                        let weight = kernel * edge_weight(plan, center, neighbor, variance_p);
                        sum = [0, 1, 2].map(|k| sum[k] + weight * src[q][k]);
                        weight_sum += weight;
                    }
                }
                dst[p] = if weight_sum > 0.0 { [0, 1, 2].map(|k| sum[k] / weight_sum) } else { src[p] };
            }
        }
        std::mem::swap(&mut src, &mut dst);
    }
    src
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::denoise::GiDenoisePlan;

    const SIDE: usize = 16;
    const BORDER: usize = 8;

    struct CornerScene {
        color: Vec<[f32; 3]>,
        depth: Vec<f32>,
        normal: Vec<[f32; 3]>,
        variance: Vec<[f32; 3]>,
    }

    /// Cena de canto: parede (normal +X, 2 m, irradiância 1,0) e piso (normal +Y, 5 m, 0,2).
    fn corner() -> CornerScene {
        let mut color = vec![[0.0_f32; 3]; SIDE * SIDE];
        let mut depth = vec![0.0_f32; SIDE * SIDE];
        let mut normal = vec![[0.0_f32; 3]; SIDE * SIDE];
        let variance = vec![[1.0e-4_f32; 3]; SIDE * SIDE];
        for y in 0..SIDE {
            for x in 0..SIDE {
                let index = y * SIDE + x;
                if x < BORDER {
                    color[index] = [1.0; 3];
                    depth[index] = 2.0;
                    normal[index] = [1.0, 0.0, 0.0];
                } else {
                    color[index] = [0.2; 3];
                    depth[index] = 5.0;
                    normal[index] = [0.0, 1.0, 0.0];
                }
            }
        }
        CornerScene {
            color,
            depth,
            normal,
            variance,
        }
    }

    #[test]
    fn kernel_b3_soma_um() {
        // 1/16 + 1/4 + 3/8 + 1/4 + 1/16 = (1 + 4 + 6 + 4 + 1)/16 = 16/16 = 1.
        assert!((B3_KERNEL.iter().sum::<f32>() - 1.0).abs() < 1e-6);
        assert_eq!(B3_KERNEL, [0.0625, 0.25, 0.375, 0.25, 0.0625]);
    }

    #[test]
    fn borda_de_canto_preserva_normal_e_profundidade() {
        // Normal ortogonal (dot = 0) zera o peso cruzado; cada lado fica exatamente com a sua
        // irradiância mesmo depois das 5 iterações (passos 1, 2, 4, 8, 16).
        let scene = corner();
        let guide = AtrousGuide {
            depth: &scene.depth,
            normal: &scene.normal,
            variance: &scene.variance,
        };
        let filtered = atrous_filter(&scene.color, &guide, SIDE, SIDE, &GiDenoisePlan::high());
        for y in 0..SIDE {
            assert!(
                (filtered[y * SIDE + BORDER - 1][0] - 1.0).abs() < 1e-6,
                "parede y={y}: {}",
                filtered[y * SIDE + BORDER - 1][0]
            );
            assert!(
                (filtered[y * SIDE + BORDER][0] - 0.2).abs() < 1e-6,
                "piso y={y}: {}",
                filtered[y * SIDE + BORDER][0]
            );
        }
    }

    #[test]
    fn campo_constante_nao_muda() {
        let color = vec![[0.4_f32; 3]; SIDE * SIDE];
        let depth = vec![3.0_f32; SIDE * SIDE];
        let normal = vec![[0.0_f32, 0.0, 1.0]; SIDE * SIDE];
        let variance = vec![[1.0e-4_f32; 3]; SIDE * SIDE];
        let guide = AtrousGuide {
            depth: &depth,
            normal: &normal,
            variance: &variance,
        };
        let filtered = atrous_filter(&color, &guide, SIDE, SIDE, &GiDenoisePlan::high());
        for value in filtered {
            assert!((value[0] - 0.4).abs() < 1e-6, "campo constante virou {}", value[0]);
        }
    }
}
