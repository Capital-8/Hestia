//! W25a — teste de GPU **ignorado**: renderiza o cache por direção e confere (a) ausência de
//! estrias (diferença média entre texels vizinhos abaixo de um limite literal), (b) alguns texels
//! contra a referência em CPU (`clouds_cpu::march`) e (c) o mapa 2D da sombra contra
//! `clouds_cpu::cloud_shadow_at`. Roda só na janela de qualidade:
//! `~/hestia-tools/pesado.sh cargo test -p render-atmosphere --test clouds_gpu -- --ignored --test-threads=1`.
//! Sem adaptador, sai sem falhar (`GpuError::NoAdapter`).
//!
//! A direção de cada texel vem de `clouds_cache::texel_to_direction` (a mesma função que o WGSL
//! repete), então a comparação com a CPU também valida o mapeamento direção↔texel.

use render_atmosphere::clouds::{CloudsGpu, CloudsUniform, CLOUD_SHADOW_EXTENT_M};
use render_atmosphere::clouds_cache::{cache_key, texel_to_direction};
use render_atmosphere::clouds_cpu::{cloud_shadow_at, march, normalize3, CloudLighting, CloudsParams};
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

const CACHE_WIDTH: u32 = 256;
const CACHE_HEIGHT: u32 = 64;
const SHADOW_SIZE: u32 = 32;
const SEED: u32 = 1234;
/// Diferença média (relativa) entre texels vizinhos na horizontal: acima disto o cache tem estrias.
const STREAK_LIMIT: f32 = 0.35;

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn clouds() -> CloudsParams {
    CloudsParams {
        base_height: 1200.0,
        thickness: 800.0,
        density: 0.7,
        variety: 0.4,
        cirrus: 0.4,
        contrails: 0,
        offset: [150.0, -300.0],
        wind_offset: [0.05, -0.02],
        evolution: 0.0,
        layers: render_atmosphere::clouds_cpu::SkyLayers::default(),
    }
}

fn lighting() -> CloudLighting {
    CloudLighting {
        sun_direction: normalize3([0.2, 0.15, 0.97]),
        sun_irradiance: [150.0, 180.0, 210.0],
        sky_irradiance: [20.0, 30.0, 50.0],
        sky_irradiance_top: [16.0, 24.0, 40.0],
        ground_irradiance: [10.0, 12.0, 13.0],
    }
}

/// Hash inteiro do WGSL/CPU (`hash_u32`), replicado aqui para a semente por texel.
fn hash_u32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

fn texel_seed(x: u32, y: u32) -> u32 {
    SEED ^ hash_u32(x.wrapping_mul(0x9e37_79b1) ^ y.wrapping_mul(0x85eb_ca77))
}

fn read_pixels(gpu: &GpuContext, texture: &wgpu::Texture, width: u32, height: u32) -> Vec<[f32; 4]> {
    let bytes = read_texture(gpu, texture, width, height).expect("leitura da textura das nuvens");
    bytes
        .chunks_exact(16)
        .map(|texel| [0, 1, 2, 3].map(|c| f32::from_le_bytes([texel[4 * c], texel[4 * c + 1], texel[4 * c + 2], texel[4 * c + 3]])))
        .collect()
}

