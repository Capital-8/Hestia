//! Gera as imagens de entrega da E6a a partir do espelho em CPU (`bruneton_cpu`).
//!
//! Uso (em `crates/render`): `cargo run --release -p render-atmosphere --example ceu_png`.
//! Grava em `tests/render/out/e6a/` (raiz do worktree): LUT de transmitância, fatia do inscatter
//! reduzido e o céu equirretangular (360° × 90°, 512×256) para sol a 10°, 30°, 60° e 90°.
//! A exposição é fixa (sem auto-exposição) e o tonemap é o ACES Hill de `render-post`
//! (mesmas matrizes e mesmo fit; cópia local porque o exemplo não pode importar `render-post`).

use std::io::{self, Write};
use std::path::PathBuf;
use std::time::Instant;

use render_atmosphere::bruneton_cpu as b;
use render_atmosphere::multiplo as m;

// Mesmas constantes de `render-post/src/tonemap_cpu.rs` (ACES Hill).
const ACES_INPUT: [[f32; 3]; 3] = [[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]];
const ACES_OUTPUT: [[f32; 3]; 3] = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];

// Exposição de exibição fixa: 1 cd/m² vira 1e-4 antes do ACES (que recebe 2× esse valor).
const EXPOSURE: f32 = 1e-4;
const WIDTH: usize = 512;
const HEIGHT: usize = 256;

fn mat_mul(m: &[[f32; 3]; 3], v: [f32; 3]) -> [f32; 3] {
    [0, 1, 2].map(|row| m[row][0] * v[0] + m[row][1] * v[1] + m[row][2] * v[2])
}

fn aces_fit(v: f32) -> f32 {
    (v * (v + 0.024_578_6) - 0.000_090_537) / (v * (0.983_729 * v + 0.432_951) + 0.238_081)
}

fn aces_hill(rgb: [f32; 3], scale: f32) -> [f32; 3] {
    let v = mat_mul(&ACES_INPUT, rgb.map(|c| c * scale));
    mat_mul(&ACES_OUTPUT, v.map(aces_fit)).map(|c| c.clamp(0.0, 1.0))
}

fn srgb_encode(c: f32) -> u8 {
    let v = if c <= 0.003_130_8 { 12.92 * c } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 };
    (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

/// Radiância (cd/m², RGB linear) para bytes sRGB via ACES Hill com a exposição fixa.
fn to_bytes(rgb: [f32; 3]) -> [u8; 3] {
    aces_hill(rgb, 2.0 * EXPOSURE).map(srgb_encode)
}

/// Transmitância (adimensional, 0..1) para bytes sRGB: ACES Hill com escala 1, sem exposição de radiância.
fn transmittance_to_bytes(t: [f32; 3]) -> [u8; 3] {
    aces_hill(t, 1.0).map(srgb_encode)
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xedb8_8320 } else { crc >> 1 };
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut bsum) = (1u32, 0u32);
    for &byte in data {
        a = (a + u32::from(byte)) % 65521;
        bsum = (bsum + a) % 65521;
    }
    (bsum << 16) | a
}

fn png_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend((data.len() as u32).to_be_bytes());
    let mut body = kind.to_vec();
    body.extend_from_slice(data);
    out.extend_from_slice(&body);
    out.extend(crc32(&body).to_be_bytes());
}

/// PNG RGB de 8 bits com deflate "stored" (sem compressão), suficiente para as imagens de entrega.
fn write_png(path: &PathBuf, width: usize, height: usize, rgb: &[u8]) -> io::Result<()> {
    let mut raw = Vec::with_capacity((width * 3 + 1) * height);
    for row in 0..height {
        raw.push(0);
        raw.extend_from_slice(&rgb[row * width * 3..(row + 1) * width * 3]);
    }
    let mut zlib = vec![0x78, 0x01];
    let blocks: Vec<&[u8]> = raw.chunks(65_535).collect();
    for (i, block) in blocks.iter().enumerate() {
        zlib.push(u8::from(i + 1 == blocks.len()));
        let len = block.len() as u16;
        zlib.extend(len.to_le_bytes());
        zlib.extend((!len).to_le_bytes());
        zlib.extend_from_slice(block);
    }
    zlib.extend(adler32(&raw).to_be_bytes());
    let mut ihdr = Vec::new();
    ihdr.extend((width as u32).to_be_bytes());
    ihdr.extend((height as u32).to_be_bytes());
    ihdr.extend([8, 2, 0, 0, 0]);
    let mut png = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    png_chunk(&mut png, b"IHDR", &ihdr);
    png_chunk(&mut png, b"IDAT", &zlib);
    png_chunk(&mut png, b"IEND", &[]);
    std::fs::File::create(path)?.write_all(&png)
}

/// Céu equirretangular 512×256 (φ de −π a π em x; θ de 90° no topo a 0° na base) para `sun`,
/// com o disco solar acumulado por supersamostragem 4×4 por pixel.
fn sky_equirect(sun: [f32; 3], com_multiplo: bool) -> Vec<[f32; 3]> {
    let radius = b::SUN_RADIUS_DEG.to_radians() as f32;
    let disk = b::sun_disk_cpu(50.0, sun);
    let mut image = Vec::with_capacity(WIDTH * HEIGHT);
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let view_of = |fx: f32, fy: f32| {
                let phi = (x as f32 + fx) / WIDTH as f32 * 2.0 * std::f32::consts::PI - std::f32::consts::PI;
                let theta = (90.0 * (1.0 - (y as f32 + fy) / HEIGHT as f32)).to_radians();
                [theta.cos() * phi.cos(), theta.cos() * phi.sin(), theta.sin()]
            };
            let mut rgb = if com_multiplo {
                b::sky_radiance_cpu(50.0, view_of(0.5, 0.5), sun)
            } else {
                b::sky_radiance_single_cpu(50.0, view_of(0.5, 0.5), sun)
            };
            let mut covered = 0.0_f32;
            for sy in 0..4 {
                for sx in 0..4 {
                    let v = view_of((sx as f32 + 0.5) / 4.0, (sy as f32 + 0.5) / 4.0);
                    let cos_angle = v[0] * sun[0] + v[1] * sun[1] + v[2] * sun[2];
                    if cos_angle.acos() <= radius {
                        covered += 1.0 / 16.0;
                    }
                }
            }
            for (channel, disk_channel) in rgb.iter_mut().zip(disk.radiance) {
                *channel += covered * disk_channel;
            }
            image.push(rgb);
        }
    }
    image
}

