//! Espelho em CPU do upscaler temporal estilo FSR 2 + RCAS leve (`G-upscale`).
//!
//! Funções **puras** (sem GPU) que espelham as decisões e fórmulas do shader em `shaders/taa.wgsl`
//! e `shaders/rcas.wgsl`: dimensões escaladas, dilatação de velocidade pela profundidade mais
//! próxima, peso de desoclusão, kernel radial tipo Lanczos-2 para amostra jitterada e nitidez
//! adaptativa ao contraste (`RCAS`) aplicada fora do histórico temporal.

/// Escala mínima de render em movimento (% por eixo).
// spec: ficha G-upscale (2026-11-28) — faixa configurável 50..=100 %.
pub const MOVING_RENDER_SCALE_MIN_PCT: u32 = 50;

/// Escala máxima de render em movimento (% por eixo).
// spec: ficha G-upscale (2026-11-28) — 100 % significa resolução nativa sem upscale.
pub const MOVING_RENDER_SCALE_MAX_PCT: u32 = 100;

/// Escala padrão de render em movimento (% por eixo; ~45 % dos pixels internos).
// spec: ficha G-upscale (2026-11-28) — padrão de 67 % (qualidade estilo Enscape a 60 fps).
pub const MOVING_RENDER_SCALE_DEFAULT_PCT: u32 = 67;

/// Nitidez RCAS padrão no caminho de upscale (leve, fora do loop de retroalimentação).
// spec: ficha G-upscale / AMD FidelityFX RCAS — ~0,28 evita halo preservando micro-arestas.
pub const UPSCALE_RCAS_SHARPNESS: f32 = 0.28;

/// Alpha mínimo de resposta do histórico em modo upscale (~8 quadros Halton cobrem subpixels).
// spec: ficha G-upscale — compromisso entre resolução sub-pixel e estabilidade temporal.
pub const UPSCALE_HISTORY_MIN_ALPHA: f32 = 0.14;

/// Ganho de alpha por pixel de movimento em modo upscale.
// spec: ficha G-upscale — reduz arrasto de movimento mantendo nitidez de borda.
pub const UPSCALE_HISTORY_MOTION_GAIN: f32 = 0.08;

/// Tolerância relativa para rejeição suave por desoclusão entre profundidade atual e anterior.
// spec: ficha G-upscale — rejeita fantasma atrás de objetos em movimento.
pub const UPSCALE_DISOCCLUSION_REL: f32 = 0.08;

/// Calcula a resolução interna `(render_w, render_h)` dada a saída nativa e a escala `[50..=100]`.
#[must_use]
pub fn scaled_dimensions(display_width: u32, display_height: u32, scale_pct: u32) -> (u32, u32) {
    let dw = display_width.max(1);
    let dh = display_height.max(1);
    let clamped = scale_pct.clamp(MOVING_RENDER_SCALE_MIN_PCT, MOVING_RENDER_SCALE_MAX_PCT);
    if clamped == MOVING_RENDER_SCALE_MAX_PCT {
        return (dw, dh);
    }
    let scale = f64::from(clamped) / 100.0;
    let rw = ((f64::from(dw) * scale).round() as u32).clamp(1, dw);
    let rh = ((f64::from(dh) * scale).round() as u32).clamp(1, dh);
    (rw, rh)
}

/// Retorna o deslocamento `(dx, dy)` em `[-1..=1]` do texel de menor distância (maior reverse-Z)
/// numa vizinhança `3×3`, usado para dilatar o vetor de velocidade sobre bordas/silhuetas.
#[must_use]
pub fn closest_depth_offset(depths: [[f32; 3]; 3]) -> (i32, i32) {
    let mut best_d = -1.0_f32;
    let mut best = (0_i32, 0_i32);
    for (row, cols) in depths.iter().enumerate() {
        for (col, &d) in cols.iter().enumerate() {
            if d > best_d {
                best_d = d;
                best = (col as i32 - 1, row as i32 - 1);
            }
        }
    }
    best
}

/// Peso de confiança do histórico diante de variação de profundidade linear (`1.0` = consistente,
/// `0.0` = desoclusão clara onde o fundo recém-descoberto não deve herdar o primeiro plano).
#[must_use]
pub fn disocclusion_weight(current_linear_depth: f32, prev_linear_depth: f32, rel_tol: f32) -> f32 {
    let denom = current_linear_depth.abs().max(prev_linear_depth.abs()).max(1e-4);
    let rel_diff = (current_linear_depth - prev_linear_depth).abs() / denom;
    let tol = rel_tol.max(1e-4);
    if rel_diff <= tol {
        1.0
    } else if rel_diff >= tol * 2.5 {
        0.0
    } else {
        let t = (rel_diff - tol) / (tol * 1.5);
        (1.0 - t).clamp(0.0, 1.0)
    }
}

/// Peso radial aproximado tipo Lanczos-2 (lobo principal positivo + caída suave) para acumular
/// uma amostra jitterada distante `(dx, dy)` em texels da resolução interna.
#[must_use]
pub fn lanczos_sample_weight(dx: f32, dy: f32, sharpen_radius: f32) -> f32 {
    let r = (dx * dx + dy * dy).sqrt() * sharpen_radius.max(0.5);
    if r >= 2.0 {
        return 0.0;
    }
    if r < 1e-4 {
        return 1.0;
    }
    let pi_r = std::f32::consts::PI * r;
    let half_pi_r = 0.5 * pi_r;
    let lanczos = (pi_r.sin() / pi_r) * (half_pi_r.sin() / half_pi_r);
    lanczos.max(0.0)
}

