//! Ligação da atmosfera física ao frame graph (W20a).
//!
//! Este módulo é o único lugar que junta os passeios isolados de `render-atmosphere` — céu
//! ([`SkyGpu`]), nuvens ([`CloudsGpu`]) e névoa ([`FogGpu`]) — ao nó canônico `sky-atmosphere` e ao
//! HDR do grafo. A ordem de `PASS_ORDER`/JSON **não** ganha nó: nuvens e névoa são sub-passos
//! internos do nó do céu/ambiente (como o GTAO dentro de `ambient-ibl-ssao`).
//!
//! Unidades: o céu e as nuvens saem em cd/m² **físicos**; o raster trabalha na escala
//! `LIGHT_TO_RASTER_SCALE` (`render_raster::params`, a mesma das luzes artificiais: ~100 000 lx de
//! sol valem ~2,5). A composição converte uma vez (`SKY_RADIANCE_TO_WORKING`) e limita ao teto do
//! `Rgba16Float`; a irradiância 1×1, consumida pelo `screen.wgsl` na interface antiga, é
//! `E/π · escala` (`SKY_IRRADIANCE_TO_WORKING`).
//!
//! W43: a montagem do `CloudsGpu` (pipelines, bind groups, texturas e upload do ruído) roda numa
//! thread (`CloudsGpuJob`); a prévia só consulta o canal e segue sem nuvens enquanto não chega — o
//! primeiro quadro e nenhum quadro da prévia esperam a montagem. A captura still espera (W32).
//!
//! Decisões deixadas em aberto pela ficha:
//! 1. W28-N4: as nuvens andam com o relógio do projeto (`time_of_day × 3600` desde 00:00); a prévia
//!    soma o relógio de parede (desligável por [`CLOUD_LIVE_ANIMATION`]) e o still congela no
//!    horário do projeto. O cache por direção assa o vento em rebases de [`CLOUD_CACHE_REBASE_M`] e
//!    a composição reprojeta o mapa entre eles (a sombra fica no máximo um passo atrás);
//! 2. a sombra de nuvem é a saída 1×1 do `CloudsGpu` no ponto do chão sob a câmera, multiplicando o
//!    termo solar direto do `fs_direct` (uma amostra para toda a cena, como o módulo entrega);
//! 3. o disco solar pode passar do teto do `Rgba16Float`; ele é limitado na composição.

use bytemuck::{Pod, Zeroable};
use render_atmosphere::astronomy::CelestialState;
use render_atmosphere::climate::{effective_clouds_for, EffectiveClouds};
use render_atmosphere::cloud_gpu_job::{plan_cloud_gpu, CloudGpuPoll, CloudJobStatus, CloudsGpuJob};
use render_atmosphere::cloud_noise_cache::{self, CloudNoiseJob, CloudNoisePoll};
use render_atmosphere::cloud_noise_cpu::CloudNoiseFields;
use render_atmosphere::clouds::{CloudCacheRun, CloudsGpu, CloudsUniform, LiveCloudsUniform, CLOUD_SHADOW_EXTENT_M};
use render_atmosphere::clouds_cache::{
    cache_key_with_features_and_wispiness, shadow_center, CloudCacheFeatures, CloudCacheKey, CLOUD_CACHE_ACCUM_SAMPLES, CLOUD_CACHE_BLOCKS_PER_FRAME,
    CLOUD_CACHE_HEIGHT, CLOUD_CACHE_WIDTH, CLOUD_SHADOW_BLOCKS_PER_FRAME, CLOUD_SHADOW_SIZE,
};
use render_atmosphere::clouds_cpu::{params_with_wind_and_time, wind_displacement_m, CloudLighting};
use render_atmosphere::fog::{FogGpu, FogInputs, FogUniform};
use render_atmosphere::fog_cpu::{normalize3, FogParams};
use render_atmosphere::gpu_params::{AstroUniform, SCATTER_MU, SCATTER_MU_S, SCATTER_NU};
use render_atmosphere::ibl::{IblCloudInputs, IblPlan};
use render_atmosphere::params::{
    CLOUD_STEPS_DRAFT, CLOUD_STEPS_HIGH, CLOUD_STEPS_MAX, CLOUD_STEPS_MEDIUM, FOG_STEPS_DRAFT, FOG_STEPS_HIGH, FOG_STEPS_MAX, FOG_STEPS_MEDIUM,
    LIGHT_STEPS_DRAFT, LIGHT_STEPS_HIGH, LIGHT_STEPS_MAX, LIGHT_STEPS_MEDIUM,
};
use render_atmosphere::sky_gpu::SkyGpu;
use render_atmosphere::solar;
use render_atmosphere::tables_gpu::{wgsl_source, COMBINE_WGSL, MULTIPLE_WGSL, SCATTER_WGSL, TRANSMITTANCE_WGSL};
use render_atmosphere::SkyParams;
use render_core::settings::RenderSettings;
use render_core::Tier;
use render_raster::params::LIGHT_TO_RASTER_SCALE;
use render_raster::{FrameTargets, HDR_FORMAT};

use crate::frame_graph::PassStatus;

/// Shader da composição céu × nuvens → `sky.color`.
pub const SKY_COMPOSE_WGSL: &str = include_str!("shaders/atmosphere_sky_compose.wgsl");
/// Shader da composição da névoa sobre o HDR.
pub const FOG_COMPOSE_WGSL: &str = include_str!("shaders/atmosphere_fog_compose.wgsl");
/// Shader da conversão da irradiância 1×1 para a interface do `screen.wgsl`.
pub const IRRADIANCE_WGSL: &str = include_str!("shaders/atmosphere_irradiance.wgsl");

/// Animação ao vivo das nuvens na **prévia** (W28-N4). A captura (still) ignora o relógio de parede
/// e usa só o relógio do projeto; `false` desliga a deriva também na prévia.
pub const CLOUD_LIVE_ANIMATION: bool = true;
/// Teto do avanço do relógio de parede por quadro (s): um quadro travado não teleporta as nuvens.
// fonte: ficha W28-N4 — meio segundo absorve um engasgo de quadro sem salto visível na deriva.
pub const CLOUD_LIVE_MAX_DELTA_S: f64 = 0.5;
/// Passo de rebase do cache de direção (m): o vento desloca a laje até este valor antes de assar uma
/// nova geração; entre rebases a composição reprojeta o mapa já calculado (W28-N4, meta ≤ 2 ms).
/// A sombra no chão é assada junto (fica no máximo este passo atrás do céu reprojetado).
// fonte: ficha W28-N4 — 64 m mantém a sombra a ≤ 1,6 % do mapa de 4 km e o paralaxe abaixo de 3°.
pub const CLOUD_CACHE_REBASE_M: f32 = 64.0;
/// Constante de tempo (s) da interpolação exponencial do deslizamento das nuvens (~97 % em 1 s).
// fonte: ficha W31 (2026-11-25) — deslizamento suave estilo Enscape ao longo de ~1 s.
pub const CLOUD_GLIDE_TAU_S: f32 = 0.28;
/// Alcance máximo saturado (m) da reprojeção planar ao deslizar mudanças longas de hora/data.
// fonte: ficha W31 (2026-11-25) — evita colapso do céu quando a hora ou data saltam várias horas.
pub const CLOUD_REPROJECT_MAX_M: f32 = 750.0;
/// Alcance direto (m) antes de entrar no fluxo periódico infinito (1 amostra, nitidez máxima).
// fonte: ficha W31 (2026-11-26) — acima deste deslocamento o shader comuta para fluxo infinito em dupla fase.
pub const CLOUD_FLOW_DIRECT_M: f32 = 350.0;
/// Ciclo periódico (m) do fluxo infinito em dupla fase na composição do céu.
// fonte: ficha W31 (2026-11-26) — desloca até ±130 m em duas fases suaves sem borda, fantasma nem parada.
pub const CLOUD_FLOW_CYCLE_M: f32 = 260.0;
/// Quadros que o modo time-lapse continua depois da última mudança de hora/data (W42): segura o
/// orçamento rápido até a geração em curso fechar e evita alternar modo a cada quadro do arrasto.
// fonte: W42 (2026-11-26) — ~0,35 s a 55 fps.
pub const CLOUD_TIMELAPSE_HOLD_FRAMES: u32 = 20;
/// Variação do relógio solar (h; data × 24 + hora) que pede uma geração nova do cache (W42): 0,02 h
/// = 72 s de sol (~0,3°), para a luz das nuvens acompanhar o arrasto sem reiniciar a geração em curso.
// fonte: W42 (2026-11-26).
pub const CLOUD_TOD_REBAKE_H: f64 = 0.02;
/// Orçamento `(nuvem, sombra)` por quadro das gerações rápidas do time-lapse (câmera parada, 1 passada de
/// acumulação): uma geração inteira fecha em ~16 quadros, rápido o bastante para o cache acompanhar o
/// vento do arrasto dentro do alcance da reprojeção.
// fonte: W42 (2026-11-26) — medido no banco de prova (W38).
pub const CLOUD_TIMELAPSE_BUDGET: (u32, u32) = (6, 1);
/// Orçamento da geração de qualidade completa que substitui a última geração rápida ao soltar o arrasto.
// fonte: W42 (2026-11-26).
pub const CLOUD_REFINE_BUDGET: (u32, u32) = (8, 2);
/// Divisor dos passos de marcha (nuvem e luz) nas gerações rápidas do time-lapse: com 16 blocos/quadro
/// e passos cheios o quadro do arrasto levava 70–160 ms (banco de prova W38, RX 580).
// fonte: W42 (2026-11-26).
pub const CLOUD_TIMELAPSE_STEP_DIVISOR: u32 = 2;
/// Passadas de acumulação das gerações rápidas do time-lapse.
// fonte: W42 (2026-11-26).
pub const CLOUD_TIMELAPSE_ACCUM: u32 = 1;
/// Velocidade visual máxima (m/s) do fluxo na composição durante varreduras bruscas de horário.
// fonte: ficha W31 (2026-11-26) — mantém movimento contínuo e legível em saltos multi-hora por quadro.
pub const CLOUD_FLOW_MAX_SPEED_M_S: f32 = 1800.0;
/// Quadros estáveis antes de reconstruir o cache após mudanças de hora/data/painel na prévia.
// fonte: ficha W31 (2026-11-25) — evita recomeçar o cache em blocos enquanto controles mudam.
pub const CLOUD_SETTLE_FRAMES: u32 = 8;
/// Deslocamento mínimo da câmera (m) entre quadros para considerar câmera em movimento nas nuvens.
// fonte: orçamento W37 rodada 2 — mesmo limiar sub-milimétrico usado no DDGI.
pub const CLOUD_CAMERA_MOVE_EPS_M: f32 = 1e-3;
/// Variação mínima em `inv_view_proj` para detectar rotação/órbita de câmera mesmo sem translação.
// fonte: orçamento W37 rodada 2 — protege o teto de 60 fps quando a câmera gira no lugar.
pub const CLOUD_CAMERA_MATRIX_EPS: f32 = 1e-4;
/// Blocos/quadro de arranque frio com câmera parada (fecha uma geração completa em 64 quadros).
// fonte: orçamento W37 rodada 2 — preserva convergência completa no aquecimento sem spike ao vivo.
pub const CLOUD_PREVIEW_BLOCKS_COLD: u32 = 16;
/// Blocos/quadro para rebase em segundo plano com câmera parada (≤ 3,5 ms/quadro na RX 580).
// fonte: orçamento W37 rodada 2 — amortiza rebases de vento/hora após primeira geração.
pub const CLOUD_PREVIEW_BLOCKS_STILL: u32 = 2;
/// Blocos/quadro de sombra de nuvem em rebase de fundo com câmera parada.
// fonte: orçamento W37 rodada 2 — acompanha a cadência amortizada com custo < 0,3 ms.
pub const CLOUD_PREVIEW_SHADOW_BLOCKS_STILL: u32 = 1;
/// Blocos/quadro caso o arranque frio ocorra com câmera em movimento (≤ 2 ms/quadro na RX 580).
// fonte: orçamento W37 rodada 2 — mantém nuvens dentro de ≤ 4 ms mesmo antes de aquecer.
pub const CLOUD_PREVIEW_BLOCKS_MOVING_COLD: u32 = 1;
/// Duração (s) do fade de entrada das nuvens na abertura (W41 item 2): quando o ruído/cache fica
/// pronto, as nuvens entram com este fade curto em vez de aparecer de repente.
// fonte: ficha W41 (2026-11-26) — fade de abertura ≤ 0,5 s.
pub const CLOUD_OPEN_FADE_S: f32 = 0.5;

/// Fração do fade de abertura em `elapsed_s` (linear: 0 no instante zero, 1 em
/// [`CLOUD_OPEN_FADE_S`] e depois).
#[must_use]
pub fn cloud_open_fade(elapsed_s: f32) -> f32 {
    (elapsed_s / CLOUD_OPEN_FADE_S).clamp(0.0, 1.0)
}

/// `true` enquanto o fade de abertura ainda está em curso (`elapsed_s < CLOUD_OPEN_FADE_S`).
#[must_use]
pub fn cloud_open_fade_active(elapsed_s: f32) -> bool {
    elapsed_s < CLOUD_OPEN_FADE_S
}

/// Instantâneo exato do estado das nuvens exibido pela prévia no clique do still (W31 item 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CloudPreviewSnapshot {
    /// Horário do projeto (`time_of_day * 3600`) correspondente ao quadro da prévia.
    pub project_seconds: f32,
    /// Relógio simulado total (projeto + deriva acumulada da prévia) exibido na tela.
    pub time_seconds: f64,
    /// Deslocamento horizontal do vento (m) exibido na prévia.
    pub wind_m: [f32; 2],
}

/// Data de referência para manter o relógio de nuvens contínuo entre dias e anos sem alterar o zero padrão.
pub const CLOUD_REFERENCE_DATE: &str = "2026-03-21";

/// Segundos simulados contínuos em `f64` desde `00:00` de [`CLOUD_REFERENCE_DATE`].
///
/// Cruzar a meia-noite ou mudar de mês/ano nunca reinicia o relógio das nuvens.
#[must_use]
pub fn project_seconds_f64(settings: &RenderSettings) -> f64 {
    let ref_days = solar::civil_days_from_date(CLOUD_REFERENCE_DATE).unwrap_or(0);
    let days = solar::civil_days_from_date(&settings.atmosphere.date).unwrap_or(ref_days);
    ((days - ref_days) as f64) * 86_400.0 + settings.atmosphere.time_of_day * 3600.0
}

/// Segundos simulados contínuos do projeto (`atmosphere.date` + `time_of_day`) em `f32`.
#[must_use]
pub fn project_seconds(settings: &RenderSettings) -> f32 {
    project_seconds_f64(settings) as f32
}

/// Iluminação física das nuvens pelo Sol ou pela Lua à noite (com cor de horizonte/eclipse lunar).
#[must_use]
pub fn cloud_lighting_from_celestial(settings: &RenderSettings, celestial: &CelestialState) -> CloudLighting {
    let mut lighting = CloudLighting::from_settings(settings);
    let solar_obsc = celestial.eclipse.solar_obscuration as f32;
    if solar_obsc > 0.001 {
        let unc = (1.0 - solar_obsc).clamp(0.0005, 1.0);
        let sky_unc = unc.max(0.002);
        for c in 0..3 {
            lighting.sun_irradiance[c] *= unc;
            lighting.sky_irradiance[c] *= sky_unc;
            lighting.sky_irradiance_top[c] *= sky_unc;
            lighting.ground_irradiance[c] *= unc.max(0.002);
        }
    }
    let sun_elev_deg = celestial.sun.elevation_apparent_rad.to_degrees() as f32;
    let moon_elev_deg = celestial.moon.elevation_apparent_rad.to_degrees() as f32;
    let moon_i = (settings.atmosphere.sun.moon_intensity as f32).max(0.0) * settings.sun_intensity();
    if sun_elev_deg < -0.8 {
        let dep = (-sun_elev_deg - 0.8).max(0.0);
        let dep_smooth = (dep * dep) / (dep + 1.8);
        let twi_keep = (-1.15 * dep_smooth).exp();
        let twi_gone = 1.0 - twi_keep;
        let airglow_c = [0.068 * twi_gone, 0.086 * twi_gone, 0.128 * twi_gone];
        let e_moon = celestial.moon.illuminance_lux as f32 * moon_i;
        let moon_active = moon_elev_deg > -0.3 && moon_i > 0.0 && e_moon > 0.0;
        let moon_up = if moon_active { ((moon_elev_deg + 0.3) / 1.0).clamp(0.0, 1.0) } else { 0.0 };
        let sun_gone = ((-sun_elev_deg - 0.8) / 1.7).clamp(0.0, 1.0);
        let w_moon = moon_up * twi_gone;
        let hor_warm = (1.0 - (moon_elev_deg / 10.0).clamp(0.0, 1.0)).powi(2);
        let umb = celestial.eclipse.lunar_umbral_magnitude.clamp(0.0, 1.0) as f32;
        let base_tint = [1.0 + 0.40 * hor_warm, 1.0 - 0.20 * hor_warm, 1.0 - 0.65 * hor_warm];
        let ecl_tint = [1.45, 0.25, 0.04];
        let elev_sin = celestial.moon.dir_world[2].clamp(0.15, 1.0);
        let solar_fade = (1.0 - 2.0 * sun_gone).max(0.0);
        let moon_gain = ((2.0 * sun_gone - 1.0).max(0.0) * moon_up).clamp(0.0, 1.0);
        if moon_active && sun_gone >= 0.5 {
            lighting.sun_direction = celestial.moon.dir_world;
        }
        for c in 0..3 {
            let t = (base_tint[c] + (ecl_tint[c] - base_tint[c]) * umb).max(0.02);
            let moon_sun = e_moon * moon_gain * (0.36 * elev_sin) * t;
            let sky_m = (e_moon * w_moon * 0.14 * [0.65, 0.85, 1.30][c]).max(airglow_c[c]);
            let ground_m = 0.06 * (e_moon * w_moon * 0.35 + sky_m);
            lighting.sun_irradiance[c] = if moon_active && sun_gone >= 0.5 {
                moon_sun
            } else {
                lighting.sun_irradiance[c] * solar_fade
            };
            lighting.sky_irradiance[c] = lighting.sky_irradiance[c] * (1.0 - twi_gone) + sky_m;
            lighting.sky_irradiance_top[c] = lighting.sky_irradiance_top[c] * (1.0 - twi_gone) + sky_m * 0.80;
            lighting.ground_irradiance[c] = lighting.ground_irradiance[c] * (1.0 - twi_gone) + ground_m;
        }
    }
    lighting
}

/// Versão a partir apenas de `RenderSettings` (para chaves e cache de captura).
#[must_use]
pub fn cloud_lighting_for_frame(settings: &RenderSettings) -> CloudLighting {
    cloud_lighting_from_celestial(settings, &CelestialState::from_settings(settings))
}

/// Quanto a hora do projeto desloca/evolui as nuvens, em time-lapse: 1 h do relógio do projeto
/// = 1 min de vento real. Com 1:1 (antes) arrastar 1 h movia o céu 72 km (vento 20 m/s) e cada
/// quadro do arrasto mostrava um céu sem relação com o anterior ("nuvem tremendo"). Com 1/60 o
/// arrasto 10h→16h desliza ~7 km no total, contínuo quadro a quadro, como um time-lapse.
// fonte: teste no app (2026-11-26) — arrastar a hora do dia fazia as nuvens tremerem.
pub const CLOUD_PROJECT_TIME_SCALE: f64 = 1.0;

/// W49: nuvens vivas na prévia — traçadas no espaço da tela a cada quadro (1/16 dos texels) e
/// reprojetadas pela câmera e pelo vento, em vez do cache de direção. Permite vento real (escala 1:1)
/// e time-lapse contínuo. A captura still segue no cache de direção.
// fonte: W49 (2026-11-26) — reforma das nuvens pedida pelo dono.
pub const CLOUD_LIVE_PREVIEW: bool = true;
/// Divisor da resolução do alvo das nuvens vivas em relação à prévia (¼ por eixo).
// fonte: W49 (2026-11-26) — ~3–4 ms na RX 580 com 1/16 dos texels por quadro.
pub const CLOUD_LIVE_DOWNSCALE: u32 = 4;
/// Passadas (sub-pixel) das nuvens por pixel na captura adaptativa por bloco (cúmulos/cirros nítidos).
pub const CLOUD_LAYERED_STILL_TRACES: u32 = 2;
/// Amostras sub-pixel por pixel (Halton) em cada passada das nuvens na captura por bloco.
pub const CLOUD_LAYERED_STILL_SAMPLES: u32 = 4;
/// Blocos do mapa de sombra das nuvens refeitos por quadro no modo vivo (rodízio).
// fonte: W49 (2026-11-26).
pub const CLOUD_LIVE_SHADOW_BLOCKS: usize = 2;
/// Deslocamento do vento por quadro (m) acima do qual o céu está "rápido" (time-lapse): o rodízio
/// passa de 1/16 para 1/4 dos texels e a marcha usa metade dos passos, para o histórico reprojetado
/// não ficar velho (pontilhado em blocos no banco de prova, 2026-11-26).
// fonte: W49 (2026-11-26).
pub const CLOUD_LIVE_FAST_WIND_M: f32 = 40.0;
/// Quantidade de blocos (4×4 de 64²) do mapa 2D de sombra das nuvens.
// fonte: F6b — 256² / 64² = 16 blocos por passada completa do mapa de sombra.
pub const CLOUD_LIVE_SHADOW_TOTAL_BLOCKS: u32 = 16;

