//! Oráculo e utilitários puros em CPU da grade de sondas DDGI (`ddgi.rs`, W37).
//!
//! Mantém o dimensionamento automático da grade 16×16×8, a codificação octaédrica com borda
//! espelhada, a distribuição esférica de Fibonacci com rotação aleatória determinística, o peso de
//! Chebyshev e o fade na borda do volume — espelhos exatos dos shaders `ddgi_*.wgsl`.

use std::f32::consts::TAU;

use crate::params::{
    DDGI_ATLAS_COLS, DDGI_DEPTH_TILE, DDGI_GRID_X, DDGI_GRID_Y, DDGI_GRID_Z, DDGI_IRRAD_TILE, DDGI_MAX_SPACING_M, DDGI_MIN_SPACING_M, DDGI_MULTIBOUNCE_GAIN,
    DDGI_VOLUME_PAD_XY_M, DDGI_VOLUME_PAD_Z_M,
};

/// Grade cartesiana 3D de sondas em espaço de mundo (Z-up).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DdgiGrid {
    pub origin: [f32; 3],
    pub spacing: [f32; 3],
    pub counts: [u32; 3],
}

impl DdgiGrid {
    /// Total de sondas na grade (`2048` com `16×16×8`).
    #[must_use]
    pub const fn total_probes(&self) -> u32 {
        self.counts[0] * self.counts[1] * self.counts[2]
    }

    /// Ajusta a grade automaticamente ao AABB da cena e à posição da câmera.
    ///
    /// Cenas pequenas e médias (≤ 52,5 m em XY e ≤ 24,5 m em Z já com folga) ficam inteiras
    /// dentro da grade com sondas fixas em mundo (zero cintilação ao andar). Cenas enormes travam
    /// o passo em [`DDGI_MAX_SPACING_M`] e ancoram a grade em múltiplos do passo ao redor da câmera.
    #[must_use]
    pub fn from_scene(bounds: ([f32; 3], [f32; 3]), camera_pos: [f32; 3]) -> Self {
        let counts = [DDGI_GRID_X, DDGI_GRID_Y, DDGI_GRID_Z];
        let pads = [DDGI_VOLUME_PAD_XY_M, DDGI_VOLUME_PAD_XY_M, DDGI_VOLUME_PAD_Z_M];
        let valid_bounds = (0..3).all(|c| bounds.0[c].is_finite() && bounds.1[c].is_finite() && bounds.1[c] > bounds.0[c]);

        let mut spacing = [DDGI_MIN_SPACING_M; 3];
        let mut origin = [0.0_f32; 3];
        if valid_bounds {
            for axis in 0..3 {
                let lo = bounds.0[axis] - pads[axis];
                let hi = bounds.1[axis] + pads[axis];
                let extent = (hi - lo).max(0.1);
                let spans = (counts[axis] - 1) as f32;
                let step = (extent / spans).clamp(DDGI_MIN_SPACING_M, DDGI_MAX_SPACING_M);
                spacing[axis] = step;
                let grid_extent = spans * step;
                if extent <= spans * DDGI_MAX_SPACING_M + 1e-4 {
                    let center = 0.5 * (lo + hi);
                    origin[axis] = center - 0.5 * grid_extent;
                } else {
                    let raw_origin = camera_pos[axis] - 0.5 * grid_extent;
                    // Desloca em meio passo para fachadas em coordenadas inteiras não coincidirem com planos de sondas.
                    origin[axis] = ((raw_origin / step).round() + 0.5) * step;
                }
            }
        } else {
            for axis in 0..3 {
                let step = 1.5;
                spacing[axis] = step;
                let grid_extent = (counts[axis] - 1) as f32 * step;
                origin[axis] = ((camera_pos[axis] - 0.5 * grid_extent) / step).round() * step;
            }
        }
        Self { origin, spacing, counts }
    }

