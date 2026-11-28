//! Espelho em CPU do denoiser espaço-temporal estilo SVGF (`G-denoise`).
//!
//! Funções **puras** (sem GPU) que espelham `shaders/svgf.wgsl`:
//! - desmodulação/remodulação segura de albedo (preservando metais e emissivos sem borrar texturas);
//! - validação de reprojeção temporal (profundidade relativa, cosseno de normal e diferença de albedo);
//! - acumulação de momentos `m1`/`m2` com comprimento de histórico e variância `σ² = max(m2 - m1², 0)`;
//! - pesos bilaterais à-trous em 3 níveis (`step = 1, 2, 4`) guiados por normal, profundidade,
//!   albedo e luminância normalizada pela variância;
//! - transição limpa até desligamento total no estágio 4 / captura (`MAE` bit a bit preservado).

/// Comprimento máximo do histórico temporal antes de estabilizar `alpha` (quadros).
// spec: ficha G-denoise (2026-11-28) — teto curto (12 quadros) evita fantasma após transição.
pub const SVGF_MAX_HISTORY_LEN: f32 = 12.0;

/// Alpha mínimo de mistura em cena parada ou movimento lento.
// spec: ficha G-denoise — `1/12 ≈ 0,085` suaviza ruído estocástico sem atrasar reação.
pub const SVGF_ALPHA_MIN: f32 = 0.085;

/// Tolerância relativa de profundidade na reprojeção temporal (`|z - z_prev| / max(z, 0.1)`).
// spec: ficha G-denoise — rejeita desoclusões mantendo planos inclinados estáveis.
pub const SVGF_DEPTH_REJECT_REL: f32 = 0.08;

/// Cosseno mínimo entre normais na reprojeção temporal (`cos >= 0,9` ≈ 25,8°).
// spec: SPEC-GI-RT-SOMBRAS §7.5 — evita vazamento de histórico em cantos e quinas.
pub const SVGF_NORMAL_REJECT_COS: f32 = 0.90;

/// Diferença máxima de albedo na reprojeção temporal.
// spec: ficha G-denoise — separa materiais diferentes em movimento sub-pixel.
pub const SVGF_ALBEDO_REJECT_DIFF: f32 = 0.18;

/// Expoente do peso de normal no à-trous (`pow(max(dot(n_p, n_q), 0), 32)`).
// spec: ficha G-denoise — corta vazamento de sombra e GI através de arestas 90°.
pub const SVGF_ATROUS_NORMAL_POWER: f32 = 32.0;

/// Escala relativa da guia de profundidade no à-trous (`exp(-|Δz| / (σ_z·z·step + piso))`).
// spec: ficha G-denoise — bordas nítidas em silhuetas próximas e estáveis à distância.
pub const SVGF_ATROUS_SIGMA_DEPTH: f32 = 0.04;

/// Largura da guia de albedo no à-trous (preserva rejuntes, frisos e texturas finas).
// spec: ficha G-denoise — evita sangramento de iluminação entre texturas adjacentes.
pub const SVGF_ATROUS_SIGMA_ALBEDO: f32 = 0.14;

/// Piso mínimo da guia de albedo na desmodulação (impede amplificação de ruído em preto puro).
// spec: ficha G-denoise — teto de ganho ~16× em albedos escuros.
pub const SVGF_ALBEDO_FLOOR: f32 = 0.06;

/// Luminância Rec.709 em espaço linear.
#[must_use]
pub fn luminance_rgb(c: [f32; 3]) -> f32 {
    0.2126 * c[0].max(0.0) + 0.7152 * c[1].max(0.0) + 0.0722 * c[2].max(0.0)
}

/// Albedo efetivo para desmodular a iluminação antes do à-trous: superfícies metálicas ou
/// emissivas preservam espectro próprio sem divisão pelo albedo difuso.
#[must_use]
pub fn effective_demod_albedo(albedo: [f32; 3], metallic: f32, emissive: f32) -> [f32; 3] {
    if emissive > 0.01 {
        return [1.0, 1.0, 1.0];
    }
    let m = metallic.clamp(0.0, 1.0);
    [
        (albedo[0].max(SVGF_ALBEDO_FLOOR)) * (1.0 - m) + m,
        (albedo[1].max(SVGF_ALBEDO_FLOOR)) * (1.0 - m) + m,
        (albedo[2].max(SVGF_ALBEDO_FLOOR)) * (1.0 - m) + m,
    ]
}

