//! Espelho em CPU da atmosfera física (E6a): transmitância, irradiância do solo, espalhamento
//! simples (single scattering) de Rayleigh + Mie, céu e disco solar.
//!
//! É o oráculo do passe GPU da E6b: puro, determinístico (sem aleatoriedade, sem `HashMap`,
//! sem tempo) e só com `std`. Não entra no caminho de render do raster.
//!
//! Base: Bruneton & Neyret (2008), "Precomputed Atmospheric Scattering", com Hillaire (2020)
//! como apoio. Constantes, densidades e fases vêm de `SPEC-ATMOSFERA-V2` §2.1–§2.3; a
//! parametrização `uv ↔ (r, μ)` segue §3.2 (com mapeamento de meio texel).
//!
//! Desvios deliberados em relação à tabela completa (decisões da E6a e da E6a2):
//! - **Single + múltiplo scattering (E6a2).** A radiância do céu soma o single scattering exato
//!   (`inscatter_single`) e as ordens 2..=4 de `multiplo` (recorrência reduzida, fonte isotrópica
//!   nas ordens ≥ 2). A irradiância `irradiance_lut` inclui o termo indireto do solo e do céu.
//! - **Inscatter reduzido 32×16×8** em (μ_s, μ, ν) na altitude dos olhos (50 m). O céu não tem
//!   paralaxe de altitude (§1.2), então `r` é fixo. A tabela 256×128×32 da §3.4 não é gerada.
//! - **Disco solar com raio de 0,2665°** (diâmetro 0,533°, ficha E6a). O raio de 0,004675 rad da
//!   §2.1 fica só para o suavizado do terminador (§2.3).
//! - **Iluminância por canal:** `E_c = K · I_c`, com `K` escolhido para que a luminância sRGB
//!   (Y709) do sol no topo da atmosfera seja 127 500 lx. O vetor `Y_rgb` da §2.1 (conversão
//!   espectral de Bruneton) não é reproduzível só com RGB, então não é usado.
//! - **Abaixo do horizonte** o céu devolve só a radiância espalhada até o solo (sem chão).

use std::f64::consts::PI;
use std::sync::OnceLock;

// spec: SPEC-ATMOSFERA-V2 §2.1 — raio do planeta (km).
pub const R_BOTTOM_KM: f64 = 6360.0;
// spec: SPEC-ATMOSFERA-V2 §2.1 — raio do topo da atmosfera (km), 60 km de altitude.
pub const R_TOP_KM: f64 = 6420.0;
// spec: SPEC-ATMOSFERA-V2 §1.2 — altitude dos olhos usada no céu (50 m).
pub const EYE_ALTITUDE_KM: f64 = 0.05;
// spec: SPEC-ATMOSFERA-V2 §2.1 — espalhamento Rayleigh por canal R, G, B (km⁻¹).
pub const BETA_RAYLEIGH_KM: [f64; 3] = [0.005802, 0.013558, 0.033100];
// spec: SPEC-ATMOSFERA-V2 §2.1 — escala de altura Rayleigh (km).
pub const H_RAYLEIGH_KM: f64 = 8.0;
// spec: SPEC-ATMOSFERA-V2 §2.1 — espalhamento Mie, cinza (km⁻¹).
pub const BETA_MIE_SCATTER_KM: f64 = 0.003996;
// spec: SPEC-ATMOSFERA-V2 §2.1 — extinção Mie = espalhamento + absorção, cinza (km⁻¹).
pub const BETA_MIE_EXTINCTION_KM: f64 = 0.004440;
// spec: SPEC-ATMOSFERA-V2 §2.1 — escala de altura Mie (km).
pub const H_MIE_KM: f64 = 1.2;
// spec: SPEC-ATMOSFERA-V2 §2.2 — anisotropia Mie (Cornette–Shanks).
pub const G_MIE: f64 = 0.8;
// spec: SPEC-ATMOSFERA-V2 §2.1 — absorção do ozônio no pico da tenda, por canal (km⁻¹).
pub const BETA_OZONE_KM: [f64; 3] = [0.000650, 0.001881, 0.000085];
// spec: SPEC-ATMOSFERA-V2 §2.1 — irradiância solar RGB relativa (`I_sol`).
pub const SOLAR_IRRADIANCE_RGB: [f64; 3] = [1.474000, 1.850400, 1.911980];
// fonte: iluminância fotópica do sol no topo da atmosfera, ≈ 127 500 lx (ficha E6a; ASTM E490).
pub const SUN_TOA_ILLUMINANCE_LUX: f64 = 127_500.0;
// ficha E6a §4 — raio angular do disco solar (graus).
pub const SUN_RADIUS_DEG: f64 = 0.2665;
// spec: SPEC-ATMOSFERA-V2 §2.1 — raio angular do sol usado no terminador (rad).
pub const SUN_RADIUS_TERMINATOR_RAD: f64 = 0.004675;
// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da LUT de transmitância.
pub const TRANSMITTANCE_WIDTH: usize = 256;
// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da LUT de transmitância.
pub const TRANSMITTANCE_HEIGHT: usize = 64;
// ficha E6a §2 — passos da integração numérica da transmitância (mínimo 500).
pub const TRANSMITTANCE_STEPS: usize = 500;
// ficha E6a §3 — passos da integração do espalhamento simples ao longo do raio de visão.
pub const SCATTER_STEPS: usize = 400;
// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da irradiância (x = μ_s, y = altitude).
pub const IRRADIANCE_WIDTH: usize = 64;
// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da irradiância (x = μ_s, y = altitude).
pub const IRRADIANCE_HEIGHT: usize = 16;
// ficha E6a §3 — tabela reduzida de inscatter: μ_s × μ × ν (altitude dos olhos).
pub const INSCATTER_MU_S: usize = 32;
// ficha E6a §3 — tabela reduzida de inscatter: μ_s × μ × ν (altitude dos olhos).
pub const INSCATTER_MU: usize = 16;
// ficha E6a §3 — tabela reduzida de inscatter: μ_s × μ × ν (altitude dos olhos).
pub const INSCATTER_NU: usize = 8;
// spec: SPEC-ATMOSFERA-V2 §2.1 — limite inferior de μ_s da LUT.
pub const MU_S_MIN: f64 = -0.207912;

