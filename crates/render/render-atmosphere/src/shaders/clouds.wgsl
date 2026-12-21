// W14b — nuvens volumétricas: densidade Nubis (W28-N3) com mapa de clima e perfil vertical por tipo
// (§4.1–§4.2), forma pelo volume Perlin-Worley 128³ e erosão pelo detalhe 32³ com curl, marcha e
// iluminação do sol/ambiente (§4.3), cirros (§4.4) e sombra de nuvem no chão (§2.6) como escalar. A
// referência é `clouds_cpu.rs` (mesma matemática); o módulo é independente do frame graph — o
// coordenador liga depois.
//
// Saídas (W25a): `cs_clouds` grava um **bloco** do mapa equiretangular do hemisfério (radiância em
// cd/m² linear e transmitância) por direção; `cs_cloud_shadow` grava um bloco do mapa 2D da sombra
// no chão. As texturas são `Rgba32Float` escritas por storage (nada de pixel no protocolo) e a
// composição amostra por direção/posição, nunca um escalar único.
//
// O módulo `cloud_noise.wgsl` (W28-N1, grupo 2) é concatenado **antes** deste arquivo por
// `clouds.rs`: a densidade amostra forma, detalhe e curl dele.
//
// Desvios declarados: laje horizontal local (Z-up) em vez da casca esférica; mapa de clima e cirros
// procedurais com semente fixa; `contrails` desligado; a base escura vem do ganho de precipitação
// (o canal R do weather virou o tipo).
//
// W61 (2026-11-27): vento por camada (cúmulos na superfície, topo a 1,5× e cirros a 2,5× girados
// +25°), clima com uma segunda escala de dezenas de km e ciclo de vida da cobertura no tempo; a
// forma 128³ é amostrada em duas oitavas (escala/rotação) para quebrar a repetição.

const PI: f32 = 3.14159265358979;

// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 (2026-11-25) — densidade base calibrada (0,105 m⁻¹).
const CLOUD_DENSITY_BASE: f32 = 0.105;
// spec: SPEC-ATMOSFERA-V2 §4.1 — escala do weather: 0,7·xz/10 000 m.
const CLOUD_WEATHER_SCALE: f32 = 0.00007;
// spec: SPEC-ATMOSFERA-V2 §4.1 — domínio do ruído 3D: mundo/(1,5·thickness).
const CLOUD_NOISE_DOMAIN: f32 = 1.5;
// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 — limiar do ruído na razão de cobertura (0,62).
const CLOUD_COVERAGE_NOISE: f32 = 0.62;
// spec: SPEC-ATMOSFERA-V2 §4.1 — cobertura mínima para amostrar (0,01).
const CLOUD_COVERAGE_MIN: f32 = 0.01;
// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 — fator 3,3 do remap da cobertura.
const CLOUD_COVERAGE_GAIN: f32 = 3.3;
// fonte: calibração visual W31 (2026-11-25) — expoente convexo da borda para degradê longo e suave.
const CLOUD_EDGE_POWER: f32 = 1.28;
// spec: SPEC-ATMOSFERA-V2 §4.1 — denominador 1,000001 do remap da cobertura.
const CLOUD_COVERAGE_EPSILON: f32 = 1.000001;
// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 — o limiar sobe 0,35·h com a altura.
const CLOUD_COVERAGE_HEIGHT: f32 = 0.35;
// fonte: calibração visual W31 (2026-11-25) — fator de escala de `density` no limiar do fBm.
const CLOUD_DENSITY_SCALE: f32 = 1.62;
// fonte: calibração visual W31 (2026-11-25) — perspectiva aérea das nuvens distantes (m⁻¹).
const CLOUD_AERIAL_EXTINCTION: f32 = 0.000018;
// spec: SPEC-ATMOSFERA-V2 §2.5 — Beer–Lambert da nuvem, neutro: exp(−τ).
// fonte: conferência em GPU de 2026-11-25 — as oitavas fazem o múltiplo espalhamento; a extinção é a física.
const CLOUD_SUN_ATTENUATION_R: f32 = 1.0;
const CLOUD_SUN_ATTENUATION_G: f32 = 1.0;
const CLOUD_SUN_ATTENUATION_B: f32 = 1.0;
// spec: SPEC-ATMOSFERA-V2 §2.5 — ganho cromático da atenuação (2; 0,8; 0,4).
const CLOUD_SUN_GAIN_R: f32 = 1.0;
const CLOUD_SUN_GAIN_G: f32 = 1.0;
const CLOUD_SUN_GAIN_B: f32 = 1.0;
// spec: SPEC-ATMOSFERA-V2 §2.5 — powder: exp(−80·dC).
const CLOUD_POWDER_DENSITY: f32 = 80.0;
// fonte: Schneider/Nubis (SIGGRAPH 2015) — força do powder e piso da borda fina.
const CLOUD_POWDER_STRENGTH: f32 = 0.5;
const CLOUD_POWDER_FLOOR: f32 = 0.5;
// spec: SPEC-ATMOSFERA-V2 §2.2 — fase HG dual-lobe g = (−0,2; 0,8), peso 0,7 no frontal.
const CLOUD_PHASE_G_BACK: f32 = -0.2;
const CLOUD_PHASE_G_FORWARD: f32 = 0.8;
const CLOUD_PHASE_WEIGHT: f32 = 0.7;
// spec: SPEC-ATMOSFERA-V2 §2.2 — μ escalado por canal (1; 0,9; 0,81) — fase cromática.
const CLOUD_PHASE_CHANNEL_R: f32 = 1.0;
const CLOUD_PHASE_CHANNEL_G: f32 = 1.0;
const CLOUD_PHASE_CHANNEL_B: f32 = 1.0;
// fonte: Wrenninge (SIGGRAPH 2013/2015) — oitavas do múltiplo espalhamento: a^i extinção, b^i
// espalhamento e c^i excentricidade da fase.
const CLOUD_MS_OCTAVES: u32 = 4u;
const CLOUD_MS_EXTINCTION: f32 = 0.5;
const CLOUD_MS_SCATTERING: f32 = 0.5;
const CLOUD_MS_ECCENTRICITY: f32 = 0.5;
// spec: SPEC-ATMOSFERA-V2 §2.5 + calibração W31 — ambiente 0,23·LUT_irr.
const CLOUD_AMBIENT: f32 = 0.23;
const CLOUD_AMBIENT_BASE: f32 = 0.8;
const CLOUD_AMBIENT_GAIN: f32 = 1.5;
const CLOUD_AMBIENT_BIAS: f32 = 0.1;
// spec: SPEC-ATMOSFERA-V2 §2.5 + calibração W31 — passo inicial da marcha de luz exponencial (8,5 m).
const CLOUD_LIGHT_STEP_M: f32 = 8.5;
// fonte: calibração visual W31 (2026-11-25) — crescimento geométrico da marcha de luz (1,50×).
const CLOUD_LIGHT_STEP_GROWTH: f32 = 1.50;
// fonte: calibração visual W31 (2026-11-25) — teto de passos na marcha de luz exponencial.
const CLOUD_LIGHT_MAX_STEPS: u32 = 8u;
// spec: SPEC-ATMOSFERA-V2 §2.5 — passos da marcha de luz no preset `high` (12).
const CLOUD_LIGHT_STEPS: u32 = 12u;
// fonte: W28-N2b (2026-11-25) — acima desta altura relativa o τ do sol também é limitado pela coluna
// vertical até o topo (a face superior da nuvem é convexa): no rasante a laje plana apagava o topo.
const CLOUD_LIGHT_VERTICAL_FROM_H: f32 = 0.5;
// fonte: W28-N2b (2026-11-25) — a correção de rasante só entra com o sol abaixo de 30° (`sun.z < 0.5`)
// e é plena a ~17° (`sin`); acima disso o modelo de camada horizontal calibrado (fluxo no plano e
// marcha de luz na diagonal) vale e o meio-dia fica intacto. Gate do τ vertical e do fluxo do sol.
const CLOUD_LOW_SUN_MAX_SIN: f32 = 0.5;
const CLOUD_LOW_SUN_FULL_SIN: f32 = 0.3;
// spec: SPEC-ATMOSFERA-V2 §8.4 — passos da marcha de nuvem no preset `high` (96).
const CLOUD_MARCH_STEPS: u32 = 96u;
// spec: SPEC-ATMOSFERA-V2 §2.5 — early out da transmitância (0,001).
const CLOUD_TRANSMITTANCE_EARLY: f32 = 0.001;
// spec: SPEC-ATMOSFERA-V2 §2.6 — passos da sombra de nuvem (100) e força (default 1).
const CLOUD_SHADOW_STEPS: u32 = 100u;
const CLOUD_SHADOW_STRENGTH: f32 = 1.0;
// spec: SPEC-ATMOSFERA-V2 §4.4 + calibração W31 — cirros translúcidos e estriados.
const CIRRUS_GAIN_LOW: f32 = 0.12;
const CIRRUS_GAIN_HIGH: f32 = 0.07;
const CIRRUS_THRESHOLD_LOW: f32 = 0.36;
const CIRRUS_THRESHOLD_HIGH: f32 = 0.46;
const CIRRUS_LIGHT_TAU: f32 = 0.002;
const CIRRUS_EXTINCTION: f32 = 1.0;
// spec: SPEC-ATMOSFERA-V2 §4.4 — 0,8·dir/(|dir.z|+0,02), 3e−4 do offset e 0,03/0,02 do ruído.
const CIRRUS_UV_SCALE: f32 = 0.8;
const CIRRUS_HORIZON_EPS: f32 = 0.02;
const CIRRUS_OFFSET_SCALE: f32 = 0.0003;
const CIRRUS_NOISE_LOW: f32 = 0.03;
const CIRRUS_NOISE_HIGH: f32 = 0.02;
const CIRRUS_NOISE_OFFSET_LOW: f32 = 0.03;
const CIRRUS_NOISE_OFFSET_HIGH: f32 = 0.005;
// spec: SPEC-ATMOSFERA-V2 §4.4 — textura dos cirros em 0,5·uv (R) e 0,4·uv (G).
const CIRRUS_TEX_LOW: f32 = 0.5;
const CIRRUS_TEX_HIGH: f32 = 0.4;
// ficha W14b §4.1/§4.4 + W31 — cirros com 4 oitavas, estrias finas e rotação ~25°.
const CLOUD_NOISE_CONTRAST: f32 = 2.5;
const CIRRUS_NOISE_FREQ: f32 = 128.0;
const CIRRUS_OCTAVES: u32 = 4u;
const CIRRUS_TEX_FREQ: f32 = 16.0;
const CIRRUS_WARP_FREQ: f32 = 3.0;
const CIRRUS_WARP_STRENGTH: f32 = 0.18;
const CIRRUS_STRETCH: f32 = 5.5;
const CIRRUS_NOISE_STRETCH: f32 = 2.5;
const CIRRUS_ROT_COS: f32 = 0.9063078;
const CIRRUS_ROT_SIN: f32 = 0.4226183;
// ficha W14b §8.1 — sementes fixas do ruído (determinismo; sem tempo nem aleatoriedade).
const CLOUD_SEED_WEATHER_R: u32 = 1337u;
const CLOUD_SEED_WEATHER_G: u32 = 7331u;
const CLOUD_SEED_WEATHER_B: u32 = 31337u;
const CLOUD_SEED_CIRRUS: u32 = 4242u;
const CLOUD_SEED_CIRRUS_TEX: u32 = 5150u;
// Passo fino de erosão de borda e marcha de luz longa ligados só na captura por pixel (`0x800`).
var<private> cloud_capture_detail: bool = false;

// ---------------------------------------------------------------------------------------------
// Mapa de clima e tipos — W28-N3 (modelo Nubis, SPEC-ATMOSFERA-V2 §4.1–§4.2)
// ---------------------------------------------------------------------------------------------

