//! Referência em CPU da névoa de altura e da perspectiva aérea (W15b).
//!
//! Mesma matemática do WGSL (`shaders/fog.wgsl`), pura e determinística (sem tempo, sem
//! aleatoriedade, sem `HashMap`): densidade exponencial `ρ(h) = density · e^{−max(h,0)/height}`,
//! marcha de `steps` passos por ponto médio, transmitância de Beer–Lambert `e^{−τ}` e a fase de
//! Henyey–Greenstein do sol (`SPEC-ATMOSFERA-V2 §1.5`, §2.2 e §2.3). É o oráculo dos testes
//! literais e do teste de GPU (ignorado fora da janela de qualidade).
//!
//! Unidades: mundo em metros (Z-up), densidade em m⁻¹, irradiância em lx (na ligação física) e
//! radiância em cd/m² linear. Convenções e desvios em [`crate::fog`].

use crate::fog::{FOG_HEIGHT_MAX_M, FOG_HEIGHT_MIN_M, FOG_PHASE_G, FOG_STEPS_DEFAULT, FOG_STEPS_MAX};
use render_core::settings::RenderSettings;

const PI: f32 = std::f32::consts::PI;

/// Parâmetros da névoa (`SCHEMAS §1`; `settings.atmosphere.fog`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FogParams {
    /// Densidade ao nível do chão (m⁻¹; 0 desliga a névoa).
    pub density: f32,
    /// Altura de escala exponencial (m, 1…500).
    pub height: f32,
    /// Passos da marcha; 0 = auto ([`FOG_STEPS_DEFAULT`]).
    pub steps: u32,
}

impl Default for FogParams {
    fn default() -> Self {
        Self {
            density: 0.0,
            height: 50.0,
            steps: 0,
        }
    }
}

impl FogParams {
    /// Deriva os parâmetros do contrato (`atmosphere.fog`).
    #[must_use]
    pub fn from_settings(settings: &RenderSettings) -> Self {
        let fog = &settings.atmosphere.fog;
        Self {
            density: fog.density as f32,
            height: fog.height as f32,
            steps: fog.steps,
        }
    }

    /// Passos efetivos da marcha: 0 vira [`FOG_STEPS_DEFAULT`] e o resultado fica em 1…128.
    #[must_use]
    pub fn effective_steps(&self) -> u32 {
        if self.steps == 0 {
            FOG_STEPS_DEFAULT
        } else {
            self.steps.clamp(1, FOG_STEPS_MAX)
        }
    }

    /// Altura de escala limitada à faixa do contrato (1…500 m).
    #[must_use]
    pub fn scale_height(&self) -> f32 {
        self.height.clamp(FOG_HEIGHT_MIN_M, FOG_HEIGHT_MAX_M)
    }
}

/// Iluminação da névoa: o sol direto que chega à camada.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FogLighting {
    /// Direção do sol normalizada (mundo, Z-up; aponta para o sol).
    pub sun_direction: [f32; 3],
    /// Irradiância solar por canal (já atenuada pela atmosfera).
    pub sun_irradiance: [f32; 3],
}

/// Resultado de um raio: radiância em-espalhada e transmitância (`cena · T + L`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FogSample {
    /// Radiância em-espalhada (RGB, cd/m² linear).
    pub radiance: [f32; 3],
    /// Transmitância restante `e^{−τ}` em `[0, 1]`.
    pub transmittance: f32,
}

