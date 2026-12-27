//! Distribuição dos tufos: malha regular com sorteio no plano do mundo (não muda quando a câmera anda), por blocos,
//! com densidade, folhas e largura variando de forma contínua com a distância (sem degraus entre blocos).

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};

use bytemuck::{Pod, Zeroable};
use render_core::{GRASS_HEIGHT_MAX_M, GRASS_HEIGHT_MIN_M};

use super::cache::{GrassFieldCache, GrassHostSurface};
use super::math::*;
use super::{GRASS_CHUNK_M, GRASS_MAX_RADIUS_M, GRASS_REBUILD_MOVE_M, GRASS_SPACING_M};

/// Um tufo de grama enviado para a GPU (`80` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GrassBladeGpu {
    /// Raiz no mundo e altura (m).
    pub pos_h: [f32; 4],
    /// `yaw` (rad), raio do tufo (m), curvatura `0..1`, meia largura da folha (m).
    pub geom: [f32; 4],
    /// Cor linear do tufo e fração de folhas secas.
    pub color_dry: [f32; 4],
    /// Borda vizinha: direção `xy` até ela, distância (m; grande quando não há); `w` = subida do solo por metro em x.
    pub edge: [f32; 4],
    /// `x` = sorteio do tufo (some quando a densidade da distância fica abaixo dele), `y` = claridade da mancha,
    /// `z` = `1` quando o tufo está longe e cada folha é um triângulo só,
    /// `w` = subida do solo por metro em y.
    pub extra: [f32; 4],
}

/// Distância até onde o gramado sai na densidade cheia (m). As contas abaixo são as mesmas do `grass.wgsl`.
const FULL_DENSITY_M: f32 = 4.0;

/// Fração dos tufos da malha base que aparece a `d` metros.
pub(super) fn density_at(d: f32) -> f32 {
    (FULL_DENSITY_M / d.max(FULL_DENSITY_M)).powf(1.8)
}

/// Folhas por tufo a `d` metros (fracionário: a última encolhe).
pub(super) fn leaves_at(d: f32) -> f32 {
    (13.0 - (d - 5.0) * 0.7).clamp(7.0, 13.0)
}

/// Bloco: posição na grade e faixa de distância (passos de [`BAND_M`]).
pub(super) type ChunkKey = (i32, i32, u8);

const BAND_M: f32 = 2.0;

/// A partir desta distância a curva da folha não se distingue e ela vira um triângulo só (m).
pub(super) const SIMPLE_LEAF_M: f32 = 8.0;

/// Distância mais curta que um bloco da faixa pode estar da câmera até o campo ser remontado.
pub(super) fn band_distance(banda: u8) -> f32 {
    f32::from(banda) * BAND_M
}

/// Maior sorteio que um bloco da faixa precisa ter gerado.
fn band_ceiling(banda: u8) -> f32 {
    1.25 * density_at(band_distance(banda))
}

/// Blocos ao alcance da câmera com a faixa de cada um, do mais perto ao mais longe.
pub(super) fn chunks_in_range(cache: &GrassFieldCache, camera: [f32; 3], max_radius_m: f32) -> Vec<ChunkKey> {
    let cel = |v: f32| (v / GRASS_CHUNK_M).floor() as i32;
    let r = max_radius_m.max(1.0);
    let mut out = Vec::new();
    for cy in cel(camera[1] - r)..=cel(camera[1] + r) {
        for cx in cel(camera[0] - r)..=cel(camera[0] + r) {
            let Some(surfs) = cache.chunks.get(&(cx, cy)) else { continue };
            // Ponto do bloco mais perto da câmera; a altura é a da primeira superfície do bloco.
            let x = camera[0].clamp(cx as f32 * GRASS_CHUNK_M, (cx + 1) as f32 * GRASS_CHUNK_M);
            let y = camera[1].clamp(cy as f32 * GRASS_CHUNK_M, (cy + 1) as f32 * GRASS_CHUNK_M);
            let z = surfs.first().map_or(0.0, |&i| cache.surfaces[i as usize].p0[2]);
            let d = ((x - camera[0]).powi(2) + (y - camera[1]).powi(2) + (z - camera[2]).powi(2)).sqrt();
            if d > r {
                continue;
            }
            // Meia folga da remontagem: o que falta aparece ainda pequeno.
            let banda = ((d - 0.5 * GRASS_REBUILD_MOVE_M).max(0.0) / BAND_M).floor().min(255.0) as u8;
            out.push((d, (cx, cy, banda)));
        }
    }
    out.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    out.into_iter().map(|(_, k)| k).collect()
}

