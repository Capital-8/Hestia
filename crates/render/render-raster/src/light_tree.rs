//! Árvore binária de luzes por importância (`G-render-captura`).
//!
//! Substitui a varredura linear/uniforme por amostragem estocástica em `O(log N)` guiada por
//! potência (`Φ`), distância à caixa envolvente e alinhamento com a normal da superfície e cone
//! de emissão (avaliação conservadora para manter a estimativa **não enviesada**).
//!
//! ## Formato em GPU (`GpuLightTreeNode`, 64 B, `std430`)
//!
//! | offset | campo | conteúdo |
//! |---:|---|---|
//! | 0 | `bounds_min_power` | `xyz` min da AABB (expandida pelo raio para luzes de área); `w` potência/fluxo total `Φ >= 0` |
//! | 16 | `bounds_max_cose` | `xyz` max da AABB; `w` `cos(θ_e)` da abertura efetiva de emissão (`-1` = isotrópica) |
//! | 32 | `axis_coso` | `xyz` eixo médio unitário de emissão; `w` `cos(θ_o)` do cone dos eixos (`-1` = omnidirecional) |
//! | 48 | `meta` | `x` filho esquerdo (ou índice da luz se folha); `y` filho direito (ou tipo `0`=ponto/spot, `1`=área); `z` `1` se folha / `0` se interno; `w` total de luzes na subárvore |

use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};

use crate::area_lights::{GpuAreaLight, AREA_LIGHT_SHAPE_DISC};
use crate::lights::{GpuLight, LIGHT_FLAG_SPOT};

/// Tamanho de cada nó da árvore na GPU (4 × `vec4`, alinhado à linha de cache).
pub const GPU_LIGHT_TREE_NODE_BYTES: usize = 64;
/// Limite de luzes pontuais/spot aceitas pelo traceador de caminhos.
pub const PT_MAX_POINT_LIGHTS: u32 = 512;
/// Limite de luzes de área aceitas pelo traceador de caminhos.
pub const PT_MAX_AREA_LIGHTS: u32 = 128;
/// Limite mínimo de luzes para ativar a árvore no traceador (abaixo disso o laço direto é mais rápido).
pub const LIGHT_TREE_MIN_LIGHTS: usize = 12;

/// Tipo de luz armazenado na folha (`meta.y`).
pub const LIGHT_TREE_KIND_POINT_SPOT: u32 = 0;
pub const LIGHT_TREE_KIND_AREA: u32 = 1;

/// Nó binário da árvore de luzes: espelho exato de `GpuLightTreeNode` no WGSL (64 B).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GpuLightTreeNode {
    /// `xyz` = AABB min; `w` = soma de potência/fluxo (`Φ`).
    pub bounds_min_power: [f32; 4],
    /// `xyz` = AABB max; `w` = `cos(θ_e)` (abertura de emissão; `-1` = omnidirecional).
    pub bounds_max_cose: [f32; 4],
    /// `xyz` = eixo médio unitário de emissão; `w` = `cos(θ_o)` (abertura do cone de eixos; `-1` = qualquer).
    pub axis_coso: [f32; 4],
    /// `x` = filho esquerdo ou índice da luz; `y` = filho direito ou tipo (`0`/`1`);
    /// `z` = flag folha (`1`) / interno (`0`); `w` = contagem de luzes na subárvore.
    pub meta: [u32; 4],
}

const _: () = assert!(std::mem::size_of::<GpuLightTreeNode>() == GPU_LIGHT_TREE_NODE_BYTES);

impl GpuLightTreeNode {
    /// Nó neutro para buffer vazio (garante binding válido em cenas sem luzes).
    #[must_use]
    pub const fn empty() -> Self {
        Self {
            bounds_min_power: [0.0; 4],
            bounds_max_cose: [0.0; 4],
            axis_coso: [0.0, 0.0, -1.0, -1.0],
            meta: [0; 4],
        }
    }
}

