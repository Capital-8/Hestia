//! Espelho em CPU do passe `sharpen` (`shaders/sharpen.wgsl`): nitidez adaptativa por contraste
//! (estilo AMD CAS, ficha W76) com força derivada do movimento do TAA.
//!
//! Oráculo dos testes unitários aqui. Não entra no caminho de render: o passe roda na GPU. Qualquer
//! mudança de fórmula aqui exige a mesma mudança no WGSL, na mesma ordem de operações (e vice-versa).
//!
//! Três funções puras:
//! 1. [`contrast_weight`] — peso local do CAS limitado pelo contraste (`mn/mx`, adaptado ao HDR) e
//!    pelo piso de ruído (contraste relativo abaixo de 2 % não afia);
//! 2. [`effective_strength`] — força do painel modulada pelo movimento: o α do TAA cresce com os
//!    pixels de velocidade, então em movimento o histórico pesa menos e o afiamento sobe até a força
//!    cheia; parado fica em 75 %. A captura still usa o caso parado;
//! 3. [`sharpen_pixel`] — a fórmula do CAS publicada (`peak = −1/mix(8, 5, força)`).

use crate::grade_cpu::smoothstep;
use crate::params::{
    SHARPEN_CAS_PEAK_STRONG, SHARPEN_CAS_PEAK_WEAK, SHARPEN_HDR_EDGE_RATIO_END, SHARPEN_HDR_EDGE_RATIO_START, SHARPEN_MOTION_FACTOR,
    SHARPEN_NOISE_FLOOR, SHARPEN_OVERSHOOT_CEIL, SHARPEN_SIGNAL_EPS, SHARPEN_STILL_FACTOR, SHARPEN_UNDERSHOOT_FLOOR, TAA_ALPHA_MAX,
    TAA_ALPHA_PER_PX, TAA_ALPHA_STILL,
};

/// Contraste relativo local `(mx − mn)/mx` em `0…1` (independente da exposição HDR).
#[must_use]
pub fn local_contrast(minimum: f32, maximum: f32) -> f32 {
    if maximum <= 0.0 {
        return 0.0;
    }
    ((maximum - minimum) / maximum).clamp(0.0, 1.0)
}

/// Peso local do CAS: `sqrt(mn/mx)` (a forma publicada para LDR) atrás do guarda de ruído.
///
/// Em LDR o CAS publicado usa `min(mn, 2 − mx)/mx`; no HDR de trabalho (1,0 = 1 cd/m²) `2 − mx`
/// fica negativo, então o passe usa a razão `mn/mx`, que coincide com a forma publicada enquanto
/// `mx ≤ 1` e é invariante à exposição. O `smoothstep` de [`SHARPEN_NOISE_FLOOR`] a `2×` zera o
/// afiamento em chapados e ruído de baixa amplitude.
#[must_use]
pub fn contrast_weight(minimum: f32, maximum: f32) -> f32 {
    if maximum <= SHARPEN_SIGNAL_EPS {
        return 0.0;
    }
    let amplitude = (minimum.max(0.0) / maximum).clamp(0.0, 1.0).sqrt();
    let gate = smoothstep(SHARPEN_NOISE_FLOOR, SHARPEN_NOISE_FLOOR * 2.0, local_contrast(minimum, maximum));
    amplitude * gate
}

/// Peso do frame novo do TAA (`α = min(α_max, α_parado + α_px·movimento)`): 0 parado, 1 no teto.
#[must_use]
pub fn motion_weight(motion_px: f32, still: bool) -> f32 {
    if still {
        return 0.0;
    }
    let alpha = (TAA_ALPHA_STILL + TAA_ALPHA_PER_PX * motion_px.max(0.0)).clamp(TAA_ALPHA_STILL, TAA_ALPHA_MAX);
    ((alpha - TAA_ALPHA_STILL) / (TAA_ALPHA_MAX - TAA_ALPHA_STILL)).clamp(0.0, 1.0)
}

/// Força efetiva do afiamento: `força · mix(fator parado, fator movimento, peso do movimento)`.
///
/// `still = true` (captura) fixa o peso em 0: a foto usa a força "parado", como a ficha pede.
#[must_use]
pub fn effective_strength(strength: f32, motion_px: f32, still: bool) -> f32 {
    let t = motion_weight(motion_px, still);
    strength * (SHARPEN_STILL_FACTOR + (SHARPEN_MOTION_FACTOR - SHARPEN_STILL_FACTOR) * t)
}

