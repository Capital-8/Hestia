//! W20a — teste de GPU **ignorado** da ligação da atmosfera (céu, nuvens e névoa) contra a
//! referência em CPU. Roda só na janela de qualidade:
//! `~/hestia-tools/pesado.sh cargo test -p render-service --test atmosphere_gpu -- --ignored --test-threads=1`.
//! Sem adaptador, sai sem falhar (`GpuError::NoAdapter`).
//!
//! - céu: composição do `SkyGpu` (escala do raster) contra `nishita_cpu::nishita_radiance_raster`;
//! - nuvens: `céu·T + L` da GPU contra `clouds_cpu::march` (preset `high`, 96 passos, semente 0);
//! - névoa: `cena·T + L` contra `fog_cpu::fog_sample_physical` numa profundidade sintética (1×1).

use render_atmosphere::clouds_cpu::{march as cloud_march, CloudLighting, CloudsParams};
use render_atmosphere::fog_cpu::{fog_sample_physical, FogLighting, FogParams, FogPhysicalStyle};
use render_atmosphere::{bruneton_cpu, nishita_cpu, SkyParams};
use render_core::settings::RenderSettings;
use render_core::Tier;
use render_raster::readback::{fill_depth_texture, read_texture};
use render_raster::{FrameTargets, GpuContext, GpuError};
use render_service::atmosphere_link::{project_seconds, AtmosphereLink, AtmospherePlan, SKY_RADIANCE_TO_WORKING};

const IDENTITY: [[f32; 4]; 4] = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]];

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn f16_to_f32(bits: u16) -> f32 {
    let sign = if bits & 0x8000 != 0 { -1.0 } else { 1.0 };
    let exponent = (bits >> 10) & 0x1f;
    let fraction = f32::from(bits & 0x03ff);
    match exponent {
        0 => sign * fraction * 2f32.powi(-24),
        0x1f => {
            if fraction == 0.0 {
                sign * f32::INFINITY
            } else {
                f32::NAN
            }
        }
        _ => sign * (1.0 + fraction / 1024.0) * 2f32.powi(i32::from(exponent) - 15),
    }
}

fn read_rgba16(gpu: &GpuContext, texture: &wgpu::Texture, width: u32, height: u32) -> Vec<[f32; 4]> {
    let bytes = read_texture(gpu, texture, width, height).expect("leitura da textura");
    bytes
        .chunks_exact(8)
        .map(|texel| {
            let channel = |index: usize| f16_to_f32(u16::from_le_bytes([texel[2 * index], texel[2 * index + 1]]));
            [channel(0), channel(1), channel(2), channel(3)]
        })
        .collect()
}

