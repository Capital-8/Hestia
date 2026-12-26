//! Parâmetros e mapeamentos da atmosfera física na GPU (E6b).
//!
//! Espelho de `bruneton_cpu`/`multiplo` para o lado WGSL: mesmas constantes físicas
//! (`SPEC-ATMOSFERA-V2 §2.1–§2.3`), mesmas dimensões e a parametrização `uv ↔ (r, μ)`/grade 4D.
//! Este módulo é puro (`std`), sem `wgpu` fora do uniform, e é o alvo dos testes literais de CPU:
//! as funções de índice/UV (ida e volta), as constantes físicas contra a referência e o uniforme do
//! sol contra `SkyParams`.
//!
//! As tabelas geradas na GPU (E6b) e os shaders ficam em [`crate::tables_gpu`] e [`crate::sky_gpu`];
//! a comparação de tabelas com a referência em CPU só acontece no teste de GPU `#[ignore]`.

use bytemuck::{Pod, Zeroable};

use crate::astronomy::CelestialState;
use crate::SkyParams;

// As constantes físicas moram em `params.rs` (dono dos números do crate); aqui só se reexporta.
pub use crate::params::{
    ALBEDO_SOLO, BETA_MIE_EXTINCTION_KM, BETA_MIE_SCATTER_KM, BETA_OZONE_KM, BETA_RAYLEIGH_KM, EYE_ALTITUDE_KM, G_MIE, H_MIE_KM, H_RAYLEIGH_KM, MU_S_MIN,
    R_BOTTOM_KM, R_TOP_KM, SOLAR_IRRADIANCE_RGB, SUN_RADIUS_DEG, SUN_RADIUS_TERMINATOR_RAD, SUN_TOA_ILLUMINANCE_LUX,
};

// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da LUT de transmitância (x = u_r, y = u_μ).
pub const TRANSMITTANCE_WIDTH: usize = 256;
pub const TRANSMITTANCE_HEIGHT: usize = 64;
// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da irradiância (x = μ_s, y = altitude).
pub const IRRADIANCE_WIDTH: usize = 64;
pub const IRRADIANCE_HEIGHT: usize = 16;
// ficha E6b — tabela de espalhamento simples reduzida (μ_s × μ × ν) na altitude dos olhos.
pub const SCATTER_MU_S: usize = 32;
// ficha W18d — nodos de μ concentrados no horizonte (o céu tem uma descontinuidade em μ ≈ 0; com
// 16 nodos uniformes a interpolação errava 40 % a 2° de elevação). 65 (ímpar) põe um nodo exato
// em μ = 0, o horizonte.
pub const SCATTER_MU: usize = 65;
pub const SCATTER_NU: usize = 8;
// spec: ficha W18d — expoente do warp de μ: `μ = sign(t)·|t|^4`, `t` uniforme em [−1, 1].
pub const MU_WARP_EXPOENTE: f64 = 4.0;
// spec: SPEC-ATMOSFERA-V2 §1.9 — escala do buffer HDR (`L/30,6`); as LUTs do céu em Rgba16Float
// guardam a radiância dividida por ela (o máximo físico ~1,03e5 cd/m² não cabe no f16).
pub const LUT_HDR_SCALE: f32 = 30.6;
// ficha E6b — tabela 4D reduzida do múltiplo espalhamento (r × μ × μ_s × ν_p).
pub const MULT_R: usize = 8;
pub const MULT_MU: usize = 12;
pub const MULT_MU_S: usize = 8;
pub const MULT_NU: usize = 4;
/// Número de nós da tabela 4D reduzida.
pub const MULT_LEN: usize = MULT_R * MULT_MU * MULT_MU_S * MULT_NU;
/// Número de nós da grade `(r, μ_s)` das irradiâncias por ordem.
pub const E_LEN: usize = MULT_R * MULT_MU_S;
/// Número de nós da grade `(r, μ)` da transmitância até o solo.
pub const TG_LEN: usize = MULT_R * MULT_MU;
// spec: SPEC-ATMOSFERA-V2 §2.1 — ordens de espalhamento somadas (Bruneton & Neyret 2008, §5).
pub const ORDERS_MAX: usize = 4;