/// Folha intermediária usada durante a construção SAOH/mediana espacial da árvore.
#[derive(Debug, Clone, Copy)]
struct BuildEntry {
    min: [f32; 3],
    max: [f32; 3],
    center: [f32; 3],
    power: f32,
    axis: [f32; 3],
    theta_o: f32,
    theta_e: f32,
    light_index: u32,
    kind: u32,
}

#[inline]
fn luma(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0].max(0.0) + 0.7152 * rgb[1].max(0.0) + 0.0722 * rgb[2].max(0.0)
}

#[inline]
fn vec_len(v: [f32; 3]) -> f32 {
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}

#[inline]
fn vec_norm(v: [f32; 3], fallback: [f32; 3]) -> [f32; 3] {
    let l = vec_len(v);
    if l > 1e-6 && l.is_finite() {
        [v[0] / l, v[1] / l, v[2] / l]
    } else {
        fallback
    }
}

#[inline]
fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn union_min(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2])]
}

#[inline]
fn union_max(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0].max(b[0]), a[1].max(b[1]), a[2].max(b[2])]
}

/// Cone de orientação de um filho e a potência que ele pesa na união.
struct Cone {
    axis: [f32; 3],
    theta_o: f32,
    theta_e: f32,
    power: f32,
}

/// Combina dois cones de orientação em `(eixo, theta_o, theta_e)`.
fn merge_cones(a: Cone, b: Cone) -> ([f32; 3], f32, f32) {
    let Cone {
        axis: a_axis,
        theta_o: a_to,
        theta_e: a_te,
        power: a_pow,
    } = a;
    let Cone {
        axis: b_axis,
        theta_o: b_to,
        theta_e: b_te,
        power: b_pow,
    } = b;
    let te = a_te.max(b_te).min(PI);
    let wa = a_pow.max(1e-6);
    let wb = b_pow.max(1e-6);
    // Se qualquer filho é omnidirecional, o pai também é.
    if a_to >= PI - 1e-4 || b_to >= PI - 1e-4 {
        return ([0.0, 0.0, -1.0], PI, PI);
    }
    let avg = [
        a_axis[0] * wa + b_axis[0] * wb,
        a_axis[1] * wa + b_axis[1] * wb,
        a_axis[2] * wa + b_axis[2] * wb,
    ];
    let axis = vec_norm(avg, a_axis);
    let ang_a = dot3(axis, a_axis).clamp(-1.0, 1.0).acos() + a_to;
    let ang_b = dot3(axis, b_axis).clamp(-1.0, 1.0).acos() + b_to;
    let theta_o = ang_a.max(ang_b).min(PI);
    (axis, theta_o, te)
}

/// Estima a potência escalar `Φ` de uma luz pontual/spot empacotada.
#[must_use]
pub fn point_light_power(l: &GpuLight) -> f32 {
    let intensity = l.color_int[3].max(0.0);
    if !intensity.is_finite() || intensity <= 0.0 {
        return 0.0;
    }
    let color_w = luma([l.color_int[0], l.color_int[1], l.color_int[2]]).max(1e-4);
    let solid_angle = if (l.info[0] & LIGHT_FLAG_SPOT) != 0 {
        let cos_outer = l.dir_cone[3].clamp(-1.0, 1.0);
        let cos_inner = f32::from_bits(l.info[2]).clamp(-1.0, 1.0);
        let cos_eff = 0.5 * (cos_outer + cos_inner.max(cos_outer));
        2.0 * PI * (1.0 - cos_eff).max(0.02)
    } else {
        4.0 * PI
    };
    intensity * color_w * solid_angle
}