/// Disco solar calculado no ponto de observação.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SunDisk {
    /// Radiância do disco em cd/m² (RGB linear, 1,0 = 1 cd/m²).
    pub radiance: [f32; 3],
    /// Diâmetro angular em graus.
    pub angular_diameter_deg: f32,
}

// ---------------------------------------------------------------------------------------------
// Densidades, fases e geometria (tudo em km)
// ---------------------------------------------------------------------------------------------

/// Tenda do ozônio: 0 em 10 km, 1 em 25 km, 0 em 40 km (§2.1).
fn ozone_density(h_km: f64) -> f64 {
    (1.0 - (h_km - 25.0).abs() / 15.0).max(0.0)
}

/// Densidades relativas `(ρ_R, ρ_M, ρ_O)` na altitude `h_km`.
pub(crate) fn densities(h_km: f64) -> (f64, f64, f64) {
    ((-h_km / H_RAYLEIGH_KM).exp(), (-h_km / H_MIE_KM).exp(), ozone_density(h_km))
}

/// Coeficiente de extinção por canal (km⁻¹) na altitude `h_km`.
pub(crate) fn extinction(h_km: f64) -> [f64; 3] {
    let (rho_r, rho_m, rho_o) = densities(h_km);
    [0, 1, 2].map(|c| BETA_RAYLEIGH_KM[c] * rho_r + BETA_MIE_EXTINCTION_KM * rho_m + BETA_OZONE_KM[c] * rho_o)
}

/// Fase de Rayleigh (sr⁻¹), §2.2.
pub(crate) fn phase_rayleigh(nu: f64) -> f64 {
    3.0 / (16.0 * PI) * (1.0 + nu * nu)
}

/// Fase de Cornette–Shanks para Mie (sr⁻¹), §2.2.
pub(crate) fn phase_mie(nu: f64) -> f64 {
    let g2 = G_MIE * G_MIE;
    3.0 / (8.0 * PI) * (1.0 - g2) * (1.0 + nu * nu) / ((2.0 + g2) * (1.0 + g2 - 2.0 * G_MIE * nu).powf(1.5))
}

/// Distância ao topo da atmosfera a partir de `r` na direção `μ`.
pub(crate) fn distance_to_top(r: f64, mu: f64) -> f64 {
    let disc = r * r * (mu * mu - 1.0) + R_TOP_KM * R_TOP_KM;
    -r * mu + disc.max(0.0).sqrt()
}

/// O raio atinge o solo? (`μ < μ_horizonte`, §2.3)
pub(crate) fn hits_ground(r: f64, mu: f64) -> bool {
    mu < 0.0 && r * r * (1.0 - mu * mu) < R_BOTTOM_KM * R_BOTTOM_KM
}

/// Distância ao solo a partir de `r` na direção `μ` (só quando `hits_ground`).
pub(crate) fn distance_to_ground(r: f64, mu: f64) -> f64 {
    let disc = r * r * (mu * mu - 1.0) + R_BOTTOM_KM * R_BOTTOM_KM;
    -r * mu - disc.max(0.0).sqrt()
}

/// Cosseno do horizonte (tangente ao solo) a partir de `r`: `μ_h = −√(1 − (R_b/r)²)`, §2.3.
fn horizon_mu(r: f64) -> f64 {
    -(1.0 - (R_BOTTOM_KM / r).powi(2)).max(0.0).sqrt()
}

