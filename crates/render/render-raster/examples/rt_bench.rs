//! F4.2: spike de rays/s do SWRT (BVH2 em compute) numa cidade sintética de ≥ 200 mil triângulos.
//!
//! Uso: `cargo run --release -p render-raster --example rt_bench -- [pasta_de_saida]`
//! (padrão: `tests/render/out/f41`). Mede (a) raios primários coerentes 1920×1080, (b) sombras do sol
//! (any-hit) por pixel, (c) raios difusos incoerentes (hemisfério). Mediana de 10 repetições após 2
//! de aquecimento. Declara o adaptador usado (nunca mascara llvmpipe como GPU).

use std::path::PathBuf;
use std::time::Instant;

use render_core::Bvh;
use render_raster::rt::scene_gen::{box_city, hemisphere_dir, Lcg};
use render_raster::rt::{GpuBvh, GpuRay, RtTraverser, TraceMode};
use render_raster::GpuContext;

const WIDTH: u32 = 1920;
const HEIGHT: u32 = 1080;
const REPS: usize = 10;
const WARMUP: usize = 2;
const T_MIN: f32 = 1e-4;

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn norm(a: [f32; 3]) -> [f32; 3] {
    let l = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
    [a[0] / l, a[1] / l, a[2] / l]
}

/// Raios primários de uma câmera pinhole olhando o centro da cidade de cima/de lado.
fn primary_rays(width: u32, height: u32, eye: [f32; 3], target: [f32; 3]) -> Vec<GpuRay> {
    let forward = norm(sub(target, eye));
    let right = norm(cross(forward, [0.0, 0.0, 1.0]));
    let up = cross(right, forward);
    let tan_half = (50.0_f32.to_radians() * 0.5).tan();
    let aspect = width as f32 / height as f32;
    let mut rays = Vec::with_capacity((width * height) as usize);
    for y in 0..height {
        for x in 0..width {
            let sx = ((x as f32 + 0.5) / width as f32 * 2.0 - 1.0) * tan_half * aspect;
            let sy = (1.0 - (y as f32 + 0.5) / height as f32 * 2.0) * tan_half;
            let dir = norm([
                forward[0] + right[0] * sx + up[0] * sy,
                forward[1] + right[1] * sx + up[1] * sy,
                forward[2] + right[2] * sx + up[2] * sy,
            ]);
            rays.push(GpuRay {
                origin: eye,
                t_min: T_MIN,
                dir,
                t_max: 1.0e5,
            });
        }
    }
    rays
}

fn median(samples: &mut [f64]) -> f64 {
    samples.sort_by(f64::total_cmp);
    (samples[samples.len() / 2 - 1] + samples[samples.len() / 2]) / 2.0
}

fn measure(gpu: &GpuContext, tr: &RtTraverser, bvh: &GpuBvh, rays: &[GpuRay], mode: TraceMode) -> (f64, f64) {
    let batch = tr.create_batch(gpu, rays).expect("lote");
    for _ in 0..WARMUP {
        tr.dispatch(gpu, bvh, &batch, mode, false);
    }
    let mut ms: Vec<f64> = (0..REPS).map(|_| tr.dispatch(gpu, bvh, &batch, mode, false).as_secs_f64() * 1000.0).collect();
    let med = median(&mut ms);
    (med, rays.len() as f64 / (med / 1000.0))
}

fn write_png(path: &PathBuf, width: u32, height: u32, rgb: &[u8]) {
    let file = std::fs::File::create(path).expect("png");
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), width, height);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header().expect("cabeçalho").write_image_data(rgb).expect("dados");
}

/// Mapa de calor azul → verde → amarelo → vermelho para `x ∈ [0, 1]`.
fn heat(x: f32) -> [u8; 3] {
    let x = x.clamp(0.0, 1.0);
    let (r, g, b) = if x < 0.33 {
        (0.0, x / 0.33, 1.0 - x / 0.33)
    } else if x < 0.66 {
        ((x - 0.33) / 0.33, 1.0, 0.0)
    } else {
        (1.0, 1.0 - (x - 0.66) / 0.34, 0.0)
    };
    [(r * 255.0) as u8, (g * 255.0) as u8, (b * 255.0) as u8]
}