/// Estima a potência escalar `Φ` de uma luz de área empacotada.
#[must_use]
pub fn area_light_power(l: &GpuAreaLight) -> f32 {
    let radiance = l.color_radiance[3].max(0.0);
    if !radiance.is_finite() || radiance <= 0.0 {
        return 0.0;
    }
    let color_w = luma([l.color_radiance[0], l.color_radiance[1], l.color_radiance[2]]).max(1e-4);
    let hw = l.pos_halfw[3].max(0.0);
    let hh = if l.info[0] == AREA_LIGHT_SHAPE_DISC { hw } else { l.dir_halfh[3].max(0.0) };
    let area = if l.info[0] == AREA_LIGHT_SHAPE_DISC { PI * hw * hw } else { 4.0 * hw * hh };
    radiance * color_w * area.max(1e-4) * PI
}

/// Constrói a árvore binária unificada de luzes pontuais/spot e de área.
///
/// Respeita os limites [`PT_MAX_POINT_LIGHTS`] e [`PT_MAX_AREA_LIGHTS`].
/// Retorna vetor vazio se não houver nenhuma luz válida.
#[must_use]
pub fn build_light_tree(point_lights: &[GpuLight], area_lights: &[GpuAreaLight]) -> Vec<GpuLightTreeNode> {
    let n_pts = point_lights.len().min(PT_MAX_POINT_LIGHTS as usize);
    let n_area = area_lights.len().min(PT_MAX_AREA_LIGHTS as usize);
    let mut entries = Vec::with_capacity(n_pts + n_area);

    for (idx, l) in point_lights.iter().take(n_pts).enumerate() {
        let power = point_light_power(l);
        if power <= 0.0 {
            continue;
        }
        let p = [l.pos_range[0], l.pos_range[1], l.pos_range[2]];
        if !p.iter().all(|v| v.is_finite()) {
            continue;
        }
        let is_spot = (l.info[0] & LIGHT_FLAG_SPOT) != 0;
        let (axis, theta_o, theta_e) = if is_spot {
            let ax = vec_norm([l.dir_cone[0], l.dir_cone[1], l.dir_cone[2]], [0.0, 0.0, -1.0]);
            let outer = l.dir_cone[3].clamp(-1.0, 1.0).acos();
            (ax, 0.0, outer.max(0.05))
        } else {
            ([0.0, 0.0, -1.0], PI, PI)
        };
        entries.push(BuildEntry {
            min: p,
            max: p,
            center: p,
            power,
            axis,
            theta_o,
            theta_e,
            light_index: idx as u32,
            kind: LIGHT_TREE_KIND_POINT_SPOT,
        });
    }

    for (idx, l) in area_lights.iter().take(n_area).enumerate() {
        let power = area_light_power(l);
        if power <= 0.0 {
            continue;
        }
        let p = [l.pos_halfw[0], l.pos_halfw[1], l.pos_halfw[2]];
        if !p.iter().all(|v| v.is_finite()) {
            continue;
        }
        let hw = l.pos_halfw[3].max(0.0);
        let hh = if l.info[0] == AREA_LIGHT_SHAPE_DISC { hw } else { l.dir_halfh[3].max(0.0) };
        let r = (hw * hw + hh * hh).sqrt();
        let axis = vec_norm([l.dir_halfh[0], l.dir_halfh[1], l.dir_halfh[2]], [0.0, 0.0, -1.0]);
        entries.push(BuildEntry {
            min: [p[0] - r, p[1] - r, p[2] - r],
            max: [p[0] + r, p[1] + r, p[2] + r],
            center: p,
            power,
            axis,
            theta_o: 0.0,
            theta_e: PI * 0.5,
            light_index: idx as u32,
            kind: LIGHT_TREE_KIND_AREA,
        });
    }

    if entries.is_empty() {
        return Vec::new();
    }

    let mut nodes = Vec::with_capacity(entries.len() * 2);
    build_recursive(&mut entries, &mut nodes);
    nodes
}

