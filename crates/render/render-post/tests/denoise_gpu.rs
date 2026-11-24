//! Teste de GPU do denoiser do GI (F5.4). **Não roda no portão de CPU** (`#[ignore]`): só na
//! janela de validação de qualidade, com o app fechado.
//!
//! Comando: `~/hestia-tools/pesado.sh cargo test -p render-post --test denoise_gpu -- --ignored
//! --test-threads=1`.
//!
//! Câmera de identidade: `inv_view_proj` e `prev_view_proj` iguais à identidade e jitter 0 fazem a
//! reprojeção cair no mesmo pixel. Profundidade bruta 0,5 com `near = 0,1` ⇒ linear 0,2 m.

use render_post::denoise::{DenoiseCamera, DenoiseInputs, DenoiseOutputs, GiDenoise, GiDenoisePlan};
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::GpuContext;

const WIDTH: u32 = 64;
const HEIGHT: u32 = 8;
/// f16 de 0,5 (albedo e irradiância 1,0 × 0,5).
const MEIO: u16 = 0x3800;
/// f16 de 0,1 (0,2 × 0,5): 0,0999755859375.
const DECIMO: u16 = 0x2e66;
/// f16 de 1,0 / 0,2 / 0,0.
const UM: u16 = 0x3c00;
const CINCO: u16 = 0x3266;
const ZERO: u16 = 0x0000;
/// Profundidade bruta reverse-Z (f32) de todas as amostras; `near = 0,1` ⇒ linear 0,2 m.
const RAW_DEPTH: f32 = 0.5;

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(error) => {
            eprintln!("teste de GPU pulado: {error}");
            None
        }
    }
}

fn texture(gpu: &GpuContext, label: &str, format: wgpu::TextureFormat, usage: wgpu::TextureUsages) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

fn upload(gpu: &GpuContext, texture: &wgpu::Texture, bytes: &[u8], bytes_per_texel: u32) {
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(WIDTH * bytes_per_texel),
            rows_per_image: Some(HEIGHT),
        },
        wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
    );
}

fn rgba_pixels(rgba: [u16; 4]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(WIDTH as usize * HEIGHT as usize * 8);
    for _ in 0..WIDTH * HEIGHT {
        for channel in rgba {
            bytes.extend_from_slice(&channel.to_le_bytes());
        }
    }
    bytes
}

fn f16_rgba(value: u16) -> Vec<u8> {
    rgba_pixels([value, value, value, UM])
}

fn f32_image(value: f32) -> Vec<u8> {
    (0..WIDTH * HEIGHT).flat_map(|_| value.to_le_bytes()).collect()
}

fn u32_image(value: u32) -> Vec<u8> {
    (0..WIDTH * HEIGHT).flat_map(|_| value.to_le_bytes()).collect()
}

/// `rgb` f16 do pixel central de um RGBA16Float lido sem padding de linha.
fn center(bytes: &[u8]) -> [f32; 3] {
    let offset = ((HEIGHT / 2) * WIDTH + WIDTH / 2) as usize * 8;
    [0, 1, 2].map(|channel| {
        let index = offset + channel * 2;
        f16_to_f32(u16::from_le_bytes([bytes[index], bytes[index + 1]]))
    })
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn denoiser_de_irradiancia_constante_bate_com_a_referencia() {
    let Some(gpu) = gpu() else { return };
    let camera = DenoiseCamera {
        prev_view_proj: [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]],
        inv_view_proj: [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]],
        jitter: [0.0, 0.0],
        near: 0.1,
    };
    let sample = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST;
    // A geometria é copiada ao histórico do próximo frame (`copy_texture_to_texture`).
    let geometry = sample | wgpu::TextureUsages::COPY_SRC;
    let (albedo_tex, _) = texture(&gpu, "denoise.teste.albedo", wgpu::TextureFormat::Rgba16Float, sample);
    let (depth_tex, _) = texture(&gpu, "denoise.teste.depth", wgpu::TextureFormat::R32Float, geometry);
    let (normal_tex, _) = texture(&gpu, "denoise.teste.normal", wgpu::TextureFormat::Rgba16Float, geometry);
    let (material_tex, _) = texture(&gpu, "denoise.teste.material", wgpu::TextureFormat::R32Uint, geometry);
    let (beauty_tex, _) = texture(&gpu, "denoise.teste.beauty", wgpu::TextureFormat::Rgba16Float, sample);
    let out = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC;
    let (irradiance_tex, irradiance) = texture(&gpu, "denoise.teste.irradiance", wgpu::TextureFormat::Rgba16Float, out);
    let (beauty_out_tex, beauty_out) = texture(&gpu, "denoise.teste.beauty.out", wgpu::TextureFormat::Rgba16Float, out);

    upload(&gpu, &albedo_tex, &f16_rgba(MEIO), 8);
    upload(&gpu, &depth_tex, &f32_image(RAW_DEPTH), 4);
    let normals = rgba_pixels([ZERO, ZERO, UM, ZERO]);
    upload(&gpu, &normal_tex, &normals, 8);
    upload(&gpu, &material_tex, &u32_image(7), 4);
    upload(&gpu, &beauty_tex, &f16_rgba(MEIO), 8);

    let mut denoise = GiDenoise::new(&gpu.device, WIDTH, HEIGHT, GiDenoisePlan::high());
    let inputs = DenoiseInputs {
        beauty: &beauty_tex,
        depth: &depth_tex,
        normal: &normal_tex,
        material: &material_tex,
        albedo: &albedo_tex,
    };
    let outputs = DenoiseOutputs {
        irradiance: &irradiance,
        beauty: &beauty_out,
    };
    let mut run = |reset: bool, bytes: &[u8]| {
        upload(&gpu, &beauty_tex, bytes, 8);
        denoise.set_frame(&gpu.queue, &camera, reset);
        let mut encoder = gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("denoise.teste") });
        denoise.encode(&mut encoder, &inputs, &outputs);
        gpu.queue.submit(Some(encoder.finish()));
        let irradiance_data = read_texture(&gpu, &irradiance_tex, WIDTH, HEIGHT).expect("readback da irradiância");
        let beauty_data = read_texture(&gpu, &beauty_out_tex, WIDTH, HEIGHT).expect("readback da beleza");
        (center(&irradiance_data), center(&beauty_data))
    };

    // Quadro 1: irradiância 1,0 (beleza 0,5). O histórico nasce com a amostra e a saída fica 1,0.
    let (irradiance_1, beauty_1) = run(true, &f16_rgba(MEIO));
    assert!((irradiance_1[0] - 1.0).abs() < 1e-3, "irradiância 1 = {irradiance_1:?}");
    assert!((beauty_1[0] - 0.5).abs() < 1e-3, "beleza 1 = {beauty_1:?}");

    // Quadro 2: a luz cai para 0,2 (beleza 0,1). A rejeição de luma reinicia o histórico e a saída
    // converge imediatamente; o valor f16 de 0,2 é 0,1999755859375.
    let (irradiance_2, beauty_2) = run(false, &f16_rgba(DECIMO));
    assert!((irradiance_2[0] - 0.2).abs() < 1e-3, "irradiância 2 = {irradiance_2:?}");
    assert!((beauty_2[0] - 0.1).abs() < 1e-3, "beleza 2 = {beauty_2:?}");
    // f16 de 0,2 e 0,1 (literais), para o relatório da janela de GPU.
    assert!((f16_to_f32(CINCO) - 0.199_951_17) < 1e-6);
}
