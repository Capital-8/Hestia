//! Compressão opcional em blocos para texturas (`BC7` para cor/linear e `BC5` para normais),
//! em Rust puro e sem dependências externas.
//!
//! Desligada por padrão (`HESTIA_RENDER_BC_COMPRESS=1`). Quando ligada e a placa oferece
//! `TEXTURE_COMPRESSION_BC`, a primeira abertura continua subindo RGBA8 imediatamente e comprime
//! as cadeias em segundo plano para o [`TextureDiskCache`]; as aberturas seguintes leem os blocos
//! prontos do disco e usam ~4× menos VRAM.

use render_core::scene::NormalConvention;

use crate::texture_cpu::CpuImage;
use crate::texture_disk_cache::{CachedMipChain, CachedMipLevel, CachedTexFormat};

/// Variável de ambiente que ativa a compressão opcional BC7/BC5 (padrão: desligada).
pub const BC_COMPRESS_ENV: &str = "HESTIA_RENDER_BC_COMPRESS";

/// `true` quando `HESTIA_RENDER_BC_COMPRESS` está explicitamente ligada (`1`/`true`/`yes`).
#[must_use]
pub fn bc_compress_enabled() -> bool {
    std::env::var(BC_COMPRESS_ENV)
        .ok()
        .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
}

/// Dimensão base aceita pelo wgpu para texturas BC (múltipla de 4 e > 0).
#[must_use]
pub const fn is_bc_compatible_size(width: u32, height: u32) -> bool {
    width > 0 && height > 0 && width.is_multiple_of(4) && height.is_multiple_of(4)
}

/// Quantidade esperada de bytes BC7/BC5 para um nível `width × height` (16 bytes por bloco 4×4).
#[must_use]
pub const fn bc_level_byte_len(width: u32, height: u32) -> usize {
    let bx = width.div_ceil(4) as usize;
    let by = height.div_ceil(4) as usize;
    bx * by * 16
}

/// Extrai um bloco 4×4 com repetição de borda para mips não múltiplos de 4 (ex.: 2×2, 1×1).
fn sample_block_4x4(image: &CpuImage, bx: u32, by: u32) -> [[u8; 4]; 16] {
    let mut block = [[0_u8; 4]; 16];
    let max_x = image.width.saturating_sub(1);
    let max_y = image.height.saturating_sub(1);
    for ty in 0..4_u32 {
        let y = (by * 4 + ty).min(max_y) as usize;
        for tx in 0..4_u32 {
            let x = (bx * 4 + tx).min(max_x) as usize;
            let off = (y * image.width as usize + x) * 4;
            block[(ty * 4 + tx) as usize] = [
                image.rgba[off],
                image.rgba[off + 1],
                image.rgba[off + 2],
                image.rgba[off + 3],
            ];
        }
    }
    block
}

// ── BC4 / BC5 (RG unorm para normal maps) ────────────────────────────────────────────────────

fn encode_bc4_block(values: &[u8; 16]) -> [u8; 8] {
    let mut min_v = u8::MAX;
    let mut max_v = 0_u8;
    for &v in values {
        if v < min_v {
            min_v = v;
        }
        if v > max_v {
            max_v = v;
        }
    }
    if min_v == max_v {
        return [min_v, min_v, 0, 0, 0, 0, 0, 0];
    }
    let e0 = max_v;
    let e1 = min_v;
    // Modo 8 níveis (e0 > e1).
    let palette = [
        e0,
        e1,
        ((6 * u16::from(e0) + u16::from(e1) + 3) / 7) as u8,
        ((5 * u16::from(e0) + 2 * u16::from(e1) + 3) / 7) as u8,
        ((4 * u16::from(e0) + 3 * u16::from(e1) + 3) / 7) as u8,
        ((3 * u16::from(e0) + 4 * u16::from(e1) + 3) / 7) as u8,
        ((2 * u16::from(e0) + 5 * u16::from(e1) + 3) / 7) as u8,
        ((u16::from(e0) + 6 * u16::from(e1) + 3) / 7) as u8,
    ];
    let mut bits = 0_u64;
    for (i, &v) in values.iter().enumerate() {
        let mut best_idx = 0_u64;
        let mut best_err = u16::MAX;
        for (pi, &pv) in palette.iter().enumerate() {
            let err = u16::from(v.abs_diff(pv));
            if err < best_err {
                best_err = err;
                best_idx = pi as u64;
            }
        }
        bits |= best_idx << (i * 3);
    }
    let mut out = [0_u8; 8];
    out[0] = e0;
    out[1] = e1;
    let idx_bytes = bits.to_le_bytes();
    out[2..8].copy_from_slice(&idx_bytes[0..6]);
    out
}

