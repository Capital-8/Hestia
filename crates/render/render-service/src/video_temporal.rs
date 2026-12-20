//! Redução de ruído temporal em HDR para vídeo (`G-render-captura`).
//!
//! Evita o "borbulhamento" quadro a quadro combinando o quadro atual (após limpeza espacial)
//! com o quadro anterior reprojetado, usando três travas de rejeição para não gerar fantasmas:
//! 1. Corte de cena / mudança de resolução reinicia o histórico imediatamente;
//! 2. Desoclusão geométrica rejeita quando `dot(n_cur, n_prev) < normal_dot_min` ou
//!    `max(|albedo_cur - albedo_prev|) > albedo_diff_max`;
//! 3. Recorte por variância da vizinhança `3×3` (`[μ − γσ, μ + γσ]`) do quadro atual garante que
//!    o histórico nunca arraste sombras ou reflexos antigos em superfícies em movimento.

use render_post::oidn::{f16_bits_to_f32, f32_to_f16_bits};

/// Parâmetros padrão do acumulador temporal HDR de vídeo.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VideoTemporalParams {
    /// Peso do quadro atual na mistura exponencial (`0,25` = ~4 quadros efetivos, sem arrasto).
    pub alpha: f32,
    /// Cosseno mínimo entre a normal atual e a normal anterior para aceitar o histórico.
    pub normal_dot_min: f32,
    /// Diferença máxima por canal de albedo antes de tratar o pixel como desocluído.
    pub albedo_diff_max: f32,
    /// Largura da caixa de variância `3×3` em desvios-padrão (`γ`).
    pub variance_gamma: f32,
}

impl Default for VideoTemporalParams {
    fn default() -> Self {
        Self {
            alpha: 0.25,
            normal_dot_min: 0.90,
            albedo_diff_max: 0.12,
            variance_gamma: 1.5,
        }
    }
}

/// Estado persistente do histórico temporal HDR (`RGBA16F` já empacotado + guias).
#[derive(Debug, Default)]
pub struct VideoTemporalAccumulator {
    width: u32,
    height: u32,
    prev_rgb: Vec<f32>,
    prev_albedo: Vec<f32>,
    prev_normal: Vec<f32>,
    history_len: Vec<u16>,
    params: VideoTemporalParams,
}

impl VideoTemporalAccumulator {
    /// Cria um acumulador vazio com os parâmetros informados.
    #[must_use]
    pub fn new(params: VideoTemporalParams) -> Self {
        Self {
            params,
            ..Self::default()
        }
    }

    /// Limpa o histórico (chamado em cortes de cena ou nova sequência).
    pub fn reset(&mut self) {
        self.prev_rgb.clear();
        self.prev_albedo.clear();
        self.prev_normal.clear();
        self.history_len.clear();
        self.width = 0;
        self.height = 0;
    }