fn build_recursive(slice: &mut [BuildEntry], nodes: &mut Vec<GpuLightTreeNode>) -> u32 {
    let my_idx = nodes.len() as u32;
    if slice.len() == 1 {
        let e = slice[0];
        nodes.push(GpuLightTreeNode {
            bounds_min_power: [e.min[0], e.min[1], e.min[2], e.power],
            bounds_max_cose: [e.max[0], e.max[1], e.max[2], e.theta_e.cos()],
            axis_coso: [e.axis[0], e.axis[1], e.axis[2], e.theta_o.cos()],
            meta: [e.light_index, e.kind, 1, 1],
        });
        return my_idx;
    }

    // Escolhe o eixo de maior extensão espacial ponderado pela variância dos centros.
    let mut c_min = slice[0].center;
    let mut c_max = slice[0].center;
    for e in slice.iter().skip(1) {
        c_min = union_min(c_min, e.center);
        c_max = union_max(c_max, e.center);
    }
    let ext = [c_max[0] - c_min[0], c_max[1] - c_min[1], c_max[2] - c_min[2]];
    let axis = if ext[0] >= ext[1] && ext[0] >= ext[2] {
        0
    } else if ext[1] >= ext[2] {
        1
    } else {
        2
    };

    let mid = slice.len() / 2;
    slice.select_nth_unstable_by(mid, |a, b| a.center[axis].total_cmp(&b.center[axis]));
    // Reserva slot do nó interno antes da recursão (raiz fica sempre em índice 0).
    nodes.push(GpuLightTreeNode::empty());
    let (left_slice, right_slice) = slice.split_at_mut(mid);
    let left_idx = build_recursive(left_slice, nodes);
    let right_idx = build_recursive(right_slice, nodes);

    let l = nodes[left_idx as usize];
    let r = nodes[right_idx as usize];
    let min_b = union_min(
        [l.bounds_min_power[0], l.bounds_min_power[1], l.bounds_min_power[2]],
        [r.bounds_min_power[0], r.bounds_min_power[1], r.bounds_min_power[2]],
    );
    let max_b = union_max(
        [l.bounds_max_cose[0], l.bounds_max_cose[1], l.bounds_max_cose[2]],
        [r.bounds_max_cose[0], r.bounds_max_cose[1], r.bounds_max_cose[2]],
    );
    let l_pow = l.bounds_min_power[3];
    let r_pow = r.bounds_min_power[3];
    let (ax, to, te) = merge_cones(
        Cone {
            axis: [l.axis_coso[0], l.axis_coso[1], l.axis_coso[2]],
            theta_o: l.axis_coso[3].clamp(-1.0, 1.0).acos(),
            theta_e: l.bounds_max_cose[3].clamp(-1.0, 1.0).acos(),
            power: l_pow,
        },
        Cone {
            axis: [r.axis_coso[0], r.axis_coso[1], r.axis_coso[2]],
            theta_o: r.axis_coso[3].clamp(-1.0, 1.0).acos(),
            theta_e: r.bounds_max_cose[3].clamp(-1.0, 1.0).acos(),
            power: r_pow,
        },
    );
    nodes[my_idx as usize] = GpuLightTreeNode {
        bounds_min_power: [min_b[0], min_b[1], min_b[2], l_pow + r_pow],
        bounds_max_cose: [max_b[0], max_b[1], max_b[2], te.cos()],
        axis_coso: [ax[0], ax[1], ax[2], to.cos()],
        meta: [left_idx, right_idx, 0, l.meta[3] + r.meta[3]],
    };
    my_idx
}

