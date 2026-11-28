//! Espelho em CPU da auto-exposição de `shaders/exposure.wgsl` (F2.6b + ficha W52): histograma de
//! 64 bins em log2(L) ponderado por uma gaussiana central, média entre P40 e P90 (rejeita altas
//! luzes), EV-alvo, viés/teto por modo e adaptação em log2 assimétrica.
//!
//! Oráculo dos testes (unitários aqui e `tests/exposure.rs`). Não entra no caminho de render: a
//! exposição roda na GPU. Qualquer mudança de número aqui exige a mesma mudança no WGSL.

use render_core::settings::ExposureMode;

use crate::params::{
    EXPOSURE_ASYMMETRY, EXPOSURE_CALIBRATION, EXPOSURE_CENTER_SIGMA, EXPOSURE_CENTER_WEIGHT_SCALE, EXPOSURE_EV_LIMIT, EXPOSURE_INTERIOR_BIAS_EV,
    EXPOSURE_INTERIOR_EV_LIMIT, EXPOSURE_KEY_OFFSET_STOPS, EXPOSURE_PCT_HIGH, EXPOSURE_PCT_LOW, HIST_BINS, HIST_LOG2_OFFSET, HIST_LOG2_SCALE,
};

/// Peso gaussiano central de um pixel, em inteiro `1…64` (espelho de `center_weight` do WGSL).
///
/// Coordenadas normalizadas por meia-largura/altura: o centro pesa a escala cheia e o canto
/// `exp(−4)` dela. `max(1, …)` mantém a cauda contada, como no shader.
#[must_use]
pub fn center_weight(px: u32, py: u32, width: u32, height: u32) -> u32 {
    let half_w = width.max(1) as f32 * 0.5;
    let half_h = height.max(1) as f32 * 0.5;
    let x = (px as f32 + 0.5 - half_w) / half_w;
    let y = (py as f32 + 0.5 - half_h) / half_h;
    let r2 = x * x + y * y;
    let weight = (-r2 / (2.0 * EXPOSURE_CENTER_SIGMA * EXPOSURE_CENTER_SIGMA)).exp() * EXPOSURE_CENTER_WEIGHT_SCALE;
    (weight + 0.5).floor().max(1.0) as u32
}

/// Viés de EV do modo (ficha W52): `interior` clareia 1 EV; os demais não desviam.
#[must_use]
pub fn mode_bias_ev(mode: ExposureMode) -> f32 {
    if mode == ExposureMode::Interior {
        EXPOSURE_INTERIOR_BIAS_EV
    } else {
        0.0
    }
}

/// Teto de compensação do modo: `interior` usa no máximo `EXPOSURE_INTERIOR_EV_LIMIT`, sem nunca
/// ultrapassar o limite base (que a noite já reduz).
#[must_use]
pub fn mode_ev_limit(mode: ExposureMode, base: f32) -> f32 {
    if mode == ExposureMode::Interior {
        base.min(EXPOSURE_INTERIOR_EV_LIMIT)
    } else {
        base
    }
}

/// Histograma de um frame: contagem por bin e faixa exata de log2(L) observada (mínimo e máximo).
#[derive(Debug, Clone, PartialEq)]
pub struct Histogram {
    pub bins: [u32; HIST_BINS],
    pub log2_min: f32,
    pub log2_max: f32,
}

/// Solução de um frame: multiplicador aplicado, EV efetivo e a média log2 usada.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ExposureSolve {
    /// Multiplicador linear `1/(1,2·2^EV)` que o tonemap aplica.
    pub multiplier: f32,
    /// EV efetivo registrado (`exposureEv`), na convenção do manual: `−log2(1,2·multiplicador)`.
    pub ev: f32,
    /// Média log2 da luminância (entre os percentis 40 % e 90 %); `None` sem pixel válido.
    pub log2_mean: Option<f32>,
}

