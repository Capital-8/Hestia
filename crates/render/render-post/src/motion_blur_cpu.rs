//! Espelho em CPU do passe `motion_blur` (`shaders/motion_blur.wgsl`): classificação de tiles,
//! dilatação 3×3 e filtro de 7 taps com reconstrução por cone.
//!
//! Oráculo dos testes unitários e do teste de GPU (`tests/motion_blur_gpu.rs`). Não entra no
//! caminho de render: o motion blur roda na GPU. Qualquer mudança de fórmula aqui exige a mesma
//! mudança no WGSL, na mesma ordem de operações.

use crate::motion_blur::{
    MOTION_BLUR_DEPTH_TOLERANCE, MOTION_BLUR_EARLY_OUT_PX, MOTION_BLUR_EPSILON, MOTION_BLUR_FAR, MOTION_BLUR_HASH_MUL_1, MOTION_BLUR_HASH_MUL_2,
    MOTION_BLUR_HASH_SEED_X, MOTION_BLUR_HASH_SEED_Y, MOTION_BLUR_JITTER_PX, MOTION_BLUR_R2_X, MOTION_BLUR_R2_Y, MOTION_BLUR_SAMPLES, MOTION_BLUR_TAPS,
    MOTION_BLUR_TAP_RADIUS, MOTION_BLUR_TILE, MOTION_BLUR_VELOCITY_LIMIT,
};

/// Parâmetros do espelho em CPU (o mesmo conteúdo do uniform do WGSL, mais a chave on/off).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CpuParams {
    pub width: u32,
    pub height: u32,
    /// `shutterAngle/360`.
    pub shutter_fraction: f32,
    /// Teto da esteira em px (`screen_fraction · largura`).
    pub max_blur_px: f32,
    /// Comprimento abaixo do qual o pixel copia a entrada.
    pub early_out_px: f32,
    /// Jitter do lookup do tile, em px.
    pub jitter_px: f32,
    /// Raio do filtro em taps de cada lado.
    pub tap_radius: i32,
    /// Tolerância relativa de profundidade.
    pub depth_tolerance: f32,
    /// `(a, b)` de `z = −a/(raw − b)`; `None` = sem profundidade.
    pub depth_ab: Option<(f32, f32)>,
    /// `false` = no-op (copia a entrada).
    pub enabled: bool,
}

impl CpuParams {
    /// Parâmetros ativos com os defaults do passe.
    #[must_use]
    pub fn new(width: u32, height: u32, shutter_fraction: f32, max_blur_px: f32) -> Self {
        Self {
            width,
            height,
            shutter_fraction,
            max_blur_px,
            early_out_px: MOTION_BLUR_EARLY_OUT_PX,
            jitter_px: MOTION_BLUR_JITTER_PX,
            tap_radius: MOTION_BLUR_TAP_RADIUS,
            depth_tolerance: MOTION_BLUR_DEPTH_TOLERANCE,
            depth_ab: None,
            enabled: true,
        }
    }

    /// Parâmetros desligados (`enabled = false`).
    #[must_use]
    pub fn disabled(width: u32, height: u32) -> Self {
        Self {
            enabled: false,
            ..Self::new(width, height, 0.0, 0.0)
        }
    }

    /// Mesmos parâmetros com a linearização de profundidade do GBuffer.
    #[must_use]
    pub fn with_depth(mut self, a: f32, b: f32) -> Self {
        self.depth_ab = Some((a, b));
        self
    }

    /// `true` quando o passe pode alterar a imagem.
    #[must_use]
    pub fn active(&self) -> bool {
        self.enabled && self.max_blur_px > 0.0
    }
}

/// Hash de Wang de 32 bits, determinístico (o mesmo do WGSL).
#[must_use]
pub fn hash_u32(mut h: u32) -> u32 {
    h ^= h >> 16;
    h = h.wrapping_mul(MOTION_BLUR_HASH_MUL_1);
    h ^= h >> 15;
    h = h.wrapping_mul(MOTION_BLUR_HASH_MUL_2);
    h ^= h >> 16;
    h
}

/// Hash do pixel com uma semente (o WGSL faz a mesma conta em `u32`).
#[must_use]
pub fn hash_pixel(pixel: [u32; 2], seed: u32) -> u32 {
    hash_u32(pixel[0] ^ pixel[1].wrapping_mul(seed))
}

