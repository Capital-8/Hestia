//! Referência em CPU da sombra das luzes de área (W22a; espelho de `rt/rt_area_shadow.wgsl`).
//!
//! Para cada ponto visível, `n` pontos determinísticos sobre a **área** do emissor (retângulo ou
//! disco) e um raio any-hit de cada um até o ponto, contra o **mesmo BVH** e com o **mesmo desvio de
//! origem** (`RT_ORIGIN_OFFSET_*` / `RT_T_MIN_*`) da sombra das luzes pontual/spot
//! ([`crate::light_shadow_cpu`]). A visibilidade é a fração de raios sem oclusão, em `[0, 1]`.
//!
//! Semente: [`area_shadow_rotation`] reproduz `pixel_hash` do WGSL (multiplicada por `τ`), então o
//! GPU e a CPU amostram **os mesmos** pontos para o mesmo pixel. Com `samples = 1` a amostra é o
//! centro do emissor (sombra dura) e o resultado é `0` ou `1`.
//!
//! Módulo puro (sem GPU, rede ou aleatoriedade): o mesmo caso sempre devolve o mesmo valor.

use render_core::Bvh;

use crate::area_lights::{GpuAreaLight, AREA_LIGHT_SHAPE_DISC};
use crate::area_lights_cpu::area_light_basis;
use crate::params::{RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DEPTH, RT_ORIGIN_OFFSET_PER_DIST, RT_T_MIN_BASE_M, RT_T_MIN_PER_DEPTH};

/// `τ` (o WGSL usa `TAU` na rotação da semente).
pub const AREA_SHADOW_TAU: f32 = std::f32::consts::TAU;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §2.2 — constantes irracionais da sequência de amostras; as mesmas
// do WGSL (`AREA_SHADOW_GOLDEN_FRACTION` / `AREA_SHADOW_SECOND_FRACTION`), comparadas pelo teste de naga.
pub const AREA_SHADOW_GOLDEN_FRACTION: f32 = 0.618_034;
pub const AREA_SHADOW_SECOND_FRACTION: f32 = 0.754_877_7;

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn length(a: [f32; 3]) -> f32 {
    dot(a, a).sqrt()
}

fn normalize(a: [f32; 3]) -> [f32; 3] {
    let len = length(a);
    if len.is_nan() || len <= 0.0 {
        return [0.0, 0.0, 0.0];
    }
    [a[0] / len, a[1] / len, a[2] / len]
}

/// Rotação da semente de um pixel, em `[0, 1)` — espelho exato de `pixel_hash` do WGSL (inteiros de
/// 32 bits com estouro modular) multiplicado por `τ` no shader.
#[must_use]
pub fn area_shadow_rotation(px: u32, py: u32) -> f32 {
    let mut h = px.wrapping_mul(374_761_393).wrapping_add(py.wrapping_mul(668_265_263));
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    h ^= h >> 16;
    h as f32 * (1.0 / 4_294_967_296.0)
}

/// Ponto emissor `i` de `n` sobre a área da luz (espelho de `area_shadow_sample`).
#[must_use]
pub fn area_shadow_sample(light: &GpuAreaLight, i: u32, n: u32, rotation: f32) -> [f32; 3] {
    let center = [light.pos_halfw[0], light.pos_halfw[1], light.pos_halfw[2]];
    if n <= 1 {
        return center;
    }
    let dir = normalize([light.dir_halfh[0], light.dir_halfh[1], light.dir_halfh[2]]);
    let basis = area_light_basis(dir);
    let u1 = (fract((i as f32 + 0.5) / n as f32 + rotation)).rem_euclid(1.0);
    let u2 = fract(i as f32 * AREA_SHADOW_GOLDEN_FRACTION + rotation * AREA_SHADOW_SECOND_FRACTION).rem_euclid(1.0);
    if light.info[0] == AREA_LIGHT_SHAPE_DISC {
        let radius = light.pos_halfw[3] * u1.sqrt();
        let phi = AREA_SHADOW_TAU * u2;
        let r = [basis.right[0] * radius, basis.right[1] * radius, basis.right[2] * radius];
        let u = [basis.up[0] * radius, basis.up[1] * radius, basis.up[2] * radius];
        return [
            center[0] + r[0] * phi.cos() + u[0] * phi.sin(),
            center[1] + r[1] * phi.cos() + u[1] * phi.sin(),
            center[2] + r[2] * phi.cos() + u[2] * phi.sin(),
        ];
    }
    let half_w = light.pos_halfw[3];
    let half_h = light.dir_halfh[3];
    let sx = (2.0 * u1 - 1.0) * half_w;
    let sy = (2.0 * u2 - 1.0) * half_h;
    [
        center[0] + basis.right[0] * sx + basis.up[0] * sy,
        center[1] + basis.right[1] * sx + basis.up[1] * sy,
        center[2] + basis.right[2] * sx + basis.up[2] * sy,
    ]
}