/// Passos da marcha das nuvens vivas com o divisor do orçamento W60 e o modo rápido do time-lapse.
#[must_use]
pub const fn cloud_march_steps(cloud: u32, cloud_light: u32, divisor: u32, fast: bool) -> (u32, u32) {
    let divisor = if divisor == 0 { 1 } else { divisor };
    let cloud = if fast { cloud / 2 } else { cloud };
    let cloud_light = if fast { cloud_light / 2 } else { cloud_light };
    let cloud = cloud / divisor;
    let cloud_light = cloud_light / divisor;
    (if cloud < 8 { 8 } else { cloud }, if cloud_light < 2 { 2 } else { cloud_light })
}

/// Decide `reproject_only` para `cs_clouds_live`:
/// - `reset` ou `fast` ou `idle_refining`: traça sempre (`false`).
/// - `camera_moving`: traça a cada 4 quadros (`frame_index % 4 == 0`), reprojetando os demais.
/// - câmera parada fora de refino após fechar os 16 blocos iniciais (`still_traces >= 16`): traça a cada 4 quadros.
#[must_use]
pub const fn cloud_live_reproject_only(reset: bool, fast: bool, idle_refining: bool, camera_moving: bool, frame_index: u32, still_traces: u32) -> bool {
    if reset || fast || idle_refining {
        return false;
    }
    if camera_moving {
        !frame_index.is_multiple_of(4)
    } else {
        still_traces >= 16 && !frame_index.is_multiple_of(4)
    }
}

/// Orçamento de nuvens vivas `(step_divisor, shadow_blocks)` por estado da câmera e da semente
/// da sombra. Em movimento amortiza os passos e a cadência dos blocos de sombra para manter 60 fps
/// sem alterar a captura (`still`) nem o refino progressivo em repouso (`idle_refining`).
#[must_use]
pub const fn cloud_live_moving_budget(
    camera_moving: bool,
    idle_refining: bool,
    cloud_step_divisor: u32,
    frame_index: u32,
    shadow_seeded: bool,
) -> (u32, usize) {
    let base_divisor = if cloud_step_divisor == 0 { 1 } else { cloud_step_divisor };
    let step_divisor = if camera_moving && !idle_refining && base_divisor < 4 {
        4
    } else {
        base_divisor
    };
    let shadow_blocks = if idle_refining {
        if shadow_seeded {
            0
        } else {
            CLOUD_LIVE_SHADOW_BLOCKS
        }
    } else if camera_moving {
        if frame_index.is_multiple_of(8) {
            1
        } else {
            0
        }
    } else if !shadow_seeded {
        CLOUD_LIVE_SHADOW_BLOCKS
    } else if frame_index.is_multiple_of(4) {
        1
    } else {
        0
    };
    (step_divisor, shadow_blocks)
}

/// Estado do quadro vivo anterior (W49).
#[derive(Debug, Clone, Copy)]
struct LiveCloudState {
    sig: u64,
    sun_dir: [f32; 3],
    wind: [f32; 2],
    view_proj: [[f32; 4]; 4],
    camera: [f32; 3],
    frame: u32,
    trace_index: u32,
    still_traces: u32,
    high_q: bool,
}

/// Detecta salto grande na direção solar (~5,7°) para invalidar a radiância das nuvens vivas.
/// Ângulo (rad) de um pixel no centro do quadro, pela inversa da view-projection (filtro de detalhe do céu).
fn pixel_angle_rad(inv_view_proj: [[f32; 4]; 4], camera_pos: [f32; 3], width: u32, height: u32) -> f32 {
    let dir = |nx: f32, ny: f32| {
        let m = inv_view_proj;
        // Colunas (`m[coluna][linha]`), plano intermediário z = 0,5 como no `sky_ray` do WGSL.
        let v = [0, 1, 2, 3].map(|r| m[0][r] * nx + m[1][r] * ny + m[2][r] * 0.5 + m[3][r]);
        let w = if v[3].abs() > 1e-12 { v[3] } else { 1.0 };
        let d = [v[0] / w - camera_pos[0], v[1] / w - camera_pos[1], v[2] / w - camera_pos[2]];
        let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().max(1e-12);
        [d[0] / len, d[1] / len, d[2] / len]
    };
    let a = dir(0.0, 0.0);
    let dx = dir(2.0 / width.max(1) as f32, 0.0);
    let dy = dir(0.0, 2.0 / height.max(1) as f32);
    let angle = |p: [f32; 3], q: [f32; 3]| (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]).clamp(-1.0, 1.0).acos();
    angle(a, dx).max(angle(a, dy)).clamp(1e-5, 0.01)
}

const fn sun_direction_jumped(prev: [f32; 3], current: [f32; 3]) -> bool {
    let dot = prev[0] * current[0] + prev[1] * current[1] + prev[2] * current[2];
    dot < 0.995
}

/// Inversa 4×4 (cofatores). `None` quando singular. Vale para qualquer convenção de linha/coluna.
#[must_use]
pub fn invert4(m: [[f32; 4]; 4]) -> Option<[[f32; 4]; 4]> {
    let a: [f64; 16] = std::array::from_fn(|i| f64::from(m[i / 4][i % 4]));
    let mut inv = [0.0_f64; 16];
    inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
    inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
    inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
    inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
    inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
    inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
    inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
    inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
    inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
    inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
    inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
    inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
    inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
    inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
    inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
    inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
    let det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
    if det.abs() < 1e-20 {
        return None;
    }
    Some(std::array::from_fn(|r| std::array::from_fn(|c| (inv[r * 4 + c] / det) as f32)))
}

/// Perfil de diagnóstico: com `HESTIA_PERFIL_ARQ=<arquivo>` acrescenta a linha ao arquivo.
pub fn perfil_log(linha: &str) {
    if let Some(caminho) = std::env::var_os("HESTIA_PERFIL_ARQ") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(caminho) {
            let _ = writeln!(f, "{linha}");
        }
    }
}

/// Relógio solar (h) do quadro: dia do ano × 24 + hora local (W42). Muda com o arrasto de hora e de
/// data; serve para detectar o time-lapse e pedir gerações novas da luz das nuvens.
#[must_use]
pub fn sun_clock_hours(settings: &RenderSettings) -> f64 {
    let a = &settings.atmosphere;
    // Âncora em 2025-12-31 preserva `day_of_year` de 2026 e continua monotônica na virada do ano.
    let epoch = solar::civil_days_from_date("2025-12-31").unwrap_or(0);
    let days = solar::civil_days_from_date(&a.date).unwrap_or_else(|| epoch + i64::from(solar::day_of_year(&a.date).unwrap_or(80)));
    ((days - epoch) as f64) * 24.0 + a.time_of_day
}

/// Tempo (s) que desloca as nuvens: still = relógio do projeto em time-lapse
/// ([`CLOUD_PROJECT_TIME_SCALE`]); prévia = isso + relógio de parede acumulado (se
/// [`CLOUD_LIVE_ANIMATION`]). O still **não** lê o relógio de parede.
#[must_use]
pub fn cloud_time_seconds(settings: &RenderSettings, still: bool, wall_seconds: f64) -> f64 {
    let project = project_seconds_f64(settings) * CLOUD_PROJECT_TIME_SCALE;
    if still || !CLOUD_LIVE_ANIMATION {
        project
    } else {
        project + wall_seconds.max(0.0)
    }
}

/// Radiação física (cd/m²) → unidades do raster; a mesma escala de `LIGHT_TO_RASTER_SCALE`.
// spec: SPEC-ATMOSFERA-V2 §2.4 — a radiação do céu entra no buffer HDR na escala do raster.
pub const SKY_RADIANCE_TO_WORKING: f32 = LIGHT_TO_RASTER_SCALE;
/// Passadas do cache direcional gravado com a prévia parada (o mapa é visto em reflexo, não direto).
// fonte: calibração Casa Vitrine (2026-12-15) — 2 passadas de 16 quadros fecham dentro dos 64 quadros do repouso.
pub const CLOUD_IDLE_CACHE_ACCUM: u32 = 2;
/// Irradiância física (lx) → unidades de radiação lambertiana do raster: `E/π · escala`.
// spec: SPEC-ATMOSFERA-V2 §2.4 — a irradiância do céu alimenta o preenchimento difuso do raster.
pub const SKY_IRRADIANCE_TO_WORKING: f32 = LIGHT_TO_RASTER_SCALE / std::f32::consts::PI;

/// Escala aplicada à irradiância 1×1, espelhada no WGSL (`IRRADIANCE_WGSL`).
// spec: SPEC-ATMOSFERA-V2 §2.4 — 1/π do raster (Lambert: albedo/π · E).
pub const SKY_IRRADIANCE_TO_WORKING_LITERAL: f32 = 0.000_023_873_24;
/// Teto do alvo `Rgba16Float` (espelho de `render_raster::params::HDR_F16_MAX`).
// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do `Rgba16Float`.
pub const HDR_F16_MAX_LITERAL: f32 = 65_504.0;

/// Formato bruto do céu (precisa do disco solar acima do teto do `Rgba16Float`).
pub const SKY_RAW_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba32Float;

/// Uniforme da composição do céu (144 B): inversa da view-projection + câmera + escala/noite +
/// reprojeção/fluxo do vento + ajuste óptico ao vivo durante arrasto do painel + fade de abertura.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
struct SkyComposeUniform {
    inv_view_proj: [[f32; 4]; 4],
    camera_pos: [f32; 4],
    params: [f32; 4],
    /// `(shift_x_m, shift_y_m, altura_da_laje_m, fase_fluxo)` do vento desde o cache exibido.
    cloud_shift: [f32; 4],
    /// `(ganho_cumulos, vies_cobertura, ganho_cirros, ativo)` do arrasto ao vivo no painel.
    cloud_live: [f32; 4],
    /// W41: `x` = fração do fade de abertura (0 = céu limpo, 1 = nuvens plenas); `yzw` livres.
    cloud_fade: [f32; 4],
}

/// Passos de nuvem/névoa por preset (`SPEC-QUALIDADE-PRESETS`/`SCHEMAS §3.2`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtmosphereSteps {
    /// Passos da marcha principal das nuvens.
    pub cloud: u32,
    /// Passos da marcha de luz das nuvens.
    pub cloud_light: u32,
    /// Passos da marcha da névoa.
    pub fog: u32,
}

/// Tabela de passos por preset: `draft < balanced (medium) < high`; `ultra`/`capture` usam o máximo.
#[must_use]
pub const fn steps_for_tier(tier: Tier) -> AtmosphereSteps {
    match tier {
        Tier::Draft => AtmosphereSteps {
            cloud: CLOUD_STEPS_DRAFT,
            cloud_light: LIGHT_STEPS_DRAFT,
            fog: FOG_STEPS_DRAFT,
        },
        Tier::Medium => AtmosphereSteps {
            cloud: CLOUD_STEPS_MEDIUM,
            cloud_light: LIGHT_STEPS_MEDIUM,
            fog: FOG_STEPS_MEDIUM,
        },
        Tier::High => AtmosphereSteps {
            cloud: CLOUD_STEPS_HIGH,
            cloud_light: LIGHT_STEPS_HIGH,
            fog: FOG_STEPS_HIGH,
        },
        Tier::Ultra | Tier::Capture => AtmosphereSteps {
            cloud: CLOUD_STEPS_MAX,
            cloud_light: LIGHT_STEPS_MAX,
            fog: FOG_STEPS_MAX,
        },
    }
}

/// O que o nó `sky-atmosphere` liga neste frame (lógica pura, testável sem GPU).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtmospherePlan {
    /// Nuvens executam (`atmosphere.clouds.density > 0`).
    pub clouds: bool,
    /// Névoa executa (`atmosphere.fog.density > 0`).
    pub fog: bool,
    /// A sombra de nuvem 1×1 multiplica o termo solar direto (só com nuvens).
    pub cloud_shadow: bool,
    /// Passos por preset.
    pub steps: AtmosphereSteps,
}

/// Nuvens no render de produção. **Religadas** na W25a: a marcha agora vai para um cache de direção
/// (1536×384, blocos de ~2 ms por quadro, textura anterior valendo até a nova ficar pronta) e a
/// sombra é um mapa 2D de 256² sobre ±2 km (`screen.wgsl`), não mais um escalar de um ponto. A
/// translação da câmera não invalida o cache; densidade 0 continua desligando tudo (imagem igual).
pub const CLOUDS_IN_PRODUCTION: bool = true;

/// Céu exibido que alimenta [`AtmosphereLink::encode_sky_seen`]: parâmetros, escala e chave dos astros.
pub struct SkySeenSky<'a> {
    pub params: &'a SkyParams,
    pub scale: f32,
    pub astro_key: [f32; 4],
}

impl AtmospherePlan {
    /// Aplica os interruptores de produção ao plano decidido pelos settings.
    #[must_use]
    pub fn for_production(mut self) -> Self {
        self.clouds = self.clouds && CLOUDS_IN_PRODUCTION;
        self.cloud_shadow = self.cloud_shadow && CLOUDS_IN_PRODUCTION;
        self
    }

    /// Decide os sub-passos da atmosfera a partir dos settings e do preset.
    ///
    /// `capture = true` (still) força os passos máximos (`SPEC-QUALIDADE-PRESETS`); a prévia segue
    /// o preset (`draft < balanced < high`).
    #[must_use]
    pub fn from_settings(settings: &RenderSettings, tier: Tier, capture: bool) -> Self {
        let c = &settings.atmosphere.clouds;
        // 0.2.9: no céu em camadas, cirros e altocúmulos também ligam o passe (mesmo com cúmulos em 0).
        let clouds = c.density > 0.0 || (c.is_layered() && (c.cirrus > 0.0 || c.altocumulus_amount() > 0.0));
        let fog = settings.atmosphere.fog.density > 0.0;
        Self {
            clouds,
            fog,
            // `shadows.cloudShadow = false` desliga só o mapa 2D da sombra (céu/IBL seguem iguais).
            cloud_shadow: clouds && settings.shadows.cloud_shadow,
            steps: if capture { steps_for_tier(Tier::Capture) } else { steps_for_tier(tier) },
        }
    }
}

/// Mapas do cache de nuvens que a captura realmente usa. Pular um mapa cujo resultado não entra
/// na imagem evita gerá-lo sem alterar pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CaptureCloudWork {
    /// Mapa direcional (radiância/transmitância): IBL, ambiente e reflexos.
    pub radiance: bool,
    /// Mapa 2D da sombra (luz solar direta).
    pub shadow: bool,
}

impl CaptureCloudWork {
    /// Todos os mapas (comportamento anterior).
    pub const ALL: Self = Self { radiance: true, shadow: true };
    /// Nenhum mapa necessário.
    pub const NONE: Self = Self {
        radiance: false,
        shadow: false,
    };

    /// `true` quando há ao menos um mapa a assar.
    #[must_use]
    pub const fn busy(self) -> bool {
        self.radiance || self.shadow
    }

    /// Projeção nos mapas da chave/cache em `render-atmosphere`.
    #[must_use]
    pub const fn features(self) -> CloudCacheFeatures {
        CloudCacheFeatures {
            radiance: self.radiance,
            shadow: self.shadow,
        }
    }
}

/// Decide, sem GPU, quais mapas do cache de nuvens a captura precisa.
///
/// - O mapa direcional só é usado por IBL/ambiente/reflexos (`IblPlan::from_tier(tier).specular`)
///   ou pelo traçado de caminhos; no preset `Draft` sem path tracing ele é pulado (o céu visível
///   da captura usa as nuvens por pixel).
/// - O mapa de sombra segue `shadows.cloudShadow` (e some quando as nuvens estão desligadas).
/// - A prévia/edição interativa não passa por aqui (continua com os dois mapas).
#[must_use]
pub fn capture_cloud_work(settings: &RenderSettings, tier: Tier, pathtrace_override: Option<bool>) -> CaptureCloudWork {
    let plan = AtmospherePlan::from_settings(settings, tier, true).for_production();
    if !plan.clouds {
        return CaptureCloudWork::NONE;
    }
    let pathtrace = pathtrace_override.unwrap_or_else(|| settings.quality.pathtrace_enabled());
    let radiance = IblPlan::from_tier(tier).specular || pathtrace;
    CaptureCloudWork {
        radiance,
        shadow: plan.cloud_shadow,
    }
}

/// Chave das tabelas do céu (entrada da cache de geração).
///
/// As tabelas do Bruneton geradas em compute **não dependem da direção do sol**: a direção entra
/// no uniforme do quadro (`SkyUniform`). A chave é, portanto, a física fixa (constantes +
/// altitude dos olhos) e fica **estável** para qualquer `SkyParams`; trocar a hora não regenera as
/// tabelas, que é o que a ficha pede ("geradas UMA vez e cacheadas").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SkyTablesKey(u64);

impl SkyTablesKey {
    /// Constrói a chave a partir da física fixa do céu.
    #[must_use]
    pub fn from_physics(sky: &SkyParams) -> Self {
        // Assinatura FNV-1a dos f32 que definem as tabelas. `sky` não entra: a direção do sol é
        // uniforme por quadro e as tabelas são independentes dela (ver doc do tipo).
        let _ = sky;
        let mut hash = 0xcbf2_9ce4_8422_2325_u64;
        let mut push = |value: f32| {
            for byte in value.to_bits().to_le_bytes() {
                hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
            }
        };
        push(render_atmosphere::params::R_BOTTOM_KM);
        push(render_atmosphere::params::R_TOP_KM);
        push(render_atmosphere::params::EYE_ALTITUDE_KM);
        for value in render_atmosphere::params::BETA_RAYLEIGH_KM {
            push(value);
        }
        push(render_atmosphere::params::H_RAYLEIGH_KM);
        push(render_atmosphere::params::BETA_MIE_SCATTER_KM);
        push(render_atmosphere::params::BETA_MIE_EXTINCTION_KM);
        push(render_atmosphere::params::H_MIE_KM);
        push(render_atmosphere::params::G_MIE);
        for value in render_atmosphere::params::BETA_OZONE_KM {
            push(value);
        }
        push(render_atmosphere::params::MU_S_MIN);
        push(render_atmosphere::params::ALBEDO_SOLO);
        Self(hash)
    }

    /// Valor de 64 bits da chave (depuração/testes).
    #[must_use]
    pub const fn value(self) -> u64 {
        self.0
    }
}

/// Estado do céu no relatório do frame: GPU física ou gradiente analítico de fallback.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkyBackend {
    /// `SkyGpu`: tabelas do Bruneton + composição.
    Gpu,
    /// Gradiente analítico do `screen.wgsl` (criação do céu GPU indisponível).
    AnalyticFallback,
}

/// Decide o backend do céu: físico quando a ligação foi criada, senão o gradiente analítico.
#[must_use]
pub const fn sky_backend(link_available: bool) -> SkyBackend {
    if link_available {
        SkyBackend::Gpu
    } else {
        SkyBackend::AnalyticFallback
    }
}

/// Relatório dos sub-passos da atmosfera (vai para `FrameStats`, nunca para o protocolo).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtmosphereRun {
    pub backend: SkyBackend,
    pub clouds: PassStatus,
    pub fog: PassStatus,
    pub steps: AtmosphereSteps,
}

/// Vento (m) do cache por direção (W28-N4): `baked` é a geração em andamento/última e `displayed`
/// é o conjunto de texturas que está sendo amostrado (a geração anterior segue valendo até a nova
/// fechar). A diferença `current − displayed` é a reprojeção aplicada na composição.
#[derive(Debug, Clone, Copy, PartialEq)]
struct CloudWindState {
    baked: [f32; 2],
    displayed: [f32; 2],
}

impl CloudWindState {
    const fn new(wind: [f32; 2]) -> Self {
        Self { baked: wind, displayed: wind }
    }

    /// Decide o vento da próxima geração: só reassa com o cache pronto e depois de
    /// [`CLOUD_CACHE_REBASE_M`]; durante a geração o vento assado fica congelado (chave estável).
    fn advance(self, current: [f32; 2], ready: bool) -> Self {
        let dx = current[0] - self.baked[0];
        let dy = current[1] - self.baked[1];
        if ready && dx.hypot(dy) >= CLOUD_CACHE_REBASE_M {
            Self {
                baked: current,
                displayed: self.displayed,
            }
        } else {
            self
        }
    }
}

/// Limita suavemente o deslocamento de reprojeção (`M * (1 - exp(-len / M))`) para saltos multi-km
/// de hora/data deslizarem com naturalidade sem colapsar o céu perto do horizonte.
#[must_use]
pub fn bounded_cloud_shift(delta: [f32; 2]) -> [f32; 2] {
    let len = delta[0].hypot(delta[1]);
    if len <= 1e-6 {
        return [0.0, 0.0];
    }
    let capped = CLOUD_REPROJECT_MAX_M * (1.0 - (-len / CLOUD_REPROJECT_MAX_M).exp());
    let scale = capped / len;
    [delta[0] * scale, delta[1] * scale]
}

/// Deslocamento linear (W42, time-lapse): segue o vento exatamente e só corta no alcance máximo da
/// reprojeção — a compressão exponencial de [`bounded_cloud_shift`] fazia a nuvem "frear" no arrasto.
#[must_use]
pub fn linear_cloud_shift(delta: [f32; 2]) -> [f32; 2] {
    let len = delta[0].hypot(delta[1]);
    if len <= CLOUD_REPROJECT_MAX_M {
        return delta;
    }
    let scale = CLOUD_REPROJECT_MAX_M / len;
    [delta[0] * scale, delta[1] * scale]
}

