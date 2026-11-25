//! Referência em CPU das nuvens volumétricas (W14b).
//!
//! Mesma matemática do WGSL (`shaders/clouds.wgsl`), pura e determinística: ruído fBm com semente
//! fixa (sem tempo, sem `HashMap`, sem aleatoriedade), densidade §4.1–§4.2, marcha e iluminação
//! §4.3, cirros §4.4 e sombra de nuvem §2.6. É o oráculo dos testes literais e do teste de GPU
//! (ignorado fora da janela de qualidade).
//!
//! Unidades: mundo em metros (Z-up), densidade em m⁻¹, irradiância em lx (na ligação física) e
//! radiância em cd/m² linear. Desvios declarados em [`crate::clouds`]: laje horizontal local,
//! assets procedurais e `contrails` desligado.

use crate::clouds::{
    CIRRUS_EXTINCTION, CIRRUS_GAIN_HIGH, CIRRUS_GAIN_LOW, CIRRUS_HORIZON_EPS, CIRRUS_LIGHT_TAU, CIRRUS_NOISE_FREQ, CIRRUS_NOISE_HIGH, CIRRUS_NOISE_LOW,
    CIRRUS_NOISE_OFFSET_HIGH, CIRRUS_NOISE_OFFSET_LOW, CIRRUS_OCTAVES, CIRRUS_OFFSET_SCALE, CIRRUS_TEX_FREQ, CIRRUS_TEX_HIGH, CIRRUS_TEX_LOW,
    CIRRUS_THRESHOLD_HIGH, CIRRUS_THRESHOLD_LOW, CIRRUS_UV_SCALE, CLOUD_AMBIENT, CLOUD_AMBIENT_BASE, CLOUD_AMBIENT_BIAS, CLOUD_AMBIENT_GAIN,
    CLOUD_COVERAGE_EPSILON, CLOUD_COVERAGE_GAIN, CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_NOISE, CLOUD_DENSITY_BASE, CLOUD_HORIZON_FADE_SIN, CLOUD_LIGHT_STEPS,
    CLOUD_LIGHT_STEP_M, CLOUD_MARCH_STEPS, CLOUD_MAX_DISTANCE_M, CLOUD_MULTIPLE, CLOUD_MULTIPLE_TINT, CLOUD_NOISE_CONTRAST, CLOUD_NOISE_DOMAIN,
    CLOUD_NOISE_FREQ, CLOUD_NOISE_OCTAVES, CLOUD_PHASE_CHANNEL, CLOUD_PHASE_G_BACK, CLOUD_PHASE_G_FORWARD, CLOUD_PHASE_WEIGHT, CLOUD_POWDER_DENSITY,
    CLOUD_POWDER_TAU, CLOUD_SEED_CIRRUS, CLOUD_SEED_CIRRUS_TEX, CLOUD_SEED_NOISE, CLOUD_SEED_WEATHER_B, CLOUD_SEED_WEATHER_G, CLOUD_SEED_WEATHER_R,
    CLOUD_SHADOW_STEPS, CLOUD_SHADOW_STRENGTH, CLOUD_SUN_ATTENUATION, CLOUD_SUN_GAIN, CLOUD_TRANSMITTANCE_EARLY, CLOUD_WEATHER_FREQ, CLOUD_WEATHER_OCTAVES,
    CLOUD_WEATHER_SCALE, CLOUD_WIND_SPEED_MAX,
};
use crate::SkyParams;
use render_core::settings::RenderSettings;

/// Parâmetros das nuvens (§4.1–§4.5 e `SCHEMAS §1`).
///
/// `offset`/`wind_offset` são deslocamentos no plano **horizontal** (x, y no mundo Z-up); os nomes
/// `offset_x`/`offset_z` do contrato vêm da convenção Y-up do Enscape.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CloudsParams {
    /// Base da laje (m).
    pub base_height: f32,
    /// Espessura da laje (m).
    pub thickness: f32,
    /// Limiar de cobertura: 0 = sem nuvem, 1 = teto cheio (§4.1).
    pub density: f32,
    /// Mistura entre as duas coberturas do weather (§4.1).
    pub variety: f32,
    /// Limiar dos cirros: 0 = sem cirros (§4.4).
    pub cirrus: f32,
    /// Nº de "aviões" dos contrails (§4.5); desligado nesta frente.
    pub contrails: u32,
    /// Deslocamento horizontal fixo do weather (m).
    pub offset: [f32; 2],
    /// Deslocamento horizontal do domínio de ruído pelo vento (m).
    pub wind_offset: [f32; 2],
}

impl Default for CloudsParams {
    fn default() -> Self {
        Self {
            base_height: 1200.0,
            thickness: 800.0,
            density: 0.4,
            variety: 0.5,
            cirrus: 0.3,
            contrails: 0,
            offset: [0.0, 0.0],
            wind_offset: [0.0, 0.0],
        }
    }
}

