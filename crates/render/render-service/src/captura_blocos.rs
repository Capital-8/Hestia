//! Captura progressiva em blocos centro-para-fora (`V-Ray style`) para imagem final ("Capturar imagem").
//!
//! Pipeline em três passos limitando VRAM por bloco (mesmo em 4K na RX 580):
//! 0. **Prévia granulada imediata** (`<= 960×540`, `2 spp`): quadro completo rascunhado publicado logo
//!    no início em `LiveOutput` e na superfície nativa.
//! 1. **Blocos 64×64 do centro para as bordas**: sub-frustum exato em `TileCaptureTargets` (`64×64`),
//!    amostragem adaptativa por variância Welford + fio de CPU paralelo com [`render_post::oidn::OidnSession`]
//!    limpando e substituindo bloco a bloco na tela (mantendo prévia limpa durante a renderização).
//! 2. **Finalização sem costuras**: uma passada global de [`render_post::oidn::OidnSession`] sobre o buffer HDR linear
//!    completo (se habilitado) + pós-processamento/tonemap Hestia na resolução alvo.

use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

use render_post::oidn::{f32_to_f16_bits, OidnBuffers};
use render_raster::pathtrace_tile::{gerar_blocos_centro_para_fora, BlocoCaptura, COARSE_PASS_MAX_HEIGHT, COARSE_PASS_MAX_WIDTH};

use crate::frame_graph::{Frame, FrameStats};
use crate::job::{LiveFrame, LiveOutput};

/// Intervalo mínimo (~12 Hz) entre publicações de tela durante a substituição dos blocos.
pub const CAPTURE_BLOCK_PUBLISH_INTERVAL_MS: u64 = 80;
/// Largura máxima da prévia ao vivo durante captura 4K (`LiveOutput` WS/SHM não desperdiça banda).
pub const CAPTURE_LIVE_PREVIEW_MAX_W: u32 = 1920;
/// Altura máxima da prévia ao vivo durante captura 4K.
pub const CAPTURE_LIVE_PREVIEW_MAX_H: u32 = 1080;

/// Quadro `RGBA8` da prévia usado como fundo da captura em blocos até cada bloco ficar pronto.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuadroBase {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

/// Estado retido quando a Pass 2 (OIDN global + tonemap final) corre numa fase separada do job (`Denoising`).
pub struct PendingTiledOidn {
    pub width: u32,
    pub height: u32,
    pub buffers: OidnBuffers,
    pub frozen_ev: Option<f32>,
    pub awb_bytes: Option<[u8; 16]>,
    pub stats_base: FrameStats,
    /// `true` quando todas as faixas horizontais já foram limpas em paralelo durante o traçado.
    pub already_denoised: bool,
    /// Tempo total de redução de ruído contabilizado (espera pós-GPU + limpeza das faixas).
    pub denoised_ms: Option<f64>,
}

/// Halo vertical (px) em torno de cada faixa horizontal para eliminar costuras entre blocos.
pub const DENOISE_HALO_PX: u32 = 32;

/// Trabalho enviado ao worker de redução de ruído por faixa horizontal com halo.
pub struct BandDenoiseJob {
    pub band_idx: usize,
    pub band_y0: u32,
    pub band_y1: u32,
    pub halo_y0: u32,
    pub halo_y1: u32,
    pub buffers: OidnBuffers,
}

/// Resultado de uma faixa horizontal já limpa (contém o halo para recorte na composição).
pub struct BandDenoiseDone {
    pub band_idx: usize,
    pub band_y0: u32,
    pub band_y1: u32,
    pub halo_y0: u32,
    pub color_rgb: Vec<f32>,
    pub cpu_ms: f64,
}

/// Extrai a faixa `[band_y0, band_y1)` expandida com `halo_px` acima e abaixo (recortada na imagem).
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn extract_band_with_halo(
    full_hdr: &[f32],
    full_alb: &[f32],
    full_nrm: &[f32],
    width: u32,
    height: u32,
    band_idx: usize,
    band_y0: u32,
    band_y1: u32,
    halo_px: u32,
) -> BandDenoiseJob {
    let y0 = band_y0.min(height);
    let y1 = band_y1.min(height).max(y0);
    let halo_y0 = y0.saturating_sub(halo_px);
    let halo_y1 = y1.saturating_add(halo_px).min(height);
    let row_elems = (width as usize).saturating_mul(3);
    let start = (halo_y0 as usize).saturating_mul(row_elems);
    let end = (halo_y1 as usize).saturating_mul(row_elems).min(full_hdr.len());
    let alb_end = end.min(full_alb.len());
    let nrm_end = end.min(full_nrm.len());
    BandDenoiseJob {
        band_idx,
        band_y0: y0,
        band_y1: y1,
        halo_y0,
        halo_y1,
        buffers: OidnBuffers {
            width,
            height: halo_y1.saturating_sub(halo_y0),
            color_rgb: full_hdr[start..end].to_vec(),
            albedo_rgb: Some(full_alb[start..alb_end].to_vec()),
            normal_rgb: Some(full_nrm[start..nrm_end].to_vec()),
        },
    }
}

/// Compõe a porção útil `[band_y0, band_y1)` de uma faixa limpa no buffer final, descartando o halo
/// e preservando intactos os pixels de céu puro (`|normal|^2 < 1e-6`).
pub fn composite_denoised_band(done: &BandDenoiseDone, width: u32, dst_hdr: &mut [f32], full_nrm: &[f32], raw_hdr: &[f32]) {
    let row_elems = (width as usize).saturating_mul(3);
    for y in done.band_y0..done.band_y1 {
        let src_row = (y.saturating_sub(done.halo_y0) as usize).saturating_mul(row_elems);
        let dst_row = (y as usize).saturating_mul(row_elems);
        if src_row + row_elems > done.color_rgb.len() || dst_row + row_elems > dst_hdr.len() {
            continue;
        }
        dst_hdr[dst_row..dst_row + row_elems].copy_from_slice(&done.color_rgb[src_row..src_row + row_elems]);
        if dst_row + row_elems <= full_nrm.len() && dst_row + row_elems <= raw_hdr.len() {
            for px in 0..(width as usize) {
                let o = dst_row + px * 3;
                let nx = full_nrm[o];
                let ny = full_nrm[o + 1];
                let nz = full_nrm[o + 2];
                if nx * nx + ny * ny + nz * nz < 1e-6 {
                    dst_hdr[o] = raw_hdr[o];
                    dst_hdr[o + 1] = raw_hdr[o + 1];
                    dst_hdr[o + 2] = raw_hdr[o + 2];
                }
            }
        }
    }
}

/// Escalonador de faixas horizontais: libera uma faixa `b` para o worker de CPU assim que todos os
/// blocos de `b` e das faixas vizinhas necessárias para o halo (`b-1`, `b+1`) terminam na GPU.
#[derive(Debug, Clone)]
pub struct BandScheduler {
    height: u32,
    band_height: u32,
    band_totals: Vec<u32>,
    band_done: Vec<u32>,
    dispatched: Vec<bool>,
}