/// Jitter ξ ∈ [0,1) do início dos taps.
#[must_use]
pub fn tap_jitter(pixel: [u32; 2]) -> f32 {
    (hash_pixel(pixel, MOTION_BLUR_HASH_SEED_X) & 0x00FF_FFFF) as f32 / 16_777_216.0
}

/// Jitter (ηx, ηy) ∈ [0,1)² do lookup do tile.
#[must_use]
pub fn tile_jitter(pixel: [u32; 2]) -> [f32; 2] {
    let h = hash_pixel(pixel, MOTION_BLUR_HASH_SEED_Y);
    [(h & 0xFFFF) as f32 / 65_536.0, (h >> 16) as f32 / 65_536.0]
}

/// Comprimento 2D (`length` do WGSL).
#[must_use]
pub fn length2(v: [f32; 2]) -> f32 {
    (v[0] * v[0] + v[1] * v[1]).sqrt()
}

/// Zera velocidade não finita e limita o módulo das componentes.
#[must_use]
pub fn sanitize_velocity(v: [f32; 2]) -> [f32; 2] {
    let ok = v[0].is_finite() && v[1].is_finite();
    if !ok {
        return [0.0, 0.0];
    }
    [
        v[0].clamp(-MOTION_BLUR_VELOCITY_LIMIT, MOTION_BLUR_VELOCITY_LIMIT),
        v[1].clamp(-MOTION_BLUR_VELOCITY_LIMIT, MOTION_BLUR_VELOCITY_LIMIT),
    ]
}

/// Velocidade do GBuffer (UV/frame) em px/frame, já negada (§4.1).
#[must_use]
pub fn velocity_pixels(velocity: [f32; 2], width: u32, height: u32, shutter_fraction: f32) -> [f32; 2] {
    let v = sanitize_velocity(velocity);
    let w = width.max(1) as f32;
    let h = height.max(1) as f32;
    [-v[0] * w * shutter_fraction, -v[1] * h * shutter_fraction]
}

/// Codifica a direção com o sinal dobrado: `enc = (0,5·dx + 0,5, |dy|)`.
#[must_use]
pub fn fold_direction(vector: [f32; 2]) -> [f32; 2] {
    let v = sanitize_velocity(vector);
    let len = length2(v);
    if len <= MOTION_BLUR_EPSILON {
        return [0.5, 0.0];
    }
    let mut d = [v[0] / len, v[1] / len];
    if d[1] < 0.0 {
        d = [-d[0], -d[1]];
    }
    [0.5 * d[0] + 0.5, d[1]]
}

/// Desfaz [`fold_direction`]: `(2,0·enc.x − 1, enc.y)`.
#[must_use]
pub fn unfold_direction(encoded: [f32; 2]) -> [f32; 2] {
    [2.0 * encoded[0] - 1.0, encoded[1]]
}

/// Tile a partir das velocidades já em px de um conjunto de amostras.
#[must_use]
pub fn tile_from_velocities(velocities: &[[f32; 2]], max_blur_px: f32) -> [f32; 4] {
    let mut max_len = 0.0_f32;
    let mut max_vec = [0.0_f32, 0.0];
    let mut min_len = f32::INFINITY;
    for raw in velocities {
        let v = sanitize_velocity(*raw);
        let len = length2(v).min(max_blur_px);
        if len > max_len {
            max_len = len;
            max_vec = v;
        }
        min_len = min_len.min(len);
    }
    let encoded = fold_direction(max_vec);
    [encoded[0], encoded[1], max_len, min_len]
}

