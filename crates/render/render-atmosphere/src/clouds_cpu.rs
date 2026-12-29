//! Referência em CPU das nuvens volumétricas (W14b; densidade Nubis na W28-N3).
//!
//! Mesma matemática do WGSL (`shaders/clouds.wgsl`), pura e determinística: mapa de clima 2D com
//! semente fixa (sem tempo, sem `HashMap`, sem aleatoriedade), perfil vertical por tipo (estrato,
//! cúmulo, cúmulo-nimbo), forma pelo volume Perlin-Worley 128³, erosão pelo detalhe 32³ com curl,
//! marcha e iluminação §4.3, cirros §4.4 e sombra de nuvem §2.6. É o oráculo dos testes literais e
//! do teste de GPU (ignorado fora da janela de qualidade).
//!
//! Unidades: mundo em metros (Z-up), densidade em m⁻¹, irradiância em lx (na ligação física) e
//! radiância em cd/m² linear. Desvios declarados em [`crate::clouds`]: laje horizontal local,
//! assets procedurais e `contrails` desligado.

use crate::cloud_noise_cpu::{production_fields, CloudNoiseFields};
use crate::clouds::{
    CIRRUS_EXTINCTION, CIRRUS_GAIN_HIGH, CIRRUS_GAIN_LOW, CIRRUS_HORIZON_EPS, CIRRUS_LIGHT_TAU, CIRRUS_NOISE_FREQ, CIRRUS_NOISE_HIGH, CIRRUS_NOISE_LOW,
    CIRRUS_NOISE_OFFSET_HIGH, CIRRUS_NOISE_OFFSET_LOW, CIRRUS_NOISE_STRETCH, CIRRUS_OCTAVES, CIRRUS_OFFSET_SCALE, CIRRUS_ROT_COS, CIRRUS_ROT_SIN,
    CIRRUS_STRETCH, CIRRUS_TEX_FREQ, CIRRUS_TEX_HIGH, CIRRUS_TEX_LOW, CIRRUS_THRESHOLD_HIGH, CIRRUS_THRESHOLD_LOW, CIRRUS_UV_SCALE, CIRRUS_WARP_FREQ,
    CIRRUS_WARP_STRENGTH, CLOUD_AERIAL_EXTINCTION, CLOUD_AMBIENT, CLOUD_AMBIENT_BASE, CLOUD_AMBIENT_BIAS, CLOUD_AMBIENT_GAIN, CLOUD_COVERAGE_EPSILON,
    CLOUD_COVERAGE_GAIN, CLOUD_COVERAGE_HEIGHT, CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_NOISE, CLOUD_CURL_SCALE, CLOUD_CURL_STRENGTH, CLOUD_DENSITY_BASE,
    CLOUD_DENSITY_SCALE, CLOUD_DETAIL_SCALE, CLOUD_DETAIL_WEIGHTS, CLOUD_EDGE_POWER, CLOUD_EROSION_BASE, CLOUD_EROSION_TOP, CLOUD_EVOLVE_DETAIL_RATE,
    CLOUD_EVOLVE_LIFE_GAIN, CLOUD_EVOLVE_LIFE_RATE, CLOUD_EVOLVE_LIFE_SCALE, CLOUD_EVOLVE_LIFE_Y_DRIFT, CLOUD_EVOLVE_SHAPE_Z_RATE, CLOUD_EVOLVE_WEATHER_MIX,
    CLOUD_EVOLVE_WEATHER_RATE, CLOUD_FRAY_SCALE, CLOUD_HORIZON_FADE_SIN, CLOUD_LIGHT_MAX_STEPS, CLOUD_LIGHT_STEPS, CLOUD_LIGHT_STEP_GROWTH, CLOUD_LIGHT_STEP_M,
    CLOUD_LIGHT_VERTICAL_FROM_H, CLOUD_LOW_SUN_FULL_SIN, CLOUD_LOW_SUN_MAX_SIN, CLOUD_MACRO_GAIN, CLOUD_MACRO_SCALE, CLOUD_MACRO_SECOND_SCALE,
    CLOUD_MACRO_SECOND_WEIGHT, CLOUD_MACRO_SHIFT_X, CLOUD_MACRO_SHIFT_Y, CLOUD_MARCH_STEPS, CLOUD_MAX_DISTANCE_M, CLOUD_MS_ECCENTRICITY, CLOUD_MS_EXTINCTION,
    CLOUD_MS_OCTAVES, CLOUD_MS_SCATTERING, CLOUD_NOISE_CONTRAST, CLOUD_NOISE_DOMAIN, CLOUD_PHASE_CHANNEL, CLOUD_PHASE_G_BACK, CLOUD_PHASE_G_FORWARD,
    CLOUD_PHASE_WEIGHT, CLOUD_POWDER_DENSITY, CLOUD_POWDER_FLOOR, CLOUD_POWDER_STRENGTH, CLOUD_PRECIP_GAIN, CLOUD_REGIME_SCALE, CLOUD_SEED_CIRRUS,
    CLOUD_SEED_CIRRUS_TEX, CLOUD_SEED_LIFE, CLOUD_SEED_MACRO, CLOUD_SEED_REGIME, CLOUD_SEED_WEATHER_B, CLOUD_SEED_WEATHER_G, CLOUD_SEED_WEATHER_R,
    CLOUD_SEED_WISP, CLOUD_SHADOW_STEPS, CLOUD_SHADOW_STRENGTH, CLOUD_SHAPE_GAIN, CLOUD_SHAPE_OCTAVE_ROT_COS, CLOUD_SHAPE_OCTAVE_ROT_SIN,
    CLOUD_SHAPE_OCTAVE_SCALE, CLOUD_SHAPE_OCTAVE_WARP, CLOUD_SHAPE_OCTAVE_Z, CLOUD_SHAPE_WORLEY_EROSION, CLOUD_SUN_ATTENUATION, CLOUD_SUN_GAIN,
    CLOUD_TRANSMITTANCE_EARLY, CLOUD_TYPE_DRIFT, CLOUD_WEATHER_CONTRAST, CLOUD_WEATHER_FREQ, CLOUD_WEATHER_OCTAVES, CLOUD_WEATHER_SCALE,
    CLOUD_WIND_ALTOCUMULUS_SCALE, CLOUD_WIND_CIRRUS_ROT_COS, CLOUD_WIND_CIRRUS_ROT_SIN, CLOUD_WIND_CIRRUS_SCALE, CLOUD_WIND_SHEAR_MAX_DOMAIN,
    CLOUD_WIND_SPEED_MAX, CLOUD_WISP_CURL_EXTRA, CLOUD_WISP_EROSION_EXTRA, CLOUD_WISP_LOW_RHO_LIGHT_CUTOFF, CLOUD_WISP_LOW_RHO_LIGHT_STEPS,
    CLOUD_WISP_SIGMA_LACY, CLOUD_WISP_SIGMA_SMOKY, CLOUD_WISP_SIGMA_STRATO, CLOUD_WISP_SPREAD_SMOKY, CLOUD_WISP_SPREAD_STRATO,
};
use crate::params::ALBEDO_SOLO;
use crate::SkyParams;
use render_core::settings::{RenderSettings, Wind};

/// Parâmetros das nuvens (§4.1–§4.5 e `SCHEMAS §1`).
///
/// `offset`/`wind_offset` são deslocamentos no plano **horizontal** (x, y no mundo Z-up); os nomes
/// `offset_x`/`offset_z` do contrato vêm da convenção Y-up do Enscape. O vento entra em `offset`
/// em **metros** (desloca o mapa de clima) e em `wind_offset` em **domínios** (o mesmo deslocamento
/// ÷ `1,5·thickness`, para a forma 3D andar junto).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CloudsParams {
    /// Base da laje (m).
    pub base_height: f32,
    /// Espessura da laje (m).
    pub thickness: f32,
    /// Limiar de cobertura: 0 = sem nuvem, 1 = teto cheio (§4.1).
    pub density: f32,
    /// Mistura de tipos (W28-N3): 0 = estrato, 0,5 = cúmulo, 1 = cúmulo-nimbo (§4.2).
    pub variety: f32,
    /// Limiar dos cirros: 0 = sem cirros (§4.4).
    pub cirrus: f32,
    /// Nº de "aviões" dos contrails (§4.5); desligado nesta frente.
    pub contrails: u32,
    /// Deslocamento horizontal do weather (m): `offsetX/Z` do contrato + vento × tempo.
    pub offset: [f32; 2],
    /// Deslocamento do domínio de ruído em **domínios** (metros ÷ `1,5·thickness`).
    pub wind_offset: [f32; 2],
    /// Tempo (s) que evolui a forma 3D e o mapa de clima como gás/fumaça ao longo do tempo (W31).
    pub evolution: f32,
    /// Céu em camadas (0.2.9): desligado = o céu de sempre.
    pub layers: SkyLayers,
}

/// Céu em camadas (0.2.9, opcional no projeto): cúmulos baixos + altocúmulos esparsos + cirros altos com
/// iluminação física (`clouds_layers.wgsl`). `enabled = false` mantém o céu de antes, intacto.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct SkyLayers {
    pub enabled: bool,
    /// Quantidade de altocúmulos (0..1).
    pub altocumulus: f32,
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
            evolution: 0.0,
            layers: SkyLayers::default(),
        }
    }
}

impl CloudsParams {
    /// Deriva os parâmetros do contrato; `time_seconds` desloca o campo pelo vento e evolui a forma
    /// (determinístico: mesmo tempo ⇒ mesmo céu).
    #[must_use]
    pub fn from_settings(settings: &RenderSettings, time_seconds: f32) -> Self {
        params_with_wind_and_time(settings, wind_displacement_m(&settings.atmosphere.wind, time_seconds), time_seconds)
    }
}

/// Deslocamento horizontal do vento em **metros** para `seconds` segundos simulados.
///
/// Conversão documentada: `wind.strength` (0..1) vira `0..CLOUD_WIND_SPEED_MAX` m/s (20 m/s), então
/// `|deslocamento| = 20 · força · segundos`. `wind.direction` é em graus, a mesma convenção do
/// `offset` do contrato (0° = +x, 90° = +y no mundo Z-up).
#[must_use]
pub fn wind_displacement_m(wind: &Wind, seconds: f32) -> [f32; 2] {
    let angle = (wind.direction as f32).to_radians();
    let speed = CLOUD_WIND_SPEED_MAX * (wind.strength as f32) * seconds;
    [angle.cos() * speed, angle.sin() * speed]
}

/// W61: deslocamento de uma camada a partir do vento de superfície (metros): escala o vetor e gira
/// pela matriz 2D `(cos, sin)`.
#[must_use]
pub fn layer_wind_m(wind_m: [f32; 2], scale: f32, rot_cos: f32, rot_sin: f32) -> [f32; 2] {
    let x = wind_m[0] * scale;
    let y = wind_m[1] * scale;
    [x * rot_cos - y * rot_sin, x * rot_sin + y * rot_cos]
}

/// W61: vento do **topo** da laje (altocúmulos): 1,5× o vento de superfície, em metros.
#[must_use]
pub fn top_layer_wind_m(wind_m: [f32; 2]) -> [f32; 2] {
    layer_wind_m(wind_m, CLOUD_WIND_ALTOCUMULUS_SCALE, 1.0, 0.0)
}

/// W61: vento dos **cirros**: 2,5× o vento de superfície, com a direção girada +25°, em metros.
#[must_use]
pub fn cirrus_layer_wind_m(wind_m: [f32; 2]) -> [f32; 2] {
    layer_wind_m(wind_m, CLOUD_WIND_CIRRUS_SCALE, CLOUD_WIND_CIRRUS_ROT_COS, CLOUD_WIND_CIRRUS_ROT_SIN)
}

/// Parâmetros com um deslocamento de vento explícito em metros (o resto vem do contrato).
///
/// O `offset` do weather vira `offsetX/Z + vento` (metros) e o domínio da forma recebe o mesmo
/// deslocamento em domínios (`vento ÷ (1,5·thickness)`), para o mapa de clima e o ruído 3D andarem
/// juntos. O cache por direção assa uma versão deste com o vento do início da geração.
///
/// **W28-N5:** cobertura, variedade e cirros vêm de [`crate::climate`]. Com
/// `atmosphere.clouds.auto = false` (o padrão) são os valores manuais de hoje, sem arredondar; ligado,
/// a hora, a data e a latitude modulam a base do painel.
/// [`params_with_wind`] com `evolution = 0` (mantido para testes unitários sem evolução temporal).
#[must_use]
pub fn params_with_wind(settings: &RenderSettings, wind_m: [f32; 2]) -> CloudsParams {
    params_with_wind_and_time(settings, wind_m, 0.0)
}

/// Parâmetros com deslocamento de vento explícito e tempo simulado `time_seconds` (s) para a
/// evolução contínua da forma (W31).
#[must_use]
pub fn params_with_wind_and_time(settings: &RenderSettings, wind_m: [f32; 2], time_seconds: f32) -> CloudsParams {
    let clouds = &settings.atmosphere.clouds;
    let effective = crate::climate::effective_clouds_for(settings);
    let thickness = clouds.thickness as f32;
    // `density_at_with` divide o mundo por `thickness · CLOUD_NOISE_DOMAIN`; o vento em metros vira
    // o mesmo deslocamento nesse domínio. O piso de 1 m evita divisão por zero em settings inválidos.
    let domain = (thickness * CLOUD_NOISE_DOMAIN).max(1.0);
    CloudsParams {
        base_height: clouds.base_height as f32,
        thickness,
        density: effective.density,
        variety: effective.variety,
        cirrus: effective.cirrus,
        contrails: clouds.contrails,
        offset: [clouds.offset_x as f32 + wind_m[0], clouds.offset_z as f32 + wind_m[1]],
        wind_offset: [wind_m[0] / domain, wind_m[1] / domain],
        evolution: time_seconds,
        layers: SkyLayers {
            enabled: clouds.is_layered(),
            altocumulus: clouds.altocumulus_amount() as f32,
        },
    }
}

