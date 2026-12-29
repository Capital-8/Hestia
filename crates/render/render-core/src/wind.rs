//! Modelo físico unificado de vento na vegetação (CPU de referência + contrato compartilhado com GPU).
//!
//! Módulo **puro** (sem GPU, E/S nem dependências externas além de `std` e `crate::math`):
//! - Conversão única velocidade/direção coerente com o sistema de nuvens (`0..20 m/s` ↔ `0..72 km/h`);
//! - Frente de rajada viajante espaço-temporal (dessincroniza árvores ao longo da direção do vento);
//! - Quantização harmônica exata para vídeos em loop (`windLoopSec > 0`);
//! - Perfis de rigidez e frequências naturais por espécie (`LargeTree`, `Palm`, `Shrub`, `Hedge`, `Grass`).

use std::f32::consts::TAU;

use crate::math::{Mat4, Vec3};
use crate::vegetation::WindParams;

/// Velocidade de referência das nuvens em m/s (`72 km/h`), correspondente à força normalizada `1.0`.
pub const CLOUD_WIND_REF_MS: f32 = 20.0;
/// Velocidade padrão da frente de rajada ao longo do terreno (m/s).
pub const GUST_TRAVEL_SPEED_MS: f32 = 6.8;
/// Número de onda espacial base da frente de rajada (rad/m).
pub const GUST_SPATIAL_K: f32 = 0.14;
/// Frequência angular base da rajada temporal (rad/s).
pub const GUST_TEMPORAL_OMEGA: f32 = 0.95;
/// Frequência angular da modulação transversal da rajada (rad/s).
pub const GUST_CROSS_OMEGA: f32 = 0.42;

/// Valor padrão de rajada (`windGust`, `0..1`).
pub const WIND_GUST_DEFAULT: f32 = 0.3;
/// Valor padrão de loop (`windLoopSec`, `0` = sem loop periódico).
pub const WIND_LOOP_SEC_DEFAULT: f32 = 0.0;
/// Valor padrão de prévia ao vivo (`windPreviewLive`).
pub const WIND_PREVIEW_LIVE_DEFAULT: bool = false;
/// Valor padrão de desfoque de movimento no vídeo (`windMotionBlur`).
pub const WIND_MOTION_BLUR_DEFAULT: bool = true;
/// Valor padrão para animar captura parada (`windAnimateCapture`).
pub const WIND_ANIMATE_CAPTURE_DEFAULT: bool = false;

/// Perfil físico de resposta ao vento por classe de espécie.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum WindSpeciesKind {
    /// Árvore de grande porte: tronco rígido, balanço lento da copa.
    LargeTree = 0,
    /// Palmeira: estipe flexível e frondes longas que dobram a favor do vento forte.
    Palm = 1,
    /// Arbusto: menor altura, tronco mais curto e oscilação mais rápida.
    Shrub = 2,
    /// Cerca viva / trepadeira: quase rígida no núcleo, apenas tremulação nas folhas.
    Hedge = 3,
    /// Gramado: lâminas leves em ondas contínuas rentes ao solo.
    Grass = 4,
}

/// Parâmetros dinâmicos de um perfil de espécie.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpeciesWindProfile {
    pub kind: WindSpeciesKind,
    /// Multiplicador de inclinação estacionária do tronco.
    pub lean_scale: f32,
    /// Multiplicador de amplitude de oscilação do tronco.
    pub trunk_amp: f32,
    /// Frequência angular natural do tronco (rad/s).
    pub trunk_omega: f32,
    /// Multiplicador de amplitude de oscilação dos galhos/frondes.
    pub branch_amp: f32,
    /// Frequência angular natural dos galhos (rad/s).
    pub branch_omega: f32,
    /// Multiplicador de amplitude de tremulação das folhas.
    pub leaf_amp: f32,
    /// Frequência angular natural das folhas (rad/s).
    pub leaf_omega: f32,
    /// Ângulo máximo de inclinação do tronco em radianos (para rotação da instância no TLAS).
    pub max_tilt_rad: f32,
    /// Dobragem das frondes em vento forte (não-zero apenas para palmeiras).
    pub palm_fold: f32,
}

impl WindSpeciesKind {
    /// Código numérico compacto enviado nos shaders (`0..4`).
    #[must_use]
    pub const fn code(self) -> u8 {
        self as u8
    }