impl CloudsParams {
    /// Deriva os parâmetros do contrato; `time_seconds` desloca o domínio pelo vento (determinístico).
    #[must_use]
    pub fn from_settings(settings: &RenderSettings, time_seconds: f32) -> Self {
        let clouds = &settings.atmosphere.clouds;
        let wind = &settings.atmosphere.wind;
        let angle = (wind.direction as f32).to_radians();
        let speed = CLOUD_WIND_SPEED_MAX * (wind.strength as f32) * time_seconds;
        Self {
            base_height: clouds.base_height as f32,
            thickness: clouds.thickness as f32,
            density: clouds.density as f32,
            variety: clouds.variety as f32,
            cirrus: clouds.cirrus as f32,
            contrails: clouds.contrails,
            offset: [clouds.offset_x as f32, clouds.offset_z as f32],
            wind_offset: [angle.cos() * speed, angle.sin() * speed],
        }
    }
}

/// Iluminação que chega às nuvens (§4.3): sol direto e ambiente do céu, ambos em lx na ligação.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CloudLighting {
    /// Direção do sol normalizada (mundo, Z-up; aponta para o sol).
    pub sun_direction: [f32; 3],
    /// Irradiância solar que chega à nuvem por canal (já atenuada pela atmosfera).
    pub sun_irradiance: [f32; 3],
    /// Irradiância difusa do céu nas nuvens por canal.
    pub sky_irradiance: [f32; 3],
}

impl CloudLighting {
    /// Iluminação física da camada: sol direto + ambiente da LUT de irradiância, ambos de
    /// `bruneton_cpu`/`multiplo` na altitude do meio da laje. O sol baixo escurece e avermelha
    /// sozinho, pela transmitância espectral da atmosfera (`SPEC-ATMOSFERA-V2 §2.3`).
    #[must_use]
    pub fn from_settings(settings: &RenderSettings) -> Self {
        let sky = SkyParams::from_settings(settings);
        let sun = normalize3(sky.sun_direction);
        let clouds = &settings.atmosphere.clouds;
        let altitude_km = (clouds.base_height + 0.5 * clouds.thickness) / 1000.0;
        let mu_s = f64::from(sun[2]);
        let intensity = settings.atmosphere.sun.intensity;
        let direct = crate::bruneton_cpu::direct_irradiance(altitude_km, mu_s);
        let diffuse = crate::multiplo::irradiancia_indireta(altitude_km, mu_s);
        Self {
            sun_direction: sun,
            sun_irradiance: direct.map(|value| (value * intensity) as f32),
            sky_irradiance: diffuse.map(|value| value as f32),
        }
    }
}

/// Resultado da marcha de um raio: radiância (cd/m² linear) e transmitância (0..1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RayResult {
    /// Radiância das nuvens (RGB, cd/m² linear).
    pub radiance: [f32; 3],
    /// Transmitância restante: `céu · transmittance + radiance` compõe o pixel.
    pub transmittance: f32,
}

// ---------------------------------------------------------------------------------------------
// Ruído procedural determinístico (o mesmo algoritmo no WGSL)
// ---------------------------------------------------------------------------------------------

pub(crate) fn hash_u32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

/// Hash de célula em `[0, 1)`; `x`, `y`, `z` são os índices inteiros (negativos incluídos).
pub(crate) fn hash_unit(x: i32, y: i32, z: i32, seed: u32) -> f32 {
    let value =
        (x as u32).wrapping_mul(0x9e37_79b1) ^ (y as u32).wrapping_mul(0x85eb_ca77) ^ (z as u32).wrapping_mul(0xc2b2_ae3d) ^ seed.wrapping_mul(0x27d4_eb2f);
    (hash_u32(value) as f32) * (1.0 / 4_294_967_296.0)
}