#[cfg(test)]
fn decode_bc4_block(block: &[u8; 8]) -> [u8; 16] {
    decode_bc4_block_pub(block)
}

/// Normaliza um texel de mapa de normal `(R,G,B)` para comprimento unitário (com `nz >= 0`)
/// antes de empacotar `X,Y` em `BC5_RG_UNORM`, evitando erro de reconstrução quando a fonte
/// não está unitária.
#[inline]
fn normalize_normal_xy(p: [u8; 4]) -> (u8, u8) {
    let x = f32::from(p[0]) / 255.0 * 2.0 - 1.0;
    let y = f32::from(p[1]) / 255.0 * 2.0 - 1.0;
    let z = (f32::from(p[2]) / 255.0 * 2.0 - 1.0).max(0.0);
    let len = (x * x + y * y + z * z).sqrt();
    if len <= 1e-6 {
        return (128, 128);
    }
    let nx = (x / len).clamp(-1.0, 1.0);
    let ny = (y / len).clamp(-1.0, 1.0);
    let enc = |v: f32| ((v * 0.5 + 0.5) * 255.0).round().clamp(0.0, 255.0) as u8;
    (enc(nx), enc(ny))
}

/// Codifica uma imagem RGBA8 (canais R e G normalizados) para `BC5_RG_UNORM`.
#[must_use]
pub fn encode_bc5_rg_unorm(image: &CpuImage) -> Vec<u8> {
    let bx_count = image.width.div_ceil(4);
    let by_count = image.height.div_ceil(4);
    let mut out = Vec::with_capacity((bx_count * by_count * 16) as usize);
    for by in 0..by_count {
        for bx in 0..bx_count {
            let block = sample_block_4x4(image, bx, by);
            let mut r = [0_u8; 16];
            let mut g = [0_u8; 16];
            for i in 0..16 {
                let (nx, ny) = normalize_normal_xy(block[i]);
                r[i] = nx;
                g[i] = ny;
            }
            out.extend_from_slice(&encode_bc4_block(&r));
            out.extend_from_slice(&encode_bc4_block(&g));
        }
    }
    out
}

/// Decodifica `BC5_RG_UNORM` de volta para RGBA8 reconstruindo `+Z` unitário (usado em testes e relatórios).
#[must_use]
#[cfg(test)]
pub fn decode_bc5_rg_unorm_to_rgba(width: u32, height: u32, bytes: &[u8]) -> CpuImage {
    decode_bc5_rg_unorm_public(width, height, bytes)
}