/// Um pixel do CAS com guarda cromático e teto HDR (`G-profissional`):
/// - O menor peso entre os três canais governa todo o pixel para não distorcer matizes em bordas.
/// - Em bordas de alto alcance (`max/min` > [`SHARPEN_HDR_EDGE_RATIO_START`]), o peso cai a zero e a
///   saída fica limitada a `[SHARPEN_UNDERSHOOT_FLOOR, SHARPEN_OVERSHOOT_CEIL]` vezes o centro,
///   eliminando halos pretos e pontos de ruído na transição janela/céu.
#[must_use]
pub fn sharpen_pixel(center: [f32; 3], north: [f32; 3], south: [f32; 3], east: [f32; 3], west: [f32; 3], amount: f32) -> [f32; 3] {
    if amount <= 0.0 {
        return center;
    }
    let strength = amount.clamp(0.0, 1.0);
    let peak = -1.0 / (SHARPEN_CAS_PEAK_WEAK + (SHARPEN_CAS_PEAK_STRONG - SHARPEN_CAS_PEAK_WEAK) * strength);
    let mn = [0, 1, 2].map(|k| center[k].min(north[k].min(south[k]).min(east[k].min(west[k]))));
    let mx = [0, 1, 2].map(|k| center[k].max(north[k].max(south[k]).max(east[k].max(west[k]))));
    let w_rgb = [0, 1, 2].map(|k| contrast_weight(mn[k], mx[k]));
    let max_c = mx[0].max(mx[1].max(mx[2]));
    let min_c = mn[0].min(mn[1].min(mn[2])).max(SHARPEN_SIGNAL_EPS);
    let hdr_edge_keep = 1.0 - smoothstep(SHARPEN_HDR_EDGE_RATIO_START, SHARPEN_HDR_EDGE_RATIO_END, max_c / min_c);
    let w_eff = w_rgb[0].min(w_rgb[1].min(w_rgb[2])) * hdr_edge_keep * peak;
    [0, 1, 2].map(|k| {
        let raw = (w_eff * (north[k] + south[k] + east[k] + west[k]) + center[k]) / (1.0 + 4.0 * w_eff);
        let lo = (center[k] * SHARPEN_UNDERSHOOT_FLOOR).max(0.0);
        let hi = (center[k] * SHARPEN_OVERSHOOT_CEIL).max(lo);
        raw.clamp(lo, hi)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f32, b: f32, tolerance: f32) -> bool {
        (a - b).abs() <= tolerance
    }

    fn assert_close(got: [f32; 3], want: [f32; 3], tolerance: f32) {
        for k in 0..3 {
            assert!(close(got[k], want[k], tolerance), "canal {k}: {} != {want:?}", got[k]);
        }
    }

    #[test]
    fn contraste_relativo_e_independente_da_exposicao() {
        // (0,5 − 0,4)/0,5 = 0,2.
        assert!(close(local_contrast(0.4, 0.5), 0.2, 1e-7));
        // HDR (2, 8): (8 − 2)/8 = 0,75.
        assert!(close(local_contrast(2.0, 8.0), 0.75, 1e-7));
        // Chapado e preto não têm contraste.
        assert_eq!(local_contrast(0.5, 0.5), 0.0);
        assert_eq!(local_contrast(0.0, 0.0), 0.0);
    }

    #[test]
    fn peso_por_contraste_bate_com_os_literais_do_cas() {
        // mn 0,4 / mx 0,5: sqrt(0,8) = 0,8944272; contraste 0,2 passa o piso de ruído (1).
        assert!(close(contrast_weight(0.4, 0.5), 0.894_427_2, 1e-6));
        // mn 0,48 / mx 0,52: sqrt(0,9230769) = 0,9607689; contraste 0,0769 > 0,04.
        assert!(close(contrast_weight(0.48, 0.52), 0.960_768_9, 1e-6));
        // Ruído de ±1 %: contraste 0,0198 < piso 0,02 ⇒ peso 0 (nunca afia ruído).
        assert_eq!(contrast_weight(0.495, 0.505), 0.0);
        // HDR (2, 8): sqrt(0,25) = 0,5 com contraste 0,75.
        assert!(close(contrast_weight(2.0, 8.0), 0.5, 1e-7));
        // Borda total (0, 1): o CAS publicado zera o peso para não criar halo.
        assert_eq!(contrast_weight(0.0, 1.0), 0.0);
        // Chapado: sem contraste, sem afiamento.
        assert_eq!(contrast_weight(0.5, 0.5), 0.0);
    }

    #[test]
    fn forca_por_movimento_de_75_por_cento_ate_a_cheia() {
        // Parado (ou captura): 0,4 · 0,75 = 0,3.
        assert!(close(effective_strength(0.4, 0.0, false), 0.3, 1e-7));
        assert!(close(effective_strength(0.4, 7.0, true), 0.3, 1e-7), "still ignora o movimento");
        // α = 0,1 + 0,1·2 = 0,3 ⇒ peso 0,5 ⇒ 0,4·(0,75 + 0,25·0,5) = 0,35.
        assert!(close(effective_strength(0.4, 2.0, false), 0.35, 1e-7));
        // α satura em 0,5 com 4 px ⇒ peso 1 ⇒ força cheia 0,4.
        assert!(close(effective_strength(0.4, 4.0, false), 0.4, 1e-7));
        assert!(close(effective_strength(0.4, 40.0, false), 0.4, 1e-7));
        // Força 1 no painel chega a 1 em movimento e 0,75 parado.
        assert!(close(effective_strength(1.0, 4.0, false), 1.0, 1e-7));
        assert!(close(effective_strength(1.0, 0.0, false), 0.75, 1e-7));
    }

    #[test]
    fn cas_afia_textura_e_preserva_o_chapado() {
        // Centro 0,5 com quatro vizinhos 0,4, força 0,4: peso sqrt(0,8) e pico −1/6,8 ⇒ 0,61103.
        let out = sharpen_pixel([0.5; 3], [0.4; 3], [0.4; 3], [0.4; 3], [0.4; 3], 0.4);
        assert_close(out, [0.611_03; 3], 1e-6);
        // Campo constante: peso 0 (sem contraste local) ⇒ devolve o centro bit a bit.
        let flat = sharpen_pixel([0.5; 3], [0.5; 3], [0.5; 3], [0.5; 3], [0.5; 3], 1.0);
        for value in flat {
            assert_eq!(value.to_bits(), 0.5_f32.to_bits());
        }
        // Força 0 desliga sem tocar nos valores.
        let off = sharpen_pixel([0.2, 0.3, 0.4], [0.9; 3], [0.1; 3], [0.7; 3], [0.0; 3], 0.0);
        assert_eq!(off, [0.2, 0.3, 0.4]);
    }

    #[test]
    fn ruido_de_baixa_amplitude_fica_intacto() {
        // Centro 0,505 cercado de 0,495 (±1 %): o piso de contraste zera o peso e o pixel passa.
        let noisy = sharpen_pixel([0.505; 3], [0.495; 3], [0.495; 3], [0.495; 3], [0.495; 3], 1.0);
        for value in noisy {
            assert_eq!(value.to_bits(), 0.505_f32.to_bits());
        }
    }

    #[test]
    fn tres_execucoes_dao_o_mesmo_hash() {
        fn hash(image: &[[f32; 3]]) -> u64 {
            let mut h = 0xcbf2_9ce4_8422_2325_u64;
            for c in image {
                for channel in c {
                    h ^= u64::from(channel.to_bits());
                    h = h.wrapping_mul(0x0000_0100_0000_01b3);
                }
            }
            h
        }
        let image: Vec<[f32; 3]> = (0..16).map(|i| [0.05 * i as f32, 0.2, 1.0 - 0.05 * i as f32]).collect();
        let run = || {
            image
                .iter()
                .enumerate()
                .map(|(i, c)| {
                    let up = image[(i + 1) % image.len()];
                    let down = image[(i + image.len() - 1) % image.len()];
                    sharpen_pixel(*c, up, down, [0.3; 3], [0.4; 3], effective_strength(0.4, i as f32 * 0.5, false))
                })
                .collect::<Vec<_>>()
        };
        let runs = [0, 1, 2].map(|_| hash(&run()));
        assert_eq!(runs[0], runs[1]);
        assert_eq!(runs[1], runs[2]);
    }

    #[test]
    fn borda_hdr_janela_nao_gera_halo_preto_nem_desvio_cromatico() {
        // Borda extrema entre caixilho/vidro moderado e céu HDR intenso: sem o guarda, o CAS
        // produzia negativo (clipado para preto 0,0,0) e invertia matizes entre canais.
        let center = [0.45_f32, 0.50, 0.55];
        let sky = [12.0_f32, 14.0, 16.0];
        let dark_out = sharpen_pixel(center, sky, center, sky, center, 1.0);
        assert_close(dark_out, center, 1e-6);

        // Borda HDR intermediária (razão ~7× dentro da rampa 4..12): nunca afunda abaixo de 65 % e
        // preserva as razões cromáticas do sinal original.
        let mid_sky = [3.15_f32, 3.50, 3.85];
        let mid_out = sharpen_pixel(center, mid_sky, center, mid_sky, center, 1.0);
        for k in 0..3 {
            assert!(
                mid_out[k] >= center[k] * SHARPEN_UNDERSHOOT_FLOOR - 1e-6,
                "undershoot preto em {k}: {} < {}",
                mid_out[k],
                center[k] * SHARPEN_UNDERSHOOT_FLOOR
            );
        }
        let ratio_rg_in = center[0] / center[1];
        let ratio_rg_out = mid_out[0] / mid_out[1];
        assert!(
            (ratio_rg_in - ratio_rg_out).abs() < 1e-4,
            "desvio cromático: in={ratio_rg_in} out={ratio_rg_out}"
        );
    }

    #[test]
    fn firefly_isolado_nao_e_amplificado_pelo_cas() {
        let spike = [16.0_f32; 3];
        let bg = [0.5_f32; 3];
        let out = sharpen_pixel(spike, bg, bg, bg, bg, 1.0);
        assert!(out[0] <= spike[0] + 1e-6, "firefly extremo amplificado: {out:?}");

        let mild_spike = [2.5_f32; 3];
        let out_mild = sharpen_pixel(mild_spike, bg, bg, bg, bg, 1.0);
        assert!(
            out_mild[0] <= mild_spike[0] * SHARPEN_OVERSHOOT_CEIL + 1e-6,
            "overshoot excedeu teto: {out_mild:?}"
        );
    }
}
