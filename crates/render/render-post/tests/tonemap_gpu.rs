//! Testes de GPU do passe de tonemap (F2.6a). Pulam sem adaptador (CI sem GPU).
//!
//! Entradas HDR em f16 (formato do alvo `hdr`), com bits literais. Os valores esperados são
//! literais calculados por Python independente (fórmulas da spec, sem o código testado): script
//! `scratchpad/aces_ref.py` e `scratchpad/gpu_ref.py`, registrados no relatório da ficha.
//!
//! W36: o alvo `ldr.linear` passou a guardar sRGB codificado com dither, então os literais de pixel
//! são a OETF sRGB dos valores ACES (Python independente; dither ≤ ½ LSB → tolerância de 1 LSB).

use render_post::{tonemap_cpu::aces_hill, ToneParams, TonemapPass};
use render_raster::gbuffer::{ColorTarget, HDR_FORMAT};
use render_raster::readback::read_texture;
use render_raster::{FrameTargets, GpuContext};

/// f16 de 0,18: 0x31c3 = 0,1800537109375 (o mais próximo representável).
const CINZA_018: u16 = 0x31c3;
/// f16 de 1,0.
const BRANCO: u16 = 0x3c00;
/// f16 de (0,8; 0,2; 0,1): 0x3a66 = 0,7998046875; 0x3266 = 0,199951171875; 0x2e66 = 0,0999755859375.
const SATURADO: [u16; 3] = [0x3a66, 0x3266, 0x2e66];
/// f16 de 10,0 (realce).
const REALCE: u16 = 0x4900;

/// ACES Hill (escala 2,0) de 0,1800537109375 cinza: 0,26543156 (R=G), 0,26542891 (B).
const ESPERADO_CINZA: [f32; 3] = [0.265_431_56, 0.265_431_56, 0.265_428_9];
/// ACES Hill de 1,0: 0,80356178 (R=G), 0,80355375 (B).
const ESPERADO_BRANCO: [f32; 3] = [0.803_561_8, 0.803_561_8, 0.803_553_75];
/// ACES Hill de (0,7998046875; 0,199951171875; 0,0999755859375): 0,83750198; 0,33767974; 0,16816573.
const ESPERADO_SATURADO: [f32; 3] = [0.837_502, 0.337_680, 0.168_166];
/// ACES Hill de 10,0: 0,99528510 (R=G), 0,99527515 (B).
const ESPERADO_REALCE: [f32; 3] = [0.995_285_1, 0.995_285_1, 0.995_275_15];
/// ACES Hill de cinza com a luma Rec.709 de (0,8; 0,2; 0,1) = 0,32026179: 0,46346805.
const ESPERADO_LUMA_CINZA: f32 = 0.463_468_05;

/// OETF sRGB dos mesmos literais (Python independente, W36) — o que o alvo 8 bits guarda.
const ESPERADO_CINZA_SRGB: [f32; 3] = [0.552_061_5, 0.552_061_5, 0.552_059];
const ESPERADO_BRANCO_SRGB: [f32; 3] = [0.908_112_8, 0.908_112_8, 0.908_108_8];
const ESPERADO_SATURADO_SRGB: [f32; 3] = [0.924_858_2, 0.616_114_1, 0.446_930_25];
const ESPERADO_REALCE_SRGB: [f32; 3] = [0.997_924_55, 0.997_924_55, 0.997_920_17];
const ESPERADO_LUMA_CINZA_SRGB: f32 = 0.710_762_4;

const LSB: f32 = 1.0 / 255.0;

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(error) => {
            eprintln!("teste de GPU pulado: {error}");
            None
        }
    }
}

/// Renderiza um HDR 4×4 (16 texels RGBA em f16, linha a linha) e devolve o `ldr.linear` RGBA8.
fn render(gpu: &mut GpuContext, params: ToneParams, texels: &[[u16; 4]; 16]) -> Vec<u8> {
    let mut targets = FrameTargets::new(gpu, 4, 4);
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("tonemap.teste.hdr"),
        size: wgpu::Extent3d {
            width: 4,
            height: 4,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: HDR_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let bytes: Vec<u8> = texels.iter().flat_map(|texel| texel.iter().flat_map(|channel| channel.to_le_bytes())).collect();
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4 * 8),
            rows_per_image: Some(4),
        },
        wgpu::Extent3d {
            width: 4,
            height: 4,
            depth_or_array_layers: 1,
        },
    );
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    targets.hdr = ColorTarget {
        texture,
        view,
        format: HDR_FORMAT,
        width: 4,
        height: 4,
    };

    let pass = TonemapPass::new(&gpu.device, params);
    let uniform = pass.uniform_bind_group(&gpu.device);
    let texture_bind = pass.texture_bind_group(&gpu.device, &targets);
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("tonemap.teste") });
    pass.render(&mut encoder, &targets, &uniform, &texture_bind);
    gpu.queue.submit(Some(encoder.finish()));
    read_texture(gpu, &targets.ldr.texture, 4, 4).expect("readback do ldr.linear")
}

fn texel_row(color: [u16; 3]) -> [[u16; 4]; 16] {
    [[color[0], color[1], color[2], BRANCO]; 16]
}

fn pixel(bytes: &[u8], x: usize, y: usize) -> [f32; 3] {
    let offset = (y * 4 + x) * 4;
    [0, 1, 2].map(|c| f32::from(bytes[offset + c]) / 255.0)
}