fn luminance(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Compara duas cores na mesma luminância (remove a exposição) e exige erro relativo por canal.
fn assert_same_color(name: &str, gpu: [f32; 3], cpu: [f32; 3], tolerance: f32) {
    let reference = luminance(cpu).max(1e-9);
    let measured = luminance(gpu).max(1e-9);
    let factor = reference / measured;
    for channel in 0..3 {
        let expected = cpu[channel].max(1e-9);
        let relative = (gpu[channel] * factor - expected).abs() / expected;
        assert!(
            relative <= tolerance,
            "{name}: canal {channel}: GPU {} → {:.4} vs CPU {expected:.4} (erro {relative:.3})",
            gpu[channel],
            gpu[channel] * factor
        );
    }
}

fn sky_settings() -> RenderSettings {
    let mut settings = RenderSettings::default();
    // 10 h (sol a ~60° a leste no Equador): com o sol pela data e local, ao meio-dia de 21/03 ele fica no
    // zênite e a amostra do zênite cairia sobre o disco solar (saturado), não no céu.
    settings.atmosphere.time_of_day = 10.0;
    settings.atmosphere.clouds.density = 0.0;
    settings.atmosphere.fog.density = 0.0;
    settings
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn ligacao_do_ceu_bate_com_a_referencia_em_cpu() {
    let Some(mut gpu) = try_gpu() else {
        return;
    };
    let settings = sky_settings();
    let sky_params = SkyParams::from_settings(&settings);
    let plan = AtmospherePlan::from_settings(&settings, Tier::High, false);
    let targets = FrameTargets::new(&mut gpu, 1, 1);
    let mut link = AtmosphereLink::new(&gpu.device, &gpu.queue, 1, 1).expect("preflight do céu GPU");
    let sun = sky_params.sun_direction;
    let cases: [(&str, [f32; 3], f32); 2] = [("zênite", [0.0, 0.0, 1.0], 0.20), ("horizonte 2°", [-0.999_390_7, 0.0, 0.034_899_5], 0.25)];
    for (name, direction, tolerance) in cases {
        let camera = [-direction[0], -direction[1], -direction[2]];
        {
            let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.sky") });
            link.encode_sky(
                &gpu.device,
                &gpu.queue,
                &mut encoder,
                &targets,
                IDENTITY,
                camera,
                &sky_params,
                &settings,
                &plan,
                true,
                1,
            );
            gpu.queue.submit(Some(encoder.finish()));
        }
        let pixel = read_rgba16(&gpu, &targets.sky_color.texture, 1, 1)[0];
        let sun_elev = sun[2].clamp(-1.0, 1.0).asin();
        let view_elev = direction[2].clamp(-1.0, 1.0).asin();
        let dir_h = direction[0].hypot(direction[1]);
        let sun_h = sun[0].hypot(sun[1]);
        let delta_az = if dir_h < 1e-6 || sun_h < 1e-6 {
            0.0
        } else {
            ((direction[0] * sun[0] + direction[1] * sun[1]) / (dir_h * sun_h)).clamp(-1.0, 1.0).acos()
        };
        let expected = nishita_cpu::nishita_radiance_raster(sun_elev, view_elev, delta_az).map(|value| value * settings.sky_intensity());
        assert_same_color(name, [pixel[0], pixel[1], pixel[2]], expected, tolerance);
    }
    assert!(!link.clouds_active(), "densidade 0 não pode rodar nuvens");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn ligacao_das_nuvens_bate_com_a_referencia_em_cpu_no_preset_high() {
    let Some(mut gpu) = try_gpu() else {
        return;
    };
    let mut settings = sky_settings();
    settings.atmosphere.clouds.density = 0.4;
    let sky_params = SkyParams::from_settings(&settings);
    let plan = AtmospherePlan::from_settings(&settings, Tier::High, false);
    assert!(plan.clouds);
    let targets = FrameTargets::new(&mut gpu, 1, 1);
    let mut link = AtmosphereLink::new(&gpu.device, &gpu.queue, 1, 1).expect("preflight do céu GPU");
    let camera = [0.0, 0.0, -1.0];
    // W25a: o cache por direção fecha em blocos ao longo de ~16 quadros; a textura anterior segue
    // valendo até lá. Aqui se roda até a geração completar antes de ler o céu composto.
    for _ in 0..64 {
        let mut encoder = gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.nuvens") });
        link.encode_sky(
            &gpu.device,
            &gpu.queue,
            &mut encoder,
            &targets,
            IDENTITY,
            camera,
            &sky_params,
            &settings,
            &plan,
            true,
            1,
        );
        gpu.queue.submit(Some(encoder.finish()));
        if link.cloud_cache_ready() {
            break;
        }
    }
    assert!(link.cloud_cache_ready(), "cache de direção não completou em 64 quadros");
    let pixel = read_rgba16(&gpu, &targets.sky_color.texture, 1, 1)[0];

    let direction = [0.0, 0.0, 1.0];
    let cpu_sky = bruneton_cpu::sky_radiance_cpu(50.0, direction, sky_params.sun_direction);
    let clouds = CloudsParams::from_settings(&settings, project_seconds(&settings));
    let lighting = CloudLighting::from_settings(&settings);
    let ray = cloud_march([0.0, 0.0, 0.0], direction, &clouds, &lighting, 0);
    let expected = [0, 1, 2].map(|channel| (cpu_sky[channel] * ray.transmittance + ray.radiance[channel]) * SKY_RADIANCE_TO_WORKING);
    // O cache amostra o centro do texel do zênite (89,88°), não exatamente 90° — daí a tolerância.
    assert_same_color("nuvens em cache por direção", [pixel[0], pixel[1], pixel[2]], expected, 0.45);
    assert!(link.clouds_active());
    assert!(link.cloud_shadow_view().is_some(), "mapa 2D da sombra produzido com nuvens");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn ligacao_da_nevoa_bate_com_a_referencia_em_cpu() {
    let Some(mut gpu) = try_gpu() else {
        return;
    };
    const FOG_UI_TO_EXTINCTION: f32 = 0.0025;
    const FOG_PHYSICAL_ANISOTROPY: f32 = 0.35;
    const FOG_SCATTER_ALBEDO: [f32; 3] = [0.72, 0.80, 0.90];
    const INV_VP_100M: [[f32; 4]; 4] = [
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [0.0, 0.0, 200.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ];
    let mut settings = sky_settings();
    settings.atmosphere.fog.density = 1.0;
    settings.atmosphere.fog.height = 50.0;
    let sky_params = SkyParams::from_settings(&settings);
    let plan = AtmospherePlan::from_settings(&settings, Tier::Medium, false);
    assert!(plan.fog);
    let targets = FrameTargets::new(&mut gpu, 1, 1);
    let mut link = AtmosphereLink::new(&gpu.device, &gpu.queue, 1, 1).expect("preflight do céu GPU");
    // Profundidade reverse-Z 0,5 com escala Z = 200 na inversa ⇒ 100 m à frente (tau ≈ 0,11).
    fill_depth_texture(&gpu, &targets.gbuffer_depth, &[0.5]);
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.nevoa") });
    {
        // HDR de entrada conhecido: cinza 0,5 linear (exatamente representável em f16).
        let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("teste.nevoa.hdr"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &targets.hdr.view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.5,
                        g: 0.5,
                        b: 0.5,
                        a: 1.0,
                    }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
    }
    link.encode_fog(
        &gpu.device,
        &gpu.queue,
        &mut encoder,
        &targets,
        &targets.gbuffer_depth_view,
        INV_VP_100M,
        [0.0, 0.0, 0.0],
        &sky_params,
        &settings,
        &plan,
    );
    gpu.queue.submit(Some(encoder.finish()));
    let pixel = read_rgba16(&gpu, &targets.hdr.texture, 1, 1)[0];

    let params = FogParams {
        density: 1.0 * FOG_UI_TO_EXTINCTION,
        height: 50.0,
        steps: plan.steps.fog,
    };
    let sun = render_atmosphere::fog_cpu::normalize3(sky_params.sun_direction);
    let intensity = settings.atmosphere.sun.intensity * f64::from(settings.sun_intensity());
    let direct = bruneton_cpu::direct_irradiance(0.0, f64::from(sun[2]));
    let lighting = FogLighting {
        sun_direction: sun,
        sun_irradiance: [0, 1, 2].map(|channel| (direct[channel] * intensity) as f32),
    };
    let sky_summary = nishita_cpu::nishita_sky_summary(sun[2].clamp(-1.0, 1.0).asin());
    let l_avg_raster = (0.35 * (sky_summary.zenith[0] + sky_summary.zenith[1] + sky_summary.zenith[2])
        + 0.65 * (sky_summary.horizon[0] + sky_summary.horizon[1] + sky_summary.horizon[2]))
        / 3.0;
    let sky_flux_cd_m2 = (2.0 * std::f32::consts::PI * l_avg_raster * settings.sky_intensity()) / SKY_RADIANCE_TO_WORKING;
    let style = FogPhysicalStyle {
        phase_g: FOG_PHYSICAL_ANISOTROPY,
        scatter_albedo: FOG_SCATTER_ALBEDO,
        sky_flux_cd_m2,
    };
    let sample = fog_sample_physical([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 100.0, &params, &lighting, style);
    for (channel, value) in pixel.iter().take(3).enumerate() {
        let expected = 0.5 * sample.transmittance + sample.radiance[channel] * SKY_RADIANCE_TO_WORKING;
        assert!((*value - expected).abs() <= 2e-3, "névoa canal {channel}: GPU {} vs CPU {expected}", value);
    }
}

/// W32 — teste de GPU **ignorado**: mudar a densidade das nuvens **sem mover a câmera** e rodar
/// quadros de prévia até a geração nova fechar. O cache depende de uma geração completa: são
/// `CLOUD_CACHE_ACCUM_SAMPLES = 4` passadas × 16 quadros de blocos (`2048×512` em blocos de 64²,
/// 16 blocos/quadro) = 64 quadros, mais a espera de `CLOUD_SETTLE_FRAMES = 8` antes de reasser.
/// Por isso o orçamento real é ~72 quadros (a ficha citava ≤ 20, que não cobre a acumulação).
/// A prévia continuar renderizando nesse intervalo é o que o teste de CPU do `PreviewGate` cobre.
#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn mudanca_de_densidade_converge_o_cache_novo_sem_mover_a_camera() {
    let Some(mut gpu) = try_gpu() else {
        return;
    };
    let mut settings = sky_settings();
    settings.atmosphere.clouds.density = 0.2;
    let sky_params = SkyParams::from_settings(&settings);
    let mut plan = AtmospherePlan::from_settings(&settings, Tier::High, false);
    let targets = FrameTargets::new(&mut gpu, 1, 1);
    let mut link = AtmosphereLink::new(&gpu.device, &gpu.queue, 1, 1).expect("preflight do céu GPU");
    // W41: o ruído é carregado/gerado em segundo plano; o teste (fora da prévia) espera aqui para
    // o laço de quadros medir só a convergência do cache por direção.
    link.prepare_clouds(&gpu.device, &gpu.queue);
    link.set_idle_refining(true);
    link.set_freeze_preview_cloud_clock(true);
    let camera = [0.0, 0.0, -1.0];
    let encode = |link: &mut AtmosphereLink, gpu: &GpuContext, targets: &FrameTargets, settings: &RenderSettings, plan: &AtmospherePlan| {
        let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("teste.previa.nuvens"),
        });
        link.encode_sky(
            &gpu.device,
            &gpu.queue,
            &mut encoder,
            targets,
            IDENTITY,
            camera,
            &sky_params,
            settings,
            plan,
            false,
            1,
        );
        gpu.queue.submit(Some(encoder.finish()));
    };

    // Geração inicial fechada antes de medir a mudança (o teste não depende do wall clock).
    for _ in 0..96 {
        if link.cloud_cache_ready() {
            break;
        }
        encode(&mut link, &gpu, &targets, &settings, &plan);
    }
    assert!(link.cloud_cache_ready(), "cache inicial não completou em 96 quadros");
    let gen_before = link.cloud_cache_generation();

    // Muda só a densidade; câmera e tempo do projeto ficam iguais.
    settings.atmosphere.clouds.density = 0.6;
    plan = AtmospherePlan::from_settings(&settings, Tier::High, false);
    let mut frames = 0_u32;
    for _ in 0..96 {
        encode(&mut link, &gpu, &targets, &settings, &plan);
        frames += 1;
        if !link.cloud_settling() {
            break;
        }
    }
    assert!(!link.cloud_settling(), "a prévia não convergiu o cache novo em {frames} quadros");
    assert!(link.cloud_cache_ready());
    assert!(
        link.cloud_cache_generation() > gen_before,
        "esperava nova geração do cache após mudar a densidade ({gen_before} -> {})",
        link.cloud_cache_generation()
    );
    // 8 de assentamento + 64 de acumulação, com folga; o teto de 300 do gate nunca é atingido.
    assert!(frames <= 80, "convergência levou {frames} quadros (esperado ≤ 80)");
}