/// Remove o albedo para filtrar somente o campo de iluminação (sombras + GI).
#[must_use]
pub fn demodulate_hdr(hdr: [f32; 3], albedo: [f32; 3], metallic: f32, emissive: f32) -> [f32; 3] {
    let eff = effective_demod_albedo(albedo, metallic, emissive);
    [hdr[0] / eff[0], hdr[1] / eff[1], hdr[2] / eff[2]]
}

/// Reaplica o albedo nítido após o filtro espacial à-trous.
#[must_use]
pub fn remodulate_hdr(irradiance: [f32; 3], albedo: [f32; 3], metallic: f32, emissive: f32) -> [f32; 3] {
    let eff = effective_demod_albedo(albedo, metallic, emissive);
    [irradiance[0] * eff[0], irradiance[1] * eff[1], irradiance[2] * eff[2]]
}

/// Verifica se o pixel reprojetado pertence à mesma superfície (sem desoclusão/borda trocada).
#[must_use]
pub fn reprojection_valid(depth_now: f32, depth_prev: f32, n_now: [f32; 3], n_prev: [f32; 3], albedo_now: [f32; 3], albedo_prev: [f32; 3]) -> bool {
    let denom = depth_now.abs().max(0.1);
    let dz = (depth_now - depth_prev).abs() / denom;
    if dz > SVGF_DEPTH_REJECT_REL {
        return false;
    }
    let dot_n = n_now[0] * n_prev[0] + n_now[1] * n_prev[1] + n_now[2] * n_prev[2];
    if dot_n < SVGF_NORMAL_REJECT_COS {
        return false;
    }
    let da = (albedo_now[0] - albedo_prev[0]).abs() + (albedo_now[1] - albedo_prev[1]).abs() + (albedo_now[2] - albedo_prev[2]).abs();
    da <= SVGF_ALBEDO_REJECT_DIFF * 3.0
}

/// Resultado da acumulação temporal com momentos e comprimento do histórico.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SvgfTemporalOut {
    pub color: [f32; 3],
    pub m1: f32,
    pub m2: f32,
    pub variance: f32,
    pub history_len: f32,
}

/// Acumula `cur` contra o histórico reprojetado (ou reinicia em desoclusão/corte).
#[must_use]
pub fn temporal_accumulate(prev_color: [f32; 3], prev_m1: f32, prev_m2: f32, prev_len: f32, cur: [f32; 3], valid: bool) -> SvgfTemporalOut {
    let luma = luminance_rgb(cur);
    let luma2 = luma * luma;
    if !valid || prev_len < 0.5 {
        return SvgfTemporalOut {
            color: cur,
            m1: luma,
            m2: luma2,
            variance: 0.25 * luma2 + 0.02,
            history_len: 1.0,
        };
    }
    let next_len = (prev_len + 1.0).min(SVGF_MAX_HISTORY_LEN);
    let alpha = (1.0 / next_len).max(SVGF_ALPHA_MIN);
    let color = [
        prev_color[0] * (1.0 - alpha) + cur[0] * alpha,
        prev_color[1] * (1.0 - alpha) + cur[1] * alpha,
        prev_color[2] * (1.0 - alpha) + cur[2] * alpha,
    ];
    let m1 = prev_m1 * (1.0 - alpha) + luma * alpha;
    let m2 = prev_m2 * (1.0 - alpha) + luma2 * alpha;
    let variance = (m2 - m1 * m1).max(0.0);
    SvgfTemporalOut {
        color,
        m1,
        m2,
        variance,
        history_len: next_len,
    }
}

/// Peso bilateral à-trous guiado por normal, profundidade linear, albedo e luminância pela variância.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn atrous_edge_weight(
    depth_p: f32,
    depth_q: f32,
    normal_p: [f32; 3],
    normal_q: [f32; 3],
    albedo_p: [f32; 3],
    albedo_q: [f32; 3],
    luma_p: f32,
    luma_q: f32,
    variance: f32,
    step: u32,
) -> f32 {
    let dot_n = (normal_p[0] * normal_q[0] + normal_p[1] * normal_q[1] + normal_p[2] * normal_q[2]).max(0.0);
    let w_n = dot_n.powf(SVGF_ATROUS_NORMAL_POWER);
    let dz = (depth_p - depth_q).abs();
    let w_z = (-dz / (SVGF_ATROUS_SIGMA_DEPTH * depth_p.max(0.1) * (step.max(1) as f32) + 0.015)).exp();
    let da = (albedo_p[0] - albedo_q[0]).abs() + (albedo_p[1] - albedo_q[1]).abs() + (albedo_p[2] - albedo_q[2]).abs();
    let w_a = (-(da / 3.0) / SVGF_ATROUS_SIGMA_ALBEDO).exp();
    let sigma_l = 2.0 * variance.max(0.0).sqrt() + 0.04;
    let w_l = (-(luma_p - luma_q).abs() / sigma_l).exp();
    w_n * w_z * w_a * w_l
}