// ---------------------------------------------------------------------------------------------
// Parametrização uv ↔ (r, μ) — §3.2 (com meio texel)
// ---------------------------------------------------------------------------------------------

/// Desfaz o meio texel: `u = (uv − 0,5/N) / (1 − 1/N)`.
fn unhalf(uv: f64, n: usize) -> f64 {
    (uv - 0.5 / n as f64) / (1.0 - 1.0 / n as f64)
}

/// Aplica o meio texel: `uv = 0,5/N + u·(1 − 1/N)`.
fn half(u: f64, n: usize) -> f64 {
    0.5 / n as f64 + u * (1.0 - 1.0 / n as f64)
}

/// Coordenadas uv (0..1) da transmitância para `(r, μ)`. Ver §3.2.
#[must_use]
pub fn rmu_to_uv(r_km: f64, mu: f64) -> [f64; 2] {
    let h_atm = (R_TOP_KM * R_TOP_KM - R_BOTTOM_KM * R_BOTTOM_KM).sqrt();
    let rho = (r_km * r_km - R_BOTTOM_KM * R_BOTTOM_KM).max(0.0).sqrt();
    let u_r = rho / h_atm;
    let d = distance_to_top(r_km, mu);
    let d_min = R_TOP_KM - r_km;
    let d_max = rho + h_atm;
    let u_mu = (d - d_min) / (d_max - d_min);
    [half(u_r, TRANSMITTANCE_WIDTH), half(u_mu, TRANSMITTANCE_HEIGHT)]
}

/// Inversa de [`rmu_to_uv`]: devolve `(r, μ)` para coordenadas uv (0..1).
#[must_use]
pub fn uv_to_rmu(uv_x: f64, uv_y: f64) -> [f64; 2] {
    let h_atm = (R_TOP_KM * R_TOP_KM - R_BOTTOM_KM * R_BOTTOM_KM).sqrt();
    let rho = unhalf(uv_x, TRANSMITTANCE_WIDTH) * h_atm;
    let r = (rho * rho + R_BOTTOM_KM * R_BOTTOM_KM).sqrt();
    let d_min = R_TOP_KM - r;
    let d_max = rho + h_atm;
    let d = d_min + unhalf(uv_y, TRANSMITTANCE_HEIGHT) * (d_max - d_min);
    let mu = if d > 0.0 {
        ((R_TOP_KM * R_TOP_KM - r * r - d * d) / (2.0 * r * d)).clamp(-1.0, 1.0)
    } else {
        1.0
    };
    [r, mu]
}

// ---------------------------------------------------------------------------------------------
// Transmitância
// ---------------------------------------------------------------------------------------------

/// Transmitância `T(r, μ)` por integração numérica (ponto médio, `TRANSMITTANCE_STEPS` passos).
/// Convenção: raio que atinge o solo devolve `0` (§2.3).
#[must_use]
pub fn transmittance(r_km: f64, mu: f64) -> [f64; 3] {
    if hits_ground(r_km, mu) {
        return [0.0; 3];
    }
    let d = distance_to_top(r_km, mu);
    let ds = d / TRANSMITTANCE_STEPS as f64;
    let mut tau = [0.0; 3];
    for i in 0..TRANSMITTANCE_STEPS {
        let s = (i as f64 + 0.5) * ds;
        let r_s = (r_km * r_km + 2.0 * r_km * s * mu + s * s).sqrt();
        let ext = extinction((r_s - R_BOTTOM_KM).max(0.0));
        for c in 0..3 {
            tau[c] += ext[c] * ds;
        }
    }
    tau.map(|t| (-t).exp())
}

/// Gera a LUT de transmitância 256×64 (linha-maior: índice = y·256 + x; x ↔ u_r, y ↔ u_μ).
#[must_use]
pub fn transmittance_lut() -> Vec<[f32; 3]> {
    let linhas: Vec<usize> = (0..TRANSMITTANCE_HEIGHT).collect();
    let linha = |&y: &usize| -> Vec<[f32; 3]> {
        (0..TRANSMITTANCE_WIDTH)
            .map(|x| {
                let uv_x = (x as f64 + 0.5) / TRANSMITTANCE_WIDTH as f64;
                let uv_y = (y as f64 + 0.5) / TRANSMITTANCE_HEIGHT as f64;
                let [r, mu] = uv_to_rmu(uv_x, uv_y);
                transmittance(r, mu).map(|t| t as f32)
            })
            .collect()
    };
    render_core::paralelo::mapear(&linhas, linha).concat()
}

/// Força o cálculo da LUT de transmitância (aquecimento em segundo plano).
pub fn aquecer() {
    let _ = cached_transmittance();
}

