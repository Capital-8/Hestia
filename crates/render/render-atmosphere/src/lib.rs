//! Atmosfera do renderizador Hestia.
//!
//! Céu, sol, nuvens, névoa e LUTs. Depende do `GpuContext` de `render-raster`, mas não de
//! `render-post` (`ARQUITETURA-RUST §2.2`/§2.4 regra 4).
//!
//! **Stub declarado da F1 (`PLANO-F1` F1.10):** não há LUT, nuvem, névoa física nem
//! transmittance/inscatter. O nó `sky-atmosphere` executa o pipeline de gradiente analítico +
//! disco solar de `render-raster` e publica uma irradiância média 1×1. A atmosfera física é F3;
//! até lá, `sky.transmittance`/`sky.inscatter` são **não produzidos** e isso está na tabela de
//! desvios da F1 — nenhum nó foi removido da ordem canônica.
//!
//! A E6b acrescenta o céu físico em GPU em **módulos isolados** (`gpu_params`, `tables_gpu`,
//! `sky_gpu` e os shaders novos): tabelas do Bruneton em compute, passe de céu e a irradiância
//! 1×1. A W20a liga céu, nuvens e névoa ao frame graph (`render-service::atmosphere_link`); a
//! referência continua sendo `bruneton_cpu`/`multiplo` e o gradiente analítico do raster é o
//! fallback automático quando a geração do céu GPU não está disponível.

pub mod astronomy;
pub mod bruneton_cpu;
pub mod climate;
pub mod cloud_cache_disk;
pub mod cloud_gpu_job;
pub mod cloud_noise;
pub mod cloud_noise_cache;
pub mod cloud_noise_cpu;
pub mod clouds;
pub mod clouds_cache;
pub mod clouds_cpu;
pub mod fog;
pub mod fog_cpu;
pub mod gpu_params;
pub mod hdri;
pub mod hdri_gpu;
pub mod ibl;
pub mod ibl_cpu;
pub mod moon_textures;
pub mod multiplo;
pub mod nishita_cpu;
pub mod params;
pub mod sky_gpu;
pub mod solar;
pub mod tables_disk_cache;
pub mod tables_gpu;

pub use gpu_params::SkyUniform;
pub use sky_gpu::SkyGpu;
pub use tables_gpu::AtmosTables;

use render_core::settings::RenderSettings;
use render_core::Vec3;
use render_raster::RasterPipelines;

/// Parâmetros do céu reduzido da F1.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SkyParams {
    /// Direção do sol (mundo, normalizada, Z-up).
    pub sun_direction: [f32; 3],
    /// Cor/intensidade do sol em linear.
    pub sun_color: [f32; 3],
    pub zenith: [f32; 3],
    pub horizon: [f32; 3],
    /// Irradiância média do céu usada pelo ambiente (sem IBL).
    pub irradiance: [f32; 3],
}