/// Imagens lado a lado da E6a2 em `tests/render/out/e6a2/`: esquerda = single scattering (E6a),
/// direita = single + múltiplo. Também mede o tempo e o hash da tabela múltipla em 3 execuções.
fn multiplo_lado_a_lado() -> io::Result<()> {
    let out_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../tests/render/out/e6a2");
    std::fs::create_dir_all(&out_dir)?;
    for run in 1..=3 {
        let t = Instant::now();
        let tabelas = m::gera_tabelas_sem_cache();
        println!(
            "tabelas 4D multiplas rodada {run}: {:.3} s, hash {:016x}",
            t.elapsed().as_secs_f64(),
            m::hash_tabelas(&tabelas)
        );
    }
    for elevation in [10.0_f32, 30.0, 60.0, 90.0] {
        let e = elevation.to_radians();
        let sun = [e.cos(), 0.0, e.sin()];
        let single = sky_equirect(sun, false);
        let multi = sky_equirect(sun, true);
        let mut bytes = Vec::with_capacity(2 * WIDTH * HEIGHT * 3);
        for y in 0..HEIGHT {
            for x in 0..WIDTH {
                bytes.extend(to_bytes(single[y * WIDTH + x]));
            }
            for x in 0..WIDTH {
                bytes.extend(to_bytes(multi[y * WIDTH + x]));
            }
        }
        let name = format!("ceu-lado-a-lado-sol-{elevation:02.0}deg.png");
        write_png(&out_dir.join(&name), 2 * WIDTH, HEIGHT, &bytes)?;
        let zs = b::sky_radiance_single_cpu(50.0, [0.0, 0.0, 1.0], sun);
        let zm = b::sky_radiance_cpu(50.0, [0.0, 0.0, 1.0], sun);
        println!(
            "sol {elevation:>4.0} deg: zenite Y single={:.1} total={:.1} | {name}",
            b::luminance_709(zs),
            b::luminance_709(zm),
        );
    }
    Ok(())
}

fn main() -> io::Result<()> {
    let out_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../tests/render/out/e6a");
    std::fs::create_dir_all(&out_dir)?;

    // 1) LUT de transmitância 256×64 (tempo e hash para o relatório).
    let t0 = Instant::now();
    let lut = b::transmittance_lut();
    println!("transmitancia 256x64: {:.3} s, hash {:016x}", t0.elapsed().as_secs_f64(), b::lut_hash(&lut));
    let mut bytes = Vec::with_capacity(256 * 64 * 3);
    for texel in &lut {
        bytes.extend(transmittance_to_bytes(*texel));
    }
    write_png(&out_dir.join("transmitancia-256x64.png"), 256, 64, &bytes)?;

    // 2) Fatia do inscatter reduzido 32×16×8: ν no índice 4, eixos μ_s (x) × μ (y), ampliada ×16.
    let table = b::inscatter_table();
    let mut slice = Vec::with_capacity(512 * 256 * 3);
    for py in 0..256 {
        let i_mu = 15 - py / 16;
        for px in 0..512 {
            let i_mu_s = px / 16;
            let texel = table[(4 * b::INSCATTER_MU + i_mu) * b::INSCATTER_MU_S + i_mu_s];
            slice.extend(to_bytes(texel));
        }
    }
    write_png(&out_dir.join("inscatter-fatia-nu04.png"), 512, 256, &slice)?;

    // 3) Céu completo para as quatro horas: sol a 10°, 30°, 60° e 90° de elevação, em azimute 0.
    for elevation in [10.0_f32, 30.0, 60.0, 90.0] {
        let e = elevation.to_radians();
        let sun = [e.cos(), 0.0, e.sin()];
        let t1 = Instant::now();
        let image = sky_equirect(sun, false);
        let mut bytes = Vec::with_capacity(WIDTH * HEIGHT * 3);
        for texel in &image {
            bytes.extend(to_bytes(*texel));
        }
        let name = format!("ceu-sol-{elevation:02.0}deg.png");
        write_png(&out_dir.join(&name), WIDTH, HEIGHT, &bytes)?;
        let zenith = b::sky_radiance_single_cpu(50.0, [0.0, 0.0, 1.0], sun);
        let horizon_opposite = b::sky_radiance_single_cpu(50.0, [-1.0, 0.0, 0.0], sun);
        let horizon_side = b::sky_radiance_single_cpu(50.0, [0.0, 1.0, 0.0], sun);
        println!(
            "sol {elevation:>4.0} deg: {:.2} s | zenite Y={:.1} B/R={:.3} | horizonte oposto Y={:.1} B/R={:.3} | 90deg do sol Y={:.1} | {name}",
            t1.elapsed().as_secs_f64(),
            b::luminance_709(zenith),
            zenith[2] / zenith[0],
            b::luminance_709(horizon_opposite),
            horizon_opposite[2] / horizon_opposite[0],
            b::luminance_709(horizon_side),
        );
    }
    println!("imagens em {}", out_dir.display());
    multiplo_lado_a_lado()?;
    Ok(())
}