/// LUT de transmitância compartilhada (cache em disco + `OnceLock`, bit-idêntica).
pub(crate) fn cached_transmittance() -> &'static [[f32; 3]] {
    static LUT: OnceLock<Vec<[f32; 3]>> = OnceLock::new();
    LUT.get_or_init(|| {
        let count = TRANSMITTANCE_WIDTH * TRANSMITTANCE_HEIGHT;
        let expected_bytes = count * 3 * std::mem::size_of::<f32>();
        let cache_dir = crate::tables_disk_cache::disk_cache_enabled()
            .then(crate::tables_disk_cache::default_cache_dir)
            .flatten();
        let ch = crate::tables_disk_cache::transmittance_const_hash();
        if let Some(dir) = cache_dir.as_deref() {
            if let Some(bytes) = crate::tables_disk_cache::load_table_bytes(dir, "transmittance", ch, expected_bytes) {
                let mut lut = Vec::with_capacity(count);
                let mut valid = true;
                for chunk in bytes.chunks_exact(12) {
                    let v = [
                        f32::from_le_bytes(chunk[0..4].try_into().unwrap()),
                        f32::from_le_bytes(chunk[4..8].try_into().unwrap()),
                        f32::from_le_bytes(chunk[8..12].try_into().unwrap()),
                    ];
                    if !v[0].is_finite() || !v[1].is_finite() || !v[2].is_finite() {
                        valid = false;
                        break;
                    }
                    lut.push(v);
                }
                if valid && lut.len() == count {
                    return lut;
                }
            }
        }
        let lut = transmittance_lut();
        if let Some(dir) = cache_dir.as_deref() {
            let mut bytes = Vec::with_capacity(expected_bytes);
            for texel in &lut {
                for ch_v in texel {
                    bytes.extend_from_slice(&ch_v.to_le_bytes());
                }
            }
            crate::tables_disk_cache::store_table_bytes(dir, "transmittance", ch, &bytes);
        }
        lut
    })
}

/// Consulta bilinear da LUT de transmitância para `(r, μ)`.
#[must_use]
pub fn transmittance_lookup(lut: &[[f32; 3]], r_km: f64, mu: f64) -> [f64; 3] {
    let [uv_x, uv_y] = rmu_to_uv(r_km, mu);
    let fx = (uv_x * TRANSMITTANCE_WIDTH as f64 - 0.5).clamp(0.0, (TRANSMITTANCE_WIDTH - 1) as f64);
    let fy = (uv_y * TRANSMITTANCE_HEIGHT as f64 - 0.5).clamp(0.0, (TRANSMITTANCE_HEIGHT - 1) as f64);
    let x0 = fx.floor() as usize;
    let y0 = fy.floor() as usize;
    let x1 = (x0 + 1).min(TRANSMITTANCE_WIDTH - 1);
    let y1 = (y0 + 1).min(TRANSMITTANCE_HEIGHT - 1);
    let (tx, ty) = (fx - x0 as f64, fy - y0 as f64);
    let at = |x: usize, y: usize| lut[y * TRANSMITTANCE_WIDTH + x].map(f64::from);
    let (a, b, c, d) = (at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1));
    [0, 1, 2].map(|k| {
        let top = a[k] + (b[k] - a[k]) * tx;
        let bottom = c[k] + (d[k] - c[k]) * tx;
        top + (bottom - top) * ty
    })
}

/// Transmitância do Sol com o suavizado do terminador (§2.3): `T · smoothstep(−a, a, μ_s − μ_h)`.
pub(crate) fn sun_transmittance(lut: &[[f32; 3]], r_km: f64, mu_s: f64) -> [f64; 3] {
    let a = (R_BOTTOM_KM / r_km) * SUN_RADIUS_TERMINATOR_RAD;
    let x = ((mu_s - horizon_mu(r_km)) / (2.0 * a) + 0.5).clamp(0.0, 1.0);
    let window = x * x * (3.0 - 2.0 * x);
    if window <= 0.0 {
        return [0.0; 3];
    }
    let t = transmittance_lookup(lut, r_km, mu_s.max(-1.0));
    t.map(|v| v * window)
}

// ---------------------------------------------------------------------------------------------
// Irradiância direta e iluminância do sol
// ---------------------------------------------------------------------------------------------

/// Iluminância do sol por canal (lx) no topo da atmosfera: `E_c = K · I_c`, com `Y709(E) = 127 500`.
#[must_use]
pub fn sun_illuminance_channels() -> [f64; 3] {
    let y709 = |rgb: [f64; 3]| 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    let k = SUN_TOA_ILLUMINANCE_LUX / y709(SOLAR_IRRADIANCE_RGB);
    SOLAR_IRRADIANCE_RGB.map(|i| k * i)
}

