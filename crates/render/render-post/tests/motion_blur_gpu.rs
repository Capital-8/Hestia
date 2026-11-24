//! Testes de GPU do motion blur (W13c). **Ignorados** no portão de CPU; rodam só na janela de
//! qualidade com adaptador. Comparam o passe com o espelho em CPU (`motion_blur_cpu`) e conferem o
//! caso desligado bit a bit.

use render_post::motion_blur::{
    MotionBlurInputs, MotionBlurOutputs, MotionBlurParams, MotionBlurPass, MotionBlurSettings, MOTION_BLUR_COLOR_FORMAT, MOTION_BLUR_VELOCITY_FORMAT,
};
use render_post::motion_blur_cpu::{self, CpuParams};
use render_raster::gbuffer::GBUFFER_DEPTH_FORMAT;
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::GpuContext;

const WIDTH: u32 = 8;
const HEIGHT: u32 = 8;
/// f16 exato: 0,25 = 0x3400; 0,5 = 0x3800; 0,75 = 0x3a00; 1,0 = 0x3c00.
const QUARTER: u16 = 0x3400;
const HALF: u16 = 0x3800;
const THREE_QUARTERS: u16 = 0x3a00;
const ONE: u16 = 0x3c00;

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(error) => {
            eprintln!("teste de GPU pulado: {error}");
            None
        }
    }
}

fn texture(gpu: &GpuContext, label: &'static str, format: wgpu::TextureFormat, usage: wgpu::TextureUsages) -> (wgpu::Texture, wgpu::TextureView) {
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

fn upload_f16(gpu: &GpuContext, texture: &wgpu::Texture, texels: &[[u16; 4]]) {
    let bytes: Vec<u8> = texels.iter().flat_map(|texel| texel.iter().flat_map(|channel| channel.to_le_bytes())).collect();
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(WIDTH * 8),
            rows_per_image: Some(HEIGHT),
        },
        wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
    );
}

fn upload_velocity(gpu: &GpuContext, texture: &wgpu::Texture, texels: &[[u16; 2]]) {
    let bytes: Vec<u8> = texels.iter().flat_map(|texel| texel.iter().flat_map(|channel| channel.to_le_bytes())).collect();
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(WIDTH * 4),
            rows_per_image: Some(HEIGHT),
        },
        wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
    );
}

fn upload_depth(gpu: &GpuContext, texture: &wgpu::Texture, values: &[f32]) {
    let bytes: Vec<u8> = values.iter().flat_map(|value| value.to_le_bytes()).collect();
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::DepthOnly,
        },
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(WIDTH * 4),
            rows_per_image: Some(HEIGHT),
        },
        wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
    );
}

