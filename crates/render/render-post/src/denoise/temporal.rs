//! Acumulação temporal do GI com momentos de 1ª/2ª ordem (SVGF), espelho em CPU de
//! `shaders/denoise_temporal.wgsl`.
//!
//! O histórico guarda `m1 = E[c]`, `m2 = E[c²]`, comprimento efetivo, profundidade linear, normal e
//! ID de material. A reprojeção (matrizes) é responsabilidade do chamador/GPU: aqui a amostra já
//! chega no pixel atual e o histórico, no pixel reprojetado. Na GPU, profundidade, normal e material
//! do histórico chegam por cópia da geometria do quadro (`gpu.rs`), não por escrita do shader.
//! Qualquer mudança de número aqui exige a mesma mudança no WGSL.

use crate::denoise::GiDenoisePlan;

/// Luminância Rec.709 de uma cor linear (a mesma de `exposure_cpu.rs`).
#[must_use]
pub fn luminance(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Estado do histórico de um pixel.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct History {
    /// Momento de 1ª ordem (irradiância filtrada, já sem albedo).
    pub mean: [f32; 3],
    /// Momento de 2ª ordem (`E[c²]`).
    pub mean_sq: [f32; 3],
    /// Comprimento efetivo do histórico em quadros.
    pub length: f32,
    /// Profundidade linear do pixel quando o histórico foi escrito (m).
    pub depth: f32,
    /// Normal de mundo do pixel quando o histórico foi escrito.
    pub normal: [f32; 3],
    /// Índice de material do pixel quando o histórico foi escrito.
    pub material: u32,
}

impl History {
    /// Histórico de uma única amostra.
    #[must_use]
    pub fn from_sample(sample: &TemporalSample) -> Self {
        let c = sample.irradiance;
        Self {
            mean: c,
            mean_sq: [c[0] * c[0], c[1] * c[1], c[2] * c[2]],
            length: 1.0,
            depth: sample.depth,
            normal: sample.normal,
            material: sample.material,
        }
    }
}

/// Amostra do quadro atual de um pixel.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TemporalSample {
    /// Irradiância demodulada (sem albedo).
    pub irradiance: [f32; 3],
    /// Confiança do traço: fração dos raios resolvidos na tela (0 = nenhum).
    ///
    /// Pesa o passo da acumulação (`α · confiança`): um pixel cujo raio não resolveu nada **não tem
    /// informação** e não pode escurecer o histórico; com um de dois raios o passo vale metade. Sem
    /// isso, a taxa de acerto do pixel (que varia em poucos texels) escorria para dentro da média
    /// temporal como mancha escura de baixa frequência.
    pub confidence: f32,
    /// Profundidade linear (m); `0` ou `inf` = céu.
    pub depth: f32,
    /// Normal de mundo (unitária).
    pub normal: [f32; 3],
    /// Índice de material.
    pub material: u32,
}

/// Variância por canal: `max(m2 − m1², 0)`.
#[must_use]
pub fn variance(mean: [f32; 3], mean_sq: [f32; 3]) -> [f32; 3] {
    [0, 1, 2].map(|k| (mean_sq[k] - mean[k] * mean[k]).max(0.0))
}

/// Produto escalar de duas normais.
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Piso do desvio-padrão da luma para a rejeição do histórico: `max(0,1; 0,2·|luma|)`.
///
/// O ruído de dois raios cresce com o sinal (uma superfície ao sol tem radância O(1) e um raio que
/// erra vale 0), então um piso só absoluto reiniciaria o histórico nas superfícies claras. Espelho de
/// `LUMA_STD_FLOOR`/`LUMA_REL_STD_FLOOR` no WGSL.
#[must_use]
pub fn luma_std_floor(luma: f32) -> f32 {
    (crate::denoise::GI_DENOISE_LUMA_REL_STD_FLOOR * luma.abs()).max(crate::denoise::GI_DENOISE_LUMA_STD_FLOOR)
}