impl BandScheduler {
    /// Cria o escalonador contando quantos blocos pertencem a cada linha de faixa.
    #[must_use]
    pub fn new(tiles: &[BlocoCaptura], height: u32, band_height: u32) -> Self {
        let bh = band_height.max(1);
        let n_bands = height.max(1).div_ceil(bh) as usize;
        let mut band_totals = vec![0_u32; n_bands];
        for t in tiles {
            let b = ((t.y / bh) as usize).min(n_bands.saturating_sub(1));
            band_totals[b] = band_totals[b].saturating_add(1);
        }
        Self {
            height,
            band_height: bh,
            band_totals,
            band_done: vec![0_u32; n_bands],
            dispatched: vec![false; n_bands],
        }
    }

    /// Número total de faixas horizontais.
    #[must_use]
    pub fn band_count(&self) -> usize {
        self.band_totals.len()
    }

    /// Intervalo vertical `[y0, y1)` da faixa `band_idx`.
    #[must_use]
    pub fn band_range(&self, band_idx: usize) -> (u32, u32) {
        let y0 = (band_idx as u32).saturating_mul(self.band_height).min(self.height);
        let y1 = y0.saturating_add(self.band_height).min(self.height);
        (y0, y1)
    }

    /// Registra a conclusão de `tile` e devolve as faixas `(band_idx, y0, y1)` que acabaram de ficar
    /// prontas (incluindo os vizinhos necessários para o halo).
    pub fn mark_tile_done(&mut self, tile: BlocoCaptura) -> Vec<(usize, u32, u32)> {
        let n = self.band_totals.len();
        if n == 0 {
            return Vec::new();
        }
        let b = ((tile.y / self.band_height) as usize).min(n - 1);
        self.band_done[b] = self.band_done[b].saturating_add(1);
        let mut ready = Vec::new();
        let lo = b.saturating_sub(1);
        let hi = (b + 1).min(n - 1);
        for cand in lo..=hi {
            if self.dispatched[cand] {
                continue;
            }
            let row_ok = |idx: usize| self.band_done[idx] >= self.band_totals[idx];
            let prev_ok = cand == 0 || row_ok(cand - 1);
            let next_ok = cand + 1 >= n || row_ok(cand + 1);
            if row_ok(cand) && prev_ok && next_ok {
                self.dispatched[cand] = true;
                let (y0, y1) = self.band_range(cand);
                ready.push((cand, y0, y1));
            }
        }
        ready
    }
}

/// Parâmetros de execução da captura em blocos sobre [`crate::frame_graph::FrameGraph`].
pub struct TiledCaptureOptions<'a> {
    pub target_w: u32,
    pub target_h: u32,
    /// Contagem de amostras pedida explicitamente pelo cliente (`Some(n)` em `still_smoke`); `None` = adaptativo.
    pub explicit_samples: Option<u32>,
    pub live: Option<&'a LiveOutput>,
    pub cancel: &'a dyn Fn() -> bool,
    pub stop: &'a dyn Fn() -> bool,
    pub deadline_at: Option<Instant>,
    /// Recebe `(blocos_concluidos, total_de_blocos)` para o progresso do job.
    pub on_progress: &'a mut dyn FnMut(u32, u32),
    /// Se `true`, executa a Pass 2 (OIDN global + tonemap final) antes de retornar `frame`.
    /// Se `false` (quando `GpuStillRenderer` rodará `denoise_capture`), retorna `pending_oidn`.
    pub run_final_oidn: bool,
    /// Último quadro da prévia: fundo do canvas ao vivo (as áreas ainda não refinadas mostram a prévia congelada em vez
    /// do quadro granulado da Pass 0). `None` ou proporção diferente do alvo: usa a Pass 0 suavizada.
    pub base: Option<&'a QuadroBase>,
}

/// Resultado de `FrameGraph::run_tiled_capture`.
pub struct TiledCaptureResult {
    pub frame: Frame,
    pub pending_oidn: Option<PendingTiledOidn>,
}

/// Calcula as dimensões da Pass 0 (prévia granulada inicial `<= 960×540`), preservando a proporção.
#[must_use]
pub fn coarse_dimensions(target_w: u32, target_h: u32) -> (u32, u32) {
    clamp_dimensions_aspect(target_w, target_h, COARSE_PASS_MAX_WIDTH, COARSE_PASS_MAX_HEIGHT)
}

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

/// Calcula o tamanho do canvas de prévia ao vivo (`<= 1920×1080`), preservando a proporção.
#[must_use]
pub fn preview_canvas_dimensions(target_w: u32, target_h: u32) -> (u32, u32) {
    clamp_dimensions_aspect(target_w, target_h, CAPTURE_LIVE_PREVIEW_MAX_W, CAPTURE_LIVE_PREVIEW_MAX_H)
}