// fonte: calibração visual W31 (2026-11-25) — 18,5 células por domínio do weather.
const CLOUD_WEATHER_FREQ: f32 = 18.5;
// fonte: ficha W28-N3 + calibração visual W31 (2026-11-25) — 3 oitavas do fBm do weather.
const CLOUD_WEATHER_OCTAVES: u32 = 3u;
// fonte: calibração visual W31 (2026-11-25) — contraste suave 1,70 espalha bordas e partes ralas.
const CLOUD_WEATHER_CONTRAST: f32 = 1.70;
// fonte: ficha W28-N3 — o tipo local desloca a mistura global de `variety` em ±0,3.
const CLOUD_TYPE_DRIFT: f32 = 0.6;
// fonte: medição em CPU de 2026-11-25 — média do canal R do volume 128³ = 0,396; ganho 1,25 normaliza.
const CLOUD_SHAPE_GAIN: f32 = 1.25;
// fonte: calibração visual W31 (2026-11-25) — erosão dos canais Worley G/B/A da forma 128³ sobre R.
const CLOUD_SHAPE_WORLEY_EROSION: f32 = 0.30;
// fonte: calibração visual W31 (2026-11-25) — detalhe 32³ repete 11,2× por domínio.
const CLOUD_DETAIL_SCALE: f32 = 11.2;
// fonte: ficha W28-N3 — pesos do fBm dos canais Worley do detalhe (8/4/2 células); somam 1,0.
const CLOUD_DETAIL_WEIGHT_R: f32 = 0.625;
const CLOUD_DETAIL_WEIGHT_G: f32 = 0.25;
const CLOUD_DETAIL_WEIGHT_B: f32 = 0.125;
// fonte: calibração visual W31 (2026-11-25) — curl 3,8× por domínio.
const CLOUD_CURL_SCALE: f32 = 3.8;
// fonte: calibração visual W31 (2026-11-25) — amplitude do curl 0,120 desfia bordas em filamentos.
const CLOUD_CURL_STRENGTH: f32 = 0.120;
// fonte: ficha W31 (2026-11-26) — evolução contínua de forma com o relógio (gás/fumaça determinístico).
const CLOUD_EVOLVE_SHAPE_Z_RATE: f32 = 0.00025;
const CLOUD_EVOLVE_DETAIL_RATE: f32 = 0.00065;
const CLOUD_EVOLVE_WEATHER_RATE: f32 = 0.00055;
const CLOUD_EVOLVE_WEATHER_MIX: f32 = 0.24;
// fonte: calibração visual W31 (2026-11-25) — erosão base 0,22 / topo 0,64 com borda linear (1−r).
const CLOUD_EROSION_BASE: f32 = 0.22;
const CLOUD_EROSION_TOP: f32 = 0.64;
// fonte: ficha W28-N3 — a precipitação adensa a base em até 60 % (base escura do cúmulo-nimbo).
const CLOUD_PRECIP_GAIN: f32 = 0.6;

// W61 — vento por camada, clima macro e evolução (2026-11-27)
// fonte: ficha W61 — altocúmulos/topo da laje andam 1,5× o vento de superfície.
const CLOUD_WIND_ALTOCUMULUS_SCALE: f32 = 1.5;
// fonte: calibração W61 (rodada 2) — cisalhamento vertical máximo dentro da laje (em domínios):
// meio tile (~600 m na espessura padrão). Sem o limite, o vento acumulado do time-lapse (~260 km)
// descorrelacionava o mapa de clima ao longo da espessura e o céu virava uma camada contínua.
const CLOUD_WIND_SHEAR_MAX_DOMAIN: f32 = 0.5;
// fonte: ficha W61 — cirros andam 2,5× o vento de superfície, com a direção girada +25°.
const CLOUD_WIND_CIRRUS_SCALE: f32 = 2.5;
const CLOUD_WIND_CIRRUS_ROT_COS: f32 = 0.9063078;
const CLOUD_WIND_CIRRUS_ROT_SIN: f32 = 0.4226183;
// fonte: ficha W61 — segunda escala do clima (célula de 45 km + oitava de ~20 km) e peso 0,35.
const CLOUD_MACRO_SCALE: f32 = 0.0000222222;
const CLOUD_MACRO_SECOND_SCALE: f32 = 2.2;
const CLOUD_MACRO_SECOND_WEIGHT: f32 = 0.35;
const CLOUD_MACRO_SHIFT_X: f32 = 11.3;
const CLOUD_MACRO_SHIFT_Y: f32 = -7.7;
// fonte: calibração W61 (rodada 2) — a macro escala desloca a cobertura em ±0,06 (média zero):
// modula em torno da cobertura do usuário sem saturar o céu (densidade 0,4 ⇒ 15–30 % coberto).
const CLOUD_MACRO_GAIN: f32 = 0.06;
// fonte: ficha W61 — semente fixa do ruído macro (determinismo).
const CLOUD_SEED_MACRO: u32 = 90210u;
// fonte: ficha W61 — nascimento/dissipação: deslocamento de ±0,12 na cobertura, em células de
// ~4 km ao longo do tempo (média zero; a quantidade média de nuvem não muda).
const CLOUD_EVOLVE_LIFE_SCALE: f32 = 0.00025;
const CLOUD_EVOLVE_LIFE_RATE: f32 = 0.00042;
const CLOUD_EVOLVE_LIFE_GAIN: f32 = 0.12;
const CLOUD_EVOLVE_LIFE_Y_DRIFT: f32 = 0.61;
const CLOUD_SEED_LIFE: u32 = 60613u;
// fonte: ficha W61 (rodada 2) — a segunda oitava da forma 128³ (escala 0,47, girada 37°, Z +0,31)
// NÃO é misturada ao valor: ela desloca o domínio em ±0,08 (domain warp). Misturar os dois campos
// achatava o contraste da forma e cobria o céu inteiro; deslocar preserva os floretes de couve-flor.
const CLOUD_SHAPE_OCTAVE_SCALE: f32 = 0.47;
const CLOUD_SHAPE_OCTAVE_ROT_COS: f32 = 0.7986355;
const CLOUD_SHAPE_OCTAVE_ROT_SIN: f32 = 0.601815;
const CLOUD_SHAPE_OCTAVE_WARP: f32 = 0.16;
const CLOUD_SHAPE_OCTAVE_Z: f32 = 0.31;

// Variedade de regimes e nuvens finas/esfumaçadas (determinístico, escala grande sem repetição).
const CLOUD_SEED_REGIME: u32 = 0x7b931d2fu;
const CLOUD_SEED_WISP: u32 = 0x4c2a8e51u;
const CLOUD_REGIME_SCALE: f32 = 0.00022222222;
const CLOUD_REGIME_WARP_SCALE: f32 = 0.00010526316;
const CLOUD_REGIME_WARP_M: f32 = 1500.0;
const CLOUD_FRAY_SCALE: f32 = 0.00041666667;
const CLOUD_WISP_SPREAD_SMOKY: f32 = 0.26;
const CLOUD_WISP_SPREAD_STRATO: f32 = 0.10;
const CLOUD_WISP_SIGMA_LACY: f32 = 0.24;
const CLOUD_WISP_SIGMA_STRATO: f32 = 0.085;
const CLOUD_WISP_SIGMA_SMOKY: f32 = 0.016;
const CLOUD_WISP_EROSION_EXTRA: f32 = 0.28;
const CLOUD_WISP_CURL_EXTRA: f32 = 0.72;
const CLOUD_WISP_LOW_RHO_LIGHT_CUTOFF: f32 = 0.018;
const CLOUD_WISP_LOW_RHO_LIGHT_STEPS: u32 = 5u;

struct CloudsFrame {
    // Origem da marcha (cache só de direção: fica em 0,0,0; a translação da câmera é ignorada).
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    // Irradiância solar que chega à nuvem: fluxo perpendicular ao feixe com o sol baixo (a fase
    // HG já resolve a geometria sol–observador) e fluxo de plano horizontal acima de 30°.
    sun_light: vec4<f32>,
    // Céu da LUT na base da laje.
    sky_light: vec4<f32>,
    // Céu da LUT no topo da laje.
    sky_light_top: vec4<f32>,
    // Luz refletida pelo chão (albedo × sol + céu no solo).
    ground_light: vec4<f32>,
    cloud: vec4<f32>,
    cloud_offset: vec4<f32>,
    // (cirros, evolução_s, 0, 0).
    cirrus: vec4<f32>,
    march: vec4<u32>,
    // Bloco do dispatch: (origem_x, origem_y, largura, altura).
    block: vec4<u32>,
    // Cache: (largura, altura, distância_máxima_m, sin 3°).
    cache: vec4<f32>,
    // Mapa de sombra: (centro_x, centro_y, extensão_m, lado_em_texels).
    shadow: vec4<f32>,
    // W61: extra do topo da laje (altocúmulos, 1,5×): (x_m, y_m, x_domínio, y_domínio), aditivo ao
    // `cloud_offset` conforme a altura h.
    cloud_offset_top: vec4<f32>,
    // W61: extra dos cirros (2,5×, direção +25°): (x_m, y_m, 0, 0), aditivo ao `cloud_offset`.
    cloud_offset_cirrus: vec4<f32>,
};

const TAU: f32 = 6.2831855;
const HALF_PI: f32 = 1.5707964;

struct RayResult {
    radiance: vec3<f32>,
    transmittance: f32,
    cumulus_tau: f32,
    cirrus_tau: f32,
    base_cov: f32,
    ref_lum: f32,
};

@group(0) @binding(0) var<uniform> frame: CloudsFrame;
@group(1) @binding(0) var radiance_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(1) var transmittance_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(2) var shadow_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(3) var radiance_prev: texture_2d<f32>;
@group(1) @binding(4) var transmittance_prev: texture_2d<f32>;

// ---------------------------------------------------------------------------------------------
// Ruído procedural determinístico (o mesmo algoritmo de `clouds_cpu.rs`)
// ---------------------------------------------------------------------------------------------

fn hash_u32(x: u32) -> u32 {
    var v = x;
    v ^= v >> 16u;
    v *= 0x7feb352du;
    v ^= v >> 15u;
    v *= 0x846ca68bu;
    v ^= v >> 16u;
    return v;
}

fn hash_unit(x: i32, y: i32, z: i32, seed: u32) -> f32 {
    let value = (bitcast<u32>(x) * 0x9e3779b1u) ^ (bitcast<u32>(y) * 0x85ebca77u) ^ (bitcast<u32>(z) * 0xc2b2ae3du) ^ (seed * 0x27d4eb2fu);
    return f32(hash_u32(value)) * (1.0 / 4294967296.0);
}

fn hash01(seed: u32) -> f32 {
    return f32(hash_u32(seed)) * (1.0 / 4294967296.0);
}

fn smooth_ramp(t: f32) -> f32 {
    return t * t * (3.0 - 2.0 * t);
}

fn contrast(n: f32) -> f32 {
    return clamp(0.5 + (n - 0.5) * CLOUD_NOISE_CONTRAST, 0.0, 1.0);
}

fn smooth01(low: f32, high: f32, x: f32) -> f32 {
    let delta = high - low;
    if (abs(delta) < 1e-6) {
        return select(0.0, 1.0, x >= low);
    }
    return smooth_ramp(clamp((x - low) / delta, 0.0, 1.0));
}

fn noise2(p: vec2<f32>, seed: u32) -> f32 {
    let base = floor(p);
    let f = p - base;
    let i = vec2<i32>(base);
    let w = vec2<f32>(smooth_ramp(f.x), smooth_ramp(f.y));
    let c00 = hash_unit(i.x, i.y, 0, seed);
    let c10 = hash_unit(i.x + 1, i.y, 0, seed);
    let c01 = hash_unit(i.x, i.y + 1, 0, seed);
    let c11 = hash_unit(i.x + 1, i.y + 1, 0, seed);
    return mix(mix(c00, c10, w.x), mix(c01, c11, w.x), w.y);
}