/// Classificação de todos os tiles (§4.1).
#[must_use]
pub fn classify_tiles(params: &CpuParams, velocity: &[[f32; 2]]) -> Vec<[f32; 4]> {
    let width = params.width.max(1);
    let height = params.height.max(1);
    assert_eq!(velocity.len(), (width * height) as usize, "velocity: {width}×{height}");
    let tiles_w = width.div_ceil(MOTION_BLUR_TILE);
    let tiles_h = height.div_ceil(MOTION_BLUR_TILE);
    let mut tiles = Vec::with_capacity((tiles_w * tiles_h) as usize);
    for ty in 0..tiles_h {
        for tx in 0..tiles_w {
            let origin = [tx * MOTION_BLUR_TILE, ty * MOTION_BLUR_TILE];
            let mut max_len = 0.0_f32;
            let mut max_vec = [0.0_f32, 0.0];
            let mut min_len = f32::INFINITY;
            for i in 0..MOTION_BLUR_SAMPLES {
                let fi = i as f32;
                let ox = ((fi * MOTION_BLUR_R2_X).fract() * MOTION_BLUR_TILE as f32).floor() as u32;
                let oy = ((fi * MOTION_BLUR_R2_Y).fract() * MOTION_BLUR_TILE as f32).floor() as u32;
                let x = (origin[0] + ox.min(MOTION_BLUR_TILE - 1)).min(width - 1);
                let y = (origin[1] + oy.min(MOTION_BLUR_TILE - 1)).min(height - 1);
                let v = velocity_pixels(velocity[(y * width + x) as usize], width, height, params.shutter_fraction);
                let len = length2(v).min(params.max_blur_px);
                if len > max_len {
                    max_len = len;
                    max_vec = v;
                }
                min_len = min_len.min(len);
            }
            let encoded = fold_direction(max_vec);
            tiles.push([encoded[0], encoded[1], max_len, min_len]);
        }
    }
    tiles
}

/// Dilatação 3×3: direção da maior magnitude e o menor mínimo (§4.2).
#[must_use]
pub fn dilate_tiles(tiles: &[[f32; 4]], tiles_w: u32, tiles_h: u32) -> Vec<[f32; 4]> {
    assert_eq!(tiles.len(), (tiles_w * tiles_h) as usize, "tiles: {tiles_w}×{tiles_h}");
    let mut out = Vec::with_capacity(tiles.len());
    for ty in 0..tiles_h {
        for tx in 0..tiles_w {
            let center = tiles[(ty * tiles_w + tx) as usize];
            let mut best_xy = [center[0], center[1]];
            let mut best_z = center[2];
            let mut min_w = center[3];
            for dy in -1..=1_i32 {
                for dx in -1..=1_i32 {
                    let qx = (tx as i32 + dx).clamp(0, tiles_w as i32 - 1) as u32;
                    let qy = (ty as i32 + dy).clamp(0, tiles_h as i32 - 1) as u32;
                    let t = tiles[(qy * tiles_w + qx) as usize];
                    if t[2] > best_z {
                        best_z = t[2];
                        best_xy = [t[0], t[1]];
                    }
                    min_w = min_w.min(t[3]);
                }
            }
            out.push([best_xy[0], best_xy[1], best_z, min_w]);
        }
    }
    out
}

/// Profundidade linear de reverse-Z (`0` = céu ⇒ [`MOTION_BLUR_FAR`]).
#[must_use]
pub fn linear_depth(raw: f32, depth_ab: Option<(f32, f32)>) -> f32 {
    let Some((a, b)) = depth_ab else {
        return MOTION_BLUR_FAR;
    };
    if !raw.is_finite() || raw.abs() > MOTION_BLUR_FAR || raw <= 0.0 || a == 0.0 {
        return MOTION_BLUR_FAR;
    }
    let z = -a / (raw - b);
    if z.is_finite() {
        z
    } else {
        MOTION_BLUR_FAR
    }
}

/// Visibilidade por profundidade: 1 = mesma superfície, 0 = passa por cima/por baixo.
#[must_use]
pub fn depth_visibility(z_center: f32, z_sample: f32, tolerance: f32) -> f32 {
    let center_far = z_center.is_nan() || z_center >= MOTION_BLUR_FAR;
    let sample_far = z_sample.is_nan() || z_sample >= MOTION_BLUR_FAR;
    if center_far && sample_far {
        return 1.0;
    }
    if center_far || sample_far {
        return 0.0;
    }
    if tolerance <= 0.0 {
        return if (z_sample - z_center).abs() <= MOTION_BLUR_EPSILON { 1.0 } else { 0.0 };
    }
    let scale = z_center.abs().max(MOTION_BLUR_EPSILON);
    (1.0 - (z_sample - z_center).abs() / (tolerance * scale)).clamp(0.0, 1.0)
}

