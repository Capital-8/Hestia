//! Modelo físico limpo de céu Nishita (espalhamento espectral simples em 8 bandas + f16 equiretangular).
//!
//! Implementação de sala limpa calibrada contra a referência de céu físico (Cycles `Strength = 0.085`),
//! assada em CPU uma única vez quando a elevação do sol muda e carregada em textura `Rgba16Float`
//! `(Δazimute ∈ [0, π], elevação ∈ [−π/2, +π/2])` para consumo direto do [`crate::sky_gpu::SkyGpu`]
//! sem custo recorrente por quadro.

use std::f64::consts::PI;

/// Raio da Terra adotado no modelo físico (km).
const R_EARTH_KM: f64 = 6360.0;
/// Raio do topo da atmosfera (60 km acima da superfície).
const R_TOP_KM: f64 = 6420.0;

/// Passos de quadratura na visada (concentração quadrática perto do observador/horizonte).
const N_VIEW: usize = 24;
/// Passos de quadratura na direção do sol.
const N_SUN: usize = 8;
/// Número de bandas espectrais visíveis (400–680 nm).
const N_WL: usize = 8;

const WL_NM: [f64; N_WL] = [400.0, 440.0, 480.0, 520.0, 560.0, 600.0, 640.0, 680.0];
const XYZ_X: [f64; N_WL] = [0.0143, 0.3483, 0.0956, 0.0633, 0.5945, 1.0622, 0.4479, 0.0468];
const XYZ_Y: [f64; N_WL] = [0.0004, 0.0230, 0.1390, 0.7100, 0.9950, 0.6310, 0.1750, 0.0170];
const XYZ_Z: [f64; N_WL] = [0.0679, 1.7471, 0.8130, 0.0782, 0.0039, 0.0008, 0.0000, 0.0000];
const E_SUN0: [f64; N_WL] = [1.70, 1.88, 2.04, 1.88, 1.84, 1.75, 1.62, 1.48];
const O3_RAW: [f64; N_WL] = [0.02, 0.10, 0.65, 1.80, 3.85, 5.10, 2.75, 1.10];

const M_XYZ_TO_RGB: [[f64; 3]; 3] = [
    [3.2404542, -1.5371385, -0.4985314],
    [-0.9692660, 1.8760108, 0.0415560],
    [0.0556434, -0.2040259, 1.0572252],
];

// Parâmetros calibrados em sala limpa contra os 4 mapas espectrais (elevações 10°–60°, RMSE=0.020).
const B_R: f64 = 0.008830127;
const H_R_KM: f64 = 15.0;
const B_M: f64 = 0.008383668;
const H_M_KM: f64 = 4.0;
const G_M: f64 = 0.7515051;
const B_O3: f64 = 0.000288027;
const ANGSTROM: f64 = 0.19329203;
const RGB_GAIN: [f64; 3] = [2.3250786, 2.3497147, 2.4805200];
const BELOW_HORIZON_DECAY_DEG: f64 = 23.398;
const BELOW_HORIZON_POWER: f64 = 3.0078;
const BELOW_HORIZON_ATTENUATION: f64 = 0.72;

/// Resumo escalar de céu assado no modelo Nishita (unidades lineares de trabalho / `Strength = 0.085`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NishitaSummary {
    /// Radiância média aproximada no zênite (unidades de trabalho).
    pub zenith: [f32; 3],
    /// Radiância média aproximada no horizonte (unidades de trabalho).
    pub horizon: [f32; 3],
    /// Albedo/chão difuso abaixo do horizonte (unidades de trabalho).
    pub ground: [f32; 3],
}

fn ray_len_top(mu: f64, r0: f64) -> f64 {
    let disc = (r0 * r0 * (mu * mu - 1.0) + R_TOP_KM * R_TOP_KM).max(0.0);
    -r0 * mu + disc.sqrt()
}

