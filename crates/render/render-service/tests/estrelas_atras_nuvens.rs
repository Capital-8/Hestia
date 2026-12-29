//! Garantia de ordem física noturna: estrelas, Lua, halo lunar e disco solar ficam ATRÁS das
//! nuvens e da névoa/extinção atmosférica (nunca na frente), em prévia e captura.

use render_atmosphere::astronomy::CelestialState;
use render_atmosphere::gpu_params::AstroUniform;
use render_atmosphere::sky_gpu::SKY_WGSL;
use render_atmosphere::tables_gpu::wgsl_source;
use render_atmosphere::SkyParams;
use render_core::settings::RenderSettings;
use render_core::{Camera, Tier, Vec3};
use render_raster::readback::read_texture;
use render_raster::{FrameTargets, GpuContext, GpuError};
use render_service::atmosphere_link::{AtmosphereLink, AtmospherePlan, SKY_COMPOSE_WGSL};
use wgpu::naga::front::wgsl;
use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const WIDTH: u32 = 256;
const HEIGHT: u32 = 256;

#[test]
fn shaders_celestes_aplicam_cel_frac_e_atenuacao_bruta_de_nuvem_e_nevoa() {
    for (name, src) in [("sky_gpu", wgsl_source(SKY_WGSL)), ("sky_compose", SKY_COMPOSE_WGSL.to_owned())] {
        let module = wgsl::parse_str(&src).unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&src)));
        Validator::new(ValidationFlags::all(), Capabilities::empty())
            .validate(&module)
            .unwrap_or_else(|e| panic!("{name}: {}", e.emit_to_string(&src)));
    }
    assert!(
        SKY_WGSL.contains("let cel_frac =") && SKY_WGSL.contains("return vec4<f32>(radiance, cel_frac);"),
        "fs_sky deve exportar cel_frac para separar estrelas/Lua/halo/Sol do fundo atmosférico"
    );
    assert!(
        SKY_COMPOSE_WGSL.contains("let celestial_tr = exp(-tau_raw * 1.45) * (1.0 - smoothstep(2.5, 4.5, tau_raw));"),
        "composição do céu deve zerar objetos celestes atrás de nuvens espessas via tau_raw"
    );
    assert!(
        SKY_COMPOSE_WGSL.contains("celestial *= exp(-compose.cloud_fade.w / max(dir.z, 0.04));"),
        "névoa e horizonte devem atenuar objetos celestes antes da soma com as nuvens"
    );
}

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(e) => panic!("wgpu indisponível: {e}"),
    }
}

fn f16_to_f32(bits: u16) -> f32 {
    let sign = if bits & 0x8000 != 0 { -1.0 } else { 1.0 };
    let exp = (bits >> 10) & 0x1f;
    let frac = f32::from(bits & 0x03ff);
    match exp {
        0 => sign * frac * 2f32.powi(-24),
        0x1f => {
            if frac == 0.0 {
                sign * f32::INFINITY
            } else {
                f32::NAN
            }
        }
        _ => sign * (1.0 + frac / 1024.0) * 2f32.powi(i32::from(exp) - 15),
    }
}

fn read_rgba16(gpu: &GpuContext, tex: &wgpu::Texture, w: u32, h: u32) -> Vec<[f32; 4]> {
    read_texture(gpu, tex, w, h)
        .expect("readback")
        .chunks_exact(8)
        .map(|px| [0, 1, 2, 3].map(|c| f16_to_f32(u16::from_le_bytes([px[2 * c], px[2 * c + 1]]))))
        .collect()
}