/// `true` se o BVH bloqueia o segmento da origem até o ponto emissor.
#[must_use]
pub fn area_shadow_occluded(bvh: &Bvh, positions: &[[f32; 3]], indices: &[u32], origin: [f32; 3], target: [f32; 3], t_min: f32) -> bool {
    let to_target = [target[0] - origin[0], target[1] - origin[1], target[2] - origin[2]];
    let dist = length(to_target);
    if dist.is_nan() || dist <= t_min {
        return false;
    }
    let dir = [to_target[0] / dist, to_target[1] / dist, to_target[2] / dist];
    let limit = dist - t_min;
    bvh.intersect(positions, indices, origin, dir, limit).is_some()
}

/// Visibilidade média em `[0, 1]` da luz de área vista do ponto `surface` da cena.
///
/// `geom_normal` é a normal geométrica do GBuffer e `z_view` a profundidade linear positiva da
/// câmera (as duas entram no desvio da origem e no `t_min`, como na sombra das pontuais). A porta
/// `N·L` usa a direção até o **centro** do emissor, exatamente como o WGSL: sem `N·L` positivo o
/// valor é `1.0` (a máscara não apaga a luz; o `fs_direct` já não a soma).
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn area_shadow_visibility(
    bvh: &Bvh,
    positions: &[[f32; 3]],
    indices: &[u32],
    surface: [f32; 3],
    geom_normal: [f32; 3],
    z_view: f32,
    light: &GpuAreaLight,
    samples: u32,
    rotation: f32,
) -> f32 {
    let center = [light.pos_halfw[0], light.pos_halfw[1], light.pos_halfw[2]];
    let to_center = [center[0] - surface[0], center[1] - surface[1], center[2] - surface[2]];
    let to_center_len = length(to_center);
    if to_center_len.is_nan() || to_center_len <= 0.0 {
        return 1.0;
    }
    let dir_center = [to_center[0] / to_center_len, to_center[1] / to_center_len, to_center[2] / to_center_len];
    if dot(geom_normal, dir_center) <= 0.0 {
        return 1.0;
    }
    let offset = RT_ORIGIN_OFFSET_BASE_M + length(surface) * RT_ORIGIN_OFFSET_PER_DIST + z_view.abs() * RT_ORIGIN_OFFSET_PER_DEPTH;
    let origin = [
        surface[0] + geom_normal[0] * offset,
        surface[1] + geom_normal[1] * offset,
        surface[2] + geom_normal[2] * offset,
    ];
    let t_min = RT_T_MIN_BASE_M + z_view.abs() * RT_T_MIN_PER_DEPTH;
    let n = samples.max(1);
    let mut blocked = 0u32;
    for i in 0..n {
        let target = area_shadow_sample(light, i, n, rotation);
        if area_shadow_occluded(bvh, positions, indices, origin, target, t_min) {
            blocked += 1;
        }
    }
    1.0 - blocked as f32 / n as f32
}