/// Jitter em `[0, 1)` a partir de uma semente inteira (sem tempo).
#[must_use]
pub fn hash01(seed: u32) -> f32 {
    (hash_u32(seed) as f32) * (1.0 / 4_294_967_296.0)
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

fn smooth_ramp(t: f32) -> f32 {
    t * t * (3.0 - 2.0 * t)
}

/// Contraste do surrogate procedural (ver `CLOUD_NOISE_CONTRAST`).
fn contrast(n: f32) -> f32 {
    (0.5 + (n - 0.5) * CLOUD_NOISE_CONTRAST).clamp(0.0, 1.0)
}

/// `smoothstep` definido também com bordas invertidas (`high < low`), como o perfil §4.2 exige.
fn smooth01(low: f32, high: f32, x: f32) -> f32 {
    let delta = high - low;
    if delta.abs() < 1e-6 {
        return if x >= low { 1.0 } else { 0.0 };
    }
    smooth_ramp(((x - low) / delta).clamp(0.0, 1.0))
}

fn noise2(p: [f32; 2], seed: u32) -> f32 {
    let ix = p[0].floor();
    let iy = p[1].floor();
    let f = [p[0] - ix, p[1] - iy];
    let w = [smooth_ramp(f[0]), smooth_ramp(f[1])];
    let (i, j) = (ix as i32, iy as i32);
    let c00 = hash_unit(i, j, 0, seed);
    let c10 = hash_unit(i + 1, j, 0, seed);
    let c01 = hash_unit(i, j + 1, 0, seed);
    let c11 = hash_unit(i + 1, j + 1, 0, seed);
    lerp(lerp(c00, c10, w[0]), lerp(c01, c11, w[0]), w[1])
}

fn noise3(p: [f32; 3], seed: u32) -> f32 {
    let ix = p[0].floor();
    let iy = p[1].floor();
    let iz = p[2].floor();
    let f = [p[0] - ix, p[1] - iy, p[2] - iz];
    let w = [smooth_ramp(f[0]), smooth_ramp(f[1]), smooth_ramp(f[2])];
    let (i, j, k) = (ix as i32, iy as i32, iz as i32);
    let x00 = lerp(hash_unit(i, j, k, seed), hash_unit(i + 1, j, k, seed), w[0]);
    let x10 = lerp(hash_unit(i, j + 1, k, seed), hash_unit(i + 1, j + 1, k, seed), w[0]);
    let x01 = lerp(hash_unit(i, j, k + 1, seed), hash_unit(i + 1, j, k + 1, seed), w[0]);
    let x11 = lerp(hash_unit(i, j + 1, k + 1, seed), hash_unit(i + 1, j + 1, k + 1, seed), w[0]);
    lerp(lerp(x00, x10, w[1]), lerp(x01, x11, w[1]), w[2])
}

fn fbm2(p: [f32; 2], seed: u32, octaves: u32) -> f32 {
    let mut q = p;
    let mut amp = 0.5;
    let mut sum = 0.0;
    let mut norm = 0.0;
    for octave in 0..octaves {
        sum += amp * noise2(q, seed.wrapping_add(octave.wrapping_mul(1013)));
        norm += amp;
        q = [q[0] * 2.0 + 17.0, q[1] * 2.0 + 31.0];
        amp *= 0.5;
    }
    if norm > 0.0 {
        sum / norm
    } else {
        0.0
    }
}

fn fbm3(p: [f32; 3], seed: u32, octaves: u32) -> f32 {
    let mut q = p;
    let mut amp = 0.5;
    let mut sum = 0.0;
    let mut norm = 0.0;
    for octave in 0..octaves {
        sum += amp * noise3(q, seed.wrapping_add(octave.wrapping_mul(1013)));
        norm += amp;
        q = [q[0] * 2.0 + 17.0, q[1] * 2.0 + 31.0, q[2] * 2.0 + 47.0];
        amp *= 0.5;
    }
    if norm > 0.0 {
        sum / norm
    } else {
        0.0
    }
}

/// Normaliza um vetor; vetor nulo cai em +Z (mesma convenção de `SkyParams`).
#[must_use]
pub fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if len > 1e-20 {
        [v[0] / len, v[1] / len, v[2] / len]
    } else {
        [0.0, 0.0, 1.0]
    }
}

/// Surrogate procedural do `weather` 512² (§4.1): `(tipo, cobertura G, cobertura B)` em `[0,1]`.
#[must_use]
pub fn weather(p: [f32; 3], offset: [f32; 2]) -> [f32; 3] {
    let uv = ((p[0] + offset[0]) * CLOUD_WEATHER_SCALE, (p[1] + offset[1]) * CLOUD_WEATHER_SCALE);
    let sample = [uv.0 * CLOUD_WEATHER_FREQ, uv.1 * CLOUD_WEATHER_FREQ];
    [
        contrast(fbm2(sample, CLOUD_SEED_WEATHER_R, CLOUD_WEATHER_OCTAVES)),
        contrast(fbm2(sample, CLOUD_SEED_WEATHER_G, CLOUD_WEATHER_OCTAVES)),
        contrast(fbm2(sample, CLOUD_SEED_WEATHER_B, CLOUD_WEATHER_OCTAVES)),
    ]
}

// ---------------------------------------------------------------------------------------------
// Densidade e perfil vertical (§4.1–§4.2)
// ---------------------------------------------------------------------------------------------

/// Perfil vertical por "tipo" (§4.2): `smoothstep(a.xy, h) · smoothstep(a.zw, h)`.
#[must_use]
pub fn vertical_profile(h: f32, kind: f32) -> f32 {
    let r = kind.clamp(0.0, 1.0);
    let low = [0.0, 0.06, 0.13, 0.08];
    let mid = [0.0, 0.2, 0.7, 0.4];
    let high = [0.1, 0.4, 1.0, 0.8];
    let first = (2.0 * r).min(1.0);
    let second = (2.0 * r - 1.0).max(0.0);
    let a = [0, 1, 2, 3].map(|i| lerp(lerp(low[i], mid[i], first), high[i], second));
    smooth01(a[0], a[1], h) * smooth01(a[2], a[3], h)
}