/// Fase de Henyey–Greenstein (mesma equação do WGSL, `SPEC-ATMOSFERA-V2 §2.2`).
#[must_use]
pub fn hg_phase(mu: f32, g: f32) -> f32 {
    let g2 = g * g;
    let denom = (1.0 + g2 - 2.0 * g * mu).max(1e-4);
    (1.0 - g2) / (4.0 * PI * denom.powf(1.5))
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

/// Densidade em `[0, 1]` na altitude `h_m` (o chão corta o perfil; `ρ = density · e^{−h/H}`).
#[must_use]
pub fn density_at(h_m: f32, params: &FogParams) -> f32 {
    params.density * (-h_m.max(0.0) / params.scale_height()).exp()
}

/// Marcha a névoa de `camera` até `distance_m` na direção `direction`.
///
/// A entrada é a distância linear ao longo do raio (a GPU reconstrói a posição de mundo da
/// profundidade reverse-Z e passa a mesma distância). Densidade 0, distância não positiva ou não
/// finita devolvem a identidade **bit a bit**: radiância `(0, 0, 0)` e transmitância `1`.
#[must_use]
pub fn fog_sample(camera: [f32; 3], direction: [f32; 3], distance_m: f32, params: &FogParams, lighting: &FogLighting) -> FogSample {
    let identity = FogSample {
        radiance: [0.0; 3],
        transmittance: 1.0,
    };
    if params.density <= 0.0 || !distance_m.is_finite() || distance_m <= 0.0 {
        return identity;
    }
    let dir = normalize3(direction);
    let sun = normalize3(lighting.sun_direction);
    let mu = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2];
    let phase = hg_phase(mu, FOG_PHASE_G);
    let scale = params.scale_height();
    let steps = params.effective_steps();
    let dt = distance_m / steps as f32;
    let mut tau = 0.0;
    let mut radiance = [0.0_f32; 3];
    for step in 0..steps {
        let t_mid = (step as f32 + 0.5) * dt;
        let h_mid = camera[2] + dir[2] * t_mid;
        let rho = params.density * (-h_mid.max(0.0) / scale).exp();
        let tau_step = rho * dt;
        let view_transmittance = (-(tau + 0.5 * tau_step)).exp();
        let scatter = view_transmittance * tau_step * phase;
        for (channel, value) in radiance.iter_mut().enumerate() {
            *value += lighting.sun_irradiance[channel] * scatter;
        }
        tau += tau_step;
    }
    FogSample {
        radiance,
        transmittance: (-tau).exp(),
    }
}

/// Estilo físico da névoa (espelha o modo físico de `shaders/fog.wgsl` usado pela ligação atmosférica).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FogPhysicalStyle {
    /// Anisotropia da fase de Henyey–Greenstein em `[0, 0.95]`.
    pub phase_g: f32,
    /// Albedo espectral de espalhamento simples.
    pub scatter_albedo: [f32; 3],
    /// Fluxo médio do céu difuso em cd/m².
    pub sky_flux_cd_m2: f32,
}

