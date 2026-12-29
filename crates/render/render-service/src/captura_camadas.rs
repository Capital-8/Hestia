//! Camadas da imagem final calculadas em resolução menor (coleta difusa e névoa) e o ajuste de dimensões.
//!
//! Separado de `captura_blocos` porque o frame graph usa estas peças também no worker web, onde o
//! laço de blocos (host nativo) não entra na compilação.

use render_raster::pathtrace_tile::BlocoCaptura;

/// Maior quadro da coleta difusa da captura (a indireta é de baixa frequência; a reamostragem segue a geometria).
// fonte: calibração Casa Vitrine (2026-12-15) — 1080p mantém contato nítido em QHD e cabe em ~200 MB na captura.
pub const GATHER_MAX_WIDTH: u32 = 1920;
/// Altura máxima da coleta difusa da captura.
// fonte: calibração Casa Vitrine (2026-12-15) — par 16:9 de `GATHER_MAX_WIDTH`.
pub const GATHER_MAX_HEIGHT: u32 = 1080;
/// Raios por célula da coleta da captura (a prévia parada usa 24).
// fonte: calibração Casa Vitrine (2026-12-15) — 48 raios + filtro ficam a menos de 1 ΔE da referência de 200 spp.
pub const GATHER_SAMPLES: u32 = 48;

/// Quadros com jitter da névoa da captura (a prévia os junta no TAA; 16 passos da marcha × 16 fases).
pub const FOG_FRAMES: u32 = 16;

/// Névoa/raios de sol da imagem inteira: `rgb` = luz espalhada, `a` = transmitância do fundo.
#[derive(Debug, Clone, PartialEq)]
pub struct FogLayer {
    width: u32,
    height: u32,
    rgba: Vec<[f32; 4]>,
    frames: u32,
}

impl FogLayer {
    #[must_use]
    pub fn new(width: u32, height: u32) -> Self {
        Self {
            width,
            height,
            rgba: vec![[0.0; 4]; width as usize * height as usize],
            frames: 0,
        }
    }

    /// Soma um quadro lido da GPU (RGBA16F sem preenchimento de linha).
    pub fn add(&mut self, rgba16f: &[u8]) {
        for (px, raw) in self.rgba.iter_mut().zip(rgba16f.chunks_exact(8)) {
            for (c, v) in px.iter_mut().enumerate() {
                let value = render_post::oidn::f16_bits_to_f32(u16::from_le_bytes([raw[c * 2], raw[c * 2 + 1]]));
                *v += if value.is_finite() { value.max(0.0) } else { 0.0 };
            }
        }
        self.frames += 1;
    }

    /// Média dos quadros somados; `None` se nenhum chegou.
    #[must_use]
    pub fn finish(mut self) -> Option<Self> {
        if self.frames == 0 {
            return None;
        }
        let inv = 1.0 / self.frames as f32;
        for px in &mut self.rgba {
            for v in px {
                *v *= inv;
            }
        }
        self.frames = 1;
        Some(self)
    }

    fn sample(&self, u: f32, v: f32) -> [f32; 4] {
        let x = (u * self.width as f32 - 0.5).clamp(0.0, (self.width - 1) as f32);
        let y = (v * self.height as f32 - 0.5).clamp(0.0, (self.height - 1) as f32);
        let (x0, y0) = (x as usize, y as usize);
        let (x1, y1) = ((x0 + 1).min(self.width as usize - 1), (y0 + 1).min(self.height as usize - 1));
        let (fx, fy) = (x - x0 as f32, y - y0 as f32);
        let at = |px: usize, py: usize| self.rgba[py * self.width as usize + px];
        let (a, b, c, d) = (at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1));
        std::array::from_fn(|i| (a[i] * (1.0 - fx) + b[i] * fx) * (1.0 - fy) + (c[i] * (1.0 - fx) + d[i] * fx) * fy)
    }

    /// `HDR = HDR · transmitância + luz espalhada` na região válida do bloco (mesma conta da prévia). O quarto
    /// canal do acumulador (variância/marca de vidro) não muda.
    pub fn apply_to_tile(&self, tile: BlocoCaptura, tile_stride_w: u32, target: (u32, u32), accum: &mut [[f32; 4]]) {
        for ly in 0..tile.height {
            let v = ((tile.y + ly) as f32 + 0.5) / target.1 as f32;
            for lx in 0..tile.width {
                let fog = self.sample(((tile.x + lx) as f32 + 0.5) / target.0 as f32, v);
                let px = &mut accum[(ly * tile_stride_w + lx) as usize];
                for c in 0..3 {
                    px[c] = px[c] * fog[3] + fog[c];
                }
            }
        }
    }
}

/// Tamanho do G-buffer da coleta para um alvo `(largura, altura)`, preservando a proporção.
#[must_use]
pub fn gather_dimensions(target_w: u32, target_h: u32) -> (u32, u32) {
    clamp_dimensions_aspect(target_w, target_h, GATHER_MAX_WIDTH, GATHER_MAX_HEIGHT)
}

/// Reduz `(w, h)` para caber em `(max_w, max_h)` sem perder a proporção (mínimo 2×2).
pub(crate) fn clamp_dimensions_aspect(w: u32, h: u32, max_w: u32, max_h: u32) -> (u32, u32) {
    let w = w.max(2);
    let h = h.max(2);
    if w <= max_w && h <= max_h {
        return (w, h);
    }
    let scale = (max_w as f64 / w as f64).min(max_h as f64 / h as f64);
    let out_w = ((w as f64 * scale).round() as u32).clamp(2, max_w);
    let out_h = ((h as f64 * scale).round() as u32).clamp(2, max_h);
    (out_w, out_h)
}
