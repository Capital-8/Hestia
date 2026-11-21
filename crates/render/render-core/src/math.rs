//! Vetores e matrizes do contrato de cena.
//!
//! Convenções de `CONTRATO-CENA §2.2/§2.5`: metro, radiano, destro, **+X leste, +Y norte, +Z cima**;
//! `Vec3` no JSON é `{x,y,z}`; matriz é `[f32; 16]` em **ordem de colunas** (glTF/three.js), sem
//! transposição na borda. Toda a matemática é `f32`; `f64` só aparece em rascunhos internos
//! (determinante/inversa) para não perder precisão no meio da conta.

use serde::{Deserialize, Serialize};
use std::ops::{Add, Mul, Neg, Sub};

/// Vetor de 3 componentes em metros, no espaço local/mundo do contrato.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Vec3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

impl Vec3 {
    pub const ZERO: Self = Self::new(0.0, 0.0, 0.0);
    pub const ONE: Self = Self::new(1.0, 1.0, 1.0);

    #[must_use]
    pub const fn new(x: f32, y: f32, z: f32) -> Self {
        Self { x, y, z }
    }

    #[must_use]
    pub fn dot(self, rhs: Self) -> f32 {
        self.x * rhs.x + self.y * rhs.y + self.z * rhs.z
    }

    #[must_use]
    pub fn cross(self, rhs: Self) -> Self {
        Self {
            x: self.y * rhs.z - self.z * rhs.y,
            y: self.z * rhs.x - self.x * rhs.z,
            z: self.x * rhs.y - self.y * rhs.x,
        }
    }

    #[must_use]
    pub fn length_squared(self) -> f32 {
        self.dot(self)
    }

    #[must_use]
    pub fn length(self) -> f32 {
        self.length_squared().sqrt()
    }

    /// Normaliza; devolve `None` para vetor nulo, não finito ou fora da faixa de `f32`.
    ///
    /// Não há clamp: um `up` degenerado é erro de cena (`CONTRATO-CENA §7.2`), não “ajuste”.
    #[must_use]
    pub fn try_normalized(self) -> Option<Self> {
        let len = self.length();
        if !len.is_finite() || len <= f32::EPSILON {
            return None;
        }
        let out = self * (1.0 / len);
        out.is_finite().then_some(out)
    }

    #[must_use]
    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite() && self.z.is_finite()
    }

    #[must_use]
    pub fn approx_eq(self, rhs: Self, epsilon: f32) -> bool {
        (self.x - rhs.x).abs() <= epsilon && (self.y - rhs.y).abs() <= epsilon && (self.z - rhs.z).abs() <= epsilon
    }
}

impl Add for Vec3 {
    type Output = Self;

    fn add(self, rhs: Self) -> Self {
        Self::new(self.x + rhs.x, self.y + rhs.y, self.z + rhs.z)
    }
}

impl Sub for Vec3 {
    type Output = Self;

    fn sub(self, rhs: Self) -> Self {
        Self::new(self.x - rhs.x, self.y - rhs.y, self.z - rhs.z)
    }
}

impl Mul<f32> for Vec3 {
    type Output = Self;

    fn mul(self, rhs: f32) -> Self {
        Self::new(self.x * rhs, self.y * rhs, self.z * rhs)
    }
}

impl Neg for Vec3 {
    type Output = Self;

    fn neg(self) -> Self {
        Self::new(-self.x, -self.y, -self.z)
    }
}

/// Matriz 4×4 em ordem de colunas (`m[coluna * 4 + linha]`).
///
/// `CONTRATO-CENA §2.2`: `transform` é local→mundo, 16 números, sem transposição. A serialização
/// é exatamente o array de 16 do fio (`§2.5`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Mat4(pub [f32; 16]);

impl Default for Mat4 {
    fn default() -> Self {
        Self::IDENTITY
    }
}

impl Mat4 {
    pub const IDENTITY: Self = Self([
        1.0, 0.0, 0.0, 0.0, //
        0.0, 1.0, 0.0, 0.0, //
        0.0, 0.0, 1.0, 0.0, //
        0.0, 0.0, 0.0, 1.0,
    ]);

    #[must_use]
    pub const fn from_cols_array(m: [f32; 16]) -> Self {
        Self(m)
    }

    /// Elemento `(linha, coluna)`, ambos 0-based.
    #[must_use]
    pub fn get(&self, row: usize, col: usize) -> f32 {
        self.0[col * 4 + row]
    }

