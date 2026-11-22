//! Cenas e raios sintéticos determinísticos para testes e benchmark de RT (sem aleatoriedade fora
//! da semente fixa).

/// Gerador congruencial linear (Numerical Recipes), semente fixa ⇒ sequência reproduzível.
#[derive(Debug, Clone)]
pub struct Lcg(u32);

impl Lcg {
    #[must_use]
    pub fn new(seed: u32) -> Self {
        Self(seed)
    }

    /// Próximo `f32` em `[0, 1)`.
    pub fn next_f32(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.0 >> 8) as f32 / 16_777_216.0
    }
}

/// Malha `(posições, índices)`.
pub type Mesh = (Vec<[f32; 3]>, Vec<u32>);

/// "Cidade" de caixas: grade `side × side` (passo `pitch`), base `footprint`, alturas pseudo-aleatórias em
/// `[h_min, h_max]`, mais um piso de 2 triângulos. Triângulos: `side² · 12 + 2`.
#[must_use]
pub fn box_city(side: usize, pitch: f32, footprint: f32, h_min: f32, h_max: f32, seed: u32) -> Mesh {
    let mut rng = Lcg::new(seed);
    let mut positions = Vec::with_capacity(side * side * 8 + 4);
    let mut indices = Vec::with_capacity(side * side * 36 + 6);
    let extent = side as f32 * pitch;
    let ground = [[0.0, 0.0, 0.0], [extent, 0.0, 0.0], [extent, extent, 0.0], [0.0, extent, 0.0]];
    positions.extend_from_slice(&ground);
    indices.extend_from_slice(&[0, 1, 2, 0, 2, 3]);
    for gy in 0..side {
        for gx in 0..side {
            let x0 = gx as f32 * pitch + (pitch - footprint) * 0.5;
            let y0 = gy as f32 * pitch + (pitch - footprint) * 0.5;
            let h = h_min + (h_max - h_min) * rng.next_f32();
            push_box(&mut positions, &mut indices, [x0, y0, 0.0], [x0 + footprint, y0 + footprint, h]);
        }
    }
    (positions, indices)
}

/// Caixa alinhada aos eixos (8 vértices, 12 triângulos).
pub fn push_box(positions: &mut Vec<[f32; 3]>, indices: &mut Vec<u32>, min: [f32; 3], max: [f32; 3]) {
    let base = positions.len() as u32;
    for corner in 0..8u32 {
        positions.push([
            if corner & 1 == 0 { min[0] } else { max[0] },
            if corner & 2 == 0 { min[1] } else { max[1] },
            if corner & 4 == 0 { min[2] } else { max[2] },
        ]);
    }
    // Pares de triângulos por face (índices de canto 0..8: bit0 = x, bit1 = y, bit2 = z).
    const QUADS: [[u32; 4]; 6] = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    for q in QUADS {
        indices.extend_from_slice(&[base + q[0], base + q[1], base + q[2], base + q[0], base + q[2], base + q[3]]);
    }
}

/// Direção uniforme no hemisfério `+Z` (z > 0).
pub fn hemisphere_dir(rng: &mut Lcg) -> [f32; 3] {
    let z = rng.next_f32().max(1e-3);
    let phi = std::f32::consts::TAU * rng.next_f32();
    let r = (1.0 - z * z).max(0.0).sqrt();
    [r * phi.cos(), r * phi.sin(), z]
}

/// Direção uniforme na esfera.
pub fn sphere_dir(rng: &mut Lcg) -> [f32; 3] {
    let z = 2.0 * rng.next_f32() - 1.0;
    let phi = std::f32::consts::TAU * rng.next_f32();
    let r = (1.0 - z * z).max(0.0).sqrt();
    [r * phi.cos(), r * phi.sin(), z]
}