/// Marcha a névoa física com anisotropia configurável, albedo de espalhamento e céu difuso
/// (espelha o modo físico de `shaders/fog.wgsl` usado pela ligação atmosférica).
#[must_use]
pub fn fog_sample_physical(
    camera: [f32; 3],
    direction: [f32; 3],
    distance_m: f32,
    params: &FogParams,
    lighting: &FogLighting,
    style: FogPhysicalStyle,
) -> FogSample {
    let identity = FogSample {
        radiance: [0.0; 3],
        transmittance: 1.0,
    };
    if params.density <= 0.0 || !distance_m.is_finite() || distance_m <= 0.0 {
        return identity;
    }
    let dir = normalize3(direction);
    let sun = normalize3(lighting.sun_direction);
    let mu = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2];
    let phase = hg_phase(mu, style.phase_g.clamp(0.0, 0.95));
    let sky_inscatter = style.sky_flux_cd_m2 / (4.0 * PI);
    let scatter_light = [0, 1, 2].map(|c| (lighting.sun_irradiance[c] * phase + sky_inscatter) * style.scatter_albedo[c]);
    let scale = params.scale_height();
    let steps = params.effective_steps();
    let dt = distance_m / steps as f32;
    let mut tau = 0.0;
    let mut radiance = [0.0_f32; 3];
    for step in 0..steps {
        let t_mid = (step as f32 + 0.5) * dt;
        let h_mid = camera[2] + dir[2] * t_mid;
        let rho = params.density * (-h_mid.max(0.0) / scale).exp();
        let tau_step = rho * dt;
        let view_transmittance = (-(tau + 0.5 * tau_step)).exp();
        for (channel, value) in radiance.iter_mut().enumerate() {
            *value += scatter_light[channel] * (view_transmittance * tau_step);
        }
        tau += tau_step;
    }
    FogSample {
        radiance,
        transmittance: (-tau).exp(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lighting_forward() -> FogLighting {
        FogLighting {
            sun_direction: [1.0, 0.0, 0.0],
            sun_irradiance: [1.0, 1.0, 1.0],
        }
    }

    fn params(density: f32, height: f32, steps: u32) -> FogParams {
        FogParams { density, height, steps }
    }

    fn bits(sample: &FogSample) -> (u32, u32, u32, u32) {
        (
            sample.radiance[0].to_bits(),
            sample.radiance[1].to_bits(),
            sample.radiance[2].to_bits(),
            sample.transmittance.to_bits(),
        )
    }

    #[test]
    fn densidade_zero_devolve_identidade_bit_a_bit() {
        let zero = params(0.0, 50.0, 64);
        let light = lighting_forward();
        for (camera, dir, distance) in [
            ([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], 100.0),
            ([0.0, 0.0, 1200.0], [0.2, 0.3, -0.9], 50000.0),
            ([10.0, -4.0, 2.0], [0.0, 0.0, 1.0], 1.0),
        ] {
            let sample = fog_sample(camera, dir, distance, &zero, &light);
            assert_eq!(bits(&sample), (0, 0, 0, 1.0_f32.to_bits()), "{sample:?}");
        }
    }

    #[test]
    fn transmitancia_horizontal_literal_e_expi_menos_um() {
        // ρ = 0,01 m⁻¹, D = 100 m, raio horizontal ⇒ τ = 1 e T = e⁻¹ = 0,36787944.
        let sample = fog_sample([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], 100.0, &params(0.01, 50.0, 64), &lighting_forward());
        assert!((sample.transmittance - 0.367_879_44).abs() <= 1e-5, "T = {}", sample.transmittance);
    }

    #[test]
    fn transmitancia_do_perfil_de_altura_literal() {
        // Câmera a 50 m, H = 50 m, D = 100 m, horizontal: τ = 0,01·e⁻¹·100 = e⁻¹
        // e T = exp(−e⁻¹) = 0,69220063 (independente dos passos: ρ é constante no raio).
        let sample = fog_sample([0.0, 0.0, 50.0], [1.0, 0.0, 0.0], 100.0, &params(0.01, 50.0, 8), &lighting_forward());
        assert!((sample.transmittance - 0.692_200_6).abs() <= 1e-5, "T = {}", sample.transmittance);
    }

    #[test]
    fn radiância_do_sol_na_frente_e_o_fator_729_literal() {
        // P_HG(μ=1, g=0,8) = 3,5809862; L = P·(1−e⁻¹) = 2,2636150 para E_sol = 1.
        let light = lighting_forward();
        let forward = fog_sample([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], 100.0, &params(0.01, 50.0, 64), &light);
        assert!((forward.radiance[0] - 2.263_615).abs() <= 5e-4, "L = {:?}", forward.radiance);

        // Para trás μ = −1: P(−1) = P(1)/729 (HG com g = 0,8) e a razão é exatamente 729.
        let backward = FogLighting {
            sun_direction: [-1.0, 0.0, 0.0],
            sun_irradiance: [1.0, 1.0, 1.0],
        };
        let back = fog_sample([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], 100.0, &params(0.01, 50.0, 64), &backward);
        let ratio = forward.radiance[0] / back.radiance[0];
        assert!((ratio - 729.0).abs() <= 729.0 * 1e-5, "razão = {ratio}");
    }

    #[test]
    fn monotonia_em_densidade_e_em_altura_de_escala() {
        let light = lighting_forward();
        let thin = fog_sample([0.0, 0.0, 100.0], [1.0, 0.0, 0.0], 500.0, &params(0.002, 50.0, 32), &light);
        let thick = fog_sample([0.0, 0.0, 100.0], [1.0, 0.0, 0.0], 500.0, &params(0.004, 50.0, 32), &light);
        assert!(
            thick.transmittance < thin.transmittance,
            "T densa {} < T fina {}",
            thick.transmittance,
            thin.transmittance
        );
        assert!(
            thick.radiance[0] > thin.radiance[0],
            "L densa {} > L fina {}",
            thick.radiance[0],
            thin.radiance[0]
        );

        let low = fog_sample([0.0, 0.0, 100.0], [1.0, 0.0, 0.0], 500.0, &params(0.002, 25.0, 32), &light);
        let high = fog_sample([0.0, 0.0, 100.0], [1.0, 0.0, 0.0], 500.0, &params(0.002, 100.0, 32), &light);
        assert!(
            high.transmittance < low.transmittance,
            "T H=100 {} < T H=25 {}",
            high.transmittance,
            low.transmittance
        );
        assert!(high.radiance[0] > low.radiance[0], "L H=100 {} > L H=25 {}", high.radiance[0], low.radiance[0]);
    }

    #[test]
    fn determinismo_tres_execucoes_mesmo_hash() {
        let params = params(0.02, 80.0, 24);
        let light = FogLighting {
            sun_direction: normalize3([0.4, 0.1, 0.8]),
            sun_irradiance: [120.0, 130.0, 150.0],
        };
        let run = || {
            let sample = fog_sample([3.0, -2.0, 17.0], normalize3([0.3, 0.5, -0.1]), 630.0, &params, &light);
            let mut hash = 0xcbf2_9ce4_8422_2325_u64;
            for channel in 0..3 {
                hash = (hash ^ u64::from(sample.radiance[channel].to_bits())).wrapping_mul(0x100_0000_01b3);
            }
            (hash ^ u64::from(sample.transmittance.to_bits())).wrapping_mul(0x100_0000_01b3)
        };
        let first = run();
        assert_eq!(first, run());
        assert_eq!(first, run());
        assert_ne!(first, 0);
    }

    #[test]
    fn borda_numerica_devolve_identidade_e_nao_panica() {
        let light = lighting_forward();
        let valid = params(0.03, 50.0, 16);
        for distance in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, 0.0, -10.0] {
            let sample = fog_sample([0.0, 0.0, 10.0], [1.0, 0.0, 0.0], distance, &valid, &light);
            assert_eq!(bits(&sample), (0, 0, 0, 1.0_f32.to_bits()), "distância {distance}");
        }
        // `steps = 0` (auto) é exatamente o mesmo que 32 passos; altura 0 cai no mínimo de 1 m.
        let auto = fog_sample([0.0, 0.0, 5.0], [0.2, 0.1, -1.0], 400.0, &params(0.01, 30.0, 0), &light);
        let fixed = fog_sample([0.0, 0.0, 5.0], [0.2, 0.1, -1.0], 400.0, &params(0.01, 30.0, 32), &light);
        assert_eq!(bits(&auto), bits(&fixed));
        let zero_height = fog_sample([0.0, 0.0, 5.0], [0.2, 0.1, -1.0], 400.0, &params(0.01, 0.0, 32), &light);
        let min_height = fog_sample([0.0, 0.0, 5.0], [0.2, 0.1, -1.0], 400.0, &params(0.01, 1.0, 32), &light);
        assert_eq!(bits(&zero_height), bits(&min_height));
    }

    #[test]
    fn limites_de_energia_em_caso_extremo() {
        let light = FogLighting {
            sun_direction: [0.0, 0.0, 1.0],
            sun_irradiance: [1500.0, 1600.0, 1800.0],
        };
        for (density, height, distance) in [(1.0, 1.0, 20000.0), (0.001, 500.0, 50.0), (0.5, 1.0, 2000.0)] {
            let sample = fog_sample([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], distance, &params(density, height, 8), &light);
            assert!((0.0..=1.0).contains(&sample.transmittance), "T = {}", sample.transmittance);
            for value in sample.radiance {
                assert!(value.is_finite() && value >= 0.0, "L = {value}");
            }
        }
    }

    #[test]
    fn nevoa_fisica_inclui_espalhamento_do_ceu_e_albedo() {
        let light = FogLighting {
            sun_direction: [1.0, 0.0, 0.0],
            sun_irradiance: [0.0, 0.0, 0.0],
        };
        let style = FogPhysicalStyle {
            phase_g: 0.35,
            scatter_albedo: [0.72, 0.80, 0.90],
            sky_flux_cd_m2: 100.0,
        };
        let sample = fog_sample_physical([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 100.0, &params(0.0025, 50.0, 32), &light, style);
        assert!(sample.transmittance > 0.8 && sample.transmittance < 0.95, "T={}", sample.transmittance);
        assert!(sample.radiance[0] > 0.0);
        assert!(sample.radiance[0] < sample.radiance[1] && sample.radiance[1] < sample.radiance[2]);
        assert_eq!(sample.radiance[2] / sample.radiance[0] > 1.2, true);
    }
}