fn hash_bytes(hash: &mut u64, bytes: &[u8]) {
    for &byte in bytes {
        *hash = (*hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
    }
}

fn canonical_f64(value: f64) -> f64 {
    if value == 0.0 {
        0.0
    } else {
        value
    }
}

fn canonical_f32(value: f32) -> f32 {
    if value == 0.0 {
        0.0
    } else {
        value
    }
}

/// Orçamento `(blocos_nuvem, blocos_sombra)` por quadro na prévia ao vivo:
/// - câmera andando após o primeiro cache aquecido: `(0, 0)` (usa reprojeção barata);
/// - câmera andando antes do cache aquecer: `(1, 1)` (≤ 2 ms);
/// - câmera parada no arranque frio: `(16, 4)` (fecha em 64 quadros);
/// - câmera parada em rebases de fundo: `(2, 1)` (amortizado em ≤ 3,5 ms).
#[must_use]
pub const fn cloud_preview_budget(camera_moving: bool, completed_once: bool) -> (u32, u32) {
    match (camera_moving, completed_once) {
        (true, true) => (0, 0),
        (true, false) => (CLOUD_PREVIEW_BLOCKS_MOVING_COLD, 1),
        (false, false) => (CLOUD_PREVIEW_BLOCKS_COLD, 4),
        (false, true) => (CLOUD_PREVIEW_BLOCKS_STILL, CLOUD_PREVIEW_SHADOW_BLOCKS_STILL),
    }
}

fn camera_has_moved(prev_pos: Option<[f32; 3]>, pos: [f32; 3], prev_inv_vp: Option<[[f32; 4]; 4]>, inv_vp: [[f32; 4]; 4]) -> bool {
    let Some(p0) = prev_pos else {
        return false;
    };
    let dx = pos[0] - p0[0];
    let dy = pos[1] - p0[1];
    let dz = pos[2] - p0[2];
    if (dx * dx + dy * dy + dz * dz).sqrt() > CLOUD_CAMERA_MOVE_EPS_M {
        return true;
    }
    let Some(m0) = prev_inv_vp else {
        return false;
    };
    for col in 0..4 {
        for row in 0..4 {
            if (inv_vp[col][row] - m0[col][row]).abs() > CLOUD_CAMERA_MATRIX_EPS {
                return true;
            }
        }
    }
    false
}

/// Relógio das nuvens da captura: o instantâneo da prévia (mesmo projeto, até 1 s de diferença) ou o relógio do projeto.
/// Devolve `(segundos, deslocamento_do_vento_m)`. Compartilhado entre o quadro de captura e o preparo do cache.
fn resolve_cloud_clock(
    settings: &RenderSettings,
    still: bool,
    wall_seconds: f64,
    still_snapshot: Option<CloudPreviewSnapshot>,
    last_preview: Option<CloudPreviewSnapshot>,
) -> (f64, [f32; 2]) {
    resolve_cloud_clock_with_override(settings, still, wall_seconds, still_snapshot, last_preview, None)
}

fn resolve_cloud_clock_with_override(
    settings: &RenderSettings,
    still: bool,
    wall_seconds: f64,
    still_snapshot: Option<CloudPreviewSnapshot>,
    last_preview: Option<CloudPreviewSnapshot>,
    time_override: Option<f64>,
) -> (f64, [f32; 2]) {
    if let Some(ov) = time_override.filter(|v| v.is_finite()) {
        return (ov, wind_displacement_m(&settings.atmosphere.wind, ov as f32));
    }
    let project_s = project_seconds(settings);
    let still_snap = if still {
        still_snapshot.or(last_preview).filter(|snap| (snap.project_seconds - project_s).abs() <= 1.0)
    } else {
        None
    };
    let seconds = match still_snap {
        Some(snap) => snap.time_seconds,
        None => cloud_time_seconds(settings, still, wall_seconds),
    };
    let current = match still_snap {
        Some(snap) => snap.wind_m,
        None => wind_displacement_m(&settings.atmosphere.wind, seconds as f32),
    };
    (seconds, current)
}

/// Uniforme, chave do cache e altura da camada do cache de nuvens da captura. Uma só fonte para o quadro de captura e o
/// preparo: chaves diferentes recomeçariam a geração do cache.
fn still_cloud_job(
    settings: &RenderSettings,
    plan: &AtmospherePlan,
    lighting: &CloudLighting,
    current: [f32; 2],
    seconds: f64,
    center: [f32; 2],
    work: CaptureCloudWork,
) -> (CloudsUniform, CloudCacheKey, f32) {
    let params = params_with_wind_and_time(settings, current, seconds as f32);
    let wisp = settings.atmosphere.clouds.effective_wispiness(params.variety);
    let key = cache_key_with_features_and_wispiness(&params, lighting, plan.steps.cloud, plan.steps.cloud_light, center, work.features(), wisp);
    let frame = CloudsUniform::new(&params, lighting)
        .with_wispiness(wisp)
        .with_march(plan.steps.cloud, plan.steps.cloud_light)
        .with_cache(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT)
        .with_shadow(center, CLOUD_SHADOW_EXTENT_M, CLOUD_SHADOW_SIZE);
    (frame, key, params.base_height + 0.5 * params.thickness)
}

/// Chave pura do cache de nuvens de uma captura: relógio/vento resolvidos como no still, sol e
/// nuvens efetivos, passos de qualidade, centro do mapa de sombra (célula de 256 m da câmera) e os
/// mapas usados. Não inclui resolução, formatos, semente da amostragem nem tipo de saída.
#[must_use]
pub fn still_cloud_cache_key(
    settings: &RenderSettings,
    plan: &AtmospherePlan,
    lighting: &CloudLighting,
    camera_pos: [f32; 3],
    still_snapshot: Option<CloudPreviewSnapshot>,
    last_preview: Option<CloudPreviewSnapshot>,
    work: CaptureCloudWork,
) -> CloudCacheKey {
    let (seconds, current) = resolve_cloud_clock(settings, true, 0.0, still_snapshot, last_preview);
    let params = params_with_wind_and_time(settings, current, seconds as f32);
    let wisp = settings.atmosphere.clouds.effective_wispiness(params.variety);
    cache_key_with_features_and_wispiness(
        &params,
        lighting,
        plan.steps.cloud,
        plan.steps.cloud_light,
        shadow_center(camera_pos),
        work.features(),
        wisp,
    )
}

fn cloud_target_signature(settings: &RenderSettings, steps: AtmosphereSteps, shadow_center: [f32; 2]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    let a = &settings.atmosphere;
    // W42: hora e data NÃO entram — mudar o relógio solar é tratado como deriva contínua (gerações
    // novas em segundo plano + reprojeção), não como "congelar e reconstruir depois".
    for value in [
        f64::from(a.time_zone),
        a.latitude,
        a.longitude,
        a.true_north_offset,
        a.sun.intensity,
        a.clouds.density,
        a.clouds.variety,
        a.clouds.cirrus,
        a.clouds.base_height,
        a.clouds.thickness,
        a.clouds.offset_x,
        a.clouds.offset_z,
        a.wind.strength,
        a.wind.direction,
    ] {
        hash_bytes(&mut hash, &canonical_f64(value).to_bits().to_le_bytes());
    }
    for value in [steps.cloud, steps.cloud_light] {
        hash_bytes(&mut hash, &value.to_le_bytes());
    }
    for value in shadow_center {
        hash_bytes(&mut hash, &canonical_f32(value).to_bits().to_le_bytes());
    }
    hash_bytes(&mut hash, &[u8::from(a.clouds.auto)]);
    // 0.2.9: o céu em camadas refaz as nuvens; desligado não mistura nada (assinatura de antes intacta).
    if a.clouds.is_layered() {
        hash_bytes(&mut hash, &[1]);
        hash_bytes(&mut hash, &canonical_f64(a.clouds.altocumulus_amount()).to_bits().to_le_bytes());
    }
    if let Some(wispiness) = a.clouds.wispiness {
        hash_bytes(&mut hash, &[2]);
        hash_bytes(&mut hash, &canonical_f64(wispiness).to_bits().to_le_bytes());
    }
    hash
}

fn live_cloud_modulation(baked: EffectiveClouds, target: EffectiveClouds) -> [f32; 4] {
    let eps = 1e-4_f32;
    if (baked.density - target.density).abs() <= eps && (baked.variety - target.variety).abs() <= eps && (baked.cirrus - target.cirrus).abs() <= eps {
        return [1.0, 0.0, 1.0, 0.0];
    }
    let cumulus_gain = if target.density <= 0.0 {
        0.0
    } else if baked.density > 1e-4 {
        target.density / baked.density
    } else {
        target.density / 0.35
    }
    .clamp(0.0, 6.0);
    let cov_shift = ((target.density - baked.density) * 0.75 + (target.variety - baked.variety) * 0.22).clamp(-1.0, 1.0);
    let cirrus_gain = if target.cirrus <= 0.0 {
        0.0
    } else if baked.cirrus > 1e-4 {
        target.cirrus / baked.cirrus
    } else {
        2.0
    }
    .clamp(0.0, 6.0);
    [cumulus_gain, cov_shift, cirrus_gain, 1.0]
}

fn lighting_luminance(lighting: &CloudLighting) -> f32 {
    let rgb = [
        lighting.sun_irradiance[0] + lighting.sky_irradiance_top[0],
        lighting.sun_irradiance[1] + lighting.sky_irradiance_top[1],
        lighting.sun_irradiance[2] + lighting.sky_irradiance_top[2],
    ];
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Estado da transição suave das nuvens na prévia (W31):
/// - interpola o deslocamento de reprojeção ao longo de ~1 s (`CLOUD_GLIDE_TAU_S`) até o alvo;
/// - além de `CLOUD_REPROJECT_MAX_M`, entra em fluxo infinito em dupla fase para nunca travar o céu;
/// - pausa reconstruções completas enquanto controles mudam, aplicando ajuste óptico instantâneo
///   (`cloud_live`) e refinando em segundo plano após `CLOUD_SETTLE_FRAMES` quadros estáveis.
#[derive(Debug, Clone, Copy, PartialEq)]
struct CloudTransitionState {
    wind: CloudWindState,
    baked_time_s: f64,
    displayed_time_s: f64,
    baked_effective: EffectiveClouds,
    displayed_effective: EffectiveClouds,
    baked_lum: f32,
    displayed_lum: f32,
    glide_shift: [f32; 2],
    flow_active: bool,
    flow_phase: f32,
    flow_dir: [f32; 2],
    prev_wind_for_flow: [f32; 2],
    target_sig: Option<u64>,
    stable_frames: u32,
    pending_resync: bool,
    /// Relógio solar corrente e o da geração assada (h; dia do ano × 24 + hora local) — W42.
    sun_hours: f64,
    baked_sun_hours: f64,
    /// Quadros restantes do modo time-lapse (W42).
    timelapse_frames: u32,
    /// A geração exibida é rápida (1 passada) e pede refinamento ao fim do arrasto (W42).
    displayed_fast: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct CloudStepDecision {
    should_bake: bool,
    cancel_pending: bool,
    baked_wind: [f32; 2],
    baked_time_s: f64,
    compose_shift: [f32; 2],
    flow_cycle_vec: [f32; 2],
    flow_param: f32,
    light_scale: f32,
    cloud_live: [f32; 4],
    /// Relógio solar (h) com que a geração atual deve ser assada (W42).
    baked_sun_hours: f64,
    /// Modo time-lapse ativo (hora/data mudando).
    timelapse: bool,
    /// A geração exibida é rápida e o arrasto acabou: assar a de qualidade completa.
    refine: bool,
}

impl CloudTransitionState {
    fn new(current_wind: [f32; 2], current_time_s: f64, effective: EffectiveClouds, current_lum: f32, sig: u64) -> Self {
        Self {
            wind: CloudWindState::new(current_wind),
            baked_time_s: current_time_s,
            displayed_time_s: current_time_s,
            baked_effective: effective,
            displayed_effective: effective,
            baked_lum: current_lum,
            displayed_lum: current_lum,
            glide_shift: [0.0, 0.0],
            flow_active: false,
            flow_phase: 0.0,
            flow_dir: [1.0, 0.0],
            prev_wind_for_flow: current_wind,
            target_sig: Some(sig),
            stable_frames: 0,
            pending_resync: false,
            sun_hours: 0.0,
            baked_sun_hours: 0.0,
            timelapse_frames: 0,
            displayed_fast: false,
        }
    }

    /// Registra o relógio solar do quadro (W42). Mudou ⇒ (re)arma o modo time-lapse. A primeira
    /// chamada só ancora o valor.
    fn note_sun_hours(&mut self, sun_hours: f64, first: bool) {
        if first {
            self.sun_hours = sun_hours;
            self.baked_sun_hours = sun_hours;
            return;
        }
        if (sun_hours - self.sun_hours).abs() > 1e-9 {
            self.timelapse_frames = CLOUD_TIMELAPSE_HOLD_FRAMES;
        } else {
            self.timelapse_frames = self.timelapse_frames.saturating_sub(1);
        }
        self.sun_hours = sun_hours;
    }

    #[allow(clippy::too_many_arguments)]
    fn step(
        &mut self,
        sig: u64,
        current_wind: [f32; 2],
        current_time_s: f64,
        target_effective: EffectiveClouds,
        current_lum: f32,
        dt_s: f32,
        ready: bool,
        has_completed_once: bool,
    ) -> CloudStepDecision {
        let mut cancel_pending = false;
        let should_bake = if !has_completed_once {
            // Arranque frio: assa o cache inicial imediatamente; congela `baked` enquanto o alvo
            // (`sig`) não muda para a deriva do vento ao vivo não reiniciar o cache todo quadro.
            if self.target_sig != Some(sig) {
                self.target_sig = Some(sig);
                self.wind.baked = current_wind;
                self.baked_time_s = current_time_s;
                self.baked_effective = target_effective;
                self.baked_lum = current_lum;
                self.baked_sun_hours = self.sun_hours;
            }
            self.pending_resync = false;
            true
        } else if self.target_sig != Some(sig) {
            self.target_sig = Some(sig);
            self.stable_frames = 0;
            self.pending_resync = true;
            cancel_pending = true;
            false
        } else {
            self.stable_frames = self.stable_frames.saturating_add(1);
            if self.pending_resync {
                if self.stable_frames >= CLOUD_SETTLE_FRAMES {
                    self.pending_resync = false;
                    self.wind.baked = current_wind;
                    self.baked_time_s = current_time_s;
                    self.baked_effective = target_effective;
                    self.baked_lum = current_lum;
                    self.baked_sun_hours = self.sun_hours;
                    self.baked_sun_hours = self.sun_hours;
                    true
                } else {
                    false
                }
            } else {
                let prev_baked = self.wind.baked;
                self.wind = self.wind.advance(current_wind, ready);
                // W42: o relógio solar andou (arrasto de hora/data) ou o arrasto acabou com uma geração
                // rápida exibida ⇒ nova geração em segundo plano, sem congelar nem reiniciar a em curso.
                let sun_due = ready && (self.sun_hours - self.baked_sun_hours).abs() >= CLOUD_TOD_REBAKE_H;
                let refine_due = ready && self.displayed_fast && self.timelapse_frames == 0;
                if self.wind.baked != prev_baked || sun_due || refine_due || (ready && (current_time_s - self.baked_time_s).abs() >= 120.0) {
                    self.wind.baked = current_wind;
                    self.baked_time_s = current_time_s;
                    self.baked_effective = target_effective;
                    self.baked_lum = current_lum;
                    self.baked_sun_hours = self.sun_hours;
                    self.baked_sun_hours = self.sun_hours;
                }
                true
            }
        };

        let step_dx = current_wind[0] - self.prev_wind_for_flow[0];
        let step_dy = current_wind[1] - self.prev_wind_for_flow[1];
        self.prev_wind_for_flow = current_wind;
        let step_len = step_dx.hypot(step_dy);

        let raw_delta = [current_wind[0] - self.wind.displayed[0], current_wind[1] - self.wind.displayed[1]];
        let raw_len = raw_delta[0].hypot(raw_delta[1]);
        let desired_shift = if self.timelapse_frames > 0 {
            linear_cloud_shift(raw_delta)
        } else {
            bounded_cloud_shift(raw_delta)
        };
        let effective_dt = dt_s.clamp(1.0 / 120.0, 0.25);
        let timelapse = self.timelapse_frames > 0;
        // W42: no time-lapse o deslocamento segue o vento exatamente (contínuo); a suavização
        // exponencial só serve para saltos grandes (deslizador pulando horas).
        let alpha = if !has_completed_once || timelapse {
            1.0
        } else {
            1.0 - (-effective_dt / CLOUD_GLIDE_TAU_S).exp()
        };
        self.glide_shift = [
            self.glide_shift[0] + (desired_shift[0] - self.glide_shift[0]) * alpha,
            self.glide_shift[1] + (desired_shift[1] - self.glide_shift[1]) * alpha,
        ];

        // Se o vento ultrapassar o alcance planar direto OU estiver em movimento contínuo multi-km,
        // entra no fluxo periódico infinito em dupla fase (W31 item 3b).
        if timelapse {
            // W42: sem o fluxo periódico em dupla fase durante o time-lapse — as gerações rápidas
            // acompanham o vento e a reprojeção mostra o deslocamento real.
            self.flow_active = false;
            self.flow_phase = 0.0;
        } else if has_completed_once && (raw_len > CLOUD_FLOW_DIRECT_M && (self.flow_active || step_len > 1.0)) {
            if !self.flow_active {
                self.flow_active = true;
                let dir_src = if step_len > 1e-4 {
                    [step_dx / step_len, step_dy / step_len]
                } else {
                    [raw_delta[0] / raw_len.max(1e-6), raw_delta[1] / raw_len.max(1e-6)]
                };
                self.flow_dir = dir_src;
                let cur_proj = self.glide_shift[0] * dir_src[0] + self.glide_shift[1] * dir_src[1];
                self.flow_phase = (0.5 + cur_proj / CLOUD_FLOW_CYCLE_M).rem_euclid(1.0);
            }
            if step_len > 1e-4 {
                let target_dir = [step_dx / step_len, step_dy / step_len];
                let dot = self.flow_dir[0] * target_dir[0] + self.flow_dir[1] * target_dir[1];
                if dot >= 0.0 {
                    let bx = self.flow_dir[0] * 0.75 + target_dir[0] * 0.25;
                    let by = self.flow_dir[1] * 0.75 + target_dir[1] * 0.25;
                    let blen = bx.hypot(by).max(1e-6);
                    self.flow_dir = [bx / blen, by / blen];
                } else {
                    self.flow_dir = target_dir;
                    self.flow_phase = (1.0 - self.flow_phase).rem_euclid(1.0);
                }
                let proj = step_dx * self.flow_dir[0] + step_dy * self.flow_dir[1];
                let max_step = CLOUD_FLOW_MAX_SPEED_M_S * effective_dt;
                let advance = proj.clamp(-max_step, max_step);
                self.flow_phase = (self.flow_phase + advance / CLOUD_FLOW_CYCLE_M).rem_euclid(1.0);
            }
        } else if !has_completed_once || raw_len <= CLOUD_FLOW_DIRECT_M {
            self.flow_active = false;
            self.flow_phase = 0.0;
        }

        let light_scale = if !has_completed_once || self.displayed_lum <= 1.0 {
            1.0
        } else {
            (current_lum / self.displayed_lum).clamp(0.0, 2.5)
        };
        let cloud_live = if has_completed_once {
            live_cloud_modulation(self.displayed_effective, target_effective)
        } else {
            [1.0, 0.0, 1.0, 0.0]
        };

        CloudStepDecision {
            should_bake,
            cancel_pending,
            baked_wind: self.wind.baked,
            baked_time_s: self.baked_time_s,
            compose_shift: self.glide_shift,
            flow_cycle_vec: [self.flow_dir[0] * CLOUD_FLOW_CYCLE_M, self.flow_dir[1] * CLOUD_FLOW_CYCLE_M],
            flow_param: if self.flow_active { 1.0 + self.flow_phase } else { 0.0 },
            light_scale,
            cloud_live,
            baked_sun_hours: self.baked_sun_hours,
            timelapse,
            refine: self.displayed_fast && !timelapse,
        }
    }

    fn finish_generation(&mut self, current_wind: [f32; 2], current_time_s: f64) {
        self.wind.displayed = self.wind.baked;
        self.displayed_time_s = self.baked_time_s;
        self.displayed_effective = self.baked_effective;
        self.displayed_lum = self.baked_lum;
        self.flow_active = false;
        self.flow_phase = 0.0;
        let _ = current_time_s;
        let delta = [current_wind[0] - self.wind.displayed[0], current_wind[1] - self.wind.displayed[1]];
        self.glide_shift = if self.timelapse_frames > 0 {
            linear_cloud_shift(delta)
        } else {
            bounded_cloud_shift(delta)
        };
    }
}

/// `true` enquanto o cache de direção das nuvens ainda tem trabalho pendente para esta cena.
///
/// Função pura para o `FrameStats::settling`: só vale com nuvens ligadas, e para quando o cache
/// corrente já fechou a geração e não há reconstrução agendada.
#[must_use]
pub const fn clouds_settling(enabled: bool, ready: bool, pending_resync: bool) -> bool {
    enabled && (!ready || pending_resync)
}

/// Valida na CPU (naga) todos os shaders que o céu físico pode compilar.
///
/// É o *preflight* do fallback automático: se o dispositivo não suporta os limites usados ou um
/// shader não valida, [`AtmosphereLink::new`] devolve `Err` e o grafo mantém o gradiente analítico.
///
/// # Errors
/// Texto do primeiro shader que não parseia/valida ou do limite ausente.
pub fn preflight(device: &wgpu::Device) -> Result<(), String> {
    let limits = device.limits();
    if limits.max_storage_textures_per_shader_stage < 3 {
        return Err(format!(
            "céu GPU: max_storage_textures_per_shader_stage = {}, precisa de 3 (nuvens)",
            limits.max_storage_textures_per_shader_stage
        ));
    }
    if limits.max_texture_array_layers < SCATTER_NU as u32
        || limits.max_texture_array_layers < SCATTER_MU as u32
        || limits.max_texture_array_layers < SCATTER_MU_S as u32
    {
        return Err("céu GPU: camadas de textura insuficientes para as tabelas".to_owned());
    }
    if limits.max_compute_workgroup_size_x < 8 || limits.max_compute_workgroup_size_y < 8 {
        return Err("céu GPU: workgroup 8×8 indisponível".to_owned());
    }
    let full = |main: &str| wgsl_source(main);
    let shaders: [(&str, String); 8] = [
        ("transmittance", full(TRANSMITTANCE_WGSL)),
        ("scatter", full(SCATTER_WGSL)),
        ("multiple", full(MULTIPLE_WGSL)),
        ("combine", full(COMBINE_WGSL)),
        ("sky_gpu", full(render_atmosphere::sky_gpu::SKY_WGSL)),
        ("sun_occlusion", full(render_atmosphere::sky_gpu::SUN_OCCLUSION_WGSL)),
        ("clouds", render_atmosphere::clouds::CLOUDS_WGSL.to_owned()),
        ("fog", render_atmosphere::fog::FOG_WGSL.to_owned()),
    ];
    for (name, source) in shaders {
        validate(name, &source)?;
    }
    for (name, source) in [
        ("atmosphere_sky_compose", SKY_COMPOSE_WGSL),
        ("atmosphere_fog_compose", FOG_COMPOSE_WGSL),
        ("atmosphere_irradiance", IRRADIANCE_WGSL),
    ] {
        validate(name, source)?;
    }
    Ok(())
}

#[cfg(not(target_arch = "wasm32"))]
fn validate(name: &str, source: &str) -> Result<(), String> {
    let module = wgpu::naga::front::wgsl::parse_str(source).map_err(|error| format!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(source)))?;
    wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::empty())
        .validate(&module)
        .map(|_| ())
        .map_err(|error| format!("{name}: validação naga falhou:\n{}", error.emit_to_string(source)))
}

#[cfg(target_arch = "wasm32")]
fn validate(_name: &str, _source: &str) -> Result<(), String> {
    Ok(())
}

fn texture(
    device: &wgpu::Device,
    label: &str,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
    usage: wgpu::TextureUsages,
) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

fn pipeline_layout(device: &wgpu::Device, label: &str, layouts: &[&wgpu::BindGroupLayout]) -> wgpu::PipelineLayout {
    let options: Vec<Option<&wgpu::BindGroupLayout>> = layouts.iter().map(|layout| Some(*layout)).collect();
    device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some(label),
        bind_group_layouts: &options,
        immediate_size: 0,
    })
}

