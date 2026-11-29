//! Espelho em CPU do bias do caster e da visibilidade do receptor do CSM (W63).
//!
//! **Modelo.** O mapa da luz é ortográfico e reverse-Z: `d = (zmax − q)/depth_range`, onde
//! `q = dot(p, forward)` cresce **afastando-se** do sol (`forward` aponta do sol para a cena). Em
//! metros de `q` a comparação do `screen.wgsl` fica: o tap é bloqueador quando `q_mapa < q_receptor`
//! (o mapa está mais perto do sol); o bias do receptor subtrai de `q` (aproxima do sol) e o gap de
//! plano do PCSS também. O passe do mapa (`shadow.wgsl`) grava `q + const·texel + slopeScale·|∂q/∂pixel|`
//! — afastado do sol —, o que é o bias do *caster*.
//!
//! As duas metades (caster e receptor) são calibradas por texel da cascata; a de inclinação usa o
//! `tan θ` da normal **geométrica** (`shadow_bias::slope_tan_capped`). O espelho abaixo reproduz
//! `cascade_visibility` (PCSS/PCF de `screen.wgsl`) para os testes de CPU da ficha: plano inclinado
//! de 0° a 85° sem acne e painel de 18 mm com sombra contínua, sem vazamento.

use crate::params::{
    SHADOW_BLOCKER_MIN_TEXELS, SHADOW_BLOCKER_SEARCH_DEPTH_M, SHADOW_CASTER_CONST_TEXELS, SHADOW_CASTER_SLOPE_SCALE, SHADOW_CONST_BIAS_TEXELS,
    SHADOW_CONTACT_HARDENING, SHADOW_GEOM_FACING_FADE, SHADOW_LIGHT_TAN_MAX, SHADOW_NORMAL_OFFSET_MAX_M, SHADOW_NORMAL_OFFSET_TEXELS,
    SHADOW_PENUMBRA_MAX_TEXELS, SHADOW_SLOPE_BIAS_TEXELS, SHADOW_SLOPE_TAN_MAX,
};
use crate::shadow_bias::{slope_tan_capped, smoothstep};

/// Base da luz: `(right, up, forward)`, como em `shadow::LightBasis`/`screen.wgsl`.
pub type LightFrame = ([f32; 3], [f32; 3], [f32; 3]);

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn add_scaled(a: [f32; 3], b: [f32; 3], scale: f32) -> [f32; 3] {
    [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale]
}

/// Bias do caster (m) gravado no mapa: `const·texel + slopeScale·|∂q/∂pixel|`. Espelho de
/// `fs_shadow` (`shadow.wgsl`); `depth_slope_per_texel_m` é a variação de `q` por texel (1 pixel =
/// 1 texel do mapa ortográfico), já em metros.
#[must_use]
pub fn caster_bias_m(texel_world_m: f32, depth_slope_per_texel_m: f32) -> f32 {
    texel_world_m * SHADOW_CASTER_CONST_TEXELS + SHADOW_CASTER_SLOPE_SCALE * depth_slope_per_texel_m.abs()
}

/// Profundidade `q` (m) que o mapa guarda para um texel cujo plano está em `plane_depth_m`.
#[must_use]
pub fn caster_depth_m(plane_depth_m: f32, texel_world_m: f32, depth_slope_per_texel_m: f32) -> f32 {
    plane_depth_m + caster_bias_m(texel_world_m, depth_slope_per_texel_m)
}

/// Gate geométrico do `fs_direct`/`rt_shadow`: `smoothstep(0, fade, gn·sol)`. A normal facetada do
/// GBuffer aponta para a câmera; se ela também não aponta para o sol, a face vista é o lado de trás
/// da superfície e não recebe sol direto.
#[must_use]
pub fn geom_facing(geom_sun_cos: f32) -> f32 {
    smoothstep(0.0, SHADOW_GEOM_FACING_FADE, geom_sun_cos)
}

/// Parâmetros do receptor, espelho de `params_a`/`params_b` e dos taps do plano de qualidade.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ReceiverParams {
    /// `info.y` da cascata: tamanho do texel no mundo (m).
    pub texel_world: f32,
    pub normal_offset_texels: f32,
    pub const_bias_texels: f32,
    pub slope_bias_texels: f32,
    pub blocker_taps: u32,
    pub filter_taps: u32,
    pub blocker_min_texels: f32,
    pub blocker_search_depth_m: f32,
    pub penumbra_max_texels: f32,
    pub light_tan: f32,
    pub contact: f32,
    pub slope_tan_max: f32,
}