fn fbm2(p: vec2<f32>, seed: u32, octaves: u32) -> f32 {
    var q = p;
    var amp = 0.5;
    var sum = 0.0;
    var norm = 0.0;
    for (var octave = 0u; octave < octaves; octave++) {
        sum += amp * noise2(q, seed + octave * 1013u);
        norm += amp;
        q = q * 2.0 + vec2<f32>(17.0, 31.0);
        amp *= 0.5;
    }
    return sum / norm;
}

fn normalize3(v: vec3<f32>) -> vec3<f32> {
    let len = length(v);
    return select(vec3<f32>(0.0, 0.0, 1.0), v / len, len > 1e-20);
}

// ---------------------------------------------------------------------------------------------
// Densidade e perfil vertical (§4.1–§4.2)
// ---------------------------------------------------------------------------------------------

fn vertical_profile(h: f32, kind: f32) -> f32 {
    let r = clamp(kind, 0.0, 1.0);
    let low = vec4<f32>(0.0, 0.06, 0.13, 0.08);
    let mid = vec4<f32>(0.0, 0.2, 0.7, 0.4);
    let high = vec4<f32>(0.1, 0.4, 1.0, 0.8);
    var a = mix(low, mid, min(2.0 * r, 1.0));
    a = mix(a, high, max(0.0, 2.0 * r - 1.0));
    return smooth01(a.x, a.y, h) * smooth01(a.z, a.w, h);
}

// Contraste suave do weather (mapa de clima, `CLOUD_WEATHER_CONTRAST`).
fn weather_contrast(n: f32) -> f32 {
    return clamp(0.5 + (n - 0.5) * CLOUD_WEATHER_CONTRAST, 0.0, 1.0);
}

// W61 — deslocamento do weather na altura de `p`: vento de superfície na base e o extra do topo
// (1,5×, já limitado a meio domínio no uniforme) ponderado por h; mundo Z-up.
fn weather_offset(p: vec3<f32>) -> vec2<f32> {
    let thickness = max(frame.cloud.y, 1e-3);
    let h = clamp((p.z - frame.cloud.x) / thickness, 0.0, 1.0);
    return vec2<f32>(frame.cloud_offset.x, frame.cloud_offset.y)
        + vec2<f32>(frame.cloud_offset_top.x, frame.cloud_offset_top.y) * h;
}

// W61 — variação macro do clima em [0,1]: ruído por hash em coordenadas de mundo, uma célula a cada
// ~45 km com uma oitava de ~20 km. Não é periódico no alcance visível (30 km).
fn macro_value_at(p: vec3<f32>, offset: vec2<f32>) -> f32 {
    let q = (vec2<f32>(p.x, p.y) + offset) * CLOUD_MACRO_SCALE;
    let first = noise2(q, CLOUD_SEED_MACRO);
    let second = noise2(q * CLOUD_MACRO_SECOND_SCALE + vec2<f32>(CLOUD_MACRO_SHIFT_X, CLOUD_MACRO_SHIFT_Y), CLOUD_SEED_MACRO ^ 0x9e37u);
    return first + (second - first) * CLOUD_MACRO_SECOND_WEIGHT;
}

fn macro_value(p: vec3<f32>) -> f32 {
    return macro_value_at(p, weather_offset(p));
}

// W61 — ciclo de vida da cobertura em [0,1]: ruído de baixa frequência em (x, y, t·taxa) — nuvens
// nascem, crescem e se dissipam no lugar, além da advecção.
fn life_value_at(p: vec3<f32>, offset: vec2<f32>) -> f32 {
    let evo = frame.cirrus.y * CLOUD_EVOLVE_LIFE_RATE;
    let q = vec2<f32>(
        (p.x + offset.x) * CLOUD_EVOLVE_LIFE_SCALE + evo,
        (p.y + offset.y) * CLOUD_EVOLVE_LIFE_SCALE - evo * CLOUD_EVOLVE_LIFE_Y_DRIFT,
    );
    return fbm2(q, CLOUD_SEED_LIFE, 2u);
}

// W61 — aplica a modulação macro e o ciclo de vida como um deslocamento **aditivo de média zero**
// na cobertura bruta (antes do contraste): modula em torno da cobertura do usuário em vez de
// multiplicá-la (a multiplicação saturava o céu inteiro na rodada 1, mesmo com densidade 0,4).
fn weather_breath(p: vec3<f32>, offset: vec2<f32>, macro_value: f32) -> f32 {
    let macro_shift = (2.0 * macro_value - 1.0) * CLOUD_MACRO_GAIN;
    let life_shift = (2.0 * life_value_at(p, offset) - 1.0) * CLOUD_EVOLVE_LIFE_GAIN;
    return macro_shift + life_shift;
}

// Mapa de clima 2D (§4.1): (tipo, cobertura, precipitação) em [0,1], com evolução temporal
// determinística (`frame.cirrus.y`) e o deslocamento já resolvido por altura.
fn weather_core(p: vec3<f32>, offset: vec2<f32>, macro_value: f32) -> vec3<f32> {
    let uv = vec2<f32>((p.x + offset.x) * CLOUD_WEATHER_SCALE, (p.y + offset.y) * CLOUD_WEATHER_SCALE);
    let sample = uv * CLOUD_WEATHER_FREQ;
    let evo_shift = frame.cirrus.y * CLOUD_EVOLVE_WEATHER_RATE;
    let primary_cov = fbm2(sample, CLOUD_SEED_WEATHER_G, CLOUD_WEATHER_OCTAVES);
    let evo_cov = fbm2(sample * 1.35 + vec2<f32>(evo_shift, -evo_shift * 0.73), CLOUD_SEED_WEATHER_G ^ 0x51a7u, 2u);
    let cov_fbm = mix(primary_cov, evo_cov, CLOUD_EVOLVE_WEATHER_MIX);
    return vec3<f32>(
        weather_contrast(fbm2(sample, CLOUD_SEED_WEATHER_R, CLOUD_WEATHER_OCTAVES)),
        weather_contrast(cov_fbm + weather_breath(p, offset, macro_value)),
        weather_contrast(fbm2(sample, CLOUD_SEED_WEATHER_B, CLOUD_WEATHER_OCTAVES)),
    );
}

fn weather(p: vec3<f32>) -> vec3<f32> {
    let offset = weather_offset(p);
    return weather_core(p, offset, macro_value_at(p, offset));
}

// Tipo local: `variety` escolhe a mistura global (0 estrato, 0,5 cúmulo, 1 cúmulo-nimbo) e o canal
// de tipo do weather a desloca em ±0,3.
fn type_kind(variety: f32, weather_type: f32) -> f32 {
    return clamp(variety + CLOUD_TYPE_DRIFT * (weather_type - 0.5), 0.0, 1.0);
}

// Erosão da borda: (r − k)/(1 − k) com k = força · (1 − detalhe) · (1 − r); transição longa nas bordas.
fn erode_coverage(ratio: f32, detail: f32, h: f32) -> f32 {
    let r = clamp(ratio, 0.0, 1.0);
    let strength = mix(CLOUD_EROSION_BASE, CLOUD_EROSION_TOP, clamp(h, 0.0, 1.0));
    let edge = 1.0 - r;
    let k = clamp(strength * (1.0 - clamp(detail, 0.0, 1.0)) * edge, 0.0, 0.999);
    return clamp((r - k) / (1.0 - k), 0.0, 1.0);
}

// Erosão espacialmente variável: reforça base, topo, bordas e trechos esfumaçados/rendilhados
// sem comprometer o miolo denso dos cúmulos (`eroded <= ratio` sempre).
fn erode_coverage_var(ratio: f32, detail: f32, h: f32, extra_strength: f32) -> f32 {
    let r = clamp(ratio, 0.0, 1.0);
    let hc = clamp(h, 0.0, 1.0);
    let strength = clamp(mix(CLOUD_EROSION_BASE, CLOUD_EROSION_TOP, hc) + extra_strength, 0.0, 0.96);
    let edge = 1.0 - r;
    let k = clamp(strength * (1.0 - clamp(detail, 0.0, 1.0)) * edge, 0.0, 0.999);
    return clamp((r - k) / (1.0 - k), 0.0, 1.0);
}

// Campo contínuo de regime e desfiamento em coordenadas horizontais (2× noise2 sem grade):
//   x = regime em [0, 1] (0 = cúmulo denso, ~0,45 = rendilhado, ~0,65 = estratocúmulo, 1 = esfumaçado)
//   y = intensidade local de desfiamento/franja em [0, 1]
fn cloud_regime_at(p: vec3<f32>, offset: vec2<f32>) -> vec2<f32> {
    let xy = vec2<f32>(p.x + offset.x, p.y + offset.y);
    let evo = frame.cirrus.y * CLOUD_EVOLVE_LIFE_RATE * 0.5;
    let f0 = vec2<f32>(xy.x * 0.8 - xy.y * 0.6, xy.x * 0.6 + xy.y * 0.8) * CLOUD_FRAY_SCALE + vec2<f32>(-evo * 0.55, evo * 0.42);
    let fray = smoothstep(0.22, 0.78, noise2(f0, CLOUD_SEED_WISP));
    let r0 = vec2<f32>(xy.x * 0.8660254 - xy.y * 0.5, xy.x * 0.5 + xy.y * 0.8660254) * CLOUD_REGIME_SCALE + vec2<f32>(evo * 0.35, -evo * 0.21);
    let raw = noise2(r0 + vec2<f32>(fray * 0.32, -fray * 0.24), CLOUD_SEED_REGIME);
    let regime = smoothstep(0.20, 0.80, raw);
    return vec2<f32>(regime, fray);
}

// Pesos suaves dos 4 regimes contínuos: (denso, rendilhado, estratocúmulo, esfumaçado).
fn regime_weights(regime: f32) -> vec4<f32> {
    let w_dense = 1.0 - smoothstep(0.22, 0.44, regime);
    let w_lacy = smoothstep(0.22, 0.44, regime) * (1.0 - smoothstep(0.50, 0.68, regime));
    let w_strato = smoothstep(0.48, 0.64, regime) * (1.0 - smoothstep(0.70, 0.84, regime));
    let w_smoky = smoothstep(0.64, 0.86, regime);
    let sum = max(w_dense + w_lacy + w_strato + w_smoky, 1e-4);
    return vec4<f32>(w_dense, w_lacy, w_strato, w_smoky) / sum;
}

fn regime_vertical_profile(h: f32, base_kind: f32, rw: vec4<f32>, wisp: f32) -> f32 {
    let p_dense = vertical_profile(h, base_kind);
    if (wisp <= 0.0) {
        return p_dense;
    }
    let p_lacy = vertical_profile(clamp(h / 0.90, 0.0, 1.0), base_kind * 0.92);
    let p_strato = smoothstep(0.02, 0.14, h) * (1.0 - smoothstep(0.32, 0.56, h));
    let p_smoky = smoothstep(0.08, 0.28, h) * (1.0 - smoothstep(0.46, 0.78, h));
    let p_mix = rw.x * p_dense + rw.y * p_lacy + rw.z * p_strato + rw.w * p_smoky;
    return mix(p_dense, p_mix, wisp);
}

fn regime_eff_density(density: f32, rw: vec4<f32>, wisp: f32) -> f32 {
    if (wisp <= 0.0 || density <= 0.0) {
        return density;
    }
    let spread = wisp * (CLOUD_WISP_SPREAD_SMOKY * rw.w + CLOUD_WISP_SPREAD_STRATO * rw.z);
    return clamp(density * (1.0 + spread * (1.0 - 0.5 * density)), 0.0, 1.0);
}