/// Decodifica `BC5_RG_UNORM` para RGBA8 reconstruindo Z (`sqrt(max(0, 1 - x² - y²))`).
#[must_use]
pub fn decode_bc5_rg_unorm_public(width: u32, height: u32, bytes: &[u8]) -> CpuImage {
    let bx_count = width.div_ceil(4) as usize;
    let by_count = height.div_ceil(4) as usize;
    let mut rgba = vec![0_u8; width as usize * height as usize * 4];
    for by in 0..by_count {
        for bx in 0..bx_count {
            let base = (by * bx_count + bx) * 16;
            let mut r_blk = [0_u8; 8];
            let mut g_blk = [0_u8; 8];
            r_blk.copy_from_slice(&bytes[base..base + 8]);
            g_blk.copy_from_slice(&bytes[base + 8..base + 16]);
            let rs = decode_bc4_block_pub(&r_blk);
            let gs = decode_bc4_block_pub(&g_blk);
            for ty in 0..4_usize {
                let y = by * 4 + ty;
                if y >= height as usize {
                    continue;
                }
                for tx in 0..4_usize {
                    let x = bx * 4 + tx;
                    if x >= width as usize {
                        continue;
                    }
                    let i = ty * 4 + tx;
                    let nx = f32::from(rs[i]) / 255.0 * 2.0 - 1.0;
                    let ny = f32::from(gs[i]) / 255.0 * 2.0 - 1.0;
                    let nz = (1.0 - nx * nx - ny * ny).max(0.0).sqrt();
                    let off = (y * width as usize + x) * 4;
                    rgba[off] = rs[i];
                    rgba[off + 1] = gs[i];
                    rgba[off + 2] = ((nz * 0.5 + 0.5) * 255.0).round().clamp(0.0, 255.0) as u8;
                    rgba[off + 3] = 255;
                }
            }
        }
    }
    CpuImage { width, height, rgba }
}

fn decode_bc4_block_pub(block: &[u8; 8]) -> [u8; 16] {
    let e0 = block[0];
    let e1 = block[1];
    let palette = if e0 > e1 {
        [
            e0,
            e1,
            ((6 * u16::from(e0) + u16::from(e1) + 3) / 7) as u8,
            ((5 * u16::from(e0) + 2 * u16::from(e1) + 3) / 7) as u8,
            ((4 * u16::from(e0) + 3 * u16::from(e1) + 3) / 7) as u8,
            ((3 * u16::from(e0) + 4 * u16::from(e1) + 3) / 7) as u8,
            ((2 * u16::from(e0) + 5 * u16::from(e1) + 3) / 7) as u8,
            ((u16::from(e0) + 6 * u16::from(e1) + 3) / 7) as u8,
        ]
    } else {
        [
            e0,
            e1,
            ((4 * u16::from(e0) + u16::from(e1) + 2) / 5) as u8,
            ((3 * u16::from(e0) + 2 * u16::from(e1) + 2) / 5) as u8,
            ((2 * u16::from(e0) + 3 * u16::from(e1) + 2) / 5) as u8,
            ((u16::from(e0) + 4 * u16::from(e1) + 2) / 5) as u8,
            0,
            255,
        ]
    };
    let mut idx_bytes = [0_u8; 8];
    idx_bytes[0..6].copy_from_slice(&block[2..8]);
    let bits = u64::from_le_bytes(idx_bytes);
    let mut out = [0_u8; 16];
    for (i, dst) in out.iter_mut().enumerate() {
        *dst = palette[((bits >> (i * 3)) & 0x7) as usize];
    }
    out
}

// ── BC7 Mode 6 (1 subset, RGBA 7777 + P-bit único por ponta, índices 4 bits) ─────────────────

const BC7_WEIGHTS4: [u32; 16] = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];

#[inline]
fn bc7_interp(e0: u8, e1: u8, w: u32) -> u8 {
    (((64 - w) * u32::from(e0) + w * u32::from(e1) + 32) >> 6) as u8
}

fn push_bits(out: &mut u128, pos: &mut u32, val: u32, width: u32) {
    let mask = (1_u128 << width) - 1;
    *out |= (u128::from(val) & mask) << *pos;
    *pos += width;
}