    #[must_use]
    pub fn col(&self, col: usize) -> [f32; 4] {
        let base = col * 4;
        [self.0[base], self.0[base + 1], self.0[base + 2], self.0[base + 3]]
    }

    #[must_use]
    pub fn is_finite(&self) -> bool {
        self.0.iter().all(|v| v.is_finite())
    }

    /// `self * rhs` (aplicação: `(a * b) * v == a * (b * v)`).
    #[must_use]
    pub fn mul_mat4(&self, rhs: &Self) -> Self {
        let mut out = [0.0_f32; 16];
        for col in 0..4 {
            let r = rhs.col(col);
            for row in 0..4 {
                out[col * 4 + row] = self.get(row, 0) * r[0] + self.get(row, 1) * r[1] + self.get(row, 2) * r[2] + self.get(row, 3) * r[3];
            }
        }
        Self(out)
    }

    #[must_use]
    pub fn mul_vec4(&self, v: [f32; 4]) -> [f32; 4] {
        [
            self.get(0, 0) * v[0] + self.get(0, 1) * v[1] + self.get(0, 2) * v[2] + self.get(0, 3) * v[3],
            self.get(1, 0) * v[0] + self.get(1, 1) * v[1] + self.get(1, 2) * v[2] + self.get(1, 3) * v[3],
            self.get(2, 0) * v[0] + self.get(2, 1) * v[1] + self.get(2, 2) * v[2] + self.get(2, 3) * v[3],
            self.get(3, 0) * v[0] + self.get(3, 1) * v[1] + self.get(3, 2) * v[2] + self.get(3, 3) * v[3],
        ]
    }

    /// Ponto afim (`w = 1`, sem divisão perspectiva — `transform` é afim).
    #[must_use]
    pub fn transform_point(&self, p: Vec3) -> Vec3 {
        let v = self.mul_vec4([p.x, p.y, p.z, 1.0]);
        Vec3::new(v[0], v[1], v[2])
    }

    /// Direção (`w = 0`), sem translação.
    #[must_use]
    pub fn transform_vector(&self, d: Vec3) -> Vec3 {
        let v = self.mul_vec4([d.x, d.y, d.z, 0.0]);
        Vec3::new(v[0], v[1], v[2])
    }

    #[must_use]
    pub fn transpose(&self) -> Self {
        let mut out = [0.0_f32; 16];
        for row in 0..4 {
            for col in 0..4 {
                out[col * 4 + row] = self.get(col, row);
            }
        }
        Self(out)
    }

    /// Determinante em `f64` para não perder precisão em transform de escala grande.
    #[must_use]
    pub fn determinant(&self) -> f64 {
        let m = self.0.map(f64::from);
        let b00 = m[0] * m[5] - m[1] * m[4];
        let b01 = m[0] * m[6] - m[2] * m[4];
        let b02 = m[0] * m[7] - m[3] * m[4];
        let b03 = m[1] * m[6] - m[2] * m[5];
        let b04 = m[1] * m[7] - m[3] * m[5];
        let b05 = m[2] * m[7] - m[3] * m[6];
        let b06 = m[8] * m[13] - m[9] * m[12];
        let b07 = m[8] * m[14] - m[10] * m[12];
        let b08 = m[8] * m[15] - m[11] * m[12];
        let b09 = m[9] * m[14] - m[10] * m[13];
        let b10 = m[9] * m[15] - m[11] * m[13];
        let b11 = m[10] * m[15] - m[11] * m[14];
        b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06
    }