// Forma 128³ combinando R (Perlin-Worley) com os 3 canais Worley G/B/A para esculpir floretes.
// W61 (rodada 2): a segunda oitava da textura (escala 0,47, girada 37°, Z +0,31) desloca o domínio
// em ±0,08 — um *domain warp* suave que quebra o período de 1 domínio (~1,2 km) sem achatar os
// floretes. Misturar os dois valores (rodada 1) reduzia o contraste da forma e cobria o céu todo.
fn shape_value(d: vec3<f32>) -> f32 {
    let lx = d.x * CLOUD_SHAPE_OCTAVE_ROT_COS - d.y * CLOUD_SHAPE_OCTAVE_ROT_SIN;
    let ly = d.x * CLOUD_SHAPE_OCTAVE_ROT_SIN + d.y * CLOUD_SHAPE_OCTAVE_ROT_COS;
    let large = sample_cloud_shape(vec3<f32>(lx * CLOUD_SHAPE_OCTAVE_SCALE, ly * CLOUD_SHAPE_OCTAVE_SCALE, d.z * CLOUD_SHAPE_OCTAVE_SCALE + CLOUD_SHAPE_OCTAVE_Z));
    let warp = (large.r - 0.5) * CLOUD_SHAPE_OCTAVE_WARP;
    let s = sample_cloud_shape(vec3<f32>(d.x + warp, d.y + warp, d.z));
    let low_fbm = CLOUD_DETAIL_WEIGHT_R * s.g + CLOUD_DETAIL_WEIGHT_G * s.b + CLOUD_DETAIL_WEIGHT_B * s.a;
    return clamp(s.r * CLOUD_SHAPE_GAIN - (1.0 - low_fbm) * CLOUD_SHAPE_WORLEY_EROSION, 0.0, 1.0);
}

// Detalhe 32³ na posição `d` (domínio da forma), distorcido pelo curl 2D e evoluído com o relógio.
fn detail_at_scaled(d: vec3<f32>, curl_mult: f32) -> f32 {
    let evo = frame.cirrus.y;
    let curl_shift = vec2<f32>(fract(evo * CLOUD_EVOLVE_DETAIL_RATE * 0.5), fract(-evo * CLOUD_EVOLVE_DETAIL_RATE * 0.35));
    let curl = sample_cloud_curl(vec2<f32>(d.x * CLOUD_CURL_SCALE + curl_shift.x, d.y * CLOUD_CURL_SCALE + curl_shift.y));
    let amp = CLOUD_CURL_STRENGTH * curl_mult;
    let detail = sample_cloud_detail(vec3<f32>(
        (d.x + curl.x * amp) * CLOUD_DETAIL_SCALE,
        (d.y + curl.y * amp) * CLOUD_DETAIL_SCALE,
        d.z * CLOUD_DETAIL_SCALE + fract(evo * CLOUD_EVOLVE_DETAIL_RATE),
    ));
    return CLOUD_DETAIL_WEIGHT_R * detail.r + CLOUD_DETAIL_WEIGHT_G * detail.g + CLOUD_DETAIL_WEIGHT_B * detail.b;
}

fn detail_at(d: vec3<f32>) -> f32 {
    return detail_at_scaled(d, 1.0);
}

// Forma barata sem detalhe/curl com clima e regime já resolvidos.
fn density_cheap_wr(p: vec3<f32>, h: f32, w: vec3<f32>, reg: vec2<f32>, wisp: f32) -> f32 {
    let thickness = frame.cloud.y;
    let density = frame.cloud.z;
    let variety = frame.cloud.w;
    if (thickness <= 0.0 || h < 0.0 || h >= 1.0) {
        return 0.0;
    }
    let base_kind = type_kind(variety, w.x);
    var profile = 0.0;
    var eff_density = density;
    if (wisp <= 0.0) {
        profile = vertical_profile(h, base_kind);
    } else {
        let rw = regime_weights(reg.x);
        profile = regime_vertical_profile(h, base_kind, rw, wisp);
        eff_density = regime_eff_density(density, rw, wisp);
    }
    if (profile <= 0.0) {
        return 0.0;
    }
    let threshold = clamp(1.0 - CLOUD_DENSITY_SCALE * eff_density + CLOUD_COVERAGE_HEIGHT * h, 0.0, 1.0);
    let cov = clamp((w.y - threshold) / (CLOUD_COVERAGE_EPSILON - threshold), 0.0, 1.0) * profile;
    if (cov < CLOUD_COVERAGE_MIN) {
        return 0.0;
    }
    let domain = thickness * CLOUD_NOISE_DOMAIN;
    let evo_z = fract(frame.cirrus.y * CLOUD_EVOLVE_SHAPE_Z_RATE);
    let shear = clamp(vec2<f32>(frame.cloud_offset_top.z, frame.cloud_offset_top.w), vec2<f32>(-CLOUD_WIND_SHEAR_MAX_DOMAIN), vec2<f32>(CLOUD_WIND_SHEAR_MAX_DOMAIN)) * h;
    let d = vec3<f32>(
        p.x / domain + frame.cloud_offset.z + shear.x,
        p.y / domain + frame.cloud_offset.w + shear.y,
        p.z / domain,
    );
    let n = 1.0 - shape_value(vec3<f32>(d.x, d.y, d.z + evo_z));
    return clamp((cov - CLOUD_COVERAGE_NOISE * n) / (1.0 - CLOUD_COVERAGE_NOISE * n), 0.0, 1.0);
}

// Forma barata sem detalhe/curl para pular espaço vazio na marcha adaptativa (com clima já calculado).
fn density_cheap_w(p: vec3<f32>, h: f32, w: vec3<f32>) -> f32 {
    let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
    if (wisp <= 0.0) {
        return density_cheap_wr(p, h, w, vec2<f32>(0.0), 0.0);
    }
    let reg = cloud_regime_at(p, weather_offset(p));
    return density_cheap_wr(p, h, w, reg, wisp);
}

// Forma barata sem detalhe/curl para pular espaço vazio na marcha adaptativa.
fn density_cheap(p: vec3<f32>) -> f32 {
    let base = frame.cloud.x;
    let thickness = frame.cloud.y;
    if (thickness <= 0.0) {
        return 0.0;
    }
    let h = (p.z - base) / thickness;
    if (h < 0.0 || h >= 1.0) {
        return 0.0;
    }
    let offset = weather_offset(p);
    let macro_value = macro_value_at(p, offset);
    let w = weather_core(p, offset, macro_value);
    return density_cheap_w(p, h, w);
}

fn density_at_filtered_wr(p: vec3<f32>, h: f32, w: vec3<f32>, reg: vec2<f32>, wisp: f32, fw_m: f32, step_m: f32) -> f32 {
    let thickness = frame.cloud.y;
    let density = frame.cloud.z;
    let variety = frame.cloud.w;
    if (thickness <= 0.0 || h < 0.0 || h >= 1.0) {
        return 0.0;
    }
    let base_kind = type_kind(variety, w.x);
    if (wisp <= 0.0) {
        let profile = vertical_profile(h, base_kind);
        if (profile <= 0.0) {
            return 0.0;
        }
        let threshold = clamp(1.0 - CLOUD_DENSITY_SCALE * density + CLOUD_COVERAGE_HEIGHT * h, 0.0, 1.0);
        let cov = clamp((w.y - threshold) / (CLOUD_COVERAGE_EPSILON - threshold), 0.0, 1.0) * profile;
        if (cov < CLOUD_COVERAGE_MIN) {
            return 0.0;
        }
        let domain = thickness * CLOUD_NOISE_DOMAIN;
        let evo_z = fract(frame.cirrus.y * CLOUD_EVOLVE_SHAPE_Z_RATE);
        let shear = clamp(vec2<f32>(frame.cloud_offset_top.z, frame.cloud_offset_top.w), vec2<f32>(-CLOUD_WIND_SHEAR_MAX_DOMAIN), vec2<f32>(CLOUD_WIND_SHEAR_MAX_DOMAIN)) * h;
        let d = vec3<f32>(
            p.x / domain + frame.cloud_offset.z + shear.x,
            p.y / domain + frame.cloud_offset.w + shear.y,
            p.z / domain,
        );
        let n = 1.0 - shape_value(vec3<f32>(d.x, d.y, d.z + evo_z));
        let ratio = clamp((cov - CLOUD_COVERAGE_NOISE * n) / (1.0 - CLOUD_COVERAGE_NOISE * n), 0.0, 1.0);
        if (ratio <= 0.0) {
            return 0.0;
        }
        var eroded = erode_coverage(ratio, detail_at(d), h);
        if (cloud_capture_detail) {
            let nyq = 1.0 - smoothstep(14.0, 48.0, max(fw_m, step_m * 0.80));
            let edge_w = 4.0 * eroded * (1.0 - eroded) * nyq;
            if (edge_w > 0.005) {
                let dh_pos = vec3<f32>(
                    (d.x * 0.8660254 - d.y * 0.5) * (CLOUD_DETAIL_SCALE * 1.35) + 0.37,
                    (d.x * 0.5 + d.y * 0.8660254) * (CLOUD_DETAIL_SCALE * 1.35) - 0.19,
                    d.z * (CLOUD_DETAIL_SCALE * 1.35) + 0.61,
                );
                let s_hf = sample_cloud_detail(dh_pos);
                let det_hf = CLOUD_DETAIL_WEIGHT_R * s_hf.r + CLOUD_DETAIL_WEIGHT_G * s_hf.g + CLOUD_DETAIL_WEIGHT_B * s_hf.b;
                eroded = clamp(eroded + (det_hf - 0.5) * 0.045 * edge_w, 0.0, 1.0);
            }
        }
        let precip_gain = 1.0 + CLOUD_PRECIP_GAIN * clamp(w.z, 0.0, 1.0) * (1.0 - h);
        return CLOUD_DENSITY_BASE * precip_gain * CLOUD_COVERAGE_GAIN * pow(eroded, CLOUD_EDGE_POWER);
    }

    let rw = regime_weights(reg.x);
    let fray = reg.y;
    let profile = regime_vertical_profile(h, base_kind, rw, wisp);
    if (profile <= 0.0) {
        return 0.0;
    }
    let eff_density = regime_eff_density(density, rw, wisp);
    let threshold = clamp(1.0 - CLOUD_DENSITY_SCALE * eff_density + CLOUD_COVERAGE_HEIGHT * h, 0.0, 1.0);
    let cov = clamp((w.y - threshold) / (CLOUD_COVERAGE_EPSILON - threshold), 0.0, 1.0) * profile;
    if (cov < CLOUD_COVERAGE_MIN) {
        return 0.0;
    }
    let domain = thickness * CLOUD_NOISE_DOMAIN;
    let evo_z = fract(frame.cirrus.y * CLOUD_EVOLVE_SHAPE_Z_RATE);
    let shear = clamp(vec2<f32>(frame.cloud_offset_top.z, frame.cloud_offset_top.w), vec2<f32>(-CLOUD_WIND_SHEAR_MAX_DOMAIN), vec2<f32>(CLOUD_WIND_SHEAR_MAX_DOMAIN)) * h;
    let d = vec3<f32>(
        p.x / domain + frame.cloud_offset.z + shear.x,
        p.y / domain + frame.cloud_offset.w + shear.y,
        p.z / domain,
    );
    let n = 1.0 - shape_value(vec3<f32>(d.x, d.y, d.z + evo_z));
    let ratio = clamp((cov - CLOUD_COVERAGE_NOISE * n) / (1.0 - CLOUD_COVERAGE_NOISE * n), 0.0, 1.0);
    if (ratio <= 0.0) {
        return 0.0;
    }
    let overcast_damp = 1.0 - 0.85 * smoothstep(0.70, 0.90, density);
    let non_dense = 1.0 - rw.x;
    let base_fray = (1.0 - smoothstep(0.0, 0.22, h)) * 0.12 * non_dense;
    let top_fray = smoothstep(0.58, 1.0, h) * 0.09 * non_dense;
    let curl_mult = 1.0 + wisp * (CLOUD_WISP_CURL_EXTRA * rw.w + 0.35 * rw.y + 0.45 * fray * (1.0 - ratio));
    let extra_ero = wisp * (CLOUD_WISP_EROSION_EXTRA * rw.w + 0.14 * rw.y + 0.10 * rw.z + base_fray + top_fray + 0.22 * fray * (1.0 - ratio)) * (0.30 + 0.70 * overcast_damp);
    var eroded = erode_coverage_var(ratio, detail_at_scaled(d, curl_mult), h, extra_ero);
    if (cloud_capture_detail) {
        let nyq = 1.0 - smoothstep(14.0, 48.0, max(fw_m, step_m * 0.80));
        let edge_w = 4.0 * eroded * (1.0 - eroded) * nyq;
        if (edge_w > 0.005) {
            let dh_pos = vec3<f32>(
                (d.x * 0.8660254 - d.y * 0.5) * (CLOUD_DETAIL_SCALE * 1.35) + 0.37,
                (d.x * 0.5 + d.y * 0.8660254) * (CLOUD_DETAIL_SCALE * 1.35) - 0.19,
                d.z * (CLOUD_DETAIL_SCALE * 1.35) + 0.61,
            );
            let s_hf = sample_cloud_detail(dh_pos);
            let det_hf = CLOUD_DETAIL_WEIGHT_R * s_hf.r + CLOUD_DETAIL_WEIGHT_G * s_hf.g + CLOUD_DETAIL_WEIGHT_B * s_hf.b;
            eroded = clamp(eroded + (det_hf - 0.5) * (0.045 + 0.04 * wisp * rw.w) * edge_w, 0.0, 1.0);
        }
    }
    let raw_sigma = rw.x + CLOUD_WISP_SIGMA_LACY * rw.y + CLOUD_WISP_SIGMA_STRATO * rw.z + CLOUD_WISP_SIGMA_SMOKY * rw.w;
    let damped_sigma = mix(raw_sigma, 1.0, 1.0 - overcast_damp);
    let tail_thin = 1.0 - wisp * (0.62 * fray * (1.0 - smoothstep(0.06, 0.42, ratio))) * overcast_damp;
    let sigma_scale = mix(1.0, damped_sigma, wisp) * tail_thin;
    let edge_pow = mix(CLOUD_EDGE_POWER, mix(1.12, 0.80, rw.w), wisp * (0.35 + 0.65 * rw.w));
    let precip_gain = 1.0 + CLOUD_PRECIP_GAIN * clamp(w.z, 0.0, 1.0) * (1.0 - h);
    return CLOUD_DENSITY_BASE * precip_gain * CLOUD_COVERAGE_GAIN * sigma_scale * pow(eroded, edge_pow);
}