/// Força do filtro SVGF conforme estado do refino em repouso (`0.0` no estágio final/captura
/// garante paridade exata; `1.0` em movimento e início de repouso limpa ruído sem atraso).
#[must_use]
pub fn svgf_strength_for_frame(still: bool, use_capture_plan: bool, acumulando: bool, sample_idx: u32) -> f32 {
    if still || use_capture_plan {
        return 0.0;
    }
    if !acumulando {
        return 1.0;
    }
    // Em repouso progressivo (estágios 1..3), reduz o raio espacial suavemente conforme Halton acumula.
    (1.0 - (sample_idx as f32 / 24.0)).clamp(0.25, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demod_e_remod_sao_inversos_e_protegem_metais_e_preto() {
        let albedo = [0.6, 0.3, 0.2];
        let hdr = [1.2, 0.6, 0.4];
        let irrad = demodulate_hdr(hdr, albedo, 0.0, 0.0);
        let back = remodulate_hdr(irrad, albedo, 0.0, 0.0);
        for c in 0..3 {
            assert!((back[c] - hdr[c]).abs() < 1e-5);
        }
        // Emissivo não divide pelo albedo escuro.
        assert_eq!(effective_demod_albedo([0.0, 0.0, 0.0], 0.0, 0.5), [1.0, 1.0, 1.0]);
        // Preto não divide por zero.
        let dark = demodulate_hdr([0.01, 0.01, 0.01], [0.0, 0.0, 0.0], 0.0, 0.0);
        assert!(dark[0].is_finite());
    }

    #[test]
    fn reprojecao_rejeita_salto_de_profundidade_normal_e_albedo() {
        let n = [0.0, 0.0, 1.0];
        let alb = [0.5, 0.5, 0.5];
        assert!(reprojection_valid(4.0, 4.1, n, n, alb, alb));
        assert!(!reprojection_valid(4.0, 5.5, n, n, alb, alb));
        assert!(!reprojection_valid(4.0, 4.0, n, [1.0, 0.0, 0.0], alb, alb));
        assert!(!reprojection_valid(4.0, 4.0, n, n, alb, [0.9, 0.9, 0.9]));
    }

    #[test]
    fn acumulador_svgf_reseta_quando_invalido_e_reduz_variancia_com_historico() {
        let r0 = temporal_accumulate([10.0, 10.0, 10.0], 10.0, 100.0, 8.0, [1.0, 1.0, 1.0], false);
        assert_eq!(r0.history_len, 1.0);
        assert_eq!(r0.color, [1.0, 1.0, 1.0]);

        let mut h = r0;
        for step in 0..16 {
            let v = if step % 2 == 0 { 1.2 } else { 0.8 };
            h = temporal_accumulate(h.color, h.m1, h.m2, h.history_len, [v, v, v], true);
        }
        assert!(h.history_len >= SVGF_MAX_HISTORY_LEN);
        assert!((h.color[0] - 1.0).abs() < 0.08);
        assert!(h.variance < 0.1);
    }

    #[test]
    fn guia_atrous_corta_bordas_de_normal_profundidade_e_albedo() {
        let n = [0.0, 0.0, 1.0];
        let a = [0.5, 0.5, 0.5];
        let w_same = atrous_edge_weight(3.0, 3.01, n, n, a, a, 1.0, 1.02, 0.05, 1);
        let w_corner = atrous_edge_weight(3.0, 3.0, n, [0.0, 1.0, 0.0], a, a, 1.0, 1.0, 0.05, 1);
        let w_edge_z = atrous_edge_weight(3.0, 4.5, n, n, a, a, 1.0, 1.0, 0.05, 1);
        let w_albedo = atrous_edge_weight(3.0, 3.0, n, n, a, [0.05, 0.05, 0.05], 1.0, 1.0, 0.05, 1);
        assert!(w_same > 0.7);
        assert!(w_corner < 1e-4);
        assert!(w_edge_z < 1e-2);
        assert!(w_albedo < 0.1);
    }

    #[test]
    fn força_do_svgf_zera_em_captura_e_estagio_4() {
        assert_eq!(svgf_strength_for_frame(true, false, false, 0), 0.0);
        assert_eq!(svgf_strength_for_frame(false, true, true, 0), 0.0);
        assert_eq!(svgf_strength_for_frame(false, false, false, 0), 1.0);
        let mid = svgf_strength_for_frame(false, false, true, 12);
        assert!(mid > 0.2 && mid < 1.0);
    }
}