/// Menor distância entre dois nós de `μ` (evita a singularidade de √(1−μ²) no zênite).
pub const MU_LIM: f64 = 1.0 - 1e-7;

fn half(u: f64, n: usize) -> f64 {
    0.5 / n as f64 + u * (1.0 - 1.0 / n as f64)
}

fn unhalf(uv: f64, n: usize) -> f64 {
    (uv - 0.5 / n as f64) / (1.0 - 1.0 / n as f64)
}

/// Coordenadas uv (0..1) da LUT de irradiância para `(μ_s, altitude_km)`.
#[must_use]
pub fn irradiance_uv(mu_s: f64, altitude_km: f64) -> [f64; 2] {
    let u_mu_s = 0.5 * mu_s + 0.5;
    let u_h = (altitude_km / f64::from(R_TOP_KM - R_BOTTOM_KM)).clamp(0.0, 1.0);
    [half(u_mu_s, IRRADIANCE_WIDTH), half(u_h, IRRADIANCE_HEIGHT)]
}

/// Inversa de [`irradiance_uv`]: devolve `(μ_s, altitude_km)`.
#[must_use]
pub fn irradiance_uv_to_params(uv_x: f64, uv_y: f64) -> [f64; 2] {
    let mu_s = 2.0 * unhalf(uv_x, IRRADIANCE_WIDTH) - 1.0;
    let altitude_km = unhalf(uv_y, IRRADIANCE_HEIGHT) * f64::from(R_TOP_KM - R_BOTTOM_KM);
    [mu_s, altitude_km]
}

/// Nodo `i` (0..`n`) do eixo μ da tabela de espalhamento: `μ = sign(t)·|t|^4` com `t` uniforme.
///
/// O warp concentra os nodos perto de `μ = 0` (horizonte), onde a radiância do céu muda de ramo
/// (raio que atinge o solo × raio até o topo) num intervalo estreito de μ (ficha W18d).
#[must_use]
pub fn scatter_mu_no(i: usize, n: usize) -> f64 {
    let t = 2.0 * i as f64 / (n - 1) as f64 - 1.0;
    t.signum() * t.abs().powf(MU_WARP_EXPOENTE)
}

/// Fração (0..`n−1`) do eixo μ da tabela de espalhamento para `μ`; inversa de [`scatter_mu_no`].
#[must_use]
pub fn scatter_mu_frac(mu: f64) -> f64 {
    let t = mu.clamp(-1.0, 1.0);
    let u = 0.5 + 0.5 * t.signum() * t.abs().powf(1.0 / MU_WARP_EXPOENTE);
    u * (SCATTER_MU - 1) as f64
}

/// Coordenadas uv (0..1) da tabela de espalhamento simples **da GPU**. O eixo `ν` é a camada.
#[must_use]
pub fn scatter_uv(mu_s: f64, mu: f64, nu: f64) -> [f64; 3] {
    let u_mu_s = ((mu_s - f64::from(MU_S_MIN)) / (1.0 - f64::from(MU_S_MIN))).clamp(0.0, 1.0);
    let f_mu = scatter_mu_frac(mu) / (SCATTER_MU - 1) as f64;
    let u_nu = (0.5 * nu + 0.5).clamp(0.0, 1.0);
    [half(u_mu_s, SCATTER_MU_S), half(f_mu, SCATTER_MU), half(u_nu, SCATTER_NU)]
}

/// Inversa de [`scatter_uv`]: devolve `(μ_s, μ, ν)`.
#[must_use]
pub fn scatter_uv_to_params(uv_x: f64, uv_y: f64, uv_z: f64) -> [f64; 3] {
    [
        f64::from(MU_S_MIN) + unhalf(uv_x, SCATTER_MU_S) * (1.0 - f64::from(MU_S_MIN)),
        scatter_mu_no_from_unit(unhalf(uv_y, SCATTER_MU)),
        2.0 * unhalf(uv_z, SCATTER_NU) - 1.0,
    ]
}