/// Iluminância direta do sol **perpendicular ao feixe** a `altitude_km`: `E · T_sun`.
///
/// É o fluxo que alimenta a função de fase do espalhamento volumétrico (nuvens): a geometria
/// sol–observador já está na fase HG, então o cosseno do zênite não entra. O `max(μ_s, 0)` de
/// [`direct_irradiance`] é a projeção num plano horizontal (superfícies) e, aplicado também à
/// nuvem, contava a geometria duas vezes — com o sol a 8° reduzia a luz direta em ~7×.
#[must_use]
pub fn direct_illuminance(altitude_km: f64, mu_s: f64) -> [f64; 3] {
    let r = R_BOTTOM_KM + altitude_km;
    let e = sun_illuminance_channels();
    let t = sun_transmittance(cached_transmittance(), r, mu_s);
    [0, 1, 2].map(|c| e[c] * t[c])
}

/// Iluminância direta do sol sobre um plano horizontal a `altitude_km`, com `μ_s`: `E · T_sun · max(μ_s, 0)`.
#[must_use]
pub fn direct_irradiance(altitude_km: f64, mu_s: f64) -> [f64; 3] {
    direct_illuminance(altitude_km, mu_s).map(|value| value * mu_s.max(0.0))
}

/// Irradiância 64×16 (x: μ_s em `[−1, 1]`, y: altitude em `[R_b, R_t]`, §3.3). Linha-maior.
#[must_use]
pub fn irradiance_lut() -> Vec<[f32; 3]> {
    let mut lut = Vec::with_capacity(IRRADIANCE_WIDTH * IRRADIANCE_HEIGHT);
    for y in 0..IRRADIANCE_HEIGHT {
        for x in 0..IRRADIANCE_WIDTH {
            let mu_s = 2.0 * x as f64 / (IRRADIANCE_WIDTH - 1) as f64 - 1.0;
            let altitude = (R_TOP_KM - R_BOTTOM_KM) * y as f64 / (IRRADIANCE_HEIGHT - 1) as f64;
            // E6a2: direta + indireta (ordens 1..=ORDENS_MAX do solo e do céu, `multiplo`).
            let direta = direct_irradiance(altitude, mu_s);
            let indireta = super::multiplo::irradiancia_indireta(altitude, mu_s);
            lut.push([0, 1, 2].map(|c| (direta[c] + indireta[c]) as f32));
        }
    }
    lut
}

// ---------------------------------------------------------------------------------------------
// Espalhamento simples e céu
// ---------------------------------------------------------------------------------------------

/// Espalhamento simples **sem a fase** em `r` (km), visão `μ`, sol `μ_s`, cosseno do ângulo de
/// espalhamento `ν`: devolve `(Rayleigh, Mie)` por canal, em cd/m² RGB linear.
///
/// A fase é um fator constante ao longo do raio e fica de fora: é aplicada uma única vez no
/// ponto de consulta ([`inscatter_single`] na CPU, `fs_sky` na GPU). Guardar a fase na tabela e
/// interpolá-la em `ν` superestima o lobo frontal de Mie (g = 0,8) — foi o erro da W18d.
#[must_use]
pub fn inscatter_components(r_km: f64, mu: f64, mu_s: f64, nu: f64) -> ([f64; 3], [f64; 3]) {
    let lut = cached_transmittance();
    let d = if hits_ground(r_km, mu) {
        distance_to_ground(r_km, mu)
    } else {
        distance_to_top(r_km, mu)
    };
    let e = sun_illuminance_channels();
    let n = SCATTER_STEPS as f64;
    let mut tau = [0.0; 3];
    let mut rayleigh = [0.0; 3];
    let mut mie = [0.0; 3];
    for i in 0..SCATTER_STEPS {
        let u0 = i as f64 / n;
        let u1 = (i + 1) as f64 / n;
        let s = d * 0.5 * (u0 * u0 + u1 * u1);
        let ds = d * (u1 * u1 - u0 * u0);
        let r_s = (r_km * r_km + 2.0 * r_km * s * mu + s * s).sqrt();
        let h = (r_s - R_BOTTOM_KM).max(0.0);
        let (rho_r, rho_m, _) = densities(h);
        let ext = extinction(h);
        // μ_s no ponto: r_s·μ_s,i = r·μ_s + s·ν (projeção do sol na vertical local).
        let mu_s_i = ((r_km * mu_s + s * nu) / r_s).clamp(-1.0, 1.0);
        let t_sun = sun_transmittance(lut, r_s, mu_s_i);
        for c in 0..3 {
            let seg = ext[c] * ds;
            let t_view = (-(tau[c] + 0.5 * seg)).exp();
            rayleigh[c] += t_view * BETA_RAYLEIGH_KM[c] * rho_r * e[c] * t_sun[c] * ds;
            mie[c] += t_view * BETA_MIE_SCATTER_KM * rho_m * e[c] * t_sun[c] * ds;
            tau[c] += seg;
        }
    }
    (rayleigh, mie)
}