fn sigma_vectors() -> ([f64; N_WL], [f64; N_WL], [f64; N_WL]) {
    let mut sig_r = [0.0; N_WL];
    let mut sig_m = [0.0; N_WL];
    let mut sig_o3 = [0.0; N_WL];
    for w in 0..N_WL {
        let ratio = 550.0 / WL_NM[w];
        sig_r[w] = B_R * ratio.powi(4);
        sig_m[w] = B_M * ratio.powf(ANGSTROM);
        sig_o3[w] = B_O3 * (O3_RAW[w] / 5.10);
    }
    (sig_r, sig_m, sig_o3)
}

#[derive(Clone, Copy)]
struct ViewSample {
    t_mid: f64,
    r_mid: f64,
    dt_rho_r: f64,
    dt_rho_m: f64,
    d_tau_r: f64,
    d_tau_m: f64,
    d_tau_o3: f64,
}

fn precompute_view_ray(view_elev_rad: f64) -> [ViewSample; N_VIEW] {
    let mu = view_elev_rad.sin().clamp(-1.0, 1.0);
    let t_max = ray_len_top(mu, R_EARTH_KM);
    let mut out = [ViewSample {
        t_mid: 0.0,
        r_mid: R_EARTH_KM,
        dt_rho_r: 0.0,
        dt_rho_m: 0.0,
        d_tau_r: 0.0,
        d_tau_m: 0.0,
        d_tau_o3: 0.0,
    }; N_VIEW];

    let mut acc_r = 0.0;
    let mut acc_m = 0.0;
    let mut acc_o3 = 0.0;
    let inv_n = 1.0 / (N_VIEW as f64);

    for (i, amostra) in out.iter_mut().enumerate() {
        let e0 = (i as f64 * inv_n).powi(2);
        let e1 = ((i + 1) as f64 * inv_n).powi(2);
        let du = e1 - e0;
        let u_mid = 0.5 * (e0 + e1);
        let dt = t_max * du;
        let t_mid = t_max * u_mid;
        let r_mid = (R_EARTH_KM * R_EARTH_KM + t_mid * t_mid + 2.0 * R_EARTH_KM * mu * t_mid).sqrt();
        let alt = (r_mid - R_EARTH_KM).max(0.0);
        let rho_r = (-alt / H_R_KM).exp();
        let rho_m = (-alt / H_M_KM).exp();
        let rho_o3 = (1.0 - (alt - 25.0).abs() / 15.0).max(0.0);

        let dt_rho_r = rho_r * dt;
        let dt_rho_m = rho_m * dt;
        let dt_rho_o3 = rho_o3 * dt;

        *amostra = ViewSample {
            t_mid,
            r_mid,
            dt_rho_r,
            dt_rho_m,
            d_tau_r: acc_r + 0.5 * dt_rho_r,
            d_tau_m: acc_m + 0.5 * dt_rho_m,
            d_tau_o3: acc_o3 + 0.5 * dt_rho_o3,
        };

        acc_r += dt_rho_r;
        acc_m += dt_rho_m;
        acc_o3 += dt_rho_o3;
    }
    out
}