fn scatter_mu_no_from_unit(u: f64) -> f64 {
    let t = 2.0 * u - 1.0;
    t.signum() * t.abs().powf(MU_WARP_EXPOENTE)
}

/// Índice linear da tabela 4D reduzida `(r, μ, μ_s, ν_p)`, linha-maior (igual a `multiplo::idx4`).
#[must_use]
pub const fn multi_index(i_r: usize, i_mu: usize, i_ms: usize, i_nu: usize) -> usize {
    ((i_r * MULT_MU + i_mu) * MULT_MU_S + i_ms) * MULT_NU + i_nu
}

/// Inversa de [`multi_index`]; `None` fora da tabela.
#[must_use]
pub fn multi_index_to_node(index: usize) -> Option<[usize; 4]> {
    if index >= MULT_LEN {
        return None;
    }
    let i_nu = index % MULT_NU;
    let rest = index / MULT_NU;
    let i_ms = rest % MULT_MU_S;
    let rest = rest / MULT_MU_S;
    let i_mu = rest % MULT_MU;
    let i_r = rest / MULT_MU;
    Some([i_r, i_mu, i_ms, i_nu])
}

/// Altitude do nó `i` da grade 4D (quadrática, 0..60 km).
#[must_use]
pub fn multi_altitude_km(i: usize) -> f64 {
    let t = i as f64 / (MULT_R - 1) as f64;
    f64::from(R_TOP_KM - R_BOTTOM_KM) * t * t
}

/// Fração do índice radial (quadrático em altitude) para `r` (km).
#[must_use]
pub fn multi_fracao_r(r_km: f64) -> f64 {
    let h = (r_km - f64::from(R_BOTTOM_KM)).clamp(0.0, f64::from(R_TOP_KM - R_BOTTOM_KM));
    (h / f64::from(R_TOP_KM - R_BOTTOM_KM)).sqrt() * (MULT_R - 1) as f64
}

/// Fase de Rayleigh (sr⁻¹), `SPEC-ATMOSFERA-V2 §2.2`.
#[must_use]
pub fn phase_rayleigh(nu: f64) -> f64 {
    3.0 / (16.0 * std::f64::consts::PI) * (1.0 + nu * nu)
}

/// Fase de Cornette–Shanks para Mie (sr⁻¹), `SPEC-ATMOSFERA-V2 §2.2`.
#[must_use]
pub fn phase_mie(nu: f64) -> f64 {
    let g2 = f64::from(G_MIE) * f64::from(G_MIE);
    let g = f64::from(G_MIE);
    3.0 / (8.0 * std::f64::consts::PI) * (1.0 - g2) * (1.0 + nu * nu) / ((2.0 + g2) * (1.0 + g2 - 2.0 * g * nu).powf(1.5))
}

/// Uniforme do passe de céu (128 B: uma `mat4` e quatro `vec4`), `SkyFrame` em `sky_gpu.wgsl`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct SkyUniform {
    /// Inversa da view-projection usada para reconstruir a direção de visão.
    pub inv_view_proj: [[f32; 4]; 4],
    /// Posição da câmera (mundo, Z-up); `w` não usado.
    pub camera_pos: [f32; 4],
    /// Direção do sol normalizada (mundo, Z-up); `w` não usado.
    pub sun_dir: [f32; 4],
    /// `(largura, altura, 1/largura, 1/altura)` da tela de destino.
    pub screen: [f32; 4],
    /// `(raio angular do sol rad, raio do terminador rad, altitude dos olhos km, 0)`.
    pub geometry: [f32; 4],
}

