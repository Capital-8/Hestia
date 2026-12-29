//! Matemática e ordenação determinística em CPU do passe transparente (`alpha-pass`, W47).
//!
//! Espelho puro de `shaders/alpha.wgsl` (sem GPU/wgpu) para testes unitários de conservação de
//! energia, Fresnel em lâmina fina, fosco por rugosidade, tingimento colorido e ordenação de trás
//! para frente.

use std::cmp::Ordering;

use crate::params::{
    GLASS_F0_DIELECTRIC, GLASS_FROST_HIGH, GLASS_FROST_LOW, GLASS_FROST_TRANSMIT_CUT, GLASS_INTERIOR_IBL_FLOOR, GLASS_SPECULAR_MAX_RADIANCE, ROUGHNESS_FLOOR,
};

/// Um draw transparente pronto para ordenação de trás para frente no passe `alpha-pass`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TransparentDrawRef {
    pub entity_index: usize,
    pub draw_index: usize,
    pub material: u32,
    pub double_sided: bool,
    /// Distância quadrada da câmera ao centro do AABB da entidade (m²).
    pub dist2: f32,
}

/// Ordena draws transparentes do mais distante ao mais próximo (`b.dist2` → `a.dist2`).
/// Empates determinísticos por `(entity_index, draw_index)`.
pub fn sort_transparent_draws(draws: &mut [TransparentDrawRef]) {
    draws.sort_by(|a, b| match b.dist2.total_cmp(&a.dist2) {
        Ordering::Equal => a.entity_index.cmp(&b.entity_index).then_with(|| a.draw_index.cmp(&b.draw_index)),
        ord => ord,
    });
}

/// Camadas de composição do passe transparente: entre elas a imagem lida como fundo do vidro é refeita.
pub const CAMADAS_TRANSPARENTES_MAX: u8 = 3;

/// Retângulo em tela (NDC `[x0, y0, x1, y1]`) do AABB de mundo `[min xyz, max xyz]`; `view_proj` por colunas.
/// Caixa que cruza o plano da câmera cobre a tela toda; `None` = fora da tela.
#[must_use]
pub fn retangulo_em_tela(bounds: &[f32; 6], view_proj: &[[f32; 4]; 4]) -> Option<[f32; 4]> {
    let mut r = [f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY];
    let mut atras = 0;
    for canto in 0..8_usize {
        let p = [bounds[(canto & 1) * 3], bounds[1 + ((canto >> 1) & 1) * 3], bounds[2 + ((canto >> 2) & 1) * 3]];
        let clip = |l: usize| view_proj[0][l] * p[0] + view_proj[1][l] * p[1] + view_proj[2][l] * p[2] + view_proj[3][l];
        let w = clip(3);
        if w <= 1e-3 {
            atras += 1;
            continue;
        }
        let (x, y) = (clip(0) / w, clip(1) / w);
        r = [r[0].min(x), r[1].min(y), r[2].max(x), r[3].max(y)];
    }
    match atras {
        8 => return None,
        0 => {}
        _ => return Some([-1.0, -1.0, 1.0, 1.0]),
    }
    let r = [r[0].max(-1.0), r[1].max(-1.0), r[2].min(1.0), r[3].min(1.0)];
    (r[0] < r[2] && r[1] < r[3]).then_some(r)
}

/// Camada de cada draw já ordenado de trás para frente: fica acima de todo draw mais distante que ele cobre na
/// tela. O vidro substitui o pixel pelo fundo que lê; sem as camadas, apagaria a água e os vidros atrás dele.
#[must_use]
pub fn camadas_transparentes(rects: &[Option<[f32; 4]>]) -> Vec<u8> {
    let mut camadas = vec![0_u8; rects.len()];
    for i in 1..rects.len() {
        let Some(a) = rects[i] else { continue };
        for j in 0..i {
            let Some(b) = rects[j] else { continue };
            if a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3] {
                camadas[i] = camadas[i].max((camadas[j] + 1).min(CAMADAS_TRANSPARENTES_MAX - 1));
            }
        }
    }
    camadas
}