/// Densidade da nuvem em `p` (mundo, metros), em m⁻¹ (§4.1). Fora da laje ou sob o limiar: 0.
#[must_use]
pub fn density_at(p: [f32; 3], params: &CloudsParams) -> f32 {
    if params.thickness <= 0.0 {
        return 0.0;
    }
    let h = (p[2] - params.base_height) / params.thickness;
    if !(0.0..1.0).contains(&h) {
        return 0.0;
    }
    let w = weather(p, params.offset);
    let mut cov = lerp(w[2], w[1], params.variety);
    // O remap de §4.1 só é definido com limiar ≤ 1; o contrato diz 0 = sem nuvem e 1 = teto cheio,
    // então o limiar satura em 1 (densidade < 0,5 deixaria o denominador negativo).
    let threshold = (1.0 - params.density + 0.5 * h).clamp(0.0, 1.0);
    cov = ((cov - threshold) / (CLOUD_COVERAGE_EPSILON - threshold)).clamp(0.0, 1.0);
    cov *= vertical_profile(h, w[0]);
    if cov < CLOUD_COVERAGE_MIN {
        return 0.0;
    }
    let domain = params.thickness * CLOUD_NOISE_DOMAIN;
    let q = [
        (p[0] / domain + params.wind_offset[0]) * CLOUD_NOISE_FREQ,
        (p[1] / domain + params.wind_offset[1]) * CLOUD_NOISE_FREQ,
        (p[2] / domain) * CLOUD_NOISE_FREQ,
    ];
    let n = 1.0 - fbm3(q, CLOUD_SEED_NOISE, CLOUD_NOISE_OCTAVES);
    let ratio = ((cov - CLOUD_COVERAGE_NOISE * n) / (1.0 - CLOUD_COVERAGE_NOISE * n)).clamp(0.0, 1.0);
    CLOUD_DENSITY_BASE * lerp((1.0 - 2.0 * w[0]).max(0.0), 1.0, h) * (CLOUD_COVERAGE_GAIN * ratio).powf(1.0 - h)
}

// ---------------------------------------------------------------------------------------------
// Iluminação (§2.2, §2.5, §4.3)
// ---------------------------------------------------------------------------------------------

fn hg(mu: f32, g: f32) -> f32 {
    let g2 = g * g;
    let denom = (1.0 + g2 - 2.0 * g * mu).max(1e-4).powf(1.5);
    (1.0 - g2) / (4.0 * std::f32::consts::PI * denom)
}

/// Fase HG dual-lobe cromática (§2.2): `g = (−0,2; 0,8)`, peso 0,7 e μ por canal (1; 0,9; 0,81).
#[must_use]
pub fn phase_cloud(mu: f32) -> [f32; 3] {
    let back = CLOUD_PHASE_G_BACK;
    let forward = CLOUD_PHASE_G_FORWARD;
    let weight = CLOUD_PHASE_WEIGHT;
    CLOUD_PHASE_CHANNEL.map(|scale| lerp(hg(mu * scale, back), hg(mu * scale, forward), weight))
}

/// Atenuação da luz do sol pela nuvem: `exp(−τ·(0,8; 0,1; 0,002)) · (2; 0,8; 0,4)` (§2.5).
#[must_use]
pub fn sun_attenuation(tau: f32) -> [f32; 3] {
    [0, 1, 2].map(|c| (-tau * CLOUD_SUN_ATTENUATION[c]).exp() * CLOUD_SUN_GAIN[c])
}

/// Powder (§2.5): escurece a borda fina e satura com `τ·0,2`.
#[must_use]
pub fn powder(density: f32, tau: f32) -> f32 {
    let edge = 0.5 + 0.5 * (1.0 - 2.0 * (-CLOUD_POWDER_DENSITY * density).exp()).clamp(0.0, 1.0);
    lerp(edge, 1.0, (tau * CLOUD_POWDER_TAU).clamp(0.0, 1.0))
}

/// Intervalo `[t0, t1]` em que o raio cruza a laje horizontal `[base, top]` (metros), limitado a
/// `max_distance` — a marcha não anda quilômetros no rasante (W25a).
#[must_use]
pub fn slab_interval(origin: [f32; 3], dir: [f32; 3], base: f32, top: f32, max_distance: f32) -> Option<(f32, f32)> {
    if dir[2].abs() < 1e-6 || top <= base || max_distance <= 0.0 {
        return None;
    }
    let ta = (base - origin[2]) / dir[2];
    let tb = (top - origin[2]) / dir[2];
    let (t0, t1) = if ta <= tb { (ta, tb) } else { (tb, ta) };
    let t0 = t0.max(0.0);
    let t1 = t1.min(max_distance);
    if t1 > t0 {
        Some((t0, t1))
    } else {
        None
    }
}