/// Luminância Rec.709 de uma cor linear.
#[must_use]
pub fn luminance(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// `log2` da luminância de um pixel, ou `None` se o pixel é inválido (canal NaN/inf ou `L ≤ 0`).
#[must_use]
pub fn valid_log2_luminance(rgb: [f32; 3]) -> Option<f32> {
    if !rgb.iter().all(|c| c.is_finite()) {
        return None;
    }
    let l = luminance(rgb);
    if l > 0.0 {
        Some(l.log2())
    } else {
        None
    }
}

/// Bin de `log2(L)`: `u = log2(L)·0,03 + 0,556`, `bin = floor(64·u)` limitado a `[0, 63]`.
#[must_use]
pub fn bin_of_log2(log2_lum: f32) -> usize {
    let u = log2_lum * HIST_LOG2_SCALE + HIST_LOG2_OFFSET;
    let bin = (u * HIST_BINS as f32).floor();
    bin.clamp(0.0, (HIST_BINS - 1) as f32) as usize
}

/// `log2(L)` da borda inferior de um bin (inverso de [`bin_of_log2`]).
#[must_use]
pub fn bin_low_log2(bin: usize) -> f32 {
    (bin as f32 / HIST_BINS as f32 - HIST_LOG2_OFFSET) / HIST_LOG2_SCALE
}

/// Largura de um bin em stops (`1/(64·0,03) ≈ 0,52`).
#[must_use]
pub fn bin_width_stops() -> f32 {
    1.0 / (HIST_BINS as f32 * HIST_LOG2_SCALE)
}

impl Histogram {
    /// Histograma de uma lista de pixels lineares RGB (pretos e inválidos não contam).
    #[must_use]
    pub fn from_pixels(pixels: &[[f32; 3]]) -> Self {
        let mut histogram = Self {
            bins: [0; HIST_BINS],
            log2_min: f32::INFINITY,
            log2_max: f32::NEG_INFINITY,
        };
        for &rgb in pixels {
            histogram.push(rgb, 1);
        }
        histogram
    }

    /// Histograma de um frame com peso gaussiano central (ficha W52), espelho do `hist_main`.
    /// `pixels` é lido na ordem de linhas; `width`/`height` dão as coordenadas normalizadas.
    #[must_use]
    pub fn from_frame(pixels: &[[f32; 3]], width: u32, height: u32) -> Self {
        let mut histogram = Self {
            bins: [0; HIST_BINS],
            log2_min: f32::INFINITY,
            log2_max: f32::NEG_INFINITY,
        };
        if width == 0 || height == 0 {
            return Self::from_pixels(pixels);
        }
        for (index, &rgb) in pixels.iter().enumerate() {
            let x = (index as u32) % width;
            let y = (index as u32) / width;
            histogram.push(rgb, center_weight(x, y, width, height));
        }
        histogram
    }

    fn push(&mut self, rgb: [f32; 3], weight: u32) {
        if let Some(log2_lum) = valid_log2_luminance(rgb) {
            let bin = bin_of_log2(log2_lum);
            self.bins[bin] = self.bins[bin].saturating_add(weight);
            self.log2_min = self.log2_min.min(log2_lum);
            self.log2_max = self.log2_max.max(log2_lum);
        }
    }

    /// Número de pixels válidos.
    #[must_use]
    pub fn total(&self) -> u64 {
        self.bins.iter().map(|&c| u64::from(c)).sum()
    }

    /// Log2 do percentil `p` (0…1): caminha os bins até `p·total` e interpola dentro do bin.
    /// O resultado fica limitado à faixa observada `[log2_min, log2_max]`, então um frame
    /// uniforme devolve exatamente o `log2(L)` de seus pixels.
    #[must_use]
    pub fn log2_percentile(&self, p: f32) -> Option<f32> {
        let (bin, frac) = percentile_position(&self.bins, p)?;
        let value = bin_low_log2(bin) + frac * bin_width_stops();
        Some(value.clamp(self.log2_min, self.log2_max))
    }

    /// Média log2 entre os percentis 40 % e 90 % (`None` sem pixel válido); a cauda acima de P90 é
    /// descartada para fontes e janelas não dominarem a medição (ficha W52).
    #[must_use]
    pub fn log2_mean(&self) -> Option<f32> {
        let low = self.log2_percentile(EXPOSURE_PCT_LOW)?;
        let high = self.log2_percentile(EXPOSURE_PCT_HIGH)?;
        Some((low + high) * 0.5)
    }
}

/// Posição do percentil `p` no histograma: `(bin, fração dentro do bin)` com fração em `(0, 1]`.
/// `None` se o histograma está vazio.
#[must_use]
pub fn percentile_position(bins: &[u32; HIST_BINS], p: f32) -> Option<(usize, f32)> {
    let total: u64 = bins.iter().map(|&c| u64::from(c)).sum();
    if total == 0 {
        return None;
    }
    let target = p * total as f32;
    let mut before: u64 = 0;
    let mut last = None;
    for (bin, &count) in bins.iter().enumerate() {
        if count == 0 {
            continue;
        }
        let after = before + u64::from(count);
        if after as f32 >= target {
            let frac = ((target - before as f32) / count as f32).clamp(f32::MIN_POSITIVE, 1.0);
            return Some((bin, frac));
        }
        before = after;
        last = Some(bin);
    }
    last.map(|bin| (bin, 1.0))
}

/// Bin do percentil `p` (ver [`percentile_position`]).
#[must_use]
pub fn percentile_bin(bins: &[u32; HIST_BINS], p: f32) -> Option<usize> {
    percentile_position(bins, p).map(|(bin, _)| bin)
}

/// EV-alvo da cena (convenção da ficha F2.6b): `log2(alvo / L̄) − ev`, limitado a `±limit`.
/// Positivo = cena mais escura que o alvo (pede mais ganho). O `ev` manual tem o mesmo sentido do
/// manual: `ev` maior escurece. Sem pixel válido, `L̄ = alvo`.
#[must_use]
pub fn ev_alvo_limitado(log2_mean: Option<f32>, target: f32, ev: f32, limit: f32) -> f32 {
    let scene = match log2_mean {
        Some(mean) => target.log2() - mean,
        None => 0.0,
    };
    (scene - ev).clamp(-limit, limit)
}

/// EV-alvo limitado pelo teto padrão da exposição (`EXPOSURE_EV_LIMIT`).
#[must_use]
pub fn ev_alvo(log2_mean: Option<f32>, target: f32, ev: f32) -> f32 {
    ev_alvo_limitado(log2_mean, target, ev, EXPOSURE_EV_LIMIT)
}

/// EV-alvo com o desvio de calibração (`EXPOSURE_KEY_OFFSET_STOPS`), o que o passe aplica.
#[must_use]
pub fn calibrated_ev_alvo(log2_mean: Option<f32>, target: f32, ev: f32) -> f32 {
    ev_alvo(log2_mean, target, ev) + EXPOSURE_KEY_OFFSET_STOPS
}

/// `true` enquanto a auto-exposição ainda está a mais de `threshold` EV do alvo da cena (W32).
///
/// `applied_ev` é o EV efetivamente aplicado (`ExposureSolve::ev`, o mesmo `exposureEv` do still);
/// o alvo aplicado é o negativo de [`calibrated_ev_alvo`], com o mesmo `limit` que o passe usa
/// (a noite reduz o limite para `EXPOSURE_NIGHT_EV_LIMIT`). Sem pixel válido no histograma
/// (`log2_mean = None`) a exposição segura o estado anterior e não há o que convergir.
#[must_use]
pub fn auto_exposure_adapting(applied_ev: f32, log2_mean: Option<f32>, target: f32, manual_ev: f32, limit: f32, threshold: f32) -> bool {
    auto_exposure_adapting_mode(applied_ev, log2_mean, target, manual_ev, limit, threshold, 0.0)
}

/// Como [`auto_exposure_adapting`], somando o viés do modo (`mode_bias_ev`) ao alvo aplicado.
#[must_use]
pub fn auto_exposure_adapting_mode(applied_ev: f32, log2_mean: Option<f32>, target: f32, manual_ev: f32, limit: f32, threshold: f32, bias: f32) -> bool {
    auto_exposure_adapting_mode_capped(applied_ev, log2_mean, target, manual_ev, limit, threshold, bias, 0.0)
}

/// Como [`auto_exposure_adapting_mode`], com o teto do EV aplicado (ficha W66). O sinal de
/// convergência precisa usar exatamente o mesmo alvo que o passe aplica, senão a prévia nunca assenta
/// num interior com o teto ativo.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn auto_exposure_adapting_mode_capped(
    applied_ev: f32,
    log2_mean: Option<f32>,
    target: f32,
    manual_ev: f32,
    limit: f32,
    threshold: f32,
    bias: f32,
    cap: f32,
) -> bool {
    if log2_mean.is_none() {
        return false;
    }
    let target_ev = calibrated_ev_alvo_mode_capped(log2_mean, target, manual_ev, limit, bias, cap);
    (applied_ev + target_ev).abs() > threshold
}