impl ReceiverParams {
    /// Preset `high`/`medium` (8 taps de bloqueador, 8 de filtro) com os números de `params.rs` e o
    /// `tan θ` do sol (`SHADOW_LIGHT_TAN_*`; o meio de `shadows.sharpness` é `light_tan(0.5)`).
    #[must_use]
    pub fn high(texel_world: f32, light_tan: f32) -> Self {
        Self {
            texel_world,
            normal_offset_texels: SHADOW_NORMAL_OFFSET_TEXELS,
            const_bias_texels: SHADOW_CONST_BIAS_TEXELS,
            slope_bias_texels: SHADOW_SLOPE_BIAS_TEXELS,
            blocker_taps: 8,
            filter_taps: 8,
            blocker_min_texels: SHADOW_BLOCKER_MIN_TEXELS,
            blocker_search_depth_m: SHADOW_BLOCKER_SEARCH_DEPTH_M,
            penumbra_max_texels: SHADOW_PENUMBRA_MAX_TEXELS,
            light_tan,
            contact: SHADOW_CONTACT_HARDENING,
            slope_tan_max: SHADOW_SLOPE_TAN_MAX,
        }
    }
}

/// `tan θ` do sol usado no espelho: o teto `SHADOW_LIGHT_TAN_MAX` (`shadows.sharpness = 0`), o caso
/// de mais taps e maior penumbra do PCSS.
pub const LIGHT_TAN_MAX_PENUMBRA: f32 = SHADOW_LIGHT_TAN_MAX;

/// Ponto `i` de um disco espiral de `count` amostras (raio em [0,1], ângulo áureo), rotacionado —
/// espelho de `spiral_offset` do `screen.wgsl`.
#[must_use]
pub fn spiral_offset(i: u32, count: u32, rot: f32) -> (f32, f32) {
    let fi = i as f32;
    let radius = ((fi + 0.5) / count.max(1) as f32).sqrt();
    let angle = fi * 2.399_963_2 + rot;
    (angle.cos() * radius, angle.sin() * radius)
}

/// `mix` de WGSL.
fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// PCF bilinear: pondera 4 texels pela posição fracionária (espelho de `lit_bilinear`).
fn lit_bilinear<F: Fn(i32, i32) -> f32>(map: &F, texel_u: f32, texel_v: f32, q_tap: f32) -> f32 {
    let base_fu = texel_u - 0.5;
    let base_fv = texel_v - 0.5;
    let base_u = base_fu.floor();
    let base_v = base_fv.floor();
    let fu = base_fu - base_u;
    let fv = base_fv - base_v;
    let (bu, bv) = (base_u as i32, base_v as i32);
    let lit = |du: i32, dv: i32| if map(bu + du, bv + dv) >= q_tap { 1.0 } else { 0.0 };
    let s00 = lit(0, 0);
    let s10 = lit(1, 0);
    let s01 = lit(0, 1);
    let s11 = lit(1, 1);
    mix(mix(s00, s10, fu), mix(s01, s11, fu), fv)
}