/// Amostragem bilinear com clamp nas bordas (a mesma de [`sample_color`] no WGSL).
fn bilinear(color: &[[f32; 4]], width: u32, height: u32, pos: [f32; 2]) -> [f32; 4] {
    let base = [pos[0].floor(), pos[1].floor()];
    let f = [pos[0] - base[0], pos[1] - base[1]];
    let clamp_x = |x: i32| x.clamp(0, width as i32 - 1);
    let clamp_y = |y: i32| y.clamp(0, height as i32 - 1);
    let (x0, y0) = (clamp_x(base[0] as i32), clamp_y(base[1] as i32));
    let (x1, y1) = (clamp_x(base[0] as i32 + 1), clamp_y(base[1] as i32 + 1));
    let fetch = |x: i32, y: i32| color[(y as u32 * width + x as u32) as usize];
    let a = fetch(x0, y0);
    let b = fetch(x1, y0);
    let c = fetch(x0, y1);
    let d = fetch(x1, y1);
    [0, 1, 2, 3].map(|k| {
        let top = a[k] + (b[k] - a[k]) * f[0];
        let bottom = c[k] + (d[k] - c[k]) * f[0];
        top + (bottom - top) * f[1]
    })
}

fn depth_at(depth: &[f32], width: u32, height: u32, pos: [f32; 2]) -> f32 {
    if depth.is_empty() {
        return 0.0;
    }
    let x = (pos[0] + 0.5).floor().clamp(0.0, width as f32 - 1.0) as u32;
    let y = (pos[1] + 0.5).floor().clamp(0.0, height as f32 - 1.0) as u32;
    depth[(y * width + x) as usize]
}

fn velocity_at(velocity: &[[f32; 2]], width: u32, height: u32, pos: [f32; 2]) -> [f32; 2] {
    let x = (pos[0] + 0.5).floor().clamp(0.0, width as f32 - 1.0) as u32;
    let y = (pos[1] + 0.5).floor().clamp(0.0, height as f32 - 1.0) as u32;
    velocity[(y * width + x) as usize]
}

/// Referência completa de um frame: tiles classificados/dilatados e o filtro por pixel.
pub struct Reference<'a> {
    params: CpuParams,
    color: &'a [[f32; 4]],
    velocity: &'a [[f32; 2]],
    depth: &'a [f32],
    dilated: Vec<[f32; 4]>,
    tiles_w: u32,
    tiles_h: u32,
}

impl<'a> Reference<'a> {
    /// Classifica e dilata os tiles; `depth` pode ser vazio (sem profundidade).
    #[must_use]
    pub fn new(params: CpuParams, color: &'a [[f32; 4]], velocity: &'a [[f32; 2]], depth: &'a [f32]) -> Self {
        let width = params.width.max(1);
        let height = params.height.max(1);
        assert_eq!(color.len(), (width * height) as usize, "color: {width}×{height}");
        assert_eq!(velocity.len(), (width * height) as usize, "velocity: {width}×{height}");
        assert!(depth.is_empty() || depth.len() == (width * height) as usize, "depth: {width}×{height}");
        let tiles = classify_tiles(&params, velocity);
        let tiles_w = width.div_ceil(MOTION_BLUR_TILE);
        let tiles_h = height.div_ceil(MOTION_BLUR_TILE);
        let dilated = dilate_tiles(&tiles, tiles_w, tiles_h);
        Self {
            params,
            color,
            velocity,
            depth,
            dilated,
            tiles_w,
            tiles_h,
        }
    }

    /// Tiles já dilatados (para inspeção nos testes).
    #[must_use]
    pub fn dilated_tiles(&self) -> &[[f32; 4]] {
        &self.dilated
    }

    /// Roda o filtro em todos os pixels.
    #[must_use]
    pub fn run(&self) -> Vec<[f32; 4]> {
        let width = self.params.width.max(1);
        let height = self.params.height.max(1);
        (0..height)
            .flat_map(|y| (0..width).map(move |x| (x, y)))
            .map(|(x, y)| self.filter(x, y))
            .collect()
    }