fn fit_mode6_endpoints(pixels: &[[u8; 4]; 16]) -> ([f32; 4], [f32; 4]) {
    let mut mean = [0.0_f32; 4];
    let mut min_c = [255.0_f32; 4];
    let mut max_c = [0.0_f32; 4];
    for p in pixels {
        for c in 0..4 {
            let v = f32::from(p[c]);
            mean[c] += v;
            if v < min_c[c] {
                min_c[c] = v;
            }
            if v > max_c[c] {
                max_c[c] = v;
            }
        }
    }
    for v in &mut mean {
        *v /= 16.0;
    }
    // Bloco uniforme: evita divisões degeneradas.
    let mut axis = [max_c[0] - min_c[0], max_c[1] - min_c[1], max_c[2] - min_c[2], max_c[3] - min_c[3]];
    let max_span = axis.iter().copied().fold(0.0_f32, f32::max);
    if max_span < 0.5 {
        return (min_c, min_c);
    }
    // Covariância 4×4 e 6 iterações de potência para o eixo principal.
    let mut cov = [[0.0_f32; 4]; 4];
    for p in pixels {
        let d = [
            f32::from(p[0]) - mean[0],
            f32::from(p[1]) - mean[1],
            f32::from(p[2]) - mean[2],
            f32::from(p[3]) - mean[3],
        ];
        for r in 0..4 {
            for c in 0..4 {
                cov[r][c] += d[r] * d[c];
            }
        }
    }
    for _ in 0..6 {
        let mut next = [0.0_f32; 4];
        for r in 0..4 {
            next[r] = cov[r][0] * axis[0] + cov[r][1] * axis[1] + cov[r][2] * axis[2] + cov[r][3] * axis[3];
        }
        let len = (next[0] * next[0] + next[1] * next[1] + next[2] * next[2] + next[3] * next[3]).sqrt();
        if len < 1e-6 {
            break;
        }
        axis = [next[0] / len, next[1] / len, next[2] / len, next[3] / len];
    }
    let mut min_t = f32::INFINITY;
    let mut max_t = f32::NEG_INFINITY;
    let mut e0 = min_c;
    let mut e1 = max_c;
    for p in pixels {
        let t = (f32::from(p[0]) - mean[0]) * axis[0]
            + (f32::from(p[1]) - mean[1]) * axis[1]
            + (f32::from(p[2]) - mean[2]) * axis[2]
            + (f32::from(p[3]) - mean[3]) * axis[3];
        if t < min_t {
            min_t = t;
            e0 = [f32::from(p[0]), f32::from(p[1]), f32::from(p[2]), f32::from(p[3])];
        }
        if t > max_t {
            max_t = t;
            e1 = [f32::from(p[0]), f32::from(p[1]), f32::from(p[2]), f32::from(p[3])];
        }
    }
    // 1 passo de refinamento por mínimos quadrados ao longo do segmento.
    let dir = [e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2], e1[3] - e0[3]];
    let dir2 = dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2] + dir[3] * dir[3];
    if dir2 > 1e-4 {
        let (mut aa, mut ab, mut bb) = (0.0_f32, 0.0_f32, 0.0_f32);
        let mut ap = [0.0_f32; 4];
        let mut bp = [0.0_f32; 4];
        for p in pixels {
            let t = (((f32::from(p[0]) - e0[0]) * dir[0]
                + (f32::from(p[1]) - e0[1]) * dir[1]
                + (f32::from(p[2]) - e0[2]) * dir[2]
                + (f32::from(p[3]) - e0[3]) * dir[3])
                / dir2)
                .clamp(0.0, 1.0);
            let a = 1.0 - t;
            let b = t;
            aa += a * a;
            ab += a * b;
            bb += b * b;
            for c in 0..4 {
                let v = f32::from(p[c]);
                ap[c] += a * v;
                bp[c] += b * v;
            }
        }
        let det = aa * bb - ab * ab;
        if det.abs() > 1e-4 {
            let inv = 1.0 / det;
            for c in 0..4 {
                e0[c] = ((bb * ap[c] - ab * bp[c]) * inv).clamp(0.0, 255.0);
                e1[c] = ((aa * bp[c] - ab * ap[c]) * inv).clamp(0.0, 255.0);
            }
        }
    }
    (e0, e1)
}

fn quantize_7bit_with_p(v: f32, p: u8) -> u8 {
    ((v - f32::from(p)) * 0.5).round().clamp(0.0, 127.0) as u8
}