fn neutro() -> ToneParams {
    ToneParams {
        exposure: 1.0,
        saturation: 1.0,
        vignette: 0.0,
        tone_map_scale: 2.0,
        // W14a: sem bloom, o shader não lê a segunda textura.
        bloom: [0.0; 4],
        // W36: prévia = amostra 0 (padrão Bayer fixo).
        dither: [0.0; 4],
        awb_gain: [1.0; 4],
        photo: [0.0; 4],
        lens_fx: [0.0; 4],
    }
}

#[test]
fn hdr_4x4_coincide_com_o_espelho_em_1_255() {
    let Some(mut gpu) = gpu() else { return };
    // O espelho em CPU, na mesma escala e com a mesma entrada f16, bate com o literal antes da GPU.
    assert!((aces_hill([0.180_053_71; 3], 2.0)[0] - ESPERADO_CINZA[0]).abs() < 1e-5);
    assert!((aces_hill([0.799_804_7, 0.199_951_17, 0.099_975_59], 2.0)[0] - ESPERADO_SATURADO[0]).abs() < 1e-5);
    assert!((aces_hill([10.0; 3], 2.0)[0] - ESPERADO_REALCE[0]).abs() < 1e-5);
    let palette = [
        (CINZA_018, CINZA_018, CINZA_018, ESPERADO_CINZA_SRGB),
        (BRANCO, BRANCO, BRANCO, ESPERADO_BRANCO_SRGB),
        (SATURADO[0], SATURADO[1], SATURADO[2], ESPERADO_SATURADO_SRGB),
        (REALCE, REALCE, REALCE, ESPERADO_REALCE_SRGB),
    ];
    let mut texels = [[0u16; 4]; 16];
    for (index, texel) in texels.iter_mut().enumerate() {
        let (r, g, b, _) = palette[index % 4];
        *texel = [r, g, b, BRANCO];
    }
    let bytes = render(&mut gpu, neutro(), &texels);
    for (index, expected) in palette.iter().map(|p| p.3).enumerate() {
        // Mesma coluna em todas as linhas (sem vinheta, a imagem é uniforme por coluna).
        let got = pixel(&bytes, index, 0);
        for channel in 0..3 {
            assert!(
                (got[channel] - expected[channel]).abs() <= LSB,
                "texel {index} canal {channel}: {} vs {}",
                got[channel],
                expected[channel]
            );
        }
    }
}

#[test]
fn saturacao_zero_vira_cinza_antes_do_aces() {
    let Some(mut gpu) = gpu() else { return };
    let mut params = neutro();
    params.saturation = 0.0;
    // Luma Rec.709 de (0,8; 0,2; 0,1) = 0,32026179 → ACES 0,46346805 (literal antes da GPU).
    let luma = 0.2126 * 0.799_804_7 + 0.7152 * 0.199_951_17 + 0.0722 * 0.099_975_59;
    assert!((aces_hill([luma; 3], 2.0)[0] - ESPERADO_LUMA_CINZA).abs() < 1e-5);
    let bytes = render(&mut gpu, params, &texel_row(SATURADO));
    let got = pixel(&bytes, 0, 0);
    // R = G = B exatamente: a grade roda em linear antes do ACES, então a saída é cinza.
    assert_eq!(bytes[0], bytes[1]);
    assert_eq!(bytes[1], bytes[2]);
    assert!(
        (got[0] - ESPERADO_LUMA_CINZA_SRGB).abs() <= LSB,
        "cinza: {} vs {ESPERADO_LUMA_CINZA_SRGB}",
        got[0]
    );
}

#[test]
fn vinheta_um_escurece_o_canto_em_relacao_ao_centro() {
    let Some(mut gpu) = gpu() else { return };
    let mut params = neutro();
    params.vignette = 1.0;
    let bytes = render(&mut gpu, params, &[[BRANCO; 4]; 16]);
    // Canto (0,0): uv = −0,75 ⇒ falloff 0,71875 ⇒ ACES(0,71875) = 0,72640133 → sRGB 0,8684415.
    // Centro (1,1): uv = −0,25 ⇒ falloff 0,96875 ⇒ ACES(0,96875) = 0,79698868 → sRGB 0,90482235.
    let corner = pixel(&bytes, 0, 0)[0];
    let centre = pixel(&bytes, 1, 1)[0];
    assert!((corner - 0.868_441_5).abs() <= LSB, "canto: {corner}");
    assert!((centre - 0.904_822_35).abs() <= LSB, "centro: {centre}");
    assert!(corner < centre);
}

#[test]
fn exposicao_meio_escurece_antes_do_aces() {
    let Some(mut gpu) = gpu() else { return };
    let mut params = neutro();
    // Multiplicador puro 0,5 (a fórmula 1/(1,2·2^EV) fica no `from_settings`). O escurecimento é
    // aplicado antes do ACES: ACES(0,5) = 0,61911543 → sRGB 0,80895404, não 0,5 × ACES(1,0).
    params.exposure = 0.5;
    let bytes = render(&mut gpu, params, &[[BRANCO; 4]; 16]);
    let got = pixel(&bytes, 2, 2)[0];
    assert!((got - 0.808_954_04).abs() <= LSB, "exposição 0,5: {got}");
    // Razão ACES(0,5)/ACES(1,0) = 0,77046400, não 0,5.
    let ratio = 0.619_115 / ESPERADO_BRANCO[0];
    assert!((ratio - 0.770_464).abs() < 1e-5);
}
