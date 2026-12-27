//! Forma do tufo na CPU (a mesma do `grass.wgsl`) e os triângulos dele para a captura.

use render_core::WindParams;

use super::cache::GrassFieldCache;
use super::field::{chunk_tufts, chunks_in_range, density_at, leaves_at, GrassBladeGpu};
use super::math::{hash01, hash_u32};
use super::{GRASS_FADE_START_M, GRASS_FOLIAGE_SUBSURFACE, GRASS_MAX_RADIUS_M};
use crate::culling::Frustum;
use crate::params::MATERIAL_FOLIAGE_CLASS_BASE;
use crate::rt::world::GpuTriSurface;

/// Uma folha do tufo: base, direção e medidas.
pub(super) struct Leaf {
    pub root: [f32; 3],
    pub dir: [f32; 2],
    pub height: f32,
    pub lean: f32,
    pub half_w: f32,
    pub low: bool,
}

pub(super) fn leaf(b: &GrassBladeGpu, j: u32, camera: [f32; 3]) -> Leaf {
    let [yaw, radius, bend, half_w] = b.geom;
    let d = dist(b, camera);
    let densidade = density_at(d);
    // Tufo que a densidade da distância já não mostra encolhe até sumir; os que ficam alargam para cobrir o vão.
    let vivo = ((1.25 * densidade - b.extra[0]) / (0.25 * densidade)).clamp(0.0, 1.0);
    let tamanho = vivo * (leaves_at(d) - j as f32).clamp(0.0, 1.0);
    let longe = smoothstep(GRASS_FADE_START_M, GRASS_MAX_RADIUS_M, d);
    let alarga = densidade.powf(-0.5).min(3.5);
    let estica = densidade.powf(-0.2).min(1.8);
    let seed = hash_u32(yaw.to_bits() ^ j.wrapping_mul(1_597_334_677));
    let (r1, r2, r3, r4) = (hash01(seed), hash01(seed ^ 0x68e3_1da4), hash01(seed ^ 0x243f_6a88), hash01(seed ^ 0x85a3_08d3));
    let ang = yaw + j as f32 * 2.399_963 + (r1 - 0.5) * 0.8;
    let low = j % 3 == 2;
    let ang_raiz = ang + (r3 - 0.5) * 2.0;
    let raio = radius * r2.sqrt() * alarga;
    let h = b.pos_h[3] * (1.0 - 0.7 * longe) * tamanho;
    let (height, mut lean, largura) = if low {
        (h * (0.18 + 0.2 * r4), h * (0.65 + 0.4 * r1), 1.7)
    } else {
        let comp = h * (0.65 + 0.45 * r4);
        (comp * (1.0 - 0.2 * bend), comp * (0.3 + 0.55 * bend) * (0.6 + 0.8 * r1), 1.0)
    };
    lean *= estica;
    let dir = [ang.cos(), ang.sin()];
    let mut off = [ang_raiz.cos() * raio, ang_raiz.sin() * raio];
    // Junto de uma borda a folha chega a ela e dobra só um pouco por cima.
    let [nx, ny, livre, _] = b.edge;
    let limite = livre + 0.015;
    let sobra = off[0] * nx + off[1] * ny - limite;
    if sobra > 0.0 {
        off = [off[0] - nx * sobra, off[1] - ny * sobra];
    }
    let para_borda = (dir[0] * nx + dir[1] * ny) * lean;
    let folga = limite - (off[0] * nx + off[1] * ny);
    if para_borda > folga {
        lean *= (folga / para_borda).clamp(0.0, 1.0);
    }
    Leaf {
        root: [b.pos_h[0] + off[0], b.pos_h[1] + off[1], b.pos_h[2]],
        dir,
        height,
        lean,
        half_w: half_w * (0.8 + 0.4 * r3) * largura * alarga * tamanho.sqrt(),
        low,
    }
}

fn dist(b: &GrassBladeGpu, camera: [f32; 3]) -> f32 {
    let p = b.pos_h;
    ((p[0] - camera[0]).powi(2) + (p[1] - camera[1]).powi(2) + (p[2] - camera[2]).powi(2)).sqrt()
}

fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Ponto da linha central da folha em `t` (`0..1`), relativo à base.
fn spine(l: &Leaf, t: f32) -> [f32; 3] {
    let (xy, z) = if l.low { (l.lean * t, l.height * t * (2.0 - t)) } else { (l.lean * t * t, l.height * t) };
    [l.dir[0] * xy, l.dir[1] * xy, z]
}