/// Peso final `alpha` da amostra atual `[0..1]` combinando movimento, confiança de desoclusão e
/// base sub-pixel do upscale temporal.
#[must_use]
pub fn upscale_blend_alpha(base_alpha: f32, max_alpha: f32, motion_px: f32, disocclusion: f32) -> f32 {
    let base = (base_alpha + UPSCALE_HISTORY_MOTION_GAIN * motion_px.max(0.0)).clamp(0.0, max_alpha.clamp(0.0, 1.0));
    let disocc_boost = 1.0 - disocclusion.clamp(0.0, 1.0);
    (base + (1.0 - base) * disocc_boost).clamp(0.0, 1.0)
}

/// Nitidez RCAS leve (`[0..1]`) em CPU sobre a cruz `(center, n, s, e, w)` em HDR linear não negativo.
#[must_use]
pub fn rcas_sharpen_rgb(center: [f32; 3], n: [f32; 3], s: [f32; 3], e: [f32; 3], w: [f32; 3], sharpness: f32) -> [f32; 3] {
    let sharp = sharpness.clamp(0.0, 1.0);
    if sharp <= 0.0 {
        return center;
    }
    let mut out = [0.0_f32; 3];
    for c in 0..3 {
        let min4 = n[c].min(s[c]).min(e[c]).min(w[c]).min(center[c]);
        let max4 = n[c].max(s[c]).max(e[c]).max(w[c]).max(center[c]);
        let hit_min = min4 / (4.0 * max4.max(1e-5));
        let hit_max = (1.0 - max4) / (4.0 * min4 - 4.0).min(-1e-5);
        let lobe = (-hit_min.max(hit_max).abs()).max(-0.1875);
        let weight = lobe * sharp;
        let nz = (1.0 + 4.0 * weight).max(1e-4);
        let filtered = (center[c] + weight * (n[c] + s[c] + e[c] + w[c])) / nz;
        out[c] = filtered.clamp(min4, max4).max(0.0);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dimensoes_escaladas_respeitam_faixa_e_cem_por_cento_exato() {
        assert_eq!(scaled_dimensions(1280, 720, 100), (1280, 720));
        assert_eq!(scaled_dimensions(1280, 720, 150), (1280, 720));
        assert_eq!(scaled_dimensions(1280, 720, 67), (858, 482));
        assert_eq!(scaled_dimensions(1920, 1080, 67), (1286, 724));
        assert_eq!(scaled_dimensions(1280, 720, 50), (640, 360));
        assert_eq!(scaled_dimensions(1280, 720, 10), (640, 360));
    }

    #[test]
    fn closest_depth_offset_escolhe_primeiro_plano_em_reverse_z() {
        let mut depths = [[0.1_f32; 3]; 3];
        depths[0][2] = 0.85; // canto superior direito mais perto da câmera
        assert_eq!(closest_depth_offset(depths), (1, -1));
    }

    #[test]
    fn desoclusao_rejeita_salto_alto_e_preserva_superficie_continua() {
        assert!((disocclusion_weight(5.0, 5.1, 0.08) - 1.0).abs() < 1e-6);
        assert!(disocclusion_weight(5.0, 20.0, 0.08) == 0.0);
        let mid = disocclusion_weight(5.0, 5.7, 0.08);
        assert!(mid > 0.0 && mid < 1.0);
    }

    #[test]
    fn peso_lanczos_e_monotonico_perto_do_centro() {
        let w0 = lanczos_sample_weight(0.0, 0.0, 1.0);
        let w1 = lanczos_sample_weight(0.4, 0.0, 1.0);
        let w2 = lanczos_sample_weight(1.1, 0.0, 1.0);
        assert!((w0 - 1.0).abs() < 1e-6);
        assert!(w1 < w0 && w1 > w2);
        assert_eq!(lanczos_sample_weight(2.1, 0.0, 1.0), 0.0);
    }

    #[test]
    fn alpha_sobe_com_movimento_e_com_desoclusao() {
        let static_confident = upscale_blend_alpha(0.14, 0.85, 0.0, 1.0);
        let moving = upscale_blend_alpha(0.14, 0.85, 3.0, 1.0);
        let disoccluded = upscale_blend_alpha(0.14, 0.85, 0.0, 0.0);
        assert!((static_confident - 0.14).abs() < 1e-6);
        assert!(moving > static_confident);
        assert!((disoccluded - 1.0).abs() < 1e-6);
    }

    #[test]
    fn rcas_preserva_sinal_plano_e_nao_passa_dos_extremos_locais() {
        let flat = [0.4, 0.4, 0.4];
        assert_eq!(rcas_sharpen_rgb(flat, flat, flat, flat, flat, 0.28), flat);
        assert_eq!(rcas_sharpen_rgb([0.8, 0.2, 0.1], flat, flat, flat, flat, 0.0), [0.8, 0.2, 0.1]);

        let center = [0.6, 0.6, 0.6];
        let nbr = [0.2, 0.2, 0.2];
        let sharp = rcas_sharpen_rgb(center, nbr, nbr, nbr, nbr, 0.28);
        for value in sharp {
            assert!((0.2..=0.6).contains(&value));
        }
    }
}