    /// Acumula o quadro atual em RGB `f32` linear usando guias de albedo e normal.
    ///
    /// `shift_px` permite passar um deslocamento global `(dx, dy)` de reprojeção quando não há
    /// vetor de movimento por pixel; `(0.0, 0.0)` reprojeta na mesma coordenada protegida pelas
    /// travas de normal, albedo e caixa de variância `3×3`.
    pub fn accumulate_rgb32(
        &mut self,
        width: u32,
        height: u32,
        cur_rgb: &mut [f32],
        cur_albedo: &[f32],
        cur_normal: &[f32],
        is_cut: bool,
        shift_px: (f32, f32),
    ) {
        let px_count = (width as usize).saturating_mul(height as usize);
        if px_count == 0 || cur_rgb.len() < px_count * 3 {
            return;
        }
        let has_guides = cur_albedo.len() >= px_count * 3 && cur_normal.len() >= px_count * 3;
        let same_shape = self.width == width && self.height == height && self.prev_rgb.len() == px_count * 3;
        if is_cut || !same_shape {
            self.width = width;
            self.height = height;
            self.prev_rgb = cur_rgb[..px_count * 3].to_vec();
            self.prev_albedo = if has_guides { cur_albedo[..px_count * 3].to_vec() } else { Vec::new() };
            self.prev_normal = if has_guides { cur_normal[..px_count * 3].to_vec() } else { Vec::new() };
            self.history_len = vec![1; px_count];
            return;
        }

        let w = width as usize;
        let h = height as usize;
        let p = self.params;
        let mut out_rgb = vec![0.0_f32; px_count * 3];
        let mut out_len = vec![1_u16; px_count];
        let sx = shift_px.0.round() as i32;
        let sy = shift_px.1.round() as i32;

        for y in 0..h {
            let py = y as i32 - sy;
            for x in 0..w {
                let idx = y * w + x;
                let o = idx * 3;
                let c_cur = [cur_rgb[o], cur_rgb[o + 1], cur_rgb[o + 2]];

                let px = x as i32 - sx;
                if px < 0 || py < 0 || px >= w as i32 || py >= h as i32 {
                    out_rgb[o..o + 3].copy_from_slice(&c_cur);
                    continue;
                }
                let prev_idx = (py as usize) * w + (px as usize);
                let po = prev_idx * 3;

                // Trava de desoclusão por normal e albedo.
                if has_guides && self.prev_albedo.len() == px_count * 3 && self.prev_normal.len() == px_count * 3 {
                    let dot_n = cur_normal[o] * self.prev_normal[po]
                        + cur_normal[o + 1] * self.prev_normal[po + 1]
                        + cur_normal[o + 2] * self.prev_normal[po + 2];
                    let da = (cur_albedo[o] - self.prev_albedo[po])
                        .abs()
                        .max((cur_albedo[o + 1] - self.prev_albedo[po + 1]).abs())
                        .max((cur_albedo[o + 2] - self.prev_albedo[po + 2]).abs());
                    if dot_n < p.normal_dot_min || da > p.albedo_diff_max {
                        out_rgb[o..o + 3].copy_from_slice(&c_cur);
                        continue;
                    }
                }

                // Estatística local 3×3 (média + desvio-padrão) do quadro atual para recorte sem fantasma.
                let mut m1 = [0.0_f32; 3];
                let mut m2 = [0.0_f32; 3];
                let mut count = 0.0_f32;
                let y0 = y.saturating_sub(1);
                let y1 = (y + 1).min(h - 1);
                let x0 = x.saturating_sub(1);
                let x1 = (x + 1).min(w - 1);
                for ny in y0..=y1 {
                    for nx in x0..=x1 {
                        let no = (ny * w + nx) * 3;
                        for c in 0..3 {
                            let v = cur_rgb[no + c];
                            m1[c] += v;
                            m2[c] += v * v;
                        }
                        count += 1.0;
                    }
                }
                let inv_c = 1.0 / count.max(1.0);
                let prev_hist = f32::from(self.history_len[prev_idx]).max(1.0);
                // No início da acumulação usa média móvel exata (1/(k+1)); em regime estacionário usa `alpha`.
                let weight_cur = (1.0 / (prev_hist + 1.0)).max(p.alpha);
                for c in 0..3 {
                    let mu = m1[c] * inv_c;
                    let var = (m2[c] * inv_c - mu * mu).max(0.0);
                    let sigma = var.sqrt();
                    let lo = (mu - p.variance_gamma * sigma).max(0.0);
                    let hi = mu + p.variance_gamma * sigma;
                    let hist = self.prev_rgb[po + c].clamp(lo, hi);
                    out_rgb[o + c] = hist * (1.0 - weight_cur) + c_cur[c] * weight_cur;
                }
                out_len[idx] = self.history_len[prev_idx].saturating_add(1).min(32);
            }
        }

        cur_rgb[..px_count * 3].copy_from_slice(&out_rgb);
        self.prev_rgb = out_rgb;
        if has_guides {
            self.prev_albedo = cur_albedo[..px_count * 3].to_vec();
            self.prev_normal = cur_normal[..px_count * 3].to_vec();
        }
        self.history_len = out_len;
    }

