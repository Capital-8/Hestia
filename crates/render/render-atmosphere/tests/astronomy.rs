//! Testes do módulo `astronomy` em CPU contra tabelas astronômicas públicas.

use render_atmosphere::astronomy::{atmospheric_refraction_rad, civil_to_jd_utc, lunar_phase_brightness, CelestialState};

fn min_separation_jd(lat: f64, lon: f64, jd_start: f64, jd_end: f64) -> (f64, CelestialState) {
    // Busca em grade de 10 s seguida de seção áurea.
    let steps = ((jd_end - jd_start) * 86_400.0 / 10.0).ceil() as usize;
    let mut best_jd = jd_start;
    let mut best_sep = f64::INFINITY;
    for i in 0..=steps {
        let jd = jd_start + (jd_end - jd_start) * (i as f64 / steps as f64);
        let s = CelestialState::compute_at_jd_utc(lat, lon, jd, 0.0);
        if s.eclipse.solar_separation_rad < best_sep {
            best_sep = s.eclipse.solar_separation_rad;
            best_jd = jd;
        }
    }
    let mut a = (best_jd - 20.0 / 86_400.0).max(jd_start);
    let mut b = (best_jd + 20.0 / 86_400.0).min(jd_end);
    let phi = 0.5 * (5.0_f64.sqrt() - 1.0);
    for _ in 0..40 {
        let m1 = b - phi * (b - a);
        let m2 = a + phi * (b - a);
        let s1 = CelestialState::compute_at_jd_utc(lat, lon, m1, 0.0).eclipse.solar_separation_rad;
        let s2 = CelestialState::compute_at_jd_utc(lat, lon, m2, 0.0).eclipse.solar_separation_rad;
        if s1 < s2 {
            b = m2;
        } else {
            a = m1;
        }
    }
    let mid = 0.5 * (a + b);
    (mid, CelestialState::compute_at_jd_utc(lat, lon, mid, 0.0))
}

fn find_crossing(f: &dyn Fn(f64) -> f64, t0: f64, t1: f64) -> f64 {
    let mut a = t0;
    let mut b = t1;
    let mut fa = f(a);
    for _ in 0..50 {
        let m = 0.5 * (a + b);
        let fm = f(m);
        if (fa <= 0.0 && fm <= 0.0) || (fa > 0.0 && fm > 0.0) {
            a = m;
            fa = fm;
        } else {
            b = m;
        }
    }
    0.5 * (a + b)
}

#[test]
fn eclipse_total_do_sol_2024_04_08_bate_centro_e_horario() {
    // Pontos reais na faixa de totalidade em 2024-04-08 (UTC).
    let pontos = [
        ("Mazatlan", 23.2494_f64, -106.4111_f64, 18.0 + 9.0 / 60.0 + 32.5 / 3600.0),
        ("Nazas", 25.2894, -104.1393, 18.0 + 17.0 / 60.0 + 13.0 / 3600.0),
        ("Dallas", 32.7767, -96.7970, 18.0 + 42.0 / 60.0 + 42.0 / 3600.0),
    ];
    let jd0 = civil_to_jd_utc("2024-04-08", 17.5, 0.0).unwrap();
    let jd1 = civil_to_jd_utc("2024-04-08", 19.2, 0.0).unwrap();
    for (nome, lat, lon, ref_utc_h) in pontos {
        let (jd_max, st) = min_separation_jd(lat, lon, jd0, jd1);
        let ref_jd = civil_to_jd_utc("2024-04-08", ref_utc_h, 0.0).unwrap();
        let diff_min = (jd_max - ref_jd) * 1440.0;
        let sep_deg = st.eclipse.solar_separation_rad.to_degrees();
        eprintln!(
            "[eclipse_sol_2024] {nome}: desvio={diff_min:+.3} min, sep={sep_deg:.5}°, obsc={:.4}, sol_elev={:.2}°",
            st.eclipse.solar_obscuration,
            st.sun.elevation_apparent_rad.to_degrees(),
        );
        assert!(diff_min.abs() <= 1.0, "{nome}: desvio {diff_min:.3} min > 1 min");
        assert!(
            st.eclipse.solar_obscuration >= 0.999,
            "{nome}: não atingiu totalidade ({:.5})",
            st.eclipse.solar_obscuration
        );
        assert!(sep_deg < 0.015, "{nome}: separação no máximo = {sep_deg:.5}°");
    }
}