/// Avalia a importância conservadora de um nó visto do ponto `p` com normal `n`.
///
/// Espelha a função WGSL `light_tree_node_importance`. Quando o nó inteiro está atrás do plano
/// tangente de `p`, devolve `0.0` (descarte exato sem viés).
#[must_use]
pub fn eval_node_importance_cpu(node: &GpuLightTreeNode, p: [f32; 3], n: [f32; 3]) -> f32 {
    let power = node.bounds_min_power[3];
    if power <= 0.0 || !power.is_finite() {
        return 0.0;
    }
    let bmin = [node.bounds_min_power[0], node.bounds_min_power[1], node.bounds_min_power[2]];
    let bmax = [node.bounds_max_cose[0], node.bounds_max_cose[1], node.bounds_max_cose[2]];

    // Descarte exato de subárvore totalmente atrás do plano tangente da superfície.
    let furthest_n = [
        if n[0] >= 0.0 { bmax[0] } else { bmin[0] },
        if n[1] >= 0.0 { bmax[1] } else { bmin[1] },
        if n[2] >= 0.0 { bmax[2] } else { bmin[2] },
    ];
    let max_proj = dot3([furthest_n[0] - p[0], furthest_n[1] - p[1], furthest_n[2] - p[2]], n);
    if max_proj <= 0.0 {
        return 0.0;
    }

    // Ponto mais próximo da AABB até `p` e centróide para atenuação estável.
    let cx = 0.5 * (bmin[0] + bmax[0]);
    let cy = 0.5 * (bmin[1] + bmax[1]);
    let cz = 0.5 * (bmin[2] + bmax[2]);
    let to_c = [cx - p[0], cy - p[1], cz - p[2]];
    let dist_c2 = dot3(to_c, to_c);
    let diag2 = {
        let dx = bmax[0] - bmin[0];
        let dy = bmax[1] - bmin[1];
        let dz = bmax[2] - bmin[2];
        dx * dx + dy * dy + dz * dz
    };
    let d2_eff = dist_c2.max(0.25 * diag2 + 0.25);

    // Termo direcional do receptor: usa cosseno até o centróide relaxado pela abertura da caixa.
    let inv_dc = 1.0 / dist_c2.max(1e-6).sqrt();
    let dir_to_c = [to_c[0] * inv_dc, to_c[1] * inv_dc, to_c[2] * inv_dc];
    let sin_u = (0.5 * diag2.sqrt() * inv_dc).clamp(0.0, 1.0);
    let cos_n = (dot3(n, dir_to_c) + sin_u).clamp(0.08, 1.0);

    // Termo de emissão (cone do spot / hemisfério da área); isotrópico mantém peso 1.
    let cos_o = node.axis_coso[3];
    let emit_term = if cos_o <= -0.999 {
        1.0
    } else {
        let theta_o = cos_o.clamp(-1.0, 1.0).acos();
        let theta_e = node.bounds_max_cose[3].clamp(-1.0, 1.0).acos();
        let theta_u = sin_u.asin();
        let cos_ax = dot3(
            [node.axis_coso[0], node.axis_coso[1], node.axis_coso[2]],
            [-dir_to_c[0], -dir_to_c[1], -dir_to_c[2]],
        )
        .clamp(-1.0, 1.0);
        let theta_rel = (cos_ax.acos() - theta_o - theta_u).max(0.0);
        if theta_rel >= theta_e && theta_e < PI * 0.99 {
            // Piso mínimo pequeno evita descartar por arredondamento caso uma luz de canto alcance `p`.
            0.01
        } else {
            theta_rel.cos().max(0.1)
        }
    };

    (power * cos_n * emit_term) / d2_eff
}

/// Resultado de uma amostragem estocástica na árvore de luzes.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LightTreeSample {
    /// Índice original no vetor `point_lights` ou `area_lights`.
    pub light_index: u32,
    /// [`LIGHT_TREE_KIND_POINT_SPOT`] ou [`LIGHT_TREE_KIND_AREA`].
    pub kind: u32,
    /// Probabilidade discreta `P(i)` de ter sorteado esta luz.
    pub pdf: f32,
}