/// Fade do horizonte: `smoothstep(0, sin 3°, dir.z)` (W25a).
#[must_use]
pub fn horizon_fade(dir: [f32; 3]) -> f32 {
    let t = (dir[2] / CLOUD_HORIZON_FADE_SIN).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Profundidade óptica até o sol a partir de `p`: `Σ ρ(p + k·30 m·sun)·30` (§4.3).
#[must_use]
pub fn light_tau(p: [f32; 3], params: &CloudsParams, sun: [f32; 3]) -> f32 {
    if sun[2] <= 0.0 {
        return 0.0;
    }
    let mut tau = 0.0;
    let mut q = p;
    for _ in 0..CLOUD_LIGHT_STEPS {
        tau += density_at(q, params) * CLOUD_LIGHT_STEP_M;
        q = [
            q[0] + sun[0] * CLOUD_LIGHT_STEP_M,
            q[1] + sun[1] * CLOUD_LIGHT_STEP_M,
            q[2] + sun[2] * CLOUD_LIGHT_STEP_M,
        ];
    }
    tau
}

// ---------------------------------------------------------------------------------------------
// Cirros (§4.4)
// ---------------------------------------------------------------------------------------------

/// Profundidade óptica dos cirros na direção `dir`: duas camadas 2D projetadas no plano distante.
#[must_use]
pub fn cirrus_optical_depth(dir: [f32; 3], params: &CloudsParams) -> f32 {
    let amount = params.cirrus;
    if amount <= 0.0 {
        return 0.0;
    }
    let offset = [params.offset[0] * CIRRUS_OFFSET_SCALE, params.offset[1] * CIRRUS_OFFSET_SCALE];
    let denom = dir[2].abs() + CIRRUS_HORIZON_EPS;
    let uv = [dir[0] * CIRRUS_UV_SCALE / denom + offset[0], dir[1] * CIRRUS_UV_SCALE / denom + offset[1]];
    let noise_low = [
        (uv[0] + CIRRUS_NOISE_OFFSET_LOW * offset[0]) * CIRRUS_NOISE_LOW * CIRRUS_NOISE_FREQ,
        (uv[1] + CIRRUS_NOISE_OFFSET_LOW * offset[1]) * CIRRUS_NOISE_LOW * CIRRUS_NOISE_FREQ,
    ];
    let noise_high = [
        (uv[0] + CIRRUS_NOISE_OFFSET_HIGH * offset[0]) * CIRRUS_NOISE_HIGH * CIRRUS_NOISE_FREQ,
        (uv[1] + CIRRUS_NOISE_OFFSET_HIGH * offset[1]) * CIRRUS_NOISE_HIGH * CIRRUS_NOISE_FREQ,
    ];
    let n_low = contrast(fbm2(noise_low, CLOUD_SEED_CIRRUS, CIRRUS_OCTAVES));
    let n_high = contrast(fbm2(noise_high, CLOUD_SEED_CIRRUS, CIRRUS_OCTAVES));
    let m_low = ((n_low - 1.0 + CIRRUS_THRESHOLD_LOW * amount) / amount).clamp(0.0, 1.0);
    let m_high = ((n_high - 1.0 + CIRRUS_THRESHOLD_HIGH * amount) / amount).clamp(0.0, 1.0);
    let tex_low = fbm2(
        [uv[0] * CIRRUS_TEX_LOW * CIRRUS_TEX_FREQ, uv[1] * CIRRUS_TEX_LOW * CIRRUS_TEX_FREQ],
        CLOUD_SEED_CIRRUS_TEX,
        CIRRUS_OCTAVES,
    );
    let tex_high = fbm2(
        [uv[0] * CIRRUS_TEX_HIGH * CIRRUS_TEX_FREQ, uv[1] * CIRRUS_TEX_HIGH * CIRRUS_TEX_FREQ],
        CLOUD_SEED_CIRRUS_TEX,
        CIRRUS_OCTAVES,
    );
    CIRRUS_GAIN_LOW * smooth_ramp(m_low) * tex_low + CIRRUS_GAIN_HIGH * smooth_ramp(m_high) * tex_high
}

/// Radiância/transmitância dos cirros (camada fina iluminada, §4.4).
fn cirrus_result(dir: [f32; 3], params: &CloudsParams, lighting: &CloudLighting) -> RayResult {
    let tau = cirrus_optical_depth(dir, params);
    if tau <= 0.0 {
        return RayResult {
            radiance: [0.0; 3],
            transmittance: 1.0,
        };
    }
    let sun = normalize3(lighting.sun_direction);
    let phase = phase_cloud(dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2]);
    let transmitted = sun_attenuation(CIRRUS_LIGHT_TAU);
    let source = [0, 1, 2].map(|c| transmitted[c] * phase[c] * lighting.sun_irradiance[c] + CLOUD_AMBIENT * lighting.sky_irradiance[c]);
    RayResult {
        radiance: source.map(|value| value * tau),
        transmittance: (-tau * CIRRUS_EXTINCTION).exp(),
    }
}