/// Superfície de grama mais alta sob `(x, y)`, com a altura e os pesos baricêntricos do ponto.
fn host_at<'a>(cache: &'a GrassFieldCache, ids: &[u32], x: f32, y: f32) -> Option<(&'a GrassHostSurface, f32, [f32; 3])> {
    let mut melhor: Option<(&GrassHostSurface, f32, [f32; 3])> = None;
    for &i in ids {
        let s = &cache.surfaces[i as usize];
        let det = (s.p1[0] - s.p0[0]) * (s.p2[1] - s.p0[1]) - (s.p2[0] - s.p0[0]) * (s.p1[1] - s.p0[1]);
        if det.abs() < 1e-8 {
            continue;
        }
        let (rx, ry) = (x - s.p0[0], y - s.p0[1]);
        let u = (rx * (s.p2[1] - s.p0[1]) - ry * (s.p2[0] - s.p0[0])) / det;
        let v = ((s.p1[0] - s.p0[0]) * ry - (s.p1[1] - s.p0[1]) * rx) / det;
        let w = 1.0 - u - v;
        if u < -1e-5 || v < -1e-5 || w < -1e-5 {
            continue;
        }
        let z = s.p0[2] * w + s.p1[2] * u + s.p2[2] * v;
        if melhor.as_ref().is_none_or(|m| z > m.1) {
            melhor = Some((s, z, [w, u, v]));
        }
    }
    melhor
}

/// Borda mais próxima do tufo até `extent_m` (piso, parede, água ou deck): direção e distância livre.
fn edge_near(cache: &GrassFieldCache, p: [f32; 3], extent_m: f32, seed: u32) -> [f32; 4] {
    let mut livre = 0.0;
    if cache.has_obstacle_near(p[0], p[1], extent_m) {
        for raio in [0.025_f32, 0.05, 0.09, extent_m] {
            let (mut nx, mut ny) = (0.0_f32, 0.0_f32);
            let mut primeiro = None;
            for k in 0..12 {
                let (s, c) = (k as f32 * std::f32::consts::TAU / 12.0).sin_cos();
                if cache.is_excluded(p[0] + c * raio, p[1] + s * raio, p[2], seed) {
                    primeiro.get_or_insert((c, s));
                    nx += c;
                    ny += s;
                }
            }
            if let Some((c, s)) = primeiro {
                let len = nx.hypot(ny);
                return if len > 0.5 { [nx / len, ny / len, livre, 0.0] } else { [c, s, livre, 0.0] };
            }
            livre = raio;
        }
    }
    [1.0, 0.0, 1000.0, 0.0]
}