/// Multiplicador de um EV-alvo: `2^EV_alvo / 1,2` (igual a `1/(1,2·2^EV)` com `EV = −EV_alvo`).
#[must_use]
pub fn multiplier_of_ev_alvo(ev_alvo: f32) -> f32 {
    ev_alvo.exp2() / EXPOSURE_CALIBRATION
}

/// Retenção por frame da adaptação: `a = exp(−taxa·dt)` (taxa em 1/s, SCHEMAS `adaptationSpeed`).
#[must_use]
pub fn retention(rate_per_s: f32, dt_s: f32) -> f32 {
    (-rate_per_s * dt_s).exp()
}

/// Adaptação em log2: `log_m = mix(log2(alvo), log2(anterior), a)`, com `a^3,75` quando o alvo é
/// menor que o anterior (a cena clareou). A retenção `a < 1` vira menor, ou seja, a adaptação ao
/// clarear é mais rápida que ao escurecer, como o olho. Sem anterior, vai direto ao alvo.
#[must_use]
pub fn adapt(target: f32, previous: Option<f32>, retention: f32) -> f32 {
    match previous {
        None => target,
        // Cena estável: o alvo é o próprio anterior, sem ruído de arredondamento do exp2/log2.
        Some(prev) if prev == target => target,
        Some(prev) => {
            let a = if target < prev { retention.powf(EXPOSURE_ASYMMETRY) } else { retention };
            (target.log2() * (1.0 - a) + prev.log2() * a).exp2()
        }
    }
}