    /// Recupera a classe de espécie a partir do código numérico (`0..4`).
    #[must_use]
    pub const fn from_code(code: u8) -> Option<Self> {
        match code {
            0 => Some(Self::LargeTree),
            1 => Some(Self::Palm),
            2 => Some(Self::Shrub),
            3 => Some(Self::Hedge),
            4 => Some(Self::Grass),
            _ => None,
        }
    }

    /// Infere a classe de espécie a partir das pistas existentes em `entity.name` e da altura local.
    #[must_use]
    pub fn infer(is_palm: bool, wind_amp: f32, local_height_m: f32, kind_tag: Option<&str>) -> Self {
        if let Some(tag) = kind_tag {
            match tag {
                "palm" | "palmeira" => return Self::Palm,
                "tree" | "arvore" => return Self::LargeTree,
                "shrub" | "arbusto" => return Self::Shrub,
                "hedge" | "cerca" | "vine" | "trepadeira" => return Self::Hedge,
                "grass" | "grama" => return Self::Grass,
                _ => {}
            }
        }
        if is_palm {
            return Self::Palm;
        }
        if local_height_m <= 0.45 {
            return Self::Grass;
        }
        if wind_amp <= 0.42 {
            return Self::Hedge;
        }
        if local_height_m < 2.6 {
            return Self::Shrub;
        }
        Self::LargeTree
    }

    /// Devolve o perfil físico calibrado da espécie.
    #[must_use]
    pub const fn profile(self) -> SpeciesWindProfile {
        match self {
            Self::LargeTree => SpeciesWindProfile {
                kind: self,
                lean_scale: 0.14,
                trunk_amp: 0.045,
                trunk_omega: 0.85,
                branch_amp: 0.032,
                branch_omega: 2.10,
                leaf_amp: 0.018,
                leaf_omega: 5.20,
                max_tilt_rad: 0.065,
                palm_fold: 0.0,
            },
            Self::Palm => SpeciesWindProfile {
                kind: self,
                lean_scale: 0.22,
                trunk_amp: 0.075,
                trunk_omega: 0.72,
                branch_amp: 0.052,
                branch_omega: 1.55,
                leaf_amp: 0.024,
                leaf_omega: 4.30,
                max_tilt_rad: 0.12,
                palm_fold: 0.16,
            },
            Self::Shrub => SpeciesWindProfile {
                kind: self,
                lean_scale: 0.09,
                trunk_amp: 0.028,
                trunk_omega: 1.65,
                branch_amp: 0.026,
                branch_omega: 2.85,
                leaf_amp: 0.016,
                leaf_omega: 6.10,
                max_tilt_rad: 0.05,
                palm_fold: 0.0,
            },
            Self::Hedge => SpeciesWindProfile {
                kind: self,
                lean_scale: 0.03,
                trunk_amp: 0.008,
                trunk_omega: 1.90,
                branch_amp: 0.012,
                branch_omega: 3.10,
                leaf_amp: 0.014,
                leaf_omega: 6.40,
                max_tilt_rad: 0.018,
                palm_fold: 0.0,
            },
            Self::Grass => SpeciesWindProfile {
                kind: self,
                lean_scale: 0.22,
                trunk_amp: 0.0,
                trunk_omega: 2.30,
                branch_amp: 0.0,
                branch_omega: 3.40,
                leaf_amp: 0.36,
                leaf_omega: 2.30,
                max_tilt_rad: 0.0,
                palm_fold: 0.0,
            },
        }
    }
}

/// Conversão única de velocidade (km/h → m/s).
#[must_use]
pub fn speed_kmh_to_ms(speed_kmh: f32) -> f32 {
    speed_kmh.clamp(0.0, 120.0) / 3.6
}

/// Conversão única da velocidade da cena para a força normalizada das nuvens (`0..20 m/s` → `0..1`).
#[must_use]
pub fn kmh_to_cloud_wind_strength(speed_kmh: f32) -> f32 {
    (speed_kmh_to_ms(speed_kmh) / CLOUD_WIND_REF_MS).clamp(0.0, 1.0)
}

/// Conversão única de ângulo em graus (0° = leste, anti-horário) para vetor unitário XY.
#[must_use]
pub fn wind_dir_vec(deg: f32) -> [f32; 2] {
    let rad = deg.to_radians();
    let (s, c) = rad.sin_cos();
    [c, s]
}