#[test]
fn eclipse_total_da_lua_2025_03_14_contatos_em_um_minuto() {
    let jd_start = civil_to_jd_utc("2025-03-14", 3.5, 0.0).unwrap();
    let jd_end = civil_to_jd_utc("2025-03-14", 10.5, 0.0).unwrap();

    let eval = |jd: f64| {
        let s = CelestialState::compute_at_jd_utc(0.0, -45.0, jd, 0.0);
        let rm = s.moon.angular_radius_rad * (s.moon.topo_distance_km / s.moon.distance_km);
        (
            s.eclipse.lunar_shadow_separation_rad,
            s.eclipse.penumbra_radius_rad,
            s.eclipse.umbra_radius_rad,
            rm,
        )
    };

    // Máximo do eclipse: mínimo de lunar_shadow_separation_rad.
    let n = 420;
    let mut best_jd = jd_start;
    let mut best_sep = f64::INFINITY;
    for i in 0..=n {
        let jd = jd_start + (jd_end - jd_start) * (i as f64 / n as f64);
        let (sep, _, _, _) = eval(jd);
        if sep < best_sep {
            best_sep = sep;
            best_jd = jd;
        }
    }
    let max_jd = {
        let mut a = best_jd - 2.0 / 1440.0;
        let mut b = best_jd + 2.0 / 1440.0;
        let phi = 0.5 * (5.0_f64.sqrt() - 1.0);
        for _ in 0..40 {
            let m1 = b - phi * (b - a);
            let m2 = a + phi * (b - a);
            if eval(m1).0 < eval(m2).0 {
                b = m2;
            } else {
                a = m1;
            }
        }
        0.5 * (a + b)
    };

    let p_fn = |jd: f64| {
        let (sep, rp, _, rm) = eval(jd);
        sep - (rp + rm)
    };
    let u_ext = |jd: f64| {
        let (sep, _, ru, rm) = eval(jd);
        sep - (ru + rm)
    };
    let u_int = |jd: f64| {
        let (sep, _, ru, rm) = eval(jd);
        sep - (ru - rm)
    };

    let p1 = find_crossing(&p_fn, jd_start, max_jd);
    let u1 = find_crossing(&u_ext, jd_start, max_jd);
    let u2 = find_crossing(&u_int, jd_start, max_jd);
    let u3 = find_crossing(&u_int, max_jd, jd_end);
    let u4 = find_crossing(&u_ext, max_jd, jd_end);
    let p4 = find_crossing(&p_fn, max_jd, jd_end);

    let refs = [
        ("P1", p1, 3.0 + 57.0 / 60.0 + 9.0 / 3600.0),
        ("U1", u1, 5.0 + 9.0 / 60.0 + 22.0 / 3600.0),
        ("U2", u2, 6.0 + 25.0 / 60.0 + 57.0 / 3600.0),
        ("MAX", max_jd, 6.0 + 58.0 / 60.0 + 44.0 / 3600.0),
        ("U3", u3, 7.0 + 32.0 / 60.0 + 1.0 / 3600.0),
        ("U4", u4, 8.0 + 48.0 / 60.0 + 18.0 / 3600.0),
        ("P4", p4, 10.0 + 0.0 / 60.0 + 31.0 / 3600.0),
    ];
    for (nome, calc_jd, ref_h) in refs {
        let ref_jd = civil_to_jd_utc("2025-03-14", ref_h, 0.0).unwrap();
        let diff_min = (calc_jd - ref_jd) * 1440.0;
        eprintln!("[eclipse_lua_2025] {nome}: desvio={diff_min:+.3} min");
        assert!(diff_min.abs() <= 1.0, "{nome}: desvio {diff_min:.3} min > 1 min");
    }
}

#[test]
fn datas_e_horas_de_luas_cheias_e_novas_batem_em_dois_minutos() {
    // Tabela pública de fases lunares em UTC (2024–2025).
    let casos = [
        ("Cheia Jan 2024", "2024-01-25", 17.0 + 54.0 / 60.0, true),
        ("Nova Abr 2024", "2024-04-08", 18.0 + 21.0 / 60.0, false),
        ("Cheia Ago 2024", "2024-08-19", 18.0 + 25.0 / 60.0, true),
        ("Cheia Out 2024", "2024-10-17", 11.0 + 26.0 / 60.0, true),
        ("Nova Jan 2025", "2025-01-29", 12.0 + 36.0 / 60.0, false),
        ("Cheia Mar 2025", "2025-03-14", 6.0 + 55.0 / 60.0, true),
        ("Cheia Abr 2025", "2025-04-13", 0.0 + 22.0 / 60.0, true),
        ("Nova Ago 2025", "2025-08-23", 6.0 + 6.0 / 60.0, false),
        ("Cheia Set 2025", "2025-09-07", 18.0 + 9.0 / 60.0, true),
        ("Cheia Dez 2025", "2025-12-04", 23.0 + 14.0 / 60.0, true),
    ];
    for (nome, date, ref_h, cheia) in casos {
        let ref_jd = civil_to_jd_utc(date, ref_h, 0.0).unwrap();
        let target = if cheia { std::f64::consts::PI } else { 0.0 };
        let f = |jd: f64| {
            let s = CelestialState::compute_at_jd_utc(0.0, 0.0, jd, 0.0);
            let mut diff = (s.moon.ecliptic_lon_rad - s.sun.ecliptic_lon_rad - target).rem_euclid(std::f64::consts::TAU);
            if diff > std::f64::consts::PI {
                diff -= std::f64::consts::TAU;
            }
            diff
        };
        let calc_jd = find_crossing(&f, ref_jd - 0.1, ref_jd + 0.1);
        let diff_min = (calc_jd - ref_jd) * 1440.0;
        eprintln!("[fase_lunar] {nome}: desvio={diff_min:+.3} min");
        assert!(diff_min.abs() <= 2.0, "{nome}: desvio {diff_min:.3} min > 2 min");
    }
}