impl SkyUniform {
    /// Monta o uniforme do quadro. A direção do sol sai de [`SkyParams`] (única fonte),
    /// normalizada; vetor nulo cai no zênite.
    #[must_use]
    pub fn new(width: u32, height: u32, inv_view_proj: [[f32; 4]; 4], camera_pos: [f32; 3], sky: &SkyParams) -> Self {
        let d = sky.sun_direction;
        let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        let sun_dir = if len > 1e-12 { [d[0] / len, d[1] / len, d[2] / len] } else { [0.0, 0.0, 1.0] };
        let (w, h) = (width as f32, height as f32);
        Self {
            inv_view_proj,
            camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
            sun_dir: [sun_dir[0], sun_dir[1], sun_dir[2], 0.0],
            screen: [w, h, 1.0 / w, 1.0 / h],
            geometry: [SUN_RADIUS_DEG.to_radians(), SUN_RADIUS_TERMINATOR_RAD, EYE_ALTITUDE_KM, 0.0],
        }
    }
}

/// Uniforme astronômico (128 B: 8 × `vec4`), `AstroFrame` em `sky_gpu.wgsl`.
///
/// Padrão `disabled()` preserva integralmente os testes antigos do `SkyGpu`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct AstroUniform {
    /// `xyz` = direção aparente refratada da Lua; `w` = raio angular visual em rad (`0` = Lua desligada).
    pub moon_dir_rad: [f32; 4],
    /// `xyz` = eixo tangente leste da face visível; `w` = fator de achatamento vertical da Lua.
    pub moon_right_flat: [f32; 4],
    /// `xyz` = eixo tangente norte da face visível; `w` = fator fotométrico de fase `0..1`.
    pub moon_up_phase: [f32; 4],
    /// `xyz` = direção aparente do Sol real; `w` = raio angular solar físico em rad (`0` = usar legado).
    pub sun_true_rad: [f32; 4],
    /// `xyz` = eixo da sombra da Terra na Lua; `w` = raio angular da umbra em rad.
    pub eclipse_shadow: [f32; 4],
    /// `x` = raio da penumbra (rad); `y` = obscuração solar (`0..1`); `z` = achatamento solar; `w` = `moon_intensity`.
    pub eclipse_extra: [f32; 4],
    /// `x` = iluminância lunar no topo da atmosfera (lx); `y` = `star_brightness`; `z` = luz cinérea (`0..1`); `w` = ativo (`1.0`).
    pub night_params: [f32; 4],
    /// `x` = escala visual da Lua (`0.5..=8`); `y` = escala visual do Sol (`1..=8`); `z` = raio lunar físico (rad); `w` = raio solar físico (rad).
    pub visual_scales: [f32; 4],
}

/// Raio angular visual do disco celeste a partir do raio físico (baseado na distância orbital) e da escala artística.
#[must_use]
pub fn apparent_disk_radius_rad(physical_rad: f64, scale: f64, min: f64, max: f64) -> f64 {
    physical_rad.max(0.0) * scale.clamp(min, max)
}

impl AstroUniform {
    /// Modo legado (Lua e astronomia desativadas: céu idêntico ao anterior).
    #[must_use]
    pub const fn disabled() -> Self {
        Self {
            moon_dir_rad: [0.0, 0.0, -1.0, 0.0],
            moon_right_flat: [1.0, 0.0, 0.0, 1.0],
            moon_up_phase: [0.0, 1.0, 0.0, 0.0],
            sun_true_rad: [0.0, 0.0, 1.0, 0.0],
            eclipse_shadow: [0.0, 0.0, -1.0, 0.0],
            eclipse_extra: [0.0, 0.0, 1.0, 0.0],
            night_params: [0.0, 0.0, 0.0, 0.0],
            visual_scales: [1.0, 1.0, 0.0, 0.0],
        }
    }