fn main() {
    let out_dir = std::env::args().nth(1).map_or_else(
        || PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../tests/render/out/f41"),
        PathBuf::from,
    );
    std::fs::create_dir_all(&out_dir).expect("pasta de saída");

    let gpu = GpuContext::new_blocking().expect("GpuContext");
    println!("adaptador: {}", gpu.info);

    // 130×130 caixas × 12 + 2 = 202 802 triângulos; cidade de 1300 m, alturas 5–60 m.
    let (positions, indices) = box_city(130, 10.0, 6.0, 5.0, 60.0, 2026);
    let tri_count = indices.len() / 3;
    let started = Instant::now();
    let bvh = Bvh::build(&positions, &indices).expect("BVH");
    let build_ms = started.elapsed().as_secs_f64() * 1000.0;
    println!(
        "triângulos: {tri_count}, nós: {}, altura: {}, build CPU: {build_ms:.1} ms",
        bvh.nodes.len(),
        bvh.depth()
    );
    let gpu_bvh = GpuBvh::upload(&gpu, &bvh, &positions, &indices).expect("upload");
    println!("upload: {} bytes ({:.2} MiB)", gpu_bvh.upload_bytes, gpu_bvh.upload_bytes as f64 / 1_048_576.0);
    let tr = RtTraverser::new(&gpu);

    let eye = [650.0, -250.0, 220.0];
    let target = [650.0, 650.0, 10.0];
    let primary = primary_rays(WIDTH, HEIGHT, eye, target);
    let (p_ms, p_rate) = measure(&gpu, &tr, &gpu_bvh, &primary, TraceMode::Closest);
    println!("(a) primários 1920x1080 closest-hit: {p_ms:.2} ms, {:.1} Mrays/s", p_rate / 1e6);

    // (b) sombras do sol: origem no ponto de impacto primário, direção do sol (azimute 135°, elevação 45°).
    let hits = {
        let batch = tr.create_batch(&gpu, &primary).expect("lote");
        tr.dispatch(&gpu, &gpu_bvh, &batch, TraceMode::Closest, false);
        tr.read_hits(&gpu, &batch).expect("hits")
    };
    let sun = norm([-0.5, 0.5, 0.707]);
    let mut shadow = Vec::new();
    let mut diffuse = Vec::new();
    let mut rng = Lcg::new(4242);
    for (r, h) in primary.iter().zip(&hits) {
        if !h.is_hit() {
            continue;
        }
        // Recua 1 mm ao longo do raio primário para sair da superfície (sem normal disponível).
        let p = [
            r.origin[0] + r.dir[0] * (h.t - 1e-3),
            r.origin[1] + r.dir[1] * (h.t - 1e-3),
            r.origin[2] + r.dir[2] * (h.t - 1e-3),
        ];
        shadow.push(GpuRay {
            origin: p,
            t_min: T_MIN,
            dir: sun,
            t_max: 1.0e5,
        });
    }
    // (c) difusos: origens no chão entre os prédios (espalhadas), hemisfério +Z, alcance 200 m (GI de curto raio).
    for _ in 0..shadow.len() {
        let origin = [rng.next_f32() * 1300.0, rng.next_f32() * 1300.0, 0.05];
        diffuse.push(GpuRay {
            origin,
            t_min: T_MIN,
            dir: hemisphere_dir(&mut rng),
            t_max: 200.0,
        });
    }
    println!("pixels com impacto primário: {} de {}", shadow.len(), primary.len());
    let (s_ms, s_rate) = measure(&gpu, &tr, &gpu_bvh, &shadow, TraceMode::Any);
    println!("(b) sombras do sol any-hit ({} raios): {s_ms:.2} ms, {:.1} Mrays/s", shadow.len(), s_rate / 1e6);
    let (d_ms, d_rate) = measure(&gpu, &tr, &gpu_bvh, &diffuse, TraceMode::Closest);
    println!(
        "(c) difusos incoerentes closest-hit ({} raios): {d_ms:.2} ms, {:.1} Mrays/s",
        diffuse.len(),
        d_rate / 1e6
    );

    // Entrega visual 960×540: profundidade (t normalizado) e nós visitados (mapa de calor).
    let (w, h) = (960u32, 540u32);
    let rays = primary_rays(w, h, eye, target);
    let batch = tr.create_batch(&gpu, &rays).expect("lote");
    tr.dispatch(&gpu, &gpu_bvh, &batch, TraceMode::Closest, true);
    let hits = tr.read_hits(&gpu, &batch).expect("hits");
    let visits = tr.read_visits(&gpu, &batch).expect("visits");
    let t_max_seen = hits.iter().filter(|h| h.is_hit()).map(|h| h.t).fold(0.0_f32, f32::max);
    let t_min_seen = hits.iter().filter(|h| h.is_hit()).map(|h| h.t).fold(f32::INFINITY, f32::min);
    let depth_rgb: Vec<u8> = hits
        .iter()
        .flat_map(|hit| {
            if hit.is_hit() {
                let g = (255.0 * (1.0 - (hit.t - t_min_seen) / (t_max_seen - t_min_seen))) as u8;
                [g, g, g]
            } else {
                [0, 0, 0]
            }
        })
        .collect();
    write_png(&out_dir.join("profundidade.png"), w, h, &depth_rgb);
    let max_visits = *visits.iter().max().unwrap_or(&1);
    let mean_visits = visits.iter().map(|&v| f64::from(v)).sum::<f64>() / visits.len() as f64;
    let heat_rgb: Vec<u8> = visits.iter().flat_map(|&v| heat(v as f32 / max_visits as f32)).collect();
    write_png(&out_dir.join("travessia-nos.png"), w, h, &heat_rgb);
    println!(
        "nós visitados/raio (960x540): média {mean_visits:.1}, máx {max_visits}; PNGs em {}",
        out_dir.display()
    );
}
