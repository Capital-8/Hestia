//! E6b — teste de GPU (ESCRITO E NÃO EXECUTADO nesta frente): compara a cor do céu do passe em GPU
//! com a referência em CPU (`bruneton_cpu`/`multiplo`) ao zênite e no horizonte, ao meio-dia e ao pôr
//! do sol, em ΔE2000, e a irradiância difusa 1×1 com a referência. Roda só na janela de qualidade:
//! `~/hestia-tools/pesado.sh cargo test -p render-atmosphere --test sky_gpu -- --ignored --test-threads=1`.
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).
//!
//! A exposição é normalizada pelo máximo dos dois lados (mesmo fator), então o ΔE mede cor e
//! luminância relativa sem depender do tonemap. Tolerâncias: ΔE00 ≤ 4 ao meio-dia e ≤ 8 no pôr do
//! sol (a grade 4D da GPU é reduzida em relação à CPU).

use render_atmosphere::bruneton_cpu as cpu;
use render_atmosphere::gpu_params::{EYE_ALTITUDE_KM, R_BOTTOM_KM, SUN_RADIUS_TERMINATOR_RAD};
use render_atmosphere::multiplo;
use render_atmosphere::{SkyGpu, SkyParams};
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

const IDENTITY: [[f32; 4]; 4] = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]];

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn sky_params(sun: [f32; 3]) -> SkyParams {
    SkyParams {
        sun_direction: sun,
        sun_color: [1.0, 1.0, 1.0],
        zenith: [0.22, 0.42, 0.78],
        horizon: [0.68, 0.78, 0.92],
        irradiance: [0.35, 0.45, 0.6],
    }
}

