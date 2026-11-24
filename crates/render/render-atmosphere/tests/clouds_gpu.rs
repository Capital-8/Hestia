//! W14b — teste de GPU (ESCRITO E NÃO EXECUTADO nesta frente): compara a marcha das nuvens e a
//! sombra de nuvem no compute de GPU com a referência em CPU (`clouds_cpu`) para um alvo 4×4.
//! Roda só na janela de qualidade:
//! `~/hestia-tools/pesado.sh cargo test -p render-atmosphere --test clouds_gpu -- --ignored --test-threads=1`.
//! Sem adaptador, sai sem falhar (`GpuError::NoAdapter`).
//!
//! A câmera fica na origem e `inv_view_proj` (identidade escalada) faz o pixel `(x, y)` enxergar
//! `normalize(0,5·ndc.x, 0,5·ndc.y, 1)`, a mesma direção que a CPU usa aqui. Tolerâncias: 35 % de
//! erro relativo na radiância (a GPU pode usar math rápida) e 0,02 absoluto na transmitância e na
//! sombra.

use render_atmosphere::clouds::{CloudsGpu, CloudsUniform};
use render_atmosphere::clouds_cpu::{cloud_shadow_at, march, normalize3, CloudLighting, CloudsParams};
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

const WIDTH: u32 = 4;
const HEIGHT: u32 = 4;
/// `world = (0,5·ndc.x, 0,5·ndc.y, 1, 1)` na ordem de memória do uniforme: o array é a lista das
/// **quatro colunas** do `mat4x4` (a mesma ordem de `mat4_to_uniform` no frame graph e de
/// `gi_trace_cpu::mat_vec`). A versão transposta (linhas) produzia `world.z = 0`: o raio ficava
/// paralelo à laje, `slab_interval` desistia e a GPU escrevia radiância 0 (W18c).
const INV_VIEW_PROJ: [[f32; 4]; 4] = [[0.5, 0.0, 0.0, 0.0], [0.0, 0.5, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0]];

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
    }
}

fn lighting() -> CloudLighting {
    CloudLighting {
        sun_direction: normalize3([0.2, 0.15, 0.97]),
        sun_irradiance: [150.0, 180.0, 210.0],
        sky_irradiance: [20.0, 30.0, 50.0],
    }
}

/// Direção de visão do pixel `(x, y)` na mesma convenção de `ray_direction` do WGSL.
fn pixel_direction(x: u32, y: u32) -> [f32; 3] {
    let uv = [(x as f32 + 0.5) / WIDTH as f32, (y as f32 + 0.5) / HEIGHT as f32];
    let ndc = [uv[0] * 2.0 - 1.0, 1.0 - uv[1] * 2.0];
    normalize3([0.5 * ndc[0], 0.5 * ndc[1], 1.0])
}

fn read_pixels(gpu: &GpuContext, texture: &wgpu::Texture, width: u32, height: u32) -> Vec<[f32; 4]> {
    let bytes = read_texture(gpu, texture, width, height).expect("leitura da textura das nuvens");
    bytes
        .chunks_exact(16)
        .map(|texel| [0, 1, 2, 3].map(|c| f32::from_le_bytes([texel[4 * c], texel[4 * c + 1], texel[4 * c + 2], texel[4 * c + 3]])))
        .collect()
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn nuvens_da_gpu_batem_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let pass = CloudsGpu::new(&gpu.device, WIDTH, HEIGHT);
    let params = clouds();
    let light = lighting();
    let frame = CloudsUniform::new(WIDTH, HEIGHT, INV_VIEW_PROJ, [0.0, 0.0, 0.0], &params, &light).with_seed(1234);
    pass.set_frame(&gpu.queue, &frame);
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.clouds") });
    pass.encode(&mut encoder, &pass.outputs());
    gpu.queue.submit(Some(encoder.finish()));

    let radiance = read_pixels(&gpu, pass.radiance(), WIDTH, HEIGHT);
    let transmittance = read_pixels(&gpu, pass.transmittance(), WIDTH, HEIGHT);
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let index = (y * WIDTH + x) as usize;
            let dir = pixel_direction(x, y);
            // Mesma semente por pixel de `cs_clouds` (frame.march.z ^ hash do pixel).
            let seed = 1234u32 ^ (x.wrapping_mul(0x9e37_79b1) ^ y.wrapping_mul(0x85eb_ca77));
            let cpu = march([0.0, 0.0, 0.0], dir, &params, &light, seed);
            let gpu_rgb = [radiance[index][0], radiance[index][1], radiance[index][2]];
            for (c, value) in gpu_rgb.iter().enumerate() {
                let relative = (value - cpu.radiance[c]).abs() / cpu.radiance[c].abs().max(1.0);
                assert!(
                    relative <= 0.35,
                    "pixel ({x},{y}) canal {c}: GPU {value} vs CPU {} ({:.1}%)",
                    cpu.radiance[c],
                    relative * 100.0
                );
            }
            let gpu_t = transmittance[index][0];
            assert!(
                (gpu_t - cpu.transmittance).abs() <= 0.02,
                "pixel ({x},{y}): transmitância GPU {gpu_t} vs CPU {}",
                cpu.transmittance
            );
            assert!((0.0..=1.0).contains(&gpu_t), "pixel ({x},{y}): transmitância fora de [0,1]: {gpu_t}");
        }
    }

    let shadow = read_pixels(&gpu, pass.shadow(), 1, 1);
    let cpu_shadow = cloud_shadow_at([0.0, 0.0, 0.0], &params, &light);
    assert!((shadow[0][0] - cpu_shadow).abs() <= 0.02, "sombra GPU {} vs CPU {cpu_shadow}", shadow[0][0]);
}