/// Amostra uma luz na árvore a partir do ponto `p`, normal `n` e número aleatório `u ∈ [0, 1)`.
///
/// Devolve `None` se a árvore estiver vazia ou nenhuma folha alcançar o hemisfério frontal de `p`.
#[must_use]
pub fn sample_light_tree_cpu(nodes: &[GpuLightTreeNode], p: [f32; 3], n: [f32; 3], mut u: f32) -> Option<LightTreeSample> {
    if nodes.is_empty() {
        return None;
    }
    u = u.clamp(0.0, 0.999_999_9);
    let mut node_idx = 0_usize;
    let mut pdf = 1.0_f32;

    for _ in 0..32 {
        let node = &nodes[node_idx];
        if node.meta[2] == 1 {
            if pdf <= 0.0 {
                return None;
            }
            return Some(LightTreeSample {
                light_index: node.meta[0],
                kind: node.meta[1],
                pdf,
            });
        }
        let left = node.meta[0] as usize;
        let right = node.meta[1] as usize;
        let wl = eval_node_importance_cpu(&nodes[left], p, n);
        let wr = eval_node_importance_cpu(&nodes[right], p, n);
        let sum = wl + wr;
        if sum <= 0.0 || !sum.is_finite() {
            return None;
        }
        let pl = wl / sum;
        if u < pl {
            pdf *= pl;
            u = (u / pl.max(1e-7)).clamp(0.0, 0.999_999_9);
            node_idx = left;
        } else {
            let pr = 1.0 - pl;
            pdf *= pr;
            u = ((u - pl) / pr.max(1e-7)).clamp(0.0, 0.999_999_9);
            node_idx = right;
        }
    }
    None
}