/// Solução completa de um frame no modo auto (compatível com a API anterior). `previous` é o
/// multiplicador do frame anterior (`None` no primeiro frame e em still, que mede só o próprio
/// frame). Histograma vazio segura o anterior.
#[must_use]
pub fn solve(histogram: &Histogram, target: f32, ev: f32, previous: Option<f32>, retention: f32) -> ExposureSolve {
    solve_mode(histogram, target, ev, previous, retention, ExposureMode::Auto, EXPOSURE_EV_LIMIT)
}

/// Solução de um frame no modo pedido (ficha W52): o viés e o teto vêm de [`mode_bias_ev`] e
/// [`mode_ev_limit`]. A medição (`Histogram`) já é ponderada ao centro e sem a cauda superior.
#[must_use]
pub fn solve_mode(histogram: &Histogram, target: f32, ev: f32, previous: Option<f32>, retention: f32, mode: ExposureMode, limit: f32) -> ExposureSolve {
    solve_mode_capped(histogram, target, ev, previous, retention, mode, limit, 0.0)
}

/// Como [`solve_mode`], com o teto do EV aplicado (ficha W66). `cap = 0` mantém o caminho anterior.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn solve_mode_capped(
    histogram: &Histogram,
    target: f32,
    ev: f32,
    previous: Option<f32>,
    retention: f32,
    mode: ExposureMode,
    limit: f32,
    cap: f32,
) -> ExposureSolve {
    let log2_mean = histogram.log2_mean();
    let bias = mode_bias_ev(mode);
    if histogram.total() == 0 {
        let held = previous.unwrap_or_else(|| multiplier_of_ev_alvo(calibrated_ev_alvo_mode_capped(None, target, ev, limit, bias, cap)));
        return finish(held, None);
    }
    let wanted = multiplier_of_ev_alvo(calibrated_ev_alvo_mode_capped(log2_mean, target, ev, limit, bias, cap));
    finish(adapt(wanted, previous, retention), log2_mean)
}

/// EV-alvo calibrado com limite e viés de modo (o passe aplica esta forma).
#[must_use]
pub fn calibrated_ev_alvo_mode(log2_mean: Option<f32>, target: f32, ev: f32, limit: f32, bias: f32) -> f32 {
    ev_alvo_limitado(log2_mean, target, ev, limit) + EXPOSURE_KEY_OFFSET_STOPS + bias
}

/// Teto de **clareamento** do EV aplicado (ficha W66): limita o EV-alvo final positivo, já com o
/// desvio de calibração e o viés do modo. `cap <= 0` desliga (caminho anterior, bit a bit). O lado
/// de escurecer continua livre: `cap = 3` garante `EV aplicado >= −3` (nunca clareia mais de 3
/// stops), mas uma cena a ponto de estourar ainda pode ser escurecida o quanto precisar.
#[must_use]
pub fn apply_ev_cap(ev_alvo: f32, cap: f32) -> f32 {
    if cap > 0.0 {
        ev_alvo.min(cap)
    } else {
        ev_alvo
    }
}