/// Refletância dielétrica normal (`F0 = ((ior - 1)/(ior + 1))^2`; `ior = 1.5` -> `0.04`).
#[must_use]
pub fn dielectric_f0_from_ior(ior: f32) -> f32 {
    let eff = if ior.is_finite() && ior > 0.5 { ior.clamp(1.0, 3.0) } else { 1.5 };
    let r = (eff - 1.0) / (eff + 1.0);
    (r * r).clamp(0.0, 1.0)
}

/// Refletância efetiva de lâmina fina (duas interfaces paralelas ar↔vidro sem absorção múltipla):
/// `F1 = F0 + (1 − F0)·(1 − N·V)^5`, `F_slab = 2·F1 / (1 + F1)`. Espelho de `alpha.wgsl`.
#[must_use]
pub fn thin_slab_fresnel(n_dot_v: f32, f0: f32) -> f32 {
    let f0 = f0.clamp(0.0, 1.0);
    let x = 1.0 - n_dot_v.clamp(0.0, 1.0);
    let f1 = f0 + (1.0 - f0) * x.powi(5);
    let denom = 1.0 + f1;
    if denom <= 0.0 {
        return 0.0;
    }
    (2.0 * f1 / denom).clamp(0.0, 1.0)
}

/// Rugosidade efetiva para amostragem do reflexo ambiental no vidro (`r²` com piso `ROUGHNESS_FLOOR`):
/// vidros polidos (`gloss ≥ 0,65`, `r ≤ 0,35`) mantêm reflexo nítido do céu; vidros jateados borram.
#[must_use]
pub fn glass_reflection_roughness(roughness: f32) -> f32 {
    let r = roughness.clamp(ROUGHNESS_FLOOR, 1.0);
    (r * r).clamp(ROUGHNESS_FLOOR, 1.0)
}