fn density_at_filtered_w(p: vec3<f32>, h: f32, w: vec3<f32>, fw_m: f32, step_m: f32) -> f32 {
    let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
    if (wisp <= 0.0) {
        return density_at_filtered_wr(p, h, w, vec2<f32>(0.0), 0.0, fw_m, step_m);
    }
    let reg = cloud_regime_at(p, weather_offset(p));
    return density_at_filtered_wr(p, h, w, reg, wisp, fw_m, step_m);
}

fn density_at_filtered(p: vec3<f32>, fw_m: f32, step_m: f32) -> f32 {
    let base = frame.cloud.x;
    let thickness = frame.cloud.y;
    if (thickness <= 0.0) {
        return 0.0;
    }
    let h = (p.z - base) / thickness;
    if (h < 0.0 || h >= 1.0) {
        return 0.0;
    }
    let offset = weather_offset(p);
    let macro_value = macro_value_at(p, offset);
    let w = weather_core(p, offset, macro_value);
    let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
    let reg = select(vec2<f32>(0.0), cloud_regime_at(p, offset), wisp > 0.0);
    return density_at_filtered_wr(p, h, w, reg, wisp, fw_m, step_m);
}

fn density_at(p: vec3<f32>) -> f32 {
    return density_at_filtered(p, 1.0e6, 1.0e6);
}

// ---------------------------------------------------------------------------------------------
// Iluminação (§2.2, §2.5, §4.3)
// ---------------------------------------------------------------------------------------------

fn hg(mu: f32, g: f32) -> f32 {
    let g2 = g * g;
    let denom = pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5);
    return (1.0 - g2) / (4.0 * PI * denom);
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    return a + (b - a) * t;
}

fn phase_cloud_g(mu: f32, g_back: f32, g_forward: f32) -> vec3<f32> {
    let channel_r = lerp(hg(mu * CLOUD_PHASE_CHANNEL_R, g_back), hg(mu * CLOUD_PHASE_CHANNEL_R, g_forward), CLOUD_PHASE_WEIGHT);
    let channel_g = lerp(hg(mu * CLOUD_PHASE_CHANNEL_G, g_back), hg(mu * CLOUD_PHASE_CHANNEL_G, g_forward), CLOUD_PHASE_WEIGHT);
    let channel_b = lerp(hg(mu * CLOUD_PHASE_CHANNEL_B, g_back), hg(mu * CLOUD_PHASE_CHANNEL_B, g_forward), CLOUD_PHASE_WEIGHT);
    return vec3<f32>(channel_r, channel_g, channel_b);
}

// Fase da oitava i: a excentricidade cai por c^i (mais isotrópica) — Wrenninge (SIGGRAPH 2015).
// A oitava 0 é a fase dual-lobe simples de §2.2.
fn phase_octave(mu: f32, octave: u32) -> vec3<f32> {
    let ecc = pow(CLOUD_MS_ECCENTRICITY, f32(octave));
    return phase_cloud_g(mu, CLOUD_PHASE_G_BACK * ecc, CLOUD_PHASE_G_FORWARD * ecc);
}

fn sun_attenuation(tau: f32) -> vec3<f32> {
    return vec3<f32>(
        exp(-tau * CLOUD_SUN_ATTENUATION_R) * CLOUD_SUN_GAIN_R,
        exp(-tau * CLOUD_SUN_ATTENUATION_G) * CLOUD_SUN_GAIN_G,
        exp(-tau * CLOUD_SUN_ATTENUATION_B) * CLOUD_SUN_GAIN_B,
    );
}

// Soma das oitavas: Σ b^i · T(τ·a^i) · P(μ, g·c^i). Com 1 oitava é o espalhamento simples.
fn sun_octaves(tau: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>) -> vec3<f32> {
    var sum = vec3<f32>(0.0);
    var extinction = 1.0;
    var scatter = 1.0;
    for (var octave = 0u; octave < CLOUD_MS_OCTAVES; octave++) {
        sum += scatter * sun_attenuation(tau * extinction) * phases[octave];
        extinction *= CLOUD_MS_EXTINCTION;
        scatter *= CLOUD_MS_SCATTERING;
    }
    return sum;
}

// Beer-powder (Schneider/Nubis 2015): escurece só a borda fina iluminada de frente; no contraluz
// (μ → 1) a fase manda (contraluz prateado). O piso impede que a borda apague.
fn powder_factor(density: f32, mu: f32) -> f32 {
    let dense = clamp(1.0 - exp(-CLOUD_POWDER_DENSITY * density), 0.0, 1.0);
    let front = clamp(0.5 - 0.5 * mu, 0.0, 1.0);
    let dark = CLOUD_POWDER_STRENGTH * (1.0 - dense) * front;
    return max(1.0 - dark, CLOUD_POWDER_FLOOR);
}

// Ambiente na altura relativa h: céu da LUT (base→topo) com o perfil de §2.5 + chão na base.
fn ambient_at(h: f32) -> vec3<f32> {
    let height = clamp(h, 0.0, 1.0);
    let profile = CLOUD_AMBIENT_BASE + CLOUD_AMBIENT_GAIN * max(0.0, height - CLOUD_AMBIENT_BIAS);
    let sky = mix(frame.sky_light.rgb, frame.sky_light_top.rgb, height);
    return CLOUD_AMBIENT * (sky * profile + frame.ground_light.rgb * (1.0 - height));
}

// Radiância de uma amostra: sol pelas oitavas × beer-powder + ambiente do céu e do chão.
fn sample_light(p: vec3<f32>, density: f32, tau: f32, mu: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>) -> vec3<f32> {
    let h = (p.z - frame.cloud.x) / frame.cloud.y;
    let sun = sun_octaves(tau, phases) * powder_factor(density, mu);
    return sun * frame.sun_light.rgb + ambient_at(h);
}

fn density_at_with_reg(p: vec3<f32>, reg: vec2<f32>, wisp: f32) -> f32 {
    let base = frame.cloud.x;
    let thickness = frame.cloud.y;
    if (thickness <= 0.0) {
        return 0.0;
    }
    let h = (p.z - base) / thickness;
    if (h < 0.0 || h >= 1.0) {
        return 0.0;
    }
    let offset = weather_offset(p);
    let macro_value = macro_value_at(p, offset);
    let w = weather_core(p, offset, macro_value);
    return density_at_filtered_wr(p, h, w, reg, wisp, 1.0e6, 1.0e6);
}

fn sample_light_wisp(p: vec3<f32>, density: f32, tau: f32, mu: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>, smoky_weight: f32) -> vec3<f32> {
    let h = (p.z - frame.cloud.x) / frame.cloud.y;
    let pw = mix(powder_factor(density, mu), 1.0, clamp(smoky_weight * 0.55, 0.0, 1.0));
    let sun = sun_octaves(tau, phases) * pw;
    return sun * frame.sun_light.rgb + ambient_at(h);
}

// spec: SPEC-ATMOSFERA-V2 §4.3 — a marcha não atravessa quilômetros no rasante (limite de 20 km).
fn slab_interval(origin: vec3<f32>, dir: vec3<f32>, base: f32, top: f32, max_distance: f32) -> vec2<f32> {
    if (abs(dir.z) < 1e-6 || top <= base || max_distance <= 0.0) {
        return vec2<f32>(0.0, 0.0);
    }
    let ta = (base - origin.z) / dir.z;
    let tb = (top - origin.z) / dir.z;
    let t0 = max(min(ta, tb), 0.0);
    let t1 = min(max(ta, tb), max_distance);
    if (t1 <= t0) {
        return vec2<f32>(0.0, 0.0);
    }
    return vec2<f32>(t0, t1);
}

// spec: SPEC-ATMOSFERA-V2 §2.5 — fade do horizonte: smoothstep(0, sin 3°, dir.z).
fn horizon_fade(dir: vec3<f32>) -> f32 {
    return smooth_ramp(clamp(dir.z / frame.cache.w, 0.0, 1.0));
}

// Direção do centro do texel do mapa octaédrico do hemisfério superior (mesma conta de `clouds_cache`, W31).
fn texel_to_direction(texel: vec2<u32>) -> vec3<f32> {
    let dims = vec2<f32>(frame.cache.x, frame.cache.y);
    let uv = (vec2<f32>(texel) + vec2<f32>(0.5, 0.5)) / dims;
    let a = uv.x * 2.0 - 1.0;
    let b = uv.y * 2.0 - 1.0;
    let ox = 0.5 * (a + b);
    let oy = 0.5 * (a - b);
    let oz = max(0.0, 1.0 - abs(ox) - abs(oy));
    return normalize3(vec3<f32>(ox, oy, oz));
}

fn light_tau_limited(p: vec3<f32>, sun: vec3<f32>, max_steps_override: u32) -> f32 {
    if (sun.z <= 0.0) {
        return 0.0;
    }
    let base = frame.cloud.x;
    let top = base + frame.cloud.y;
    let steps = min(min(frame.march.y, CLOUD_LIGHT_MAX_STEPS), max_steps_override);
    var step = CLOUD_LIGHT_STEP_M;
    var t = 0.5 * step;
    var tau = 0.0;
    for (var k = 0u; k < steps; k++) {
        let q = p + sun * t;
        if (q.z >= top || q.z < base) {
            break;
        }
        tau += density_at(q) * step;
        t += step;
        step *= CLOUD_LIGHT_STEP_GROWTH;
    }
    // Rasante numa laje plana: o τ pela diagonal é ~1/sun.z maior que o da coluna vertical e o
    // topo (convexo na natureza) ficaria todo na sombra. Abaixo de 30° o τ passa a ser limitado
    // pela coluna vertical acima (trapézio; o primeiro passo não infla a saída do topo).
    if (sun.z >= CLOUD_LOW_SUN_MAX_SIN) {
        return tau;
    }
    let h = (p.z - base) / frame.cloud.y;
    if (h <= CLOUD_LIGHT_VERTICAL_FROM_H) {
        return tau;
    }
    var vertical = 0.0;
    var qz = p;
    // Passo adaptativo: os passos verticais cobrem o resto da laje a partir de `p`.
    let remaining = max(1.0 - h, 0.0) * frame.cloud.y;
    let vertical_step = min(remaining / f32(frame.march.y), CLOUD_LIGHT_STEP_M);
    for (var k = 0u; k < frame.march.y; k++) {
        let low = density_at(qz);
        qz.z += vertical_step;
        let high = density_at(qz);
        vertical += 0.5 * (low + high) * vertical_step;
    }
    let weight = smooth01(CLOUD_LOW_SUN_MAX_SIN, CLOUD_LOW_SUN_FULL_SIN, sun.z);
    return mix(tau, min(tau, vertical), weight);
}