    /// Adaptação direta para o buffer `RGBA16F` retornado pelo estágio OIDN do pipeline de vídeo.
    pub fn accumulate_packed_rgba16f(
        &mut self,
        width: u32,
        height: u32,
        packed_rgba16f: &mut [u8],
        raw_albedo_rgba16f: &[u8],
        raw_normal_rgba16f: &[u8],
        is_cut: bool,
    ) {
        let px_count = (width as usize).saturating_mul(height as usize);
        if packed_rgba16f.len() < px_count * 8 {
            return;
        }
        let mut rgb = Vec::with_capacity(px_count * 3);
        for px in packed_rgba16f.chunks_exact(8).take(px_count) {
            rgb.push(f16_bits_to_f32(u16::from_le_bytes([px[0], px[1]])));
            rgb.push(f16_bits_to_f32(u16::from_le_bytes([px[2], px[3]])));
            rgb.push(f16_bits_to_f32(u16::from_le_bytes([px[4], px[5]])));
        }
        let decode_guide = |bytes: &[u8]| -> Vec<f32> {
            if bytes.len() < px_count * 8 {
                return Vec::new();
            }
            let mut out = Vec::with_capacity(px_count * 3);
            for px in bytes.chunks_exact(8).take(px_count) {
                out.push(f16_bits_to_f32(u16::from_le_bytes([px[0], px[1]])));
                out.push(f16_bits_to_f32(u16::from_le_bytes([px[2], px[3]])));
                out.push(f16_bits_to_f32(u16::from_le_bytes([px[4], px[5]])));
            }
            out
        };
        let albedo = decode_guide(raw_albedo_rgba16f);
        let normal = decode_guide(raw_normal_rgba16f);
        self.accumulate_rgb32(width, height, &mut rgb, &albedo, &normal, is_cut, (0.0, 0.0));
        for (px, c) in packed_rgba16f.chunks_exact_mut(8).take(px_count).zip(rgb.chunks_exact(3)) {
            let r = f32_to_f16_bits(c[0].max(0.0)).to_le_bytes();
            let g = f32_to_f16_bits(c[1].max(0.0)).to_le_bytes();
            let b = f32_to_f16_bits(c[2].max(0.0)).to_le_bytes();
            px[0..2].copy_from_slice(&r);
            px[2..4].copy_from_slice(&g);
            px[4..6].copy_from_slice(&b);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn variance(vals: &[f32]) -> f32 {
        let n = vals.len() as f32;
        let mu = vals.iter().sum::<f32>() / n;
        vals.iter().map(|v| (v - mu) * (v - mu)).sum::<f32>() / n
    }

    #[test]
    fn sequencia_estatica_reduz_variancia_sem_vies_de_brilho() {
        let (w, h) = (16_u32, 16_u32);
        let n = (w * h) as usize;
        let albedo = vec![0.5_f32; n * 3];
        let mut normal = Vec::with_capacity(n * 3);
        for _ in 0..n {
            normal.extend_from_slice(&[0.0, 0.0, 1.0]);
        }

        let mut acc = VideoTemporalAccumulator::new(VideoTemporalParams {
            alpha: 0.2,
            ..VideoTemporalParams::default()
        });
        let base = 0.6_f32;
        let mut seed = 0x1234_5678_u32;
        let mut raw_luma = Vec::new();
        let mut acc_luma = Vec::new();
        let mut raw_sum = 0.0_f64;
        let mut acc_sum = 0.0_f64;
        let mut sum_count = 0_usize;

        for frame_idx in 0..16_u32 {
            let mut rgb = Vec::with_capacity(n * 3);
            for _ in 0..n {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = (((seed >> 8) as f32) / 16_777_216.0 - 0.5) * 0.16;
                let v = (base + noise).max(0.0);
                rgb.extend_from_slice(&[v, v, v]);
            }
            if frame_idx >= 4 {
                raw_luma.push(rgb[0]);
                raw_sum += rgb.chunks_exact(3).map(|c| f64::from(c[0])).sum::<f64>();
                sum_count += n;
            }
            acc.accumulate_rgb32(w, h, &mut rgb, &albedo, &normal, false, (0.0, 0.0));
            if frame_idx >= 4 {
                acc_luma.push(rgb[0]);
                acc_sum += rgb.chunks_exact(3).map(|c| f64::from(c[0])).sum::<f64>();
            }
        }

        let v_raw = variance(&raw_luma);
        let v_acc = variance(&acc_luma);
        let mean_raw = (raw_sum / sum_count as f64) as f32;
        let mean_acc = (acc_sum / sum_count as f64) as f32;
        assert!(v_acc < v_raw * 0.4, "v_acc={v_acc:.6} deveria ser < 0.4 * v_raw={v_raw:.6}");
        assert!((mean_acc - mean_raw).abs() / mean_raw < 0.005, "vies de brilho: {mean_acc} vs {mean_raw}");
    }

    #[test]
    fn desoclusao_e_corte_de_cena_rejeitam_historico() {
        let (w, h) = (4_u32, 4_u32);
        let n = (w * h) as usize;
        let mut acc = VideoTemporalAccumulator::new(VideoTemporalParams::default());
        let mut rgb0 = vec![0.1_f32; n * 3];
        let albedo0 = vec![0.2_f32; n * 3];
        let mut normal0 = Vec::with_capacity(n * 3);
        for _ in 0..n {
            normal0.extend_from_slice(&[0.0, 0.0, 1.0]);
        }
        acc.accumulate_rgb32(w, h, &mut rgb0, &albedo0, &normal0, false, (0.0, 0.0));

        // Albedo mudou drasticamente: deve rejeitar o histórico e manter o quadro novo.
        let mut rgb1 = vec![0.9_f32; n * 3];
        let albedo1 = vec![0.8_f32; n * 3];
        acc.accumulate_rgb32(w, h, &mut rgb1, &albedo1, &normal0, false, (0.0, 0.0));
        assert!((rgb1[0] - 0.9).abs() < 1e-5, "desoclusao falhou: rgb1={}", rgb1[0]);

        // Corte de cena: mesmo com guias iguais, descarta histórico completamente.
        let mut rgb2 = vec![0.3_f32; n * 3];
        acc.accumulate_rgb32(w, h, &mut rgb2, &albedo1, &normal0, true, (0.0, 0.0));
        assert!((rgb2[0] - 0.3).abs() < 1e-5, "corte falhou: rgb2={}", rgb2[0]);
    }
}