/// Fator de jateamento/fosco `[0, 1]` derivado da rugosidade (`smoothstep` entre
/// `GLASS_FROST_LOW` e `GLASS_FROST_HIGH`). Espelho de `alpha.wgsl`.
#[must_use]
pub fn glass_frost(roughness: f32) -> f32 {
    let span = (GLASS_FROST_HIGH - GLASS_FROST_LOW).max(1e-5);
    let t = ((roughness - GLASS_FROST_LOW) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Transmitância espectral (RGB em `[0, 1]`): conserva energia `(1 − F_slab)`, atenua pelo
/// fosco (`1 − frost·0,85`) e pela opacidade acima da base arquitetônica, e aplica tinta responsiva
/// `tint_mix = opacity^0.65` para tornar mudanças de cor e transparência visíveis ao vivo.
#[must_use]
pub fn glass_transmittance(albedo: [f32; 3], opacity: f32, frost: f32, f_slab: f32) -> [f32; 3] {
    let op = opacity.clamp(0.0, 1.0);
    let frost = frost.clamp(0.0, 1.0);
    let f_slab = f_slab.clamp(0.0, 1.0);
    let op_t = ((op - 0.35) / 0.65).clamp(0.0, 1.0);
    let smooth_op = op_t * op_t * (3.0 - 2.0 * op_t);
    let opacity_pass = 1.0 - smooth_op * 0.94;
    let pass = (1.0 - f_slab) * (1.0 - frost * GLASS_FROST_TRANSMIT_CUT) * opacity_pass;
    let tint_mix = op.powf(0.65).clamp(0.0, 1.0);
    [
        (pass * (1.0 - tint_mix + tint_mix * albedo[0].clamp(0.0, 1.0))).clamp(0.0, 1.0),
        (pass * (1.0 - tint_mix + tint_mix * albedo[1].clamp(0.0, 1.0))).clamp(0.0, 1.0),
        (pass * (1.0 - tint_mix + tint_mix * albedo[2].clamp(0.0, 1.0))).clamp(0.0, 1.0),
    ]
}

/// Peso difuso da cor do vidro (`alpha.wgsl`), amplificado conforme opacidade/fosco sobem.
#[must_use]
pub fn glass_diffuse_weight(opacity: f32, frost: f32, f_slab: f32) -> f32 {
    let op = opacity.clamp(0.0, 1.0);
    let frost = frost.clamp(0.0, 1.0);
    let f_slab = f_slab.clamp(0.0, 1.0);
    let op_t = ((op - 0.35) / 0.63).clamp(0.0, 1.0);
    let op_diffuse = op_t * op_t * (3.0 - 2.0 * op_t);
    let spread = (0.04 + 0.96 * frost.max(op_diffuse)).clamp(0.0, 1.0);
    (spread * op * (1.0 - f_slab)).clamp(0.0, 1.0)
}

/// Refletância normal padrão de vidro arquitetônico dielétrico em lâmina fina (`F0 = 0,04`).
#[must_use]
pub fn default_glass_normal_fresnel() -> f32 {
    thin_slab_fresnel(1.0, GLASS_F0_DIELECTRIC)
}

/// `D_GGX` na forma estável (`nh²·α² + (1 − nh²)`), espelho de `alpha.wgsl::d_ggx`.
/// Evita arredondamento catastrófico em vidros lisos com `alpha` muito pequeno.
#[must_use]
pub fn glass_d_ggx_stable(n_dot_h: f32, alpha: f32) -> f32 {
    let nh = n_dot_h.clamp(0.0, 1.0);
    let a2 = alpha * alpha;
    let d = nh * nh * a2 + (1.0 - nh * nh);
    a2 / (std::f32::consts::PI * d * d).max(1e-12)
}

/// Sanitiza e limita um termo especular HDR do vidro ao teto [`GLASS_SPECULAR_MAX_RADIANCE`],
/// espelho de `alpha.wgsl`/`alpha_ssr.wgsl::sanitize_hdr`.
#[must_use]
pub fn clamp_glass_specular(rgb: [f32; 3]) -> [f32; 3] {
    rgb.map(|c| if c.is_nan() { 0.0 } else { c.clamp(0.0, GLASS_SPECULAR_MAX_RADIANCE) })
}

/// Escala de modulação do IBL de céu no vidro por `sky_visibility` (`[GLASS_INTERIOR_IBL_FLOOR, 1]`),
/// reduzindo o salto binário entre acertos SSR internos e fallback de céu aberto.
#[must_use]
pub fn glass_ibl_sky_scale(sky_visibility: f32) -> f32 {
    let vis = if sky_visibility.is_finite() { sky_visibility.clamp(0.0, 1.0) } else { 0.0 };
    GLASS_INTERIOR_IBL_FLOOR + (1.0 - GLASS_INTERIOR_IBL_FLOOR) * vis
}

fn smoothstep_cpu(edge0: f32, edge1: f32, x: f32) -> f32 {
    let span = (edge1 - edge0).max(1e-6);
    let t = ((x - edge0) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Atenuação gradual de refração junto às quatro bordas da tela (`alpha_ssr.wgsl`).
/// Evita o degrau vertical interno quando a coordenada refratada cruza a margem útil.
#[must_use]
pub fn glass_refr_edge_fade(cand_raw: [f32; 2]) -> f32 {
    let mx = cand_raw[0].min(1.0 - cand_raw[0]);
    let my = cand_raw[1].min(1.0 - cand_raw[1]);
    smoothstep_cpu(0.005, 0.05, mx) * smoothstep_cpu(0.005, 0.05, my)
}

/// Validade conservadora e contínua da refração em vidro (`alpha_ssr.wgsl::al_glass_refr_validity`).
/// Calcula o mínimo 3×3 em cada canto bilinear da grade de profundidade e interpola bilinearmente
/// as validades, evitando vazamento e tracejado junto a esquadrias à frente ou coladas à lâmina.
#[must_use]
pub fn glass_refr_validity(depths: &[f32], w: usize, h: usize, uv: [f32; 2], glass_linear: f32) -> f32 {
    if w == 0 || h == 0 || depths.len() < w * h {
        return 0.0;
    }
    let max_x = (w - 1) as i32;
    let max_y = (h - 1) as i32;
    let tx = uv[0] * w as f32 - 0.5;
    let ty = uv[1] * h as f32 - 0.5;
    let bx = tx.floor() as i32;
    let by = ty.floor() as i32;
    let fx = (tx - bx as f32).clamp(0.0, 1.0);
    let fy = (ty - by as f32).clamp(0.0, 1.0);

    let mut d = [0.0_f32; 16];
    for j in 0..4_i32 {
        for i in 0..4_i32 {
            let cx = (bx + i - 1).clamp(0, max_x) as usize;
            let cy = (by + j - 1).clamp(0, max_y) as usize;
            d[(j as usize) * 4 + (i as usize)] = depths[cy * w + cx];
        }
    }
    let (mut m00, mut m10, mut m01, mut m11) = (d[0], d[1], d[4], d[5]);
    for j in 0..3_usize {
        for i in 0..3_usize {
            m00 = m00.min(d[j * 4 + i]);
            m10 = m10.min(d[j * 4 + i + 1]);
            m01 = m01.min(d[(j + 1) * 4 + i]);
            m11 = m11.min(d[(j + 1) * 4 + i + 1]);
        }
    }
    let lo = glass_linear + 0.04_f32.max(0.005 * glass_linear);
    let hi = glass_linear + 0.18_f32.max(0.02 * glass_linear);
    let v00 = smoothstep_cpu(lo, hi, m00);
    let v10 = smoothstep_cpu(lo, hi, m10);
    let v01 = smoothstep_cpu(lo, hi, m01);
    let v11 = smoothstep_cpu(lo, hi, m11);
    let top = v00 + (v10 - v00) * fx;
    let bot = v01 + (v11 - v01) * fx;
    top + (bot - top) * fy
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vidro_na_frente_da_agua_fica_na_camada_de_cima_e_vizinho_sem_sobreposicao_nao() {
        let agua = Some([-0.5, -0.5, 0.5, 0.0]);
        let vidro = Some([0.0, -1.0, 1.0, 1.0]);
        let ao_lado = Some([-1.0, 0.2, -0.6, 1.0]);
        assert_eq!(camadas_transparentes(&[agua, vidro, ao_lado, None]), vec![0, 1, 0, 0]);
        assert_eq!(camadas_transparentes(&[vidro; 5]), vec![0, 1, 2, 2, 2]);
    }

    #[test]
    fn retangulo_em_tela_projeta_cruza_a_camera_e_descarta_o_que_esta_atras() {
        // w = z: perspectiva mínima olhando para +z.
        let vp = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 0.0]];
        assert_eq!(retangulo_em_tela(&[-1.0, -1.0, 2.0, 1.0, 1.0, 4.0], &vp), Some([-0.5, -0.5, 0.5, 0.5]));
        assert_eq!(retangulo_em_tela(&[-1.0, -1.0, -1.0, 1.0, 1.0, 4.0], &vp), Some([-1.0, -1.0, 1.0, 1.0]));
        assert_eq!(retangulo_em_tela(&[-1.0, -1.0, -4.0, 1.0, 1.0, -2.0], &vp), None);
        assert_eq!(retangulo_em_tela(&[9.0, 9.0, 1.0, 10.0, 10.0, 1.0], &vp), None);
    }

    #[test]
    fn fresnel_lamina_fina_respeita_incidencia_normal_e_rasante() {
        let f_normal = thin_slab_fresnel(1.0, GLASS_F0_DIELECTRIC);
        // 2 * 0.04 / 1.04 = 0.076923
        assert!((f_normal - 0.076_923).abs() < 1e-5, "normal = {f_normal}");
        let f_grazing = thin_slab_fresnel(0.0, GLASS_F0_DIELECTRIC);
        assert!((f_grazing - 1.0).abs() < 1e-6, "rasante = {f_grazing}");
        let f_mid = thin_slab_fresnel(0.3, GLASS_F0_DIELECTRIC);
        assert!(f_mid > f_normal && f_mid < f_grazing);
    }

    #[test]
    fn transmitancia_conserva_energia_e_tinge_canais() {
        let f_slab = thin_slab_fresnel(1.0, GLASS_F0_DIELECTRIC);
        // Vidro azulado claro (`#a9d6e5` aprox. linear [0.40, 0.67, 0.78], opacity 0.35).
        let t_blue = glass_transmittance([0.40, 0.67, 0.78], 0.35, 0.0, f_slab);
        assert!(t_blue[2] > t_blue[1] && t_blue[1] > t_blue[0], "tingimento azulado: {t_blue:?}");
        for c in t_blue {
            assert!(c > 0.0 && c + f_slab <= 1.0 + 1e-5, "conservação violada: {c} + {f_slab}");
        }
        // Vidro fumê mais opaco transmite bem menos que o claro.
        let t_smoke = glass_transmittance([0.08, 0.09, 0.10], 0.75, 0.0, f_slab);
        assert!(t_smoke[0] < t_blue[0] * 0.5, "fumê={t_smoke:?} vs claro={t_blue:?}");
        // Vidro jateado reduz fortemente a transmissão direta.
        let frost = glass_frost(0.95);
        assert!((frost - 1.0).abs() < 1e-6);
        let t_frosted = glass_transmittance([0.9, 0.9, 0.9], 0.35, frost, f_slab);
        assert!(t_frosted[0] < 0.2, "fosco deve atenuar imagem atrás: {t_frosted:?}");
    }

    #[test]
    fn ordenacao_tras_para_frente_e_deterministica_em_empates() {
        let mut list = vec![
            TransparentDrawRef {
                entity_index: 2,
                draw_index: 0,
                material: 1,
                double_sided: false,
                dist2: 10.0,
            },
            TransparentDrawRef {
                entity_index: 0,
                draw_index: 1,
                material: 2,
                double_sided: false,
                dist2: 10.0,
            },
            TransparentDrawRef {
                entity_index: 1,
                draw_index: 0,
                material: 3,
                double_sided: true,
                dist2: 50.0,
            },
            TransparentDrawRef {
                entity_index: 3,
                draw_index: 0,
                material: 4,
                double_sided: false,
                dist2: 2.0,
            },
        ];
        sort_transparent_draws(&mut list);
        let ids: Vec<(usize, usize)> = list.iter().map(|d| (d.entity_index, d.draw_index)).collect();
        assert_eq!(ids, vec![(1, 0), (0, 1), (2, 0), (3, 0)]);
    }

    #[test]
    fn ior_controla_f0_e_opacidade_e_cor_respondem_no_vidro() {
        assert!((dielectric_f0_from_ior(1.0) - 0.0).abs() < 1e-6);
        assert!((dielectric_f0_from_ior(1.5) - 0.04).abs() < 1e-5);
        assert!(dielectric_f0_from_ior(2.2) > dielectric_f0_from_ior(1.5));

        let f_15 = thin_slab_fresnel(0.8, dielectric_f0_from_ior(1.5));
        let f_22 = thin_slab_fresnel(0.8, dielectric_f0_from_ior(2.2));
        assert!(f_22 > f_15);

        let t_claro = glass_transmittance([0.9, 0.2, 0.2], 0.15, 0.0, f_15);
        let t_medio = glass_transmittance([0.9, 0.2, 0.2], 0.55, 0.0, f_15);
        let t_opaco = glass_transmittance([0.9, 0.2, 0.2], 0.95, 0.0, f_15);
        assert!(t_claro[0] > t_medio[0] && t_medio[0] > t_opaco[0]);
        assert!(t_medio[0] > t_medio[1] * 1.4, "tinta vermelha deve prevalecer: {t_medio:?}");

        let d_baixo = glass_diffuse_weight(0.15, 0.0, f_15);
        let d_alto = glass_diffuse_weight(0.85, 0.0, f_15);
        assert!(d_alto > d_baixo * 10.0, "peso difuso deve crescer com opacidade: {d_baixo} vs {d_alto}");
    }

    #[test]
    fn ggx_estavel_e_guarda_anti_firefly_do_vidro() {
        // Vidro bem liso (roughness = 0,05 ⇒ r_refl = 0,0025 ⇒ alpha = 6,25e-6): precisa continuar finito no polo.
        let r_refl = glass_reflection_roughness(0.05);
        let alpha = (r_refl * r_refl).max(ROUGHNESS_FLOOR * ROUGHNESS_FLOOR);
        let peak = glass_d_ggx_stable(1.0, alpha);
        assert!(peak.is_finite() && peak > 0.0, "D_GGX deve ficar finito no polo: {peak}");

        // Firefly extremo, NaN, negativo e +Inf são saneados no teto anti-vagalume.
        let clamped = clamp_glass_specular([1200.0, f32::NAN, -3.5]);
        assert_eq!(clamped, [GLASS_SPECULAR_MAX_RADIANCE, 0.0, 0.0]);
        assert_eq!(clamp_glass_specular([f32::INFINITY; 3]), [GLASS_SPECULAR_MAX_RADIANCE; 3]);

        // Exterior (sky_visibility = 1) mantém 1,0; interior (0,12) reduz para evitar salto binário SSR × céu.
        assert!((glass_ibl_sky_scale(1.0) - 1.0).abs() < 1e-6);
        assert!((glass_ibl_sky_scale(0.12) - 0.428).abs() < 1e-4);
    }

    #[test]
    fn refracao_de_vidro_atenua_suave_na_borda_esquerda_sem_degrau() {
        let delta_u = -0.03_f32;
        let dx = 1.0 / 1920.0;
        let mut prev_u: Option<f32> = None;
        for step in 2..288 {
            let sx = step as f32 * dx;
            let cand_raw = [sx + delta_u, 0.5];
            let fade = glass_refr_edge_fade(cand_raw);
            let cand_clamped = cand_raw[0].clamp(0.005, 0.995);
            let refr_u = sx + (cand_clamped - sx) * fade;
            if let Some(p) = prev_u {
                assert!((refr_u - p).abs() <= 4.0 * dx, "salto na borda esquerda em x={sx:.5}: {p:.6} -> {refr_u:.6}");
            }
            prev_u = Some(refr_u);
        }
        assert_eq!(glass_refr_edge_fade([0.004, 0.5]), 0.0);
        assert_eq!(glass_refr_edge_fade([0.06, 0.5]), 1.0);
    }

    #[test]
    fn refracao_de_vidro_rejeita_esquadria_inclinada_sem_tracejado() {
        let (w, h) = (64_usize, 64_usize);
        let glass_z = 2.0_f32;
        let bg_z = 7.0_f32;
        let mullion_z = 1.98_f32; // 2 cm à frente do vidro
        let mut depths = vec![bg_z; w * h];
        for y in 0..h {
            // Montante levemente inclinado em perspectiva (salta 1 coluna a cada ~8 linhas).
            let mx = 30 + (y / 8);
            for x in mx..(mx + 2).min(w) {
                depths[y * w + x] = mullion_z;
            }
        }
        // Perto do montante (até 1 texel Hi-Z de distância), a validade é exatamente 0 (sem vazamento escuro).
        for y in 8..(h - 8) {
            let mx = 30 + (y / 8);
            let u_junto = (mx as f32 + 0.5) / w as f32;
            let v_junto = glass_refr_validity(&depths, w, h, [u_junto, (y as f32 + 0.5) / h as f32], glass_z);
            assert_eq!(v_junto, 0.0, "esquadria deveria ser totalmente rejeitada na linha {y}: {v_junto}");
        }
        // Em resolução cheia sobre o Hi-Z de meia resolução (0,5 texel por pixel de tela), a variação
        // entre linhas vizinhas é interpolada (sem salto binário 1 -> 0 em um único pixel).
        for col in [27.0_f32, 28.0, 29.0, 34.0, 35.0] {
            let u = (col + 0.5) / w as f32;
            let mut prev: Option<f32> = None;
            for sy in 32..96 {
                let v = glass_refr_validity(&depths, w, h, [u, (sy as f32 * 0.5 + 0.5) / h as f32], glass_z);
                if let Some(p) = prev {
                    assert!(
                        (v - p).abs() <= 0.55,
                        "variação brusca entre pixels na coluna {col} linha {:.1}: {p:.3} -> {v:.3}",
                        sy as f32 * 0.5
                    );
                }
                prev = Some(v);
            }
        }
        // Longe do montante, a validade volta a 1,0.
        let v_longe = glass_refr_validity(&depths, w, h, [0.1, 0.5], glass_z);
        assert_eq!(v_longe, 1.0);
    }
}
