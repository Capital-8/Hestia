//! Câmera perspectiva do contrato de cena (`CONTRATO-CENA §3.7`).
//!
//! Regras da v1 aplicadas aqui:
//! - **perspectiva**, metros, radianos, RH, frente em **−Z** no espaço de visão;
//! - profundidade **reverse-Z em [0,1]** (`SPEC-CAMERA §4.3`: `d=1` no near, `d=0` no far) com a
//!   alternativa não-reverse **declarada** por parâmetro, nunca escolhida em silêncio;
//! - **FOV por eixo** (`SPEC-CAMERA §3.1`): um único escalar vertical (`fovY`) e o horizontal derivado
//!   do aspect — `tan(fovX/2) = tan(fovY/2) · aspect` (T-V1-034);
//! - jitter de TAA (`SPEC-CAMERA §4.4`) explícito em `proj`/`proj_unjittered`: a média de 16 jitters é
//!   exatamente a projeção base (T-V1-035) e a reprojeção usa a versão não jitterizada.
//!
//! Não há órbita automática, colisão, DOF nem ortho na v1: `orthoHeight` é aceito e ignorado por
//! contrato (`§3.7`), mas a projeção ortográfica existe como tipo declarado para o cálculo de faixas
//! não depender de `unwrap` quando a v2 chegar.

use crate::math::{Mat4, Vec3};
use crate::params::{CAMERA_FAR_DEFAULT, CAMERA_FOV_AXIS_V1, CAMERA_FOV_Y_DEFAULT, CAMERA_NEAR_DEFAULT, DEPTH_RELATIVE_EPSILON, TAA_JITTER_SAMPLES};
use serde::{Deserialize, Serialize};

/// Tipo de projeção. `orthographic` é **[v2]** (`CONTRATO-CENA §3.7`), aceito pelo tipo e recusado
/// pela validação da v1.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Projection {
    #[default]
    Perspective,
    Orthographic,
}

impl Projection {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Perspective => "perspective",
            Self::Orthographic => "orthographic",
        }
    }
}

/// Pose de câmera (`CONTRATO-CENA §3.7`). `fovY` é radianos; a UI converte.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Camera {
    pub projection: Projection,
    pub position: Vec3,
    pub target: Vec3,
    pub up: Vec3,
    pub fov_y: f32,
    #[serde(default)]
    pub ortho_height: f32,
    #[serde(default = "default_near")]
    pub near: f32,
    #[serde(default = "default_far")]
    pub far: f32,
}

pub(crate) fn default_near() -> f32 {
    CAMERA_NEAR_DEFAULT
}

pub(crate) fn default_far() -> f32 {
    CAMERA_FAR_DEFAULT
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            projection: Projection::Perspective,
            position: Vec3::new(0.0, 0.0, 0.0),
            // Olhando para +Y (norte) com `up = +Z` (mundo Z-up, `§2.2`): a pose é válida pela
            // própria `validate()`. `target` em −Z com `up = +Z` seria antiparalelo e degenerado.
            target: Vec3::new(0.0, 1.0, 0.0),
            up: Vec3::new(0.0, 0.0, 1.0),
            fov_y: CAMERA_FOV_Y_DEFAULT,
            ortho_height: 0.0,
            near: CAMERA_NEAR_DEFAULT,
            far: CAMERA_FAR_DEFAULT,
        }
    }
}

/// Base ortonormal da câmera (direita, cima, frente), no espaço do mundo.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CameraBasis {
    pub right: Vec3,
    pub up: Vec3,
    pub forward: Vec3,
}

impl Camera {
    /// Constrói uma câmera perspectiva com os defaults de contrato.
    #[must_use]
    pub fn look_at(position: Vec3, target: Vec3, up: Vec3) -> Self {
        Self {
            position,
            target,
            up,
            ..Self::default()
        }
    }