    /// Posição base `(x, y, z)` da sonda `index` no mundo.
    #[must_use]
    pub fn probe_position(&self, index: u32) -> [f32; 3] {
        let gx = self.counts[0];
        let gy = self.counts[1];
        let pz = index / (gx * gy);
        let rem = index - pz * gx * gy;
        let py = rem / gx;
        let px = rem - py * gx;
        [
            self.origin[0] + px as f32 * self.spacing[0],
            self.origin[1] + py as f32 * self.spacing[1],
            self.origin[2] + pz as f32 * self.spacing[2],
        ]
    }
}

fn sign_not_zero(v: f32) -> f32 {
    if v >= 0.0 {
        1.0
    } else {
        -1.0
    }
}

/// Direção unitária → coordenada octaédrica em `[-1, 1]²`.
#[must_use]
pub fn oct_encode(dir: [f32; 3]) -> [f32; 2] {
    let sum = (dir[0].abs() + dir[1].abs() + dir[2].abs()).max(1e-8);
    let mut ox = dir[0] / sum;
    let mut oy = dir[1] / sum;
    if dir[2] < 0.0 {
        let nx = (1.0 - oy.abs()) * sign_not_zero(ox);
        let ny = (1.0 - ox.abs()) * sign_not_zero(oy);
        ox = nx;
        oy = ny;
    }
    [ox, oy]
}

/// Coordenada octaédrica em `[-1, 1]²` → direção unitária.
#[must_use]
pub fn oct_decode(e: [f32; 2]) -> [f32; 3] {
    let mut x = e[0];
    let mut y = e[1];
    let z = 1.0 - x.abs() - y.abs();
    if z < 0.0 {
        let nx = (1.0 - y.abs()) * sign_not_zero(x);
        let ny = (1.0 - x.abs()) * sign_not_zero(y);
        x = nx;
        y = ny;
    }
    let len = (x * x + y * y + z * z).sqrt().max(1e-8);
    [x / len, y / len, z / len]
}

/// UV no atlas de irradiância ou profundidade para `probe_index` e direção unitária `dir`.
#[must_use]
pub fn probe_atlas_uv(probe_index: u32, dir: [f32; 3], inner_size: u32, tile_size: u32, cols: u32, rows: u32) -> [f32; 2] {
    let oct = oct_encode(dir);
    let col = probe_index % cols;
    let row = probe_index / cols;
    let u_in_tile = 1.0 + (oct[0] * 0.5 + 0.5) * inner_size as f32;
    let v_in_tile = 1.0 + (oct[1] * 0.5 + 0.5) * inner_size as f32;
    let atlas_w = (cols * tile_size) as f32;
    let atlas_h = (rows * tile_size) as f32;
    [
        (col as f32 * tile_size as f32 + u_in_tile) / atlas_w,
        (row as f32 * tile_size as f32 + v_in_tile) / atlas_h,
    ]
}

/// `i`-ésima direção da espiral esférica de Fibonacci para `count` raios (uniforme na esfera).
#[must_use]
pub fn spherical_fibonacci(index: u32, count: u32) -> [f32; 3] {
    let n = count.max(1) as f32;
    let phi_golden = 0.618_034;
    let phi = TAU * ((index as f32 * phi_golden).fract());
    let z = 1.0 - (2.0 * index as f32 + 1.0) / n;
    let r = (1.0 - z * z).max(0.0).sqrt();
    let (s, c) = phi.sin_cos();
    [c * r, s * r, z]
}

fn hash_unit(seed: u32) -> f32 {
    let mut x = seed;
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x as f32 * (1.0 / 4_294_967_296.0)
}

/// Quatérnio de rotação uniforme em `SO(3)` determinístico pela semente do quadro (Shoemake).
#[must_use]
pub fn random_rotation_quat(seed: u32) -> [f32; 4] {
    let u1 = hash_unit(seed.wrapping_mul(3).wrapping_add(1));
    let u2 = TAU * hash_unit(seed.wrapping_mul(3).wrapping_add(2));
    let u3 = TAU * hash_unit(seed.wrapping_mul(3).wrapping_add(3));
    let sq1 = (1.0 - u1).max(0.0).sqrt();
    let sq2 = u1.max(0.0).sqrt();
    [sq1 * u2.sin(), sq1 * u2.cos(), sq2 * u3.sin(), sq2 * u3.cos()]
}