impl SkyParams {
    /// Deriva o céu reduzido de `settings.atmosphere`: sol pela data, hora, fuso, latitude, longitude e norte do
    /// projeto (`solar`), apagado abaixo do horizonte e avermelhado quando baixo. Mundo: +X leste, +Y norte, +Z cima.
    #[must_use]
    pub fn from_settings(settings: &RenderSettings) -> Self {
        let sun = solar::from_settings(settings);
        let north = settings.atmosphere.true_north_offset.to_radians() as f32;
        let east = sun.elevation.cos() * sun.azimuth.sin();
        let northward = sun.elevation.cos() * sun.azimuth.cos();
        let direction = [
            east * north.cos() - northward * north.sin(),
            east * north.sin() + northward * north.cos(),
            sun.elevation.sin(),
        ];
        let sun_direction = Vec3::new(direction[0], direction[1], direction[2])
            .try_normalized()
            .unwrap_or(Vec3::new(0.0, 0.0, 1.0));
        let intensity = settings.atmosphere.sun.intensity as f32 * solar::ramp(sun.elevation, -0.8, 8.0);
        // Sol baixo perde verde e azul (caminho maior na atmosfera); alto mantém a cor de referência.
        let high = solar::ramp(sun.elevation, 0.0, 25.0);
        let sun_color = [2.5 * intensity, 2.4 * (0.7 + 0.3 * high) * intensity, 2.2 * (0.45 + 0.55 * high) * intensity];
        // Céu de reserva (sem o céu físico em GPU): escurece no crepúsculo até quase preto à noite.
        let daylight = 0.02 + 0.98 * solar::ramp(sun.elevation, -12.0, 8.0);
        let zenith = [0.22 * daylight, 0.42 * daylight, 0.78 * daylight];
        let horizon = [0.68 * daylight, 0.78 * daylight, 0.92 * daylight];
        let irradiance = [
            horizon[0] * 0.65 + zenith[0] * 0.35,
            horizon[1] * 0.65 + zenith[1] * 0.35,
            horizon[2] * 0.65 + zenith[2] * 0.35,
        ];
        // 0.2.9 — céu em camadas: no poente (+1°..+13°, caindo abaixo do horizonte para não tingir o crepúsculo
        // de vermelho) a luz do céu e do sol na cena aquece para dourado equilibrado. Céu de sempre e meio-dia intactos.
        let (mut sun_color, mut zenith, mut horizon, mut irradiance) = (sun_color, zenith, horizon, irradiance);
        if settings.atmosphere.clouds.is_layered() {
            let k = (1.0 - solar::ramp(sun.elevation, 1.5, 13.0)) * solar::ramp(sun.elevation, -2.5, 0.3);
            if k > 0.0 {
                let warm = |c: &mut [f32; 3], t: [f32; 3]| {
                    let lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
                    for i in 0..3 {
                        c[i] += (lum * t[i] - c[i]) * k;
                    }
                };
                let cloud_k = (settings.atmosphere.clouds.density as f32).clamp(0.0, 1.0);
                warm(&mut zenith, [1.32 + 0.30 * cloud_k, 0.56 - 0.06 * cloud_k, 0.08 - 0.03 * cloud_k]);
                warm(&mut horizon, [1.58 + 0.28 * cloud_k, 0.72 - 0.06 * cloud_k, 0.07 - 0.03 * cloud_k]);
                for i in 0..3 {
                    irradiance[i] = horizon[i] * 0.65 + zenith[i] * 0.35;
                }
                sun_color[1] *= 1.0 - 0.03 * k;
                sun_color[2] *= 1.0 - 0.48 * k;
            }
        }
        let mut params = Self {
            sun_direction: [sun_direction.x, sun_direction.y, sun_direction.z],
            sun_color,
            zenith,
            horizon,
            irradiance,
        };
        // W68: multiplicadores gerais da cena. Padrão 1 mantém exatamente os valores de antes.
        params.apply_lighting_scale(settings.sun_intensity(), settings.sky_intensity());
        params
    }

    /// Multiplica o termo do sol e o ambiente do céu (IBL) pelos fatores gerais da cena (W68).
    /// `sun_scale = 0` apaga o sol; `sky_scale = 0` apaga o céu/ambiente; `1` não altera nada.
    // spec: ficha W68 §"Campos novos" — `lighting.sunIntensity` e `lighting.skyIntensity`.
    pub fn apply_lighting_scale(&mut self, sun_scale: f32, sky_scale: f32) {
        if sun_scale != 1.0 {
            for channel in &mut self.sun_color {
                *channel *= sun_scale;
            }
        }
        if sky_scale != 1.0 {
            for value in self.zenith.iter_mut().chain(self.horizon.iter_mut()).chain(self.irradiance.iter_mut()) {
                *value *= sky_scale;
            }
        }
    }