/// Visibilidade do sol num receptor (0 = completamente ocluído, 1 = iluminado), espelho de
/// `cascade_visibility` (`screen.wgsl`) com o bias do caster já embutido no `map`.
///
/// `world`/`normal`: ponto e normal **geométrica** (virada para o sol). `map(i, j)`: `q` gravado
/// (m) no texel `(i, j)` — o mapa é infinito (fora da cena, devolva um `q` muito grande).
/// `rot`: rotação do padrão de taps (o shader usa um hash do pixel).
#[must_use]
pub fn cascade_visibility<F>(world: [f32; 3], normal: [f32; 3], sun: [f32; 3], frame: LightFrame, rot: f32, params: &ReceiverParams, map: F) -> f32
where
    F: Fn(i32, i32) -> f32,
{
    let (right, up, forward) = frame;
    let texel = params.texel_world;
    let cos_t = dot(normal, sun).clamp(0.0, 1.0);
    let tan_t = slope_tan_capped(cos_t, params.slope_tan_max);
    // G-profissional (item e): inclinação direcional nos eixos da luz (sem flip de Y neste espelho,
    // pois `uv_v = dot(p, up) / texel` cresce ao longo de `+up`).
    let slope_u = -dot(right, normal) / cos_t.max(1e-3);
    let slope_v = -dot(up, normal) / cos_t.max(1e-3);
    let normal_offset_m = (texel * params.normal_offset_texels * tan_t).min(SHADOW_NORMAL_OFFSET_MAX_M);
    let p = add_scaled(world, normal, normal_offset_m);
    let uv_u = dot(p, right) / texel;
    let uv_v = dot(p, up) / texel;
    let bias_m = texel * (params.const_bias_texels + params.slope_bias_texels * tan_t);
    // q do receptor enviesado para o sol (q cresce afastando-se do sol).
    let q_rec = dot(p, forward) - bias_m;

    let tan_light = params.light_tan;
    let search_texels = (tan_light * params.blocker_search_depth_m / texel).clamp(params.blocker_min_texels, params.penumbra_max_texels);
    let blockers = params.blocker_taps;
    let blocker_steps = if blockers > 0 && search_texels > 3.0 {
        (blockers * 2).max(16)
    } else {
        blockers
    };
    let mut blocker_sum = 0.0;
    let mut blocker_count = 0.0;
    let q_center = map(uv_u.floor() as i32, uv_v.floor() as i32);
    if q_center < q_rec {
        blocker_sum += q_rec - q_center;
        blocker_count += 1.0;
    }
    for i in 0..blocker_steps {
        let (ox, oy) = spiral_offset(i, blocker_steps, rot);
        let offset_u = ox * search_texels;
        let offset_v = oy * search_texels;
        let q_s = map((uv_u + offset_u).floor() as i32, (uv_v + offset_v).floor() as i32);
        let distance_texels = (offset_u * offset_u + offset_v * offset_v).sqrt();
        let iso_gap_m = distance_texels * texel * tan_t;
        let dir_gap_m = ((offset_u * slope_u + offset_v * slope_v) * texel).clamp(0.0, iso_gap_m);
        let q_plane = q_rec - dir_gap_m;
        if q_s < q_plane {
            blocker_sum += q_plane - q_s;
            blocker_count += 1.0;
        }
    }
    if blocker_count < 0.5 {
        return 1.0;
    }
    let mean_gap_m = blocker_sum / blocker_count;
    let penumbra_m = params.contact * mean_gap_m * tan_light;
    let penumbra_texels = (penumbra_m / texel).clamp(1.0, params.penumbra_max_texels);
    let filters = params.filter_taps;
    if filters == 0 {
        return 1.0;
    }
    let long_penumbra = if penumbra_texels > 8.0 {
        (filters * 6).max(48)
    } else {
        (filters * 4).max(32)
    };
    let filter_steps = if penumbra_texels > 1.5 { long_penumbra } else { filters };
    let mut lit = 0.0;
    for i in 0..filter_steps {
        let (ox, oy) = spiral_offset(i, filter_steps, rot);
        let offset_u = ox * penumbra_texels;
        let offset_v = oy * penumbra_texels;
        let distance_texels = (offset_u * offset_u + offset_v * offset_v).sqrt();
        // `+0,5` texel cobre a vizinhança bilinear sobre a inclinação direcional, limitado pelo gap isotrópico.
        let iso_gap_m = (distance_texels + 1.0) * texel * tan_t;
        let bil_pad_m = 0.5 * texel * tan_t;
        let dir_gap_m = (((offset_u * slope_u + offset_v * slope_v) * texel).max(0.0) + bil_pad_m).min(iso_gap_m);
        let q_tap = q_rec - dir_gap_m;
        lit += lit_bilinear(&map, uv_u + offset_u, uv_v + offset_v, q_tap);
    }
    lit / filter_steps as f32
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shadow_bias::slope_tan_capped as tan_capped;

    /// Base da luz para o sol no zênite (`sun` aponta para +Z): `right = +X`, `up = +Y`,
    /// `forward = −Z` (a mesma de `shadow::light_basis`).
    fn zenith_frame() -> LightFrame {
        ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0])
    }

    /// Plano caster/receptor: `q = q0 + u·du + v·dv` (m) nos centros de texel, com o bias do caster
    /// gravado. `u`/`v` em texels.
    struct PlaneMap {
        q0: f32,
        du: f32,
        dv: f32,
        texel: f32,
    }

    impl PlaneMap {
        fn stored(&self, i: i32, j: i32) -> f32 {
            let u = i as f32 + 0.5;
            let v = j as f32 + 0.5;
            let plane = self.q0 + u * self.du + v * self.dv;
            caster_depth_m(plane, self.texel, self.du.abs().max(self.dv.abs()))
        }
    }

    #[test]
    fn bias_do_caster_bate_o_literal() {
        // texel 1 cm, plano a 45° (1 cm de q por texel): const 0 + slopeScale 1 × 0,01 = 0,01 m.
        assert!((caster_bias_m(0.01, 0.01) - 0.01).abs() < 1e-7);
        // Sem inclinação o bias constante é 0 (const = 0): o plano plano não muda de profundidade.
        assert!((caster_bias_m(0.01, 0.0) - 0.0).abs() < 1e-7);
        // O sinal do gradiente não importa (`abs`).
        assert!((caster_bias_m(0.01, -0.02) - 0.02).abs() < 1e-7);
        // O mapa grava q + bias: 0,500 + 0,010 = 0,510 m.
        assert!((caster_depth_m(0.5, 0.01, 0.01) - 0.51).abs() < 1e-7);
        assert_eq!((SHADOW_CASTER_CONST_TEXELS, SHADOW_CASTER_SLOPE_SCALE), (0.0, 1.0));
    }

    #[test]
    fn gate_geometrico_tem_os_literais() {
        // smoothstep(0; 0,02): 0 na face de trás/rasante, 0,5 em 0,01 e 1 a partir de 0,02.
        assert!((geom_facing(0.0) - 0.0).abs() < 1e-6);
        assert!((geom_facing(-0.02) - 0.0).abs() < 1e-6);
        assert!((geom_facing(0.01) - 0.5).abs() < 1e-6);
        assert!((geom_facing(0.02) - 1.0).abs() < 1e-6);
        assert!((geom_facing(-0.766) - 0.0).abs() < 1e-6);
        assert!((geom_facing(0.5) - 1.0).abs() < 1e-6);
    }

    #[test]
    fn plano_inclinado_de_0_a_85_graus_nao_tem_acne() {
        // Plano que passa na origem, normal n = (sen θ, 0, cos θ), sol no zênite. O mapa guarda o
        // próprio plano (o caso de auto-sombra): a variação por texel é du = texel·tan θ.
        let texel = 0.01_f32;
        let params = ReceiverParams::high(texel, LIGHT_TAN_MAX_PENUMBRA);
        let frame = zenith_frame();
        let sun = [0.0, 0.0, 1.0];
        for degrees in [0.0_f32, 5.0, 15.0, 30.0, 45.0, 60.0, 75.0, 85.0] {
            let theta = degrees.to_radians();
            let (sin, cos) = theta.sin_cos();
            let normal = [sin, 0.0, cos];
            let tan = tan_capped(cos, SHADOW_SLOPE_TAN_MAX);
            let map = PlaneMap {
                q0: 0.0,
                du: texel * tan,
                dv: 0.0,
                texel,
            };
            let stored = |i, j| map.stored(i, j);
            // Posições dentro do texel (inclusive negativas) e um erro de ±1 mm do GBuffer.
            for fu in [0.0_f32, 0.25, 0.5, 0.75, 0.999] {
                for fv in [0.0_f32, 0.5, 0.999] {
                    let u_m = (3.0 + fu) * texel;
                    let v_m = (2.0 + fv) * texel;
                    // Ponto do plano: z = −x·tan θ (sol no zênite, q = −z).
                    let world = [u_m, v_m, -u_m * tan];
                    for depth_error in [0.0_f32, 0.001, -0.001] {
                        let perturbed = [world[0], world[1], world[2] + depth_error];
                        let v = cascade_visibility(perturbed, normal, sun, frame, 0.7, &params, stored);
                        assert_eq!(v, 1.0, "acne em {degrees}°, f = ({fu}, {fv}), erro {depth_error}");
                    }
                }
            }
        }

        // O bias constante (1 texel) cobre uma face da mesma peça a 0,5 texel (5 mm) à frente do
        // receptor e ainda trata como bloqueador real o que está a 1,5 texel (15 mm): é a divisa
        // entre acne e oclusão de verdade.
        let flat = |near_m: f32| move |_i: i32, _j: i32| near_m;
        let horizontal = [0.0_f32, 0.0, 1.0];
        let half = cascade_visibility([0.0, 0.0, 0.0], horizontal, sun, frame, 0.4, &params, flat(-0.005));
        let one_and_half = cascade_visibility([0.0, 0.0, 0.0], horizontal, sun, frame, 0.4, &params, flat(-0.015));
        assert_eq!(half, 1.0, "0,5 texel à frente não pode virar auto-sombra");
        assert_eq!(one_and_half, 0.0, "1,5 texel à frente é bloqueador de verdade");

        // Controle negativo: sem o bias do receptor, a mesma face a 0,5 texel à frente vira
        // auto-sombra (visibilidade 0). É a acne que o bias constante remove.
        let zero_bias = ReceiverParams {
            const_bias_texels: 0.0,
            slope_bias_texels: 0.0,
            ..params
        };
        let acne = cascade_visibility([0.0, 0.0, 0.0], horizontal, sun, frame, 0.4, &zero_bias, flat(-0.005));
        assert_eq!(acne, 0.0, "controle negativo: sem bias a face a 0,5 texel à frente deveria sombrear");
    }

    /// Painel horizontal de 18 mm (`z ∈ [0, 0.018]`, `x,y ∈ [−1, 1]`) sobre o piso `z = 0`, sol no
    /// zênite. O mapa guarda a face de cima (como o pipeline sem corte de faces). Devolve `q` gravado.
    fn panel_map(texel: f32) -> impl Fn(i32, i32) -> f32 {
        move |i, j| {
            let u = (i as f32 + 0.5) * texel;
            let v = (j as f32 + 0.5) * texel;
            if u.abs() <= 1.0 && v.abs() <= 1.0 {
                // Face de cima em z = 0,018 ⇒ q = −0,018; horizontal ⇒ gradiente 0.
                caster_depth_m(-0.018, texel, 0.0)
            } else {
                // Fora do painel: o fundo do volume da luz.
                100.0
            }
        }
    }

    #[test]
    fn painel_de_18_mm_projeta_sombra_continua_sem_faixas() {
        let texel = 0.01_f32;
        let params = ReceiverParams::high(texel, LIGHT_TAN_MAX_PENUMBRA);
        let frame = zenith_frame();
        let sun = [0.0, 0.0, 1.0];
        let map = panel_map(texel);
        // Piso (z = 0): longe da borda (≥ 2 texels) a sombra é total e contínua — 441 amostras
        // dentro do painel, todas em 0 (sem faixas iluminadas).
        let mut dark = 0;
        for ix in -19..=19 {
            for iy in -19..=19 {
                let x = ix as f32 * 0.05;
                let y = iy as f32 * 0.05;
                let v = cascade_visibility([x, y, 0.0], [0.0, 0.0, 1.0], sun, frame, 0.3, &params, &map);
                assert_eq!(v, 0.0, "vazamento/faixa no piso sob o painel em ({x}, {y})");
                dark += 1;
            }
        }
        assert_eq!(dark, 39 * 39);
        // Fora do painel (≥ 2 texels além da borda) o piso está iluminado.
        for (x, y) in [(1.05_f32, 0.0_f32), (-1.05, 0.0), (0.0, 1.05), (1.2, -0.7)] {
            let v = cascade_visibility([x, y, 0.0], [0.0, 0.0, 1.0], sun, frame, 0.3, &params, &map);
            assert_eq!(v, 1.0, "piso fora do painel em ({x}, {y}) não recebe sol");
        }
        // A face de CIMA do painel não se auto-sombra (o caster está na própria face): 121 amostras
        // sub-texel em 1,0 — sem listras de acne.
        let mut lit = 0;
        for ix in -5..=5 {
            for iy in -5..=5 {
                let x = ix as f32 * 0.17 + 0.003;
                let y = iy as f32 * 0.17;
                let v = cascade_visibility([x, y, 0.018], [0.0, 0.0, 1.0], sun, frame, 0.9, &params, &map);
                assert_eq!(v, 1.0, "acne na face de cima do painel em ({x}, {y})");
                lit += 1;
            }
        }
        assert_eq!(lit, 11 * 11);
    }

    #[test]
    fn espelho_e_deterministico_em_tres_execucoes() {
        let texel = 0.01_f32;
        let params = ReceiverParams::high(texel, LIGHT_TAN_MAX_PENUMBRA);
        let frame = zenith_frame();
        let sun = [0.0, 0.0, 1.0];
        let map = panel_map(texel);
        let run = || cascade_visibility([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], sun, frame, 1.3, &params, &map);
        let (a, b, c) = (run(), run(), run());
        assert_eq!(a, b);
        assert_eq!(b, c);
        assert_eq!(a, 0.0);
    }

    #[test]
    fn juncao_parede_telhado_em_previa_1024_nao_vaza_sol() {
        // Simula a geometria típica da prévia `balanced` (1024², texel ~15 mm) sob cobertura fina:
        // parede vertical em x = 0 (n = (-1, 0, 0)) sob laje/telhado fino com face superior em z = 0,08 m.
        // Antes da correção (sem texel central e com plane_gap isotrópico em todos os taps da espiral),
        // o topo da parede imediatamente abaixo do telhado recebia sol direto como faixa branca fina.
        let raw_sun = [-0.549_f32, -0.036, 0.835];
        let len = (raw_sun[0] * raw_sun[0] + raw_sun[1] * raw_sun[1] + raw_sun[2] * raw_sun[2]).sqrt();
        let sun = [raw_sun[0] / len, raw_sun[1] / len, raw_sun[2] / len];
        let basis = crate::shadow::light_basis(sun).expect("base solar válida");
        let to_f32 = |v: [f64; 3]| [v[0] as f32, v[1] as f32, v[2] as f32];
        let frame = (to_f32(basis.right), to_f32(basis.up), to_f32(basis.forward));
        let (right, up, forward) = frame;

        let texel = 0.015_f32;
        let params = ReceiverParams {
            blocker_taps: 4,
            filter_taps: 4,
            ..ReceiverParams::high(texel, crate::shadow::light_tan(0.5))
        };
        let wall_normal = [-1.0_f32, 0.0, 0.0];
        let tan_roof = (1.0 - sun[2] * sun[2]).max(0.0).sqrt() / sun[2];
        let tan_wall = tan_capped(dot(wall_normal, sun), SHADOW_SLOPE_TAN_MAX);

        let roof_and_wall = |i: i32, j: i32| {
            let u = (i as f32 + 0.5) * texel;
            let v = (j as f32 + 0.5) * texel;
            let q_roof = (0.08 - (u * right[2] + v * up[2])) / forward[2];
            let x_roof = u * right[0] + v * up[0] + q_roof * forward[0];
            let q_wall = -(u * right[0] + v * up[0]) / forward[0];
            let z_wall = u * right[2] + v * up[2] + q_wall * forward[2];
            let mut best = 100.0_f32;
            if x_roof <= 0.5 {
                best = best.min(caster_depth_m(q_roof, texel, texel * tan_roof));
            }
            if z_wall <= 0.0 {
                best = best.min(caster_depth_m(q_wall, texel, texel * tan_wall));
            }
            best
        };

        for z in [-0.02_f32, -0.04, -0.08] {
            let vis = cascade_visibility([0.0, 0.0, z], wall_normal, sun, frame, 0.4, &params, roof_and_wall);
            assert_eq!(vis, 0.0, "vazamento de sol na junção parede/teto em z={z} ({vis})");
        }

        // Controle positivo: a mesma parede sem cobertura acima segue iluminada sem auto-sombra.
        let bare_wall = |i: i32, j: i32| {
            let u = (i as f32 + 0.5) * texel;
            let v = (j as f32 + 0.5) * texel;
            let q_wall = -(u * right[0] + v * up[0]) / forward[0];
            caster_depth_m(q_wall, texel, texel * tan_wall)
        };
        let vis_lit = cascade_visibility([0.0, 0.0, -1.0], wall_normal, sun, frame, 0.4, &params, bare_wall);
        assert_eq!(vis_lit, 1.0, "parede exposta ao sol não pode gerar acne ({vis_lit})");
    }
}
