//! Amostragem, ruído determinístico e geometria plana usados pelo gramado.

use super::cache::GrassHostSurface;
use crate::texture_cpu::CpuImage;
use crate::upload::srgb_to_linear;

pub(super) fn sample_host_color(s: &GrassHostSurface, wx: f32, wy: f32, w: f32, u: f32, v: f32) -> [f32; 3] {
    let Some(img) = &s.color_tex else {
        return [1.0, 1.0, 1.0];
    };
    let (su, sv) = if s.use_mesh_uv {
        (
            (s.uv0[0] * w + s.uv1[0] * u + s.uv2[0] * v) * s.uv_scale[0] + s.uv_offset[0],
            (s.uv0[1] * w + s.uv1[1] * u + s.uv2[1] * v) * s.uv_scale[1] + s.uv_offset[1],
        )
    } else {
        (wx * s.uv_scale[0] + s.uv_offset[0], wy * s.uv_scale[1] + s.uv_offset[1])
    };
    sample_rgba_linear(img, su, sv)
}

pub(super) fn sample_rgba_linear(img: &CpuImage, u: f32, v: f32) -> [f32; 3] {
    let w = img.width.max(1);
    let h = img.height.max(1);
    let uf = u.rem_euclid(1.0) * (w as f32 - 1.0);
    let vf = v.rem_euclid(1.0) * (h as f32 - 1.0);
    let x = (uf.round() as u32).min(w - 1);
    let y = (vf.round() as u32).min(h - 1);
    let idx = ((y * w + x) * 4) as usize;
    if idx + 2 >= img.rgba.len() {
        return [1.0, 1.0, 1.0];
    }
    [
        srgb_to_linear(f32::from(img.rgba[idx]) / 255.0),
        srgb_to_linear(f32::from(img.rgba[idx + 1]) / 255.0),
        srgb_to_linear(f32::from(img.rgba[idx + 2]) / 255.0),
    ]
}

pub(super) fn tri_area_and_nz(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> Option<(f32, f32)> {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let len = (cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2]).sqrt();
    if len <= 1e-8 {
        return None;
    }
    Some((len * 0.5, cr[2] / len))
}

pub(super) fn point_in_tri_xy(px: f32, py: f32, a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> bool {
    let s1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
    let s2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]);
    let s3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
    let has_neg = s1 < -1e-5 || s2 < -1e-5 || s3 < -1e-5;
    let has_pos = s1 > 1e-5 || s2 > 1e-5 || s3 > 1e-5;
    !(has_neg && has_pos)
}

pub(super) fn bary_z(px: f32, py: f32, a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> f32 {
    let det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if det.abs() < 1e-8 {
        return (a[2] + b[2] + c[2]) / 3.0;
    }
    let w0 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / det;
    let w1 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / det;
    let w2 = 1.0 - w0 - w1;
    a[2] * w0 + b[2] * w1 + c[2] * w2
}

pub(super) fn seg_dist2_xy(px: f32, py: f32, a: [f32; 3], b: [f32; 3]) -> f32 {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let len2 = dx * dx + dy * dy;
    if len2 <= 1e-9 {
        let ex = px - a[0];
        let ey = py - a[1];
        return ex * ex + ey * ey;
    }
    let t = (((px - a[0]) * dx + (py - a[1]) * dy) / len2).clamp(0.0, 1.0);
    let qx = a[0] + t * dx - px;
    let qy = a[1] + t * dy - py;
    qx * qx + qy * qy
}

pub(super) fn parse_hex_linear(hex: &str) -> [f32; 3] {
    let s = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    if s.len() >= 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&s[0..2], 16),
            u8::from_str_radix(&s[2..4], 16),
            u8::from_str_radix(&s[4..6], 16),
        ) {
            return [
                srgb_to_linear(f32::from(r) / 255.0),
                srgb_to_linear(f32::from(g) / 255.0),
                srgb_to_linear(f32::from(b) / 255.0),
            ];
        }
    }
    [0.12, 0.28, 0.06]
}

pub(super) fn hash_u32(x: u32) -> u32 {
    let s = x.wrapping_mul(747_796_405).wrapping_add(2_891_336_453);
    let w = ((s >> ((s >> 28).wrapping_add(4))) ^ s).wrapping_mul(277_803_737);
    (w >> 22) ^ w
}

pub(super) fn hash01(x: u32) -> f32 {
    f32::from_bits(0x3f80_0000 | (hash_u32(x) >> 9)) - 1.0
}

pub(super) fn value_noise_2d(x: f32, y: f32, seed: u32) -> f32 {
    let ix = x.floor() as i32;
    let iy = y.floor() as i32;
    let fx = x - x.floor();
    let fy = y - y.floor();
    let ux = fx * fx * (3.0 - 2.0 * fx);
    let uy = fy * fy * (3.0 - 2.0 * fy);
    let h = |gx: i32, gy: i32| -> f32 {
        let k = (gx as u32).wrapping_mul(374_761_393).wrapping_add((gy as u32).wrapping_mul(668_265_263)) ^ seed;
        hash01(k)
    };
    let a = h(ix, iy);
    let b = h(ix + 1, iy);
    let c = h(ix, iy + 1);
    let d = h(ix + 1, iy + 1);
    (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy
}

pub(super) fn grass_patch_tint(wx: f32, wy: f32, seed: u32) -> [f32; 3] {
    // Macro manchas orgânicas (~3–7 m) quebrando a uniformidade sem padrão repetitivo.
    let n_broad = value_noise_2d(wx * 0.14, wy * 0.14, 0x51a7_3d21) * 2.0 - 1.0;
    let n_mid = value_noise_2d(wx * 0.31 + 11.7, wy * 0.31 - 5.3, 0x9c4e_21b7) * 2.0 - 1.0;
    let n_hue = value_noise_2d(wx * 0.22 - 3.9, wy * 0.22 + 8.4, 0x2f81_c653) * 2.0 - 1.0;
    let blade_j = (hash01(seed ^ 0x7a3b_19d5) * 2.0 - 1.0) * 0.08;
    let lum = (1.0 + 0.14 * n_broad + 0.08 * n_mid + blade_j).clamp(0.74, 1.28);
    let warm = n_hue * 0.10;
    [
        (lum * (1.0 + warm)).clamp(0.0, 1.5),
        (lum * (1.0 - warm * 0.35 + 0.03 * n_mid)).clamp(0.0, 1.5),
        (lum * (1.0 - warm * 0.85)).clamp(0.0, 1.5),
    ]
}