/// Tufos de um bloco: a malha base inteira, sem os que a faixa de distância já não mostra.
pub(super) fn chunk_tufts(cache: &GrassFieldCache, (cx, cy, banda): ChunkKey) -> Vec<GrassBladeGpu> {
    let Some(ids) = cache.chunks.get(&(cx, cy)) else { return Vec::new() };
    let density = ids.first().map_or(1.0, |&i| cache.surfaces[i as usize].params.density).clamp(0.1, 2.0);
    let n = (GRASS_CHUNK_M * density.sqrt() / GRASS_SPACING_M).round().max(1.0) as i32;
    let cell = GRASS_CHUNK_M / n as f32;
    let teto = band_ceiling(banda);
    let mut out = Vec::new();
    for j in 0..n {
        for i in 0..n {
            let h0 = hash_u32((cx.wrapping_mul(n).wrapping_add(i) as u32).wrapping_mul(747_796_405) ^ hash_u32(cy.wrapping_mul(n).wrapping_add(j) as u32));
            let sorteio = hash01(h0 ^ 0x5be0_cd19);
            if sorteio >= teto {
                continue;
            }
            let x = (cx as f32).mul_add(GRASS_CHUNK_M, (i as f32 + 0.1 + 0.8 * hash01(h0)) * cell);
            let y = (cy as f32).mul_add(GRASS_CHUNK_M, (j as f32 + 0.1 + 0.8 * hash01(h0 ^ 0x68e3_1da4)) * cell);
            let Some((s, z, bary)) = host_at(cache, ids, x, y) else { continue };
            if !cache.is_excluded(x, y, z, h0) {
                out.push(tuft(cache, s, [x, y, z], bary, h0, sorteio));
            }
        }
    }
    out
}

fn tuft(cache: &GrassFieldCache, s: &GrassHostSurface, p: [f32; 3], [w, u, v]: [f32; 3], h0: u32, sorteio: f32) -> GrassBladeGpu {
    let h_var = s.params.height_variation.clamp(0.0, 0.9);
    // Manchas suaves de grama mais alta e mais baixa, mais a variação de tufo a tufo.
    let mancha = 1.0 + h_var * (value_noise_2d(p[0] * 0.55, p[1] * 0.55, 0x3b91_07d1) - 0.5) * 1.1;
    let jitter = 1.0 + (hash01(h0 ^ 0x85a3_08d3) * 2.0 - 1.0) * h_var * 0.6;
    let h = (s.params.height_m * mancha * jitter).clamp(GRASS_HEIGHT_MIN_M, GRASS_HEIGHT_MAX_M * 1.15);
    let radius = GRASS_SPACING_M * 0.6;
    let half_w = (0.0028 + 0.016 * s.params.height_m).clamp(0.003, 0.008);
    let amostra = sample_host_color(s, p[0], p[1], w, u, v);
    let patch = grass_patch_tint(p[0], p[1], h0);
    let cor: [f32; 3] = std::array::from_fn(|k| (0.65 * s.tex_mean[k] + 0.35 * amostra[k]) * s.base_color_lin[k] * super::GRASS_TONE[k] * patch[k]);
    let [gx, gy] = slope(s);
    let mut edge = edge_near(cache, p, radius + h * 1.2, h0);
    edge[3] = gx;
    GrassBladeGpu {
        pos_h: [p[0], p[1], p[2], h],
        geom: [
            hash01(h0 ^ 0x243f_6a88) * std::f32::consts::TAU,
            radius,
            s.params.curvature.clamp(0.0, 1.0),
            half_w,
        ],
        color_dry: [cor[0], cor[1], cor[2], s.params.dry_ratio.clamp(0.0, 1.0)],
        edge,
        extra: [sorteio, (patch[0] + patch[1] + patch[2]) / 3.0, 0.0, gy],
    }
}

/// Subida do solo por metro em x e y: as folhas acompanham a encosta em vez de afundar nela.
fn slope(s: &GrassHostSurface) -> [f32; 2] {
    let (ax, ay, az) = (s.p1[0] - s.p0[0], s.p1[1] - s.p0[1], s.p1[2] - s.p0[2]);
    let (bx, by, bz) = (s.p2[0] - s.p0[0], s.p2[1] - s.p0[1], s.p2[2] - s.p0[2]);
    let det = ax * by - ay * bx;
    if det.abs() < 1e-8 {
        return [0.0; 2];
    }
    [(az * by - ay * bz) / det, (ax * bz - az * bx) / det]
}

