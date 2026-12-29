//! Frame graph mínimo da F1 na ordem canônica de `docs/render/render-frame-graph.json`.
//!
//! Este é o único crate que conhece **todos** os passes (`ARQUITETURA-RUST §2.4` regra 5). A
//! ordem abaixo é literalmente a de `passes[]`; o teste `frame_graph_order` falha se o JSON, o
//! enum ou a execução divergirem. Nenhum nó é removido ou reordenado.
//!
//! Implementação reduzida e declarada (`PLANO-F1` F1.10):
//! - `shadows-csm` — CSM de 4 cascatas + PCSS (F2.4). Executa com `shadows.enabled`; sem sombra
//!   ele declara `NoOp("sombras desligadas")`. O plano vem de `QualityPlan` (prévia ou captura);
//! - `sky-atmosphere` — céu físico GPU (`SkyGpu`, tabelas do Bruneton geradas uma vez) com
//!   nuvens (`CloudsGpu`, cache por direção) e mapa 2D da sombra de nuvem quando
//!   `atmosphere.clouds.density > 0`; o gradiente
//!   analítico + disco solar fica como **fallback** se a geração do céu GPU falhar. A irradiância
//!   média 1×1 vem do céu GPU (mesma interface do `screen.wgsl`); sem ligação, é a transferência
//!   1×1 da F1 (W20a);
//! - `gbuffer-culling` — GBuffer v3 (6 alvos de cor + profundidade; velocidade usa `prev_view_proj`);
//! - `direct-lighting-materials` — PBR direto (GGX + Smith + Schlick, F2.3) com sombra do sol (F2.4);
//! - `ambient-ibl-ssao` — GTAO em meia resolução + bilateral 4×4 + upsample (F2.5, `AoPass`) e luz
//!   hemisférica SH9 do céu modulada por AO e bent normal; sem IBL/GI (E6/E8). Os três passes do AO
//!   rodam dentro deste nó: `PASS_ORDER` e o JSON não ganham entrada nova;
//! - `dof`, `bloom-down`, `bloom-up`, `sharpen` — **no-op quando os settings estão no neutro**; a
//!   W14a liga o bloom (`render_post::bloom`) e a cadeia do grade (`render_post::grade`) sob demanda;
//!   a W76 liga a nitidez adaptativa (`render_post::sharpen`, CAS) no mesmo nó `sharpen`, antes da
//!   grade. Os alvos intermediários (`hdr.bloom`, `hdr.cas`, `hdr.sharp`) só existem quando o
//!   controle correspondente está ligado; `tonemap` executa; `encode` é fora do frame time.
//!   O CAS da W76 só roda com o render na resolução de exibição: com o upscaler temporal ativo
//!   (escala em movimento < 100 %) o RCAS do upscaler já afia, e o CAS fica de fora (afia uma vez).
//!
//! Aliasing declarado: `hdr.direct` e `hdr.ambient` são a mesma alocação com mistura aditiva;
//! `dof` continua alias. Bloom, nitidez e grade têm textura própria, criada só com o controle
//! ligado (`W14a`/`W76`), então o caminho neutro não paga alocação nem passe.

use std::time::Instant;

use render_atmosphere::astronomy::CelestialState;
use render_atmosphere::clouds_cpu::CloudLighting;
use render_atmosphere::gpu_params::AstroUniform;
use render_atmosphere::ibl::{cloud_patch_plan, IblGpu, IblInputs, IblPlan, SkyIblKey, PREFILTER_BASE_SIZE, PREFILTER_FORMAT};
use render_atmosphere::{solar, SkyParams};
use render_core::scene::{SceneHash, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_core::validate::SceneWarning;
use render_core::{Bvh, Camera, Mat4, QualityPlan, Tier, Vec3};
use render_post::bloom::{BloomInputs, BloomOutputs, BloomPass, BloomPlan};
use render_post::dof::{DofInputs, DofOutputs, DofParams, DofPass};
use render_post::exposure_cpu::{auto_exposure_adapting_mode_capped, mode_bias_ev, mode_ev_limit};
use render_post::grade::{GradeInputs, GradeOutputs, GradeParams, GradePass};
use render_post::hdr_accum::StillHdrAccumPass;
use render_post::motion_blur::{MotionBlurInputs, MotionBlurOutputs, MotionBlurParams, MotionBlurPass};
use render_post::params::{
    EXPOSURE_EV_LIMIT, EXPOSURE_FRAME_DT_S, EXPOSURE_INTERIOR_APPLIED_EV_LIMIT, EXPOSURE_NIGHT_EV_LIMIT, EXPOSURE_SETTLE_EV, TAA_CAMERA_JUMP_M,
    TAA_HALTON_SAMPLES,
};
use render_post::sharpen::{SharpenInputs, SharpenOutputs, SharpenParams, SharpenPass};
use render_post::taa_cpu::{jitter_ndc, sample_index, sample_index_progressive};
use render_post::{awb::AwbPass, ExposureParams, ExposurePass, LocalTonemapPass, SvgfPass, TaaParams, TaaPass, ToneParams, TonemapPass};
use render_raster::ddgi::DdgiTraceInputs;
use render_raster::grass::{append_grass_capture_geometry, append_grass_capture_geometry_with_wind, GrassFieldCache, GrassGpuState, GrassPass};
use render_raster::idle_rt::{IdleRtCompile, IdleRtPass, IdleRtPipelines};
use render_raster::instanced::{InstancedDrawList, InstancedRenderer, InstancedWindUniform};
use render_raster::light_shadow_cpu::{light_shadow_filter_radius, light_shadow_samples_for};
use render_raster::params::{
    DDGI_CAPTURE_PASSES, DDGI_MAX_RADIANCE, DDGI_PROBES_CAPTURE, DDGI_RAYS_CAPTURE, DEPTH_CLEAR_REVERSE_Z, FULLSCREEN_TRIANGLE_VERTICES,
    GROUND_MASK_DEPTH_STEPS, GROUND_MASK_ENABLED, GROUND_MASK_TOLERANCE_M, HDR_F16_MAX, LIGHT_NIGHT_BOOST, RT_LIGHT_SHADOW_MAX,
    RT_LIGHT_SHADOW_PENUMBRA_RADIUS_M, RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DEPTH, RT_ORIGIN_OFFSET_PER_DIST, RT_T_MIN_BASE_M, RT_T_MIN_PER_DEPTH,
    SHADOW_PCSS_CAPTURE_BLOCKER_TAPS, SHADOW_PCSS_CAPTURE_FILTER_TAPS, SKY_IRRADIANCE_SIDE, SSR_MAX_RADIANCE,
};
use render_raster::pathtrace::{PathTraceUniform, PathTracerInputs, PathTracerPass};
#[cfg(feature = "native")]
use render_raster::pathtrace_cpu::{
    capture_batch_spp, extract_window_portals, CAPTURE_AA_SUBPIXEL_BATCHES, PATHTRACE_FLAG_HAS_DDGI_CACHE, PATHTRACE_FLAG_HAS_PORTALS,
};
use render_raster::pathtrace_cpu::{
    pathtrace_capture_dispatch_plan, pathtrace_denoise_strength, PtPortal, PATHTRACE_FIREFLY_CLAMP, PATHTRACE_MAX_BOUNCES, PATHTRACE_SUN_ANGULAR_TAN,
};
#[cfg(feature = "native")]
use render_raster::rt::tlas::build_tlas_cpu_with_wind;
use render_raster::rt::tlas::{build_tlas_cpu_cached, build_tlas_cpu_with_dynamic, TlasBlasCache, TlasDynamicState, TlasGpu};
use render_raster::rt::{
    cone_cos_for_light_tan, upload_tri_surfaces, GpuBvh, RtLightShadowInputs, RtLightShadowParams, RtLightShadowPass, RtShadowInputs, RtShadowParams,
    RtShadowPass, WorldTriCache,
};
use render_raster::shadow::ShadowParams;
use render_raster::{
    build_shadow_frame, cull, detect_planar_mirror, has_transparent_draws, light_tan, merge_staggered_shadow_frame, scene_has_reflective_materials,
    srgb_hex_to_linear, staggered_cascade_mask, staggered_cascade_mask_guarded, AlphaPipelines, AoPass, AoRun, EdgesPass, EdgesPrepare, FrameLights,
    FrameTargets, FrameUniforms, GpuContext, GpuError, GpuInfo, MeshUploader, PlanarPass, PlanarRenderParams, RasterPipelines, ShadowFrame, ShadowMap,
    SsrFrameParams, SsrPass, UploadedEntity, FRAME_LIGHTS_CAPACITY, HDR_FORMAT, LDR_FORMAT,
};
use wgpu::util::DeviceExt;

use crate::atmosphere_link::{sky_backend, AtmosphereLink, AtmospherePlan, AtmosphereRun, CloudPreviewSnapshot, SkyTablesKey};
use crate::ddgi_link::{DdgiLink, DdgiSceneLighting};
use crate::gi_plan::{gi_run_plan, shadow_denoise_enabled};
use crate::ground::{ground_plane, GROUND_ENTITY_ID};
use crate::movimento_leve::CortesMovimento;
use crate::orcamento_quadro::Economia;
use crate::perfil_etapas::RegistrarEtapas;
use crate::post_plan::{bloom_plan_for_hdr, dof_params, grade_params, motion_blur_settings, passes_de_pos, sharpen_params};
use crate::repouso::PlanoRepouso;
use crate::rt_bvh_async::AsyncBvhBuilder;
use crate::shadow_denoise_link::ShadowDenoiseLink;
use crate::sky_seen::SkySeenMap;
#[cfg(feature = "native")]
use crate::textures::{texture_roots_from_env, TextureLoader};

/// Ordem canônica de `render-frame-graph.json` (`passes[].id`, F0.23). **Não reordene.**
pub const PASS_ORDER: [&str; 18] = [
    "gbuffer-culling",
    "shadows-csm",
    "shadows-rt",
    "sky-atmosphere",
    "direct-lighting-materials",
    "gi-trace",
    "gi-denoise",
    "ambient-ibl-ssao",
    "alpha-pass",
    "dof",
    "motion-blur",
    "taa",
    "bloom-down",
    "bloom-up",
    "sharpen",
    "exposure",
    "tonemap",
    "encode",
];

/// O que aconteceu com um nó neste frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PassStatus {
    /// Executou trabalho de GPU neste frame.
    Executed,
    /// No-op declarado da F1; o motivo vai no relatório.
    NoOp(&'static str),
    /// Não pertence ao frame time (encode de arquivo).
    OutsideFrame,
}

/// Garante a ligação do céu físico para as tabelas da `sky` (recria quando a chave física muda). Macro (e não método)
/// para dividir os empréstimos dos campos de `FrameGraph` dentro de `render_once`.
macro_rules! ensure_atmosphere_link {
    ($self:ident, $sky:expr) => {{
        let atmosphere_key = SkyTablesKey::from_physics($sky);
        if $self.atmosphere_key != Some(atmosphere_key) {
            if $self.atmosphere.take().is_some() {
                $self.gpu.texture_bytes = $self.gpu.texture_bytes.saturating_sub($self.atmosphere_bytes);
            }
            $self.atmosphere_key = Some(atmosphere_key);
            $self.atmosphere_bytes = 0;
            $self.atmosphere_tried = false;
            $self.ibl_key = None;
        }
        if $self.atmosphere.is_none() && !$self.atmosphere_tried {
            $self.atmosphere_tried = true;
            if let Ok(mut link) =
                AtmosphereLink::new_with_pipeline_cache(&$self.gpu.device, &$self.gpu.queue, $self.width, $self.height, $self.gpu.pipeline_cache())
            {
                if $self.freeze_preview_cloud_clock {
                    link.set_freeze_preview_cloud_clock(true);
                }
                $self.gpu.texture_bytes += link.texture_bytes();
                $self.atmosphere_bytes = link.texture_bytes();
                $self.atmosphere = Some(link);
                $self.generations.note_atmosphere_recreated();
            }
        }
    }};
}

/// Orçamento de sondas/raios por quadro durante o aquecimento da prévia parada (evita picos p95 > 100 ms
/// sem alterar a convergência final nem os tetos de captura).
#[must_use]
const fn preview_stationary_ddgi_budget(light_count: usize) -> (u32, u32) {
    if light_count > 12 {
        (32, 64)
    } else {
        (128, 64)
    }
}

/// Quadros de preparo da captura (still) para o cache das nuvens fechar antes da foto (W32).
/// Uma geração completa gasta 4 passadas de acumulação × 16 quadros (`2048×512` em blocos de 64²,
/// 16 blocos/quadro) = 64 quadros; 96 dá margem à espera de assentamento e a um reinício.
// fonte: ficha W32 (2026-11-26) — 64 quadros de cache + margem de 32.
pub const CAPTURE_CLOUD_PREP_MAX_FRAMES: u32 = 96;

/// Registro de um nó no frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PassRun {
    pub id: &'static str,
    pub status: PassStatus,
}

impl PassRun {
    const fn new(id: &'static str, status: PassStatus) -> Self {
        Self { id, status }
    }
}

/// Opções por quadro para vídeo offline (`begin_video_frame`).
#[derive(Debug, Clone, Copy)]
pub struct VideoFrameOpts {
    pub fast_plan: bool,
    pub warm_resources: bool,
    pub locked_ev: Option<f32>,
    /// Reaproveita o cache de nuvens do quadro anterior quando o Sol e a cena não mudaram.
    pub reuse_clouds: bool,
    /// Reaproveita o cache de luz indireta (DDGI) quando a câmera se moveu pouco.
    pub reuse_ddgi_cache: bool,
    /// Indica que o Sol ou a data mudaram desde o quadro anterior (atualiza DDGI de forma contínua).
    pub dynamic_sun: bool,
    /// Instante de tempo do quadro de vídeo para animação de vento (`None` = cenas sem vegetação/vento estático).
    pub wind_time_sec: Option<f32>,
    /// Duração de um quadro de vídeo em segundos (`1.0 / fps`) para sub-instantes de desfoque de movimento.
    pub wind_frame_dt_sec: f32,
    /// Amostras por quadro do vídeo (usado para subdividir o obturador em `windMotionBlur`).
    pub samples_per_frame: u32,
    /// Relógio contínuo opcional (s) para nuvens em vídeos com salto de datas (Clipe 2).
    pub cloud_time_override_s: Option<f64>,
}

/// Estatísticas do frame (vão para o relatório de benchmark, nunca para o protocolo).
#[derive(Debug, Clone)]
pub struct FrameStats {
    pub width: u32,
    pub height: u32,
    pub adapter: GpuInfo,
    pub draw_calls: u32,
    /// Draw calls do passe de sombra (todas as cascatas, depois do culling de luz).
    pub shadow_draw_calls: u32,
    /// Orçamento de raios de sombra RT do frame (F4.3): `pixels × amostras` do preset. O shader
    /// pula pixels sem profundidade ou sem `n·l > 0`, então o número real é ≤ este limite. Só
    /// contagem: o tempo de GPU do passe não é medido (sem timestamp queries no caminho de prévia).
    pub shadow_rt_rays: u64,
    pub culled: usize,
    pub vertices: u64,
    pub skipped_binary: usize,
    pub skipped_meshless: usize,
    pub upload_bytes: u64,
    /// `ground.mode = project` sem terreno na cena: o plano de fallback foi usado (F2.8).
    pub terrain_missing: bool,
    /// Passe de AO (F2.5): sempre executado; resolução e direções vêm de `QualityPlan.ao`.
    pub ao: AoRun,
    /// Sub-passos da atmosfera (W20a): céu GPU ou fallback, nuvens e névoa (NoOp com densidade 0).
    pub atmosphere: AtmosphereRun,
    /// `taa` (F4.5) executou neste frame (preset com AA temporal e `temporalAA` ligado).
    pub taa: bool,
    /// Amostras acumuladas: 1 na prévia; `CAPTURE_JITTER_SAMPLES` no still.
    pub samples: u32,
    pub working_set_mib: u64,
    pub within_target: bool,
    pub within_limit: bool,
    pub cpu_ms: f64,
    pub oidn_ms: Option<f64>,
    pub passes: Vec<PassRun>,
    /// EV efetivo do frame, registrado no still (`exposureEv`, `D-EXPOSICAO-STILL`). `None` na prévia.
    pub exposure_ev: Option<f64>,
    /// A cena ainda tem trabalho para convergir neste frame (W32): cache de nuvens incompleto ou
    /// em espera de assentamento, auto-exposição a mais de `EXPOSURE_SETTLE_EV` do alvo, ou
    /// histórico temporal (TAA/denoise) nos primeiros quadros após um reset. `false` = pode parar.
    pub settling: bool,
    /// Avisos de textura novos neste frame (slot que caiu para o fator). Vazio se tudo carregou.
    pub texture_warnings: Vec<SceneWarning>,
}

/// Função pura do `FrameStats::settling`: há trabalho pendente se as nuvens ainda convergem, se a
/// auto-exposição está adaptando ou se o histórico temporal ainda aquece.
#[must_use]
pub const fn frame_settling(clouds: bool, exposure: bool, temporal_warmup: u32) -> bool {
    clouds || exposure || temporal_warmup > 0
}

/// `ToneParams` do tonemap da captura: EV congelado quando a exposição é automática, senão o EV dos settings.
/// O tonemap final e o tonemap rápido dos blocos ao vivo usam a MESMA função (exposição e cor idênticas).
fn capture_tone_params_with_sky(settings: &RenderSettings, frozen_ev: Option<f32>, pre_exp_stops: f32, night_look_strength: f32) -> ToneParams {
    let auto_exposure = settings.atmosphere.exposure.effective_mode().is_auto();
    let tone = match frozen_ev {
        Some(ev) if auto_exposure => ToneParams::from_settings(settings).with_exposure_ev(ev),
        _ => ToneParams::from_settings(settings).with_exposure_ev(settings.atmosphere.exposure.ev as f32 + pre_exp_stops),
    };
    tone.with_night_look(false, night_look_strength)
}

/// Teto de radiância por amostra dos raios da captura, relativo à exposição do quadro.
#[cfg(feature = "native")]
fn capture_firefly_clamp(settings: &RenderSettings, frozen_ev: Option<f32>, frame_sky: &FrameSkyState) -> f32 {
    let exposure = capture_tone_params_with_sky(settings, frozen_ev, frame_sky.pre_exp_stops, frame_sky.night_look_strength)
        .exposure
        .max(0.05);
    ((PATHTRACE_FIREFLY_CLAMP * 2.0) / exposure).clamp(PATHTRACE_FIREFLY_CLAMP * 2.0, HDR_F16_MAX)
}

/// Estado completo de céu, astronomia, luz direcional (Sol ou Lua), nuvens e pré-exposição noturna do quadro.
struct FrameSkyState {
    /// Parâmetros físicos de iluminação de cena (direção solar ou lunar para sombras, IBL, direto e DDGI; escalado por `S_scene`).
    light_sky: SkyParams,
    /// Parâmetros passados ao `SkyGpu` (direção sempre solar real; a Lua entra via `astro`).
    atm_sky: SkyParams,
    astro: AstroUniform,
    cloud_lighting: CloudLighting,
    pre_exp_stops: f32,
    pre_exp_scale: f32,
    sky_display_pre_exp: f32,
    daylight: f32,
    solar_obscuration: f32,
    night_ev_limit: f32,
    night_ev_cap: Option<f32>,
    night_look_strength: f32,
    sunset_k: f32,
    sunset_local_tonemap: f32,
    highlight_compress: f32,
    warm_wb: f32,
    light_night_boost: f32,
    auto_ev_bias: f32,
    has_lamps: bool,
    ibl_dir: [f32; 3],
}

fn settings_with_scene_wind<'a>(
    scene: &SceneSnapshot,
    settings: &'a RenderSettings,
    wind_cfg: &render_core::WindParams,
    wind_dir: [f32; 2],
) -> std::borrow::Cow<'a, RenderSettings> {
    if !scene.overrides.contains_key("__hestia_wind") || !wind_cfg.enabled {
        return std::borrow::Cow::Borrowed(settings);
    }
    let mut s = settings.clone();
    s.atmosphere.wind.strength = f64::from(render_core::wind::kmh_to_cloud_wind_strength(wind_cfg.speed_kmh));
    s.atmosphere.wind.direction = f64::from(wind_dir[1].atan2(wind_dir[0]).to_degrees().rem_euclid(360.0));
    std::borrow::Cow::Owned(s)
}

fn night_ramp_for_sun_elev(sun_elev_deg: f32) -> f32 {
    let t = ((-sun_elev_deg - 1.0) / 11.0).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn compute_frame_sky(settings: &RenderSettings, scene_lights: &[render_core::scene::SceneLight]) -> FrameSkyState {
    let celestial = CelestialState::from_settings(settings);
    let mut atm_sky = SkyParams::from_settings(settings);
    atm_sky.sun_direction = celestial.sun.dir_world;
    let solar_obsc = celestial.eclipse.solar_obscuration as f32;
    if solar_obsc > 0.001 {
        let unc = (1.0 - solar_obsc).clamp(0.0005, 1.0);
        let sky_unc = unc.max(0.002);
        for c in &mut atm_sky.sun_color {
            *c *= unc;
        }
        for v in atm_sky.zenith.iter_mut().chain(atm_sky.horizon.iter_mut()).chain(atm_sky.irradiance.iter_mut()) {
            *v *= sky_unc;
        }
    }
    let mut light_sky = atm_sky;
    let sun_elev_deg = celestial.sun.elevation_apparent_rad.to_degrees() as f32;
    let moon_elev_deg = celestial.moon.elevation_apparent_rad.to_degrees() as f32;
    let sun_cfg = &settings.atmosphere.sun;
    let moon_i = (sun_cfg.moon_intensity as f32).max(0.0) * settings.sun_intensity();
    let sky_scale = settings.sky_intensity();
    let daylight = solar::ramp(celestial.sun.elevation_apparent_rad as f32, -8.0, 4.0);
    let night_ramp = night_ramp_for_sun_elev(sun_elev_deg);
    let moon_up = ((moon_elev_deg + 0.3) / 1.0).clamp(0.0, 1.0);
    let sun_gone = ((-sun_elev_deg - 0.8) / 1.7).clamp(0.0, 1.0);
    // Alinha o decaimento do crepúsculo à rampa noturna (referência independente de luminárias)
    // para evitar vale escuro entre o fim do sol e a entrada do céu noturno.
    let ref_pre = (9.85 * night_ramp).exp2();
    let twi_keep = ((1.0 - night_ramp).powf(0.35) / ref_pre).clamp(0.0, 1.0);
    let twi_gone = 1.0 - twi_keep;
    let e_moon = celestial.moon.illuminance_lux as f32 * moon_i;
    let moon_dir_active = sun_elev_deg < -0.8 && moon_elev_deg > -0.3 && e_moon > 0.0;
    if sun_elev_deg < -0.8 {
        let solar_fade = (1.0 - 2.0 * sun_gone).max(0.0);
        let moon_gain = if moon_dir_active {
            ((2.0 * sun_gone - 1.0).max(0.0) * moon_up).clamp(0.0, 1.0)
        } else {
            0.0
        };
        if moon_dir_active && sun_gone >= 0.5 {
            light_sky.sun_direction = celestial.moon.dir_world;
        }
        let direct_base = (e_moon / std::f32::consts::PI) * crate::atmosphere_link::SKY_RADIANCE_TO_WORKING * moon_gain;
        let hor_warm = (1.0 - (moon_elev_deg / 10.0).clamp(0.0, 1.0)).powi(2);
        let umb = celestial.eclipse.lunar_umbral_magnitude.clamp(0.0, 1.0) as f32;
        let base_tint = [1.00 + 0.42 * hor_warm, 0.99 - 0.20 * hor_warm, 0.98 - 0.60 * hor_warm];
        let ecl_tint = [1.45, 0.25, 0.04];
        let moon_sky_r = if moon_dir_active {
            (e_moon / 98_000.0).max(0.0) * sky_scale * moon_up
        } else {
            0.0
        };
        let airglow_z = [1.05e-4_f32 * sky_scale, 1.15e-4 * sky_scale, 1.26e-4 * sky_scale];
        let airglow_h = [1.20e-4_f32 * sky_scale, 1.32e-4 * sky_scale, 1.45e-4 * sky_scale];
        let z_base = [0.48 * moon_sky_r, 0.50 * moon_sky_r, 0.54 * moon_sky_r];
        let h_base = [0.78 * moon_sky_r, 0.79 * moon_sky_r, 0.82 * moon_sky_r];
        for c in 0..3 {
            let t = base_tint[c] + (ecl_tint[c] - base_tint[c]) * umb;
            light_sky.sun_color[c] = if moon_dir_active && sun_gone >= 0.5 {
                direct_base * t
            } else {
                light_sky.sun_color[c] * solar_fade
            };
            let night_z = z_base[c] + airglow_z[c];
            let night_h = h_base[c] + airglow_h[c];
            light_sky.zenith[c] = light_sky.zenith[c] * (1.0 - twi_gone) + night_z * twi_gone;
            light_sky.horizon[c] = light_sky.horizon[c] * (1.0 - twi_gone) + night_h * twi_gone;
            light_sky.irradiance[c] = light_sky.horizon[c] * 0.65 + light_sky.zenith[c] * 0.35;
        }
    }
    let astro = AstroUniform::from_celestial(&celestial, sun_cfg.moon_size, sun_cfg.moon_intensity, sun_cfg.star_brightness)
        .with_sun_size(sun_cfg.effective_sun_size());
    let cloud_lighting = crate::atmosphere_link::cloud_lighting_from_celestial(settings, &celestial);

    let artificial_scale = settings.artificial_light_scale();
    let max_light = scene_lights.iter().map(|l| l.intensity).fold(0.0_f32, f32::max) * artificial_scale;
    let max_source = max_light.max(settings.lamp_brightness().max(0.0));
    let max_safe_stops = if max_source > 15.0 {
        (60_000.0 / max_source).log2().clamp(0.0, 12.0)
    } else {
        12.0
    };
    let pre_exp_stops = max_safe_stops * night_ramp;
    let pre_exp_scale = pre_exp_stops.exp2();
    if pre_exp_scale != 1.0 {
        for c in &mut light_sky.sun_color {
            *c *= pre_exp_scale;
        }
        for v in light_sky
            .zenith
            .iter_mut()
            .chain(light_sky.horizon.iter_mut())
            .chain(light_sky.irradiance.iter_mut())
        {
            *v *= pre_exp_scale;
        }
    }

    let has_lamps = !scene_lights.is_empty() && artificial_scale > 0.0;
    let expo_mode = settings.atmosphere.exposure.effective_mode();
    let night_ev_limit = if night_ramp <= 0.0 {
        exposure_ev_limit_for(expo_mode, daylight)
    } else {
        let base = exposure_ev_limit_for(expo_mode, daylight);
        base + (16.0 - base) * night_ramp
    };
    let dusk_cap_t = ((6.0 - sun_elev_deg) / 7.5).clamp(0.0, 1.0);
    let dusk_cap_s = dusk_cap_t * dusk_cap_t * (3.0 - 2.0 * dusk_cap_t);
    let night_ev_cap = if dusk_cap_s > 0.0 {
        // Mantém o mesmo teto suave do crepúsculo à noite, evitando clarear após o anoitecer.
        let target_cap = 1.65_f32;
        let start_cap = exposure_ev_limit_for(expo_mode, daylight).max(target_cap);
        Some(start_cap + (target_cap - start_cap) * dusk_cap_s)
    } else if solar_obsc > 0.92 {
        // Totalidade solar: evita que a auto-exposição em telefoto clareie o fundo para cinza claro.
        Some(0.8)
    } else {
        None
    };
    // Sem luminárias, a grade noturna opcional pode azular paisagens noturnas; com luminárias, preserva a cor real das fontes.
    let night_look_strength = if !has_lamps && settings.atmosphere.grade.effective_night_look() && night_ramp > 0.0 {
        let ecl_preserve = (1.0 - celestial.eclipse.lunar_umbral_magnitude.clamp(0.0, 1.0) as f32 * 0.92).max(0.08);
        0.85 * night_ramp * ecl_preserve
    } else {
        0.0
    };
    let sun_z = atm_sky.sun_direction[2];
    let sunset_k = ((sun_z + 0.02) / 0.04).clamp(0.0, 1.0) * (1.0 - ((sun_z - 0.05) / 0.15).clamp(0.0, 1.0));
    let sunset_local_tonemap = 0.24 * sunset_k;
    let lamp_hl = if has_lamps && night_ramp > 0.0 { 0.95 * night_ramp } else { 0.0 };
    let day_k = ((daylight - 0.25) / 0.75).clamp(0.0, 1.0);
    let day_hl = 0.90 * day_k;
    let highlight_compress = lamp_hl.max(0.72 * sunset_k).max(day_hl);
    let warm_wb = if has_lamps && night_ramp > 0.0 && settings.atmosphere.grade.color_temperature_strength <= 1e-4 {
        0.85 * night_ramp
    } else {
        0.0
    };
    let dusk_light_factor = (1.0 - daylight).max(1.8 * sunset_k);
    // O reforço crepuscular só compensa quando `pre_exp_scale` ainda é baixo (pôr do sol);
    // à noite, `pre_exp_scale` já eleva as luminárias no buffer HDR — nunca empilhar os dois.
    let raw_dusk_scale = 1.0 + dusk_light_factor * (LIGHT_NIGHT_BOOST - 1.0);
    let light_night_boost = (raw_dusk_scale / pre_exp_scale.max(1.0) - 1.0).max(0.0);
    // Em `exposure.wgsl`, `ev_alvo = ... + bias` ⇒ bias negativo escurece a imagem, positivo clareia.
    let day_ev_bias = -0.70 * day_k.max(sunset_k);
    // Contém estouro nas paredes próximas sob luminárias sem desligar o bias no amanhecer/pôr do sol.
    let night_lamp_ev_bias = if has_lamps {
        -0.55 * night_ramp * ((night_ramp - 0.15) / 0.35).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let auto_ev_bias = day_ev_bias + night_lamp_ev_bias;
    // O céu exibido usa sempre a mesma escala física de pré-exposição, com ou sem luminárias.
    let sky_display_pre_exp = pre_exp_scale;
    let ibl_dir = light_sky.sun_direction;

    FrameSkyState {
        light_sky,
        atm_sky,
        astro,
        cloud_lighting,
        pre_exp_stops,
        pre_exp_scale,
        sky_display_pre_exp,
        daylight,
        solar_obscuration: solar_obsc,
        night_ev_limit,
        night_ev_cap,
        night_look_strength,
        sunset_k,
        sunset_local_tonemap,
        highlight_compress,
        warm_wb,
        light_night_boost,
        auto_ev_bias,
        has_lamps,
        ibl_dir,
    }
}

fn write_sky_irradiance_1x1(queue: &wgpu::Queue, texture: &wgpu::Texture, irradiance: [f32; 3]) {
    let irradiance_texel = [irradiance[0], irradiance[1], irradiance[2], 1.0];
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        bytemuck::cast_slice(&irradiance_texel),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4 * 4),
            rows_per_image: Some(1),
        },
        wgpu::Extent3d {
            width: SKY_IRRADIANCE_SIDE,
            height: SKY_IRRADIANCE_SIDE,
            depth_or_array_layers: 1,
        },
    );
}

/// Limite de EV-alvo do frame: interpola do teto noturno ao diurno e, no modo interior, aplica o
/// teto menor da ficha W52 (`EXPOSURE_INTERIOR_EV_LIMIT`).
fn exposure_ev_limit_for(mode: render_core::settings::ExposureMode, daylight: f32) -> f32 {
    let base = EXPOSURE_NIGHT_EV_LIMIT + (EXPOSURE_EV_LIMIT - EXPOSURE_NIGHT_EV_LIMIT) * daylight;
    mode_ev_limit(mode, base)
}

/// Elevação de dia (rampa 0–1) a partir da qual um interior fechado recebe o tratamento de céu e o
/// teto de EV de interior (ficha W66). Abaixo disto a cena é crepúsculo/noite e fica como estava.
// fonte: ficha W66 (2026-11-27) — `daylight` já interpola do teto noturno ao diurno; 0,5 separa dia de noite.
const INTERIOR_DAYLIGHT_MIN: f32 = 0.5;

/// Teto de clareamento do EV aplicado num interior fechado de dia; `0` desliga (ficha W66).
#[must_use]
fn exposure_ev_cap_for(interior_day: bool) -> f32 {
    if interior_day {
        EXPOSURE_INTERIOR_APPLIED_EV_LIMIT
    } else {
        0.0
    }
}

/// W65: EV que a captura congela no primeiro quadro. O EV do pedido vence; sem ele, vale o último
/// EV da prévia (captura no mesmo grafo). Valores não finitos são ignorados e, no modo manual, não
/// há EV a congelar (o uniform do tonemap já leva o EV dos settings).
fn capture_frozen_ev(mode: render_core::settings::ExposureMode, requested: Option<f32>, preview: Option<f32>) -> Option<f32> {
    if !mode.is_auto() {
        return None;
    }
    requested.filter(|ev| ev.is_finite()).or_else(|| preview.filter(|ev| ev.is_finite()))
}

/// W65: EV a usar na próxima amostra da captura. O congelado vence; só sem ele o EV medido no
/// quadro entra (primeira amostra de uma captura sem prévia). Valor não finito nunca é congelado.
fn next_capture_ev(frozen: Option<f32>, measured: Option<f32>) -> Option<f32> {
    frozen.filter(|ev| ev.is_finite()).or_else(|| measured.filter(|ev| ev.is_finite()))
}

/// Destaque de material para um quadro da prévia: ids base e opacidades já calculadas no tempo.
#[derive(Debug, Clone, PartialEq)]
pub struct HighlightFrame {
    pub ids: std::collections::HashSet<String>,
    pub fill_alpha: f32,
    pub outline_alpha: f32,
}

/// Frame renderizado: LDR RGBA8 (sRGB codificado pelo tonemap desde a W36) + estatísticas.
/// `encode` não acontece aqui.
#[derive(Debug, Clone)]
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
    pub stats: FrameStats,
}

/// W75: etapa da preparação do still que ainda não produz amostra. O job publica a fração dentro
/// da faixa `preparing` antes de entrar em `rendering`; a ordem é a de [`PASS_ORDER`] de fato.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CapturePrepStage {
    /// Criação do grafo e compilação dos pipelines (quando não há grafo pré-aquecido).
    Pipelines,
    /// Convergência do cache por direção das nuvens (`prepare_capture_clouds`).
    Clouds,
    /// Volume DDGI: quadro inicial + passadas de captura (`prepare_capture_gi`).
    IndirectLight,
}

impl CapturePrepStage {
    /// Nome estável no fio (`render.job.progress.stage`); desconhecido é preservado pelo front.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pipelines => "pipelines",
            Self::Clouds => "clouds",
            Self::IndirectLight => "gi",
        }
    }
}

/// Guarda compartilhada de cancelamento e prazo para o preparo de nuvens e DDGI na captura.
struct CapturePrepGuard<'a> {
    cancel: &'a dyn Fn() -> bool,
    deadline_at: Option<Instant>,
}

impl CapturePrepGuard<'_> {
    fn check(&self) -> Result<(), FrameError> {
        if (self.cancel)() {
            return Err(FrameError::Cancelled);
        }
        if self.deadline_at.is_some_and(|at| Instant::now() >= at) {
            return Err(FrameError::Timeout);
        }
        Ok(())
    }
}

/// Frequência de relato das fases de preparação: um evento a cada `N` quadros/passos evita
/// inundar o fio em 60 Hz e mantém a barra andando (`PROTOCOLO §3.10`, ≤ 10 Hz aproximado).
// spec: ficha W75 (2026-11-28) — 8 quadros de nuvem e 4 despachos do DDGI por evento.
pub const CAPTURE_PREP_CLOUD_REPORT_EVERY: u32 = 8;
// spec: ficha W75 (2026-11-28) — 4 despachos do DDGI por evento de progresso.
pub const CAPTURE_PREP_GI_REPORT_EVERY: u32 = 4;

/// Estado da acumulação do still (W35a): plano de captura, EV congelado e índice da próxima
/// amostra. A soma/média fica no job ([`crate::job`]) para o laço ser testável sem GPU.
pub struct CaptureAccumulation {
    plan: QualityPlan,
    frozen_ev: Option<f32>,
    samples: u32,
}

impl CaptureAccumulation {
    /// Continua a acumulação de `samples` amostras já feitas no repouso (o jitter avança dali).
    #[must_use]
    pub const fn seeded(mut self, samples: u32) -> Self {
        self.samples = samples;
        self
    }

    #[must_use]
    pub const fn samples(&self) -> u32 {
        self.samples
    }

    #[must_use]
    pub const fn frozen_ev(&self) -> Option<f32> {
        self.frozen_ev
    }
}

impl Frame {
    /// Constrói um `Frame` mínimo quando todas as amostras já vieram prontas de uma semente de repouso.
    #[must_use]
    pub fn from_accumulated(width: u32, height: u32, pixels: Vec<u8>, adapter: Option<GpuInfo>) -> Self {
        Self {
            width,
            height,
            pixels,
            stats: FrameStats {
                width,
                height,
                adapter: adapter.unwrap_or_else(|| GpuInfo {
                    name: "seed".to_owned(),
                    backend: "vulkan".to_owned(),
                    device_type: "gpu".to_owned(),
                    driver: String::new(),
                    driver_info: String::new(),
                    is_software: false,
                }),
                draw_calls: 0,
                shadow_draw_calls: 0,
                shadow_rt_rays: 0,
                culled: 0,
                vertices: 0,
                skipped_binary: 0,
                skipped_meshless: 0,
                upload_bytes: 0,
                terrain_missing: false,
                ao: AoRun {
                    executed: false,
                    half_resolution: false,
                    directions: 0,
                    steps: 0,
                    width: 0,
                    height: 0,
                },
                atmosphere: AtmosphereRun {
                    backend: sky_backend(true),
                    clouds: PassStatus::NoOp("seed"),
                    fog: PassStatus::NoOp("seed"),
                    steps: crate::atmosphere_link::AtmosphereSteps {
                        cloud: 0,
                        cloud_light: 0,
                        fog: 0,
                    },
                },
                taa: true,
                samples: 1,
                working_set_mib: 0,
                within_target: true,
                within_limit: true,
                cpu_ms: 0.0,
                oidn_ms: None,
                passes: Vec::new(),
                exposure_ev: None,
                settling: false,
                texture_warnings: Vec::new(),
            },
        }
    }
}

#[cfg(test)]
impl Frame {
    /// Frame sintético para os testes de acumulação (sem GPU).
    pub fn test(width: u32, height: u32, pixels: Vec<u8>) -> Self {
        Self {
            width,
            height,
            pixels,
            stats: FrameStats {
                width,
                height,
                adapter: GpuInfo {
                    name: "teste".to_owned(),
                    backend: "vulkan".to_owned(),
                    device_type: "cpu".to_owned(),
                    driver: String::new(),
                    driver_info: String::new(),
                    is_software: true,
                },
                draw_calls: 0,
                shadow_draw_calls: 0,
                shadow_rt_rays: 0,
                culled: 0,
                vertices: 0,
                skipped_binary: 0,
                skipped_meshless: 0,
                upload_bytes: 0,
                terrain_missing: false,
                ao: AoRun {
                    executed: true,
                    half_resolution: true,
                    directions: 1,
                    steps: 1,
                    width,
                    height,
                },
                atmosphere: AtmosphereRun {
                    backend: sky_backend(false),
                    clouds: PassStatus::NoOp("teste"),
                    fog: PassStatus::NoOp("teste"),
                    steps: crate::atmosphere_link::AtmosphereSteps {
                        cloud: 0,
                        cloud_light: 0,
                        fog: 0,
                    },
                },
                taa: false,
                samples: 1,
                working_set_mib: 0,
                within_target: true,
                within_limit: true,
                cpu_ms: 0.0,
                oidn_ms: None,
                passes: Vec::new(),
                exposure_ev: None,
                settling: false,
                texture_warnings: Vec::new(),
            },
        }
    }
}

/// Como a exposição automática trata o frame (F2.6b) junto do jitter/TAA (F4.5).
#[derive(Debug, Clone, Copy, PartialEq)]
enum ExposureFrame {
    /// Prévia: a adaptação usa o histórico entre frames.
    Preview,
    /// Still: mede o EV no primeiro quadro (`None`) e o reutiliza nos seguintes (`Some`).
    Still { frozen_ev: Option<f32> },
}

/// Opções de um frame: jitter/TAA (F4.5) e exposição (F2.6b).
#[derive(Debug, Clone, Copy, PartialEq)]
struct FrameOptions {
    /// Índice 1-based de Halton do jitter (`None`: sem jitter).
    sample: Option<u32>,
    /// Liga o passe `taa` e a leitura do histórico.
    taa_on: bool,
    /// Prévia (adaptação com histórico) ou still (EV do primeiro quadro congelado).
    exposure: ExposureFrame,
    /// Índice temporal da sombra RT (0 = cone determinístico). Prévia com TAA: contador do quadro, para o
    /// histórico acumular a penumbra; prévia sem TAA: 1 (dither fixo no espaço); still: índice da amostra + 1.
    rt_frame: u32,
    /// Como o `ldr` volta para a CPU (W33c): `Sync` no still e nos exemplos de orçamento, `Async` na
    /// prévia (anel de 2–3 buffers, publica o quadro N−1) e `None` no preparo da captura.
    readback: Readback,
    /// Captura still com volume DDGI já convergido: congela o passo de atualização durante as amostras.
    gi_capture_freeze: bool,
    /// Prazo opcional do job still (`render.still.deadlineMs`); verificado entre tiles do path tracing.
    deadline_at: Option<Instant>,
}

/// Modo de leitura do `ldr.linear` de um frame (W33c).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Readback {
    /// Nada é lido (quadros de preparo do still, W32).
    None,
    /// Espera o frame terminar e copia os pixels (captura determinística e exemplos).
    Sync,
    /// Submete a cópia para o anel e devolve os pixels de um quadro **anterior** (prévia fluida).
    Async,
    /// 0.2.8: a prévia nativa escreve `ldr.linear` na textura da superfície (passe `present`) e
    /// não copia pixels para a CPU; só as 16 B da auto-exposição voltam, pelo anel de exposição.
    Present,
    /// F6: sem cópia de pixels nem superfície (bancos sem tela), mantendo só os 16 B de exposição.
    ExposureOnly,
}

/// Quantos buffers mantêm a leitura assíncrona da prévia (W33c).
// fonte: ficha W33c (2026-11-26) — anel de 3 buffers: dois em voo + um para publicar sem bloquear.
const PREVIEW_READBACK_BUFFERS: usize = 3;

/// Estado de um buffer do anel de leitura da prévia.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RingSlot {
    /// Nenhum quadro usa o buffer.
    Free,
    /// Cópia submetida ao `queue`; o `map_async` ainda não chamou de volta.
    Pending(u64),
    /// Mapeado e pronto para consumo.
    Ready(u64),
}

/// Quadro agendado no anel: índice do buffer e número de sequência (crescente, sem lacunas).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RingFrame {
    pub slot: usize,
    pub seq: u64,
}

/// Agendador **puro** do anel de leitura (W33c), testável sem GPU: garante que a publicação
/// nunca sai de ordem, que um buffer livre nunca espera e que o quadro velho é descartado quando
/// um mais novo fica pronto.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadbackRing {
    slots: Vec<RingSlot>,
    next_seq: u64,
    last_published: Option<u64>,
    dropped: u64,
}

impl ReadbackRing {
    /// # Panics
    /// Se `capacity < 2`: a prévia precisa de pelo menos um quadro em voo e um para publicar.
    #[must_use]
    pub fn new(capacity: usize) -> Self {
        assert!(capacity >= 2, "o anel de leitura da prévia precisa de 2+ buffers");
        Self {
            slots: vec![RingSlot::Free; capacity],
            next_seq: 0,
            last_published: None,
            dropped: 0,
        }
    }

    #[must_use]
    pub fn capacity(&self) -> usize {
        self.slots.len()
    }

    /// Sequência do próximo quadro reservado.
    #[must_use]
    pub const fn proxima_seq(&self) -> u64 {
        self.next_seq
    }

    /// Reserva um buffer livre. `None` significa que **todos** estão ocupados: só então o
    /// chamador pode bloquear, no quadro mais antigo (W33c).
    pub fn try_acquire(&mut self) -> Option<RingFrame> {
        let slot = self.slots.iter().position(|state| *state == RingSlot::Free)?;
        let seq = self.next_seq;
        self.next_seq = self.next_seq.wrapping_add(1);
        self.slots[slot] = RingSlot::Pending(seq);
        Some(RingFrame { slot, seq })
    }

    /// Quadro em voo mais antigo (o que o chamador espera quando não há buffer livre).
    #[must_use]
    pub fn pending_oldest(&self) -> Option<RingFrame> {
        self.slots
            .iter()
            .enumerate()
            .filter_map(|(slot, state)| match state {
                RingSlot::Pending(seq) => Some(RingFrame { slot, seq: *seq }),
                _ => None,
            })
            .min_by_key(|frame| frame.seq)
    }

    /// Marca o quadro como pronto depois do `map_async`. Devolve `false` se o quadro não estava em
    /// voo (slot/sequência trocados), o que evita publicar um mapeamento velho por engano.
    pub fn complete(&mut self, frame: RingFrame) -> bool {
        match self.slots.get(frame.slot).copied() {
            Some(RingSlot::Pending(seq)) if seq == frame.seq => {
                self.slots[frame.slot] = RingSlot::Ready(seq);
                true
            }
            _ => false,
        }
    }

    /// Quadro em voo naquele slot (`None` se o slot não estiver pendente).
    #[must_use]
    pub fn pending_slot(&self, slot: usize) -> Option<RingFrame> {
        match self.slots.get(slot).copied() {
            Some(RingSlot::Pending(seq)) => Some(RingFrame { slot, seq }),
            _ => None,
        }
    }

    /// Entrega o quadro pronto **mais novo** e libera os mais velhos, que são descartados (latest
    /// wins: um quadro de resolução/pose antiga não atrasa a prévia). Devolve também os slots
    /// descartados para o chamador desmapear os buffers.
    pub fn take_latest_ready(&mut self) -> Option<(RingFrame, Vec<usize>)> {
        let latest = self
            .slots
            .iter()
            .enumerate()
            .filter_map(|(slot, state)| match state {
                RingSlot::Ready(seq) if Some(*seq) > self.last_published => Some(RingFrame { slot, seq: *seq }),
                _ => None,
            })
            .max_by_key(|frame| frame.seq)?;
        let mut dropped = Vec::new();
        for (slot, state) in self.slots.iter_mut().enumerate() {
            if slot != latest.slot && matches!(*state, RingSlot::Ready(_)) {
                *state = RingSlot::Free;
                self.dropped = self.dropped.saturating_add(1);
                dropped.push(slot);
            }
        }
        self.last_published = Some(latest.seq);
        Some((latest, dropped))
    }

    /// Entrega o quadro pronto **mais antigo** (FIFO) ainda não publicado, preservando continuidade
    /// em órbitas contínuas quando o anel satura. Não descarta os outros slots prontos.
    pub fn take_oldest_ready(&mut self) -> Option<RingFrame> {
        let oldest = self
            .slots
            .iter()
            .enumerate()
            .filter_map(|(slot, state)| match state {
                RingSlot::Ready(seq) if Some(*seq) > self.last_published => Some(RingFrame { slot, seq: *seq }),
                _ => None,
            })
            .min_by_key(|frame| frame.seq)?;
        self.last_published = Some(oldest.seq);
        Some(oldest)
    }

    /// Libera o buffer depois de consumido (ou descartado).
    pub fn release(&mut self, slot: usize) {
        if let Some(state) = self.slots.get_mut(slot) {
            *state = RingSlot::Free;
        }
    }

    /// Descarta um quadro pronto sem publicação (resolução antiga, mapa com erro).
    pub fn discard(&mut self, slot: usize) {
        if let Some(state) = self.slots.get_mut(slot) {
            if matches!(*state, RingSlot::Ready(_)) {
                self.dropped = self.dropped.saturating_add(1);
            }
            *state = RingSlot::Free;
        }
    }

    /// Libera de uma vez todos os quadros prontos (backlog de uma GPU mais lenta que o laço) e
    /// devolve os slots para o chamador desmapear. Não mexe em `last_published`.
    pub fn discard_ready_all(&mut self) -> Vec<usize> {
        let mut slots = Vec::new();
        for (slot, state) in self.slots.iter_mut().enumerate() {
            if matches!(*state, RingSlot::Ready(_)) {
                *state = RingSlot::Free;
                self.dropped = self.dropped.saturating_add(1);
                slots.push(slot);
            }
        }
        slots
    }

    #[must_use]
    pub fn last_published(&self) -> Option<u64> {
        self.last_published
    }

    #[must_use]
    pub fn dropped(&self) -> u64 {
        self.dropped
    }

    /// Limpa o anel (buffers recriados no `resize`); a numeração continua de onde parou.
    pub fn reset(&mut self) {
        for state in &mut self.slots {
            *state = RingSlot::Free;
        }
    }
}

/// Contadores de geração dos recursos do grafo (W33c): separa o que independe do tamanho da tela
/// (atmosfera, IBL e exposição automática) do que é recriado no `resize` (alvos de tela).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResourceGenerations {
    /// G-buffer, HDR/LDR, TAA, pós e GI: mudam a cada `resize`.
    pub screen: u32,
    /// Ligação da atmosfera (tabelas do céu, ruído e cache de nuvens): só muda ao recriá-la.
    pub atmosphere: u32,
    /// IBL (pré-filtro 128² e LUT de BRDF): independente da tela.
    pub ibl: u32,
    /// Exposição automática (histórico/EV): independente da tela.
    pub exposure: u32,
}

impl ResourceGenerations {
    /// Gerações da criação inicial do grafo: alvos, IBL e exposição já existem; a atmosfera é
    /// criada sob demanda no primeiro quadro com céu GPU (geração 0 até lá).
    #[must_use]
    pub const fn start() -> Self {
        Self {
            screen: 1,
            atmosphere: 0,
            ibl: 1,
            exposure: 1,
        }
    }

    /// O `resize` recria só os alvos de tela; atmosfera, IBL e exposição mantêm a geração.
    pub fn note_screen_resize(&mut self) {
        self.screen = self.screen.saturating_add(1);
    }

    /// A ligação da atmosfera foi recriada (mudança física das tabelas), não um resize.
    pub fn note_atmosphere_recreated(&mut self) {
        self.atmosphere = self.atmosphere.saturating_add(1);
    }
}

/// Falha de um frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FrameError {
    Gpu(String),
    InvalidCamera(String),
    EmptyFrame,
    /// Still cancelado entre amostras jitteradas (`render.cancel` do job, F1.11).
    Cancelled,
    /// Still sem terminal dentro do `deadlineMs` (inclui "até eu parar" sem clique).
    Timeout,
}

impl std::fmt::Display for FrameError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Gpu(message) => write!(f, "gpu: {message}"),
            Self::InvalidCamera(message) => write!(f, "câmera inválida: {message}"),
            Self::EmptyFrame => write!(f, "frame sem pixels"),
            Self::Cancelled => write!(f, "frame cancelado"),
            Self::Timeout => write!(f, "captura excedeu o prazo"),
        }
    }
}

impl std::error::Error for FrameError {}

impl From<GpuError> for FrameError {
    fn from(error: GpuError) -> Self {
        Self::Gpu(error.to_string())
    }
}

/// Amostra da auto-exposição pronta para o sinal de convergência (W33c).
#[derive(Debug, Clone, Copy, PartialEq)]
struct ExposureSample {
    ev: f32,
    log2_mean: Option<f32>,
}

/// Quadro da leitura assíncrona da prévia, já fora da GPU.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadbackFrame {
    /// Sequência do anel de prévia (permite casar a submissão com a chegada no orçamento W60).
    pub seq: u64,
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

type MapReceiver = std::sync::mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>;

/// Anel de leitura assíncrona da prévia (W33c): os pixels do `ldr` e as 16 B da auto-exposição
/// viajam em buffers próprios, mapeados sem bloquear o caminho da prévia. A captura continua
/// síncrona e determinística pelo buffer de [`FrameGraph::readback`].
struct PreviewReadback {
    ring: ReadbackRing,
    buffers: Vec<wgpu::Buffer>,
    bytes_per_buffer: u64,
    /// Dimensões da cópia de cada slot (a prévia troca 0,5↔1,0 sem recriar o anel).
    sizes: Vec<(u32, u32)>,
    receivers: Vec<Option<MapReceiver>>,
    exposure_ring: ReadbackRing,
    exposure_buffers: Vec<wgpu::Buffer>,
    exposure_receivers: Vec<Option<MapReceiver>>,
    exposure_last: Option<ExposureSample>,
    /// Quadros já lidos da GPU quando o anel saturou em `submit`, entregues em ordem FIFO em `poll_ready`
    /// para evitar saltos `dseq = 3` em órbitas contínuas sem atrasar quadros isolados/edições.
    pending_delivered: std::collections::VecDeque<ReadbackFrame>,
    /// Quando `true`, descarta quadros prontos mais velhos (mais novo vence) em vez de empilhar FIFO.
    latest_wins_readback: bool,
}

impl PreviewReadback {
    fn new(device: &wgpu::Device, width: u32, height: u32) -> Self {
        let bytes = readback_bytes(width, height);
        Self {
            ring: ReadbackRing::new(PREVIEW_READBACK_BUFFERS),
            buffers: (0..PREVIEW_READBACK_BUFFERS)
                .map(|_| create_readback_sized(device, bytes, "hestia.preview.readback"))
                .collect(),
            bytes_per_buffer: bytes,
            sizes: vec![(width, height); PREVIEW_READBACK_BUFFERS],
            receivers: (0..PREVIEW_READBACK_BUFFERS).map(|_| None).collect(),
            exposure_ring: ReadbackRing::new(PREVIEW_READBACK_BUFFERS),
            exposure_buffers: (0..PREVIEW_READBACK_BUFFERS)
                .map(|_| create_readback_sized(device, 16, "hestia.preview.exposure"))
                .collect(),
            exposure_receivers: (0..PREVIEW_READBACK_BUFFERS).map(|_| None).collect(),
            exposure_last: None,
            pending_delivered: std::collections::VecDeque::new(),
            latest_wins_readback: false,
        }
    }

    fn buffer_bytes(&self) -> u64 {
        self.bytes_per_buffer * PREVIEW_READBACK_BUFFERS as u64 + 16 * PREVIEW_READBACK_BUFFERS as u64
    }

    /// Garante espaço para a resolução pedida. O anel é alocado no maior tamanho já visto (a
    /// prévia adaptativa só encolhe), então 0,5↔1,0 **não** recria buffers nem interrompe a leitura.
    fn ensure_capacity(&mut self, device: &wgpu::Device, width: u32, height: u32) {
        let required = readback_bytes(width, height);
        if required <= self.bytes_per_buffer {
            return;
        }
        self.drain(device);
        self.buffers = (0..PREVIEW_READBACK_BUFFERS)
            .map(|_| create_readback_sized(device, required, "hestia.preview.readback"))
            .collect();
        self.bytes_per_buffer = required;
        self.sizes = vec![(width, height); PREVIEW_READBACK_BUFFERS];
        self.exposure_buffers = (0..PREVIEW_READBACK_BUFFERS)
            .map(|_| create_readback_sized(device, 16, "hestia.preview.exposure"))
            .collect();
    }

    /// Espera e desmapeia tudo (só no crescimento do alvo; a captura não usa o anel).
    fn drain(&mut self, device: &wgpu::Device) {
        if self.ring.pending_oldest().is_some() || self.exposure_ring.pending_oldest().is_some() {
            let _ = device.poll(wgpu::PollType::wait_indefinitely());
        }
        for (slot, receiver) in self.receivers.iter_mut().enumerate() {
            if let Some(receiver) = receiver.take() {
                let _ = receiver.recv();
                self.buffers[slot].unmap();
            }
        }
        for slot in self.ring.discard_ready_all() {
            self.buffers[slot].unmap();
        }
        self.ring.reset();
        for (slot, receiver) in self.exposure_receivers.iter_mut().enumerate() {
            if let Some(receiver) = receiver.take() {
                let _ = receiver.recv();
                self.exposure_buffers[slot].unmap();
            }
        }
        for slot in self.exposure_ring.discard_ready_all() {
            self.exposure_buffers[slot].unmap();
        }
        self.exposure_ring.reset();
        self.pending_delivered.clear();
    }

    /// Consulta o device sem bloquear e marca como prontos os mapeamentos concluídos. A exposição
    /// mais nova atualiza o sinal de convergência; o `ldr` fica no anel para [`Self::poll_ready`].
    fn poll(&mut self, device: &wgpu::Device) -> Result<(), FrameError> {
        device.poll(wgpu::PollType::Poll).map_err(|error| FrameError::Gpu(error.to_string()))?;
        for slot in 0..self.receivers.len() {
            let Some(receiver) = self.receivers[slot].take() else {
                continue;
            };
            match receiver.try_recv() {
                Ok(Ok(())) => {
                    if let Some(frame) = self.ring.pending_slot(slot) {
                        self.ring.complete(frame);
                    }
                }
                Ok(Err(error)) => {
                    self.ring.discard(slot);
                    return Err(FrameError::Gpu(error.to_string()));
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => self.receivers[slot] = Some(receiver),
                Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                    self.ring.discard(slot);
                }
            }
        }
        for slot in 0..self.exposure_receivers.len() {
            let Some(receiver) = self.exposure_receivers[slot].take() else {
                continue;
            };
            match receiver.try_recv() {
                Ok(Ok(())) => {
                    if let Some(frame) = self.exposure_ring.pending_slot(slot) {
                        self.exposure_ring.complete(frame);
                    }
                }
                Ok(Err(_)) | Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                    self.exposure_ring.discard(slot);
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => self.exposure_receivers[slot] = Some(receiver),
            }
        }
        if let Some((frame, dropped)) = self.exposure_ring.take_latest_ready() {
            for slot in dropped {
                self.exposure_buffers[slot].unmap();
            }
            let result = self.exposure_buffers[frame.slot].slice(..).get_mapped_range();
            match result {
                Ok(data) => {
                    if data.len() >= 16 {
                        let words: [f32; 4] = bytemuck::pod_read_unaligned(&data[..16]);
                        self.exposure_last = Some(ExposureSample {
                            ev: words[1],
                            log2_mean: (words[3] > 0.0).then_some(words[2]),
                        });
                    }
                    drop(data);
                    self.exposure_buffers[frame.slot].unmap();
                    self.exposure_ring.release(frame.slot);
                }
                Err(error) => {
                    self.exposure_buffers[frame.slot].unmap();
                    self.exposure_ring.discard(frame.slot);
                    return Err(FrameError::Gpu(error.to_string()));
                }
            }
        }
        Ok(())
    }

    /// Entrega o próximo quadro `ldr` pronto. Com `latest_wins_readback` ligado entrega sempre o
    /// mais novo e descarta qualquer quadro antigo; desligado mantém a ordem FIFO anterior.
    fn poll_ready(&mut self, device: &wgpu::Device) -> Result<Option<ReadbackFrame>, FrameError> {
        if self.latest_wins_readback {
            let mut ultimo_pendente: Option<ReadbackFrame> = None;
            while let Some(frame) = self.pending_delivered.pop_front() {
                ultimo_pendente = Some(frame);
            }
            self.poll(device)?;
            let Some((frame, dropped)) = self.ring.take_latest_ready() else {
                return Ok(ultimo_pendente);
            };
            for slot in dropped {
                self.buffers[slot].unmap();
            }
            let (width, height) = self.sizes[frame.slot];
            return match copy_rows(&self.buffers[frame.slot], width, height) {
                Ok(pixels) => {
                    self.buffers[frame.slot].unmap();
                    self.ring.release(frame.slot);
                    Ok(Some(ReadbackFrame {
                        seq: frame.seq,
                        width,
                        height,
                        pixels,
                    }))
                }
                Err(error) => {
                    self.buffers[frame.slot].unmap();
                    self.ring.discard(frame.slot);
                    Err(error)
                }
            };
        }
        if let Some(frame) = self.pending_delivered.pop_front() {
            return Ok(Some(frame));
        }
        self.poll(device)?;
        let Some(frame) = self.ring.take_oldest_ready() else {
            return Ok(None);
        };
        let (width, height) = self.sizes[frame.slot];
        match copy_rows(&self.buffers[frame.slot], width, height) {
            Ok(pixels) => {
                self.buffers[frame.slot].unmap();
                self.ring.release(frame.slot);
                Ok(Some(ReadbackFrame {
                    seq: frame.seq,
                    width,
                    height,
                    pixels,
                }))
            }
            Err(error) => {
                self.buffers[frame.slot].unmap();
                self.ring.discard(frame.slot);
                Err(error)
            }
        }
    }

    fn copy_and_queue_ready(&mut self, frame: RingFrame) -> Result<(), FrameError> {
        let (width, height) = self.sizes[frame.slot];
        let copied = copy_rows(&self.buffers[frame.slot], width, height);
        self.buffers[frame.slot].unmap();
        match copied {
            Ok(pixels) => {
                self.ring.release(frame.slot);
                self.pending_delivered.push_back(ReadbackFrame {
                    seq: frame.seq,
                    width,
                    height,
                    pixels,
                });
                Ok(())
            }
            Err(error) => {
                self.ring.discard(frame.slot);
                Err(error)
            }
        }
    }

    fn acquire_ldr_preserving_fifo(&mut self, device: &wgpu::Device) -> Result<RingFrame, FrameError> {
        loop {
            if let Some(frame) = self.ring.try_acquire() {
                return Ok(frame);
            }
            self.poll(device)?;
            if let Some(ready) = self.ring.take_oldest_ready() {
                self.copy_and_queue_ready(ready)?;
                continue;
            }
            if let Some(frame) = self.ring.pending_oldest() {
                let _ = device.poll(wgpu::PollType::wait_indefinitely());
                if let Some(receiver) = self.receivers[frame.slot].take() {
                    let _ = receiver.recv();
                }
                if self.ring.complete(frame) {
                    if let Some(ready) = self.ring.take_oldest_ready() {
                        self.copy_and_queue_ready(ready)?;
                    } else {
                        self.buffers[frame.slot].unmap();
                        self.ring.discard(frame.slot);
                    }
                } else {
                    self.buffers[frame.slot].unmap();
                    self.ring.discard(frame.slot);
                }
            } else {
                for slot in self.ring.discard_ready_all() {
                    self.buffers[slot].unmap();
                }
            }
        }
    }

    fn exposure_readback(&self) -> Option<ExposureSample> {
        self.exposure_last
    }

    /// Só a auto-exposição (16 B): a prévia nativa não copia pixels para a CPU.
    fn submit_exposure_only(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, exposure: Option<&wgpu::Buffer>) -> Result<(), FrameError> {
        let Some(buffer) = exposure else {
            return Ok(());
        };
        let slot = acquire_blocking(&mut self.exposure_ring, device, &self.exposure_buffers, &mut self.exposure_receivers);
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.preview.exposure"),
        });
        encoder.copy_buffer_to_buffer(buffer, 0, &self.exposure_buffers[slot.slot], 0, 16);
        queue.submit(Some(encoder.finish()));
        map_async(&self.exposure_buffers[slot.slot], 16, &mut self.exposure_receivers[slot.slot]);
        Ok(())
    }

    /// Submete a cópia do `ldr` (e das 16 B da exposição, quando ligada) para um buffer livre.
    /// Só bloqueia quando os três buffers estão ocupados (W33c); nesse caso descarta o mais velho.
    fn submit(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        texture: &wgpu::Texture,
        width: u32,
        height: u32,
        exposure: Option<&wgpu::Buffer>,
    ) -> Result<(), FrameError> {
        let ldr = if self.latest_wins_readback {
            acquire_blocking(&mut self.ring, device, &self.buffers, &mut self.receivers)
        } else {
            self.acquire_ldr_preserving_fifo(device)?
        };
        self.sizes[ldr.slot] = (width, height);
        let exposure_slot = exposure.map(|_| acquire_blocking(&mut self.exposure_ring, device, &self.exposure_buffers, &mut self.exposure_receivers));
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.preview.readback"),
        });
        let padded = padded_bytes_per_row(width);
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &self.buffers[ldr.slot],
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded),
                    rows_per_image: Some(height),
                },
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        if let (Some(buffer), Some(slot)) = (exposure, exposure_slot) {
            encoder.copy_buffer_to_buffer(buffer, 0, &self.exposure_buffers[slot.slot], 0, 16);
        }
        queue.submit(Some(encoder.finish()));

        let size = u64::from(padded) * u64::from(height);
        map_async(&self.buffers[ldr.slot], size, &mut self.receivers[ldr.slot]);
        if let Some(slot) = exposure_slot {
            map_async(&self.exposure_buffers[slot.slot], 16, &mut self.exposure_receivers[slot.slot]);
        }
        Ok(())
    }
}

/// Reserva um slot; quando o anel está cheio, espera o quadro mais antigo e o descarta (o novo
/// quadro sempre vence). Nunca espera com buffer livre.
fn acquire_blocking(ring: &mut ReadbackRing, device: &wgpu::Device, buffers: &[wgpu::Buffer], receivers: &mut [Option<MapReceiver>]) -> RingFrame {
    loop {
        if let Some(frame) = ring.try_acquire() {
            return frame;
        }
        if let Some(frame) = ring.pending_oldest() {
            let _ = device.poll(wgpu::PollType::wait_indefinitely());
            if let Some(receiver) = receivers[frame.slot].take() {
                let _ = receiver.recv();
            }
            buffers[frame.slot].unmap();
            let _ = ring.complete(frame);
            ring.discard(frame.slot);
        } else {
            for slot in ring.discard_ready_all() {
                buffers[slot].unmap();
            }
        }
    }
}

fn map_async(buffer: &wgpu::Buffer, size: u64, slot: &mut Option<MapReceiver>) {
    let (sender, receiver) = std::sync::mpsc::channel();
    buffer.slice(0..size).map_async(wgpu::MapMode::Read, move |result| {
        let _ = sender.send(result);
    });
    *slot = Some(receiver);
}

/// Copia as linhas do buffer mapeado sem o preenchimento de alinhamento do `wgpu`.
fn copy_rows(buffer: &wgpu::Buffer, width: u32, height: u32) -> Result<Vec<u8>, FrameError> {
    let padded = padded_bytes_per_row(width);
    let size = u64::from(padded) * u64::from(height);
    let data = buffer.slice(0..size).get_mapped_range().map_err(|error| FrameError::Gpu(error.to_string()))?;
    let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
    for row in 0..height as usize {
        let start = row * padded as usize;
        pixels.extend_from_slice(&data[start..start + width as usize * 4]);
    }
    if pixels.is_empty() {
        return Err(FrameError::EmptyFrame);
    }
    Ok(pixels)
}

fn materials_table_fold(materials: &[render_raster::material::MaterialEntry]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    for entry in materials {
        for &b in bytemuck::bytes_of(&entry.gpu) {
            h = (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
        h = (h ^ u64::from(entry.transparent)).wrapping_mul(0x0000_0100_0000_01b3);
        h = (h ^ u64::from(entry.double_sided)).wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

/// O que, além da cena marcada pelo chamador, entra na assinatura do envio à placa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ChaveCenaIgual {
    marca: u64,
    longe: u32,
    luzes: u32,
    lampadas: u64,
    envio: u64,
}

/// Grafo persistente: device, alvos, pipelines, cache de malhas e readback.
pub struct FrameGraph {
    gpu: GpuContext,
    targets: FrameTargets,
    pipelines: RasterPipelines,
    alpha: AlphaPipelines,
    uploader: MeshUploader,
    frame_uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    texture_bind: wgpu::BindGroup,
    /// W69: chanfro de arestas; roda depois do GBuffer e escreve a normal curvada que a iluminação
    /// lê no grupo 1 binding 8. Desligado, o binding aponta para a própria `gbuffer.normalRough` e o
    /// compute não roda: imagem e custo idênticos ao caminho sem o efeito.
    edges: EdgesPass,
    /// Estado atual do grupo 1 binding 8: `true` = normal curvada do [`EdgesPass`]; `false` = normal
    /// do GBuffer. Só muda ao ligar/desligar o efeito (recria o bind group uma vez).
    edges_bound: bool,
    /// Destaque de material (conta-gotas): máscara + composição sobre o `ldr`, só na prévia.
    highlight_pass: render_raster::highlight::HighlightPass,
    /// Destaque ativo para o próximo quadro da prévia (`None` = desligado, custo zero).
    highlight: Option<HighlightFrame>,
    /// `shadow.csm` (F2.4); recriado só quando resolução ou cascatas mudam.
    shadow: ShadowMap,
    /// Luzes artificiais do `fs_direct` (W16a): grupo 3, contagem + storage de pontual/spot e área.
    lights: FrameLights,
    /// Chave de cache e pacote IES ativo na GPU (G-luminarias).
    ies_cache_key: Option<u64>,
    ies_pack: render_raster::ies_lights::IesPack,
    /// Cache de geometria e materiais de lâmpadas visíveis (G-luminarias).
    lamp_cache_key: u64,
    lamp_entities: Vec<render_core::scene::SceneEntity>,
    lamp_materials: Vec<render_core::scene::SceneMaterial>,
    tonemap: TonemapPass,
    tonemap_uniform_bind: wgpu::BindGroup,
    /// Tonemap local HDR em ¼ de resolução (`G-foto`).
    local_tonemap: LocalTonemapPass,
    /// Balanço de branco automático gray-world (`G-foto`).
    awb: AwbPass,
    awb_has_result: bool,
    /// Auto-exposição (F2.6b): histograma e solução; o multiplicador vai para o uniform do tonemap.
    exposure: ExposurePass,
    exposure_texture_bind: wgpu::BindGroup,
    readback: wgpu::Buffer,
    /// Anel de leitura assíncrona da prévia (W33c); a captura usa o buffer síncrono acima.
    preview_readback: PreviewReadback,
    /// Apresentação na superfície nativa (0.2.8); `None` no grafo headless (captura, testes).
    present: Option<crate::present::PresentState>,
    /// Contadores de geração dos recursos (W33c): o `resize` só muda `screen`.
    generations: ResourceGenerations,
    width: u32,
    height: u32,
    display_width: u32,
    display_height: u32,
    /// `view_proj` do frame anterior (velocidade do GBuffer v2); `None` antes do primeiro frame.
    prev_view_proj: Option<Mat4>,
    /// GTAO, filtro, upsample e SH9 do céu (F2.5).
    ao: AoPass,
    /// Passe `shadows-rt` (F4.3): máscara de visibilidade por raio em resolução cheia.
    rt: RtShadowPass,
    /// W19a: sombra das luzes pontual/spot por raio, dentro do mesmo nó `shadows-rt`.
    light_shadow: RtLightShadowPass,
    /// BVH da cena para o `shadows-rt`; reconstruído só quando a geometria de mundo muda.
    rt_scene: Option<RtScene>,
    /// Cache incremental de triângulos/superfícies opacos por entidade.
    world_cache: WorldTriCache,
    /// Construtor assíncrono do BVH em segundo plano na prévia ao vivo (`Readback::Async`).
    rt_async: AsyncBvhBuilder,
    /// Quantas vezes o BVH do `shadows-rt` foi construído (depuração e teste de cache).
    rt_builds: u32,
    /// TAA próprio (F4.5): pipeline, uniform e dois históricos em ping-pong.
    taa: TaaPass,
    /// `false` depois de um frame sem TAA, de resize ou de corte: o próximo frame não lê histórico.
    taa_valid: bool,
    /// O TAA está ligado na cor de um nó de pós (`hdr.dof`/`hdr.mb`); desligar restaura `hdr`.
    taa_custom_input: bool,
    /// Hash da cena do último frame (corte de cena reinicia o histórico).
    taa_scene: Option<SceneHash>,
    /// Fold dos materiais ativos em `upload.materials` para detectar edição ao vivo (`scene.materials.update`).
    last_materials_fold: Option<u64>,
    /// Posição da câmera do último frame (salto maior que `TAA_CAMERA_JUMP_M` reinicia o histórico).
    taa_camera: Option<Vec3>,
    /// Índice de jitter do próximo frame de prévia com TAA (cicla em `TAA_HALTON_SAMPLES`).
    jitter_frame: u32,
    /// Quadros de aquecimento restantes do histórico temporal (TAA/denoise) desde o último reset
    /// (W32). Conta o frame atual: `TAA_HALTON_SAMPLES` no frame do reset e decrementa até 0.
    taa_warmup: u32,
    /// `view_proj` sem jitter do frame anterior (reprojeção do céu no TAA).
    prev_unjittered_vp: Option<Mat4>,
    /// Jitter (NDC) do frame anterior, junto de `prev_view_proj` (que já leva o jitter).
    prev_jitter: Option<[f32; 2]>,
    /// Bytes das texturas da cena (F2.2b): carrega, confere o hash e registra no `uploader`.
    #[cfg(feature = "native")]
    textures: TextureLoader,
    /// Cache e passes GPU de mapas 360 equiretangulares HDR (.hdr / .exr).
    hdri: crate::hdri_env::HdriRuntime,
    /// Pós ligados sob demanda (W14a): bloom-down/up e grade. Vazio no caso neutro.
    post: PostPasses,
    /// Atmosfera física (W20a): céu GPU, nuvens e névoa; `None` = gradiente analítico.
    atmosphere: Option<AtmosphereLink>,
    /// Já tentou criar a ligação (falhou ou não); evita retentar todo frame.
    atmosphere_tried: bool,
    /// Bytes da ligação já somados em `gpu.texture_bytes` (nuvens/névoa crescem sob demanda).
    atmosphere_bytes: u64,
    /// Chave física das tabelas do céu; se mudar, a ligação é recriada (a hora não muda a chave).
    atmosphere_key: Option<SkyTablesKey>,
    /// Sol na tela do último quadro/captura (`sun_screen_fx`): alimenta os efeitos de lente dependentes do ângulo.
    lens_sun: Option<([f32; 2], f32)>,
    /// Registrador de tempo por etapa das capturas que rodam neste grafo (sem custo na prévia:
    /// só grava nas chamadas de captura/vídeo).
    perfil: RegistrarEtapas,
    /// Instantâneo opcional de tempo/vento das nuvens da prévia fixado para captura still (W31 item 1).
    capture_cloud_snapshot: Option<CloudPreviewSnapshot>,
    /// W65: EV da exposição automática que a prévia estava aplicando no instante do clique. Vira o
    /// `frozen_ev` da captura, como o instantâneo das nuvens (W31); `None` mantém a medição da 1ª amostra.
    capture_exposure_ev: Option<f32>,
    /// W65: último EV que a **prévia** aplicou neste grafo (auto-exposição já adaptada). Base do
    /// `frozen_ev` quando a captura roda no mesmo grafo (exemplo `cena_still`).
    preview_exposure_ev: Option<f32>,
    /// Volume DDGI em espaço de mundo sobre BVH GPU (W37), criado sob demanda pelo preset; `None` = desligado.
    ddgi: Option<DdgiLink>,
    /// Tentativa de criação do DDGI que já falhou neste dispositivo (evita retentar todo frame).
    ddgi_failed: bool,
    /// Sobrescrita de depuração/medição do GI (`Some(true/false)` força ligar/desligar nos testes).
    gi_override: Option<bool>,
    /// Denoise da máscara de sombra RT (F4.4), criado só quando o nó `shadows-rt` executa.
    shadow_denoise: Option<ShadowDenoiseLink>,
    /// Tentativa de criação do denoise da sombra que já falhou (mesmo tamanho).
    shadow_denoise_failed: Option<(u32, u32)>,
    /// Denoiser espaço-temporal estilo SVGF (G-denoise) sobre sombras suaves e GI antes do SSR.
    svgf: SvgfPass,
    denoise_override: Option<bool>,
    /// W21: IBL do céu (pré-filtro + LUT) e a captura octaédrica 128² que o alimenta.
    ibl: IblGpu,
    ibl_capture_view: wgpu::TextureView,
    /// Mantém a textura viva (o view sozinho não é dono do recurso).
    _ibl_capture: wgpu::Texture,
    /// Chave do céu do último pré-filtro; `None` força recalcular no próximo frame com IBL ligado.
    ibl_key: Option<SkyIblKey>,
    /// A LUT de BRDF 64² não depende do sol e é gerada uma única vez por vida do grafo.
    ibl_brdf_ready: bool,
    /// Céu exibido (com nuvens) visto por vidros e espelhos, comum à prévia e à captura.
    sky_seen: SkySeenMap,
    /// Indireta por raio da prévia parada (criada no primeiro repouso; `None` = só DDGI + SSR).
    idle_rt: Option<IdleRtPass>,
    /// Pipelines do repouso compilando fora da linha do quadro / prontos para o próximo repouso.
    idle_rt_compile: Option<IdleRtCompile>,
    idle_rt_pipelines: Option<IdleRtPipelines>,
    /// Tamanho em que o passe não coube no dispositivo (não tenta de novo a cada quadro).
    idle_rt_failed: Option<(u32, u32)>,
    idle_rt_enabled: bool,
    /// BVH completo (com vidro e água, o mesmo da captura) para a indireta no repouso, com a chave do BVH opaco
    /// que o originou. O BVH opaco segue para sombras e sondas.
    idle_scene: Option<(u64, RtScene)>,
    idle_scene_async: AsyncBvhBuilder,
    idle_scene_glass: bool,
    /// Direção do sol usada no último pré-filtro do IBL (histerese angular na prévia).
    ibl_sun: Option<[f32; 3]>,
    ibl_last_sun: Option<[f32; 3]>,
    ibl_stable_frames: u32,
    /// W54: geração das nuvens já composta no pré-filtro (`None` = pré-filtro sem nuvens).
    ibl_cloud_generation: Option<u64>,
    /// W54: próximo bloco de [`cloud_patch_plan`] da atualização amortizada.
    ibl_cloud_patch: u32,
    /// Reflexos da cena (W51): SSR hierárquico e reflexo planar de espelho sob demanda.
    ssr: SsrPass,
    /// W58: raios de sol volumétricos (CSM na marcha do raio de visão).
    volumetric: render_raster::volumetric::VolumetricPass,
    volumetric_frame: u32,
    ssr_bytes: u64,
    ssr_override: Option<bool>,
    ssr_frame: u32,
    planar: Option<PlanarPass>,
    planar_bytes: u64,
    /// Orçamento W60 do quadro de prévia (nível 0..3); a captura força [`Economia::CHEIO`].
    economia: Economia,
    /// Etapas dispensadas enquanto a câmera anda (`crate::movimento_leve`).
    cortes_movimento: CortesMovimento,
    /// Número que o chamador só troca quando a cena ou os ajustes mudam (`None`: conferir a cena a cada quadro).
    cena_marca: Option<u64>,
    /// Assinaturas do último quadro, reaproveitadas enquanto a chave barata (marca e escalas de luz) for a mesma.
    assinatura_guardada: Option<(ChaveCenaIgual, crate::dirty_scene::SceneUploadSignature, u64)>,
    /// Marca e BVH em que a geometria dos raios já foi conferida.
    raios_conferidos: Option<(u64, u64, bool)>,
    /// Ficha G-repouso: plano do estágio estacionário para o quadro de prévia corrente.
    repouso: PlanoRepouso,
    /// F6b (FP-30): orçamento efetivo da máquina na prévia (captura still nunca lê isto).
    preview_orcamento_nivel: Option<render_core::niveis::OrcamentoNivel>,
    /// Ficha render-estabilidade item 3: teto automático do lado das texturas vindo do orçamento
    /// de memória (mip) quando a cena não cabe na estimativa da GPU.
    memoria_texture_max_side: Option<u32>,
    /// Ficha render-estabilidade item 2: pasta temporária do job para checkpoint dos blocos já
    /// traçados; `None` = sem checkpoint (execução avulsa/bench).
    capture_checkpoint_dir: Option<std::path::PathBuf>,
    /// F6b (FP-31): nitidez RCAS do FSR 1 em stops quando aplicável na apresentação.
    last_fsr1_rcas_stops: Option<f32>,
    /// EV da exposição automática congelado durante a acumulação em repouso para não oscilar brilho.
    idle_frozen_ev: Option<f32>,
    /// Quando `true` no vídeo com sol dinâmico, roda o passe de medição de exposição sem alterar o tonemap atual.
    measure_exposure_with_frozen: bool,
    /// Sobrescrita opcional do multiplicador de distância de troca LOD da vegetação (usada em validação/bench).
    veg_lod_dist_scale_override: Option<f32>,
    /// Chave da última CSM rasterizada; permite pular draws das cascatas quando tudo está parado.
    shadow_cache_key: Option<ShadowCacheKey>,
    /// F6b: estado da última CSM em movimento para escalonar cascatas distantes (1..N) mantendo a 0 viva.
    last_shadow_frame: Option<(ShadowMotionKey, ShadowFrame)>,
    /// Contador de quadros de vídeo com vento ativo para alternar cascatas distantes da CSM.
    wind_shadow_frame: u64,
    /// Estágio 4 (`use_capture_plan`) já travou o DDGI convergido sem misturar amostras antigas.
    idle_ddgi_frozen: bool,
    /// O último quadro deixou o volume de luz do interior por fechar.
    luz_interior_pendente: bool,
    /// Chave da última geometria comparada com a do BVH em uso.
    mudanca_vista: u64,
    /// F6: índice de amostra em que o DDGI convergiu e travou durante o refino atual.
    idle_ddgi_lock_frame: Option<u32>,
    /// F6: máscara `shadow.rt` já contém amostra válida da pose estática corrente (reuso ímpar).
    idle_rt_valid: bool,
    /// F6: mapa de oclusão (`ao`) já válido para reuso em quadros ímpares sob `economia_refino >= 2`.
    idle_ao_valid: bool,
    /// Traceador de caminhos GPU progressivo para o estágio 5 de repouso e capturas (`G-pathtrace`).
    path_tracer: Option<PathTracerPass>,
    path_tracer_failed: bool,
    path_tracer_override: Option<bool>,
    path_tracer_state_key: Option<u64>,
    pt_spp_override: Option<u32>,
    /// Acumulador HDR linear sob demanda para capturar `N` amostras rasterizadas antes do OIDN.
    still_hdr_accum: Option<StillHdrAccumPass>,
    /// Estado da última amostra de captura still para decidir pós-cadeia no OIDN.
    still_last_pt_ready: bool,
    /// Névoa/raios de sol do último quadro de captura traçado: a Pass 0 a descreve e os blocos a aplicam.
    capture_fog: Option<CaptureFog>,
    last_interior_day: bool,
    /// Câmera dentro de um volume fechado no último quadro (de dia ou de noite): concentra as sondas ao redor dela.
    last_enclosed: bool,
    last_enclosure_sky_vis: f32,
    last_depth_ab: [f32; 2],
    last_pre_exp_stops: f32,
    last_night_look_strength: f32,
    last_sunset_k: f32,
    last_sunset_local_tonemap: f32,
    last_highlight_compress: f32,
    last_warm_wb: f32,
    last_has_lamps: bool,
    last_daylight: f32,
    last_sun_up: bool,
    /// Desenho GPU instanciado de vegetação/trepadeiras com seleção LOD por distância.
    instanced: InstancedRenderer,
    /// Passe procedural de gramado 3D aplicado em materiais habilitados.
    grass: GrassPass,
    grass_cache: Option<GrassFieldCache>,
    grass_source_key: Option<u64>,
    grass_state: Option<GrassGpuState>,
    /// TLAS/BLAS + atlas de máscaras alpha para vegetação no RT e path tracing.
    tlas: Option<TlasGpu>,
    /// BLASes da vegetação reaproveitados quando o TLAS é refeito por uma edição.
    tlas_blas_cache: TlasBlasCache,
    tlas_key: Option<(SceneHash, u64)>,
    /// Estado dinâmico (banco de 8 poses) para atualização in-place do TLAS em vídeo.
    tlas_dynamic: Option<TlasDynamicState>,
    tlas_dynamic_built: bool,
    /// Estado de tempo de vento do quadro de vídeo atual `(t_base_s, frame_dt_s, spp)`.
    video_wind_time: Option<(f32, f32, u32)>,
    /// Relógio do vento para vegetação e gramado (congelado no repouso e na captura still).
    wind_time_s: f32,
    prev_wind_time_s: f32,
    last_wind_instant: Option<Instant>,
    /// Congela o relógio de nuvens na prévia (usado apenas por benchmarks determinísticos).
    freeze_preview_cloud_clock: bool,
    /// Cache incremental de upload de cena e `MaterialSet` para evitar realocações por quadro.
    cached_upload_sig: Option<crate::dirty_scene::SceneUploadSignature>,
    cached_upload: Option<CachedUpload>,
    /// Cache incremental BLAS (por `mesh.hash`) + TLAS das entidades estáticas (Bloco 1).
    scene_tlas: render_raster::rt::SceneTlasCache,
    /// Últimas caixas de mudança de geometria calculadas em O(alteradas) para DDGI (`caixas_mudanca`).
    last_partial_bounds: [Option<crate::caixas_mudanca::Caixa>; 2],
    /// Cache conservador de oclusão total do céu `(scene_hash, camera_pos_cm, occluded)`.
    sky_occlusion_cache: Option<(SceneHash, [i32; 3], bool)>,
}

/// Upload da cena, `MaterialSet`, assinatura dos materiais, caixa estática e assinatura das texturas.
type CachedUpload = (
    std::sync::Arc<render_raster::SceneUpload>,
    std::sync::Arc<render_raster::pipeline::MaterialSet>,
    u64,
    Option<[f32; 6]>,
    u64,
);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ShadowMotionKey {
    scene_hash_len: usize,
    scene_hash_fold: u64,
    ground_enabled: bool,
    cascades: u32,
    resolution: u32,
    aspect_bits: u32,
    sun_bits: [u32; 3],
    transparent_fold: u64,
}

impl ShadowMotionKey {
    fn from_cache_key(key: &ShadowCacheKey) -> Self {
        Self {
            scene_hash_len: key.scene_hash_len,
            scene_hash_fold: key.scene_hash_fold,
            ground_enabled: key.ground_enabled,
            cascades: key.cascades,
            resolution: key.resolution,
            aspect_bits: key.aspect_bits,
            sun_bits: key.sun_bits,
            transparent_fold: key.transparent_fold,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ShadowCacheKey {
    scene_hash_len: usize,
    scene_hash_fold: u64,
    ground_enabled: bool,
    cascades: u32,
    resolution: u32,
    aspect_bits: u32,
    sun_bits: [u32; 3],
    cam_pos: [u32; 3],
    cam_target: [u32; 3],
    cam_up: [u32; 3],
    cam_lens: [u32; 3],
    transparent_fold: u64,
}

impl ShadowCacheKey {
    fn from_frame(
        scene_hash: &SceneHash,
        ground_enabled: bool,
        shadow_plan: &render_core::ShadowPlan,
        aspect: f32,
        sun_direction: [f32; 3],
        camera: &Camera,
        transparent: &[bool],
    ) -> Self {
        let mut scene_fold = 0xcbf2_9ce4_8422_2325_u64;
        for byte in scene_hash.value.as_bytes() {
            scene_fold = (scene_fold ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3);
        }
        let mut trans_fold = 0xcbf2_9ce4_8422_2325_u64;
        for &flag in transparent {
            trans_fold = (trans_fold ^ u64::from(u8::from(flag))).wrapping_mul(0x100_0000_01b3);
        }
        Self {
            scene_hash_len: scene_hash.value.len(),
            scene_hash_fold: scene_fold,
            ground_enabled,
            cascades: shadow_plan.cascades,
            resolution: shadow_plan.resolution,
            aspect_bits: aspect.to_bits(),
            sun_bits: sun_direction.map(f32::to_bits),
            cam_pos: [camera.position.x.to_bits(), camera.position.y.to_bits(), camera.position.z.to_bits()],
            cam_target: [camera.target.x.to_bits(), camera.target.y.to_bits(), camera.target.z.to_bits()],
            cam_up: [camera.up.x.to_bits(), camera.up.y.to_bits(), camera.up.z.to_bits()],
            cam_lens: [camera.fov_y.to_bits(), camera.near.to_bits(), camera.far.to_bits()],
            transparent_fold: trans_fold,
        }
    }
}

/// Alvos de pós-processamento criados só quando os settings os ligam (W14a/W21b).
#[derive(Default)]
struct PostPasses {
    bloom: Option<PostTarget>,
    grade: Option<PostTarget>,
    /// Nitidez adaptativa (ficha W76), no mesmo nó `sharpen` e antes da grade.
    sharpen: Option<PostTarget>,
    dof: Option<PostTarget>,
    motion_blur: Option<PostTarget>,
}

/// Textura de pós + passe dono (bloom ou grade) e o tamanho da alocação.
struct PostTarget {
    /// `BloomPass` ou `GradePass`; o enum evita dois campos opcionais de tipos distintos.
    pass: PostPass,
    view: wgpu::TextureView,
    width: u32,
    height: u32,
    /// Mantém a textura viva (o view sozinho não é dono do recurso).
    _texture: wgpu::Texture,
}

enum PostPass {
    Bloom(BloomPass),
    Grade(GradePass),
    Sharpen(SharpenPass),
    Dof(Box<DofPass>),
    MotionBlur(Box<MotionBlurPass>),
}

impl PostTarget {
    fn bloom(device: &wgpu::Device, width: u32, height: u32, plan: BloomPlan) -> Self {
        let pass = BloomPass::new(device, width, height, plan);
        let (texture, view) = post_texture(
            device,
            "hdr.bloom",
            width,
            height,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        Self {
            pass: PostPass::Bloom(pass),
            view,
            width,
            height,
            _texture: texture,
        }
    }

    fn grade(device: &wgpu::Device, width: u32, height: u32) -> Self {
        let pass = GradePass::new(device, width, height);
        let (texture, view) = post_texture(
            device,
            "hdr.sharp",
            width,
            height,
            wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        Self {
            pass: PostPass::Grade(pass),
            view,
            width,
            height,
            _texture: texture,
        }
    }

    /// Alvo da nitidez adaptativa (ficha W76): textura própria `hdr.cas`, antes da grade.
    fn sharpen(device: &wgpu::Device, width: u32, height: u32) -> Self {
        let pass = SharpenPass::new(device, width, height);
        let (texture, view) = post_texture(
            device,
            "hdr.cas",
            width,
            height,
            wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        Self {
            pass: PostPass::Sharpen(pass),
            view,
            width,
            height,
            _texture: texture,
        }
    }

    fn dof(device: &wgpu::Device, width: u32, height: u32, params: DofParams) -> Self {
        let pass = DofPass::new(device, width, height, params);
        let (texture, view) = post_texture(
            device,
            "hdr.dof",
            width,
            height,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        Self {
            pass: PostPass::Dof(Box::new(pass)),
            view,
            width,
            height,
            _texture: texture,
        }
    }

    fn motion_blur(device: &wgpu::Device, width: u32, height: u32, params: MotionBlurParams) -> Self {
        let pass = MotionBlurPass::new(device, width, height, params);
        let (texture, view) = post_texture(
            device,
            "hdr.mb",
            width,
            height,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        Self {
            pass: PostPass::MotionBlur(Box::new(pass)),
            view,
            width,
            height,
            _texture: texture,
        }
    }

    fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }
}

impl PostPasses {
    /// Garante o `BloomPass` e a textura `hdr.bloom` no tamanho atual; reaproveita quando o tamanho
    /// não mudou (só regrava o plano).
    fn ensure_bloom(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, plan: BloomPlan) {
        match &mut self.bloom {
            Some(target) if target.size() == (width, height) => {
                if let PostPass::Bloom(pass) = &target.pass {
                    pass.set_plan(queue, plan);
                }
            }
            slot => *slot = Some(PostTarget::bloom(device, width, height, plan)),
        }
    }

    /// Garante o `GradePass` e a textura `hdr.sharp` no tamanho atual e grava os parâmetros.
    fn ensure_grade(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, params: GradeParams) {
        let recreate = self.grade.as_ref().is_none_or(|target| target.size() != (width, height));
        if recreate {
            self.grade = Some(PostTarget::grade(device, width, height));
        }
        let target = self.grade.as_mut().expect("grade criado acima");
        if let PostPass::Grade(pass) = &mut target.pass {
            pass.set_params(queue, params);
        }
    }

    /// Garante o `SharpenPass` e a textura `hdr.cas` no tamanho atual e grava os parâmetros.
    fn ensure_sharpen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, params: SharpenParams) {
        let recreate = self.sharpen.as_ref().is_none_or(|target| target.size() != (width, height));
        if recreate {
            self.sharpen = Some(PostTarget::sharpen(device, width, height));
        }
        let target = self.sharpen.as_mut().expect("nitidez criada acima");
        if let PostPass::Sharpen(pass) = &mut target.pass {
            pass.set_params(queue, params);
        }
    }

    /// Garante o `DofPass` e a textura `hdr.dof` no tamanho atual e grava os parâmetros.
    fn ensure_dof(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, params: DofParams) {
        let recreate = self.dof.as_ref().is_none_or(|target| target.size() != (width, height));
        if recreate {
            self.dof = Some(PostTarget::dof(device, width, height, params));
        }
        let target = self.dof.as_mut().expect("dof criado acima");
        if let PostPass::Dof(pass) = &mut target.pass {
            pass.update(queue, params);
        }
    }

    /// Garante o `MotionBlurPass` e a textura `hdr.mb` no tamanho atual e grava os parâmetros.
    fn ensure_motion_blur(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, params: MotionBlurParams) {
        let recreate = self.motion_blur.as_ref().is_none_or(|target| target.size() != (width, height));
        if recreate {
            self.motion_blur = Some(PostTarget::motion_blur(device, width, height, params));
        } else if let Some(target) = self.motion_blur.as_ref() {
            if let PostPass::MotionBlur(pass) = &target.pass {
                pass.update(queue, params);
            }
        }
    }
}

fn post_texture(device: &wgpu::Device, label: &str, width: u32, height: u32, usage: wgpu::TextureUsages) -> (wgpu::Texture, wgpu::TextureView) {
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
        format: HDR_FORMAT,
        usage: usage | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

/// BVH de mundo em GPU com a chave da geometria que o gerou.
struct RtScene {
    key: u64,
    bvh: GpuBvh,
    bounds: ([f32; 3], [f32; 3]),
    tri_surfaces: Option<(wgpu::Buffer, u64)>,
    /// Triângulos deste BVH, para saber onde a geometria seguinte difere.
    triangulos: Vec<crate::caixas_mudanca::Triangulo>,
    /// Chave das superfícies em `tri_surfaces`: cor ou textura pode mudar sem a geometria mudar.
    surf_key: u64,
    has_glass: bool,
    portals: Option<Vec<PtPortal>>,
}

/// Buffers HDR + GBuffer lidos da GPU para filtragem Intel OIDN em thread de CPU paralela (`G-profissional`).
#[derive(Debug, Clone)]
pub struct OidnRawBuffers {
    pub width: u32,
    pub height: u32,
    pub hdr_bytes: Vec<u8>,
    pub albedo_bytes: Vec<u8>,
    pub normal_bytes: Vec<u8>,
    pub awb_bytes: Option<[u8; 16]>,
}

impl FrameGraph {
    /// Cria o grafo assíncrono (usado pelo worker web).
    pub async fn new_async(width: u32, height: u32) -> Result<Self, FrameError> {
        let gpu = GpuContext::new().await?;
        Ok(Self::from_gpu(gpu, width, height))
    }

    /// Cria o grafo bloqueante (sidecar nativo, testes e benchmark).
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new(width: u32, height: u32) -> Result<Self, FrameError> {
        // O primeiro quadro precisa das tabelas do céu: elas andam enquanto o dispositivo abre e a cena chega.
        render_atmosphere::aquecer_tabelas_cpu_em_segundo_plano();
        let gpu = GpuContext::new_blocking()?;
        Ok(Self::from_gpu(gpu, width, height))
    }

    /// Cria o grafo da prévia **com superfície nativa** (0.2.8): o último passe escreve direto na
    /// janela e nada volta para a CPU. Falha (sem adaptador compatível, formato sem suporte) é
    /// um [`FrameError`], nunca pânico; o chamador volta ao caminho por readback.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new_with_surface(width: u32, height: u32, target: render_raster::gpu::SurfaceTarget) -> Result<Self, FrameError> {
        render_atmosphere::aquecer_tabelas_cpu_em_segundo_plano();
        let gpu = GpuContext::new_with_surface_blocking(target)?;
        let view_format = gpu
            .surface
            .as_ref()
            .map(|surface| surface.view_format)
            .ok_or_else(|| FrameError::Gpu("contexto com superfície sem superfície".to_owned()))?;
        let pass = crate::present::PresentPass::new(&gpu.device, view_format);
        let mut graph = Self::from_gpu(gpu, width, height);
        graph.present = Some(crate::present::PresentState::new(pass));
        Ok(graph)
    }

    /// `true` quando o grafo apresenta numa superfície nativa.
    #[must_use]
    pub fn has_surface(&self) -> bool {
        self.present.is_some()
    }

    /// Tamanho de saída (display) em pixels.
    #[must_use]
    pub const fn display_size(&self) -> (u32, u32) {
        (self.display_width, self.display_height)
    }

    /// Apresenta de novo o último `ldr.linear` sem renderizar (`Expose`, janela visível de novo).
    /// Devolve `false` quando não há quadro válido ou a superfície não entregou textura.
    pub fn represent_last_frame(&mut self) -> Result<bool, FrameError> {
        if !self.present.as_ref().is_some_and(|state| state.has_frame) {
            return Ok(false);
        }
        self.present_ldr()
    }

    /// Passe `present`: `ldr.linear` -> textura da superfície -> `present`. Pula o quadro (sem erro)
    /// quando a superfície está desatualizada, perdida, oculta ou em timeout; a próxima chamada
    /// reconfigura a swapchain no tamanho do display.
    fn present_ldr(&mut self) -> Result<bool, FrameError> {
        let (Some(state), Some(surface)) = (self.present.as_mut(), self.gpu.surface.as_mut()) else {
            return Ok(false);
        };
        surface.configure(&self.gpu.device, self.display_width, self.display_height);
        let frame = match surface.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame) => frame,
            wgpu::CurrentSurfaceTexture::Suboptimal(frame) => {
                // Apresenta este quadro e reconfigura no próximo (a janela mudou de tamanho no meio).
                surface.invalidate();
                frame
            }
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                surface.invalidate();
                return Ok(false);
            }
            wgpu::CurrentSurfaceTexture::Timeout | wgpu::CurrentSurfaceTexture::Occluded | wgpu::CurrentSurfaceTexture::Validation => return Ok(false),
        };
        let view = frame.texture.create_view(&wgpu::TextureViewDescriptor {
            label: Some("hestia.present.view"),
            format: Some(surface.view_format),
            ..wgpu::TextureViewDescriptor::default()
        });
        let mut encoder = self
            .gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("hestia.present") });
        let size = (self.display_width, self.display_height);
        state.pass.encode_scaled(
            &self.gpu.device,
            &mut encoder,
            &self.targets.ldr.view,
            size,
            &view,
            size,
            self.last_fsr1_rcas_stops,
        );
        self.gpu.queue.submit(Some(encoder.finish()));
        self.gpu.queue.present(frame);
        state.has_frame = true;
        state.presented = state.presented.wrapping_add(1);
        Ok(true)
    }

    /// Fim do quadro nativo: registra o término do trabalho da GPU (sinal do orçamento W60) e
    /// apresenta. A numeração é a mesma que o anel de leitura dava à prévia.
    fn finish_present_frame(&mut self) -> Result<(), FrameError> {
        if let Some(state) = self.present.as_mut() {
            let seq = state.done.reserve();
            let sender = state.done.sender();
            self.gpu.queue.on_submitted_work_done(move || {
                let _ = sender.send(seq);
            });
        }
        self.present_ldr()?;
        Ok(())
    }

    fn from_gpu(mut gpu: GpuContext, width: u32, height: u32) -> Self {
        let width = width.max(1);
        let height = height.max(1);
        let targets = FrameTargets::new(&mut gpu, width, height);
        let pipelines = RasterPipelines::new_with_cache(&gpu.device, gpu.pipeline_cache());
        let sky_seen = SkySeenMap::new(&gpu.device, gpu.pipeline_cache());
        gpu.texture_bytes += SkySeenMap::texture_bytes();
        let mut ssr = SsrPass::new(&gpu.device, &pipelines);
        ssr.set_sky_seen_view(sky_seen.view().clone());
        let volumetric = render_raster::volumetric::VolumetricPass::new(&gpu.device, &pipelines.shadow_sample_layout);
        let alpha = AlphaPipelines::new(&gpu.device, &pipelines, &ssr.glass_layout);
        let ao = AoPass::new(&mut gpu, &pipelines);
        // W21: IBL do céu + captura octaédrica fixa de 128² (não depende do tamanho da tela).
        let ibl = IblGpu::new(&gpu.device, &gpu.queue);
        gpu.texture_bytes += ibl.texture_bytes();
        let ibl_capture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.ibl.capture"),
            size: wgpu::Extent3d {
                width: PREFILTER_BASE_SIZE,
                height: PREFILTER_BASE_SIZE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: PREFILTER_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        gpu.account_texture(PREFILTER_FORMAT, PREFILTER_BASE_SIZE, PREFILTER_BASE_SIZE);
        let ibl_capture_view = ibl_capture.create_view(&wgpu::TextureViewDescriptor::default());
        let rt = RtShadowPass::new(&mut gpu, width, height);
        let light_shadow = RtLightShadowPass::new(&gpu);
        let taa = TaaPass::new(&mut gpu, &targets);
        let svgf = SvgfPass::new(&gpu.device);
        let frame_uniform = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.frame.uniform"),
            contents: bytemuck::bytes_of(&zero_uniforms(width, height)),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        gpu.account_buffer(std::mem::size_of::<FrameUniforms>() as u64);
        let frame_bind = pipelines.frame_bind_group(&gpu.device, &frame_uniform);
        // W69: o chanfro aloca o alvo do tamanho da tela; desligado, o binding do grupo 1 usa a
        // própria normal do GBuffer (caminho atual, sem dispatch extra).
        let edges = EdgesPass::new(&mut gpu, width, height);
        let texture_bind = pipelines.texture_bind_group(&gpu.device, &targets, &targets.gbuffer_normal_rough.view);
        let edges_bound = false;
        let highlight_pass =
            render_raster::highlight::HighlightPass::new(&gpu.device, &pipelines.frame_layout, render_raster::gbuffer::LDR_FORMAT, width, height);
        // Mapa de sombra mínimo (1 cascata de 1²) só para o grupo 2 existir; com sombra ligada o
        // `ensure` do frame o troca pelo tamanho do plano.
        let shadow = ShadowMap::new(&mut gpu, &pipelines, 1, 1);
        let lights = FrameLights::new(&mut gpu, FRAME_LIGHTS_CAPACITY, &pipelines.frame_lights_layout, width, height);
        let tonemap = TonemapPass::new(&gpu.device, ToneParams::from_settings(&RenderSettings::default()));
        let tonemap_uniform_bind = tonemap.uniform_bind_group(&gpu.device);
        let local_tonemap = LocalTonemapPass::new(&gpu.device);
        let awb = AwbPass::new(&gpu.device);
        let exposure = ExposurePass::new(&gpu.device);
        let exposure_texture_bind = exposure.texture_bind_group(&gpu.device, &targets);
        let readback = create_readback(&gpu.device, width, height);
        gpu.account_buffer(readback.size());
        let preview_readback = PreviewReadback::new(&gpu.device, width, height);
        let hdri = crate::hdri_env::HdriRuntime::new(&gpu);
        let instanced = InstancedRenderer::new(&gpu, &pipelines);
        let grass = GrassPass::new(&gpu, &pipelines.frame_layout);
        Self {
            gpu,
            targets,
            pipelines,
            alpha,
            uploader: MeshUploader::new(),
            frame_uniform,
            frame_bind,
            texture_bind,
            edges,
            edges_bound,
            highlight_pass,
            highlight: None,
            shadow,
            lights,
            ies_cache_key: None,
            ies_pack: render_raster::ies_lights::IesPack::default(),
            lamp_cache_key: 0,
            lamp_entities: Vec::new(),
            lamp_materials: Vec::new(),
            tonemap,
            tonemap_uniform_bind,
            local_tonemap,
            awb,
            awb_has_result: false,
            exposure,
            exposure_texture_bind,
            readback,
            preview_readback,
            present: None,
            generations: ResourceGenerations::start(),
            width,
            height,
            display_width: width,
            display_height: height,
            prev_view_proj: None,
            ao,
            rt,
            light_shadow,
            rt_scene: None,
            world_cache: WorldTriCache::new(),
            rt_async: AsyncBvhBuilder::new(),
            rt_builds: 0,
            taa,
            taa_valid: false,
            taa_custom_input: false,
            taa_scene: None,
            last_materials_fold: None,
            taa_camera: None,
            jitter_frame: 0,
            taa_warmup: 0,
            prev_unjittered_vp: None,
            prev_jitter: None,
            #[cfg(feature = "native")]
            textures: TextureLoader::new(texture_roots_from_env()),
            hdri,
            post: PostPasses::default(),
            atmosphere: None,
            atmosphere_tried: false,
            atmosphere_bytes: 0,
            atmosphere_key: None,
            lens_sun: None,
            perfil: RegistrarEtapas::novo(),
            capture_cloud_snapshot: None,
            capture_exposure_ev: None,
            preview_exposure_ev: None,
            ddgi: None,
            ddgi_failed: false,
            gi_override: None,
            shadow_denoise: None,
            shadow_denoise_failed: None,
            svgf,
            denoise_override: None,
            ibl,
            _ibl_capture: ibl_capture,
            ibl_capture_view,
            ibl_key: None,
            ibl_brdf_ready: false,
            sky_seen,
            idle_rt: None,
            idle_rt_compile: None,
            idle_rt_pipelines: None,
            idle_rt_failed: None,
            idle_rt_enabled: true,
            idle_scene: None,
            idle_scene_async: AsyncBvhBuilder::new(),
            idle_scene_glass: false,
            ibl_sun: None,
            ibl_last_sun: None,
            ibl_stable_frames: 0,
            ibl_cloud_generation: None,
            ibl_cloud_patch: 0,
            ssr,
            volumetric,
            volumetric_frame: 0,
            ssr_bytes: 0,
            ssr_override: None,
            ssr_frame: 0,
            planar: None,
            planar_bytes: 0,
            economia: Economia::CHEIO,
            cortes_movimento: CortesMovimento::NENHUM,
            cena_marca: None,
            assinatura_guardada: None,
            raios_conferidos: None,
            repouso: PlanoRepouso::inativo(),
            preview_orcamento_nivel: None,
            memoria_texture_max_side: None,
            capture_checkpoint_dir: None,
            last_fsr1_rcas_stops: render_post::fsr1_rcas_stops_from_sharpness(true, render_core::settings::SHARPNESS_STRENGTH_DEFAULT as f32),
            idle_frozen_ev: None,
            measure_exposure_with_frozen: false,
            veg_lod_dist_scale_override: None,
            shadow_cache_key: None,
            last_shadow_frame: None,
            wind_shadow_frame: 0,
            idle_ddgi_frozen: false,
            luz_interior_pendente: false,
            mudanca_vista: 0,
            idle_ddgi_lock_frame: None,
            idle_rt_valid: false,
            idle_ao_valid: false,
            path_tracer: None,
            path_tracer_failed: false,
            path_tracer_override: None,
            path_tracer_state_key: None,
            pt_spp_override: None,
            still_hdr_accum: None,
            still_last_pt_ready: false,
            capture_fog: None,
            last_interior_day: false,
            last_enclosed: false,
            last_enclosure_sky_vis: 1.0,
            last_depth_ab: [0.0, 1.0],
            last_pre_exp_stops: 0.0,
            last_night_look_strength: 0.0,
            last_sunset_k: 0.0,
            last_sunset_local_tonemap: 0.0,
            last_highlight_compress: 0.0,
            last_warm_wb: 0.0,
            last_has_lamps: false,
            last_daylight: 1.0,
            last_sun_up: true,
            instanced,
            grass,
            grass_cache: None,
            grass_source_key: None,
            grass_state: None,
            tlas: None,
            tlas_key: None,
            tlas_blas_cache: TlasBlasCache::default(),
            tlas_dynamic: None,
            tlas_dynamic_built: false,
            video_wind_time: None,
            wind_time_s: 0.0,
            prev_wind_time_s: 0.0,
            last_wind_instant: None,
            freeze_preview_cloud_clock: false,
            cached_upload_sig: None,
            cached_upload: None,
            scene_tlas: render_raster::rt::SceneTlasCache::new(),
            last_partial_bounds: [None, None],
            sky_occlusion_cache: None,
        }
    }

    /// Raízes de textura do sidecar (`uri` relativa usa a primeira). Trocar as raízes relê as texturas.
    #[cfg(feature = "native")]
    pub fn set_texture_roots(&mut self, roots: Vec<std::path::PathBuf>) {
        self.textures.set_roots(roots);
        self.hdri.invalidate_failed();
        self.cached_upload_sig = None;
        self.cached_upload = None;
    }

    fn resolve_frame_sky(
        &mut self,
        settings: &RenderSettings,
        scene_lights: &[render_core::scene::SceneLight],
    ) -> (FrameSkyState, Option<crate::hdri_env::HdriFrameState>) {
        let mut frame_sky = compute_frame_sky(settings, scene_lights);
        #[cfg(feature = "native")]
        let roots = self.textures.roots().to_vec();
        #[cfg(not(feature = "native"))]
        let roots: Vec<std::path::PathBuf> = Vec::new();
        let mut hdri_state = self.hdri.sync(&self.gpu, &roots, settings);
        if let Some(hdri) = hdri_state.as_mut() {
            let s = frame_sky.pre_exp_scale;
            hdri.bg_scale *= s;
            hdri.light_scale *= s;
            hdri.ibl_peak_clamp *= s;
            if hdri.use_as_lighting {
                for c in 0..3 {
                    frame_sky.light_sky.zenith[c] = hdri.lighting.zenith[c] * s;
                    frame_sky.light_sky.horizon[c] = hdri.lighting.horizon[c] * s;
                    frame_sky.light_sky.irradiance[c] = hdri.lighting.irradiance[c] * s;
                }
                if hdri.sun_from_brightest {
                    frame_sky.light_sky.sun_direction = hdri.lighting.sun_direction;
                    for c in 0..3 {
                        frame_sky.light_sky.sun_color[c] = hdri.lighting.sun_color[c] * s;
                    }
                    frame_sky.ibl_dir = hdri.lighting.sun_direction;
                }
                let hdri_elev_rad = frame_sky.light_sky.sun_direction[2].clamp(-1.0, 1.0).asin();
                frame_sky.daylight = solar::ramp(hdri_elev_rad, -8.0, 4.0).max(0.5);
                frame_sky.night_ev_cap = None;
                frame_sky.night_look_strength = 0.0;
                frame_sky.sunset_k = 0.0;
                frame_sky.sunset_local_tonemap = 0.0;
            }
        }
        (frame_sky, hdri_state)
    }

    /// Contexto de GPU e alvos do último frame (leitura de depuração dos alvos do GBuffer).
    #[must_use]
    pub fn debug_targets(&self) -> (&GpuContext, &FrameTargets) {
        (&self.gpu, &self.targets)
    }

    #[must_use]
    pub fn dimensions(&self) -> (u32, u32) {
        (self.display_width, self.display_height)
    }

    /// Resolução interna atual (antes do upscale temporal `display_width × display_height`).
    #[must_use]
    pub fn render_dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    /// Ajusta só a escala interna (`50..=100 %`) mantendo a resolução de saída atual.
    pub fn set_render_scale(&mut self, scale_pct: u32) {
        self.resize_with_render_scale(self.display_width, self.display_height, scale_pct);
    }

    /// F6b (FP-30): fixa o orçamento do nível da máquina para a prévia (`None` = sem limite extra).
    pub fn set_preview_orcamento_nivel(&mut self, orc: Option<render_core::niveis::OrcamentoNivel>) {
        self.preview_orcamento_nivel = orc;
    }

    /// Ficha render-estabilidade: limita o lado máximo das texturas (mip) conforme o plano de
    /// memória da cena; `None` devolve o teto do preset.
    pub fn set_memoria_texture_max_side(&mut self, lado: Option<u32>) {
        self.memoria_texture_max_side = lado;
    }

    /// Ficha render-estabilidade: pasta temporária do job para checkpoint dos blocos de captura.
    pub fn set_capture_checkpoint_dir(&mut self, dir: Option<std::path::PathBuf>) {
        self.capture_checkpoint_dir = dir;
    }

    /// Aplica os tetos de [`render_core::niveis::OrcamentoNivel`] em um [`QualityPlan`] de prévia.
    #[must_use]
    pub fn aplicar_orcamento_no_plano_preview(mut plan: QualityPlan, orc: render_core::niveis::OrcamentoNivel) -> QualityPlan {
        if plan.shadow.cascades > 0 {
            plan.shadow.resolution = plan.shadow.resolution.min(orc.sombras_res);
        }
        plan
    }

    #[must_use]
    pub fn adapter(&self) -> &GpuInfo {
        &self.gpu.info
    }

    /// Zera o registrador de etapas deste grafo (início de uma captura/vídeo medido).
    pub fn reiniciar_perfil(&mut self) {
        self.perfil = RegistrarEtapas::novo();
    }

    /// Toma o registrador de etapas acumulado neste grafo, deixando-o vazio.
    #[must_use]
    pub fn tomar_perfil(&mut self) -> RegistrarEtapas {
        std::mem::take(&mut self.perfil)
    }

    /// Referência ao registrador de etapas atual (diagnóstico).
    #[must_use]
    pub fn perfil(&self) -> &RegistrarEtapas {
        &self.perfil
    }

    /// Estado exato das nuvens exibido pela prévia no último quadro (W31 item 1).
    #[must_use]
    pub fn cloud_preview_snapshot(&self) -> Option<CloudPreviewSnapshot> {
        self.atmosphere.as_ref().and_then(AtmosphereLink::cloud_preview_snapshot)
    }

    /// Fixa o estado de nuvens da prévia a ser reproduzido nas capturas still (W31 item 1).
    pub fn set_capture_cloud_snapshot(&mut self, snap: Option<CloudPreviewSnapshot>) {
        self.capture_cloud_snapshot = snap;
    }

    /// Congela o relógio das nuvens e do vento na prévia para medições bit a bit (padrão `false`).
    pub fn set_freeze_preview_cloud_clock(&mut self, freeze: bool) {
        self.freeze_preview_cloud_clock = freeze;
        if freeze {
            self.wind_time_s = 0.0;
            self.prev_wind_time_s = 0.0;
            self.last_wind_instant = None;
        }
        if let Some(link) = self.atmosphere.as_mut() {
            link.set_freeze_preview_cloud_clock(freeze);
        }
    }

    /// EV da auto-exposição que a prévia aplicou no último quadro lido (W65). É o valor passado ao
    /// still, como o instantâneo das nuvens (W31): o clique tem de reproduzir a tonelagem exibida.
    #[must_use]
    pub const fn preview_exposure_ev(&self) -> Option<f32> {
        self.preview_exposure_ev
    }

    /// Fixa o EV da prévia a ser congelado na captura still (W65). `None` volta a medir o EV na
    /// primeira amostra; valores não finitos são ignorados.
    pub fn set_capture_exposure_ev(&mut self, ev: Option<f32>) {
        self.capture_exposure_ev = ev.filter(|value| value.is_finite());
    }

    /// Sobrescreve a ativação da GI (depuração, medição e comparação ligada × desligada).
    pub fn set_gi_override(&mut self, enabled: Option<bool>) {
        self.gi_override = enabled;
    }

    /// Sobrescreve os reflexos da cena (W51: `Some(true/false)` força ligar/desligar em benchmarks).
    pub fn set_ssr_override(&mut self, enabled: Option<bool>) {
        self.ssr_override = enabled;
    }

    /// Sobrescreve o denoiser espaço-temporal SVGF + à-trous do SSR (benchmark ruído × custo `G-denoise`).
    pub fn set_denoise_override(&mut self, enabled: Option<bool>) {
        self.denoise_override = enabled;
        self.ssr.set_spatial_denoise(enabled.unwrap_or(true));
        self.svgf.invalidate();
    }

    /// Sobrescreve o traceador de caminhos progressivo GPU (benchmark `G-pathtrace`).
    pub fn set_pathtrace_override(&mut self, enabled: Option<bool>) {
        self.path_tracer_override = enabled;
        if let Some(pt) = self.path_tracer.as_mut() {
            pt.reset();
        }
        self.path_tracer_state_key = None;
    }

    /// Zera o acumulador do traceador de caminhos (chamado ao interromper repouso/movimento).
    pub fn reset_path_tracer(&mut self) {
        if let Some(pt) = self.path_tracer.as_mut() {
            pt.reset();
        }
        self.path_tracer_state_key = None;
    }

    /// Quantas amostras progressivas o traceador de caminhos acumulou no frame atual.
    #[must_use]
    pub fn path_tracer_samples(&self) -> u32 {
        self.path_tracer.as_ref().map_or(0, PathTracerPass::samples)
    }

    /// Bytes de GPU ocupados pelo volume DDGI `(texturas, buffers)`.
    #[must_use]
    pub fn ddgi_memory_bytes(&self) -> (u64, u64) {
        self.ddgi.as_ref().map_or((0, 0), |d| (d.texture_bytes(), d.buffer_bytes()))
    }

    fn effective_gi_plan(&self, tier: Tier) -> crate::gi_plan::GiRunPlan {
        let mut plan = gi_run_plan(tier).for_production();
        if let Some(ov) = self.gi_override {
            plan.enabled = ov;
        }
        plan
    }

    /// Redimensiona os alvos (sem recriar o device nem os pipelines).
    ///
    /// W33c: só os recursos **dependentes do tamanho da tela** são recriados. A ligação da
    /// atmosfera permanece (tabelas do céu, ruído e cache de nuvens), o IBL não refaz o pré-filtro
    /// e a exposição automática conserva o EV/histórico — trocar 0,5↔1,0 na prévia não faz as
    /// nuvens sumirem nem a exposição piscar.
    /// Liga (`Some`) ou desliga (`None`) o destaque de material no `ldr` da prévia. Só guarda o estado:
    /// nada é recriado nem recompilado, e a captura final nunca o desenha.
    pub fn set_highlight(&mut self, frame: Option<HighlightFrame>) {
        self.highlight = frame;
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        self.resize_with_render_scale(width, height, render_post::upscale_cpu::MOVING_RENDER_SCALE_MAX_PCT);
    }

    /// Redimensiona saída `(display_width, display_height)` e alvos internos conforme `scale_pct`
    /// (`50..=100 %`), mantendo atmosfera, IBL, DDGI e exposição, e preservando históricos do TAA
    /// quando somente a escala interna varia.
    pub fn resize_with_render_scale(&mut self, display_width: u32, display_height: u32, scale_pct: u32) {
        let display_w = display_width.max(1);
        let display_h = display_height.max(1);
        let (width, height) = render_post::upscale_cpu::scaled_dimensions(display_w, display_h, scale_pct);
        let display_changed = display_w != self.display_width || display_h != self.display_height;
        if width == self.width && height == self.height && !display_changed {
            return;
        }
        self.gpu.texture_bytes = 0;
        self.targets = FrameTargets::new_with_display(&mut self.gpu, width, height, display_w, display_h);
        // `texture_bytes` foi zerado: `shadow.csm`, IBL e DDGI (independentes de tela) voltam a ser contados.
        self.gpu.texture_bytes += self.shadow.texture_bytes();
        self.gpu.texture_bytes += self.ibl.texture_bytes();
        self.gpu.texture_bytes += SkySeenMap::texture_bytes();
        self.gpu.texture_bytes += self.ddgi.as_ref().map_or(0, DdgiLink::texture_bytes);
        self.gpu.account_texture(PREFILTER_FORMAT, PREFILTER_BASE_SIZE, PREFILTER_BASE_SIZE);
        // W69: o alvo do chanfro é do tamanho interno; recria junto com os alvos.
        self.edges.resize(&mut self.gpu, width, height);
        self.edges_bound = false;
        self.highlight_pass.resize(&self.gpu.device, width, height);
        self.texture_bind = self
            .pipelines
            .texture_bind_group(&self.gpu.device, &self.targets, &self.targets.gbuffer_normal_rough.view);
        self.rt.resize(&mut self.gpu, width, height);
        self.idle_rt_valid = false;
        self.idle_ao_valid = false;
        self.lights.resize(&mut self.gpu, width, height);
        self.taa.resize_with_display(&mut self.gpu, &self.targets, display_w, display_h);
        if display_changed {
            self.taa_valid = false;
            self.taa_warmup = 0;
        }
        self.taa_custom_input = false;
        self.shadow_denoise = None;
        self.shadow_denoise_failed = None;
        self.svgf.release();
        if let Some(pt) = self.path_tracer.as_mut() {
            pt.resize(&mut self.gpu, width, height);
        }
        self.still_hdr_accum = None;
        self.path_tracer_state_key = None;
        self.ssr.release();
        self.ssr_bytes = 0;
        if let Some(planar) = self.planar.as_mut() {
            planar.release();
        }
        self.planar_bytes = 0;
        if display_changed {
            self.post = PostPasses::default();
        } else {
            self.post.dof = None;
            self.post.motion_blur = None;
        }
        if let Some(link) = self.atmosphere.as_mut() {
            link.resize(&self.gpu.device, width, height);
            self.atmosphere_bytes = link.texture_bytes();
            self.gpu.texture_bytes += self.atmosphere_bytes;
        }
        self.exposure_texture_bind = self.exposure.texture_bind_group(&self.gpu.device, &self.targets);
        if display_changed {
            if let Some(state) = self.present.as_mut() {
                // Os alvos foram recriados: o `ldr` antigo não existe mais.
                state.has_frame = false;
            }
            self.readback = create_readback(&self.gpu.device, display_w, display_h);
            self.preview_readback.ensure_capacity(&self.gpu.device, display_w, display_h);
            self.generations.note_screen_resize();
        }
        self.width = width;
        self.height = height;
        self.display_width = display_w;
        self.display_height = display_h;
    }

    /// Contadores de geração dos recursos (W33c). Um `resize` muda só `screen`.
    #[must_use]
    pub const fn generations(&self) -> ResourceGenerations {
        self.generations
    }

    #[must_use]
    pub const fn width(&self) -> u32 {
        self.width
    }

    #[must_use]
    pub const fn height(&self) -> u32 {
        self.height
    }

    /// Sequência que o anel de leitura dará ao próximo quadro da prévia. O anel vive no grafo e
    /// sobrevive à troca de sessão/renderer: quem casa quadro lido com quadro submetido parte daqui.
    #[must_use]
    pub fn preview_proxima_seq(&self) -> u64 {
        self.preview_readback.ring.proxima_seq()
    }

    /// A luz do interior ainda não fechou: a prévia parada não pode dar a imagem por concluída.
    #[must_use]
    pub const fn luz_interior_pendente(&self) -> bool {
        self.luz_interior_pendente
    }

    /// Verdadeiro uma vez quando a luz do interior fecha: a acumulação parada deve recomeçar.
    pub fn tomar_luz_interior_fechada(&mut self) -> bool {
        self.ddgi.as_mut().is_some_and(DdgiLink::tomar_fechamento)
    }

    /// Liga/desliga a política "mais novo vence" no anel de leitura da prévia.
    pub fn set_preview_latest_wins(&mut self, enabled: bool) {
        self.preview_readback.latest_wins_readback = enabled;
    }

    /// Leitura assíncrona da prévia: devolve o quadro `ldr` já pronto (o mais novo) sem esperar o
    /// próximo; `None` enquanto a GPU não terminou. Só a prévia usa este caminho (W33c).
    pub fn poll_preview_readback(&mut self) -> Result<Option<ReadbackFrame>, FrameError> {
        if let Some(state) = self.present.as_ref() {
            // Prévia nativa: não há pixels para ler. Só o término do trabalho da GPU (sinal do
            // orçamento) e a auto-exposição, que ainda volta pelo anel de 16 B.
            self.preview_readback.poll(&self.gpu.device)?;
            return Ok(state.done.take_latest_done().map(|seq| ReadbackFrame {
                seq,
                width: self.display_width,
                height: self.display_height,
                pixels: Vec::new(),
            }));
        }
        self.preview_readback.poll_ready(&self.gpu.device)
    }

    /// Liga/desliga a indireta por raio da prévia parada (bancos de prova e comparação A/B).
    pub fn set_idle_rt_enabled(&mut self, enabled: bool) {
        self.idle_rt_enabled = enabled;
    }

    /// Quadros já traçados pela indireta do repouso (0 = prévia só com DDGI + SSR).
    #[must_use]
    pub fn idle_rt_frames(&self) -> u32 {
        self.idle_rt.as_ref().map_or(0, IdleRtPass::frames)
    }

    /// Verdadeiro enquanto os pipelines da indireta em repouso ainda compilam em segundo plano.
    #[must_use]
    pub fn idle_rt_compiling(&self) -> bool {
        self.idle_rt_compile.is_some()
    }

    fn idle_scene_key(opaque_key: u64, surf_key: u64, lamp_cache_key: u64, lamp_emissive_scale: f32) -> u64 {
        opaque_key ^ surf_key.rotate_left(29) ^ lamp_cache_key.rotate_left(13) ^ u64::from(lamp_emissive_scale.to_bits())
    }

    /// Mantém o BVH completo do repouso em dia com a cena: em segundo plano na prévia ao vivo, na hora no modo síncrono.
    fn update_idle_scene(&mut self, scene: &SceneSnapshot, lamp_emissive_scale: f32, in_background: bool) {
        let Some((opaque_key, surf_key)) = self.rt_scene.as_ref().map(|rt_scene| (rt_scene.key, rt_scene.surf_key)) else {
            return;
        };
        let idle_key = Self::idle_scene_key(opaque_key, surf_key, self.lamp_cache_key, lamp_emissive_scale);
        if self.idle_scene.as_ref().is_some_and(|(key, _)| *key == idle_key) {
            return;
        }
        let finished = if let Some(done) = self.idle_scene_async.poll() {
            done
        } else if self.idle_scene_async.is_pending() {
            return;
        } else {
            let (world, surfaces, has_glass) =
                self.world_cache
                    .pathtrace_triangles_and_surfaces_with_lamps(scene, &self.lamp_entities, &self.lamp_materials, lamp_emissive_scale);
            self.idle_scene_glass = has_glass;
            if in_background {
                self.idle_scene_async.submit(world, Some(surfaces));
                return;
            }
            crate::rt_bvh_async::BvhBuiltResult {
                key: world.key,
                bvh: Bvh::build(&world.positions, &world.indices).ok(),
                world,
                surfaces: Some(surfaces),
            }
        };
        let uploaded = finished
            .bvh
            .and_then(|bvh| GpuBvh::upload(&self.gpu, &bvh, &finished.world.positions, &finished.world.indices).ok());
        self.idle_scene = uploaded.map(|bvh| {
            (
                idle_key,
                RtScene {
                    key: finished.world.key,
                    bvh,
                    bounds: finished.world.bounds,
                    triangulos: crate::caixas_mudanca::resumo(&finished.world.positions, &finished.world.indices),
                    tri_surfaces: finished.surfaces.as_ref().map(|s| upload_tri_surfaces(&self.gpu, &s.surfaces)),
                    surf_key: finished.surfaces.as_ref().map_or(0, |s| s.key),
                    has_glass: self.idle_scene_glass,
                    portals: None,
                },
            )
        });
    }

    fn drop_idle_rt(&mut self) {
        if let Some(pass) = self.idle_rt.take() {
            self.gpu.texture_bytes = self.gpu.texture_bytes.saturating_sub(pass.texture_bytes());
            self.ssr.set_idle_specular_views(None, None);
            if let Some(ddgi) = self.ddgi.as_mut() {
                ddgi.set_idle_diffuse_view(None);
            }
        }
    }

    /// Bytes estimados mantidos pelo instanciador de vegetação e pelo LRU de texturas GPU.
    #[must_use]
    pub fn vegetation_gpu_bytes(&self) -> (u64, u64) {
        (self.instanced.gpu_bytes(), self.uploader.gpu_texture_bytes())
    }

    /// Ativa medição de autoexposição em quadros congelados (usado em vídeos com sol/data variáveis).
    pub fn set_measure_exposure_with_frozen(&mut self, enable: bool) {
        self.measure_exposure_with_frozen = enable;
    }

    /// Sobrescreve o multiplicador das distâncias de troca LOD da vegetação (`None` usa padrão `2.5` em captura/vídeo e `1.0` na prévia).
    pub fn set_veg_lod_dist_scale_override(&mut self, scale: Option<f32>) {
        self.veg_lod_dist_scale_override = scale;
    }

    /// Lê o EV alvo mais recente medido pelo passe de exposição (sem alterar o tonemap aplicado).
    #[must_use]
    pub fn last_metered_exposure_ev(&self) -> Option<f32> {
        self.exposure.read(&self.gpu.device).ok().map(|r| r.solve.ev).filter(|v| v.is_finite())
    }

    /// Calcula a pré-exposição noturna (em stops) usada para compensar o EV em vídeos dia/noite.
    #[must_use]
    pub fn pre_exp_stops_for_settings(scene: &SceneSnapshot, settings: &RenderSettings) -> f32 {
        let celestial = render_atmosphere::astronomy::CelestialState::from_settings(settings);
        let sun_elev_deg = celestial.sun.elevation_apparent_rad.to_degrees() as f32;
        let night_ramp = night_ramp_for_sun_elev(sun_elev_deg);
        let artificial_scale = settings.artificial_light_scale();
        let max_light = scene.lights.iter().map(|l| l.intensity).fold(0.0_f32, f32::max) * artificial_scale;
        let max_source = max_light.max(settings.lamp_brightness().max(0.0));
        let max_safe_stops = if max_source > 15.0 {
            (60_000.0 / max_source).log2().clamp(0.0, 12.0)
        } else {
            12.0
        };
        max_safe_stops * night_ramp
    }

    /// Executa um frame completo de **prévia**, na ordem de [`PASS_ORDER`] (plano `for_preview`).
    /// O TAA (F4.5) roda com preset ≥ medium e `temporalAA` ligado; nesse caso a projeção jittera.
    pub fn run_frame(&mut self, scene: &SceneSnapshot, camera: &Camera, settings: &RenderSettings) -> Result<Frame, FrameError> {
        self.run_frame_with_plan(scene, camera, settings, &QualityPlan::for_preview(settings))
    }

    /// Executa um frame de **captura** (still): `CAPTURE_JITTER_SAMPLES` frames jitterados (sem TAA,
    /// determinístico: a sequência recomeça em 1 a cada chamada), média em LDR arredondada. A
    /// exposição automática mede o EV no primeiro quadro e o reutiliza nos demais, para a média não
    /// oscilar com a adaptação de cada amostra.
    pub fn run_capture_frame(&mut self, scene: &SceneSnapshot, camera: &Camera, settings: &RenderSettings) -> Result<Frame, FrameError> {
        self.run_capture_frame_cancellable(scene, camera, settings, &|| false)
    }

    /// Como [`Self::run_capture_frame`], mas consulta `cancel` **entre as amostras**: o job do still
    /// (F1.11) encerra em ≤ 2 s depois do `render.cancel` mesmo com o RT em 8 raios por amostra.
    /// Devolve [`FrameError::Cancelled`] sem terminar as amostras restantes.
    pub fn run_capture_frame_cancellable(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        cancel: &dyn Fn() -> bool,
    ) -> Result<Frame, FrameError> {
        let prev_snapshot = self.capture_cloud_snapshot;
        self.capture_cloud_snapshot = prev_snapshot.or_else(|| self.cloud_preview_snapshot());
        let result = self.run_capture_frame_inner(scene, camera, settings, cancel);
        self.capture_cloud_snapshot = prev_snapshot;
        result
    }

    fn run_capture_frame_inner(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        cancel: &dyn Fn() -> bool,
    ) -> Result<Frame, FrameError> {
        #[cfg(feature = "native")]
        {
            let (target_w, target_h) = (self.width, self.height);
            let mut progress = |_done: u32, _total: u32| {};
            let mut opts = crate::captura_blocos::TiledCaptureOptions {
                target_w,
                target_h,
                explicit_samples: None,
                live: None,
                cancel,
                stop: &|| false,
                deadline_at: None,
                on_progress: &mut progress,
                run_final_oidn: true,
                base: None,
            };
            let res = self.run_tiled_capture(scene, camera, settings, &mut opts)?;
            Ok(res.frame)
        }
        #[cfg(not(feature = "native"))]
        {
            let mut state = self.begin_capture(scene, camera, settings, cancel)?;
            let samples = render_post::CAPTURE_JITTER_SAMPLES;
            let mut sums: Vec<u32> = Vec::new();
            let mut last = None;
            for _ in 0..samples {
                if cancel() {
                    return Err(FrameError::Cancelled);
                }
                let frame = self.capture_sample(scene, camera, settings, &mut state, cancel)?;
                if sums.is_empty() {
                    sums = vec![0; frame.pixels.len()];
                }
                for (sum, value) in sums.iter_mut().zip(&frame.pixels) {
                    *sum += u32::from(*value);
                }
                last = Some(frame);
            }
            let mut frame = last.ok_or(FrameError::EmptyFrame)?;
            frame.pixels = sums.iter().map(|sum| ((sum * 2 + samples) / (2 * samples)) as u8).collect();
            frame.stats.samples = samples;
            if let Ok(Some(denoised)) = self.finalize_still_with_ai_denoise(settings, state.frozen_ev()) {
                frame.pixels = denoised;
            }
            Ok(frame)
        }
    }

    /// Verdadeiro se o cache de nuvens e as tabelas físicas do céu já estão quentes para a captura.
    #[must_use]
    pub fn is_cloud_cache_warm(&self, settings: &RenderSettings, plan: &QualityPlan) -> bool {
        if !AtmospherePlan::from_settings(settings, plan.tier, true).for_production().clouds {
            return true;
        }
        let sky = SkyParams::from_settings(settings);
        if self.atmosphere_key != Some(SkyTablesKey::from_physics(&sky)) {
            return false;
        }
        self.atmosphere.as_ref().is_some_and(|link| !link.clouds_active() || link.cloud_cache_ready())
    }

    /// O cache de nuvens da captura já é uma geração completa do estado de `settings` (e da câmera)? Diferente de
    /// [`Self::is_cloud_cache_warm`], que aceita o cache "pronto" de uma hora/nuvens anteriores.
    pub fn capture_cloud_cache_current(&mut self, camera: &Camera, settings: &RenderSettings) -> bool {
        let plan = QualityPlan::for_capture(settings);
        let atmosphere_plan = AtmospherePlan::from_settings(settings, plan.tier, true).for_production();
        let work = crate::atmosphere_link::capture_cloud_work(settings, plan.tier, self.path_tracer_override);
        let camera_pos = [camera.position.x, camera.position.y, camera.position.z];
        let snapshot = self.capture_cloud_snapshot;
        self.atmosphere.as_mut().is_none_or(|link| {
            link.set_still_cloud_snapshot(snapshot);
            link.set_capture_cloud_work(work);
            link.still_cloud_cache_current(camera_pos, settings, &atmosphere_plan)
        })
    }

    /// Garante múltiplos passes completos do DDGI em captura still antes das amostras jitteradas (W37).
    #[allow(clippy::too_many_arguments)]
    fn prepare_capture_gi(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        plan: &QualityPlan,
        guard: &CapturePrepGuard<'_>,
        progress: &mut dyn FnMut(f64),
    ) -> Result<(), FrameError> {
        if !self.effective_gi_plan(plan.tier).enabled {
            return Ok(());
        }
        guard.check()?;
        progress(0.0);
        let (frame_sky, _hdri_state) = self.resolve_frame_sky(settings, &scene.lights);
        let sky = frame_sky.light_sky;
        let daylight = frame_sky.daylight;
        let night = 1.0 - daylight;
        let ground = ground_plane(settings, scene, camera.far);
        let ground_color = ground
            .material
            .as_ref()
            .map_or_else(|| srgb_hex_to_linear(&settings.ground.color), |mat| srgb_hex_to_linear(&mat.color));

        // Caminho rápido (G-repouso-2): se BVH, superfícies e volume DDGI já convergiram para esta
        // cena/câmera/iluminação durante o repouso da prévia, pula o preparo bloqueante por completo.
        let warm_already = if let (Some(rt_scene), Some(ddgi)) = (self.rt_scene.as_ref(), self.ddgi.as_ref()) {
            if rt_scene.tri_surfaces.is_some() {
                let ddgi_sky = ddgi_sky_params(
                    &sky,
                    frame_sky.atm_sky.sun_direction,
                    frame_sky.pre_exp_scale,
                    settings,
                    daylight,
                    self.last_interior_day,
                );
                let info = DdgiSceneLighting {
                    scene_hash: &scene.scene_hash,
                    scene_bounds: rt_scene.bounds,
                    camera_pos: camera.position,
                    enclosed: self.last_enclosed,
                    sky: &ddgi_sky,
                    night,
                    light_night_boost: frame_sky.light_night_boost,
                    ambient_strength: AMBIENT_STRENGTH,
                    gi_scale: settings.gi_intensity(),
                    point_light_count: scene.lights.len() as u32,
                    ground_enabled: ground.entity.is_some(),
                    ground_color,
                };
                ddgi.warm_for_capture(&info)
            } else {
                false
            }
        } else {
            false
        };
        if warm_already {
            progress(1.0);
            return Ok(());
        }

        // Um quadro inicial garante `rt_scene` (`tri_surfaces`), luzes e volume `ddgi` alocados.
        // Evita quadro descartável quando já alocados (não corrompe histórico de nuvens/AWB/exposição).
        let needs_alloc = self.rt_scene.as_ref().is_none_or(|rt| rt.tri_surfaces.is_none()) || self.ddgi.is_none();
        if needs_alloc {
            let prep = FrameOptions {
                sample: None,
                taa_on: false,
                exposure: ExposureFrame::Still { frozen_ev: Some(0.0) },
                rt_frame: 1,
                readback: Readback::None,
                gi_capture_freeze: false,
                deadline_at: guard.deadline_at,
            };
            self.render_once_cancellable(scene, camera, settings, plan, prep, guard.cancel)?;
        }
        let Some(rt_scene) = self.rt_scene.as_ref() else {
            return Ok(());
        };
        let Some((tri_surfaces, _)) = rt_scene.tri_surfaces.as_ref() else {
            return Ok(());
        };
        let Some(ddgi) = self.ddgi.as_mut() else {
            return Ok(());
        };
        ddgi.set_pre_exp_scale(frame_sky.pre_exp_scale);
        ddgi.set_max_radiance_override(if frame_sky.pre_exp_scale > 1.01 {
            Some(ddgi_night_max_radiance(frame_sky.pre_exp_stops, self.last_enclosure_sky_vis))
        } else {
            None
        });
        let ddgi_sky = ddgi_sky_params(
            &sky,
            frame_sky.atm_sky.sun_direction,
            frame_sky.pre_exp_scale,
            settings,
            daylight,
            self.last_interior_day,
        );
        let info = DdgiSceneLighting {
            scene_hash: &scene.scene_hash,
            scene_bounds: rt_scene.bounds,
            camera_pos: camera.position,
            enclosed: self.last_enclosed,
            sky: &ddgi_sky,
            night,
            light_night_boost: frame_sky.light_night_boost,
            ambient_strength: AMBIENT_STRENGTH,
            gi_scale: settings.gi_intensity(),
            point_light_count: scene.lights.len() as u32,
            ground_enabled: ground.entity.is_some(),
            ground_color,
        };
        if ddgi.warm_for_capture(&info) {
            progress(1.0);
            return Ok(());
        }
        let start_passes = ddgi.full_passes_done();
        let dispatches_per_pass = 2048_u32.div_ceil(DDGI_PROBES_CAPTURE).max(1);
        let total_steps = DDGI_CAPTURE_PASSES.saturating_mul(dispatches_per_pass).max(1);
        let mut steps_done = 0_u32;
        for _ in 0..DDGI_CAPTURE_PASSES {
            if ddgi.capture_passes_done(start_passes) {
                break;
            }
            for _ in 0..dispatches_per_pass {
                guard.check()?;
                let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("hestia.ddgi.prep"),
                });
                let desc = ddgi.begin_step(&self.gpu.queue, Tier::Capture, &info, Some((DDGI_PROBES_CAPTURE, DDGI_RAYS_CAPTURE)), 1);
                ddgi.encode_update(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    &desc,
                    &DdgiTraceInputs {
                        bvh: &rt_scene.bvh,
                        tri_surfaces,
                    },
                );
                self.gpu.queue.submit(Some(encoder.finish()));
                steps_done = steps_done.saturating_add(1);
                if steps_done.is_multiple_of(CAPTURE_PREP_GI_REPORT_EVERY) {
                    progress(f64::from(steps_done.min(total_steps)) / f64::from(total_steps));
                }
            }
            let _ = self.gpu.device.poll(wgpu::PollType::wait_indefinitely());
        }
        // A última etapa sempre fecha em 1,0 (mesmo quando o cache encerra antes do teto).
        progress(1.0);
        Ok(())
    }

    /// Atualiza o volume DDGI em passo contínuo e suave para quadros de vídeo com Sol dinâmico,
    /// sem quadro descartável e sem congelar o cache por dezenas de quadros.
    fn step_video_ddgi_smooth(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        plan: &QualityPlan,
        guard: &CapturePrepGuard<'_>,
    ) -> Result<(), FrameError> {
        if !self.effective_gi_plan(plan.tier).enabled {
            return Ok(());
        }
        let has_ready = self.rt_scene.as_ref().is_some_and(|rt| rt.tri_surfaces.is_some()) && self.ddgi.is_some();
        if !has_ready {
            return self.prepare_capture_gi(scene, camera, settings, plan, guard, &mut |_| {});
        }
        guard.check()?;
        let (frame_sky, _hdri_state) = self.resolve_frame_sky(settings, &scene.lights);
        let sky = frame_sky.light_sky;
        let daylight = frame_sky.daylight;
        let night = 1.0 - daylight;
        let ground = ground_plane(settings, scene, camera.far);
        let ground_color = ground
            .material
            .as_ref()
            .map_or_else(|| srgb_hex_to_linear(&settings.ground.color), |mat| srgb_hex_to_linear(&mat.color));

        let Some(rt_scene) = self.rt_scene.as_ref() else {
            return Ok(());
        };
        let Some((tri_surfaces, _)) = rt_scene.tri_surfaces.as_ref() else {
            return Ok(());
        };
        let Some(ddgi) = self.ddgi.as_mut() else {
            return Ok(());
        };
        ddgi.set_pre_exp_scale(frame_sky.pre_exp_scale);
        ddgi.set_max_radiance_override(if frame_sky.pre_exp_scale > 1.01 {
            Some(ddgi_night_max_radiance(frame_sky.pre_exp_stops, self.last_enclosure_sky_vis))
        } else {
            None
        });
        let ddgi_sky = ddgi_sky_params(
            &sky,
            frame_sky.atm_sky.sun_direction,
            frame_sky.pre_exp_scale,
            settings,
            daylight,
            self.last_interior_day,
        );
        let info = DdgiSceneLighting {
            scene_hash: &scene.scene_hash,
            scene_bounds: rt_scene.bounds,
            camera_pos: camera.position,
            enclosed: self.last_enclosed,
            sky: &ddgi_sky,
            night,
            light_night_boost: frame_sky.light_night_boost,
            ambient_strength: AMBIENT_STRENGTH,
            gi_scale: settings.gi_intensity(),
            point_light_count: scene.lights.len() as u32,
            ground_enabled: ground.entity.is_some(),
            ground_color,
        };
        let dispatches_per_pass = 2048_u32.div_ceil(DDGI_PROBES_CAPTURE).max(1);
        let mut pass = 0_u32;
        let mut target_passes = if ddgi.full_passes_done() == 0 { 6 } else { 1 };
        while pass < target_passes {
            let before = ddgi.full_passes_done();
            for _ in 0..dispatches_per_pass {
                guard.check()?;
                let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("hestia.ddgi.video_smooth"),
                });
                let mut desc = ddgi.begin_step(&self.gpu.queue, Tier::Capture, &info, Some((DDGI_PROBES_CAPTURE, 64)), 1);
                if ddgi.full_passes_done() >= 2 {
                    desc.hysteresis = 0.65;
                }
                ddgi.encode_update(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    &desc,
                    &DdgiTraceInputs {
                        bvh: &rt_scene.bvh,
                        tri_surfaces,
                    },
                );
                self.gpu.queue.submit(Some(encoder.finish()));
            }
            let _ = self.gpu.device.poll(wgpu::PollType::wait_indefinitely());
            if ddgi.full_passes_done() <= before && target_passes < 6 {
                target_passes = 6;
            }
            pass += 1;
        }
        Ok(())
    }

    /// Prepara um still (plano `for_capture`, cache de nuvens) e devolve o estado da acumulação.
    /// O índice de jitter recomeça em 1 a cada `begin_capture`: o arquivo é determinístico.
    ///
    /// W65: o EV da auto-exposição vem do pedido (o que a prévia aplicava no clique) ou, no mesmo
    /// grafo, do último quadro da prévia. Ele fica congelado desde a primeira amostra, então a
    /// captura reproduz a tonelagem exibida em vez de medir um quadro ainda não convergido.
    pub fn begin_capture(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        cancel: &dyn Fn() -> bool,
    ) -> Result<CaptureAccumulation, FrameError> {
        self.begin_capture_with_progress(scene, camera, settings, cancel, &mut |_, _| {})
    }

    /// Como [`Self::begin_capture`], relatando a fração de cada etapa de preparação (W75). O
    /// callback roda **antes** da primeira amostra: nuvens (quadros do cache) e luz indireta
    /// (passadas do DDGI) alimentam a barra em vez de deixá-la parada.
    pub fn begin_capture_with_progress(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        cancel: &dyn Fn() -> bool,
        progress: &mut dyn FnMut(CapturePrepStage, f64),
    ) -> Result<CaptureAccumulation, FrameError> {
        self.begin_capture_with_progress_and_deadline(scene, camera, settings, cancel, None, progress)
    }

    /// Como [`Self::begin_capture_with_progress`], respeitando `deadline_at` em cada passo de nuvens e GI.
    pub fn begin_capture_with_progress_and_deadline(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        cancel: &dyn Fn() -> bool,
        deadline_at: Option<Instant>,
        progress: &mut dyn FnMut(CapturePrepStage, f64),
    ) -> Result<CaptureAccumulation, FrameError> {
        self.still_hdr_accum = None;
        self.still_last_pt_ready = false;
        self.video_wind_time = None;
        if self.width != self.display_width || self.height != self.display_height {
            self.set_render_scale(render_post::upscale_cpu::MOVING_RENDER_SCALE_MAX_PCT);
        }
        if deadline_at.is_some_and(|at| Instant::now() >= at) {
            return Err(FrameError::Timeout);
        }
        let plan = QualityPlan::for_capture(settings);
        let frozen_ev = capture_frozen_ev(
            settings.atmosphere.exposure.effective_mode(),
            self.capture_exposure_ev,
            self.preview_exposure_ev,
        );
        let guard = CapturePrepGuard { cancel, deadline_at };
        let clouds_t0 = Instant::now();
        let clouds_result = self.prepare_capture_clouds(scene, camera, settings, &plan, &guard, &mut |fraction| {
            progress(CapturePrepStage::Clouds, fraction);
        });
        self.perfil.registrar("nuvens", clouds_t0.elapsed().as_secs_f64() * 1000.0);
        clouds_result?;
        // W37: o volume DDGI converge antes das amostras; em modo path tracing não é necessário.
        if !settings.quality.pathtrace_enabled() && !self.path_tracer_override.unwrap_or(false) {
            let gi_t0 = Instant::now();
            let gi_result = self.prepare_capture_gi(scene, camera, settings, &plan, &guard, &mut |fraction| {
                progress(CapturePrepStage::IndirectLight, fraction);
            });
            self.perfil.registrar("luz indireta", gi_t0.elapsed().as_secs_f64() * 1000.0);
            gi_result?;
        }
        Ok(CaptureAccumulation { plan, frozen_ev, samples: 0 })
    }

    /// Como [`Self::begin_capture`], mas continuando a partir de `seed_samples` já acumuladas no
    /// repouso em resolução igual (o índice de jitter avança de `seed_samples` em diante).
    pub fn begin_capture_with_seed_samples(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        seed_samples: u32,
        cancel: &dyn Fn() -> bool,
    ) -> Result<CaptureAccumulation, FrameError> {
        let mut state = self.begin_capture(scene, camera, settings, cancel)?;
        state.samples = seed_samples;
        Ok(state)
    }

    /// Inicia um quadro do job de vídeo offline (`G-video`), reaproveitando o mesmo `FrameGraph`
    /// (BVH, nuvens e DDGI já aquecidos) e travando `locked_ev` por todo o vídeo para não piscar.
    pub fn begin_video_frame(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        opts: VideoFrameOpts,
        cancel: &dyn Fn() -> bool,
    ) -> Result<CaptureAccumulation, FrameError> {
        self.still_hdr_accum = None;
        self.still_last_pt_ready = false;
        self.video_wind_time = opts
            .wind_time_sec
            .filter(|t| t.is_finite())
            .map(|t| (t, opts.wind_frame_dt_sec.max(1e-4), opts.samples_per_frame.max(1)));
        if self.width != self.display_width || self.height != self.display_height {
            self.set_render_scale(render_post::upscale_cpu::MOVING_RENDER_SCALE_MAX_PCT);
        }
        let plan = if opts.fast_plan {
            QualityPlan::for_preview(settings)
        } else {
            QualityPlan::for_capture(settings)
        };
        let frozen_ev = capture_frozen_ev(
            settings.atmosphere.exposure.effective_mode(),
            opts.locked_ev.or(self.capture_exposure_ev),
            self.preview_exposure_ev,
        );
        if let Some(link) = self.atmosphere.as_mut() {
            link.set_video_cloud_time_override(opts.cloud_time_override_s);
        }
        if opts.warm_resources || !opts.reuse_clouds || opts.dynamic_sun || !opts.reuse_ddgi_cache || self.ddgi.is_none() || self.rt_scene.is_none() {
            let guard = CapturePrepGuard { cancel, deadline_at: None };
            if opts.warm_resources || !opts.reuse_clouds {
                let clouds_t0 = Instant::now();
                let clouds_result = self.prepare_capture_clouds(scene, camera, settings, &plan, &guard, &mut |_| {});
                self.perfil.registrar("nuvens", clouds_t0.elapsed().as_secs_f64() * 1000.0);
                clouds_result?;
            }
            if !opts.fast_plan && !settings.quality.pathtrace_enabled() && !self.path_tracer_override.unwrap_or(false) {
                let gi_t0 = Instant::now();
                let gi_result = if opts.warm_resources || self.ddgi.is_none() || self.rt_scene.is_none() {
                    self.prepare_capture_gi(scene, camera, settings, &plan, &guard, &mut |_| {})
                } else if opts.dynamic_sun || !opts.reuse_ddgi_cache {
                    self.step_video_ddgi_smooth(scene, camera, settings, &plan, &guard)
                } else {
                    Ok(())
                };
                self.perfil.registrar("luz indireta", gi_t0.elapsed().as_secs_f64() * 1000.0);
                gi_result?;
            }
        }
        Ok(CaptureAccumulation { plan, frozen_ev, samples: 0 })
    }

    /// Semeia o acumulador HDR linear da captura a partir do histórico TAA convergido do repouso.
    pub fn seed_still_hdr_accum(&mut self, samples: u32, settings: &RenderSettings) {
        if samples == 0
            || settings.quality.pathtrace_enabled()
            || !settings.quality.ai_denoise_enabled()
            || !render_post::oidn::is_oidn_available()
            || !self.taa_valid
            || self.taa.dimensions() != (self.width, self.height)
        {
            return;
        }
        let recreate = self.still_hdr_accum.as_ref().is_none_or(|a| a.dimensions() != (self.width, self.height));
        if recreate {
            self.still_hdr_accum = Some(StillHdrAccumPass::new(&self.gpu.device, self.width, self.height));
        }
        if let Some(accum) = self.still_hdr_accum.as_mut() {
            let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("hestia.still.hdr_accum.seed"),
            });
            accum.accumulate_view(&self.gpu.device, &self.gpu.queue, &mut encoder, self.taa.output_view(), samples as f32, true);
            self.gpu.queue.submit(Some(encoder.finish()));
            self.still_last_pt_ready = false;
        }
    }

    /// Resolve o acumulador HDR linear para `targets.hdr` e libera o buffer temporário em VRAM.
    /// Devolve `false` quando não havia amostras HDR acumuladas (evita sobrescrever a média LDR).
    pub fn resolve_still_hdr_accum(&mut self) -> Result<bool, FrameError> {
        let Some(accum) = self.still_hdr_accum.take() else {
            return Ok(false);
        };
        if accum.total_weight() <= 0.0 || accum.dimensions() != (self.width, self.height) {
            return Ok(false);
        }
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.still.hdr_accum.resolve"),
        });
        accum.resolve_to_hdr(&self.gpu.device, &self.gpu.queue, &mut encoder, &self.targets.hdr.view);
        self.gpu.queue.submit(Some(encoder.finish()));
        self.gpu
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|error| FrameError::Gpu(error.to_string()))?;
        Ok(true)
    }

    /// Libera o buffer temporário do acumulador HDR linear (por exemplo, em erro ou cancelamento).
    pub fn clear_still_hdr_accum(&mut self) {
        self.still_hdr_accum = None;
    }

    /// Aquece antecipadamente os recursos e pipelines da prévia ao vivo (sombra, atmosfera, volume
    /// indireto e uploads iniciais da cena) enquanto a sessão carrega, evitando que o quadro 0 pague
    /// a compilação dos shaders.
    pub fn warm_preview_resources(&mut self, scene: &SceneSnapshot, camera: &Camera, settings: &RenderSettings) {
        let plan = QualityPlan::for_preview(settings);
        if plan.shadow.cascades > 0 {
            self.shadow.ensure(&mut self.gpu, &self.pipelines, plan.shadow.resolution, plan.shadow.cascades);
        }
        let gi = self.effective_gi_plan(plan.tier);
        self.ensure_ddgi(gi.enabled);
        let (frame_sky, _) = self.resolve_frame_sky(settings, &[]);
        let sky = frame_sky.atm_sky;
        ensure_atmosphere_link!(self, &sky);
        // Submete um quadro inicial de aquecimento descartado para compilar pipelines e subir a cena.
        let _ = self.run_preview_frame(scene, camera, settings);
        let _ = self.gpu.device.poll(wgpu::PollType::wait_indefinitely());
        while let Ok(Some(_)) = self.poll_preview_readback() {}
    }

    /// W75: cria em segundo plano, sem renderizar nem convergir, os recursos que **só** a captura
    /// usa: mapa de sombra no plano `for_capture` e o volume DDGI. O grafo em que isto roda é
    /// entregue ao job, de modo que a abertura da captura não recompile pipelines nem realoque
    /// essas texturas. Nenhum quadro da prévia é lido ou reaproveitado aqui; a semente quente do
    /// repouso (G-repouso) é outro caminho (`begin_capture_with_seed_samples`).
    pub fn warm_capture_resources(&mut self, settings: &RenderSettings) {
        let plan = QualityPlan::for_capture(settings);
        if plan.shadow.cascades > 0 {
            self.shadow.ensure(&mut self.gpu, &self.pipelines, plan.shadow.resolution, plan.shadow.cascades);
        }
        let gi = self.effective_gi_plan(plan.tier);
        self.ensure_ddgi(gi.enabled);
    }

    /// Ponto de extensão do aquecimento para o cache de nuvens: dispara a mesma geração usada pela
    /// captura (`prepare_capture_clouds`) com os settings/câmera correntes, sem duplicar a chave.
    pub fn aquecer_nuvens_da_captura(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        cancel: &dyn Fn() -> bool,
    ) -> Result<(), FrameError> {
        let plan = QualityPlan::for_capture(settings);
        let guard = CapturePrepGuard { cancel, deadline_at: None };
        self.prepare_capture_clouds_inner(scene, camera, settings, &plan, &guard, &mut |_| {}, true)
    }

    /// Compila todos os pipelines da captura executando um quadro mínimo descartado (64×36 px,
    /// 1 amostra) sobre uma cena sintética mínima (um triângulo opaco e um fino translúcido),
    /// sem subir as malhas, texturas ou vegetação da cena real na GPU secundária.
    #[cfg(feature = "native")]
    pub fn aquecer_pipelines_da_captura(
        &mut self,
        _scene: &SceneSnapshot,
        _camera: &Camera,
        settings: &RenderSettings,
        cancel: &dyn Fn() -> bool,
    ) -> Result<(), FrameError> {
        let (cena_min, cam_min) = cena_minima_aquecimento();
        let mut progresso = |_done: u32, _total: u32| {};
        let mut opts = crate::captura_blocos::TiledCaptureOptions {
            target_w: 64,
            target_h: 36,
            explicit_samples: Some(1),
            live: None,
            cancel,
            stop: &|| false,
            deadline_at: None,
            on_progress: &mut progresso,
            run_final_oidn: true,
            base: None,
        };
        let _ = self.run_tiled_capture(&cena_min, &cam_min, settings, &mut opts)?;
        // Descarta os recursos transitórios da cena sintética para não vazar VRAM/estado na captura real.
        self.tlas = None;
        self.tlas_key = None;
        self.rt_scene = None;
        self.cached_upload = None;
        self.cached_upload_sig = None;
        Ok(())
    }

    /// Uma amostra jitterada do still. A exposição automática mede o EV na primeira amostra e o
    /// reutiliza nas demais, para a média não oscilar com a adaptação de cada quadro.
    pub fn capture_sample(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        state: &mut CaptureAccumulation,
        cancel: &dyn Fn() -> bool,
    ) -> Result<Frame, FrameError> {
        self.capture_sample_with_deadline(scene, camera, settings, state, cancel, None)
    }

    /// Como [`Self::capture_sample`], respeitando `cancel` e `deadline_at` entre fatias de path tracing.
    pub fn capture_sample_with_deadline(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        state: &mut CaptureAccumulation,
        cancel: &dyn Fn() -> bool,
        deadline_at: Option<Instant>,
    ) -> Result<Frame, FrameError> {
        if cancel() {
            return Err(FrameError::Cancelled);
        }
        if deadline_at.is_some_and(|at| Instant::now() >= at) {
            return Err(FrameError::Timeout);
        }
        let index = state.samples;
        let options = FrameOptions {
            sample: Some(sample_index(index)),
            taa_on: false,
            exposure: ExposureFrame::Still { frozen_ev: state.frozen_ev },
            rt_frame: index + 1,
            readback: Readback::Sync,
            gi_capture_freeze: true,
            deadline_at,
        };
        let frame = self.render_once_cancellable(scene, camera, settings, &state.plan, options, cancel)?;
        state.frozen_ev = next_capture_ev(state.frozen_ev, frame.stats.exposure_ev.map(|ev| ev as f32));
        state.samples = state.samples.saturating_add(1);
        Ok(frame)
    }

    /// Predicado "este bloco do cache de nuvens aparece no quadro da câmera?" (com margem de um bloco e de 30 % do
    /// quadro). Só decide a qualidade da marcha do cache na captura: os pixels do quadro usam sempre a marcha completa.
    fn cloud_visible_blocks_fn(&self, camera: &Camera) -> impl Fn([u32; 4]) -> bool {
        use render_atmosphere::clouds_cache::{cloud_block_sees, direction_to_texel, CLOUD_CACHE_BLOCK, CLOUD_CACHE_HEIGHT, CLOUD_CACHE_WIDTH};
        const NDC_MARGIN: f32 = 1.3;
        let aspect = self.display_width as f32 / self.display_height.max(1) as f32;
        let view = camera.view_matrix();
        let projection = camera.projection_matrix(aspect, true);
        let vp = view.zip(projection).map(|(v, p)| p.mul_mat4(&v));
        let inv = vp.and_then(|m| m.inverse());
        let mut frustum_texels = Vec::new();
        if let Some(inv) = inv {
            for j in 0..=8_i32 {
                for i in 0..=8_i32 {
                    let nx = (i as f32 / 4.0 - 1.0) * NDC_MARGIN;
                    let ny = (j as f32 / 4.0 - 1.0) * NDC_MARGIN;
                    let p = inv.mul_vec4([nx, ny, 0.5, 1.0]);
                    if p[3].abs() < 1e-12 {
                        continue;
                    }
                    let d = [
                        p[0] / p[3] - camera.position.x,
                        p[1] / p[3] - camera.position.y,
                        p[2] / p[3] - camera.position.z,
                    ];
                    let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
                    if len > 1e-9 && d[2] >= 0.0 {
                        frustum_texels.push(direction_to_texel([d[0] / len, d[1] / len, d[2] / len], CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT));
                    }
                }
            }
        }
        move |rect: [u32; 4]| {
            let Some(vp) = vp else {
                // Câmera inválida: marcha completa em tudo (comportamento anterior).
                return true;
            };
            let in_frame = |dir: [f32; 3]| {
                let clip = vp.mul_vec4([dir[0], dir[1], dir[2], 0.0]);
                clip[3] > 1e-9 && (clip[0] / clip[3]).abs() <= NDC_MARGIN && (clip[1] / clip[3]).abs() <= NDC_MARGIN
            };
            cloud_block_sees(rect, CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, CLOUD_CACHE_BLOCK, &in_frame, &frustum_texels)
        }
    }

    fn is_sky_completely_occluded(&mut self, scene: &SceneSnapshot, camera: &Camera) -> bool {
        let pos_cm = [
            (camera.position.x * 100.0).round() as i32,
            (camera.position.y * 100.0).round() as i32,
            (camera.position.z * 100.0).round() as i32,
        ];
        if let Some((ref hash, cached_pos, occluded)) = self.sky_occlusion_cache {
            if hash == &scene.scene_hash && cached_pos == pos_cm {
                return occluded;
            }
        }
        let aspect = self.width.max(1) as f32 / self.height.max(1) as f32;
        let occluded = crate::cloud_occlusion::scene_sky_completely_occluded(scene, camera, aspect);
        self.sky_occlusion_cache = Some((scene.scene_hash.clone(), pos_cm, occluded));
        occluded
    }

    /// Enche o cache de direção das nuvens (e o mapa de sombra) só com os passes de nuvem, no mesmo relógio do still (o do
    /// projeto). Sem quadro completo, sem sombras e sem path tracer: o cache independe do quadro. Sem nuvens ligadas ou
    /// sem céu GPU, não há cache a esperar. A chave do cache é a mesma do quadro de captura (`still_cloud_job`), então o
    /// primeiro quadro seguinte encontra o cache pronto.
    #[allow(clippy::too_many_arguments)]
    fn prepare_capture_clouds(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        plan: &QualityPlan,
        guard: &CapturePrepGuard<'_>,
        progress: &mut dyn FnMut(f64),
    ) -> Result<(), FrameError> {
        self.prepare_capture_clouds_inner(scene, camera, settings, plan, guard, progress, false)
    }

    #[allow(clippy::too_many_arguments)]
    fn prepare_capture_clouds_inner(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        plan: &QualityPlan,
        guard: &CapturePrepGuard<'_>,
        progress: &mut dyn FnMut(f64),
        background_warmup: bool,
    ) -> Result<(), FrameError> {
        let profile_cloud = std::env::var_os("HESTIA_CAPTURE_PROFILE").is_some();
        let occ_t0 = Instant::now();
        let sky_occluded = self.is_sky_completely_occluded(scene, camera);
        let occ_ms = occ_t0.elapsed().as_secs_f64() * 1000.0;
        let wind_cfg = render_core::wind_params_from_scene(scene);
        let wind_dir = wind_cfg.dir;
        let cloud_settings = settings_with_scene_wind(scene, settings, &wind_cfg, wind_dir);
        let settings = cloud_settings.as_ref();
        // Mapas que a imagem da captura usa: pular radiação (Draft sem path tracing ou sala fechada)
        // ou sombra (`shadows.cloudShadow = false`). Em sala fechada, mantemos apenas o mapa de
        // sombra (64 blocos) para preservar bit-exatidão se houver frestas sub-pixel em quinas.
        let base_work = crate::atmosphere_link::capture_cloud_work(settings, plan.tier, self.path_tracer_override);
        let work = if sky_occluded {
            crate::atmosphere_link::CaptureCloudWork {
                radiance: false,
                shadow: base_work.shadow,
            }
        } else {
            base_work
        };
        if !sky_occluded && self.is_cloud_cache_warm(settings, plan) {
            // "Pronto" não basta: com a hora/as nuvens mudadas depois da última geração, o cache pronto é do estado antigo.
            let snapshot = self.capture_cloud_snapshot;
            let atmosphere_plan = AtmospherePlan::from_settings(settings, plan.tier, true).for_production();
            let camera_pos = [camera.position.x, camera.position.y, camera.position.z];
            let atual = self.atmosphere.as_mut().is_none_or(|link| {
                link.set_still_cloud_snapshot(snapshot);
                link.set_capture_cloud_work(work);
                link.still_cloud_cache_current(camera_pos, settings, &atmosphere_plan)
            });
            if atual {
                return Ok(());
            }
        }
        camera.validate().map_err(FrameError::InvalidCamera)?;
        progress(0.0);
        let (frame_sky, hdri_state) = self.resolve_frame_sky(settings, &[]);
        if hdri_state.as_ref().is_some_and(|hdri| hdri.use_as_lighting) {
            // Com o mapa 360 iluminando, a captura não compõe céu/nuvens físicos: o cache não entra.
            progress(1.0);
            return Ok(());
        }
        let sky = frame_sky.atm_sky;
        ensure_atmosphere_link!(self, &sky);
        let atmosphere_plan = AtmospherePlan::from_settings(settings, plan.tier, true).for_production();
        let camera_pos = [camera.position.x, camera.position.y, camera.position.z];
        let snapshot = self.capture_cloud_snapshot;
        if sky_occluded && !work.busy() {
            if let Some(link) = self.atmosphere.as_mut() {
                link.set_capture_cloud_work(work);
            }
            if profile_cloud {
                eprintln!("CLOUD_PREP skipped_enclosed=true ms={occ_ms:.1}");
            }
            progress(1.0);
            return Ok(());
        }
        if profile_cloud {
            eprintln!(
                "CLOUD_PREP skipped_enclosed={sky_occluded} radiance={} shadow={} occ_ms={occ_ms:.1}",
                work.radiance, work.shadow
            );
        }
        if !work.busy() {
            if let Some(link) = self.atmosphere.as_mut() {
                link.set_capture_cloud_work(work);
            }
            progress(1.0);
            return Ok(());
        }
        // Blocos do cache que a câmera vê (com margem): marcha completa; o resto só alimenta ambiente e reflexos.
        let visible_blocks = self.cloud_visible_blocks_fn(camera);
        let cloud_prep_t0 = Instant::now();
        let disk_hit = if let Some(link) = self.atmosphere.as_mut() {
            link.set_still_cloud_snapshot(snapshot);
            link.set_capture_cloud_work(work);
            link.try_load_still_cloud_disk_cache(
                &self.gpu.device,
                &self.gpu.queue,
                camera_pos,
                settings,
                &atmosphere_plan,
                work.radiance.then_some(&visible_blocks as &dyn Fn([u32; 4]) -> bool),
            )
        } else {
            false
        };
        if disk_hit {
            if let Some(link) = self.atmosphere.as_mut() {
                link.set_capture_visible_cloud_blocks(None);
            }
            if profile_cloud {
                eprintln!("CLOUD_PREP disk_hit=true steps=0 ms={:.1}", cloud_prep_t0.elapsed().as_secs_f64() * 1000.0);
            }
            progress(1.0);
            return Ok(());
        }
        let mut cloud_steps = 0_u32;
        let mut shadow_steps = 0_u32;
        let mut submit_ms = 0.0_f64;
        let mut poll_ms = 0.0_f64;
        let (max_steps, poll_every, cloud_budget, shadow_budget) = if background_warmup {
            (CAPTURE_CLOUD_PREP_MAX_FRAMES * 16, 1_u32, 1_u32, 1_u32)
        } else {
            (
                CAPTURE_CLOUD_PREP_MAX_FRAMES,
                CAPTURE_PREP_CLOUD_REPORT_EVERY,
                render_atmosphere::clouds_cache::CLOUD_CACHE_BLOCKS_PER_FRAME,
                render_atmosphere::clouds_cache::CLOUD_SHADOW_BLOCKS_PER_FRAME,
            )
        };
        for step in 0..max_steps {
            guard.check()?;
            let Some(link) = self.atmosphere.as_mut() else {
                // Céu GPU indisponível: o gradiente analítico não tem cache de nuvens.
                break;
            };
            link.set_still_cloud_snapshot(snapshot);
            link.set_capture_cloud_work(work);
            let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("hestia.capture.cloud-prep"),
            });
            let visivel = work.radiance && step == 0;
            let st0 = Instant::now();
            let ran = link.encode_still_cloud_cache_step_with_budget(
                &self.gpu.device,
                &self.gpu.queue,
                &mut encoder,
                camera_pos,
                settings,
                &atmosphere_plan,
                visivel.then_some(&visible_blocks as &dyn Fn([u32; 4]) -> bool),
                cloud_budget,
                shadow_budget,
            );
            self.gpu.queue.submit(Some(encoder.finish()));
            submit_ms += st0.elapsed().as_secs_f64() * 1000.0;
            if let Some(r) = ran {
                cloud_steps += r.cloud_blocks;
                shadow_steps += r.shadow_blocks;
            }
            if ran.is_none() || link.cloud_cache_ready() {
                break;
            }
            if (step + 1).is_multiple_of(poll_every) {
                // Limita a fila e o tempo de cada submissão (timeout do driver) sem esperar a cada passo.
                let pt0 = Instant::now();
                let _ = self.gpu.device.poll(wgpu::PollType::wait_indefinitely());
                poll_ms += pt0.elapsed().as_secs_f64() * 1000.0;
                progress((f64::from(step + 1) / f64::from(max_steps)).min(0.99));
                if background_warmup {
                    guard.check()?;
                    // Cede uma fatia de quadro à fila da prévia ao vivo entre blocos do aquecimento.
                    std::thread::sleep(std::time::Duration::from_millis(15));
                }
            }
        }
        let pt0 = Instant::now();
        let _ = self.gpu.device.poll(wgpu::PollType::wait_indefinitely());
        poll_ms += pt0.elapsed().as_secs_f64() * 1000.0;
        if background_warmup {
            guard.check()?;
        }
        let save_t0 = Instant::now();
        if let Some(link) = self.atmosphere.as_ref() {
            link.save_still_cloud_disk_cache(&self.gpu.queue, camera_pos, settings, &atmosphere_plan);
        }
        let save_ms = save_t0.elapsed().as_secs_f64() * 1000.0;
        if let Some(link) = self.atmosphere.as_mut() {
            // A prévia volta a gerar o cache com marcha completa em todos os blocos.
            link.set_capture_visible_cloud_blocks(None);
        }
        if profile_cloud {
            eprintln!(
                "CLOUD_PREP disk_hit=false cloud_blocks={cloud_steps} shadow_blocks={shadow_steps} submit_ms={submit_ms:.1} poll_ms={poll_ms:.1} save_ms={save_ms:.1} total_ms={:.1}",
                cloud_prep_t0.elapsed().as_secs_f64() * 1000.0
            );
        }
        progress(1.0);
        Ok(())
    }

    /// Frame com plano explícito: sombra (cascatas, resolução, taps do PCSS) vem de `plan.shadow`.
    /// O TAA (F4.5) roda com preset ≥ medium e `temporalAA` ligado; nesse caso a projeção jittera.
    /// O `ldr` é lido de forma síncrona (still/exemplos); a prévia usa [`Self::run_preview_frame`].
    pub fn run_frame_with_plan(&mut self, scene: &SceneSnapshot, camera: &Camera, settings: &RenderSettings, plan: &QualityPlan) -> Result<Frame, FrameError> {
        self.run_once_with_plan(scene, camera, settings, plan, Readback::Sync)
    }

    /// Executa um frame completo na prévia garantindo escala interna explícita (`50..=100 %`),
    /// usado nos benchmarks e testes de qualidade em movimento (`G-upscale`).
    pub fn run_frame_with_render_scale(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        scale_pct: u32,
    ) -> Result<Frame, FrameError> {
        self.set_render_scale(scale_pct);
        self.run_once_with_plan(scene, camera, settings, &QualityPlan::for_preview(settings), Readback::Sync)
    }

    /// Quadro da **prévia** com leitura em anel (W33c): submete a cópia do frame N e devolve o
    /// `Frame` com `pixels` vazio (o quadro N−1 é retirado por [`Self::poll_preview_readback`]
    /// no começo do tique). Nunca espera a GPU terminar, exceto quando os três buffers do anel
    /// estão ocupados.
    pub fn run_preview_frame(&mut self, scene: &SceneSnapshot, camera: &Camera, settings: &RenderSettings) -> Result<Frame, FrameError> {
        self.run_preview_frame_com_economia(scene, camera, settings, Economia::CHEIO)
    }

    /// Quadro da prévia com o orçamento W60 (`0..3`). A captura continua usando
    /// [`Economia::CHEIO`] dentro de [`Self::render_once`], independentemente deste valor.
    pub fn run_preview_frame_com_economia(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        economia: Economia,
    ) -> Result<Frame, FrameError> {
        self.run_preview_frame_com_repouso(scene, camera, settings, economia, &PlanoRepouso::inativo())
    }

    /// Quadro da prévia com orçamento W60 e escada de refino em repouso (G-repouso).
    pub fn run_preview_frame_com_repouso(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        economia: Economia,
        repouso: &PlanoRepouso,
    ) -> Result<Frame, FrameError> {
        self.economia = if repouso.forca_resolucao_cheia {
            repouso.economia_override.unwrap_or(economia)
        } else {
            economia
        };
        self.repouso = *repouso;
        self.video_wind_time = None;
        if !repouso.congelar_exposicao {
            self.idle_frozen_ev = None;
        }
        let base_plan = QualityPlan::for_preview(settings);
        let plan = plan_para_repouso(settings, base_plan, repouso);
        let readback = if self.present.is_some() { Readback::Present } else { Readback::Async };
        let result = self.run_once_with_plan(scene, camera, settings, &plan, readback);
        // Garante que uma chamada subsequente de capture/frame comum não herde estado de repouso.
        self.repouso = PlanoRepouso::inativo();
        result
    }

    /// Versão sem readback de pixels do [`Self::run_preview_frame_com_repouso`]: espelha o caminho
    /// nativo (`Readback::Present`, zero cópia GPU→CPU de 8 MB) para bancos de fluidez em GPU.
    pub fn run_preview_frame_sem_readback(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        economia: Economia,
        repouso: &PlanoRepouso,
    ) -> Result<Frame, FrameError> {
        self.economia = if repouso.forca_resolucao_cheia {
            repouso.economia_override.unwrap_or(economia)
        } else {
            economia
        };
        self.repouso = *repouso;
        self.video_wind_time = None;
        if !repouso.congelar_exposicao {
            self.idle_frozen_ev = None;
        }
        let base_plan = QualityPlan::for_preview(settings);
        let plan = plan_para_repouso(settings, base_plan, repouso);
        let result = self.run_once_with_plan(scene, camera, settings, &plan, Readback::ExposureOnly);
        self.repouso = PlanoRepouso::inativo();
        result
    }

    /// Etapas que o próximo quadro da prévia dispensa se a câmera estiver andando.
    pub fn set_cortes_movimento(&mut self, cortes: CortesMovimento) {
        self.cortes_movimento = cortes;
    }

    /// Diz que cena e ajustes são os mesmos enquanto `marca` não mudar: com a câmera andando, poupa a conferência de
    /// todas as entidades a cada quadro.
    pub fn set_cena_marca(&mut self, marca: Option<u64>) {
        self.cena_marca = marca;
    }

    /// Aguarda a conclusão do trabalho submetido na fila da GPU sem ler pixels.
    pub fn aguardar_gpu(&self) -> Result<(), FrameError> {
        self.gpu
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|error| FrameError::Gpu(error.to_string()))?;
        Ok(())
    }

    fn run_once_with_plan(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        plan: &QualityPlan,
        readback: Readback,
    ) -> Result<Frame, FrameError> {
        let (orc_taa, mut capped_plan) = if let Some(orc) = self.preview_orcamento_nivel {
            (orc.taa, Self::aplicar_orcamento_no_plano_preview(*plan, orc))
        } else {
            (true, *plan)
        };
        if let Some(lado) = self.memoria_texture_max_side {
            capped_plan.texture_max_side = capped_plan.texture_max_side.min(lado);
        }
        let progressive = self.repouso.acumulando && ((settings.quality.temporal_aa && orc_taa) || self.repouso.use_path_tracer);
        let taa_on = (taa_enabled(settings, &capped_plan) && orc_taa) || progressive;
        let upscaling_moving = taa_on && (self.width < self.display_width || self.height < self.display_height) && !self.repouso.em_repouso();
        let boosted_plan = crate::repouso::plan_para_upscale_em_movimento(capped_plan, upscaling_moving);
        let plan = &boosted_plan;
        let sample = if taa_on {
            let index = if progressive {
                sample_index_progressive(self.repouso.amostra_indice)
            } else if self.repouso.use_capture_plan {
                sample_index(self.repouso.amostra_indice)
            } else {
                sample_index(self.jitter_frame)
            };
            self.jitter_frame = self.jitter_frame.wrapping_add(1);
            Some(index)
        } else {
            None
        };
        let rt_frame = if self.repouso.use_capture_plan {
            self.repouso.amostra_indice.saturating_add(1)
        } else if taa_on {
            self.jitter_frame.max(1)
        } else {
            1
        };
        // O contador de jitter já foi incrementado: `jitter_frame` vale o índice deste quadro + 1 (≥ 1).
        let options = FrameOptions {
            sample,
            taa_on,
            exposure: ExposureFrame::Preview,
            rt_frame,
            readback,
            gi_capture_freeze: false,
            deadline_at: None,
        };
        self.render_once(scene, camera, settings, plan, options)
    }

    /// Sincroniza as texturas da cena com o uploader antes do upload (F2.2b).
    #[cfg(feature = "native")]
    fn sync_textures(&mut self, scene: &SceneSnapshot) -> Vec<SceneWarning> {
        self.textures.sync(&mut self.uploader, &scene.textures)
    }

    /// Build web: sem sistema de arquivos, toda textura cai para o fator do material.
    #[cfg(not(feature = "native"))]
    fn sync_textures(&mut self, _scene: &SceneSnapshot) -> Vec<SceneWarning> {
        Vec::new()
    }

    /// Um frame do grafo. `options.sample` é o índice 1-based de Halton do jitter (`None`: sem
    /// jitter); `options.taa_on` liga o passe `taa`; `options.exposure` diz se é prévia ou still.
    fn render_once(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        plan: &QualityPlan,
        options: FrameOptions,
    ) -> Result<Frame, FrameError> {
        self.render_once_cancellable(scene, camera, settings, plan, options, &|| false)
    }

    fn render_once_cancellable(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        plan: &QualityPlan,
        options: FrameOptions,
        cancel: &dyn Fn() -> bool,
    ) -> Result<Frame, FrameError> {
        let FrameOptions {
            sample,
            taa_on,
            exposure,
            rt_frame,
            readback,
            gi_capture_freeze,
            deadline_at,
        } = options;
        let started = Instant::now();
        camera.validate().map_err(FrameError::InvalidCamera)?;
        let aspect = self.display_width as f32 / self.display_height as f32;
        let view = camera.view_matrix().ok_or_else(|| FrameError::InvalidCamera("view singular".to_owned()))?;
        let projection = camera
            .projection_matrix(aspect, true)
            .ok_or_else(|| FrameError::InvalidCamera("projeção singular".to_owned()))?;
        let view_projection = projection.mul_mat4(&view);
        let inv_view_projection = view_projection
            .inverse()
            .ok_or_else(|| FrameError::InvalidCamera("view-projection sem inversa".to_owned()))?;
        let (depth_a, depth_b) = camera.depth_reconstruction(true);
        let (frame_sky, hdri_state) = self.resolve_frame_sky(settings, &scene.lights);
        let sky = frame_sky.light_sky;
        let daylight = frame_sky.daylight;
        self.last_pre_exp_stops = frame_sky.pre_exp_stops;
        self.last_night_look_strength = frame_sky.night_look_strength;
        self.last_sunset_k = frame_sky.sunset_k;
        self.last_sunset_local_tonemap = frame_sky.sunset_local_tonemap;
        self.last_highlight_compress = frame_sky.highlight_compress;
        self.last_warm_wb = frame_sky.warm_wb;
        self.last_has_lamps = frame_sky.has_lamps;
        self.last_daylight = frame_sky.daylight;
        self.last_sun_up = frame_sky.atm_sky.sun_direction[2] > -0.004;
        let still = matches!(exposure, ExposureFrame::Still { .. });
        let repouso = if still { PlanoRepouso::inativo() } else { self.repouso };
        let cortes = if still || repouso.em_repouso() {
            CortesMovimento::NENHUM
        } else {
            self.cortes_movimento
        };
        // Apenas a captura still muda para o cache estático de direções de nuvens (`clouds.encode`);
        // na prévia (em movimento ou repouso) as nuvens vivas (`CLOUD_LIVE_PREVIEW`) mantêm o quadro
        // em ~2–3 ms sem picos de 200 ms nem troca brusca de exposição/luminância ao parar.
        let cloud_capture_mode = still;
        let atmosphere_tier = if still {
            plan.tier
        } else if repouso.em_repouso() {
            Tier::Medium
        } else {
            plan.tier
        };
        let mut atmosphere_plan = AtmospherePlan::from_settings(settings, atmosphere_tier, cloud_capture_mode).for_production();
        if cortes.tem(CortesMovimento::NEVOA) {
            atmosphere_plan.fog = false;
        }

        // F2.8 (gancho do chão): entidade e material sintéticos sobem com a cena; a cena não muda.
        let ground = ground_plane(settings, scene, camera.far);
        let ground_color = ground
            .material
            .as_ref()
            .map_or_else(|| srgb_hex_to_linear(&settings.ground.color), |mat| srgb_hex_to_linear(&mat.color));
        // W68: o multiplicador global (0..4, 0 quando desligadas) entra na intensidade antes do upload
        // (e controla também o acendimento das lâmpadas visíveis); com o padrão 1 a lista do projeto é
        // usada sem cópia e a saída é a de antes.
        let artificial_scale = settings.artificial_light_scale() * frame_sky.pre_exp_scale;
        let mut scaled_lights = Vec::new();
        let scene_lights = if artificial_scale == 1.0 {
            scene.lights.as_slice()
        } else {
            scaled_lights.clone_from(&scene.lights);
            render_core::scene::scale_artificial_lights(&mut scaled_lights, artificial_scale);
            scaled_lights.as_slice()
        };
        let base_lamp_scale = settings.artificial_light_scale();
        let mut base_lamp_lights = Vec::new();
        let lamp_source_lights = if (base_lamp_scale - artificial_scale).abs() < 1e-6 {
            scene_lights
        } else if base_lamp_scale == 1.0 {
            scene.lights.as_slice()
        } else {
            base_lamp_lights.clone_from(&scene.lights);
            render_core::scene::scale_artificial_lights(&mut base_lamp_lights, base_lamp_scale);
            base_lamp_lights.as_slice()
        };
        let lamp_key = crate::lamp_mesh::visible_lamps_cache_key(lamp_source_lights);
        if lamp_key != self.lamp_cache_key {
            if lamp_key == 0 {
                self.lamp_entities.clear();
                self.lamp_materials.clear();
            } else {
                let (ents, mats) = crate::lamp_mesh::build_visible_lamps(lamp_source_lights);
                self.lamp_entities = ents;
                self.lamp_materials = mats;
            }
            self.lamp_cache_key = lamp_key;
        }
        let (extra_entities_buf, extra_materials_buf): (Vec<_>, Vec<_>);
        let (extra_entities, extra_materials) = if self.lamp_entities.is_empty() {
            (ground.entity.as_slice(), ground.material.as_slice())
        } else {
            let mut ents = Vec::with_capacity(usize::from(ground.entity.is_some()) + self.lamp_entities.len());
            ents.extend(ground.entity.iter().cloned());
            ents.extend(self.lamp_entities.iter().cloned());
            let mut mats = Vec::with_capacity(usize::from(ground.material.is_some()) + self.lamp_materials.len());
            mats.extend(ground.material.iter().cloned());
            mats.extend(self.lamp_materials.iter().cloned());
            extra_entities_buf = ents;
            extra_materials_buf = mats;
            (extra_entities_buf.as_slice(), extra_materials_buf.as_slice())
        };
        let lamp_emissive_scale = settings.lamp_brightness() * frame_sky.pre_exp_scale;
        let tex_cfg = settings.effective_textures();
        let upload_cfg = render_raster::MaterialUploadConfig {
            texture_max_side: plan.texture_max_side,
            normal_strength: tex_cfg.normal_strength as f32,
            global_anti_tiling: tex_cfg.anti_tiling,
            emissive_scale: lamp_emissive_scale,
            veg_bark_max_side: if still { plan.texture_max_side } else { plan.texture_max_side.min(512) },
            veg_near_tri_budget: if still { u32::MAX } else { 1_200_000 },
            veg_lod_dist_scale: self.veg_lod_dist_scale_override.unwrap_or(if still { 2.5 } else { 1.0 }),
        };
        let chave_igual = self.cena_marca.filter(|_| !still).map(|marca| ChaveCenaIgual {
            marca,
            longe: camera.far.to_bits(),
            luzes: artificial_scale.to_bits(),
            lampadas: lamp_key,
            envio: crate::dirty_scene::upload_config_signature(upload_cfg),
        });
        let guardada = self.assinatura_guardada.filter(|(chave, _, _)| Some(*chave) == chave_igual);
        let (upload_sig, textures_sig) = guardada.map_or_else(
            || {
                (
                    crate::dirty_scene::compute_upload_signature(scene, extra_entities, extra_materials, scene_lights, upload_cfg),
                    crate::dirty_scene::textures_signature(&scene.textures),
                )
            },
            |(_, envio, texturas)| (envio, texturas),
        );
        self.assinatura_guardada = chave_igual.map(|chave| (chave, upload_sig, textures_sig));
        let mut upload_change = upload_sig.diff_from(self.cached_upload_sig);
        if self.cached_upload.as_ref().is_none_or(|(_, _, _, _, ts)| *ts != textures_sig) {
            upload_change = crate::dirty_scene::UploadChange::Full;
        }
        let mut materials_changed = false;
        let mut shadow_mask_changed = false;
        let perfil_upload_t0 = crate::perfil_edicao::iniciar();
        let perfil_upload_modo = match upload_change {
            crate::dirty_scene::UploadChange::None => "nenhum",
            crate::dirty_scene::UploadChange::MaterialFactorsOnly => "material_factors_only",
            crate::dirty_scene::UploadChange::TransformsOnly => "transforms_only",
            crate::dirty_scene::UploadChange::GeometryPartial => "geometry_partial",
            crate::dirty_scene::UploadChange::Full => "full",
        };
        let texture_warnings = match upload_change {
            crate::dirty_scene::UploadChange::None => Vec::new(),
            crate::dirty_scene::UploadChange::TransformsOnly | crate::dirty_scene::UploadChange::GeometryPartial => {
                let stats = self.scene_tlas.sync_scene(scene);
                let changed_ids: std::collections::HashSet<String> = stats.moved_or_changed_ids.into_iter().collect();
                self.last_partial_bounds = [stats.removed_bounds, stats.added_bounds];
                let partial_ok = self.cached_upload.as_ref().and_then(|(prev_up, prev_set, prev_fold, _, _)| {
                    let new_up =
                        self.uploader
                            .upload_scene_partial(&mut self.gpu, scene, extra_entities, extra_materials, prev_up, &changed_ids, upload_cfg)?;
                    let new_bounds = new_up
                        .entities
                        .iter()
                        .filter(|entity| crate::ground::casts_shadow(&entity.id))
                        .map(|entity| entity.bounds_world)
                        .reduce(union_bounds);
                    Some((std::sync::Arc::new(new_up), std::sync::Arc::clone(prev_set), *prev_fold, new_bounds))
                });
                if let Some((new_up, mat_set, fold, new_bounds)) = partial_ok {
                    self.cached_upload = Some((new_up, mat_set, fold, new_bounds, textures_sig));
                    self.cached_upload_sig = Some(upload_sig);
                    Vec::new()
                } else {
                    // Fallback automático no meio da edição: se o caminho parcial falhar, sobe cena completa.
                    let texture_warnings = self.sync_textures(scene);
                    let new_upload = self
                        .uploader
                        .upload_scene_with_config(&mut self.gpu, scene, extra_entities, extra_materials, upload_cfg);
                    let new_fold = materials_table_fold(&new_upload.materials);
                    let new_set = std::sync::Arc::new(self.pipelines.material_set(&self.gpu, &new_upload.materials));
                    let new_bounds = new_upload
                        .entities
                        .iter()
                        .filter(|entity| crate::ground::casts_shadow(&entity.id))
                        .map(|entity| entity.bounds_world)
                        .reduce(union_bounds);
                    materials_changed = self.last_materials_fold.is_some_and(|prev| prev != new_fold);
                    shadow_mask_changed = match self.cached_upload.as_ref() {
                        Some((_, prev_set, _, _, _)) => prev_set.transparent != new_set.transparent || prev_set.alpha_mask != new_set.alpha_mask,
                        None => true,
                    };
                    self.cached_upload = Some((std::sync::Arc::new(new_upload), new_set, new_fold, new_bounds, textures_sig));
                    self.cached_upload_sig = Some(upload_sig);
                    let _ = self.scene_tlas.sync_scene(scene);
                    self.last_partial_bounds = [None, None];
                    texture_warnings
                }
            }
            crate::dirty_scene::UploadChange::MaterialFactorsOnly => {
                let texture_warnings = self.sync_textures(scene);
                let new_upload = self
                    .uploader
                    .upload_scene_with_config(&mut self.gpu, scene, extra_entities, extra_materials, upload_cfg);
                let new_fold = materials_table_fold(&new_upload.materials);
                let reused_set = self.cached_upload.as_ref().and_then(|(_, mat_set, prev_fold, prev_bounds, _)| {
                    if self.pipelines.update_material_buffer(&self.gpu.queue, mat_set, &new_upload.materials) {
                        Some((std::sync::Arc::clone(mat_set), *prev_fold, *prev_bounds))
                    } else {
                        None
                    }
                });
                if let Some((mat_set, prev_fold, prev_bounds)) = reused_set {
                    materials_changed = prev_fold != new_fold;
                    self.cached_upload = Some((std::sync::Arc::new(new_upload), mat_set, new_fold, prev_bounds, textures_sig));
                } else {
                    let new_set = std::sync::Arc::new(self.pipelines.material_set(&self.gpu, &new_upload.materials));
                    let new_bounds = new_upload
                        .entities
                        .iter()
                        .filter(|entity| crate::ground::casts_shadow(&entity.id))
                        .map(|entity| entity.bounds_world)
                        .reduce(union_bounds);
                    shadow_mask_changed = match self.cached_upload.as_ref() {
                        Some((_, prev_set, _, _, _)) => prev_set.transparent != new_set.transparent || prev_set.alpha_mask != new_set.alpha_mask,
                        None => true,
                    };
                    materials_changed = self.last_materials_fold.is_some_and(|prev| prev != new_fold);
                    self.cached_upload = Some((std::sync::Arc::new(new_upload), new_set, new_fold, new_bounds, textures_sig));
                }
                self.cached_upload_sig = Some(upload_sig);
                texture_warnings
            }
            crate::dirty_scene::UploadChange::Full => {
                let texture_warnings = self.sync_textures(scene);
                let new_upload = self
                    .uploader
                    .upload_scene_with_config(&mut self.gpu, scene, extra_entities, extra_materials, upload_cfg);
                let new_fold = materials_table_fold(&new_upload.materials);
                let new_set = std::sync::Arc::new(self.pipelines.material_set(&self.gpu, &new_upload.materials));
                let new_bounds = new_upload
                    .entities
                    .iter()
                    .filter(|entity| crate::ground::casts_shadow(&entity.id))
                    .map(|entity| entity.bounds_world)
                    .reduce(union_bounds);
                materials_changed = self.last_materials_fold.is_some_and(|prev| prev != new_fold);
                shadow_mask_changed = match self.cached_upload.as_ref() {
                    Some((_, prev_set, _, _, _)) => prev_set.transparent != new_set.transparent || prev_set.alpha_mask != new_set.alpha_mask,
                    None => true,
                };
                self.cached_upload = Some((std::sync::Arc::new(new_upload), new_set, new_fold, new_bounds, textures_sig));
                self.cached_upload_sig = Some(upload_sig);
                let _ = self.scene_tlas.sync_scene(scene);
                self.last_partial_bounds = [None, None];
                texture_warnings
            }
        };
        if !matches!(upload_change, crate::dirty_scene::UploadChange::None) {
            crate::perfil_edicao::registrar_upload(perfil_upload_modo, crate::perfil_edicao::decorrido_ms(perfil_upload_t0));
        }
        let (upload_arc, material_set_arc, materials_fold, static_bounds, _) = self.cached_upload.as_ref().expect("cached_upload preenchido acima");
        let upload_arc = std::sync::Arc::clone(upload_arc);
        let material_set_arc = std::sync::Arc::clone(material_set_arc);
        let upload = upload_arc.as_ref();
        let material_set = material_set_arc.as_ref();
        let materials_fold = *materials_fold;
        let static_bounds = *static_bounds;
        self.last_materials_fold = Some(materials_fold);
        if shadow_mask_changed {
            self.shadow_cache_key = None;
            self.last_shadow_frame = None;
        }
        if materials_changed {
            if let Some(pt) = self.path_tracer.as_mut() {
                pt.reset();
            }
            self.path_tracer_state_key = None;
        }
        let wind_cfg = render_core::wind_params_from_scene(scene);
        let wind_dir = if wind_cfg.follow_sun {
            let sx = frame_sky.light_sky.sun_direction[0];
            let sy = frame_sky.light_sky.sun_direction[1];
            let sl = (sx * sx + sy * sy).sqrt();
            if sl > 1e-4 {
                [sx / sl, sy / sl]
            } else {
                wind_cfg.dir
            }
        } else {
            wind_cfg.dir
        };
        let wind_active = wind_cfg.enabled && wind_cfg.intensity > 1e-4;
        let video_wind = self.video_wind_time.filter(|_| wind_active);
        let video_wind_sample = video_wind.map(|(t_base, frame_dt, spp)| {
            let s_idx = rt_frame.saturating_sub(1);
            let raw_t = if wind_cfg.motion_blur && spp >= 2 {
                let off = if s_idx % 2 == 0 { -0.25 * frame_dt } else { 0.25 * frame_dt };
                t_base + off
            } else {
                t_base
            };
            let t_cur = if wind_cfg.loop_sec > 1e-4 && wind_cfg.loop_sec.is_finite() {
                raw_t.rem_euclid(wind_cfg.loop_sec)
            } else {
                raw_t.max(0.0)
            };
            let t_prev = if wind_cfg.loop_sec > 1e-4 && wind_cfg.loop_sec.is_finite() {
                (t_cur - frame_dt).rem_euclid(wind_cfg.loop_sec)
            } else {
                (t_cur - frame_dt).max(0.0)
            };
            (t_cur, t_prev)
        });
        let wind_uniform_params = [wind_cfg.gust, wind_cfg.loop_sec, 0.0, 0.0];
        let pt_video_no_vel = still
            && (!taa_on || settings.quality.pathtrace_enabled() || self.path_tracer_override.unwrap_or(false))
            && !passes_de_pos(settings, plan.tier).motion_blur;
        let (inst_wind, wind_moving) = if let Some((t_cur, t_prev)) = video_wind_sample {
            self.last_wind_instant = None;
            let eff_prev_t = if pt_video_no_vel { t_cur } else { t_prev };
            (
                InstancedWindUniform {
                    wind: [wind_dir[0], wind_dir[1], wind_cfg.intensity, t_cur],
                    prev_wind: [wind_dir[0], wind_dir[1], wind_cfg.intensity, eff_prev_t],
                    params: wind_uniform_params,
                },
                true,
            )
        } else if let Some(t_det) = wind_cfg.time_sec {
            self.last_wind_instant = None;
            let strength = if wind_active { wind_cfg.intensity } else { 0.0 };
            let freeze_step = still || repouso.em_repouso() || repouso.acumulando || !wind_active;
            let prev_t = if freeze_step { t_det } else { (t_det - 1.0 / 30.0).max(0.0) };
            (
                InstancedWindUniform {
                    wind: [wind_dir[0], wind_dir[1], strength, t_det],
                    prev_wind: [wind_dir[0], wind_dir[1], strength, prev_t],
                    params: wind_uniform_params,
                },
                !freeze_step,
            )
        } else {
            // Por padrão (`windPreviewLive == false`), a prévia mantém pose estática e não invalida
            // cache de sombra nem TAA/repouso, preservando ~155 fps.
            let live_preview_wind = wind_cfg.preview_live && wind_active && !still && !self.freeze_preview_cloud_clock;
            if !live_preview_wind {
                self.last_wind_instant = None;
                let frozen_t = if still || repouso.em_repouso() || repouso.acumulando || !wind_cfg.preview_live {
                    0.0
                } else {
                    self.wind_time_s
                };
                (
                    InstancedWindUniform {
                        wind: [wind_dir[0], wind_dir[1], 0.0, frozen_t],
                        prev_wind: [wind_dir[0], wind_dir[1], 0.0, frozen_t],
                        params: wind_uniform_params,
                    },
                    false,
                )
            } else {
                self.prev_wind_time_s = self.wind_time_s;
                let dt = self.last_wind_instant.map_or(0.016_f32, |t| t.elapsed().as_secs_f32().clamp(0.008, 0.05));
                let next_t = self.wind_time_s + dt;
                self.wind_time_s = if wind_cfg.loop_sec > 1e-4 && wind_cfg.loop_sec.is_finite() {
                    next_t.rem_euclid(wind_cfg.loop_sec)
                } else {
                    next_t % 10_000.0
                };
                self.last_wind_instant = Some(Instant::now());
                (
                    InstancedWindUniform {
                        wind: [wind_dir[0], wind_dir[1], wind_cfg.intensity, self.wind_time_s],
                        prev_wind: [wind_dir[0], wind_dir[1], wind_cfg.intensity, self.prev_wind_time_s],
                        params: wind_uniform_params,
                    },
                    true,
                )
            }
        };
        let frustum = render_raster::Frustum::from_view_projection(&view_projection);
        let instanced_list = self.instanced.prepare(
            &self.gpu,
            &self.pipelines,
            &mut self.uploader,
            scene,
            upload_cfg,
            camera.position,
            &frustum,
            inst_wind,
        );
        if wind_moving && !instanced_list.batches.is_empty() && rt_frame <= 1 {
            self.shadow_cache_key = None;
            self.wind_shadow_frame = self.wind_shadow_frame.wrapping_add(1);
        }
        let grass_src_key = GrassFieldCache::source_key(scene, |id| self.uploader.image_revision(id));
        if self.grass_source_key != Some(grass_src_key) {
            self.grass_cache = Some(GrassFieldCache::build(scene, self.uploader.cpu_images()));
            self.grass_source_key = Some(grass_src_key);
        }
        let prev_grass = self.grass_state.take();
        self.grass_state = self.grass_cache.as_ref().and_then(|cache| {
            self.grass
                .ensure_state(&self.gpu, cache, [camera.position.x, camera.position.y, camera.position.z], prev_grass)
        });
        let culling = cull(&upload.entities, &frustum);
        // F2.8: separa o chão do mundo dos desenhos do projeto (a CSM, o BVH do RT e a cena seguem com ele).
        let (ground_draws, project_draws): (Vec<_>, Vec<_>) = if GROUND_MASK_ENABLED {
            culling.visible.iter().cloned().partition(|entity| entity.id == GROUND_ENTITY_ID)
        } else {
            (Vec::new(), culling.visible.clone())
        };
        let material_set_ref = material_set;
        let _ = material_set_ref;
        // G-sombras: seleção das camadas de sombra pelas luzes que tocam o frustum.
        let mut light_packs = self.lights.upload_in_frustum(
            &self.gpu.queue,
            scene_lights,
            [camera.position.x, camera.position.y, camera.position.z],
            &frustum,
        );
        // G-luminarias: aplica textura e camadas dos perfis IES apenas quando a cena pede IES.
        let ies_key = crate::ies_loader::ies_cache_key(scene_lights);
        if ies_key != 0 {
            if self.ies_cache_key != Some(ies_key) {
                self.ies_pack = crate::ies_loader::resolve_scene_ies(scene_lights, None).1;
                self.lights.upload_ies_texture(&self.gpu.queue, &self.ies_pack);
                self.ies_cache_key = Some(ies_key);
            }
            self.lights.stamp_ies(&self.gpu.queue, &mut light_packs, &self.ies_pack);
        }
        let point_light_count = light_packs.point.lights.len() as u32;
        if let Some(ddgi) = self.ddgi.as_ref() {
            ddgi.upload_probe_lights(&self.gpu.queue, scene_lights);
        }
        let shadow_light_count = light_packs.shadow.len() as u32;

        // Ficha W66: a câmera está dentro de um volume fechado? Seis raios de eixo contra as caixas
        // do projeto (o chão sintético não conta como face). Num cômodo fechado os termos de céu não
        // podem iluminar como se fossem exterior (véu) e a auto-exposição não clareia além do teto.
        // Tudo puro e determinístico: `render_raster::interior`.
        let enclosure_faces = render_raster::interior::enclosure_faces(
            [camera.position.x, camera.position.y, camera.position.z],
            upload
                .entities
                .iter()
                .filter(|entity| crate::ground::casts_shadow(&entity.id))
                .map(|entity| entity.bounds_world),
        );
        // Noite: a cena noturna já está calibrada (W46/W52) e não usa o céu — mantém a visibilidade
        // de céu aberto e não recebe o teto de EV.
        let interior_day = enclosure_faces >= render_raster::interior::INTERIOR_MIN_FACES && daylight >= INTERIOR_DAYLIGHT_MIN;
        self.last_interior_day = interior_day;
        self.last_enclosed = enclosure_faces >= render_raster::interior::INTERIOR_MIN_FACES;
        self.last_enclosure_sky_vis = render_raster::interior::sky_visibility_factor(enclosure_faces);
        let ddgi_sky = ddgi_sky_params(&sky, frame_sky.atm_sky.sun_direction, frame_sky.pre_exp_scale, settings, daylight, interior_day);
        self.last_depth_ab = [depth_a, depth_b];
        let sky_visibility_for_frame = if interior_day {
            render_raster::interior::sky_visibility_factor(enclosure_faces)
        } else {
            1.0
        };
        let exposure_ev_cap = frame_sky.night_ev_cap.unwrap_or_else(|| exposure_ev_cap_for(interior_day));

        // Sombra do sol (F2.4): cascatas da câmera e volume em profundidade do AABB da cena inteira
        // (casters fora do frustum também projetam). Sombra desligada ⇒ nenhuma cascata.
        // W26b: o chão sintético não entra como caster nem no AABB do volume: é auxiliar de
        // visibilidade e, a 1 cm do piso, escureceria justamente o que cobre (`ground::casts_shadow`).
        // Ele continua receptor (está no GBuffer), então a sombra de contato do projeto nele fica.
        let shadows_enabled = settings.shadows.enabled && plan.shadow.cascades > 0;
        let scene_bounds = if shadows_enabled {
            match (static_bounds, self.instanced.visible_world_bounds(scene)) {
                (Some(a), Some(b)) => Some(union_bounds(a, b)),
                (a, b) => a.or(b),
            }
        } else {
            None
        };
        let shadow_cache_target = if shadows_enabled {
            let prev_res = self.shadow.resolution();
            self.shadow.ensure(&mut self.gpu, &self.pipelines, plan.shadow.resolution, plan.shadow.cascades);
            if self.shadow.resolution() != prev_res {
                self.shadow_cache_key = None;
                self.last_shadow_frame = None;
            }
            Some(ShadowCacheKey::from_frame(
                &scene.scene_hash,
                ground.entity.is_some(),
                &plan.shadow,
                aspect,
                sky.sun_direction,
                camera,
                &material_set.transparent,
            ))
        } else {
            self.shadow_cache_key = None;
            self.last_shadow_frame = None;
            None
        };
        let shadow_frame = if shadows_enabled {
            build_shadow_frame(camera, aspect, sky.sun_direction, plan.shadow.resolution, plan.shadow.cascades, scene_bounds)
        } else {
            None
        };

        // F4.3: BVH de mundo (só o projeto, como a CSM; o chão nunca oclui — `ground::casts_shadow`)
        // só se a geometria mudou.
        let rt_samples = if shadows_enabled { plan.rt_shadow_samples } else { 0 };
        let sun = {
            let d = sky.sun_direction;
            let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().max(1e-12);
            [d[0] / len, d[1] / len, d[2] / len]
        };
        // W19a: a sombra das luzes usa o mesmo BVH, então ele também é construído quando há luzes com
        // `castShadow` mesmo em preset sem RT do Sol (interior em prévia). Sem BVH, o passe novo não
        // roda e a máscara fica desligada (comportamento de hoje).
        let mut gi_plan = self.effective_gi_plan(plan.tier);
        if !still
            && self
                .preview_orcamento_nivel
                .is_some_and(|orc| matches!(orc.gi, render_core::niveis::ModoGi::Desligado))
        {
            gi_plan.enabled = false;
        }
        let pt_wanted = self.path_tracer_override.unwrap_or_else(|| {
            if still {
                settings.quality.pathtrace_enabled()
            } else {
                repouso.use_path_tracer
            }
        });
        let light_shadow_wanted = shadows_enabled && shadow_light_count > 0 && !pt_wanted;
        let rt_bvh_needed = rt_samples > 0 || light_shadow_wanted || gi_plan.enabled || pt_wanted;
        let need_surfaces = gi_plan.enabled || pt_wanted;
        self.world_cache.definir_medias(self.uploader.image_means());
        let async_bvh = !still && matches!(readback, Readback::Async | Readback::Present | Readback::ExposureOnly);
        // Prévia: se nenhuma entidade mudou desde o BVH em uso, não remonta nem faz hash de centenas de milhares
        // de triângulos a cada quadro (custava ~120 ms por quadro numa cena de 300 mil triângulos).
        let rt_inalterado = rt_bvh_needed
            && async_bvh
            && self.rt_scene.as_ref().is_some_and(|rt_scene| {
                !rt_scene.has_glass
                    && (!need_surfaces || rt_scene.tri_surfaces.is_some())
                    && (self
                        .cena_marca
                        .is_some_and(|marca| self.raios_conferidos == Some((marca, rt_scene.key, need_surfaces)))
                        || self.world_cache.chave_se_inalterada(scene, need_surfaces) == Some(rt_scene.key))
            });
        self.raios_conferidos = match (rt_inalterado, self.cena_marca, self.rt_scene.as_ref()) {
            (true, Some(marca), Some(rt_scene)) => Some((marca, rt_scene.key, need_surfaces)),
            _ => None,
        };
        // Prévia com o BVH novo ainda em construção: o anterior segue em uso. Sem ele, a indireta e as sombras das luzes
        // apagavam por instantes a cada edição e a sala inteira clareava de azul.
        let mut bvh_anterior = false;
        let rt_skip = if !rt_bvh_needed || rt_inalterado {
            None
        } else {
            let perfil_peca_t0 = crate::perfil_edicao::iniciar();
            let (mut world, mut surfaces_opt, tri_has_glass) = if pt_wanted && still {
                let (w, s, hg) =
                    self.world_cache
                        .pathtrace_triangles_and_surfaces_with_lamps(scene, &self.lamp_entities, &self.lamp_materials, lamp_emissive_scale);
                (w, Some(s), hg)
            } else {
                let (w, s) = self.world_cache.opaque_triangles_and_surfaces(scene, need_surfaces);
                (w, s, false)
            };
            crate::perfil_edicao::registrar_raios_peca(crate::perfil_edicao::decorrido_ms(perfil_peca_t0));
            if pt_wanted && still {
                if let (Some(cache), Some(surfs)) = (self.grass_cache.as_ref().filter(|c| c.any_enabled), surfaces_opt.as_mut()) {
                    let prev_tris = world.indices.len();
                    if self.video_wind_time.is_some() {
                        // Em vídeo, o gramado 3D já anima por vértice no G-buffer primário; evita reconstruir o BVH estático por quadro.
                        append_grass_capture_geometry(
                            cache,
                            [camera.position.x, camera.position.y, camera.position.z],
                            Some(&frustum),
                            &mut world.positions,
                            &mut world.indices,
                            &mut surfs.surfaces,
                        );
                        if world.indices.len() > prev_tris {
                            world.key = world.key.wrapping_mul(0x0000_0100_0000_01b3) ^ (world.indices.len() as u64);
                        }
                    } else if let Some((t_cur, _)) = video_wind_sample {
                        append_grass_capture_geometry_with_wind(
                            cache,
                            [camera.position.x, camera.position.y, camera.position.z],
                            Some(&frustum),
                            Some((&wind_cfg, t_cur, wind_dir)),
                            &mut world.positions,
                            &mut world.indices,
                            &mut surfs.surfaces,
                        );
                        if world.indices.len() > prev_tris {
                            world.key = world.key.wrapping_mul(0x0000_0100_0000_01b3) ^ (world.indices.len() as u64) ^ u64::from(t_cur.to_bits());
                        }
                    } else {
                        append_grass_capture_geometry(
                            cache,
                            [camera.position.x, camera.position.y, camera.position.z],
                            Some(&frustum),
                            &mut world.positions,
                            &mut world.indices,
                            &mut surfs.surfaces,
                        );
                        if world.indices.len() > prev_tris {
                            world.key = world.key.wrapping_mul(0x0000_0100_0000_01b3) ^ (world.indices.len() as u64);
                        }
                    }
                }
            }
            if world.indices.is_empty() {
                self.rt_scene = None;
                self.rt_async.clear_in_flight();
                Some("cena sem triângulos opacos para o BVH da sombra RT")
            } else if async_bvh {
                let mut upload_failed = false;
                if let Some(finished) = self.rt_async.poll() {
                    if finished.key == world.key {
                        let perfil_conj_t0 = crate::perfil_edicao::iniciar();
                        let uploaded = finished
                            .bvh
                            .and_then(|bvh| GpuBvh::upload(&self.gpu, &bvh, &finished.world.positions, &finished.world.indices).ok());
                        let tri_surfaces = finished.surfaces.as_ref().map(|s| upload_tri_surfaces(&self.gpu, &s.surfaces));
                        self.rt_builds += 1;
                        upload_failed = uploaded.is_none();
                        self.rt_scene = uploaded.map(|bvh| RtScene {
                            key: world.key,
                            bvh,
                            bounds: finished.world.bounds,
                            triangulos: crate::caixas_mudanca::resumo(&finished.world.positions, &finished.world.indices),
                            tri_surfaces,
                            surf_key: finished.surfaces.as_ref().map_or(0, |s| s.key),
                            has_glass: false,
                            portals: None,
                        });
                        crate::perfil_edicao::registrar_raios_conjunto(crate::perfil_edicao::decorrido_ms(perfil_conj_t0));
                    }
                }
                if self
                    .rt_scene
                    .as_ref()
                    .is_none_or(|rt_scene| rt_scene.key != world.key || rt_scene.has_glass != tri_has_glass)
                {
                    if upload_failed {
                        self.rt_scene = None;
                        Some("BVH da sombra RT não coube (pilha ou limite de compute)")
                    } else {
                        // Já no primeiro quadro, antes de o BVH novo existir, a composição sabe onde a luz antiga não vale.
                        if let (Some(rt_scene), Some(ddgi)) = (self.rt_scene.as_ref(), self.ddgi.as_mut()) {
                            if rt_scene.key != world.key && self.mudanca_vista != world.key {
                                self.mudanca_vista = world.key;
                                // Caminho rápido (Bloco 1): se a mudança veio de atualização parcial, usa as AABBs
                                // exatas das entidades alteradas (evita ordenar milhões de triângulos no fio principal).
                                let caixas = if self.last_partial_bounds[0].is_some() || self.last_partial_bounds[1].is_some() {
                                    self.last_partial_bounds
                                } else {
                                    let novos = crate::caixas_mudanca::resumo(&world.positions, &world.indices);
                                    crate::caixas_mudanca::diferenca(&rt_scene.triangulos, &novos)
                                };
                                self.last_partial_bounds = [None, None];
                                ddgi.notar_mudanca(caixas);
                            }
                        }
                        self.rt_async.submit(world, surfaces_opt);
                        bvh_anterior = self.rt_scene.as_ref().is_some_and(|rt_scene| !need_surfaces || rt_scene.tri_surfaces.is_some());
                        if bvh_anterior {
                            None
                        } else {
                            self.rt_scene = None;
                            Some("BVH da sombra RT em construção em segundo plano")
                        }
                    }
                } else {
                    if need_surfaces {
                        if let (Some(rt_scene), Some(surfaces)) = (self.rt_scene.as_mut(), surfaces_opt.as_ref()) {
                            if rt_scene.tri_surfaces.is_none() || rt_scene.surf_key != surfaces.key {
                                let (buf, bytes) = upload_tri_surfaces(&self.gpu, &surfaces.surfaces);
                                rt_scene.tri_surfaces = Some((buf, bytes));
                                rt_scene.surf_key = surfaces.key;
                            }
                        }
                    }
                    None
                }
            } else {
                self.rt_async.clear_in_flight();
                if self
                    .rt_scene
                    .as_ref()
                    .is_none_or(|rt_scene| rt_scene.key != world.key || rt_scene.has_glass != tri_has_glass)
                {
                    let built = Bvh::build(&world.positions, &world.indices).ok();
                    let uploaded = built.and_then(|bvh| GpuBvh::upload(&self.gpu, &bvh, &world.positions, &world.indices).ok());
                    self.rt_builds += 1;
                    self.rt_scene = uploaded.map(|bvh| RtScene {
                        key: world.key,
                        bvh,
                        bounds: world.bounds,
                        triangulos: crate::caixas_mudanca::resumo(&world.positions, &world.indices),
                        tri_surfaces: None,
                        surf_key: 0,
                        has_glass: tri_has_glass,
                        portals: None,
                    });
                }
                if need_surfaces {
                    if let (Some(rt_scene), Some(surfaces)) = (self.rt_scene.as_mut(), surfaces_opt.as_ref()) {
                        if rt_scene.tri_surfaces.is_none() || rt_scene.surf_key != surfaces.key {
                            let (buf, bytes) = upload_tri_surfaces(&self.gpu, &surfaces.surfaces);
                            rt_scene.tri_surfaces = Some((buf, bytes));
                            rt_scene.surf_key = surfaces.key;
                        }
                    }
                }
                self.rt_scene.is_none().then_some("BVH da sombra RT não coube (pilha ou limite de compute)")
            }
        };
        if rt_bvh_needed {
            let want_dynamic = video_wind_sample.is_some();
            let want_tlas_key = (scene.scene_hash.clone(), materials_fold);
            let need_rebuild = self.tlas_key.as_ref() != Some(&want_tlas_key) || (want_dynamic && !self.tlas_dynamic_built);
            if need_rebuild {
                if want_dynamic {
                    let (tlas_cpu, dyn_state) = build_tlas_cpu_with_dynamic(scene, self.uploader.cpu_images(), true);
                    self.tlas = if tlas_cpu.params.instance_count == 0 && tlas_cpu.params.static_alpha_count == 0 {
                        None
                    } else {
                        Some(TlasGpu::upload(&self.gpu, &tlas_cpu))
                    };
                    self.tlas_dynamic = dyn_state;
                    self.tlas_dynamic_built = true;
                } else {
                    let tlas_cpu = build_tlas_cpu_cached(scene, self.uploader.cpu_images(), &mut self.tlas_blas_cache);
                    self.tlas = if tlas_cpu.params.instance_count == 0 && tlas_cpu.params.static_alpha_count == 0 {
                        None
                    } else {
                        Some(TlasGpu::upload_reusing(&self.gpu, &tlas_cpu, self.tlas.as_ref()))
                    };
                    self.tlas_dynamic = None;
                    self.tlas_dynamic_built = false;
                }
                self.tlas_key = Some(want_tlas_key);
            }
            if let (Some((t_cur, _)), Some(tlas), Some(dyn_state)) = (video_wind_sample, self.tlas.as_mut(), self.tlas_dynamic.as_mut()) {
                let fast_single_tlas = video_wind.is_some_and(|(_, _, spp)| spp <= 2 && rt_frame > 1);
                if !fast_single_tlas {
                    let t_eval = video_wind.map_or(t_cur, |(t_base, _, spp)| if spp <= 2 { t_base } else { t_cur });
                    let focal_px = 0.5 * self.height as f32 / (0.5 * camera.fov_y).tan().max(1e-4);
                    tlas.update_dynamic_tlas(
                        &self.gpu.queue,
                        dyn_state,
                        &wind_cfg,
                        t_eval,
                        wind_dir,
                        [camera.position.x, camera.position.y, camera.position.z],
                        focal_px,
                    );
                }
            }
        }
        if pt_wanted && self.path_tracer.is_none() && !self.path_tracer_failed {
            match PathTracerPass::new(&mut self.gpu, self.width, self.height) {
                Ok(mut pass) => {
                    pass.set_sky_seen_view(self.sky_seen.view().clone());
                    self.path_tracer = Some(pass);
                }
                Err(_) => self.path_tracer_failed = true,
            }
        }
        // Passe da indireta no repouso: criado na primeira parada e refeito quando o tamanho interno muda.
        let idle_fits = self.idle_rt.as_ref().is_some_and(|pass| pass.matches(self.width, self.height));
        if self.idle_rt.is_some() && !idle_fits {
            self.drop_idle_rt();
        }
        // A compilação começa assim que há cena com raios (mesmo em movimento) e nunca bloqueia o quadro: até
        // ficar pronta, a prévia parada segue com DDGI + SSR.
        let idle_rt_possible = !still && self.idle_rt_enabled && self.rt_scene.is_some() && self.idle_rt_failed != Some((self.width, self.height));
        if idle_rt_possible && self.idle_rt.is_none() && self.idle_rt_pipelines.is_none() {
            let compile = self.idle_rt_compile.get_or_insert_with(|| IdleRtPass::compile_in_background(&mut self.gpu));
            match compile.poll() {
                Ok(Some(pipelines)) => {
                    self.idle_rt_pipelines = Some(pipelines);
                    self.idle_rt_compile = None;
                }
                Ok(None) => {}
                Err(_) => {
                    self.idle_rt_compile = None;
                    self.idle_rt_failed = Some((self.width, self.height));
                }
            }
        }
        if idle_rt_possible && repouso.acumulando && self.idle_rt.is_none() && self.idle_rt_pipelines.is_some() {
            let pipelines = self.idle_rt_pipelines.take().expect("pipelines prontos");
            match IdleRtPass::with_pipelines(&mut self.gpu, pipelines, self.width, self.height) {
                Ok(mut pass) => {
                    pass.set_sky_seen_view(self.sky_seen.view().clone());
                    self.gpu.texture_bytes += pass.texture_bytes();
                    self.ssr
                        .set_idle_specular_views(Some(pass.glass_view().clone()), Some(pass.opaque_view().clone()));
                    self.idle_rt = Some(pass);
                }
                Err(_) => self.idle_rt_failed = Some((self.width, self.height)),
            }
        }
        if !still && repouso.acumulando && self.idle_rt.is_some() {
            self.update_idle_scene(scene, lamp_emissive_scale, async_bvh);
        }
        // O volume DDGI pode nascer depois do passe (BVH assíncrono): a ligação é refeita a cada quadro.
        if let (Some(idle), Some(ddgi)) = (self.idle_rt.as_ref(), self.ddgi.as_mut()) {
            ddgi.set_idle_diffuse_view(Some(idle.diffuse_view().clone()));
        }
        let pt_ready = pt_wanted && self.path_tracer.is_some() && self.rt_scene.as_ref().is_some_and(|rt_scene| rt_scene.tri_surfaces.is_some());
        if !pt_ready {
            if let Some(pt) = self.path_tracer.as_mut() {
                pt.reset();
            }
            self.path_tracer_state_key = None;
        }
        let effective_taa_on = taa_on && !pt_ready;

        // Jitter (F4.5) desloca a projeção em NDC; o GBuffer remove esse deslocamento na velocidade.
        // Primeiro frame: a anterior é a atual ⇒ velocidade zero.
        let ddgi_ready = !pt_ready && self.ddgi.is_some() && gi_plan.enabled && self.rt_scene.as_ref().is_some_and(|rt_scene| rt_scene.tri_surfaces.is_some());
        // O volume já montado continua valendo na imagem mesmo sem o BVH do quadro.
        let ddgi_compoe = ddgi_ready || (!still && !pt_ready && gi_plan.enabled && self.ddgi.as_ref().is_some_and(DdgiLink::tem_luz));
        if !still && repouso.em_repouso() {
            if !self.idle_ddgi_frozen && ddgi_ready {
                let rt_scene = self.rt_scene.as_ref().expect("rt_scene validado");
                let ddgi = self.ddgi.as_ref().expect("ddgi validado");
                let info = DdgiSceneLighting {
                    scene_hash: &scene.scene_hash,
                    scene_bounds: rt_scene.bounds,
                    camera_pos: camera.position,
                    enclosed: self.last_enclosed,
                    sky: &ddgi_sky,
                    night: 1.0 - daylight,
                    light_night_boost: frame_sky.light_night_boost,
                    ambient_strength: AMBIENT_STRENGTH,
                    gi_scale: settings.gi_intensity(),
                    point_light_count: scene.lights.len() as u32,
                    ground_enabled: ground.entity.is_some(),
                    ground_color,
                };
                if ddgi.warm_for_capture(&info) && !(info.enclosed && ddgi.interior_incompleto()) {
                    self.idle_ddgi_frozen = true;
                    self.idle_ddgi_lock_frame = Some(repouso.amostra_indice);
                }
            }
        } else {
            self.idle_ddgi_frozen = false;
            self.idle_ddgi_lock_frame = None;
        }
        let gi_capture_freeze = gi_capture_freeze || (!still && repouso.em_repouso() && self.idle_ddgi_frozen);
        let jitter = sample.map_or([0.0, 0.0], |index| jitter_ndc(index, self.width, self.height));
        let jittered_vp = apply_jitter(&view_projection, jitter);
        let prev_jittered_vp = self.prev_view_proj.unwrap_or(jittered_vp);
        let prev_jitter = self.prev_jitter.unwrap_or(jitter);
        let shadow_temporal_frame = if taa_on || still { (rt_frame % 65_536) as f32 } else { 0.0 };
        let mut uniforms = FrameUniforms {
            view_proj: mat4_to_uniform(&jittered_vp),
            inv_view_proj: mat4_to_uniform(&inv_view_projection),
            camera_pos: [camera.position.x, camera.position.y, camera.position.z, 1.0],
            sun_dir: [sky.sun_direction[0], sky.sun_direction[1], sky.sun_direction[2], shadow_temporal_frame],
            sun_color: [sky.sun_color[0], sky.sun_color[1], sky.sun_color[2], 1.0],
            sky_zenith: [ddgi_sky.zenith[0], ddgi_sky.zenith[1], ddgi_sky.zenith[2], 1.0],
            sky_horizon: [ddgi_sky.horizon[0], ddgi_sky.horizon[1], ddgi_sky.horizon[2], frame_sky.daylight],
            depth_ab: [depth_a, depth_b, GROUND_MASK_TOLERANCE_M, GROUND_MASK_DEPTH_STEPS],
            // Sem GI no quadro (BVH/volume ainda não prontos: abertura ou 1ª prévia depois de carregar o projeto) o
            // preenchimento de céu do interior é a única luz indireta (e o volume só vale depois da 1ª passada completa); com os 12 % da W66 (calibrados para o
            // interior COM sondas) a sala aparecia a ~63 % do brilho final por 1–2 s, bem mais em cenas grandes.
            lighting: [
                AMBIENT_STRENGTH,
                interior_sky_visibility_without_gi(
                    sky_visibility_for_frame,
                    interior_day,
                    ddgi_compoe && self.ddgi.as_ref().is_some_and(DdgiLink::tem_luz),
                ),
                0.0,
                frame_sky.light_night_boost,
            ],
            screen: [self.width as f32, self.height as f32, 1.0 / self.width as f32, 1.0 / self.height as f32],
            prev_view_proj: mat4_to_uniform(&prev_jittered_vp),
            jitter: [jitter[0], jitter[1], prev_jitter[0], prev_jitter[1]],
        };
        // Histórico do TAA: reinicia sem histórico válido, em corte de cena, salto ou entrada limpa de estágio.
        let camera_moving = self.taa_camera.is_some_and(|prev| distance(prev, camera.position) > 0.002)
            || self.prev_unjittered_vp.is_some_and(|prev_vp| prev_vp != view_projection);
        let camera_jump = self.taa_camera.is_some_and(|previous| distance(previous, camera.position) > TAA_CAMERA_JUMP_M);
        let scene_cut = self.taa_scene.as_ref() != Some(&scene.scene_hash);
        let reset = !self.taa_valid || camera_jump || scene_cut || materials_changed || repouso.limpar_acumulacao;
        if reset {
            self.idle_rt_valid = false;
            self.idle_ao_valid = false;
            if !still || scene_cut {
                self.volumetric_frame = 0;
            }
            self.ssr_frame = 0;
            if !self.idle_ddgi_frozen {
                self.idle_ddgi_lock_frame = None;
            }
        }
        if still || !repouso.acumulando {
            self.idle_ao_valid = false;
        }
        // W32: aquecimento do histórico temporal. Conta o frame do reset como o primeiro de
        // `TAA_HALTON_SAMPLES`; sem TAA (draft/still) não há histórico a aquecer.
        self.taa_warmup = if taa_on {
            if reset {
                TAA_HALTON_SAMPLES
            } else {
                self.taa_warmup.saturating_sub(1)
            }
        } else {
            0
        };
        // Reprojeção do céu: `prev · inv(cur)` sem jitter (o céu não escreve velocidade no GBuffer).
        // O GI (F5.1) também reprojeta com a view-projection **sem jitter** do quadro anterior.
        let prev_unjittered_vp = self.prev_unjittered_vp.unwrap_or(view_projection);
        let reproj = prev_unjittered_vp.mul_mat4(&inv_view_projection);
        self.prev_view_proj = Some(jittered_vp);
        self.prev_jitter = Some(jitter);
        self.prev_unjittered_vp = Some(view_projection);
        self.taa_scene = Some(scene.scene_hash.clone());
        self.taa_camera = Some(camera.position);
        self.gpu.queue.write_buffer(&self.frame_uniform, 0, bytemuck::bytes_of(&uniforms));
        // W60: a captura (still) é sempre qualidade cheia, mesmo que a prévia esteja no nível 3.
        let economia = if still {
            Economia::CHEIO
        } else if repouso.forca_resolucao_cheia {
            repouso.economia_override.unwrap_or(self.economia)
        } else {
            self.economia
        };
        // O EV (e, por tabela, o balanço de branco) só congela depois que o GI assentou: congelar no 1º degrau do
        // repouso (0,25 s) fixava a exposição/cor medidas com o volume DDGI ainda vazio (cena azulada e sem
        // rebatimento) e a imagem final, já com GI, ficava quente e escura em relação à captura.
        let gi_assentado = self.ddgi.as_ref().is_none_or(|ddgi| ddgi.full_passes_done() >= 2);
        if !still && repouso.congelar_exposicao && self.idle_frozen_ev.is_none() {
            if let Some(ev) = self.preview_exposure_ev.filter(|value| value.is_finite() && gi_assentado) {
                self.idle_frozen_ev = Some(ev);
            }
        } else if still || !repouso.congelar_exposicao {
            self.idle_frozen_ev = None;
        }
        let frozen_ev = match exposure {
            ExposureFrame::Still { frozen_ev } => frozen_ev,
            ExposureFrame::Preview => self.idle_frozen_ev,
        };
        let exposure_mode = settings.atmosphere.exposure.effective_mode();
        let auto_exposure = exposure_mode.is_auto();
        // W14a/W21b: decide os nós de pós antes de montar o uniform (a grade assume saturação/vinheta
        // e o DOF/motion blur dependem do preset).
        let mut pos = passes_de_pos(settings, plan.tier);
        if !still && self.preview_orcamento_nivel.is_some_and(|orc| !orc.bloom) {
            pos.bloom_down = false;
        }
        if cortes.tem(CortesMovimento::BRILHO) {
            pos.bloom_down = false;
        }
        // Still com EV congelado: o uniform já leva o EV medido no primeiro quadro da captura; sem
        // isso, prévia e primeiro quadro do still usam o EV manual (a auto-exposição o sobrescreve).
        let manual_ev_hdr = settings.atmosphere.exposure.ev as f32 + frame_sky.pre_exp_stops;
        let tone = match frozen_ev {
            Some(ev) if auto_exposure => ToneParams::from_settings(settings).with_exposure_ev(ev),
            _ => ToneParams::from_settings(settings).with_exposure_ev(manual_ev_hdr),
        };
        // A saturação e a vinheta passam a ser da grade: zera as do tonemap para não aplicar duas vezes.
        let tone = if pos.grade { tone.without_grade_look() } else { tone };
        // W36: o dither sRGB gira com a amostra do still e também no estágio 4 de repouso (para
        // cancelar o Bayer pela acumulação e convergir bit-a-bit ao still). Em movimento com escala
        // reduzida (`upscale`), ativa o RCAS leve direto no tonemap (sem passada extra).
        // fonte: ficha W36 / ficha G-repouso-2 / ficha G-upscale.
        let upscaling_hdr = taa_on && (self.width < self.display_width || self.height < self.display_height) && !still && !repouso.acumulando;
        let sharpness_enabled = settings.quality.sharpness_enabled();
        let sharpness_strength = settings.quality.sharpness_strength() as f32;
        let upscale_rcas_strength = render_post::upscale_rcas_strength_from_sharpness(sharpness_enabled, sharpness_strength);
        if !still {
            self.last_fsr1_rcas_stops = render_post::fsr1_rcas_stops_from_sharpness(sharpness_enabled, sharpness_strength);
        }
        let photo = settings.effective_photo();
        self.tonemap.ensure_look_lut(&self.gpu.queue, photo.color_look);
        let grain_seed = if still || repouso.use_capture_plan || repouso.acumulando {
            0.0
        } else {
            (self.jitter_frame % 64) as f32
        };
        let suppress_bayer = !still && repouso.acumulando && repouso.amostra_indice >= 16;
        let tone = if still || repouso.use_capture_plan {
            ToneParams {
                dither: [(sample.unwrap_or(1) - 1) as f32, 0.0, f32::from(u8::from(suppress_bayer)), tone.dither[3]],
                ..tone
            }
        } else if upscaling_hdr {
            tone.with_rcas(upscale_rcas_strength)
        } else if suppress_bayer {
            ToneParams {
                dither: [0.0, 0.0, 1.0, tone.dither[3]],
                ..tone
            }
        } else {
            tone
        };
        // Sob HDRI o Sol procedural não existe na imagem: sem flare/brilho de lente para ele.
        self.lens_sun = if frame_sky.solar_obscuration > 0.92 || hdri_state.is_some() {
            None
        } else {
            self.lens_sun_for(camera, aspect, frame_sky.atm_sky.sun_direction)
        };
        let mut tone = tone
            .with_night_look(suppress_bayer, frame_sky.night_look_strength)
            .with_highlight_compress(frame_sky.highlight_compress)
            .with_warm_wb(frame_sky.warm_wb)
            .with_grain_seed(grain_seed)
            .with_sun_fx(self.lens_sun);
        tone.photo[0] = tone.photo[0].max(frame_sky.sunset_local_tonemap);
        if !self.last_sun_up || frame_sky.daylight <= 0.01 {
            tone.lens_fx[1] = 0.0;
        }
        let bloom_plan = if pos.bloom_down {
            let effective_ev = if auto_exposure { frozen_ev.or(self.preview_exposure_ev) } else { None };
            let mut plan = bloom_plan_for_hdr(settings, interior_day, frame_sky.pre_exp_stops, frame_sky.daylight, effective_ev);
            if frame_sky.sunset_k > 0.0 {
                plan.threshold *= 1.0 + 3.0 * frame_sky.sunset_k;
                plan.knee = plan.threshold * 0.5;
                plan.intensity *= 1.0 - 0.68 * frame_sky.sunset_k;
            }
            if frame_sky.sunset_k > 0.0 || frame_sky.daylight <= 0.5 || frame_sky.pre_exp_stops.abs() > 1e-4 {
                tone.bloom[0] = plan.intensity;
            }
            Some(plan)
        } else {
            None
        };
        self.tonemap.update(&self.gpu.queue, tone);
        // Mesmo limite de EV que o passe aplica (a noite reduz para `EXPOSURE_NIGHT_EV_LIMIT`);
        // o sinal de convergência da W32 precisa usar exatamente este valor.
        let exposure_ev_limit = frame_sky.night_ev_limit;
        if auto_exposure {
            self.exposure.update(&self.gpu.queue, {
                let mut params = ExposureParams::from_settings(settings, EXPOSURE_FRAME_DT_S, still);
                params.ev_limit = exposure_ev_limit;
                params.bias += frame_sky.auto_ev_bias;
                // W66: interior fechado de dia não clareia além do teto do EV aplicado.
                params.ev_cap = exposure_ev_cap;
                params
            });
        }
        // Texturas do bloom/grade/DOF/motion blur sob demanda: com os controles neutros nada é
        // alocado (e o que estava alocado é liberado quando o controle desliga).
        if !pos.bloom_down {
            self.post.bloom = None;
        }
        if !pos.grade {
            self.post.grade = None;
        }
        // Nitidez (W76) × upscaler (G-upscale): o RCAS do upscaler já afia em movimento com escala
        // interna reduzida. O CAS adaptativo só roda quando o render está na resolução de exibição
        // (repouso, 100 %, captura) — nunca afia duas vezes e opera no tamanho da saída do TAA.
        let cas_on = pos.sharpen && self.width == self.display_width && self.height == self.display_height;
        if !cas_on {
            self.post.sharpen = None;
        }
        if !pos.dof {
            self.post.dof = None;
        }
        if !pos.motion_blur {
            self.post.motion_blur = None;
        }
        if let Some(plan) = bloom_plan {
            // Bloom é brilho de baixa frequência: no modo upscale em movimento roda em resolução interna
            // (`render_size`), e no repouso/100 % roda em resolução cheia (`display_width × display_height`).
            let (bw, bh) = if upscaling_hdr {
                (self.width, self.height)
            } else {
                (self.display_width, self.display_height)
            };
            self.post.ensure_bloom(&self.gpu.device, &self.gpu.queue, bw, bh, plan);
        }
        if pos.grade {
            self.post.ensure_grade(
                &self.gpu.device,
                &self.gpu.queue,
                self.display_width,
                self.display_height,
                grade_params(settings),
            );
        }
        if cas_on {
            let params = sharpen_params(settings, still || repouso.use_capture_plan).expect("nitidez decidida como ligada");
            self.post
                .ensure_sharpen(&self.gpu.device, &self.gpu.queue, self.display_width, self.display_height, params);
        }
        if pos.dof {
            let params = dof_params(settings, plan.tier, [depth_a, depth_b]).expect("DOF decidido como ligado");
            self.post.ensure_dof(&self.gpu.device, &self.gpu.queue, self.width, self.height, params);
        }
        if pos.motion_blur {
            let settings_mb = motion_blur_settings(settings).expect("motion blur decidido como ligado");
            let params = MotionBlurParams::new(self.width, self.height, settings_mb, Some((depth_a, depth_b)));
            self.post.ensure_motion_blur(&self.gpu.device, &self.gpu.queue, self.width, self.height, params);
        }

        // W37: volume DDGI em espaço de mundo; mantém os atlas quentes durante o Stage 5 para retorno instantâneo ao mover.
        if !pt_ready {
            self.ensure_ddgi(gi_plan.enabled);
        }
        let first_still = still && rt_frame == 1;

        let mut passes = Vec::with_capacity(PASS_ORDER.len());
        let mut encoder = self
            .gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("hestia.frame") });

        // 1. gbuffer-culling
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("gbuffer-culling"),
                color_attachments: &[
                    Some(clear_attachment(&self.targets.gbuffer_albedo.view)),
                    Some(clear_attachment(&self.targets.gbuffer_normal_rough.view)),
                    Some(clear_attachment(&self.targets.gbuffer_material.view)),
                    Some(clear_attachment(&self.targets.gbuffer_geom_normal.view)),
                    Some(clear_attachment(&self.targets.gbuffer_velocity.view)),
                    Some(clear_attachment(&self.targets.gbuffer_ext.view)),
                ],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.targets.gbuffer_depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(DEPTH_CLEAR_REVERSE_Z),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            // F2.2: um draw por grupo de índices, com o material do grupo (`first_instance`).
            // F2.8: com a máscara ligada o chão do mundo fica de fora e entra no passe seguinte.
            self.pipelines.draw_gbuffer(&mut pass, &self.frame_bind, material_set, &project_draws);
            self.instanced.draw_gbuffer(&mut pass, &self.frame_bind, &instanced_list);
            if let Some(grass_st) = self.grass_state.as_ref() {
                self.grass.draw_gbuffer(
                    &self.gpu.queue,
                    &mut pass,
                    &self.frame_bind,
                    grass_st,
                    [camera.position.x, camera.position.y, camera.position.z],
                    Some(&frustum),
                    inst_wind.wind,
                    inst_wind.prev_wind,
                    inst_wind.params,
                );
            }
            passes.push(PassRun::new("gbuffer-culling", PassStatus::Executed));
        }
        // F2.8: o chão é desenhado depois do projeto, consultando a profundidade dele (cópia): sem
        // z-fighting com piso/laje/terreno coplanar. Mesmo nó `gbuffer-culling` (sem passe novo no grafo).
        if !ground_draws.is_empty() {
            encoder.copy_texture_to_texture(
                depth_copy(&self.targets.gbuffer_depth),
                depth_copy(&self.targets.ground_project_depth),
                wgpu::Extent3d {
                    width: self.width,
                    height: self.height,
                    depth_or_array_layers: 1,
                },
            );
            let project_depth_bind = self
                .pipelines
                .ground_depth_bind_group(&self.gpu.device, &self.targets.ground_project_depth_view);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("gbuffer-ground"),
                color_attachments: &[
                    Some(load_attachment(&self.targets.gbuffer_albedo.view)),
                    Some(load_attachment(&self.targets.gbuffer_normal_rough.view)),
                    Some(load_attachment(&self.targets.gbuffer_material.view)),
                    Some(load_attachment(&self.targets.gbuffer_geom_normal.view)),
                    Some(load_attachment(&self.targets.gbuffer_velocity.view)),
                    Some(load_attachment(&self.targets.gbuffer_ext.view)),
                ],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.targets.gbuffer_depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            self.pipelines
                .draw_gbuffer_ground(&mut pass, &self.frame_bind, material_set, &project_depth_bind, &ground_draws);
        }

        // 1b. W69: chanfro de arestas (bevel estilo Enscape) ainda dentro do nó `gbuffer-culling`,
        // depois do projeto e do chão e antes de qualquer iluminação. Ligado, o compute lê a normal
        // de sombreamento, a normal geométrica e a profundidade e escreve a normal curvada; o
        // `fs_direct`/`fs_ambient` a leem no grupo 1 binding 8. Desligado (ou raio 0), o binding
        // aponta para a própria `gbuffer.normalRough` e o compute nem roda: imagem e custo iguais
        // aos de antes do efeito.
        let focal_px = 0.5 * self.height as f32 / (0.5 * camera.fov_y).tan();
        let edges_radius_m = render_raster::edges_cpu::edges_radius_m(&settings.quality);
        let edges_active = edges_radius_m.is_some();
        if edges_active != self.edges_bound {
            let bent = if edges_active {
                self.edges.view().expect("alvo do chanfro criado no new")
            } else {
                &self.targets.gbuffer_normal_rough.view
            };
            self.texture_bind = self.pipelines.texture_bind_group(&self.gpu.device, &self.targets, bent);
            self.edges_bound = edges_active;
        }
        if let Some(radius_m) = edges_radius_m {
            let edges_run = self.edges.prepare(
                &mut self.gpu,
                EdgesPrepare {
                    width: self.width,
                    height: self.height,
                    radius_mm: radius_m * 1_000.0,
                    enabled: true,
                    focal_px,
                    depth_ab: [depth_a, depth_b],
                },
            );
            // O alvo acompanha o tamanho da tela (o `resize` do grafo recria os dois juntos).
            debug_assert_eq!((edges_run.width, edges_run.height), (self.width, self.height));
            self.edges.record(
                &mut encoder,
                &self.targets.gbuffer_normal_rough.view,
                &self.targets.gbuffer_geom_normal.view,
                &self.targets.gbuffer_depth_view,
            );
        }

        // 2. shadows-csm (F2.4) e 2b. shadows-rt (F4.3) — omitidos quando o path tracer assume a cena.
        let mut shadow_rt_rays = 0;
        let shadow_draw_calls = if pt_ready {
            self.release_shadow_denoise();
            passes.push(PassRun::new("shadows-csm", PassStatus::NoOp("substituído pelo traçado de caminhos")));
            passes.push(PassRun::new("shadows-rt", PassStatus::NoOp("substituído pelo traçado de caminhos")));
            0
        } else {
            let mut shadow_plan = plan.shadow;
            if still && shadow_plan.cascades > 0 {
                shadow_plan.pcss_blocker_taps = shadow_plan.pcss_blocker_taps.max(SHADOW_PCSS_CAPTURE_BLOCKER_TAPS);
                shadow_plan.pcss_filter_taps = shadow_plan.pcss_filter_taps.max(SHADOW_PCSS_CAPTURE_FILTER_TAPS);
            } else if !still && repouso.acumulando && repouso.pcss_blocker_min > 0 && shadow_plan.cascades > 0 {
                shadow_plan.pcss_blocker_taps = repouso.pcss_blocker_min;
                shadow_plan.pcss_filter_taps = repouso.pcss_filter_min;
            } else if cortes.tem(CortesMovimento::FILTRO_SOMBRA) && shadow_plan.cascades > 0 {
                shadow_plan.pcss_blocker_taps = 4;
                shadow_plan.pcss_filter_taps = 4;
            } else if !still && !repouso.em_repouso() && camera_moving && !upscaling_hdr && shadow_plan.cascades > 0 {
                shadow_plan.pcss_blocker_taps = shadow_plan.pcss_blocker_taps.min(4);
                shadow_plan.pcss_filter_taps = shadow_plan.pcss_filter_taps.min(4);
            }
            let shadow_params = ShadowParams {
                plan: shadow_plan,
                light_tan: light_tan(settings.shadows.sharpness),
            };
            let shadow_draw_calls = if shadow_cache_target.is_some() && self.shadow_cache_key == shadow_cache_target {
                let _ = self.shadow.update_uniform_only(&self.gpu, shadow_params, shadow_frame.as_ref());
                0
            } else {
                let shadow_entities: Vec<UploadedEntity> = upload
                    .entities
                    .iter()
                    .filter(|entity| crate::ground::casts_shadow(&entity.id))
                    .cloned()
                    .collect();
                let motion_key = shadow_cache_target.as_ref().map(ShadowMotionKey::from_cache_key);
                let wind_stagger =
                    !repouso.em_repouso() && wind_moving && !camera_moving && !instanced_list.batches.is_empty() && (!still || self.video_wind_time.is_some());
                let stagger_pair = if !repouso.em_repouso() && ((camera_moving && !still) || wind_stagger) {
                    match (motion_key, shadow_frame.as_ref(), self.last_shadow_frame.as_ref()) {
                        (Some(mk), Some(fresh), Some((prev_mk, prev_frame)))
                            if mk == *prev_mk && fresh.cascades.len() > 1 && prev_frame.cascades.len() == fresh.cascades.len() =>
                        {
                            let stagger_idx = if wind_stagger { self.wind_shadow_frame } else { u64::from(self.jitter_frame) };
                            let base_mask = staggered_cascade_mask(fresh.cascades.len(), stagger_idx);
                            let base_mask = if cortes.tem(CortesMovimento::SOMBRA_SOL) && u64::from(self.jitter_frame) % 4 != 0 {
                                1
                            } else {
                                base_mask
                            };
                            let mask = staggered_cascade_mask_guarded(fresh, prev_frame, base_mask);
                            let effective = merge_staggered_shadow_frame(fresh, prev_frame, mask);
                            Some((mk, mask, effective, wind_stagger))
                        }
                        _ => None,
                    }
                } else {
                    None
                };
                let has_alpha_mask = material_set.alpha_mask.iter().any(|&m| m);
                let alpha_mask_slice = if has_alpha_mask { material_set.alpha_mask.as_slice() } else { &[] };
                if let Some((mk, mask, effective, is_wind_stagger)) = stagger_pair {
                    let mut calls = self.shadow.render_with_material_set(
                        &self.gpu,
                        &mut encoder,
                        &self.pipelines,
                        shadow_params,
                        Some(&effective),
                        &shadow_entities,
                        &material_set.transparent,
                        alpha_mask_slice,
                        &material_set.binds,
                        mask,
                    );
                    calls += self
                        .instanced
                        .render_shadows(&mut encoder, &self.shadow, Some(&effective), &instanced_list, mask);
                    self.last_shadow_frame = Some((mk, effective));
                    // Em movimento de câmera deixa inválido para o primeiro quadro parado renderizar tudo;
                    // em vídeo com vento estático grava a chave para o sub-sample 1 não re-rasterizar CSM.
                    self.shadow_cache_key = if is_wind_stagger { shadow_cache_target } else { None };
                    calls
                } else {
                    let mut calls = self.shadow.render_with_material_set(
                        &self.gpu,
                        &mut encoder,
                        &self.pipelines,
                        shadow_params,
                        shadow_frame.as_ref(),
                        &shadow_entities,
                        &material_set.transparent,
                        alpha_mask_slice,
                        &material_set.binds,
                        u32::MAX,
                    );
                    calls += self
                        .instanced
                        .render_shadows(&mut encoder, &self.shadow, shadow_frame.as_ref(), &instanced_list, u32::MAX);
                    self.last_shadow_frame = motion_key.zip(shadow_frame.clone());
                    self.shadow_cache_key = shadow_cache_target;
                    calls
                }
            };
            let shadow_status = match (shadow_frame.is_some(), shadows_enabled) {
                (true, _) => PassStatus::Executed,
                (false, false) => PassStatus::NoOp("sombras desligadas"),
                (false, true) => PassStatus::NoOp("câmera sem cascatas válidas"),
            };
            passes.push(PassRun::new("shadows-csm", shadow_status));
            // 2b. shadows-rt (F4.3): visibilidade por raio do cone solar sobre o BVH, em resolução cheia.
            let rt_cadence: u32 = if repouso.economia_refino >= 2 {
                4
            } else if repouso.economia_refino >= 1 {
                2
            } else {
                1
            };
            let skip_rt_reuse = !still
                && repouso.acumulando
                && rt_cadence > 1
                && repouso.amostra_indice >= 16
                && !repouso.amostra_indice.is_multiple_of(rt_cadence)
                && self.idle_rt_valid
                && !reset;
            let rt_status = match (rt_samples, rt_skip) {
                (0, _) if !settings.shadows.enabled => {
                    self.idle_rt_valid = false;
                    PassStatus::NoOp("sombras desligadas")
                }
                (0, _) => {
                    self.idle_rt_valid = false;
                    PassStatus::NoOp("RT da sombra só em high e still (preset atual sem RT)")
                }
                (_, Some(reason)) => {
                    self.idle_rt_valid = false;
                    PassStatus::NoOp(reason)
                }
                (_, None) if skip_rt_reuse => PassStatus::Executed,
                (samples, None) => {
                    let rt_scene = self.rt_scene.as_ref().expect("BVH do RT construído antes do passe");
                    let params = RtShadowParams {
                        scene_min: [rt_scene.bounds.0[0], rt_scene.bounds.0[1], rt_scene.bounds.0[2], 0.0],
                        scene_max: [rt_scene.bounds.1[0], rt_scene.bounds.1[1], rt_scene.bounds.1[2], 0.0],
                        sun_axis: [sun[0], sun[1], sun[2], cone_cos_for_light_tan(shadow_params.light_tan)],
                        counts: [samples, self.width, self.height, rt_frame],
                        offsets: [RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DIST, RT_ORIGIN_OFFSET_PER_DEPTH, RT_T_MIN_BASE_M],
                        ray: [RT_T_MIN_PER_DEPTH, 0.0, 0.0, 0.0],
                    };
                    let inputs = RtShadowInputs {
                        frame: &self.frame_uniform,
                        bvh: &rt_scene.bvh,
                        tlas: self.tlas.as_ref(),
                        depth: &self.targets.gbuffer_depth_view,
                        geom_normal: &self.targets.gbuffer_geom_normal.view,
                        normal_rough: &self.targets.gbuffer_normal_rough.view,
                    };
                    shadow_rt_rays = self.rt.record(&self.gpu, &mut encoder, &inputs, &params);
                    self.idle_rt_valid = !still && repouso.acumulando;
                    PassStatus::Executed
                }
            };
            // W19a: máscara das luzes com `castShadow`, no mesmo nó.
            let light_samples = if repouso.use_capture_plan && !still {
                1
            } else {
                light_shadow_samples_for(plan.tier, still)
            };
            let light_filter_radius = light_shadow_filter_radius(light_samples, still || repouso.use_capture_plan, effective_taa_on);
            let light_shadow_layers = match (light_shadow_wanted && !cortes.tem(CortesMovimento::SOMBRA_LAMPADAS), rt_skip) {
                (true, None) => {
                    let rt_scene = self.rt_scene.as_ref().expect("BVH das luzes construído antes do passe");
                    let layers = shadow_light_count.min(RT_LIGHT_SHADOW_MAX);
                    let light_frame = if effective_taa_on || still { (rt_frame % 65_536) as f32 } else { 0.0 };
                    let params = RtLightShadowParams {
                        counts: [layers, self.width, self.height, light_samples],
                        offsets: [RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DIST, RT_ORIGIN_OFFSET_PER_DEPTH, RT_T_MIN_BASE_M],
                        ray: [RT_T_MIN_PER_DEPTH, 0.02_f32.min(RT_LIGHT_SHADOW_PENUMBRA_RADIUS_M), light_frame, 0.0],
                    };
                    let inputs = RtLightShadowInputs {
                        frame: &self.frame_uniform,
                        bvh: &rt_scene.bvh,
                        depth: &self.targets.gbuffer_depth_view,
                        geom_normal: &self.targets.gbuffer_geom_normal.view,
                        normal_rough: &self.targets.gbuffer_normal_rough.view,
                        shadow_lights: self.lights.shadow_lights(),
                        mask: self.lights.mask_view(),
                    };
                    self.light_shadow.record(&self.gpu, &mut encoder, &inputs, &params);
                    layers
                }
                _ => 0,
            };
            self.lights
                .set_shadow_layers_with_filter(&self.gpu.queue, point_light_count, light_shadow_layers, light_filter_radius);
            let rt_node_status = if rt_status == PassStatus::Executed || light_shadow_layers > 0 {
                PassStatus::Executed
            } else {
                rt_status
            };
            passes.push(PassRun::new("shadows-rt", rt_node_status));
            shadow_draw_calls
        };
        // W22b/F4.4: denoise temporal + à-trous da máscara do sol, **só com o RT ligado**. Sem RT
        // (ou se a ligação não puder ser criada) o `fs_direct` segue lendo a máscara branca/RT crua.
        let any_rt_shadows_executed = !pt_ready && passes.last().is_some_and(|p| p.id == "shadows-rt" && p.status == PassStatus::Executed);
        let rt_executed = any_rt_shadows_executed && rt_samples > 0 && rt_skip.is_none();
        let rt_denoised = if !pt_ready && !repouso.acumulando && shadow_denoise_enabled(rt_executed) && self.ensure_shadow_denoise() {
            let rt_mask = self.rt.output_view();
            let link = self.shadow_denoise.as_mut().expect("denoise criado acima");
            Some(link.encode(&mut encoder, &self.targets, rt_mask, [depth_a, depth_b], reset || first_still))
        } else {
            self.release_shadow_denoise();
            None
        };
        let hdri_lit = hdri_state.as_ref().is_some_and(|h| h.use_as_lighting);
        let preview_sky_occluded = !still && !cloud_capture_mode && !hdri_lit && self.is_sky_completely_occluded(scene, camera);
        // A híbrida `min(CSM, RT)` lê a máscara denoised quando existe; sem RT, a textura branca.
        let rt_view = rt_executed.then(|| self.rt.output_view());
        let rt_visibility_view = rt_denoised.as_ref().or(rt_view);

        // 3. sky-atmosphere (W20a): céu físico GPU + nuvens; HDRI 360 opcional; sem ligação, gradiente analítico.
        ensure_atmosphere_link!(self, &frame_sky.atm_sky);
        let sky_backend = if hdri_lit {
            if let Some(hdri) = hdri_state.as_ref() {
                self.hdri.encode_background(
                    &self.gpu.queue,
                    &mut encoder,
                    &self.targets.sky_color.view,
                    self.width,
                    self.height,
                    mat4_to_uniform(&inv_view_projection),
                    [camera.position.x, camera.position.y, camera.position.z],
                    hdri,
                );
            }
            write_sky_irradiance_1x1(&self.gpu.queue, &self.targets.sky_irradiance.texture, sky.irradiance);
            sky_backend(false)
        } else if let Some(link) = self.atmosphere.as_mut() {
            link.set_still_cloud_snapshot(if still { self.capture_cloud_snapshot } else { None });
            link.set_idle_refining(!still && repouso.em_repouso());
            link.set_capture_cloud_batch(None);
            link.set_frame_astronomy(&self.gpu.queue, &frame_sky.astro, frame_sky.sky_display_pre_exp, Some(frame_sky.cloud_lighting));
            link.set_ibl_pre_exp_scale(frame_sky.pre_exp_scale);
            let disk_ev = if auto_exposure {
                frozen_ev.or(self.preview_exposure_ev).unwrap_or(manual_ev_hdr)
            } else {
                manual_ev_hdr
            };
            let disk_exp_gain = (ToneParams::from_settings(settings).with_exposure_ev(disk_ev).exposure * frame_sky.sky_display_pre_exp).clamp(1e-6, 1e6);
            link.set_frame_exposure_gain(disk_exp_gain);
            let mut sky_atm_plan = atmosphere_plan;
            if preview_sky_occluded {
                sky_atm_plan.clouds = false;
                sky_atm_plan.cloud_shadow = false;
            }
            let perfil_sky = std::time::Instant::now();
            let cloud_settings = settings_with_scene_wind(scene, settings, &wind_cfg, wind_dir);
            link.encode_sky(
                &self.gpu.device,
                &self.gpu.queue,
                &mut encoder,
                &self.targets,
                mat4_to_uniform(&inv_view_projection),
                [camera.position.x, camera.position.y, camera.position.z],
                &frame_sky.atm_sky,
                cloud_settings.as_ref(),
                &sky_atm_plan,
                cloud_capture_mode,
                // W60/F6: metade dos passos das nuvens vivas a partir do nível 2 (ou economia de refino >= 1).
                if cloud_capture_mode {
                    1
                } else if repouso.em_repouso() && repouso.economia_refino >= 1 {
                    2
                } else {
                    economia.nuvens_passos_divisor().max(if cortes.tem(CortesMovimento::NUVENS) { 2 } else { 1 })
                },
            );
            {
                let ms = perfil_sky.elapsed().as_secs_f64() * 1e3;
                if ms > 50.0 {
                    crate::atmosphere_link::perfil_log(&format!("frame: encode_sky {ms:.1} ms"));
                }
            }
            if let Some(hdri) = hdri_state.as_ref() {
                self.hdri.encode_background(
                    &self.gpu.queue,
                    &mut encoder,
                    &self.targets.sky_color.view,
                    self.width,
                    self.height,
                    mat4_to_uniform(&inv_view_projection),
                    [camera.position.x, camera.position.y, camera.position.z],
                    hdri,
                );
            }
            sky_backend(true)
        } else {
            if let Some(hdri) = hdri_state.as_ref() {
                self.hdri.encode_background(
                    &self.gpu.queue,
                    &mut encoder,
                    &self.targets.sky_color.view,
                    self.width,
                    self.height,
                    mat4_to_uniform(&inv_view_projection),
                    [camera.position.x, camera.position.y, camera.position.z],
                    hdri,
                );
            } else {
                // Fallback declarado: exatamente o passe analítico da F1 e a transferência da 1×1.
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("sky-atmosphere"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.targets.sky_color.view,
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
                pass.set_pipeline(&self.pipelines.sky);
                pass.set_bind_group(0, &self.frame_bind, &[]);
                pass.draw(0..FULLSCREEN_TRIANGLE_VERTICES, 0..1);
            }
            write_sky_irradiance_1x1(&self.gpu.queue, &self.targets.sky_irradiance.texture, sky.irradiance);
            sky_backend(false)
        };
        passes.push(PassRun::new("sky-atmosphere", PassStatus::Executed));
        let cloud_settling = !hdri_lit && self.atmosphere.as_ref().is_some_and(AtmosphereLink::cloud_settling);
        let clouds_run = match (!hdri_lit && self.atmosphere.is_some(), atmosphere_plan.clouds) {
            (true, true) => PassStatus::Executed,
            (true, false) => PassStatus::NoOp("densidade de nuvens 0: nuvens desligadas"),
            (false, true) => PassStatus::NoOp("céu GPU indisponível: nuvens no gradiente analítico"),
            (false, false) => PassStatus::NoOp("densidade de nuvens 0: nuvens desligadas"),
        };
        let mut atmosphere_run = AtmosphereRun {
            backend: sky_backend,
            clouds: clouds_run,
            fog: PassStatus::NoOp("densidade de névoa 0: névoa desligada"),
            steps: atmosphere_plan.steps,
        };
        // Sombra de nuvem 1×1 (0..1) no termo solar direto; branca quando as nuvens estão desligadas ou sob HDRI iluminando.
        let cloud_shadow = if hdri_lit {
            None
        } else {
            self.atmosphere.as_ref().and_then(AtmosphereLink::cloud_shadow_view)
        };
        self.shadow.set_visibility(&self.gpu.device, &self.pipelines, rt_visibility_view, cloud_shadow);

        // W21 + W31: IBL especular do céu ou HDRI 360 (quando "Usar como iluminação" está ativo).
        let ibl_on = (pt_ready || IblPlan::from_tier(plan.tier).specular) && (self.atmosphere.is_some() || hdri_lit);
        if ibl_on {
            let sky_scale = settings.sky_intensity();
            if let Some(hdri) = hdri_state.as_ref().filter(|h| h.use_as_lighting) {
                let key = SkyIblKey::from_sun_scaled(frame_sky.ibl_dir, sky_scale * frame_sky.pre_exp_scale).with_extra(hdri.state_hash);
                let refresh_prefilter = self.ibl_key != Some(key);
                let cloud_changed = self.ibl_cloud_generation.is_some();
                if refresh_prefilter || !self.ibl_brdf_ready || cloud_changed {
                    self.hdri.encode_ibl_capture(&self.gpu.queue, &mut encoder, &self.ibl_capture_view, hdri);
                    let inputs = IblInputs { sky: &self.ibl_capture_view };
                    self.ibl.encode_prefilter_clouds(&mut encoder, &inputs, None);
                    self.ibl_cloud_generation = None;
                    self.ibl_cloud_patch = 0;
                    self.ibl_key = Some(key);
                    self.ibl_sun = Some(frame_sky.ibl_dir);
                    if !self.ibl_brdf_ready {
                        self.ibl.encode_brdf_lut(&mut encoder, &inputs);
                        self.ibl_brdf_ready = true;
                    }
                }
            } else {
                let look = self.atmosphere.as_ref().map_or(1.0, AtmosphereLink::sky_look);
                let key = SkyIblKey::from_sun_scaled(frame_sky.ibl_dir, sky_scale * frame_sky.pre_exp_scale).with_look(look);
                if self.ibl_last_sun == Some(frame_sky.ibl_dir) {
                    self.ibl_stable_frames = self.ibl_stable_frames.saturating_add(1);
                } else {
                    self.ibl_last_sun = Some(frame_sky.ibl_dir);
                    self.ibl_stable_frames = 0;
                }
                let sun_moved_enough = self.ibl_sun.is_none_or(|baked| {
                    frame_sky.ibl_dir[0] * baked[0] + frame_sky.ibl_dir[1] * baked[1] + frame_sky.ibl_dir[2] * baked[2] < IBL_PREVIEW_MIN_COS
                });
                let refresh_prefilter = self.ibl_key.is_none()
                    || (cloud_capture_mode && self.ibl_key != Some(key))
                    || (!cloud_capture_mode && (sun_moved_enough || (self.ibl_key != Some(key) && self.ibl_stable_frames >= 4)));
                // W54: nuvens no mapa do ambiente — o cache de direção corrente (válido na captura)
                // compõe cada amostra do pré-filtro. A geração muda só quando uma geração fecha.
                let cloud_inputs = self.atmosphere.as_ref().and_then(AtmosphereLink::ibl_cloud_inputs);
                let cloud_generation = self.atmosphere.as_ref().map_or(0, AtmosphereLink::cloud_cache_generation);
                let cloud_target = cloud_inputs.is_some().then_some(cloud_generation);
                let cloud_changed = self.ibl_cloud_generation != cloud_target;
                if refresh_prefilter || !self.ibl_brdf_ready || cloud_changed {
                    let link = self.atmosphere.as_ref().expect("IBL ligado só com a ligação do céu");
                    if refresh_prefilter {
                        link.encode_ibl_capture(&self.gpu.queue, &mut encoder, &self.ibl_capture_view, &frame_sky.atm_sky, sky_scale);
                    }
                    let inputs = IblInputs { sky: &self.ibl_capture_view };
                    if refresh_prefilter || (cloud_changed && (cloud_capture_mode || repouso.em_repouso())) {
                        // Sol mudou ou é captura: a cadeia inteira sai com a nuvem corrente num quadro.
                        self.ibl.encode_prefilter_clouds(&mut encoder, &inputs, cloud_inputs.as_ref());
                        self.ibl_cloud_generation = cloud_target;
                        self.ibl_cloud_patch = 0;
                        if refresh_prefilter {
                            self.ibl_key = Some(key);
                            self.ibl_sun = Some(frame_sky.ibl_dir);
                        }
                    } else if cloud_changed {
                        // Prévia: um bloco por quadro (≤ 2048 texels) até a cadeia inteira acompanhar.
                        let patches = cloud_patch_plan();
                        let index = (self.ibl_cloud_patch as usize).min(patches.len().saturating_sub(1));
                        self.ibl.encode_prefilter_patch(&mut encoder, &inputs, cloud_inputs.as_ref(), patches[index]);
                        self.ibl_cloud_patch += 1;
                        if self.ibl_cloud_patch as usize >= patches.len() {
                            self.ibl_cloud_patch = 0;
                            self.ibl_cloud_generation = cloud_target;
                        }
                    }
                    if !self.ibl_brdf_ready {
                        self.ibl.encode_brdf_lut(&mut encoder, &IblInputs { sky: &self.ibl_capture_view });
                        self.ibl_brdf_ready = true;
                    }
                }
                let link = self.atmosphere.as_ref().expect("IBL ligado só com a ligação do céu");
                link.encode_sky_seen(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    &mut self.sky_seen,
                    crate::atmosphere_link::SkySeenSky {
                        params: &frame_sky.atm_sky,
                        scale: sky_scale,
                        astro_key: frame_sky.astro.moon_dir_rad,
                    },
                );
            }
        }
        if let Some(hdri) = hdri_state.as_ref().filter(|h| h.use_as_lighting) {
            if self.sky_seen.needs_update(hdri.state_hash) {
                self.hdri
                    .encode_sky_seen(&self.gpu.queue, &mut encoder, self.sky_seen.raw_view(), crate::sky_seen::SKY_SEEN_SIZE, hdri);
                self.sky_seen.encode(&self.gpu.device, &self.gpu.queue, &mut encoder, None);
            }
        }
        if ddgi_compoe {
            // Desliga SH9 difuso plano e sky_fill não ocluído: o volume DDGI substitui o ambiente difuso indireto
            // (e já aplica `sh9_fallback` por pixel nas sondas ainda inativas durante a 1ª passada).
            uniforms.lighting[0] = 0.0;
        }
        uniforms.lighting[2] = if ibl_on { 1.0 } else { 0.0 };
        self.gpu.queue.write_buffer(&self.frame_uniform, 0, bytemuck::bytes_of(&uniforms));

        // Uniforme de cena dos raios: a captura e a indireta da prévia parada recebem a mesma luz e o mesmo céu.
        let night_boost = frame_sky.light_night_boost;
        let pt_ev = if auto_exposure {
            frozen_ev.or(self.preview_exposure_ev).unwrap_or(manual_ev_hdr)
        } else {
            manual_ev_hdr
        };
        let pt_exp = ToneParams::from_settings(settings).with_exposure_ev(pt_ev).exposure.max(0.05);
        let pt_firefly = ((PATHTRACE_FIREFLY_CLAMP * 2.0) / pt_exp).clamp(PATHTRACE_FIREFLY_CLAMP * 2.0, HDR_F16_MAX);
        let scene_rt_uniform = |flags: [u32; 4]| PathTraceUniform {
            inv_view_proj: mat4_to_uniform(&jittered_vp.inverse().unwrap_or(inv_view_projection)),
            camera_pos: [camera.position.x, camera.position.y, camera.position.z, PATHTRACE_SUN_ANGULAR_TAN],
            sun_dir: [sun[0], sun[1], sun[2], f32::from(u8::from(ground.entity.is_some()))],
            sun_color: [sky.sun_color[0], sky.sun_color[1], sky.sun_color[2], AMBIENT_STRENGTH],
            sky_zenith: [sky.zenith[0], sky.zenith[1], sky.zenith[2], 1.0 - daylight],
            sky_horizon: [sky.horizon[0], sky.horizon[1], sky.horizon[2], settings.gi_intensity()],
            ground_color: [ground_color[0], ground_color[1], ground_color[2], settings.ground.roughness as f32],
            lighting: [0.0, night_boost, pt_firefly, sky_visibility_for_frame],
            counts: [self.width, self.height, 0, PATHTRACE_MAX_BOUNCES],
            flags,
            tile: [0, 0, self.width, self.height],
        };

        // 4. direct-lighting-materials (+ path tracer em G-pathtrace) e 5. GI/ambient/SVGF/SSR/névoa.
        let (ao_run, ssr_glass_bind) = if pt_ready {
            let rt_scene = self.rt_scene.as_ref().expect("rt_scene validado");
            let (tri_surfaces, _) = rt_scene.tri_surfaces.as_ref().expect("tri_surfaces validado");
            let pt_key = pt_state_hash(
                &view_projection,
                &scene.scene_hash,
                scene.revision,
                &sky,
                ground_color,
                settings.ground.roughness as f32,
                settings.shadows.enabled,
                settings.gi_intensity(),
                sky_visibility_for_frame,
                daylight,
                settings.artificial_light_scale(),
                settings.lamp_brightness(),
            ) ^ hdri_state.as_ref().map_or(0, |s| s.state_hash);
            let reset_pt = first_still || repouso.limpar_acumulacao || self.path_tracer_state_key != Some(pt_key);
            let bent_normal_view = if edges_active {
                self.edges.view().expect("alvo do chanfro criado no new")
            } else {
                &self.targets.gbuffer_normal_rough.view
            };
            let tile_plan = pathtrace_capture_dispatch_plan(self.width, self.height, still);
            let spp_for_pass = self.pt_spp_override.unwrap_or(tile_plan.spp).max(1);
            let pt_flags_w = if rt_scene.has_glass {
                render_raster::pathtrace_cpu::PATHTRACE_FLAG_HAS_GLASS
            } else {
                0
            };
            let mut pt_uniform = scene_rt_uniform([spp_for_pass, u32::from(reset_pt), u32::from(settings.shadows.enabled), pt_flags_w]);
            if let Some(pt) = self.path_tracer.as_mut() {
                pt.set_cloud_shadow_view(cloud_shadow.cloned());
            }
            if tile_plan.tiles.len() <= 1 {
                if let Some(pt) = self.path_tracer.as_mut() {
                    pt.encode(
                        &self.gpu.queue,
                        &mut encoder,
                        &PathTracerInputs {
                            bvh: &rt_scene.bvh,
                            tri_surfaces,
                            tlas: self.tlas.as_ref(),
                            lights: &self.lights,
                            targets: &self.targets,
                            bent_normal_view,
                            sky_oct_view: Some(self.ibl.prefiltered_view()),
                            ddgi_cache: self.ddgi.as_ref().and_then(|d| d.cache_for_pt(&scene.scene_hash)),
                        },
                        pt_uniform,
                    );
                }
            } else {
                // Fatiamento compute: submete pré-passadas e executa cada faixa com poll + checagem de prazo/cancelamento
                // para nunca disparar TDR do driver em resoluções altas (ex.: 4K).
                self.gpu.queue.submit(Some(encoder.finish()));
                if let Some(pt) = self.path_tracer.as_mut() {
                    let eff_reset = pt_uniform.flags[1] != 0 || pt.samples() == 0;
                    let pt_inputs = PathTracerInputs {
                        bvh: &rt_scene.bvh,
                        tri_surfaces,
                        tlas: self.tlas.as_ref(),
                        lights: &self.lights,
                        targets: &self.targets,
                        bent_normal_view,
                        sky_oct_view: Some(self.ibl.prefiltered_view()),
                        ddgi_cache: self.ddgi.as_ref().and_then(|d| d.cache_for_pt(&scene.scene_hash)),
                    };
                    for &tile in &tile_plan.tiles {
                        if cancel() {
                            return Err(FrameError::Cancelled);
                        }
                        if deadline_at.is_some_and(|at| Instant::now() >= at) {
                            return Err(FrameError::Timeout);
                        }
                        pt_uniform.tile = tile;
                        let mut tile_encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                            label: Some("hestia.pathtrace.tile"),
                        });
                        pt.encode_tile(&self.gpu.queue, &mut tile_encoder, &pt_inputs, pt_uniform, eff_reset);
                        self.gpu.queue.submit(Some(tile_encoder.finish()));
                        self.gpu
                            .device
                            .poll(wgpu::PollType::wait_indefinitely())
                            .map_err(|error| FrameError::Gpu(error.to_string()))?;
                    }
                    pt.finish_sample(eff_reset);
                }
                encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("hestia.frame.post_pt_tiles"),
                });
            }
            let accumulated_samples = self.path_tracer.as_ref().map_or(0, PathTracerPass::samples);
            self.path_tracer_state_key = Some(pt_key);
            let skip_svgf_for_oidn = still && settings.quality.ai_denoise_enabled() && render_post::oidn::is_oidn_available();
            if self.denoise_override != Some(false) && !skip_svgf_for_oidn {
                let pt_svgf = pathtrace_denoise_strength(accumulated_samples, still);
                if pt_svgf > 0.05 {
                    self.svgf
                        .encode(&mut self.gpu, &mut encoder, &self.targets, (depth_a, depth_b), pt_svgf, reset_pt);
                } else {
                    self.svgf.invalidate();
                }
            } else {
                self.svgf.invalidate();
            }
            self.ssr.release();
            if let Some(planar) = self.planar.as_mut() {
                planar.release();
            }
            passes.push(PassRun::new("direct-lighting-materials", PassStatus::Executed));
            passes.push(PassRun::new("gi-trace", PassStatus::NoOp("incluído no traçado de caminhos")));
            passes.push(PassRun::new("gi-denoise", PassStatus::NoOp("incluído no traçado de caminhos")));
            passes.push(PassRun::new("ambient-ibl-ssao", PassStatus::NoOp("incluído no traçado de caminhos")));
            if has_transparent_draws(&project_draws, &material_set.transparent) && self.ao.ambient_bind_group().is_none() {
                let _ = self.ao.prepare(&mut self.gpu, &self.pipelines, plan.ao, self.width, self.height, focal_px);
            }
            (
                AoRun {
                    executed: false,
                    half_resolution: false,
                    directions: 0,
                    steps: 0,
                    width: self.width,
                    height: self.height,
                },
                None,
            )
        } else {
            // 4. direct-lighting-materials (limpa o HDR) e 5. ambient-ibl-ssao (soma aditiva).
            // F2.5: o AO (GTAO → bilateral → upsample) e o SH9 do céu rodam antes do ambiente, no mesmo nó.
            self.ao.update_sky(&self.gpu.queue, sky.zenith, sky.horizon);
            let mut ao_plan = plan.ao;
            if cortes.tem(CortesMovimento::OCLUSAO) {
                ao_plan.directions = ao_plan.directions.min(2);
                ao_plan.steps = ao_plan.steps.min(2);
            }
            if !still && !repouso.em_repouso() && camera_moving && !upscaling_hdr {
                ao_plan.directions = ao_plan.directions.min(4);
            }
            let ao_run = self.ao.prepare(&mut self.gpu, &self.pipelines, ao_plan, self.width, self.height, focal_px);
            // W21: publica o IBL do céu no grupo 2 do `fs_ambient` (ou volta ao 1×1 neutro no draft).
            if ibl_on {
                self.ao
                    .set_ibl(&self.gpu.device, &self.pipelines, self.ibl.prefiltered_view(), self.ibl.brdf_lut_view());
            } else {
                self.ao.clear_ibl(&self.gpu.device, &self.pipelines);
            }
            let skip_ao_reuse = !still
                && repouso.acumulando
                && repouso.economia_refino >= 2
                && repouso.amostra_indice >= 16
                && (repouso.amostra_indice & 1) == 1
                && self.idle_ao_valid
                && !reset;
            if !skip_ao_reuse {
                self.ao.record(&mut encoder, &self.frame_bind, &self.texture_bind);
                self.idle_ao_valid = !still && repouso.acumulando;
            }
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("direct-lighting-materials"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.targets.hdr.view,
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
                pass.set_pipeline(&self.pipelines.direct);
                pass.set_bind_group(0, &self.frame_bind, &[]);
                pass.set_bind_group(1, &self.texture_bind, &[]);
                // `shadow.csm` e o uniform de cascatas (grupo 2, F2.4).
                pass.set_bind_group(2, self.shadow.sample_bind_group(), &[]);
                // Luzes artificiais (grupo 3, W16a): contagem + storage de pontual/spot e área.
                pass.set_bind_group(3, self.lights.bind_group(), &[]);
                pass.draw(0..FULLSCREEN_TRIANGLE_VERTICES, 0..1);
            }
            passes.push(PassRun::new("direct-lighting-materials", PassStatus::Executed));
            // 4b. gi-trace e gi-denoise (W37 DDGI): traço de fatia no BVH + integração em atlas octaédricos.
            let gi_reason = if !gi_plan.enabled {
                "GI desligado no preset"
            } else {
                rt_skip.unwrap_or("GI indisponível neste dispositivo")
            };
            let (gi_trace_status, gi_denoise_status) = if ddgi_ready {
                let skip_motion_ddgi = !still
                    && !repouso.em_repouso()
                    && camera_moving
                    && self.ddgi.as_ref().expect("ddgi validado").ready_for_motion_cadence()
                    && (self.jitter_frame & 1) == 1;
                if !still && self.last_enclosed {
                    let rt_scene = self.rt_scene.as_ref().expect("rt_scene validado");
                    let chaves = (rt_scene.key, rt_scene.surf_key);
                    self.ddgi.as_mut().expect("ddgi validado").notar_superficies(chaves);
                }
                // Interior já fechado: nada a recalcular até a cena, a grade ou a luz mudarem (também andando).
                let interior_pronto = !still && self.last_enclosed && {
                    let rt_scene = self.rt_scene.as_ref().expect("rt_scene validado");
                    !self.ddgi.as_ref().expect("ddgi validado").precisa_atualizar(&DdgiSceneLighting {
                        scene_hash: &scene.scene_hash,
                        scene_bounds: rt_scene.bounds,
                        camera_pos: camera.position,
                        enclosed: true,
                        sky: &ddgi_sky,
                        night: 1.0 - daylight,
                        light_night_boost: frame_sky.light_night_boost,
                        ambient_strength: AMBIENT_STRENGTH,
                        gi_scale: settings.gi_intensity(),
                        point_light_count: scene.lights.len() as u32,
                        ground_enabled: ground.entity.is_some(),
                        ground_color,
                    })
                };
                // Com o BVH anterior as sondas esperam: a conta nova só começa com a geometria nova.
                let luz_guardada = cortes.tem(CortesMovimento::LUZ_INDIRETA) && self.jitter_frame & 3 != 0 && self.ddgi.as_ref().is_some_and(DdgiLink::tem_luz);
                if !gi_capture_freeze && !skip_motion_ddgi && !interior_pronto && !bvh_anterior && !luz_guardada {
                    let rt_scene = self.rt_scene.as_ref().expect("rt_scene validado");
                    let (tri_surfaces, _) = rt_scene.tri_surfaces.as_ref().expect("tri_surfaces validado");
                    let ddgi = self.ddgi.as_mut().expect("ddgi validado");
                    let info = DdgiSceneLighting {
                        scene_hash: &scene.scene_hash,
                        scene_bounds: rt_scene.bounds,
                        camera_pos: camera.position,
                        enclosed: self.last_enclosed,
                        sky: &ddgi_sky,
                        night: 1.0 - daylight,
                        light_night_boost: frame_sky.light_night_boost,
                        ambient_strength: AMBIENT_STRENGTH,
                        gi_scale: settings.gi_intensity(),
                        point_light_count: scene.lights.len() as u32,
                        ground_enabled: ground.entity.is_some(),
                        ground_color,
                    };
                    let ddgi_tier = if repouso.use_capture_plan {
                        Tier::Capture
                    } else {
                        repouso.ddgi_boost_tier.map_or(plan.tier, |tier| tier.max(plan.tier))
                    };
                    let gi_divisor = if still || repouso.forca_resolucao_cheia {
                        1
                    } else if !repouso.em_repouso() && camera_moving {
                        economia.gi_raios_divisor().max(2)
                    } else {
                        economia.gi_raios_divisor()
                    };
                    let budget_override = repouso
                        .ddgi_budget
                        .or_else(|| (!camera_moving && ddgi.full_passes_done() < 6).then_some(preview_stationary_ddgi_budget(scene.lights.len())));
                    ddgi.sequencia_previa = !still;
                    let desc = {
                        ddgi.set_pre_exp_scale(frame_sky.pre_exp_scale);
                        ddgi.set_max_radiance_override(if frame_sky.pre_exp_scale > 1.01 {
                            Some(ddgi_night_max_radiance(frame_sky.pre_exp_stops, self.last_enclosure_sky_vis))
                        } else {
                            None
                        });
                        ddgi.begin_step(&self.gpu.queue, ddgi_tier, &info, budget_override, gi_divisor)
                    };
                    ddgi.sequencia_previa = false;
                    let perfil_ddgi_t0 = crate::perfil_edicao::iniciar();
                    ddgi.encode_update(
                        &self.gpu.device,
                        &self.gpu.queue,
                        &mut encoder,
                        &desc,
                        &DdgiTraceInputs {
                            bvh: &rt_scene.bvh,
                            tri_surfaces,
                        },
                    );
                    crate::perfil_edicao::registrar_luz_indireta(crate::perfil_edicao::decorrido_ms(perfil_ddgi_t0));
                }
                (PassStatus::Executed, PassStatus::Executed)
            } else {
                (PassStatus::NoOp(gi_reason), PassStatus::NoOp(gi_reason))
            };
            passes.push(PassRun::new("gi-trace", gi_trace_status));
            passes.push(PassRun::new("gi-denoise", gi_denoise_status));
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("ambient-ibl-ssao"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.targets.hdr.view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Load,
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                pass.set_pipeline(&self.pipelines.ambient);
                pass.set_bind_group(0, &self.frame_bind, &[]);
                pass.set_bind_group(1, &self.texture_bind, &[]);
                pass.set_bind_group(2, self.ao.ambient_bind_group().expect("AO preparado antes do ambiente"), &[]);
                pass.draw(0..FULLSCREEN_TRIANGLE_VERTICES, 0..1);
            }
            passes.push(PassRun::new("ambient-ibl-ssao", PassStatus::Executed));
            // Prévia parada: coleta difusa e reflexo por raio no lugar da aproximação por sondas/tela.
            let idle_rt_wanted = !still && repouso.acumulando && ddgi_ready && ibl_on && self.idle_rt_enabled;
            let idle_key_expected = self
                .rt_scene
                .as_ref()
                .map(|rt_scene| Self::idle_scene_key(rt_scene.key, rt_scene.surf_key, self.lamp_cache_key, lamp_emissive_scale));
            let idle_scene_current = idle_key_expected == self.idle_scene.as_ref().map(|(key, _)| *key);
            if let (Some(idle), Some((_, rt_scene))) = (self.idle_rt.as_mut(), self.idle_scene.as_ref()) {
                if let Some((tri_surfaces, _)) = rt_scene.tri_surfaces.as_ref() {
                    let ddgi_cache = self.ddgi.as_ref().and_then(|d| d.cache_for_pt(&scene.scene_hash));
                    let ready = idle_rt_wanted && idle_scene_current && ddgi_cache.is_some();
                    let inputs = PathTracerInputs {
                        bvh: &rt_scene.bvh,
                        tri_surfaces,
                        tlas: self.tlas.as_ref(),
                        lights: &self.lights,
                        targets: &self.targets,
                        bent_normal_view: &self.targets.gbuffer_normal_rough.view,
                        sky_oct_view: Some(self.ibl.prefiltered_view()),
                        ddgi_cache,
                    };
                    let glass = if rt_scene.has_glass {
                        render_raster::pathtrace_cpu::PATHTRACE_FLAG_HAS_GLASS
                    } else {
                        0
                    };
                    let uniform = scene_rt_uniform([1, 0, u32::from(settings.shadows.enabled), glass]);
                    if ready {
                        let key = pt_state_hash(
                            &view_projection,
                            &scene.scene_hash,
                            scene.revision,
                            &sky,
                            ground_color,
                            settings.ground.roughness as f32,
                            settings.shadows.enabled,
                            settings.gi_intensity(),
                            sky_visibility_for_frame,
                            daylight,
                            settings.artificial_light_scale(),
                            settings.lamp_brightness(),
                        ) ^ hdri_state.as_ref().map_or(0, |s| s.state_hash);
                        idle.set_cloud_shadow_view(cloud_shadow.cloned());
                        idle.encode(&self.gpu.queue, &mut encoder, &inputs, uniform, key);
                    } else {
                        idle.release(&self.gpu.queue, &mut encoder, &inputs, uniform);
                    }
                }
            }
            if let Some(ddgi) = self.ddgi.as_mut() {
                ddgi.atualizar_defasagem(&self.gpu.queue, bvh_anterior);
            }
            // W37: soma a irradiância difusa indireta das sondas DDGI em resolução cheia no `hdr`.
            if ddgi_compoe {
                if let (Some(ddgi), Some(ao_view)) = (self.ddgi.as_ref(), self.ao.ao_full_view()) {
                    ddgi.encode_composite(
                        &self.gpu.device,
                        &mut encoder,
                        &self.frame_bind,
                        &self.targets,
                        ao_view,
                        self.ao.sky_sh_buffer(),
                    );
                }
            }
            // G-denoise: denoiser espaço-temporal estilo SVGF (3 níveis à-trous por normal/profundidade/albedo).
            // Executa sob demanda quando há ruído estocástico de RT (sol ou luzes); em presets determinísticos
            // (Medium/CSM) evita 4 passes compute em tela cheia sem perder qualidade, mantendo override explícito.
            let svgf_allowed = self
                .denoise_override
                .unwrap_or(!still && !repouso.use_capture_plan && plan.tier != Tier::Draft && any_rt_shadows_executed);
            let svgf_strength = if svgf_allowed {
                render_post::svgf_cpu::svgf_strength_for_frame(still, repouso.use_capture_plan, repouso.acumulando, repouso.amostra_indice)
            } else {
                0.0
            };
            if svgf_strength > 0.0 {
                self.svgf
                    .encode(&mut self.gpu, &mut encoder, &self.targets, (depth_a, depth_b), svgf_strength, reset);
            } else {
                self.svgf.invalidate();
            }
            // W51: reflexos da cena (planar em espelhos à vista + SSR hierárquico no G-buffer) sobre `hdr`.
            let visible_ids: Vec<&str> = project_draws.iter().map(|entity| entity.id.as_str()).collect();
            let reflective = scene_has_reflective_materials(scene, &visible_ids);
            let ssr_orc = still || self.preview_orcamento_nivel.is_none_or(|orc| orc.ssr);
            let ssr_allowed = still || (repouso.ssr_habilitado.unwrap_or(true) && ssr_orc && !cortes.tem(CortesMovimento::REFLEXOS));
            // O reflexo traçado da prévia parada também entra por esta composição, inclusive em materiais foscos.
            let idle_resolved = idle_rt_wanted && idle_scene_current && self.idle_rt.as_ref().is_some_and(|idle| idle.frames() > 0);
            let ssr_active = self
                .ssr_override
                .unwrap_or(plan.tier != Tier::Draft && (reflective || idle_resolved) && ssr_allowed);
            let ssr_glass_bind = if ssr_active {
                let ambient_bind = self.ao.ambient_bind_group().expect("AO preparado antes do SSR");
                let mirror = detect_planar_mirror(scene, &visible_ids, camera.position);
                let mirror_plane = mirror
                    .as_ref()
                    .map(|m| ([m.point.x, m.point.y, m.point.z], [m.normal.x, m.normal.y, m.normal.z]));
                let planar_view = if let Some(m) = mirror.as_ref() {
                    let planar = self.planar.get_or_insert_with(|| PlanarPass::new(&self.gpu.device, &self.pipelines));
                    let planar_entities: Vec<_> = upload.entities.iter().filter(|entity| entity.id != GROUND_ENTITY_ID).cloned().collect();
                    Some(planar.render(
                        &self.gpu.device,
                        &self.gpu.queue,
                        &mut encoder,
                        m,
                        material_set,
                        ambient_bind,
                        self.lights.bind_group(),
                        &planar_entities,
                        &PlanarRenderParams {
                            view_proj: view_projection,
                            camera_pos: [camera.position.x, camera.position.y, camera.position.z],
                            sun_dir: [sky.sun_direction[0], sky.sun_direction[1], sky.sun_direction[2]],
                            sun_color: sky.sun_color,
                            sky_zenith: sky.zenith,
                            sky_horizon: sky.horizon,
                            lighting: [AMBIENT_STRENGTH, uniforms.lighting[1], uniforms.lighting[2], uniforms.lighting[3]],
                            full_width: self.width,
                            full_height: self.height,
                            full_res: still || repouso.ssr_full_res,
                        },
                    ))
                } else {
                    if let Some(planar) = self.planar.as_mut() {
                        planar.release();
                    }
                    None
                };
                if !still {
                    self.ssr_frame = self.ssr_frame.wrapping_add(1);
                }
                self.ssr.set_max_radiance((SSR_MAX_RADIANCE * frame_sky.pre_exp_scale).min(HDR_F16_MAX));
                self.ssr.encode(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    &self.targets,
                    &self.frame_bind,
                    &self.texture_bind,
                    ambient_bind,
                    planar_view,
                    self.lights.point_count_buffer(),
                    self.lights.point_storage_buffer(),
                    &SsrFrameParams {
                        view_proj: mat4_to_uniform(&jittered_vp),
                        inv_view_proj: mat4_to_uniform(&inv_view_projection),
                        camera_pos: [camera.position.x, camera.position.y, camera.position.z],
                        depth_ab: [depth_a, depth_b],
                        near: camera.near,
                        far: camera.far,
                        jitter,
                        frame_seed: if still { rt_frame } else { self.ssr_frame },
                        full_res: still || repouso.ssr_full_res,
                        // W60/F6/F6b: 1 na captura; ¼ durante movimento contínuo da câmera; 2 em repouso progressivo.
                        downscale: if still {
                            1
                        } else if let Some(down) = repouso.ssr_downscale {
                            down
                        } else if repouso.forca_resolucao_cheia {
                            1
                        } else if !repouso.em_repouso() && camera_moving {
                            economia.ssr_downscale().max(4)
                        } else {
                            economia.ssr_downscale()
                        },
                        camera_moving,
                        reset_history: reset || first_still,
                        mirror_plane,
                    },
                );
                self.ssr.glass_bind_group()
            } else {
                self.ssr.release();
                if let Some(planar) = self.planar.as_mut() {
                    planar.release();
                }
                None
            };
            // 4c. névoa/perspectiva aérea (W20a): lê a profundidade linear e compõe `hdr = hdr·T + L`
            // antes dos pós. Densidade 0 ⇒ nenhum compute e nenhum passe (NoOp declarado).
            if let Some(link) = self.atmosphere.as_mut() {
                link.encode_fog(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    &self.targets,
                    &self.targets.gbuffer_depth_view,
                    mat4_to_uniform(&inv_view_projection),
                    [camera.position.x, camera.position.y, camera.position.z],
                    &frame_sky.atm_sky,
                    settings,
                    &atmosphere_plan,
                );
                if atmosphere_plan.fog {
                    atmosphere_run.fog = PassStatus::Executed;
                }
            } else if atmosphere_plan.fog {
                atmosphere_run.fog = PassStatus::NoOp("céu GPU indisponível: névoa no gradiente analítico");
            }
            (ao_run, ssr_glass_bind)
        };
        let new_planar_bytes = self.planar.as_ref().map_or(0, PlanarPass::texture_bytes);
        if new_planar_bytes != self.planar_bytes {
            self.gpu.texture_bytes = self.gpu.texture_bytes.saturating_sub(self.planar_bytes) + new_planar_bytes;
            self.planar_bytes = new_planar_bytes;
        }
        let new_ssr_bytes = self.ssr.texture_bytes();
        if new_ssr_bytes != self.ssr_bytes {
            self.gpu.texture_bytes = self.gpu.texture_bytes.saturating_sub(self.ssr_bytes) + new_ssr_bytes;
            self.ssr_bytes = new_ssr_bytes;
        }
        // Contabilidade das texturas criadas sob demanda (nuvens/névoa).
        let atmosphere_bytes = self.atmosphere.as_ref().map_or(0, AtmosphereLink::texture_bytes);
        if atmosphere_bytes != self.atmosphere_bytes {
            self.gpu.texture_bytes = self.gpu.texture_bytes.saturating_sub(self.atmosphere_bytes).saturating_add(atmosphere_bytes);
            self.atmosphere_bytes = atmosphere_bytes;
        }
        // 5b. alpha-pass (W47): passe forward transparente (vidros e materiais blend) depois da
        // iluminação opaca + DDGI + névoa e antes do pós/TAA. Cena sem transparência fica NoOp (0 custo).
        let pt_owns_glass = pt_ready && self.rt_scene.as_ref().is_some_and(|rt_scene| rt_scene.has_glass);
        let alpha_draw_calls = if has_transparent_draws(&project_draws, &material_set.transparent) && !pt_owns_glass {
            let ambient_bind = self.ao.ambient_bind_group().expect("AO preparado antes do alpha-pass");
            let calls = self.alpha.render(
                &mut encoder,
                &self.targets.hdr.view,
                &self.targets.gbuffer_depth_view,
                &self.frame_bind,
                material_set,
                ambient_bind,
                self.lights.bind_group(),
                ssr_glass_bind,
                &project_draws,
                [camera.position.x, camera.position.y, camera.position.z],
                &mat4_to_uniform(&jittered_vp),
                &|encoder| self.ssr.refresh_color_pyramid(encoder, &self.targets),
            );
            passes.push(PassRun::new("alpha-pass", PassStatus::Executed));
            calls
        } else {
            passes.push(PassRun::new("alpha-pass", PassStatus::NoOp("sem materiais transparentes na cena")));
            0
        };

        // 5c. W58: raios de sol volumétricos — de dia e com o CSM ativo. Na captura traçada o quadro só descreve a
        // névoa (`capture_fog`); `run_tiled_capture` a marcha uma vez para a imagem inteira.
        if !pt_ready || still {
            use render_raster::volumetric::{
                camera_under_roof, density_for_coverage, density_for_setting, VolumetricUniform, VOLUMETRIC_ANISOTROPY_DEFAULT, VOLUMETRIC_MAX_DIST_M,
            };
            // W59: o painel manda `atmosphere.volumetric` (ausente = ligado com 0,5). A env var continua
            // valendo como sobreposição de teste e substitui a densidade calculada do setting.
            let base_density = std::env::var("HESTIA_VOLUMETRIC_DENSITY")
                .ok()
                .and_then(|v| v.parse::<f32>().ok())
                .unwrap_or_else(|| density_for_setting(settings.atmosphere.volumetric_enabled(), settings.atmosphere.volumetric_intensity() as f32));
            let indoor = camera_under_roof(
                [camera.position.x, camera.position.y, camera.position.z],
                // Caixas no mundo calculadas no upload (o app não manda `aabb`); o chão não é cobertura.
                upload
                    .entities
                    .iter()
                    .filter(|entity| crate::ground::casts_shadow(&entity.id))
                    .map(|entity| entity.bounds_world),
            );
            let outdoor_sun_fade = if indoor {
                1.0
            } else {
                ((frame_sky.atm_sky.sun_direction[2] - 0.10) / 0.22).clamp(0.0, 1.0)
            };
            // O pico solar extraído de um HDRI não tem atmosfera correspondente: prévia e captura omitem.
            let hdri_gain = if hdri_state.is_some() { 0.0 } else { 1.0 };
            // "Névoa na prévia" desligada poupa a placa só no quadro interativo; a captura segue a cena.
            let preview_gain = if fog_in_frame(still, settings) { 1.0 } else { 0.0 };
            let density = density_for_coverage(base_density, indoor) * outdoor_sun_fade * hdri_gain * preview_gain;
            let density = if cortes.tem(CortesMovimento::NEVOA) { 0.0 } else { density };
            let sun_up = sky.sun_direction[2] > 0.0 && shadows_enabled;
            let vol_frame = if still && self.video_wind_time.is_some() && wind_cfg.loop_sec > 1e-4 {
                (rt_frame % 64) as f32
            } else if taa_on || still {
                self.volumetric_frame = self.volumetric_frame.wrapping_add(1);
                (self.volumetric_frame % 64) as f32
            } else {
                0.0
            };
            let frame = VolumetricUniform {
                inv_view_proj: mat4_to_uniform(&inv_view_projection),
                camera_pos: [camera.position.x, camera.position.y, camera.position.z, 1.0],
                sun_dir: [
                    sky.sun_direction[0],
                    sky.sun_direction[1],
                    sky.sun_direction[2],
                    if !sun_up {
                        0.0
                    } else if pt_ready {
                        1.0
                    } else {
                        2.0
                    },
                ],
                sun_color: [sky.sun_color[0], sky.sun_color[1], sky.sun_color[2], 0.0],
                params: [density, VOLUMETRIC_ANISOTROPY_DEFAULT, VOLUMETRIC_MAX_DIST_M, vol_frame],
                screen: [0.0; 4],
            };
            let (w, h) = (self.width, self.height);
            if pt_ready {
                self.capture_fog = shadow_frame.clone().filter(|_| density > 0.0 && sun_up).map(|shadow_frame| CaptureFog {
                    uniform: frame,
                    shadow_frame,
                    shadow_params: ShadowParams {
                        plan: plan.shadow,
                        light_tan: light_tan(settings.shadows.sharpness),
                    },
                });
            } else {
                self.volumetric.record(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    &self.targets.gbuffer_depth_view,
                    &self.targets.hdr.view,
                    self.shadow.sample_bind_group(),
                    w,
                    h,
                    // W60/G-027-final/F6b: captura usa 1; vídeo sem TAA usa 2 com filtro 3x3; movimento reduz volumetric para ¼ por eixo.
                    if still && self.video_wind_time.is_some() {
                        2
                    } else if still {
                        1
                    } else if !repouso.em_repouso() && camera_moving {
                        economia.volumetrico_downscale().max(4)
                    } else {
                        repouso.volumetric_downscale.unwrap_or_else(|| economia.volumetrico_downscale())
                    },
                    frame,
                );
            }
        }

        // dof (W21b): HDR + profundidade do GBuffer → `hdr.dof`. Foco automático roda no mesmo nó
        // (compute 1×1 dentro do `DofPass`). Desligado, nenhum recurso é alocado nem executado.
        let dof_view: Option<&wgpu::TextureView> = if pos.dof {
            let target = self.post.dof.as_mut().expect("DOF alocado quando pedido");
            let PostPass::Dof(pass) = &mut target.pass else {
                unreachable!("alvo de DOF com outro passe")
            };
            let inputs = DofInputs {
                color: &self.targets.hdr.view,
                depth: &self.targets.gbuffer_depth_view,
            };
            let outputs = DofOutputs { color: &target.view };
            pass.encode(&mut encoder, &inputs, &outputs);
            passes.push(PassRun::new("dof", PassStatus::Executed));
            Some(&target.view)
        } else {
            passes.push(PassRun::new("dof", PassStatus::NoOp("lente sem DOF: ausente, desligada ou preset draft")));
            None
        };
        // motion-blur (W21b): cor do DOF (ou HDR) + velocidade e profundidade do GBuffer → `hdr.mb`.
        let mb_view: Option<&wgpu::TextureView> = if pos.motion_blur {
            let target = self.post.motion_blur.as_mut().expect("motion blur alocado quando pedido");
            let PostPass::MotionBlur(pass) = &target.pass else {
                unreachable!("alvo de motion blur com outro passe")
            };
            let color = dof_view.unwrap_or(&self.targets.hdr.view);
            let inputs = MotionBlurInputs {
                color,
                velocity: &self.targets.gbuffer_velocity.view,
                depth: &self.targets.gbuffer_depth_view,
            };
            let outputs = MotionBlurOutputs { color: &target.view };
            pass.encode(&mut encoder, &inputs, &outputs);
            passes.push(PassRun::new("motion-blur", PassStatus::Executed));
            Some(&target.view)
        } else {
            passes.push(PassRun::new(
                "motion-blur",
                PassStatus::NoOp("motion blur desligado (`lens.motionBlur` ausente ou 0)"),
            ));
            None
        };
        // Cor HDR que entra no TAA: `hdr.mb` → `hdr.dof` → `hdr` (aliases de antes quando desligados).
        let pre_taa: &wgpu::TextureView = mb_view.or(dof_view).unwrap_or(&self.targets.hdr.view);
        if still && sample.is_some() {
            self.still_last_pt_ready = pt_ready;
            if !pt_ready && settings.quality.ai_denoise_enabled() && render_post::oidn::is_oidn_available() {
                let recreate = self.still_hdr_accum.as_ref().is_none_or(|a| a.dimensions() != (self.width, self.height));
                if recreate {
                    self.still_hdr_accum = Some(StillHdrAccumPass::new(&self.gpu.device, self.width, self.height));
                }
                if let Some(accum) = self.still_hdr_accum.as_mut() {
                    let reset_accum = accum.total_weight() <= 0.0;
                    accum.accumulate_view(&self.gpu.device, &self.gpu.queue, &mut encoder, pre_taa, 1.0, reset_accum);
                }
            }
        }
        // taa (F4.5): entre motion-blur e bloom-down; desabilitado quando o path tracer acumula linearmente.
        if effective_taa_on {
            // O TAA lê a cor que o DOF/motion blur deixou; sem eles, continua lendo `hdr` (bits de hoje).
            if pos.dof || pos.motion_blur {
                self.taa.set_color(pre_taa);
                self.taa_custom_input = true;
            } else if self.taa_custom_input {
                self.taa.set_color(&self.targets.hdr.view);
                self.taa_custom_input = false;
            }
            let upscaling = self.width < self.display_width || self.height < self.display_height;
            let mut taa_params = TaaParams::new(self.display_width, self.display_height, (depth_a, depth_b), reset, mat4_to_uniform(&reproj));
            if upscaling && !repouso.acumulando {
                taa_params = taa_params.with_upscale(self.width, self.height, jitter, upscale_rcas_strength);
            } else if repouso.acumulando && !reset {
                let alpha = if ddgi_ready && !self.idle_ddgi_frozen {
                    repouso.taa_alpha_still.max(0.15)
                } else if let Some(lock_frame) = self.idle_ddgi_lock_frame.filter(|&f| f > 0) {
                    let post_lock = repouso.amostra_indice.saturating_sub(lock_frame);
                    (1.0 / (post_lock.saturating_add(7)) as f32).clamp(0.0, 1.0)
                } else {
                    repouso.taa_alpha_still
                };
                taa_params = taa_params.with_progressive(alpha, repouso.taa_bb_sigma);
            }
            self.taa.update(&self.gpu.queue, taa_params);
            self.taa.render_with_upscale(&mut encoder, upscaling && !repouso.acumulando);
            passes.push(PassRun::new("taa", PassStatus::Executed));
        } else {
            passes.push(PassRun::new(
                "taa",
                PassStatus::NoOp("AA temporal desligado neste preset (draft, captura ou path tracing)"),
            ));
        }
        // Cor HDR que alimenta o bloom e a grade: saída do TAA ou o HDR do frame.
        let scene_view: &wgpu::TextureView = if effective_taa_on { self.taa.output_view() } else { pre_taa };
        // bloom-down/bloom-up (W14a): pirâmide do bloom na ordem canônica (C14); sem peso, nenhum
        // passe roda e `hdr.bloom` nem é alocado.
        let bloom_active = pos.bloom_down && self.post.bloom.is_some();
        if bloom_active {
            let target = self.post.bloom.as_ref().expect("bloom alocado quando pedido");
            let PostPass::Bloom(pass) = &target.pass else {
                unreachable!("alvo de bloom com passe de grade")
            };
            let bloom_input = if upscaling_hdr { &self.targets.hdr.view } else { scene_view };
            pass.encode(&mut encoder, &BloomInputs { color: bloom_input }, &BloomOutputs { bloom: &target.view });
            passes.push(PassRun::new("bloom-down", PassStatus::Executed));
            passes.push(PassRun::new("bloom-up", PassStatus::Executed));
        } else {
            passes.push(PassRun::new("bloom-down", PassStatus::NoOp("bloom desligado")));
            passes.push(PassRun::new("bloom-up", PassStatus::NoOp("bloom desligado")));
        }
        // sharpen (W76/W14a): primeiro o CAS adaptativo sobre a saída do TAA (ficha W76) e depois a
        // cadeia do `grade` (cor e vinheta), tudo em HDR linear antes do tonemap. Sem os dois, o
        // tonemap lê a cor original.
        let cas_view: Option<&wgpu::TextureView> = if cas_on {
            let target = self.post.sharpen.as_ref().expect("nitidez alocada quando pedida");
            let PostPass::Sharpen(pass) = &target.pass else {
                unreachable!("alvo de nitidez com outro passe")
            };
            let inputs = SharpenInputs {
                color: scene_view,
                velocity: &self.targets.gbuffer_velocity.view,
            };
            let outputs = SharpenOutputs { color: &target.view };
            pass.encode(&mut encoder, &inputs, &outputs);
            Some(&target.view)
        } else {
            None
        };
        let grade_input = cas_view.unwrap_or(scene_view);
        let grade_view: Option<&wgpu::TextureView> = if pos.grade {
            let target = self.post.grade.as_ref().expect("grade alocado quando pedido");
            let PostPass::Grade(pass) = &target.pass else {
                unreachable!("alvo de grade com passe de nitidez")
            };
            pass.encode(&mut encoder, &GradeInputs { color: grade_input }, &GradeOutputs { color: &target.view });
            Some(&target.view)
        } else {
            None
        };
        if cas_on || pos.grade {
            passes.push(PassRun::new("sharpen", PassStatus::Executed));
        } else {
            passes.push(PassRun::new("sharpen", PassStatus::NoOp("nitidez adaptativa e grade desligadas")));
        }
        // 9b. exposure (F2.6b): histograma do HDR e multiplicador; a cópia põe o resultado no uniform
        // do tonemap, no mesmo encoder. Manual: NoOp, a exposição já está no uniform (`ToneParams`).
        // Still: o EV do primeiro quadro fica congelado e a cópia é pulada (o uniform já o tem).
        if auto_exposure && (frozen_ev.is_none() || (still && self.measure_exposure_with_frozen)) {
            self.exposure.encode(&mut encoder, &self.exposure_texture_bind, self.width, self.height);
            if frozen_ev.is_none() {
                self.tonemap.copy_exposure_from(&mut encoder, self.exposure.result_buffer());
            }
            passes.push(PassRun::new("exposure", PassStatus::Executed));
        } else {
            passes.push(PassRun::new("exposure", PassStatus::NoOp("exposição manual ou congelada em repouso/still")));
        }

        // 10. tonemap (HDR → ldr.linear, sRGB com dither desde a W36 + efeitos G-foto sob demanda).
        let color_view = grade_view.or(cas_view).unwrap_or(scene_view);
        if photo.auto_white_balance {
            let freeze_awb = if still {
                sample.unwrap_or(1) > 1 && self.awb_has_result
            } else {
                repouso.congelar_exposicao && self.idle_frozen_ev.is_some() && self.awb_has_result
            };
            // O quadro de preparo da captura (sem amostra, ainda sem luz indireta) não mede o balanço de branco:
            // ele sobrescrevia o da prévia, que a imagem final reaproveita, e a captura saía com outra cor.
            let preparo = still && sample.is_none();
            if !freeze_awb && !preparo {
                let fresh = still || !self.awb_has_result;
                self.awb.encode(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    render_post::awb::AwbInputs {
                        hdr_view: color_view,
                        depth_view: &self.targets.gbuffer_depth_view,
                        width: self.display_width,
                        height: self.display_height,
                        fresh,
                        keep_cast: awb_keep_cast(settings, sky.sun_direction),
                    },
                );
                self.awb_has_result = true;
            }
            self.tonemap.copy_awb_from(&mut encoder, self.awb.result_buffer());
        } else {
            self.awb_has_result = false;
        }
        let eff_local_tonemap = (photo.local_tonemap as f32).max(frame_sky.sunset_local_tonemap);
        let base_luma_view: Option<&wgpu::TextureView> = if eff_local_tonemap > 0.0 || frame_sky.highlight_compress > 0.0 {
            let _ = self.local_tonemap.encode(
                &self.gpu.device,
                &self.gpu.queue,
                &mut encoder,
                color_view,
                self.display_width,
                self.display_height,
            );
            Some(self.local_tonemap.output_view())
        } else {
            None
        };
        let bloom_view = if bloom_active {
            &self.post.bloom.as_ref().expect("bloom ativo").view
        } else {
            color_view
        };
        let tonemap_input = self
            .tonemap
            .texture_bind_group_for_photo_views(&self.gpu.device, color_view, bloom_view, base_luma_view);
        self.tonemap.render(&mut encoder, &self.targets, &self.tonemap_uniform_bind, &tonemap_input);
        passes.push(PassRun::new("tonemap", PassStatus::Executed));

        // 10b. destaque de material (conta-gotas): só na prévia (leitura assíncrona); a captura não o desenha.
        if let (Some(highlight), Readback::Async | Readback::Present) = (self.highlight.as_ref(), &readback) {
            let flags: Vec<bool> = upload
                .material_ids
                .iter()
                .map(|id| !id.is_empty() && highlight.ids.contains(render_raster::highlight_cpu::base_id(id)))
                .collect();
            let draws = self.highlight_pass.record(
                &self.gpu.device,
                &self.gpu.queue,
                &mut encoder,
                &self.frame_bind,
                &self.targets.gbuffer_depth_view,
                &self.targets.ldr.view,
                (self.display_width, self.display_height),
                &project_draws,
                material_set,
                &flags,
                highlight.fill_alpha,
                highlight.outline_alpha,
                render_raster::highlight_cpu::HIGHLIGHT_RGB,
            );
            let _ = draws;
        }

        // 11. encode: fora do frame time (a chamada é de quem consome o frame).
        passes.push(PassRun::new("encode", PassStatus::OutsideFrame));

        let perfil_sub = std::time::Instant::now();
        self.gpu.queue.submit(Some(encoder.finish()));
        {
            let ms = perfil_sub.elapsed().as_secs_f64() * 1e3;
            if ms > 50.0 {
                crate::atmosphere_link::perfil_log(&format!("frame: queue.submit {ms:.1} ms"));
            }
        }
        self.taa_valid = effective_taa_on;
        // W33c: a prévia enfileira a cópia do `ldr` (e das 16 B da exposição) num anel e devolve os
        // pixels de um quadro anterior; a captura lê de forma síncrona e determinística.
        let exposure_copy = (auto_exposure && frozen_ev.is_none()).then(|| self.exposure.result_buffer());
        let pixels = match readback {
            Readback::Sync => self.read_ldr()?,
            Readback::Async => {
                let perfil_rb = std::time::Instant::now();
                self.preview_readback.submit(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &self.targets.ldr.texture,
                    self.display_width,
                    self.display_height,
                    exposure_copy,
                )?;
                {
                    let ms = perfil_rb.elapsed().as_secs_f64() * 1e3;
                    if ms > 50.0 {
                        crate::atmosphere_link::perfil_log(&format!("frame: readback.submit {ms:.1} ms"));
                    }
                }
                // Poll não bloqueante: atualiza a última amostra de exposição; os pixels ficam no anel.
                self.preview_readback.poll(&self.gpu.device)?;
                Vec::new()
            }
            Readback::Present => {
                // 0.2.8: nada volta para a CPU; só as 16 B da exposição entram no anel.
                self.preview_readback.submit_exposure_only(&self.gpu.device, &self.gpu.queue, exposure_copy)?;
                self.preview_readback.poll(&self.gpu.device)?;
                self.finish_present_frame()?;
                Vec::new()
            }
            Readback::ExposureOnly => {
                self.preview_readback.submit_exposure_only(&self.gpu.device, &self.gpu.queue, exposure_copy)?;
                self.preview_readback.poll(&self.gpu.device)?;
                Vec::new()
            }
            Readback::None => Vec::new(),
        };
        // EV efetivo: no still, o que o frame aplicou (medido no primeiro quadro, congelado nos
        // demais, ou manual). Na prévia a leitura serve de sinal de convergência da auto-exposição;
        // no caminho assíncrono vale a última amostra pronta (latência de um quadro, W33c).
        let needs_exposure_read = auto_exposure && (!still || frozen_ev.is_none());
        let exposure_readback: Option<(f32, Option<f32>)> = match readback {
            Readback::Sync if needs_exposure_read => {
                let readback = self.exposure.read(&self.gpu.device).map_err(FrameError::Gpu)?;
                Some((readback.solve.ev, readback.solve.log2_mean))
            }
            Readback::Async | Readback::Present | Readback::ExposureOnly => {
                self.preview_readback.exposure_readback().map(|sample| (sample.ev, sample.log2_mean))
            }
            _ => None,
        };
        // W65: guarda o EV que a prévia aplicou (já com a adaptação/histórico). Durante a acumulação
        // em repouso (`idle_frozen_ev`), congela a leitura para não introduzir degrau de exposição.
        if !still && auto_exposure && self.idle_frozen_ev.is_none() {
            if let Some((ev, _)) = exposure_readback {
                if ev.is_finite() {
                    self.preview_exposure_ev = Some(ev);
                }
            }
        }
        let exposure_ev = if still {
            if auto_exposure {
                Some(match (frozen_ev, exposure_readback) {
                    (Some(ev), _) => f64::from(ev),
                    (None, Some((ev, _))) => f64::from(ev),
                    (None, None) => return Err(FrameError::Gpu("exposição automática sem leitura".to_owned())),
                })
            } else {
                Some(settings.atmosphere.exposure.ev)
            }
        } else {
            self.idle_frozen_ev.map(f64::from)
        };
        let exposure_settling = !still
            && self.idle_frozen_ev.is_none()
            && auto_exposure
            && exposure_readback.is_none_or(|(ev, log2_mean)| {
                auto_exposure_adapting_mode_capped(
                    ev,
                    log2_mean,
                    settings.atmosphere.exposure.target as f32,
                    settings.atmosphere.exposure.ev as f32,
                    exposure_ev_limit,
                    EXPOSURE_SETTLE_EV,
                    mode_bias_ev(exposure_mode) + frame_sky.auto_ev_bias,
                    exposure_ev_cap,
                )
            });
        self.luz_interior_pendente =
            !still && ddgi_ready && self.last_enclosed && (bvh_anterior || self.ddgi.as_ref().is_some_and(DdgiLink::interior_incompleto));
        let gi_settling = self.luz_interior_pendente
            || (ddgi_ready && self.ddgi.as_ref().is_some_and(DdgiLink::settling))
            || self.idle_rt.as_ref().is_some_and(IdleRtPass::settling);
        let bvh_settling = self.rt_async.is_pending();
        let settling = frame_settling(cloud_settling || gi_settling || bvh_settling, exposure_settling, self.taa_warmup);

        self.gpu.buffer_bytes = self.uploader.resident_bytes()
            + self.readback.size()
            + self.preview_readback.buffer_bytes()
            + std::mem::size_of::<FrameUniforms>() as u64
            + self.shadow.buffer_bytes()
            + self.lights.bytes()
            + self.rt_scene.as_ref().map_or(0, |rt_scene| {
                rt_scene.bvh.upload_bytes + rt_scene.tri_surfaces.as_ref().map_or(0, |(_, bytes)| *bytes)
            })
            + self.ddgi.as_ref().map_or(0, DdgiLink::buffer_bytes)
            + self.path_tracer.as_ref().map_or(0, PathTracerPass::buffer_bytes);
        let stats = FrameStats {
            width: self.display_width,
            height: self.display_height,
            adapter: self.gpu.info.clone(),
            draw_calls: culling.draw_calls() + alpha_draw_calls,
            shadow_draw_calls,
            shadow_rt_rays,
            culled: culling.culled,
            vertices: culling.visible.iter().map(|entity| u64::from(entity.mesh.index_count)).sum(),
            skipped_binary: upload.skipped_binary,
            skipped_meshless: upload.skipped_meshless,
            upload_bytes: upload.upload_bytes,
            terrain_missing: ground.terrain_missing,
            texture_warnings,
            ao: ao_run,
            atmosphere: atmosphere_run,
            taa: effective_taa_on,
            samples: 1,
            working_set_mib: self.gpu.working_set_mib(),
            within_target: self.gpu.within_target(),
            within_limit: self.gpu.within_limit(),
            cpu_ms: started.elapsed().as_secs_f64() * 1000.0,
            oidn_ms: None,
            passes,
            exposure_ev,
            settling,
        };
        Ok(Frame {
            width: self.display_width,
            height: self.display_height,
            pixels,
            stats,
        })
    }

    /// Número de construções do BVH do `shadows-rt` desde a criação do grafo.
    #[must_use]
    pub fn debug_rt_builds(&self) -> u32 {
        self.rt_builds
    }

    /// Máscara `shadow.rt` do último frame (visibilidade por pixel, em ordem de linha). `None` se o
    /// leitor de GPU falhar. Para testes e depuração; fora do frame time.
    #[must_use]
    pub fn debug_shadow_rt(&self) -> Option<Vec<f32>> {
        self.rt.read_visibility(&self.gpu)
    }

    /// Garante o volume DDGI quando o GI está habilitado; desligado, libera os atlas e zera a conta.
    fn ensure_ddgi(&mut self, enabled: bool) {
        if !enabled {
            self.release_ddgi();
            self.ddgi_failed = false;
            return;
        }
        if self.ddgi.is_some() || self.ddgi_failed {
            return;
        }
        match DdgiLink::new(&self.gpu, &self.pipelines.frame_layout) {
            Ok(link) => {
                self.gpu.texture_bytes += link.texture_bytes();
                self.ddgi = Some(link);
                self.ddgi_failed = false;
            }
            Err(error) => {
                eprintln!("DDGI indisponível neste dispositivo: {error}");
                self.ddgi_failed = true;
            }
        }
    }

    fn release_ddgi(&mut self) {
        if let Some(old) = self.ddgi.take() {
            self.gpu.texture_bytes = self.gpu.texture_bytes.saturating_sub(old.texture_bytes());
        }
    }

    fn release_shadow_denoise(&mut self) {
        if let Some(old) = self.shadow_denoise.take() {
            self.gpu.texture_bytes = self.gpu.texture_bytes.saturating_sub(old.texture_bytes_total());
        }
    }

    /// Garante o denoise da máscara de sombra RT no tamanho atual. `false` = não foi possível criar.
    fn ensure_shadow_denoise(&mut self) -> bool {
        let size = (self.width, self.height);
        if self.shadow_denoise.as_ref().is_some_and(|link| link.size() == size) {
            return true;
        }
        if self.shadow_denoise_failed == Some(size) {
            return false;
        }
        if let Some(old) = self.shadow_denoise.take() {
            self.gpu.texture_bytes = self.gpu.texture_bytes.saturating_sub(old.texture_bytes_total());
        }
        match ShadowDenoiseLink::new(&mut self.gpu, self.width, self.height) {
            Ok(link) => {
                self.shadow_denoise = Some(link);
                self.shadow_denoise_failed = None;
                true
            }
            Err(error) => {
                eprintln!("denoise da sombra indisponível neste dispositivo: {error}");
                self.shadow_denoise_failed = Some(size);
                false
            }
        }
    }

    fn read_ldr(&self) -> Result<Vec<u8>, FrameError> {
        let width = self.display_width;
        let height = self.display_height;
        let padded = padded_bytes_per_row(width);
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.readback"),
        });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &self.targets.ldr.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &self.readback,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded),
                    rows_per_image: Some(height),
                },
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        self.gpu.queue.submit(Some(encoder.finish()));

        let slice = self.readback.slice(..);
        let (sender, receiver) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = sender.send(result);
        });
        self.gpu
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|error| FrameError::Gpu(error.to_string()))?;
        receiver
            .recv()
            .map_err(|error| FrameError::Gpu(error.to_string()))?
            .map_err(|error| FrameError::Gpu(error.to_string()))?;

        let data = slice.get_mapped_range().map_err(|error| FrameError::Gpu(error.to_string()))?;
        let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
        for row in 0..height as usize {
            let start = row * padded as usize;
            pixels.extend_from_slice(&data[start..start + width as usize * 4]);
        }
        drop(data);
        self.readback.unmap();
        if pixels.is_empty() {
            return Err(FrameError::EmptyFrame);
        }
        Ok(pixels)
    }

    fn read_texture_tight(&self, texture: &wgpu::Texture, width: u32, height: u32, bpp: u32) -> Result<Vec<u8>, FrameError> {
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let unpadded = width.checked_mul(bpp).ok_or_else(|| FrameError::Gpu("overflow de leitura".to_owned()))?;
        let padded = unpadded.div_ceil(align) * align;
        let size = u64::from(padded) * u64::from(height);
        let staging = create_readback_sized(&self.gpu.device, size, "hestia.oidn.readback");
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.oidn.copy"),
        });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &staging,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded),
                    rows_per_image: Some(height),
                },
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        self.gpu.queue.submit(Some(encoder.finish()));

        let slice = staging.slice(..);
        let (sender, receiver) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = sender.send(result);
        });
        self.gpu
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|error| FrameError::Gpu(error.to_string()))?;
        receiver
            .recv()
            .map_err(|error| FrameError::Gpu(error.to_string()))?
            .map_err(|error| FrameError::Gpu(error.to_string()))?;

        let data = slice.get_mapped_range().map_err(|error| FrameError::Gpu(error.to_string()))?;
        let mut out = Vec::with_capacity(unpadded as usize * height as usize);
        for row in 0..height as usize {
            let start = row * padded as usize;
            out.extend_from_slice(&data[start..start + unpadded as usize]);
        }
        drop(data);
        staging.unmap();
        Ok(out)
    }

    fn read_tile_aux_pair(
        &self,
        albedo_tex: &wgpu::Texture,
        normal_tex: &wgpu::Texture,
        size: u32,
        staging: &wgpu::Buffer,
    ) -> Result<(Vec<u8>, Vec<u8>), FrameError> {
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let alb_unp = size.checked_mul(4).ok_or_else(|| FrameError::Gpu("overflow albedo".to_owned()))?;
        let alb_pad = alb_unp.div_ceil(align) * align;
        let alb_bytes_total = u64::from(alb_pad) * u64::from(size);
        let nrm_unp = size.checked_mul(8).ok_or_else(|| FrameError::Gpu("overflow normal".to_owned()))?;
        let nrm_pad = nrm_unp.div_ceil(align) * align;
        let nrm_bytes_total = u64::from(nrm_pad) * u64::from(size);
        let total = alb_bytes_total + nrm_bytes_total;

        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.tile.aux_copy"),
        });
        let extent = wgpu::Extent3d {
            width: size,
            height: size,
            depth_or_array_layers: 1,
        };
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: albedo_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: staging,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(alb_pad),
                    rows_per_image: Some(size),
                },
            },
            extent,
        );
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: normal_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: staging,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: alb_bytes_total,
                    bytes_per_row: Some(nrm_pad),
                    rows_per_image: Some(size),
                },
            },
            extent,
        );
        self.gpu.queue.submit(Some(encoder.finish()));

        let slice = staging.slice(..total);
        let (sender, receiver) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = sender.send(result);
        });
        self.gpu
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|error| FrameError::Gpu(error.to_string()))?;
        receiver
            .recv()
            .map_err(|error| FrameError::Gpu(error.to_string()))?
            .map_err(|error| FrameError::Gpu(error.to_string()))?;

        let data = slice.get_mapped_range().map_err(|error| FrameError::Gpu(error.to_string()))?;
        let mut alb_out = Vec::with_capacity(alb_unp as usize * size as usize);
        for row in 0..size as usize {
            let start = row * alb_pad as usize;
            alb_out.extend_from_slice(&data[start..start + alb_unp as usize]);
        }
        let mut nrm_out = Vec::with_capacity(nrm_unp as usize * size as usize);
        let nrm_base = alb_bytes_total as usize;
        for row in 0..size as usize {
            let start = nrm_base + row * nrm_pad as usize;
            nrm_out.extend_from_slice(&data[start..start + nrm_unp as usize]);
        }
        drop(data);
        staging.unmap();
        Ok((alb_out, nrm_out))
    }

    fn read_awb_bytes(&self) -> Result<[u8; 16], FrameError> {
        let staging = create_readback_sized(&self.gpu.device, 16, "hestia.oidn.awb_readback");
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.oidn.awb_copy"),
        });
        encoder.copy_buffer_to_buffer(self.awb.result_buffer(), 0, &staging, 0, 16);
        self.gpu.queue.submit(Some(encoder.finish()));

        let slice = staging.slice(..);
        let (sender, receiver) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = sender.send(result);
        });
        self.gpu
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|error| FrameError::Gpu(error.to_string()))?;
        receiver
            .recv()
            .map_err(|error| FrameError::Gpu(error.to_string()))?
            .map_err(|error| FrameError::Gpu(error.to_string()))?;

        let data = slice.get_mapped_range().map_err(|error| FrameError::Gpu(error.to_string()))?;
        let mut out = [0_u8; 16];
        out.copy_from_slice(&data[..16]);
        drop(data);
        staging.unmap();
        Ok(out)
    }

    /// Lê HDR + GBuffer (albedo/normal) e opcionalmente o estado AWB para executar Intel OIDN em CPU paralela.
    pub fn read_oidn_raw_buffers(&self, include_awb: bool) -> Result<OidnRawBuffers, FrameError> {
        let width = self.width;
        let height = self.height;
        let hdr_bytes = self.read_texture_tight(&self.targets.hdr.texture, width, height, 8)?;
        let albedo_bytes = self.read_texture_tight(&self.targets.gbuffer_albedo.texture, width, height, 4)?;
        let normal_bytes = self.read_texture_tight(&self.targets.gbuffer_normal_rough.texture, width, height, 8)?;
        let awb_bytes = if include_awb && self.awb_has_result {
            Some(self.read_awb_bytes()?)
        } else {
            None
        };
        Ok(OidnRawBuffers {
            width,
            height,
            hdr_bytes,
            albedo_bytes,
            normal_bytes,
            awb_bytes,
        })
    }

    /// Executa o Intel OIDN apenas na CPU sobre buffers previamente lidos (`Send`-seguro para linha de montagem).
    #[must_use]
    pub fn run_oidn_on_raw_buffers(raw: &OidnRawBuffers) -> Option<Vec<u8>> {
        if !render_post::oidn::is_oidn_available() {
            return None;
        }
        let color_rgb = render_post::oidn::unpack_rgba16f_to_rgb32(&raw.hdr_bytes, raw.width, raw.height).ok()?;
        let albedo_rgb = render_post::oidn::unpack_rgba8_srgb_to_rgb32(&raw.albedo_bytes, raw.width, raw.height).ok();
        let normal_rgb = render_post::oidn::unpack_normal_rgba16f_to_rgb32(&raw.normal_bytes, raw.width, raw.height).ok();

        let mut bufs = render_post::oidn::OidnBuffers {
            width: raw.width,
            height: raw.height,
            color_rgb,
            albedo_rgb,
            normal_rgb,
        };
        if !matches!(render_post::oidn::try_denoise_hdr_optional(&mut bufs), Ok(true)) {
            return None;
        }
        render_post::oidn::pack_rgb32_into_rgba16f(&bufs.color_rgb, &raw.hdr_bytes).ok()
    }

    /// Reenvia o HDR limpo pelo OIDN para a GPU e executa exatamente o mesmo passe de pós e tonemap da captura still.
    pub fn tonemap_denoised_hdr_to_ldr(
        &mut self,
        packed_hdr: &[u8],
        settings: &RenderSettings,
        frozen_ev: Option<f32>,
        awb_bytes: Option<&[u8; 16]>,
    ) -> Result<Vec<u8>, FrameError> {
        self.tonemap_denoised_hdr_to_ldr_with_chain(packed_hdr, settings, frozen_ev, awb_bytes, self.still_last_pt_ready)
    }

    fn tonemap_denoised_hdr_to_ldr_with_chain(
        &mut self,
        packed_hdr: &[u8],
        settings: &RenderSettings,
        frozen_ev: Option<f32>,
        awb_bytes: Option<&[u8; 16]>,
        apply_dof_mb: bool,
    ) -> Result<Vec<u8>, FrameError> {
        let w = self.width;
        let h = self.height;
        self.gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.targets.hdr.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            packed_hdr,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(w * 8),
                rows_per_image: Some(h),
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        self.encode_hdr_post_and_tonemap_to_ldr(
            None,
            None,
            w,
            h,
            self.display_width,
            self.display_height,
            settings,
            frozen_ev,
            awb_bytes,
            apply_dof_mb,
        )?;
        self.read_ldr()
    }

    /// Posição do sol na tela para a câmera e o aspecto dados (câmera ortográfica: sem efeitos de lente do sol).
    fn lens_sun_for(&self, camera: &Camera, aspect: f32, sun_dir: [f32; 3]) -> Option<([f32; 2], f32)> {
        if camera.projection != render_core::Projection::Perspective {
            return None;
        }
        let vp = camera.projection_matrix(aspect, true).zip(camera.view_matrix()).map(|(p, v)| p.mul_mat4(&v))?;
        crate::post_plan::sun_screen_fx(&vp, sun_dir, camera.tan_half_fov_y(), render_atmosphere::params::SUN_RADIUS_DEG.to_radians())
    }

    /// Prévia ao vivo da captura com a cadeia real de pós (bloom, brilho de lente, tonemap): reduz o HDR filtrado dos blocos
    /// prontos para o canvas e o passa pelo mesmo caminho do quadro final; só os blocos prontos são trocados no canvas.
    /// Devolve `true` se o canvas mudou. Falhas não interrompem a captura (a prévia simples por bloco continua valendo).
    #[cfg(feature = "native")]
    #[allow(clippy::too_many_arguments)]
    fn refresh_live_chain_preview(
        &mut self,
        live_hdr: &mut crate::captura_blocos::LiveHdr,
        canvas: &mut [u8],
        preview_w: u32,
        preview_h: u32,
        settings: &RenderSettings,
        frozen_ev: Option<f32>,
        awb_bytes: Option<&[u8; 16]>,
    ) -> bool {
        let small = live_hdr.downsample(preview_w, preview_h);
        let chain = self.tonemap_hdr_rgb32_lightweight(preview_w, preview_h, &small, settings, frozen_ev, awb_bytes);
        live_hdr.mark_chain_done();
        match chain {
            Ok(rgba) => {
                live_hdr.composite_done(&rgba, canvas, preview_w, preview_h);
                true
            }
            Err(_) => false,
        }
    }

    /// Converte HDR Float3 (`width × height × 3`) para LDR `RGBA8` sRGB em alvos temporários mínimos
    /// (apenas HDR + LDR + pós leve, sem GBuffer/TAA/SSR em 4K na VRAM).
    #[cfg(feature = "native")]
    pub fn tonemap_hdr_rgb32_lightweight(
        &mut self,
        width: u32,
        height: u32,
        hdr_rgb: &[f32],
        settings: &RenderSettings,
        frozen_ev: Option<f32>,
        awb_bytes: Option<&[u8; 16]>,
    ) -> Result<Vec<u8>, FrameError> {
        self.ssr.release();
        if let Some(planar) = self.planar.as_mut() {
            planar.release();
        }
        self.post = PostPasses::default();

        let packed_hdr = crate::captura_blocos::pack_rgb32_to_rgba16f(hdr_rgb, width, height);
        let hdr_tex = self.gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.captura.final_hdr"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: HDR_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        let ldr_tex = self.gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.captura.final_ldr"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: LDR_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        self.gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &hdr_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &packed_hdr,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(width * 8),
                rows_per_image: Some(height),
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        let hdr_view = hdr_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let ldr_view = ldr_tex.create_view(&wgpu::TextureViewDescriptor::default());
        self.encode_hdr_post_and_tonemap_to_ldr(
            Some(&hdr_view),
            Some(&ldr_view),
            width,
            height,
            width,
            height,
            settings,
            frozen_ev,
            awb_bytes,
            false,
        )?;
        let out = self.read_texture_tight(&ldr_tex, width, height, 4);
        self.post = PostPasses::default();
        out
    }

    #[allow(clippy::too_many_arguments)]
    fn encode_hdr_post_and_tonemap_to_ldr(
        &mut self,
        custom_hdr: Option<&wgpu::TextureView>,
        custom_dst_ldr: Option<&wgpu::TextureView>,
        src_w: u32,
        src_h: u32,
        dst_w: u32,
        dst_h: u32,
        settings: &RenderSettings,
        frozen_ev: Option<f32>,
        awb_bytes: Option<&[u8; 16]>,
        apply_dof_mb: bool,
    ) -> Result<(), FrameError> {
        let plan = QualityPlan::for_capture(settings);
        let pos = passes_de_pos(settings, plan.tier);
        let cas_on = pos.sharpen && src_w == dst_w && src_h == dst_h && custom_hdr.is_none();
        let depth_ab = (self.last_depth_ab[0], self.last_depth_ab[1]);

        let bloom_plan = if !pos.bloom_down {
            self.post.bloom = None;
            None
        } else {
            let effective_ev = if settings.atmosphere.exposure.effective_mode().is_auto() {
                frozen_ev.or(self.preview_exposure_ev)
            } else {
                None
            };
            let mut plan = bloom_plan_for_hdr(settings, self.last_interior_day, self.last_pre_exp_stops, self.last_daylight, effective_ev);
            if self.last_sunset_k > 0.0 {
                plan.threshold *= 1.0 + 3.0 * self.last_sunset_k;
                plan.knee = plan.threshold * 0.5;
                plan.intensity *= 1.0 - 0.68 * self.last_sunset_k;
            }
            self.post.ensure_bloom(&self.gpu.device, &self.gpu.queue, dst_w, dst_h, plan);
            Some(plan)
        };
        if !pos.grade {
            self.post.grade = None;
        } else {
            self.post.ensure_grade(&self.gpu.device, &self.gpu.queue, dst_w, dst_h, grade_params(settings));
        }
        if !cas_on {
            self.post.sharpen = None;
        } else if let Some(params) = sharpen_params(settings, true) {
            self.post.ensure_sharpen(&self.gpu.device, &self.gpu.queue, dst_w, dst_h, params);
        } else {
            self.post.sharpen = None;
        }
        if apply_dof_mb && pos.dof {
            if let Some(params) = dof_params(settings, plan.tier, self.last_depth_ab) {
                self.post.ensure_dof(&self.gpu.device, &self.gpu.queue, src_w, src_h, params);
            } else {
                self.post.dof = None;
            }
        }
        if apply_dof_mb && pos.motion_blur {
            if let Some(settings_mb) = motion_blur_settings(settings) {
                let params = MotionBlurParams::new(src_w, src_h, settings_mb, Some(depth_ab));
                self.post.ensure_motion_blur(&self.gpu.device, &self.gpu.queue, src_w, src_h, params);
            } else {
                self.post.motion_blur = None;
            }
        }

        let mut tone = capture_tone_params_with_sky(settings, frozen_ev, self.last_pre_exp_stops, self.last_night_look_strength)
            .with_highlight_compress(self.last_highlight_compress)
            .with_warm_wb(self.last_warm_wb);
        tone.photo[0] = tone.photo[0].max(self.last_sunset_local_tonemap);
        if !self.last_sun_up || self.last_daylight <= 0.01 {
            tone.lens_fx[1] = 0.0;
        }
        if let Some(bp) = bloom_plan {
            if self.last_sunset_k > 0.0 || self.last_daylight <= 0.5 || self.last_pre_exp_stops.abs() > 1e-4 {
                tone.bloom[0] = bp.intensity;
            }
        }
        let tone = if pos.grade { tone.without_grade_look() } else { tone };
        let photo = settings.effective_photo();
        self.tonemap.ensure_look_lut(&self.gpu.queue, photo.color_look);
        self.tonemap.update(&self.gpu.queue, tone.with_grain_seed(0.0).with_sun_fx(self.lens_sun));
        if let Some(bytes) = awb_bytes {
            self.awb.write_result_bytes(&self.gpu.queue, bytes);
            self.awb_has_result = true;
        }

        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.still.oidn_tonemap"),
        });

        let base_hdr_view = custom_hdr.unwrap_or(&self.targets.hdr.view);
        let mut has_dof = false;
        if apply_dof_mb && pos.dof {
            if let Some(target) = self.post.dof.as_mut() {
                if let PostPass::Dof(pass) = &mut target.pass {
                    pass.encode(
                        &mut encoder,
                        &DofInputs {
                            color: base_hdr_view,
                            depth: &self.targets.gbuffer_depth_view,
                        },
                        &DofOutputs { color: &target.view },
                    );
                    has_dof = true;
                }
            }
        }
        let dof_view: Option<&wgpu::TextureView> = if has_dof { self.post.dof.as_ref().map(|t| &t.view) } else { None };

        let mut has_mb = false;
        if apply_dof_mb && pos.motion_blur {
            if let Some(target) = self.post.motion_blur.as_mut() {
                if let PostPass::MotionBlur(pass) = &mut target.pass {
                    let color = dof_view.unwrap_or(base_hdr_view);
                    pass.encode(
                        &mut encoder,
                        &MotionBlurInputs {
                            color,
                            velocity: &self.targets.gbuffer_velocity.view,
                            depth: &self.targets.gbuffer_depth_view,
                        },
                        &MotionBlurOutputs { color: &target.view },
                    );
                    has_mb = true;
                }
            }
        }
        let mb_view: Option<&wgpu::TextureView> = if has_mb { self.post.motion_blur.as_ref().map(|t| &t.view) } else { None };

        let scene_view: &wgpu::TextureView = mb_view.or(dof_view).unwrap_or(base_hdr_view);

        let bloom_active = pos.bloom_down && self.post.bloom.is_some();
        if bloom_active {
            let target = self.post.bloom.as_ref().expect("bloom alocado quando pedido");
            let PostPass::Bloom(pass) = &target.pass else {
                unreachable!("alvo de bloom com passe de grade")
            };
            pass.encode(&mut encoder, &BloomInputs { color: scene_view }, &BloomOutputs { bloom: &target.view });
        }

        let cas_view: Option<&wgpu::TextureView> = if cas_on {
            self.post.sharpen.as_ref().map(|target| {
                let PostPass::Sharpen(pass) = &target.pass else {
                    unreachable!("alvo de nitidez com outro passe")
                };
                pass.encode(
                    &mut encoder,
                    &SharpenInputs {
                        color: scene_view,
                        velocity: &self.targets.gbuffer_velocity.view,
                    },
                    &SharpenOutputs { color: &target.view },
                );
                &target.view
            })
        } else {
            None
        };

        let grade_input = cas_view.unwrap_or(scene_view);
        let grade_view: Option<&wgpu::TextureView> = if pos.grade {
            self.post.grade.as_ref().map(|target| {
                let PostPass::Grade(pass) = &target.pass else {
                    unreachable!("alvo de grade com outro passe")
                };
                pass.encode(&mut encoder, &GradeInputs { color: grade_input }, &GradeOutputs { color: &target.view });
                &target.view
            })
        } else {
            None
        };

        let color_view = grade_view.or(cas_view).unwrap_or(scene_view);
        if photo.auto_white_balance && self.awb_has_result {
            self.tonemap.copy_awb_from(&mut encoder, self.awb.result_buffer());
        }
        let eff_local_tonemap = (photo.local_tonemap as f32).max(self.last_sunset_local_tonemap);
        let base_luma_view: Option<&wgpu::TextureView> = if eff_local_tonemap > 0.0 || self.last_highlight_compress > 0.0 {
            let _ = self
                .local_tonemap
                .encode(&self.gpu.device, &self.gpu.queue, &mut encoder, color_view, dst_w, dst_h);
            Some(self.local_tonemap.output_view())
        } else {
            None
        };
        let bloom_view = if bloom_active {
            &self.post.bloom.as_ref().expect("bloom ativo").view
        } else {
            color_view
        };
        let tonemap_input = self
            .tonemap
            .texture_bind_group_for_photo_views(&self.gpu.device, color_view, bloom_view, base_luma_view);
        let dst_view = custom_dst_ldr.unwrap_or(&self.targets.ldr.view);
        self.tonemap.render_to_view(&mut encoder, dst_view, &self.tonemap_uniform_bind, &tonemap_input);
        self.gpu.queue.submit(Some(encoder.finish()));
        Ok(())
    }

    /// Apresenta um buffer `RGBA8` sRGB diretamente na superfície nativa durante a captura progressiva.
    #[cfg(feature = "native")]
    pub fn present_rgba8_to_surface(&mut self, width: u32, height: u32, rgba: &[u8]) {
        if !self.has_surface() || width == 0 || height == 0 || rgba.len() < (width as usize) * (height as usize) * 4 {
            return;
        }
        let staging_tex = self.gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.captura.present_rgba8"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: LDR_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        self.gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &staging_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &rgba[..(width as usize) * (height as usize) * 4],
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(width * 4),
                rows_per_image: Some(height),
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        let src_view = staging_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let (Some(state), Some(surface)) = (self.present.as_mut(), self.gpu.surface.as_mut()) else {
            return;
        };
        surface.configure(&self.gpu.device, self.display_width, self.display_height);
        let frame = match surface.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame) => frame,
            wgpu::CurrentSurfaceTexture::Suboptimal(frame) => {
                surface.invalidate();
                frame
            }
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                surface.invalidate();
                return;
            }
            _ => return,
        };
        let dst_view = frame.texture.create_view(&wgpu::TextureViewDescriptor {
            label: Some("hestia.present.view"),
            format: Some(surface.view_format),
            ..wgpu::TextureViewDescriptor::default()
        });
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.present.captura"),
        });
        state.pass.encode_scaled(
            &self.gpu.device,
            &mut encoder,
            &src_view,
            (width, height),
            &dst_view,
            (self.display_width, self.display_height),
            self.last_fsr1_rcas_stops,
        );
        self.gpu.queue.submit(Some(encoder.finish()));
        self.gpu.queue.present(frame);
        state.has_frame = true;
        state.presented = state.presented.wrapping_add(1);
    }

    /// Captura progressiva V-Ray em blocos centro-para-fora (`64×64`) com VRAM limitada por bloco:
    /// Pass 0 (prévia granulada rápida) → Pass 1 (blocos adaptativos + OIDN paralelo) → Pass 2 (OIDN global + tonemap).
    #[cfg(feature = "native")]
    pub fn run_tiled_capture(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        opts: &mut crate::captura_blocos::TiledCaptureOptions<'_>,
    ) -> Result<crate::captura_blocos::TiledCaptureResult, FrameError> {
        let orig_size = (self.width, self.height);
        let prev_snapshot = self.capture_cloud_snapshot;
        self.capture_cloud_snapshot = prev_snapshot.or_else(|| self.cloud_preview_snapshot());
        let result = self.run_tiled_capture_inner(scene, camera, settings, opts);
        self.capture_cloud_snapshot = prev_snapshot;
        if result.is_err() && self.dimensions() != orig_size {
            // Cancelamento/erro depois da Pass 0: o grafo ficou na resolução da prévia granulada. Devolve
            // o tamanho original para a prévia não herdar alvos com a geometria errada.
            self.resize(orig_size.0, orig_size.1);
        }
        result
    }

    /// Coleta final da captura: a mesma indireta difusa da prévia parada, com mais amostras, num G-buffer próprio
    /// de até [`crate::captura_camadas::GATHER_MAX_WIDTH`]. `None` = sem sondas/memória: o traceador resolve sozinho.
    #[allow(clippy::too_many_arguments)]
    fn gather_for_capture(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        target: (u32, u32),
        entities: &[UploadedEntity],
        material_set: &render_raster::pipeline::MaterialSet,
        keep_going: &dyn Fn() -> bool,
        mut uniform: PathTraceUniform,
        depth_ab: (f32, f32),
    ) -> Option<[wgpu::TextureView; 2]> {
        self.ddgi.as_ref()?.cache_for_pt(&scene.scene_hash)?;
        let (gw, gh) = crate::captura_camadas::gather_dimensions(target.0, target.1);
        // Névoa volumétrica é de baixa frequência: meia resolução reduz readback/fillrate em 4× e o
        // `FogLayer::sample` recompõe em resolução cheia com interpolação bilinear.
        let (w, h) = ((gw / 2).max(2), (gh / 2).max(2));
        let vp = camera.sub_frustum_view_projection(w, h, 0, 0, w, h, [0.0, 0.0], true)?;
        let inv_vp = vp.inverse()?;
        let mut pass = IdleRtPass::new(&mut self.gpu, w, h).ok()?;
        pass.set_sky_seen_view(self.sky_seen.view().clone());
        pass.set_cloud_shadow_view(self.atmosphere.as_ref().and_then(AtmosphereLink::cloud_shadow_view).cloned());
        let targets = FrameTargets::new(&mut self.gpu, w, h);
        uniform.inv_view_proj = mat4_to_uniform(&inv_vp);
        let mut frame = zero_uniforms(w, h);
        frame.view_proj = mat4_to_uniform(&vp);
        frame.prev_view_proj = frame.view_proj;
        frame.inv_view_proj = uniform.inv_view_proj;
        frame.camera_pos = [camera.position.x, camera.position.y, camera.position.z, 1.0];
        frame.sun_dir = [uniform.sun_dir[0], uniform.sun_dir[1], uniform.sun_dir[2], 0.0];
        frame.depth_ab = [depth_ab.0, depth_ab.1, GROUND_MASK_TOLERANCE_M, GROUND_MASK_DEPTH_STEPS];
        self.gpu.queue.write_buffer(&self.frame_uniform, 0, bytemuck::bytes_of(&frame));
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.gather.gbuffer"),
        });
        self.encode_capture_gbuffer(&mut encoder, &targets, &vp, entities, material_set, None, None);
        self.gpu.queue.submit(Some(encoder.finish()));
        let rt_scene = self.rt_scene.as_ref()?;
        let (tri_surfaces, _) = rt_scene.tri_surfaces.as_ref()?;
        let inputs = PathTracerInputs {
            bvh: &rt_scene.bvh,
            tri_surfaces,
            tlas: self.tlas.as_ref(),
            lights: &self.lights,
            targets: &targets,
            bent_normal_view: &targets.gbuffer_normal_rough.view,
            sky_oct_view: Some(self.ibl.prefiltered_view()),
            ddgi_cache: self.ddgi.as_ref().and_then(|d| d.cache_for_pt(&scene.scene_hash)),
        };
        pass.gather_still(&self.gpu.queue, &inputs, uniform, crate::captura_camadas::GATHER_SAMPLES, &mut || keep_going())
    }

    /// Névoa da captura: a mesma marcha da prévia (mapa de sombra do sol + G-buffer do projeto) para a imagem
    /// inteira, até [`crate::captura_camadas::GATHER_MAX_WIDTH`], com a média de
    /// [`crate::captura_camadas::FOG_FRAMES`] quadros com jitter no lugar do TAA. `None` = sem névoa nesta cena.
    fn fog_layer_for_capture(
        &mut self,
        camera: &Camera,
        target: (u32, u32),
        entities: &[UploadedEntity],
        material_set: &render_raster::pipeline::MaterialSet,
        instanced_list: &InstancedDrawList,
        grass_cam_wind: ([f32; 3], [f32; 4], [f32; 4]),
    ) -> Result<Option<crate::captura_camadas::FogLayer>, FrameError> {
        let Some(fog) = self.capture_fog.take() else {
            return Ok(None);
        };
        let (gw, gh) = crate::captura_camadas::gather_dimensions(target.0, target.1);
        // Névoa volumétrica é de baixa frequência: meia resolução reduz readback/fillrate em 4× e o
        // `FogLayer::sample` recompõe em resolução cheia com interpolação bilinear.
        let (w, h) = ((gw / 2).max(2), (gh / 2).max(2));
        let saved_tex_bytes = self.gpu.texture_bytes;
        let targets = FrameTargets::new(&mut self.gpu, w, h);
        self.shadow.ensure(
            &mut self.gpu,
            &self.pipelines,
            fog.shadow_params.plan.resolution,
            fog.shadow_params.plan.cascades,
        );
        // O mapa de sombra passa a ser o da captura: a prévia redesenha o dela no próximo quadro.
        self.shadow_cache_key = None;
        self.last_shadow_frame = None;
        let (depth_a, depth_b) = camera.depth_reconstruction(true);
        let casters: Vec<UploadedEntity> = entities.iter().filter(|entity| crate::ground::casts_shadow(&entity.id)).cloned().collect();
        let mut layer = crate::captura_camadas::FogLayer::new(w, h);
        for index in 0..crate::captura_camadas::FOG_FRAMES {
            let Some(vp) = camera.sub_frustum_view_projection(w, h, 0, 0, w, h, tile_aa_jitter_ndc(index, w, h), true) else {
                break;
            };
            let Some(inv_vp) = vp.inverse() else {
                break;
            };
            let mut frame = zero_uniforms(w, h);
            frame.view_proj = mat4_to_uniform(&vp);
            frame.prev_view_proj = frame.view_proj;
            frame.inv_view_proj = mat4_to_uniform(&inv_vp);
            frame.camera_pos = fog.uniform.camera_pos;
            frame.sun_dir = fog.uniform.sun_dir;
            frame.depth_ab = [depth_a, depth_b, GROUND_MASK_TOLERANCE_M, GROUND_MASK_DEPTH_STEPS];
            self.gpu.queue.write_buffer(&self.frame_uniform, 0, bytemuck::bytes_of(&frame));
            let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("hestia.capture.fog"),
            });
            if index == 0 {
                self.shadow.render_with_materials_mask(
                    &self.gpu,
                    &mut encoder,
                    &self.pipelines,
                    fog.shadow_params,
                    Some(&fog.shadow_frame),
                    &casters,
                    &material_set.transparent,
                    u32::MAX,
                );
            }
            self.encode_capture_gbuffer(&mut encoder, &targets, &vp, entities, material_set, Some(instanced_list), Some(grass_cam_wind));
            let mut uniform = fog.uniform;
            uniform.inv_view_proj = frame.inv_view_proj;
            uniform.params[3] = index as f32;
            let texture = self
                .volumetric
                .record_layer(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &mut encoder,
                    &targets.gbuffer_depth_view,
                    self.shadow.sample_bind_group(),
                    w,
                    h,
                    1,
                    uniform,
                )
                .cloned();
            self.gpu.queue.submit(Some(encoder.finish()));
            let Some(texture) = texture else {
                break;
            };
            layer.add(&self.read_texture_tight(&texture, w, h, 8)?);
        }
        self.gpu.texture_bytes = saved_tex_bytes;
        Ok(layer.finish())
    }

    /// G-buffer de captura (bloco ou quadro da coleta) para a matriz `vp`, com a máscara de chão.
    #[allow(clippy::too_many_arguments)]
    fn encode_capture_gbuffer(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        targets: &FrameTargets,
        vp: &Mat4,
        entities: &[UploadedEntity],
        material_set: &render_raster::pipeline::MaterialSet,
        instanced_list: Option<&InstancedDrawList>,
        grass_cam_wind: Option<([f32; 3], [f32; 4], [f32; 4])>,
    ) {
        let culling = cull(entities, &render_raster::Frustum::from_view_projection(vp));
        let (ground_draws, project_draws): (Vec<_>, Vec<_>) = if GROUND_MASK_ENABLED {
            culling.visible.iter().cloned().partition(|entity| entity.id == GROUND_ENTITY_ID)
        } else {
            (Vec::new(), culling.visible.clone())
        };
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("tile-gbuffer"),
                color_attachments: &[
                    Some(clear_attachment(&targets.gbuffer_albedo.view)),
                    Some(clear_attachment(&targets.gbuffer_normal_rough.view)),
                    Some(clear_attachment(&targets.gbuffer_material.view)),
                    Some(clear_attachment(&targets.gbuffer_geom_normal.view)),
                    Some(clear_attachment(&targets.gbuffer_velocity.view)),
                    Some(clear_attachment(&targets.gbuffer_ext.view)),
                ],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &targets.gbuffer_depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(DEPTH_CLEAR_REVERSE_Z),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            self.pipelines.draw_gbuffer(&mut pass, &self.frame_bind, material_set, &project_draws);
            if let Some(inst_list) = instanced_list {
                self.instanced.draw_gbuffer(&mut pass, &self.frame_bind, inst_list);
            }
            if let (Some(grass_st), Some((cam_pos, wind, wind_extra))) = (self.grass_state.as_ref(), grass_cam_wind) {
                self.grass
                    .draw_gbuffer(&self.gpu.queue, &mut pass, &self.frame_bind, grass_st, cam_pos, None, wind, wind, wind_extra);
            }
        }
        if !ground_draws.is_empty() {
            encoder.copy_texture_to_texture(
                depth_copy(&targets.gbuffer_depth),
                depth_copy(&targets.ground_project_depth),
                wgpu::Extent3d {
                    width: targets.width,
                    height: targets.height,
                    depth_or_array_layers: 1,
                },
            );
            let project_depth_bind = self.pipelines.ground_depth_bind_group(&self.gpu.device, &targets.ground_project_depth_view);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("tile-gbuffer-ground"),
                color_attachments: &[
                    Some(load_attachment(&targets.gbuffer_albedo.view)),
                    Some(load_attachment(&targets.gbuffer_normal_rough.view)),
                    Some(load_attachment(&targets.gbuffer_material.view)),
                    Some(load_attachment(&targets.gbuffer_geom_normal.view)),
                    Some(load_attachment(&targets.gbuffer_velocity.view)),
                    Some(load_attachment(&targets.gbuffer_ext.view)),
                ],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &targets.gbuffer_depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            self.pipelines
                .draw_gbuffer_ground(&mut pass, &self.frame_bind, material_set, &project_depth_bind, &ground_draws);
        }
    }

    #[cfg(feature = "native")]
    fn run_tiled_capture_inner(
        &mut self,
        scene: &SceneSnapshot,
        camera: &Camera,
        settings: &RenderSettings,
        opts: &mut crate::captura_blocos::TiledCaptureOptions<'_>,
    ) -> Result<crate::captura_blocos::TiledCaptureResult, FrameError> {
        use render_post::oidn::{is_oidn_available, unpack_normal_rgba16f_to_rgb32, unpack_rgba8_srgb_to_rgb32, OidnBuffers, OidnSession};
        use render_raster::pathtrace_cpu::{PATHTRACE_FLAG_HAS_GLASS, PATHTRACE_FLAG_SUB_FRUSTUM_TILE, PATHTRACE_SUN_ANGULAR_TAN};
        use render_raster::pathtrace_tile::{
            avaliar_bloco_por_regiao, avaliar_convergencia_bloco, gerar_blocos_centro_para_fora, orcamento_adaptativo, orcamento_adaptativo_denoise,
            CAPTURE_PT_TILE_SIZE, COARSE_PASS_SPP,
        };

        let check_guard = |cancel: &dyn Fn() -> bool, deadline: Option<Instant>| -> Result<(), FrameError> {
            if cancel() {
                return Err(FrameError::Cancelled);
            }
            if deadline.is_some_and(|at| Instant::now() >= at) {
                return Err(FrameError::Timeout);
            }
            Ok(())
        };
        check_guard(opts.cancel, opts.deadline_at)?;

        let started = Instant::now();
        let profile_on = std::env::var_os("HESTIA_CAPTURE_PROFILE").is_some();
        let mut prof_coarse_ms = 0.0_f64;
        let mut prof_scene_prep_ms = 0.0_f64;
        let mut prof_gbuffer_ms = 0.0_f64;
        let mut prof_sky_ms = 0.0_f64;
        let mut prof_gbuffer_submit_ms = 0.0_f64;
        let mut prof_aux_read_ms = 0.0_f64;
        let mut prof_pt_dispatch_ms = 0.0_f64;
        let mut prof_pt_read_ms = 0.0_f64;
        let mut prof_extract_ms = 0.0_f64;
        let mut prof_batches = 0_u32;
        let mut prof_sky_calls = 0_u32;
        let mut prof_aux_reads = 0_u32;
        let mut prof_pt_reads = 0_u32;
        let mut prof_aa_tiles = 0_u32;
        let mut prof_sky_only_tiles = 0_u32;
        let mut prof_mixed_tiles = 0_u32;
        let mut prof_opaque_tiles = 0_u32;
        let mut prof_spp_min = u32::MAX;
        let mut prof_spp_max = 0_u32;
        let mut prof_spps: Vec<u32> = Vec::new();

        let target_w = opts.target_w.max(2);
        let target_h = opts.target_h.max(2);
        let (coarse_w, coarse_h) = crate::captura_blocos::coarse_dimensions(target_w, target_h);
        let (preview_w, preview_h) = crate::captura_blocos::preview_canvas_dimensions(target_w, target_h);
        let orig_size = (self.width, self.height);
        // Ficha render-estabilidade item 2: checkpoint em disco dos blocos já traçados. A
        // assinatura amarra o checkpoint à cena/câmera/settings/resolução deste job.
        let checkpoint = self.capture_checkpoint_dir.clone().map(|dir| {
            let cp = crate::job::checkpoint::JobCheckpoint::em_dir(dir);
            let assinatura = format!(
                "{}|{}|{}x{}|{}|{:08x},{:08x},{:08x}|{:08x},{:08x},{:08x}",
                scene.revision,
                scene.scene_hash.value,
                target_w,
                target_h,
                settings.settings_hash(),
                camera.position.x.to_bits(),
                camera.position.y.to_bits(),
                camera.position.z.to_bits(),
                camera.target.x.to_bits(),
                camera.target.y.to_bits(),
                camera.target.z.to_bits()
            );
            cp.sincronizar_assinatura(&assinatura);
            cp
        });

        let usable_base = opts.base.filter(|b| {
            b.width > 0
                && b.height > 0
                && b.pixels.len() == (b.width as usize) * (b.height as usize) * 4
                && ((b.width as f64 / b.height as f64) / (target_w as f64 / target_h as f64) - 1.0).abs() < 0.02
        });

        // Preserva o AWB já convergido da prévia antes da Pass 0 (2 spp ruidosos sobrescreveriam o ajuste fino).
        let preview_awb_bytes = if self.awb_has_result { self.read_awb_bytes().ok() } else { None };
        // Pass 0: prévia rápida granulada inteira (aquece IBL, AWB, nuvens, BVH/PT e congela exposição).
        let prev_pt_override = self.path_tracer_override;
        let prev_spp_override = self.pt_spp_override;
        self.path_tracer_override = Some(true);
        self.pt_spp_override = Some(COARSE_PASS_SPP);
        if orig_size != (coarse_w, coarse_h) {
            self.resize(coarse_w, coarse_h);
        }
        let prep_res = self.begin_capture_with_progress_and_deadline(scene, camera, settings, opts.cancel, opts.deadline_at, &mut |_, _| {});
        let state_prep = match prep_res {
            Ok(prep) => prep,
            Err(err) => {
                self.path_tracer_override = prev_pt_override;
                self.pt_spp_override = prev_spp_override;
                return Err(err);
            }
        };
        let initial_ev = state_prep.frozen_ev();
        self.capture_fog = None;
        let coarse_t0 = Instant::now();
        let coarse_res = self.render_once_cancellable(
            scene,
            camera,
            settings,
            &state_prep.plan,
            FrameOptions {
                sample: Some(1),
                taa_on: false,
                exposure: ExposureFrame::Still { frozen_ev: initial_ev },
                rt_frame: 1,
                readback: Readback::Sync,
                gi_capture_freeze: true,
                deadline_at: opts.deadline_at,
            },
            opts.cancel,
        );
        self.perfil.registrar("prévia granulada", coarse_t0.elapsed().as_secs_f64() * 1000.0);
        self.path_tracer_override = prev_pt_override;
        self.pt_spp_override = prev_spp_override;
        let coarse_frame = coarse_res?;
        if profile_on {
            prof_coarse_ms = started.elapsed().as_secs_f64() * 1000.0;
        }
        let scene_prep_t0 = Instant::now();

        let frozen_ev = initial_ev.or_else(|| coarse_frame.stats.exposure_ev.map(|ev| ev as f32));
        let awb_bytes = preview_awb_bytes.or_else(|| if self.awb_has_result { self.read_awb_bytes().ok() } else { None });
        // Blocos ao vivo com a mesma exposição, AWB, curva e estilo do tonemap final (o EV MAIOR escurece).
        let mut live_tone_src = capture_tone_params_with_sky(settings, frozen_ev, self.last_pre_exp_stops, self.last_night_look_strength)
            .with_highlight_compress(self.last_highlight_compress)
            .with_warm_wb(self.last_warm_wb);
        live_tone_src.photo[0] = live_tone_src.photo[0].max(self.last_sunset_local_tonemap);
        let live_tone = crate::captura_blocos::LiveTone::from_tone(&live_tone_src, settings.effective_photo().color_look, awb_bytes.as_ref());
        // Fundo do canvas ao vivo: a prévia congelada (o que o usuário já via) quando a proporção bate com a imagem;
        // senão, o quadro granulado da Pass 0 suavizado (nunca o ruído cru, que mostra pontos roxos/brancos).
        let mut live_canvas = match usable_base {
            Some(base) => crate::captura_blocos::upscale_rgba8_bilinear(&base.pixels, base.width, base.height, preview_w, preview_h),
            None => {
                let suave = crate::captura_blocos::suavizar_quadro_granulado(&coarse_frame.pixels, coarse_w, coarse_h, 3);
                crate::captura_blocos::upscale_rgba8_bilinear(&suave, coarse_w, coarse_h, preview_w, preview_h)
            }
        };
        if let Some(live) = opts.live {
            live.store(crate::job::LiveFrame {
                width: preview_w,
                height: preview_h,
                pixels: live_canvas.clone(),
            });
        }
        self.present_rgba8_to_surface(preview_w, preview_h, &live_canvas);
        check_guard(opts.cancel, opts.deadline_at)?;

        // Pass 1: grade centro-para-fora em blocos 64×64 com sub-frustum exato e worker OIDN paralelo.
        let (frame_sky, hdri_state) = self.resolve_frame_sky(settings, &scene.lights);
        let sky = frame_sky.light_sky;
        self.last_pre_exp_stops = frame_sky.pre_exp_stops;
        self.last_night_look_strength = frame_sky.night_look_strength;
        self.last_sunset_k = frame_sky.sunset_k;
        self.last_sunset_local_tonemap = frame_sky.sunset_local_tonemap;
        self.last_highlight_compress = frame_sky.highlight_compress;
        self.last_warm_wb = frame_sky.warm_wb;
        self.last_has_lamps = frame_sky.has_lamps;
        self.last_daylight = frame_sky.daylight;
        self.last_sun_up = frame_sky.atm_sky.sun_direction[2] > -0.004;
        self.lens_sun = if frame_sky.solar_obscuration > 0.92 || hdri_state.is_some() {
            None
        } else {
            self.lens_sun_for(camera, target_w as f32 / target_h as f32, frame_sky.atm_sky.sun_direction)
        };
        let daylight = frame_sky.daylight;
        let atmosphere_plan = AtmospherePlan::from_settings(settings, state_prep.plan.tier, true).for_production();
        let fog_density_pt = if atmosphere_plan.fog && settings.atmosphere.fog.density > 0.0 {
            settings.atmosphere.fog.density as f32
        } else {
            0.0
        };
        let ground = ground_plane(settings, scene, camera.far);
        let ground_color = ground
            .material
            .as_ref()
            .map_or_else(|| srgb_hex_to_linear(&settings.ground.color), |mat| srgb_hex_to_linear(&mat.color));
        let artificial_scale = settings.artificial_light_scale() * frame_sky.pre_exp_scale;
        let mut scaled_lights = Vec::new();
        let scene_lights = if artificial_scale == 1.0 {
            scene.lights.as_slice()
        } else {
            scaled_lights.clone_from(&scene.lights);
            render_core::scene::scale_artificial_lights(&mut scaled_lights, artificial_scale);
            scaled_lights.as_slice()
        };
        let base_lamp_scale = settings.artificial_light_scale();
        let mut base_lamp_lights = Vec::new();
        let lamp_source_lights = if (base_lamp_scale - artificial_scale).abs() < 1e-6 {
            scene_lights
        } else if base_lamp_scale == 1.0 {
            scene.lights.as_slice()
        } else {
            base_lamp_lights.clone_from(&scene.lights);
            render_core::scene::scale_artificial_lights(&mut base_lamp_lights, base_lamp_scale);
            base_lamp_lights.as_slice()
        };
        let lamp_key = crate::lamp_mesh::visible_lamps_cache_key(lamp_source_lights);
        if lamp_key != self.lamp_cache_key {
            if lamp_key == 0 {
                self.lamp_entities.clear();
                self.lamp_materials.clear();
            } else {
                let (ents, mats) = crate::lamp_mesh::build_visible_lamps(lamp_source_lights);
                self.lamp_entities = ents;
                self.lamp_materials = mats;
            }
            self.lamp_cache_key = lamp_key;
        }
        let (extra_entities_buf, extra_materials_buf): (Vec<_>, Vec<_>);
        let (extra_entities, extra_materials) = if self.lamp_entities.is_empty() {
            (ground.entity.as_slice(), ground.material.as_slice())
        } else {
            let mut ents = Vec::with_capacity(usize::from(ground.entity.is_some()) + self.lamp_entities.len());
            ents.extend(ground.entity.iter().cloned());
            ents.extend(self.lamp_entities.iter().cloned());
            let mut mats = Vec::with_capacity(usize::from(ground.material.is_some()) + self.lamp_materials.len());
            mats.extend(ground.material.iter().cloned());
            mats.extend(self.lamp_materials.iter().cloned());
            extra_entities_buf = ents;
            extra_materials_buf = mats;
            (extra_entities_buf.as_slice(), extra_materials_buf.as_slice())
        };
        let malhas_t0 = Instant::now();
        let lamp_emissive_scale = settings.lamp_brightness() * frame_sky.pre_exp_scale;
        let tex_cfg = settings.effective_textures();
        let upload_cfg = render_raster::MaterialUploadConfig {
            texture_max_side: state_prep.plan.texture_max_side,
            normal_strength: tex_cfg.normal_strength as f32,
            global_anti_tiling: tex_cfg.anti_tiling,
            emissive_scale: lamp_emissive_scale,
            veg_bark_max_side: u32::MAX,
            veg_near_tri_budget: u32::MAX,
            veg_lod_dist_scale: self.veg_lod_dist_scale_override.unwrap_or(2.5),
        };
        // O grafo aquecido pode ter sido preparado antes de uma edição que trouxe textura nova.
        let _ = self.sync_textures(scene);
        let upload = self
            .uploader
            .upload_scene_with_config(&mut self.gpu, scene, extra_entities, extra_materials, upload_cfg);
        let material_set = self.pipelines.material_set(&self.gpu, &upload.materials);
        let materials_fold = materials_table_fold(&upload.materials);
        let wind_cfg = render_core::wind_params_from_scene(scene);
        let capture_wind_dir = if wind_cfg.follow_sun {
            let sx = frame_sky.light_sky.sun_direction[0];
            let sy = frame_sky.light_sky.sun_direction[1];
            let sl = (sx * sx + sy * sy).sqrt();
            if sl > 1e-4 {
                [sx / sl, sy / sl]
            } else {
                wind_cfg.dir
            }
        } else {
            wind_cfg.dir
        };
        let capture_wind_active = wind_cfg.enabled && wind_cfg.intensity > 1e-4 && (wind_cfg.animate_capture || wind_cfg.time_sec.is_some());
        let capture_wind_t = wind_cfg.time_sec.unwrap_or(0.0);
        let capture_wind_params = [wind_cfg.gust, wind_cfg.loop_sec, 0.0, 0.0];
        let capture_wind = if capture_wind_active {
            InstancedWindUniform {
                wind: [capture_wind_dir[0], capture_wind_dir[1], wind_cfg.intensity, capture_wind_t],
                prev_wind: [capture_wind_dir[0], capture_wind_dir[1], wind_cfg.intensity, capture_wind_t],
                params: capture_wind_params,
            }
        } else {
            InstancedWindUniform {
                wind: [capture_wind_dir[0], capture_wind_dir[1], 0.0, 0.0],
                prev_wind: [capture_wind_dir[0], capture_wind_dir[1], 0.0, 0.0],
                params: capture_wind_params,
            }
        };

        let full_aspect = target_w as f32 / target_h as f32;
        let full_vp = camera
            .view_projection(full_aspect, true)
            .ok_or_else(|| FrameError::InvalidCamera("projeção cheia singular".to_owned()))?;
        let full_frustum = render_raster::Frustum::from_view_projection(&full_vp);
        let capture_instanced = self.instanced.prepare(
            &self.gpu,
            &self.pipelines,
            &mut self.uploader,
            scene,
            upload_cfg,
            camera.position,
            &full_frustum,
            capture_wind,
        );
        let grass_src_key = GrassFieldCache::source_key(scene, |id| self.uploader.image_revision(id));
        if self.grass_source_key != Some(grass_src_key) {
            self.grass_cache = Some(GrassFieldCache::build(scene, self.uploader.cpu_images()));
            self.grass_source_key = Some(grass_src_key);
        }
        let prev_grass = self.grass_state.take();
        self.grass_state = self.grass_cache.as_ref().and_then(|cache| {
            self.grass
                .ensure_state(&self.gpu, cache, [camera.position.x, camera.position.y, camera.position.z], prev_grass)
        });
        let tlas_wind_salt = if capture_wind_active {
            u64::from(capture_wind_t.to_bits())
                ^ u64::from(wind_cfg.intensity.to_bits()).rotate_left(17)
                ^ u64::from(wind_cfg.gust.to_bits()).rotate_left(31)
                ^ u64::from(wind_cfg.loop_sec.to_bits()).rotate_left(43)
                ^ 0x9e37_79b9_7f4a_7c15_u64
        } else {
            0
        };
        let want_tlas_key = (scene.scene_hash.clone(), materials_fold ^ tlas_wind_salt);
        if self.tlas_key.as_ref() != Some(&want_tlas_key) {
            let tlas_cpu = if capture_wind_active {
                build_tlas_cpu_with_wind(scene, self.uploader.cpu_images(), Some((&wind_cfg, capture_wind_t, capture_wind_dir)))
            } else {
                build_tlas_cpu_cached(scene, self.uploader.cpu_images(), &mut self.tlas_blas_cache)
            };
            self.tlas = if tlas_cpu.params.instance_count == 0 && tlas_cpu.params.static_alpha_count == 0 {
                None
            } else {
                Some(TlasGpu::upload(&self.gpu, &tlas_cpu))
            };
            self.tlas_key = Some(want_tlas_key);
        }
        let mut light_packs = self.lights.upload_in_frustum(
            &self.gpu.queue,
            scene_lights,
            [camera.position.x, camera.position.y, camera.position.z],
            &full_frustum,
        );
        let ies_key = crate::ies_loader::ies_cache_key(scene_lights);
        if ies_key != 0 {
            if self.ies_cache_key != Some(ies_key) {
                self.ies_pack = crate::ies_loader::resolve_scene_ies(scene_lights, None).1;
                self.lights.upload_ies_texture(&self.gpu.queue, &self.ies_pack);
                self.ies_cache_key = Some(ies_key);
            }
            self.lights.stamp_ies(&self.gpu.queue, &mut light_packs, &self.ies_pack);
        }
        self.perfil.registrar("texturas e malhas", malhas_t0.elapsed().as_secs_f64() * 1000.0);

        let bvh_t0 = Instant::now();
        self.world_cache.definir_medias(self.uploader.image_means());
        let (mut pt_world, mut pt_surfs, hg) =
            self.world_cache
                .pathtrace_triangles_and_surfaces_with_lamps(scene, &self.lamp_entities, &self.lamp_materials, lamp_emissive_scale);
        if let Some(cache) = self.grass_cache.as_ref().filter(|c| c.any_enabled) {
            let prev_tris = pt_world.indices.len();
            let grass_wind = capture_wind_active.then_some((&wind_cfg, capture_wind_t, capture_wind_dir));
            append_grass_capture_geometry_with_wind(
                cache,
                [camera.position.x, camera.position.y, camera.position.z],
                Some(&full_frustum),
                grass_wind,
                &mut pt_world.positions,
                &mut pt_world.indices,
                &mut pt_surfs.surfaces,
            );
            if pt_world.indices.len() > prev_tris {
                let wind_salt = if capture_wind_active {
                    u64::from(capture_wind_t.to_bits()) ^ (u64::from(wind_cfg.intensity.to_bits()).rotate_left(17))
                } else {
                    0
                };
                pt_world.key = pt_world.key.wrapping_mul(0x0000_0100_0000_01b3) ^ (pt_world.indices.len() as u64) ^ wind_salt;
            }
        }
        let rt_scene_present = self
            .rt_scene
            .as_ref()
            .is_some_and(|rt| rt.tri_surfaces.is_some() && rt.key == pt_world.key && rt.surf_key == pt_surfs.key && rt.has_glass == hg);
        if !rt_scene_present && !pt_world.indices.is_empty() {
            let built = Bvh::build(&pt_world.positions, &pt_world.indices).ok();
            let uploaded = built.and_then(|bvh| GpuBvh::upload(&self.gpu, &bvh, &pt_world.positions, &pt_world.indices).ok());
            self.rt_scene = uploaded.map(|bvh| {
                let (buf, bytes) = upload_tri_surfaces(&self.gpu, &pt_surfs.surfaces);
                let portals = hg.then(|| extract_window_portals(&pt_world.positions, &pt_world.indices, &pt_surfs.surfaces));
                RtScene {
                    key: pt_world.key,
                    bvh,
                    bounds: pt_world.bounds,
                    triangulos: crate::caixas_mudanca::resumo(&pt_world.positions, &pt_world.indices),
                    tri_surfaces: Some((buf, bytes)),
                    surf_key: pt_surfs.key,
                    has_glass: hg,
                    portals,
                }
            });
        }
        if self
            .rt_scene
            .as_ref()
            .is_some_and(|rt| rt.tri_surfaces.is_some() && rt.has_glass && rt.portals.is_none())
        {
            let extracted = extract_window_portals(&pt_world.positions, &pt_world.indices, &pt_surfs.surfaces);
            if let Some(rt) = self.rt_scene.as_mut() {
                rt.portals = Some(extracted);
            }
        }
        self.perfil.registrar("bvh", bvh_t0.elapsed().as_secs_f64() * 1000.0);
        let Some(rt_scene) = self.rt_scene.as_ref().filter(|rt| rt.tri_surfaces.is_some()) else {
            // Cena sem triângulos (ex.: projeto vazio só com céu/chão): renderiza no tamanho alvo via raster limpo.
            let frame_res = if (coarse_w, coarse_h) == (target_w, target_h) {
                Ok(coarse_frame)
            } else {
                self.resize(target_w, target_h);
                self.render_once_cancellable(
                    scene,
                    camera,
                    settings,
                    &state_prep.plan,
                    FrameOptions {
                        sample: Some(1),
                        taa_on: false,
                        exposure: ExposureFrame::Still { frozen_ev },
                        rt_frame: 1,
                        readback: Readback::Sync,
                        gi_capture_freeze: true,
                        deadline_at: opts.deadline_at,
                    },
                    opts.cancel,
                )
            };
            if (self.width, self.height) != orig_size {
                self.resize(orig_size.0, orig_size.1);
            }
            let frame = frame_res?;
            (opts.on_progress)(1, 1);
            return Ok(crate::captura_blocos::TiledCaptureResult { frame, pending_oidn: None });
        };
        let has_glass = rt_scene.has_glass;
        let portals_owned: Vec<PtPortal> = rt_scene.portals.clone().unwrap_or_default();
        let has_portals = !portals_owned.is_empty();
        if profile_on {
            prof_scene_prep_ms = scene_prep_t0.elapsed().as_secs_f64() * 1000.0;
        }

        let interior_day = self.last_interior_day;
        let sky_visibility_for_frame = if interior_day {
            let enclosure_faces = render_raster::interior::enclosure_faces(
                [camera.position.x, camera.position.y, camera.position.z],
                upload
                    .entities
                    .iter()
                    .filter(|entity| crate::ground::casts_shadow(&entity.id))
                    .map(|entity| entity.bounds_world),
            );
            render_raster::interior::sky_visibility_factor(enclosure_faces)
        } else {
            1.0
        };
        let ddgi_sky = ddgi_sky_params(&sky, frame_sky.atm_sky.sun_direction, frame_sky.pre_exp_scale, settings, daylight, interior_day);
        let sun = sky.sun_direction;
        let (depth_a, depth_b) = camera.depth_reconstruction(true);
        let night_boost = frame_sky.light_night_boost;

        let tile_cap = CAPTURE_PT_TILE_SIZE.max(384);
        let saved_tex_bytes = self.gpu.texture_bytes;
        let tile_targets = FrameTargets::new(&mut self.gpu, tile_cap, tile_cap);
        let mut tile_pt = PathTracerPass::new(&mut self.gpu, tile_cap, tile_cap).map_err(FrameError::Gpu)?;
        tile_pt.set_sky_seen_view(self.sky_seen.view().clone());
        let capture_cloud_shadow = if hdri_state.as_ref().is_some_and(|h| h.use_as_lighting) {
            None
        } else {
            self.atmosphere.as_ref().and_then(AtmosphereLink::cloud_shadow_view).cloned()
        };
        tile_pt.set_cloud_shadow_view(capture_cloud_shadow);
        let aux_align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let aux_staging_bytes =
            u64::from((tile_cap * 4).div_ceil(aux_align) * aux_align + (tile_cap * 8).div_ceil(aux_align) * aux_align) * u64::from(tile_cap);
        let aux_staging = create_readback_sized(&self.gpu.device, aux_staging_bytes, "hestia.tile.aux_readback");
        let edges_radius_m = render_raster::edges_cpu::edges_radius_m(&settings.quality);
        let mut tile_edges = edges_radius_m.map(|_| EdgesPass::new(&mut self.gpu, tile_cap, tile_cap));
        let focal_px = 0.5 * target_h as f32 / (0.5 * camera.fov_y).tan();

        if let Some(link) = self.atmosphere.as_mut() {
            link.resize(&self.gpu.device, tile_cap, tile_cap);
        }

        let tiles = gerar_blocos_centro_para_fora(target_w, target_h, tile_cap);
        let total_tiles = tiles.len() as u32;
        let use_ai_denoise = settings.quality.ai_denoise_enabled() && is_oidn_available();
        let explicit_samples = opts.explicit_samples.unwrap_or(0);
        let orc = if use_ai_denoise {
            orcamento_adaptativo_denoise(settings.quality.capture, explicit_samples, has_glass)
        } else {
            // Sem OIDN (desligado ou não carregou) os níveis baixos ficariam granulados: o teto sobe (até 4x, máx. 128) e o
            // filtro de reserva cuida do resto.
            let boosted = if explicit_samples > 0 {
                (explicit_samples * 4).min(128).max(explicit_samples)
            } else {
                0
            };
            orcamento_adaptativo(settings.quality.capture, boosted, has_glass)
        };
        let adaptive_rse = if use_ai_denoise {
            (orc.noise_target * 1.15).clamp(0.065, 0.135)
        } else {
            (orc.noise_target * 0.85).clamp(0.015, 0.04)
        };
        let ddgi_cache_flag = if self.ddgi.as_ref().is_some_and(|d| d.cache_for_pt(&scene.scene_hash).is_some()) {
            PATHTRACE_FLAG_HAS_DDGI_CACHE
        } else {
            0
        };
        const USE_CAPTURE_GATHER: bool = false;
        let gather_t0 = Instant::now();
        if USE_CAPTURE_GATHER {
            if let Some(views) = self.gather_for_capture(
                scene,
                camera,
                (target_w, target_h),
                &upload.entities,
                &material_set,
                &|| check_guard(opts.cancel, opts.deadline_at).is_ok(),
                PathTraceUniform {
                    inv_view_proj: [[0.0; 4]; 4],
                    camera_pos: [camera.position.x, camera.position.y, camera.position.z, PATHTRACE_SUN_ANGULAR_TAN],
                    sun_dir: [sun[0], sun[1], sun[2], f32::from(u8::from(ground.entity.is_some()))],
                    sun_color: [sky.sun_color[0], sky.sun_color[1], sky.sun_color[2], AMBIENT_STRENGTH],
                    sky_zenith: [sky.zenith[0], sky.zenith[1], sky.zenith[2], 1.0 - daylight],
                    sky_horizon: [sky.horizon[0], sky.horizon[1], sky.horizon[2], settings.gi_intensity()],
                    ground_color: [ground_color[0], ground_color[1], ground_color[2], settings.ground.roughness as f32],
                    lighting: [
                        0.0,
                        night_boost,
                        capture_firefly_clamp(settings, frozen_ev, &frame_sky),
                        sky_visibility_for_frame,
                    ],
                    counts: [0; 4],
                    flags: [1, 1, u32::from(settings.shadows.enabled), if has_glass { PATHTRACE_FLAG_HAS_GLASS } else { 0 }],
                    tile: [0; 4],
                },
                (depth_a, depth_b),
            ) {
                tile_pt.set_gather(views, [target_w, target_h]);
            }
        }
        check_guard(opts.cancel, opts.deadline_at)?;
        let prof_gather_ms = gather_t0.elapsed().as_secs_f64() * 1000.0;
        if profile_on {
            println!("CAPTURE_GATHER ms={prof_gather_ms:.0}");
        }
        let fog_t0 = Instant::now();
        let fog_layer = self.fog_layer_for_capture(
            camera,
            (target_w, target_h),
            &upload.entities,
            &material_set,
            &capture_instanced,
            (
                [camera.position.x, camera.position.y, camera.position.z],
                capture_wind.wind,
                capture_wind.params,
            ),
        )?;
        let fog_ms = fog_t0.elapsed().as_secs_f64() * 1000.0;
        if fog_layer.is_some() {
            self.perfil.registrar("nevoa", fog_ms);
        }
        if profile_on {
            eprintln!("CAPTURE_FOG on={} ms={:.0}", fog_layer.is_some(), fog_ms);
        }
        tile_pt.set_portals_and_rse(&self.gpu.queue, &portals_owned, adaptive_rse);
        let total_px = (target_w as usize).saturating_mul(target_h as usize);
        let mut full_hdr_rgb = vec![0.0_f32; total_px * 3];
        let mut full_albedo_rgb = vec![0.0_f32; total_px * 3];
        let mut full_normal_rgb = vec![0.0_f32; total_px * 3];

        let interactive_stream = opts.live.is_some() || self.has_surface();
        // Worker de OIDN por bloco (prévia ao vivo): roda ao lado do laço de blocos, que usa a GPU e quase nenhuma CPU.
        let live_oidn_threads = (render_post::oidn::oidn_burst_threads_here() / 2).clamp(2, 8);
        let mut spp_sum: u64 = 0;
        let mut tiles_completed: u32 = 0;
        let mut tile_loop_err: Option<FrameError> = None;
        let mut live_hdr = interactive_stream.then(|| crate::captura_blocos::LiveHdr::new(target_w, target_h));
        let mut chain_tiles_seen = 0_usize;
        let band_denoise_enabled = use_ai_denoise && total_tiles > 1 && target_h > tile_cap;
        let band_oidn_threads = render_post::oidn::oidn_capture_band_threads_here(interactive_stream);
        let mut band_scheduler = band_denoise_enabled.then(|| crate::captura_blocos::BandScheduler::new(&tiles, target_h, tile_cap));
        let mut band_denoised_hdr = if band_denoise_enabled { vec![0.0_f32; total_px * 3] } else { Vec::new() };
        let mut band_done_count = 0_usize;
        let mut band_cpu_ms_total = 0.0_f64;
        let mut band_wait_after_gpu_ms = 0.0_f64;
        let mut band_failed = false;

        {
            let rt_owned = self.rt_scene.take().ok_or_else(|| FrameError::Gpu("BVH ausente".to_owned()))?;
            let (tri_surfaces, _) = rt_owned.tri_surfaces.as_ref().expect("tri_surfaces validado");

            // Cancelamento/erro no laço: o worker de OIDN por bloco descarta o que sobrou na fila em vez de
            // filtrar blocos que ninguém vai ver (o `join` do job esperava cada um deles).
            let abort_workers = std::sync::atomic::AtomicBool::new(false);
            let abort_workers = &abort_workers;
            std::thread::scope(|scope| {
                let (task_tx, task_rx) = std::sync::mpsc::sync_channel::<crate::captura_blocos::TileDenoiseTask>(4);
                let (done_tx, done_rx) = std::sync::mpsc::sync_channel::<crate::captura_blocos::DenoisedTilePreview>(8);
                let (band_tx, band_rx) = std::sync::mpsc::sync_channel::<crate::captura_blocos::BandDenoiseJob>(4);
                let (band_done_tx, band_done_rx) = std::sync::mpsc::channel::<Result<crate::captura_blocos::BandDenoiseDone, ()>>();

                let band_worker = if band_denoise_enabled {
                    Some(scope.spawn(move || {
                        let mut session = OidnSession::open(Some(band_oidn_threads)).ok();
                        while let Ok(mut job) = band_rx.recv() {
                            if abort_workers.load(std::sync::atomic::Ordering::Relaxed) {
                                continue;
                            }
                            let bt0 = Instant::now();
                            let ok = if let Some(sess) = session.as_mut() {
                                sess.denoise_hdr(&mut job.buffers).is_ok()
                            } else {
                                false
                            };
                            if ok {
                                let _ = band_done_tx.send(Ok(crate::captura_blocos::BandDenoiseDone {
                                    band_idx: job.band_idx,
                                    band_y0: job.band_y0,
                                    band_y1: job.band_y1,
                                    halo_y0: job.halo_y0,
                                    color_rgb: job.buffers.color_rgb,
                                    cpu_ms: bt0.elapsed().as_secs_f64() * 1000.0,
                                }));
                            } else {
                                let _ = band_done_tx.send(Err(()));
                            }
                        }
                    }))
                } else {
                    drop(band_rx);
                    drop(band_done_tx);
                    None
                };

                let worker = if interactive_stream {
                    Some(scope.spawn(move || {
                        let mut session = if use_ai_denoise {
                            OidnSession::open(Some(live_oidn_threads)).ok()
                        } else {
                            None
                        };
                        while let Ok(mut task) = task_rx.recv() {
                            if abort_workers.load(std::sync::atomic::Ordering::Relaxed) {
                                continue;
                            }
                            if let Some(sess) = session.as_mut() {
                                let _ = sess.denoise_hdr(&mut task.buffers);
                            }
                            let rgba8 =
                                crate::captura_blocos::preview_tonemap_tile_rgba8(&task.buffers.color_rgb, task.buffers.width, task.buffers.height, &live_tone);
                            let _ = done_tx.send(crate::captura_blocos::DenoisedTilePreview {
                                tile: task.tile,
                                rgba8,
                                hdr_rgb: task.buffers.color_rgb,
                            });
                        }
                    }))
                } else {
                    drop(task_rx);
                    drop(done_tx);
                    None
                };

                let mut last_publish = Instant::now();
                let aux_len = (tile_cap as usize) * (tile_cap as usize) * 3;
                let mut tile_albedo_rgb = vec![0.0_f32; aux_len];
                let mut tile_normal_rgb = vec![0.0_f32; aux_len];
                'tiles: for tile in tiles.iter().copied() {
                    let tile_t0 = Instant::now();
                    if let Err(err) = check_guard(opts.cancel, opts.deadline_at) {
                        tile_loop_err = Some(err);
                        break;
                    }
                    if tiles_completed > 0 && (opts.stop)() {
                        break;
                    }
                    if let Some(bloco) = checkpoint.as_ref().and_then(|cp| cp.carregar_bloco(tile)) {
                        // Bloco já concluído em tentativa anterior: copia para os buffers finais
                        // sem voltar a traçar; o `.part` nunca é checkpoint.
                        let w = tile.width as usize;
                        for ly in 0..tile.height {
                            for lx in 0..tile.width {
                                let s = (ly as usize) * w + lx as usize;
                                let d = (((tile.y + ly) * target_w + (tile.x + lx)) * 3) as usize;
                                let sa = s * 4;
                                let hdr = [
                                    if bloco.accum[sa].is_finite() {
                                        bloco.accum[sa].clamp(0.0, 65_504.0)
                                    } else {
                                        0.0
                                    },
                                    if bloco.accum[sa + 1].is_finite() {
                                        bloco.accum[sa + 1].clamp(0.0, 65_504.0)
                                    } else {
                                        0.0
                                    },
                                    if bloco.accum[sa + 2].is_finite() {
                                        bloco.accum[sa + 2].clamp(0.0, 65_504.0)
                                    } else {
                                        0.0
                                    },
                                ];
                                full_hdr_rgb[d..d + 3].copy_from_slice(&hdr);
                                let s3 = s * 3;
                                full_albedo_rgb[d..d + 3].copy_from_slice(&bloco.albedo[s3..s3 + 3]);
                                full_normal_rgb[d..d + 3].copy_from_slice(&bloco.normal[s3..s3 + 3]);
                            }
                        }
                        spp_sum += u64::from(bloco.samples);
                        tiles_completed = tiles_completed.saturating_add(1);
                        if let Some(sched) = band_scheduler.as_mut() {
                            for (band_idx, y0, y1) in sched.mark_tile_done(tile) {
                                let job = crate::captura_blocos::extract_band_with_halo(
                                    &full_hdr_rgb,
                                    &full_albedo_rgb,
                                    &full_normal_rgb,
                                    target_w,
                                    target_h,
                                    band_idx,
                                    y0,
                                    y1,
                                    crate::captura_blocos::DENOISE_HALO_PX,
                                );
                                if band_tx.send(job).is_err() {
                                    band_failed = true;
                                }
                            }
                            while let Ok(res) = band_done_rx.try_recv() {
                                match res {
                                    Ok(done) => {
                                        band_cpu_ms_total += done.cpu_ms;
                                        crate::captura_blocos::composite_denoised_band(
                                            &done,
                                            target_w,
                                            &mut band_denoised_hdr,
                                            &full_normal_rgb,
                                            &full_hdr_rgb,
                                        );
                                        band_done_count += 1;
                                    }
                                    Err(()) => band_failed = true,
                                }
                            }
                        }
                        (opts.on_progress)(tiles_completed, total_tiles);
                        continue 'tiles;
                    }

                    tile_pt.reset();
                    let mut samples_done = 0_u32;
                    let mut tile_accum: Vec<[f32; 4]> = Vec::new();
                    let base_flags = PATHTRACE_FLAG_SUB_FRUSTUM_TILE | ddgi_cache_flag | if has_glass { PATHTRACE_FLAG_HAS_GLASS } else { 0 };
                    // Antisserrilhado: cada lote de amostras rasteriza o G-buffer do bloco com um deslocamento
                    // subpixel diferente (Halton 2,3); o acumulador faz a média dos lotes. Sem isso a visibilidade
                    // primária era um único ponto por pixel e as arestas finas (batentes, quinas) ficavam em
                    // degraus que nenhuma contagem de amostras melhorava.
                    let mut aux_batches = 0_u32;
                    let mut batch_idx = 0_u32;
                    let mut all_sky = !has_glass;
                    let mut tile_has_sky = true;
                    let mut needs_aa = false;
                    let aa_batches = CAPTURE_AA_SUBPIXEL_BATCHES;
                    let sky_min_batches: u32 = 2;
                    let sky_max_batches: u32 = crate::atmosphere_link::CLOUD_LAYERED_STILL_TRACES.max(sky_min_batches);
                    let mut last_tile_inv_vp = Mat4::IDENTITY;
                    let mut used_tile_edges = false;
                    {
                        loop {
                            let cur_batch_idx = batch_idx;
                            let sky_subpixel_aa = all_sky && tile_has_sky && cur_batch_idx < sky_max_batches;
                            let effective_aa_batches = if sky_subpixel_aa { sky_max_batches } else { aa_batches };
                            let min_non_sky_spp = if let Some(v) = std::env::var("HESTIA_TMP_MIN").ok().and_then(|v| v.parse().ok()) {
                                v // TEMP-REF
                            } else if use_ai_denoise && orc.max_spp >= 64 {
                                orc.min_spp.min(if has_glass { 14 } else { 10 })
                            } else {
                                orc.min_spp
                            };
                            let base_batch = capture_batch_spp(
                                orc.max_spp,
                                orc.min_sky_spp,
                                orc.min_spp,
                                samples_done,
                                needs_aa || sky_subpixel_aa,
                                cur_batch_idx,
                                effective_aa_batches,
                            );
                            let batch = if use_ai_denoise && orc.max_spp >= 64 && !all_sky {
                                let rem = orc.max_spp.saturating_sub(samples_done);
                                if cur_batch_idx == 0 || (needs_aa && cur_batch_idx < aa_batches) {
                                    4_u32.min(rem).max(1)
                                } else if !needs_aa && cur_batch_idx == 1 && samples_done < min_non_sky_spp {
                                    (min_non_sky_spp - samples_done).min(rem).max(1)
                                } else if cur_batch_idx >= effective_aa_batches && samples_done >= min_non_sky_spp && base_batch > 0 {
                                    12_u32.min(rem).max(1)
                                } else {
                                    base_batch
                                }
                            } else if !use_ai_denoise && needs_aa && !all_sky && cur_batch_idx < 16 {
                                tile_aa_no_denoise_batch_spp(orc.max_spp, samples_done, base_batch)
                            } else {
                                base_batch
                            };
                            if batch == 0 {
                                break;
                            }
                            if let Err(err) = check_guard(opts.cancel, opts.deadline_at) {
                                tile_loop_err = Some(err);
                                break 'tiles;
                            }
                            let mut sky_encoded_this_batch = false;
                            let need_gbuffer = tile_needs_gbuffer(cur_batch_idx, needs_aa, all_sky);
                            if need_gbuffer {
                                let jitter = if cur_batch_idx == 0 {
                                    [0.0, 0.0]
                                } else {
                                    tile_aa_jitter_ndc(cur_batch_idx, target_w, target_h)
                                };
                                let Some(tile_vp) = camera.sub_frustum_view_projection(target_w, target_h, tile.x, tile.y, tile_cap, tile_cap, jitter, true)
                                else {
                                    tile_loop_err = Some(FrameError::InvalidCamera("sub-frustum singular".to_owned()));
                                    break 'tiles;
                                };
                                let Some(tile_inv_vp) = tile_vp.inverse() else {
                                    tile_loop_err = Some(FrameError::InvalidCamera("inversa sub-frustum singular".to_owned()));
                                    break 'tiles;
                                };
                                last_tile_inv_vp = tile_inv_vp;
                                let tile_uniforms = FrameUniforms {
                                    view_proj: mat4_to_uniform(&tile_vp),
                                    inv_view_proj: mat4_to_uniform(&tile_inv_vp),
                                    camera_pos: [camera.position.x, camera.position.y, camera.position.z, 1.0],
                                    sun_dir: [sun[0], sun[1], sun[2], 0.0],
                                    sun_color: [sky.sun_color[0], sky.sun_color[1], sky.sun_color[2], 1.0],
                                    sky_zenith: [ddgi_sky.zenith[0], ddgi_sky.zenith[1], ddgi_sky.zenith[2], 1.0],
                                    sky_horizon: [ddgi_sky.horizon[0], ddgi_sky.horizon[1], ddgi_sky.horizon[2], frame_sky.daylight],
                                    depth_ab: [depth_a, depth_b, GROUND_MASK_TOLERANCE_M, GROUND_MASK_DEPTH_STEPS],
                                    lighting: [
                                        AMBIENT_STRENGTH,
                                        sky_visibility_for_frame,
                                        f32::from(u8::from(self.ibl_brdf_ready || self.ibl_key.is_some())),
                                        night_boost,
                                    ],
                                    screen: [tile_cap as f32, tile_cap as f32, 1.0 / tile_cap as f32, 1.0 / tile_cap as f32],
                                    prev_view_proj: mat4_to_uniform(&tile_vp),
                                    jitter: [0.0; 4],
                                };
                                self.gpu.queue.write_buffer(&self.frame_uniform, 0, bytemuck::bytes_of(&tile_uniforms));

                                let batch_gb_t0 = Instant::now();
                                let mut g_enc = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                                    label: Some("hestia.tile.gbuffer_sky"),
                                });
                                self.encode_capture_gbuffer(
                                    &mut g_enc,
                                    &tile_targets,
                                    &tile_vp,
                                    &upload.entities,
                                    &material_set,
                                    Some(&capture_instanced),
                                    Some((
                                        [camera.position.x, camera.position.y, camera.position.z],
                                        capture_wind.wind,
                                        capture_wind.params,
                                    )),
                                );
                                used_tile_edges = if let (Some(radius_m), Some(edges)) = (edges_radius_m, tile_edges.as_mut()) {
                                    let _ = edges.prepare(
                                        &mut self.gpu,
                                        EdgesPrepare {
                                            width: tile_cap,
                                            height: tile_cap,
                                            radius_mm: radius_m * 1_000.0,
                                            enabled: true,
                                            focal_px,
                                            depth_ab: [depth_a, depth_b],
                                        },
                                    );
                                    edges.record(
                                        &mut g_enc,
                                        &tile_targets.gbuffer_normal_rough.view,
                                        &tile_targets.gbuffer_geom_normal.view,
                                        &tile_targets.gbuffer_depth_view,
                                    );
                                    true
                                } else {
                                    false
                                };

                                if profile_on {
                                    prof_gbuffer_ms += batch_gb_t0.elapsed().as_secs_f64() * 1000.0;
                                }
                                let encode_sky_in_g_enc = cur_batch_idx > 0 && cur_batch_idx < sky_min_batches && tile_has_sky;
                                let batch_sky_t0 = Instant::now();
                                if encode_sky_in_g_enc {
                                    sky_encoded_this_batch = true;
                                    let hdri_lit = hdri_state.as_ref().is_some_and(|h| h.use_as_lighting);
                                    if hdri_lit {
                                        if let Some(hdri) = hdri_state.as_ref() {
                                            self.hdri.encode_background(
                                                &self.gpu.queue,
                                                &mut g_enc,
                                                &tile_targets.sky_color.view,
                                                tile_cap,
                                                tile_cap,
                                                mat4_to_uniform(&tile_inv_vp),
                                                [camera.position.x, camera.position.y, camera.position.z],
                                                hdri,
                                            );
                                        }
                                        write_sky_irradiance_1x1(&self.gpu.queue, &tile_targets.sky_irradiance.texture, sky.irradiance);
                                    } else if let Some(link) = self.atmosphere.as_mut() {
                                        prof_sky_calls += 1;
                                        link.set_still_cloud_snapshot(self.capture_cloud_snapshot);
                                        link.set_capture_cloud_batch(Some(cur_batch_idx));
                                        link.set_frame_astronomy(
                                            &self.gpu.queue,
                                            &frame_sky.astro,
                                            frame_sky.sky_display_pre_exp,
                                            Some(frame_sky.cloud_lighting),
                                        );
                                        link.set_ibl_pre_exp_scale(frame_sky.pre_exp_scale);
                                        link.encode_sky(
                                            &self.gpu.device,
                                            &self.gpu.queue,
                                            &mut g_enc,
                                            &tile_targets,
                                            mat4_to_uniform(&tile_inv_vp),
                                            [camera.position.x, camera.position.y, camera.position.z],
                                            &frame_sky.atm_sky,
                                            settings,
                                            &atmosphere_plan,
                                            true,
                                            1,
                                        );
                                        if let Some(hdri) = hdri_state.as_ref() {
                                            self.hdri.encode_background(
                                                &self.gpu.queue,
                                                &mut g_enc,
                                                &tile_targets.sky_color.view,
                                                tile_cap,
                                                tile_cap,
                                                mat4_to_uniform(&tile_inv_vp),
                                                [camera.position.x, camera.position.y, camera.position.z],
                                                hdri,
                                            );
                                        }
                                    } else if let Some(hdri) = hdri_state.as_ref() {
                                        self.hdri.encode_background(
                                            &self.gpu.queue,
                                            &mut g_enc,
                                            &tile_targets.sky_color.view,
                                            tile_cap,
                                            tile_cap,
                                            mat4_to_uniform(&tile_inv_vp),
                                            [camera.position.x, camera.position.y, camera.position.z],
                                            hdri,
                                        );
                                        write_sky_irradiance_1x1(&self.gpu.queue, &tile_targets.sky_irradiance.texture, sky.irradiance);
                                    } else {
                                        let mut pass = g_enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                                            label: Some("tile-sky-fallback"),
                                            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                                view: &tile_targets.sky_color.view,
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
                                        pass.set_pipeline(&self.pipelines.sky);
                                        pass.set_bind_group(0, &self.frame_bind, &[]);
                                        pass.draw(0..FULLSCREEN_TRIANGLE_VERTICES, 0..1);
                                    }
                                }
                                if profile_on {
                                    prof_sky_ms += batch_sky_t0.elapsed().as_secs_f64() * 1000.0;
                                }
                                let batch_gsub_t0 = Instant::now();
                                self.gpu.queue.submit(Some(g_enc.finish()));
                                if profile_on {
                                    prof_gbuffer_submit_ms += batch_gsub_t0.elapsed().as_secs_f64() * 1000.0;
                                }

                                if cur_batch_idx == 0 {
                                    let aux_t0 = Instant::now();
                                    prof_aux_reads += 1;
                                    let Ok((alb_bytes, nrm_bytes)) = self.read_tile_aux_pair(
                                        &tile_targets.gbuffer_albedo.texture,
                                        &tile_targets.gbuffer_normal_rough.texture,
                                        tile_cap,
                                        &aux_staging,
                                    ) else {
                                        tile_loop_err = Some(FrameError::Gpu("leitura aux do bloco falhou".to_owned()));
                                        break 'tiles;
                                    };
                                    let batch_albedo = unpack_rgba8_srgb_to_rgb32(&alb_bytes, tile_cap, tile_cap).unwrap_or_else(|_| vec![0.5; aux_len]);
                                    let batch_normal = unpack_normal_rgba16f_to_rgb32(&nrm_bytes, tile_cap, tile_cap).unwrap_or_else(|_| vec![0.0; aux_len]);

                                    let mut any_sky = false;
                                    let mut any_geom = false;
                                    for ly in 0..tile.height {
                                        for lx in 0..tile.width {
                                            let i3 = ((ly * tile_cap + lx) * 3) as usize;
                                            let is_geom =
                                                batch_normal[i3].abs() > 1e-4 || batch_normal[i3 + 1].abs() > 1e-4 || batch_normal[i3 + 2].abs() > 1e-4;
                                            if is_geom {
                                                any_geom = true;
                                            } else {
                                                any_sky = true;
                                            }
                                            if any_sky && any_geom {
                                                break;
                                            }
                                        }
                                        if any_sky && any_geom {
                                            break;
                                        }
                                    }
                                    tile_has_sky = any_sky;
                                    if any_geom {
                                        all_sky = false;
                                    }
                                    needs_aa = tile_has_edges(tile, tile_cap, &batch_albedo, &batch_normal);
                                    if aux_batches == 0 {
                                        tile_albedo_rgb = batch_albedo;
                                        tile_normal_rgb = batch_normal;
                                    } else {
                                        for (sum, value) in tile_albedo_rgb.iter_mut().zip(&batch_albedo) {
                                            *sum += *value;
                                        }
                                        for (sum, value) in tile_normal_rgb.iter_mut().zip(&batch_normal) {
                                            *sum += *value;
                                        }
                                    }
                                    aux_batches += 1;
                                    if profile_on {
                                        prof_aux_read_ms += aux_t0.elapsed().as_secs_f64() * 1000.0;
                                    }
                                }
                            } else if all_sky && tile_has_sky && cur_batch_idx < sky_max_batches {
                                let jitter = tile_aa_jitter_ndc(cur_batch_idx, target_w, target_h);
                                let Some(tile_vp) = camera.sub_frustum_view_projection(target_w, target_h, tile.x, tile.y, tile_cap, tile_cap, jitter, true)
                                else {
                                    tile_loop_err = Some(FrameError::InvalidCamera("sub-frustum singular".to_owned()));
                                    break 'tiles;
                                };
                                let Some(tile_inv_vp) = tile_vp.inverse() else {
                                    tile_loop_err = Some(FrameError::InvalidCamera("inversa sub-frustum singular".to_owned()));
                                    break 'tiles;
                                };
                                last_tile_inv_vp = tile_inv_vp;
                            }
                            prof_batches += 1;
                            batch_idx += 1;
                            let bent_view_ref = if used_tile_edges {
                                tile_edges.as_ref().and_then(|e| e.view()).unwrap_or(&tile_targets.gbuffer_normal_rough.view)
                            } else {
                                &tile_targets.gbuffer_normal_rough.view
                            };
                            let pt_inputs = PathTracerInputs {
                                bvh: &rt_owned.bvh,
                                tri_surfaces,
                                tlas: self.tlas.as_ref(),
                                lights: &self.lights,
                                targets: &tile_targets,
                                bent_normal_view: bent_view_ref,
                                sky_oct_view: Some(self.ibl.prefiltered_view()),
                                ddgi_cache: self.ddgi.as_ref().and_then(|d| d.cache_for_pt(&scene.scene_hash)),
                            };
                            let reset_batch = samples_done == 0;
                            // Portais do céu só entram com luz diurna; à noite (daylight <= 0.15) enviar
                            // raios difusos para fora pelas janelas desperdiça amostras em céu preto.
                            let portal_flag = if has_portals && !all_sky && daylight > 0.15 && (interior_day || sky_visibility_for_frame < 0.85) {
                                PATHTRACE_FLAG_HAS_PORTALS
                            } else {
                                0
                            };
                            let batch_flags = base_flags | portal_flag;
                            let pt_firefly = capture_firefly_clamp(settings, frozen_ev, &frame_sky);
                            let pt_uniform = PathTraceUniform {
                                inv_view_proj: mat4_to_uniform(&last_tile_inv_vp),
                                camera_pos: [camera.position.x, camera.position.y, camera.position.z, PATHTRACE_SUN_ANGULAR_TAN],
                                sun_dir: [sun[0], sun[1], sun[2], f32::from(u8::from(ground.entity.is_some()))],
                                sun_color: [sky.sun_color[0], sky.sun_color[1], sky.sun_color[2], AMBIENT_STRENGTH],
                                sky_zenith: [sky.zenith[0], sky.zenith[1], sky.zenith[2], 1.0 - daylight],
                                sky_horizon: [sky.horizon[0], sky.horizon[1], sky.horizon[2], settings.gi_intensity()],
                                ground_color: [ground_color[0], ground_color[1], ground_color[2], settings.ground.roughness as f32],
                                lighting: [fog_density_pt, night_boost, pt_firefly, sky_visibility_for_frame],
                                counts: [tile_cap, tile_cap, 0, orc.max_bounces],
                                flags: [batch, u32::from(reset_batch), u32::from(settings.shadows.enabled), batch_flags],
                                tile: [tile.x, tile.y, tile.width, tile.height],
                            };
                            let pt_t0 = Instant::now();
                            let mut pt_enc = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                                label: Some("hestia.tile.pathtrace"),
                            });
                            let trace_sky_in_pt =
                                !sky_encoded_this_batch && tile_has_sky && (cur_batch_idx < if all_sky { sky_max_batches } else { sky_min_batches });
                            if trace_sky_in_pt {
                                let batch_sky_t0 = Instant::now();
                                let hdri_lit = hdri_state.as_ref().is_some_and(|h| h.use_as_lighting);
                                if hdri_lit {
                                    if let Some(hdri) = hdri_state.as_ref() {
                                        self.hdri.encode_background(
                                            &self.gpu.queue,
                                            &mut pt_enc,
                                            &tile_targets.sky_color.view,
                                            tile_cap,
                                            tile_cap,
                                            mat4_to_uniform(&last_tile_inv_vp),
                                            [camera.position.x, camera.position.y, camera.position.z],
                                            hdri,
                                        );
                                    }
                                    write_sky_irradiance_1x1(&self.gpu.queue, &tile_targets.sky_irradiance.texture, sky.irradiance);
                                } else if let Some(link) = self.atmosphere.as_mut() {
                                    prof_sky_calls += 1;
                                    link.set_still_cloud_snapshot(self.capture_cloud_snapshot);
                                    link.set_capture_cloud_batch(Some(cur_batch_idx));
                                    link.set_frame_astronomy(&self.gpu.queue, &frame_sky.astro, frame_sky.sky_display_pre_exp, Some(frame_sky.cloud_lighting));
                                    link.set_ibl_pre_exp_scale(frame_sky.pre_exp_scale);
                                    let disk_exp_gain =
                                        (capture_tone_params_with_sky(settings, frozen_ev, frame_sky.pre_exp_stops, frame_sky.night_look_strength).exposure
                                            * frame_sky.sky_display_pre_exp)
                                            .clamp(1e-6, 1e6);
                                    link.set_frame_exposure_gain(disk_exp_gain);
                                    link.encode_sky(
                                        &self.gpu.device,
                                        &self.gpu.queue,
                                        &mut pt_enc,
                                        &tile_targets,
                                        mat4_to_uniform(&last_tile_inv_vp),
                                        [camera.position.x, camera.position.y, camera.position.z],
                                        &frame_sky.atm_sky,
                                        settings,
                                        &atmosphere_plan,
                                        true,
                                        1,
                                    );
                                    if let Some(hdri) = hdri_state.as_ref() {
                                        self.hdri.encode_background(
                                            &self.gpu.queue,
                                            &mut pt_enc,
                                            &tile_targets.sky_color.view,
                                            tile_cap,
                                            tile_cap,
                                            mat4_to_uniform(&last_tile_inv_vp),
                                            [camera.position.x, camera.position.y, camera.position.z],
                                            hdri,
                                        );
                                    }
                                } else if let Some(hdri) = hdri_state.as_ref() {
                                    self.hdri.encode_background(
                                        &self.gpu.queue,
                                        &mut pt_enc,
                                        &tile_targets.sky_color.view,
                                        tile_cap,
                                        tile_cap,
                                        mat4_to_uniform(&last_tile_inv_vp),
                                        [camera.position.x, camera.position.y, camera.position.z],
                                        hdri,
                                    );
                                    write_sky_irradiance_1x1(&self.gpu.queue, &tile_targets.sky_irradiance.texture, sky.irradiance);
                                } else {
                                    let mut pass = pt_enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                                        label: Some("tile-sky-fallback"),
                                        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                            view: &tile_targets.sky_color.view,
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
                                    pass.set_pipeline(&self.pipelines.sky);
                                    pass.set_bind_group(0, &self.frame_bind, &[]);
                                    pass.draw(0..FULLSCREEN_TRIANGLE_VERTICES, 0..1);
                                }
                                if profile_on {
                                    prof_sky_ms += batch_sky_t0.elapsed().as_secs_f64() * 1000.0;
                                }
                            }
                            let mut pt_enc_opt = Some(pt_enc);
                            let mut rem_sub = batch;
                            let mut sub_first = true;
                            while rem_sub > 0 {
                                let sub = rem_sub.min(4);
                                let sub_reset = reset_batch && sub_first;
                                let mut sub_uniform = pt_uniform;
                                sub_uniform.flags[0] = sub;
                                sub_uniform.flags[1] = u32::from(sub_reset);
                                if let Some(mut first_enc) = pt_enc_opt.take() {
                                    tile_pt.encode_tile(&self.gpu.queue, &mut first_enc, &pt_inputs, sub_uniform, sub_reset);
                                    self.gpu.queue.submit(Some(first_enc.finish()));
                                } else {
                                    let mut sub_enc = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                                        label: Some("hestia.tile.pathtrace.sub"),
                                    });
                                    tile_pt.encode_tile(&self.gpu.queue, &mut sub_enc, &pt_inputs, sub_uniform, false);
                                    self.gpu.queue.submit(Some(sub_enc.finish()));
                                }
                                tile_pt.finish_batch(sub_reset, sub);
                                rem_sub -= sub;
                                sub_first = false;
                            }
                            samples_done = samples_done.saturating_add(batch);
                            if profile_on {
                                prof_pt_dispatch_ms += pt_t0.elapsed().as_secs_f64() * 1000.0;
                            }
                            let sky_tile_done_batches = !tile_has_sky || cur_batch_idx + 1 >= sky_min_batches;
                            let sky_tile_maxed = all_sky && tile_has_sky && cur_batch_idx + 1 >= sky_max_batches;
                            let can_stop_now = samples_done >= orc.max_spp
                                || sky_tile_maxed
                                || (all_sky && !tile_has_sky && cur_batch_idx == 0)
                                || (all_sky && tile_has_sky && cur_batch_idx + 1 >= sky_min_batches)
                                || (!all_sky && samples_done >= min_non_sky_spp && !(needs_aa && cur_batch_idx + 1 < aa_batches));
                            let read_now = samples_done >= orc.max_spp || (all_sky && sky_tile_done_batches) || can_stop_now;
                            if !read_now {
                                continue;
                            }
                            let ptr_t0 = Instant::now();
                            prof_pt_reads += 1;
                            match tile_pt.read_accum_and_guides(&self.gpu.queue) {
                                Ok((acc, alb, nrm)) => {
                                    tile_accum = acc;
                                    if !all_sky {
                                        tile_albedo_rgb = alb;
                                        tile_normal_rgb = nrm;
                                        aux_batches = 1;
                                    }
                                }
                                Err(e) => {
                                    tile_loop_err = Some(FrameError::Gpu(e));
                                    break 'tiles;
                                }
                            }
                            let valid_acc = crate::captura_blocos::extract_valid_accum(tile, tile_cap, &tile_accum);
                            let tile_orc = if use_ai_denoise && orc.max_spp >= 64 && !all_sky {
                                let n_f = samples_done.max(2) as f32;
                                let inv_nn1 = 1.0 / (n_f * (n_f - 1.0));
                                let mut dark_px = 0_usize;
                                let mut dark_spike_px = 0_usize;
                                for px in &valid_acc {
                                    let l = 0.2126 * px[0].max(0.0) + 0.7152 * px[1].max(0.0) + 0.0722 * px[2].max(0.0);
                                    if l < 0.025 {
                                        dark_px += 1;
                                    }
                                    if l < 0.045 {
                                        let rse = (px[3].max(0.0) * inv_nn1).sqrt() / l.max(0.025);
                                        if rse > 0.65 {
                                            dark_spike_px += 1;
                                        }
                                    }
                                }
                                let has_dark = dark_px * 50 > valid_acc.len();
                                let has_dark_glass = has_glass && dark_spike_px * 60 > valid_acc.len();
                                render_raster::pathtrace_tile::OrcamentoAdaptativo {
                                    min_spp: if has_dark_glass {
                                        orc.min_spp.min(16)
                                    } else if has_dark {
                                        orc.min_spp.min(14)
                                    } else {
                                        orc.min_spp.min(10)
                                    },
                                    noise_target: if has_dark_glass {
                                        (orc.noise_target * 3.4).max(0.32)
                                    } else if has_dark {
                                        (orc.noise_target * 3.8).max(0.36)
                                    } else {
                                        (orc.noise_target * 3.4).max(0.32)
                                    },
                                    rse_quantile: if has_dark_glass { 0.70 } else { 0.68 },
                                    ..orc
                                }
                            } else {
                                orc
                            };
                            let (converged, _) = if sky_tile_maxed {
                                (true, 0.0)
                            } else if all_sky && tile_has_sky {
                                // Céu com nuvens/cirros refina adaptativamente por Welford M2 até convergir (2..4 lotes).
                                let sky_orc = render_raster::pathtrace_tile::OrcamentoAdaptativo { min_spp: samples_done, ..orc };
                                avaliar_convergencia_bloco(&valid_acc, samples_done, sky_orc, false)
                            } else {
                                let (conv, est) = avaliar_bloco_por_regiao(&valid_acc, samples_done, tile_orc, all_sky);
                                (conv, est.rse_quantil)
                            };
                            let stop_tile = sky_tile_maxed || (converged && can_stop_now);
                            if profile_on {
                                prof_pt_read_ms += ptr_t0.elapsed().as_secs_f64() * 1000.0;
                            }
                            if stop_tile {
                                break;
                            }
                        }
                    }

                    if needs_aa {
                        prof_aa_tiles += 1;
                    }
                    if profile_on {
                        if all_sky && tile_has_sky {
                            prof_sky_only_tiles += 1;
                        } else if tile_has_sky {
                            prof_mixed_tiles += 1;
                        } else {
                            prof_opaque_tiles += 1;
                        }
                        prof_spp_min = prof_spp_min.min(samples_done);
                        prof_spp_max = prof_spp_max.max(samples_done);
                        prof_spps.push(samples_done);
                    }
                    let ext_t0 = Instant::now();

                    if aux_batches > 1 {
                        let inv_batches = 1.0 / (aux_batches as f32);
                        for v in &mut tile_albedo_rgb {
                            *v *= inv_batches;
                        }
                    }
                    for ly in 0..tile.height {
                        let row_px = (ly * tile_cap) as usize;
                        for lx in 0..tile.width {
                            let px_i = row_px + lx as usize;
                            let a3 = px_i * 3;
                            let nx = tile_normal_rgb[a3];
                            let ny = tile_normal_rgb[a3 + 1];
                            let nz = tile_normal_rgb[a3 + 2];
                            let len = (nx * nx + ny * ny + nz * nz).sqrt();
                            if len > 1e-6 {
                                tile_normal_rgb[a3] = nx / len;
                                tile_normal_rgb[a3 + 1] = ny / len;
                                tile_normal_rgb[a3 + 2] = nz / len;
                            } else if has_glass && tile_accum.get(px_i).is_some_and(|a| a[3] >= 0.0) {
                                // Vidro sobre céu (depth == 0 no GBuffer, mas com traço de vidro): dá guia válida ao OIDN.
                                tile_normal_rgb[a3] = 0.0;
                                tile_normal_rgb[a3 + 1] = 0.0;
                                tile_normal_rgb[a3 + 2] = 1.0;
                                tile_albedo_rgb[a3] = ground_color[0].clamp(0.08, 0.45);
                                tile_albedo_rgb[a3 + 1] = ground_color[1].clamp(0.08, 0.45);
                                tile_albedo_rgb[a3 + 2] = ground_color[2].clamp(0.08, 0.45);
                            }
                        }
                    }
                    spp_sum += u64::from(samples_done);
                    tiles_completed = tiles_completed.saturating_add(1);
                    if let Some(fog) = fog_layer.as_ref() {
                        fog.apply_to_tile(tile, tile_cap, (target_w, target_h), &mut tile_accum);
                    }
                    if let Some(cp) = checkpoint.as_ref() {
                        let _ = cp.salvar_bloco(tile, samples_done, &tile_accum, tile_cap, &tile_albedo_rgb, &tile_normal_rgb);
                    }
                    let worker_copy = crate::captura_blocos::extract_tile_to_full_buffers(
                        tile,
                        tile_cap,
                        &tile_accum,
                        &tile_albedo_rgb,
                        &tile_normal_rgb,
                        target_w,
                        &mut full_hdr_rgb,
                        &mut full_albedo_rgb,
                        &mut full_normal_rgb,
                        interactive_stream,
                    );
                    if let Some((th, ta, tn)) = worker_copy {
                        let _ = task_tx.send(crate::captura_blocos::TileDenoiseTask {
                            tile,
                            buffers: OidnBuffers {
                                width: tile.width,
                                height: tile.height,
                                color_rgb: th,
                                albedo_rgb: Some(ta),
                                normal_rgb: Some(tn),
                            },
                        });
                        let mut shown = crate::captura_blocos::drain_tile_previews(
                            &done_rx,
                            &mut live_canvas,
                            target_w,
                            target_h,
                            preview_w,
                            preview_h,
                            opts.live,
                            &mut last_publish,
                            false,
                            live_hdr.as_mut(),
                        );
                        if live_hdr.as_ref().is_some_and(|l| l.due(chain_tiles_seen)) {
                            if let Some(lh) = live_hdr.as_mut() {
                                if self.refresh_live_chain_preview(lh, &mut live_canvas, preview_w, preview_h, settings, frozen_ev, awb_bytes.as_ref()) {
                                    if let Some(live) = opts.live {
                                        live.store(crate::job::LiveFrame {
                                            width: preview_w,
                                            height: preview_h,
                                            pixels: live_canvas.clone(),
                                        });
                                    }
                                    shown = true;
                                }
                                chain_tiles_seen = lh.tiles_done();
                            }
                        }
                        if shown {
                            self.present_rgba8_to_surface(preview_w, preview_h, &live_canvas);
                        }
                    }
                    if let Some(sched) = band_scheduler.as_mut() {
                        for (band_idx, y0, y1) in sched.mark_tile_done(tile) {
                            let job = crate::captura_blocos::extract_band_with_halo(
                                &full_hdr_rgb,
                                &full_albedo_rgb,
                                &full_normal_rgb,
                                target_w,
                                target_h,
                                band_idx,
                                y0,
                                y1,
                                crate::captura_blocos::DENOISE_HALO_PX,
                            );
                            if band_tx.send(job).is_err() {
                                band_failed = true;
                            }
                        }
                        while let Ok(res) = band_done_rx.try_recv() {
                            match res {
                                Ok(done) => {
                                    band_cpu_ms_total += done.cpu_ms;
                                    crate::captura_blocos::composite_denoised_band(&done, target_w, &mut band_denoised_hdr, &full_normal_rgb, &full_hdr_rgb);
                                    band_done_count += 1;
                                }
                                Err(()) => band_failed = true,
                            }
                        }
                    }
                    (opts.on_progress)(tiles_completed, total_tiles);
                    if profile_on {
                        prof_extract_ms += ext_t0.elapsed().as_secs_f64() * 1000.0;
                    }
                    self.perfil.registrar("traçado", tile_t0.elapsed().as_secs_f64() * 1000.0);
                }

                if tile_loop_err.is_some() {
                    abort_workers.store(true, std::sync::atomic::Ordering::Relaxed);
                }
                drop(task_tx);
                drop(band_tx);
                if let Some(handle) = worker {
                    let _ = handle.join();
                }
                if let Some(handle) = band_worker {
                    let wait_t0 = Instant::now();
                    let _ = handle.join();
                    band_wait_after_gpu_ms = wait_t0.elapsed().as_secs_f64() * 1000.0;
                    while let Ok(res) = band_done_rx.try_recv() {
                        match res {
                            Ok(done) => {
                                band_cpu_ms_total += done.cpu_ms;
                                crate::captura_blocos::composite_denoised_band(&done, target_w, &mut band_denoised_hdr, &full_normal_rgb, &full_hdr_rgb);
                                band_done_count += 1;
                            }
                            Err(()) => band_failed = true,
                        }
                    }
                }
                if tile_loop_err.is_none()
                    && interactive_stream
                    && crate::captura_blocos::drain_tile_previews(
                        &done_rx,
                        &mut live_canvas,
                        target_w,
                        target_h,
                        preview_w,
                        preview_h,
                        opts.live,
                        &mut last_publish,
                        true,
                        live_hdr.as_mut(),
                    )
                {
                    if let Some(lh) = live_hdr.as_mut() {
                        if self.refresh_live_chain_preview(lh, &mut live_canvas, preview_w, preview_h, settings, frozen_ev, awb_bytes.as_ref()) {
                            if let Some(live) = opts.live {
                                live.store(crate::job::LiveFrame {
                                    width: preview_w,
                                    height: preview_h,
                                    pixels: live_canvas.clone(),
                                });
                            }
                        }
                    }
                    self.present_rgba8_to_surface(preview_w, preview_h, &live_canvas);
                }
            });
            self.rt_scene = Some(rt_owned);
        }

        drop(tile_edges);
        drop(tile_pt);
        drop(tile_targets);
        self.gpu.texture_bytes = saved_tex_bytes;
        if let Some(link) = self.atmosphere.as_mut() {
            link.resize(&self.gpu.device, self.width, self.height);
        }
        if orig_size != self.dimensions() {
            self.resize(orig_size.0, orig_size.1);
        }

        if let Some(err) = tile_loop_err {
            return Err(err);
        }
        check_guard(opts.cancel, opts.deadline_at)?;

        // Pass 2: OIDN global sem costuras + pós/tonemap leve.
        let avg_spp = if tiles_completed > 0 {
            ((spp_sum / u64::from(tiles_completed)) as u32).max(1)
        } else {
            1
        };
        let reported_samples = opts.explicit_samples.filter(|&n| n > 0).unwrap_or(avg_spp);
        let mut stats = coarse_frame.stats;
        stats.width = target_w;
        stats.height = target_h;
        stats.taa = false;
        stats.samples = reported_samples;
        stats.settling = false;
        if let Some(taa_pass) = stats.passes.iter_mut().find(|p| p.id == "taa") {
            taa_pass.status = PassStatus::NoOp("captura em blocos / path tracing");
        } else {
            stats.passes.push(PassRun::new("taa", PassStatus::NoOp("captura em blocos / path tracing")));
        }

        let expected_bands = band_scheduler.as_ref().map_or(0, |s| s.band_count());
        let band_denoise_complete = band_denoise_enabled && !band_failed && expected_bands > 0 && band_done_count == expected_bands;
        let band_denoised_ms = if band_denoise_complete {
            // Registra o tempo efetivo de espera pós-GPU (quanto do denoiser realmente bloqueou o quadro).
            self.perfil.registrar("reducao_ruido", band_wait_after_gpu_ms);
            if profile_on {
                eprintln!(
                    "CAPTURE_BAND_DENOISE bands={} cpu_total_ms={:.1} wait_after_gpu_ms={:.1} overlap_ms={:.1}",
                    band_done_count,
                    band_cpu_ms_total,
                    band_wait_after_gpu_ms,
                    (band_cpu_ms_total - band_wait_after_gpu_ms).max(0.0)
                );
            }
            full_hdr_rgb = band_denoised_hdr;
            Some(band_wait_after_gpu_ms)
        } else {
            None
        };

        let mut oidn_buffers = OidnBuffers {
            width: target_w,
            height: target_h,
            color_rgb: full_hdr_rgb,
            albedo_rgb: Some(full_albedo_rgb),
            normal_rgb: Some(full_normal_rgb),
        };

        if profile_on {
            prof_spps.sort_unstable();
            let spp_med = prof_spps.get(prof_spps.len() / 2).copied().unwrap_or(0);
            let spp_min = if prof_spp_min == u32::MAX { 0 } else { prof_spp_min };
            eprintln!(
                "CAPTURE_TILES w={} h={} tiles={} sky_only={} mixed={} opaque={} aa={} batches={} sky_calls={} aux_reads={} pt_reads={} spp_min={} spp_med={} spp_max={} avg_spp={:.1} coarse_ms={:.0} scene_prep_ms={:.0} gbuffer_ms={:.0} sky_ms={:.0} gb_submit_ms={:.0} aux_read_ms={:.0} pt_dispatch_ms={:.0} pt_read_ms={:.0} extract_ms={:.0} total_pre_oidn_ms={:.0}",
                target_w,
                target_h,
                tiles_completed,
                prof_sky_only_tiles,
                prof_mixed_tiles,
                prof_opaque_tiles,
                prof_aa_tiles,
                prof_batches,
                prof_sky_calls,
                prof_aux_reads,
                prof_pt_reads,
                spp_min,
                spp_med,
                prof_spp_max,
                if tiles_completed > 0 { spp_sum as f64 / f64::from(tiles_completed) } else { 0.0 },
                prof_coarse_ms,
                prof_scene_prep_ms,
                prof_gbuffer_ms,
                prof_sky_ms,
                prof_gbuffer_submit_ms,
                prof_aux_read_ms,
                prof_pt_dispatch_ms,
                prof_pt_read_ms,
                prof_extract_ms,
                started.elapsed().as_secs_f64() * 1000.0
            );
        }

        if opts.run_final_oidn {
            if band_denoise_complete {
                stats.oidn_ms = band_denoised_ms;
            } else {
                // Preserva pixels de céu puro (sem normal de geometria) intactos durante o denoise, evitando
                // que o OIDN borre bordas finas de nuvens, fiapos de cirros, estrelas e a Lua.
                let sky_backup: Vec<(usize, [f32; 3])> = if use_ai_denoise {
                    let normal_ref = oidn_buffers.normal_rgb.as_deref().unwrap_or(&[]);
                    oidn_buffers
                        .color_rgb
                        .chunks_exact(3)
                        .zip(normal_ref.chunks_exact(3))
                        .enumerate()
                        .filter_map(|(px, (col, nrm))| {
                            let len2 = nrm[0] * nrm[0] + nrm[1] * nrm[1] + nrm[2] * nrm[2];
                            if len2 < 1e-6 {
                                Some((px * 3, [col[0], col[1], col[2]]))
                            } else {
                                None
                            }
                        })
                        .collect()
                } else {
                    Vec::new()
                };
                let denoise_t0 = Instant::now();
                let mut denoise_ran = false;
                if use_ai_denoise {
                    let oidn_started = Instant::now();
                    let ok = OidnSession::open(Some(render_post::oidn::oidn_burst_threads_here()))
                        .ok()
                        .is_some_and(|mut session| session.denoise_hdr(&mut oidn_buffers).is_ok());
                    if ok {
                        denoise_ran = true;
                        stats.oidn_ms = Some(oidn_started.elapsed().as_secs_f64() * 1000.0);
                    } else if render_post::denoise_simples::denoise_guided_hdr(&mut oidn_buffers) {
                        // Reserva: o OIDN não carregou ou falhou; a imagem não sai crua.
                        denoise_ran = true;
                        stats.oidn_ms = None;
                    }
                }
                if denoise_ran {
                    self.perfil.registrar("reducao_ruido", denoise_t0.elapsed().as_secs_f64() * 1000.0);
                }
                for &(idx, rgb) in &sky_backup {
                    oidn_buffers.color_rgb[idx] = rgb[0];
                    oidn_buffers.color_rgb[idx + 1] = rgb[1];
                    oidn_buffers.color_rgb[idx + 2] = rgb[2];
                }
            }
            let tm_t0 = Instant::now();
            let pixels_res = self.tonemap_hdr_rgb32_lightweight(target_w, target_h, &oidn_buffers.color_rgb, settings, frozen_ev, awb_bytes.as_ref());
            self.perfil.registrar("pos_processamento", tm_t0.elapsed().as_secs_f64() * 1000.0);
            let pixels = pixels_res?;
            if profile_on {
                let prof_oidn_ms = stats.oidn_ms.unwrap_or(0.0);
                let prof_tonemap_ms = tm_t0.elapsed().as_secs_f64() * 1000.0;
                let total_ms = started.elapsed().as_secs_f64() * 1000.0;
                eprintln!(
                    "CAPTURE_PROFILE w={} h={} tiles={} aa_tiles={} batches={} sky_calls={} aux_reads={} pt_reads={} avg_spp={:.1} frozen_ev={:?} prev_ev={:?} pre_exp_stops={:.2} pre_exp={:.2} awb={} total_ms={:.0} coarse_prep_ms={:.0} scene_prep_ms={:.0} gbuffer_ms={:.0} sky_clouds_ms={:.0} gb_submit_ms={:.0} aux_read_ms={:.0} pt_dispatch_ms={:.0} pt_readback_ms={:.0} extract_ms={:.0} oidn_ms={:.0} tonemap_ms={:.0}",
                    target_w, target_h, tiles_completed, prof_aa_tiles, prof_batches, prof_sky_calls, prof_aux_reads, prof_pt_reads,
                    if tiles_completed > 0 { spp_sum as f64 / f64::from(tiles_completed) } else { 0.0 },
                    frozen_ev, self.preview_exposure_ev, self.last_pre_exp_stops, self.last_pre_exp_stops.exp2(), self.awb_has_result,
                    total_ms, prof_coarse_ms, prof_scene_prep_ms, prof_gbuffer_ms, prof_sky_ms, prof_gbuffer_submit_ms,
                    prof_aux_read_ms, prof_pt_dispatch_ms, prof_pt_read_ms, prof_extract_ms, prof_oidn_ms, prof_tonemap_ms
                );
            }
            stats.cpu_ms = started.elapsed().as_secs_f64() * 1000.0;
            return Ok(crate::captura_blocos::TiledCaptureResult {
                frame: Frame {
                    width: target_w,
                    height: target_h,
                    pixels,
                    stats,
                },
                pending_oidn: None,
            });
        }

        stats.cpu_ms = started.elapsed().as_secs_f64() * 1000.0;
        let preview_pixels = crate::captura_blocos::upscale_rgba8_bilinear(&live_canvas, preview_w, preview_h, target_w, target_h);
        Ok(crate::captura_blocos::TiledCaptureResult {
            frame: Frame {
                width: target_w,
                height: target_h,
                pixels: preview_pixels,
                stats: stats.clone(),
            },
            pending_oidn: Some(crate::captura_blocos::PendingTiledOidn {
                width: target_w,
                height: target_h,
                buffers: oidn_buffers,
                frozen_ev,
                awb_bytes,
                stats_base: stats,
                already_denoised: band_denoise_complete,
                denoised_ms: band_denoised_ms,
            }),
        })
    }

    /// Aplica Intel OIDN em runtime sobre `targets.hdr` usando `gbuffer.albedo` e `gbuffer.normalRough`
    /// como guias. Recua silenciosamente (`Ok(false)`) quando a biblioteca opcional não está presente.
    pub fn apply_ai_denoise_hdr(&mut self) -> Result<bool, FrameError> {
        if !render_post::oidn::is_oidn_available() {
            return Ok(false);
        }
        let raw = self.read_oidn_raw_buffers(false)?;
        let Some(packed) = Self::run_oidn_on_raw_buffers(&raw) else {
            return Ok(false);
        };
        let w = self.width;
        let h = self.height;
        self.gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.targets.hdr.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &packed,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(w * 8),
                rows_per_image: Some(h),
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        Ok(true)
    }

    /// Pós-passe de captura still com Intel OIDN: executa na imagem **acumulada** quando instalado
    /// e habilitado, re-tonemapeando o HDR limpo para LDR RGBA8 pela cadeia completa de pós.
    pub fn finalize_still_with_ai_denoise(&mut self, settings: &RenderSettings, frozen_ev: Option<f32>) -> Result<Option<Vec<u8>>, FrameError> {
        let pt_ready = self.still_last_pt_ready;
        if !settings.quality.ai_denoise_enabled() || !render_post::oidn::is_oidn_available() {
            self.clear_still_hdr_accum();
            return Ok(None);
        }
        if !pt_ready && !self.resolve_still_hdr_accum()? {
            return Ok(None);
        }
        let raw = self.read_oidn_raw_buffers(false)?;
        let Some(packed) = Self::run_oidn_on_raw_buffers(&raw) else {
            return Ok(None);
        };
        self.tonemap_denoised_hdr_to_ldr_with_chain(&packed, settings, frozen_ev, None, pt_ready)
            .map(Some)
    }
}

/// `run_frame(scene, camera, settings) -> frame` sobre um grafo já criado.
///
/// O grafo carrega o device e o cache de malhas; criá-lo por frame desperdiçaria o `GpuContext`.
pub fn run_frame(graph: &mut FrameGraph, scene: &SceneSnapshot, camera: &Camera, settings: &RenderSettings) -> Result<Frame, FrameError> {
    graph.run_frame(scene, camera, settings)
}

/// Força do ambiente hemisférico (constante da F1, mantida na F2.5; o AO multiplica o termo difuso).
// Multiplicador base de luz ambiente antes da escala do interior (W66 / DDGI).
const AMBIENT_STRENGTH: f32 = 0.35;

/// `true` se o bloco (região válida `tile.width × tile.height` de um G-buffer `stride × stride`) tem
/// descontinuidade de albedo ou de normal entre pixels vizinhos: aresta de geometria, de material ou céu.
fn tile_has_edges(tile: render_raster::pathtrace_tile::BlocoCaptura, stride: u32, albedo: &[f32], normal: &[f32]) -> bool {
    let at = |x: u32, y: u32| ((y * stride + x) * 3) as usize;
    for y in 0..tile.height {
        for x in 0..tile.width {
            let a = at(x, y);
            for (nx, ny) in [(x + 1, y), (x, y + 1)] {
                if nx >= tile.width || ny >= tile.height {
                    continue;
                }
                let b = at(nx, ny);
                let d_alb = (albedo[a] - albedo[b]).abs() + (albedo[a + 1] - albedo[b + 1]).abs() + (albedo[a + 2] - albedo[b + 2]).abs();
                let dot = normal[a] * normal[b] + normal[a + 1] * normal[b + 1] + normal[a + 2] * normal[b + 2];
                let sky_a = normal[a] == 0.0 && normal[a + 1] == 0.0 && normal[a + 2] == 0.0;
                let sky_b = normal[b] == 0.0 && normal[b + 1] == 0.0 && normal[b + 2] == 0.0;
                if d_alb > 0.12 || dot < 0.92 || sky_a != sky_b {
                    return true;
                }
            }
        }
    }
    false
}

/// Sequência de Halton (base `base`) no índice `i >= 1`, em `[0, 1)`.
fn halton(mut i: u32, base: u32) -> f32 {
    let (mut f, mut r) = (1.0_f32, 0.0_f32);
    while i > 0 {
        f /= base as f32;
        r += f * (i % base) as f32;
        i /= base;
    }
    r
}

/// `true` se este quadro mostra a névoa da cena: a captura sempre; a prévia, só com "Névoa na prévia" ligada.
fn fog_in_frame(still: bool, settings: &RenderSettings) -> bool {
    still || settings.quality.preview_fog_enabled()
}

/// Descrição da névoa de um quadro de captura traçado, para marchá-la uma vez na imagem inteira.
struct CaptureFog {
    uniform: render_raster::volumetric::VolumetricUniform,
    shadow_frame: ShadowFrame,
    shadow_params: ShadowParams,
}

/// Deslocamento subpixel do lote `batch` (Halton 2,3 centrado em 0) em unidades NDC da imagem inteira.
fn tile_aa_jitter_ndc(batch: u32, full_w: u32, full_h: u32) -> [f32; 2] {
    let jx = halton(batch + 1, 2) - 0.5;
    let jy = halton(batch + 1, 3) - 0.5;
    [jx * 2.0 / full_w.max(1) as f32, jy * 2.0 / full_h.max(1) as f32]
}

/// Número de lotes subpixel distribuídos com peso igual na captura em blocos sem redutor de ruído.
const TILE_AA_UNIFORM_BATCHES: u32 = 16;

/// Amostras por lote para distribuir `max_spp` igualmente pelas 16 posições subpixel sem redutor de ruído.
fn tile_aa_no_denoise_batch_spp(max_spp: u32, samples_done: u32, fallback_batch: u32) -> u32 {
    let rem = max_spp.saturating_sub(samples_done);
    if rem == 0 {
        return fallback_batch;
    }
    let aa_spp = max_spp.div_ceil(TILE_AA_UNIFORM_BATCHES).clamp(4, 16);
    rem.clamp(1, aa_spp)
}

/// Indica se o lote atual precisa rasterizar o G-buffer com deslocamento subpixel próprio.
/// Evita congelar vários lotes finais em uma única posição subpixel de borda extrema.
fn tile_needs_gbuffer(cur_batch_idx: u32, needs_aa: bool, all_sky: bool) -> bool {
    cur_batch_idx == 0 || (needs_aa && !all_sky)
}

/// Ganho da visibilidade de céu de um interior fechado de dia enquanto o GI (DDGI) ainda não está pronto.
// spec: ficha item 3 (2026-12) — medido no sidecar real: com 2,5× o primeiro quadro fica em ~100 % do brilho
// final (antes 63 %) e a rampa até o GI pronto deixa de escurecer a sala.
const INTERIOR_NO_GI_SKY_GAIN: f32 = 2.5;

/// Visibilidade de céu efetiva do quadro: igual à da W66 com GI; maior só no interior de dia sem GI.
fn interior_sky_visibility_without_gi(sky_visibility: f32, interior_day: bool, gi_ready: bool) -> f32 {
    if interior_day && !gi_ready {
        (sky_visibility * INTERIOR_NO_GI_SKY_GAIN).min(1.0)
    } else {
        sky_visibility
    }
}

/// Alimenta o DDGI durante o dia em interiores com o resumo difuso Nishita (sem alterar o exterior).
/// Usa sempre a direção solar real (`real_sun_dir`) — nunca a da Lua em `sky.sun_direction` — e
/// aplica `pre_exp_scale` para evitar salto no crepúsculo sob lua cheia.
fn ddgi_sky_params(sky: &SkyParams, real_sun_dir: [f32; 3], pre_exp_scale: f32, settings: &RenderSettings, _daylight: f32, interior_day: bool) -> SkyParams {
    let mut out = *sky;
    let len = (real_sun_dir[0] * real_sun_dir[0] + real_sun_dir[1] * real_sun_dir[1] + real_sun_dir[2] * real_sun_dir[2]).sqrt();
    let sun_z = if len > 1e-6 { real_sun_dir[2] / len } else { 1.0 };
    let sun_elev_rad = sun_z.clamp(-1.0, 1.0).asin();
    let ddgi_day = solar::ramp(sun_elev_rad, -4.0, 4.0);
    if interior_day && ddgi_day > 0.0 && settings.sky_intensity() > 0.0 {
        let summary = render_atmosphere::nishita_cpu::nishita_diffuse_sky_summary(sun_elev_rad);
        // `ddgi_trace.wgsl` multiplica `ddgi_sky_miss` por `AMBIENT_STRENGTH` (0,35); sem o vazamento
        // através das paredes no multi-rebote, o céu difuso físico (1,0×) bate com o path tracer.
        let scale = (1.0 / AMBIENT_STRENGTH) * settings.sky_intensity() * pre_exp_scale * ddgi_day;
        for c in 0..3 {
            out.zenith[c] = out.zenith[c] * (1.0 - ddgi_day) + summary.zenith[c] * scale;
            out.horizon[c] = out.horizon[c] * (1.0 - ddgi_day) + summary.horizon[c] * scale;
            out.irradiance[c] = out.horizon[c] * 0.65 + out.zenith[c] * 0.35;
        }
    } else if !interior_day && ddgi_day > 0.0 && settings.sky_intensity() > 0.0 {
        let sunset_k = ((sun_z + 0.02) / 0.04).clamp(0.0, 1.0) * (1.0 - ((sun_z - 0.05) / 0.15).clamp(0.0, 1.0));
        let summary = render_atmosphere::nishita_cpu::nishita_diffuse_sky_summary(sun_elev_rad);
        let scale = (1.0 / AMBIENT_STRENGTH) * settings.sky_intensity() * pre_exp_scale;
        let day_sky_k = if settings.atmosphere.clouds.is_layered() {
            let clean = ((1.2 - settings.atmosphere.clouds.haze_amount() as f32) / 0.95).clamp(0.0, 1.0);
            ddgi_day * (1.0 - sunset_k) * (0.65 + 0.35 * clean)
        } else {
            0.0
        };
        let boost = (settings.atmosphere.clouds.sky_boost_amount() as f32).clamp(0.0, 1.0) * day_sky_k;
        let day_z = [1.0 - 0.04 * day_sky_k, 1.0 + 0.04 * day_sky_k, 1.0 + 0.12 * day_sky_k + 0.08 * boost];
        let day_h = [1.0 - 0.06 * day_sky_k, 1.0 + 0.03 * day_sky_k, 1.0 + 0.14 * day_sky_k + 0.08 * boost];
        let warm_z = [1.0 + 0.04 * sunset_k, 1.0 - 0.08 * sunset_k, 1.0 - 0.22 * sunset_k];
        let warm_h = [1.0 - 0.02 * sunset_k, 1.0 - 0.16 * sunset_k, 1.0 - 0.34 * sunset_k];
        let mix_k = ddgi_day.max(sunset_k);
        for c in 0..3 {
            out.zenith[c] = out.zenith[c] * (1.0 - mix_k) + summary.zenith[c] * scale * warm_z[c] * day_z[c] * mix_k;
            out.horizon[c] = out.horizon[c] * (1.0 - mix_k) + summary.horizon[c] * scale * warm_h[c] * day_h[c] * mix_k;
            out.irradiance[c] = out.horizon[c] * 0.65 + out.zenith[c] * 0.35;
        }
    }
    out
}

/// Limite superior aberto de radiância para o volume DDGI em cenas noturnas pré-expostas.
fn ddgi_night_max_radiance(pre_exp_stops: f32, sky_visibility: f32) -> f32 {
    let interior_k = (1.0 - sky_visibility.clamp(0.0, 1.0)).clamp(0.0, 1.0);
    let cap = 20.0 + interior_k * 24.0;
    (DDGI_MAX_RADIANCE * (1.0 + 0.22 * pre_exp_stops.max(0.0) * (0.4 + 1.4 * interior_k))).clamp(DDGI_MAX_RADIANCE, cap)
}

#[allow(clippy::too_many_arguments)]
fn pt_state_hash(
    vp: &Mat4,
    scene_hash: &SceneHash,
    scene_rev: u64,
    sky: &SkyParams,
    ground_color: [f32; 3],
    ground_rough: f32,
    shadows_enabled: bool,
    gi_intensity: f32,
    sky_vis: f32,
    daylight: f32,
    artificial_scale: f32,
    lamp_brightness: f32,
) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |w: u32| {
        for b in w.to_le_bytes() {
            h = (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    for col in mat4_to_uniform(vp) {
        for c in col {
            mix(c.to_bits());
        }
    }
    for b in scene_hash.value.as_bytes() {
        mix(u32::from(*b));
    }
    mix(scene_rev as u32);
    mix((scene_rev >> 32) as u32);
    for v in sky
        .sun_direction
        .iter()
        .chain(sky.sun_color.iter())
        .chain(sky.zenith.iter())
        .chain(sky.horizon.iter())
        .chain(ground_color.iter())
    {
        mix(v.to_bits());
    }
    mix(ground_rough.to_bits());
    mix(u32::from(shadows_enabled));
    mix(gi_intensity.to_bits());
    mix(sky_vis.to_bits());
    mix(daylight.to_bits());
    mix(artificial_scale.to_bits());
    mix(lamp_brightness.to_bits());
    h
}
/// Cosseno do passo mínimo angular do sol (5°) para atualizar o pré-filtro do IBL durante arraste.
// fonte: ficha W31 (2026-11-25) — evita refazer 7 mips do pré-filtro em todo quadro de slider.
const IBL_PREVIEW_MIN_COS: f32 = 0.996_194_7;

fn padded_bytes_per_row(width: u32) -> u32 {
    let bytes = width * 4;
    let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    bytes.div_ceil(align) * align
}

/// Bytes de uma cópia `width × height` RGBA8 com o preenchimento de linha do `wgpu`.
fn readback_bytes(width: u32, height: u32) -> u64 {
    u64::from(padded_bytes_per_row(width)) * u64::from(height)
}

fn create_readback(device: &wgpu::Device, width: u32, height: u32) -> wgpu::Buffer {
    let padded = padded_bytes_per_row(width);
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("hestia.readback"),
        size: u64::from(padded) * u64::from(height),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    })
}

fn create_readback_sized(device: &wgpu::Device, size: u64, label: &str) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    })
}

/// Anexo de cor do GBuffer: limpa com zero (albedo: preto) e guarda.
fn clear_attachment(view: &wgpu::TextureView) -> wgpu::RenderPassColorAttachment<'_> {
    wgpu::RenderPassColorAttachment {
        view,
        depth_slice: None,
        resolve_target: None,
        ops: wgpu::Operations {
            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
            store: wgpu::StoreOp::Store,
        },
    }
}

/// Origem/destino da cópia da profundidade (aspecto `DepthOnly`, mip 0) do passe do chão (F2.8).
fn depth_copy(texture: &wgpu::Texture) -> wgpu::TexelCopyTextureInfo<'_> {
    wgpu::TexelCopyTextureInfo {
        texture,
        mip_level: 0,
        origin: wgpu::Origin3d::ZERO,
        aspect: wgpu::TextureAspect::DepthOnly,
    }
}

/// Anexo de cor do GBuffer que preserva o conteúdo do passe anterior (passe do chão, F2.8).
fn load_attachment(view: &wgpu::TextureView) -> wgpu::RenderPassColorAttachment<'_> {
    wgpu::RenderPassColorAttachment {
        view,
        depth_slice: None,
        resolve_target: None,
        ops: wgpu::Operations {
            load: wgpu::LoadOp::Load,
            store: wgpu::StoreOp::Store,
        },
    }
}

fn zero_uniforms(width: u32, height: u32) -> FrameUniforms {
    FrameUniforms {
        view_proj: [[0.0; 4]; 4],
        inv_view_proj: [[0.0; 4]; 4],
        camera_pos: [0.0; 4],
        sun_dir: [0.0, 0.0, 1.0, 0.0],
        sun_color: [1.0, 1.0, 1.0, 1.0],
        sky_zenith: [0.2, 0.4, 0.8, 1.0],
        sky_horizon: [0.7, 0.8, 0.9, 1.0],
        depth_ab: [-1.0, -1.0, 0.0, 0.0],
        lighting: [AMBIENT_STRENGTH, 0.0, 0.0, 0.0],
        screen: [width as f32, height as f32, 1.0 / width as f32, 1.0 / height as f32],
        prev_view_proj: [[0.0; 4]; 4],
        jitter: [0.0; 4],
    }
}

/// União de dois AABBs `[min xyz, max xyz]` (base do volume de profundidade da luz).
fn union_bounds(a: [f32; 6], b: [f32; 6]) -> [f32; 6] {
    [a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2]), a[3].max(b[3]), a[4].max(b[4]), a[5].max(b[5])]
}

/// AA temporal ligado: preset `medium`, `high` ou `ultra` (ou prévia equivalente) e `temporalAA`.
fn taa_enabled(settings: &RenderSettings, plan: &QualityPlan) -> bool {
    settings.quality.temporal_aa && matches!(plan.tier, Tier::Medium | Tier::High | Tier::Ultra)
}

/// Eleva o `QualityPlan` da prévia conforme o estágio atual do refino em repouso (G-repouso).
///
/// Nunca reduz o plano configurado pelo usuário e preserva `settings.shadows.enabled`.
#[must_use]
pub(crate) fn plan_para_repouso(settings: &RenderSettings, base: QualityPlan, repouso: &PlanoRepouso) -> QualityPlan {
    let mut plan = if repouso.use_capture_plan {
        let capture = QualityPlan::for_capture(settings);
        if capture.tier >= base.tier {
            capture
        } else {
            base
        }
    } else if let Some(target_tier) = repouso.tier_override {
        if target_tier > base.tier {
            QualityPlan::for_settings_tier(settings, target_tier)
        } else {
            base
        }
    } else {
        base
    };
    if let Some(ao_tier) = repouso.ao_boost_tier {
        plan.ao = QualityPlan::for_tier(ao_tier).ao;
    }
    if repouso.use_capture_plan {
        // Refino progressivo: mantém cascatas com resolução limitada ao orçamento da máquina,
        // PCSS reduzido (4+8/8+8) compensado pelo TAA, 1 raio RT/quadro amortizado, texturas da prévia
        // e AO High (ou Medium sob pressão) para manter <= 16 ms sem realocar recursos na retomada.
        if repouso.pcss_blocker_min > 0 && plan.shadow.cascades > 0 {
            plan.shadow.pcss_blocker_taps = repouso.pcss_blocker_min;
            plan.shadow.pcss_filter_taps = repouso.pcss_filter_min;
        }
        if let Some(max_res) = repouso.sombras_res_max {
            if plan.shadow.cascades > 0 {
                plan.shadow.resolution = plan.shadow.resolution.min(max_res);
            }
        }
        plan.rt_shadow_samples = plan.rt_shadow_samples.min(1);
        plan.ao = if repouso.economia_refino >= 2 {
            QualityPlan::for_tier(Tier::Draft).ao
        } else if repouso.economia_refino >= 1 {
            QualityPlan::for_tier(Tier::Medium).ao
        } else {
            QualityPlan::for_tier(Tier::High).ao
        };
        plan.texture_max_side = base.texture_max_side;
    } else {
        if repouso.pcss_blocker_min > 0 && plan.shadow.cascades > 0 {
            plan.shadow.pcss_blocker_taps = plan.shadow.pcss_blocker_taps.max(repouso.pcss_blocker_min);
            plan.shadow.pcss_filter_taps = plan.shadow.pcss_filter_taps.max(repouso.pcss_filter_min);
        }
        // Estágios intermediários (`ResolucaoCheia`/`RefinoAlto`): preserva a resolução de
        // cascatas (ou limita ao teto do orçamento) e o teto de texturas da prévia.
        if plan.shadow.cascades > 0 && base.shadow.cascades > 0 {
            let max_res = repouso.sombras_res_max.unwrap_or(base.shadow.resolution);
            plan.shadow.resolution = plan.shadow.resolution.min(max_res.max(base.shadow.resolution));
        }
        plan.rt_shadow_samples = plan.rt_shadow_samples.min(1);
        plan.texture_max_side = base.texture_max_side;
    }
    plan
}

/// Desloca a view-projection em NDC: `x_clip += jx·w_clip` (linha 0 += jx·linha 3), ou seja, o NDC
/// da projeção anda exatamente `jx`. Matriz em coluna-major, como `Mat4`.
fn apply_jitter(matrix: &Mat4, jitter: [f32; 2]) -> Mat4 {
    let mut out = matrix.0;
    for column in 0..4 {
        out[column * 4] += jitter[0] * matrix.0[column * 4 + 3];
        out[column * 4 + 1] += jitter[1] * matrix.0[column * 4 + 3];
    }
    Mat4(out)
}

fn distance(a: Vec3, b: Vec3) -> f32 {
    ((a.x - b.x).powi(2) + (a.y - b.y).powi(2) + (a.z - b.z).powi(2)).sqrt()
}

fn mat4_to_uniform(matrix: &render_core::Mat4) -> [[f32; 4]; 4] {
    [
        [matrix.0[0], matrix.0[1], matrix.0[2], matrix.0[3]],
        [matrix.0[4], matrix.0[5], matrix.0[6], matrix.0[7]],
        [matrix.0[8], matrix.0[9], matrix.0[10], matrix.0[11]],
        [matrix.0[12], matrix.0[13], matrix.0[14], matrix.0[15]],
    ]
}

/// Cena sintética mínima para compilar todos os pipelines da captura (um triângulo opaco e um fino
/// translúcido, sem texturas nem vegetação) sem subir a cena real na GPU de aquecimento.
#[cfg(feature = "native")]
fn cena_minima_aquecimento() -> (SceneSnapshot, Camera) {
    use render_core::scene::{AlphaMode, SceneEntity, SceneMaterial, SceneMesh};
    let mut opaco_mat = SceneMaterial::renderer_default();
    opaco_mat.id = "warm_opaque".to_owned();
    opaco_mat.color = "#888888".to_owned();
    opaco_mat.gloss = 0.2;

    let mut vidro_mat = SceneMaterial::renderer_default();
    vidro_mat.id = "warm_glass".to_owned();
    vidro_mat.color = "#d8eefc".to_owned();
    vidro_mat.opacity = 0.25;
    vidro_mat.gloss = 0.98;
    vidro_mat.alpha_mode = AlphaMode::Blend;
    vidro_mat.double_sided = true;
    vidro_mat.ior = Some(1.5);

    let opaco_mesh = SceneMesh {
        hash: "blake3:warm_opaque_tri".to_owned(),
        positions: vec![-1.0, 2.0, 0.0, 1.0, 2.0, 0.0, 0.0, 2.0, 2.0],
        normals: vec![0.0, -1.0, 0.0, 0.0, -1.0, 0.0, 0.0, -1.0, 0.0],
        uvs: vec![0.0, 0.0, 1.0, 0.0, 0.5, 1.0],
        indices: vec![0, 1, 2],
        ..Default::default()
    };

    let vidro_mesh = SceneMesh {
        hash: "blake3:warm_glass_tri".to_owned(),
        positions: vec![-0.4, 1.0, 0.3, 0.4, 1.0, 0.3, 0.0, 1.0, 1.3],
        normals: vec![0.0, -1.0, 0.0, 0.0, -1.0, 0.0, 0.0, -1.0, 0.0],
        uvs: vec![0.0, 0.0, 1.0, 0.0, 0.5, 1.0],
        indices: vec![0, 1, 2],
        ..Default::default()
    };

    let mut e_opaco = SceneEntity::new("warm_e_opaque", "wall");
    e_opaco.mesh = Some(opaco_mesh);
    e_opaco.material_ids = vec![opaco_mat.id.clone()];

    let mut e_vidro = SceneEntity::new("warm_e_glass", "window");
    e_vidro.mesh = Some(vidro_mesh);
    e_vidro.material_ids = vec![vidro_mat.id.clone()];

    let camera = Camera {
        projection: render_core::camera::Projection::Perspective,
        position: Vec3::new(0.0, -2.0, 1.0),
        target: Vec3::new(0.0, 2.0, 1.0),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y: 0.9,
        ortho_height: 0.0,
        near: 0.1,
        far: 100.0,
    };

    let scene = SceneSnapshot {
        contract: "render-scene/1.3".to_owned(),
        project_id: "warm".to_owned(),
        project_name: "warm".to_owned(),
        revision: 1,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities: vec![e_opaco, e_vidro],
        materials: vec![opaco_mat, vidro_mat],
        textures: Vec::new(),
        lights: Vec::new(),
        camera,
        terrain: Default::default(),
        visibility: Default::default(),
        overrides: Default::default(),
    };
    (scene, camera)
}

/// Endereço dos tipos usados pelo exemplo/teste que precisam só do formato de saída.
pub const FRAME_LDR_FORMAT: wgpu::TextureFormat = LDR_FORMAT;

/// Cor linear de um `#rrggbb` (reexport de conveniência para hosts que montam uniformes).
#[must_use]
pub fn linear_color(hex: &str) -> [f32; 3] {
    srgb_hex_to_linear(hex)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nevoa_na_previa_desligada_nao_tira_a_nevoa_da_captura() {
        let mut settings = RenderSettings::default();
        assert!(fog_in_frame(false, &settings) && fog_in_frame(true, &settings));
        settings.quality.preview_fog = Some(false);
        assert!(!fog_in_frame(false, &settings), "prévia poupa a placa");
        assert!(fog_in_frame(true, &settings), "captura segue a cena");
    }

    #[test]
    fn settling_do_frame_e_a_uniao_dos_trabalhos_pendentes() {
        // Nenhum trabalho pendente: a prévia pode parar.
        assert!(!frame_settling(false, false, 0));
        // Qualquer um dos três sinais segura a prévia.
        assert!(frame_settling(true, false, 0));
        assert!(frame_settling(false, true, 0));
        assert!(frame_settling(false, false, 1));
        // Os três juntos continuam sendo apenas `true`.
        assert!(frame_settling(true, true, 8));
        // O aquecimento só conta enquanto há quadros restantes.
        assert!(frame_settling(false, false, TAA_HALTON_SAMPLES));
        assert!(!frame_settling(false, false, 0));
        // O teto literal da ficha W32.
        assert_eq!(CAPTURE_CLOUD_PREP_MAX_FRAMES, 96);
        assert_eq!(EXPOSURE_SETTLE_EV, 0.05);
    }

    #[test]
    fn plano_para_repouso_escala_sem_ativar_sombras_desligadas() {
        use crate::repouso::{EstagioRepouso, RefinoConfig};
        let mut settings = RenderSettings::default();
        settings.shadows.enabled = false;
        let base = QualityPlan::for_preview(&settings);
        let cfg = RefinoConfig::default();
        let stage4 = PlanoRepouso::para_estado(EstagioRepouso::RefinoCaptura, 0, 0, &cfg);
        let escalated = plan_para_repouso(&settings, base, &stage4);
        assert_eq!(escalated.tier, Tier::Capture);
        assert_eq!(escalated.shadow.cascades, 0);
        assert!(escalated.rt_shadow_samples <= 1);
        assert_eq!(escalated.texture_max_side, base.texture_max_side);
        assert_eq!(escalated.ao, QualityPlan::for_tier(Tier::High).ao);

        let mut shadowed = RenderSettings::default();
        shadowed.shadows.enabled = true;
        let base_s = QualityPlan::for_preview(&shadowed);
        let stage4_e0 = PlanoRepouso::para_estado_com_economia(EstagioRepouso::RefinoCaptura, 0, 0, &cfg, 0);
        let plan_e0 = plan_para_repouso(&shadowed, base_s, &stage4_e0);
        assert_eq!(plan_e0.shadow.pcss_blocker_taps, 8);
        assert_eq!(plan_e0.shadow.pcss_filter_taps, 8);
        assert_eq!(plan_e0.ao, QualityPlan::for_tier(Tier::High).ao);

        let stage4_e1 = PlanoRepouso::para_estado_com_economia(EstagioRepouso::RefinoCaptura, 0, 0, &cfg, 1);
        let plan_e1 = plan_para_repouso(&shadowed, base_s, &stage4_e1);
        assert_eq!(plan_e1.shadow.pcss_blocker_taps, 4);
        assert_eq!(plan_e1.shadow.pcss_filter_taps, 8);
        assert_eq!(plan_e1.ao, QualityPlan::for_tier(Tier::Medium).ao);

        let stage4_e2 = PlanoRepouso::para_estado_com_economia(EstagioRepouso::RefinoCaptura, 0, 0, &cfg, 2);
        let plan_e2 = plan_para_repouso(&shadowed, base_s, &stage4_e2);
        assert_eq!(plan_e2.ao, QualityPlan::for_tier(Tier::Draft).ao);
    }

    #[test]
    fn ordem_do_grafo_e_identica_ao_json() {
        let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/render/render-frame-graph.json"));
        let json: serde_json::Value = serde_json::from_str(raw).expect("JSON válido");
        let passes: Vec<String> = json["passes"]
            .as_array()
            .expect("passes[]")
            .iter()
            .map(|pass| pass["id"].as_str().expect("id").to_owned())
            .collect();
        assert_eq!(passes, PASS_ORDER.to_vec(), "ordem de passes diverge do JSON");
        let staged: Vec<String> = ["scene", "post"]
            .iter()
            .flat_map(|stage| {
                json["stages"][stage]
                    .as_array()
                    .expect("stages")
                    .iter()
                    .map(|id| id.as_str().unwrap().to_owned())
            })
            .collect();
        assert_eq!(staged, passes, "stages.scene + stages.post ≠ passes[]");
    }

    #[test]
    fn no_op_da_f1_estao_declarados_na_ordem() {
        let declared = [
            "shadows-csm",
            "shadows-rt",
            "gi-trace",
            "gi-denoise",
            "alpha-pass",
            "dof",
            "motion-blur",
            "taa",
            "bloom-down",
            "bloom-up",
            "sharpen",
            "exposure",
        ];
        for id in declared {
            assert!(PASS_ORDER.contains(&id), "{id} sumiu do grafo");
        }
        assert_eq!(PASS_ORDER.len(), 18);
        assert_eq!(PASS_ORDER[17], "encode");
    }

    #[test]
    fn orcamento_de_nivel_limita_plano_da_previa() {
        let mut settings = RenderSettings::default();
        settings.shadows.enabled = true;
        settings.quality.shadows = render_core::settings::QualityLevel::High;
        let high_plan = QualityPlan::for_capture(&settings);
        let basico = render_core::niveis::orcamento(render_core::niveis::NivelQualidade::Basico);
        let capped = FrameGraph::aplicar_orcamento_no_plano_preview(high_plan, basico);
        assert_eq!(capped.shadow.resolution, 1_024);
        assert!(!basico.ssr);
        assert!(!basico.bloom);
        let alto = render_core::niveis::orcamento(render_core::niveis::NivelQualidade::Alto);
        let capped_alto = FrameGraph::aplicar_orcamento_no_plano_preview(high_plan, alto);
        assert_eq!(capped_alto.shadow.resolution, 2_048);
        assert!(alto.ssr && alto.bloom && alto.taa);
    }

    #[test]
    fn limite_de_exposicao_interior_tem_literais() {
        use render_core::settings::ExposureMode;
        // Dia (daylight 1) e noite (0): auto vai de 1 a 5 EV; interior limita em 3 e nunca aumenta a noite.
        assert_eq!(exposure_ev_limit_for(ExposureMode::Auto, 1.0), 5.0);
        assert_eq!(exposure_ev_limit_for(ExposureMode::Auto, 0.0), 1.0);
        assert_eq!(exposure_ev_limit_for(ExposureMode::Interior, 1.0), 3.0);
        assert_eq!(exposure_ev_limit_for(ExposureMode::Interior, 0.0), 1.0);
        assert_eq!(exposure_ev_limit_for(ExposureMode::Manual, 1.0), 5.0);
    }

    #[test]
    fn teto_do_ev_aplicado_no_interior_de_dia_tem_literais() {
        // W70: interior fechado de dia limita o EV aplicado a 4,5 stops; noite/exterior não têm teto.
        assert_eq!(exposure_ev_cap_for(true), 4.5);
        assert_eq!(exposure_ev_cap_for(false), 0.0);
        assert_eq!(INTERIOR_DAYLIGHT_MIN, 0.5);
        assert_eq!(render_post::params::EXPOSURE_INTERIOR_APPLIED_EV_LIMIT, 4.5);
        // O teto aplicado fica 1,5 stop acima do teto de compensação do modo interior (W52).
        assert_eq!(render_post::params::EXPOSURE_INTERIOR_EV_LIMIT, 3.0);
    }

    /// W65: o EV da captura é o do pedido (a prévia no clique); sem ele, o último EV da prévia do
    /// mesmo grafo. Manual não congela nada e valor inválido nunca vira EV congelado.
    #[test]
    fn ev_da_captura_vem_da_previa_e_manual_nao_congela() {
        use render_core::settings::ExposureMode;
        // Pedido explícito vence a prévia (literais só para provar a precedência).
        assert_eq!(capture_frozen_ev(ExposureMode::Auto, Some(1.75), Some(-1.5)), Some(1.75));
        // Sem pedido: o EV exibido pela prévia (adaptado) é o congelado.
        assert_eq!(capture_frozen_ev(ExposureMode::Auto, None, Some(-1.5)), Some(-1.5));
        // Interior também é auto: o viés/teto da W52 já estão no EV medido, não são reaplicados.
        assert_eq!(capture_frozen_ev(ExposureMode::Interior, None, Some(-2.25)), Some(-2.25));
        // Modo manual: nada a congelar; o uniform do tonemap leva o EV dos settings.
        assert_eq!(capture_frozen_ev(ExposureMode::Manual, Some(1.75), Some(-1.5)), None);
        // Sem prévia e sem pedido: a captura segue medindo a 1ª amostra (comportamento anterior).
        assert_eq!(capture_frozen_ev(ExposureMode::Auto, None, None), None);
        // NaN/infinito nunca entram no uniform do tonemap.
        assert_eq!(capture_frozen_ev(ExposureMode::Auto, Some(f32::NAN), Some(1.5)), Some(1.5));
        assert_eq!(capture_frozen_ev(ExposureMode::Auto, Some(f32::INFINITY), None), None);
        // A amostra seguinte ao congelado não o substitui pelo EV medido do quadro.
        assert_eq!(next_capture_ev(Some(-1.34), Some(-1.09)), Some(-1.34));
        assert_eq!(next_capture_ev(None, Some(-1.09)), Some(-1.09));
        assert_eq!(next_capture_ev(Some(f32::NAN), None), None);
    }

    /// W65 (portão de energia): com o mesmo EV da prévia, a captura reproduz a tonelagem exibida.
    /// Sem ele, a 1ª amostra medida num quadro ainda não convergido fica fora dos ±3 %.
    ///
    /// Valores literais independentes (Python, fórmulas da spec, sem este código). Convenção do
    /// `exposureEv`: positivo escurece, então a prévia convergida num HDR de 0,18 fica em EV
    /// **−1,34** (só o `key_offset` de 1,34 stop clareando) ⇒ 0,75150566 em sRGB linear
    /// (191,63/255). A 1ª amostra mede um HDR 0,25 EV mais claro (0,21405728 = 0,18·2^0,25) ⇒ EV
    /// **−1,09** ⇒ 0,71001879 (181,05/255), **5,52 %** abaixo da prévia.
    #[test]
    fn captura_com_ev_da_previa_fica_a_tres_por_cento_da_previa() {
        use render_core::settings::{ExposureMode, RenderSettings};
        use render_post::exposure_cpu::{solve_mode, Histogram};
        use render_post::tonemap_cpu::{aces_hill, srgb_oetf};

        let settings = RenderSettings::default();
        assert!(settings.atmosphere.exposure.is_auto());
        assert_eq!(settings.atmosphere.exposure.target, 0.18);

        let preview = Histogram::from_pixels(&[[0.18; 3]; 64]);
        let first_sample = Histogram::from_pixels(&[[0.214_057_28; 3]; 64]);
        // `retention` não participa sem histórico (`previous = None`), como no still (`fresh = 1`).
        let preview_ev = solve_mode(&preview, 0.18, 0.0, None, 0.9, ExposureMode::Auto, 5.0).ev;
        let measured_ev = solve_mode(&first_sample, 0.18, 0.0, None, 0.9, ExposureMode::Auto, 5.0).ev;
        assert!((preview_ev + 1.34).abs() <= 1.0e-4, "EV da prévia: {preview_ev}");
        assert!((measured_ev + 1.09).abs() <= 1.0e-4, "EV da 1ª amostra: {measured_ev}");

        // Tonelagem que o tonemap entrega para o alvo 0,18 com cada EV (espelho ACES + OETF sRGB).
        let display = |ev: f32| {
            let exposure = render_post::ToneParams::from_settings(&settings).with_exposure_ev(ev).exposure;
            srgb_oetf(aces_hill([0.18 * exposure; 3], 2.0)[0])
        };
        let preview_lum = display(preview_ev);
        let measured_lum = display(measured_ev);
        assert!((preview_lum - 0.751_505_7).abs() <= 1.0e-5, "prévia: {preview_lum}");
        assert!((measured_lum - 0.710_018_8).abs() <= 1.0e-5, "1ª amostra: {measured_lum}");

        // O caminho antigo (medir a 1ª amostra) erra 5,52 %: fora do portão de ±3 %.
        let old_error = (measured_lum - preview_lum).abs() / preview_lum;
        assert!((old_error - 0.055_205).abs() <= 1.0e-4, "erro antigo: {old_error}");
        assert!(old_error > 0.03, "o defeito da ficha precisa aparecer no teste");

        // O caminho novo congela o EV da prévia: desvio exatamente zero.
        let frozen = capture_frozen_ev(ExposureMode::Auto, None, Some(preview_ev)).expect("auto congela o EV");
        let new_error = (display(frozen) - preview_lum).abs() / preview_lum;
        assert!(new_error <= 0.03, "captura a {:.2} % da prévia", new_error * 100.0);
        assert!(new_error <= 1.0e-7, "mesmo EV ⇒ mesma tonelagem (desvio {new_error})");
    }

    #[test]
    fn anel_de_leitura_nunca_publica_fora_de_ordem() {
        let mut ring = ReadbackRing::new(3);
        let a = ring.try_acquire().expect("buffer livre");
        let b = ring.try_acquire().expect("buffer livre");
        let c = ring.try_acquire().expect("buffer livre");
        assert_eq!((a.slot, a.seq), (0, 0), "primeiro quadro no slot 0, sequência 0");
        assert_eq!((b.slot, b.seq), (1, 1));
        assert_eq!((c.slot, c.seq), (2, 2));
        assert!(ring.try_acquire().is_none(), "três buffers ocupados");

        // O mais novo (seq 1) fica pronto antes do seq 0: publica 1 e descarta 0.
        assert!(ring.complete(b));
        assert!(ring.complete(a));
        let (first, dropped) = ring.take_latest_ready().expect("quadro pronto");
        assert_eq!(first.seq, 1, "publica o mais novo, nunca o 0 depois dele");
        assert_eq!(dropped, vec![a.slot], "o quadro velho do slot 0 é descartado");
        assert_eq!(ring.last_published(), Some(1));
        ring.release(first.slot);

        assert!(ring.complete(c));
        let (second, dropped) = ring.take_latest_ready().expect("próximo quadro");
        assert_eq!(second.seq, 2);
        assert!(dropped.is_empty());
        assert_eq!(ring.last_published(), Some(2), "sequência publicada só cresce");
    }

    #[test]
    fn anel_nunca_bloqueia_com_buffer_livre() {
        let mut ring = ReadbackRing::new(2);
        assert!(ring.try_acquire().is_some(), "slot 0 livre");
        assert!(ring.try_acquire().is_some(), "slot 1 livre");
        assert!(ring.try_acquire().is_none(), "só aqui o chamador pode esperar");
        assert!(ring.pending_oldest().is_some(), "espera o quadro em voo mais antigo");
        assert_eq!(ring.pending_oldest().map(|frame| frame.seq), Some(0));
        ring.release(1);
        assert!(ring.try_acquire().is_some(), "slot liberado volta sem espera");
    }

    #[test]
    fn anel_descarta_quadro_velho_quando_chega_um_mais_novo() {
        let mut ring = ReadbackRing::new(3);
        let old = ring.try_acquire().expect("buffer velho");
        let new = ring.try_acquire().expect("buffer novo");
        assert!(ring.complete(old));
        assert!(ring.complete(new));
        let (published, dropped) = ring.take_latest_ready().expect("pronto");
        assert_eq!(published.seq, 1, "o seq 1 vence o seq 0");
        assert_eq!(dropped, vec![old.slot]);
        assert_eq!(ring.dropped(), 1);
        assert_eq!(ring.last_published(), Some(1));
    }

    #[test]
    fn resize_preserva_geracoes_independentes_e_renova_as_de_tela() {
        let mut generations = ResourceGenerations::start();
        assert_eq!(
            generations,
            ResourceGenerations {
                screen: 1,
                atmosphere: 0,
                ibl: 1,
                exposure: 1
            },
            "criação: alvos/IBL/exposição prontos; a atmosfera nasce no primeiro quadro"
        );
        generations.note_atmosphere_recreated();
        assert_eq!(generations.atmosphere, 1, "primeira ligação da atmosfera");
        generations.note_screen_resize();
        assert_eq!(
            generations,
            ResourceGenerations {
                screen: 2,
                atmosphere: 1,
                ibl: 1,
                exposure: 1
            },
            "só a tela é recriada: atmosfera, IBL e exposição mantêm a geração"
        );
        generations.note_screen_resize();
        assert_eq!(generations.screen, 3);
        assert_eq!(generations.atmosphere, 1);
        assert_eq!(generations.ibl, 1);
        assert_eq!(generations.exposure, 1);
        generations.note_atmosphere_recreated();
        assert_eq!(generations.atmosphere, 2, "recriar a atmosfera é outro evento, não o resize");
        assert_eq!(generations.screen, 3);
    }
}

/// 0.2.9 — no céu em camadas com o sol baixo, o AWB deixa passar parte da dominante quente: a luz do
/// poente dourada nos interiores, em vez de neutralizada. Fora disso (meio-dia, céu de sempre) = 0.
fn awb_keep_cast(settings: &RenderSettings, sun: [f32; 3]) -> f32 {
    if !settings.atmosphere.clouds.is_layered() {
        return 0.0;
    }
    let ss = |a: f32, b: f32, x: f32| {
        let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    };
    let z = sun[2];
    0.30 * (1.0 - ss(0.04, 0.22, z)) * ss(-0.015, 0.025, z)
}

#[cfg(test)]
mod casa_vitrine_v3_tests {
    use super::*;
    use render_core::scene::{LightKind, SceneLight};

    #[test]
    fn noite_com_luminarias_nao_forca_cast_quente_nem_look_global() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.time_of_day = 22.0;
        let lamps = vec![SceneLight {
            id: "l1".to_owned(),
            kind: LightKind::Spot,
            position: Vec3::new(0.0, 0.0, 2.5),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ff9b42".to_owned(),
            intensity: 400.0,
            unit: "cd".to_owned(),
            inner_cone_deg: Some(28.0),
            outer_cone_deg: Some(84.0),
            range: Some(12.0),
            width: None,
            height: None,
            cast_shadow: true,
            ies: None,
            ies_profile: None,
            ies_data: None,
            visible_lamp: Some(true),
            lamp_radius: Some(0.04),
            diffuser_color: None,
        }];
        let fs = compute_frame_sky(&settings, &lamps);
        assert_eq!(awb_keep_cast(&settings, fs.atm_sky.sun_direction), 0.0);
        assert_eq!(fs.night_look_strength, 0.0);
        assert_eq!(fs.sunset_local_tonemap, 0.0);
        assert!(
            fs.auto_ev_bias < -0.5,
            "EV bias negativo com luminárias escurece evitando estouro: {}",
            fs.auto_ev_bias
        );
    }

    #[test]
    fn poente_ativa_contencao_de_estouro_e_lua_em_cena_com_luzes_fica_neutra() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.date = "2026-10-31".to_owned();
        settings.atmosphere.latitude = -23.55;
        settings.atmosphere.longitude = -46.63;
        settings.atmosphere.time_zone = -3;
        settings.atmosphere.time_of_day = 18.12;
        let fs_sunset = compute_frame_sky(&settings, &[]);
        assert!(fs_sunset.sunset_k > 0.1, "pôr do sol deve ativar sunset_k");
        assert!(
            fs_sunset.auto_ev_bias < 0.0,
            "EV bias negativo no poente para conter estouro: {}",
            fs_sunset.auto_ev_bias
        );
        assert!(fs_sunset.sunset_local_tonemap > 0.0, "compressão local preservando sombra da casa");

        // Lua alta: tom neutro no IBL/sol lunar para não azular fachadas brancas.
        let mut night = RenderSettings::default();
        night.atmosphere.date = "2026-06-30".to_owned();
        night.atmosphere.latitude = -23.55;
        night.atmosphere.longitude = -46.63;
        night.atmosphere.time_zone = -3;
        night.atmosphere.time_of_day = 5.5;
        let fs_night = compute_frame_sky(&night, &[]);
        assert!(fs_night.light_sky.zenith[2] > 0.0, "lua alta deve gerar radiância lunar");
        let ratio_br = fs_night.light_sky.zenith[2] / fs_night.light_sky.zenith[0].max(1e-12);
        assert!(ratio_br < 1.25, "zenith lunar não pode puxar forte para o azul: {ratio_br}");
    }
}

#[cfg(test)]
mod casa_vitrine_v4_tests {
    use super::*;
    use render_core::scene::{LightKind, SceneLight};

    fn night_lamp() -> SceneLight {
        SceneLight {
            id: "l_test".to_owned(),
            kind: LightKind::Spot,
            position: Vec3::new(0.0, 0.0, 2.5),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffae59".to_owned(),
            intensity: 280.0,
            unit: "cd".to_owned(),
            inner_cone_deg: Some(30.0),
            outer_cone_deg: Some(88.0),
            range: Some(10.0),
            width: None,
            height: None,
            cast_shadow: true,
            ies: None,
            ies_profile: None,
            ies_data: None,
            visible_lamp: Some(true),
            lamp_radius: Some(0.04),
            diffuser_color: Some("#ffae59".to_owned()),
        }
    }

    #[test]
    fn noite_pre_expoe_e_limita_ev_e_sky_display_com_e_sem_luminarias() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.date = "2026-06-30".to_owned();
        settings.atmosphere.latitude = -23.55;
        settings.atmosphere.longitude = -46.63;
        settings.atmosphere.time_zone = -3;
        settings.atmosphere.time_of_day = 5.5;

        let with_lamps = compute_frame_sky(&settings, &[night_lamp()]);
        let sky_only = compute_frame_sky(&settings, &[]);
        assert!(with_lamps.pre_exp_scale > 1.0, "cena noturna pré-exposta");
        assert!(with_lamps.pre_exp_stops > 0.0);
        assert_eq!(with_lamps.sky_display_pre_exp, with_lamps.pre_exp_scale);
        assert_eq!(sky_only.sky_display_pre_exp, sky_only.pre_exp_scale);
        assert!(
            (with_lamps.sky_display_pre_exp / with_lamps.pre_exp_scale - sky_only.sky_display_pre_exp / sky_only.pre_exp_scale).abs() < 1e-6,
            "céu noturno deve ser invariante à presença de luminárias"
        );
        assert!(
            with_lamps.auto_ev_bias < sky_only.auto_ev_bias,
            "luminárias pedem EV bias mais contido que cena só sob a lua"
        );
        assert!(with_lamps.night_ev_cap.is_some_and(|c| (1.6..=2.4 + 1e-4).contains(&c)));
        assert!(sky_only.night_ev_cap.is_some_and(|c| (1.6..=2.4 + 1e-4).contains(&c)));
    }

    #[test]
    fn crepusculo_e_noite_monotonicos_sem_vale_escuro() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.latitude = -23.55;
        settings.atmosphere.longitude = -46.63;
        settings.atmosphere.time_zone = -3;
        let lamps = [night_lamp()];
        let lum = |fs: &FrameSkyState| 0.2126 * fs.light_sky.irradiance[0] + 0.7152 * fs.light_sky.irradiance[1] + 0.0722 * fs.light_sky.irradiance[2];

        // Anoitecer (2026-01-03 18.0h..21.0h): irradiância só cai (sem vale escuro antes da noite).
        settings.atmosphere.date = "2026-01-03".to_owned();
        let mut prev: Option<(f64, f32)> = None;
        let mut l_twi = 0.0_f32;
        let mut l_night = 0.0_f32;
        for step in 0..=60 {
            let h = 18.0 + step as f64 * 0.05;
            settings.atmosphere.time_of_day = h;
            let cur = lum(&compute_frame_sky(&settings, &lamps));
            if (h - 19.2).abs() < 0.03 {
                l_twi = cur;
            }
            if (h - 20.5).abs() < 0.03 {
                l_night = cur;
            }
            if let Some((ph, p)) = prev {
                assert!(cur <= p + 0.015, "subida indevida no anoitecer entre {ph:.2}h e {h:.2}h: {p:.4} -> {cur:.4}");
            }
            prev = Some((h, cur));
        }
        assert!(l_night < l_twi, "noite ({l_night:.4}) deve ser mais escura que crepúsculo ({l_twi:.4})");

        // Amanhecer (2026-01-04 4.2h..6.3h): irradiância só sobe.
        settings.atmosphere.date = "2026-01-04".to_owned();
        prev = None;
        for step in 0..=42 {
            let h = 4.2 + step as f64 * 0.05;
            settings.atmosphere.time_of_day = h;
            let cur = lum(&compute_frame_sky(&settings, &lamps));
            if let Some((ph, p)) = prev {
                assert!(cur + 0.015 >= p, "queda indevida no amanhecer entre {ph:.2}h e {h:.2}h: {p:.4} -> {cur:.4}");
            }
            prev = Some((h, cur));
        }
    }

    #[test]
    fn noite_sem_duplo_boost_nas_luminarias_e_ceu_independe_de_luzes() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.date = "2026-01-04".to_owned();
        settings.atmosphere.latitude = -23.55;
        settings.atmosphere.longitude = -46.63;
        settings.atmosphere.time_zone = -3;
        settings.atmosphere.time_of_day = 0.5;
        let with_lamps = compute_frame_sky(&settings, &[night_lamp()]);
        let sky_only = compute_frame_sky(&settings, &[]);
        assert!(with_lamps.pre_exp_scale > 100.0);
        assert_eq!(
            with_lamps.light_night_boost, 0.0,
            "à noite pre_exp_scale já eleva as luminárias — não pode empilhar light_night_boost"
        );
        for c in 0..3 {
            let z_on = with_lamps.light_sky.zenith[c] / with_lamps.pre_exp_scale;
            let z_off = sky_only.light_sky.zenith[c] / sky_only.pre_exp_scale;
            assert!(
                (z_on - z_off).abs() <= z_on.abs().max(1e-9) * 1e-4,
                "irradiância do céu noturno variou ao ligar luminárias (canal {c}): {z_on} vs {z_off}"
            );
        }
    }

    #[test]
    fn transicao_crepuscular_sem_salto_no_por_do_sol() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.date = "2026-03-21".to_owned();
        settings.atmosphere.latitude = -23.55;
        settings.atmosphere.longitude = -46.63;
        settings.atmosphere.time_zone = -3;
        let lamps = [night_lamp()];
        let mut prev: Option<(f64, FrameSkyState)> = None;
        for step in 0..=50 {
            let h = 17.5 + f64::from(step) * 0.05;
            settings.atmosphere.time_of_day = h;
            let cur = compute_frame_sky(&settings, &lamps);
            if let Some((ph, p)) = prev {
                assert!(
                    (cur.daylight - p.daylight).abs() < 0.15,
                    "salto de daylight entre {ph:.2}h e {h:.2}h: {} -> {}",
                    p.daylight,
                    cur.daylight
                );
                assert!(
                    (cur.auto_ev_bias - p.auto_ev_bias).abs() < 0.25,
                    "salto de auto_ev_bias entre {ph:.2}h e {h:.2}h: {} -> {}",
                    p.auto_ev_bias,
                    cur.auto_ev_bias
                );
                let p_irr = 0.2126 * p.light_sky.irradiance[0] + 0.7152 * p.light_sky.irradiance[1] + 0.0722 * p.light_sky.irradiance[2];
                let c_irr = 0.2126 * cur.light_sky.irradiance[0] + 0.7152 * cur.light_sky.irradiance[1] + 0.0722 * cur.light_sky.irradiance[2];
                if p_irr > 0.20 {
                    assert!(c_irr >= p_irr * 0.5, "queda > 50% na irradiância entre {ph:.2}h e {h:.2}h: {p_irr} -> {c_irr}");
                }
                assert!(
                    p_irr - c_irr < 0.35,
                    "salto absoluto excessivo na irradiância entre {ph:.2}h e {h:.2}h: {p_irr} -> {c_irr}"
                );
            }
            prev = Some((h, cur));
        }

        // Lua cheia (2026-01-03 pôr do sol e 2026-01-04 nascer do sol): `ddgi_sky_params` não pode
        // usar a elevação da Lua nem saltar no crepúsculo.
        for (date, h_start, h_end) in [("2026-01-03", 18.0_f64, 20.5_f64), ("2026-01-04", 4.5_f64, 6.5_f64)] {
            settings.atmosphere.date = date.to_owned();
            let steps = ((h_end - h_start) / 0.05).round() as usize;
            let mut prev_ddgi: Option<(f64, f32)> = None;
            let mut prev_cap: Option<(f64, f32)> = None;
            let mut prev_sky_boost: Option<(f64, f32)> = None;
            let mut prev_pre_stops: Option<(f64, f32)> = None;
            let dummy_scene = SceneSnapshot {
                contract: "render-scene/1.3".to_owned(),
                project_id: "teste-crepusculo".to_owned(),
                project_name: String::new(),
                revision: 1,
                units: render_core::scene::SceneUnits::default(),
                axes: render_core::scene::SceneAxes::default(),
                scene_hash: render_core::scene::SceneHash::sha256(String::new()),
                entities: Vec::new(),
                materials: Vec::new(),
                textures: Vec::new(),
                lights: lamps.to_vec(),
                camera: Camera::default(),
                terrain: render_core::scene::Terrain::default(),
                visibility: render_core::scene::Visibility::default(),
                overrides: std::collections::BTreeMap::new(),
            };
            for step in 0..=steps {
                let h = h_start + step as f64 * 0.05;
                settings.atmosphere.time_of_day = h;
                let cur = compute_frame_sky(&settings, &lamps);
                let helper_pre = FrameGraph::pre_exp_stops_for_settings(&dummy_scene, &settings);
                assert!(
                    (helper_pre - cur.pre_exp_stops).abs() < 1e-4,
                    "pre_exp_stops_for_settings divergiu de compute_frame_sky em {date} {h:.2}h: {helper_pre} vs {}",
                    cur.pre_exp_stops
                );
                if let Some(cap) = cur.night_ev_cap {
                    if let Some((ph, p_cap)) = prev_cap {
                        assert!(
                            (cap - p_cap).abs() < 0.5,
                            "degrau de night_ev_cap ({date}) entre {ph:.2}h e {h:.2}h: {p_cap} -> {cap}"
                        );
                    }
                    prev_cap = Some((h, cap));
                }
                if let Some((ph, p_stops)) = prev_pre_stops {
                    assert!(
                        (cur.pre_exp_stops - p_stops).abs() <= 1.05,
                        "salto abrupto de pre_exp_stops ({date}) entre {ph:.2}h e {h:.2}h: {p_stops} -> {}",
                        cur.pre_exp_stops
                    );
                }
                prev_pre_stops = Some((h, cur.pre_exp_stops));
                let cur_boost = cur.sky_display_pre_exp / cur.pre_exp_scale.max(1e-6);
                if let Some((ph, p_boost)) = prev_sky_boost {
                    let ratio = cur_boost / p_boost.max(1e-6);
                    assert!(
                        (1.0 / 2.6..=2.6).contains(&ratio),
                        "salto abrupto de sky_moon_boost ({date}) entre {ph:.2}h e {h:.2}h: {p_boost} -> {cur_boost}"
                    );
                }
                prev_sky_boost = Some((h, cur_boost));
                let ds = ddgi_sky_params(&cur.light_sky, cur.atm_sky.sun_direction, cur.pre_exp_scale, &settings, cur.daylight, false);
                let irr = 0.2126 * ds.irradiance[0] + 0.7152 * ds.irradiance[1] + 0.0722 * ds.irradiance[2];
                if let Some((ph, p_irr)) = prev_ddgi {
                    assert!(
                        (irr - p_irr).abs() < 0.35,
                        "salto de irradiância DDGI sob lua cheia ({date}) entre {ph:.2}h e {h:.2}h: {p_irr} -> {irr}"
                    );
                }
                prev_ddgi = Some((h, irr));
            }
        }
    }

    #[test]
    fn ddgi_night_max_radiance_em_malha_aberta_distingue_exterior_de_interior() {
        let ext = ddgi_night_max_radiance(7.74, 1.0);
        let int_room = ddgi_night_max_radiance(7.74, render_raster::interior::INTERIOR_SKY_VISIBILITY);
        assert!(
            (DDGI_MAX_RADIANCE..=20.0 + 1e-4).contains(&ext),
            "exterior noturno limitado sem estourar 2º piso: {ext}"
        );
        assert!(
            int_room > ext && int_room <= 44.0 + 1e-4,
            "interior noturno permite mais rebote multi-bounce sem estourar parede: {int_room}"
        );
    }

    #[test]
    fn poente_e_captura_compartilham_paridade_e_reforco_crepuscular() {
        let mut dusk = RenderSettings::default();
        dusk.atmosphere.date = "2026-10-31".to_owned();
        dusk.atmosphere.latitude = -23.55;
        dusk.atmosphere.longitude = -46.63;
        dusk.atmosphere.time_zone = -3;
        dusk.atmosphere.time_of_day = 18.12;
        let lamps = vec![night_lamp()];
        let fs_dusk = compute_frame_sky(&dusk, &lamps);
        assert!(fs_dusk.light_night_boost > 0.0, "poente deve acender calor das luminárias internas");

        // Prévia e captura recebem exatamente o mesmo highlight_compress e warm_wb no ToneParams.
        let mut cap_tone = capture_tone_params_with_sky(&dusk, Some(-1.8), fs_dusk.pre_exp_stops, fs_dusk.night_look_strength)
            .with_highlight_compress(fs_dusk.highlight_compress)
            .with_warm_wb(fs_dusk.warm_wb);
        let prv_tone = ToneParams::from_settings(&dusk)
            .with_exposure_ev(-1.8)
            .with_night_look(false, fs_dusk.night_look_strength)
            .with_highlight_compress(fs_dusk.highlight_compress)
            .with_warm_wb(fs_dusk.warm_wb);
        cap_tone.dither[3] = prv_tone.dither[3];
        assert_eq!(cap_tone.dither[2], prv_tone.dither[2], "mesmo empacotamento prévia × captura");
        assert!((cap_tone.exposure - prv_tone.exposure).abs() < 1e-6);

        let mut noon = dusk;
        noon.atmosphere.time_of_day = 12.0;
        let fs_noon = compute_frame_sky(&noon, &lamps);
        assert_eq!(fs_noon.light_night_boost, 0.0, "meio-dia mantém reforço crepuscular desligado");
    }

    #[test]
    fn orcamento_ddgi_da_previa_parada_limita_rajada_em_cenas_com_muitas_luzes() {
        assert_eq!(preview_stationary_ddgi_budget(0), (128, 64));
        assert_eq!(preview_stationary_ddgi_budget(12), (128, 64));
        assert_eq!(preview_stationary_ddgi_budget(120), (32, 64));
    }

    #[test]
    fn readback_ring_take_oldest_ready_entrega_fifo_sem_descartar() {
        let mut ring = ReadbackRing::new(3);
        let f0 = ring.try_acquire().expect("f0");
        let f1 = ring.try_acquire().expect("f1");
        let f2 = ring.try_acquire().expect("f2");
        assert!(ring.complete(f2));
        assert!(ring.complete(f0));
        assert!(ring.complete(f1));
        assert_eq!(ring.take_oldest_ready(), Some(f0));
        ring.release(f0.slot);
        assert_eq!(ring.take_oldest_ready(), Some(f1));
        ring.release(f1.slot);
        assert_eq!(ring.take_oldest_ready(), Some(f2));
        ring.release(f2.slot);
        assert_eq!(ring.take_oldest_ready(), None);
        assert_eq!(ring.dropped(), 0);
        assert_eq!(ring.last_published(), Some(f2.seq));
    }

    #[test]
    fn lotes_aa_em_blocos_distribuem_peso_uniforme_sem_congelar_subpixel() {
        for (max_spp, esperado_por_lote) in [(64_u32, 4_u32), (128_u32, 8_u32)] {
            let mut done = 0_u32;
            let mut lotes = Vec::new();
            let mut idx = 0_u32;
            while done < max_spp {
                let spp = tile_aa_no_denoise_batch_spp(max_spp, done, 16);
                assert!(tile_needs_gbuffer(idx, true, false), "todo lote AA com geometria precisa de G-buffer");
                lotes.push(spp);
                done += spp;
                idx += 1;
            }
            assert_eq!(lotes.len(), 16);
            assert!(lotes.iter().all(|&s| s == esperado_por_lote), "lotes={lotes:?}");
        }
        assert!(tile_needs_gbuffer(0, false, true));
        assert!(!tile_needs_gbuffer(1, true, true), "bloco só de céu não precisa rerasterizar G-buffer");
        assert!(tile_needs_gbuffer(16, true, false), "lote extra além de 16 não pode reusar G-buffer congelado");
    }
}