    /// Constrói a partir do estado celeste e dos parâmetros de Lua/estrelas do projeto.
    #[must_use]
    pub fn from_celestial(c: &CelestialState, moon_size: f64, moon_intensity: f64, star_brightness: f64) -> Self {
        let moon_scale = moon_size.clamp(0.5, 8.0);
        let moon_r = apparent_disk_radius_rad(c.moon.angular_radius_rad, moon_scale, 0.5, 8.0) as f32;
        let earthshine = (1.0 - c.moon.illuminated_fraction).powf(0.85).clamp(0.0, 1.0) as f32;
        // Iluminância lunar equivalente acima da atmosfera modulada pela fase e eclipse (a atenuação atmosférica entra no shader via LUT).
        let moon_toa_equiv_lux =
            (0.278 * c.moon.phase_brightness_factor * (384_400.0 / c.moon.topo_distance_km).powi(2) * c.eclipse.lunar_eclipse_dimming * moon_intensity) as f32;
        Self {
            moon_dir_rad: [c.moon.dir_world[0], c.moon.dir_world[1], c.moon.dir_world[2], moon_r],
            moon_right_flat: [c.moon.right_world[0], c.moon.right_world[1], c.moon.right_world[2], c.moon.disk_flatten as f32],
            moon_up_phase: [
                c.moon.up_world[0],
                c.moon.up_world[1],
                c.moon.up_world[2],
                c.moon.phase_brightness_factor as f32,
            ],
            sun_true_rad: [c.sun.dir_world[0], c.sun.dir_world[1], c.sun.dir_world[2], c.sun.angular_radius_rad as f32],
            eclipse_shadow: [
                c.eclipse.earth_shadow_dir_world[0],
                c.eclipse.earth_shadow_dir_world[1],
                c.eclipse.earth_shadow_dir_world[2],
                c.eclipse.umbra_radius_rad as f32,
            ],
            eclipse_extra: [
                c.eclipse.penumbra_radius_rad as f32,
                c.eclipse.solar_obscuration as f32,
                c.sun.disk_flatten as f32,
                moon_intensity.clamp(0.0, 2.0) as f32,
            ],
            night_params: [moon_toa_equiv_lux.max(0.0), star_brightness.clamp(0.0, 3.0) as f32, earthshine, 1.0],
            visual_scales: [moon_scale as f32, 1.0, c.moon.angular_radius_rad as f32, c.sun.angular_radius_rad as f32],
        }
    }