    /// Filtro de um pixel (§4.3).
    #[must_use]
    pub fn filter(&self, x: u32, y: u32) -> [f32; 4] {
        let width = self.params.width.max(1);
        let height = self.params.height.max(1);
        let index = (y * width + x) as usize;
        let center = self.color[index];
        if !self.params.active() || self.params.tap_radius <= 0 {
            return center;
        }
        let center_px = velocity_pixels(self.velocity[index], width, height, self.params.shutter_fraction);
        let len_center = length2(center_px).min(self.params.max_blur_px);
        if len_center <= self.params.early_out_px {
            return center;
        }

        // O tile é lido com jitter determinístico de ±jitter_px (§4.3).
        let eta = tile_jitter([x, y]);
        let jitter = [(eta[0] - 0.5) * 2.0 * self.params.jitter_px, (eta[1] - 0.5) * 2.0 * self.params.jitter_px];
        let px = (x as f32 + jitter[0]).clamp(0.0, width as f32 - 1.0);
        let py = (y as f32 + jitter[1]).clamp(0.0, height as f32 - 1.0);
        let tile_x = ((px / MOTION_BLUR_TILE as f32).floor() as u32).min(self.tiles_w - 1);
        let tile_y = ((py / MOTION_BLUR_TILE as f32).floor() as u32).min(self.tiles_h - 1);
        let tile = self.dilated[(tile_y * self.tiles_w + tile_x) as usize];
        if tile[2] <= self.params.early_out_px {
            return center;
        }

        let mut dir = unfold_direction([tile[0], tile[1]]);
        let dir_len = length2(dir);
        dir = if dir_len > MOTION_BLUR_EPSILON {
            [dir[0] / dir_len, dir[1] / dir_len]
        } else {
            [center_px[0] / len_center, center_px[1] / len_center]
        };
        let min_len = tile[3].min(len_center);
        let xi = tap_jitter([x, y]);
        let radius = self.params.tap_radius.min(MOTION_BLUR_TAP_RADIUS);
        let taps = (2 * radius + 1) as usize;
        let step = len_center / radius as f32;
        let center_pos = [x as f32, y as f32];

        // Caminho barato: o tile se move em bloco (|pixels| − minPixels < 1).
        if len_center - min_len < 1.0 {
            let mut sum = [0.0_f32; 4];
            for k in -radius..=radius {
                let offset = (k as f32 + xi) * step;
                let pos = [center_pos[0] + dir[0] * offset, center_pos[1] + dir[1] * offset];
                let c = bilinear(self.color, width, height, pos);
                for channel in 0..4 {
                    sum[channel] += c[channel];
                }
            }
            let inv = 1.0 / taps as f32;
            return sum.map(|channel| channel * inv);
        }

        // Caminho caro: cone de 7 taps com visibilidade por profundidade e velocidade.
        let raw_center = if self.depth.is_empty() { 0.0 } else { self.depth[index] };
        let z_center = linear_depth(raw_center, self.params.depth_ab);
        let has_depth = self.params.depth_ab.is_some_and(|(a, _)| a != 0.0) && !self.depth.is_empty();
        let mut colors = [[0.0_f32; 4]; MOTION_BLUR_TAPS as usize];
        let mut weights = [0.0_f32; MOTION_BLUR_TAPS as usize];
        let mut depths = [MOTION_BLUR_FAR; MOTION_BLUR_TAPS as usize];
        for slot in 0..taps {
            let k = slot as i32 - radius;
            let offset = (k as f32 + xi) * step;
            let pos = [center_pos[0] + dir[0] * offset, center_pos[1] + dir[1] * offset];
            colors[slot] = bilinear(self.color, width, height, pos);
            depths[slot] = if has_depth {
                linear_depth(depth_at(self.depth, width, height, pos), self.params.depth_ab)
            } else {
                MOTION_BLUR_FAR
            };
            let sample = velocity_pixels(velocity_at(self.velocity, width, height, pos), width, height, self.params.shutter_fraction);
            let len_sample = length2(sample).min(self.params.max_blur_px);
            let vis_speed = (1.0 - (len_sample - len_center).abs() / len_center.max(1.0)).clamp(0.0, 1.0);
            let vis_depth = depth_visibility(z_center, depths[slot], self.params.depth_tolerance);
            let cone = (radius + 1 - k.abs()) as f32 / (radius + 1) as f32;
            weights[slot] = (cone * vis_speed * vis_depth).max(0.0);
        }

        // MIRROR_FILTER: amostras espelhadas com a mesma profundidade dividem o peso.
        if has_depth {
            for k in 1..=radius {
                let ip = (k + radius) as usize;
                let im = (radius - k) as usize;
                if depth_tie(depths[ip], depths[im], self.params.depth_tolerance) {
                    let average = 0.5 * (weights[ip] + weights[im]);
                    weights[ip] = average;
                    weights[im] = average;
                }
            }
        }

        let mut sum = [0.0_f32; 4];
        let mut weight_sum = 0.0_f32;
        for slot in 0..taps {
            if !weights[slot].is_finite() {
                continue;
            }
            weight_sum += weights[slot];
            for channel in 0..4 {
                sum[channel] += colors[slot][channel] * weights[slot];
            }
        }
        if weight_sum <= MOTION_BLUR_EPSILON {
            return center;
        }
        sum.map(|channel| channel / weight_sum)
    }
}

