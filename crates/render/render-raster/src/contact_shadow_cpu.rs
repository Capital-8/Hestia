//! Espelho CPU do traço de contato em espaço de tela (W53: `contact_shadow.rs` +
//! `shaders/contact_shadow.wgsl`).
//!
//! O traço é curto (0,3 m por padrão), na direção da luz, com 8–12 passos no depth buffer. Em cada
//! passo o ponto do raio é projetado pela mesma view-projection do GBuffer; a profundidade linear da
//! cena é comparada com a do ponto do raio e, se a cena está mais perto da câmera por mais que a
//! espessura, o receptor está ocluído. O resultado escurece só o termo daquela luz (o `fs_direct`
//! compõe com `min(CSM/RT, contato)`), portanto a sombra de contato nunca clareia uma sombra já
//! resolvida.
//!
//! A função é genérica em `project`/`scene_depth` para os testes montarem uma cena de caixas
//! analítica (sem GPU). Os números vêm de `params.rs`; a mesma ordem de operações está no WGSL.

use crate::params::{
    CONTACT_SHADOW_DISTANCE_M, CONTACT_SHADOW_FADE_START, CONTACT_SHADOW_NORMAL_BIAS_M, CONTACT_SHADOW_STEPS, CONTACT_SHADOW_THICKNESS_M,
    CONTACT_SHADOW_THICKNESS_PER_M,
};

/// Parâmetros do traço (espelho de `ContactShadowUniform`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ContactTrace {
    /// Alcance do traço na direção da luz (m).
    pub distance: f32,
    /// Passos por raio (8–12 no padrão).
    pub steps: u32,
    /// Espessura mínima de um oclusor (m).
    pub thickness: f32,
    /// Espessura proporcional à profundidade linear da cena (m/m).
    pub thickness_per_m: f32,
    /// Deslocamento da origem ao longo da normal (m).
    pub normal_bias: f32,
    /// Fração do alcance em que a oclusão começa a esmaecer.
    pub fade_start: f32,
}

impl Default for ContactTrace {
    fn default() -> Self {
        Self {
            distance: CONTACT_SHADOW_DISTANCE_M,
            steps: CONTACT_SHADOW_STEPS,
            thickness: CONTACT_SHADOW_THICKNESS_M,
            thickness_per_m: CONTACT_SHADOW_THICKNESS_PER_M,
            normal_bias: CONTACT_SHADOW_NORMAL_BIAS_M,
            fade_start: CONTACT_SHADOW_FADE_START,
        }
    }
}

/// Ponto do raio projetado: pixel do GBuffer e profundidade linear (mesma convenção do shader).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Projected {
    pub pixel: [i32; 2],
    pub linear_depth: f32,
}