fn light_tau_with_reg(p: vec3<f32>, sun: vec3<f32>, reg: vec2<f32>, wisp: f32, max_steps_override: u32) -> f32 {
    if (sun.z <= 0.0) {
        return 0.0;
    }
    let base = frame.cloud.x;
    let top = base + frame.cloud.y;
    let steps = min(min(frame.march.y, CLOUD_LIGHT_MAX_STEPS), max_steps_override);
    var step = CLOUD_LIGHT_STEP_M;
    var t = 0.5 * step;
    var tau = 0.0;
    for (var k = 0u; k < steps; k++) {
        let q = p + sun * t;
        if (q.z >= top || q.z < base) {
            break;
        }
        if (k < 2u) {
            tau += density_at_with_reg(q, reg, wisp) * step;
        } else {
            let hq = (q.z - base) / frame.cloud.y;
            let offq = weather_offset(q);
            let wq = weather_core(q, offq, macro_value_at(q, offq));
            let rwq = regime_weights(reg.x);
            let sigq = mix(1.0, rwq.x + CLOUD_WISP_SIGMA_LACY * rwq.y + CLOUD_WISP_SIGMA_STRATO * rwq.z + CLOUD_WISP_SIGMA_SMOKY * rwq.w, wisp);
            tau += CLOUD_DENSITY_BASE * CLOUD_COVERAGE_GAIN * sigq * density_cheap_wr(q, hq, wq, reg, wisp) * step;
        }
        t += step;
        step *= CLOUD_LIGHT_STEP_GROWTH;
    }
    if (sun.z >= CLOUD_LOW_SUN_MAX_SIN) {
        return tau;
    }
    let h = (p.z - base) / frame.cloud.y;
    if (h <= CLOUD_LIGHT_VERTICAL_FROM_H) {
        return tau;
    }
    var vertical = 0.0;
    var qz = p;
    let remaining = max(1.0 - h, 0.0) * frame.cloud.y;
    let vertical_step = min(remaining / f32(frame.march.y), CLOUD_LIGHT_STEP_M);
    for (var k = 0u; k < frame.march.y; k++) {
        let low = density_at_with_reg(qz, reg, wisp);
        qz.z += vertical_step;
        let high = density_at_with_reg(qz, reg, wisp);
        vertical += 0.5 * (low + high) * vertical_step;
    }
    let weight = smooth01(CLOUD_LOW_SUN_MAX_SIN, CLOUD_LOW_SUN_FULL_SIN, sun.z);
    return mix(tau, min(tau, vertical), weight);
}

fn light_tau_thin(p: vec3<f32>, sun: vec3<f32>, reg: vec2<f32>, wisp: f32) -> f32 {
    if (sun.z <= 0.0) {
        return 0.0;
    }
    let base = frame.cloud.x;
    let top = base + frame.cloud.y;
    let rw = regime_weights(reg.x);
    let sig = mix(1.0, rw.x + CLOUD_WISP_SIGMA_LACY * rw.y + CLOUD_WISP_SIGMA_STRATO * rw.z + CLOUD_WISP_SIGMA_SMOKY * rw.w, wisp);
    let scale = CLOUD_DENSITY_BASE * CLOUD_COVERAGE_GAIN * 0.55 * sig;
    var tau = 0.0;
    var step = 28.0;
    var t = 14.0;
    for (var k = 0u; k < 2u; k++) {
        let q = p + sun * t;
        if (q.z >= top || q.z < base) {
            break;
        }
        let hq = (q.z - base) / frame.cloud.y;
        let offq = weather_offset(q);
        let wq = weather_core(q, offq, macro_value_at(q, offq));
        tau += scale * density_cheap_wr(q, hq, wq, reg, wisp) * step;
        t += step;
        step *= 2.0;
    }
    return tau;
}

fn light_tau(p: vec3<f32>, sun: vec3<f32>) -> f32 {
    return light_tau_limited(p, sun, CLOUD_LIGHT_MAX_STEPS);
}

// ---------------------------------------------------------------------------------------------
// Cirros (§4.4) — estriados e translúcidos (W31)
// ---------------------------------------------------------------------------------------------

fn cirrus_optical_depth(dir: vec3<f32>) -> f32 {
    let amount = frame.cirrus.x;
    if (amount <= 0.0) {
        return 0.0;
    }
    // W61: os cirros têm vento próprio (2,5× o de superfície, direção +25°): o extra aditivo do
    // uniforme soma ao deslocamento de superfície já assado em `cloud_offset`.
    let offset = vec2<f32>(frame.cloud_offset.x + frame.cloud_offset_cirrus.x, frame.cloud_offset.y + frame.cloud_offset_cirrus.y) * CIRRUS_OFFSET_SCALE;
    let denom = abs(dir.z) + CIRRUS_HORIZON_EPS;
    let uv = vec2<f32>(dir.x, dir.y) * CIRRUS_UV_SCALE / denom + offset;
    let rot = vec2<f32>(
        uv.x * CIRRUS_ROT_COS - uv.y * CIRRUS_ROT_SIN,
        uv.x * CIRRUS_ROT_SIN + uv.y * CIRRUS_ROT_COS,
    );
    let warp = fbm2(rot * CIRRUS_WARP_FREQ, CLOUD_SEED_CIRRUS ^ 0x9e37u, 2u) - 0.5;
    let streak = vec2<f32>(rot.x, rot.y * CIRRUS_STRETCH + warp * CIRRUS_WARP_STRENGTH);
    let band = vec2<f32>(rot.x, rot.y * CIRRUS_NOISE_STRETCH + warp * CIRRUS_WARP_STRENGTH);
    let noise_low = (band + offset * CIRRUS_NOISE_OFFSET_LOW) * CIRRUS_NOISE_LOW * CIRRUS_NOISE_FREQ;
    let noise_high = (band + offset * CIRRUS_NOISE_OFFSET_HIGH) * CIRRUS_NOISE_HIGH * CIRRUS_NOISE_FREQ;
    let n_low = contrast(fbm2(noise_low, CLOUD_SEED_CIRRUS, CIRRUS_OCTAVES));
    let n_high = contrast(fbm2(noise_high, CLOUD_SEED_CIRRUS, CIRRUS_OCTAVES));
    let m_low = clamp((n_low - 1.0 + CIRRUS_THRESHOLD_LOW * amount) / amount, 0.0, 1.0);
    let m_high = clamp((n_high - 1.0 + CIRRUS_THRESHOLD_HIGH * amount) / amount, 0.0, 1.0);
    let tex_low = fbm2(streak * CIRRUS_TEX_LOW * CIRRUS_TEX_FREQ, CLOUD_SEED_CIRRUS_TEX, CIRRUS_OCTAVES);
    let tex_high = fbm2(streak * CIRRUS_TEX_HIGH * CIRRUS_TEX_FREQ, CLOUD_SEED_CIRRUS_TEX, CIRRUS_OCTAVES);
    return CIRRUS_GAIN_LOW * smooth_ramp(m_low) * tex_low + CIRRUS_GAIN_HIGH * smooth_ramp(m_high) * tex_high;
}

fn cirrus_result(dir: vec3<f32>) -> RayResult {
    let tau = cirrus_optical_depth(dir);
    if (tau <= 0.0) {
        return RayResult(vec3<f32>(0.0), 1.0, 0.0, 0.0, 0.0, 0.0);
    }
    let sun = normalize3(frame.sun_dir.xyz);
    let dir_sun = dot(dir, sun);
    var phases: array<vec3<f32>, CLOUD_MS_OCTAVES>;
    for (var i = 0u; i < CLOUD_MS_OCTAVES; i++) {
        phases[i] = phase_octave(dir_sun, i);
    }
    let sun_light = sun_octaves(CIRRUS_LIGHT_TAU, phases);
    let source = sun_light * frame.sun_light.rgb + CLOUD_AMBIENT * frame.sky_light.rgb;
    return RayResult(source * tau, exp(-tau * CIRRUS_EXTINCTION), 0.0, tau * CIRRUS_EXTINCTION, 0.0, 0.0);
}

// ---------------------------------------------------------------------------------------------
// Marcha principal (§4.3) e sombra de nuvem (§2.6)
// ---------------------------------------------------------------------------------------------