fn eval_mode6_candidate(pixels: &[[u8; 4]; 16], q0: [u8; 4], q1: [u8; 4], p0: u8, p1: u8) -> (u64, [u8; 16]) {
    let e0 = [
        (q0[0] << 1) | p0,
        (q0[1] << 1) | p0,
        (q0[2] << 1) | p0,
        (q0[3] << 1) | p0,
    ];
    let e1 = [
        (q1[0] << 1) | p1,
        (q1[1] << 1) | p1,
        (q1[2] << 1) | p1,
        (q1[3] << 1) | p1,
    ];
    let mut palette = [[0_u8; 4]; 16];
    for (wi, &w) in BC7_WEIGHTS4.iter().enumerate() {
        for c in 0..4 {
            palette[wi][c] = bc7_interp(e0[c], e1[c], w);
        }
    }
    let mut total_err = 0_u64;
    let mut indices = [0_u8; 16];
    for (pi, px) in pixels.iter().enumerate() {
        let mut best_i = 0_u8;
        let mut best_e = u32::MAX;
        for (wi, pal) in palette.iter().enumerate() {
            let dr = i32::from(px[0]) - i32::from(pal[0]);
            let dg = i32::from(px[1]) - i32::from(pal[1]);
            let db = i32::from(px[2]) - i32::from(pal[2]);
            let da = i32::from(px[3]) - i32::from(pal[3]);
            // Peso ligeiramente maior em RGB perceptivo mantendo alfa preciso.
            let err = (dr * dr + dg * dg + db * db + da * da) as u32;
            if err < best_e {
                best_e = err;
                best_i = wi as u8;
            }
        }
        indices[pi] = best_i;
        total_err += u64::from(best_e);
    }
    (total_err, indices)
}

fn encode_bc7_mode6_block(pixels: &[[u8; 4]; 16]) -> [u8; 16] {
    let (e0_f, e1_f) = fit_mode6_endpoints(pixels);
    let mut best_err = u64::MAX;
    let mut best = ([0_u8; 4], [0_u8; 4], 0_u8, 0_u8, [0_u8; 16]);
    for p0 in 0_u8..=1 {
        let q0: [u8; 4] = std::array::from_fn(|c| quantize_7bit_with_p(e0_f[c], p0));
        for p1 in 0_u8..=1 {
            let q1: [u8; 4] = std::array::from_fn(|c| quantize_7bit_with_p(e1_f[c], p1));
            let (err, indices) = eval_mode6_candidate(pixels, q0, q1, p0, p1);
            if err < best_err {
                best_err = err;
                best = (q0, q1, p0, p1, indices);
            }
        }
    }
    let (mut q0, mut q1, mut p0, mut p1, mut indices) = best;
    // Regra da âncora do BC7: índice do texel 0 precisa caber em 3 bits (0..=7).
    if indices[0] >= 8 {
        std::mem::swap(&mut q0, &mut q1);
        std::mem::swap(&mut p0, &mut p1);
        for idx in &mut indices {
            *idx = 15 - *idx;
        }
    }
    let mut packed = 0_u128;
    let mut pos = 0_u32;
    // Mode 6: bits 0..5 = 0, bit 6 = 1.
    push_bits(&mut packed, &mut pos, 0b100_0000, 7);
    for c in 0..4 {
        push_bits(&mut packed, &mut pos, u32::from(q0[c]), 7);
        push_bits(&mut packed, &mut pos, u32::from(q1[c]), 7);
    }
    push_bits(&mut packed, &mut pos, u32::from(p0), 1);
    push_bits(&mut packed, &mut pos, u32::from(p1), 1);
    push_bits(&mut packed, &mut pos, u32::from(indices[0]), 3);
    for &idx in &indices[1..] {
        push_bits(&mut packed, &mut pos, u32::from(idx), 4);
    }
    debug_assert_eq!(pos, 128);
    packed.to_le_bytes()
}