fn eval_upper_ray(
    view: &[ViewSample; N_VIEW],
    view_dir: [f64; 3],
    sun_dir: [f64; 3],
    sig_r: &[f64; N_WL],
    sig_m: &[f64; N_WL],
    sig_o3: &[f64; N_WL],
) -> [f32; 3] {
    let nu = (view_dir[0] * sun_dir[0] + view_dir[1] * sun_dir[1] + view_dir[2] * sun_dir[2]).clamp(-1.0, 1.0);
    let phase_r = (3.0 / (16.0 * PI)) * (1.0 + nu * nu);
    let g2 = G_M * G_M;
    let denom = (1.0 + g2 - 2.0 * G_M * nu).max(1e-4);
    let phase_m = (3.0 / (8.0 * PI)) * (1.0 - g2) * (1.0 + nu * nu) / ((2.0 + g2) * denom.powf(1.5));

    let mut int_r = [0.0_f64; N_WL];
    let mut int_m = [0.0_f64; N_WL];
    let inv_ns = 1.0 / (N_SUN as f64);

    for vs in view {
        let px = vs.t_mid * view_dir[0];
        let py = vs.t_mid * view_dir[1];
        let pz = R_EARTH_KM + vs.t_mid * view_dir[2];
        let mu_sun = ((px * sun_dir[0] + py * sun_dir[1] + pz * sun_dir[2]) / vs.r_mid).clamp(-1.0, 1.0);

        // Sombra suave da Terra ao longo do raio solar (sem degrau em -7,86°).
        let mut limb_w = 1.0_f64;
        if mu_sun < 0.0 {
            let r_tan = vs.r_mid * (1.0 - mu_sun * mu_sun).max(0.0).sqrt();
            if r_tan <= R_EARTH_KM - 14.0 {
                continue;
            }
            let lt = ((r_tan - (R_EARTH_KM - 14.0)) / 24.0).clamp(0.0, 1.0);
            limb_w = lt * lt * (3.0 - 2.0 * lt);
        }

        let ts_max = -vs.r_mid * mu_sun + (vs.r_mid * vs.r_mid * (mu_sun * mu_sun - 1.0) + R_TOP_KM * R_TOP_KM).max(0.0).sqrt();

        let mut sun_r = 0.0_f64;
        let mut sun_m = 0.0_f64;
        let mut sun_o3 = 0.0_f64;
        for s in 0..N_SUN {
            let e0 = (s as f64 * inv_ns).powf(1.5);
            let e1 = ((s + 1) as f64 * inv_ns).powf(1.5);
            let dts = ts_max * (e1 - e0);
            let ts = ts_max * 0.5 * (e0 + e1);
            let rs = (vs.r_mid * vs.r_mid + ts * ts + 2.0 * vs.r_mid * mu_sun * ts)
                .max(R_EARTH_KM * R_EARTH_KM)
                .sqrt();
            let alt = (rs - R_EARTH_KM).max(0.0);
            sun_r += (-alt / H_R_KM).exp() * dts;
            sun_m += (-alt / H_M_KM).exp() * dts;
            sun_o3 += (1.0 - (alt - 25.0).abs() / 15.0).max(0.0) * dts;
        }

        let od_r = vs.d_tau_r + sun_r;
        let od_m = vs.d_tau_m + sun_m;
        let od_o3 = vs.d_tau_o3 + sun_o3;

        for w in 0..N_WL {
            let tau = (-(od_r * sig_r[w] + od_m * sig_m[w] + od_o3 * sig_o3[w])).exp();
            let e_tau = E_SUN0[w] * tau * limb_w;
            int_r[w] += vs.dt_rho_r * sig_r[w] * e_tau;
            int_m[w] += vs.dt_rho_m * sig_m[w] * e_tau;
        }
    }

    let mut xyz = [0.0_f64; 3];
    for w in 0..N_WL {
        let spec = int_r[w] * phase_r + int_m[w] * phase_m;
        xyz[0] += spec * XYZ_X[w];
        xyz[1] += spec * XYZ_Y[w];
        xyz[2] += spec * XYZ_Z[w];
    }

    let mut rgb = [0.0_f32; 3];
    for c in 0..3 {
        let linear = M_XYZ_TO_RGB[c][0] * xyz[0] + M_XYZ_TO_RGB[c][1] * xyz[1] + M_XYZ_TO_RGB[c][2] * xyz[2];
        rgb[c] = (linear.max(0.0) * RGB_GAIN[c]) as f32;
    }
    rgb
}

fn apply_horizon_extinction(rgb: [f32; 3], elev_rad: f64) -> [f32; 3] {
    let elev_deg = elev_rad.to_degrees().max(0.0);
    let ht = (1.0 - (elev_deg / 4.5).clamp(0.0, 1.0)).powi(2);
    [
        rgb[0] * (1.0 - 0.09 * ht) as f32,
        rgb[1] * (1.0 - 0.17 * ht) as f32,
        rgb[2] * (1.0 - 0.33 * ht) as f32,
    ]
}

fn below_horizon_from_horizon(horizon: [f32; 3], elev_rad: f64) -> [f32; 3] {
    let elev_deg = elev_rad.to_degrees();
    let t = (1.0 + elev_deg / BELOW_HORIZON_DECAY_DEG).max(0.0);
    let fall = t.powf(BELOW_HORIZON_POWER);
    // Transição suave logo abaixo do horizonte (0° → -0,35°) evita degrau na linha do horizonte.
    let knee = (-elev_deg / 0.35).clamp(0.0, 1.0);
    let smooth = knee * knee * (3.0 - 2.0 * knee);
    let blend_atten = 1.0 - (1.0 - BELOW_HORIZON_ATTENUATION) * smooth;
    let factor = (fall * blend_atten) as f32;
    [horizon[0] * factor, horizon[1] * factor, horizon[2] * factor]
}