/// Ajusta uma frequência angular (rad/s) para que seja estritamente periódica em `loop_sec > 0`.
/// Quando `loop_sec <= 0`, devolve `base_omega` inalterada.
#[must_use]
pub fn quantize_omega(base_omega: f32, loop_sec: f32) -> f32 {
    if !(loop_sec > 1e-4 && loop_sec.is_finite()) {
        return base_omega;
    }
    let cycles = (base_omega * loop_sec / TAU).round().max(1.0);
    TAU * cycles / loop_sec
}

/// Avalia o fator multiplicador de rajada viajante no ponto `world_xy` e instante `time_sec`.
///
/// - `gust_amount == 0.0` → sempre `1.0` (vento estacionário constante).
/// - `loop_sec > 0.0` → frequências temporais quantizadas para `f(0) == f(loop_sec)` exato.
#[must_use]
pub fn eval_gust_factor(world_xy: [f32; 2], dir: [f32; 2], time_sec: f32, gust_amount: f32, loop_sec: f32) -> f32 {
    let g = gust_amount.clamp(0.0, 1.0);
    if g <= 1e-5 {
        return 1.0;
    }
    let perp = [-dir[1], dir[0]];
    let along = world_xy[0] * dir[0] + world_xy[1] * dir[1];
    let cross_v = world_xy[0] * perp[0] + world_xy[1] * perp[1];
    let omega_t = quantize_omega(GUST_TEMPORAL_OMEGA, loop_sec);
    let omega_c = quantize_omega(GUST_CROSS_OMEGA, loop_sec);
    let wave = (along * GUST_SPATIAL_K - time_sec * omega_t + (cross_v * 0.09 + time_sec * omega_c).sin() * 0.8).sin();
    // Em `gust = 0.3` (padrão), varia suavemente entre ~0.79 e ~1.21; em `gust = 1.0`, entre 0.30 e 1.70.
    1.0 + g * 0.70 * wave
}

/// Avalia o deslocamento local de um vértice de vegetação (espelho CPU de `gbuffer_instanced.wgsl`).
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn eval_vertex_wind_local(
    pos: [f32; 3],
    weights: [f32; 4],
    world_origin_xy: [f32; 2],
    min_z: f32,
    inv_height: f32,
    wind_amp: f32,
    wind_phase_01: f32,
    species: WindSpeciesKind,
    wind: &WindParams,
    time_sec: f32,
    dir: [f32; 2],
    lod2_simplified: bool,
) -> [f32; 3] {
    let strength = wind.intensity * wind_amp;
    if !wind.enabled || strength <= 1e-4 {
        return pos;
    }
    let h = ((pos[2] - min_z) * inv_height).clamp(0.0, 1.0);
    let [trunk_w, branch_w, leaf_w, _] = weights;
    if h <= 0.01 && trunk_w <= 1e-4 && branch_w <= 1e-4 && leaf_w <= 1e-4 {
        return pos;
    }

    let prof = species.profile();
    let phase = wind_phase_01 * TAU;
    let perp = [-dir[1], dir[0]];
    let wpos = [world_origin_xy[0] + pos[0], world_origin_xy[1] + pos[1]];
    let gust = eval_gust_factor(wpos, dir, time_sec, wind.gust, wind.loop_sec);

    let trunk_w_om = quantize_omega(prof.trunk_omega, wind.loop_sec);
    let branch_w_om = quantize_omega(prof.branch_omega, wind.loop_sec);
    let leaf_w_om = quantize_omega(prof.leaf_omega, wind.loop_sec);

    let lean_mag = (strength * strength * prof.lean_scale).min(0.55) * gust;
    let trunk_osc = (time_sec * trunk_w_om + phase).sin() * prof.trunk_amp * strength * gust;
    let trunk_along = (lean_mag + trunk_osc) * trunk_w;

    if lod2_simplified {
        let lod2_along = lean_mag * (trunk_w + 0.55 * branch_w) + trunk_osc * (trunk_w + 0.35 * branch_w);
        let dz = -0.35 * (lod2_along * lod2_along) / h.max(0.25);
        return [pos[0] + dir[0] * lod2_along, pos[1] + dir[1] * lod2_along, pos[2] + dz];
    }

    let branch_phase = phase + pos[0] * 1.15 + pos[1] * 0.95;
    let palm_fold = if prof.palm_fold > 0.0 {
        (strength * 0.55).clamp(0.0, 0.85) * prof.palm_fold * branch_w
    } else {
        0.0
    };
    let branch_osc = (time_sec * branch_w_om + branch_phase).sin() * prof.branch_amp * strength * gust * branch_w;
    let branch_perp = (time_sec * quantize_omega(prof.branch_omega * 0.83, wind.loop_sec) + branch_phase * 1.3).cos()
        * (prof.branch_amp * 0.625)
        * strength
        * gust
        * branch_w;

    let leaf_phase = phase + pos[0] * 4.3 + pos[1] * 3.7 + pos[2] * 2.5;
    let leaf_flutter = (time_sec * leaf_w_om + leaf_phase).sin() * prof.leaf_amp * strength * gust * leaf_w;
    let leaf_lift =
        (time_sec * quantize_omega(prof.leaf_omega * 0.90, wind.loop_sec) + leaf_phase * 1.17).cos() * (prof.leaf_amp * 0.44) * strength * gust * leaf_w;

    let total_along = trunk_along + branch_osc + palm_fold + 0.35 * lean_mag * branch_w;
    let total_perp = branch_perp + leaf_flutter;
    let dx = dir[0] * total_along + perp[0] * total_perp;
    let dy = dir[1] * total_along + perp[1] * total_perp;
    let horiz2 = dx * dx + dy * dy;
    let palm_droop = if prof.palm_fold > 0.0 {
        -(strength * 0.45).clamp(0.0, 0.6) * 0.08 * branch_w
    } else {
        0.0
    };
    let dz = -0.35 * horiz2 / h.max(0.25) + leaf_lift + palm_droop;
    [pos[0] + dx, pos[1] + dy, pos[2] + dz]
}