/// Espalhamento simples (Rayleigh + Mie) em `r` (km), visão `μ`, sol `μ_s`, cosseno do ângulo de
/// espalhamento `ν`. Integra ao longo do raio de visão com substituição `s = d·u²` e
/// `SCATTER_STEPS` passos. Resultado em cd/m² RGB linear.
#[must_use]
pub fn inscatter_single(r_km: f64, mu: f64, mu_s: f64, nu: f64) -> [f64; 3] {
    let (rayleigh, mie) = inscatter_components(r_km, mu, mu_s, nu);
    let (p_r, p_m) = (phase_rayleigh(nu), phase_mie(nu));
    [0, 1, 2].map(|c| rayleigh[c] * p_r + mie[c] * p_m)
}

/// Radiância do céu (sem o disco solar) a `altitude_m` na direção `view`, com o sol em `sun`.
/// Ambos os vetores são normalizados aqui. Saída em cd/m² RGB linear.
///
/// E6a2: soma o single scattering exato com o múltiplo (ordens 2..=4 de `multiplo`). O termo
/// múltiplo é a tabela da altitude dos olhos (50 m); em outras altitudes usa essa mesma tabela.
#[must_use]
pub fn sky_radiance_cpu(altitude_m: f32, view: [f32; 3], sun: [f32; 3]) -> [f32; 3] {
    let (v, s) = (normalize(view), normalize(sun));
    let mu = f64::from(v[2]);
    let mu_s = f64::from(s[2]);
    let nu = f64::from(v[0]) * f64::from(s[0]) + f64::from(v[1]) * f64::from(s[1]) + f64::from(v[2]) * f64::from(s[2]);
    let single = sky_radiance_single_cpu(altitude_m, view, sun);
    let multi = super::multiplo::sky_multi_cpu(altitude_m, mu, mu_s, nu);
    [0, 1, 2].map(|c| single[c] + multi[c] as f32)
}

/// Só o single scattering do céu (E6a), sem o termo múltiplo. Mesma convenção de `sky_radiance_cpu`.
#[must_use]
pub fn sky_radiance_single_cpu(altitude_m: f32, view: [f32; 3], sun: [f32; 3]) -> [f32; 3] {
    let (v, s) = (normalize(view), normalize(sun));
    let r = R_BOTTOM_KM + f64::from(altitude_m) / 1000.0;
    let mu = f64::from(v[2]);
    let mu_s = f64::from(s[2]);
    let nu = f64::from(v[0]) * f64::from(s[0]) + f64::from(v[1]) * f64::from(s[1]) + f64::from(v[2]) * f64::from(s[2]);
    inscatter_single(r, mu, mu_s, nu).map(|c| c as f32)
}

/// Disco solar a `altitude_m` com o sol em `sun`: radiância uniforme `E_c · T_sun / Ω` e diâmetro
/// angular. `Ω = π · (raio)²`, raio = 0,2665° (ficha E6a).
#[must_use]
pub fn sun_disk_cpu(altitude_m: f32, sun: [f32; 3]) -> SunDisk {
    let s = normalize(sun);
    let r = R_BOTTOM_KM + f64::from(altitude_m) / 1000.0;
    let radius_rad = SUN_RADIUS_DEG.to_radians();
    let omega = PI * radius_rad * radius_rad;
    let e = sun_illuminance_channels();
    let t = sun_transmittance(cached_transmittance(), r, f64::from(s[2]));
    let radiance = [0, 1, 2].map(|c| (e[c] * t[c] / omega) as f32);
    SunDisk {
        radiance,
        angular_diameter_deg: (2.0 * SUN_RADIUS_DEG) as f32,
    }
}

/// Tabela reduzida de inscatter 32×16×8 (μ_s × μ × ν) na altitude dos olhos. Linha-maior:
/// índice = ((ν·16) + μ)·32 + μ_s. Nós uniformes: μ_s em `[MU_S_MIN, 1]`, μ e ν em `[−1, 1]`.
#[must_use]
pub fn inscatter_table() -> Vec<[f32; 3]> {
    let mut table = Vec::with_capacity(INSCATTER_MU_S * INSCATTER_MU * INSCATTER_NU);
    for i_nu in 0..INSCATTER_NU {
        for i_mu in 0..INSCATTER_MU {
            for i_mu_s in 0..INSCATTER_MU_S {
                let (mu_s, mu, nu) = node_values(i_mu_s, i_mu, i_nu);
                table.push(inscatter_single(R_BOTTOM_KM + EYE_ALTITUDE_KM, mu, mu_s, nu).map(|c| c as f32));
            }
        }
    }
    table
}

