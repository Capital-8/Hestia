// Constantes e geometria da atmosfera física da E6b (WGSL) — espelho de `gpu_params.rs` e de
// `bruneton_cpu.rs`. O teste de CPU `constantes_do_wgsl_batem_com_gpu_params` confere cada literal
// escalar. As funções aqui não tocam em binding nenhum: os shaders que as incluem declaram as
// texturas/buffers e as funções que dependem deles (`sample_transmittance`, disco solar).

const PI: f32 = 3.14159265358979;

// spec: SPEC-ATMOSFERA-V2 §2.1 — raio do planeta (km).
const R_BOTTOM_KM: f32 = 6360.0;
// spec: SPEC-ATMOSFERA-V2 §2.1 — raio do topo da atmosfera (km), 60 km de altitude.
const R_TOP_KM: f32 = 6420.0;
// spec: SPEC-ATMOSFERA-V2 §1.2 — altitude dos olhos usada no céu (km).
const EYE_ALTITUDE_KM: f32 = 0.05;
// spec: SPEC-ATMOSFERA-V2 §2.1 — espalhamento Rayleigh por canal (km⁻¹).
const BETA_R_R: f32 = 0.005802;
const BETA_R_G: f32 = 0.013558;
const BETA_R_B: f32 = 0.033100;
// spec: SPEC-ATMOSFERA-V2 §2.1 — escala de altura Rayleigh (km).
const H_RAYLEIGH_KM: f32 = 8.0;
// spec: SPEC-ATMOSFERA-V2 §2.1 — espalhamento Mie, cinza (km⁻¹).
const BETA_MIE_SCATTER_KM: f32 = 0.003996;
// spec: SPEC-ATMOSFERA-V2 §2.1 — extinção Mie = espalhamento + absorção, cinza (km⁻¹).
const BETA_MIE_EXTINCTION_KM: f32 = 0.004440;
// spec: SPEC-ATMOSFERA-V2 §2.1 — escala de altura Mie (km).
const H_MIE_KM: f32 = 1.2;
// spec: SPEC-ATMOSFERA-V2 §2.2 — anisotropia Mie (Cornette–Shanks).
const G_MIE: f32 = 0.8;
// spec: SPEC-ATMOSFERA-V2 §2.1 — absorção do ozônio no pico da tenda, por canal (km⁻¹).
const BETA_O_R: f32 = 0.000650;
const BETA_O_G: f32 = 0.001881;
const BETA_O_B: f32 = 0.000085;
// spec: SPEC-ATMOSFERA-V2 §2.1 — irradiância solar RGB relativa (`I_sol`).
const I_SOL_R: f32 = 1.474000;
const I_SOL_G: f32 = 1.850400;
const I_SOL_B: f32 = 1.911980;
// fonte: iluminância fotópica do sol no topo da atmosfera, ≈ 127 500 lx (ficha E6a; ASTM E490).
const SUN_TOA_ILLUMINANCE_LUX: f32 = 127500.0;
// ficha E6a §4 — raio angular do disco solar (graus).
const SUN_RADIUS_DEG: f32 = 0.2665;
// spec: SPEC-ATMOSFERA-V2 §2.1 — raio angular do sol usado no terminador (rad).
const SUN_RADIUS_TERMINATOR_RAD: f32 = 0.004675;
// spec: SPEC-ATMOSFERA-V2 §2.1 — limite inferior de μ_s da LUT de espalhamento.
const MU_S_MIN: f32 = -0.207912;
// spec: SPEC-ATMOSFERA-V2 §2.1 — albedo do solo (cinza).
const ALBEDO_SOLO: f32 = 0.1;

// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da LUT de transmitância (x = u_r, y = u_μ).
const TRANSMITTANCE_WIDTH: u32 = 256u;
const TRANSMITTANCE_HEIGHT: u32 = 64u;
// spec: SPEC-ATMOSFERA-V2 §3.1 — dimensões da irradiância (x = μ_s, y = altitude).
const IRRADIANCE_WIDTH: u32 = 64u;
const IRRADIANCE_HEIGHT: u32 = 16u;
// ficha E6b — tabela de espalhamento simples reduzida (μ_s × μ × ν) na altitude dos olhos.
const SCATTER_MU_S: u32 = 32u;
const SCATTER_MU: u32 = 16u;
const SCATTER_NU: u32 = 8u;
// ficha E6b — tabela 4D reduzida do múltiplo espalhamento (r × μ × μ_s × ν_p).
const MULT_R: u32 = 8u;
const MULT_MU: u32 = 12u;
const MULT_MU_S: u32 = 8u;
const MULT_NU: u32 = 4u;
// 8·12·8·4 (a soma é fixa para o teste de constantes conferir o literal).
const MULT_LEN: u32 = 3072u;
// 8·8.
const E_LEN: u32 = 64u;
// 8·12.
const TG_LEN: u32 = 96u;
// spec: SPEC-ATMOSFERA-V2 §2.1 — ordens de espalhamento somadas (Bruneton & Neyret 2008, §5).
const ORDERS_MAX: u32 = 4u;

// ficha E6b — passos da integração da transmitância na GPU (a referência usa 500).
const TRANSMITTANCE_STEPS: u32 = 256u;
// ficha E6a §3 — passos do espalhamento simples ao longo do raio de visão.
const SCATTER_STEPS: u32 = 400u;
// ficha E6b — passos do raio da ordem 1 e das ordens 2..=4 na grade reduzida.
const ORDER1_STEPS: u32 = 128u;
const ORDER_N_STEPS: u32 = 24u;
// ficha E6b — passos da transmitância até o solo na grade reduzida.
const TG_STEPS: u32 = 96u;
// ficha E6b — quadratura da esfera (ω') e do hemisfério superior do múltiplo.
const QUAD_THETA: u32 = 8u;
const QUAD_PHI: u32 = 4u;
const QUAD_E_MU: u32 = 8u;
const QUAD_E_PHI: u32 = 4u;
// ficha E6b — limite de μ nos nós (evita a singularidade de √(1−μ²) no zênite).
const MU_LIM: f32 = 0.9999999;

const BETA_RAYLEIGH: vec3<f32> = vec3<f32>(BETA_R_R, BETA_R_G, BETA_R_B);
const BETA_OZONE: vec3<f32> = vec3<f32>(BETA_O_R, BETA_O_G, BETA_O_B);
const SOLAR_IRRADIANCE: vec3<f32> = vec3<f32>(I_SOL_R, I_SOL_G, I_SOL_B);

fn luminance_709(rgb: vec3<f32>) -> f32 {
    return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
}

/// Iluminância do sol por canal (lx) no topo da atmosfera: `E_c = K · I_c`, `Y709(E) = 127 500`.
fn sun_illuminance() -> vec3<f32> {
    return SOLAR_IRRADIANCE * (SUN_TOA_ILLUMINANCE_LUX / luminance_709(SOLAR_IRRADIANCE));
}

/// Densidades relativas `(ρ_R, ρ_M, ρ_O)` na altitude `h_km` (§2.1).
fn densities(h_km: f32) -> vec3<f32> {
    let ozone = max(0.0, 1.0 - abs(h_km - 25.0) / 15.0);
    return vec3<f32>(exp(-h_km / H_RAYLEIGH_KM), exp(-h_km / H_MIE_KM), ozone);
}

/// Coeficiente de extinção por canal (km⁻¹) na altitude `h_km`.
fn extinction(h_km: f32) -> vec3<f32> {
    let rho = densities(h_km);
    return BETA_RAYLEIGH * rho.x + vec3<f32>(BETA_MIE_EXTINCTION_KM) * rho.y + BETA_OZONE * rho.z;
}

/// Fase de Rayleigh (sr⁻¹), §2.2.
fn phase_rayleigh(nu: f32) -> f32 {
    return 3.0 / (16.0 * PI) * (1.0 + nu * nu);
}

/// Fase de Cornette–Shanks para Mie (sr⁻¹), §2.2.
fn phase_mie(nu: f32) -> f32 {
    let g2 = G_MIE * G_MIE;
    let den = (2.0 + g2) * pow(max(1.0 + g2 - 2.0 * G_MIE * nu, 1e-9), 1.5);
    return 3.0 / (8.0 * PI) * (1.0 - g2) * (1.0 + nu * nu) / den;
}