/// Matriz de balanço da instância girando em torno da base local `(0, 0, 0)` para o TLAS dinâmico.
/// Preserva o pé fixo no solo e aplica inclinação constante + oscilação modulada por rajada.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn eval_instance_sway_matrix(
    base_model: &Mat4,
    world_origin_xy: [f32; 2],
    wind_amp: f32,
    wind_phase_01: f32,
    species: WindSpeciesKind,
    wind: &WindParams,
    time_sec: f32,
    dir: [f32; 2],
    lod_scale: f32,
) -> Mat4 {
    let strength = wind.intensity * wind_amp * lod_scale.clamp(0.0, 1.0);
    if !wind.enabled || strength <= 1e-4 {
        return *base_model;
    }
    let prof = species.profile();
    let gust = eval_gust_factor(world_origin_xy, dir, time_sec, wind.gust, wind.loop_sec);
    let phase = wind_phase_01 * TAU;
    let trunk_om = quantize_omega(prof.trunk_omega, wind.loop_sec);
    let perp_om = quantize_omega(prof.trunk_omega * 0.78, wind.loop_sec);

    let lean_rad = ((strength * strength * prof.lean_scale * 0.32).min(prof.max_tilt_rad)) * gust;
    let osc_along = (time_sec * trunk_om + phase).sin() * prof.trunk_amp * 0.45 * strength * gust;
    let osc_perp = (time_sec * perp_om + phase * 1.37).cos() * prof.trunk_amp * 0.22 * strength * gust;

    let tilt_along = (lean_rad + osc_along).clamp(-prof.max_tilt_rad * 1.4, prof.max_tilt_rad * 1.4);
    let tilt_perp = osc_perp.clamp(-prof.max_tilt_rad * 0.6, prof.max_tilt_rad * 0.6);

    // Eixo horizontal de rotação no plano do mundo: inclinar +dir exige girar em torno de (-dir.y, dir.x, 0).
    let perp = [-dir[1], dir[0]];
    let rx = perp[0] * tilt_along + dir[0] * tilt_perp;
    let ry = perp[1] * tilt_along + dir[1] * tilt_perp;
    let angle = (rx * rx + ry * ry).sqrt();
    if angle <= 1e-6 {
        return *base_model;
    }
    let sway = rotation_around_xy_axis(rx / angle, ry / angle, angle);
    let origin = Vec3::new(base_model.0[12], base_model.0[13], base_model.0[14]);
    let mut shifted = *base_model;
    shifted.0[12] = 0.0;
    shifted.0[13] = 0.0;
    shifted.0[14] = 0.0;
    let mut out = sway * shifted;
    out.0[12] = origin.x;
    out.0[13] = origin.y;
    out.0[14] = origin.z;
    out
}