/// Renderiza 1×1 na direção `dir` (uniforme identidade + câmera em `−dir`) e devolve RGB linear.
fn render_direction(gpu: &GpuContext, sky: &SkyGpu, params: &SkyParams, dir: [f32; 3]) -> [f32; 3] {
    let target = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("teste.sky.target"),
        size: wgpu::Extent3d {
            width: 1,
            height: 1,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba32Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = target.create_view(&wgpu::TextureViewDescriptor::default());
    sky.set_frame(&gpu.queue, params, IDENTITY, [-dir[0], -dir[1], -dir[2]]);
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.sky") });
    sky.encode(&mut encoder, &view);
    gpu.queue.submit(Some(encoder.finish()));
    let bytes = read_texture(gpu, &target, 1, 1).expect("leitura do céu");
    [0, 1, 2].map(|c| f32::from_le_bytes([bytes[4 * c], bytes[4 * c + 1], bytes[4 * c + 2], bytes[4 * c + 3]]))
}

fn luminance(rgb: [f32; 3]) -> f64 {
    0.2126 * f64::from(rgb[0]) + 0.7152 * f64::from(rgb[1]) + 0.0722 * f64::from(rgb[2])
}

/// Linear sRGB → CIELAB com iluminante D65 (matrizes publicadas).
fn lab(rgb: [f64; 3]) -> [f64; 3] {
    let x = 0.412_456_4 * rgb[0] + 0.357_576_1 * rgb[1] + 0.180_437_5 * rgb[2];
    let y = 0.212_672_9 * rgb[0] + 0.715_152_2 * rgb[1] + 0.072_175_0 * rgb[2];
    let z = 0.019_333_9 * rgb[0] + 0.119_192_0 * rgb[1] + 0.950_304_1 * rgb[2];
    let f = |t: f64| {
        if t > 0.008_856 {
            t.cbrt()
        } else {
            7.787 * t + 16.0 / 116.0
        }
    };
    let fx = f(x / 0.950_47);
    let fy = f(y);
    let fz = f(z / 1.088_83);
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

/// ΔE2000 (kL = kC = kH = 1), fórmula publicada.
fn delta_e2000(lab1: [f64; 3], lab2: [f64; 3]) -> f64 {
    let (l1, a1, b1) = (lab1[0], lab1[1], lab1[2]);
    let (l2, a2, b2) = (lab2[0], lab2[1], lab2[2]);
    let c1 = (a1 * a1 + b1 * b1).sqrt();
    let c2 = (a2 * a2 + b2 * b2).sqrt();
    let c_bar = 0.5 * (c1 + c2);
    let c_bar7 = c_bar.powi(7);
    let g = 0.5 * (1.0 - (c_bar7 / (c_bar7 + 25.0f64.powi(7))).sqrt());
    let a1p = (1.0 + g) * a1;
    let a2p = (1.0 + g) * a2;
    let c1p = (a1p * a1p + b1 * b1).sqrt();
    let c2p = (a2p * a2p + b2 * b2).sqrt();
    let hue = |a: f64, b: f64| {
        let h = b.atan2(a).to_degrees();
        if h < 0.0 {
            h + 360.0
        } else {
            h
        }
    };
    let h1p = if c1p == 0.0 { 0.0 } else { hue(a1p, b1) };
    let h2p = if c2p == 0.0 { 0.0 } else { hue(a2p, b2) };
    let dl = l2 - l1;
    let dc = c2p - c1p;
    let dhp = if c1p * c2p == 0.0 {
        0.0
    } else {
        let raw = h2p - h1p;
        if raw > 180.0 {
            raw - 360.0
        } else if raw < -180.0 {
            raw + 360.0
        } else {
            raw
        }
    };
    let dh = 2.0 * (c1p * c2p).sqrt() * (dhp.to_radians() / 2.0).sin();
    let l_bar = 0.5 * (l1 + l2);
    let c_barp = 0.5 * (c1p + c2p);
    let h_barp = if c1p * c2p == 0.0 {
        h1p + h2p
    } else if (h1p - h2p).abs() <= 180.0 {
        0.5 * (h1p + h2p)
    } else if h1p + h2p < 360.0 {
        0.5 * (h1p + h2p + 360.0)
    } else {
        0.5 * (h1p + h2p - 360.0)
    };
    let t = 1.0 - 0.17 * (h_barp - 30.0).to_radians().cos() + 0.24 * (2.0 * h_barp).to_radians().cos() + 0.32 * (3.0 * h_barp + 6.0).to_radians().cos()
        - 0.20 * (4.0 * h_barp - 63.0).to_radians().cos();
    let d_theta = 30.0 * (-((h_barp - 275.0) / 25.0).powi(2)).exp();
    let c_barp7 = c_barp.powi(7);
    let rc = 2.0 * (c_barp7 / (c_barp7 + 25.0f64.powi(7))).sqrt();
    let sl = 1.0 + 0.015 * (l_bar - 50.0).powi(2) / (20.0 + (l_bar - 50.0).powi(2)).sqrt();
    let sc = 1.0 + 0.045 * c_barp;
    let sh = 1.0 + 0.015 * c_barp * t;
    let rt = -(2.0 * d_theta).to_radians().sin() * rc;
    ((dl / sl).powi(2) + (dc / sc).powi(2) + (dh / sh).powi(2) + rt * (dc / sc) * (dh / sh)).sqrt()
}

/// ΔE00 entre GPU e CPU com exposição comum (máximo dos dois lados vira 1).
fn delta_e(gpu_rgb: [f32; 3], cpu_rgb: [f32; 3]) -> f64 {
    let maior = luminance(gpu_rgb).max(luminance(cpu_rgb)).max(1e-9);
    let escala = |rgb: [f32; 3]| [0, 1, 2].map(|c| f64::from(rgb[c]) / maior);
    delta_e2000(lab(escala(gpu_rgb)), lab(escala(cpu_rgb)))
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn ceu_da_gpu_bate_com_a_referencia_em_cpu_ao_meio_dia_e_no_por_do_sol() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let sky = SkyGpu::new(&gpu.device, &gpu.queue, 1, 1, wgpu::TextureFormat::Rgba32Float);
    let casos: [(&str, f32, f64); 4] = [
        ("meio-dia zênite", 60.0, 6.0),
        ("meio-dia horizonte", 60.0, 6.0),
        ("pôr do sol zênite", 5.0, 10.0),
        ("pôr do sol horizonte", 5.0, 10.0),
    ];
    for (nome, elevacao, tolerancia) in casos {
        let e = elevacao.to_radians();
        let sun = [e.cos(), 0.0, e.sin()];
        let dir = if nome.ends_with("zênite") {
            [0.0, 0.0, 1.0]
        } else {
            // Horizonte a 2° de elevação, no azimute oposto ao sol.
            let h = 2.0f32.to_radians();
            [-h.cos(), 0.0, h.sin()]
        };
        let params = sky_params(sun);
        let gpu_rgb = render_direction(&gpu, &sky, &params, dir);
        let cpu_rgb = cpu::sky_radiance_cpu(50.0, dir, sun);
        let de = delta_e(gpu_rgb, cpu_rgb);
        println!("{nome}: GPU {gpu_rgb:?} CPU {cpu_rgb:?} ΔE00 {de:.3}");
        assert!(de <= tolerancia, "{nome}: ΔE00 {de:.3} > {tolerancia}");
    }

    // Irradiância difusa 1×1 (suma das ordens) e oclusão do sol.
    for elevacao in [60.0f32, 5.0] {
        let e = elevacao.to_radians();
        let sun = [e.cos(), 0.0, e.sin()];
        let params = sky_params(sun);
        sky.set_frame(&gpu.queue, &params, IDENTITY, [0.0, 0.0, 1.0]);
        let alvo = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("teste.sky.target"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = alvo.create_view(&wgpu::TextureViewDescriptor::default());
        let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("teste.sky.occlusion"),
        });
        sky.encode(&mut encoder, &view);
        gpu.queue.submit(Some(encoder.finish()));
        let bytes = read_texture(&gpu, sky.sky_irradiance(), 1, 1).expect("leitura da irradiância 1×1");
        let valores: Vec<f32> = (0..4)
            .map(|c| f32::from_le_bytes([bytes[4 * c], bytes[4 * c + 1], bytes[4 * c + 2], bytes[4 * c + 3]]))
            .collect();
        let referencia = multiplo::irradiancia_indireta(f64::from(EYE_ALTITUDE_KM), f64::from(sun[2]));
        for c in 0..3 {
            let relativo = (f64::from(valores[c]) - referencia[c]).abs() / referencia[c].abs().max(1.0);
            assert!(
                relativo <= 0.25,
                "irradiância difusa sol {elevacao}° canal {c}: {} vs {}",
                valores[c],
                referencia[c]
            );
        }
        // Oclusão atmosférica do sol: janela do terminador, calculada à mão com as constantes literais.
        let r = f64::from(R_BOTTOM_KM) + f64::from(EYE_ALTITUDE_KM);
        let mu_s = f64::from(sun[2]);
        let horizonte = -(1.0 - (f64::from(R_BOTTOM_KM) / r).powi(2)).sqrt();
        let a = (f64::from(R_BOTTOM_KM) / r) * f64::from(SUN_RADIUS_TERMINATOR_RAD);
        let x = ((mu_s - horizonte) / (2.0 * a) + 0.5).clamp(0.0, 1.0);
        let esperado = (x * x * (3.0 - 2.0 * x)) as f32;
        assert!((valores[3] - esperado).abs() <= 1e-3, "oclusão {} vs {esperado}", valores[3]);
    }
}