/// Como [`calibrated_ev_alvo_mode`], com o teto do EV aplicado (W66).
#[must_use]
pub fn calibrated_ev_alvo_mode_capped(log2_mean: Option<f32>, target: f32, ev: f32, limit: f32, bias: f32, cap: f32) -> f32 {
    apply_ev_cap(calibrated_ev_alvo_mode(log2_mean, target, ev, limit, bias), cap)
}

fn finish(multiplier: f32, log2_mean: Option<f32>) -> ExposureSolve {
    ExposureSolve {
        multiplier,
        ev: -(EXPOSURE_CALIBRATION * multiplier).log2(),
        log2_mean,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::EXPOSURE_FRAME_DT_S;

    const EPS_EV: f32 = 1.0e-3;

    /// EV-alvo de um frame uniforme de luminância `l`, com alvo 0,18 e `ev = 0`.
    fn ev_alvo_de_constante(l: f32) -> f32 {
        let histogram = Histogram::from_pixels(&[[l, l, l]; 64]);
        ev_alvo(histogram.log2_mean(), 0.18, 0.0)
    }

    #[test]
    fn constante_de_dezoito_por_cento_da_ev_zero() {
        // L = 0,18 ⇒ log2(0,18/0,18) = 0.
        assert!(ev_alvo_de_constante(0.18).abs() <= EPS_EV);
    }

    #[test]
    fn constante_mais_clara_da_menos_um_ev() {
        // L = 0,36 ⇒ log2(0,18/0,36) = −1.
        assert!((ev_alvo_de_constante(0.36) - (-1.0)).abs() <= EPS_EV);
    }

    #[test]
    fn constante_mais_escura_da_mais_dois_ev() {
        // L = 0,045 ⇒ log2(0,18/0,045) = log2(4) = 2.
        assert!((ev_alvo_de_constante(0.045) - 2.0).abs() <= EPS_EV);
    }

    #[test]
    fn bin_do_log2_da_faixa_da_spec() {
        // u = log2(L)·0,03 + 0,556; bin = floor(64·u).
        // L = 2^-8: u = −0,24 + 0,556 = 0,316; 64·0,316 = 20,224 ⇒ bin 20 (não 0: a faixa da spec
        // é 2^-18,5 … 2^14,8, não a da ficha).
        assert_eq!(bin_of_log2(-8.0), 20);
        // L = 2^6: u = 0,18 + 0,556 = 0,736; 64·0,736 = 47,104 ⇒ bin 47.
        assert_eq!(bin_of_log2(6.0), 47);
        // Extremos da faixa: log2 = −18,5 ⇒ u ≈ 0; log2 = 14,8 ⇒ u ≈ 1 (clamp nos limites).
        assert_eq!(bin_of_log2(-30.0), 0);
        assert_eq!(bin_of_log2(30.0), 63);
    }

    #[test]
    fn largura_do_bin_e_meio_stop() {
        // 1/(64·0,03) = 0,520833… stop por bin (a spec diz 0,52).
        assert!((bin_width_stops() - 0.520_833).abs() <= 1.0e-5);
    }

    #[test]
    fn percentis_de_histograma_sintetico() {
        let mut bins = [0u32; HIST_BINS];
        bins[10] = 500;
        bins[20] = 500;
        // P40 cai no bin 10 (acumulado 500 ≥ 0,4·1000); P99,5 cai no bin 20 (acumulado 1000 ≥ 995).
        assert_eq!(percentile_bin(&bins, EXPOSURE_PCT_LOW), Some(10));
        assert_eq!(percentile_bin(&bins, EXPOSURE_PCT_HIGH), Some(20));
    }

    #[test]
    fn histograma_vazio_nao_tem_percentil() {
        let bins = [0u32; HIST_BINS];
        assert_eq!(percentile_bin(&bins, 0.5), None);
    }

    #[test]
    fn pixels_invalidos_nao_contam() {
        // Válido: só o primeiro. Preto, NaN, inf e L = 0,2·0,2126 − 0,1·0,7152 < 0 não contam.
        let pixels = [
            [0.18, 0.18, 0.18],
            [0.0, 0.0, 0.0],
            [f32::NAN, 0.2, 0.2],
            [f32::INFINITY, 0.2, 0.2],
            [0.2, -0.1, 0.0],
        ];
        let histogram = Histogram::from_pixels(&pixels);
        assert_eq!(histogram.total(), 1);
    }

    #[test]
    fn adaptacao_de_mais_dois_ev_em_27_frames() {
        // Degrau de +2 EV de brilho da cena: o multiplicador cai 4 vezes (prévio 1,0 → alvo 0,25).
        // a = exp(−2·(1/60)) = exp(−1/30) por frame; como o alvo é menor, a^3,75 = exp(−0,125).
        // Erro em log2 d_n = 2·exp(−0,125·n). Convergiu quando |2^d − 1| ≤ 0,05, ou seja,
        // d ≤ log2(1,05) = 0,070389 ⇔ exp(−0,125·n) ≤ 0,0351945 ⇔ n ≥ 26,78 ⇒ 27 frames.
        let retention = retention(2.0, EXPOSURE_FRAME_DT_S);
        let target = 0.25_f32;
        let previous = 1.0_f32;
        let mut current = previous;
        let mut frames = 0;
        while (current / target - 1.0).abs() > 0.05 {
            current = adapt(target, Some(current), retention);
            frames += 1;
            assert!(frames < 200, "não converge");
        }
        assert_eq!(frames, 27);
    }

    #[test]
    fn adaptacao_de_menos_dois_ev_em_99_frames() {
        // Degrau de −2 EV de brilho (cena escurece): alvo 4,0 vs prévio 1,0, retenção cheia
        // a = exp(−1/30). Erro d_n = −2·exp(−n/30). Convergiu quando |2^d − 1| ≤ 0,05, ou seja,
        // −d ≤ −log2(0,95) = 0,074002 ⇔ exp(−n/30) ≤ 0,0370012 ⇔ n ≥ 98,9 ⇒ 99 frames.
        let retention = retention(2.0, EXPOSURE_FRAME_DT_S);
        let target = 4.0_f32;
        let previous = 1.0_f32;
        let mut current = previous;
        let mut frames = 0;
        while (current / target - 1.0).abs() > 0.05 {
            current = adapt(target, Some(current), retention);
            frames += 1;
            assert!(frames < 400, "não converge");
        }
        assert_eq!(frames, 99);
    }

    #[test]
    fn primeiro_frame_nao_adapta() {
        assert_eq!(adapt(0.5, None, 0.9), 0.5);
    }

    #[test]
    fn constante_de_dezoito_com_desvio_de_calibracao() {
        let histogram = Histogram::from_pixels(&[[0.18, 0.18, 0.18]; 16]);
        let solved = solve(&histogram, 0.18, 0.0, None, retention(2.0, EXPOSURE_FRAME_DT_S));
        // Com o desvio de calibração de +1,34 stops: 2^1,34/1,2 = 2,111… e EV registrado −1,34.
        // Por Python independente: 2,1111111… (a constante de calibração é 1,34, na params.rs).
        assert!(
            (solved.multiplier - 2.0_f32.powf(1.34) / 1.2).abs() <= 1.0e-5,
            "multiplicador {}",
            solved.multiplier
        );
        assert!((solved.ev + 1.34).abs() <= EPS_EV, "EV {}", solved.ev);
    }

    #[test]
    fn sem_pixel_valido_segura_o_anterior() {
        let black = Histogram::from_pixels(&[[0.0, 0.0, 0.0]; 4]);
        let solved = solve(&black, 0.18, 0.0, Some(0.5), 0.9);
        assert_eq!(solved.multiplier, 0.5);
        assert_eq!(solved.log2_mean, None);
    }

    #[test]
    fn peso_central_gaussiano_tem_literais() {
        // 5×5: centro (2,2) em r² = 0 ⇒ 64; aresta (2,0) em r² = 0,64 ⇒ exp(−1,28)·64 = 17,79
        // ⇒ 18; canto (0,0) em r² = 1,28 ⇒ exp(−2,56)·64 = 4,95 ⇒ 5.
        assert_eq!(center_weight(2, 2, 5, 5), 64);
        assert_eq!(center_weight(2, 0, 5, 5), 18);
        assert_eq!(center_weight(0, 0, 5, 5), 5);
        // A soma dos 25 pesos do frame 5×5 é 580 (literais acima repetidos nas linhas/colunas).
        let histogram = Histogram::from_frame(&[[0.18, 0.18, 0.18]; 25], 5, 5);
        assert_eq!(histogram.total(), 580);
    }

    #[test]
    fn cinco_por_cento_de_pixels_cem_vezes_mais_brilhantes_nao_movem_o_ev() {
        // 400 pixels: 380 em 0,18 e 20 (5 %) em 18,0 (100×). P90 continua na faixa normal;
        // o P99,5 antigo cairia nas altas luzes e deslocaria a média em > 6 stops.
        let mut pixels = vec![[0.18_f32; 3]; 400];
        for pixel in pixels.iter_mut().take(20) {
            *pixel = [18.0, 18.0, 18.0];
        }
        let lit = Histogram::from_pixels(&pixels);
        let clean = Histogram::from_pixels(&vec![[0.18_f32; 3]; 400]);
        let retention = retention(2.0, EXPOSURE_FRAME_DT_S);
        let with_lights = solve(&lit, 0.18, 0.0, None, retention);
        let without = solve(&clean, 0.18, 0.0, None, retention);
        assert!(
            (with_lights.ev - without.ev).abs() <= 0.3,
            "EV com altas luzes {} vs sem {}",
            with_lights.ev,
            without.ev
        );
        // O frame uniforme 0,18 registra só a calibração: EV = −1,34 (literal).
        assert!((without.ev + 1.34).abs() <= EPS_EV, "EV {}", without.ev);
        // Prova da rejeição: P99,5 está ~6,44 stops acima do P90 (log2(100) = 6,64).
        let p90 = lit.log2_percentile(0.90).expect("P90");
        let p995 = lit.log2_percentile(0.995).expect("P99,5");
        assert!(p995 - p90 > 6.0, "P99,5 {p995} vs P90 {p90}");
        // A média antiga (P40…P99,5) ficaria ~3,32 stops acima da nova (P40…P90): antes, o EV
        // mudava > 2; a ficha exige ≤ 0,3 com a cauda rejeitada.
        let media_antiga = (lit.log2_percentile(0.40).expect("P40") + p995) * 0.5;
        let media_nova = lit.log2_mean().expect("média nova");
        assert!(media_antiga - media_nova > 2.0, "antiga {media_antiga} vs nova {media_nova}");
    }

    #[test]
    fn modos_aplicam_vies_e_teto_com_literais() {
        let retention = retention(2.0, EXPOSURE_FRAME_DT_S);
        let histogram = Histogram::from_pixels(&[[0.18, 0.18, 0.18]; 16]);
        // Interior: viés de +1 EV além da calibração ⇒ EV registrado −2,34.
        let interior = solve_mode(&histogram, 0.18, 0.0, None, retention, ExposureMode::Interior, 5.0);
        assert!((interior.ev + 2.34).abs() <= EPS_EV, "EV interior {}", interior.ev);
        assert_eq!(mode_bias_ev(ExposureMode::Interior), 1.0);
        assert_eq!(mode_ev_limit(ExposureMode::Interior, 5.0), 3.0);

        // Cena 10,813781 EV abaixo do alvo: auto limita em 5 EV (EV −6,34); interior limita em 3
        // (EV −5,34), com o viés de +1 e a calibração de +1,34.
        let dark = Histogram::from_pixels(&[[0.0001, 0.0001, 0.0001]; 16]);
        let auto = solve_mode(&dark, 0.18, 0.0, None, retention, ExposureMode::Auto, 5.0);
        let capped = solve_mode(&dark, 0.18, 0.0, None, retention, ExposureMode::Interior, 3.0);
        assert!((auto.ev + 6.34).abs() <= EPS_EV, "EV auto {}", auto.ev);
        assert!((capped.ev + 5.34).abs() <= EPS_EV, "EV interior {}", capped.ev);

        // Manual não mede: sem viés e com o teto base (o passe nem roda).
        assert!(!ExposureMode::Manual.is_auto());
        assert_eq!(mode_bias_ev(ExposureMode::Manual), 0.0);
        assert_eq!(mode_ev_limit(ExposureMode::Manual, 5.0), 5.0);
        // A noite já reduz o limite; o interior nunca o aumenta.
        assert_eq!(mode_ev_limit(ExposureMode::Interior, 1.0), 1.0);
    }

    #[test]
    fn teto_do_ev_aplicado_no_interior_tem_literais() {
        let retention = retention(2.0, EXPOSURE_FRAME_DT_S);
        let dark = Histogram::from_pixels(&[[0.0001, 0.0001, 0.0001]; 16]);
        // Sem teto: 5 EV de compensação + 1,34 de calibração ⇒ EV −6,34 (teste anterior).
        // Com teto de 3,0 EV no EV aplicado: EV −3,0 e multiplicador 2^3/1,2 = 6,6667 (literais).
        let capped = solve_mode_capped(&dark, 0.18, 0.0, None, retention, ExposureMode::Auto, 5.0, 3.0);
        assert!((capped.ev + 3.0).abs() <= EPS_EV, "EV {}", capped.ev);
        assert!((capped.multiplier - 6.666_667).abs() <= 1e-4, "m {}", capped.multiplier);
        // O viés do interior (+1) não vence o teto do EV aplicado.
        let interior = solve_mode_capped(&dark, 0.18, 0.0, None, retention, ExposureMode::Interior, 5.0, 3.0);
        assert!((interior.ev + 3.0).abs() <= EPS_EV, "EV {}", interior.ev);
        // Cena no alvo: 1,34 de calibração fica abaixo do teto, nada muda.
        let neutral = Histogram::from_pixels(&[[0.18, 0.18, 0.18]; 16]);
        assert!((solve_mode_capped(&neutral, 0.18, 0.0, None, retention, ExposureMode::Auto, 5.0, 3.0).ev + 1.34).abs() <= EPS_EV);
        // `cap = 0` desliga: comportamento anterior (EV −6,34).
        assert!((solve_mode_capped(&dark, 0.18, 0.0, None, retention, ExposureMode::Auto, 5.0, 0.0).ev + 6.34).abs() <= EPS_EV);

        // Função pura do teto: só o lado de clarear é limitado; escurecer segue livre.
        assert_eq!(apply_ev_cap(5.2, 3.0), 3.0);
        assert_eq!(apply_ev_cap(-9.0, 3.0), -9.0);
        assert_eq!(apply_ev_cap(1.34, 3.0), 1.34);
        assert_eq!(apply_ev_cap(5.2, 0.0), 5.2, "cap 0 desliga");

        // Convergência: com o teto, o EV aplicado assenta em −3,0 (não em −6,34).
        assert!(!auto_exposure_adapting_mode_capped(-3.0, Some(-13.287_712), 0.18, 0.0, 5.0, 0.05, 0.0, 3.0));
        assert!(auto_exposure_adapting_mode_capped(-3.34, Some(-13.287_712), 0.18, 0.0, 5.0, 0.05, 0.0, 3.0));
        // Sem o teto, o mesmo quadro continua querendo −6,34.
        assert!(auto_exposure_adapting_mode_capped(-3.0, Some(-13.287_712), 0.18, 0.0, 5.0, 0.05, 0.0, 0.0));
    }

    #[test]
    fn auto_exposicao_adaptando_usa_o_erro_contra_o_alvo() {
        // log2(0,18) = −2,473900; alvo calibrado = 0 − (−2,473900) + 1,34 = 1,34; EV aplicado
        // convergido = −1,34 (literais calculados à mão, não pelo código testado).
        assert!(!auto_exposure_adapting(-1.34, Some(-2.473_9), 0.18, 0.0, 5.0, 0.05));
        // 0,04 EV de erro ainda é convergido; 0,06 EV não é.
        assert!(!auto_exposure_adapting(-1.30, Some(-2.473_9), 0.18, 0.0, 5.0, 0.05));
        assert!(auto_exposure_adapting(-1.28, Some(-2.473_9), 0.18, 0.0, 5.0, 0.05));
        // Cena 1 EV mais clara (log2 médio −1,473900): alvo calibrado 0,34; o EV aplicado de −1,34
        // deixa 1 EV de erro.
        assert!(auto_exposure_adapting(-1.34, Some(-1.473_9), 0.18, 0.0, 5.0, 0.05));
        // Noite: limite de 1 EV. Cena 3,526 EV mais escura ⇒ alvo bruto 3,526, limitado a 1,00,
        // + 1,34 de calibração = 2,34; aplicado −2,34 está convergido (−1,34 deixaria 1 EV).
        assert!(!auto_exposure_adapting(-2.34, Some(-6.0), 0.18, 0.0, 1.0, 0.05));
        assert!(auto_exposure_adapting(-1.34, Some(-6.0), 0.18, 0.0, 1.0, 0.05));
        // Histograma sem pixel válido: nada a convergir.
        assert!(!auto_exposure_adapting(-1.34, None, 0.18, 0.0, 5.0, 0.05));
    }
}