/// Avalia o deslocamento da lâmina de grama (espelho CPU de `grass.wgsl::grass_wind_disp`).
#[must_use]
pub fn eval_grass_blade_wind(root: [f32; 3], t_h: f32, height_m: f32, wind: &WindParams, time_sec: f32, dir: [f32; 2]) -> [f32; 3] {
    if !wind.enabled || wind.intensity <= 1e-4 || t_h <= 0.02 {
        return [0.0, 0.0, 0.0];
    }
    let proj = root[0] * dir[0] + root[1] * dir[1];
    let gust = eval_gust_factor([root[0], root[1]], dir, time_sec, wind.gust, wind.loop_sec);
    let om1 = quantize_omega(2.3, wind.loop_sec);
    let om2 = quantize_omega(3.4, wind.loop_sec);
    let wave = 0.65 * (proj * 1.15 - time_sec * om1).sin() + 0.35 * (root[0] * 2.1 - root[1] * 1.4 + time_sec * om2).cos();
    let lean = (wind.intensity * wind.intensity * 0.22).min(0.55) * gust;
    let osc = (0.35 + 0.65 * wave) * wind.intensity * 0.36 * gust;
    let amp = (lean + osc) * height_m * (t_h * t_h);
    let dip = -0.38 * amp.abs() * t_h;
    [dir[0] * amp, dir[1] * amp, dip]
}