pub(crate) fn node_values(i_mu_s: usize, i_mu: usize, i_nu: usize) -> (f64, f64, f64) {
    let mu_s = MU_S_MIN + (1.0 - MU_S_MIN) * i_mu_s as f64 / (INSCATTER_MU_S - 1) as f64;
    let mu = -1.0 + 2.0 * i_mu as f64 / (INSCATTER_MU - 1) as f64;
    let nu = -1.0 + 2.0 * i_nu as f64 / (INSCATTER_NU - 1) as f64;
    (mu_s, mu, nu)
}

/// Consulta trilinear da tabela reduzida de inscatter (com `clamp` nas bordas).
#[must_use]
pub fn inscatter_lookup(table: &[[f32; 3]], mu: f64, mu_s: f64, nu: f64) -> [f64; 3] {
    let frac = |v: f64, lo: f64, hi: f64, n: usize| -> (usize, usize, f64) {
        let t = ((v - lo) / (hi - lo)).clamp(0.0, 1.0) * (n - 1) as f64;
        let i0 = (t.floor() as usize).min(n - 2);
        (i0, i0 + 1, t - i0 as f64)
    };
    let (s0, s1, ts) = frac(mu_s, MU_S_MIN, 1.0, INSCATTER_MU_S);
    let (m0, m1, tm) = frac(mu, -1.0, 1.0, INSCATTER_MU);
    let (n0, n1, tn) = frac(nu, -1.0, 1.0, INSCATTER_NU);
    let at = |n: usize, m: usize, s: usize| table[(n * INSCATTER_MU + m) * INSCATTER_MU_S + s].map(f64::from);
    let mut out = [0.0; 3];
    for (n, wn) in [(n0, 1.0 - tn), (n1, tn)] {
        for (m, wm) in [(m0, 1.0 - tm), (m1, tm)] {
            for (s, ws) in [(s0, 1.0 - ts), (s1, ts)] {
                let v = at(n, m, s);
                for c in 0..3 {
                    out[c] += v[c] * wn * wm * ws;
                }
            }
        }
    }
    out
}

// ---------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------

/// Luminância sRGB (Y709) de um RGB linear, cd/m².
#[must_use]
pub fn luminance_709(rgb: [f32; 3]) -> f64 {
    0.2126 * f64::from(rgb[0]) + 0.7152 * f64::from(rgb[1]) + 0.0722 * f64::from(rgb[2])
}

