//! Culling de frustum na CPU.
//!
//! O nó `gbuffer-culling` do frame graph faz o culling antes de emitir draw calls
//! (`render-frame-graph.json`). A extração de planos usa as linhas da matriz
//! `view · projection` (Gribb–Hartmann) e o teste é AABB × plano com tolerância declarada em
//! [`CULL_EPSILON`]. É culling de objeto: não há oclusão nem LOD na F1.

use render_core::Mat4;

use crate::params::{AABB_CORNER_COUNT, FRUSTUM_PLANE_COUNT};
use crate::upload::UploadedEntity;

/// Tolerância do teste plano–AABB; `1e-6` cobre ruído de `f32` sem manter objeto fora da tela.
pub const CULL_EPSILON: f32 = 1e-6;

/// Plano `n·p + d = 0` em espaço de mundo.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Plane {
    pub normal: [f32; 3],
    pub d: f32,
}

impl Plane {
    fn normalized(normal: [f32; 3], d: f32) -> Self {
        let length = (normal[0] * normal[0] + normal[1] * normal[1] + normal[2] * normal[2]).sqrt();
        if length <= f32::EPSILON || !length.is_finite() {
            return Self { normal: [0.0, 0.0, 1.0], d };
        }
        Self {
            normal: [normal[0] / length, normal[1] / length, normal[2] / length],
            d: d / length,
        }
    }

    /// Distância assinada do ponto ao plano (positivo = dentro do frustum).
    #[must_use]
    pub fn distance(&self, point: [f32; 3]) -> f32 {
        self.normal[0] * point[0] + self.normal[1] * point[1] + self.normal[2] * point[2] + self.d
    }
}

/// Frustum de 6 planos extraído de `view_projection` (clip space `[0,1]` do wgpu).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Frustum {
    pub planes: [Plane; FRUSTUM_PLANE_COUNT],
}

impl Frustum {
    /// Extrai os planos de uma matriz mundo→clip (`SPEC-CAMERA §4.3`).
    #[must_use]
    pub fn from_view_projection(view_projection: &Mat4) -> Self {
        let row = |index: usize| -> [f32; 4] {
            [
                view_projection.get(index, 0),
                view_projection.get(index, 1),
                view_projection.get(index, 2),
                view_projection.get(index, 3),
            ]
        };
        let r0 = row(0);
        let r1 = row(1);
        let r2 = row(2);
        let r3 = row(3);
        let add = |a: [f32; 4], b: [f32; 4]| [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
        let sub = |a: [f32; 4], b: [f32; 4]| [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
        let left = add(r3, r0);
        let right = sub(r3, r0);
        let bottom = add(r3, r1);
        let top = sub(r3, r1);
        // wgpu usa z ∈ [0,1]. Com reverse-Z (`SPEC-CAMERA §4.3`), `z = 0` é o **far** e `z = w`
        // é o **near**: a linha 2 dá o plano de clip baixo (far) e `r3 − r2` o alto (near).
        // O culling só precisa dos dois planos; o conjunto e a orientação são os mesmos.
        let clip_low_far = r2;
        let clip_high_near = sub(r3, r2);
        let planes = [left, right, bottom, top, clip_low_far, clip_high_near].map(|plane| Plane::normalized([plane[0], plane[1], plane[2]], plane[3]));
        Self { planes }
    }

    /// `true` quando o AABB intercepta ou está dentro do frustum.
    #[must_use]
    pub fn intersects_aabb(&self, bounds: [f32; 6]) -> bool {
        for plane in &self.planes {
            // Canto positivo do AABB na direção da normal: se ele está atrás do plano, todo o
            // AABB está atrás e o objeto é descartado.
            let positive = [
                if plane.normal[0] >= 0.0 { bounds[3] } else { bounds[0] },
                if plane.normal[1] >= 0.0 { bounds[4] } else { bounds[1] },
                if plane.normal[2] >= 0.0 { bounds[5] } else { bounds[2] },
            ];
            if plane.distance(positive) < -CULL_EPSILON {
                return false;
            }
        }
        true
    }
}

/// Resultado do culling de um frame.
pub struct CullResult {
    pub visible: Vec<UploadedEntity>,
    pub culled: usize,
}

impl CullResult {
    #[must_use]
    pub fn draw_calls(&self) -> u32 {
        self.visible.len() as u32
    }
}

/// Separa as entidades visíveis das descartadas, preservando a ordem da cena.
#[must_use]
pub fn cull(entities: &[UploadedEntity], frustum: &Frustum) -> CullResult {
    let mut visible = Vec::with_capacity(entities.len());
    let mut culled = 0;
    for entity in entities {
        if frustum.intersects_aabb(entity.bounds_world) {
            visible.push(entity.clone());
        } else {
            culled += 1;
        }
    }
    CullResult { visible, culled }
}

/// Garante que a constante de cantos do contrato casa com os 8 cantos usados em `world_bounds`.
#[must_use]
pub const fn aabb_corners() -> usize {
    AABB_CORNER_COUNT
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::Camera;

    #[test]
    fn frustum_da_camera_perspectiva_aceita_objeto_na_frente_e_recusa_atras() {
        let camera = Camera::look_at(
            render_core::Vec3::new(0.0, -10.0, 1.6),
            render_core::Vec3::new(0.0, 0.0, 1.6),
            render_core::Vec3::new(0.0, 0.0, 1.0),
        );
        let vp = camera.view_projection(16.0 / 9.0, true).expect("câmera válida");
        let frustum = Frustum::from_view_projection(&vp);
        assert!(frustum.intersects_aabb([-1.0, -1.0, 0.0, 1.0, 1.0, 2.0]), "cubo na frente");
        assert!(!frustum.intersects_aabb([-1.0, -22.0, 0.0, 1.0, -20.0, 2.0]), "cubo atrás da câmera");
        assert!(!frustum.intersects_aabb([90.0, -1.0, 0.0, 92.0, 1.0, 2.0]), "cubo muito à direita");
        assert_eq!(aabb_corners(), 8);
    }
}