/// `fract` do WGSL: `x - floor(x)` (positivo para `x ≥ 0`; aqui a rotação já é `0…1`).
fn fract(x: f32) -> f32 {
    x - x.floor()
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{LightKind, SceneLight};
    use render_core::Vec3;

    use crate::area_lights::resolve_area_lights;

    /// Prateleira horizontal em `z = 0,5` cobrindo `x ≤ 0` (dois triângulos): metade do emissor
    /// acima do ponto fica bloqueada.
    fn prateleira() -> (Vec<[f32; 3]>, Vec<u32>) {
        let positions = vec![[-2.0, -2.0, 0.5], [0.0, -2.0, 0.5], [0.0, 2.0, 0.5], [-2.0, 2.0, 0.5]];
        (positions, vec![0, 1, 2, 0, 2, 3])
    }

    /// Parede vertical em `x = 0` cobrindo `y, z ∈ [−4, 4] × [−1, 3]`.
    fn parede_em_x0() -> (Vec<[f32; 3]>, Vec<u32>) {
        let positions = vec![[0.0, -4.0, -1.0], [0.0, 4.0, -1.0], [0.0, 4.0, 3.0], [0.0, -4.0, 3.0]];
        (positions, vec![0, 1, 2, 0, 2, 3])
    }

    /// Retângulo 1 × 1 m em `(0, 0, 1)` com eixo `−z` (para baixo).
    fn retangulo_1m() -> GpuAreaLight {
        let light = SceneLight {
            id: "area".to_owned(),
            kind: LightKind::Area,
            position: Vec3::new(0.0, 0.0, 1.0),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffffff".to_owned(),
            intensity: 1.0,
            unit: "cd/m2".to_owned(),
            width: Some(1.0),
            height: Some(1.0),
            ..SceneLight::default()
        };
        resolve_area_lights(&[light], 1).lights[0]
    }

    #[test]
    fn parede_entre_a_luz_e_o_ponto_devolve_zero() {
        let (positions, indices) = parede_em_x0();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
        let mut light = retangulo_1m();
        // Emissor do outro lado da parede, no plano x = 1,5 emitindo para −x.
        light.pos_halfw = [1.5, 0.0, 0.0, 0.5];
        light.dir_halfh = [-1.0, 0.0, 0.0, 0.5];
        let visible = area_shadow_visibility(&bvh, &positions, &indices, [-1.0, 0.0, 0.0], [1.0, 0.0, 0.0], 1.0, &light, 16, 0.0);
        assert_eq!(visible, 0.0);
    }

    #[test]
    fn sem_parede_entre_os_dois_devolve_um() {
        let (positions, indices) = parede_em_x0();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
        let mut light = retangulo_1m();
        light.pos_halfw = [2.0, 0.0, 0.0, 0.5];
        light.dir_halfh = [-1.0, 0.0, 0.0, 0.5];
        let visible = area_shadow_visibility(&bvh, &positions, &indices, [1.0, 0.0, 0.0], [1.0, 0.0, 0.0], 1.0, &light, 16, 0.0);
        assert_eq!(visible, 1.0);
    }

    #[test]
    fn meia_obstrucao_devolve_meio_com_tolerancia_literal() {
        // Prateleira em z = 0,5 cobrindo x ≤ 0; com `rotation = 0` e 16 amostras, exatamente 8 pontos
        // do emissor ficam do lado x > 0 e 8 do lado x < 0 (grade estratificada de passo 1/16).
        let (positions, indices) = prateleira();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da prateleira");
        let light = retangulo_1m();
        let visible = area_shadow_visibility(&bvh, &positions, &indices, [0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 1.0, &light, 16, 0.0);
        assert!((visible - 0.5).abs() <= 0.0625, "visibilidade = {visible}");
        assert_eq!(visible, 0.5, "com rotação 0 a grade é simétrica: exatamente 8 de 16");

        // Uma obstrução menor que o emissor dá um valor estritamente entre 0 e 1.
        let semi = area_shadow_visibility(&bvh, &positions, &indices, [0.25, 0.0, 0.0], [0.0, 0.0, 1.0], 1.0, &light, 16, 0.0);
        assert!(semi > 0.0 && semi < 1.0, "visibilidade parcial = {semi}");
    }

    #[test]
    fn uma_amostra_e_o_centro_e_da_sombra_dura() {
        // Sem oclusão: 1. Com a prateleira na metade e uma amostra: o centro do emissor não é
        // bloqueado (o centro está no plano x = 0, acima da prateleira), então 1.
        let (positions, indices) = prateleira();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da prateleira");
        let light = retangulo_1m();
        let sample = area_shadow_sample(&light, 0, 1, 0.7);
        assert_eq!(sample, [0.0, 0.0, 1.0], "n = 1 é o centro, sem rotação");
        let visible = area_shadow_visibility(&bvh, &positions, &indices, [0.1, 0.0, 0.0], [0.0, 0.0, 1.0], 1.0, &light, 1, 0.7);
        assert_eq!(visible, 1.0);
    }

    #[test]
    fn disco_amostra_dentro_do_raio() {
        use crate::area_lights::GpuAreaLight;
        let disc = GpuAreaLight::disc([0.0, 0.0, 2.0], [0.0, 0.0, -1.0], 0.5, [1.0, 1.0, 1.0], 1.0).expect("disco");
        for i in 0..32 {
            let p = area_shadow_sample(&disc, i, 32, 0.25);
            let dx = p[0];
            let dy = p[1];
            assert!((dx * dx + dy * dy).sqrt() <= 0.5 + 1.0e-6, "amostra {i} fora do raio: {p:?}");
            assert!((p[2] - 2.0).abs() < 1.0e-6, "amostra fora do plano do disco: {p:?}");
        }
    }

    #[test]
    fn parede_atras_do_emissor_nao_bloqueia() {
        // Parede em x = 0, ponto em x = −1 e emissor todo em x < 0: a parede fica do outro lado.
        let (positions, indices) = parede_em_x0();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
        let mut light = retangulo_1m();
        light.pos_halfw = [-1.5, 0.0, 0.0, 0.5];
        light.dir_halfh = [-1.0, 0.0, 0.0, 0.5];
        let visible = area_shadow_visibility(&bvh, &positions, &indices, [-3.0, 0.0, 0.0], [1.0, 0.0, 0.0], 1.0, &light, 8, 0.0);
        assert_eq!(visible, 1.0);
    }

    #[test]
    fn sem_n_dot_l_o_ponto_nao_recebe_a_luz() {
        let (positions, indices) = prateleira();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da prateleira");
        let light = retangulo_1m();
        let visible = area_shadow_visibility(&bvh, &positions, &indices, [0.0, 0.0, 0.0], [0.0, 0.0, -1.0], 1.0, &light, 16, 0.0);
        assert_eq!(visible, 1.0, "normal virada para baixo: nenhum raio, máscara neutra");
    }

    #[test]
    fn semente_do_pixel_e_a_mesma_do_wgsl_e_e_deterministica() {
        // Valores literais de `pixel_hash` (a mesma conta de inteiros do WGSL), em bits de f32.
        assert_eq!(area_shadow_rotation(0, 0), 0.0);
        assert_eq!(area_shadow_rotation(1, 0).to_bits(), 0x3f02_1472);
        assert_eq!(area_shadow_rotation(7, 3).to_bits(), 0x3f1f_3f6a);
        assert_eq!(area_shadow_rotation(1920, 1080).to_bits(), 0x3f12_d5c9);
        let (positions, indices) = prateleira();
        let bvh = Bvh::build(&positions, &indices).expect("BVH da prateleira");
        let light = retangulo_1m();
        let run = || {
            area_shadow_visibility(
                &bvh,
                &positions,
                &indices,
                [0.0, 0.0, 0.0],
                [0.0, 0.0, 1.0],
                1.0,
                &light,
                16,
                area_shadow_rotation(7, 3),
            )
        };
        let first = run();
        assert_eq!(run(), first);
        assert_eq!(run(), first);
    }
}