fn run(gpu: &GpuContext, params: MotionBlurParams, color: &[[u16; 4]], velocity: &[[u16; 2]], depth: &[f32]) -> Vec<u8> {
    let (color_texture, color_view) = texture(
        gpu,
        "mb.teste.color",
        MOTION_BLUR_COLOR_FORMAT,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let (velocity_texture, velocity_view) = texture(
        gpu,
        "mb.teste.velocity",
        MOTION_BLUR_VELOCITY_FORMAT,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let (depth_texture, depth_view) = texture(
        gpu,
        "mb.teste.depth",
        GBUFFER_DEPTH_FORMAT,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let (output_texture, output_view) = texture(
        gpu,
        "mb.teste.output",
        MOTION_BLUR_COLOR_FORMAT,
        wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
    );
    upload_f16(gpu, &color_texture, color);
    upload_velocity(gpu, &velocity_texture, velocity);
    upload_depth(gpu, &depth_texture, depth);

    let pass = MotionBlurPass::new(&gpu.device, WIDTH, HEIGHT, params);
    let inputs = MotionBlurInputs {
        color: &color_view,
        velocity: &velocity_view,
        depth: &depth_view,
    };
    let outputs = MotionBlurOutputs { color: &output_view };
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("mb.teste") });
    pass.encode(&mut encoder, &inputs, &outputs);
    gpu.queue.submit(Some(encoder.finish()));
    read_texture(gpu, &output_texture, WIDTH, HEIGHT).expect("readback do motion blur")
}

fn cpu_inputs(color: &[[u16; 4]], velocity: &[[u16; 2]]) -> (Vec<[f32; 4]>, Vec<[f32; 2]>) {
    let color = color
        .iter()
        .map(|texel| [f16_to_f32(texel[0]), f16_to_f32(texel[1]), f16_to_f32(texel[2]), f16_to_f32(texel[3])])
        .collect();
    let velocity = velocity.iter().map(|texel| [f16_to_f32(texel[0]), f16_to_f32(texel[1])]).collect();
    (color, velocity)
}

fn settings(enabled: bool) -> MotionBlurSettings {
    MotionBlurSettings {
        shutter_degrees: 180.0,
        screen_fraction: 0.5,
        enabled,
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn desligado_copia_a_entrada_bit_a_bit_na_gpu() {
    let Some(gpu) = gpu() else { return };
    let color: Vec<[u16; 4]> = (0..(WIDTH * HEIGHT))
        .map(|i| {
            if i % 2 == 0 {
                [QUARTER, HALF, THREE_QUARTERS, ONE]
            } else {
                [ONE, QUARTER, HALF, ONE]
            }
        })
        .collect();
    let velocity = vec![[HALF, 0]; (WIDTH * HEIGHT) as usize];
    let depth = vec![0.5_f32; (WIDTH * HEIGHT) as usize];
    let bytes = run(
        &gpu,
        MotionBlurParams::new(WIDTH, HEIGHT, settings(false), Some((-0.1, 0.0))),
        &color,
        &velocity,
        &depth,
    );
    let expected: Vec<u8> = color.iter().flat_map(|texel| texel.iter().flat_map(|channel| channel.to_le_bytes())).collect();
    assert_eq!(bytes, expected);
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn gpu_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = gpu() else { return };
    let color: Vec<[u16; 4]> = (0..(WIDTH * HEIGHT))
        .map(|i| {
            let x = (i % WIDTH) as u16;
            let y = (i / WIDTH) as u16;
            [QUARTER + x * 0x0080, HALF + y * 0x0040, THREE_QUARTERS, ONE]
        })
        .collect();
    // Só uma faixa se move a 0,25 UV/frame (1 px de esteira com obturador 0,5): o tile tem
    // mínimo 0, então o filtro escolhe o caminho caro (cone).
    let velocity: Vec<[u16; 2]> = (0..(WIDTH * HEIGHT))
        .map(|i| if (i / WIDTH).is_multiple_of(2) { [QUARTER, 0] } else { [0, 0] })
        .collect();
    // Profundidade alterna em x: os taps ao longo da esteira cruzam a descontinuidade e exercitam
    // a rejeição por profundidade e o MIRROR_FILTER.
    let depth: Vec<f32> = (0..(WIDTH * HEIGHT)).map(|i| if (i % WIDTH).is_multiple_of(2) { 0.5 } else { 0.25 }).collect();

    let bytes = run(
        &gpu,
        MotionBlurParams::new(WIDTH, HEIGHT, settings(true), Some((-0.1, 0.0))),
        &color,
        &velocity,
        &depth,
    );
    let (color_f32, velocity_f32) = cpu_inputs(&color, &velocity);
    let params = CpuParams::new(WIDTH, HEIGHT, 0.5, 4.0).with_depth(-0.1, 0.0);
    let expected = motion_blur_cpu::apply(params, &color_f32, &velocity_f32, &depth);

    for (index, texel) in expected.iter().enumerate() {
        for (channel, expected_channel) in texel.iter().enumerate() {
            let offset = (index * 4 + channel) * 2;
            let got = f16_to_f32(u16::from_le_bytes([bytes[offset], bytes[offset + 1]]));
            assert!(
                (got - expected_channel).abs() <= 2.0e-3,
                "pixel {index} canal {channel}: GPU {got} vs CPU {expected_channel}"
            );
        }
    }
}