fn render_sky_dir(date: &str, overcast: f64, variety: f64, layered: bool, look_dir: [f32; 3], fov_y: f32) -> Option<Vec<[f32; 4]>> {
    let mut gpu = try_gpu()?;
    let (w, h) = (WIDTH, HEIGHT);
    let mut settings = RenderSettings::default();
    settings.atmosphere.time_of_day = 22.0;
    settings.atmosphere.date = date.to_owned();
    settings.atmosphere.sun.star_brightness = 2.0;
    settings.atmosphere.clouds.density = overcast;
    settings.atmosphere.clouds.variety = variety;
    if layered {
        settings.atmosphere.clouds.style = Some("layered".to_owned());
    }
    let celestial = CelestialState::from_settings(&settings);
    let astro = AstroUniform::from_celestial(&celestial, 1.0, 1.0, 2.0);
    let mut sky_params = SkyParams::from_settings(&settings);
    sky_params.sun_direction = celestial.sun.dir_world;
    let plan = AtmospherePlan::from_settings(&settings, Tier::High, false);
    let targets = FrameTargets::new(&mut gpu, w, h);
    let mut link = AtmosphereLink::new(&gpu.device, &gpu.queue, w, h).expect("link");
    // Pré-exposição noturna (4096×) coloca estrelas e Lua na faixa linear de f16, como no FrameGraph.
    link.set_frame_astronomy(&gpu.queue, &astro, 4096.0, None);
    let cam = Camera {
        position: Vec3::new(0.0, 0.0, 1.5),
        target: Vec3::new(look_dir[0] * 10.0, look_dir[1] * 10.0, 1.5 + look_dir[2] * 10.0),
        up: Vec3::new(0.0, 0.0, 1.0),
        fov_y,
        ..Default::default()
    };
    let vp = cam.sub_frustum_view_projection(w, h, 0, 0, w, h, [0.0, 0.0], true)?;
    let m = vp.inverse()?.0;
    let inv_vp = [
        [m[0], m[1], m[2], m[3]],
        [m[4], m[5], m[6], m[7]],
        [m[8], m[9], m[10], m[11]],
        [m[12], m[13], m[14], m[15]],
    ];
    let cam_pos = [0.0, 0.0, 1.5];
    for _ in 0..64 {
        let mut enc = gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("stars.clouds") });
        link.encode_sky(
            &gpu.device,
            &gpu.queue,
            &mut enc,
            &targets,
            inv_vp,
            cam_pos,
            &sky_params,
            &settings,
            &plan,
            true,
            1,
        );
        gpu.queue.submit(Some(enc.finish()));
        if overcast == 0.0 || link.cloud_cache_ready() {
            break;
        }
    }
    Some(read_rgba16(&gpu, &targets.sky_color.texture, w, h))
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn nuvem_densa_bloqueia_estrelas_e_disco_lunar() {
    let _guard = GPU_LOCK.lock().unwrap();
    let sky_dir = [0.0, 0.35, 0.936_75];
    let Some(clear) = render_sky_dir("2025-03-29", 0.0, 0.0, false, sky_dir, 0.9) else {
        return;
    };
    let clouds = render_sky_dir("2025-03-29", 1.0, 0.0, false, sky_dir, 0.9).expect("clouds");

    let luma = |c: [f32; 4]| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    let local_bg = |img: &[[f32; 4]], x: u32, y: u32| -> f32 {
        let mut nb = [0.0_f32; 8];
        for (k, (dx, dy)) in [(-3_i32, -3_i32), (0, -3), (3, -3), (-3, 0), (3, 0), (-3, 3), (0, 3), (3, 3)]
            .into_iter()
            .enumerate()
        {
            let nx = (x as i32 + dx).clamp(0, WIDTH as i32 - 1) as u32;
            let ny = (y as i32 + dy).clamp(0, HEIGHT as i32 - 1) as u32;
            nb[k] = luma(img[(ny * WIDTH + nx) as usize]);
        }
        nb.sort_by(f32::total_cmp);
        0.5 * (nb[3] + nb[4])
    };
    // Detecta posições reais de estrelas no céu limpo (pico pontual acima do fundo local).
    let mut star_coords = Vec::new();
    for y in 4..HEIGHT - 4 {
        for x in 4..WIDTH - 4 {
            let v = luma(clear[(y * WIDTH + x) as usize]);
            let bg = local_bg(&clear, x, y);
            if v - bg > 0.04 {
                star_coords.push((x, y, v - bg));
            }
        }
    }
    assert!(star_coords.len() >= 10, "céu limpo noturno deve exibir estrelas ({})", star_coords.len());

    // Regimes físicos observados no mesmo campo com nuvens parciais/densas:
    // - núcleo denso: excesso estelar zerado (< 0,0005);
    // - borda fina/cirro: excesso estelar atenuado (entre 0,0005 e 65% do céu limpo);
    // - brecha limpa: estrela preservada (>= 80% do céu limpo).
    let mut occluded_zero = 0usize;
    let mut attenuated_edge = 0usize;
    let mut clear_gap = 0usize;
    for &(x, y, clear_ex) in &star_coords {
        let idx = (y * WIDTH + x) as usize;
        let dex = (luma(clouds[idx]) - local_bg(&clouds, x, y)).max(0.0);
        if dex < 0.0005 {
            occluded_zero += 1;
        } else if dex < clear_ex * 0.65 {
            attenuated_edge += 1;
        } else if dex >= clear_ex * 0.80 {
            clear_gap += 1;
        }
    }
    assert!(
        occluded_zero >= 2 && attenuated_edge >= 2 && clear_gap >= 2,
        "nuvens devem zerar atrás do núcleo ({occluded_zero}), atenuar na borda fina ({attenuated_edge}) e preservar nas brechas ({clear_gap})"
    );

    // Lua cheia atrás de nuvem densa: disco lunar nítido deve sumir (sem pico pontual de disco no centro).
    let mut full_moon = RenderSettings::default();
    full_moon.atmosphere.time_of_day = 22.0;
    full_moon.atmosphere.date = "2026-06-29".to_owned();
    let moon_dir = CelestialState::from_settings(&full_moon).moon.dir_world;
    if moon_dir[2] > 0.1 {
        let m_clear = render_sky_dir("2026-06-29", 0.0, 0.0, false, moon_dir, 0.25).expect("moon clear");
        // Cobertura em camadas com densidade 1,0 garante nuvem fechada sobre toda a abóbada,
        // independente da fase do vento na data.
        let m_dense = render_sky_dir("2026-06-29", 1.0, 0.0, true, moon_dir, 0.25).expect("moon dense");
        let peak = |img: &[[f32; 4]]| {
            let mut vals: Vec<f32> = img.iter().map(|&c| luma(c)).collect();
            let max_v = vals.iter().copied().fold(0.0_f32, f32::max);
            vals.sort_by(f32::total_cmp);
            (max_v, vals[vals.len() / 2])
        };
        let (max_c, med_c) = peak(&m_clear);
        let (max_d, _med_d) = peak(&m_dense);
        assert!(max_c > med_c * 3.0 + 1e-4, "disco lunar visível no céu limpo: {max_c} vs {med_c}");
        assert!(max_d < max_c * 0.25, "disco lunar atrás de nuvem densa deve desaparecer: {max_d} vs {max_c}");
    }
}