/// Avalia a radiância do céu Nishita calibrada em unidades raster/trabalho (`Strength = 0.085`).
///
/// `sun_elevation_rad` é a elevação do sol em radianos; `view_elev_rad ∈ [−π/2, +π/2]` é a
/// elevação do raio de visada e `delta_az_rad` é a diferença azimutal até o sol.
#[must_use]
pub fn nishita_radiance_raster(sun_elevation_rad: f32, view_elev_rad: f32, delta_az_rad: f32) -> [f32; 3] {
    let (sig_r, sig_m, sig_o3) = sigma_vectors();
    let sun_e = f64::from(sun_elevation_rad).clamp(-0.25 * PI, 0.5 * PI);
    let sun_dir = [0.0, sun_e.cos(), sun_e.sin()];
    let az = f64::from(delta_az_rad);
    let view_e = f64::from(view_elev_rad).clamp(-0.5 * PI, 0.5 * PI);

    if view_e >= 0.0 {
        let view = precompute_view_ray(view_e);
        let dir = [view_e.cos() * az.sin(), view_e.cos() * az.cos(), view_e.sin()];
        apply_horizon_extinction(eval_upper_ray(&view, dir, sun_dir, &sig_r, &sig_m, &sig_o3), view_e)
    } else {
        let horizon_elev = 0.0004;
        let view_h = precompute_view_ray(horizon_elev);
        let dir_h = [horizon_elev.cos() * az.sin(), horizon_elev.cos() * az.cos(), horizon_elev.sin()];
        let horizon = apply_horizon_extinction(eval_upper_ray(&view_h, dir_h, sun_dir, &sig_r, &sig_m, &sig_o3), horizon_elev);
        below_horizon_from_horizon(horizon, view_e)
    }
}

/// Calcula valores representativos (zênite, horizonte médio, chão) do céu Nishita na elevação solar dada.
#[must_use]
pub fn nishita_sky_summary(sun_elevation_rad: f32) -> NishitaSummary {
    let zenith = nishita_radiance_raster(sun_elevation_rad, 0.49 * std::f32::consts::PI, 0.0);
    let mut horizon = [0.0_f32; 3];
    let n_az = 8;
    for i in 0..n_az {
        let az = std::f32::consts::PI * (i as f32 + 0.5) / (n_az as f32);
        let s = nishita_radiance_raster(sun_elevation_rad, 0.035, az);
        for c in 0..3 {
            horizon[c] += s[c] / (n_az as f32);
        }
    }
    let ground = [horizon[0] * 0.25, horizon[1] * 0.25, horizon[2] * 0.25];
    NishitaSummary { zenith, horizon, ground }
}

/// Resumo difuso fora do cone solar direto (para miss isotrópico de GI sem superestimar a auréola).
#[must_use]
pub fn nishita_diffuse_sky_summary(sun_elevation_rad: f32) -> NishitaSummary {
    let az_deg = [55.0_f32, 90.0, 125.0, 160.0];
    let inv_n = 1.0 / (az_deg.len() as f32);
    let mut zenith = [0.0_f32; 3];
    let mut horizon = [0.0_f32; 3];
    for deg in az_deg {
        let z = nishita_radiance_raster(sun_elevation_rad, 42.0_f32.to_radians(), deg.to_radians());
        let h = nishita_radiance_raster(sun_elevation_rad, 12.0_f32.to_radians(), deg.to_radians());
        for c in 0..3 {
            zenith[c] += z[c] * inv_n;
            horizon[c] += h[c] * inv_n;
        }
    }
    let ground = [horizon[0] * 0.25, horizon[1] * 0.25, horizon[2] * 0.25];
    NishitaSummary { zenith, horizon, ground }
}