fn ign(texel: vec2<u32>, seed: u32) -> f32 {
    let shift = f32(seed & 0xffu) * 0.61803399;
    let p = vec2<f32>(f32(texel.x), f32(texel.y)) + vec2<f32>(shift * 17.0, shift * 31.0);
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

fn march_clouds_jitter(eye: vec3<f32>, dir: vec3<f32>, jitter: f32) -> RayResult {
    // 0.2.9: céu em camadas (opcional no projeto); ausente = o céu de antes, intacto.
    if (frame.cirrus.z > 0.5) {
        return march_layers(eye, dir, jitter);
    }
    let base = frame.cloud.x;
    let thickness = frame.cloud.y;
    let sun = normalize3(frame.sun_dir.xyz);
    let mu = dot(dir, sun);
    var phases: array<vec3<f32>, CLOUD_MS_OCTAVES>;
    for (var octave = 0u; octave < CLOUD_MS_OCTAVES; octave++) {
        phases[octave] = phase_octave(mu, octave);
    }
    var out = RayResult(vec3<f32>(0.0), 1.0, 0.0, 0.0, 0.0, 0.0);
    var best_w_prof = 0.0;
    var best_p = vec3<f32>(0.0);
    if (thickness > 0.0) {
        let interval = slab_interval(eye, dir, base, base + thickness, frame.cache.z);
        if (interval.y > interval.x) {
            let max_fine_steps = select(frame.march.x * 2u, min(frame.march.x * 2u, 128u), cloud_capture_detail);
            let fine_step = (interval.y - interval.x) / f32(max_fine_steps);
            let coarse_step = 2.0 * fine_step;
            let px_angle = max(frame.ground_light.w, 1e-4);
            let jitter_step = select(coarse_step, fine_step * 0.5, cloud_capture_detail);
            var t = interval.x + jitter * jitter_step;
            var in_cloud = false;
            var empty_fine = 0u;
            var t_sum = 0.0;
            var w_sum = 0.0;
            let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
            var reg_cache = vec2<f32>(0.0);
            var reg_xy = vec2<f32>(1.0e9);
            let max_iters = max_fine_steps + 16u;
            for (var iter = 0u; iter < max_iters; iter++) {
                if (t >= interval.y || out.transmittance < CLOUD_TRANSMITTANCE_EARLY) {
                    break;
                }
                let p = eye + dir * t;
                if (!in_cloud) {
                    let h = (p.z - base) / thickness;
                    var w = vec3<f32>(0.0);
                    if (h >= 0.0 && h < 1.0) {
                        let offset = weather_offset(p);
                        w = weather_core(p, offset, macro_value_at(p, offset));
                        let prof = vertical_profile(h, type_kind(frame.cloud.w, w.x));
                        let wp = w.y * prof;
                        if (wp > best_w_prof) {
                            best_w_prof = wp;
                            best_p = p;
                        }
                        if (wisp > 0.0) {
                            let dxy = p.xy - reg_xy;
                            if (dot(dxy, dxy) > 62500.0) {
                                reg_cache = cloud_regime_at(p, offset);
                                reg_xy = p.xy;
                            }
                        }
                        if (density_cheap_wr(p, h, w, reg_cache, wisp) > 0.0) {
                            in_cloud = true;
                            empty_fine = 0u;
                            t = max(interval.x, t - fine_step);
                            continue;
                        }
                    }
                    t += coarse_step;
                } else {
                    let h = (p.z - base) / thickness;
                    var rho = 0.0;
                    var smoky_w = 0.0;
                    if (h >= 0.0 && h < 1.0) {
                        let offset = weather_offset(p);
                        let w = weather_core(p, offset, macro_value_at(p, offset));
                        let prof = vertical_profile(h, type_kind(frame.cloud.w, w.x));
                        let wp = w.y * prof;
                        if (wp > best_w_prof) {
                            best_w_prof = wp;
                            best_p = p;
                        }
                        let fw = select(1.0e6, t * px_angle, cloud_capture_detail);
                        let sm = select(1.0e6, fine_step, cloud_capture_detail);
                        if (wisp <= 0.0) {
                            rho = density_at_filtered_wr(p, h, w, vec2<f32>(0.0), 0.0, fw, sm);
                        } else {
                            let dxy = p.xy - reg_xy;
                            if (dot(dxy, dxy) > 62500.0) {
                                reg_cache = cloud_regime_at(p, offset);
                                reg_xy = p.xy;
                            }
                            smoky_w = regime_weights(reg_cache.x).w * wisp;
                            rho = density_at_filtered_wr(p, h, w, reg_cache, wisp, fw, sm);
                        }
                    }
                    var step_dt = fine_step;
                    if (rho > 0.0) {
                        empty_fine = 0u;
                        var tau = 0.0;
                        if (wisp <= 0.0) {
                            tau = light_tau_limited(p, sun, CLOUD_LIGHT_MAX_STEPS);
                        } else {
                            let ls_lim = select(
                                CLOUD_LIGHT_MAX_STEPS,
                                select(CLOUD_WISP_LOW_RHO_LIGHT_STEPS, select(3u, 4u, cloud_capture_detail), rho < 0.008),
                                rho < CLOUD_WISP_LOW_RHO_LIGHT_CUTOFF,
                            );
                            tau = light_tau_with_reg(p, sun, reg_cache, wisp, ls_lim);
                        }
                        let extinction = exp(-rho * step_dt);
                        let source = select(
                            sample_light(p, rho, tau, mu, phases),
                            sample_light_wisp(p, rho, tau, mu, phases, smoky_w),
                            smoky_w > 0.0,
                        );
                        let weight = out.transmittance * (1.0 - extinction);
                        out.radiance += source * weight;
                        out.transmittance *= extinction;
                        t_sum += t * weight;
                        w_sum += weight;
                    } else {
                        empty_fine += 1u;
                        if (empty_fine >= 2u) {
                            in_cloud = false;
                        }
                    }
                    t += step_dt;
                }
            }
            let raw_cu_t = out.transmittance;
            if (w_sum > 1e-6) {
                let t_avg = t_sum / w_sum;
                let aerial = exp(-t_avg * CLOUD_AERIAL_EXTINCTION);
                out.radiance *= aerial;
                out.transmittance = 1.0 + (out.transmittance - 1.0) * aerial;
            }
            let fade_h = horizon_fade(dir);
            out.cumulus_tau = -log(max(raw_cu_t, 1e-5)) * fade_h;
        }
    }
    let fade = horizon_fade(dir);
    if (best_w_prof > 0.05 && fade > 0.001) {
        let domain = thickness * CLOUD_NOISE_DOMAIN;
        let evo_z = fract(frame.cirrus.y * CLOUD_EVOLVE_SHAPE_Z_RATE);
        let d = vec3<f32>(best_p.x / domain + frame.cloud_offset.z, best_p.y / domain + frame.cloud_offset.w, best_p.z / domain + evo_z);
        let shape_val = shape_value(d);
        out.base_cov = clamp(best_w_prof * (0.45 + 0.55 * shape_val), 0.0, 1.0) * fade;
    }
    if (fade > 0.001 && thickness > 0.0) {
        let mid_p = vec3<f32>(0.0, 0.0, base + 0.5 * thickness);
        let ref_rgb = sample_light(mid_p, 0.05, 0.8, mu, phases);
        out.ref_lum = (0.2126 * ref_rgb.r + 0.7152 * ref_rgb.g + 0.0722 * ref_rgb.b) * fade;
    }
    let cirrus = cirrus_result(dir);
    out.radiance += out.transmittance * cirrus.radiance;
    out.transmittance *= cirrus.transmittance;
    // W25a: no rasante a nuvem se dissolve no céu (transmitância → 1, radiância → 0).
    out.radiance *= fade;
    out.transmittance = mix(1.0, out.transmittance, fade);
    out.cirrus_tau = cirrus.cirrus_tau * fade;
    return out;
}

fn march_clouds(eye: vec3<f32>, dir: vec3<f32>, seed: u32) -> RayResult {
    return march_clouds_jitter(eye, dir, hash01(seed));
}

fn cloud_shadow_at(point: vec3<f32>, sun: vec3<f32>) -> f32 {
    if (frame.cirrus.z > 0.5) {
        return ly_shadow_at(point, sun);
    }
    if (sun.z <= 0.0 || frame.cloud.y <= 0.0) {
        return 1.0;
    }
    let interval = slab_interval(point, sun, frame.cloud.x, frame.cloud.x + frame.cloud.y, frame.cache.z);
    if (interval.y <= interval.x) {
        return 1.0;
    }
    let step = (interval.y - interval.x) / f32(CLOUD_SHADOW_STEPS);
    let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
    let mid_p = point + sun * (0.5 * (interval.x + interval.y));
    let reg_mid = select(vec2<f32>(0.0), cloud_regime_at(mid_p, weather_offset(mid_p)), wisp > 0.0);
    var tau = 0.0;
    for (var index = 0u; index < CLOUD_SHADOW_STEPS; index++) {
        let t = interval.x + (f32(index) + 0.5) * step;
        let q = point + sun * t;
        tau += select(density_at(q), density_at_with_reg(q, reg_mid, wisp), wisp > 0.0) * step;
    }
    return clamp(exp(-tau * CLOUD_SHADOW_STRENGTH), 0.0, 1.0);
}

// Renderiza um bloco do cache equiretangular: cada texel acumula `accum_total` amostras com
// jitter estratificado por IGN; `accum_pass = 0` grava direto, os seguintes fazem média móvel
// com `radiance_prev`/`transmittance_prev`. O conjunto corrente só é trocado após a última passada.
@compute @workgroup_size(8, 8, 1)
fn cs_clouds(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= frame.block.z || id.y >= frame.block.w) {
        return;
    }
    let texel = vec2<u32>(frame.block.x + id.x, frame.block.y + id.y);
    let size = vec2<u32>(u32(frame.cache.x), u32(frame.cache.y));
    if (texel.x >= size.x || texel.y >= size.y) {
        return;
    }
    let dir = texel_to_direction(texel);
    let accum_pass = frame.march.w & 0xffffu;
    let accum_total = max(frame.march.w >> 16u, 1u);
    let jitter = (f32(accum_pass) + ign(texel, frame.march.z)) / f32(accum_total);
    let sample = march_clouds_jitter(frame.camera_pos.xyz, dir, jitter);
    let coord = vec2<i32>(texel);
    var out_rad = vec4<f32>(sample.radiance, sample.ref_lum);
    var out_tr = vec4<f32>(sample.transmittance, sample.cumulus_tau, sample.cirrus_tau, sample.base_cov);
    if (accum_pass > 0u) {
        let w = 1.0 / f32(accum_pass + 1u);
        let prev_rad = textureLoad(radiance_prev, coord, 0);
        let prev_tr = textureLoad(transmittance_prev, coord, 0);
        out_rad = mix(prev_rad, out_rad, w);
        out_tr = mix(prev_tr, out_tr, w);
    }
    textureStore(radiance_out, coord, out_rad);
    textureStore(transmittance_out, coord, out_tr);
}

// Mapa 2D da sombra no chão: cada texel é um ponto do plano XY a ±2 km da câmera (Z-up).
@compute @workgroup_size(8, 8, 1)
fn cs_cloud_shadow(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= frame.block.z || id.y >= frame.block.w) {
        return;
    }
    let texel = vec2<u32>(frame.block.x + id.x, frame.block.y + id.y);
    let side = frame.shadow.w;
    if (side <= 0.0) {
        return;
    }
    let uv = (vec2<f32>(texel) + vec2<f32>(0.5, 0.5)) / side;
    let world = vec3<f32>(
        frame.shadow.x + (uv.x - 0.5) * frame.shadow.z,
        frame.shadow.y + (uv.y - 0.5) * frame.shadow.z,
        0.0,
    );
    let value = cloud_shadow_at(world, normalize3(frame.sun_dir.xyz));
    textureStore(shadow_out, vec2<i32>(texel), vec4<f32>(value, value, value, 1.0));
}

// ---------------------------------------------------------------------------------------------
// W49 — nuvens vivas na prévia (estilo Nubis/Enscape): traçadas no espaço da TELA em ¼ da
// resolução, 1 de cada 16 texels por quadro (padrão Bayer 4×4 em rodízio); os outros 15 são
// reprojetados do quadro anterior pela câmera e pelo vento real. Sem cache de direção: o vento
// pode andar quilômetros (time-lapse) que a imagem segue contínua.
struct LiveFrame {
    inv_view_proj: mat4x4<f32>,
    prev_view_proj: mat4x4<f32>,
    // xyz = câmera atual (m).
    camera_pos: vec4<f32>,
    // xyz = câmera do quadro anterior (m).
    prev_camera_pos: vec4<f32>,
    // xy = deslocamento do vento desde o quadro anterior (m); z = altura média da laje (m); w = 1 refaz tudo.
    wind_delta: vec4<f32>,
    // x = índice do quadro; y/z = tamanho do alvo (texels); w = passo do rodízio (bits 0..7) + flag reproject_only (0x200).
    params: vec4<u32>,
};

@group(3) @binding(0) var<uniform> live: LiveFrame;

// fonte: W49 (2026-11-26) — peso da amostra nova sobre o histórico reprojetado (suaviza o ruído do jitter).
const LIVE_NEW_WEIGHT: f32 = 0.5;
// fonte: W49 (2026-11-26) — distância usada para reprojetar a direção (nuvens ≫ paralaxe da câmera).
const LIVE_REPROJECT_DIST_M: f32 = 1000.0;
// fonte: W49 (2026-11-26) — teto da distância até a laje na reprojeção perto do horizonte.
const LIVE_LAYER_MAX_DIST_M: f32 = 30000.0;

fn live_dir_sub(texel: vec2<u32>, sub: vec2<f32>) -> vec3<f32> {
    let size = vec2<f32>(f32(live.params.y), f32(live.params.z));
    let uv = (vec2<f32>(texel) + sub) / size;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let world = live.inv_view_proj * vec4<f32>(ndc, 0.5, 1.0);
    return normalize3(world.xyz / world.w - live.camera_pos.xyz);
}

fn live_dir(texel: vec2<u32>) -> vec3<f32> {
    return live_dir_sub(texel, vec2<f32>(0.5));
}

fn cache_oct_uv(dir: vec3<f32>) -> vec2<f32> {
    let n = normalize3(dir);
    let z = max(n.z, 0.0);
    let sum = max(abs(n.x) + abs(n.y) + z, 1e-6);
    let ox = n.x / sum;
    let oy = n.y / sum;
    return clamp(vec2<f32>(0.5 * (ox + oy) + 0.5, 0.5 * (ox - oy) + 0.5), vec2<f32>(0.0), vec2<f32>(1.0));
}