/// Iluminação que chega às nuvens (§4.3): sol direto e ambiente do céu, ambos em lx na ligação.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CloudLighting {
    /// Direção do sol normalizada (mundo, Z-up; aponta para o sol).
    pub sun_direction: [f32; 3],
    /// Irradiância solar que chega à nuvem por canal (já atenuada pela atmosfera): fluxo
    /// perpendicular ao feixe com o sol baixo e fluxo de plano horizontal acima de 30°.
    pub sun_irradiance: [f32; 3],
    /// Irradiância difusa do céu na **base** da laje por canal.
    pub sky_irradiance: [f32; 3],
    /// Irradiância difusa do céu no **topo** da laje por canal (mais céu, menos nuvem acima).
    pub sky_irradiance_top: [f32; 3],
    /// Irradiância refletida pelo chão por canal: `albedo · (sol direto + céu difuso) no solo`.
    pub ground_irradiance: [f32; 3],
}

impl CloudLighting {
    /// Iluminação física da camada: sol direto + ambiente da LUT de irradiância, ambos de
    /// `bruneton_cpu`/`multiplo` nas altitudes da laje. O sol baixo escurece e avermelha
    /// sozinho, pela transmitância espectral da atmosfera (`SPEC-ATMOSFERA-V2 §2.3`); abaixo de
    /// 30° o fluxo do sol passa a ser o perpendicular ao feixe (a fase HG já traz a geometria) e o
    /// céu é amostrado na base e no topo (a amostra interpola por altura); o chão devolve
    /// `ALBEDO_SOLO · E_solo` para a base da nuvem (§2.1).
    #[must_use]
    pub fn from_settings(settings: &RenderSettings) -> Self {
        let sky = SkyParams::from_settings(settings);
        let sun = normalize3(sky.sun_direction);
        let clouds = &settings.atmosphere.clouds;
        let base_km = clouds.base_height / 1000.0;
        let top_km = (clouds.base_height + clouds.thickness) / 1000.0;
        let middle_km = 0.5 * (base_km + top_km);
        let mu_s = f64::from(sun[2]);
        let intensity = settings.atmosphere.sun.intensity;
        // O sol da nuvem usa o fluxo perpendicular ao feixe (a fase HG já resolve a geometria
        // sol–observador). Acima de 30° o modelo calibrado de camada horizontal é mantido
        // (fluxo × sin); perto do horizonte a camada falha e o fluxo perpendicular evita o
        // escurecimento de ~7× que apagava o topo.
        let horizontal = crate::bruneton_cpu::direct_irradiance(middle_km, mu_s);
        let perpendicular = crate::bruneton_cpu::direct_illuminance(middle_km, mu_s);
        let low_sun = f64::from(smooth01(CLOUD_LOW_SUN_MAX_SIN, CLOUD_LOW_SUN_FULL_SIN, sun[2]));
        let direct = [0, 1, 2].map(|c| horizontal[c] + (perpendicular[c] - horizontal[c]) * low_sun);
        let sky_base = crate::multiplo::irradiancia_indireta(base_km.max(0.0), mu_s);
        let sky_top = crate::multiplo::irradiancia_indireta(top_km.max(0.0), mu_s);
        let sky_ground = crate::multiplo::irradiancia_indireta(0.0, mu_s);
        let direct_ground = crate::bruneton_cpu::direct_irradiance(0.0, mu_s);
        // W68: o sol que ilumina as nuvens recebe `sunIntensity`; o céu entra pela escala da
        // composição (`skyIntensity`), sem dupla contagem aqui.
        // spec: ficha W68 §"Campos novos" — `lighting.sunIntensity`.
        let sun_scale = f64::from(settings.sun_intensity());
        Self {
            sun_direction: sun,
            sun_irradiance: direct.map(|value| (value * intensity * sun_scale) as f32),
            sky_irradiance: sky_base.map(|value| value as f32),
            sky_irradiance_top: sky_top.map(|value| value as f32),
            ground_irradiance: [0, 1, 2].map(|c| (f64::from(ALBEDO_SOLO) * (direct_ground[c] * intensity * sun_scale + sky_ground[c])) as f32),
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

/// Contraste do weather (mapa de clima suave, `CLOUD_WEATHER_CONTRAST`).
fn weather_contrast(n: f32) -> f32 {
    (0.5 + (n - 0.5) * CLOUD_WEATHER_CONTRAST).clamp(0.0, 1.0)
}

/// Mapa de clima 2D procedural (§4.1): `(tipo, cobertura, precipitação)` em `[0,1]`.
///
/// Usa `evolution = 0` (forma de referência para testes); em produção [`weather_at`] recebe
/// `params.evolution` para fazer nuvens se formarem e se dissiparem continuamente no tempo.
#[must_use]
pub fn weather(p: [f32; 3], offset: [f32; 2]) -> [f32; 3] {
    weather_at(p, offset, 0.0)
}

/// Mapa de clima 2D com evolução temporal determinística `evolution` (W31 item 3c).
///
/// W61: a cobertura recebe a modulação macro (células de ~45 km) e o ciclo de vida (nascimento e
/// dissipação, `t · CLOUD_EVOLVE_LIFE_RATE`); o deslocamento é o do vento **de superfície** — a
/// variação por altura é aplicada por [`weather_layers`].
#[must_use]
pub fn weather_at(p: [f32; 3], offset: [f32; 2], evolution: f32) -> [f32; 3] {
    let macro_value = macro_value_at(p, offset);
    weather_core(p, offset, evolution, macro_value)
}

/// Mapa de clima do modelo (W61): vento de superfície na base e até 1,5× no topo da laje (o
/// cisalhamento é limitado a meio domínio), modulação macro e ciclo de vida. É o que
/// [`density_at_with`] amostra.
#[must_use]
pub fn weather_layers(p: [f32; 3], params: &CloudsParams) -> [f32; 3] {
    let offset = layer_offset(p, params);
    let macro_value = macro_value_at(p, offset);
    weather_core(p, offset, params.evolution, macro_value)
}

/// W61: cisalhamento do vento **dentro** da laje, em domínios: `0,5×` o vento de superfície,
/// limitado a `CLOUD_WIND_SHEAR_MAX_DOMAIN` (meio tile). O limite evita que o vento acumulado do
/// time-lapse (centenas de km) descorrelacione o clima ao longo da espessura (céu contínuo).
#[must_use]
pub fn layer_shear_domain(params: &CloudsParams) -> [f32; 2] {
    let raw = CLOUD_WIND_ALTOCUMULUS_SCALE - 1.0;
    let cap = CLOUD_WIND_SHEAR_MAX_DOMAIN;
    [(raw * params.wind_offset[0]).clamp(-cap, cap), (raw * params.wind_offset[1]).clamp(-cap, cap)]
}

/// W61: deslocamento do weather na altura de `p` (m): `offset` de superfície + o cisalhamento
/// limitado da laje ponderado por `h`.
fn layer_offset(p: [f32; 3], params: &CloudsParams) -> [f32; 2] {
    let h = if params.thickness > 0.0 {
        ((p[2] - params.base_height) / params.thickness).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let domain = (params.thickness * CLOUD_NOISE_DOMAIN).max(1.0);
    let shear = layer_shear_domain(params);
    [params.offset[0] + shear[0] * domain * h, params.offset[1] + shear[1] * domain * h]
}

/// W61: variação macro do clima em `[0,1]` — ruído por hash em **coordenadas de mundo**, uma célula
/// a cada ~45 km com uma oitava de ~20 km. Não é periódico no alcance visível (30 km): dá regiões
/// mais carregadas e mais limpas ao longo de dezenas de quilômetros.
#[must_use]
pub fn macro_value_at(p: [f32; 3], offset: [f32; 2]) -> f32 {
    let q = [(p[0] + offset[0]) * CLOUD_MACRO_SCALE, (p[1] + offset[1]) * CLOUD_MACRO_SCALE];
    let first = noise2(q, CLOUD_SEED_MACRO);
    let second = noise2(
        [
            q[0] * CLOUD_MACRO_SECOND_SCALE + CLOUD_MACRO_SHIFT_X,
            q[1] * CLOUD_MACRO_SECOND_SCALE + CLOUD_MACRO_SHIFT_Y,
        ],
        CLOUD_SEED_MACRO ^ 0x9e37,
    );
    first + (second - first) * CLOUD_MACRO_SECOND_WEIGHT
}

/// W61: ciclo de vida da cobertura em `[0,1]` — ruído de baixa frequência em `(x, y, t·taxa)`.
fn life_value_at(p: [f32; 3], offset: [f32; 2], evolution: f32) -> f32 {
    let evo = evolution * CLOUD_EVOLVE_LIFE_RATE;
    fbm2(
        [
            (p[0] + offset[0]) * CLOUD_EVOLVE_LIFE_SCALE + evo,
            (p[1] + offset[1]) * CLOUD_EVOLVE_LIFE_SCALE - evo * CLOUD_EVOLVE_LIFE_Y_DRIFT,
        ],
        CLOUD_SEED_LIFE,
        2,
    )
}

/// W61 (rodada 2): deslocamento **aditivo de média zero** da cobertura bruta (antes do contraste) —
/// a macro escala e o ciclo de vida modulam a cobertura do usuário sem multiplicá-la (a
/// multiplicação da rodada 1 saturava o céu inteiro).
fn weather_breath(p: [f32; 3], offset: [f32; 2], evolution: f32, macro_value: f32) -> f32 {
    let macro_shift = (2.0 * macro_value - 1.0) * CLOUD_MACRO_GAIN;
    let life_shift = (2.0 * life_value_at(p, offset, evolution) - 1.0) * CLOUD_EVOLVE_LIFE_GAIN;
    macro_shift + life_shift
}

/// Corpo do mapa de clima com o deslocamento já resolvido e a macro escala amostrada uma vez.
fn weather_core(p: [f32; 3], offset: [f32; 2], evolution: f32, macro_value: f32) -> [f32; 3] {
    let uv = ((p[0] + offset[0]) * CLOUD_WEATHER_SCALE, (p[1] + offset[1]) * CLOUD_WEATHER_SCALE);
    let sample = [uv.0 * CLOUD_WEATHER_FREQ, uv.1 * CLOUD_WEATHER_FREQ];
    let primary_cov = fbm2(sample, CLOUD_SEED_WEATHER_G, CLOUD_WEATHER_OCTAVES);
    let evo_shift = evolution * CLOUD_EVOLVE_WEATHER_RATE;
    let evo_cov = fbm2(
        [sample[0] * 1.35 + evo_shift, sample[1] * 1.35 - evo_shift * 0.73],
        CLOUD_SEED_WEATHER_G ^ 0x51a7,
        2,
    );
    let cov_fbm = lerp(primary_cov, evo_cov, CLOUD_EVOLVE_WEATHER_MIX);
    [
        weather_contrast(fbm2(sample, CLOUD_SEED_WEATHER_R, CLOUD_WEATHER_OCTAVES)),
        weather_contrast(cov_fbm + weather_breath(p, offset, evolution, macro_value)),
        weather_contrast(fbm2(sample, CLOUD_SEED_WEATHER_B, CLOUD_WEATHER_OCTAVES)),
    ]
}

// ---------------------------------------------------------------------------------------------
// Densidade e perfil vertical (§4.1–§4.2)
// ---------------------------------------------------------------------------------------------

/// Perfil vertical por "tipo" (§4.2): `smoothstep(a.xy, h) · smoothstep(a.zw, h)`.
///
/// `kind` é a mistura 0→1 dos três tipos da spec: 0 = **estrato** (`(0; 0,06; 0,13; 0,08)`: baixo e
/// achatado), 0,5 = **cúmulo** (`(0; 0,2; 0,7; 0,4)`: base reta, topo arredondado) e 1 =
/// **cúmulo-nimbo** (`(0,1; 0,4; 1,0; 0,8)`: alto, da base ao topo).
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

/// Tipo local da nuvem: `variety` escolhe a mistura global (0 = estrato, 0,5 = cúmulo,
/// 1 = cúmulo-nimbo) e o canal de tipo do weather a desloca em ±0,3 (`CLOUD_TYPE_DRIFT`).
#[must_use]
pub fn type_kind(variety: f32, weather_type: f32) -> f32 {
    (variety + CLOUD_TYPE_DRIFT * (weather_type - 0.5)).clamp(0.0, 1.0)
}

/// Erosão da borda (§4.1, modelo Nubis + W31): devolve a cobertura `ratio` depois de comer as
/// bordas com a textura de detalhe (`detail`, 1 no ponto de feature do Worley) e **mais** no topo.
///
/// A força sobe da base (`CLOUD_EROSION_BASE`) ao topo (`CLOUD_EROSION_TOP`); a borda linear
/// `(1 − r)` cria transição longa e desfiada nas extremidades mantendo `erode(1, *) = 1`.
#[must_use]
pub fn erode_coverage(ratio: f32, detail: f32, h: f32) -> f32 {
    let r = ratio.clamp(0.0, 1.0);
    let strength = lerp(CLOUD_EROSION_BASE, CLOUD_EROSION_TOP, h.clamp(0.0, 1.0));
    let edge = 1.0 - r;
    let k = (strength * (1.0 - detail.clamp(0.0, 1.0)) * edge).clamp(0.0, 0.999);
    ((r - k) / (1.0 - k)).clamp(0.0, 1.0)
}

/// Forma 128³ combinando R (Perlin-Worley) com os 3 canais Worley G/B/A para esculpir floretes.
///
/// W61 (rodada 2): a segunda oitava da textura (escala 0,47, girada 37°, Z +0,31) **desloca** o
/// domínio em ±0,08 (*domain warp*), quebrando o período de 1 domínio sem achatar os floretes.
/// Misturar os dois valores (rodada 1) reduzia o contraste e cobria o céu inteiro.
#[must_use]
pub fn shape_value(d: [f32; 3], noise: &CloudNoiseFields) -> f32 {
    let lx = d[0] * CLOUD_SHAPE_OCTAVE_ROT_COS - d[1] * CLOUD_SHAPE_OCTAVE_ROT_SIN;
    let ly = d[0] * CLOUD_SHAPE_OCTAVE_ROT_SIN + d[1] * CLOUD_SHAPE_OCTAVE_ROT_COS;
    let large = noise.sample_shape([
        lx * CLOUD_SHAPE_OCTAVE_SCALE,
        ly * CLOUD_SHAPE_OCTAVE_SCALE,
        d[2] * CLOUD_SHAPE_OCTAVE_SCALE + CLOUD_SHAPE_OCTAVE_Z,
    ]);
    let warp = (large[0] - 0.5) * CLOUD_SHAPE_OCTAVE_WARP;
    let s = noise.sample_shape([d[0] + warp, d[1] + warp, d[2]]);
    let low_fbm = CLOUD_DETAIL_WEIGHTS[0] * s[1] + CLOUD_DETAIL_WEIGHTS[1] * s[2] + CLOUD_DETAIL_WEIGHTS[2] * s[3];
    (s[0] * CLOUD_SHAPE_GAIN - (1.0 - low_fbm) * CLOUD_SHAPE_WORLEY_EROSION).clamp(0.0, 1.0)
}

/// Erosão espacialmente variável: reforça base, topo, bordas e trechos esfumaçados/rendilhados
/// sem comprometer o miolo denso (`eroded <= ratio` sempre).
#[must_use]
pub fn erode_coverage_var(ratio: f32, detail: f32, h: f32, extra_strength: f32) -> f32 {
    let r = ratio.clamp(0.0, 1.0);
    let hc = h.clamp(0.0, 1.0);
    let strength = (lerp(CLOUD_EROSION_BASE, CLOUD_EROSION_TOP, hc) + extra_strength).clamp(0.0, 0.96);
    let edge = 1.0 - r;
    let k = (strength * (1.0 - detail.clamp(0.0, 1.0)) * edge).clamp(0.0, 0.999);
    ((r - k) / (1.0 - k)).clamp(0.0, 1.0)
}

/// Campo contínuo de regime e desfiamento em coordenadas horizontais (2× `noise2` sem grade):
/// `[0]` = regime (0 denso .. 1 esfumaçado), `[1]` = desfiamento/franja local.
#[must_use]
pub fn cloud_regime_at(p: [f32; 3], offset: [f32; 2], evolution: f32) -> [f32; 2] {
    let xy = [p[0] + offset[0], p[1] + offset[1]];
    let evo = evolution * CLOUD_EVOLVE_LIFE_RATE * 0.5;
    let f0 = [
        (xy[0] * 0.8 - xy[1] * 0.6) * CLOUD_FRAY_SCALE - evo * 0.55,
        (xy[0] * 0.6 + xy[1] * 0.8) * CLOUD_FRAY_SCALE + evo * 0.42,
    ];
    let fray = smooth01(0.22, 0.78, noise2(f0, CLOUD_SEED_WISP));
    let r0 = [
        (xy[0] * 0.866_025_4 - xy[1] * 0.5) * CLOUD_REGIME_SCALE + evo * 0.35 + fray * 0.32,
        (xy[0] * 0.5 + xy[1] * 0.866_025_4) * CLOUD_REGIME_SCALE - evo * 0.21 - fray * 0.24,
    ];
    let raw = noise2(r0, CLOUD_SEED_REGIME);
    let regime = smooth01(0.20, 0.80, raw);
    [regime, fray]
}

/// Pesos suaves dos 4 regimes contínuos: `[denso, rendilhado, estratocúmulo, esfumaçado]`.
#[must_use]
pub fn regime_weights(regime: f32) -> [f32; 4] {
    let w_dense = 1.0 - smooth01(0.22, 0.44, regime);
    let w_lacy = smooth01(0.22, 0.44, regime) * (1.0 - smooth01(0.50, 0.68, regime));
    let w_strato = smooth01(0.48, 0.64, regime) * (1.0 - smooth01(0.70, 0.84, regime));
    let w_smoky = smooth01(0.64, 0.86, regime);
    let sum = (w_dense + w_lacy + w_strato + w_smoky).max(1e-4);
    [w_dense / sum, w_lacy / sum, w_strato / sum, w_smoky / sum]
}

fn regime_vertical_profile(h: f32, base_kind: f32, rw: [f32; 4], wisp: f32) -> f32 {
    let p_dense = vertical_profile(h, base_kind);
    if wisp <= 0.0 {
        return p_dense;
    }
    let p_lacy = vertical_profile((h / 0.90).clamp(0.0, 1.0), base_kind * 0.92);
    let p_strato = smooth01(0.02, 0.14, h) * (1.0 - smooth01(0.32, 0.56, h));
    let p_smoky = smooth01(0.08, 0.28, h) * (1.0 - smooth01(0.46, 0.78, h));
    let p_mix = rw[0] * p_dense + rw[1] * p_lacy + rw[2] * p_strato + rw[3] * p_smoky;
    lerp(p_dense, p_mix, wisp)
}

fn regime_eff_density(density: f32, rw: [f32; 4], wisp: f32) -> f32 {
    if wisp <= 0.0 || density <= 0.0 {
        return density;
    }
    let spread = wisp * (CLOUD_WISP_SPREAD_SMOKY * rw[3] + CLOUD_WISP_SPREAD_STRATO * rw[2]);
    (density * (1.0 + spread * (1.0 - 0.5 * density))).clamp(0.0, 1.0)
}

/// Valor da textura de detalhe 32³ em `[0,1]` na posição normalizada `d` (domínio da forma),
/// distorcida pelo curl 2D em `xy` e evoluída com `evolution` (periódico em `[0,1)`).
fn detail_at_scaled(d: [f32; 3], evolution: f32, noise: &CloudNoiseFields, curl_mult: f32) -> f32 {
    let curl_shift_x = (evolution * CLOUD_EVOLVE_DETAIL_RATE * 0.5).rem_euclid(1.0);
    let curl_shift_y = (-evolution * CLOUD_EVOLVE_DETAIL_RATE * 0.35).rem_euclid(1.0);
    let curl = noise.sample_curl([d[0] * CLOUD_CURL_SCALE + curl_shift_x, d[1] * CLOUD_CURL_SCALE + curl_shift_y]);
    let amp = CLOUD_CURL_STRENGTH * curl_mult;
    let detail_shift_z = (evolution * CLOUD_EVOLVE_DETAIL_RATE).rem_euclid(1.0);
    let detail = noise.sample_detail([
        (d[0] + curl[0] * amp) * CLOUD_DETAIL_SCALE,
        (d[1] + curl[1] * amp) * CLOUD_DETAIL_SCALE,
        d[2] * CLOUD_DETAIL_SCALE + detail_shift_z,
    ]);
    CLOUD_DETAIL_WEIGHTS[0] * detail[0] + CLOUD_DETAIL_WEIGHTS[1] * detail[1] + CLOUD_DETAIL_WEIGHTS[2] * detail[2]
}

/// Forma barata sem detalhe/curl para pular espaço vazio na marcha adaptativa.
fn density_cheap_wisp(p: [f32; 3], params: &CloudsParams, noise: &CloudNoiseFields, wisp: f32) -> f32 {
    if params.thickness <= 0.0 {
        return 0.0;
    }
    let h = (p[2] - params.base_height) / params.thickness;
    if !(0.0..1.0).contains(&h) {
        return 0.0;
    }
    let offset = layer_offset(p, params);
    let macro_value = macro_value_at(p, offset);
    let w = weather_core(p, offset, params.evolution, macro_value);
    let base_kind = type_kind(params.variety, w[0]);
    let (profile, eff_density) = if wisp <= 0.0 {
        (vertical_profile(h, base_kind), params.density)
    } else {
        let reg = cloud_regime_at(p, offset, params.evolution);
        let rw = regime_weights(reg[0]);
        (regime_vertical_profile(h, base_kind, rw, wisp), regime_eff_density(params.density, rw, wisp))
    };
    if profile <= 0.0 {
        return 0.0;
    }
    let threshold = (1.0 - CLOUD_DENSITY_SCALE * eff_density + CLOUD_COVERAGE_HEIGHT * h).clamp(0.0, 1.0);
    let cov = ((w[1] - threshold) / (CLOUD_COVERAGE_EPSILON - threshold)).clamp(0.0, 1.0) * profile;
    if cov < CLOUD_COVERAGE_MIN {
        return 0.0;
    }
    let domain = params.thickness * CLOUD_NOISE_DOMAIN;
    let evo_z = (params.evolution * CLOUD_EVOLVE_SHAPE_Z_RATE).rem_euclid(1.0);
    let shear = layer_shear_domain(params);
    let d = [
        p[0] / domain + params.wind_offset[0] + shear[0] * h,
        p[1] / domain + params.wind_offset[1] + shear[1] * h,
        p[2] / domain,
    ];
    let n = 1.0 - shape_value([d[0], d[1], d[2] + evo_z], noise);
    ((cov - CLOUD_COVERAGE_NOISE * n) / (1.0 - CLOUD_COVERAGE_NOISE * n)).clamp(0.0, 1.0)
}

/// Densidade da nuvem em `p` (mundo, metros), em m⁻¹ (§4.1), usando a mistura efetiva padrão.
#[must_use]
pub fn density_at(p: [f32; 3], params: &CloudsParams) -> f32 {
    let wisp = render_core::settings::effective_wispiness_value(params.variety, None);
    density_at_with_wispiness(p, params, production_fields(), wisp)
}

/// [`density_at`] com os volumes de ruído explícitos e a mistura efetiva padrão.
#[must_use]
pub fn density_at_with(p: [f32; 3], params: &CloudsParams, noise: &CloudNoiseFields) -> f32 {
    let wisp = render_core::settings::effective_wispiness_value(params.variety, None);
    density_at_with_wispiness(p, params, noise, wisp)
}

/// [`density_at_with`] com controle explícito de `wispiness` (`0.0` = céu legado bit a bit).
#[must_use]
pub fn density_at_with_wispiness(p: [f32; 3], params: &CloudsParams, noise: &CloudNoiseFields, wispiness: f32) -> f32 {
    if params.thickness <= 0.0 {
        return 0.0;
    }
    let h = (p[2] - params.base_height) / params.thickness;
    if !(0.0..1.0).contains(&h) {
        return 0.0;
    }
    let offset = layer_offset(p, params);
    let macro_value = macro_value_at(p, offset);
    let w = weather_core(p, offset, params.evolution, macro_value);
    let base_kind = type_kind(params.variety, w[0]);
    let wisp = wispiness.clamp(0.0, 1.0);
    if wisp <= 0.0 {
        let profile = vertical_profile(h, base_kind);
        if profile <= 0.0 {
            return 0.0;
        }
        let threshold = (1.0 - CLOUD_DENSITY_SCALE * params.density + CLOUD_COVERAGE_HEIGHT * h).clamp(0.0, 1.0);
        let cov = ((w[1] - threshold) / (CLOUD_COVERAGE_EPSILON - threshold)).clamp(0.0, 1.0) * profile;
        if cov < CLOUD_COVERAGE_MIN {
            return 0.0;
        }
        let domain = params.thickness * CLOUD_NOISE_DOMAIN;
        let evo_z = (params.evolution * CLOUD_EVOLVE_SHAPE_Z_RATE).rem_euclid(1.0);
        let shear = layer_shear_domain(params);
        let d = [
            p[0] / domain + params.wind_offset[0] + shear[0] * h,
            p[1] / domain + params.wind_offset[1] + shear[1] * h,
            p[2] / domain,
        ];
        let n = 1.0 - shape_value([d[0], d[1], d[2] + evo_z], noise);
        let ratio = ((cov - CLOUD_COVERAGE_NOISE * n) / (1.0 - CLOUD_COVERAGE_NOISE * n)).clamp(0.0, 1.0);
        if ratio <= 0.0 {
            return 0.0;
        }
        let eroded = erode_coverage(ratio, detail_at_scaled(d, params.evolution, noise, 1.0), h);
        let precip_gain = 1.0 + CLOUD_PRECIP_GAIN * w[2].clamp(0.0, 1.0) * (1.0 - h);
        return CLOUD_DENSITY_BASE * precip_gain * CLOUD_COVERAGE_GAIN * eroded.powf(CLOUD_EDGE_POWER);
    }

    let reg = cloud_regime_at(p, offset, params.evolution);
    let rw = regime_weights(reg[0]);
    let fray = reg[1];
    let profile = regime_vertical_profile(h, base_kind, rw, wisp);
    if profile <= 0.0 {
        return 0.0;
    }
    let eff_density = regime_eff_density(params.density, rw, wisp);
    let threshold = (1.0 - CLOUD_DENSITY_SCALE * eff_density + CLOUD_COVERAGE_HEIGHT * h).clamp(0.0, 1.0);
    let cov = ((w[1] - threshold) / (CLOUD_COVERAGE_EPSILON - threshold)).clamp(0.0, 1.0) * profile;
    if cov < CLOUD_COVERAGE_MIN {
        return 0.0;
    }
    let domain = params.thickness * CLOUD_NOISE_DOMAIN;
    let evo_z = (params.evolution * CLOUD_EVOLVE_SHAPE_Z_RATE).rem_euclid(1.0);
    let shear = layer_shear_domain(params);
    let d = [
        p[0] / domain + params.wind_offset[0] + shear[0] * h,
        p[1] / domain + params.wind_offset[1] + shear[1] * h,
        p[2] / domain,
    ];
    let n = 1.0 - shape_value([d[0], d[1], d[2] + evo_z], noise);
    let ratio = ((cov - CLOUD_COVERAGE_NOISE * n) / (1.0 - CLOUD_COVERAGE_NOISE * n)).clamp(0.0, 1.0);
    if ratio <= 0.0 {
        return 0.0;
    }
    let overcast_damp = 1.0 - 0.85 * smooth01(0.70, 0.90, params.density);
    let non_dense = 1.0 - rw[0];
    let base_fray = (1.0 - smooth01(0.0, 0.22, h)) * 0.12 * non_dense;
    let top_fray = smooth01(0.58, 1.0, h) * 0.09 * non_dense;
    let curl_mult = 1.0 + wisp * (CLOUD_WISP_CURL_EXTRA * rw[3] + 0.35 * rw[1] + 0.45 * fray * (1.0 - ratio));
    let extra_ero = wisp
        * (CLOUD_WISP_EROSION_EXTRA * rw[3] + 0.14 * rw[1] + 0.10 * rw[2] + base_fray + top_fray + 0.22 * fray * (1.0 - ratio))
        * (0.30 + 0.70 * overcast_damp);
    let eroded = erode_coverage_var(ratio, detail_at_scaled(d, params.evolution, noise, curl_mult), h, extra_ero);
    let raw_sigma = rw[0] + CLOUD_WISP_SIGMA_LACY * rw[1] + CLOUD_WISP_SIGMA_STRATO * rw[2] + CLOUD_WISP_SIGMA_SMOKY * rw[3];
    let damped_sigma = lerp(raw_sigma, 1.0, 1.0 - overcast_damp);
    let tail_thin = 1.0 - wisp * (0.62 * fray * (1.0 - smooth01(0.06, 0.42, ratio))) * overcast_damp;
    let sigma_scale = lerp(1.0, damped_sigma, wisp) * tail_thin;
    let edge_pow = lerp(CLOUD_EDGE_POWER, lerp(1.12, 0.80, rw[3]), wisp * (0.35 + 0.65 * rw[3]));
    let precip_gain = 1.0 + CLOUD_PRECIP_GAIN * w[2].clamp(0.0, 1.0) * (1.0 - h);
    CLOUD_DENSITY_BASE * precip_gain * CLOUD_COVERAGE_GAIN * sigma_scale * eroded.powf(edge_pow)
}

// ---------------------------------------------------------------------------------------------
// Iluminação (§2.2, §2.5, §4.3)
// ---------------------------------------------------------------------------------------------

fn hg(mu: f32, g: f32) -> f32 {
    let g2 = g * g;
    let denom = (1.0 + g2 - 2.0 * g * mu).max(1e-4).powf(1.5);
    (1.0 - g2) / (4.0 * std::f32::consts::PI * denom)
}

/// Fase HG dual-lobe com excentricidades explícitas (μ por canal, §2.2).
fn phase_cloud_g(mu: f32, g_back: f32, g_forward: f32) -> [f32; 3] {
    let weight = CLOUD_PHASE_WEIGHT;
    CLOUD_PHASE_CHANNEL.map(|scale| lerp(hg(mu * scale, g_back), hg(mu * scale, g_forward), weight))
}

/// Fase HG dual-lobe cromática (§2.2): `g = (−0,2; 0,8)`, peso 0,7 e μ por canal (1; 0,9; 0,81).
#[must_use]
pub fn phase_cloud(mu: f32) -> [f32; 3] {
    phase_cloud_g(mu, CLOUD_PHASE_G_BACK, CLOUD_PHASE_G_FORWARD)
}

/// Fase da oitava `i` do espalhamento múltiplo: a excentricidade cai por `c^i` (mais isotrópica
/// quanto mais ordens de espalhamento a luz sofreu) — Wrenninge (SIGGRAPH 2015).
#[must_use]
pub fn phase_octave(mu: f32, octave: u32) -> [f32; 3] {
    let ecc = CLOUD_MS_ECCENTRICITY.powi(octave as i32);
    phase_cloud_g(mu, CLOUD_PHASE_G_BACK * ecc, CLOUD_PHASE_G_FORWARD * ecc)
}

/// Fases das oitavas 0..`CLOUD_MS_OCTAVES` para um `μ` (calculadas uma vez por raio).
#[must_use]
pub fn phase_octaves(mu: f32) -> Vec<[f32; 3]> {
    (0..CLOUD_MS_OCTAVES).map(|octave| phase_octave(mu, octave)).collect()
}

/// Beer–Lambert da nuvem: `exp(−τ)` neutro (as gotas extinguem igual nos três canais).
#[must_use]
pub fn sun_attenuation(tau: f32) -> [f32; 3] {
    [0, 1, 2].map(|c| (-tau * CLOUD_SUN_ATTENUATION[c]).exp() * CLOUD_SUN_GAIN[c])
}

/// Soma das oitavas de espalhamento múltiplo (Wrenninge): `Σ b^i · T(τ·a^i) · P(μ, g·c^i)`.
///
/// `phases` são as fases de [`phase_octaves`]. Com **uma** oitava o resultado é exatamente o
/// espalhamento simples anterior, `sun_attenuation(τ) · phase_cloud(μ)`.
#[must_use]
pub fn sun_octaves_with(tau: f32, phases: &[[f32; 3]], octaves: u32) -> [f32; 3] {
    let mut sum = [0.0; 3];
    let mut extinction = 1.0;
    let mut scatter = 1.0;
    let count = octaves.max(1);
    for octave in 0..count {
        let attenuation = sun_attenuation(tau * extinction);
        let phase = phases.get(octave as usize).copied().unwrap_or([0.0; 3]);
        for channel in 0..3 {
            sum[channel] += scatter * attenuation[channel] * phase[channel];
        }
        extinction *= CLOUD_MS_EXTINCTION;
        scatter *= CLOUD_MS_SCATTERING;
    }
    sum
}

/// [`sun_octaves_with`] a partir de `μ` (calcula as fases; atalho para os testes).
#[must_use]
pub fn sun_octaves(tau: f32, mu: f32, octaves: u32) -> [f32; 3] {
    sun_octaves_with(tau, &phase_octaves(mu), octaves)
}

/// Beer-powder (Schneider/Nubis 2015): escurece só a borda opticamente fina **iluminada de frente**.
///
/// `powder = 1 − exp(−80·ρ)` vale 0 na borda e 1 no miolo; o fator de frente `(1 − μ)/2` zera o
/// escurecimento no contraluz (μ → 1), onde a fase é que manda (contraluz prateado). O piso
/// `CLOUD_POWDER_FLOOR` impede que a borda apague.
#[must_use]
pub fn powder(density: f32, mu: f32) -> f32 {
    let dense = (1.0 - (-CLOUD_POWDER_DENSITY * density).exp()).clamp(0.0, 1.0);
    let front = (0.5 - 0.5 * mu).clamp(0.0, 1.0);
    let dark = CLOUD_POWDER_STRENGTH * (1.0 - dense) * front;
    (1.0 - dark).max(CLOUD_POWDER_FLOOR)
}

/// Ambiente na altura relativa `h` (§2.5): céu da LUT na amostra (base→topo) com o perfil
/// `0,8 + 1,5·max(0, h−0,1)`, mais a luz refletida pelo chão, que só alcança a base.
#[must_use]
pub fn ambient_at(h: f32, lighting: &CloudLighting) -> [f32; 3] {
    let h = h.clamp(0.0, 1.0);
    let profile = CLOUD_AMBIENT_BASE + CLOUD_AMBIENT_GAIN * (h - CLOUD_AMBIENT_BIAS).max(0.0);
    [0, 1, 2].map(|c| {
        let sky = lerp(lighting.sky_irradiance[c], lighting.sky_irradiance_top[c], h);
        CLOUD_AMBIENT * (sky * profile + lighting.ground_irradiance[c] * (1.0 - h))
    })
}

/// Radiância de **uma amostra** da nuvem (cd/m² linear), antes da integração da marcha.
///
/// `tau` é a profundidade óptica até o sol, `mu` o cosseno entre a visão e o sol, `density` a
/// densidade local (m⁻¹). O sol usa as oitavas de Wrenninge; o ambiente vem do céu na altura da
/// amostra mais o chão na base.
#[must_use]
pub fn sample_light(p: [f32; 3], density: f32, tau: f32, params: &CloudsParams, lighting: &CloudLighting, mu: f32) -> [f32; 3] {
    let phases = phase_octaves(mu);
    sample_light_with(p, density, tau, params, lighting, mu, &phases)
}

/// [`sample_light`] com as fases já calculadas (a marcha calcula uma vez por raio).
#[must_use]
pub fn sample_light_with(p: [f32; 3], density: f32, tau: f32, params: &CloudsParams, lighting: &CloudLighting, mu: f32, phases: &[[f32; 3]]) -> [f32; 3] {
    let h = if params.thickness > 0.0 {
        (p[2] - params.base_height) / params.thickness
    } else {
        0.0
    };
    let sun = sun_octaves_with(tau, phases, CLOUD_MS_OCTAVES);
    let powder = powder(density, mu);
    let ambient = ambient_at(h, lighting);
    [0, 1, 2].map(|c| sun[c] * powder * lighting.sun_irradiance[c] + ambient[c])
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
///
/// No rasante a mesma coluna de nuvem é atravessada na diagonal (`1/sun.z` mais longa) e a laje
/// plana escurece o topo inteiro, que na natureza é convexo e deixa a luz sair pela face superior.
/// Abaixo de 30° de elevação o τ passa a ser limitado pela coluna **vertical** até o topo (a saída
/// mais curta, integrada pelo trapézio para não inflar o primeiro passo de 30 m); a correção entra
/// suavemente entre 30° e ~17° e com o sol a pino não existe, então o meio-dia não muda.
#[must_use]
pub fn light_tau(p: [f32; 3], params: &CloudsParams, sun: [f32; 3]) -> f32 {
    if sun[2] <= 0.0 {
        return 0.0;
    }
    let base = params.base_height;
    let top = base + params.thickness;
    let steps = CLOUD_LIGHT_STEPS.min(CLOUD_LIGHT_MAX_STEPS);
    let mut step = CLOUD_LIGHT_STEP_M;
    let mut t = 0.5 * step;
    let mut tau = 0.0;
    for _ in 0..steps {
        let q = [p[0] + sun[0] * t, p[1] + sun[1] * t, p[2] + sun[2] * t];
        if q[2] >= top || q[2] < base {
            break;
        }
        tau += density_at(q, params) * step;
        t += step;
        step *= CLOUD_LIGHT_STEP_GROWTH;
    }
    if sun[2] >= CLOUD_LOW_SUN_MAX_SIN {
        return tau;
    }
    let h = if params.thickness > 0.0 { (p[2] - base) / params.thickness } else { 0.0 };
    if h <= CLOUD_LIGHT_VERTICAL_FROM_H {
        return tau;
    }
    let mut vertical = 0.0;
    let mut qz = p;
    // Passo adaptativo: os 12 passos verticais cobrem o resto da laje a partir de `p`.
    let remaining = (1.0 - h).max(0.0) * params.thickness;
    let vertical_step = (remaining / CLOUD_LIGHT_STEPS as f32).min(CLOUD_LIGHT_STEP_M);
    for _ in 0..CLOUD_LIGHT_STEPS {
        let low = density_at(qz, params);
        qz[2] += vertical_step;
        let high = density_at(qz, params);
        vertical += 0.5 * (low + high) * vertical_step;
    }
    let weight = smooth01(CLOUD_LOW_SUN_MAX_SIN, CLOUD_LOW_SUN_FULL_SIN, sun[2]);
    lerp(tau, tau.min(vertical), weight)
}

// ---------------------------------------------------------------------------------------------
// Cirros (§4.4)
// ---------------------------------------------------------------------------------------------

/// Profundidade óptica dos cirros na direção `dir`: duas camadas 2D projetadas no plano distante
/// com rotação e estiramento anisotrópico para gerar filamentos finos ao vento (W31).
#[must_use]
pub fn cirrus_optical_depth(dir: [f32; 3], params: &CloudsParams) -> f32 {
    let amount = params.cirrus;
    if amount <= 0.0 {
        return 0.0;
    }
    // W61: os cirros têm vento próprio (2,5× o de superfície, direção +25°) — deslocamento extra
    // somado ao do contrato/vento de superfície que já está em `params.offset`.
    let domain = (params.thickness * CLOUD_NOISE_DOMAIN).max(1.0);
    let wind_m = [params.wind_offset[0] * domain, params.wind_offset[1] * domain];
    let cirrus_m = cirrus_layer_wind_m(wind_m);
    let offset_m = [params.offset[0] + cirrus_m[0] - wind_m[0], params.offset[1] + cirrus_m[1] - wind_m[1]];
    let offset = [offset_m[0] * CIRRUS_OFFSET_SCALE, offset_m[1] * CIRRUS_OFFSET_SCALE];
    let denom = dir[2].abs() + CIRRUS_HORIZON_EPS;
    let uv = [dir[0] * CIRRUS_UV_SCALE / denom + offset[0], dir[1] * CIRRUS_UV_SCALE / denom + offset[1]];
    let rot = [uv[0] * CIRRUS_ROT_COS - uv[1] * CIRRUS_ROT_SIN, uv[0] * CIRRUS_ROT_SIN + uv[1] * CIRRUS_ROT_COS];
    let warp = fbm2([rot[0] * CIRRUS_WARP_FREQ, rot[1] * CIRRUS_WARP_FREQ], CLOUD_SEED_CIRRUS ^ 0x9e37, 2) - 0.5;
    let streak = [rot[0], rot[1] * CIRRUS_STRETCH + warp * CIRRUS_WARP_STRENGTH];
    let band = [rot[0], rot[1] * CIRRUS_NOISE_STRETCH + warp * CIRRUS_WARP_STRENGTH];
    let noise_low = [
        (band[0] + CIRRUS_NOISE_OFFSET_LOW * offset[0]) * CIRRUS_NOISE_LOW * CIRRUS_NOISE_FREQ,
        (band[1] + CIRRUS_NOISE_OFFSET_LOW * offset[1]) * CIRRUS_NOISE_LOW * CIRRUS_NOISE_FREQ,
    ];
    let noise_high = [
        (band[0] + CIRRUS_NOISE_OFFSET_HIGH * offset[0]) * CIRRUS_NOISE_HIGH * CIRRUS_NOISE_FREQ,
        (band[1] + CIRRUS_NOISE_OFFSET_HIGH * offset[1]) * CIRRUS_NOISE_HIGH * CIRRUS_NOISE_FREQ,
    ];
    let n_low = contrast(fbm2(noise_low, CLOUD_SEED_CIRRUS, CIRRUS_OCTAVES));
    let n_high = contrast(fbm2(noise_high, CLOUD_SEED_CIRRUS, CIRRUS_OCTAVES));
    let m_low = ((n_low - 1.0 + CIRRUS_THRESHOLD_LOW * amount) / amount).clamp(0.0, 1.0);
    let m_high = ((n_high - 1.0 + CIRRUS_THRESHOLD_HIGH * amount) / amount).clamp(0.0, 1.0);
    let tex_low = fbm2(
        [streak[0] * CIRRUS_TEX_LOW * CIRRUS_TEX_FREQ, streak[1] * CIRRUS_TEX_LOW * CIRRUS_TEX_FREQ],
        CLOUD_SEED_CIRRUS_TEX,
        CIRRUS_OCTAVES,
    );
    let tex_high = fbm2(
        [streak[0] * CIRRUS_TEX_HIGH * CIRRUS_TEX_FREQ, streak[1] * CIRRUS_TEX_HIGH * CIRRUS_TEX_FREQ],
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
    let sun_light = sun_octaves(CIRRUS_LIGHT_TAU, dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2], CLOUD_MS_OCTAVES);
    let source = [0, 1, 2].map(|c| sun_light[c] * lighting.sun_irradiance[c] + CLOUD_AMBIENT * lighting.sky_irradiance[c]);
    RayResult {
        radiance: source.map(|value| value * tau),
        transmittance: (-tau * CIRRUS_EXTINCTION).exp(),
    }
}

// ---------------------------------------------------------------------------------------------
// Marcha principal (§4.3) e sombra de nuvem (§2.6)
// ---------------------------------------------------------------------------------------------

/// [`sample_light`] com as fases já calculadas e suavização de beer-powder em regiões esfumaçadas.
#[must_use]
// Espelha `sample_light_wisp` do `clouds.wgsl` (marcha quente); `params` e `lighting` lá são uniformes.
#[allow(clippy::too_many_arguments)]
pub fn sample_light_with_wisp(
    p: [f32; 3],
    density: f32,
    tau: f32,
    params: &CloudsParams,
    lighting: &CloudLighting,
    mu: f32,
    phases: &[[f32; 3]],
    smoky_weight: f32,
) -> [f32; 3] {
    let h = if params.thickness > 0.0 {
        (p[2] - params.base_height) / params.thickness
    } else {
        0.0
    };
    let sun = sun_octaves_with(tau, phases, CLOUD_MS_OCTAVES);
    let pw = lerp(powder(density, mu), 1.0, (smoky_weight * 0.55).clamp(0.0, 1.0));
    let ambient = ambient_at(h, lighting);
    [0, 1, 2].map(|c| sun[c] * pw * lighting.sun_irradiance[c] + ambient[c])
}

/// [`light_tau`] com teto opcional de passos e `wispiness` explícito.
fn light_tau_with_wisp(p: [f32; 3], params: &CloudsParams, sun: [f32; 3], wisp: f32, max_steps_override: u32) -> f32 {
    if sun[2] <= 0.0 {
        return 0.0;
    }
    let base = params.base_height;
    let top = base + params.thickness;
    let steps = CLOUD_LIGHT_STEPS.min(CLOUD_LIGHT_MAX_STEPS).min(max_steps_override);
    let mut step = CLOUD_LIGHT_STEP_M;
    let mut t = 0.5 * step;
    let mut tau = 0.0;
    let fields = production_fields();
    for _ in 0..steps {
        let q = [p[0] + sun[0] * t, p[1] + sun[1] * t, p[2] + sun[2] * t];
        if q[2] >= top || q[2] < base {
            break;
        }
        tau += density_at_with_wispiness(q, params, fields, wisp) * step;
        t += step;
        step *= CLOUD_LIGHT_STEP_GROWTH;
    }
    if sun[2] >= CLOUD_LOW_SUN_MAX_SIN {
        return tau;
    }
    let h = if params.thickness > 0.0 { (p[2] - base) / params.thickness } else { 0.0 };
    if h <= CLOUD_LIGHT_VERTICAL_FROM_H {
        return tau;
    }
    let mut vertical = 0.0;
    let mut qz = p;
    let remaining = (1.0 - h).max(0.0) * params.thickness;
    let vertical_step = (remaining / CLOUD_LIGHT_STEPS as f32).min(CLOUD_LIGHT_STEP_M);
    for _ in 0..CLOUD_LIGHT_STEPS {
        let low = density_at_with_wispiness(qz, params, fields, wisp);
        qz[2] += vertical_step;
        let high = density_at_with_wispiness(qz, params, fields, wisp);
        vertical += 0.5 * (low + high) * vertical_step;
    }
    let weight = smooth01(CLOUD_LOW_SUN_MAX_SIN, CLOUD_LOW_SUN_FULL_SIN, sun[2]);
    lerp(tau, tau.min(vertical), weight)
}

/// Marcha de um raio pelas nuvens + cirros. `seed` fixa o jitter (determinismo explícito).
///
/// `eye`/`dir` em metros e Z-up; o resultado compõe `céu · transmittance + radiance`.
#[must_use]
pub fn march(eye: [f32; 3], dir: [f32; 3], params: &CloudsParams, lighting: &CloudLighting, seed: u32) -> RayResult {
    let wisp = render_core::settings::effective_wispiness_value(params.variety, None);
    march_with_wispiness(eye, dir, params, lighting, seed, wisp)
}

/// [`march`] com controle explícito de `wispiness` (`0.0` = céu legado bit a bit).
#[must_use]
pub fn march_with_wispiness(eye: [f32; 3], dir: [f32; 3], params: &CloudsParams, lighting: &CloudLighting, seed: u32, wispiness: f32) -> RayResult {
    let dir = normalize3(dir);
    let sun = normalize3(lighting.sun_direction);
    let fields = production_fields();
    let wisp = wispiness.clamp(0.0, 1.0);
    let mut out = RayResult {
        radiance: [0.0; 3],
        transmittance: 1.0,
    };
    if params.thickness > 0.0 {
        let base = params.base_height;
        let top = base + params.thickness;
        if let Some((t0, t1)) = slab_interval(eye, dir, base, top, CLOUD_MAX_DISTANCE_M) {
            let max_fine_steps = CLOUD_MARCH_STEPS * 2;
            let fine_step = (t1 - t0) / max_fine_steps as f32;
            let coarse_step = 2.0 * fine_step;
            let jitter = hash01(seed);
            let mu = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2];
            let phases = phase_octaves(mu);
            let mut t = t0 + jitter * coarse_step;
            let mut in_cloud = false;
            let mut empty_fine = 0u32;
            let mut t_sum = 0.0f32;
            let mut w_sum = 0.0f32;
            let max_iters = max_fine_steps + 16;
            for _ in 0..max_iters {
                if t >= t1 || out.transmittance < CLOUD_TRANSMITTANCE_EARLY {
                    break;
                }
                let p = [eye[0] + dir[0] * t, eye[1] + dir[1] * t, eye[2] + dir[2] * t];
                if !in_cloud {
                    if density_cheap_wisp(p, params, fields, wisp) > 0.0 {
                        in_cloud = true;
                        empty_fine = 0;
                        t = (t - fine_step).max(t0);
                        continue;
                    }
                    t += coarse_step;
                } else {
                    let rho = density_at_with_wispiness(p, params, fields, wisp);
                    if rho > 0.0 {
                        empty_fine = 0;
                        let ls_lim = if wisp > 0.0 && rho < CLOUD_WISP_LOW_RHO_LIGHT_CUTOFF {
                            CLOUD_WISP_LOW_RHO_LIGHT_STEPS
                        } else {
                            CLOUD_LIGHT_MAX_STEPS
                        };
                        let tau = light_tau_with_wisp(p, params, sun, wisp, ls_lim);
                        let extinction = (-rho * fine_step).exp();
                        let source = if wisp > 0.0 {
                            let offset = layer_offset(p, params);
                            let reg = cloud_regime_at(p, offset, params.evolution);
                            let smoky_w = regime_weights(reg[0])[3] * wisp;
                            sample_light_with_wisp(p, rho, tau, params, lighting, mu, &phases, smoky_w)
                        } else {
                            sample_light_with(p, rho, tau, params, lighting, mu, &phases)
                        };
                        let weight = out.transmittance * (1.0 - extinction);
                        for (accumulated, value) in out.radiance.iter_mut().zip(source) {
                            *accumulated += value * weight;
                        }
                        out.transmittance *= extinction;
                        t_sum += t * weight;
                        w_sum += weight;
                    } else {
                        empty_fine += 1;
                        if empty_fine >= 2 {
                            in_cloud = false;
                        }
                    }
                    t += fine_step;
                }
            }
            if w_sum > 1e-6 {
                let t_avg = t_sum / w_sum;
                let aerial = (-t_avg * CLOUD_AERIAL_EXTINCTION).exp();
                for channel in &mut out.radiance {
                    *channel *= aerial;
                }
                out.transmittance = 1.0 + (out.transmittance - 1.0) * aerial;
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
            evolution: 0.0,
            layers: SkyLayers::default(),
        }
    }

    fn lighting() -> CloudLighting {
        CloudLighting {
            sun_direction: [0.0, 0.0, 1.0],
            sun_irradiance: [150.0, 180.0, 210.0],
            sky_irradiance: [20.0, 30.0, 50.0],
            sky_irradiance_top: [16.0, 24.0, 40.0],
            ground_irradiance: [10.0, 12.0, 13.0],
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

    /// Densidade 0 ⇒ nenhuma nuvem em **nenhum** ponto da laje (contrato: 0 = sem nuvem) e sombra
    /// no chão exatamente 1.
    #[test]
    fn densidade_zero_nao_gera_nuvem_em_nenhum_ponto() {
        let clouds = params(0.0);
        for iz in 0..8 {
            for iy in 0..16 {
                for ix in 0..16 {
                    let p = [ix as f32 * 350.0 - 2800.0, iy as f32 * 350.0 - 2800.0, 1200.0 + (iz as f32 + 0.5) * 100.0];
                    assert_eq!(density_at(p, &clouds), 0.0, "densidade em {p:?}");
                }
            }
        }
        assert_eq!(cloud_shadow_at([200.0, -400.0, 0.0], &clouds, &lighting()), 1.0);
    }

    #[test]
    fn perfil_vertical_zero_fora_da_camada_base_espessura() {
        let clouds = params(0.8);
        assert_eq!(density_at([0.0, 0.0, 1199.0], &clouds), 0.0);
        assert_eq!(density_at([0.0, 0.0, 2000.0], &clouds), 0.0);
        assert_eq!(vertical_profile(-0.01, 0.5), 0.0);
        assert_eq!(vertical_profile(1.5, 0.5), 0.0);
    }

    /// Perfis verticais por tipo (§4.2), com os literais da spec: estrato (kind 0) baixo e
    /// achatado, cúmulo (kind 0,5) com base reta em 0,2 e topo em 0,7, cúmulo-nimbo (kind 1) da
    /// base (0,1) ao topo (1,0). Nas bordas da faixa o perfil é exatamente 0; no platô, 1.
    #[test]
    fn perfis_por_tipo_batem_com_os_literais_da_spec() {
        // Estrato (0; 0,06; 0,13; 0,08): zero em 0 e a partir de 0,13; platô [0,06; 0,08].
        assert_eq!(vertical_profile(0.0, 0.0), 0.0);
        assert_eq!(vertical_profile(0.13, 0.0), 0.0);
        assert_eq!(vertical_profile(0.07, 0.0), 1.0);
        // Cúmulo (0; 0,2; 0,7; 0,4): zero em 0 e em 0,7; platô [0,2; 0,4].
        assert_eq!(vertical_profile(0.0, 0.5), 0.0);
        assert_eq!(vertical_profile(0.7, 0.5), 0.0);
        assert_eq!(vertical_profile(0.3, 0.5), 1.0);
        // Cúmulo-nimbo (0,1; 0,4; 1,0; 0,8): zero em 0,1 e em 1,0; platô [0,4; 0,8].
        assert_eq!(vertical_profile(0.1, 1.0), 0.0);
        assert_eq!(vertical_profile(1.0, 1.0), 0.0);
        assert_eq!(vertical_profile(0.6, 1.0), 1.0);
        // O estrato não chega ao meio da laje e o cúmulo-nimbo cobre a coluna toda.
        assert_eq!(vertical_profile(0.5, 0.0), 0.0);
        assert!(vertical_profile(0.5, 1.0) > vertical_profile(0.5, 0.0));
    }

    /// `variety` escolhe a mistura global (0 = estrato, 0,5 = cúmulo, 1 = cúmulo-nimbo) e o tipo
    /// do weather desloca em ±0,3 (`CLOUD_TYPE_DRIFT = 0,6`).
    #[test]
    fn variedade_escolhe_a_mistura_de_tipos() {
        assert_eq!(type_kind(0.0, 0.5), 0.0);
        assert_eq!(type_kind(0.5, 0.5), 0.5);
        assert_eq!(type_kind(1.0, 0.5), 1.0);
        assert!((type_kind(0.5, 0.0) - 0.2).abs() < 1e-6, "{}", type_kind(0.5, 0.0));
        assert!((type_kind(0.5, 1.0) - 0.8).abs() < 1e-6, "{}", type_kind(0.5, 1.0));
        assert_eq!(type_kind(0.1, 0.0), 0.0, "satura em 0");
        assert_eq!(type_kind(0.9, 1.0), 1.0, "satura em 1");
    }

    /// Erosão da borda (§4.1 + W31): o miolo (`ratio = 1`) nunca é erodido, a borda rasa é, e o topo é
    /// mais erodido que a base. Literais: `(r − k)/(1 − k)` com `k = força · (1 − detalhe) · (1 − r)`.
    /// W31 (2026-11-25): força base 0,22, topo 0,64 e borda linear `(1 − r)` para bordas suaves e desfiadas.
    #[test]
    fn erosao_diminui_a_cobertura_na_borda_e_mais_no_topo() {
        // Base em r = 0,7: força 0,22; edge 0,3 → k = 0,066 → 0,634/0,934 = 0,6788009.
        assert!((erode_coverage(0.7, 0.0, 0.0) - 0.678_800_9).abs() < 1e-6);
        // Topo em r = 0,7: força 0,64; edge 0,3 → k = 0,192 → 0,508/0,808 = 0,6287129.
        assert!((erode_coverage(0.7, 0.0, 1.0) - 0.628_712_9).abs() < 1e-6);
        assert!(erode_coverage(0.7, 0.0, 1.0) < erode_coverage(0.7, 0.0, 0.0), "topo tem de erodir mais");
        // Base em r = 0,5: força 0,22; edge 0,5 → k = 0,11 → 0,39/0,89 = 0,43820226.
        assert!((erode_coverage(0.5, 0.0, 0.0) - 0.438_202_26).abs() < 1e-6);
        // r = 0,2 na base mantém véu ralo (k = 0,176 → 0,024/0,824); no topo zera (k = 0,512).
        assert!((erode_coverage(0.2, 0.0, 0.0) - 0.029_126_2).abs() < 1e-6);
        assert_eq!(erode_coverage(0.2, 0.0, 1.0), 0.0);
        // No ponto de feature do Worley (detalhe = 1) não há erosão; o miolo (r = 1) nunca erode.
        assert_eq!(erode_coverage(0.5, 1.0, 1.0), 0.5);
        assert_eq!(erode_coverage(1.0, 0.0, 1.0), 1.0);
    }

    /// Bordas finas (`eroded` pequeno) formam um véu ralo (baixa densidade por metro) enquanto o
    /// miolo (`eroded = 1`) preserva massa volumosa graças ao expoente convexo `CLOUD_EDGE_POWER`.
    #[test]
    fn degradê_convexo_suaviza_bordas_e_preserva_miolo() {
        let density_at_eroded = |e: f32| CLOUD_DENSITY_BASE * CLOUD_COVERAGE_GAIN * e.powf(CLOUD_EDGE_POWER);
        let rim = density_at_eroded(0.1);
        let core = density_at_eroded(1.0);
        assert!(rim < 0.025, "borda rala precisa ficar bem tênue: {rim}");
        assert!(core > 0.30, "miolo precisa manter volume: {core}");
        assert!(core / rim > 15.0, "contraste miolo/borda {core}/{rim}");
    }

    /// Fim a fim: zerar o detalhe (erosão máxima, `detalhe = 0`) só pode **diminuir** a densidade, e
    /// diminui de fato em alguma borda.
    #[test]
    fn erosao_do_detalhe_reduz_a_densidade_na_borda() {
        let fields = production_fields();
        let sem_detalhe = CloudNoiseFields {
            shape: fields.shape.clone(),
            detail: vec![0; fields.detail.len()],
            curl: fields.curl.clone(),
        };
        let clouds = params(0.6);
        let mut estritamente_menor = false;
        for iz in 0..6 {
            for iy in 0..12 {
                for ix in 0..12 {
                    let p = [ix as f32 * 400.0 - 2200.0, iy as f32 * 400.0 - 2200.0, 1200.0 + (iz as f32 + 0.5) * 120.0];
                    let com = density_at_with(p, &clouds, fields);
                    let sem = density_at_with(p, &clouds, &sem_detalhe);
                    assert!(sem <= com + 1e-6, "erosão aumentou a densidade em {p:?}: {sem} > {com}");
                    estritamente_menor |= sem < com - 1e-6;
                }
            }
        }
        assert!(estritamente_menor, "nenhuma borda foi erodida");
    }

    /// W28-N4: o vento anda em metros (`20 · força · segundos`) no plano horizontal e entra no
    /// `offset` do weather e no domínio da forma. Literais: força 0,5 → 10 m/s; 6 h = 21 600 s ⇒
    /// 216 000 m; `offsetX = 100` e `offsetZ = -50` do contrato somam; o domínio é 1,5·800 = 1 200 m.
    #[test]
    fn vento_anda_com_o_relogio_e_bate_com_os_literais() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.wind.strength = 0.5;
        settings.atmosphere.wind.direction = 0.0;
        settings.atmosphere.clouds.offset_x = 100.0;
        settings.atmosphere.clouds.offset_z = -50.0;
        let params = CloudsParams::from_settings(&settings, 21_600.0);
        assert_eq!(params.offset, [216_100.0, -50.0]);
        // cos 0° = 1 e sin 0° = 0 em f32: 216 000 / 1 200 = 180 domínios.
        assert_eq!(params.wind_offset, [180.0, 0.0]);
        assert_eq!(params.thickness, 800.0);

        // Mesmo tempo ⇒ mesmo offset (determinismo); uma hora depois, o dobro do deslocamento.
        assert_eq!(params, CloudsParams::from_settings(&settings, 21_600.0));
        let later = CloudsParams::from_settings(&settings, 43_200.0);
        assert_eq!(later.offset, [432_100.0, -50.0]);
        assert_eq!(later.wind_offset, [360.0, 0.0]);

        // Direção 90° desloca em +y; a força escala linearmente. O `offsetX = 100` do contrato
        // permanece (cos 90° ≈ −4,37e−8 ⇒ −0,009 m).
        let mut east = settings.clone();
        east.atmosphere.wind.direction = 90.0;
        let east = CloudsParams::from_settings(&east, 21_600.0);
        assert!((east.offset[0] - 100.0).abs() < 0.02, "cos 90° ≈ 0: {}", east.offset[0]);
        assert_eq!(east.offset[1], 215_950.0);
    }

    /// W28-N5: com `clouds.auto` ligado os parâmetros das nuvens recebem o clima efetivo; desligado,
    /// a base manual sai exatamente como está no contrato.
    #[test]
    fn clima_automatico_alimenta_os_parametros_das_nuvens() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.time_of_day = 15.0;
        settings.atmosphere.date = "2026-03-21".to_owned();
        settings.atmosphere.latitude = 0.0;
        settings.atmosphere.clouds.auto = true;
        let ligado = params_with_wind(&settings, [0.0, 0.0]);
        assert!((ligado.density - 0.62).abs() < 1e-6, "{}", ligado.density);
        assert!((ligado.variety - 0.65).abs() < 1e-6, "{}", ligado.variety);
        assert!((ligado.cirrus - 0.30).abs() < 1e-6, "{}", ligado.cirrus);

        settings.atmosphere.clouds.auto = false;
        let manual = params_with_wind(&settings, [0.0, 0.0]);
        assert_eq!(manual.density, 0.4);
        assert_eq!(manual.variety, 0.5);
        assert_eq!(manual.cirrus, 0.3);
    }

    /// A densidade é determinística (FNV dos bits em três execuções) e o vento desloca o domínio.
    #[test]
    fn densidade_e_deterministica_e_o_vento_muda_o_dominio() {
        let hash = |wind: [f32; 2], evolution: f32| {
            let clouds = CloudsParams {
                base_height: 1200.0,
                thickness: 800.0,
                density: 0.6,
                variety: 0.5,
                cirrus: 0.0,
                contrails: 0,
                offset: [0.0, 0.0],
                wind_offset: wind,
                evolution,
                layers: SkyLayers::default(),
            };
            let mut hash = 0xcbf2_9ce4_8422_2325_u64;
            for iz in 0..6 {
                for iy in 0..12 {
                    for ix in 0..12 {
                        let p = [ix as f32 * 420.0 - 2500.0, iy as f32 * 420.0 - 2500.0, 1200.0 + (iz as f32 + 0.5) * 120.0];
                        for byte in density_at(p, &clouds).to_bits().to_le_bytes() {
                            hash ^= u64::from(byte);
                            hash = hash.wrapping_mul(0x0100_0000_01b3);
                        }
                    }
                }
            }
            hash
        };
        let a = hash([0.0, 0.0], 0.0);
        assert_eq!(a, hash([0.0, 0.0], 0.0));
        assert_eq!(a, hash([0.0, 0.0], 0.0));
        assert_ne!(a, 0);
        assert_ne!(a, hash([0.05, 0.0], 0.0), "o vento não deslocou o domínio");
        assert_ne!(a, hash([0.0, 0.0], 1800.0), "a evolução temporal não alterou a forma das nuvens");
        assert_eq!(hash([0.0, 0.0], 1800.0), hash([0.0, 0.0], 1800.0), "mesmo horário ⇒ mesmo céu");
    }

    /// O mapa de clima é um campo suave em [0,1]: o tipo, a cobertura e a precipitação não pulam
    /// de um ponto para o vizinho (manchas de 1–3 km, não ruído de pixel).
    #[test]
    fn weather_e_suave_e_fica_entre_zero_e_um() {
        let mut p = [0.0_f32, 0.0, 1200.0];
        for step in 0..400 {
            let w = weather(p, [0.0, 0.0]);
            let next = weather([p[0] + 25.0, p[1] + 25.0, p[2]], [0.0, 0.0]);
            for channel in 0..3 {
                assert!((0.0..=1.0).contains(&w[channel]), "canal {channel} fora de [0,1]: {}", w[channel]);
                assert!(
                    (next[channel] - w[channel]).abs() < 0.1,
                    "salto de {:.3} no canal {channel} (passo {step})",
                    (next[channel] - w[channel]).abs()
                );
            }
            p = [p[0] + 37.0, p[1] - 23.0, p[2]];
        }
    }

    /// A calibração de `CLOUD_SHAPE_GAIN`: a média do canal R do volume 128³ de produção é 0,396 e o
    /// ganho 1,25 a leva para ~0,5 (a semântica "density = cobertura" de §4.1).
    #[test]
    fn ganho_da_forma_normaliza_a_media_do_volume() {
        let fields = production_fields();
        let mut sum = 0.0;
        let mut count = 0.0;
        for iz in 0..8 {
            for iy in 0..16 {
                for ix in 0..16 {
                    let p = [(ix as f32 + 0.5) / 16.0, (iy as f32 + 0.5) / 16.0, (iz as f32 + 0.5) / 8.0];
                    sum += fields.sample_shape(p)[0];
                    count += 1.0;
                }
            }
        }
        let mean = sum / count;
        assert!((mean - 0.396).abs() < 0.02, "média da forma {mean}");
        let normalized = mean * CLOUD_SHAPE_GAIN;
        assert!((0.48..=0.52).contains(&normalized), "média normalizada {normalized}");
    }

    #[test]
    fn transmitancia_cai_com_a_densidade() {
        let eye = [0.0, 0.0, 0.0];
        // Com o mapa de clima novo um raio qualquer pode passar numa clareira ou atravessar uma
        // nuvem tão densa que o *early out* de 0,001 truncaria a marcha; o teste precisa de um raio
        // que cruze uma nuvem fina (T > 0,05 até em densidade 1).
        let dir = direcao_com_nuvem_fina(eye, &params(1.0));
        let mut previous = 1.0f32;
        let mut quedas = 0;
        for step in 0..=10 {
            let result = march(eye, dir, &params(step as f32 / 10.0), &lighting(), 7);
            assert!((0.0..=1.0).contains(&result.transmittance), "transmitância {}", result.transmittance);
            assert!(
                result.transmittance <= previous + 1e-6,
                "densidade {} subiu a transmitância: {:.6} > {:.6}",
                step as f32 / 10.0,
                result.transmittance,
                previous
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

    /// Primeira direção de uma lista fixa cujo raio atravessa nuvem (transmitância < 0,9): com as
    /// manchas de 1–3 km do `weather` (W28-N3) um raio qualquer pode passar entre nuvens, e os
    /// testes precisam de um que acerte.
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

    /// Direção que cruza uma nuvem **fina**: `0,05 < T < 0,9` na densidade dada. Evita o *early
    /// out* de 0,001 da marcha, que truncaria a comparação entre densidades.
    fn direcao_com_nuvem_fina(eye: [f32; 3], clouds: &CloudsParams) -> [f32; 3] {
        for x in -8..=8 {
            for y in -8..=8 {
                let dir = normalize3([x as f32 * 0.25, y as f32 * 0.25, 1.0]);
                let transmittance = march(eye, dir, clouds, &lighting(), 7).transmittance;
                if (0.05..0.9).contains(&transmittance) {
                    return dir;
                }
            }
        }
        panic!("nenhuma direção da lista cruza nuvem fina");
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
        // Beer–Lambert neutro (2026-11-25): exp(−τ) igual nos três canais; exp(−1) = 0,367 879 44.
        assert_eq!(sun_attenuation(0.0), [1.0, 1.0, 1.0]);
        for channel in sun_attenuation(1.0) {
            assert!((channel - 0.367_879_44).abs() < 1e-6, "{channel}");
        }
    }

    /// W25a + W31: abaixo de ~3° a nuvem se dissolve no céu (fade) e acima de 30 km de caminho não
    /// há mais marcha. Literais do alcance de 30 km e do fade `smoothstep(0, sin 3°, dir.z)`.
    #[test]
    fn horizonte_esmaece_e_a_distancia_da_marcha_termina_em_vinte_km() {
        let clouds = params(0.8);
        let horizontal = march([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], &clouds, &lighting(), 7);
        assert_eq!(horizontal.transmittance, 1.0);
        assert_eq!(horizontal.radiance, [0.0, 0.0, 0.0]);
        // 1,72°: t0 = 1200/0,03 = 40 000 m > 30 000 m — nenhuma amostra.
        let rasante = march([0.0, 0.0, 0.0], normalize3([1.0, 0.0, 0.03]), &clouds, &lighting(), 7);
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

    /// Iluminação de um horário real (sol, céu e chão das LUTs de Bruneton/múltiplo).
    fn lighting_at(time: f64) -> CloudLighting {
        let mut settings = RenderSettings::default();
        settings.atmosphere.time_of_day = time;
        CloudLighting::from_settings(&settings)
    }

    /// Ponto na altura relativa `h` da laje de [`params`].
    fn at(h: f32) -> [f32; 3] {
        [0.0, 0.0, 1200.0 + h * 800.0]
    }

    /// Meio-dia (equinócio no equador, sol a pino): o topo recebe sol quase sem extinção e a base,
    /// abaixo de quase toda a laje, só recebe o ambiente azulado do céu e o chão. O topo tem de ser
    /// mais claro que a base e não pode ganhar tinta própria (o "branco" deste espaço RGB é o
    /// espectro solar; a nuvem tem de refleti-lo, não tingi-lo).
    #[test]
    fn meio_dia_topo_mais_claro_que_a_base_e_sem_tinta_propria() {
        let noon = lighting_at(12.0);
        let clouds = params(0.6);
        let top = sample_light(at(0.9), 0.05, 0.5, &clouds, &noon, 1.0);
        let base = sample_light(at(0.1), 0.05, 20.0, &clouds, &noon, 1.0);
        assert!(
            luminance(top) > 2.0 * luminance(base),
            "topo {:?} não é mais claro que a base {:?}",
            luminance(top),
            luminance(base)
        );
        // A razão entre canais do topo bate com a do sol do meio-dia dentro de 5 % por canal.
        for channel in [0, 2] {
            let tinted = top[channel] / top[1];
            let sun = noon.sun_irradiance[channel] / noon.sun_irradiance[1];
            assert!((tinted - sun).abs() <= 0.05 * sun, "canal {channel}: topo {tinted}, sol {sun}");
        }
    }

    /// A nuvem não pode ficar cinza por dentro: a 4ª oitava a τ = 10 entrega mais de 100× a luz do
    /// espalhamento simples (o miolo iluminado por espalhamento múltiplo).
    #[test]
    fn oitavas_deixam_o_miolo_da_nuvem_branco() {
        let single = sun_octaves(10.0, 0.0, 1)[1];
        let multiple = sun_octaves(10.0, 0.0, 4)[1];
        assert!(multiple > 100.0 * single, "múltiplo {multiple} vs simples {single}");
        // As oitavas não tingem: com fase e extinção neutras os três canais são iguais.
        let sum = sun_octaves(3.0, 0.3, 4);
        assert!((sum[0] - sum[1]).abs() < 1e-6 * sum[1].abs(), "{sum:?}");
        assert!((sum[2] - sum[1]).abs() < 1e-6 * sum[1].abs(), "{sum:?}");
    }

    /// Contraluz (sol atrás da nuvem, μ = 1): a borda fina tem quase toda a luz do sol; o centro,
    /// atravessado por 20 de profundidade óptica, fica escuro. A borda tem de ser bem mais clara.
    #[test]
    fn contraluz_deixa_a_borda_mais_clara_que_o_centro() {
        let noon = lighting_at(12.0);
        let clouds = params(0.6);
        let edge = sample_light(at(0.5), 0.01, 0.05, &clouds, &noon, 1.0);
        let center = sample_light(at(0.5), 0.12, 20.0, &clouds, &noon, 1.0);
        assert!(
            luminance(edge) > 10.0 * luminance(center),
            "borda {:?} vs centro {:?}",
            luminance(edge),
            luminance(center)
        );
    }

    /// 17:30: o sol atravessa mais atmosfera e chega dourado; o topo visto contra ele fica mais
    /// vermelho que ao meio-dia (razão R/B maior, e acima de 1).
    #[test]
    fn fim_da_tarde_avermelha_o_topo() {
        let noon = lighting_at(12.0);
        let dusk = lighting_at(17.5);
        let clouds = params(0.6);
        let top_noon = sample_light(at(0.9), 0.05, 0.5, &clouds, &noon, 0.95);
        let top_dusk = sample_light(at(0.9), 0.05, 0.5, &clouds, &dusk, 0.95);
        let razao = |rgb: [f32; 3]| rgb[0] / rgb[2].max(1e-6);
        assert!(razao(top_dusk) > 1.0, "topo do fim da tarde não dourado: {top_dusk:?}");
        assert!(
            razao(top_dusk) > razao(top_noon),
            "R/B topo 17:30 {:.3} vs meio-dia {:.3}",
            razao(top_dusk),
            razao(top_noon)
        );
    }

    /// Cenário da REF-praca (São Paulo, 21/03): às 17:30 o sol fica a ~8° (sin = 0,145).
    fn lighting_at_sp(time: f64) -> CloudLighting {
        let mut settings = RenderSettings::default();
        settings.atmosphere.date = "2026-03-21".to_owned();
        settings.atmosphere.latitude = -23.55;
        settings.atmosphere.longitude = -46.63;
        settings.atmosphere.time_zone = -3;
        settings.atmosphere.time_of_day = time;
        CloudLighting::from_settings(&settings)
    }

    /// W28-N2b: com o sol a 8° a luz chegava à nuvem como irradiância de **plano horizontal**
    /// (×sin 8° ≈ 0,145) e a marcha de luz atravessava a laje no rasante (τ ≈ 3,3), então até o
    /// topo virava silhueta cinza. O fluxo perpendicular ao feixe e o limite de τ pela coluna
    /// vertical devolvem o topo dourado: medido, razão 2,03 sobre o céu na mesma direção e
    /// R/B = 1,96 (τ = 2,11). Sem as duas correções a razão ficava abaixo de 0,2.
    #[test]
    fn fim_da_tarde_o_topo_virado_para_o_sol_ganha_do_ceu() {
        let dusk = lighting_at_sp(17.5);
        let clouds = params(0.6);
        // Ponto denso no alto da laje (o topo que o sol rasante ilumina): busca numa grade fixa, porque a
        // densidade da W28-N3 (texturas Perlin-Worley e tipos) mudou onde ficam as colunas densas.
        let top = (-40..=40)
            .flat_map(|i| (-40..=40).map(move |j| (i, j)))
            .flat_map(|(i, j)| [0.5_f32, 0.6, 0.7, 0.8, 0.88].map(move |h| [i as f32 * 150.0, j as f32 * 150.0, 1200.0 + h * 800.0]))
            // Entre os pontos com nuvem (ρ > 0,1), o mais iluminado pelo sol (menor τ): a borda/topo virado para ele.
            .filter(|p| density_at(*p, &clouds) > 0.1)
            .min_by(|p, q| light_tau(*p, &clouds, dusk.sun_direction).total_cmp(&light_tau(*q, &clouds, dusk.sun_direction)))
            .expect("nenhum ponto com nuvem na grade");
        let rho = density_at(top, &clouds);
        assert!(rho > 0.1, "sem nuvem no ponto do teste: ρ = {rho}");
        let tau = light_tau(top, &clouds, dusk.sun_direction);
        assert!(tau < 2.5, "τ do sol no topo {tau} (rasante sem o limite vertical dava ~3,3)");
        let cloud = sample_light(top, rho, tau, &clouds, &dusk, 1.0);
        let sky = crate::bruneton_cpu::sky_radiance_cpu(0.0, dusk.sun_direction, dusk.sun_direction);
        let razao = luminance(cloud) / luminance(sky);
        assert!(razao >= 1.2, "topo {cloud:?} vs céu {sky:?} (razão {razao:.2})");
        assert!(cloud[0] / cloud[2] > 1.3, "topo não dourado: {:?} (R/B {:.2})", cloud, cloud[0] / cloud[2]);
    }

    /// Ao meio-dia (equador de 21/03, sol a pino) nada muda: a irradiância perpendicular ao feixe
    /// é a mesma do plano horizontal com μ_s = 1 e a correção de rasante só entra abaixo de 30°.
    /// Os literais são os do código anterior (medidos antes da W28-N2b), tolerância de 5 %.
    #[test]
    fn meio_dia_nao_muda_mais_de_cinco_por_cento() {
        const ANTES: [f32; 3] = [100_812.734, 118_091.15, 110_302.59];
        const TOPO_ANTES: [f32; 3] = [168_377.78, 198_675.8, 189_247.55];
        let noon = lighting_at(12.0);
        assert!(noon.sun_direction[2] > 0.999, "o cenário do teste precisa do sol a pino");
        for (channel, antes) in ANTES.iter().enumerate() {
            let relative = (noon.sun_irradiance[channel] - antes).abs() / antes;
            assert!(relative <= 0.05, "canal {channel}: {:.4} de mudança no sol", relative);
        }
        // O mesmo no meio-dia da REF-praca (São Paulo, sol a 66°): o gate de sol baixo mantém o
        // fluxo de camada horizontal que estava calibrado.
        const SP_ANTES: [f32; 3] = [92_016.65, 107_123.945, 99_171.61];
        let noon_sp = lighting_at_sp(12.0);
        for (channel, antes) in SP_ANTES.iter().enumerate() {
            let relative = (noon_sp.sun_irradiance[channel] - antes).abs() / antes;
            assert!(relative <= 0.05, "São Paulo, canal {channel}: {:.4} de mudança", relative);
        }
        let clouds = params(0.6);
        let top = sample_light(at(0.9), 0.05, 0.5, &clouds, &noon, 1.0);
        for (channel, antes) in TOPO_ANTES.iter().enumerate() {
            let relative = (top[channel] - antes).abs() / antes;
            assert!(relative <= 0.05, "canal {channel}: {:.4} de mudança no topo", relative);
        }
        // Com o sol a pino a correção de rasante nem é calculada (`sun.z ≥ 0,5`): τ da diagonal.
        let diagonal = light_tau(at(0.9), &clouds, noon.sun_direction);
        let vertical = light_tau(at(0.9), &clouds, [0.0, 0.0, 1.0]);
        assert!(
            (diagonal - vertical).abs() <= 0.05 * vertical,
            "τ do topo ao meio-dia mudou: {diagonal} vs {vertical}"
        );
    }

    /// Meia-noite: sol e céu da LUT zeram; a nuvem não brilha (≤ 1 % do meio-dia).
    #[test]
    fn meia_noite_a_nuvem_nao_brilha() {
        let noon = lighting_at(12.0);
        let night = lighting_at(0.0);
        let clouds = params(0.6);
        let day = sample_light(at(0.9), 0.05, 0.5, &clouds, &noon, 1.0);
        let dark = sample_light(at(0.9), 0.05, 0.5, &clouds, &night, 1.0);
        assert!(
            luminance(dark) <= 0.01 * luminance(day),
            "noite {:?} vs dia {:?}",
            luminance(dark),
            luminance(day)
        );
    }

    /// Uma oitava é exatamente o espalhamento simples anterior: `exp(−τ)·fase(μ)` em τ = μ = 1
    /// vale `0,36787944 · 2,519953 = 0,9270389` (literais de `sun_attenuation` e `phase_cloud`).
    #[test]
    fn uma_oitava_reproduz_o_espalhamento_simples() {
        let expected = 0.927_038_9;
        for channel in sun_octaves(1.0, 1.0, 1) {
            assert!((channel - expected).abs() < 1e-4, "canal {channel} vs {expected}");
        }
        // Zero oitavas cai na mesma conta de uma.
        assert_eq!(sun_octaves(1.0, 1.0, 0), sun_octaves(1.0, 1.0, 1));
    }

    /// Beer-powder: o escurecimento só aparece na borda opticamente fina e iluminada de frente
    /// (μ = −1). No miolo (ρ = 0,12) quase não escurece e no contraluz (μ = 1) não escurece nada.
    #[test]
    fn beer_powder_escurece_so_a_borda_fina_de_frente() {
        assert!((powder(0.0, -1.0) - 0.5).abs() < 1e-6, "borda no piso: {}", powder(0.0, -1.0));
        assert!(powder(0.12, -1.0) > 0.99, "miolo escureceu: {}", powder(0.12, -1.0));
        assert_eq!(powder(0.0, 1.0), 1.0, "contraluz não pode escurecer");
        assert!(powder(0.0, -1.0) < powder(0.0, 0.0), "de frente tem de escurecer mais que de lado");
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

    /// W61: o vento por camada — cúmulos = superfície; topo da laje 1,5×; cirros 2,5× girados +25°.
    /// Literais: 10 m de vento ⇒ topo 15 m; cirros 25·(cos 25°, sin 25°) =
    /// (22,657695; 10,565457) m, ângulo 25°.
    #[test]
    fn vento_por_camada_bate_com_os_literais() {
        let wind = [10.0, 0.0];
        assert_eq!(top_layer_wind_m(wind), [15.0, 0.0]);
        let cirrus = cirrus_layer_wind_m(wind);
        assert!((cirrus[0] - 22.657_695).abs() < 1e-3, "{cirrus:?}");
        assert!((cirrus[1] - 10.565_457).abs() < 1e-3, "{cirrus:?}");
        assert!((cirrus[1].atan2(cirrus[0]).to_degrees() - 25.0).abs() < 1e-3, "giro {cirrus:?}");
        // A direção +y também escala e as camadas são lineares no vento.
        assert_eq!(top_layer_wind_m([0.0, 8.0]), [0.0, 12.0]);
        let dobro = cirrus_layer_wind_m([20.0, 0.0]);
        assert!((dobro[0] - 2.0 * cirrus[0]).abs() < 1e-4);
        assert!((dobro[1] - 2.0 * cirrus[1]).abs() < 1e-4);
        // Vento nulo: nenhuma camada anda.
        assert_eq!(cirrus_layer_wind_m([0.0, 0.0]), [0.0, 0.0]);
        // O cisalhamento dentro da laje é 0,5× o vento, limitado a meio domínio (rodada 2):
        // 0,02 domínio ⇒ 0,01; vento acumulado de 1 000 domínios ⇒ 0,5 (o teto).
        let pequeno = CloudsParams {
            wind_offset: [0.02, -0.04],
            ..CloudsParams::default()
        };
        assert_eq!(layer_shear_domain(&pequeno), [0.01, -0.02]);
        let grande = CloudsParams {
            wind_offset: [1_000.0, -800.0],
            ..CloudsParams::default()
        };
        assert_eq!(layer_shear_domain(&grande), [0.5, -0.5]);
        let enorme = CloudsParams {
            wind_offset: [5_000.0, 0.0],
            ..CloudsParams::default()
        };
        assert_eq!(layer_shear_domain(&enorme), [0.5, 0.0]);
    }

    /// W61: o clima macro (célula de ~45 km) não se repete em 50 km. Limiares literais: a macro muda
    /// mais de 0,05 e a cobertura mais de 0,02 entre pontos a 50 km.
    #[test]
    fn clima_macro_nao_se_repete_em_50_km() {
        let z = 1600.0;
        let offset = [0.0, 0.0];
        let base = macro_value_at([0.0, 0.0, z], offset);
        let next = macro_value_at([50_000.0, 0.0, z], offset);
        assert!((base - next).abs() > 0.05, "macro em 50 km {base} vs {next}");
        let w0 = weather([0.0, 0.0, z], offset);
        let w1 = weather([50_000.0, 0.0, z], offset);
        assert!((w0[1] - w1[1]).abs() > 0.02, "cobertura em 50 km {} vs {}", w0[1], w1[1]);
        // Nenhum par consecutivo a 50 km coincide (não há um período escondido).
        for k in 0..6 {
            let a = macro_value_at([k as f32 * 50_000.0, 0.0, z], offset);
            let b = macro_value_at([(k + 1) as f32 * 50_000.0, 0.0, z], offset);
            assert!((a - b).abs() > 0.01, "macro periódica em 50 km: {a} vs {b}");
        }
    }

    /// W61: a cobertura média fica estável com o ciclo de vida — o tempo muda **onde** há nuvem, não
    /// a quantidade média. Literal: |média(t = 0) − média(t = 1 h)| ≤ 0,02.
    #[test]
    fn cobertura_media_estavel_no_tempo() {
        let (mut sum0, mut sum1, mut count) = (0.0_f32, 0.0_f32, 0.0_f32);
        for iy in 0..24 {
            for ix in 0..24 {
                let p = [ix as f32 * 2200.0 - 25_000.0, iy as f32 * 2200.0 - 25_000.0, 1600.0];
                sum0 += weather_at(p, [0.0, 0.0], 0.0)[1];
                sum1 += weather_at(p, [0.0, 0.0], 3600.0)[1];
                count += 1.0;
            }
        }
        let mean0 = sum0 / count;
        let mean1 = sum1 / count;
        assert!((0.2..0.8).contains(&mean0), "média fora da faixa: {mean0}");
        assert!((mean0 - mean1).abs() <= 0.02, "média mudou com o tempo: {mean0} vs {mean1}");
    }

    /// W61: o ciclo de vida faz nuvens aparecerem e sumirem no lugar (além da advecção): em 2 h de
    /// time-lapse a cobertura de alguma amostra muda mais de 0,05 e alguma cruza o meio (0,45↔0,55).
    #[test]
    fn evolucao_faz_nuvem_nascer_e_dissipar() {
        let (mut mudou, mut cruzou) = (false, false);
        for iy in 0..16 {
            for ix in 0..16 {
                let p = [ix as f32 * 3000.0 - 24_000.0, iy as f32 * 3000.0 - 24_000.0, 1600.0];
                let a = weather_at(p, [0.0, 0.0], 0.0)[1];
                let b = weather_at(p, [0.0, 0.0], 7200.0)[1];
                mudou |= (a - b).abs() > 0.05;
                cruzou |= (a < 0.45 && b > 0.55) || (a > 0.55 && b < 0.45);
            }
        }
        assert!(mudou, "a evolução não mudou a cobertura");
        assert!(cruzou, "nenhuma nuvem nasceu ou se dissipou");
    }

    /// W61: a segunda oitava da forma (escala 0,47, girada 37°) quebra a repetição de 1 domínio:
    /// `shape_value(d)` e `shape_value(d + 1 domínio em X)` diferem (com uma oitava seriam iguais).
    #[test]
    fn forma_nao_repete_no_proximo_dominio() {
        let fields = production_fields();
        let mut diferentes = 0;
        for k in 0..16 {
            let d = [0.13 + k as f32 * 0.037, 0.42 - k as f32 * 0.021, 0.27 + k as f32 * 0.013];
            let a = shape_value(d, fields);
            let b = shape_value([d[0] + 1.0, d[1], d[2]], fields);
            assert!((a - b).abs() > 1e-3, "forma repetiu em {d:?}: {a} vs {b}");
            diferentes += i32::from((a - b).abs() > 0.02);
        }
        assert!(diferentes >= 8, "poucas amostras mudaram: {diferentes}/16");
    }

    /// W61 (rodada 2): o ruído macro do clima é **suave** — a derivada é limitada. Literal: entre
    /// dois pontos a 100 m a macro muda no máximo 0,02 (teórico ~0,006: 1,5/célula de 45 km).
    #[test]
    fn clima_macro_e_suave_com_derivada_limitada() {
        let z = 1600.0;
        let offset = [0.0, 0.0];
        let delta = 100.0_f32;
        let mut maior = 0.0_f32;
        for iy in 0..20 {
            for ix in 0..20 {
                let p = [ix as f32 * 2500.0 - 25_000.0, iy as f32 * 2500.0 - 25_000.0, z];
                let a = macro_value_at(p, offset);
                for b in [macro_value_at([p[0] + delta, p[1], z], offset), macro_value_at([p[0], p[1] + delta, z], offset)] {
                    maior = maior.max((a - b).abs());
                }
            }
        }
        assert!(maior <= 0.02, "macro variou {maior} em {delta} m");
    }

    /// W61 (rodada 2): cobertura do hemisfério ao **meio-dia**, densidade 0,4 (padrão do painel): a
    /// fração de direções com transmitância < 0,9 fica entre 15 % e 30 % (céu separado, não camada
    /// contínua). Literal medido: 0,229.
    #[test]
    fn cobertura_do_hemisferio_ao_meio_dia_fica_entre_15_e_30_por_cento() {
        let settings = RenderSettings::default();
        let seconds = 43_200.0;
        let noon = params_with_wind_and_time(&settings, wind_displacement_m(&settings.atmosphere.wind, seconds), seconds);
        assert_eq!(noon.density, 0.4);
        let (mut covered, mut total) = (0u32, 0u32);
        for ia in 0..16u32 {
            for ie in 0..6u32 {
                let az = (ia as f32 + 0.5) / 16.0 * std::f32::consts::TAU;
                let elev = ((ie as f32 + 0.5) / 6.0) * std::f32::consts::FRAC_PI_2;
                let dir = [az.cos() * elev.cos(), az.sin() * elev.cos(), elev.sin()];
                if march([0.0, 0.0, 0.0], dir, &noon, &lighting(), 7).transmittance < 0.9 {
                    covered += 1;
                }
                total += 1;
            }
        }
        let frac = covered as f32 / total as f32;
        assert!((0.15..=0.30).contains(&frac), "cobertura do hemisfério ao meio-dia: {frac}");
    }

    #[test]
    fn wispiness_zero_reproduz_legado_e_padrao_cria_cauda_semitransparente() {
        let mut p = params(0.5);
        let light = lighting();
        let fields = production_fields();
        let dir_sample = normalize3([0.25, -0.15, 0.95]);
        assert_eq!(
            hash_result(&march_with_wispiness([0.0, 0.0, 0.0], dir_sample, &p, &light, 11, 0.0)),
            hash_result(&march_with_wispiness([0.0, 0.0, 0.0], dir_sample, &p, &light, 11, -0.5))
        );
        // Com variety = 0, effective_wispiness = 0 => march e march_with_wispiness(0.0) são bit-a-bit idênticos.
        p.variety = 0.0;
        assert_eq!(
            hash_result(&march([0.0, 0.0, 0.0], dir_sample, &p, &light, 11)),
            hash_result(&march_with_wispiness([0.0, 0.0, 0.0], dir_sample, &p, &light, 11, 0.0))
        );

        // Na grade horizontal, wispiness = 0.6 deve gerar tanto regiões densas quanto regiões esfumaçadas.
        let p_mix = params(0.55);
        let (mut dense_n, mut smoky_n, mut semi_off, mut semi_on) = (0u32, 0u32, 0u32, 0u32);
        let (mut max_off, mut max_on) = (0.0f32, 0.0f32);
        for iy in 0..24 {
            for ix in 0..24 {
                let pt = [ix as f32 * 1200.0 - 14_000.0, iy as f32 * 1200.0 - 14_000.0, 1500.0];
                let rw = regime_weights(cloud_regime_at(pt, [0.0, 0.0], 0.0)[0]);
                if rw[0] > 0.6 {
                    dense_n += 1;
                }
                if rw[3] > 0.6 {
                    smoky_n += 1;
                }
                let d0 = density_at_with_wispiness(pt, &p_mix, fields, 0.0);
                let d1 = density_at_with_wispiness(pt, &p_mix, fields, 0.6);
                max_off = max_off.max(d0);
                max_on = max_on.max(d1);
                if (0.002..=0.045).contains(&d0) {
                    semi_off += 1;
                }
                if (0.002..=0.045).contains(&d1) {
                    semi_on += 1;
                }
            }
        }
        assert!(dense_n > 10 && smoky_n > 10, "regimes pouco diversos: dense={dense_n} smoky={smoky_n}");
        assert!(max_on > 0.05 && max_off > 0.05, "perda de núcleo denso: {max_on} vs {max_off}");
        assert!(semi_on >= semi_off, "cauda fina não cresceu: {semi_on} < {semi_off}");

        // Monotonicidade: density = 0 dá densidade zero mesmo com wispiness = 1.0.
        let p_zero = params(0.0);
        for ix in -4..=4 {
            assert_eq!(density_at_with_wispiness([ix as f32 * 2500.0, 0.0, 1500.0], &p_zero, fields, 1.0), 0.0);
        }
    }
}