// ---------------------------------------------------------------------------------------------
// Marcha principal (§4.3) e sombra de nuvem (§2.6)
// ---------------------------------------------------------------------------------------------

/// Marcha de um raio pelas nuvens + cirros. `seed` fixa o jitter (determinismo explícito).
///
/// `eye`/`dir` em metros e Z-up; o resultado compõe `céu · transmittance + radiance`.
#[must_use]
pub fn march(eye: [f32; 3], dir: [f32; 3], params: &CloudsParams, lighting: &CloudLighting, seed: u32) -> RayResult {
    let dir = normalize3(dir);
    let sun = normalize3(lighting.sun_direction);
    let mut out = RayResult {
        radiance: [0.0; 3],
        transmittance: 1.0,
    };
    if params.thickness > 0.0 {
        let base = params.base_height;
        let top = base + params.thickness;
        if let Some((t0, t1)) = slab_interval(eye, dir, base, top, CLOUD_MAX_DISTANCE_M) {
            let step = (t1 - t0) / CLOUD_MARCH_STEPS as f32;
            let jitter = hash01(seed);
            let phase = phase_cloud(dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2]);
            let mut index = 0;
            while index < CLOUD_MARCH_STEPS {
                let t = t0 + (index as f32 + jitter) * step;
                if t >= t1 {
                    break;
                }
                let p = [eye[0] + dir[0] * t, eye[1] + dir[1] * t, eye[2] + dir[2] * t];
                let rho = density_at(p, params);
                if rho > 0.0 {
                    let h = (p[2] - base) / params.thickness;
                    let tau = light_tau(p, params, sun);
                    let extinction = (-rho * step).exp();
                    let transmitted = sun_attenuation(tau);
                    let powder = powder(rho, tau);
                    let height = CLOUD_AMBIENT_BASE + CLOUD_AMBIENT_GAIN * (h - CLOUD_AMBIENT_BIAS).max(0.0);
                    let source = [0, 1, 2].map(|c| {
                        transmitted[c] * powder * lighting.sun_irradiance[c] * phase[c]
                            + CLOUD_AMBIENT * lighting.sky_irradiance[c] * height
                            + CLOUD_MULTIPLE * CLOUD_MULTIPLE_TINT[c] * lighting.sun_irradiance[c] * height
                    });
                    let weight = 1.0 - extinction;
                    let transmittance = out.transmittance;
                    for (accumulated, value) in out.radiance.iter_mut().zip(source) {
                        *accumulated += transmittance * value * weight;
                    }
                    out.transmittance *= extinction;
                }
                if out.transmittance < CLOUD_TRANSMITTANCE_EARLY {
                    break;
                }
                index += 1;
            }
        }
    }
    let cirrus = cirrus_result(dir, params, lighting);
    for (channel, value) in out.radiance.iter_mut().zip(cirrus.radiance) {
        *channel += out.transmittance * value;
    }
    out.transmittance *= cirrus.transmittance;
    // W25a: no rasante a nuvem se dissolve no céu (transmitância → 1, radiância → 0).
    let fade = horizon_fade(dir);
    for channel in &mut out.radiance {
        *channel *= fade;
    }
    out.transmittance = 1.0 + (out.transmittance - 1.0) * fade;
    out
}

/// Sombra de nuvem no chão em `point`: transmitância do sol pela laje, em `[0, 1]` (§2.6).
///
/// Sem nuvem (ou sol abaixo do horizonte) devolve exatamente `1.0`.
#[must_use]
pub fn cloud_shadow_at(point: [f32; 3], params: &CloudsParams, lighting: &CloudLighting) -> f32 {
    let sun = normalize3(lighting.sun_direction);
    if sun[2] <= 0.0 || params.thickness <= 0.0 {
        return 1.0;
    }
    let base = params.base_height;
    let top = base + params.thickness;
    let Some((t0, t1)) = slab_interval(point, sun, base, top, CLOUD_MAX_DISTANCE_M) else {
        return 1.0;
    };
    let step = (t1 - t0) / CLOUD_SHADOW_STEPS as f32;
    let mut tau = 0.0;
    for index in 0..CLOUD_SHADOW_STEPS {
        let t = t0 + (index as f32 + 0.5) * step;
        let p = [point[0] + sun[0] * t, point[1] + sun[1] * t, point[2] + sun[2] * t];
        tau += density_at(p, params) * step;
    }
    (-tau * CLOUD_SHADOW_STRENGTH).exp().clamp(0.0, 1.0)
}