/// Hash FNV-1a (64 bits) dos bits de uma LUT, para comparar execuções.
#[must_use]
pub fn lut_hash(data: &[[f32; 3]]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for texel in data {
        for channel in texel {
            for byte in channel.to_bits().to_le_bytes() {
                h ^= u64::from(byte);
                h = h.wrapping_mul(0x0100_0000_01b3);
            }
        }
    }
    h
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if len > 0.0 {
        v.map(|c| c / len)
    } else {
        [0.0, 0.0, 1.0]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Valores de referência em `scratchpad/ref_e6a.py` (Python 3, `-I`, integração numérica
    // independente com a mesma §2.1). Literais, não calculados pelo código testado.
    const T_ZENITH_GROUND: [f64; 3] = [0.940383, 0.867667, 0.762421];
    const T_HORIZON_GROUND: [f64; 3] = [0.106448, 0.009584, 0.000052];
    const SUN_DISK_LUMINANCE_ZENITH_GROUND: f64 = 1.636391e9;
    const IRRADIANCE_ZENITH_GROUND: [f64; 3] = [99_576.569, 115_338.380, 104_720.849];

    #[test]
    fn transmitancia_vertical_ao_solo_bate_a_forma_fechada() {
        let t = transmittance(R_BOTTOM_KM, 1.0);
        for c in 0..3 {
            assert!((t[c] - T_ZENITH_GROUND[c]).abs() <= 1e-3, "canal {c}: {} vs {}", t[c], T_ZENITH_GROUND[c]);
        }
    }

    #[test]
    fn transmitancia_horizontal_bate_a_integracao_de_referencia_e_e_menor() {
        let horizontal = transmittance(R_BOTTOM_KM, 0.0);
        let vertical = transmittance(R_BOTTOM_KM, 1.0);
        for c in 0..3 {
            assert!(horizontal[c] < vertical[c]);
            assert!((horizontal[c] - T_HORIZON_GROUND[c]).abs() <= 1e-3, "canal {c}: {}", horizontal[c]);
        }
    }

    #[test]
    fn raio_que_atinge_o_solo_devolve_zero() {
        let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
        assert_eq!(transmittance(r, -0.5), [0.0; 3]);
        // μ_h a 50 m ≈ −0,00397: μ = −0,001 está acima do horizonte e não atinge o solo.
        assert!(transmittance(r, -0.001)[1] > 0.0, "μ acima do horizonte não atinge o solo");
    }

    #[test]
    fn transmitancia_decresce_com_a_massa_de_ar_e_azul_atenua_mais() {
        let mus = [1.0, 0.8, 0.6, 0.4, 0.2, 0.1];
        let mut previous = [f64::INFINITY; 3];
        for mu in mus {
            let t = transmittance(R_BOTTOM_KM, mu);
            for c in 0..3 {
                assert!(t[c] <= previous[c], "μ={mu} canal {c}");
            }
            previous = t;
        }
        let t = transmittance(R_BOTTOM_KM, 0.1);
        assert!(t[2] < t[1] && t[1] < t[0], "esperado B < G < R, obtido {t:?}");
    }

    #[test]
    fn mapeamento_uv_rmu_ida_e_volta_em_mil_pontos() {
        let mut worst = 0.0_f64;
        for i in 0..1000 {
            let uv_x = 0.01 + 0.98 * (i % 40) as f64 / 39.0;
            let uv_y = 0.01 + 0.98 * (i / 40) as f64 / 24.0;
            let [r, mu] = uv_to_rmu(uv_x, uv_y);
            let [back_x, back_y] = rmu_to_uv(r, mu);
            worst = worst.max((back_x - uv_x).abs()).max((back_y - uv_y).abs());
        }
        assert!(worst < 1e-4, "erro máximo {worst}");
    }

    #[test]
    fn lut_de_transmitancia_e_deterministica_em_tres_execucoes() {
        let h1 = lut_hash(&transmittance_lut());
        let h2 = lut_hash(&transmittance_lut());
        let h3 = lut_hash(&transmittance_lut());
        assert_eq!(h1, h2);
        assert_eq!(h2, h3);
    }

    #[test]
    fn ceu_zenite_e_mais_azul_que_o_horizonte_oposto_ao_sol() {
        let sun = [60f32.to_radians().cos(), 0.0, 60f32.to_radians().sin()];
        let zenith = sky_radiance_cpu(50.0, [0.0, 0.0, 1.0], sun);
        let opposite = sky_radiance_cpu(50.0, [-1.0, 0.0, 0.0], sun);
        let ratio = |c: [f32; 3]| c[2] / c[0];
        assert!(ratio(zenith) > ratio(opposite), "zênite {zenith:?} horizonte {opposite:?}");
    }

    #[test]
    fn ceu_a_noventa_graus_do_sol_no_zenite_esta_na_faixa_fisica() {
        let luminance = luminance_709(sky_radiance_cpu(50.0, [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]));
        assert!((4_000.0..=10_000.0).contains(&luminance), "luminância {luminance} cd/m²");
    }

    #[test]
    fn disco_solar_tem_diametro_e_luminancia_de_referencia() {
        let disk = sun_disk_cpu(50.0, [0.0, 0.0, 1.0]);
        assert!((disk.angular_diameter_deg - 0.533).abs() <= 0.001, "{}", disk.angular_diameter_deg);
        let luminance = luminance_709(disk.radiance);
        let relative = (luminance - SUN_DISK_LUMINANCE_ZENITH_GROUND).abs() / SUN_DISK_LUMINANCE_ZENITH_GROUND;
        assert!(relative <= 0.01, "luminância {luminance:e}");
        assert!((0.96e9..=2.24e9).contains(&luminance), "fora de ±40 % de 1,6e9: {luminance:e}");
    }

    #[test]
    fn irradiancia_direta_no_zenite_bate_a_referencia() {
        let e = direct_irradiance(0.0, 1.0);
        for c in 0..3 {
            let relative = (e[c] - IRRADIANCE_ZENITH_GROUND[c]).abs() / IRRADIANCE_ZENITH_GROUND[c];
            assert!(relative <= 1e-3, "canal {c}: {} vs {}", e[c], IRRADIANCE_ZENITH_GROUND[c]);
        }
    }

    #[test]
    fn tabela_de_inscatter_reproduz_os_nos_e_interpola_perto_do_direto() {
        let table = inscatter_table();
        let (mu_s, mu, nu) = node_values(20, 9, 3);
        let direct = inscatter_single(R_BOTTOM_KM + EYE_ALTITUDE_KM, mu, mu_s, nu);
        let looked = inscatter_lookup(&table, mu, mu_s, nu);
        for c in 0..3 {
            assert!((direct[c] - looked[c]).abs() <= 1e-4 * direct[c].abs().max(1.0), "nó canal {c}");
        }
        let direct_mid = inscatter_single(R_BOTTOM_KM + EYE_ALTITUDE_KM, 0.3, 0.5, 0.2);
        let looked_mid = inscatter_lookup(&table, 0.3, 0.5, 0.2);
        let relative = (direct_mid[2] - looked_mid[2]).abs() / direct_mid[2];
        assert!(relative <= 0.25, "erro de interpolação do azul {relative}");
    }
}
