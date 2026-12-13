//! Astronomia posicional, fotometria lunar e geometria de eclipses em CPU (sem rede).
//!
//! Entradas: data civil (`AAAA-MM-DD`), hora local decimal (`0..24`), fuso (`h`), latitude/longitude
//! geodésicas (graus) e deslocamento do norte verdadeiro (graus). Saídas usadas pelo céu físico,
//! pela luz direcional da lua e pela exposição automática/manual.
//!
//! Precisão: série lunar clássica truncada com 60 termos periódicos para longitude/distância e 60 para
//! latitude, nutação, aberração, paralaxe topocêntrica no elipsóide terrestre e refração atmosférica
//! contínua perto do horizonte (~0,003° típico). Eclipses solares e lunares emergem diretamente da
//! geometria tridimensional Sol–Terra–Lua, sem nenhum caso especial.

use render_core::settings::RenderSettings;
use std::f64::consts::{PI, TAU};

const RAD_PER_ARCSEC: f64 = PI / (180.0 * 3600.0);
const RAD_PER_DEG: f64 = PI / 180.0;
const AU_KM: f64 = 149_597_870.7;
const EARTH_EQ_RADIUS_KM: f64 = 6378.137;
const EARTH_FLATTENING: f64 = 1.0 / 298.257_223_563;
const SUN_RADIUS_KM: f64 = 695_700.0;
const MOON_RADIUS_KM: f64 = 1737.4;
const MOON_MEAN_DIST_KM: f64 = 384_400.0;
const SYNODIC_MONTH_DAYS: f64 = 29.530_588_853;
/// Polo médio lunar em coordenadas equatoriais J2000 (graus): orienta os mares e crateras visíveis.
const MOON_POLE_RA_DEG: f64 = 269.9949;
const MOON_POLE_DEC_DEG: f64 = 66.5392;
/// Iluminância média de referência da lua cheia no topo da atmosfera a 1 UA e 384 400 km (lx).
const MOON_FULL_TOA_LUX: f64 = 0.278;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SolarState {
    pub distance_au: f64,
    pub angular_radius_rad: f64,
    pub ecliptic_lon_rad: f64,
    pub ra_rad: f64,
    pub dec_rad: f64,
    pub azimuth_rad: f64,
    pub elevation_geom_rad: f64,
    pub elevation_apparent_rad: f64,
    pub disk_flatten: f64,
    pub dir_world: [f32; 3],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LunarState {
    pub ecliptic_lon_rad: f64,
    pub ecliptic_lat_rad: f64,
    pub distance_km: f64,
    pub topo_distance_km: f64,
    pub angular_radius_rad: f64,
    pub ra_topo_rad: f64,
    pub dec_topo_rad: f64,
    pub azimuth_rad: f64,
    pub elevation_geom_rad: f64,
    pub elevation_apparent_rad: f64,
    pub disk_flatten: f64,
    pub phase_angle_rad: f64,
    pub illuminated_fraction: f64,
    pub bright_limb_pa_rad: f64,
    pub age_days: f64,
    pub phase_brightness_factor: f64,
    pub illuminance_lux: f64,
    pub dir_world: [f32; 3],
    pub right_world: [f32; 3],
    pub up_world: [f32; 3],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EclipseState {
    pub solar_separation_rad: f64,
    pub solar_obscuration: f64,
    pub earth_shadow_dir_world: [f32; 3],
    pub umbra_radius_rad: f64,
    pub penumbra_radius_rad: f64,
    pub lunar_shadow_separation_rad: f64,
    pub lunar_umbral_magnitude: f64,
    pub lunar_penumbral_magnitude: f64,
    pub lunar_eclipse_dimming: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CelestialState {
    pub jd_utc: f64,
    pub jd_tt: f64,
    pub sun: SolarState,
    pub moon: LunarState,
    pub eclipse: EclipseState,
}

/// Faz o parse de `AAAA-MM-DD` devolvendo `(ano, mês, dia)`.
#[must_use]
pub fn parse_civil_date(date: &str) -> Option<(i32, u32, u32)> {
    let mut parts = date.trim().split('-');
    let year: i32 = parts.next()?.parse().ok()?;
    let month: u32 = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    Some((year, month, day))
}

/// Converte data civil + hora local + fuso horário em Dia Juliano UTC.
#[must_use]
pub fn civil_to_jd_utc(date: &str, local_hour: f64, time_zone: f64) -> Option<f64> {
    let (year, month, day) = parse_civil_date(date)?;
    let ut_hours = local_hour - time_zone;
    let day_frac = f64::from(day) + ut_hours / 24.0;
    let (y, m) = if month <= 2 {
        (year - 1, month + 12)
    } else {
        (year, month)
    };
    let mut b = 0i32;
    if y > 1582 || (y == 1582 && (m > 10 || (m == 10 && day >= 15))) {
        let a = y.div_euclid(100);
        b = 2 - a + a.div_euclid(4);
    }
    let jd = (365.25 * f64::from(y + 4716)).floor()
        + (30.6001 * f64::from(m + 1)).floor()
        + day_frac
        + f64::from(b)
        - 1524.5;
    Some(jd)
}

/// Diferença aproximada TT − UTC (segundos) por polinômios históricos contínuos.
#[must_use]
pub fn delta_t_seconds(year_decimal: f64) -> f64 {
    if year_decimal < 1986.0 {
        let t = (year_decimal - 1900.0) / 100.0;
        (((((-181.6 * t + 769.86) * t - 1317.0) * t + 1011.0) * t - 367.0) * t + 120.3) * t - 2.79
    } else if year_decimal < 2005.0 {
        let t = year_decimal - 2000.0;
        63.86 + 0.3345 * t - 0.060_374 * t * t + 0.001_727_5 * t.powi(3) + 0.000_651_814 * t.powi(4) + 0.000_023_735_99 * t.powi(5)
    } else if year_decimal < 2020.0 {
        let t = year_decimal - 2000.0;
        62.92 + 0.32217 * t + 0.005589 * t * t
    } else if year_decimal <= 2035.0 {
        // Platô recente observado entre 2020 e 2026 (~69,2 s) com derivada suave até 2035.
        let t = year_decimal - 2020.0;
        69.34 - 0.08 * t + 0.011 * t * t
    } else {
        let t = (year_decimal - 1820.0) / 100.0;
        -20.0 + 32.0 * t * t - 0.5628 * (2150.0 - year_decimal)
    }
}

/// Ano decimal aproximado a partir de um Dia Juliano.
#[must_use]
fn jd_to_decimal_year(jd: f64) -> f64 {
    2000.0 + (jd - 2_451_545.0) / 365.25
}

/// Refração atmosférica clássica contínua (radianos) que eleva a altura geométrica `h_rad`.
#[must_use]
pub fn atmospheric_refraction_rad(elev_geom_rad: f64) -> f64 {
    let h_deg = elev_geom_rad.to_degrees();
    if h_deg > 89.5 {
        return 0.0;
    }
    let h_clamped = h_deg.max(-1.6);
    let arg_deg = h_clamped + 10.3 / (h_clamped + 5.11);
    let r_arcmin = (1.02 / arg_deg.to_radians().tan()).clamp(0.0, 52.0);
    let fade = if h_deg < -0.8 {
        ((h_deg + 2.5) / 1.7).clamp(0.0, 1.0)
    } else {
        1.0
    };
    (r_arcmin * fade / 60.0).to_radians()
}

fn refract_elevation_and_flatten(elev_geom_rad: f64, radius_rad: f64) -> (f64, f64) {
    let r0 = atmospheric_refraction_rad(elev_geom_rad);
    let apparent = elev_geom_rad + r0;
    if elev_geom_rad.to_degrees() < -2.0 || radius_rad <= 1e-7 {
        return (apparent, 1.0);
    }
    let top = (elev_geom_rad + radius_rad) + atmospheric_refraction_rad(elev_geom_rad + radius_rad);
    let bot = (elev_geom_rad - radius_rad) + atmospheric_refraction_rad(elev_geom_rad - radius_rad);
    let flatten = ((top - bot) / (2.0 * radius_rad)).clamp(0.62, 1.0);
    (apparent, flatten)
}

fn rad_norm(deg: f64) -> f64 {
    (deg.rem_euclid(360.0)) * RAD_PER_DEG
}

/// Nutação em longitude `Δψ` e obliquidade `Δε` + obliquidade média `ε0` (radianos).
fn nutation_and_obliquity(t: f64) -> (f64, f64, f64) {
    let d_s = rad_norm(297.850_36 + 445_267.111_480 * t - 0.001_914_2 * t * t + t.powi(3) / 189_474.0);
    let m_s = rad_norm(357.527_72 + 35_999.050_340 * t - 0.000_160_3 * t * t - t.powi(3) / 300_000.0);
    let mp_s = rad_norm(134.962_98 + 477_198.867_398 * t + 0.008_697_2 * t * t + t.powi(3) / 56_250.0);
    let f_s = rad_norm(93.271_91 + 483_202.017_538 * t - 0.003_682_5 * t * t + t.powi(3) / 327_270.0);
    let omega = rad_norm(125.044_52 - 1934.136_261 * t + 0.002_070_8 * t * t + t.powi(3) / 450_000.0);

    // Principais termos de nutação (em 0,0001 arcsec → radianos).
    let ls = rad_norm(280.4665 + 36_000.7698 * t);
    let lp = rad_norm(218.3165 + 481_267.8813 * t);
    let dpsi_as = (-17.1996 - 0.017_42 * t) * omega.sin()
        + (-1.3187 - 0.000_16 * t) * (2.0 * ls).sin()
        + (-0.2274) * (2.0 * lp).sin()
        + 0.2062 * (2.0 * omega).sin()
        + 0.1426 * m_s.sin()
        + 0.0712 * mp_s.sin()
        - 0.0517 * (2.0 * ls + m_s).sin()
        - 0.0386 * (2.0 * lp - omega).sin()
        - 0.0301 * (2.0 * lp + mp_s).sin()
        + 0.0217 * (2.0 * ls - m_s).sin()
        - 0.0158 * (2.0 * lp - 2.0 * ls + mp_s).sin()
        + 0.0129 * (2.0 * ls - omega).sin()
        + 0.0123 * (2.0 * lp - mp_s).sin();
    let deps_as = (9.2025 + 0.000_89 * t) * omega.cos()
        + (0.5736 - 0.000_31 * t) * (2.0 * ls).cos()
        + 0.0977 * (2.0 * lp).cos()
        - 0.0895 * (2.0 * omega).cos()
        + 0.0224 * (2.0 * ls + m_s).cos()
        + 0.0200 * (2.0 * lp - omega).cos()
        + 0.0129 * (2.0 * lp + mp_s).cos()
        - 0.0095 * (2.0 * ls - m_s).cos()
        - 0.0070 * (2.0 * ls - omega).cos();
    let _unused = d_s + f_s;

    let eps0_as = 84_381.448 - 46.8150 * t - 0.000_59 * t * t + 0.001_813 * t.powi(3);
    (dpsi_as * RAD_PER_ARCSEC, deps_as * RAD_PER_ARCSEC, eps0_as * RAD_PER_ARCSEC)
}

/// Tabela dos 60 termos periódicos da série lunar clássica para longitude (1e-6°) e distância (0,001 km).
/// Colunas: `(D, M, M', F, Σl [1e-6°], Σr [0,001 km])`.
const MOON_LR_TERMS: [(i8, i8, i8, i8, i32, i32); 60] = [
    (0, 0, 1, 0, 6_288_774, -20_905_355),
    (2, 0, -1, 0, 1_274_027, -3_699_111),
    (2, 0, 0, 0, 658_314, -2_955_968),
    (0, 0, 2, 0, 213_618, -569_925),
    (0, 1, 0, 0, -185_116, 48_888),
    (0, 0, 0, 2, -114_332, -3_149),
    (2, 0, -2, 0, 58_793, 246_158),
    (2, -1, -1, 0, 57_066, -152_138),
    (2, 0, 1, 0, 53_322, -170_733),
    (2, -1, 0, 0, 45_758, -204_586),
    (0, 1, -1, 0, -40_923, -129_620),
    (1, 0, 0, 0, -34_720, 108_743),
    (0, 1, 1, 0, -30_383, 104_755),
    (2, 0, 0, -2, 15_327, 10_321),
    (0, 0, 1, 2, -12_528, 0),
    (0, 0, 1, -2, 10_980, 79_661),
    (4, 0, -1, 0, 10_675, -34_782),
    (0, 0, 3, 0, 10_034, -23_210),
    (4, 0, -2, 0, 8_548, -21_636),
    (2, 1, -1, 0, -7_888, 24_208),
    (2, 1, 0, 0, -6_766, 30_824),
    (1, 0, -1, 0, -5_163, -8_379),
    (1, 1, 0, 0, 4_987, -16_675),
    (2, -1, 1, 0, 4_036, -12_831),
    (2, 0, 2, 0, 3_994, -10_445),
    (4, 0, 0, 0, 3_861, -11_650),
    (2, 0, -3, 0, 3_665, 14_403),
    (0, 1, -2, 0, -2_689, -7_003),
    (2, 0, -1, 2, -2_602, 0),
    (2, -1, -2, 0, 2_390, 10_056),
    (1, 0, 1, 0, -2_348, 6_322),
    (2, -2, 0, 0, 2_236, -9_884),
    (0, 1, 2, 0, -2_120, 5_751),
    (0, 2, 0, 0, -2_069, 0),
    (2, -2, -1, 0, 2_048, -4_950),
    (2, 0, 1, -2, -1_773, 4_130),
    (2, 0, 0, 2, -1_595, 0),
    (4, -1, -1, 0, 1_215, -3_958),
    (0, 0, 2, 2, -1_110, 0),
    (3, 0, -1, 0, -892, 3_258),
    (2, 1, 1, 0, -810, 2_616),
    (4, -1, -2, 0, 759, -1_897),
    (0, 2, -1, 0, -713, -2_117),
    (2, 2, -1, 0, -700, 2_354),
    (2, 1, -2, 0, 691, 0),
    (2, -1, 0, -2, 596, 0),
    (4, 0, 1, 0, 549, -1_423),
    (0, 0, 4, 0, 537, -1_117),
    (4, -1, 0, 0, 520, -1_571),
    (1, 0, -2, 0, -487, -1_739),
    (2, 1, 0, -2, -399, 0),
    (0, 0, 2, -2, -381, -4_421),
    (1, 1, 1, 0, 351, 0),
    (3, 0, -2, 0, -340, 0),
    (4, 0, -3, 0, 330, 0),
    (2, -1, 2, 0, 327, 0),
    (0, 2, 1, 0, -323, 1_165),
    (1, 1, -1, 0, 299, 0),
    (2, 0, 3, 0, 294, 0),
    (2, 0, -1, -2, 0, 8_752),
];

/// Tabela dos 60 termos periódicos da série lunar clássica para latitude `Σb` (1e-6°).
/// Colunas: `(D, M, M', F, Σb [1e-6°])`.
const MOON_B_TERMS: [(i8, i8, i8, i8, i32); 60] = [
    (0, 0, 0, 1, 5_128_122),
    (0, 0, 1, 1, 280_602),
    (0, 0, 1, -1, 277_693),
    (2, 0, 0, -1, 173_237),
    (2, 0, -1, 1, 55_413),
    (2, 0, -1, -1, 46_271),
    (2, 0, 0, 1, 32_573),
    (0, 0, 2, 1, 17_198),
    (2, 0, 1, -1, 9_266),
    (0, 0, 2, -1, 8_822),
    (2, -1, 0, -1, 8_216),
    (2, 0, -2, -1, 4_324),
    (2, 0, 1, 1, 4_200),
    (2, 1, 0, -1, -3_359),
    (2, -1, -1, 1, 2_463),
    (2, -1, 0, 1, 2_211),
    (2, -1, -1, -1, 2_065),
    (0, 1, -1, -1, -1_870),
    (4, 0, -1, -1, 1_828),
    (0, 1, 0, 1, -1_794),
    (0, 0, 0, 3, -1_749),
    (0, 1, -1, 1, -1_565),
    (1, 0, 0, 1, -1_491),
    (0, 1, 1, 1, -1_475),
    (0, 1, 1, -1, -1_410),
    (0, 1, 0, -1, -1_344),
    (1, 0, 0, -1, -1_335),
    (0, 0, 3, 1, 1_107),
    (4, 0, 0, -1, 1_021),
    (4, 0, -1, 1, 833),
    (0, 0, 1, -3, 777),
    (4, 0, -2, 1, 671),
    (2, 0, 0, -3, 607),
    (2, 0, 2, -1, 596),
    (2, -1, 1, -1, 491),
    (2, 0, -2, 1, -451),
    (0, 0, 3, -1, 439),
    (2, 0, 2, 1, 422),
    (2, 0, -3, -1, 421),
    (2, 1, -1, 1, -366),
    (2, 1, 0, 1, -351),
    (4, 0, 0, 1, 331),
    (2, -1, 1, 1, 315),
    (2, -2, 0, -1, 302),
    (0, 0, 1, 3, -283),
    (2, 1, 1, -1, -229),
    (1, 1, 0, -1, 223),
    (1, 1, 0, 1, 223),
    (0, 1, -2, -1, -220),
    (2, 1, -1, -1, -220),
    (1, 0, 1, 1, -185),
    (2, -1, -2, -1, 181),
    (0, 1, 2, 1, -177),
    (4, 0, -2, -1, 176),
    (4, -1, -1, -1, 166),
    (1, 0, 1, -1, -164),
    (4, 0, 1, -1, 132),
    (1, 0, -1, -1, -119),
    (4, -1, 0, -1, 115),
    (2, -2, 0, 1, 107),
];

fn moon_ecliptic_and_distance(t: f64) -> (f64, f64, f64, f64) {
    let lp_deg = (218.316_447_7 + 481_267.881_234_21 * t - 0.001_578_6 * t * t + t.powi(3) / 538_841.0 - t.powi(4) / 65_194_000.0).rem_euclid(360.0);
    let d_deg = (297.850_192_1 + 445_267.111_403_4 * t - 0.001_881_9 * t * t + t.powi(3) / 545_868.0 - t.powi(4) / 113_065_000.0).rem_euclid(360.0);
    let m_deg = (357.529_109_2 + 35_999.050_290_9 * t - 0.000_153_6 * t * t + t.powi(3) / 24_490_000.0).rem_euclid(360.0);
    let mp_deg = (134.963_396_4 + 477_198.867_505_5 * t + 0.008_741_4 * t * t + t.powi(3) / 69_699.0 - t.powi(4) / 14_712_000.0).rem_euclid(360.0);
    let f_deg = (93.272_095_0 + 483_202.017_523_3 * t - 0.003_653_9 * t * t - t.powi(3) / 3_526_000.0 + t.powi(4) / 863_310_000.0).rem_euclid(360.0);

    let a1 = rad_norm(119.75 + 131.849 * t);
    let a2 = rad_norm(53.09 + 479_264.290 * t);
    let a3 = rad_norm(313.45 + 481_266.484 * t);

    let d = d_deg * RAD_PER_DEG;
    let m = m_deg * RAD_PER_DEG;
    let mp = mp_deg * RAD_PER_DEG;
    let f = f_deg * RAD_PER_DEG;
    let lp = lp_deg * RAD_PER_DEG;

    let e = 1.0 - 0.002_516 * t - 0.000_007_4 * t * t;
    let e2 = e * e;

    let mut sum_l = 0.0_f64;
    let mut sum_r = 0.0_f64;
    for &(kd, km, kmp, kf, cl, cr) in &MOON_LR_TERMS {
        let arg = f64::from(kd) * d + f64::from(km) * m + f64::from(kmp) * mp + f64::from(kf) * f;
        let em = match km.abs() {
            1 => e,
            2 => e2,
            _ => 1.0,
        };
        if cl != 0 {
            sum_l += f64::from(cl) * em * arg.sin();
        }
        if cr != 0 {
            sum_r += f64::from(cr) * em * arg.cos();
        }
    }
    sum_l += 3958.0 * a1.sin() + 1962.0 * (lp - f).sin() + 318.0 * a2.sin();

    let mut sum_b = 0.0_f64;
    for &(kd, km, kmp, kf, cb) in &MOON_B_TERMS {
        let arg = f64::from(kd) * d + f64::from(km) * m + f64::from(kmp) * mp + f64::from(kf) * f;
        let em = match km.abs() {
            1 => e,
            2 => e2,
            _ => 1.0,
        };
        sum_b += f64::from(cb) * em * arg.sin();
    }
    sum_b += -2235.0 * lp.sin() + 382.0 * a3.sin() + 175.0 * (a1 - f).sin() + 175.0 * (a1 + f).sin() + 127.0 * (lp - mp).sin() - 115.0 * (lp + mp).sin();

    let lon_deg = (lp_deg + sum_l * 1e-6).rem_euclid(360.0);
    let lat_deg = sum_b * 1e-6;
    let dist_km = 385_000.56 + sum_r * 1e-3;
    (lon_deg * RAD_PER_DEG, lat_deg * RAD_PER_DEG, dist_km, d_deg)
}

fn sun_ecliptic_and_distance(t: f64, moon_d_deg: f64, dpsi: f64) -> (f64, f64) {
    let l0 = 280.466_456_7 + 36_000.769_827_79 * t + 0.000_303_202_8 * t * t + t.powi(3) / 49_931_000.0;
    let m_deg = (357.529_109_2 + 35_999.050_290_9 * t - 0.000_153_6 * t * t + t.powi(3) / 24_490_000.0).rem_euclid(360.0);
    let m = m_deg * RAD_PER_DEG;
    let e = 0.016_708_634 - 0.000_042_037 * t - 0.000_000_126_7 * t * t;
    let c = (1.914_602 - 0.004_817 * t - 0.000_014 * t * t) * m.sin()
        + (0.019_993 - 0.000_101 * t) * (2.0 * m).sin()
        + 0.000_289 * (3.0 * m).sin();
    let true_lon_deg = l0 + c;
    let nu = (m_deg + c) * RAD_PER_DEG;
    let mut dist_au = (1.000_001_018 * (1.0 - e * e)) / (1.0 + e * nu.cos());

    // Correção do baricentro Terra–Lua na direção ao Sol (a Terra gira em torno do baricentro oposta à Lua).
    let d_moon = moon_d_deg * RAD_PER_DEG;
    let emb_deg = (6.45 * d_moon.sin()) / 3600.0;
    dist_au += -0.000_031_2 * d_moon.cos();

    let ab_rad = (-20.4898 / dist_au) * RAD_PER_ARCSEC;
    let app_lon_rad = ((true_lon_deg + emb_deg) * RAD_PER_DEG + dpsi + ab_rad).rem_euclid(TAU);
    (app_lon_rad, dist_au)
}

fn ecliptic_to_equatorial(lon_rad: f64, lat_rad: f64, eps_rad: f64) -> [f64; 3] {
    let (sl, cl) = lon_rad.sin_cos();
    let (sb, cb) = lat_rad.sin_cos();
    let (se, ce) = eps_rad.sin_cos();
    let x = cb * cl;
    let y = cb * sl * ce - sb * se;
    let z = cb * sl * se + sb * ce;
    [x, y, z]
}

fn eq_vec_to_ra_dec(v: [f64; 3]) -> (f64, f64) {
    let r = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-18);
    let ra = v[1].atan2(v[0]).rem_euclid(TAU);
    let dec = (v[2] / r).clamp(-1.0, 1.0).asin();
    (ra, dec)
}

fn ra_dec_to_eq_vec(ra_rad: f64, dec_rad: f64) -> [f64; 3] {
    let (sd, cd) = dec_rad.sin_cos();
    let (sr, cr) = ra_rad.sin_cos();
    [cd * cr, cd * sr, sd]
}

fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn len3(v: [f64; 3]) -> f64 {
    dot3(v, v).sqrt()
}

fn norm3(v: [f64; 3]) -> [f64; 3] {
    let l = len3(v).max(1e-18);
    [v[0] / l, v[1] / l, v[2] / l]
}

fn eq_to_enu(v_eq: [f64; 3], east_eq: [f64; 3], north_eq: [f64; 3], up_eq: [f64; 3]) -> [f64; 3] {
    [dot3(v_eq, east_eq), dot3(v_eq, north_eq), dot3(v_eq, up_eq)]
}

fn enu_to_world(enu: [f64; 3], north_offset_rad: f64) -> [f32; 3] {
    let (sn, cn) = north_offset_rad.sin_cos();
    let wx = enu[0] * cn - enu[1] * sn;
    let wy = enu[0] * sn + enu[1] * cn;
    let wz = enu[2];
    let n = norm3([wx, wy, wz]);
    [n[0] as f32, n[1] as f32, n[2] as f32]
}

fn enu_with_apparent_elevation(enu: [f64; 3], apparent_elev_rad: f64) -> [f64; 3] {
    let horiz = (enu[0] * enu[0] + enu[1] * enu[1]).sqrt();
    let (sa, ca) = apparent_elev_rad.sin_cos();
    if horiz > 1e-12 {
        [enu[0] / horiz * ca, enu[1] / horiz * ca, sa]
    } else {
        [0.0, 0.0, sa]
    }
}

/// Curva fotométrica real da Lua: queda rápida perto de 0° (pico de oposição) e quase exponencial com o ângulo de fase.
/// Devolve `1,0` em lua cheia (`phase_angle = 0`) e `~0,085` em quarto (`phase_angle = 90°`).
#[must_use]
pub fn lunar_phase_brightness(phase_angle_rad: f64) -> f64 {
    let a = phase_angle_rad.abs().to_degrees().clamp(0.0, 180.0);
    // Lei fotométrica observacional padrão de regolito lunar + pico suave de oposição abaixo de ~10°.
    let base_mag = 0.026 * a + 4.0e-9 * a.powi(4);
    let opposition_boost = 0.28 * (-a / 6.5).exp();
    let full_norm = 0.28_f64;
    let delta_mag = base_mag + (full_norm - opposition_boost);
    let raw = 10.0_f64.powf(-0.4 * delta_mag);
    let edge_fade = (1.0 - ((a - 155.0) / 25.0).clamp(0.0, 1.0)).powi(2);
    (raw * edge_fade).clamp(0.0, 1.0)
}

/// Fração de área coberta de um disco de raio `r_sun` por outro de raio `r_moon` à distância angular `sep`.
#[must_use]
pub fn circle_overlap_fraction(r_sun: f64, r_moon: f64, sep: f64) -> f64 {
    if r_sun <= 0.0 || r_moon <= 0.0 {
        return 0.0;
    }
    if sep >= r_sun + r_moon {
        return 0.0;
    }
    if sep <= (r_moon - r_sun).abs() {
        return if r_moon >= r_sun {
            1.0
        } else {
            (r_moon / r_sun).powi(2)
        };
    }
    let s2 = sep * sep;
    let rs2 = r_sun * r_sun;
    let rm2 = r_moon * r_moon;
    let a1 = ((s2 + rs2 - rm2) / (2.0 * sep * r_sun)).clamp(-1.0, 1.0).acos();
    let a2 = ((s2 + rm2 - rs2) / (2.0 * sep * r_moon)).clamp(-1.0, 1.0).acos();
    let k = (-sep + r_sun + r_moon) * (sep + r_sun - r_moon) * (sep - r_sun + r_moon) * (sep + r_sun + r_moon);
    let area = rs2 * a1 + rm2 * a2 - 0.5 * k.max(0.0).sqrt();
    (area / (PI * rs2)).clamp(0.0, 1.0)
}

impl CelestialState {
    /// Calcula estado solar, lunar e de eclipses a partir da posição geográfica e data/hora civil.
    #[must_use]
    pub fn compute(latitude_deg: f64, longitude_deg: f64, date: &str, local_hour: f64, time_zone: f64, true_north_offset_deg: f64) -> Self {
        let jd_utc = civil_to_jd_utc(date, local_hour, time_zone).unwrap_or(2_461_119.5);
        Self::compute_at_jd_utc(latitude_deg, longitude_deg, jd_utc, true_north_offset_deg)
    }

    /// Calcula o estado celeste a partir de `settings.atmosphere`.
    #[must_use]
    pub fn from_settings(settings: &RenderSettings) -> Self {
        let a = &settings.atmosphere;
        Self::compute(
            a.latitude,
            a.longitude,
            &a.date,
            a.time_of_day,
            f64::from(a.time_zone),
            a.true_north_offset,
        )
    }

    /// Calcula diretamente a partir de um Dia Juliano UTC (para buscas temporais em eclipses e fases).
    #[must_use]
    pub fn compute_at_jd_utc(latitude_deg: f64, longitude_deg: f64, jd_utc: f64, true_north_offset_deg: f64) -> Self {
        let dt_s = delta_t_seconds(jd_to_decimal_year(jd_utc));
        let jd_tt = jd_utc + dt_s / 86_400.0;
        let t_tt = (jd_tt - 2_451_545.0) / 36_525.0;
        let t_ut = (jd_utc - 2_451_545.0) / 36_525.0;

        let (dpsi, deps, eps0) = nutation_and_obliquity(t_tt);
        let eps = eps0 + deps;
        let (moon_lon, moon_lat, moon_dist_km, moon_d_deg) = moon_ecliptic_and_distance(t_tt);
        let moon_lon_app = (moon_lon + dpsi).rem_euclid(TAU);
        let (sun_lon_app, sun_dist_au) = sun_ecliptic_and_distance(t_tt, moon_d_deg, dpsi);

        let sun_u_geo = ecliptic_to_equatorial(sun_lon_app, 0.0, eps);
        let moon_u_geo = ecliptic_to_equatorial(moon_lon_app, moon_lat, eps);
        let (sun_ra_geo, sun_dec_geo) = eq_vec_to_ra_dec(sun_u_geo);

        let gmst_deg = (280.460_618_37
            + 360.985_647_366_29 * (jd_utc - 2_451_545.0)
            + 0.000_387_933 * t_ut * t_ut
            - t_ut.powi(3) / 38_710_000.0)
            .rem_euclid(360.0);
        let gast_rad = gmst_deg * RAD_PER_DEG + dpsi * eps.cos();
        let lst_rad = (gast_rad + longitude_deg * RAD_PER_DEG).rem_euclid(TAU);

        let lat_rad = latitude_deg.to_radians();
        let b_over_a = 1.0 - EARTH_FLATTENING;
        let u_geod = (b_over_a * lat_rad.tan()).atan();
        let (slst, clst) = lst_rad.sin_cos();
        let r_obs_km = [
            EARTH_EQ_RADIUS_KM * u_geod.cos() * clst,
            EARTH_EQ_RADIUS_KM * u_geod.cos() * slst,
            EARTH_EQ_RADIUS_KM * b_over_a * u_geod.sin(),
        ];

        let (slat, clat) = lat_rad.sin_cos();
        let east_eq = [-slst, clst, 0.0];
        let north_eq = [-slat * clst, -slat * slst, clat];
        let up_eq = [clat * clst, clat * slst, slat];

        let sun_dist_km = sun_dist_au * AU_KM;
        let sun_vec_topo_km = sub([sun_u_geo[0] * sun_dist_km, sun_u_geo[1] * sun_dist_km, sun_u_geo[2] * sun_dist_km], r_obs_km);
        let sun_topo_km = len3(sun_vec_topo_km);
        let sun_u_topo = norm3(sun_vec_topo_km);
        let sun_enu_geom = eq_to_enu(sun_u_topo, east_eq, north_eq, up_eq);
        let sun_az = sun_enu_geom[0].atan2(sun_enu_geom[1]).rem_euclid(TAU);
        let sun_elev_geom = sun_enu_geom[2].clamp(-1.0, 1.0).asin();
        let sun_ang_rad = (SUN_RADIUS_KM / sun_topo_km).asin();
        let (sun_elev_app, sun_flatten) = refract_elevation_and_flatten(sun_elev_geom, sun_ang_rad);

        let north_off_rad = true_north_offset_deg.to_radians();
        let sun_enu_app = enu_with_apparent_elevation(sun_enu_geom, sun_elev_app);
        let sun_dir_world = enu_to_world(sun_enu_app, north_off_rad);

        let moon_vec_topo_km = sub([moon_u_geo[0] * moon_dist_km, moon_u_geo[1] * moon_dist_km, moon_u_geo[2] * moon_dist_km], r_obs_km);
        let moon_topo_km = len3(moon_vec_topo_km);
        let moon_u_topo = norm3(moon_vec_topo_km);
        let (moon_ra_topo, moon_dec_topo) = eq_vec_to_ra_dec(moon_u_topo);
        let moon_enu_geom = eq_to_enu(moon_u_topo, east_eq, north_eq, up_eq);
        let moon_az = moon_enu_geom[0].atan2(moon_enu_geom[1]).rem_euclid(TAU);
        let moon_elev_geom = moon_enu_geom[2].clamp(-1.0, 1.0).asin();
        let moon_ang_rad = (MOON_RADIUS_KM / moon_topo_km).asin();
        let (moon_elev_app, moon_flatten) = refract_elevation_and_flatten(moon_elev_geom, moon_ang_rad);
        let moon_enu_app = enu_with_apparent_elevation(moon_enu_geom, moon_elev_app);
        let moon_dir_world = enu_to_world(moon_enu_app, north_off_rad);

        let pole_eq = ra_dec_to_eq_vec(MOON_POLE_RA_DEG * RAD_PER_DEG, MOON_POLE_DEC_DEG * RAD_PER_DEG);
        let pole_world = enu_to_world(eq_to_enu(pole_eq, east_eq, north_eq, up_eq), north_off_rad);
        let md = [f64::from(moon_dir_world[0]), f64::from(moon_dir_world[1]), f64::from(moon_dir_world[2])];
        let pw = [f64::from(pole_world[0]), f64::from(pole_world[1]), f64::from(pole_world[2])];
        let up_proj = sub(pw, [md[0] * dot3(pw, md), md[1] * dot3(pw, md), md[2] * dot3(pw, md)]);
        let up_m = if len3(up_proj) > 1e-6 {
            norm3(up_proj)
        } else {
            let z = [0.0, 0.0, 1.0];
            norm3(sub(z, [md[0] * dot3(z, md), md[1] * dot3(z, md), md[2] * dot3(z, md)]))
        };
        let right_m = norm3(cross3(md, up_m));

        let psi = dot3(sun_u_topo, moon_u_topo).clamp(-1.0, 1.0).acos();
        let phase_angle_rad = if sun_topo_km * psi.cos() > moon_topo_km {
            PI - (sun_topo_km * psi.sin()).atan2(sun_topo_km * psi.cos() - moon_topo_km)
        } else {
            (sun_topo_km * psi.sin()).atan2((moon_topo_km - sun_topo_km * psi.cos()).abs().max(1e-6))
        };
        let illuminated_fraction = 0.5 * (1.0 + phase_angle_rad.cos());
        let (s_ra_topo, s_dec_topo) = eq_vec_to_ra_dec(sun_u_topo);
        let d_ra = s_ra_topo - moon_ra_topo;
        let bright_limb_pa_rad = (s_dec_topo.cos() * d_ra.sin())
            .atan2(moon_dec_topo.cos() * s_dec_topo.sin() - moon_dec_topo.sin() * s_dec_topo.cos() * d_ra.cos())
            .rem_euclid(TAU);
        let age_days = ((moon_lon_app - sun_lon_app).rem_euclid(TAU) / TAU) * SYNODIC_MONTH_DAYS;
        let phase_brightness_factor = lunar_phase_brightness(phase_angle_rad);

        let solar_separation_rad = dot3(sun_enu_app, moon_enu_app).clamp(-1.0, 1.0).acos();
        let solar_obscuration = circle_overlap_fraction(sun_ang_rad, moon_ang_rad, solar_separation_rad);

        let anti_sun_eq = [-sun_u_geo[0], -sun_u_geo[1], -sun_u_geo[2]];
        let lunar_shadow_sep = dot3(moon_u_geo, anti_sun_eq).clamp(-1.0, 1.0).acos();
        // Ancora o eixo da sombra terrestre no mesmo referencial aparente (paralaxe + refração) do disco lunar,
        // já que paralaxe do observador e refração deslocam igualmente a Lua e a sombra projetada sobre ela.
        let up_geo_proj = sub(pole_eq, [moon_u_geo[0] * dot3(pole_eq, moon_u_geo), moon_u_geo[1] * dot3(pole_eq, moon_u_geo), moon_u_geo[2] * dot3(pole_eq, moon_u_geo)]);
        let up_geo = if len3(up_geo_proj) > 1e-6 { norm3(up_geo_proj) } else { [0.0, 0.0, 1.0] };
        let enu_up_geo = eq_to_enu(up_geo, east_eq, north_eq, up_eq);
        let up_geo_world = enu_to_world(enu_up_geo, north_off_rad);
        let mg_enu = eq_to_enu(moon_u_geo, east_eq, north_eq, up_eq);
        let mg_world = enu_to_world(mg_enu, north_off_rad);
        let anti_world = enu_to_world(eq_to_enu(anti_sun_eq, east_eq, north_eq, up_eq), north_off_rad);
        let mg_w = [f64::from(mg_world[0]), f64::from(mg_world[1]), f64::from(mg_world[2])];
        let ug_w = [f64::from(up_geo_world[0]), f64::from(up_geo_world[1]), f64::from(up_geo_world[2])];
        let rg_w = norm3(cross3(mg_w, ug_w));
        let aw = [f64::from(anti_world[0]), f64::from(anti_world[1]), f64::from(anti_world[2])];
        let dx_shadow = dot3(aw, rg_w);
        let dy_shadow = dot3(aw, ug_w);
        let dz_shadow = dot3(aw, mg_w);
        let earth_shadow_dir_world = {
            let v = [
                md[0] * dz_shadow + right_m[0] * dx_shadow + up_m[0] * dy_shadow,
                md[1] * dz_shadow + right_m[1] * dx_shadow + up_m[1] * dy_shadow,
                md[2] * dz_shadow + right_m[2] * dx_shadow + up_m[2] * dy_shadow,
            ];
            let vn = norm3(v);
            [vn[0] as f32, vn[1] as f32, vn[2] as f32]
        };
        let pi_sun = (EARTH_EQ_RADIUS_KM / sun_dist_km).asin();
        let pi_moon = (EARTH_EQ_RADIUS_KM / moon_dist_km).asin();
        let s_sun = (SUN_RADIUS_KM / sun_dist_km).asin();
        // Achatamento médio terrestre (0,99834) + camada opaca atmosférica (~1,2 %) nos cones de sombra.
        let earth_shadow_pi = 1.012 * pi_moon;
        let umbra_rad = (earth_shadow_pi + pi_sun - s_sun).max(0.0);
        let penumbra_rad = (earth_shadow_pi + pi_sun + s_sun).max(0.0);
        let s_moon_geo = (MOON_RADIUS_KM / moon_dist_km).asin();
        let u_mag = (umbra_rad + s_moon_geo - lunar_shadow_sep) / (2.0 * s_moon_geo);
        let p_mag = (penumbra_rad + s_moon_geo - lunar_shadow_sep) / (2.0 * s_moon_geo);
        let lunar_eclipse_dimming = if p_mag <= 0.0 {
            1.0
        } else if u_mag <= 0.0 {
            let p_k = p_mag.clamp(0.0, 1.0);
            1.0 - 0.65 * p_k * p_k
        } else {
            let u_k = u_mag.clamp(0.0, 1.0);
            ((1.0 - u_k) * 0.35 + u_k * 0.000_25).max(0.000_20)
        };

        let sin_h = moon_elev_app.sin().max(0.01);
        let airmass = if moon_elev_app > 0.0 {
            (1.0 / (sin_h + 0.025 * (-11.0 * sin_h).exp())).min(38.0)
        } else {
            40.0
        };
        let atm_trans = if moon_elev_app > -0.02 {
            let horiz_fade = ((moon_elev_app.to_degrees() + 1.1) / 1.4).clamp(0.0, 1.0);
            (-0.18 * airmass).exp() * horiz_fade
        } else {
            0.0
        };
        let dist_scale = (MOON_MEAN_DIST_KM / moon_topo_km).powi(2) / (sun_dist_au * sun_dist_au);
        let illuminance_lux = MOON_FULL_TOA_LUX * phase_brightness_factor * dist_scale * atm_trans * lunar_eclipse_dimming;

        Self {
            jd_utc,
            jd_tt,
            sun: SolarState {
                distance_au: sun_dist_au,
                angular_radius_rad: sun_ang_rad,
                ecliptic_lon_rad: sun_lon_app,
                ra_rad: sun_ra_geo,
                dec_rad: sun_dec_geo,
                azimuth_rad: sun_az,
                elevation_geom_rad: sun_elev_geom,
                elevation_apparent_rad: sun_elev_app,
                disk_flatten: sun_flatten,
                dir_world: sun_dir_world,
            },
            moon: LunarState {
                ecliptic_lon_rad: moon_lon_app,
                ecliptic_lat_rad: moon_lat,
                distance_km: moon_dist_km,
                topo_distance_km: moon_topo_km,
                angular_radius_rad: moon_ang_rad,
                ra_topo_rad: moon_ra_topo,
                dec_topo_rad: moon_dec_topo,
                azimuth_rad: moon_az,
                elevation_geom_rad: moon_elev_geom,
                elevation_apparent_rad: moon_elev_app,
                disk_flatten: moon_flatten,
                phase_angle_rad,
                illuminated_fraction,
                bright_limb_pa_rad,
                age_days,
                phase_brightness_factor,
                illuminance_lux,
                dir_world: moon_dir_world,
                right_world: [right_m[0] as f32, right_m[1] as f32, right_m[2] as f32],
                up_world: [up_m[0] as f32, up_m[1] as f32, up_m[2] as f32],
            },
            eclipse: EclipseState {
                solar_separation_rad,
                solar_obscuration,
                earth_shadow_dir_world,
                umbra_radius_rad: umbra_rad,
                penumbra_radius_rad: penumbra_rad,
                lunar_shadow_separation_rad: lunar_shadow_sep,
                lunar_umbral_magnitude: u_mag,
                lunar_penumbral_magnitude: p_mag,
                lunar_eclipse_dimming,
            },
        }
    }
}