fn rotation_around_xy_axis(ux: f32, uy: f32, angle: f32) -> Mat4 {
    let (s, c) = angle.sin_cos();
    let t = 1.0 - c;
    Mat4([
        t * ux * ux + c,
        t * ux * uy,
        -s * uy,
        0.0,
        t * ux * uy,
        t * uy * uy + c,
        s * ux,
        0.0,
        s * uy,
        -s * ux,
        c,
        0.0,
        0.0,
        0.0,
        0.0,
        1.0,
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_wind(speed_kmh: f32, gust: f32, loop_sec: f32) -> WindParams {
        WindParams {
            enabled: true,
            speed_kmh,
            intensity: (speed_kmh / 30.0).clamp(0.0, 2.5),
            dir: wind_dir_vec(20.0),
            follow_sun: false,
            time_sec: Some(0.0),
            gust,
            loop_sec,
            preview_live: false,
            motion_blur: true,
            animate_capture: true,
        }
    }

    #[test]
    fn conversao_coerente_com_nuvens_e_direcao() {
        assert!((speed_kmh_to_ms(0.0) - 0.0).abs() < 1e-6);
        assert!((speed_kmh_to_ms(36.0) - 10.0).abs() < 1e-5);
        assert!((speed_kmh_to_ms(72.0) - 20.0).abs() < 1e-5);
        assert!((kmh_to_cloud_wind_strength(0.0) - 0.0).abs() < 1e-6);
        assert!((kmh_to_cloud_wind_strength(36.0) - 0.5).abs() < 1e-5);
        assert!((kmh_to_cloud_wind_strength(72.0) - 1.0).abs() < 1e-5);
        assert!((kmh_to_cloud_wind_strength(120.0) - 1.0).abs() < 1e-5);

        let d0 = wind_dir_vec(0.0);
        let d90 = wind_dir_vec(90.0);
        let d180 = wind_dir_vec(180.0);
        assert!((d0[0] - 1.0).abs() < 1e-5 && d0[1].abs() < 1e-5);
        assert!(d90[0].abs() < 1e-5 && (d90[1] - 1.0).abs() < 1e-5);
        assert!((d180[0] + 1.0).abs() < 1e-5 && d180[1].abs() < 1e-5);
    }

    #[test]
    fn rajadas_constante_vs_modulada_e_defasagem_espacial() {
        let dir = wind_dir_vec(0.0);
        // Sem rajada: sempre 1.0 em qualquer posição/tempo.
        for t in [0.0, 1.3, 4.7] {
            assert!((eval_gust_factor([5.0, 2.0], dir, t, 0.0, 0.0) - 1.0).abs() < 1e-6);
        }
        // Com rajada: árvores a 15 m de distância ficam fora de fase.
        let g_a = eval_gust_factor([0.0, 0.0], dir, 1.2, 0.8, 0.0);
        let g_b = eval_gust_factor([15.0, 0.0], dir, 1.2, 0.8, 0.0);
        assert!((g_a - g_b).abs() > 0.05, "arvores a 15m deveriam estar defasadas: {g_a} vs {g_b}");
    }

    #[test]
    fn loop_sec_torna_todas_especies_e_grama_estritamente_periodicos() {
        for loop_sec in [2.0_f32, 4.0, 6.0] {
            let wind = sample_wind(30.0, 0.6, loop_sec);
            let dir = wind.dir;
            let gust0 = eval_gust_factor([4.5, -2.0], dir, 0.0, wind.gust, loop_sec);
            let gustn = eval_gust_factor([4.5, -2.0], dir, loop_sec, wind.gust, loop_sec);
            assert!((gust0 - gustn).abs() < 1e-5, "loop {loop_sec}s rajada não fechou: {gust0} vs {gustn}");
            for kind in [
                WindSpeciesKind::LargeTree,
                WindSpeciesKind::Palm,
                WindSpeciesKind::Shrub,
                WindSpeciesKind::Hedge,
                WindSpeciesKind::Grass,
            ] {
                let p0 = eval_vertex_wind_local(
                    [0.8, 0.3, 4.5],
                    [0.7, 0.8, 1.0, 0.85],
                    [2.0, -3.0],
                    0.0,
                    0.2,
                    1.0,
                    0.37,
                    kind,
                    &wind,
                    0.0,
                    dir,
                    false,
                );
                let pn = eval_vertex_wind_local(
                    [0.8, 0.3, 4.5],
                    [0.7, 0.8, 1.0, 0.85],
                    [2.0, -3.0],
                    0.0,
                    0.2,
                    1.0,
                    0.37,
                    kind,
                    &wind,
                    loop_sec,
                    dir,
                    false,
                );
                for c in 0..3 {
                    assert!(
                        (p0[c] - pn[c]).abs() < 1e-5,
                        "loop {loop_sec}s {kind:?} canal {c} não fechou: {} vs {}",
                        p0[c],
                        pn[c]
                    );
                }
                let base = Mat4::IDENTITY;
                let m0 = eval_instance_sway_matrix(&base, [2.0, -3.0], 1.0, 0.37, kind, &wind, 0.0, dir, 1.0);
                let mn = eval_instance_sway_matrix(&base, [2.0, -3.0], 1.0, 0.37, kind, &wind, loop_sec, dir, 1.0);
                for i in 0..16 {
                    assert!((m0.0[i] - mn.0[i]).abs() < 1e-5, "loop {loop_sec}s {kind:?} matriz[{i}] não fechou");
                }
            }
            let g0 = eval_grass_blade_wind([1.2, 3.4, 0.0], 1.0, 0.12, &wind, 0.0, dir);
            let gn = eval_grass_blade_wind([1.2, 3.4, 0.0], 1.0, 0.12, &wind, loop_sec, dir);
            for c in 0..3 {
                assert!((g0[c] - gn[c]).abs() < 1e-5, "loop {loop_sec}s grama canal {c} não fechou");
            }
        }
    }

    #[test]
    fn especies_apresentam_rigidez_e_amplitudes_distintas() {
        let wind = sample_wind(35.0, 0.3, 0.0);
        let dir = wind.dir;
        let eval_mag = |kind: WindSpeciesKind| -> f32 {
            let p = eval_vertex_wind_local(
                [0.5, 0.0, 4.0],
                [1.0, 1.0, 1.0, 1.0],
                [0.0, 0.0],
                0.0,
                0.25,
                1.0,
                0.1,
                kind,
                &wind,
                1.0,
                dir,
                false,
            );
            ((p[0] - 0.5).powi(2) + p[1].powi(2) + (p[2] - 4.0).powi(2)).sqrt()
        };
        let d_palm = eval_mag(WindSpeciesKind::Palm);
        let d_tree = eval_mag(WindSpeciesKind::LargeTree);
        let d_shrub = eval_mag(WindSpeciesKind::Shrub);
        let d_hedge = eval_mag(WindSpeciesKind::Hedge);
        assert!(d_palm > d_tree, "palmeira ({d_palm}) deveria balançar mais que árvore grande ({d_tree})");
        assert!(d_tree > d_shrub, "árvore grande ({d_tree}) deveria balançar mais que arbusto ({d_shrub})");
        assert!(d_shrub > d_hedge, "arbusto ({d_shrub}) deveria balançar mais que cerca viva ({d_hedge})");
    }
}
