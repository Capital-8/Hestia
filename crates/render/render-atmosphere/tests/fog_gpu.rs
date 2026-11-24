//! W15b — teste de GPU (ESCRITO E NÃO EXECUTADO nesta frente): compara a névoa do compute com a
//! referência em CPU (`fog_cpu`) para alvo 1×1, com a profundidade reverse-Z = 0,5 mapeada para
//! 500 m no eixo +X. Roda só na janela de qualidade:
//! `~/hestia-tools/pesado.sh cargo test -p render-atmosphere --test fog_gpu -- --ignored --test-threads=1`.
//! Sem adaptador, sai sem falhar (`GpuError::NoAdapter`).
//!
//! A `inv_view_proj` abaixo é `world = (1000·depth, 0, 0)`: com `depth = 0,5` o raio é +X e a
//! distância é 500 m, a mesma entrada da CPU. Tolerâncias: 1e-4 relativo na radiância e 1e-5
//! absoluto na transmitância; densidade 0 exige identidade exata.

use render_atmosphere::fog::{FogGpu, FogInputs, FogUniform};
use render_atmosphere::fog_cpu::{fog_sample, FogLighting, FogParams};
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

/// `world = (1000·depth, 0, 0)` — em memória row-major, lida como colunas pelo WGSL.
const INV_VIEW_PROJ: [[f32; 4]; 4] = [[0.0, 0.0, 1000.0, 0.0], [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]];

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn fog_params(density: f32) -> FogParams {
    FogParams {
        density,
        height: 50.0,
        steps: 64,
    }
}

fn lighting() -> FogLighting {
    FogLighting {
        sun_direction: [1.0, 0.0, 0.0],
        sun_irradiance: [1.0, 1.0, 1.0],
    }
}

/// Executa a névoa 1×1 com `depth = 0,5` e devolve `(rgb radiância, transmitância)`.
fn run(gpu: &GpuContext, params: &FogParams) -> ([f32; 3], f32) {
    let pass = FogGpu::new(&gpu.device, 1, 1);
    let depth = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("teste.fog.depth"),
        size: wgpu::Extent3d {
            width: 1,
            height: 1,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth32Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let depth_view = depth.create_view(&wgpu::TextureViewDescriptor::default());
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &depth,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::DepthOnly,
        },
        &0.5_f32.to_le_bytes(),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4),
            rows_per_image: Some(1),
        },
        wgpu::Extent3d {
            width: 1,
            height: 1,
            depth_or_array_layers: 1,
        },
    );
    let light = lighting();
    let frame = FogUniform::new(1, 1, INV_VIEW_PROJ, [0.0, 0.0, 0.0], params, light.sun_direction, light.sun_irradiance);
    pass.set_frame(&gpu.queue, &frame);
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.fog") });
    pass.encode(&mut encoder, &FogInputs { depth: &depth_view }, &pass.outputs());
    gpu.queue.submit(Some(encoder.finish()));

    let bytes = read_texture(gpu, pass.result(), 1, 1).expect("leitura da névoa");
    let texel = [0, 1, 2, 3].map(|c| f32::from_le_bytes([bytes[4 * c], bytes[4 * c + 1], bytes[4 * c + 2], bytes[4 * c + 3]]));
    ([texel[0], texel[1], texel[2]], texel[3])
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn nevoa_da_gpu_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let params = fog_params(0.01);
    let (gpu_rgb, gpu_t) = run(&gpu, &params);

    let cpu = fog_sample([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], 500.0, &params, &lighting());
    for (channel, value) in gpu_rgb.iter().enumerate() {
        let relative = (value - cpu.radiance[channel]).abs() / cpu.radiance[channel].abs().max(1.0);
        assert!(
            relative <= 1e-4,
            "canal {channel}: GPU {value} vs CPU {} ({:.4}%)",
            cpu.radiance[channel],
            relative * 100.0
        );
    }
    assert!(
        (gpu_t - cpu.transmittance).abs() <= 1e-5,
        "transmitância GPU {gpu_t} vs CPU {}",
        cpu.transmittance
    );

    let (zero_rgb, zero_t) = run(&gpu, &fog_params(0.0));
    assert_eq!(zero_rgb, [0.0, 0.0, 0.0]);
    assert_eq!(zero_t, 1.0);
}