    /// Inversa geral (adjunta), `None` quando singular ou não finita.
    ///
    /// Usada só para matemática de câmera/picking; não há “pseudo-inversa” silenciosa.
    #[must_use]
    pub fn inverse(&self) -> Option<Self> {
        if !self.is_finite() {
            return None;
        }
        let m = self.0.map(f64::from);
        let a00 = m[0];
        let a01 = m[1];
        let a02 = m[2];
        let a03 = m[3];
        let a10 = m[4];
        let a11 = m[5];
        let a12 = m[6];
        let a13 = m[7];
        let a20 = m[8];
        let a21 = m[9];
        let a22 = m[10];
        let a23 = m[11];
        let a30 = m[12];
        let a31 = m[13];
        let a32 = m[14];
        let a33 = m[15];

        let b00 = a00 * a11 - a01 * a10;
        let b01 = a00 * a12 - a02 * a10;
        let b02 = a00 * a13 - a03 * a10;
        let b03 = a01 * a12 - a02 * a11;
        let b04 = a01 * a13 - a03 * a11;
        let b05 = a02 * a13 - a03 * a12;
        let b06 = a20 * a31 - a21 * a30;
        let b07 = a20 * a32 - a22 * a30;
        let b08 = a20 * a33 - a23 * a30;
        let b09 = a21 * a32 - a22 * a31;
        let b10 = a21 * a33 - a23 * a31;
        let b11 = a22 * a33 - a23 * a32;

        let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
        if !det.is_finite() || det.abs() < 1e-20 {
            return None;
        }
        let inv_det = 1.0 / det;

        let out = [
            (a11 * b11 - a12 * b10 + a13 * b09) * inv_det,
            (a02 * b10 - a01 * b11 - a03 * b09) * inv_det,
            (a31 * b05 - a32 * b04 + a33 * b03) * inv_det,
            (a22 * b04 - a21 * b05 - a23 * b03) * inv_det,
            (a12 * b08 - a10 * b11 - a13 * b07) * inv_det,
            (a00 * b11 - a02 * b08 + a03 * b07) * inv_det,
            (a32 * b02 - a30 * b05 - a33 * b01) * inv_det,
            (a20 * b05 - a22 * b02 + a23 * b01) * inv_det,
            (a10 * b10 - a11 * b08 + a13 * b06) * inv_det,
            (a01 * b08 - a00 * b10 - a03 * b06) * inv_det,
            (a30 * b04 - a31 * b02 + a33 * b00) * inv_det,
            (a21 * b02 - a20 * b04 - a23 * b00) * inv_det,
            (a11 * b07 - a10 * b09 - a12 * b06) * inv_det,
            (a00 * b09 - a01 * b07 + a02 * b06) * inv_det,
            (a31 * b01 - a30 * b03 - a32 * b00) * inv_det,
            (a20 * b03 - a21 * b01 + a22 * b00) * inv_det,
        ];
        let out = Mat4(out.map(|v| v as f32));
        out.is_finite().then_some(out)
    }

    /// AABB local de `CONTRATO-CENA §3.2`: `[minX,minY,minZ,maxX,maxY,maxZ]`.
    #[must_use]
    pub fn bounds_of_points(points: &[Vec3]) -> Option<[f32; 6]> {
        let first = points.first()?;
        let mut bounds = [first.x, first.y, first.z, first.x, first.y, first.z];
        for p in points {
            bounds[0] = bounds[0].min(p.x);
            bounds[1] = bounds[1].min(p.y);
            bounds[2] = bounds[2].min(p.z);
            bounds[3] = bounds[3].max(p.x);
            bounds[4] = bounds[4].max(p.y);
            bounds[5] = bounds[5].max(p.z);
        }
        Some(bounds)
    }
}

impl Mul for Mat4 {
    type Output = Self;

    fn mul(self, rhs: Self) -> Self {
        self.mul_mat4(&rhs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identidade_nao_move_ponto_nem_vetor() {
        let p = Vec3::new(1.5, -2.0, 3.25);
        assert_eq!(Mat4::IDENTITY.transform_point(p), p);
        assert_eq!(Mat4::IDENTITY.transform_vector(p), p);
        assert!((Mat4::IDENTITY.determinant() - 1.0).abs() < f64::EPSILON);
    }

    #[test]
    fn inversa_desfaz_transform_e_singular_volta_none() {
        // translação (2, 0, 0) + escala 2 em X, em ordem de colunas.
        let m = Mat4::from_cols_array([2.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 0.0, 1.0]);
        let inv = m.inverse().expect("matriz invertível");
        let p = Vec3::new(3.0, 4.0, 5.0);
        assert!(m.transform_point(inv.transform_point(p)).approx_eq(p, 1e-5));
        let singular = Mat4::from_cols_array([0.0; 16]);
        assert!(singular.inverse().is_none());
    }

    #[test]
    fn normalizacao_de_vetor_degenerado_e_none() {
        assert!(Vec3::ZERO.try_normalized().is_none());
        assert!(Vec3::new(f32::NAN, 0.0, 0.0).try_normalized().is_none());
        let n = Vec3::new(0.0, 0.0, 10.0).try_normalized().expect("Z unitário");
        assert!(n.approx_eq(Vec3::new(0.0, 0.0, 1.0), 1e-6));
    }
}