fn sample_cache_neighbor_bounds(uv: vec2<f32>) -> array<vec4<f32>, 4> {
    let dims = vec2<f32>(f32(max(frame.cache.x, 1.0)), f32(max(frame.cache.y, 1.0)));
    let hi = vec2<i32>(i32(dims.x) - 1, i32(dims.y) - 1);
    let x = uv.x * dims.x - 0.5;
    let y = uv.y * dims.y - 0.5;
    let b = vec2<i32>(i32(floor(x)), i32(floor(y)));
    let f = vec2<f32>(x - floor(x), y - floor(y));
    let p00 = clamp(b, vec2<i32>(0), hi);
    let p10 = clamp(b + vec2<i32>(1, 0), vec2<i32>(0), hi);
    let p01 = clamp(b + vec2<i32>(0, 1), vec2<i32>(0), hi);
    let p11 = clamp(b + vec2<i32>(1, 1), vec2<i32>(0), hi);

    let r00 = textureLoad(radiance_prev, p00, 0);
    let r10 = textureLoad(radiance_prev, p10, 0);
    let r01 = textureLoad(radiance_prev, p01, 0);
    let r11 = textureLoad(radiance_prev, p11, 0);
    let t00 = textureLoad(transmittance_prev, p00, 0);
    let t10 = textureLoad(transmittance_prev, p10, 0);
    let t01 = textureLoad(transmittance_prev, p01, 0);
    let t11 = textureLoad(transmittance_prev, p11, 0);

    let r_bi = mix(mix(r00, r10, f.x), mix(r01, r11, f.x), f.y);
    let t_bi = mix(mix(t00, t10, f.x), mix(t01, t11, f.x), f.y);
    let min_tr = min(min(t00.r, t10.r), min(t01.r, t11.r));
    let max_tr = max(max(t00.r, t10.r), max(t01.r, t11.r));
    let max_ci = max(max(t00.b, t10.b), max(t01.b, t11.b));

    let l00 = 0.2126 * r00.r + 0.7152 * r00.g + 0.0722 * r00.b;
    let l10 = 0.2126 * r10.r + 0.7152 * r10.g + 0.0722 * r10.b;
    let l01 = 0.2126 * r01.r + 0.7152 * r01.g + 0.0722 * r01.b;
    let l11 = 0.2126 * r11.r + 0.7152 * r11.g + 0.0722 * r11.b;
    let l_min = min(min(l00, l10), min(l01, l11));
    let l_max = max(max(l00, l10), max(l01, l11));
    let lum_rel = (l_max - l_min) / max(l_max, 0.25);

    return array<vec4<f32>, 4>(
        r_bi,
        t_bi,
        vec4<f32>(min_tr, max_tr, max_ci, lum_rel),
        vec4<f32>(0.0),
    );
}

// Halton (2, 3): posição subpixel da amostra `n` (antisserrilhado das nuvens na captura em camadas).
fn halton2(n: u32) -> vec2<f32> {
    var f = 0.5;
    var r = 0.0;
    var i = n + 1u;
    for (var b = 0u; b < 6u; b++) {
        r += f * f32(i & 1u);
        i = i >> 1u;
        f *= 0.5;
    }
    var g = 1.0 / 3.0;
    var q = 0.0;
    var j = n + 1u;
    for (var b = 0u; b < 4u; b++) {
        q += g * f32(j % 3u);
        j = j / 3u;
        g /= 3.0;
    }
    return vec2<f32>(r, q);
}

// Amostra bilinear do histórico em `uv` (0..1); `w < 0` quando fora da tela.
fn live_history(uv: vec2<f32>) -> array<vec4<f32>, 2> {
    let size = vec2<f32>(f32(live.params.y), f32(live.params.z));
    let x = uv.x * size.x - 0.5;
    let y = uv.y * size.y - 0.5;
    let b = vec2<i32>(i32(floor(x)), i32(floor(y)));
    let f = vec2<f32>(x - floor(x), y - floor(y));
    let hi = vec2<i32>(i32(size.x) - 1, i32(size.y) - 1);
    let p00 = clamp(b, vec2<i32>(0), hi);
    let p10 = clamp(b + vec2<i32>(1, 0), vec2<i32>(0), hi);
    let p01 = clamp(b + vec2<i32>(0, 1), vec2<i32>(0), hi);
    let p11 = clamp(b + vec2<i32>(1, 1), vec2<i32>(0), hi);
    let r = mix(
        mix(textureLoad(radiance_prev, p00, 0), textureLoad(radiance_prev, p10, 0), f.x),
        mix(textureLoad(radiance_prev, p01, 0), textureLoad(radiance_prev, p11, 0), f.x),
        f.y,
    );
    let t = mix(
        mix(textureLoad(transmittance_prev, p00, 0), textureLoad(transmittance_prev, p10, 0), f.x),
        mix(textureLoad(transmittance_prev, p01, 0), textureLoad(transmittance_prev, p11, 0), f.x),
        f.y,
    );
    return array<vec4<f32>, 2>(r, t);
}

// Onde esta direção estava no quadro anterior: o ponto da laje recua o vento do quadro e é
// projetado com a câmera anterior. `(-1, -1)` quando sai da tela anterior.
//
// W61: a reprojeção usa o vento dos **cúmulos** (superfície), a camada dominante da laje; os cirros
// andam 2,5× e girados +25° e são refeitos no rodízio Bayer (não têm histórico próprio).
fn live_prev_uv(dir: vec3<f32>) -> vec2<f32> {
    let layer = max(live.wind_delta.z, 1.0);
    let t = min(layer / max(dir.z, 0.02), LIVE_LAYER_MAX_DIST_M);
    let p = dir * t - vec3<f32>(live.wind_delta.x, live.wind_delta.y, 0.0);
    let q = live.prev_camera_pos.xyz + normalize3(p) * LIVE_REPROJECT_DIST_M;
    let clip = live.prev_view_proj * vec4<f32>(q, 1.0);
    if (clip.w <= 1e-4) {
        return vec2<f32>(-1.0);
    }
    let ndc = clip.xy / clip.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0))) {
        return vec2<f32>(-1.0);
    }
    return uv;
}

@compute @workgroup_size(8, 8, 1)
fn cs_clouds_live(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= live.params.y || id.y >= live.params.z) {
        return;
    }
    let texel = id.xy;
    let coord = vec2<i32>(texel);
    let dir = live_dir(texel);
    // 0.2.9: bit 10 = captura em camadas (média corrente por texel, sem reprojeção); bits 12..15 = k.
    let still_accumulate = (live.params.w & 0x400u) != 0u;
    let high_q = (live.params.w & 0x4000u) != 0u;
    let still_k = (live.params.w >> 12u) & 0xfu;
    if (dir.z <= -0.05) {
        textureStore(radiance_out, coord, vec4<f32>(0.0));
        textureStore(transmittance_out, coord, vec4<f32>(1.0, 0.0, 0.0, 0.0));
        return;
    }
    // fonte: W49 (2026-11-26) — ordem Bayer 4×4: cada texel é traçado de novo a cada 16 quadros.
    var bayer = array<u32, 16>(0u, 8u, 2u, 10u, 12u, 4u, 14u, 6u, 3u, 11u, 1u, 9u, 15u, 7u, 13u, 5u);
    let slot = bayer[(texel.y % 4u) * 4u + (texel.x % 4u)];
    let reset = live.wind_delta.w > 0.5;
    // W49/F6b: bit 9 pede só reprojeção quando houver histórico válido dentro do quadro (`!has_history` sempre traça).
    let stride = max(live.params.w & 0xffu, 1u);
    let reproject_only = (live.params.w & 0x200u) != 0u;
    let due = still_accumulate || (!reproject_only && ((slot % stride) == (live.params.x % stride)));
    let prev_uv = select(live_prev_uv(dir), vec2<f32>(-1.0), reset);
    let has_history = prev_uv.x >= 0.0;
    if (has_history && !due) {
        if (high_q && abs(live.wind_delta.x) + abs(live.wind_delta.y) < 1e-4) {
            textureStore(radiance_out, coord, textureLoad(radiance_prev, coord, 0));
            textureStore(transmittance_out, coord, textureLoad(transmittance_prev, coord, 0));
            return;
        }
        let h = live_history(prev_uv);
        textureStore(radiance_out, coord, h[0]);
        textureStore(transmittance_out, coord, h[1]);
        return;
    }
    if (still_accumulate) {
        // 0.2.9: captura refinada por pixel — reutiliza o cache octaédrico em céu limpo ou miolos planos e concentra
        // marcha adaptativa + amostragem subpixel (Halton 2,3) nas bordas, relevo e cirros (`0x800` / `0x2000`).
        let use_cache = (live.params.w & 0x2000u) != 0u;
        var is_sharp = true;
        if (use_cache) {
            let cb = sample_cache_neighbor_bounds(cache_oct_uv(dir));
            let min_tr = cb[2].x;
            let max_tr = cb[2].y;
            let max_ci = cb[2].z;
            let lum_rel = cb[2].w;
            if ((min_tr > 0.995 && max_ci < 0.0015) || (max_tr < 0.025 && lum_rel < 0.07 && max_ci < 0.01)) {
                textureStore(radiance_out, coord, cb[0]);
                textureStore(transmittance_out, coord, cb[1]);
                return;
            }
            is_sharp = (min_tr < 0.96 && max_tr > 0.04) || lum_rel > 0.16 || max_ci > 0.01;
        }
        cloud_capture_detail = (live.params.w & 0x800u) != 0u;
        let n_samples = select(1u, min(max(still_k, 1u), 2u), is_sharp);
        let sample_base = live.params.x * max(still_k, 1u);
        var acc_rad = vec4<f32>(0.0);
        var acc_tr = vec4<f32>(0.0);
        for (var n = 0u; n < n_samples; n++) {
            let sdir = live_dir_sub(texel, halton2(sample_base + n));
            let pixel_seed = (texel.x * 1973u) ^ (texel.y * 9277u) ^ (live.params.x * 26699u) ^ (n * 48611u);
            let sj = (f32(n) + hash01(pixel_seed)) / f32(n_samples);
            let ss = march_clouds_jitter(frame.camera_pos.xyz, sdir, sj);
            acc_rad += vec4<f32>(ss.radiance, ss.ref_lum);
            acc_tr += vec4<f32>(ss.transmittance, ss.cumulus_tau, ss.cirrus_tau, ss.base_cov);
        }
        cloud_capture_detail = false;
        textureStore(radiance_out, coord, acc_rad / f32(n_samples));
        textureStore(transmittance_out, coord, acc_tr / f32(n_samples));
        return;
    }
    let jitter = 0.5;
    ly_live = !high_q;
    cloud_capture_detail = high_q;
    let s = march_clouds_jitter(frame.camera_pos.xyz, dir, jitter);
    cloud_capture_detail = false;
    var out_rad = vec4<f32>(s.radiance, s.ref_lum);
    var out_tr = vec4<f32>(s.transmittance, s.cumulus_tau, s.cirrus_tau, s.base_cov);
    if (!high_q && has_history) {
        let h = live_history(prev_uv);
        let hi = vec2<i32>(i32(live.params.y) - 1, i32(live.params.z) - 1);
        let hc = vec2<i32>(floor(prev_uv * vec2<f32>(f32(live.params.y), f32(live.params.z))));
        var nb_min = h[0].rgb;
        var nb_max = h[0].rgb;
        for (var oy = -1; oy <= 1; oy++) {
            for (var ox = -1; ox <= 1; ox++) {
                let s_nb = textureLoad(radiance_prev, clamp(hc + vec2<i32>(ox, oy), vec2<i32>(0), hi), 0).rgb;
                nb_min = min(nb_min, s_nb);
                nb_max = max(nb_max, s_nb);
            }
        }
        let clamped_rad = clamp(out_rad.rgb, nb_min, nb_max + vec3<f32>(0.005));
        let live_w = 0.28;
        out_rad = vec4<f32>(mix(h[0].rgb, clamped_rad, live_w), mix(h[0].a, out_rad.a, live_w));
        out_tr = mix(h[1], out_tr, live_w);
    }
    textureStore(radiance_out, coord, out_rad);
    textureStore(transmittance_out, coord, out_tr);
}