/// Os três triângulos de cada folha do tufo (`9` vértices por folha), com o deslocamento de vento opcional.
#[must_use]
pub fn tuft_triangles(b: &GrassBladeGpu, camera: [f32; 3], vento: Option<(&WindParams, f32, [f32; 2])>) -> Vec<[f32; 3]> {
    let leaves = leaves_at(dist(b, camera)).ceil() as u32;
    let mut out = Vec::with_capacity(leaves as usize * 9);
    for j in 0..leaves {
        let l = leaf(b, j, camera);
        let lado = [-l.dir[1], l.dir[0]];
        let ponto = |t: f32, w: f32| {
            let s = spine(&l, t);
            let v = vento.map_or([0.0; 3], |(wp, seg, d)| render_core::wind::eval_grass_blade_wind(l.root, t, l.height, wp, seg, d));
            [
                l.root[0] + s[0] + lado[0] * w * l.half_w + v[0],
                l.root[1] + s[1] + lado[1] * w * l.half_w + v[1],
                l.root[2] + s[2] + v[2],
            ]
        };
        let (a, b1, c, d, tip) = (ponto(0.0, -0.8), ponto(0.0, 0.8), ponto(0.55, -1.0), ponto(0.55, 1.0), ponto(1.0, 0.0));
        out.extend_from_slice(&[a, b1, c, b1, d, c, c, d, tip]);
    }
    out
}

/// Cor da folha numa altura `t`, a mesma conta do `fs_grass` (sem a passagem para o chão).
fn leaf_color(b: &GrassBladeGpu, low: bool, t: f32) -> [f32; 3] {
    let grad = if low { 0.6 + 0.35 * t } else { 0.55 + 0.75 * t };
    let seco = b.color_dry[3];
    let palha = [0.58, 0.44, 0.19];
    std::array::from_fn(|k| (b.color_dry[k] * (1.0 - seco) + (b.color_dry[k] * 0.35 + palha[k] * 0.65) * seco) * grad)
}

/// Anexa os tufos ao BVH da captura (pose estática): os mesmos da prévia. Com `frustum`, só os blocos à vista.
pub fn append_grass_capture_geometry(
    cache: &GrassFieldCache,
    camera_pos: [f32; 3],
    frustum: Option<&Frustum>,
    positions: &mut Vec<[f32; 3]>,
    indices: &mut Vec<u32>,
    surfaces: &mut Vec<GpuTriSurface>,
) {
    append_grass_capture_geometry_with_wind(cache, camera_pos, frustum, None, positions, indices, surfaces);
}

/// Como [`append_grass_capture_geometry`], com vento determinístico opcional `(parâmetros, tempo, direção)`.
pub fn append_grass_capture_geometry_with_wind(
    cache: &GrassFieldCache,
    camera_pos: [f32; 3],
    frustum: Option<&Frustum>,
    vento: Option<(&WindParams, f32, [f32; 2])>,
    positions: &mut Vec<[f32; 3]>,
    indices: &mut Vec<u32>,
    surfaces: &mut Vec<GpuTriSurface>,
) {
    if !cache.any_enabled {
        return;
    }
    let mat_flags = -(MATERIAL_FOLIAGE_CLASS_BASE + GRASS_FOLIAGE_SUBSURFACE);
    for key in chunks_in_range(cache, camera_pos, GRASS_MAX_RADIUS_M) {
        let tufts = chunk_tufts(cache, key);
        if let Some(f) = frustum {
            let visivel = tufts.iter().any(|b| {
                let p = b.pos_h;
                f.intersects_aabb([p[0] - 0.2, p[1] - 0.2, p[2], p[0] + 0.2, p[1] + 0.2, p[2] + 0.3])
            });
            if !visivel {
                continue;
            }
        }
        for b in &tufts {
            // Tufo que a densidade desta distância não mostra não entra no BVH.
            if b.extra[0] >= 1.25 * density_at(dist(b, camera_pos)) {
                continue;
            }
            for (j, folha) in tuft_triangles(b, camera_pos, vento).chunks_exact(9).enumerate() {
                let l = leaf(b, j as u32, camera_pos);
                let base = positions.len() as u32;
                positions.extend_from_slice(folha);
                indices.extend(base..base + 9);
                for t in [0.2_f32, 0.45, 0.8] {
                    let col = leaf_color(b, l.low, t);
                    surfaces.push(GpuTriSurface {
                        albedo_metal: [col[0], col[1], col[2], 0.0],
                        emissive_flags: [0.0, 0.0, 0.0, mat_flags],
                        normal_pad: [-l.dir[0] * 0.3, -l.dir[1] * 0.3, 0.92, cache.avg_roughness],
                    });
                }
            }
        }
    }
}