/// Aplica rotação de quatérnio `(x, y, z, w)` sobre `v`.
#[must_use]
pub fn rotate_by_quat(v: [f32; 3], q: [f32; 4]) -> [f32; 3] {
    let qv = [q[0], q[1], q[2]];
    let qw = q[3];
    let uv = [qv[1] * v[2] - qv[2] * v[1], qv[2] * v[0] - qv[0] * v[2], qv[0] * v[1] - qv[1] * v[0]];
    let uuv = [qv[1] * uv[2] - qv[2] * uv[1], qv[2] * uv[0] - qv[0] * uv[2], qv[0] * uv[1] - qv[1] * uv[0]];
    [
        v[0] + 2.0 * (qw * uv[0] + uuv[0]),
        v[1] + 2.0 * (qw * uv[1] + uuv[1]),
        v[2] + 2.0 * (qw * uv[2] + uuv[2]),
    ]
}

/// Teste unilateral de Chebyshev (DDGI §3.2): bloqueia vazamento através de paredes entre o ponto e a sonda.
#[must_use]
pub fn chebyshev_weight(mean_dist: f32, mean_dist2: f32, dist_to_probe: f32) -> f32 {
    if dist_to_probe <= mean_dist {
        return 1.0;
    }
    let variance = (mean_dist2 - mean_dist * mean_dist).max(1e-5);
    let delta = dist_to_probe - mean_dist;
    let cheb = variance / (variance + delta * delta);
    (cheb * cheb * cheb).clamp(0.0, 1.0)
}

/// Peso suave de frente (evita que sondas atrás da superfície contribuam, sem corte duro).
#[must_use]
pub fn smooth_backface_weight(dir_to_probe: [f32; 3], surface_normal: [f32; 3]) -> f32 {
    let dot = dir_to_probe[0] * surface_normal[0] + dir_to_probe[1] * surface_normal[1] + dir_to_probe[2] * surface_normal[2];
    let t = (dot * 0.5 + 0.5).clamp(0.0, 1.0);
    t * t + 0.02
}

/// Mistura suave (0 fora do volume → 1 dentro) para evitar costura na fronteira da grade.
#[must_use]
pub fn grid_fade(grid: &DdgiGrid, world_pos: [f32; 3]) -> f32 {
    let mut weight = 1.0_f32;
    for (pos, (origin, (spacing, count))) in world_pos.iter().zip(grid.origin.iter().zip(grid.spacing.iter().zip(grid.counts.iter()))) {
        let local = (pos - origin) / spacing;
        let max_coord = (count - 1) as f32;
        if local <= 0.0 || local >= max_coord {
            return 0.0;
        }
        let dist_edge = local.min(max_coord - local).clamp(0.0, 1.0);
        weight = weight.min(dist_edge);
    }
    weight
}

/// Ganho efetivo do multi-rebote respeitando conservação de energia (`albedo * gain < 1`).
#[must_use]
pub const fn multibounce_effective_gain(albedo: f32) -> f32 {
    albedo * DDGI_MULTIBOUNCE_GAIN
}