fn luminance(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Roda o passe até a geração fechar (textura anterior valendo enquanto a nova não fica pronta).
fn render_until_ready(gpu: &GpuContext, pass: &mut CloudsGpu, frame: &CloudsUniform, key: render_atmosphere::clouds_cache::CloudCacheKey) {
    for _ in 0..64 {
        let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("teste.clouds.cache"),
        });
        let run = pass.encode(&gpu.queue, &mut encoder, frame, key);
        gpu.queue.submit(Some(encoder.finish()));
        if run.completed {
            return;
        }
    }
    panic!("cache não completou em 64 quadros");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn cache_de_direcao_nao_tem_estrias_e_bate_com_a_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let params = clouds();
    let light = lighting();
    let center = [0.0, 0.0];
    let key = cache_key(&params, &light, 96, 12, center);
    let frame = CloudsUniform::new(&params, &light)
        .with_march(96, 12)
        .with_seed(SEED)
        .with_cache(CACHE_WIDTH, CACHE_HEIGHT)
        .with_shadow(center, CLOUD_SHADOW_EXTENT_M, SHADOW_SIZE);
    let mut pass = CloudsGpu::new(&gpu.device, &gpu.queue, CACHE_WIDTH, CACHE_HEIGHT, SHADOW_SIZE);
    render_until_ready(&gpu, &mut pass, &frame, key);
    assert!(pass.ready());

    let radiance = read_pixels(&gpu, pass.radiance_texture(), CACHE_WIDTH, CACHE_HEIGHT);
    let transmittance = read_pixels(&gpu, pass.transmittance_texture(), CACHE_WIDTH, CACHE_HEIGHT);

    // (a) Ausência de estrias: diferença média relativa entre texels vizinhos na horizontal.
    let mut sum = 0.0_f32;
    let mut count = 0_u32;
    for y in 0..CACHE_HEIGHT {
        for x in 0..CACHE_WIDTH - 1 {
            let index = (y * CACHE_WIDTH + x) as usize;
            let a = luminance([radiance[index][0], radiance[index][1], radiance[index][2]]);
            let b = luminance([radiance[index + 1][0], radiance[index + 1][1], radiance[index + 1][2]]);
            sum += (a - b).abs() / (a.abs().max(b.abs()) + 1.0);
            count += 1;
        }
    }
    let mean = sum / count.max(1) as f32;
    assert!(mean < STREAK_LIMIT, "estrias no cache: diferença média entre vizinhos {mean} ≥ {STREAK_LIMIT}");

    // (b) Alguns texels contra a marcha em CPU (mesma direção e mesma semente).
    for (x, y) in [(0, 0), (17, 9), (63, 31), (128, 16), (255, 63)] {
        let index = (y * CACHE_WIDTH + x) as usize;
        let dir = texel_to_direction([x, y], CACHE_WIDTH, CACHE_HEIGHT);
        let cpu = march([0.0, 0.0, 0.0], dir, &params, &light, texel_seed(x, y));
        for (channel, cpu_value) in cpu.radiance.iter().enumerate() {
            let gpu_value = radiance[index][channel];
            let relative = (gpu_value - cpu_value).abs() / cpu_value.abs().max(1.0);
            assert!(
                relative <= 0.35,
                "texel ({x},{y}) canal {channel}: GPU {gpu_value} vs CPU {cpu_value} ({:.1}%)",
                relative * 100.0
            );
        }
        let gpu_t = transmittance[index][0];
        assert!(
            (gpu_t - cpu.transmittance).abs() <= 0.02,
            "texel ({x},{y}): transmitância GPU {gpu_t} vs CPU {}",
            cpu.transmittance
        );
        assert!((0.0..=1.0).contains(&gpu_t), "texel ({x},{y}): transmitância fora de [0,1]: {gpu_t}");
    }

    // (c) Mapa 2D da sombra: valores em [0,1], não constante e coerente com a CPU.
    let shadow = read_pixels(&gpu, pass.shadow_texture(), SHADOW_SIZE, SHADOW_SIZE);
    let mut darkest = 1.0_f32;
    for texel in &shadow {
        assert!((0.0..=1.0).contains(&texel[0]), "sombra fora de [0,1]: {}", texel[0]);
        darkest = darkest.min(texel[0]);
    }
    assert!(darkest < 0.999, "o mapa de sombra ficou todo branco com densidade 0,7");
    // Texel central: u = (16 + 0,5)/32 = 0,515625 → (0,515625 − 0,5)·4000 = 62,5 m no chão.
    let index = ((SHADOW_SIZE / 2) * SHADOW_SIZE + SHADOW_SIZE / 2) as usize;
    let cpu_shadow = cloud_shadow_at([center[0] + 62.5, center[1] + 62.5, 0.0], &params, &light);
    assert!(
        (shadow[index][0] - cpu_shadow).abs() <= 0.02,
        "sombra GPU {} vs CPU {cpu_shadow}",
        shadow[index][0]
    );
}