/// Codifica uma imagem RGBA8 para `BC7` (modo 6, serve para `Bc7RgbaUnormSrgb` e `Bc7RgbaUnorm`).
#[must_use]
pub fn encode_bc7_rgba(image: &CpuImage) -> Vec<u8> {
    let bx_count = image.width.div_ceil(4);
    let by_count = image.height.div_ceil(4);
    let mut out = Vec::with_capacity((bx_count * by_count * 16) as usize);
    for by in 0..by_count {
        for bx in 0..bx_count {
            let block = sample_block_4x4(image, bx, by);
            out.extend_from_slice(&encode_bc7_mode6_block(&block));
        }
    }
    out
}

/// Decodifica um buffer `BC7` (modo 6) de volta para RGBA8 (testes e relatórios de erro).
#[must_use]
pub fn decode_bc7_rgba(width: u32, height: u32, bytes: &[u8]) -> CpuImage {
    let bx_count = width.div_ceil(4) as usize;
    let by_count = height.div_ceil(4) as usize;
    let mut rgba = vec![0_u8; width as usize * height as usize * 4];
    for by in 0..by_count {
        for bx in 0..bx_count {
            let base = (by * bx_count + bx) * 16;
            let mut raw = [0_u8; 16];
            raw.copy_from_slice(&bytes[base..base + 16]);
            let bits = u128::from_le_bytes(raw);
            let mut pos = 7_u32;
            let mut read = |w: u32| -> u8 {
                let v = ((bits >> pos) & ((1_u128 << w) - 1)) as u8;
                pos += w;
                v
            };
            let mut q0 = [0_u8; 4];
            let mut q1 = [0_u8; 4];
            for c in 0..4 {
                q0[c] = read(7);
                q1[c] = read(7);
            }
            let p0 = read(1);
            let p1 = read(1);
            let e0: [u8; 4] = std::array::from_fn(|c| (q0[c] << 1) | p0);
            let e1: [u8; 4] = std::array::from_fn(|c| (q1[c] << 1) | p1);
            let mut indices = [0_u8; 16];
            indices[0] = read(3);
            for slot in &mut indices[1..] {
                *slot = read(4);
            }
            for ty in 0..4_usize {
                let y = by * 4 + ty;
                if y >= height as usize {
                    continue;
                }
                for tx in 0..4_usize {
                    let x = bx * 4 + tx;
                    if x >= width as usize {
                        continue;
                    }
                    let w = BC7_WEIGHTS4[usize::from(indices[ty * 4 + tx])];
                    let off = (y * width as usize + x) * 4;
                    for c in 0..4 {
                        rgba[off + c] = bc7_interp(e0[c], e1[c], w);
                    }
                }
            }
        }
    }
    CpuImage { width, height, rgba }
}

/// Comprime uma cadeia inteira de mips para `Bc7Srgb`, `Bc7Unorm` ou `Bc5RgUnorm`.
#[must_use]
pub fn compress_mip_chain(chain: &[CpuImage], format: CachedTexFormat) -> CachedMipChain {
    let levels = chain
        .iter()
        .map(|level| {
            let data = match format {
                CachedTexFormat::Bc5RgUnorm => encode_bc5_rg_unorm(level),
                CachedTexFormat::Bc7Srgb | CachedTexFormat::Bc7Unorm => encode_bc7_rgba(level),
                CachedTexFormat::Rgba8Srgb | CachedTexFormat::Rgba8Unorm => level.rgba.clone(),
            };
            CachedMipLevel {
                width: level.width,
                height: level.height,
                data,
            }
        })
        .collect();
    CachedMipChain { format, levels }
}