/// Calcula a contribuição difusa simples (CPU) de uma luz pontual/spot para testes de variância e viés.
#[cfg(test)]
fn eval_point_diffuse_cpu(l: &GpuLight, p: [f32; 3], n: [f32; 3]) -> f32 {
    use crate::lights::derived_range;
    let to_l = [l.pos_range[0] - p[0], l.pos_range[1] - p[1], l.pos_range[2] - p[2]];
    let d2 = dot3(to_l, to_l);
    let range = if l.pos_range[3] > 0.0 {
        l.pos_range[3]
    } else {
        derived_range(l.color_int[3])
    };
    if d2 >= range * range || d2 < 1e-6 {
        return 0.0;
    }
    let d = d2.sqrt();
    let dir = [to_l[0] / d, to_l[1] / d, to_l[2] / d];
    let nl = dot3(n, dir).max(0.0);
    if nl <= 0.0 {
        return 0.0;
    }
    let atten = (1.0 - (d2 / (range * range)).powi(2)).max(0.0).powi(2) / d2.max(0.04);
    let spot = if (l.info[0] & LIGHT_FLAG_SPOT) != 0 {
        let cos_a = dot3([l.dir_cone[0], l.dir_cone[1], l.dir_cone[2]], [-dir[0], -dir[1], -dir[2]]);
        let cos_out = l.dir_cone[3];
        let cos_in = f32::from_bits(l.info[2]);
        ((cos_a - cos_out) / (cos_in - cos_out).max(1e-4)).clamp(0.0, 1.0)
    } else {
        1.0
    };
    l.color_int[3] * luma([l.color_int[0], l.color_int[1], l.color_int[2]]) * atten * nl * spot
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_light(x: f32, y: f32, z: f32, intensity: f32, is_spot: bool) -> GpuLight {
        GpuLight {
            pos_range: [x, y, z, 12.0],
            dir_cone: [0.0, 0.0, -1.0, (26.0_f32.to_radians()).cos()],
            color_int: [1.0, 0.94, 0.85, intensity],
            info: [u32::from(is_spot), u32::MAX, (14.0_f32.to_radians()).cos().to_bits(), 0],
        }
    }

    fn mk_120_interior_lights() -> Vec<GpuLight> {
        let mut lights = Vec::with_capacity(120);
        // 116 luzes fracas espalhadas + 4 luzes muito fortes perto de um canto para testar importância.
        for ix in 0..10 {
            for iy in 0..12 {
                let x = -7.0 + ix as f32 * 1.55;
                let y = -5.5 + iy as f32 * 1.0;
                let is_strong = (ix == 8 && iy == 9) || (ix == 9 && iy == 9) || (ix == 8 && iy == 10) || (ix == 9 && iy == 10);
                let intensity = if is_strong { 4500.0 } else { 120.0 + ((ix * 7 + iy * 13) % 80) as f32 };
                lights.push(mk_light(x, y, 3.4, intensity, (ix + iy) % 2 == 0));
            }
        }
        lights
    }

    #[test]
    fn arvore_vazia_e_descarte_de_hemisferio_seguros() {
        assert!(build_light_tree(&[], &[]).is_empty());
        assert!(sample_light_tree_cpu(&[], [0.0; 3], [0.0, 0.0, 1.0], 0.5).is_none());

        // Luzes abaixo do piso (z < 0) devem ser descartadas quando n = +Z.
        let abaixo = vec![mk_light(0.0, 0.0, -2.0, 500.0, false), mk_light(2.0, 1.0, -1.0, 300.0, false)];
        let tree = build_light_tree(&abaixo, &[]);
        assert_eq!(tree.len(), 3);
        assert!(sample_light_tree_cpu(&tree, [0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 0.3).is_none());
    }

    #[test]
    fn arvore_120_luzes_nao_enviesada_em_menos_de_1_5_porcento() {
        let lights = mk_120_interior_lights();
        let tree = build_light_tree(&lights, &[]);
        assert_eq!(tree.len(), lights.len() * 2 - 1);

        let p = [5.2, 3.2, 0.75];
        let n = [0.0, 0.0, 1.0];
        let exato: f32 = lights.iter().map(|l| eval_point_diffuse_cpu(l, p, n)).sum();
        assert!(exato > 10.0);

        let n_amostras = 16_384_usize;
        let mut soma = 0.0_f64;
        for i in 0..n_amostras {
            // Amostragem estratificada determinística em [0, 1).
            let u = (i as f32 + 0.5) / n_amostras as f32;
            if let Some(s) = sample_light_tree_cpu(&tree, p, n, u) {
                let c = eval_point_diffuse_cpu(&lights[s.light_index as usize], p, n);
                soma += f64::from(c / s.pdf);
            }
        }
        let est = (soma / n_amostras as f64) as f32;
        let erro_rel = (est - exato).abs() / exato;
        assert!(erro_rel < 0.015, "est={est} exato={exato} erro_rel={erro_rel:.4}");
    }

    #[test]
    fn arvore_120_luzes_reduz_variancia_em_mais_de_4x_contra_uniforme() {
        let lights = mk_120_interior_lights();
        let tree = build_light_tree(&lights, &[]);
        let p = [5.2, 3.2, 0.75];
        let n = [0.0, 0.0, 1.0];

        // Variância exata de 1 amostra: E[X²] - E[X]².
        let exato: f64 = lights.iter().map(|l| f64::from(eval_point_diffuse_cpu(l, p, n))).sum();
        let n_f = lights.len() as f64;
        let var_unif: f64 = lights
            .iter()
            .map(|l| {
                let x = f64::from(eval_point_diffuse_cpu(l, p, n)) * n_f;
                x * x / n_f
            })
            .sum::<f64>()
            - exato * exato;

        let n_amostras = 4_096_usize;
        let mut s1 = 0.0_f64;
        let mut s2 = 0.0_f64;
        let mut seed = 0x9E37_79B9_u32;
        for _ in 0..n_amostras {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let u = (seed as f32) * (1.0 / 4_294_967_296.0);
            let x = sample_light_tree_cpu(&tree, p, n, u).map_or(0.0, |s| f64::from(eval_point_diffuse_cpu(&lights[s.light_index as usize], p, n) / s.pdf));
            s1 += x;
            s2 += x * x;
        }
        let mean = s1 / n_amostras as f64;
        let var_tree = (s2 / n_amostras as f64 - mean * mean).max(1e-6);
        let ganho = var_unif / var_tree;
        assert!(ganho > 4.0, "ganho={ganho:.2}× (var_unif={var_unif:.1}, var_tree={var_tree:.1})");
    }
}