/// Acumula a amostra no histórico, com rejeição por geometria e por desvio de luminância.
///
/// `history = None` (primeiro quadro, disoclusão ou reset) devolve o histórico da amostra atual.
/// O passo da média é `max(1/n, α_min) · confiança`, e a rejeição **preserva a variância** do histórico
/// rejeitado (a guia do à-trous precisa dela para continuar filtrando depois da disoclusão).
#[must_use]
pub fn accumulate(history: Option<&History>, sample: &TemporalSample, plan: &GiDenoisePlan) -> History {
    let Some(history) = history else {
        return History::from_sample(sample);
    };
    // Nenhum raio resolvido: a amostra não tem informação nenhuma. Não entra na média **e não
    // reinicia o histórico** (o 0 do traço não é uma medição de luz; era ele que virava mancha escura).
    if sample.confidence <= 0.0 {
        return *history;
    }
    let depth_scale = history.depth.abs().max(1.0e-3);
    let depth_ok = (history.depth - sample.depth).abs() <= plan.depth_reject_rel * depth_scale;
    let normal_ok = dot(history.normal, sample.normal) >= plan.normal_reject_cos;
    let material_ok = history.material == sample.material;
    let luma_history = luminance(history.mean);
    let floor = luma_std_floor(luma_history);
    let sigma = luminance(variance(history.mean, history.mean_sq)).max(floor * floor).sqrt();
    let luma_step = (luminance(sample.irradiance) - luma_history).abs();
    let luma_ok = luma_step <= plan.luma_reject_sigma * sigma + plan.luma_reject_abs;
    if !(depth_ok && normal_ok && material_ok && luma_ok) {
        // Rejeição = reinício do histórico (média e comprimento), **não** da variância: guardar
        // `mean_sq = c² + σ²` mantém `variance(m1, m2)` igual à do histórico rejeitado, e o à-trous
        // continua com a régua de variância certa para o primeiro quadro novo (variância nula
        // congelava a guia de luma e mantinha o grão).
        let kept = variance(history.mean, history.mean_sq);
        let c = sample.irradiance;
        return History {
            mean: c,
            mean_sq: [c[0] * c[0] + kept[0], c[1] * c[1] + kept[1], c[2] * c[2] + kept[2]],
            length: 1.0,
            depth: sample.depth,
            normal: sample.normal,
            material: sample.material,
        };
    }

    let length = (history.length + 1.0).min(plan.max_history as f32);
    let alpha = (1.0 / length).max(plan.alpha_min) * sample.confidence.clamp(0.0, 1.0);
    let mean = [0, 1, 2].map(|k| history.mean[k] + alpha * (sample.irradiance[k] - history.mean[k]));
    let mean_sq = [0, 1, 2].map(|k| {
        let c2 = sample.irradiance[k] * sample.irradiance[k];
        history.mean_sq[k] + alpha * (c2 - history.mean_sq[k])
    });
    History {
        mean,
        mean_sq,
        length,
        depth: sample.depth,
        normal: sample.normal,
        material: sample.material,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::denoise::GiDenoisePlan;

    fn sample(irradiance: f32, depth: f32, normal: [f32; 3], material: u32) -> TemporalSample {
        TemporalSample {
            irradiance: [irradiance; 3],
            confidence: 1.0,
            depth,
            normal,
            material,
        }
    }

    fn with_confidence(mut sample: TemporalSample, confidence: f32) -> TemporalSample {
        sample.confidence = confidence;
        sample
    }

    #[test]
    fn tres_amostras_tem_media_e_variancia_literais() {
        // Conta à mão (α_min 0,1, histórico máximo 32):
        // quadro 1: m1 = 1,0, m2 = 1,0, n = 1.
        // quadro 2 (1,01): α = 1/2 = 0,5 ⇒ m1 = 1,005, m2 = (1 + 1,0201)/2 = 1,01005.
        // quadro 3 (0,99): α = 1/3 ⇒ m1 = (2/3)·1,005 + (1/3)·0,99 = 1,0;
        //                  m2 = (2/3)·1,01005 + (1/3)·0,9801 = 1,0000666667.
        // Variância = 1,0000666667 − 1,0 = 0,0000666667.
        let plan = GiDenoisePlan::high();
        let mut history = accumulate(None, &sample(1.0, 2.0, [0.0, 0.0, 1.0], 7), &plan);
        history = accumulate(Some(&history), &sample(1.01, 2.0, [0.0, 0.0, 1.0], 7), &plan);
        assert!((history.mean[0] - 1.005).abs() < 1e-6, "m1 após 2 = {}", history.mean[0]);
        assert!((history.length - 2.0).abs() < 1e-6);
        history = accumulate(Some(&history), &sample(0.99, 2.0, [0.0, 0.0, 1.0], 7), &plan);
        assert!((history.mean[0] - 1.0).abs() < 1e-6, "m1 após 3 = {}", history.mean[0]);
        // Variância = 1,0000666667 − 1,0 = 0,0000666667 (a diferença ~1e-7 é o arredondamento
        // de `α = 1/3` em f32; a conta à mão é a referência).
        let var = variance(history.mean, history.mean_sq);
        assert!((var[0] - 0.000_066_666_7).abs() < 2e-7, "var = {}", var[0]);
        assert!((history.length - 3.0).abs() < 1e-6);
    }

    #[test]
    fn rejeicao_por_profundidade_normal_e_material_reinicia_o_historico() {
        let plan = GiDenoisePlan::high();
        let base = History {
            mean: [1.0; 3],
            mean_sq: [1.25; 3],
            length: 12.0,
            depth: 2.0,
            normal: [0.0, 0.0, 1.0],
            material: 3,
        };
        // Profundidade 2,5 m: |2,0 − 2,5| = 0,5 > 0,1·2,0 = 0,2 ⇒ reinicia.
        let depth_reject = accumulate(Some(&base), &sample(1.0, 2.5, [0.0, 0.0, 1.0], 3), &plan);
        assert_eq!(depth_reject.length, 1.0);
        // Normal ortogonal: dot = 0 < 0,9 ⇒ reinicia.
        let normal_reject = accumulate(Some(&base), &sample(1.0, 2.0, [1.0, 0.0, 0.0], 3), &plan);
        assert_eq!(normal_reject.length, 1.0);
        // Material diferente ⇒ reinicia.
        let material_reject = accumulate(Some(&base), &sample(1.0, 2.0, [0.0, 0.0, 1.0], 4), &plan);
        assert_eq!(material_reject.length, 1.0);
        // Tudo igual e sem desvio de luma ⇒ aceita e acumula (n = 13).
        let accepted = accumulate(Some(&base), &sample(1.0, 2.0, [0.0, 0.0, 1.0], 3), &plan);
        assert!((accepted.length - 13.0).abs() < 1e-6);
        // A variância do histórico rejeitado é preservada: 1,25 − 1,0 = 0,25 (√ = 0,5) nos três reinícios.
        for rejected in [&depth_reject, &normal_reject, &material_reject] {
            let var = variance(rejected.mean, rejected.mean_sq);
            assert!((var[0] - 0.25).abs() < 1e-6, "variância preservada = {}", var[0]);
        }
    }

    #[test]
    fn amostra_sem_raio_resolvido_nao_escurece_o_historico() {
        // Confiança 0 (nenhum dos dois raios resolveu na tela): a média e os momentos ficam intactos —
        // antes, o 0 do traço entrava com α = 0,1 e virava mancha escura. Com 1 de 2 raios o passo é a
        // metade: m1 = 1,0 + 0,5·(0,2 − 1,0) = 0,6.
        let plan = GiDenoisePlan::high();
        let mut history = accumulate(None, &sample(1.0, 3.0, [0.0, 1.0, 0.0], 1), &plan);
        for _ in 0..7 {
            history = accumulate(Some(&history), &sample(1.0, 3.0, [0.0, 1.0, 0.0], 1), &plan);
        }
        assert_eq!(history.mean, [1.0; 3]);
        let sem_raio = accumulate(Some(&history), &with_confidence(sample(0.0, 3.0, [0.0, 1.0, 0.0], 1), 0.0), &plan);
        assert_eq!(sem_raio.mean, [1.0; 3], "confiança 0 mudou a média");
        assert_eq!(history.mean, [1.0; 3]);
        let meio = accumulate(Some(&history), &with_confidence(sample(0.9, 3.0, [0.0, 1.0, 0.0], 1), 0.5), &plan);
        // α = max(1/9; 0,1)·0,5 = 1/18 ⇒ 1,0 − (1/18)·0,1 = 0,9944444.
        assert!((meio.mean[0] - (1.0 - 0.1 / 18.0)).abs() < 1e-6, "m1 = {}", meio.mean[0]);
    }

    #[test]
    fn mudanca_brusca_de_luz_converge_em_ate_tres_quadros() {
        // Histórico estável em 1,0 durante 8 quadros (variância ~0). No quadro 9 a luz cai para
        // 0,2: |Δluma| = 0,8 > 3·max(0,1; 0,2·1,0) + 0,08 = 0,68 ⇒ rejeita e reinicia com 0,2 exato.
        let plan = GiDenoisePlan::high();
        let mut history = accumulate(None, &sample(1.0, 3.0, [0.0, 1.0, 0.0], 1), &plan);
        for _ in 0..7 {
            history = accumulate(Some(&history), &sample(1.0, 3.0, [0.0, 1.0, 0.0], 1), &plan);
        }
        assert!((history.mean[0] - 1.0).abs() < 1e-6);
        for _ in 0..3 {
            history = accumulate(Some(&history), &sample(0.2, 3.0, [0.0, 1.0, 0.0], 1), &plan);
        }
        assert!((history.mean[0] - 0.2).abs() < 1e-6, "após 3 quadros = {}", history.mean[0]);
    }

    #[test]
    fn piso_relativo_segura_o_ruido_de_superficie_clara() {
        // Superfície ao sol com luma ~1,0 e ruído de dois raios de ±0,5: com o piso relativo (20 % da
        // luma) o limite é 3·0,2 + 0,08 = 0,68 e o histórico acumula os 16 quadros. Com só o piso
        // absoluto (0,1) o limite cairia para 0,38 e cada quadro reiniciaria (o grão da W25d).
        let plan = GiDenoisePlan::high();
        let mut history = accumulate(None, &sample(1.0, 3.0, [0.0, 1.0, 0.0], 1), &plan);
        for quadro in 0..15 {
            let value = if quadro % 2 == 0 { 0.5 } else { 1.0 };
            history = accumulate(Some(&history), &sample(value, 3.0, [0.0, 1.0, 0.0], 1), &plan);
        }
        assert!((history.length - 16.0).abs() < 1e-6, "comprimento = {}", history.length);
        assert!(history.mean[0] > 0.5, "média convergiu para {}", history.mean[0]);
    }

    #[test]
    fn ruido_branco_cai_pelo_menos_oito_vezes_e_mantem_a_media() {
        // Ruído branco determinístico de média 0 e variância 0,000525 por quadro:
        // q = {−3,5; −2,5; …; 3,5}·0,01 ⇒ E[q²] = 5,25·0,0001 = 0,000525 (conta à mão).
        // Cada pixel usa a sequência (i·5 + t·3) mod 8; o filtro temporal acumula 24 quadros.
        // A variância espacial da saída tem de cair ≥ 8× em relação ao primeiro quadro (a média
        // não pode se deslocar mais de 1 %). Os limites 8× e 1 % são literais da ficha W11b.
        let plan = GiDenoisePlan::high();
        const PIXELS: usize = 256;
        const FRAMES: u32 = 24;
        let noise = |pixel: usize, frame: u32| -> f32 {
            let index = (pixel as u32 * 5 + frame * 3) % 8;
            (index as f32 - 3.5) * 0.01
        };
        let mut histories = vec![None; PIXELS];
        for frame in 0..FRAMES {
            for (pixel, history) in histories.iter_mut().enumerate() {
                let value = 1.0 + noise(pixel, frame);
                *history = Some(accumulate(history.as_ref(), &sample(value, 2.0, [0.0, 0.0, 1.0], 1), &plan));
            }
        }
        let mean_of = |values: &[f32]| values.iter().sum::<f32>() / values.len() as f32;
        let var_of = |values: &[f32]| {
            let mean = mean_of(values);
            values.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / values.len() as f32
        };
        let first: Vec<f32> = (0..PIXELS).map(|p| 1.0 + noise(p, 0)).collect();
        let final_values: Vec<f32> = histories.iter().map(|h| h.expect("histórico").mean[0]).collect();
        let var_first = var_of(&first);
        let var_final = var_of(&final_values);
        assert!(var_first > 0.0);
        assert!(var_final * 8.0 <= var_first, "variância {var_final} × 8 > {var_first}");
        let mean_final = mean_of(&final_values);
        assert!((mean_final - 1.0).abs() <= 0.01, "média = {mean_final}");
        // A variância estimada pelos momentos fica na ordem da variância do ruído (0,000525).
        let estimated = variance(histories[0].expect("h").mean, histories[0].expect("h").mean_sq)[0];
        assert!((0.000_3..=0.000_8).contains(&estimated), "variância estimada = {estimated}");
    }
}