fn depth_tie(a: f32, b: f32, tolerance: f32) -> bool {
    let a_far = a.is_nan() || a >= MOTION_BLUR_FAR;
    let b_far = b.is_nan() || b >= MOTION_BLUR_FAR;
    if a_far && b_far {
        return true;
    }
    if a_far || b_far {
        return false;
    }
    (a - b).abs() <= tolerance * a.abs().max(b.abs()).max(MOTION_BLUR_EPSILON)
}

/// Roda o filtro em um frame inteiro (atalho de [`Reference`]).
#[must_use]
pub fn apply(params: CpuParams, color: &[[f32; 4]], velocity: &[[f32; 2]], depth: &[f32]) -> Vec<[f32; 4]> {
    Reference::new(params, color, velocity, depth).run()
}

/// Hash FNV-1a dos bits de uma imagem (determinismo dos testes).
#[must_use]
pub fn frame_hash(image: &[[f32; 4]]) -> u64 {
    let mut hash = 0xCBF2_9CE4_8422_2325_u64;
    for texel in image {
        for channel in texel {
            for byte in channel.to_bits().to_le_bytes() {
                hash ^= u64::from(byte);
                hash = hash.wrapping_mul(0x0000_0100_0000_01B3);
            }
        }
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f32, b: f32, tol: f32) -> bool {
        (a - b).abs() <= tol
    }

    fn frame(width: u32, height: u32, color: [f32; 4], velocity: [f32; 2]) -> (Vec<[f32; 4]>, Vec<[f32; 2]>) {
        (vec![color; (width * height) as usize], vec![velocity; (width * height) as usize])
    }

    #[test]
    fn desligado_e_blur_zero_copiam_a_entrada_bit_a_bit() {
        // Cor com −0,0 e NaN: a cópia tem de preservar os bits exatos, não só o valor.
        let color = vec![
            [0.25, 0.5, 0.75, 1.0],
            [-0.0, f32::NAN, 1.0e-8, 2.0],
            [3.0, 4.0, 5.0, 6.0],
            [0.125, 0.25, 0.5, 1.0],
            [7.0, 8.0, 9.0, 10.0],
            [0.0, 0.0, 0.0, 0.0],
        ];
        let velocity = vec![[0.25, -0.5]; 6];
        let off = CpuParams::disabled(3, 2);
        let zero = CpuParams::new(3, 2, 0.5, 0.0);
        for params in [off, zero] {
            let out = apply(params, &color, &velocity, &[]);
            for (got, want) in out.iter().zip(&color) {
                for channel in 0..4 {
                    assert_eq!(got[channel].to_bits(), want[channel].to_bits(), "canal {channel}");
                }
            }
        }
    }

    #[test]
    fn direcao_dobra_o_sinal_e_volta_ao_vetor_unitario() {
        // [3,4] → unitário (0,6; 0,8) → enc (0,8; 0,8): (2·0,8−1, 0,8) = (0,6; 0,8).
        let up = fold_direction([3.0, 4.0]);
        assert!(close(up[0], 0.8, 1e-6) && close(up[1], 0.8, 1e-6), "{up:?}");
        let back = unfold_direction(up);
        assert!(close(back[0], 0.6, 1e-6) && close(back[1], 0.8, 1e-6), "{back:?}");
        // [3,−4] → dobrado para (−0,6; 0,8) → enc (0,2; 0,8).
        let down = fold_direction([3.0, -4.0]);
        assert!(close(down[0], 0.2, 1e-6) && close(down[1], 0.8, 1e-6), "{down:?}");
        let back = unfold_direction(down);
        assert!(close(back[0], -0.6, 1e-6) && close(back[1], 0.8, 1e-6), "{back:?}");
        // Vetor nulo e NaN: direção neutra, sem divisão por zero.
        assert_eq!(fold_direction([0.0, 0.0]), [0.5, 0.0]);
        assert_eq!(fold_direction([f32::NAN, 1.0]), [0.5, 0.0]);
    }

    #[test]
    fn tile_guarda_a_maior_magnitude_e_o_menor_minimo() {
        // Amostras em px: (3,4) tem 5 px; (0,0) tem 0; (1,0) tem 1. Teto 10 px.
        let tile = tile_from_velocities(&[[3.0, 4.0], [0.0, 0.0], [1.0, 0.0]], 10.0);
        assert!(close(tile[0], 0.8, 1e-6) && close(tile[1], 0.8, 1e-6), "{tile:?}");
        assert!(close(tile[2], 5.0, 1e-6) && close(tile[3], 0.0, 1e-6), "{tile:?}");
        // Com teto de 4 px, a máxima magnitude satura em 4 (a direção continua a mesma).
        let capped = tile_from_velocities(&[[3.0, 4.0], [0.0, 0.0]], 4.0);
        assert!(close(capped[2], 4.0, 1e-6) && close(capped[3], 0.0, 1e-6), "{capped:?}");
        // Tile com uma só amostra para baixo: direção dobrada.
        let down = tile_from_velocities(&[[3.0, -4.0]], 10.0);
        assert!(close(down[0], 0.2, 1e-6) && close(down[1], 0.8, 1e-6), "{down:?}");
    }

    #[test]
    fn dilate_propaga_a_maior_velocidade_e_o_menor_minimo() {
        // Três tiles em linha: o do meio é o mais rápido (5 px, direção 0,8/0,8).
        let tiles = vec![[0.5, 0.0, 1.0, 1.0], [0.8, 0.8, 5.0, 0.5], [0.2, 0.8, 2.0, 2.0]];
        let out = dilate_tiles(&tiles, 3, 1);
        for (index, tile) in out.iter().enumerate() {
            assert!(close(tile[0], 0.8, 1e-6) && close(tile[1], 0.8, 1e-6), "tile {index}: {tile:?}");
            assert!(close(tile[2], 5.0, 1e-6), "tile {index}: z = {}", tile[2]);
            assert!(close(tile[3], 0.5, 1e-6), "tile {index}: w = {}", tile[3]);
        }
    }

    #[test]
    fn cor_uniforme_preserva_energia_e_fica_nos_limites() {
        // 9×9 cinza de quarto: qualquer média ponderada devolve exatamente o mesmo cinza.
        let (color, velocity) = frame(9, 9, [0.25, 0.5, 0.75, 1.0], [0.25, 0.0]);
        // v = 0,25 UV/frame × 9 px × 0,5 = 1,125 px ⇒ passa do early-out de 0,8 px.
        let out = apply(CpuParams::new(9, 9, 0.5, 4.0), &color, &velocity, &[]);
        for texel in &out {
            for (channel, expected) in texel.iter().zip([0.25, 0.5, 0.75, 1.0]) {
                assert!(close(*channel, expected, 1e-6), "{texel:?}");
            }
        }
        // Impulso: a saída fica entre o mínimo e o máximo da entrada (sem ringing).
        let mut impulse = vec![[0.0_f32, 0.0, 0.0, 1.0]; 81];
        impulse[40] = [1.0, 1.0, 1.0, 1.0];
        let out = apply(CpuParams::new(9, 9, 0.5, 4.0), &impulse, &velocity, &[]);
        for texel in &out {
            for channel in 0..3 {
                assert!((0.0..=1.0).contains(&texel[channel]), "{texel:?}");
            }
        }
    }

    #[test]
    fn caminho_barato_mistura_a_borda_em_vez_de_copiar() {
        // Uma faixa vertical 0|1 com 1,125 px de esteira (0,25 UV × 9 px × obturador 0,5): os 7
        // taps de x=4 caem dos dois lados da borda, então a saída é estritamente entre 0 e 1.
        let mut color = vec![[0.0_f32, 0.0, 0.0, 1.0]; 9];
        for texel in color.iter_mut().skip(4) {
            *texel = [1.0, 1.0, 1.0, 1.0];
        }
        let velocity = vec![[0.25_f32, 0.0]; 9];
        let out = apply(CpuParams::new(9, 1, 0.5, 4.0), &color, &velocity, &[]);
        let mixed = out[4][0];
        assert!(mixed > 0.0 && mixed < 1.0, "borda = {mixed}");
        // Fora da esteira (x = 0 e x = 8) a saída continua sendo a entrada.
        assert_eq!(out[0][0].to_bits(), 0.0_f32.to_bits());
        assert_eq!(out[8][0], 1.0);
    }

    #[test]
    fn determinismo_em_tres_execucoes() {
        let width = 24;
        let height = 24;
        let mut color = Vec::with_capacity((width * height) as usize);
        let mut velocity = Vec::with_capacity((width * height) as usize);
        let mut depth = Vec::with_capacity((width * height) as usize);
        for y in 0..height {
            for x in 0..width {
                let t = (x + y) % 7;
                color.push([t as f32 * 0.1, (x % 5) as f32 * 0.2, (y % 3) as f32 * 0.3, 1.0]);
                velocity.push([(t as f32 - 3.0) * 0.02, ((x % 4) as f32 - 1.5) * 0.015]);
                depth.push(0.2 + (y as f32 / height as f32) * 0.6);
            }
        }
        let params = CpuParams::new(width, height, 0.5, 8.0).with_depth(-0.1, 0.0);
        let hashes: Vec<u64> = (0..3).map(|_| frame_hash(&apply(params, &color, &velocity, &depth))).collect();
        assert_eq!(hashes[0], hashes[1]);
        assert_eq!(hashes[1], hashes[2]);
        assert_ne!(hashes[0], 0);
    }

    #[test]
    fn borda_numerica_nan_infinito_e_velocidade_gigante() {
        let width = 5;
        let height = 2;
        let color = vec![[0.5_f32, 0.5, 0.5, 1.0]; (width * height) as usize];
        let mut velocity = vec![[0.0_f32, 0.0]; (width * height) as usize];
        velocity[0] = [f32::NAN, 0.0];
        velocity[1] = [f32::INFINITY, 0.0];
        velocity[2] = [1.0e30, -1.0e30];
        velocity[3] = [0.25, 0.0];
        // Sem profundidade, o clamp do teto (2 px) mantém a saída finita e dentro da entrada.
        let out = apply(CpuParams::new(width, height, 0.5, 2.0), &color, &velocity, &[]);
        for (index, texel) in out.iter().enumerate() {
            for channel in 0..3 {
                assert!(texel[channel].is_finite(), "pixel {index}: {texel:?}");
                assert!((0.0..=0.5).contains(&texel[channel]), "pixel {index}: {texel:?}");
            }
            assert_eq!(texel[3], 1.0, "pixel {index}: alfa");
        }
        // O pixel com NaN é tratado como velocidade zero: copia a entrada.
        for channel in 0..4 {
            assert_eq!(out[0][channel].to_bits(), color[0][channel].to_bits());
        }
        // Profundidade: mesma superfície = 1; 10 % de tolerância com 100 % de diferença = 0.
        assert_eq!(depth_visibility(0.25, 0.25, 0.1), 1.0);
        assert_eq!(depth_visibility(0.25, 0.5, 0.1), 0.0);
        assert_eq!(depth_visibility(MOTION_BLUR_FAR, MOTION_BLUR_FAR, 0.1), 1.0);
        assert_eq!(depth_visibility(MOTION_BLUR_FAR, 0.25, 0.1), 0.0);
    }

    #[test]
    fn jitter_eh_estavel_fica_em_zero_um_e_o_pixel_origem_e_literal() {
        // Hash de Wang de (0,0) com qualquer semente é 0 ⇒ jitter 0.
        assert_eq!(hash_pixel([0, 0], MOTION_BLUR_HASH_SEED_X), 0);
        assert_eq!(tap_jitter([0, 0]), 0.0);
        assert_eq!(tile_jitter([0, 0]), [0.0, 0.0]);
        for pixel in [[1, 0], [7, 13], [1919, 1079]] {
            let a = tap_jitter(pixel);
            let b = tap_jitter(pixel);
            assert_eq!(a, b, "pixel {pixel:?}");
            assert!((0.0..1.0).contains(&a), "pixel {pixel:?}: {a}");
            let eta = tile_jitter(pixel);
            for value in eta {
                assert!((0.0..1.0).contains(&value), "pixel {pixel:?}: {eta:?}");
            }
        }
    }
}