    /// Pipeline que executa o nó `sky-atmosphere` (o shader mora no raster).
    #[must_use]
    pub fn sky_pipeline<'a>(&self, pipelines: &'a RasterPipelines) -> &'a wgpu::RenderPipeline {
        &pipelines.sky
    }
}

static TABELAS_CPU_PRONTAS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Calcula as tabelas do céu da CPU (transmitância e espalhamento múltiplo, ~2,5 s na primeira vez)
/// numa thread, para nenhum quadro da prévia esperar por elas (pausa de 2,5 s logo depois da abertura,
/// banco de prova 2026-11-27). Chamar cedo (abertura do sidecar). Idempotente.
pub fn aquecer_tabelas_cpu_em_segundo_plano() {
    static INICIADO: std::sync::Once = std::sync::Once::new();
    INICIADO.call_once(|| {
        let _ = std::thread::Builder::new().name("hestia-tabelas-ceu".to_owned()).spawn(|| {
            bruneton_cpu::aquecer();
            multiplo::aquecer();
            TABELAS_CPU_PRONTAS.store(true, std::sync::atomic::Ordering::Release);
        });
    });
}

/// `true` quando as tabelas do céu da CPU já estão prontas (a prévia não espera por elas).
#[must_use]
pub fn tabelas_cpu_prontas() -> bool {
    TABELAS_CPU_PRONTAS.load(std::sync::atomic::Ordering::Acquire)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sol_esta_acima_ao_meio_dia_e_abaixo_a_meia_noite() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.time_of_day = 12.0;
        let noon = SkyParams::from_settings(&settings);
        assert!(noon.sun_direction[2] > 0.8, "sol do meio-dia = {:?}", noon.sun_direction);
        settings.atmosphere.time_of_day = 0.0;
        let midnight = SkyParams::from_settings(&settings);
        assert!(midnight.sun_direction[2] <= 0.0, "sol da meia-noite = {:?}", midnight.sun_direction);
    }

    #[test]
    fn irradiancia_fica_entre_horizonte_e_zenite() {
        let sky = SkyParams::from_settings(&RenderSettings::default());
        for channel in 0..3 {
            assert!(sky.irradiance[channel] >= sky.zenith[channel]);
            assert!(sky.irradiance[channel] <= sky.horizon[channel]);
        }
    }

    #[test]
    fn multiplicadores_de_sol_e_ceu_com_literais() {
        let base = SkyParams {
            sun_direction: [0.0, 0.0, 1.0],
            sun_color: [2.0, 2.4, 2.2],
            zenith: [0.2, 0.4, 0.8],
            horizon: [0.6, 0.7, 0.9],
            irradiance: [0.46, 0.595, 0.835],
        };

        let mut identidade = base;
        identidade.apply_lighting_scale(1.0, 1.0);
        assert_eq!(identidade, base, "padrão 1 = idêntico ao anterior");

        let mut dobro = base;
        dobro.apply_lighting_scale(2.0, 2.0);
        assert_eq!(dobro.sun_color, [4.0, 4.8, 4.4], "2 dobra o sol");
        assert_eq!(dobro.zenith, [0.4, 0.8, 1.6], "2 dobra o zênite");
        assert_eq!(dobro.horizon, [1.2, 1.4, 1.8], "2 dobra o horizonte");
        assert_eq!(dobro.irradiance, [0.92, 1.19, 1.67], "2 dobra a irradiância");

        let mut apagado = base;
        apagado.apply_lighting_scale(0.0, 0.0);
        assert_eq!(apagado.sun_color, [0.0, 0.0, 0.0], "0 apaga o sol");
        assert_eq!(apagado.zenith, [0.0, 0.0, 0.0], "0 apaga o céu");
        assert_eq!(apagado.horizon, [0.0, 0.0, 0.0], "0 apaga o horizonte");
        assert_eq!(apagado.irradiance, [0.0, 0.0, 0.0], "0 apaga o ambiente");
        assert_eq!(apagado.sun_direction, base.sun_direction);
    }
}