    /// Eixo do FOV da v1. Anunciado no `hello` por F1.6; aqui fica o valor único.
    #[must_use]
    pub const fn fov_axis() -> &'static str {
        CAMERA_FOV_AXIS_V1
    }

    /// Base ortonormal. `None` quando `position == target` ou `up` degenerado/paralelo à frente
    /// (`CONTRATO-CENA §3.7/§7.2` — erro de cena, não correção silenciosa).
    #[must_use]
    pub fn basis(&self) -> Option<CameraBasis> {
        if !self.position.is_finite() || !self.target.is_finite() || !self.up.is_finite() {
            return None;
        }
        let forward = (self.target - self.position).try_normalized()?;
        let right = forward.cross(self.up).try_normalized()?;
        let up = right.cross(forward);
        Some(CameraBasis { right, up, forward })
    }

    /// Matriz de visão (mundo→visão), RH, frente em −Z.
    #[must_use]
    pub fn view_matrix(&self) -> Option<Mat4> {
        let b = self.basis()?;
        let p = self.position;
        Some(Mat4::from_cols_array([
            b.right.x,
            b.up.x,
            -b.forward.x,
            0.0,
            b.right.y,
            b.up.y,
            -b.forward.y,
            0.0,
            b.right.z,
            b.up.z,
            -b.forward.z,
            0.0,
            -b.right.dot(p),
            -b.up.dot(p),
            b.forward.dot(p),
            1.0,
        ]))
    }

    /// `tan(fovY/2)`.
    #[must_use]
    pub fn tan_half_fov_y(&self) -> f32 {
        (self.fov_y * 0.5).tan()
    }

    /// `tan(fovX/2) = tan(fovY/2) · aspect` (`SPEC-CAMERA §3.1`).
    #[must_use]
    pub fn tan_half_fov_x(&self, aspect: f32) -> f32 {
        self.tan_half_fov_y() * aspect
    }

    /// FOV vertical em graus (o dado do fio é radiano).
    #[must_use]
    pub fn fov_y_deg(&self) -> f32 {
        self.fov_y.to_degrees()
    }

    /// FOV horizontal em graus derivado do `fovY` e do aspect (`SPEC-CAMERA §3.1`).
    #[must_use]
    pub fn fov_x_deg(&self, aspect: f32) -> f32 {
        self.tan_half_fov_x(aspect).atan().to_degrees() * 2.0
    }

    /// Coeficientes `(A, B)` de `z_clip = A·z_view + B`, `w_clip = −z_view` (perspectiva).
    #[must_use]
    pub fn depth_coefficients(&self, reverse_z: bool) -> (f32, f32) {
        let n = self.near;
        let f = self.far;
        if reverse_z {
            (n / (f - n), n * f / (f - n))
        } else {
            (f / (n - f), n * f / (n - f))
        }
    }

    /// Coeficientes `(a, b)` de `z_view = a / (d − b)` de `SPEC-CAMERA §4.3`.
    ///
    /// Para reverse-Z: `a = −n·f/(f−n)`, `b = −n/(f−n)`. Para a codificação não-reverse, os mesmos
    /// coeficientes mudam de sinal e são declarados — não há inferência pelo backend.
    #[must_use]
    pub fn depth_reconstruction(&self, reverse_z: bool) -> (f32, f32) {
        let (a, b) = self.depth_coefficients(reverse_z);
        (-b, -a)
    }

    /// Matriz de projeção `[0,1]` (wgpu/Vulkan/D3D), `reverse_z` explícito.
    #[must_use]
    pub fn projection_matrix(&self, aspect: f32, reverse_z: bool) -> Option<Mat4> {
        if !aspect.is_finite() || aspect <= 0.0 {
            return None;
        }
        match self.projection {
            Projection::Perspective => {
                let t = self.tan_half_fov_y();
                if !t.is_finite() || t <= 0.0 {
                    return None;
                }
                let (a, b) = self.depth_coefficients(reverse_z);
                let mut m = [0.0_f32; 16];
                m[0] = 1.0 / (t * aspect);
                m[5] = 1.0 / t;
                m[10] = a;
                m[11] = -1.0;
                m[14] = b;
                Some(Mat4::from_cols_array(m))
            }
            Projection::Orthographic => {
                let half_h = self.ortho_height * 0.5;
                if !half_h.is_finite() || half_h <= 0.0 {
                    return None;
                }
                let half_w = half_h * aspect;
                let n = self.near;
                let f = self.far;
                let (a, b) = if reverse_z {
                    (1.0 / (f - n), f / (f - n))
                } else {
                    (1.0 / (n - f), n / (n - f))
                };
                let mut m = [0.0_f32; 16];
                m[0] = 1.0 / half_w;
                m[5] = 1.0 / half_h;
                m[10] = a;
                m[14] = b;
                m[15] = 1.0;
                Some(Mat4::from_cols_array(m))
            }
        }
    }

    /// Projeção com **jitter de TAA**. `jitter_ndc` é o deslocamento em unidades **NDC**; para a
    /// grade subpixel em pixels use [`taa_grid_jitter`] (px) + [`taa_grid_jitter_ndc`] (converte na
    /// borda com `ndc = 2·px/viewport`). A média da grade NDC sobre 16 amostras é zero, então a
    /// média das projeções é a projeção base.
    #[must_use]
    pub fn jittered_projection_matrix(&self, aspect: f32, jitter_ndc: [f32; 2], reverse_z: bool) -> Option<Mat4> {
        if !jitter_ndc[0].is_finite() || !jitter_ndc[1].is_finite() {
            return None;
        }
        let mut m = self.projection_matrix(aspect, reverse_z)?;
        // Coluna 2, linhas 0/1: `x_clip += jx·z_view` ⇒ NDC deslocado em −jx (média simétrica = 0).
        m.0[8] += jitter_ndc[0];
        m.0[9] += jitter_ndc[1];
        Some(m)
    }

    /// `projection · view` (mundo → clip). A ordem importa: `Mat4::mul_vec4` é `M·v` e
    /// `(a·b)·v == a·(b·v)`; compor `view · projection` aplicaria a projeção antes da vista e
    /// produziria `w` inválido.
    #[must_use]
    pub fn view_projection(&self, aspect: f32, reverse_z: bool) -> Option<Mat4> {
        Some(self.projection_matrix(aspect, reverse_z)?.mul_mat4(&self.view_matrix()?))
    }

    /// Reprojetar um ponto de visão para NDC (`w` dividido).
    #[must_use]
    pub fn project_view_to_ndc(&self, view_pos: Vec3, aspect: f32, reverse_z: bool) -> Option<Vec3> {
        let clip = self.projection_matrix(aspect, reverse_z)?.mul_vec4([view_pos.x, view_pos.y, view_pos.z, 1.0]);
        if !clip[3].is_finite() || clip[3].abs() < f32::EPSILON {
            return None;
        }
        Some(Vec3::new(clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]))
    }

    /// `unproject`: NDC → espaço de visão, usando a **inversa da projeção** (não da VP).
    ///
    /// É a operação de reconstrução de raio/picking (`SPEC-CAMERA §4.3/§7.5`): a versão usada em
    /// reprojeção é a **não jitterizada**.
    #[must_use]
    pub fn unproject_ndc(&self, ndc: Vec3, aspect: f32, reverse_z: bool) -> Option<Vec3> {
        let inv = self.projection_matrix(aspect, reverse_z)?.inverse()?;
        let v = inv.mul_vec4([ndc.x, ndc.y, ndc.z, 1.0]);
        if !v[3].is_finite() || v[3].abs() < f32::EPSILON {
            return None;
        }
        let out = Vec3::new(v[0] / v[3], v[1] / v[3], v[2] / v[3]);
        out.is_finite().then_some(out)
    }

    /// `z_view` a partir da profundidade NDC `d` — exatamente `a / (d − b)`.
    #[must_use]
    pub fn view_z_from_ndc(&self, depth: f32, reverse_z: bool) -> f32 {
        if self.projection == Projection::Orthographic {
            let (a, b) = if reverse_z {
                (1.0 / (self.far - self.near), self.far / (self.far - self.near))
            } else {
                (1.0 / (self.near - self.far), self.near / (self.near - self.far))
            };
            return (depth - b) / a;
        }
        let (a, b) = self.depth_reconstruction(reverse_z);
        let denominator = depth - b;
        if denominator.abs() < f32::EPSILON {
            return f32::NEG_INFINITY;
        }
        a / denominator
    }

    /// Distância linear (positiva) a partir da profundidade NDC.
    #[must_use]
    pub fn linear_depth_from_ndc(&self, depth: f32, reverse_z: bool) -> f32 {
        -self.view_z_from_ndc(depth, reverse_z)
    }

    /// Profundidade NDC de uma posição de visão (`z_view < 0` na frente).
    #[must_use]
    pub fn ndc_from_view_z(&self, view_z: f32, reverse_z: bool) -> f32 {
        if self.projection == Projection::Orthographic {
            let (a, b) = if reverse_z {
                (1.0 / (self.far - self.near), self.far / (self.far - self.near))
            } else {
                (1.0 / (self.near - self.far), self.near / (self.near - self.far))
            };
            return a * view_z + b;
        }
        let (a, b) = self.depth_coefficients(reverse_z);
        // d = −A − B/z_view (divisão por −z_view).
        -a - b / view_z
    }

    /// Tolerância absoluta de reconstrução de profundidade para este near/far.
    ///
    /// Fecha a lacuna **L-05** por faixa: erro relativo `DEPTH_RELATIVE_EPSILON` (1e-4) sobre a
    /// distância, nunca um épsilon global que esconda erro perto do `far`.
    #[must_use]
    pub fn depth_tolerance(&self) -> f64 {
        DEPTH_RELATIVE_EPSILON * f64::from(self.far.max(1.0))
    }

    /// Validação de câmera de `CONTRATO-CENA §3.7`: finita, `position ≠ target`, `up` não nulo e não
    /// paralelo, `fovY` em `(0, π)`, `near > 0`, `far > near`. Sem clamp — devolve o motivo.
    pub fn validate(&self) -> Result<(), String> {
        if self.projection != Projection::Perspective {
            return Err("projection orthographic é v2 (CONTRATO-CENA §3.7)".to_owned());
        }
        if !self.position.is_finite() || !self.target.is_finite() || !self.up.is_finite() {
            return Err("camera.position/target/up com NaN ou Inf".to_owned());
        }
        if (self.target - self.position).length() <= f32::EPSILON {
            return Err("camera.position não pode ser igual a camera.target".to_owned());
        }
        if self.up.try_normalized().is_none() {
            return Err("camera.up deve ser um vetor não nulo e finito".to_owned());
        }
        if self.basis().is_none() {
            return Err("camera.up é paralelo à direção de visão".to_owned());
        }
        if !self.fov_y.is_finite() || self.fov_y <= 0.0 || self.fov_y >= std::f32::consts::PI {
            return Err("camera.fovY deve estar em (0, π) radianos".to_owned());
        }
        if !self.near.is_finite() || self.near <= 0.0 {
            return Err("camera.near deve ser > 0".to_owned());
        }
        if !self.far.is_finite() || self.far <= self.near {
            return Err("camera.far deve ser > camera.near".to_owned());
        }
        Ok(())
    }
}