/// Faixa de instâncias de um bloco: `(vértices por tufo, primeiro, quantidade, caixa)`.
pub(super) type Range = (u32, u32, u32, [f32; 6]);

/// Campo remontado: instâncias ordenadas pelas folhas do bloco e, dentro disso, por bloco.
pub(super) struct Field {
    pub tufts: Vec<GrassBladeGpu>,
    pub ranges: Vec<Range>,
}

/// Bloco já gerado: a densidade com que foi gerado e os tufos em ordem de sorteio (o que se mostra é um prefixo).
pub(super) struct Block {
    teto: f32,
    tufts: Vec<GrassBladeGpu>,
}

/// Junta os blocos ao alcance, reaproveitando os já gerados e descartando os que saíram.
pub(super) fn assemble(cache: &GrassFieldCache, camera: [f32; 3], blocos: &mut HashMap<(i32, i32), Block>, max_tufts: usize) -> Field {
    let keys = chunks_in_range(cache, camera, GRASS_MAX_RADIUS_M);
    let vivos: HashSet<(i32, i32)> = keys.iter().map(|k| (k.0, k.1)).collect();
    blocos.retain(|k, _| vivos.contains(k));
    // Os mais próximos primeiro: se o teto estourar, sobra o horizonte (já na cor do solo).
    let mut total = 0;
    let mut usados = Vec::with_capacity(keys.len());
    for (cx, cy, banda) in keys {
        let teto = band_ceiling(banda);
        let bloco = match blocos.entry((cx, cy)) {
            Entry::Occupied(e) if e.get().teto >= teto => e.into_mut(),
            e => {
                let mut tufts = chunk_tufts(cache, (cx, cy, banda));
                tufts.sort_by(|a, b| a.extra[0].total_cmp(&b.extra[0]));
                e.insert_entry(Block { teto, tufts }).into_mut()
            }
        };
        let n = bloco.tufts.partition_point(|t| t.extra[0] < teto);
        total += n;
        if n > 0 && total <= max_tufts {
            let d = band_distance(banda);
            let por_folha = if d >= SIMPLE_LEAF_M { 3 } else { 9 };
            usados.push((leaves_at(d).ceil() as u32 * por_folha, por_folha, cy, cx, n));
        }
    }
    usados.sort_unstable();
    let mut field = Field {
        tufts: Vec::with_capacity(total.min(max_tufts)),
        ranges: Vec::with_capacity(usados.len()),
    };
    for (vertices, por_folha, cy, cx, n) in usados {
        let t = &blocos[&(cx, cy)].tufts[..n];
        let mut caixa = [f32::MAX, f32::MAX, f32::MAX, f32::MIN, f32::MIN, f32::MIN];
        for b in t {
            for e in 0..3 {
                caixa[e] = caixa[e].min(b.pos_h[e] - 0.3);
                caixa[e + 3] = caixa[e + 3].max(b.pos_h[e] + 0.35);
            }
        }
        field.ranges.push((vertices, field.tufts.len() as u32, t.len() as u32, caixa));
        let simples = f32::from(u8::from(por_folha == 3));
        field.tufts.extend(t.iter().map(|b| GrassBladeGpu {
            extra: [b.extra[0], b.extra[1], simples, b.extra[3]],
            ..*b
        }));
    }
    field
}

/// Tufos ao redor da câmera dentro de `max_radius_m`, do mais perto ao mais longe, até `max_blades`.
#[must_use]
pub fn generate_grass_blades(cache: &GrassFieldCache, camera_pos: [f32; 3], max_radius_m: f32, max_blades: usize) -> Vec<GrassBladeGpu> {
    let mut out = Vec::new();
    if !cache.any_enabled {
        return out;
    }
    for key in chunks_in_range(cache, camera_pos, max_radius_m) {
        out.extend(chunk_tufts(cache, key));
        if out.len() >= max_blades {
            out.truncate(max_blades);
            break;
        }
    }
    out
}