/// Mantém referência explícita para `NormalConvention` quando usado por ferramentas externas.
pub fn bc5_tag_for(convention: NormalConvention) -> &'static str {
    match convention {
        NormalConvention::Gl => "gl",
        NormalConvention::Dx => "dx",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gradient_rgba(width: u32, height: u32) -> CpuImage {
        let mut rgba = Vec::with_capacity((width * height * 4) as usize);
        for y in 0..height {
            for x in 0..width {
                let r = ((x * 255) / width.max(1)) as u8;
                let g = ((y * 255) / height.max(1)) as u8;
                let b = (((x + y) * 127) / width.max(1)) as u8;
                let a = (180 + ((x + y) * 75) / (width * 2).max(1)) as u8;
                rgba.extend_from_slice(&[r, g, b, a]);
            }
        }
        CpuImage { width, height, rgba }
    }

    fn normal_patch(width: u32, height: u32) -> CpuImage {
        let mut rgba = Vec::with_capacity((width * height * 4) as usize);
        for y in 0..height {
            for x in 0..width {
                let nx = ((x as f32 / width as f32) * 2.0 - 1.0) * 0.45;
                let ny = ((y as f32 / height as f32) * 2.0 - 1.0) * 0.45;
                let nz = (1.0 - nx * nx - ny * ny).sqrt();
                let enc = |v: f32| ((v * 0.5 + 0.5) * 255.0).round().clamp(0.0, 255.0) as u8;
                rgba.extend_from_slice(&[enc(nx), enc(ny), enc(nz), 255]);
            }
        }
        CpuImage { width, height, rgba }
    }

    #[test]
    fn bc7_tamanho_de_bloco_e_qualidade_em_gradiente() {
        // (a) Gradiente RGBA correlacionado (1D): erro médio muito baixo no Mode 6.
        let mut rgba = Vec::with_capacity(32 * 32 * 4);
        for y in 0..32_u32 {
            for x in 0..32_u32 {
                let t = ((x + y) * 255) / 62;
                rgba.extend_from_slice(&[t as u8, (255 - t) as u8, (t / 2 + 64) as u8, (180 + t * 75 / 255) as u8]);
            }
        }
        let smooth = CpuImage {
            width: 32,
            height: 32,
            rgba,
        };
        let encoded_smooth = encode_bc7_rgba(&smooth);
        assert_eq!(encoded_smooth.len(), bc_level_byte_len(32, 32));
        assert_eq!(encoded_smooth.len() * 4, smooth.rgba.len());
        let dec_smooth = decode_bc7_rgba(32, 32, &encoded_smooth);
        let mut sum_s = 0_u64;
        let mut max_s = 0_u8;
        for (a, b) in smooth.rgba.iter().zip(&dec_smooth.rgba) {
            let d = a.abs_diff(*b);
            sum_s += u64::from(d);
            max_s = max_s.max(d);
        }
        let mean_s = sum_s as f64 / smooth.rgba.len() as f64;
        assert!(mean_s < 1.5, "erro médio BC7 (gradiente correlacionado): {mean_s:.3}");
        assert!(max_s < 12, "erro máx BC7 (gradiente correlacionado): {max_s}");

        // (b) Gradiente 2D ortogonal em R(x) e G(y): piso geométrico de 1 subset fica < 3.5.
        let img = gradient_rgba(32, 32);
        let encoded = encode_bc7_rgba(&img);
        assert_eq!(encoded.len(), bc_level_byte_len(32, 32));
        let dec = decode_bc7_rgba(32, 32, &encoded);
        let mut sum = 0_u64;
        let mut max_d = 0_u8;
        for (a, b) in img.rgba.iter().zip(&dec.rgba) {
            let d = a.abs_diff(*b);
            sum += u64::from(d);
            max_d = max_d.max(d);
        }
        let mean = sum as f64 / img.rgba.len() as f64;
        assert!(mean < 3.5, "erro médio BC7 (gradiente 2D): {mean:.3}");
        assert!(max_d < 24, "erro máx BC7 (gradiente 2D): {max_d}");
    }

    #[test]
    fn bc5_normaliza_vetores_nao_unitarios_antes_de_codificar() {
        // Simula texels de comprimento ~0.68 (como alguns normal maps de catálogo).
        let mut rgba = Vec::with_capacity(16 * 16 * 4);
        for y in 0..16_u32 {
            for x in 0..16_u32 {
                let nx = ((x as f32 / 15.0) * 2.0 - 1.0) * 0.2;
                let ny = ((y as f32 / 15.0) * 2.0 - 1.0) * 0.2;
                let nz = 0.52_f32;
                let enc = |v: f32| ((v * 0.5 + 0.5) * 255.0).round().clamp(0.0, 255.0) as u8;
                rgba.extend_from_slice(&[enc(nx), enc(ny), enc(nz), 255]);
            }
        }
        let img = CpuImage {
            width: 16,
            height: 16,
            rgba,
        };
        let enc = encode_bc5_rg_unorm(&img);
        let dec = decode_bc5_rg_unorm_to_rgba(16, 16, &enc);
        let mut sum_deg = 0.0_f64;
        for (pa, pb) in img.rgba.chunks_exact(4).zip(dec.rgba.chunks_exact(4)) {
            let to_n = |p: &[u8]| -> [f64; 3] {
                let x = f64::from(p[0]) / 255.0 * 2.0 - 1.0;
                let y = f64::from(p[1]) / 255.0 * 2.0 - 1.0;
                let z = (f64::from(p[2]) / 255.0 * 2.0 - 1.0).max(0.0);
                let len = (x * x + y * y + z * z).sqrt().max(1e-9);
                [x / len, y / len, z / len]
            };
            let na = to_n(pa);
            let nb = to_n(pb);
            let dot = (na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]).clamp(-1.0, 1.0);
            sum_deg += dot.acos().to_degrees();
        }
        let mean_deg = sum_deg / 256.0;
        assert!(mean_deg < 0.6, "erro médio angular BC5 (entrada não-unitária): {mean_deg:.3}°");
    }

    #[test]
    fn bc5_normal_reconstruida_tem_erro_angular_baixo() {
        let img = normal_patch(32, 32);
        let encoded = encode_bc5_rg_unorm(&img);
        assert_eq!(encoded.len(), bc_level_byte_len(32, 32));
        let dec = decode_bc5_rg_unorm_to_rgba(32, 32, &encoded);

        let mut sum_deg = 0.0_f64;
        let mut max_deg = 0.0_f64;
        for (pa, pb) in img.rgba.chunks_exact(4).zip(dec.rgba.chunks_exact(4)) {
            let to_n = |p: &[u8]| -> [f64; 3] {
                let x = f64::from(p[0]) / 255.0 * 2.0 - 1.0;
                let y = f64::from(p[1]) / 255.0 * 2.0 - 1.0;
                let z = f64::from(p[2]) / 255.0 * 2.0 - 1.0;
                let len = (x * x + y * y + z * z).sqrt().max(1e-9);
                [x / len, y / len, z / len]
            };
            let na = to_n(pa);
            let nb = to_n(pb);
            let dot = (na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]).clamp(-1.0, 1.0);
            let deg = dot.acos().to_degrees();
            sum_deg += deg;
            if deg > max_deg {
                max_deg = deg;
            }
        }
        let mean_deg = sum_deg / (32.0 * 32.0);
        assert!(mean_deg < 0.6, "erro médio angular BC5: {mean_deg:.3}°");
        assert!(max_deg < 3.0, "erro máx angular BC5: {max_deg:.3}°");
    }

    #[test]
    fn compressao_lida_com_mips_menores_que_4x4() {
        let small = CpuImage {
            width: 2,
            height: 2,
            rgba: vec![10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255],
        };
        let tiny = CpuImage {
            width: 1,
            height: 1,
            rgba: vec![128, 128, 255, 255],
        };
        let bc7 = compress_mip_chain(&[small.clone(), tiny.clone()], CachedTexFormat::Bc7Srgb);
        assert_eq!(bc7.levels[0].data.len(), 16);
        assert_eq!(bc7.levels[1].data.len(), 16);
        let bc5 = compress_mip_chain(&[small, tiny], CachedTexFormat::Bc5RgUnorm);
        assert_eq!(bc5.levels[0].data.len(), 16);
        assert_eq!(bc5.levels[1].data.len(), 16);
        assert_eq!(decode_bc4_block(&[128, 128, 0, 0, 0, 0, 0, 0]), [128; 16]);
    }
}