/// Jitter de TAA da amostra `index` (0…15), em **pixels** (unidade subpixel, não NDC).
///
/// Grade 4×4 simétrica cobrindo **±0,375 px** em cada eixo (`SPEC-CAMERA §4.4`: jitter subpixel).
/// A média exata em pixels é `[0, 0]`; a conversão para NDC é feita por
/// [`taa_grid_jitter_ndc`] e depende do viewport. Usar o valor em pixels diretamente como NDC
/// deslocaria a projeção por uma fração enorme da tela (0,375 NDC = 18,75% da largura).
///
/// Grade declarada aqui porque `CONTRATO-CENA §3.7` não fixa a grade de TAA (a decisão de TAA é
/// v2); a única propriedade exigida na v1 é a média zero (T-V1-035).
#[must_use]
pub fn taa_grid_jitter(index: u32) -> [f32; 2] {
    let i = (index as usize) % TAA_JITTER_SAMPLES;
    let x = (i % 4) as f32;
    let y = (i / 4) as f32;
    [(x - 1.5) * 0.25, (y - 1.5) * 0.25]
}

/// Jitter de TAA da amostra `index` convertido para **NDC** no viewport dado.
///
/// `ndc = 2·px/lado` (o span NDC é 2 ao longo de `width`/`height`), como `SPEC-CAMERA §4.4`
/// espera ao consumir [`Camera::jittered_projection_matrix`]. Devolve `None` para viewport de lado
/// zero (não há conversão definida).
#[must_use]
pub fn taa_grid_jitter_ndc(index: u32, width: u32, height: u32) -> Option<[f32; 2]> {
    if width == 0 || height == 0 {
        return None;
    }
    let jitter = taa_grid_jitter(index);
    Some([2.0 * jitter[0] / width as f32, 2.0 * jitter[1] / height as f32])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jitter_de_grade_tem_media_zero() {
        let mut sum = [0.0_f32; 2];
        for i in 0..TAA_JITTER_SAMPLES as u32 {
            let j = taa_grid_jitter(i);
            sum[0] += j[0];
            sum[1] += j[1];
        }
        assert!(sum[0].abs() < 1e-7, "soma x = {}", sum[0]);
        assert!(sum[1].abs() < 1e-7, "soma y = {}", sum[1]);
    }

    #[test]
    fn jitter_e_subpixel_em_pixels_e_converte_para_ndc() {
        assert_eq!(taa_grid_jitter(0), [-0.375, -0.375]);
        let ndc = taa_grid_jitter_ndc(0, 1920, 1080).expect("viewport não nulo");
        assert!((ndc[0] - (-0.75 / 1920.0)).abs() < 1e-9, "ndc.x = {}", ndc[0]);
        assert!((ndc[1] - (-0.75 / 1080.0)).abs() < 1e-9, "ndc.y = {}", ndc[1]);
        assert!(taa_grid_jitter_ndc(0, 0, 1080).is_none());
    }
}