/// Hash FNV-1a dos bits do resultado (teste de determinismo).
#[must_use]
pub fn hash_result(result: &RayResult) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for value in result.radiance {
        for byte in value.to_bits().to_le_bytes() {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    }
    for byte in result.transmittance.to_bits().to_le_bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(density: f32) -> CloudsParams {
        CloudsParams {
            base_height: 1200.0,
            thickness: 800.0,
            density,
            variety: 0.5,
            cirrus: 0.0,
            contrails: 0,
            offset: [0.0, 0.0],
            wind_offset: [0.0, 0.0],
        }
    }

    fn lighting() -> CloudLighting {
        CloudLighting {
            sun_direction: [0.0, 0.0, 1.0],
            sun_irradiance: [150.0, 180.0, 210.0],
            sky_irradiance: [20.0, 30.0, 50.0],
        }
    }

    fn luminance(rgb: [f32; 3]) -> f32 {
        0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    }

    #[test]
    fn densidade_zero_da_transmitancia_um_e_radiancia_zero() {
        let result = march([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], &params(0.0), &lighting(), 7);
        assert_eq!(result.transmittance, 1.0);
        assert_eq!(result.radiance, [0.0, 0.0, 0.0]);
    }

    #[test]
    fn perfil_vertical_zero_fora_da_camada_base_espessura() {
        let clouds = params(0.8);
        assert_eq!(density_at([0.0, 0.0, 1199.0], &clouds), 0.0);
        assert_eq!(density_at([0.0, 0.0, 2000.0], &clouds), 0.0);
        assert_eq!(vertical_profile(-0.01, 0.5), 0.0);
        assert_eq!(vertical_profile(1.5, 0.5), 0.0);
    }

    #[test]
    fn transmitancia_cai_com_a_densidade() {
        let eye = [0.0, 0.0, 0.0];
        let dir = normalize3([0.35, 0.15, 1.0]);
        let mut previous = 1.0f32;
        let mut quedas = 0;
        for step in 0..=10 {
            let result = march(eye, dir, &params(step as f32 / 10.0), &lighting(), 7);
            assert!((0.0..=1.0).contains(&result.transmittance), "transmitância {}", result.transmittance);
            assert!(
                result.transmittance <= previous + 1e-6,
                "densidade {} subiu a transmitância",
                step as f32 / 10.0
            );
            if result.transmittance < previous - 1e-4 {
                quedas += 1;
            }
            previous = result.transmittance;
        }
        assert!(quedas > 0, "nenhuma densidade reduziu a transmitância");
    }

    #[test]
    fn sombra_de_nuvem_fica_entre_zero_e_um_e_vale_um_sem_nuvem() {
        let sun = normalize3([0.3, 0.2, 0.9]);
        let mut iluminacao = lighting();
        iluminacao.sun_direction = sun;
        assert_eq!(cloud_shadow_at([0.0, 0.0, 0.0], &params(0.0), &iluminacao), 1.0);
        let clouds = params(1.0);
        let mut algum_escuro = false;
        for i in -3..=3 {
            for j in -3..=3 {
                let shadow = cloud_shadow_at([i as f32 * 250.0, j as f32 * 250.0, 0.0], &clouds, &iluminacao);
                assert!((0.0..=1.0).contains(&shadow), "sombra {shadow}");
                algum_escuro |= shadow < 0.999;
            }
        }
        assert!(algum_escuro, "nenhum ponto ficou na sombra com densidade 1");
    }

    /// Primeira direção de uma lista fixa cujo raio atravessa nuvem (transmitância < 0,9): com as manchas de
    /// ~1,8 km do `weather` um raio qualquer pode passar entre nuvens, e os testes precisam de um que acerte.
    fn direcao_com_nuvem(eye: [f32; 3], clouds: &CloudsParams) -> [f32; 3] {
        for x in -8..=8 {
            for y in -8..=8 {
                let dir = normalize3([x as f32 * 0.25, y as f32 * 0.25, 1.0]);
                if march(eye, dir, clouds, &lighting(), 7).transmittance < 0.9 {
                    return dir;
                }
            }
        }
        panic!("nenhuma direção da lista atravessa nuvem");
    }

    #[test]
    fn tres_execucoes_do_mesmo_caso_dao_o_mesmo_hash() {
        let eye = [10.0, -20.0, 5.0];
        let clouds = params(0.6);
        let dir = direcao_com_nuvem(eye, &clouds);
        let hashes = [0, 1, 2].map(|_| hash_result(&march(eye, dir, &clouds, &lighting(), 42)));
        assert_eq!(hashes[0], hashes[1]);
        assert_eq!(hashes[1], hashes[2]);
        assert_ne!(hashes[0], 0);
        // Outra semente muda o jitter e, com ele, o resultado (nada de estado escondido).
        assert_ne!(hashes[0], hash_result(&march(eye, dir, &clouds, &lighting(), 43)));
    }

    #[test]
    fn sol_baixo_escurece_e_avermelha_conforme_a_spec() {
        let mut alto = RenderSettings::default();
        alto.atmosphere.time_of_day = 12.0;
        let mut baixo = RenderSettings::default();
        baixo.atmosphere.time_of_day = 17.25;
        let alto = CloudLighting::from_settings(&alto);
        let baixo = CloudLighting::from_settings(&baixo);
        assert!(luminance(baixo.sun_irradiance) < luminance(alto.sun_irradiance), "sol baixo não escureceu");
        let vermelho_azul = |rgb: [f32; 3]| rgb[0] / rgb[2].max(1e-6);
        assert!(
            vermelho_azul(baixo.sun_irradiance) > vermelho_azul(alto.sun_irradiance),
            "sol baixo não avermelhou: {:?} vs {:?}",
            baixo.sun_irradiance,
            alto.sun_irradiance
        );
    }

    #[test]
    fn fase_dual_lobe_bate_com_os_literais_da_spec() {
        // Fase neutra (2026-11-25): os três canais iguais ao valor do canal R da spec em μ = 1.
        let phase = phase_cloud(1.0);
        for channel in phase {
            assert!((channel - 2.519_953).abs() < 1e-4, "fase {phase:?}");
        }
    }

    #[test]
    fn atenuacao_pela_nuvem_bate_com_a_spec() {
        // Atenuação neutra (2026-11-25): exp(−0,1·τ) igual nos três canais; exp(−0,1) = 0,904 837 4.
        assert_eq!(sun_attenuation(0.0), [1.0, 1.0, 1.0]);
        for channel in sun_attenuation(1.0) {
            assert!((channel - 0.904_837_4).abs() < 1e-6, "{channel}");
        }
    }

    /// W25a: abaixo de ~3° a nuvem se dissolve no céu (fade) e acima de 20 km de caminho não há
    /// mais marcha. Literais de §4.3 e do fade `smoothstep(0, sin 3°, dir.z)`.
    #[test]
    fn horizonte_esmaece_e_a_distancia_da_marcha_termina_em_vinte_km() {
        let clouds = params(0.8);
        let horizontal = march([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], &clouds, &lighting(), 7);
        assert_eq!(horizontal.transmittance, 1.0);
        assert_eq!(horizontal.radiance, [0.0, 0.0, 0.0]);
        // 2,87°: t0 = 1200/0,05 = 24 000 m > 20 000 m — nenhuma amostra.
        let rasante = march([0.0, 0.0, 0.0], normalize3([1.0, 0.0, 0.05]), &clouds, &lighting(), 7);
        assert_eq!(rasante.transmittance, 1.0);
        assert_eq!(horizon_fade([0.0, 0.0, 0.0]), 0.0);
        assert!((horizon_fade([0.0, 0.0, 0.026_167_98]) - 0.5).abs() < 1e-6);
        assert_eq!(horizon_fade([0.0, 0.0, 1.0]), 1.0);
    }

    /// Noite: o sol abaixo do horizonte zera a irradiância direta e a nuvem não brilha.
    #[test]
    fn noite_escurece_as_nuvens() {
        let mut noon_settings = RenderSettings::default();
        noon_settings.atmosphere.time_of_day = 12.0;
        let mut night_settings = RenderSettings::default();
        night_settings.atmosphere.time_of_day = 0.0;
        let noon = CloudLighting::from_settings(&noon_settings);
        let night = CloudLighting::from_settings(&night_settings);
        assert_eq!(luminance(night.sun_irradiance), 0.0, "sol da noite precisa zerar a direta");
        assert!(luminance(night.sun_irradiance) < luminance(noon.sun_irradiance));
        let dir = direcao_com_nuvem([0.0, 0.0, 0.0], &params(0.6));
        let day = march([0.0, 0.0, 0.0], dir, &params(0.6), &noon, 7);
        let dark = march([0.0, 0.0, 0.0], dir, &params(0.6), &night, 7);
        assert!(luminance(dark.radiance) < luminance(day.radiance) * 0.01, "nuvem brilhou à noite");
    }

    #[test]
    fn cirros_desligados_nao_contribuem() {
        let zero = params(0.4);
        assert_eq!(cirrus_optical_depth([0.0, 0.0, 1.0], &zero), 0.0);
        let mut com = zero;
        com.cirrus = 0.5;
        let mut algum = false;
        for (x, y) in [(0.4, 0.2), (-0.3, 0.5), (0.1, -0.6), (0.7, 0.1)] {
            let tau = cirrus_optical_depth(normalize3([x, y, 0.8]), &com);
            assert!((0.0..=1.8).contains(&tau), "τ dos cirros {tau}");
            algum |= tau > 0.0;
        }
        assert!(algum, "nenhuma direção teve cirro com amount 0,5");
        let result = march([0.0, 0.0, 0.0], normalize3([0.4, 0.2, 0.8]), &com, &lighting(), 7);
        assert!(result.transmittance <= 1.0);
    }
}