/// Distância ao topo da atmosfera a partir de `r` na direção `mu`.
fn distance_to_top(r: f32, mu: f32) -> f32 {
    let disc = r * r * (mu * mu - 1.0) + R_TOP_KM * R_TOP_KM;
    return -r * mu + sqrt(max(disc, 0.0));
}

/// O raio atinge o solo? (`μ < μ_horizonte`, §2.3)
fn hits_ground(r: f32, mu: f32) -> bool {
    return mu < 0.0 && r * r * (1.0 - mu * mu) < R_BOTTOM_KM * R_BOTTOM_KM;
}

/// Distância ao solo a partir de `r` na direção `mu` (só quando `hits_ground`).
fn distance_to_ground(r: f32, mu: f32) -> f32 {
    let disc = r * r * (mu * mu - 1.0) + R_BOTTOM_KM * R_BOTTOM_KM;
    return -r * mu - sqrt(max(disc, 0.0));
}

/// Cosseno do horizonte (tangente ao solo) a partir de `r`: `μ_h = −√(1 − (R_b/r)²)`, §2.3.
fn horizon_mu(r: f32) -> f32 {
    let ratio = R_BOTTOM_KM / r;
    return -sqrt(max(0.0, 1.0 - ratio * ratio));
}

/// Meio texel da parametrização uv ↔ (r, μ), §3.2.
fn half_texel(u: f32, n: f32) -> f32 {
    return 0.5 / n + u * (1.0 - 1.0 / n);
}

/// Coordenadas uv (0..1) da transmitância para `(r, μ)`. Ver §3.2.
fn transmittance_uv(r_km: f32, mu: f32) -> vec2<f32> {
    let h_atm = sqrt(R_TOP_KM * R_TOP_KM - R_BOTTOM_KM * R_BOTTOM_KM);
    let rho = sqrt(max(0.0, r_km * r_km - R_BOTTOM_KM * R_BOTTOM_KM));
    let u_r = rho / h_atm;
    let d = distance_to_top(r_km, mu);
    let d_min = R_TOP_KM - r_km;
    let d_max = rho + h_atm;
    let u_mu = (d - d_min) / (d_max - d_min);
    return vec2<f32>(half_texel(u_r, f32(TRANSMITTANCE_WIDTH)), half_texel(u_mu, f32(TRANSMITTANCE_HEIGHT)));
}

// --- Grade 4D reduzida do múltiplo (mesma parametrização de `multiplo.rs`) ---------------------

/// Altitude do nó `i` (quadrática, 0..60 km).
fn multi_altitude_km(i: u32) -> f32 {
    let t = f32(i) / f32(MULT_R - 1u);
    return (R_TOP_KM - R_BOTTOM_KM) * t * t;
}

/// Fração do índice radial (quadrático em altitude) para `r` (km).
fn multi_fracao_r(r_km: f32) -> f32 {
    let h = clamp(r_km - R_BOTTOM_KM, 0.0, R_TOP_KM - R_BOTTOM_KM);
    return sqrt(h / (R_TOP_KM - R_BOTTOM_KM)) * f32(MULT_R - 1u);
}

fn multi_mu_no(i: u32) -> f32 {
    return clamp(-1.0 + 2.0 * f32(i) / f32(MULT_MU - 1u), -MU_LIM, MU_LIM);
}

fn multi_mu_s_no(i: u32) -> f32 {
    return -1.0 + 2.0 * f32(i) / f32(MULT_MU_S - 1u);
}

fn multi_nu_p_no(i: u32) -> f32 {
    return -1.0 + 2.0 * f32(i) / f32(MULT_NU - 1u);
}

fn fracao_linear(v: f32, n: u32) -> f32 {
    return (clamp(v, -1.0, 1.0) + 1.0) * 0.5 * f32(n - 1u);
}

/// Índice linear da tabela 4D `(r, μ, μ_s, ν_p)` (linha-maior, igual a `multiplo::idx4`).
fn multi_index(i_r: u32, i_mu: u32, i_ms: u32, i_nu: u32) -> u32 {
    return ((i_r * MULT_MU + i_mu) * MULT_MU_S + i_ms) * MULT_NU + i_nu;
}

/// Índice inferior e peso da interpolação linear na fração `f` de `n` nós.
fn lower_index(f: f32, n: u32) -> u32 {
    return min(u32(floor(f)), n - 2u);
}
