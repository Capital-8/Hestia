//! Testes de CPU para controle artístico de tamanho aparente da Lua e do Sol (Frente 3).

use render_atmosphere::astronomy::CelestialState;
use render_atmosphere::gpu_params::{apparent_disk_radius_rad, AstroUniform};
use render_atmosphere::moon_textures::{generate_mip_chain_rgba8, MoonMaps, MOON_HD_TEX_HEIGHT, MOON_HD_TEX_WIDTH, MOON_TEX_HEIGHT, MOON_TEX_WIDTH};
use render_core::settings::RenderSettings;

fn settings_at(date: &str, hour: f64, moon_size: f64, sun_size: Option<f64>) -> RenderSettings {
    let mut s = RenderSettings::default();
    s.atmosphere.date = date.to_owned();
    s.atmosphere.time_of_day = hour;
    s.atmosphere.time_zone = -3;
    s.atmosphere.latitude = -23.55;
    s.atmosphere.longitude = -46.63;
    s.atmosphere.sun.moon_size = moon_size;
    s.atmosphere.sun.sun_size = sun_size;
    s
}

#[test]
fn irradiancia_e_penumbra_nao_mudam_entre_1x_e_5x() {
    for hour in [12.0, 22.5] {
        let s1 = settings_at("2026-10-25", hour, 1.0, None);
        let s5 = settings_at("2026-10-25", hour, 5.0, Some(5.0));

        let c1 = CelestialState::from_settings(&s1);
        let c5 = CelestialState::from_settings(&s5);

        // Física, iluminância, distância e raio físico da penumbra permanecem bit-idênticos.
        assert_eq!(c1.sun.angular_radius_rad.to_bits(), c5.sun.angular_radius_rad.to_bits());
        assert_eq!(c1.moon.angular_radius_rad.to_bits(), c5.moon.angular_radius_rad.to_bits());
        assert_eq!(c1.moon.illuminance_lux.to_bits(), c5.moon.illuminance_lux.to_bits());
        assert_eq!(c1.eclipse.umbra_radius_rad.to_bits(), c5.eclipse.umbra_radius_rad.to_bits());
        assert_eq!(c1.eclipse.penumbra_radius_rad.to_bits(), c5.eclipse.penumbra_radius_rad.to_bits());
        assert_eq!(c1.eclipse.solar_obscuration.to_bits(), c5.eclipse.solar_obscuration.to_bits());

        let a1 = AstroUniform::from_celestial(&c1, 1.0, 1.0, 1.0).with_sun_size(1.0);
        let a5 = AstroUniform::from_celestial(&c5, 5.0, 1.0, 1.0).with_sun_size(5.0);

        // Raio físico do Sol (penumbra) e iluminância lunar TOA não escalam com moonSize/sunSize.
        assert_eq!(a1.sun_true_rad[3].to_bits(), a5.sun_true_rad[3].to_bits());
        assert_eq!(a1.night_params[0].to_bits(), a5.night_params[0].to_bits());
        assert_eq!(a1.visual_scales[2].to_bits(), a5.visual_scales[2].to_bits());
        assert_eq!(a1.visual_scales[3].to_bits(), a5.visual_scales[3].to_bits());
        assert!((a5.visual_scales[0] - 5.0).abs() < 1e-6);
        assert!((a5.visual_scales[1] - 5.0).abs() < 1e-6);
    }
}

#[test]
fn raio_angular_escala_linearmente_e_superlua_maior_que_microlua() {
    let base = CelestialState::from_settings(&settings_at("2026-10-25", 22.0, 1.0, None));
    let a1 = AstroUniform::from_celestial(&base, 1.0, 1.0, 1.0).with_sun_size(1.0);
    let a3 = AstroUniform::from_celestial(&base, 3.0, 1.0, 1.0).with_sun_size(3.0);
    let a8 = AstroUniform::from_celestial(&base, 8.0, 1.0, 1.0).with_sun_size(8.0);

    assert!((f64::from(a3.moon_dir_rad[3]) / f64::from(a1.moon_dir_rad[3]) - 3.0).abs() < 1e-4);
    assert!((f64::from(a8.moon_dir_rad[3]) / f64::from(a1.moon_dir_rad[3]) - 8.0).abs() < 1e-4);
    assert!((apparent_disk_radius_rad(base.sun.angular_radius_rad, 6.0, 1.0, 8.0) / base.sun.angular_radius_rad - 6.0).abs() < 1e-9);

    // Superlua (perigeu em 2024-10-17) vs Microlua (apogeu em 2024-02-24) no tamanho real 1× (~14% maior).
    let superlua = CelestialState::compute_at_jd_utc(0.0, 0.0, render_atmosphere::astronomy::civil_to_jd_utc("2024-10-17", 11.4, 0.0).unwrap(), 0.0);
    let microlua = CelestialState::compute_at_jd_utc(0.0, 0.0, render_atmosphere::astronomy::civil_to_jd_utc("2024-02-24", 12.5, 0.0).unwrap(), 0.0);
    let ratio = superlua.moon.angular_radius_rad / microlua.moon.angular_radius_rad;
    assert!(
        (1.11..=1.17).contains(&ratio),
        "superlua deve ser ~14% maior que microlua pelo efeito de distância (deu {ratio:.4}×)"
    );
}

#[test]
fn mapa_lunar_hd_2048_tem_relevo_e_cadeia_mipmap_completa() {
    let sd = MoonMaps::load();
    assert_eq!((sd.width, sd.height), (MOON_TEX_WIDTH, MOON_TEX_HEIGHT));

    let hd = MoonMaps::load_hd();
    assert_eq!((hd.width, hd.height), (MOON_HD_TEX_WIDTH, MOON_HD_TEX_HEIGHT));
    assert!(hd.width >= 1024);

    // Canal alfa de `moon_normal_height_hd.png` deve conter variação real de elevação para o terminador.
    let mut h_min = u8::MAX;
    let mut h_max = 0_u8;
    for px in hd.normal_rgba.chunks_exact(4) {
        h_min = h_min.min(px[3]);
        h_max = h_max.max(px[3]);
    }
    assert!(h_max > h_min + 40, "canal de altura lunar sem contraste: {h_min}..{h_max}");

    let mips = generate_mip_chain_rgba8(&hd.normal_rgba, hd.width, hd.height, true, false);
    assert_eq!(mips.first().unwrap().0, MOON_HD_TEX_WIDTH);
    assert_eq!(mips.last().unwrap().0, 1);
    assert_eq!(mips.last().unwrap().1, 1);
    assert!(mips.len() >= 11);
}