    /// Define apenas a escala visual artística do disco solar (`1..=8`), preservando física, luz e penumbra.
    #[must_use]
    pub fn with_sun_size(mut self, sun_size: f64) -> Self {
        self.visual_scales[1] = sun_size.clamp(1.0, 8.0) as f32;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bruneton_cpu as b;

    fn perto(a: f64, b: f64, tol: f64) -> bool {
        (a - b).abs() <= tol
    }

    #[test]
    fn parametros_fisicos_batem_com_a_referencia_em_cpu() {
        // Cada constante é literal aqui e literal na referência (`bruneton_cpu`); a igualdade é
        // relativa a 1e-6 (o f32 arredonda o último dígito).
        let pares: [(&str, f32, f64); 11] = [
            ("R_BOTTOM_KM", R_BOTTOM_KM, b::R_BOTTOM_KM),
            ("R_TOP_KM", R_TOP_KM, b::R_TOP_KM),
            ("EYE_ALTITUDE_KM", EYE_ALTITUDE_KM, b::EYE_ALTITUDE_KM),
            ("H_RAYLEIGH_KM", H_RAYLEIGH_KM, b::H_RAYLEIGH_KM),
            ("BETA_MIE_SCATTER_KM", BETA_MIE_SCATTER_KM, b::BETA_MIE_SCATTER_KM),
            ("BETA_MIE_EXTINCTION_KM", BETA_MIE_EXTINCTION_KM, b::BETA_MIE_EXTINCTION_KM),
            ("H_MIE_KM", H_MIE_KM, b::H_MIE_KM),
            ("G_MIE", G_MIE, b::G_MIE),
            ("SUN_TOA_ILLUMINANCE_LUX", SUN_TOA_ILLUMINANCE_LUX, b::SUN_TOA_ILLUMINANCE_LUX),
            ("SUN_RADIUS_DEG", SUN_RADIUS_DEG, b::SUN_RADIUS_DEG),
            ("SUN_RADIUS_TERMINATOR_RAD", SUN_RADIUS_TERMINATOR_RAD, b::SUN_RADIUS_TERMINATOR_RAD),
        ];
        for (nome, nosso, referencia) in pares {
            assert!(perto(f64::from(nosso), referencia, referencia.abs() * 1e-6), "{nome}: {nosso} vs {referencia}");
        }
        for c in 0..3 {
            let referencia = b::BETA_RAYLEIGH_KM[c];
            assert!(perto(f64::from(BETA_RAYLEIGH_KM[c]), referencia, referencia * 1e-6), "beta Rayleigh {c}");
            let referencia = b::BETA_OZONE_KM[c];
            assert!(perto(f64::from(BETA_OZONE_KM[c]), referencia, referencia * 1e-6), "beta ozônio {c}");
            let referencia = b::SOLAR_IRRADIANCE_RGB[c];
            assert!(perto(f64::from(SOLAR_IRRADIANCE_RGB[c]), referencia, referencia * 1e-6), "I_sol {c}");
        }
        assert!(perto(f64::from(MU_S_MIN), b::MU_S_MIN, 1e-6));
        assert!(perto(f64::from(ALBEDO_SOLO), crate::multiplo::ALBEDO_SOLO, 1e-6));
    }

    #[test]
    fn mapeamento_da_irradiancia_ida_e_volta_bate_com_os_extremos() {
        // Extremos dos nós: meio texel nas duas pontas.
        assert_eq!(irradiance_uv(-1.0, 0.0), [0.5 / 64.0, 0.5 / 16.0]);
        assert_eq!(irradiance_uv(1.0, 60.0), [1.0 - 0.5 / 64.0, 1.0 - 0.5 / 16.0]);
        for (mu_s, altitude) in [(-1.0, 0.0), (-0.5, 12.5), (0.0, 25.0), (0.5, 37.5), (1.0, 60.0), (0.25, 0.05)] {
            let [x, y] = irradiance_uv(mu_s, altitude);
            let [back_mu_s, back_altitude] = irradiance_uv_to_params(x, y);
            assert!(perto(back_mu_s, mu_s, 1e-12), "μ_s {mu_s} → {back_mu_s}");
            assert!(perto(back_altitude, altitude, 1e-9), "altitude {altitude} → {back_altitude}");
        }
    }

    #[test]
    fn mapeamento_do_espalhamento_ida_e_volta_bate_com_os_extremos() {
        assert_eq!(scatter_uv(-0.207_912, -1.0, -1.0), [0.5 / 32.0, 0.5 / 65.0, 0.5 / 8.0]);
        assert_eq!(scatter_uv(1.0, 1.0, 1.0), [1.0 - 0.5 / 32.0, 1.0 - 0.5 / 65.0, 1.0 - 0.5 / 8.0]);
        for (mu_s, mu, nu) in [(-0.207_912, -1.0, -1.0), (0.0, 0.0, 0.0), (0.4, 0.8, -0.3), (1.0, 1.0, 1.0)] {
            let [x, y, z] = scatter_uv(mu_s, mu, nu);
            let [back_mu_s, back_mu, back_nu] = scatter_uv_to_params(x, y, z);
            assert!(perto(back_mu_s, mu_s, 1e-6), "μ_s {mu_s} → {back_mu_s}");
            assert!(perto(back_mu, mu, 1e-12), "μ {mu} → {back_mu}");
            assert!(perto(back_nu, nu, 1e-12), "ν {nu} → {back_nu}");
        }
    }

    /// Emula a consulta trilinear da tabela de espalhamento simples da GPU (sem fase, μ com warp)
    /// e aplica a fase no ponto, como `fs_sky`. A tabela é construída com a mesma física da
    /// referência (`bruneton_cpu::inscatter_components`).
    fn consulta_gpu_single(mu_s: f64, mu: f64, nu: f64) -> [f64; 3] {
        let fx = ((mu_s - f64::from(MU_S_MIN)) / (1.0 - f64::from(MU_S_MIN))).clamp(0.0, 1.0) * (SCATTER_MU_S - 1) as f64;
        let fmu = scatter_mu_frac(mu);
        let fz = (nu * 0.5 + 0.5).clamp(0.0, 1.0) * (SCATTER_NU - 1) as f64;
        let lo = |f: f64, n: usize| (f.floor() as usize).min(n - 2);
        let (x0, m0, z0) = (lo(fx, SCATTER_MU_S), lo(fmu, SCATTER_MU), lo(fz, SCATTER_NU));
        let (tx, tm, tz) = (fx - x0 as f64, fmu - m0 as f64, fz - z0 as f64);
        let mut out = [0.0f64; 3];
        for (a, wa) in [(0, 1.0 - tx), (1, tx)] {
            let ms = f64::from(MU_S_MIN) + (1.0 - f64::from(MU_S_MIN)) * (x0 + a) as f64 / (SCATTER_MU_S - 1) as f64;
            for (b, wb) in [(0, 1.0 - tm), (1, tm)] {
                let mu_n = scatter_mu_no(m0 + b, SCATTER_MU);
                for (c, wc) in [(0, 1.0 - tz), (1, tz)] {
                    let nu_n = -1.0 + 2.0 * (z0 + c) as f64 / (SCATTER_NU - 1) as f64;
                    let (r, m) = b::inscatter_components(b::R_BOTTOM_KM + b::EYE_ALTITUDE_KM, mu_n, ms, nu_n);
                    for k in 0..3 {
                        out[k] += wa * wb * wc * (r[k] * b::phase_rayleigh(nu) + m[k] * b::phase_mie(nu));
                    }
                }
            }
        }
        out
    }

    #[test]
    fn tabela_sem_fase_com_warp_de_mu_reproduz_o_espalhamento_exato() {
        // Referência exata em CPU (`bruneton_cpu::inscatter_single`, integração independente de
        // 400 passos) nos quatro casos do teste de GPU: sol a 60° e 5°, zênite e 2° de elevação.
        let casos: [(&str, f64, f64, [f64; 3]); 4] = [
            ("meio-dia zênite", 60.0, 90.0, [578.214_004, 1_398.553_843, 2_927.484_959]),
            ("meio-dia horizonte", 60.0, 2.0, [3_880.173_282, 6_785.184_902, 7_157.900_063]),
            ("pôr do sol zênite", 5.0, 90.0, [211.303_704, 388.125_070, 621.260_209]),
            ("pôr do sol horizonte", 5.0, 2.0, [4_250.406_852, 4_084.479_503, 1_449.396_804]),
        ];
        for (nome, elevacao, visada, esperado) in casos {
            let e = elevacao.to_radians();
            let mu_s = e.sin();
            let v = visada.to_radians();
            let mu = v.sin();
            let nu = -v.cos() * e.cos() + v.sin() * mu_s;
            let obtido = consulta_gpu_single(mu_s, mu, nu);
            for c in 0..3 {
                let relativo = (obtido[c] - esperado[c]).abs() / esperado[c];
                assert!(relativo <= 0.025, "{nome} canal {c}: {} vs {} (erro {relativo})", obtido[c], esperado[c]);
            }
        }
    }

    #[test]
    fn warp_de_mu_concentra_os_nodos_no_horizonte() {
        // Literais do warp μ = sign(t)·|t|^4 com 65 nodos (t = 2i/64 − 1): extremos, horizonte
        // exato e dois nodos vizinhos (i = 45 → (26/64)^4; i = 46 → (28/64)^4).
        assert_eq!(scatter_mu_no(0, 65), -1.0);
        assert_eq!(scatter_mu_no(64, 65), 1.0);
        assert_eq!(scatter_mu_no(32, 65), 0.0);
        assert!(perto(scatter_mu_no(45, 65), 0.027_237_892, 1e-9));
        assert!(perto(scatter_mu_no(46, 65), 0.036_636_353, 1e-9));
        // Dois nodos vizinhos perto do horizonte ficam a 9,5e-7 em μ (16 uniformes: 0,133).
        assert!(perto(scatter_mu_no(33, 65) - scatter_mu_no(32, 65), 0.000_000_954, 1e-9));
        // 2° de elevação (μ = 0,0348995) cai entre os nodos 45 e 46 (fração 45,831).
        let f = scatter_mu_frac(2.0f64.to_radians().sin());
        assert!(perto(f, 45.831_037_833, 1e-6), "fração {f}");
    }

    #[test]
    fn indice_4d_ida_e_volta_em_todos_os_nos() {
        assert_eq!(multi_index(0, 0, 0, 0), 0);
        assert_eq!(multi_index(7, 11, 7, 3), 3071);
        assert_eq!(MULT_LEN, 3072);
        for index in (0..MULT_LEN).step_by(97) {
            let [i_r, i_mu, i_ms, i_nu] = multi_index_to_node(index).expect("dentro da tabela");
            assert_eq!(multi_index(i_r, i_mu, i_ms, i_nu), index);
        }
        assert_eq!(multi_index_to_node(MULT_LEN), None);
    }

    #[test]
    fn grade_radial_quadratica_bate_com_os_nos_literais() {
        assert_eq!(multi_altitude_km(0), 0.0);
        assert_eq!(multi_altitude_km(7), 60.0);
        assert!(perto(multi_altitude_km(4), 60.0 * (4.0 / 7.0) * (4.0 / 7.0), 1e-12));
        assert_eq!(multi_fracao_r(f64::from(R_BOTTOM_KM)), 0.0);
        assert_eq!(multi_fracao_r(f64::from(R_BOTTOM_KM) + 15.0), 3.5);
        assert_eq!(multi_fracao_r(f64::from(R_TOP_KM)), 7.0);
    }

    #[test]
    fn fases_batem_com_formas_fechadas_literais() {
        // ν = 0 (Rayleigh): 3/(16π) = 0.05968310365946075.
        assert!(perto(phase_rayleigh(0.0), 0.059_683_103_659_460_75, 1e-15));
        // ν = 1 (forward): 3/(8π) = 0.1193662073189215.
        assert!(perto(phase_rayleigh(1.0), 0.119_366_207_318_921_5, 1e-15));
        // Cornette–Shanks com g = 0,8 e ν = 1: (1−g²)/(2+g²)³ → 0,36/(2,64³) · 3/(8π) · 2.
        let base: f64 = 1.0 + 0.64 - 1.6;
        let esperado = 3.0 / (8.0 * std::f64::consts::PI) * (1.0 - 0.64) * 2.0 / ((2.0 + 0.64) * base.powf(1.5));
        assert!(perto(phase_mie(1.0), esperado, esperado * 1e-6), "{} vs {esperado}", phase_mie(1.0));
    }

    #[test]
    fn uniforme_do_ceu_usa_a_direcao_do_sol_de_sky_params() {
        let mut settings = render_core::settings::RenderSettings::default();
        settings.atmosphere.time_of_day = 12.0;
        let sky = SkyParams::from_settings(&settings);
        let uniform = SkyUniform::new(
            1280,
            720,
            [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]],
            [1.0, 2.0, 3.0],
            &sky,
        );
        // 12 h em 21/03 no Equador (declinação −0,0659° ⇒ elevação 89,934°, azimute sul): x = 0, y = −0,0011506, z = 0,9999993.
        assert!(perto(f64::from(uniform.sun_dir[0]), 0.0, 1e-6));
        assert!(perto(f64::from(uniform.sun_dir[1]), -0.001_150_59, 1e-5));
        assert!(perto(f64::from(uniform.sun_dir[2]), 0.999_999_34, 1e-5));
        assert_eq!(uniform.sun_dir[3], 0.0);
        assert_eq!(uniform.screen, [1280.0, 720.0, 1.0 / 1280.0, 1.0 / 720.0]);
        assert_eq!(uniform.camera_pos, [1.0, 2.0, 3.0, 1.0]);
        assert!(perto(f64::from(uniform.geometry[0]), f64::from(SUN_RADIUS_DEG.to_radians()), 1e-9));
        assert_eq!(std::mem::size_of::<SkyUniform>(), 128);
    }
}