/// Conversão pura `f32 -> IEEE-754 binary16` sem dependências externas.
#[must_use]
pub fn f32_to_f16(value: f32) -> u16 {
    let bits = value.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let exp = ((bits >> 23) & 0xff) as i32;
    let mant = bits & 0x007f_ffff;

    if exp == 255 {
        return sign | if mant != 0 { 0x7e00 } else { 0x7c00 };
    }
    let exp_unbiased = exp - 127;
    if exp_unbiased > 15 {
        return sign | 0x7bff;
    }
    if exp_unbiased < -24 {
        return sign;
    }
    if exp_unbiased < -14 {
        let shift = (-14 - exp_unbiased) as u32;
        let sub = (mant | 0x0080_0000) >> (shift + 13);
        return sign | (sub as u16);
    }
    let exp16 = ((exp_unbiased + 15) as u16) << 10;
    let mant16 = ((mant + 0x1000) >> 13) as u16;
    if mant16 >= 0x0400 {
        return sign | (exp16 + 0x0400);
    }
    sign | exp16 | mant16
}

/// Assa uma tabela equiretangular `Rgba16Float` (`4 * width * height` `u16`s) do céu Nishita.
///
/// Eixos da textura:
/// - `u ∈ [0, 1]` mapeia `Δazimute ∈ [0, π]` a partir da direção solar (`0` = alinhado ao sol, `1` = oposto).
/// - `v ∈ [0, 1]` mapeia `elevação ∈ [−π/2, +π/2]` (`0` = nadir, `1` = zênite; topo na convenção GPU/UV `v=0` no fundo ou topo via `textureSampleLevel` — aqui linha `0` = `-π/2` e linha `H-1` = `+π/2` para `uv.y = (elev + π/2)/π`).
///
/// Cada canal é multiplicado por `scale_to_lut` (por exemplo `1.0 / (LIGHT_TO_RASTER_SCALE * LUT_HDR_SCALE)`)
/// antes da compactação em `f16`.
#[must_use]
pub fn bake_nishita_equirect_f16(sun_elevation_rad: f32, width: u32, height: u32, scale_to_lut: f32) -> Vec<u16> {
    let w = width.max(2) as usize;
    let h = height.max(4) as usize;
    let (sig_r, sig_m, sig_o3) = sigma_vectors();
    let sun_e = f64::from(sun_elevation_rad).clamp(-0.25 * PI, 0.5 * PI);
    let sun_dir = [0.0, sun_e.cos(), sun_e.sin()];

    // Linha do horizonte exata logo acima de 0° para ancorar a transição abaixo do horizonte.
    let hor_elev = 0.0004_f64;
    let hor_view = precompute_view_ray(hor_elev);
    let mut horizon_row = vec![[0.0_f32; 3]; w];
    for (x, linha) in horizon_row.iter_mut().enumerate() {
        let u = (x as f64 + 0.5) / (w as f64);
        let az = u * PI;
        let dir = [hor_elev.cos() * az.sin(), hor_elev.cos() * az.cos(), hor_elev.sin()];
        *linha = apply_horizon_extinction(eval_upper_ray(&hor_view, dir, sun_dir, &sig_r, &sig_m, &sig_o3), hor_elev);
    }

    let mut texels = vec![0_u16; w * h * 4];
    let one_f16 = f32_to_f16(1.0);

    for y in 0..h {
        let v = (y as f64 + 0.5) / (h as f64);
        let elev = -0.5 * PI + PI * v;
        if elev >= 0.0 {
            let view = precompute_view_ray(elev);
            let ce = elev.cos();
            let se = elev.sin();
            for x in 0..w {
                let u = (x as f64 + 0.5) / (w as f64);
                let az = u * PI;
                let dir = [ce * az.sin(), ce * az.cos(), se];
                let rgb = apply_horizon_extinction(eval_upper_ray(&view, dir, sun_dir, &sig_r, &sig_m, &sig_o3), elev);
                let base = (y * w + x) * 4;
                texels[base] = f32_to_f16(rgb[0] * scale_to_lut);
                texels[base + 1] = f32_to_f16(rgb[1] * scale_to_lut);
                texels[base + 2] = f32_to_f16(rgb[2] * scale_to_lut);
                texels[base + 3] = one_f16;
            }
        } else {
            for (x, &horizonte) in horizon_row.iter().enumerate() {
                let rgb = below_horizon_from_horizon(horizonte, elev);
                let base = (y * w + x) * 4;
                texels[base] = f32_to_f16(rgb[0] * scale_to_lut);
                texels[base + 1] = f32_to_f16(rgb[1] * scale_to_lut);
                texels[base + 2] = f32_to_f16(rgb[2] * scale_to_lut);
                texels[base + 3] = one_f16;
            }
        }
    }

    texels
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nishita_zenite_e_horizonte_sao_finitos_e_positivos() {
        for elev_deg in [5.0_f32, 20.0, 45.0, 75.0] {
            let z = nishita_radiance_raster(elev_deg.to_radians(), 89.0_f32.to_radians(), 0.0);
            let h_sun = nishita_radiance_raster(elev_deg.to_radians(), 2.0_f32.to_radians(), 0.0);
            let h_opp = nishita_radiance_raster(elev_deg.to_radians(), 2.0_f32.to_radians(), std::f32::consts::PI);
            for v in z.into_iter().chain(h_sun).chain(h_opp) {
                assert!(v.is_finite() && v > 0.0, "valor inválido em {elev_deg}°: {v}");
            }
            // Zênite limpo é mais azulado (B >= R em elevação alta) e perto do sol no horizonte é mais brilhante que o oposto.
            assert!(h_sun[0] > h_opp[0], "horizonte no sol deve superar o oposto em {elev_deg}°");
            if elev_deg >= 35.0 {
                assert!(z[2] > z[0], "zênite a {elev_deg}° deve ser mais azul: {z:?}");
            }
        }
    }

    #[test]
    fn abaixo_do_horizonte_decai_suave_sem_degrau() {
        let sun = 35.0_f32.to_radians();
        let just_above = nishita_radiance_raster(sun, 0.02_f32.to_radians(), 0.0);
        let just_below = nishita_radiance_raster(sun, (-0.02_f32).to_radians(), 0.0);
        let near_below = nishita_radiance_raster(sun, (-0.7_f32).to_radians(), 0.0);
        let mid_below = nishita_radiance_raster(sun, (-5.0_f32).to_radians(), 0.0);
        let deep_below = nishita_radiance_raster(sun, (-25.0_f32).to_radians(), 0.0);
        assert!(
            (just_below[0] / just_above[0] - 1.0).abs() < 0.05,
            "salto no horizonte: {just_above:?} -> {just_below:?}"
        );
        assert!(near_below[0] < just_below[0] && near_below[0] > 0.65 * just_below[0]);
        assert!(mid_below[0] < near_below[0] && mid_below[0] > 0.2 * near_below[0]);
        assert!(deep_below[0] < 0.01);
    }

    #[test]
    fn bake_equirect_f16_produz_dimensao_exata_e_determinismo() {
        let a = bake_nishita_equirect_f16(0.5, 64, 32, 400.0);
        let b = bake_nishita_equirect_f16(0.5, 64, 32, 400.0);
        assert_eq!(a.len(), 64 * 32 * 4);
        assert_eq!(a, b);
    }

    #[test]
    fn crepusculo_nishita_sem_degrau_em_menos_oito_graus() {
        let mut prev_lum: Option<f32> = None;
        for step in 0..=16 {
            let elev_deg = -6.0_f32 - step as f32 * 0.25;
            let rgb = nishita_radiance_raster(elev_deg.to_radians(), 20.0_f32.to_radians(), 0.0);
            let lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
            assert!(lum.is_finite() && lum >= 0.0, "radiância inválida em {elev_deg}°: {rgb:?}");
            if let Some(p) = prev_lum {
                assert!(lum <= p + 1e-6, "radiância subiu ao descer o sol em {elev_deg}°: {p} -> {lum}");
                if p > 1e-4 {
                    assert!(
                        lum >= p * 0.25,
                        "queda abrupta em {elev_deg}°: {p} -> {lum}"
                    );
                }
            }
            prev_lum = Some(lum);
        }
    }
}