fn clamp_dimensions_aspect(w: u32, h: u32, max_w: u32, max_h: u32) -> (u32, u32) {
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

/// Reamostra um quadro `RGBA8` (`src_w × src_h`) para (`dst_w × dst_h`) por interpolação bilinear na CPU.
#[must_use]
pub fn upscale_rgba8_bilinear(src: &[u8], src_w: u32, src_h: u32, dst_w: u32, dst_h: u32) -> Vec<u8> {
    let dst_w = dst_w.max(1);
    let dst_h = dst_h.max(1);
    let expected_src = (src_w as usize).saturating_mul(src_h as usize).saturating_mul(4);
    if src_w == 0 || src_h == 0 || src.len() < expected_src {
        return vec![0; (dst_w as usize) * (dst_h as usize) * 4];
    }
    if src_w == dst_w && src_h == dst_h {
        return src[..expected_src].to_vec();
    }
    let mut out = vec![0_u8; (dst_w as usize) * (dst_h as usize) * 4];
    let scale_x = src_w as f32 / dst_w as f32;
    let scale_y = src_h as f32 / dst_h as f32;
    for dy in 0..dst_h {
        let sy = ((dy as f32 + 0.5) * scale_y - 0.5).clamp(0.0, (src_h - 1) as f32);
        let y0 = sy.floor() as u32;
        let y1 = (y0 + 1).min(src_h - 1);
        let fy = sy - y0 as f32;
        for dx in 0..dst_w {
            let sx = ((dx as f32 + 0.5) * scale_x - 0.5).clamp(0.0, (src_w - 1) as f32);
            let x0 = sx.floor() as u32;
            let x1 = (x0 + 1).min(src_w - 1);
            let fx = sx - x0 as f32;
            let i00 = ((y0 * src_w + x0) * 4) as usize;
            let i10 = ((y0 * src_w + x1) * 4) as usize;
            let i01 = ((y1 * src_w + x0) * 4) as usize;
            let i11 = ((y1 * src_w + x1) * 4) as usize;
            let dst_idx = ((dy * dst_w + dx) * 4) as usize;
            for c in 0..4 {
                let top = f32::from(src[i00 + c]) * (1.0 - fx) + f32::from(src[i10 + c]) * fx;
                let bot = f32::from(src[i01 + c]) * (1.0 - fx) + f32::from(src[i11 + c]) * fx;
                out[dst_idx + c] = (top * (1.0 - fy) + bot * fy).round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    out
}

/// Parâmetros do tonemap rápido (CPU) dos blocos mostrados ao vivo. Reproduzem o que o tonemap final aplica ao
/// HDR da captura: exposição `1/(1,2·2^EV)` (EV maior ESCURECE), ganho do balanço de branco, saturação, curva
/// (ACES Hill ou AgX) e o estilo de cor. Ficam de fora o bloom, o tonemap local e o grão (dependem da imagem inteira).
#[derive(Debug, Clone, Copy)]
pub struct LiveTone {
    /// Multiplicador linear de exposição (`ToneParams::exposure`).
    pub exposure: f32,
    /// Ganho RGB do AWB congelado da captura (`[1, 1, 1]` sem AWB).
    pub awb_gain: [f32; 3],
    pub saturation: f32,
    pub tone_map_scale: f32,
    /// `true` = curva AgX; `false` = ACES Hill.
    pub agx: bool,
    pub look: render_core::settings::ColorLook,
    pub look_strength: f32,
}

impl LiveTone {
    /// Deriva do mesmo `ToneParams` que o tonemap final usa (`awb_bytes` = 4 × f32 do resultado do AWB).
    #[must_use]
    pub fn from_tone(tone: &render_post::ToneParams, look: render_core::settings::ColorLook, awb_bytes: Option<&[u8; 16]>) -> Self {
        let awb_gain = awb_bytes.map_or([1.0; 3], |b| {
            let f = |i: usize| f32::from_le_bytes([b[i * 4], b[i * 4 + 1], b[i * 4 + 2], b[i * 4 + 3]]);
            [f(0), f(1), f(2)].map(|g| if g.is_finite() && g > 0.0 { g } else { 1.0 })
        });
        Self {
            exposure: tone.exposure,
            awb_gain,
            saturation: tone.saturation,
            tone_map_scale: tone.tone_map_scale,
            agx: tone.photo[1] >= 0.5,
            look,
            look_strength: tone.photo[2],
        }
    }

    /// Só exposição por EV (convenção do tonemap: `1/(1,2·2^EV)`), ACES, sem AWB nem estilo.
    #[must_use]
    pub fn com_ev(ev: f32) -> Self {
        let ev = if ev.is_finite() { ev } else { 0.0 };
        Self {
            exposure: 1.0 / (render_post::params::EXPOSURE_CALIBRATION * ev.exp2()),
            awb_gain: [1.0; 3],
            saturation: 1.0,
            tone_map_scale: render_post::TONE_MAP_SCALE_DEFAULT,
            agx: false,
            look: render_core::settings::ColorLook::Neutral,
            look_strength: 0.0,
        }
    }

    fn pixel(&self, rgb: &[f32]) -> [u8; 3] {
        let mut c = [0.0_f32; 3];
        for i in 0..3 {
            c[i] = (rgb[i].max(0.0) * self.exposure * self.awb_gain[i]).min(65_504.0);
        }
        if (self.saturation - 1.0).abs() > 1e-4 {
            let luma = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            c = c.map(|v| (luma + (v - luma) * self.saturation).max(0.0));
        }
        let ldr = if self.agx {
            render_post::photo_cpu::agx_tonemap(c)
        } else {
            render_post::aces_hill(c, self.tone_map_scale)
        };
        let mut srgb = ldr.map(render_post::srgb_oetf);
        if self.look_strength > 1e-4 && self.look != render_core::settings::ColorLook::Neutral {
            let graded = render_post::photo_cpu::evaluate_look_srgb(self.look, srgb);
            let k = self.look_strength.clamp(0.0, 1.0);
            for i in 0..3 {
                srgb[i] += (graded[i] - srgb[i]) * k;
            }
        }
        srgb.map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)
    }
}

/// Tonemap rápido (CPU) dos blocos 64×64 limpos mostrados enquanto a captura progride; mesma exposição, cor e curva
/// do tonemap final ([`LiveTone`]). A imagem final usa o [`render_post::TonemapPass`] completo (grade/bloom/tonemap local).
#[must_use]
pub fn preview_tonemap_tile_rgba8(hdr_rgb: &[f32], w: u32, h: u32, tone: &LiveTone) -> Vec<u8> {
    let pixels = (w as usize).saturating_mul(h as usize);
    let mut out = Vec::with_capacity(pixels * 4);
    for px in hdr_rgb.chunks_exact(3).take(pixels) {
        let [r, g, b] = tone.pixel(px);
        out.extend_from_slice(&[r, g, b, 255]);
    }
    out
}

/// Suaviza o quadro granulado da Pass 0 (poucas amostras: pontos brilhantes isolados e dominante de cor) com um
/// desfoque de caixa separável em luz aproximadamente linear, para a área ainda não refinada mostrar a média da luz
/// em vez de ruído.
#[must_use]
pub fn suavizar_quadro_granulado(rgba: &[u8], w: u32, h: u32, raio: u32) -> Vec<u8> {
    let (w, h, r) = (w as usize, h as usize, raio as usize);
    if r == 0 || w == 0 || h == 0 || rgba.len() < w * h * 4 {
        return rgba.to_vec();
    }
    let mut a: Vec<f32> = rgba
        .chunks_exact(4)
        .take(w * h)
        .flat_map(|p| [0, 1, 2].map(|i| (f32::from(p[i]) / 255.0).powi(2)))
        .collect();
    let mut b = vec![0.0_f32; a.len()];
    for y in 0..h {
        for x in 0..w {
            let (lo, hi) = (x.saturating_sub(r), (x + r).min(w - 1));
            let n = (hi - lo + 1) as f32;
            for c in 0..3 {
                let soma: f32 = (lo..=hi).map(|xx| a[(y * w + xx) * 3 + c]).sum();
                b[(y * w + x) * 3 + c] = soma / n;
            }
        }
    }
    for y in 0..h {
        let (lo, hi) = (y.saturating_sub(r), (y + r).min(h - 1));
        let n = (hi - lo + 1) as f32;
        for x in 0..w {
            for c in 0..3 {
                let soma: f32 = (lo..=hi).map(|yy| b[(yy * w + x) * 3 + c]).sum();
                a[(y * w + x) * 3 + c] = soma / n;
            }
        }
    }
    let mut out = Vec::with_capacity(w * h * 4);
    for px in a.chunks_exact(3) {
        for v in px {
            out.push((v.max(0.0).sqrt().clamp(0.0, 1.0) * 255.0).round() as u8);
        }
        out.push(255);
    }
    out
}

/// Grava um bloco `RGBA8` (`tile.width × tile.height` na imagem alvo) dentro do canvas de prévia (`dst_w × dst_h`).
pub fn blit_tile_into_preview(tile: BlocoCaptura, tile_rgba8: &[u8], dst: &mut [u8], target_w: u32, target_h: u32, dst_w: u32, dst_h: u32) {
    if target_w == 0 || target_h == 0 || dst_w == 0 || dst_h == 0 || tile.width == 0 || tile.height == 0 {
        return;
    }
    if tile_rgba8.len() < (tile.width as usize) * (tile.height as usize) * 4 {
        return;
    }
    if target_w == dst_w && target_h == dst_h {
        let row_bytes = (tile.width as usize) * 4;
        for ly in 0..tile.height {
            let gy = tile.y + ly;
            if gy >= dst_h {
                break;
            }
            let src_start = (ly as usize) * row_bytes;
            let dst_start = ((gy * dst_w + tile.x) as usize) * 4;
            let avail = row_bytes.min(dst.len().saturating_sub(dst_start));
            dst[dst_start..dst_start + avail].copy_from_slice(&tile_rgba8[src_start..src_start + avail]);
        }
        return;
    }

    let x0 = ((u64::from(tile.x) * u64::from(dst_w)) / u64::from(target_w)) as u32;
    let x1 = (((u64::from(tile.x + tile.width) * u64::from(dst_w)).div_ceil(u64::from(target_w))) as u32).min(dst_w);
    let y0 = ((u64::from(tile.y) * u64::from(dst_h)) / u64::from(target_h)) as u32;
    let y1 = (((u64::from(tile.y + tile.height) * u64::from(dst_h)).div_ceil(u64::from(target_h))) as u32).min(dst_h);
    for dy in y0..y1 {
        let fy = ((u64::from(dy) * u64::from(target_h)) / u64::from(dst_h)) as u32;
        let ly = fy.saturating_sub(tile.y).min(tile.height - 1);
        for dx in x0..x1 {
            let fx = ((u64::from(dx) * u64::from(target_w)) / u64::from(dst_w)) as u32;
            let lx = fx.saturating_sub(tile.x).min(tile.width - 1);
            let s_idx = ((ly * tile.width + lx) * 4) as usize;
            let d_idx = ((dy * dst_w + dx) * 4) as usize;
            dst[d_idx..d_idx + 4].copy_from_slice(&tile_rgba8[s_idx..s_idx + 4]);
        }
    }
}

/// Copia um bloco `(tile.width × tile.height)` de HDR + guias (`albedo`/`normal`) para os buffers completos
/// da imagem e opcionalmente retorna as cópias contíguas para o worker OIDN de tela.
#[allow(clippy::too_many_arguments)]
pub fn extract_tile_to_full_buffers(
    tile: BlocoCaptura,
    tile_stride_w: u32,
    tile_accum: &[[f32; 4]],
    tile_albedo_rgb: &[f32],
    tile_normal_rgb: &[f32],
    full_w: u32,
    full_hdr_rgb: &mut [f32],
    full_albedo_rgb: &mut [f32],
    full_normal_rgb: &mut [f32],
    build_worker_copy: bool,
) -> Option<(Vec<f32>, Vec<f32>, Vec<f32>)> {
    let n_px = tile.pixel_count();
    let (mut t_hdr, mut t_alb, mut t_nrm) = if build_worker_copy {
        (Vec::with_capacity(n_px * 3), Vec::with_capacity(n_px * 3), Vec::with_capacity(n_px * 3))
    } else {
        (Vec::new(), Vec::new(), Vec::new())
    };

    for ly in 0..tile.height {
        let gy = (tile.y + ly) as usize;
        let gx0 = tile.x as usize;
        for lx in 0..tile.width {
            let s_px = (ly * tile_stride_w + lx) as usize;
            let s3 = s_px * 3;
            let d3 = (gy * (full_w as usize) + gx0 + lx as usize) * 3;
            let acc = tile_accum[s_px];
            let hdr = [
                if acc[0].is_finite() { acc[0].clamp(0.0, 65_504.0) } else { 0.0 },
                if acc[1].is_finite() { acc[1].clamp(0.0, 65_504.0) } else { 0.0 },
                if acc[2].is_finite() { acc[2].clamp(0.0, 65_504.0) } else { 0.0 },
            ];
            let alb = [tile_albedo_rgb[s3], tile_albedo_rgb[s3 + 1], tile_albedo_rgb[s3 + 2]];
            let nrm = [tile_normal_rgb[s3], tile_normal_rgb[s3 + 1], tile_normal_rgb[s3 + 2]];
            full_hdr_rgb[d3..d3 + 3].copy_from_slice(&hdr);
            full_albedo_rgb[d3..d3 + 3].copy_from_slice(&alb);
            full_normal_rgb[d3..d3 + 3].copy_from_slice(&nrm);
            if build_worker_copy {
                t_hdr.extend_from_slice(&hdr);
                t_alb.extend_from_slice(&alb);
                t_nrm.extend_from_slice(&nrm);
            }
        }
    }
    build_worker_copy.then_some((t_hdr, t_alb, t_nrm))
}

/// Extrai somente a região válida `(0..tile.width, 0..tile.height)` do acumulador `tile_stride_w × tile_stride_h`
/// para a checagem de convergência Welford sem incluir pixels residuais fora da borda do bloco.
#[must_use]
pub fn extract_valid_accum(tile: BlocoCaptura, tile_stride_w: u32, accum: &[[f32; 4]]) -> Vec<[f32; 4]> {
    if tile.width == tile_stride_w && accum.len() == tile.pixel_count() {
        return accum.to_vec();
    }
    let mut out = Vec::with_capacity(tile.pixel_count());
    for ly in 0..tile.height {
        let start = (ly * tile_stride_w) as usize;
        let end = start + tile.width as usize;
        if end <= accum.len() {
            out.extend_from_slice(&accum[start..end]);
        }
    }
    out
}

/// Empacota `width × height × 3` `f32` lineares em bytes `Rgba16Float` (alfa `1.0`) para upload GPU.
#[must_use]
pub fn pack_rgb32_to_rgba16f(rgb: &[f32], width: u32, height: u32) -> Vec<u8> {
    let pixels = (width as usize).saturating_mul(height as usize);
    let mut out = Vec::with_capacity(pixels * 8);
    let one_bits = f32_to_f16_bits(1.0).to_le_bytes();
    for px in rgb.chunks_exact(3).take(pixels) {
        out.extend_from_slice(&f32_to_f16_bits(px[0]).to_le_bytes());
        out.extend_from_slice(&f32_to_f16_bits(px[1]).to_le_bytes());
        out.extend_from_slice(&f32_to_f16_bits(px[2]).to_le_bytes());
        out.extend_from_slice(&one_bits);
    }
    out
}

/// Mensagem enviada ao worker paralelo de CPU para limpar e converter um bloco para prévia.
pub struct TileDenoiseTask {
    pub tile: BlocoCaptura,
    pub buffers: OidnBuffers,
}

/// Bloco já filtrado e tonemapeado em `RGBA8`, pronto para entrar no canvas ao vivo.
pub struct DenoisedTilePreview {
    pub tile: BlocoCaptura,
    pub rgba8: Vec<u8>,
    /// HDR linear do bloco já filtrado (`tile.width × tile.height × 3`), para a prévia com a cadeia real de pós. Vazio =
    /// sem prévia por cadeia.
    pub hdr_rgb: Vec<f32>,
}

/// HDR filtrado dos blocos prontos, no tamanho da imagem alvo. Alimenta a prévia ao vivo que roda a cadeia real de pós
/// (bloom, brilho de lente, tonemap) a cada ~1,5 s, em vez de só o tonemap simples por bloco (que cortava o brilho do sol).
pub struct LiveHdr {
    target_w: u32,
    target_h: u32,
    hdr: Vec<f32>,
    done: Vec<BlocoCaptura>,
    last_chain: Instant,
}

/// Intervalo mínimo entre duas prévias com a cadeia real de pós.
pub const LIVE_CHAIN_INTERVAL_MS: u64 = 1500;

impl LiveHdr {
    #[must_use]
    pub fn new(target_w: u32, target_h: u32) -> Self {
        Self {
            target_w,
            target_h,
            hdr: vec![0.0; (target_w as usize) * (target_h as usize) * 3],
            done: Vec::new(),
            last_chain: Instant::now(),
        }
    }

    /// Grava o HDR filtrado do bloco.
    pub fn insert(&mut self, tile: BlocoCaptura, hdr_rgb: &[f32]) {
        let (tw, th) = (tile.width as usize, tile.height as usize);
        if hdr_rgb.len() < tw * th * 3 || tile.x + tile.width > self.target_w || tile.y + tile.height > self.target_h {
            return;
        }
        for ly in 0..th {
            let dst = ((tile.y as usize + ly) * self.target_w as usize + tile.x as usize) * 3;
            self.hdr[dst..dst + tw * 3].copy_from_slice(&hdr_rgb[ly * tw * 3..(ly + 1) * tw * 3]);
        }
        self.done.push(tile);
    }

    /// Há blocos novos e já passou o intervalo desde a última prévia por cadeia.
    #[must_use]
    pub fn due(&self, tiles_at_last: usize) -> bool {
        self.done.len() > tiles_at_last && self.last_chain.elapsed() >= Duration::from_millis(LIVE_CHAIN_INTERVAL_MS)
    }

    #[must_use]
    pub fn tiles_done(&self) -> usize {
        self.done.len()
    }

    pub fn mark_chain_done(&mut self) {
        self.last_chain = Instant::now();
    }

    /// HDR reduzido (média por área) para `dst_w × dst_h`, o tamanho do canvas de prévia.
    #[must_use]
    pub fn downsample(&self, dst_w: u32, dst_h: u32) -> Vec<f32> {
        let (sw, sh, dw, dh) = (self.target_w as usize, self.target_h as usize, dst_w as usize, dst_h as usize);
        let mut out = vec![0.0_f32; dw * dh * 3];
        for dy in 0..dh {
            let (y0, y1) = (dy * sh / dh, ((dy + 1) * sh).div_ceil(dh).min(sh).max(dy * sh / dh + 1));
            for dx in 0..dw {
                let (x0, x1) = (dx * sw / dw, ((dx + 1) * sw).div_ceil(dw).min(sw).max(dx * sw / dw + 1));
                let mut acc = [0.0_f32; 3];
                for y in y0..y1 {
                    let row = (y * sw) * 3;
                    for x in x0..x1 {
                        for (c, a) in acc.iter_mut().enumerate() {
                            *a += self.hdr[row + x * 3 + c];
                        }
                    }
                }
                let n = ((y1 - y0) * (x1 - x0)) as f32;
                let o = (dy * dw + dx) * 3;
                out[o..o + 3].copy_from_slice(&[acc[0] / n, acc[1] / n, acc[2] / n]);
            }
        }
        out
    }

    /// Copia para `canvas` (`dst_w × dst_h` RGBA8) os pixels de `chain_rgba` que caem nos blocos prontos.
    pub fn composite_done(&self, chain_rgba: &[u8], canvas: &mut [u8], dst_w: u32, dst_h: u32) {
        if chain_rgba.len() < (dst_w as usize) * (dst_h as usize) * 4 || canvas.len() < chain_rgba.len() {
            return;
        }
        for tile in &self.done {
            let x0 = ((u64::from(tile.x) * u64::from(dst_w)) / u64::from(self.target_w)) as u32;
            let x1 = (((u64::from(tile.x + tile.width) * u64::from(dst_w)).div_ceil(u64::from(self.target_w))) as u32).min(dst_w);
            let y0 = ((u64::from(tile.y) * u64::from(dst_h)) / u64::from(self.target_h)) as u32;
            let y1 = (((u64::from(tile.y + tile.height) * u64::from(dst_h)).div_ceil(u64::from(self.target_h))) as u32).min(dst_h);
            for dy in y0..y1 {
                let a = ((dy * dst_w + x0) as usize) * 4;
                let b = ((dy * dst_w + x1) as usize) * 4;
                if b <= canvas.len() && a < b {
                    canvas[a..b].copy_from_slice(&chain_rgba[a..b]);
                }
            }
        }
    }
}

/// Drena os blocos prontos do worker OIDN, aplica no canvas de prévia e retorna `true` se publicou agora.
#[allow(clippy::too_many_arguments)]
pub fn drain_tile_previews(
    rx: &Receiver<DenoisedTilePreview>,
    canvas: &mut [u8],
    target_w: u32,
    target_h: u32,
    preview_w: u32,
    preview_h: u32,
    live: Option<&LiveOutput>,
    last_publish: &mut Instant,
    force_publish: bool,
    mut live_hdr: Option<&mut LiveHdr>,
) -> bool {
    let mut updated = false;
    while let Ok(done) = rx.try_recv() {
        blit_tile_into_preview(done.tile, &done.rgba8, canvas, target_w, target_h, preview_w, preview_h);
        if let Some(sink) = live_hdr.as_deref_mut() {
            if !done.hdr_rgb.is_empty() {
                sink.insert(done.tile, &done.hdr_rgb);
            }
        }
        updated = true;
    }
    if (updated || force_publish) && (force_publish || last_publish.elapsed() >= Duration::from_millis(CAPTURE_BLOCK_PUBLISH_INTERVAL_MS)) {
        if let Some(live) = live {
            live.store(LiveFrame {
                width: preview_w,
                height: preview_h,
                pixels: canvas.to_vec(),
            });
        }
        *last_publish = Instant::now();
        return updated || force_publish;
    }
    false
}

/// Tripla `(cor RGB, albedo RGB, normal RGB)` em f32 linear de uma captura/bloco em blocos.
pub type BufferAovTriplo = (Vec<f32>, Vec<f32>, Vec<f32>);

/// Núcleo puro testável sem GPU que valida a ordem canônica:
/// Pass 0 (prévia granulada inteira) → Pass 1 (blocos 64×64 centro-para-fora + worker paralelo) → Pass 2 (final).
#[allow(clippy::too_many_arguments)]
pub fn executar_captura_blocos_abstrata<RCoarse, RTile, DTiles, DFinal, PLive, PProg>(
    target_w: u32,
    target_h: u32,
    tile_size: u32,
    exposure_ev: f32,
    cancel: &dyn Fn() -> bool,
    stop: &dyn Fn() -> bool,
    mut render_coarse: RCoarse,
    mut render_tile: RTile,
    mut denoise_tile_fn: DTiles,
    mut denoise_final_fn: DFinal,
    mut on_live: PLive,
    mut on_progress: PProg,
) -> Result<BufferAovTriplo, &'static str>
where
    RCoarse: FnMut(u32, u32) -> Result<Vec<u8>, &'static str>,
    RTile: FnMut(BlocoCaptura) -> Result<BufferAovTriplo, &'static str>,
    DTiles: FnMut(&mut OidnBuffers) + Send,
    DFinal: FnMut(&mut OidnBuffers) -> Result<(), &'static str>,
    PLive: FnMut(u32, u32, &[u8]),
    PProg: FnMut(u32, u32),
{
    if cancel() {
        return Err("cancelled");
    }
    let (cw, ch) = coarse_dimensions(target_w, target_h);
    let (pw, ph) = preview_canvas_dimensions(target_w, target_h);
    let coarse_rgba = render_coarse(cw, ch)?;
    let mut canvas = upscale_rgba8_bilinear(&coarse_rgba, cw, ch, pw, ph);
    on_live(pw, ph, &canvas);

    let tiles = gerar_blocos_centro_para_fora(target_w, target_h, tile_size);
    let total_tiles = tiles.len() as u32;
    let total_px = (target_w as usize) * (target_h as usize);
    let mut full_hdr = vec![0.0_f32; total_px * 3];
    let mut full_alb = vec![0.0_f32; total_px * 3];
    let mut full_nrm = vec![0.0_f32; total_px * 3];

    let mut aborted = false;
    std::thread::scope(|scope| {
        let (task_tx, task_rx) = mpsc::sync_channel::<TileDenoiseTask>(4);
        let (done_tx, done_rx) = mpsc::sync_channel::<DenoisedTilePreview>(8);

        let worker = scope.spawn(move || {
            while let Ok(mut task) = task_rx.recv() {
                denoise_tile_fn(&mut task.buffers);
                let rgba8 = preview_tonemap_tile_rgba8(&task.buffers.color_rgb, task.buffers.width, task.buffers.height, &LiveTone::com_ev(exposure_ev));
                let _ = done_tx.send(DenoisedTilePreview {
                    tile: task.tile,
                    rgba8,
                    hdr_rgb: Vec::new(),
                });
            }
        });

        for (idx, tile) in tiles.iter().copied().enumerate() {
            if cancel() || stop() {
                aborted = true;
                break;
            }
            let Ok((th, ta, tn)) = render_tile(tile) else {
                aborted = true;
                break;
            };
            for ly in 0..tile.height as usize {
                let row_src = ly * (tile.width as usize) * 3;
                let row_dst = ((tile.y as usize + ly) * (target_w as usize) + tile.x as usize) * 3;
                let row_len = (tile.width as usize) * 3;
                full_hdr[row_dst..row_dst + row_len].copy_from_slice(&th[row_src..row_src + row_len]);
                full_alb[row_dst..row_dst + row_len].copy_from_slice(&ta[row_src..row_src + row_len]);
                full_nrm[row_dst..row_dst + row_len].copy_from_slice(&tn[row_src..row_src + row_len]);
            }
            let _ = task_tx.send(TileDenoiseTask {
                tile,
                buffers: OidnBuffers {
                    width: tile.width,
                    height: tile.height,
                    color_rgb: th,
                    albedo_rgb: Some(ta),
                    normal_rgb: Some(tn),
                },
            });
            let mut flush = false;
            while let Ok(done) = done_rx.try_recv() {
                blit_tile_into_preview(done.tile, &done.rgba8, &mut canvas, target_w, target_h, pw, ph);
                flush = true;
            }
            if flush {
                on_live(pw, ph, &canvas);
            }
            on_progress((idx as u32) + 1, total_tiles);
        }

        drop(task_tx);
        let _ = worker.join();
        if !aborted {
            let mut flush = false;
            while let Ok(done) = done_rx.try_recv() {
                blit_tile_into_preview(done.tile, &done.rgba8, &mut canvas, target_w, target_h, pw, ph);
                flush = true;
            }
            if flush {
                on_live(pw, ph, &canvas);
            }
        }
    });

    if cancel() || aborted {
        return Err("cancelled");
    }
    let mut final_buf = OidnBuffers {
        width: target_w,
        height: target_h,
        color_rgb: full_hdr,
        albedo_rgb: Some(full_alb),
        normal_rgb: Some(full_nrm),
    };
    denoise_final_fn(&mut final_buf)?;
    Ok((
        final_buf.color_rgb,
        final_buf.albedo_rgb.unwrap_or_default(),
        final_buf.normal_rgb.unwrap_or_default(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn faixa_com_halo_extracao_e_composicao_preserva_identidade_e_ceu() {
        let (w, h) = (8_u32, 96_u32);
        let n = (w * h) as usize;
        let mut raw_hdr = vec![0.0_f32; n * 3];
        let mut full_alb = vec![0.5_f32; n * 3];
        let mut full_nrm = vec![0.0_f32; n * 3];
        for y in 0..h {
            for x in 0..w {
                let o = ((y * w + x) * 3) as usize;
                raw_hdr[o] = y as f32 * 0.01;
                raw_hdr[o + 1] = x as f32 * 0.02;
                raw_hdr[o + 2] = 0.5;
                full_alb[o] = 0.4;
                // Primeiras 8 linhas simulam céu puro (normal nula).
                if y >= 8 {
                    full_nrm[o + 2] = 1.0;
                }
            }
        }
        let mut dst = vec![-1.0_f32; n * 3];
        for (bi, (y0, y1)) in [(0, 32), (32, 64), (64, 96)].into_iter().enumerate() {
            let mut job = extract_band_with_halo(&raw_hdr, &full_alb, &full_nrm, w, h, bi, y0, y1, DENOISE_HALO_PX);
            assert_eq!(job.buffers.height, job.halo_y1 - job.halo_y0);
            // Simula alteração nas bordas do halo (que devem ser descartadas) + valor limpo no miolo.
            let row_e = (w * 3) as usize;
            if job.halo_y0 < y0 {
                job.buffers.color_rgb[..row_e].fill(99.0);
            }
            if job.halo_y1 > y1 {
                let len = job.buffers.color_rgb.len();
                job.buffers.color_rgb[len - row_e..].fill(99.0);
            }
            // No céu (primeiras linhas), mesmo que o filtro mexesse no pixel, a composição restaura raw_hdr.
            if bi == 0 {
                job.buffers.color_rgb[0] = 77.0;
            }
            let done = BandDenoiseDone {
                band_idx: bi,
                band_y0: y0,
                band_y1: y1,
                halo_y0: job.halo_y0,
                color_rgb: job.buffers.color_rgb,
                cpu_ms: 1.0,
            };
            composite_denoised_band(&done, w, &mut dst, &full_nrm, &raw_hdr);
        }
        assert_eq!(dst, raw_hdr, "composicao por faixas com halo deve reproduzir imagem exata sem costuras");
    }

    #[test]
    fn escalonador_de_faixas_dispara_miolo_antes_das_bordas() {
        // 5 faixas × 2 blocos cada (ordem simulada centro-para-fora).
        let tiles: Vec<BlocoCaptura> = (0..5_u32)
            .flat_map(|row| {
                [0_u32, 1].into_iter().map(move |col| BlocoCaptura {
                    id: row * 2 + col,
                    x: col * 32,
                    y: row * 32,
                    width: 32,
                    height: 32,
                })
            })
            .collect();
        let mut sched = BandScheduler::new(&tiles, 160, 32);
        assert_eq!(sched.band_count(), 5);
        // Fecha faixas 2, 1 e 3 (miolo): faixa 2 deve disparar ANTES de 0 e 4 terminarem!
        assert!(sched.mark_tile_done(tiles[4]).is_empty());
        assert!(sched.mark_tile_done(tiles[5]).is_empty());
        assert!(sched.mark_tile_done(tiles[2]).is_empty());
        assert!(sched.mark_tile_done(tiles[3]).is_empty());
        assert!(sched.mark_tile_done(tiles[6]).is_empty());
        let ready = sched.mark_tile_done(tiles[7]);
        assert_eq!(ready, vec![(2, 64, 96)], "faixa central deve sair enquanto bordas ainda rendem");
        // Fecha bordas 0 e 4: libera todas as restantes.
        let r0 = sched.mark_tile_done(tiles[0]);
        assert!(r0.is_empty());
        let r1 = sched.mark_tile_done(tiles[1]);
        assert_eq!(r1, vec![(0, 0, 32), (1, 32, 64)]);
        assert!(sched.mark_tile_done(tiles[8]).is_empty());
        let r2 = sched.mark_tile_done(tiles[9]);
        assert_eq!(r2, vec![(3, 96, 128), (4, 128, 160)]);
    }

    #[test]
    fn nevoa_da_captura_compoe_como_a_previa_e_preserva_o_quarto_canal() {
        let quadro = |r: f32, a: f32| {
            let mut v = Vec::new();
            for _ in 0..4 {
                for c in [r, 0.5, 0.0, a] {
                    v.extend_from_slice(&render_post::oidn::f32_to_f16_bits(c).to_le_bytes());
                }
            }
            v
        };
        let mut layer = FogLayer::new(2, 2);
        layer.add(&quadro(1.0, 1.0));
        layer.add(&quadro(3.0, 0.5));
        let layer = layer.finish().expect("dois quadros");
        let tile = BlocoCaptura {
            id: 0,
            x: 2,
            y: 0,
            width: 2,
            height: 4,
        };
        let mut accum = vec![[4.0, 4.0, 4.0, -7.0]; 3 * 4];
        layer.apply_to_tile(tile, 3, (4, 4), &mut accum);
        assert_eq!(accum[0], [4.0 * 0.75 + 2.0, 4.0 * 0.75 + 0.5, 3.0, -7.0]);
        assert_eq!(accum[2], [4.0, 4.0, 4.0, -7.0], "fora da região válida do bloco");
        assert!(FogLayer::new(2, 2).finish().is_none(), "sem quadro não há névoa");
    }
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    fn luma8(rgba: &[u8]) -> f64 {
        let n = (rgba.len() / 4) as f64;
        rgba.chunks_exact(4).map(|p| f64::from(p[1])).sum::<f64>() / n
    }

    /// Defeito do rc5: o bloco ao vivo multiplicava o HDR por `2^EV` (EV maior CLAREAVA), o inverso do tonemap final
    /// (`1/(1,2·2^EV)`). Interior de dia com EV negativo saía quase preto na tela e a imagem final saía clara.
    #[test]
    fn bloco_ao_vivo_segue_a_convencao_de_exposicao_do_tonemap_final() {
        let hdr = vec![0.18_f32; 3 * 16];
        let escuro = luma8(&preview_tonemap_tile_rgba8(&hdr, 4, 4, &LiveTone::com_ev(3.0)));
        let neutro = luma8(&preview_tonemap_tile_rgba8(&hdr, 4, 4, &LiveTone::com_ev(0.0)));
        let claro = luma8(&preview_tonemap_tile_rgba8(&hdr, 4, 4, &LiveTone::com_ev(-3.0)));
        assert!(escuro < neutro && neutro < claro, "EV maior tem de escurecer: {escuro} {neutro} {claro}");
        // Mesmo multiplicador que `ToneParams::with_exposure_ev` (o do tonemap final).
        for ev in [-4.0_f32, -1.5, 0.0, 2.0] {
            let final_ = render_post::ToneParams::from_settings(&render_core::settings::RenderSettings::default()).with_exposure_ev(ev);
            assert!((LiveTone::com_ev(ev).exposure - final_.exposure).abs() < 1e-6, "EV {ev}");
        }
    }

    /// O bloco ao vivo tem o mesmo resultado do oráculo em CPU do tonemap final (ACES Hill + OETF sRGB) num cinza.
    #[test]
    fn bloco_ao_vivo_casa_com_o_oraculo_aces_do_tonemap() {
        let tone = LiveTone::com_ev(-2.0);
        let hdr = [0.05_f32, 0.05, 0.05];
        let esperado = render_post::srgb_oetf(render_post::aces_hill([hdr[0] * tone.exposure; 3], tone.tone_map_scale)[0]);
        let px = preview_tonemap_tile_rgba8(&hdr, 1, 1, &tone);
        assert_eq!(px[0], (esperado * 255.0).round() as u8);
        assert_eq!(px[3], 255);
    }

    /// O AWB congelado (ganho RGB em 16 B) e a curva AgX entram no bloco ao vivo, como no tonemap final.
    #[test]
    fn bloco_ao_vivo_aplica_awb_e_agx() {
        let mut ganhos = [0_u8; 16];
        for (i, g) in [1.0_f32, 0.5, 2.0, 1.0].iter().enumerate() {
            ganhos[i * 4..i * 4 + 4].copy_from_slice(&g.to_le_bytes());
        }
        let mut base = render_post::ToneParams::from_settings(&render_core::settings::RenderSettings::default()).with_exposure_ev(0.0);
        let sem_awb = LiveTone::from_tone(&base, render_core::settings::ColorLook::Neutral, None);
        let com_awb = LiveTone::from_tone(&base, render_core::settings::ColorLook::Neutral, Some(&ganhos));
        assert_eq!(com_awb.awb_gain, [1.0, 0.5, 2.0]);
        let hdr = [0.3_f32, 0.3, 0.3];
        let a = preview_tonemap_tile_rgba8(&hdr, 1, 1, &sem_awb);
        let b = preview_tonemap_tile_rgba8(&hdr, 1, 1, &com_awb);
        assert!(b[1] < a[1] && b[2] > a[2], "AWB deve reduzir o verde e subir o azul: {a:?} {b:?}");
        base.photo[1] = 1.0;
        let agx = LiveTone::from_tone(&base, render_core::settings::ColorLook::Neutral, None);
        assert!(agx.agx);
        let c = preview_tonemap_tile_rgba8(&hdr, 1, 1, &agx);
        assert_eq!(
            c[0],
            (render_post::srgb_oetf(render_post::photo_cpu::agx_tonemap([0.3 * agx.exposure; 3])[0]) * 255.0).round() as u8
        );
    }

    /// O quadro granulado da Pass 0 (pontos brilhantes isolados) fica liso e mantém a média da luz.
    #[test]
    fn suavizar_quadro_granulado_remove_pontos_e_preserva_a_media() {
        let (w, h) = (64_u32, 64_u32);
        let mut rgba = vec![0_u8; (w * h * 4) as usize];
        for (i, p) in rgba.chunks_exact_mut(4).enumerate() {
            p[3] = 255;
            if i % 7 == 0 {
                p[0] = 255;
                p[1] = 200;
                p[2] = 255;
            }
        }
        let suave = suavizar_quadro_granulado(&rgba, w, h, 3);
        let variancia = |v: &[u8]| {
            let m = luma8(v);
            v.chunks_exact(4).map(|p| (f64::from(p[1]) - m).powi(2)).sum::<f64>() / (v.len() / 4) as f64
        };
        assert!(variancia(&suave) < variancia(&rgba) * 0.05, "{} vs {}", variancia(&suave), variancia(&rgba));
        // A média é feita em luz (quadrado do valor sRGB), então os pontos isolados clareiam o fundo em vez de sumir.
        assert!(luma8(&suave) > luma8(&rgba) && luma8(&suave) < 255.0 * (1.0 / 7.0_f64).sqrt() * (200.0 / 255.0) * 1.05);
        assert!(suave.chunks_exact(4).all(|p| p[3] == 255));
    }

    #[test]
    fn dimensoes_coarse_preservam_proporcao_e_teto() {
        assert_eq!(coarse_dimensions(1920, 1080), (960, 540));
        assert_eq!(coarse_dimensions(3840, 2160), (960, 540));
        assert_eq!(coarse_dimensions(1280, 720), (960, 540));
        assert_eq!(coarse_dimensions(640, 360), (640, 360));
        assert_eq!(preview_canvas_dimensions(3840, 2160), (1920, 1080));
        assert_eq!(preview_canvas_dimensions(1280, 720), (1280, 720));
    }

    #[test]
    fn orquestracao_blocos_emite_previa_coarse_depois_centro_para_fora_e_pass2_final() {
        let events = std::cell::RefCell::new(Vec::<String>::new());
        let mut live_sizes = Vec::new();
        let mut progress_steps = Vec::new();
        let tile_order = std::sync::Mutex::new(Vec::new());
        let final_called = AtomicBool::new(false);

        let res = executar_captura_blocos_abstrata(
            192,
            128,
            64,
            0.0,
            &|| false,
            &|| false,
            |cw, ch| {
                events.borrow_mut().push(format!("coarse:{cw}x{ch}"));
                Ok(vec![128; (cw * ch * 4) as usize])
            },
            |tile| {
                events.borrow_mut().push(format!("tile:{},{}", tile.x, tile.y));
                let n = tile.pixel_count() * 3;
                Ok((vec![0.5; n], vec![0.4; n], vec![0.0; n]))
            },
            |buf| {
                tile_order.lock().unwrap().push((buf.width, buf.height));
                for v in &mut buf.color_rgb {
                    *v = 0.75;
                }
            },
            |full_buf| {
                final_called.store(true, Ordering::SeqCst);
                assert_eq!((full_buf.width, full_buf.height), (192, 128));
                Ok(())
            },
            |pw, ph, rgba| {
                live_sizes.push((pw, ph, rgba[0]));
            },
            |done, total| {
                progress_steps.push((done, total));
            },
        )
        .expect("captura simulada conclui");

        let events = events.into_inner();
        assert!(events.first().unwrap().starts_with("coarse:192x128"));
        assert!(final_called.load(Ordering::SeqCst));
        assert_eq!(res.0.len(), 192 * 128 * 3);
        assert_eq!(progress_steps.last().copied(), Some((6, 6)));
        assert!(!live_sizes.is_empty());
        // Os primeiros blocos vêm da coluna central (64,0) e (64,64), empatados à mesma distância do centro.
        assert_eq!(events[1], "tile:64,0");
        assert_eq!(events[2], "tile:64,64");
    }

    #[test]
    fn cancelamento_interrompe_antes_de_processar_todos_os_blocos() {
        let cancel_after_one = AtomicBool::new(false);
        let rendered_tiles = AtomicUsize::new(0);

        let res = executar_captura_blocos_abstrata(
            256,
            256,
            64,
            0.0,
            &|| cancel_after_one.load(Ordering::SeqCst),
            &|| false,
            |cw, ch| Ok(vec![100; (cw * ch * 4) as usize]),
            |tile| {
                rendered_tiles.fetch_add(1, Ordering::SeqCst);
                cancel_after_one.store(true, Ordering::SeqCst);
                let n = tile.pixel_count() * 3;
                Ok((vec![0.3; n], vec![0.3; n], vec![0.0; n]))
            },
            |_buf| {},
            |_full| panic!("Pass 2 não deve rodar quando cancelado"),
            |_pw, _ph, _rgba| {},
            |_done, _total| {},
        );

        assert_eq!(res.err(), Some("cancelled"));
        assert_eq!(rendered_tiles.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn live_hdr_reduz_por_area_e_so_troca_os_blocos_prontos() {
        let mut live = LiveHdr::new(8, 4);
        let tile = BlocoCaptura {
            id: 0,
            x: 0,
            y: 0,
            width: 4,
            height: 4,
        };
        live.insert(tile, &[2.0; 4 * 4 * 3]);
        assert_eq!(live.tiles_done(), 1);
        let small = live.downsample(4, 2);
        // Metade esquerda pronta (2.0), direita vazia (0.0).
        assert!((small[0] - 2.0).abs() < 1e-6 && (small[3 * 3]).abs() < 1e-6);
        let chain = vec![200_u8; 4 * 2 * 4];
        let mut canvas = vec![7_u8; 4 * 2 * 4];
        live.composite_done(&chain, &mut canvas, 4, 2);
        assert_eq!(canvas[0], 200);
        assert_eq!(canvas[3 * 4], 7, "bloco não pronto fica como estava");
        assert!(!live.due(1) && !live.due(5));
    }
}