#[test]
fn diametros_angulares_refracao_e_fotometria_lunar_fisicos() {
    let jan = CelestialState::compute(0.0, 0.0, "2024-01-04", 12.0, 0.0, 0.0);
    let jul = CelestialState::compute(0.0, 0.0, "2024-07-05", 12.0, 0.0, 0.0);
    let d_sol_jan = (2.0 * jan.sun.angular_radius_rad).to_degrees();
    let d_sol_jul = (2.0 * jul.sun.angular_radius_rad).to_degrees();
    assert!((0.540..=0.544).contains(&d_sol_jan), "Sol periélio = {d_sol_jan:.4}°");
    assert!((0.523..=0.526).contains(&d_sol_jul), "Sol afélio = {d_sol_jul:.4}°");
    assert!(d_sol_jan > d_sol_jul);

    // Superlua (perigeu 2024-10-17) vs microlua (apogeu 2024-02-24 com Lua visível no céu noturno).
    let per = CelestialState::compute(0.0, 0.0, "2024-10-17", 23.0, 0.0, 0.0);
    let apo = CelestialState::compute(0.0, 180.0, "2024-02-24", 12.5, 0.0, 0.0);
    let d_lua_per = (2.0 * per.moon.angular_radius_rad).to_degrees();
    let d_lua_apo = (2.0 * apo.moon.angular_radius_rad).to_degrees();
    assert!((0.545..=0.570).contains(&d_lua_per), "Lua perigeu = {d_lua_per:.4}°");
    assert!((0.488..=0.502).contains(&d_lua_apo), "Lua apogeu = {d_lua_apo:.4}°");
    assert!(per.moon.illuminated_fraction > 0.99);
    assert!(apo.moon.illuminated_fraction > 0.99);
    let crescent = CelestialState::compute(-23.55, -46.63, "2025-04-02", 19.0, -3.0, 0.0);
    assert!((3.0..=7.0).contains(&crescent.moon.age_days), "idade crescente = {}", crescent.moon.age_days);
    assert!(
        (0.15..=0.45).contains(&crescent.moon.illuminated_fraction),
        "fração crescente = {}",
        crescent.moon.illuminated_fraction
    );

    // Refração perto do horizonte: ~+0,57°.
    let ref_h0 = atmospheric_refraction_rad(0.0).to_degrees();
    assert!((0.48..=0.65).contains(&ref_h0), "refração h=0° = {ref_h0:.3}°");

    // Iluminância física da Lua cheia alta em São Paulo (2025-04-12 22:30 UTC-3 -> lua alta) vs quarto.
    let cheia = CelestialState::compute(-23.55, -46.63, "2025-04-12", 22.5, -3.0, 0.0);
    assert!(
        (0.10..=0.30).contains(&cheia.moon.illuminance_lux),
        "lua cheia lux = {}",
        cheia.moon.illuminance_lux
    );
    let ratio_quarto = lunar_phase_brightness(std::f64::consts::FRAC_PI_2);
    assert!((0.06..=0.12).contains(&ratio_quarto), "brilho relativo quarto = {ratio_quarto}");
}

#[test]
fn posicoes_sol_e_lua_batem_em_centessimo_de_grau() {
    // Em 2024-04-08 18:17:13 UTC em Nazas (25.2894 N, -104.1393 W), o Sol e a Lua coincidem (totalidade ~70° de elevação).
    let t_utc = 18.0 + 17.0 / 60.0 + 13.0 / 3600.0;
    let st = CelestialState::compute(25.2894, -104.1393, "2024-04-08", t_utc, 0.0, 0.0);
    let sun_az = st.sun.azimuth_rad.to_degrees();
    let sun_el = st.sun.elevation_geom_rad.to_degrees();
    let moon_az = st.moon.azimuth_rad.to_degrees();
    let moon_el = st.moon.elevation_geom_rad.to_degrees();
    let sep = st.eclipse.solar_separation_rad.to_degrees();
    eprintln!("[posicao] Nazas 18:17:13Z: sun=({sun_az:.4}°, {sun_el:.4}°) moon=({moon_az:.4}°, {moon_el:.4}°) sep={sep:.5}°");
    assert!(sep < 0.01, "separação topocêntrica no máximo = {sep:.5}° >= 0,01°");
}