/// Dimensões nominais dos atlas de irradiância e profundidade na GPU.
#[must_use]
pub const fn atlas_dimensions() -> ([u32; 2], [u32; 2]) {
    let rows = (DDGI_GRID_X * DDGI_GRID_Y * DDGI_GRID_Z) / DDGI_ATLAS_COLS;
    (
        [DDGI_ATLAS_COLS * DDGI_IRRAD_TILE, rows * DDGI_IRRAD_TILE],
        [DDGI_ATLAS_COLS * DDGI_DEPTH_TILE, rows * DDGI_DEPTH_TILE],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::{DDGI_DEPTH_INNER, DDGI_IRRAD_INNER};

    #[test]
    fn grade_se_ajusta_ao_interior_praca_e_cidade() {
        // Interior 6×6×3 m: deve usar passos compactos entre min e 0,8 m cobrindo toda a sala.
        let room = DdgiGrid::from_scene(([0.0, 0.0, 0.0], [6.0, 6.0, 3.0]), [3.0, 1.0, 1.6]);
        assert!(room.spacing[0] >= DDGI_MIN_SPACING_M && room.spacing[0] <= 0.8, "{:?}", room.spacing);
        assert!(room.spacing[2] >= DDGI_MIN_SPACING_M && room.spacing[2] <= 0.9, "{:?}", room.spacing);
        assert!(grid_fade(&room, [3.0, 3.0, 1.5]) > 0.99);

        // Praça 20×20×8 m: fixa em mundo (independe da câmera andar um pouco).
        let a = DdgiGrid::from_scene(([-10.0, -10.0, 0.0], [10.0, 10.0, 8.0]), [0.0, -8.0, 2.0]);
        let b = DdgiGrid::from_scene(([-10.0, -10.0, 0.0], [10.0, 10.0, 8.0]), [4.0, -3.0, 2.5]);
        assert_eq!(a, b, "grade fixa em cena média elimina cintilação ao caminhar");

        // Cena gigante 200×200×40 m: trava passo máximo e ancora na câmera por múltiplo do passo.
        let huge = DdgiGrid::from_scene(([-100.0, -100.0, 0.0], [100.0, 100.0, 40.0]), [12.3, -45.7, 1.8]);
        assert_eq!(huge.spacing[0], DDGI_MAX_SPACING_M);
        assert_eq!(huge.spacing[1], DDGI_MAX_SPACING_M);
        assert!(grid_fade(&huge, [12.3, -45.7, 1.8]) > 0.99);
        assert_eq!(atlas_dimensions(), ([512, 256], [1024, 512]));
        assert_eq!(DDGI_IRRAD_INNER + 2, DDGI_IRRAD_TILE);
        assert_eq!(DDGI_DEPTH_INNER + 2, DDGI_DEPTH_TILE);
    }

    #[test]
    fn chebyshev_bloqueia_sonda_atras_de_parede_de_15cm() {
        // Sonda a 1,5 m do pixel, com parede de 15 cm interposta a 0,30 m da sonda.
        let mean = 0.30_f32;
        let mean2 = mean * mean;
        let w = chebyshev_weight(mean, mean2, 1.50);
        assert!(w < 0.01, "chebyshev vazou através da parede: w = {w}");
        // Sem parede interposta (dist <= mean): peso total 1.
        assert_eq!(chebyshev_weight(1.80, 1.80 * 1.80, 1.50), 1.0);
    }

    #[test]
    fn octaedrica_e_fibonacci_tem_direcoes_unitarias_e_uniformes() {
        let d = 1.0 / 3.0_f32.sqrt();
        for dir in [[1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, -1.0], [d, -d, d]] {
            let back = oct_decode(oct_encode(dir));
            for c in 0..3 {
                assert!((back[c] - dir[c]).abs() < 1e-5, "{dir:?} -> {back:?}");
            }
        }
        let q = random_rotation_quat(42);
        let mut mean = [0.0_f32; 3];
        let count = 128;
        for i in 0..count {
            let dir = rotate_by_quat(spherical_fibonacci(i, count), q);
            let len = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]).sqrt();
            assert!((len - 1.0).abs() < 1e-4, "direção não unitária: {len}");
            for c in 0..3 {
                mean[c] += dir[c] / count as f32;
            }
        }
        assert!(mean[0].hypot(mean[1]).hypot(mean[2]) < 0.1, "média esférica enviesada: {mean:?}");
    }

    #[test]
    fn multibounce_conserva_energia_abaixo_de_um() {
        assert!(multibounce_effective_gain(1.0) < 1.0);
        // Com DDGI_MULTIBOUNCE_GAIN = 0,90 (calibre W37 iteração 3 para interiores), albedo 0,8 rende 0,72 < 0,75.
        assert!(multibounce_effective_gain(0.8) < 0.75);
    }
}