fn uniform_bind(device: &wgpu::Device, layout: &wgpu::BindGroupLayout, buffer: &wgpu::Buffer) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("hestia.atmosphere.compose"),
        layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: buffer.as_entire_binding(),
        }],
    })
}

fn texture_entry_fragment(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

/// Fade de entrada das nuvens na abertura (W41 item 2).
///
/// O primeiro quadro da prévia sai **sem nuvens** enquanto o ruído é carregado/gerado e o cache
/// por direção não fecha; quando a primeira geração completa, [`Self::start`] arma o relógio e a
/// composição leva [`CLOUD_OPEN_FADE_S`] para chegar a 1,0. O still não passa pelo fade: a captura
/// espera as nuvens como antes (W32).
#[derive(Debug, Clone, Copy, Default)]
struct CloudOpenFade {
    started: Option<std::time::Instant>,
}

impl CloudOpenFade {
    fn start(&mut self) {
        if self.started.is_none() {
            self.started = Some(std::time::Instant::now());
        }
    }

    fn reset(&mut self) {
        self.started = None;
    }

    fn value(&self, still: bool) -> f32 {
        if still {
            return 1.0;
        }
        self.started.map_or(0.0, |started| cloud_open_fade(started.elapsed().as_secs_f32()))
    }

    fn is_active(&self) -> bool {
        self.started.is_some_and(|started| cloud_open_fade_active(started.elapsed().as_secs_f32()))
    }
}

/// Passeios ligados ao grafo: céu físico, nuvens e névoa (criados sob demanda).
pub struct AtmosphereLink {
    /// W49: quadro vivo anterior das nuvens (reprojeção pela câmera e pelo vento).
    live_clouds: Option<LiveCloudState>,
    width: u32,
    height: u32,
    sky: SkyGpu,
    _sky_raw: wgpu::Texture,
    sky_raw_view: wgpu::TextureView,
    clouds: Option<CloudsGpu>,
    cloud_run: CloudCacheRun,
    /// W54: geração do cache de direção (incrementa quando uma geração completa fecha).
    cloud_generation: u64,
    /// W54: fade de abertura exposto ao IBL (0 = céu limpo, 1 = nuvens plenas).
    cloud_ibl_fade: f32,
    fog: Option<FogGpu>,
    fog_temp: Option<(wgpu::Texture, wgpu::TextureView)>,
    sky_uniform: wgpu::Buffer,
    fog_uniform: wgpu::Buffer,
    irradiance_uniform: wgpu::Buffer,
    sky_uniform_bind: wgpu::BindGroup,
    fog_uniform_bind: wgpu::BindGroup,
    irradiance_uniform_bind: wgpu::BindGroup,
    sky_texture_layout: wgpu::BindGroupLayout,
    sky_pipeline: wgpu::RenderPipeline,
    fog_texture_layout: wgpu::BindGroupLayout,
    fog_pipeline: wgpu::RenderPipeline,
    irradiance_texture_layout: wgpu::BindGroupLayout,
    irradiance_pipeline: wgpu::ComputePipeline,
    /// Texturas neutras do caminho sem nuvens (radiação 0, transmitância 1).
    _dummy_zero: wgpu::Texture,
    dummy_zero_view: wgpu::TextureView,
    _dummy_one: wgpu::Texture,
    dummy_one_view: wgpu::TextureView,
    /// Bytes de GPU alocados por esta ligação (céu bruto, nuvens, névoa e cópia do HDR).
    texture_bytes: u64,
    /// Estado de transição e reprojeção suave das nuvens (W28-N4 + W31); `None` sem nuvens.
    cloud_transition: Option<CloudTransitionState>,
    /// Iluminação congelada da geração em curso (W42): a chave do cache não muda no meio da geração
    /// enquanto a hora é arrastada, senão a geração reiniciaria a cada quadro e nunca fecharia.
    cloud_bake_lighting: Option<(f64, CloudLighting)>,
    /// Nuvens ativas neste frame (`plan.clouds`). Permite manter o cache aquecido quando a densidade vai a 0.
    clouds_enabled_frame: bool,
    /// Mapa 2D da sombra de nuvem ligado neste frame (`plan.cloud_shadow`).
    cloud_shadow_enabled_frame: bool,
    /// Mapas que a captura corrente precisa (padrão: todos, como a prévia).
    still_cloud_work: CaptureCloudWork,
    /// Instantâneo do último quadro de prévia com nuvens (W31 item 1).
    last_preview_cloud: Option<CloudPreviewSnapshot>,
    /// Instantâneo opcional fixado para o still (W31 item 1).
    still_cloud_snapshot: Option<CloudPreviewSnapshot>,
    video_cloud_time_override: Option<f64>,
    /// Captura em camadas (0.2.9): índice do lote dentro do bloco (`None` = quadro único).
    capture_cloud_batch: Option<u32>,
    /// Chave da última nuvem full-res (`encode_live`) traçada no modo `still` de quadro inteiro.
    still_live_key: Option<(u64, CloudCacheKey)>,
    /// Relógio de parede acumulado da prévia (s) e o instante do quadro anterior.
    preview_wall_seconds: f64,
    last_wall: Option<std::time::Instant>,
    /// Duração (s) do último intervalo entre quadros na prévia.
    last_wall_delta: f32,
    /// Posição e matriz inversa anteriores da câmera na prévia (detecção de câmera em movimento).
    last_camera_pos: Option<[f32; 3]>,
    last_inv_view_proj: Option<[[f32; 4]; 4]>,
    /// W41: volumes de ruído lidos do cache na abertura (abertura morna, sem gerar).
    noise_fields: Option<CloudNoiseFields>,
    /// W41: carga/geração do ruído em segundo plano (abertura fria).
    noise_job: Option<CloudNoiseJob>,
    /// W43: montagem do `CloudsGpu` (pipelines/bind groups/texturas/upload) em segundo plano.
    cloud_gpu_job: Option<CloudsGpuJob>,
    /// W43: cache de pipelines do Vulkan (clone do handle do `GpuContext`) para o job das nuvens.
    pipeline_cache: Option<wgpu::PipelineCache>,
    /// W41: fade de entrada das nuvens quando a primeira geração do cache fecha.
    cloud_open_fade: CloudOpenFade,
    /// Congela o relógio das nuvens e desativa o fade de abertura na prévia (medições determinísticas).
    freeze_preview_cloud_clock: bool,
    /// F6: quando verdadeiro, câmera está parada refinando; congela tempo das nuvens vivas e para
    /// o traço após preencher todos os 16/16 blocos na resolução atual.
    idle_refining: bool,
    live_idle_frames: u32,
    /// As nuvens vivas recomeçaram e o cache direcional (reflexos e IBL) ainda não recebeu a chave nova.
    idle_cache_stale: bool,
    /// F6b: quantos blocos da sombra das nuvens vivas já foram preenchidos desde a montagem.
    shadow_live_seeded: u32,
    /// W41: quadros de prévia já codificados (o passe de nuvens só é instalado a partir do 2º,
    /// depois de o 1º quadro sem nuvens já ter sido submetido/publicado).
    preview_frames: u32,
    /// Pré-exposição HDR da cena (`S_scene = 2^pre_exp_stops`, 1,0 de dia/poente).
    pre_exp_scale: f32,
    ibl_pre_exp_scale: f32,
    /// `true` quando o céu astronômico físico está alimentando `SkyGpu`.
    astro_active: bool,
    /// Escala visual da Lua para carga sob demanda do mosaico `2048×1024`.
    astro_moon_scale: f32,
    /// Sobrescrita de iluminação noturna/eclipse para as nuvens.
    cloud_lighting_override: Option<CloudLighting>,
}

impl AtmosphereLink {
    /// Cria o céu físico (tabelas uma vez), pipelines de composição e texturas internas.
    ///
    /// # Errors
    /// Falha do preflight (naga/limites) — o chamador cai no gradiente analítico.
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32) -> Result<Self, String> {
        Self::new_with_pipeline_cache(device, queue, width, height, None)
    }

    /// Igual a [`Self::new`], reaproveitando o cache de pipelines do Vulkan (W43) quando existe.
    ///
    /// # Errors
    /// Falha do preflight (naga/limites) — o chamador cai no gradiente analítico.
    pub fn new_with_pipeline_cache(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        width: u32,
        height: u32,
        pipeline_cache: Option<&wgpu::PipelineCache>,
    ) -> Result<Self, String> {
        preflight(device)?;
        // W41: abertura morna lê o cache em disco (8,5 MB, rápido) sem gerar; se faltar/for de
        // outra versão, a carga/geração vai para uma thread e o 1º quadro sai sem nuvens.
        let cache_dir = cloud_noise_cache::default_cache_dir();
        let noise_fields = cache_dir
            .as_deref()
            .and_then(|dir| cloud_noise_cache::read_file(&cloud_noise_cache::cache_file(dir)).ok());
        let noise_job = if noise_fields.is_none() {
            Some(CloudNoiseJob::spawn(cache_dir))
        } else {
            None
        };
        let mut sky = SkyGpu::new_with_cache(device, queue, width, height, SKY_RAW_FORMAT, pipeline_cache);
        sky.set_nishita_mode(true, 1.0 / SKY_RADIANCE_TO_WORKING);
        let (sky_raw, sky_raw_view) = texture(
            device,
            "hestia.atmosphere.sky.raw",
            width,
            height,
            SKY_RAW_FORMAT,
            wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.atmosphere.compose.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT | wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(16),
                },
                count: None,
            }],
        });
        let sky_uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.atmosphere.sky.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<SkyComposeUniform>() as u64),
                },
                count: None,
            }],
        });
        let uniform = |label: &str, size: u64| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let sky_uniform = uniform("hestia.atmosphere.sky.compose", std::mem::size_of::<SkyComposeUniform>() as u64);
        let fog_uniform = uniform("hestia.atmosphere.fog.compose", 16);
        let irradiance_uniform = uniform("hestia.atmosphere.irradiance", 16);
        let sky_uniform_bind = uniform_bind(device, &sky_uniform_layout, &sky_uniform);
        let fog_uniform_bind = uniform_bind(device, &uniform_layout, &fog_uniform);
        let irradiance_uniform_bind = uniform_bind(device, &uniform_layout, &irradiance_uniform);

        let sky_texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.atmosphere.sky.textures"),
            entries: &[texture_entry_fragment(0), texture_entry_fragment(1), texture_entry_fragment(2)],
        });
        let fog_texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.atmosphere.fog.textures"),
            entries: &[texture_entry_fragment(0), texture_entry_fragment(1)],
        });
        let irradiance_texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.atmosphere.irradiance.textures"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba32Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });

        let sky_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.atmosphere.sky.compose"),
            source: wgpu::ShaderSource::Wgsl(SKY_COMPOSE_WGSL.into()),
        });
        let sky_layout = pipeline_layout(device, "hestia.atmosphere.sky", &[&sky_uniform_layout, &sky_texture_layout]);
        let sky_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.atmosphere.sky.compose"),
            layout: Some(&sky_layout),
            vertex: wgpu::VertexState {
                module: &sky_module,
                entry_point: Some("vs_fullscreen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &sky_module,
                entry_point: Some("fs_sky_compose"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR_FORMAT,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: pipeline_cache,
        });

        let fog_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.atmosphere.fog.compose"),
            source: wgpu::ShaderSource::Wgsl(FOG_COMPOSE_WGSL.into()),
        });
        let fog_layout = pipeline_layout(device, "hestia.atmosphere.fog", &[&uniform_layout, &fog_texture_layout]);
        let fog_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("hestia.atmosphere.fog.compose"),
            layout: Some(&fog_layout),
            vertex: wgpu::VertexState {
                module: &fog_module,
                entry_point: Some("vs_fullscreen"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &fog_module,
                entry_point: Some("fs_fog_compose"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR_FORMAT,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: pipeline_cache,
        });

        let irradiance_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.atmosphere.irradiance"),
            source: wgpu::ShaderSource::Wgsl(IRRADIANCE_WGSL.into()),
        });
        let irradiance_layout = pipeline_layout(device, "hestia.atmosphere.irradiance", &[&uniform_layout, &irradiance_texture_layout]);
        let irradiance_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.atmosphere.irradiance"),
            layout: Some(&irradiance_layout),
            module: &irradiance_module,
            entry_point: Some("cs_scale_irradiance"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: pipeline_cache,
        });

        let (dummy_zero, dummy_zero_view) = texture(
            device,
            "hestia.atmosphere.clouds.zero",
            1,
            1,
            SKY_RAW_FORMAT,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let (dummy_one, dummy_one_view) = texture(
            device,
            "hestia.atmosphere.clouds.one",
            1,
            1,
            SKY_RAW_FORMAT,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let zero = [0.0_f32, 0.0, 0.0, 0.0];
        let one = [1.0_f32, 1.0, 1.0, 1.0];
        for (texture, texels) in [(&dummy_zero, &zero), (&dummy_one, &one)] {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                bytemuck::cast_slice::<f32, u8>(texels),
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(16),
                    rows_per_image: Some(1),
                },
                wgpu::Extent3d {
                    width: 1,
                    height: 1,
                    depth_or_array_layers: 1,
                },
            );
        }

        let texture_bytes = u64::from(width) * u64::from(height) * 16 + 32;
        Ok(Self {
            width,
            height,
            sky,
            _sky_raw: sky_raw,
            sky_raw_view,
            clouds: None,
            cloud_run: CloudCacheRun::idle(),
            cloud_generation: 0,
            cloud_ibl_fade: 0.0,
            fog: None,
            fog_temp: None,
            sky_uniform,
            fog_uniform,
            irradiance_uniform,
            sky_uniform_bind,
            fog_uniform_bind,
            irradiance_uniform_bind,
            sky_texture_layout,
            sky_pipeline,
            fog_texture_layout,
            fog_pipeline,
            irradiance_texture_layout,
            irradiance_pipeline,
            _dummy_zero: dummy_zero,
            dummy_zero_view,
            _dummy_one: dummy_one,
            dummy_one_view,
            texture_bytes,
            cloud_transition: None,
            live_clouds: None,
            cloud_bake_lighting: None,
            clouds_enabled_frame: false,
            cloud_shadow_enabled_frame: false,
            still_cloud_work: CaptureCloudWork::ALL,
            last_preview_cloud: None,
            still_cloud_snapshot: None,
            video_cloud_time_override: None,
            capture_cloud_batch: None,
            still_live_key: None,
            preview_wall_seconds: 0.0,
            last_wall: None,
            last_wall_delta: 1.0 / 60.0,
            last_camera_pos: None,
            last_inv_view_proj: None,
            noise_fields,
            noise_job,
            cloud_gpu_job: None,
            pipeline_cache: pipeline_cache.cloned(),
            cloud_open_fade: CloudOpenFade::default(),
            freeze_preview_cloud_clock: false,
            idle_refining: false,
            live_idle_frames: 0,
            idle_cache_stale: false,
            shadow_live_seeded: 0,
            preview_frames: 0,
            pre_exp_scale: 1.0,
            ibl_pre_exp_scale: 1.0,
            astro_active: false,
            astro_moon_scale: 1.0,
            cloud_lighting_override: None,
        })
    }

    /// Configura estado astronômico (Lua, Sol real, eclipses), pré-exposição noturna e luz lunar das nuvens.
    pub fn set_frame_astronomy(&mut self, queue: &wgpu::Queue, astro: &AstroUniform, pre_exp_scale: f32, cloud_lighting: Option<CloudLighting>) {
        self.pre_exp_scale = pre_exp_scale;
        self.ibl_pre_exp_scale = pre_exp_scale;
        self.astro_active = astro.night_params[3] > 0.5;
        self.astro_moon_scale = astro.visual_scales[0];
        self.cloud_lighting_override = cloud_lighting;
        self.sky.set_astronomy(queue, astro);
    }

    /// Ajusta a pré-exposição física usada no IBL/irradiância/névoa separada do céu visível.
    pub fn set_ibl_pre_exp_scale(&mut self, scale: f32) {
        self.ibl_pre_exp_scale = scale;
    }

    /// F6: informa se a prévia está em refino estacionário (`idle_refining = true`) para congelar
    /// a deriva das nuvens vivas e amortizar `encode_live` após completar os 16 sub-texels.
    pub fn set_idle_refining(&mut self, active: bool) {
        if !active {
            self.live_idle_frames = 0;
        }
        self.idle_refining = active;
    }

    /// Bytes de GPU alocados por esta ligação (céu bruto, nuvens, névoa e cópia do HDR).
    #[must_use]
    pub const fn texture_bytes(&self) -> u64 {
        self.texture_bytes
    }

    /// Redimensiona **só** os recursos de tela da atmosfera (W33c): o céu bruto, a névoa e a
    /// cópia do HDR. As tabelas do céu, o cache de nuvens por direção, a transição/vento e o
    /// relógio da prévia são independentes do tamanho da tela e continuam os mesmos — é isso que
    /// impede as nuvens de sumirem e voltarem a cada troca de resolução.
    pub fn resize(&mut self, device: &wgpu::Device, width: u32, height: u32) {
        let width = width.max(1);
        let height = height.max(1);
        if width == self.width && height == self.height {
            return;
        }
        let old_screen = self.screen_texture_bytes();
        self.width = width;
        self.height = height;
        self.sky.resize(width, height);
        let (sky_raw, sky_raw_view) = texture(
            device,
            "hestia.atmosphere.sky.raw",
            width,
            height,
            SKY_RAW_FORMAT,
            wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        self._sky_raw = sky_raw;
        self.sky_raw_view = sky_raw_view;
        if self.fog.is_some() {
            self.fog = Some(FogGpu::new(device, width, height));
        }
        if self.fog_temp.is_some() {
            let (temp, view) = texture(
                device,
                "hestia.atmosphere.hdr.temp",
                width,
                height,
                HDR_FORMAT,
                wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            );
            self.fog_temp = Some((temp, view));
        }
        let new_screen = self.screen_texture_bytes();
        self.texture_bytes = self.texture_bytes.saturating_sub(old_screen).saturating_add(new_screen);
    }

    /// Bytes das texturas internas que dependem do tamanho da tela (céu bruto, névoa e cópia). O
    /// cache de nuvens e as tabelas do céu não entram: são independentes da resolução (W33c).
    fn screen_texture_bytes(&self) -> u64 {
        let pixels = u64::from(self.width) * u64::from(self.height);
        let mut bytes = pixels * 16;
        if self.fog.is_some() {
            bytes += pixels * 16;
        }
        if self.fog_temp.is_some() {
            bytes += pixels * 8;
        }
        bytes
    }

    /// View do mapa 2D da sombra de nuvem (256², só com o passe de nuvens ativo neste frame).
    #[must_use]
    pub fn cloud_shadow_view(&self) -> Option<&wgpu::TextureView> {
        if self.clouds_enabled_frame && self.cloud_shadow_enabled_frame {
            self.clouds.as_ref().map(CloudsGpu::shadow_view)
        } else {
            None
        }
    }

    /// `true` quando as nuvens executaram neste frame.
    #[must_use]
    pub const fn clouds_active(&self) -> bool {
        self.clouds_enabled_frame
    }

    /// Instantâneo exato de tempo/vento exibido pela prévia no último quadro com nuvens (W31 item 1).
    #[must_use]
    pub const fn cloud_preview_snapshot(&self) -> Option<CloudPreviewSnapshot> {
        self.last_preview_cloud
    }

    /// Define o instantâneo de nuvens da prévia para a próxima renderização still (W31 item 1).
    pub fn set_still_cloud_snapshot(&mut self, snap: Option<CloudPreviewSnapshot>) {
        self.still_cloud_snapshot = snap;
    }

    /// Substitui o relógio de nuvens durante vídeos com salto grande de calendário (ex.: 12 meses em 15 s).
    pub fn set_video_cloud_time_override(&mut self, time_s: Option<f64>) {
        self.video_cloud_time_override = time_s.filter(|v| v.is_finite());
    }

    /// Relógio efetivo da captura considerando instantâneo da prévia ou override de vídeo.
    fn resolve_link_cloud_clock(&self, settings: &RenderSettings, still: bool, wall_seconds: f64) -> (f64, [f32; 2]) {
        resolve_cloud_clock_with_override(
            settings,
            still,
            wall_seconds,
            self.still_cloud_snapshot,
            self.last_preview_cloud,
            self.video_cloud_time_override,
        )
    }

    /// Define os mapas do cache de nuvens que a captura corrente precisa (pula os não usados).
    pub fn set_capture_cloud_work(&mut self, work: CaptureCloudWork) {
        self.still_cloud_work = work;
    }

    /// W21: captura octaédrica do céu para o IBL (mesmo uniforme de sol do frame).
    ///
    /// Chamado pelo frame graph só quando a [`crate::frame_graph`] detecta mudança da direção do
    /// sol ou da escala do céu; a escala é `SKY_RADIANCE_TO_WORKING × sky_scale` (a mesma da
    /// composição do céu), com `sky_scale` = `lighting.skyIntensity` (W68).
    /// 0.2.9: visual empacotado do céu (névoa/realce do céu em camadas) para a chave do IBL.
    /// Define o ganho de exposição do quadro (`2^(-(EV - pre_exp_stops))`) para o mapeamento tonal próprio dos discos celestes.
    pub fn set_frame_exposure_gain(&self, gain: f32) {
        self.sky.set_exposure_gain(gain);
    }

    #[must_use]
    pub fn sky_look(&self) -> f32 {
        self.sky.look()
    }

    pub fn encode_ibl_capture(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        sky_params: &SkyParams,
        sky_scale: f32,
    ) {
        self.sky
            .encode_capture(queue, encoder, target, sky_params, SKY_RADIANCE_TO_WORKING * sky_scale * self.ibl_pre_exp_scale);
    }

    /// Refaz o mapa do céu visto por vidros e espelhos quando o céu exibido muda (sol, escala, visual, astros
    /// ou uma geração nova das nuvens). Usa a escala do céu **exibido** (`set_frame_astronomy`), não a do IBL.
    pub fn encode_sky_seen(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        map: &mut crate::sky_seen::SkySeenMap,
        sky: SkySeenSky<'_>,
    ) {
        let SkySeenSky {
            params: sky_params,
            scale: sky_scale,
            astro_key,
        } = sky;
        let scale = SKY_RADIANCE_TO_WORKING * sky_scale * self.pre_exp_scale;
        let clouds = self.ibl_cloud_inputs().map(|c| crate::sky_seen::SkySeenClouds {
            radiance: c.radiance,
            transmittance: c.transmittance,
            scale,
            fade: self.cloud_ibl_fade,
        });
        let d = sky_params.sun_direction;
        // Sol quantizado em ~0,06° e fade em 1/16: arrastar a hora não refaz o mapa por arredondamento.
        let q = |v: f32| (v * 1000.0).round();
        let values = [
            q(d[0]),
            q(d[1]),
            q(d[2]),
            scale,
            self.sky.look(),
            q(astro_key[0]),
            q(astro_key[1]),
            q(astro_key[2]),
            astro_key[3],
            clouds.as_ref().map_or(0.0, |c| (c.fade * 16.0).round()),
        ];
        let key = crate::sky_seen::sky_seen_key(&values, clouds.is_some().then_some(self.cloud_generation));
        if !map.needs_update(key) {
            return;
        }
        self.sky
            .encode_seen(queue, encoder, map.raw_view(), crate::sky_seen::SKY_SEEN_SIZE, sky_params, scale);
        map.encode(device, queue, encoder, clouds.as_ref());
    }

    /// `true` quando o cache de direção corrente já completou uma geração.
    #[must_use]
    pub fn cloud_cache_ready(&self) -> bool {
        self.clouds.as_ref().is_some_and(CloudsGpu::ready)
    }

    /// W54: geração do cache de direção; muda só quando uma geração completa fecha. O frame graph
    /// usa a mudança para recompôr o pré-filtro do IBL (amortizado) com as nuvens novas.
    #[must_use]
    pub const fn cloud_cache_generation(&self) -> u64 {
        self.cloud_generation
    }

    /// W54: entrada do IBL com o cache de direção corrente das nuvens.
    ///
    /// Devolve `None` sem nuvens ligadas ou antes da primeira geração completa (o IBL fica no céu
    /// puro, idêntico ao de hoje). Durante uma nova geração o conjunto anterior segue valendo
    /// (duplo buffer), então o IBL continua coerente até a troca.
    #[must_use]
    pub fn ibl_cloud_inputs(&self) -> Option<IblCloudInputs<'_>> {
        if !self.clouds_enabled_frame || self.video_cloud_time_override.is_some() {
            return None;
        }
        let clouds = self.clouds.as_ref()?;
        if !clouds.has_completed_once() {
            return None;
        }
        Some(IblCloudInputs {
            radiance: clouds.radiance_view(),
            transmittance: clouds.transmittance_view(),
            scale: SKY_RADIANCE_TO_WORKING * self.ibl_pre_exp_scale,
            fade: self.cloud_ibl_fade,
        })
    }

    /// Blocos de nuvem/sombra gravados no último quadro (0 com o cache pronto e parâmetros parados).
    #[must_use]
    pub fn cloud_cache_run(&self) -> CloudCacheRun {
        self.cloud_run
    }

    /// `true` enquanto o cache das nuvens ainda tem trabalho para convergir na prévia (W32), ou
    /// enquanto o fade de abertura (W41) está em curso — o gate precisa de quadros para o fade
    /// progredir mesmo com a cena parada.
    ///
    /// O deslizamento contínuo do vento ao vivo **não** conta: a deriva existe em toda prévia e
    /// manteria o gate rearmado para sempre. Quando uma geração fecha, `finish_generation` alinha
    /// o deslizamento ao alvo, então não sobra resíduo depois do cache pronto.
    #[must_use]
    pub fn cloud_settling(&self) -> bool {
        let enabled = self.clouds_enabled_frame;
        let live_idle_pending = CLOUD_LIVE_PREVIEW && self.idle_refining && (self.live_idle_frames < 16 || self.idle_cache_stale);
        let pending_resync = live_idle_pending || self.cloud_transition.is_some_and(|transition| transition.pending_resync);
        let fade_active = enabled && !self.freeze_preview_cloud_clock && self.cloud_open_fade.is_active();
        clouds_settling(enabled, self.cloud_cache_ready(), pending_resync) || fade_active
    }

    fn ensure_clouds(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, plan: &AtmospherePlan, still: bool) {
        self.clouds_enabled_frame = plan.clouds;
        self.cloud_shadow_enabled_frame = plan.clouds && plan.cloud_shadow;
        let clouds_bytes = CloudsGpu::texture_bytes(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, CLOUD_SHADOW_SIZE);
        if !plan.clouds {
            // W43: uma montagem em andamento é descartada junto com o passe (o receptor cai e a
            // thread libera o `CloudsGpu` ao terminar); religar as nuvens recomeça o trabalho.
            self.cloud_gpu_job = None;
            let keep_warm = self.clouds.as_ref().is_some_and(CloudsGpu::has_completed_once);
            if !keep_warm && self.clouds.take().is_some() {
                self.texture_bytes = self.texture_bytes.saturating_sub(clouds_bytes);
                self.cloud_transition = None;
            }
            return;
        }
        if self.clouds.is_some() {
            return;
        }

        // W43: a montagem (pipelines/texturas/bind groups/upload) roda numa thread; aqui só se
        // consulta o canal. A prévia **nunca** espera — segue publicando o céu sem nuvens.
        let mut status = CloudJobStatus::None;
        if let Some(job) = self.cloud_gpu_job.as_mut() {
            match job.poll() {
                CloudGpuPoll::Pending => status = CloudJobStatus::Pending,
                CloudGpuPoll::Ready(clouds) => {
                    self.cloud_gpu_job = None;
                    self.install_clouds_gpu(*clouds);
                    return;
                }
                CloudGpuPoll::Failed => {
                    // A thread caiu sem entregar: a prévia recomeça do ruído no próximo quadro; o
                    // still cai no caminho síncrono logo abaixo.
                    self.cloud_gpu_job = None;
                    status = CloudJobStatus::Failed;
                }
            }
        }

        // W41: o 1º quadro da prévia sai sem nenhuma montagem de nuvens (upload + compilação).
        if !still && self.preview_frames == 0 {
            return;
        }

        // A única espera possível é a captura still (W32/W43); a prévia sai aqui sem bloquear.
        let step = plan_cloud_gpu(status, false, still);
        if status == CloudJobStatus::Pending {
            if step.wait {
                if let Some(clouds) = self.cloud_gpu_job.take().and_then(CloudsGpuJob::wait) {
                    self.install_clouds_gpu(clouds);
                }
            }
            return;
        }

        if let Some(fields) = self.take_noise_fields(still) {
            let step = plan_cloud_gpu(CloudJobStatus::None, true, still);
            if step.spawn {
                if still {
                    // Captura: monta já (só aqui é permitido bloquear).
                    self.install_clouds(device, queue, &fields);
                } else {
                    self.cloud_gpu_job = Some(CloudsGpuJob::spawn(
                        device,
                        queue,
                        self.pipeline_cache.as_ref(),
                        CLOUD_CACHE_WIDTH,
                        CLOUD_CACHE_HEIGHT,
                        CLOUD_SHADOW_SIZE,
                        fields,
                    ));
                }
            }
        }
    }

    /// Pega os volumes de ruído prontos: cache lido na abertura, resultado da thread (prévia) ou
    /// espera/geração em CPU (still e último recurso).
    fn take_noise_fields(&mut self, still: bool) -> Option<CloudNoiseFields> {
        if let Some(fields) = self.noise_fields.take() {
            return Some(fields);
        }
        if still {
            let job = self.noise_job.take();
            return Some(job.map_or_else(CloudNoiseFields::generate, CloudNoiseJob::wait_fallback));
        }
        let polled = self.noise_job.as_mut().map(CloudNoiseJob::poll);
        if polled.is_none() {
            // Sem cache lido e sem thread (ex.: nuvens desligadas antes da 1ª geração fechar): recomeça
            // a carga em segundo plano em vez de gerar no quadro da prévia.
            self.noise_job = Some(CloudNoiseJob::spawn(cloud_noise_cache::default_cache_dir()));
            return None;
        }
        match polled {
            Some(CloudNoisePoll::Ready(fields)) => {
                self.noise_job = None;
                Some(fields)
            }
            Some(CloudNoisePoll::Failed) => {
                // A thread caiu sem entregar: gera em CPU como hoje (caminho excepcional).
                self.noise_job = None;
                Some(CloudNoiseFields::generate())
            }
            _ => None,
        }
    }

    fn install_clouds(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, fields: &CloudNoiseFields) {
        let clouds = CloudsGpu::from_fields_cached(
            device,
            queue,
            CLOUD_CACHE_WIDTH,
            CLOUD_CACHE_HEIGHT,
            CLOUD_SHADOW_SIZE,
            fields,
            self.pipeline_cache.as_ref(),
        );
        self.install_clouds_gpu(clouds);
    }

    /// Instala o passe pronto (montado na thread da W43 ou no caminho síncrono do still).
    fn install_clouds_gpu(&mut self, clouds: CloudsGpu) {
        debug_assert!(self.clouds.is_none(), "nuvens instaladas duas vezes");
        self.clouds = Some(clouds);
        self.texture_bytes += CloudsGpu::texture_bytes(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, CLOUD_SHADOW_SIZE);
        self.cloud_transition = None;
        self.cloud_open_fade.reset();
        self.shadow_live_seeded = 0;
    }

    /// Prepara o ruído e o passe de nuvens **fora da prévia** (still/testes): espera a thread de
    /// carga/geração, cria as texturas e reinicia o fade. Idempotente.
    pub fn prepare_clouds(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) {
        if self.clouds.is_some() {
            return;
        }
        if let Some(fields) = self.take_noise_fields(true) {
            self.install_clouds(device, queue, &fields);
        }
    }

    /// Congela (ou descongele) o relógio de nuvens e o fade de abertura na prévia para medições bit a bit.
    pub fn set_freeze_preview_cloud_clock(&mut self, freeze: bool) {
        self.freeze_preview_cloud_clock = freeze;
        if freeze {
            self.preview_wall_seconds = 0.0;
            self.last_wall = None;
            self.last_wall_delta = 0.0;
        }
    }

    /// Avança e devolve `(relógio_de_parede_acumulado_s, dt_do_quadro_s)`, limitados por
    /// [`CLOUD_LIVE_MAX_DELTA_S`]. Só é chamado fora do still.
    fn advance_preview_clock(&mut self) -> (f64, f32) {
        if self.freeze_preview_cloud_clock {
            return (0.0, 0.0);
        }
        let now = std::time::Instant::now();
        let mut dt = self.last_wall_delta;
        if let Some(last) = self.last_wall {
            let delta = now.duration_since(last).as_secs_f64().clamp(0.0, CLOUD_LIVE_MAX_DELTA_S);
            self.preview_wall_seconds += delta;
            dt = delta as f32;
        }
        self.last_wall = Some(now);
        self.last_wall_delta = dt;
        (self.preview_wall_seconds, dt)
    }

    fn ensure_fog(&mut self, device: &wgpu::Device, plan: &AtmospherePlan) {
        let fog_bytes = u64::from(self.width) * u64::from(self.height) * 16;
        let temp_bytes = u64::from(self.width) * u64::from(self.height) * 8;
        if !plan.fog {
            if self.fog.take().is_some() {
                self.texture_bytes = self.texture_bytes.saturating_sub(fog_bytes);
            }
            if self.fog_temp.take().is_some() {
                self.texture_bytes = self.texture_bytes.saturating_sub(temp_bytes);
            }
            return;
        }
        if self.fog.is_none() {
            self.fog = Some(FogGpu::new(device, self.width, self.height));
            self.texture_bytes += fog_bytes;
        }
        if self.fog_temp.is_none() {
            let (temp, view) = texture(
                device,
                "hestia.atmosphere.hdr.temp",
                self.width,
                self.height,
                HDR_FORMAT,
                wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::TEXTURE_BINDING,
            );
            self.fog_temp = Some((temp, view));
            self.texture_bytes += temp_bytes;
        }
    }

    /// Captura em camadas (0.2.9): índice do lote do bloco corrente (as nuvens por pixel são traçadas nos
    /// primeiros `CLOUD_LAYERED_STILL_TRACES` lotes e reaproveitadas nos demais); `None` = quadro único.
    pub fn set_capture_cloud_batch(&mut self, batch: Option<u32>) {
        self.capture_cloud_batch = batch;
    }

    /// Executa céu físico, nuvens (se ligadas) e a composição em `sky.color` + irradiância 1×1.
    ///
    /// `still = true` (captura) congela as nuvens no relógio do projeto; na prévia elas derivam com
    /// o vento em tempo real (se [`CLOUD_LIVE_ANIMATION`]) e o cache é reprojetado entre rebases.
    #[allow(clippy::too_many_arguments)]
    pub fn encode_sky(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        targets: &FrameTargets,
        inv_view_proj: [[f32; 4]; 4],
        camera_pos: [f32; 3],
        sky_params: &SkyParams,
        settings: &RenderSettings,
        plan: &AtmospherePlan,
        still: bool,
        // Divisor dos passos das nuvens vivas (W60: `2` no nível 2; `1` no repouso e na captura).
        cloud_step_divisor: u32,
    ) {
        let perfil_t0 = std::time::Instant::now();
        render_atmosphere::aquecer_tabelas_cpu_em_segundo_plano();
        self.ensure_clouds(device, queue, plan, still);
        let perfil_ensure = perfil_t0.elapsed().as_secs_f64() * 1e3;
        if perfil_ensure > 50.0 {
            perfil_log(&format!("encode_sky: ensure_clouds {perfil_ensure:.1} ms (clouds={})", self.clouds.is_some()));
        }
        let c = &settings.atmosphere.clouds;
        self.sky.set_look(c.is_layered(), c.haze_amount(), c.sky_boost_amount());
        self.sky.ensure_moon_hd(device, queue, self.astro_moon_scale);
        self.sky.set_frame(queue, sky_params, inv_view_proj, camera_pos);
        self.cloud_run = CloudCacheRun::idle();
        let mut cloud_shift_vec = [0.0_f32; 2];
        let mut cloud_flow_param = 0.0_f32;
        let mut cloud_layer_m = 1.0_f32;
        let mut cloud_light_scale = 1.0_f32;
        let mut cloud_live = [1.0_f32, 0.0, 1.0, 0.0];
        let mut layered_still = false;
        let camera_moving = !still && camera_has_moved(self.last_camera_pos, camera_pos, self.last_inv_view_proj, inv_view_proj);
        let (wall_seconds, dt_s) = if still {
            (0.0, 0.0)
        } else if self.idle_refining || (!camera_moving && self.live_clouds.is_some_and(|p| p.high_q)) {
            self.last_wall = Some(std::time::Instant::now());
            (self.preview_wall_seconds, 0.0)
        } else {
            self.advance_preview_clock()
        };
        if !still {
            self.last_camera_pos = Some(camera_pos);
            self.last_inv_view_proj = Some(inv_view_proj);
        }
        // A prévia não espera as tabelas do céu da CPU (aquecidas numa thread); o still espera.
        if self.clouds_enabled_frame && (still || render_atmosphere::tabelas_cpu_prontas()) {
            if let Some(clouds) = &mut self.clouds {
                let project_s = project_seconds(settings);
                let (seconds, current) = resolve_cloud_clock_with_override(
                    settings,
                    still,
                    wall_seconds,
                    self.still_cloud_snapshot,
                    self.last_preview_cloud,
                    self.video_cloud_time_override,
                );
                {
                    let ms = perfil_t0.elapsed().as_secs_f64() * 1e3;
                    if ms > 50.0 {
                        perfil_log(&format!("encode_sky: até antes_lighting {ms:.1} ms"));
                    }
                }
                let lighting = self.cloud_lighting_override.unwrap_or_else(|| cloud_lighting_for_frame(settings));
                {
                    let ms = perfil_t0.elapsed().as_secs_f64() * 1e3;
                    if ms > 50.0 {
                        perfil_log(&format!("encode_sky: até depois_lighting {ms:.1} ms"));
                    }
                }
                let center = shadow_center(camera_pos);
                let target_effective = effective_clouds_for(settings);
                if still {
                    let work = self.still_cloud_work;
                    let (frame, key, layer_m) = still_cloud_job(settings, plan, &lighting, current, seconds, center, work);
                    self.cloud_run = clouds.encode_with_budget_features_accum(
                        queue,
                        encoder,
                        &frame,
                        key,
                        CLOUD_CACHE_BLOCKS_PER_FRAME,
                        CLOUD_SHADOW_BLOCKS_PER_FRAME,
                        Self::capture_cloud_accum_samples(),
                        work.features(),
                    );
                    cloud_layer_m = layer_m;
                    // 0.2.9: na captura final traça TODAS as nuvens (em camadas ou padrão) POR PIXEL do bloco
                    // (≥ 1 texel por pixel final; o cache octaédrico fica só para sombra, IBL e prévia).
                    let k = self.capture_cloud_batch.unwrap_or(0);
                    let (live_w, live_h) = if self.video_cloud_time_override.is_some() {
                        (self.width.div_ceil(2), self.height.div_ceil(2))
                    } else {
                        (self.width, self.height)
                    };
                    let recreated = clouds.ensure_live_sized(queue, live_w, live_h, true);
                    let live_cam_key = {
                        let mut h = 0xcbf2_9ce4_8422_2325_u64;
                        let mut mix = |w: u32| {
                            for b in w.to_le_bytes() {
                                h = (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
                            }
                        };
                        for col in &inv_view_proj {
                            for &v in col {
                                mix(v.to_bits());
                            }
                        }
                        for &v in &camera_pos {
                            mix(v.to_bits());
                        }
                        mix(live_w);
                        mix(live_h);
                        mix(k);
                        h
                    };
                    let reuse_still_live = self.capture_cloud_batch.is_none()
                        && !recreated
                        && self.still_live_key.as_ref().is_some_and(|(ck, pk)| *ck == live_cam_key && *pk == key);
                    if !reuse_still_live && (k < CLOUD_LAYERED_STILL_TRACES || recreated) {
                        let params = params_with_wind_and_time(settings, current, seconds as f32);
                        let wisp = settings.atmosphere.clouds.effective_wispiness(params.variety);
                        let frame_live = CloudsUniform::new(&params, &lighting)
                            .with_wispiness(wisp)
                            .with_march(plan.steps.cloud, plan.steps.cloud_light)
                            .with_cache(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT)
                            .with_footprint(pixel_angle_rad(inv_view_proj, camera_pos, live_w, live_h));
                        let stale_cache_flag = if clouds.cache_key() == Some(key) && clouds.ready() {
                            0_u32
                        } else {
                            0x10000_u32
                        };
                        let live_frame = LiveCloudsUniform {
                            inv_view_proj,
                            prev_view_proj: inv_view_proj,
                            camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
                            prev_camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
                            wind_delta: [0.0, 0.0, layer_m, 1.0],
                            params: [k, 0, 0, 1 | 0x400 | 0x800 | stale_cache_flag | (CLOUD_LAYERED_STILL_SAMPLES.min(15) << 12)],
                        };
                        clouds.encode_live(queue, encoder, &frame_live, &live_frame);
                        if self.capture_cloud_batch.is_none() {
                            self.still_live_key = Some((live_cam_key, key));
                        }
                    } else if self.capture_cloud_batch.is_some() {
                        self.still_live_key = None;
                    }
                    layered_still = true;
                } else if CLOUD_LIVE_PREVIEW {
                    // W49: nuvens vivas — vento real, 1/16 dos texels traçados por quadro.
                    let params = params_with_wind_and_time(settings, current, seconds as f32);
                    let fast = self
                        .live_clouds
                        .is_some_and(|prev| (current[0] - prev.wind[0]).hypot(current[1] - prev.wind[1]) > CLOUD_LIVE_FAST_WIND_M);
                    let frame_index = self.live_clouds.map_or(0, |prev| prev.frame.wrapping_add(1));
                    let shadow_seeded = self.shadow_live_seeded >= CLOUD_LIVE_SHADOW_TOTAL_BLOCKS;
                    let prev_hd = self.live_clouds.is_some_and(|p| p.high_q);
                    let prev_traces = self.live_clouds.map_or(0, |p| p.still_traces);
                    let still_hd = !fast && !camera_moving && (self.idle_refining || prev_hd || prev_traces >= 2);
                    let (effective_divisor, shadow_blocks) =
                        cloud_live_moving_budget(camera_moving, self.idle_refining, cloud_step_divisor, frame_index, shadow_seeded);
                    // W60/F6b: metade dos passos das nuvens vivas em movimento e no nível 2; parada usa passos de captura.
                    let (march, light_march) = if still_hd {
                        let s = steps_for_tier(Tier::Capture);
                        (s.cloud, s.cloud_light)
                    } else {
                        cloud_march_steps(plan.steps.cloud, plan.steps.cloud_light, effective_divisor, fast)
                    };
                    {
                        let ms = perfil_t0.elapsed().as_secs_f64() * 1e3;
                        if ms > 50.0 {
                            perfil_log(&format!("encode_sky: até antes_uniform_live {ms:.1} ms"));
                        }
                    }
                    let footprint_scale = if still_hd { 2.0 } else { CLOUD_LIVE_DOWNSCALE as f32 };
                    let wisp = settings.atmosphere.clouds.effective_wispiness(params.variety);
                    let frame = CloudsUniform::new(&params, &lighting)
                        .with_wispiness(wisp)
                        .with_march(march, light_march)
                        .with_cache(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT)
                        .with_shadow(center, CLOUD_SHADOW_EXTENT_M, CLOUD_SHADOW_SIZE)
                        .with_footprint(pixel_angle_rad(inv_view_proj, camera_pos, self.width, self.height) * footprint_scale);
                    let perfil_ensure_live = std::time::Instant::now();
                    let recreated = if still_hd {
                        clouds.ensure_live_sized(queue, self.width.div_ceil(2), self.height.div_ceil(2), true)
                    } else {
                        clouds.ensure_live_sized(
                            queue,
                            self.width.div_ceil(CLOUD_LIVE_DOWNSCALE),
                            self.height.div_ceil(CLOUD_LIVE_DOWNSCALE),
                            prev_hd,
                        )
                    };
                    {
                        let ms = perfil_ensure_live.elapsed().as_secs_f64() * 1e3;
                        if ms > 50.0 {
                            perfil_log(&format!("encode_sky: ensure_live {ms:.1} ms"));
                        }
                    }
                    let sig = cloud_target_signature(settings, plan.steps, [0.0, 0.0]);
                    let view_proj = invert4(inv_view_proj).unwrap_or(inv_view_proj);
                    let layer = params.base_height + 0.5 * params.thickness;
                    let prev = self
                        .live_clouds
                        .filter(|prev| !recreated && prev.sig == sig && !sun_direction_jumped(prev.sun_dir, lighting.sun_direction));
                    let reset = prev.is_none();
                    if reset {
                        self.idle_cache_stale = true;
                        self.shadow_live_seeded = 0;
                    }
                    let skip_idle_live = self.idle_refining && !reset && self.live_idle_frames >= 16;
                    if !skip_idle_live {
                        let wind_delta = prev.map_or([0.0, 0.0], |prev| [current[0] - prev.wind[0], current[1] - prev.wind[1]]);
                        let stride_base = if fast { 4_u32 } else { 16_u32 };
                        let still_traces = prev.map_or(0, |p| if camera_moving { 0 } else { p.still_traces });
                        let reproject_only = cloud_live_reproject_only(reset, fast, self.idle_refining, camera_moving, frame_index, still_traces);
                        let reproject_flag = if reproject_only { 0x200_u32 } else { 0 };
                        let trace_index = prev.map_or(0, |p| if reproject_only { p.trace_index } else { p.trace_index.wrapping_add(1) });
                        let high_q_flag = if still_hd { 0x4000_u32 } else { 0 };
                        let live_frame = LiveCloudsUniform {
                            inv_view_proj,
                            prev_view_proj: prev.map_or(view_proj, |prev| prev.view_proj),
                            camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
                            prev_camera_pos: prev.map_or([camera_pos[0], camera_pos[1], camera_pos[2], 1.0], |prev| {
                                [prev.camera[0], prev.camera[1], prev.camera[2], 1.0]
                            }),
                            wind_delta: [wind_delta[0], wind_delta[1], layer, if reset { 1.0 } else { 0.0 }],
                            params: [trace_index, 0, 0, stride_base | reproject_flag | high_q_flag],
                        };
                        let perfil_encode_live = std::time::Instant::now();
                        clouds.encode_live(queue, encoder, &frame, &live_frame);
                        {
                            let ms = perfil_encode_live.elapsed().as_secs_f64() * 1e3;
                            if ms > 50.0 {
                                perfil_log(&format!("encode_sky: encode_live {ms:.1} ms"));
                            }
                        }
                        if shadow_blocks > 0 {
                            let perfil_shadow_live = std::time::Instant::now();
                            clouds.encode_shadow_live(queue, encoder, &frame, shadow_blocks);
                            self.shadow_live_seeded = self.shadow_live_seeded.saturating_add(shadow_blocks as u32).min(CLOUD_LIVE_SHADOW_TOTAL_BLOCKS);
                            {
                                let ms = perfil_shadow_live.elapsed().as_secs_f64() * 1e3;
                                if ms > 50.0 {
                                    perfil_log(&format!("encode_sky: shadow_live {ms:.1} ms"));
                                }
                            }
                        }
                        let next_still_traces = if camera_moving || reset {
                            u32::from(!camera_moving)
                        } else if reproject_only {
                            still_traces
                        } else {
                            still_traces.saturating_add(1).min(16)
                        };
                        self.live_clouds = Some(LiveCloudState {
                            sig,
                            sun_dir: lighting.sun_direction,
                            wind: current,
                            view_proj,
                            camera: camera_pos,
                            frame: frame_index,
                            trace_index,
                            still_traces: next_still_traces,
                            high_q: still_hd,
                        });
                        if self.idle_refining {
                            self.live_idle_frames = if reset { 1 } else { self.live_idle_frames.saturating_add(1) };
                        }
                    }
                    // Em repouso (vento congelado, alvo de tela pronto) grava o cache direcional aos poucos: é ele
                    // que põe as nuvens no reflexo dos vidros e no IBL, como na captura.
                    if skip_idle_live && !camera_moving {
                        let work = CaptureCloudWork {
                            radiance: true,
                            shadow: plan.cloud_shadow,
                        };
                        let (cache_frame, key, _) = still_cloud_job(settings, plan, &lighting, current, seconds, center, work);
                        self.cloud_run = clouds.encode_with_budget_features_accum(
                            queue,
                            encoder,
                            &cache_frame,
                            key,
                            CLOUD_CACHE_BLOCKS_PER_FRAME,
                            CLOUD_SHADOW_BLOCKS_PER_FRAME,
                            CLOUD_IDLE_CACHE_ACCUM,
                            work.features(),
                        );
                        // Daqui em diante quem segura o assentamento é o próprio cache (`cloud_cache_ready`).
                        self.idle_cache_stale = false;
                    }
                    cloud_layer_m = layer;
                    self.last_preview_cloud = Some(CloudPreviewSnapshot {
                        project_seconds: project_s,
                        time_seconds: seconds,
                        wind_m: current,
                    });
                    self.cloud_open_fade.start();
                } else {
                    let ready = clouds.ready();
                    let completed_once = clouds.has_completed_once();
                    let current_lum = lighting_luminance(&lighting);
                    let sig = cloud_target_signature(settings, plan.steps, center);
                    let first = self.cloud_transition.is_none();
                    let mut transition = self
                        .cloud_transition
                        .unwrap_or_else(|| CloudTransitionState::new(current, seconds, target_effective, current_lum, sig));
                    transition.note_sun_hours(sun_clock_hours(settings), first);
                    let decision = transition.step(sig, current, seconds, target_effective, current_lum, dt_s, ready, completed_once);
                    if decision.cancel_pending {
                        clouds.cancel_pending();
                    }
                    // W42: gerações rápidas (1 passada, orçamento maior) enquanto a hora é arrastada com a
                    // câmera parada; ao soltar, uma geração de qualidade completa substitui a rápida.
                    let (cloud_budget, shadow_budget) = if decision.timelapse && completed_once && !camera_moving {
                        CLOUD_TIMELAPSE_BUDGET
                    } else if decision.refine && !camera_moving {
                        CLOUD_REFINE_BUDGET
                    } else {
                        cloud_preview_budget(camera_moving, completed_once)
                    };
                    let accum = if decision.timelapse && completed_once {
                        CLOUD_TIMELAPSE_ACCUM
                    } else {
                        CLOUD_CACHE_ACCUM_SAMPLES
                    };
                    // A luz da geração é a do relógio solar em que ela começou (fica fixa até fechar).
                    let bake_lighting = match self.cloud_bake_lighting {
                        Some((sun, held)) if (sun - decision.baked_sun_hours).abs() < 1e-9 => held,
                        _ => {
                            self.cloud_bake_lighting = Some((decision.baked_sun_hours, lighting));
                            lighting
                        }
                    };
                    let (march, light_march) = if accum < CLOUD_CACHE_ACCUM_SAMPLES {
                        (
                            (plan.steps.cloud / CLOUD_TIMELAPSE_STEP_DIVISOR).max(8),
                            (plan.steps.cloud_light / CLOUD_TIMELAPSE_STEP_DIVISOR).max(2),
                        )
                    } else {
                        (plan.steps.cloud, plan.steps.cloud_light)
                    };
                    if decision.should_bake && (cloud_budget > 0 || shadow_budget > 0) {
                        let params = params_with_wind_and_time(settings, decision.baked_wind, decision.baked_time_s as f32);
                        let wisp = settings.atmosphere.clouds.effective_wispiness(params.variety);
                        let key = cache_key_with_features_and_wispiness(&params, &bake_lighting, march, light_march, center, CloudCacheFeatures::ALL, wisp);
                        let frame = CloudsUniform::new(&params, &bake_lighting)
                            .with_wispiness(wisp)
                            .with_march(march, light_march)
                            .with_cache(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT)
                            .with_shadow(center, CLOUD_SHADOW_EXTENT_M, CLOUD_SHADOW_SIZE);
                        let run = clouds.encode_with_budget_accum(queue, encoder, &frame, key, cloud_budget, shadow_budget, accum);
                        if run.completed {
                            transition.finish_generation(current, seconds);
                            transition.displayed_fast = accum < CLOUD_CACHE_ACCUM_SAMPLES;
                        }
                        self.cloud_run = run;
                    }
                    let displayed_wind = if decision.should_bake && self.cloud_run.completed {
                        cloud_shift_vec = transition.glide_shift;
                        cloud_flow_param = 0.0;
                        cloud_light_scale = 1.0;
                        cloud_live = live_cloud_modulation(transition.displayed_effective, target_effective);
                        [
                            transition.wind.displayed[0] + cloud_shift_vec[0],
                            transition.wind.displayed[1] + cloud_shift_vec[1],
                        ]
                    } else if decision.flow_param > 0.5 {
                        cloud_shift_vec = decision.flow_cycle_vec;
                        cloud_flow_param = decision.flow_param;
                        cloud_light_scale = decision.light_scale;
                        cloud_live = decision.cloud_live;
                        current
                    } else {
                        cloud_shift_vec = decision.compose_shift;
                        cloud_flow_param = 0.0;
                        cloud_light_scale = decision.light_scale;
                        cloud_live = decision.cloud_live;
                        [
                            transition.wind.displayed[0] + cloud_shift_vec[0],
                            transition.wind.displayed[1] + cloud_shift_vec[1],
                        ]
                    };
                    self.cloud_transition = Some(transition);
                    let layer_params = params_with_wind_and_time(settings, transition.wind.displayed, transition.displayed_time_s as f32);
                    cloud_layer_m = layer_params.base_height + 0.5 * layer_params.thickness;
                    self.last_preview_cloud = Some(CloudPreviewSnapshot {
                        project_seconds: project_s,
                        time_seconds: seconds,
                        wind_m: displayed_wind,
                    });
                }
                // W41: a primeira geração fechada arma o fade de entrada das nuvens (≤ 0,5 s).
                if clouds.has_completed_once() {
                    self.cloud_open_fade.start();
                }
            }
        } else if !still {
            self.last_preview_cloud = None;
        }

        {
            let ms = perfil_t0.elapsed().as_secs_f64() * 1e3;
            if ms > 50.0 {
                perfil_log(&format!("encode_sky: até nuvens {ms:.1} ms"));
            }
        }
        let cloud_fade = if self.freeze_preview_cloud_clock {
            1.0
        } else {
            self.cloud_open_fade.value(still)
        };
        // W54: uma geração recém-fechada invalida o pré-filtro do IBL composto com as nuvens.
        if self.cloud_run.completed {
            self.cloud_generation = self.cloud_generation.wrapping_add(1);
        }
        self.cloud_ibl_fade = cloud_fade;
        // W49: a composição lê o alvo de tela das nuvens vivas.
        let live_on = ((!still && CLOUD_LIVE_PREVIEW) || layered_still)
            && self.clouds_enabled_frame
            && self.clouds.as_ref().is_some_and(|clouds| clouds.live_views().is_some());

        // Céu físico em Rgba32Float (o disco solar não cabe no Rgba16Float).
        let perfil_sky_encode = std::time::Instant::now();
        self.sky.encode(encoder, &self.sky_raw_view);
        {
            let ms = perfil_sky_encode.elapsed().as_secs_f64() * 1e3;
            if ms > 50.0 {
                perfil_log(&format!("encode_sky: sky_encode {ms:.1} ms"));
            }
        }
        let clouds_on = if self.clouds_enabled_frame { 1.0_f32 } else { 0.0 };
        let night = 1.0 - solar::ramp(solar::from_settings(settings).elevation, -8.0, 4.0);
        let fog_rho = settings.atmosphere.fog.density.clamp(0.0, 1.0) as f32;
        let fog_h = (settings.atmosphere.fog.height as f32).clamp(1.0, 500.0);
        let fog_tau_z = if fog_rho > 0.0 { fog_rho * 0.0055 * fog_h } else { 0.0 };
        let compose = SkyComposeUniform {
            inv_view_proj,
            camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
            // W68: `skyIntensity` multiplica o céu visível (a captura do IBL usa a mesma escala).
            params: [
                SKY_RADIANCE_TO_WORKING * settings.sky_intensity() * self.pre_exp_scale,
                clouds_on,
                night,
                cloud_light_scale,
            ],
            cloud_shift: [cloud_shift_vec[0], cloud_shift_vec[1], cloud_layer_m, cloud_flow_param],
            cloud_live,
            cloud_fade: [
                cloud_fade,
                if live_on { 1.0 } else { 0.0 },
                if self.astro_active { 1.0 } else { 0.0 },
                fog_tau_z,
            ],
        };
        {
            let ms = perfil_t0.elapsed().as_secs_f64() * 1e3;
            if ms > 50.0 {
                perfil_log(&format!("encode_sky: até compose_uniform {ms:.1} ms"));
            }
        }
        queue.write_buffer(&self.sky_uniform, 0, bytemuck::bytes_of(&compose));
        let (radiance, transmittance) = match &self.clouds {
            Some(clouds) if live_on => clouds.live_views().unwrap_or((clouds.radiance_view(), clouds.transmittance_view())),
            Some(clouds) => (clouds.radiance_view(), clouds.transmittance_view()),
            None => (&self.dummy_zero_view, &self.dummy_one_view),
        };
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.atmosphere.sky.textures"),
            layout: &self.sky_texture_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&self.sky_raw_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(radiance),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(transmittance),
                },
            ],
        });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("sky-atmosphere-compose"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &targets.sky_color.view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.sky_pipeline);
            pass.set_bind_group(0, &self.sky_uniform_bind, &[]);
            pass.set_bind_group(1, &bind, &[]);
            pass.draw(0..3, 0..1);
        }

        // Irradiância difusa 1×1: física (lx) → interface do `screen.wgsl`.
        let scale: [f32; 4] = [SKY_IRRADIANCE_TO_WORKING * self.ibl_pre_exp_scale, 0.0, 0.0, 0.0];
        queue.write_buffer(&self.irradiance_uniform, 0, bytemuck::bytes_of(&scale));
        let irradiance_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.atmosphere.irradiance.textures"),
            layout: &self.irradiance_texture_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(self.sky.sky_irradiance_view()),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&targets.sky_irradiance.view),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sky-atmosphere-irradiance"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.irradiance_pipeline);
            pass.set_bind_group(0, &self.irradiance_uniform_bind, &[]);
            pass.set_bind_group(1, &irradiance_bind, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }

        // W41: conta o quadro de prévia já codificado (o passe de nuvens entra a partir do 2º).
        if !still {
            self.preview_frames = self.preview_frames.saturating_add(1);
        }
        {
            let ms = perfil_t0.elapsed().as_secs_f64() * 1e3;
            if ms > 50.0 {
                perfil_log(&format!("encode_sky: até fim {ms:.1} ms"));
            }
        }
    }

    /// Preparo da captura: avança o cache de direção das nuvens (e o mapa de sombra) em UM passo de 16 blocos, só com os
    /// passes de nuvem (sem quadro, céu, sombras nem path tracer). Devolve `None` sem nuvens ligadas ou sem cache.
    fn capture_cloud_accum_samples() -> u32 {
        if matches!(std::env::var("HESTIA_CLOUDS_FAST").as_deref(), Ok("1" | "true" | "on" | "yes")) {
            2
        } else {
            CLOUD_CACHE_ACCUM_SAMPLES
        }
    }

    /// Captura: assa um único lote do cache de nuvens (usado em `prepare_capture_clouds`).
    /// Cada chamada vai num `encoder` próprio: o buffer de uniformes do cache é reescrito a cada passo.
    #[allow(clippy::too_many_arguments)]
    pub fn encode_still_cloud_cache_step(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        camera_pos: [f32; 3],
        settings: &RenderSettings,
        plan: &AtmospherePlan,
        visible_blocks: Option<&dyn Fn([u32; 4]) -> bool>,
    ) -> Option<CloudCacheRun> {
        self.encode_still_cloud_cache_step_with_budget(
            device,
            queue,
            encoder,
            camera_pos,
            settings,
            plan,
            visible_blocks,
            CLOUD_CACHE_BLOCKS_PER_FRAME,
            render_atmosphere::clouds_cache::CLOUD_SHADOW_BLOCKS_PER_FRAME,
        )
    }

    /// Igual a [`Self::encode_still_cloud_cache_step`], mas com orçamento explícito de blocos por
    /// submissão (usado pelo aquecimento em segundo plano para não disputar a GPU com a prévia).
    #[allow(clippy::too_many_arguments)]
    pub fn encode_still_cloud_cache_step_with_budget(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        camera_pos: [f32; 3],
        settings: &RenderSettings,
        plan: &AtmospherePlan,
        visible_blocks: Option<&dyn Fn([u32; 4]) -> bool>,
        cloud_blocks_per_frame: u32,
        shadow_blocks_per_frame: u32,
    ) -> Option<CloudCacheRun> {
        render_atmosphere::aquecer_tabelas_cpu_em_segundo_plano();
        self.ensure_clouds(device, queue, plan, true);
        if !self.clouds_enabled_frame {
            return None;
        }
        if visible_blocks.is_some() {
            self.set_capture_visible_cloud_blocks(visible_blocks);
        }
        let (seconds, current) = self.resolve_link_cloud_clock(settings, true, 0.0);
        let lighting = cloud_lighting_for_frame(settings);
        let center = shadow_center(camera_pos);
        let work = self.still_cloud_work;
        let (frame, key, _) = still_cloud_job(settings, plan, &lighting, current, seconds, center, work);
        let accum = Self::capture_cloud_accum_samples();
        let clouds = self.clouds.as_mut()?;
        let run = clouds.encode_with_budget_features_accum(
            queue,
            encoder,
            &frame,
            key,
            cloud_blocks_per_frame.max(1),
            shadow_blocks_per_frame.max(1),
            accum,
            work.features(),
        );
        if run.completed {
            // Igual ao quadro de captura: uma geração fechada invalida o pré-filtro do IBL e arma o fade de entrada.
            self.cloud_generation = self.cloud_generation.wrapping_add(1);
            self.cloud_open_fade.start();
        }
        self.cloud_run = run;
        Some(run)
    }

    /// O cache de nuvens já é uma geração completa do estado que a captura vai pedir (mesma chave do quadro de captura)?
    /// Sem nuvens ligadas não há cache a esperar (`true`). Diferente de [`Self::cloud_cache_ready`], que só diz que não
    /// há geração em curso: depois de mudar a hora/as nuvens na prévia o cache "pronto" é o antigo, e a captura o
    /// mostrava nos primeiros blocos enquanto a geração nova recomeçava (bloco com nuvens de outra hora).
    #[must_use]
    pub fn still_cloud_cache_current(&self, camera_pos: [f32; 3], settings: &RenderSettings, plan: &AtmospherePlan) -> bool {
        if !self.clouds_active() {
            return true;
        }
        let work = self.still_cloud_work;
        if !work.busy() {
            return true;
        }
        let Some(clouds) = self.clouds.as_ref() else {
            return true;
        };
        let (seconds, current) = self.resolve_link_cloud_clock(settings, true, 0.0);
        let lighting = cloud_lighting_for_frame(settings);
        let (_, key, _) = still_cloud_job(settings, plan, &lighting, current, seconds, shadow_center(camera_pos), work);
        clouds.is_current_for_features(key, Self::capture_cloud_accum_samples(), work.features())
    }

    /// Tenta carregar o cache de nuvens da captura direto do disco (sem assar em GPU).
    /// Devolve `true` quando acertou e o cache corrente já está pronto para uso.
    #[allow(clippy::too_many_arguments)]
    pub fn try_load_still_cloud_disk_cache(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        camera_pos: [f32; 3],
        settings: &RenderSettings,
        plan: &AtmospherePlan,
        visible_blocks: Option<&dyn Fn([u32; 4]) -> bool>,
    ) -> bool {
        if !render_atmosphere::cloud_cache_disk::disk_cache_enabled() {
            return false;
        }
        let Some(dir) = render_atmosphere::cloud_cache_disk::default_cache_dir() else {
            return false;
        };
        self.ensure_clouds(device, queue, plan, true);
        if !self.clouds_enabled_frame {
            return false;
        }
        let work = self.still_cloud_work;
        if !work.busy() {
            return false;
        }
        if visible_blocks.is_some() {
            self.set_capture_visible_cloud_blocks(visible_blocks);
        }
        let (seconds, current) = self.resolve_link_cloud_clock(settings, true, 0.0);
        let lighting = cloud_lighting_for_frame(settings);
        let (_, key, _) = still_cloud_job(settings, plan, &lighting, current, seconds, shadow_center(camera_pos), work);
        let Some(clouds) = self.clouds.as_mut() else {
            return false;
        };
        let (cw, ch) = clouds.cache_size();
        let vis_hash = clouds.visible_mask_hash();
        let id = render_atmosphere::cloud_cache_disk::CloudCacheDiskId::new(
            key,
            cw,
            ch,
            clouds.shadow_size(),
            Self::capture_cloud_accum_samples(),
            work.features(),
            vis_hash,
        );
        let Some(payload) = render_atmosphere::cloud_cache_disk::load_from_dir(&dir, &id) else {
            return false;
        };
        clouds.load_disk_cache(queue, key, Self::capture_cloud_accum_samples(), work.features(), &payload);
        self.cloud_generation = self.cloud_generation.wrapping_add(1);
        self.cloud_open_fade.start();
        true
    }

    /// Grava o cache de nuvens da captura recém-assado em disco (melhor esforço; não falha a captura).
    pub fn save_still_cloud_disk_cache(&self, queue: &wgpu::Queue, camera_pos: [f32; 3], settings: &RenderSettings, plan: &AtmospherePlan) {
        if !render_atmosphere::cloud_cache_disk::disk_cache_enabled() {
            return;
        }
        let Some(dir) = render_atmosphere::cloud_cache_disk::default_cache_dir() else {
            return;
        };
        let work = self.still_cloud_work;
        if !work.busy() {
            return;
        }
        let Some(clouds) = self.clouds.as_ref() else {
            return;
        };
        if !clouds.ready() {
            return;
        }
        let (seconds, current) = self.resolve_link_cloud_clock(settings, true, 0.0);
        let lighting = cloud_lighting_for_frame(settings);
        let (_, key, _) = still_cloud_job(settings, plan, &lighting, current, seconds, shadow_center(camera_pos), work);
        let (cw, ch) = clouds.cache_size();
        let vis_hash = clouds.visible_mask_hash();
        let id = render_atmosphere::cloud_cache_disk::CloudCacheDiskId::new(
            key,
            cw,
            ch,
            clouds.shadow_size(),
            Self::capture_cloud_accum_samples(),
            work.features(),
            vis_hash,
        );
        if let Ok(payload) = clouds.readback_disk_cache(queue) {
            let _ = render_atmosphere::cloud_cache_disk::save_to_dir(&dir, &id, &payload, render_atmosphere::cloud_cache_disk::MAX_CACHE_ENTRIES);
        }
    }

    /// Captura: marca os blocos do cache que a câmera vê (marcha completa); os demais usam marcha reduzida na geração em
    /// curso. `None` restaura a marcha completa (prévia). Sem nuvens montadas, não faz nada.
    pub fn set_capture_visible_cloud_blocks(&mut self, visible: Option<&dyn Fn([u32; 4]) -> bool>) {
        if let Some(clouds) = self.clouds.as_mut() {
            clouds.set_visible_cloud_blocks(visible);
        }
    }

    /// Executa a névoa sobre a profundidade e compõe `hdr = hdr · T + L` (cópia ping-pong).
    #[allow(clippy::too_many_arguments)]
    pub fn encode_fog(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        targets: &FrameTargets,
        depth: &wgpu::TextureView,
        inv_view_proj: [[f32; 4]; 4],
        camera_pos: [f32; 3],
        sky_params: &SkyParams,
        settings: &RenderSettings,
        plan: &AtmospherePlan,
    ) {
        self.ensure_fog(device, plan);
        let (Some(fog), Some((_, temp_view))) = (&self.fog, &self.fog_temp) else {
            return;
        };
        const FOG_UI_TO_EXTINCTION: f32 = 0.0025;
        const FOG_BLENDER_ANISOTROPY: f32 = 0.35;
        let mut params = FogParams::from_settings(settings);
        params.density *= FOG_UI_TO_EXTINCTION;
        params.steps = plan.steps.fog;
        let sun = normalize3(sky_params.sun_direction);
        let intensity = settings.atmosphere.sun.intensity * f64::from(settings.sun_intensity());
        let direct = render_atmosphere::bruneton_cpu::direct_irradiance(0.0, f64::from(sun[2]));
        let sun_irradiance = [0, 1, 2].map(|channel| (direct[channel] * intensity) as f32);
        let sky_summary = render_atmosphere::nishita_cpu::nishita_sky_summary(sun[2].clamp(-1.0, 1.0).asin());
        let l_avg_raster = (0.35 * (sky_summary.zenith[0] + sky_summary.zenith[1] + sky_summary.zenith[2])
            + 0.65 * (sky_summary.horizon[0] + sky_summary.horizon[1] + sky_summary.horizon[2]))
            / 3.0;
        let sky_flux_cd_m2 = (2.0 * std::f32::consts::PI * l_avg_raster * settings.sky_intensity()) / SKY_RADIANCE_TO_WORKING;
        let mut frame = FogUniform::new(self.width, self.height, inv_view_proj, camera_pos, &params, sun, sun_irradiance);
        frame.fog[3] = 1.0;
        frame.sun_dir[3] = FOG_BLENDER_ANISOTROPY;
        frame.sun_irradiance[3] = sky_flux_cd_m2;
        fog.set_frame(queue, &frame);
        let outputs = fog.outputs();
        fog.encode(encoder, &FogInputs { depth }, &outputs);

        // Cópia do HDR: a composição lê a cópia e escreve no HDR de volta (sem ler e escrever a
        // mesma sub-recurso numa passagem).
        let temp_texture = &self.fog_temp.as_ref().expect("cópia do HDR criada").0;
        encoder.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.hdr.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyTextureInfo {
                texture: temp_texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::Extent3d {
                width: self.width,
                height: self.height,
                depth_or_array_layers: 1,
            },
        );
        let params: [f32; 4] = [SKY_RADIANCE_TO_WORKING * self.ibl_pre_exp_scale, 0.0, 0.0, 0.0];
        queue.write_buffer(&self.fog_uniform, 0, bytemuck::bytes_of(&params));
        let result_view = self.fog.as_ref().expect("névoa criada").result_view();
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.atmosphere.fog.textures"),
            layout: &self.fog_texture_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(temp_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(result_view),
                },
            ],
        });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("atmosphere-fog-compose"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &targets.hdr.view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.fog_pipeline);
            pass.set_bind_group(0, &self.fog_uniform_bind, &[]);
            pass.set_bind_group(1, &bind, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_atmosphere::clouds_cache::cache_key;
    use render_atmosphere::clouds_cpu::CloudsParams;

    fn settings() -> RenderSettings {
        RenderSettings::default()
    }

    #[test]
    fn passos_das_nuvens_vivas_usam_o_divisor_do_orcamento() {
        // Balanced 48/8: repouso, nível 2 e nível 2 no modo rápido (que já usa metade).
        assert_eq!(cloud_march_steps(48, 8, 1, false), (48, 8));
        assert_eq!(cloud_march_steps(48, 8, 2, false), (24, 4));
        assert_eq!(cloud_march_steps(48, 8, 2, true), (12, 2));
        assert_eq!(cloud_march_steps(24, 4, 2, false), (12, 2));
        assert_eq!(cloud_march_steps(8, 2, 2, false), (8, 2), "pisos de 8 e 2");
        assert_eq!(cloud_march_steps(48, 8, 0, false), (48, 8), "divisor 0 é o preset");
    }

    #[test]
    fn passos_por_preset_crescem_e_captura_usa_o_maximo() {
        let draft = steps_for_tier(Tier::Draft);
        let balanced = steps_for_tier(Tier::Medium);
        let high = steps_for_tier(Tier::High);
        let capture = steps_for_tier(Tier::Capture);
        // Literais de `SCHEMAS §3.2` (draft 24/4/8, medium 48/8/16, high 96/12/32, capture 160/16/64).
        assert_eq!((draft.cloud, draft.cloud_light, draft.fog), (24, 4, 8));
        assert_eq!((balanced.cloud, balanced.cloud_light, balanced.fog), (48, 8, 16));
        assert_eq!((high.cloud, high.cloud_light, high.fog), (96, 12, 32));
        assert_eq!((capture.cloud, capture.cloud_light, capture.fog), (160, 16, 64));
        assert!(draft.cloud < balanced.cloud && balanced.cloud < high.cloud && high.cloud <= capture.cloud);
        assert!(draft.fog < balanced.fog && balanced.fog < high.fog && high.fog <= capture.fog);
        assert_eq!(capture, steps_for_tier(Tier::Ultra));
    }

    #[test]
    fn densidade_zero_desliga_nuvens_e_nevoa() {
        let mut settings = settings();
        settings.atmosphere.clouds.density = 0.0;
        settings.atmosphere.fog.density = 0.0;
        let plan = AtmospherePlan::from_settings(&settings, Tier::Medium, false);
        assert!(!plan.clouds);
        assert!(!plan.fog);
        assert!(!plan.cloud_shadow);

        // Só nuvens: a sombra acompanha a nuvem e a névoa continua desligada.
        settings.atmosphere.clouds.density = 0.4;
        let plan = AtmospherePlan::from_settings(&settings, Tier::Medium, false);
        assert!(plan.clouds && plan.cloud_shadow);
        assert!(!plan.fog);

        // Só névoa: nuvens e sombra desligadas.
        settings.atmosphere.clouds.density = 0.0;
        settings.atmosphere.fog.density = 0.01;
        let plan = AtmospherePlan::from_settings(&settings, Tier::Draft, false);
        assert!(!plan.clouds && !plan.cloud_shadow);
        assert!(plan.fog);
        assert_eq!(plan.steps, steps_for_tier(Tier::Draft));

        // Still: passos máximos independentemente do preset do plano.
        let still = AtmospherePlan::from_settings(&settings, Tier::Draft, true);
        assert_eq!(still.steps, steps_for_tier(Tier::Capture));
    }

    /// 0.2.9: no céu em camadas, cirros ou altocúmulos ligam o passe mesmo sem cúmulos; no céu de sempre, não.
    #[test]
    fn camadas_ligam_o_passe_so_com_cirros_ou_altocumulos() {
        let mut settings = settings();
        settings.atmosphere.clouds.density = 0.0;
        settings.atmosphere.clouds.cirrus = 0.6;
        assert!(
            !AtmospherePlan::from_settings(&settings, Tier::Medium, false).clouds,
            "céu de sempre: cirros sozinhos não ligam"
        );
        settings.atmosphere.clouds.style = Some("layered".to_owned());
        let plan = AtmospherePlan::from_settings(&settings, Tier::Medium, false);
        assert!(plan.clouds && plan.cloud_shadow, "camadas + cirros ligam");
        settings.atmosphere.clouds.cirrus = 0.0;
        assert!(
            !AtmospherePlan::from_settings(&settings, Tier::Medium, false).clouds,
            "camadas sem nada = céu limpo"
        );
        settings.atmosphere.clouds.altocumulus = Some(0.3);
        assert!(AtmospherePlan::from_settings(&settings, Tier::Medium, false).clouds, "altocúmulos ligam");
    }

    /// 0.2.9: a assinatura do alvo das nuvens só muda com o céu em camadas ligado (projetos antigos intactos).
    #[test]
    fn assinatura_das_nuvens_so_muda_com_camadas() {
        let mut settings = settings();
        let steps = steps_for_tier(Tier::Medium);
        let antes = cloud_target_signature(&settings, steps, [0.0, 0.0]);
        settings.atmosphere.clouds.altocumulus = Some(0.5);
        assert_eq!(
            cloud_target_signature(&settings, steps, [0.0, 0.0]),
            antes,
            "altocúmulos sem camadas não contam"
        );
        settings.atmosphere.clouds.style = Some("layered".to_owned());
        let ligado = cloud_target_signature(&settings, steps, [0.0, 0.0]);
        assert_ne!(ligado, antes);
        settings.atmosphere.clouds.altocumulus = Some(0.9);
        assert_ne!(cloud_target_signature(&settings, steps, [0.0, 0.0]), ligado);
    }

    #[test]
    fn fallback_escolhe_o_gradiente_quando_a_ligacao_nao_existe() {
        assert_eq!(sky_backend(true), SkyBackend::Gpu);
        assert_eq!(sky_backend(false), SkyBackend::AnalyticFallback);
        // Determinismo do relatório: três decisões iguais para a mesma entrada.
        assert_eq!(sky_backend(true), sky_backend(true));
        assert_eq!(sky_backend(false), sky_backend(false));
    }

    #[test]
    fn plano_e_deterministico_em_tres_execucoes() {
        let settings = settings();
        let first = AtmospherePlan::from_settings(&settings, Tier::High, false);
        assert_eq!(first, AtmospherePlan::from_settings(&settings, Tier::High, false));
        assert_eq!(first, AtmospherePlan::from_settings(&settings, Tier::High, false));
        assert!(first.clouds && first.cloud_shadow && !first.fog);
    }

    #[test]
    fn chave_das_tabelas_e_estavel_entre_horas() {
        let mut noon = settings();
        noon.atmosphere.time_of_day = 12.0;
        let sky_noon = SkyParams::from_settings(&noon);
        let mut dusk = settings();
        dusk.atmosphere.time_of_day = 17.25;
        let sky_dusk = SkyParams::from_settings(&dusk);
        let key = SkyTablesKey::from_physics(&sky_noon);
        assert_eq!(key, SkyTablesKey::from_physics(&sky_dusk), "a direção do sol não regenera as tabelas");
        assert_eq!(key, SkyTablesKey::from_physics(&sky_noon));
        assert_ne!(key.value(), 0);
        // Determinismo: três construções dão a mesma chave.
        assert_eq!(key.value(), SkyTablesKey::from_physics(&sky_noon).value());
        assert_eq!(key.value(), SkyTablesKey::from_physics(&sky_noon).value());
    }

    #[test]
    fn escala_da_irradiancia_e_um_pi_menor_que_a_da_radiancia() {
        // 1/π de 7,5e-5 = 2,387324e-5 (literal calculado à mão, não pelo código testado).
        assert!((SKY_IRRADIANCE_TO_WORKING - 0.000_023_873_24_f32).abs() <= 5e-12);
        assert_eq!(SKY_RADIANCE_TO_WORKING, 7.5e-5);
        assert_eq!(HDR_F16_MAX_LITERAL, 65_504.0);
        assert_eq!(std::mem::size_of::<[f32; 4]>(), 16);
    }

    #[test]
    fn settling_das_nuvens_so_vale_com_cache_incompleto_ou_espera() {
        // Literais: nuvens desligadas nunca seguram a prévia, mesmo com trabalho residual.
        assert!(!clouds_settling(false, false, false));
        assert!(!clouds_settling(false, false, true));
        assert!(!clouds_settling(false, true, true));
        // Nuvens ligadas: cache recém-reiniciado ou em acumulação (ready = false) ainda converge.
        assert!(clouds_settling(true, false, false));
        // Cache antigo pronto durante a espera de CLOUD_SETTLE_FRAMES ainda converge.
        assert!(clouds_settling(true, true, true));
        // Tudo pronto e sem reconstrução agendada: a prévia pode parar.
        assert!(!clouds_settling(true, true, false));

        let eff = EffectiveClouds {
            density: 0.4,
            variety: 0.4,
            cirrus: 0.25,
        };
        let mut tr = CloudTransitionState::new([0.0, 0.0], 43_200.0, eff, 100.0, 1);
        assert!(!tr.pending_resync, "cache recém-criado não tem reconstrução agendada");
        let changed = tr.step(2, [1000.0, 0.0], 43_200.0, eff, 100.0, 1.0 / 60.0, true, true);
        assert!(changed.cancel_pending);
        assert!(tr.pending_resync, "espera de CLOUD_SETTLE_FRAMES antes de reasser");
    }

    /// W28-N4: o relógio do projeto é `time_of_day × 3600` s (6 h = 21 600 s, 14 h = 50 400 s) e o
    /// still **não** depende do relógio de parede; a prévia soma o relógio acumulado.
    #[test]
    fn relogio_do_projeto_e_o_still_nao_le_o_relogio_de_parede() {
        let mut settings = settings();
        settings.atmosphere.time_of_day = 6.0;
        assert_eq!(project_seconds(&settings), 21_600.0);
        // W49: vento real (1:1) — 6 h do projeto = 21 600 s de vento.
        assert_eq!(cloud_time_seconds(&settings, true, 0.0), 21_600.0);
        assert_eq!(cloud_time_seconds(&settings, true, 999.0), 21_600.0);
        assert_eq!(cloud_time_seconds(&settings, true, -5.0), 21_600.0);
        let preview = cloud_time_seconds(&settings, false, 12.5);
        let expected = if CLOUD_LIVE_ANIMATION { 21_612.5 } else { 21_600.0 };
        assert_eq!(preview, expected);
        settings.atmosphere.time_of_day = 14.0;
        assert_eq!(project_seconds(&settings), 50_400.0);
    }

    #[test]
    fn relogio_nuvens_e_continuo_na_meia_noite_e_entre_meses() {
        let mut s = settings();
        s.atmosphere.date = "2026-03-21".to_owned();
        s.atmosphere.time_of_day = 23.0 + 59.0 / 60.0;
        let t0 = project_seconds_f64(&s);
        s.atmosphere.date = "2026-03-22".to_owned();
        s.atmosphere.time_of_day = 1.0 / 60.0;
        let t1 = project_seconds_f64(&s);
        assert!(((t1 - t0) - 120.0).abs() < 1e-6, "salto na meia-noite: {}", t1 - t0);

        s.atmosphere.time_of_day = 10.0;
        s.atmosphere.date = "2026-01-15".to_owned();
        let jan = project_seconds_f64(&s);
        s.atmosphere.date = "2026-06-15".to_owned();
        let jun = project_seconds_f64(&s);
        s.atmosphere.date = "2026-12-15".to_owned();
        let dez = project_seconds_f64(&s);
        assert!(jan < jun && jun < dez);
        assert!(((dez - jan) - 334.0 * 86_400.0).abs() < 1e-6);
    }

    /// W49: vento real — 1 min do projeto (um passo de arrasto típico) move 1 200 m com vento cheio
    /// (20 m/s). As nuvens vivas reprojetam esse deslocamento a cada quadro, então o time-lapse é
    /// contínuo e em 2–3 h as nuvens saem de vista (o dono pediu esse ritmo).
    #[test]
    fn arrastar_a_hora_desliza_as_nuvens_sem_saltar() {
        let mut settings = settings();
        settings.atmosphere.wind.strength = 1.0;
        settings.atmosphere.time_of_day = 10.0;
        let a = cloud_time_seconds(&settings, true, 0.0);
        settings.atmosphere.time_of_day = 10.0 + 1.0 / 60.0;
        let b = cloud_time_seconds(&settings, true, 0.0);
        let passo_m = (b - a) * 20.0;
        assert!((passo_m - 1_200.0).abs() < 0.5, "passo {passo_m} m");
        let vivas = CLOUD_LIVE_PREVIEW;
        assert!(vivas, "o time-lapse real depende das nuvens vivas");
    }

    /// Mesmo horário ⇒ mesmo offset e mesma chave de cache, mesmo com relógios de parede
    /// diferentes no still (o cache não recomeça entre quadros da captura).
    #[test]
    fn mesmo_horario_mesma_chave_de_cache_no_still() {
        let mut settings = settings();
        settings.atmosphere.time_of_day = 9.0;
        settings.atmosphere.wind.strength = 0.5;
        settings.atmosphere.wind.direction = 0.0;
        let params = CloudsParams::from_settings(&settings, cloud_time_seconds(&settings, true, 0.0) as f32);
        // W49 (vento real): 20 · 0,5 · 32 400 = 324 000 m; offsetX/Z default = 0.
        assert_eq!(params.offset, [324_000.0, 0.0]);
        let late = CloudsParams::from_settings(&settings, cloud_time_seconds(&settings, true, 42.0) as f32);
        assert_eq!(params, late);
        let lighting = CloudLighting::from_settings(&settings);
        let key = cache_key(&params, &lighting, 96, 12, [0.0, 0.0]);
        assert_eq!(key, cache_key(&late, &lighting, 96, 12, [0.0, 0.0]));
        assert_ne!(key.value(), 0);
    }

    /// O rebase do cache: só com o cache pronto e depois de 64 m de vento; durante a geração o
    /// vento assado fica congelado (a chave não muda a cada quadro).
    #[test]
    fn rebase_do_cache_so_acontece_pronto_e_depois_do_passo() {
        assert_eq!(CLOUD_CACHE_REBASE_M, 64.0);
        let start = CloudWindState::new([0.0, 0.0]);
        assert_eq!(start.advance([63.9, 0.0], true).baked, [0.0, 0.0]);
        assert_eq!(start.advance([500.0, 0.0], false).baked, [0.0, 0.0]);
        let rebased = start.advance([0.0, 64.0], true);
        assert_eq!(rebased.baked, [0.0, 64.0]);
        assert_eq!(rebased.displayed, [0.0, 0.0], "o mapa antigo segue exibido até fechar");
        // Diagonal: o passo é o módulo do vetor (64, 64) = 90 m, acima do limiar.
        assert_eq!(start.advance([64.0, 64.0], true).baked, [64.0, 64.0]);
        assert_eq!(start.advance([32.0, 64.0], true).baked, [32.0, 64.0]);
    }

    /// W41: o fade de abertura é linear e chega a 1,0 em 0,5 s (literais); o uniforme da
    /// composição cresce para 144 B com o campo novo.
    #[test]
    fn fade_de_abertura_chega_a_um_em_meio_segundo() {
        assert_eq!(CLOUD_OPEN_FADE_S, 0.5);
        assert_eq!(cloud_open_fade(-0.25), 0.0);
        assert_eq!(cloud_open_fade(0.0), 0.0);
        assert!((cloud_open_fade(0.125) - 0.25).abs() <= 1e-6);
        assert!((cloud_open_fade(0.25) - 0.5).abs() <= 1e-6);
        assert!((cloud_open_fade(0.375) - 0.75).abs() <= 1e-6);
        assert_eq!(cloud_open_fade(0.5), 1.0);
        assert_eq!(cloud_open_fade(2.0), 1.0);
        assert!(cloud_open_fade_active(0.0));
        assert!(cloud_open_fade_active(0.499));
        assert!(!cloud_open_fade_active(0.5));
        assert!(!cloud_open_fade_active(2.0));
        assert_eq!(std::mem::size_of::<SkyComposeUniform>(), 144);
        let mut fade = CloudOpenFade::default();
        assert_eq!(fade.value(false), 0.0, "sem a primeira geração não há nuvens");
        assert_eq!(fade.value(true), 1.0, "o still nunca passa pelo fade (W32)");
        fade.start();
        assert_eq!(fade.value(true), 1.0);
        let value = fade.value(false);
        assert!((0.0..=1.0).contains(&value), "fração do fade fora de [0,1]: {value}");
        fade.reset();
        assert_eq!(fade.value(false), 0.0);
    }

    #[test]
    fn transicao_desliza_em_um_segundo_e_espera_estabilizar_para_refazer() {
        let eff = EffectiveClouds {
            density: 0.4,
            variety: 0.4,
            cirrus: 0.25,
        };
        let mut tr = CloudTransitionState::new([0.0, 0.0], 43_200.0, eff, 100.0, 1);
        // Durante varredura contínua de controles, cancela trabalho pendente e desliza sem assar.
        let d1 = tr.step(2, [5000.0, 0.0], 43_700.0, eff, 50.0, 0.016, true, true);
        assert!(!d1.should_bake);
        assert!(d1.cancel_pending);
        assert!((d1.light_scale - 0.5).abs() < 1e-6);
        assert!(d1.compose_shift[0] > 0.0 && d1.compose_shift[0] < CLOUD_REPROJECT_MAX_M);
        assert!(d1.flow_param > 0.5, "salto acima de {CLOUD_FLOW_DIRECT_M} m deve ativar fluxo infinito");

        // Após ~1 s em passo de 1/60 s com alvo estável, o deslizamento chega a ≥ 95 % do limite saturado.
        let mut last = d1;
        for frame in 0..60 {
            last = tr.step(2, [5000.0, 0.0], 43_700.0, eff, 50.0, 1.0 / 60.0, false, true);
            if frame + 1 < CLOUD_SETTLE_FRAMES {
                assert!(!last.should_bake, "assou antes de estabilizar no quadro {frame}");
            } else {
                assert!(last.should_bake, "não retomou o cache após estabilizar");
            }
        }
        let target = bounded_cloud_shift([5000.0, 0.0])[0];
        assert!(last.compose_shift[0] > 0.95 * target, "{} vs {target}", last.compose_shift[0]);

        // Fluxo infinito: avançar continuamente sem assar nunca congela `flow_param`.
        let mut phases = Vec::new();
        for step in 1..=20 {
            let d = tr.step(
                2 + step,
                [5000.0 + step as f32 * 400.0, 0.0],
                43_700.0 + step as f64 * 40.0,
                eff,
                50.0,
                1.0 / 60.0,
                false,
                true,
            );
            assert!(d.flow_param > 0.5);
            phases.push(d.flow_param);
        }
        assert!(phases.windows(2).any(|w| (w[1] - w[0]).abs() > 1e-4));

        // Modulação óptica ao vivo acompanha cobertura sem reasser durante arrasto.
        let low = EffectiveClouds {
            density: 0.05,
            variety: 0.4,
            cirrus: 0.0,
        };
        let dl = tr.step(99, [5000.0, 0.0], 43_700.0, low, 50.0, 1.0 / 60.0, true, true);
        assert!(!dl.should_bake);
        assert!(dl.cloud_live[3] > 0.5 && dl.cloud_live[0] < 0.25);

        // Arranque frio: deriva contínua do vento ao vivo sem mudança de `sig` não pode reiniciar `baked_wind`.
        let mut cold = CloudTransitionState::new([10.0, 0.0], 43_200.0, eff, 100.0, 42);
        for step in 1..10 {
            let d = cold.step(42, [10.0 + step as f32, 0.0], 43_200.0 + step as f64, eff, 100.0, 1.0 / 60.0, false, false);
            assert!(d.should_bake);
            assert_eq!(d.baked_wind, [10.0, 0.0], "baked_wind mudou no arranque frio (passo {step})");
        }

        // Orçamento da prévia por estado de câmera + canonização de -0.0 na assinatura.
        assert_eq!(cloud_preview_budget(true, true), (0, 0));
        assert_eq!(cloud_preview_budget(true, false), (CLOUD_PREVIEW_BLOCKS_MOVING_COLD, 1));
        assert_eq!(cloud_preview_budget(false, false), (CLOUD_PREVIEW_BLOCKS_COLD, 4));
        assert_eq!(
            cloud_preview_budget(false, true),
            (CLOUD_PREVIEW_BLOCKS_STILL, CLOUD_PREVIEW_SHADOW_BLOCKS_STILL)
        );
        let st = settings();
        let steps = steps_for_tier(Tier::Medium);
        assert_eq!(cloud_target_signature(&st, steps, [-0.0, 0.0]), cloud_target_signature(&st, steps, [0.0, -0.0]));
    }

    /// W42: arrastar a hora não congela o cache — a assinatura ignora hora/data, o time-lapse arma
    /// com a mudança do relógio solar, o deslocamento segue o vento sem suavização nem fluxo falso,
    /// e cada geração fechada abre outra com o sol novo; ao soltar, pede o refinamento.
    #[test]
    fn time_lapse_gera_continuamente_e_desloca_de_verdade() {
        let mut st = settings();
        let steps = steps_for_tier(Tier::Medium);
        let sig = cloud_target_signature(&st, steps, [0.0, 0.0]);
        st.atmosphere.time_of_day = 15.5;
        st.atmosphere.date = "2026-07-01".to_owned();
        assert_eq!(cloud_target_signature(&st, steps, [0.0, 0.0]), sig, "hora/data fora da assinatura");
        assert!((sun_clock_hours(&st) - (182.0 * 24.0 + 15.5)).abs() < 1e-9);

        let eff = EffectiveClouds {
            density: 0.4,
            variety: 0.5,
            cirrus: 0.3,
        };
        let mut tr = CloudTransitionState::new([0.0, 0.0], 600.0, eff, 100.0, sig);
        tr.note_sun_hours(10.0, true);
        // Cache já aquecido, câmera parada: a hora passa a mudar a cada quadro.
        tr.note_sun_hours(10.05, false);
        assert_eq!(tr.timelapse_frames, CLOUD_TIMELAPSE_HOLD_FRAMES);
        let d = tr.step(sig, [300.0, 0.0], 630.0, eff, 100.0, 1.0 / 60.0, true, true);
        assert!(d.timelapse && d.should_bake && !d.cancel_pending, "{d:?}");
        assert!((d.baked_sun_hours - 10.05).abs() < 1e-9, "geração nova com o sol novo");
        assert_eq!(d.flow_param, 0.0, "sem fluxo periódico no time-lapse");
        // Enquanto a geração não fecha (ready = false), o deslocamento acompanha o vento exatamente.
        tr.note_sun_hours(10.10, false);
        let d2 = tr.step(sig, [600.0, 0.0], 660.0, eff, 100.0, 1.0 / 60.0, false, true);
        assert!(d2.should_bake);
        assert!((d2.compose_shift[0] - 600.0).abs() < 1e-3, "shift {:?}", d2.compose_shift);
        // Ao fechar uma geração rápida e soltar o arrasto (20 quadros parados), pede o refinamento.
        tr.finish_generation([600.0, 0.0], 660.0);
        tr.displayed_fast = true;
        for _ in 0..CLOUD_TIMELAPSE_HOLD_FRAMES {
            tr.note_sun_hours(10.10, false);
        }
        let d3 = tr.step(sig, [600.0, 0.0], 660.0, eff, 100.0, 1.0 / 60.0, true, true);
        assert!(!d3.timelapse && d3.refine && d3.should_bake, "{d3:?}");
    }

    #[test]
    fn nuvens_vivas_amortizam_passos_e_sombra_em_movimento() {
        // Em movimento: divisor 4 e sombra 1 bloco a cada 8 quadros (inclusive na semente inicial).
        assert_eq!(cloud_live_moving_budget(true, false, 1, 0, false), (4, 1));
        assert_eq!(cloud_live_moving_budget(true, false, 1, 1, false), (4, 0));
        assert_eq!(cloud_live_moving_budget(false, false, 1, 1, false), (1, CLOUD_LIVE_SHADOW_BLOCKS));
        // Depois de semeada: movimento reduz passos e sombra só 1 bloco a cada 8 quadros.
        assert_eq!(cloud_live_moving_budget(true, false, 1, 0, true), (4, 1));
        assert_eq!(cloud_live_moving_budget(true, false, 1, 4, true), (4, 0));
        assert_eq!(cloud_live_moving_budget(true, false, 1, 8, true), (4, 1));
        // Parada após semeada também amortiza sombra em 1 bloco a cada 4 quadros.
        assert_eq!(cloud_live_moving_budget(false, false, 1, 4, true), (1, 1));
        assert_eq!(cloud_live_moving_budget(false, false, 1, 5, true), (1, 0));
        // Refino em repouso preserva passos completos (`cloud_step_divisor`).
        assert_eq!(cloud_live_moving_budget(false, true, 1, 4, true), (1, 0));

        // Cadência de reprojeção sem traço novo (`reproject_only`): 1/4 em movimento e 1/4 parado após 16 traços.
        assert!(!cloud_live_reproject_only(true, false, false, true, 1, 0));
        assert!(!cloud_live_reproject_only(false, true, false, true, 1, 0));
        assert!(!cloud_live_reproject_only(false, false, true, false, 1, 20));
        assert!(!cloud_live_reproject_only(false, false, false, true, 0, 0));
        assert!(cloud_live_reproject_only(false, false, false, true, 1, 0));
        assert!(!cloud_live_reproject_only(false, false, false, true, 4, 0));
        assert!(!cloud_live_reproject_only(false, false, false, false, 1, 15));
        assert!(cloud_live_reproject_only(false, false, false, false, 1, 16));
        assert!(!cloud_live_reproject_only(false, false, false, false, 4, 16));

        // Salto solar (~17h15 -> ~14h) força reset das nuvens vivas mesmo com mesma assinatura.
        assert!(!sun_direction_jumped([0.0, 0.0, 1.0], [0.02, 0.0, 0.9998]));
        assert!(sun_direction_jumped([0.9, -0.3, 0.31], [0.1, 0.2, 0.97]));
    }

    fn chave_de_captura(s: &RenderSettings, cam: [f32; 3]) -> CloudCacheKey {
        let tier = Tier::from_capture(s.quality.capture);
        let plan = AtmospherePlan::from_settings(s, tier, true).for_production();
        let lighting = cloud_lighting_for_frame(s);
        let work = capture_cloud_work(s, tier, None);
        still_cloud_cache_key(s, &plan, &lighting, cam, None, None, work)
    }

    #[test]
    fn chave_de_captura_e_estavel_e_sensivel_a_cada_campo_relevante() {
        let base = settings();
        let cam = [0.0, 0.0, 1.7];
        let k = chave_de_captura(&base, cam);
        assert_ne!(k.value(), 0);
        assert_eq!(k, chave_de_captura(&base, cam));

        let casos: Vec<(&str, RenderSettings)> = {
            let mut out = Vec::new();
            let mut push = |nome: &'static str, f: fn(&mut RenderSettings)| {
                let mut s = base.clone();
                f(&mut s);
                out.push((nome, s));
            };
            push("hora", |s| s.atmosphere.time_of_day = 15.0);
            push("data", |s| s.atmosphere.date = "2026-06-21".to_owned());
            push("fuso", |s| s.atmosphere.time_zone = -2);
            push("latitude", |s| s.atmosphere.latitude = -20.0);
            push("longitude", |s| s.atmosphere.longitude = -45.0);
            push("norte", |s| s.atmosphere.true_north_offset = 15.0);
            push("intensidade do sol", |s| s.atmosphere.sun.intensity = 0.8);
            push("densidade", |s| s.atmosphere.clouds.density = 0.55);
            push("variedade", |s| s.atmosphere.clouds.variety = 0.7);
            push("cirros", |s| s.atmosphere.clouds.cirrus = 0.4);
            push("base", |s| s.atmosphere.clouds.base_height = 1300.0);
            push("espessura", |s| s.atmosphere.clouds.thickness = 900.0);
            push("offset x", |s| s.atmosphere.clouds.offset_x = 120.0);
            push("offset z", |s| s.atmosphere.clouds.offset_z = -80.0);
            push("clima auto", |s| s.atmosphere.clouds.auto = true);
            push("vento força", |s| s.atmosphere.wind.strength = 0.6);
            push("vento direção", |s| s.atmosphere.wind.direction = 35.0);
            push("camadas", |s| s.atmosphere.clouds.style = Some("layered".to_owned()));
            push("altocúmulos", |s| {
                s.atmosphere.clouds.style = Some("layered".to_owned());
                s.atmosphere.clouds.altocumulus = Some(0.4);
            });
            push("captura rascunho", |s| s.quality.capture = render_core::settings::CaptureQuality::Draft);
            push("sombra de nuvem", |s| s.shadows.cloud_shadow = false);
            out
        };
        for (nome, mutado) in casos {
            assert_ne!(k, chave_de_captura(&mutado, cam), "campo {nome} não mudou a chave");
        }
        // A Lua só ilumina as nuvens quando está acima do horizonte à noite; de dia a chave não muda.
        let mut noite_com_lua = None;
        for hora in 0..48_u32 {
            let mut s = base.clone();
            s.atmosphere.time_of_day = f64::from(hora) * 0.5;
            let mut meia = s.clone();
            meia.atmosphere.sun.moon_intensity = 0.5;
            if cloud_lighting_for_frame(&s) != cloud_lighting_for_frame(&meia) {
                noite_com_lua = Some((s, meia));
                break;
            }
        }
        let (noite, noite_lua_meia) = noite_com_lua.expect("há ao menos uma hora noturna com a Lua acima do horizonte");
        assert_ne!(chave_de_captura(&noite, cam), chave_de_captura(&noite_lua_meia, cam));
        let mut dia_lua_meia = base;
        dia_lua_meia.atmosphere.sun.moon_intensity = 0.5;
        assert_eq!(k, chave_de_captura(&dia_lua_meia, cam));
    }

    #[test]
    fn chave_de_captura_ignora_o_que_nao_muda_as_nuvens() {
        let base = settings();
        let cam = [0.0, 0.0, 1.7];
        let k = chave_de_captura(&base, cam);
        let mut s = base.clone();
        s.atmosphere.clouds.contrails = 3;
        s.atmosphere.clouds.preset = Some("overcast".to_owned());
        s.atmosphere.clouds.haze = Some(0.9);
        s.atmosphere.clouds.sky_boost = Some(0.8);
        s.atmosphere.sun.sun_size = Some(4.0);
        s.atmosphere.sun.star_brightness = 2.0;
        s.atmosphere.sun.moon_size = 3.0;
        s.atmosphere.exposure.ev = 1.2;
        s.atmosphere.grade.bloom = 0.9;
        s.quality.ai_denoise = Some(false);
        s.quality.temporal_aa = false;
        assert_eq!(k, chave_de_captura(&s, cam), "campo fora das nuvens mudou a chave");
    }

    #[test]
    fn chave_de_captura_mantem_a_camera_na_mesma_celula_de_sombra() {
        let s = settings();
        let base = chave_de_captura(&s, [0.0, 0.0, 1.7]);
        assert_eq!(base, chave_de_captura(&s, [5.0, -8.0, 1.7]), "mexer a câmera na mesma célula não muda a chave");
        assert_ne!(
            base,
            chave_de_captura(&s, [300.0, 0.0, 1.7]),
            "cruzar a célula de 256 m muda o centro do mapa de sombra"
        );
    }

    #[test]
    fn instantaneo_da_previa_entra_so_quando_e_do_mesmo_projeto() {
        let mut s = settings();
        s.atmosphere.time_of_day = 14.0;
        let plan = AtmospherePlan::from_settings(&s, Tier::Capture, true).for_production();
        let lighting = cloud_lighting_for_frame(&s);
        let work = capture_cloud_work(&s, Tier::Capture, None);
        let sem = still_cloud_cache_key(&s, &plan, &lighting, [0.0; 3], None, None, work);
        let mesmo_projeto = CloudPreviewSnapshot {
            project_seconds: project_seconds(&s),
            time_seconds: project_seconds(&s) as f64 + 12.0,
            wind_m: [10.0, 20.0],
        };
        let com = still_cloud_cache_key(&s, &plan, &lighting, [0.0; 3], Some(mesmo_projeto), None, work);
        assert_ne!(sem, com, "o instantâneo do vento exibido muda o relógio/chave");
        let outro_dia = CloudPreviewSnapshot {
            project_seconds: 100.0,
            ..mesmo_projeto
        };
        assert_eq!(sem, still_cloud_cache_key(&s, &plan, &lighting, [0.0; 3], Some(outro_dia), None, work));
    }

    #[test]
    fn planos_da_captura_pulam_mapa_nao_usado_e_sombra_desligada() {
        let base = settings();
        let all = capture_cloud_work(&base, Tier::Capture, None);
        assert_eq!(all, CaptureCloudWork { radiance: true, shadow: true });
        let draft = capture_cloud_work(&base, Tier::Draft, None);
        assert_eq!(
            draft,
            CaptureCloudWork { radiance: false, shadow: true },
            "Draft sem path tracing não usa o mapa direcional"
        );
        let draft_pt = capture_cloud_work(&base, Tier::Draft, Some(true));
        assert_eq!(
            draft_pt,
            CaptureCloudWork { radiance: true, shadow: true },
            "path tracing precisa do mapa direcional"
        );
        let mut sem_sombra = base.clone();
        sem_sombra.shadows.cloud_shadow = false;
        assert_eq!(
            capture_cloud_work(&sem_sombra, Tier::Capture, None),
            CaptureCloudWork { radiance: true, shadow: false }
        );
        let mut sem_nuvens = base;
        sem_nuvens.atmosphere.clouds.density = 0.0;
        assert_eq!(capture_cloud_work(&sem_nuvens, Tier::Capture, None), CaptureCloudWork::NONE);
        let plan = AtmospherePlan::from_settings(&sem_sombra, Tier::Capture, true).for_production();
        assert!(plan.clouds && !plan.cloud_shadow, "cloudShadow=false desliga só o mapa de sombra");
    }
}