/// `smoothstep` de WGSL/GLSL (Hermite), com o mesmo tratamento de intervalo nulo.
#[must_use]
pub fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let span = edge1 - edge0;
    if span.abs() <= f32::EPSILON {
        return if x < edge0 { 0.0 } else { 1.0 };
    }
    let t = ((x - edge0) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Traço de contato: devolve a visibilidade em `[0, 1]` (1 = livre, 0 = ocluído).
///
/// `project` devolve `None` quando o ponto do raio sai da tela ou fica atrás da câmera (o laço para:
/// não há como testar a continuação). `scene_depth` devolve a profundidade linear do GBuffer no
/// pixel (`None` = céu, o passo não oclui e o traço continua).
pub fn trace_contact<F, G>(origin: [f32; 3], direction: [f32; 3], max_distance: f32, trace: ContactTrace, project: F, scene_depth: G) -> f32
where
    F: Fn([f32; 3]) -> Option<Projected>,
    G: Fn([i32; 2]) -> Option<f32>,
{
    let steps = trace.steps.max(1);
    let mut visibility = 1.0_f32;
    for step in 0..steps {
        let t = max_distance * (step as f32 + 1.0) / steps as f32;
        let q = [origin[0] + direction[0] * t, origin[1] + direction[1] * t, origin[2] + direction[2] * t];
        let Some(projected) = project(q) else {
            break;
        };
        let Some(z_scene) = scene_depth(projected.pixel) else {
            continue;
        };
        let thickness = trace.thickness + trace.thickness_per_m * projected.linear_depth;
        if z_scene < projected.linear_depth - thickness {
            // Borda suave no fim do raio: um oclusor perto do alcance máximo escurece pouco.
            let fade = 1.0 - smoothstep(trace.fade_start * max_distance, max_distance, t);
            visibility = visibility.min(1.0 - fade);
        }
    }
    visibility.clamp(0.0, 1.0)
}

/// Visibilidade de contato de uma luz: recusa o traço quando a luz está atrás da superfície
/// (`n·l ≤ 0`, o mesmo teste do `fs_direct`) e desloca a origem pela normal geométrica.
///
/// Para uma luz pontual, `max_distance` deve ser `min(CONTACT_SHADOW_DISTANCE_M, distância até a luz)`.
pub fn contact_visibility<F, G>(
    surface: [f32; 3],
    normal: [f32; 3],
    direction: [f32; 3],
    max_distance: f32,
    trace: ContactTrace,
    project: F,
    scene_depth: G,
) -> f32
where
    F: Fn([f32; 3]) -> Option<Projected>,
    G: Fn([i32; 2]) -> Option<f32>,
{
    let n_dot_l = normal[0] * direction[0] + normal[1] * direction[1] + normal[2] * direction[2];
    if n_dot_l <= 0.0 || !max_distance.is_finite() || max_distance <= 0.0 {
        return 1.0;
    }
    let origin = [
        surface[0] + normal[0] * trace.normal_bias,
        surface[1] + normal[1] * trace.normal_bias,
        surface[2] + normal[2] * trace.normal_bias,
    ];
    trace_contact(origin, direction, max_distance.min(trace.distance), trace, project, scene_depth)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Câmera pinhole olhando para −Z a partir da origem (o mesmo recorte do teste de caixas).
    const WIDTH: usize = 256;
    const HEIGHT: usize = 256;
    const FOCAL: f32 = 200.0;

    #[derive(Clone, Copy)]
    struct Aabb {
        min: [f32; 3],
        max: [f32; 3],
    }

    /// Cena de caixas: piso fino em `y = −1,5` e uma caixa em pé sobre ele.
    struct BoxScene {
        boxes: [Aabb; 2],
    }

    impl BoxScene {
        fn new() -> Self {
            Self {
                boxes: [
                    // Piso: topo em y = −1,5.
                    Aabb {
                        min: [-3.0, -1.55, -6.0],
                        max: [3.0, -1.5, -2.0],
                    },
                    // Caixa de 0,5 × 0,6 × 0,5 m sobre o piso.
                    Aabb {
                        min: [0.2, -1.5, -4.2],
                        max: [0.7, -0.9, -3.7],
                    },
                ],
            }
        }

        /// Projeção pinhole: pixel inteiro e profundidade linear `−z`.
        fn project(&self, p: [f32; 3]) -> Option<Projected> {
            let z = -p[2];
            if z <= 1e-4 {
                return None;
            }
            let px = WIDTH as f32 * 0.5 + p[0] / z * FOCAL;
            let py = HEIGHT as f32 * 0.5 - p[1] / z * FOCAL;
            if !(0.0..WIDTH as f32).contains(&px) || !(0.0..HEIGHT as f32).contains(&py) {
                return None;
            }
            Some(Projected {
                pixel: [px.floor() as i32, py.floor() as i32],
                linear_depth: z,
            })
        }

        /// Profundidade linear da cena no pixel (raio da câmera contra as caixas; `None` = céu).
        fn scene_depth(&self, pixel: [i32; 2]) -> Option<f32> {
            let dir = [
                (pixel[0] as f32 + 0.5 - WIDTH as f32 * 0.5) / FOCAL,
                -(pixel[1] as f32 + 0.5 - HEIGHT as f32 * 0.5) / FOCAL,
                -1.0,
            ];
            let mut nearest = f32::INFINITY;
            for cube in &self.boxes {
                if let Some(t) = ray_aabb([0.0; 3], dir, *cube) {
                    nearest = nearest.min(t);
                }
            }
            // `dir.z = −1`, então o parâmetro t já é a profundidade linear `−z`.
            nearest.is_finite().then_some(nearest)
        }
    }

    /// Interseção raio–AABB (slabs), com origem em `o` e direção `d` (pode não ser unitária).
    fn ray_aabb(o: [f32; 3], d: [f32; 3], cube: Aabb) -> Option<f32> {
        let mut t_min = 0.0_f32;
        let mut t_max = f32::INFINITY;
        for axis in 0..3 {
            if d[axis].abs() < 1e-9 {
                if o[axis] < cube.min[axis] || o[axis] > cube.max[axis] {
                    return None;
                }
                continue;
            }
            let inv = 1.0 / d[axis];
            let mut t0 = (cube.min[axis] - o[axis]) * inv;
            let mut t1 = (cube.max[axis] - o[axis]) * inv;
            if t0 > t1 {
                std::mem::swap(&mut t0, &mut t1);
            }
            t_min = t_min.max(t0);
            t_max = t_max.min(t1);
            if t_min > t_max {
                return None;
            }
        }
        (t_max > 0.0).then_some(t_min.max(0.0))
    }

    fn normalize(v: [f32; 3]) -> [f32; 3] {
        let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        [v[0] / len, v[1] / len, v[2] / len]
    }

    /// Sol vindo da esquerda e de cima: o raio do piso sobe para −X.
    fn sun() -> [f32; 3] {
        normalize([-0.8, 0.6, 0.0])
    }

    #[test]
    fn box_scene_floor_next_to_the_box_is_occluded_and_far_floor_is_lit() {
        let scene = BoxScene::new();
        let trace = ContactTrace::default();
        let project = |p| scene.project(p);
        let depth = |pixel| scene.scene_depth(pixel);
        // Piso a 0,1 m da face da caixa, com o sol a puxar o raio para dentro dela.
        let near = contact_visibility([0.8, -1.5, -4.0], [0.0, 1.0, 0.0], sun(), trace.distance, trace, project, depth);
        assert_eq!(near, 0.0, "piso colado à caixa deveria ficar ocluído");
        // Piso do outro lado, longe da caixa: o mesmo sol não encontra obstáculo.
        let far = contact_visibility([-1.0, -1.5, -4.0], [0.0, 1.0, 0.0], sun(), trace.distance, trace, project, depth);
        assert_eq!(far, 1.0, "piso longe da caixa deveria ficar livre");
    }

    #[test]
    fn box_top_is_not_self_shadowed() {
        let scene = BoxScene::new();
        let trace = ContactTrace::default();
        let project = |p| scene.project(p);
        let depth = |pixel| scene.scene_depth(pixel);
        // Topo da caixa: o raio sobe e nunca encosta na própria caixa.
        let top = contact_visibility([0.45, -0.9, -4.0], [0.0, 1.0, 0.0], sun(), trace.distance, trace, project, depth);
        assert_eq!(top, 1.0, "o topo da caixa não pode se auto-sombrear");
    }

    #[test]
    fn light_behind_the_surface_skips_the_trace() {
        let scene = BoxScene::new();
        let trace = ContactTrace::default();
        // Normal para cima e luz para baixo (n·l < 0): nem tenta o traço.
        let visibility = contact_visibility(
            [0.8, -1.5, -4.0],
            [0.0, 1.0, 0.0],
            [0.0, -1.0, 0.0],
            trace.distance,
            trace,
            |p| scene.project(p),
            |pixel| scene.scene_depth(pixel),
        );
        assert_eq!(visibility, 1.0);
    }

    #[test]
    fn fade_near_the_end_of_the_ray_is_half_at_27_cm() {
        // Cenário sintético: o oclusor aparece só no passo 9 de 10 (t = 0,27 m).
        // smoothstep(0,24; 0,30; 0,27) = 0,5 ⇒ fade 0,5 ⇒ visibilidade 0,5 literal.
        let trace = ContactTrace::default();
        let project = |_p: [f32; 3]| {
            // O índice do passo vai no pixel; `trace_contact` chama em ordem crescente.
            Some(Projected {
                pixel: [0, 0],
                linear_depth: 5.0,
            })
        };
        let calls = std::cell::Cell::new(0_u32);
        let depth = |_pixel: [i32; 2]| {
            let call = calls.get() + 1;
            calls.set(call);
            if call == 9 {
                Some(4.0)
            } else {
                None
            }
        };
        let visibility = trace_contact([0.0; 3], [1.0, 0.0, 0.0], 0.3, trace, project, depth);
        assert!((visibility - 0.5).abs() < 1e-6, "visibilidade no fim do traço = {visibility}");
    }

    #[test]
    fn ray_leaving_the_screen_stops_without_occluding() {
        let trace = ContactTrace::default();
        let project = |_p: [f32; 3]| None;
        let depth = |_pixel: [i32; 2]| Some(0.0);
        let visibility = trace_contact([0.0; 3], [1.0, 0.0, 0.0], 0.3, trace, project, depth);
        assert_eq!(visibility, 1.0);
    }

    #[test]
    fn thickness_scales_with_linear_depth() {
        // A 40 m a espessura é 0,02 + 0,005·40 = 0,22 m: uma cena 0,2 m à frente ainda não oclui.
        let trace = ContactTrace::default();
        let project = |_p: [f32; 3]| {
            Some(Projected {
                pixel: [0, 0],
                linear_depth: 40.0,
            })
        };
        let depth = |_pixel: [i32; 2]| Some(39.8);
        assert_eq!(trace_contact([0.0; 3], [1.0, 0.0, 0.0], 0.3, trace, project, depth), 1.0);
        let depth = |_pixel: [i32; 2]| Some(39.7);
        assert_eq!(trace_contact([0.0; 3], [1.0, 0.0, 0.0], 0.3, trace, project, depth), 0.0);
    }
}
