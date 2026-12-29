//! Posição do sol e fatores dia/noite do render. Mesmo modelo do painel (`sunPosition.ts`, NOAA/Meeus simplificado,
//! sem equação do tempo): o que o painel mostra (elevação, nascer, pôr) é o que o render desenha.

use render_core::settings::RenderSettings;

/// Posição aparente do sol em radianos.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SolarPosition {
    /// Elevação sobre o horizonte; negativa = sol abaixo do horizonte.
    pub elevation: f32,
    /// Azimute a partir do norte, no sentido horário (90° = leste).
    pub azimuth: f32,
}

/// Dia do ano (1–366) de uma data `AAAA-MM-DD`; `None` quando o texto não é uma data.
#[must_use]
pub fn day_of_year(date: &str) -> Option<u32> {
    let mut parts = date.trim().split('-');
    let year: u32 = parts.next()?.parse().ok()?;
    let month: usize = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let before = [0u32, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    Some(before[month - 1] + day + u32::from(leap && month > 2))
}

fn is_leap_year(year: i64) -> bool {
    year.rem_euclid(4) == 0 && (year.rem_euclid(100) != 0 || year.rem_euclid(400) == 0)
}

/// Dias civis desde `1970-01-01` para uma data `AAAA-MM-DD` válida (com bissextos).
#[must_use]
pub fn civil_days_from_date(date: &str) -> Option<i64> {
    let mut parts = date.trim().split('-');
    let year_s = parts.next()?;
    let month_s = parts.next()?;
    let day_s = parts.next()?;
    if parts.next().is_some() || year_s.len() != 4 || month_s.len() != 2 || day_s.len() != 2 {
        return None;
    }
    let y: i64 = year_s.parse().ok()?;
    let m: u32 = month_s.parse().ok()?;
    let d: u32 = day_s.parse().ok()?;
    if !(1..=12).contains(&m) {
        return None;
    }
    let max_day = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(y) {
                29
            } else {
                28
            }
        }
        _ => return None,
    };
    if d < 1 || d > max_day {
        return None;
    }
    let y_adj = y - i64::from(m <= 2);
    let era = y_adj.div_euclid(400);
    let yoe = (y_adj - era * 400) as u64;
    let m_u64 = u64::from(m);
    let mp = if m > 2 { m_u64 - 3 } else { m_u64 + 9 };
    let doy = (153 * mp + 2) / 5 + u64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + doe as i64 - 719_468)
}

/// Formata um número de dias civis desde `1970-01-01` em `AAAA-MM-DD`.
#[must_use]
pub fn date_from_civil_days(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(m <= 2);
    format!("{year:04}-{m:02}-{d:02}")
}

/// Posição do sol para lugar (graus), data, hora local (0–24) e fuso (horas). Data inválida usa o equinócio.
#[must_use]
pub fn solar_position(latitude_deg: f64, longitude_deg: f64, date: &str, local_hour: f64, time_zone: f64) -> SolarPosition {
    let day = f64::from(day_of_year(date).unwrap_or(80));
    let gamma = std::f64::consts::TAU / 365.0 * (day - 1.0 + (local_hour - 12.0) / 24.0);
    // Declinação em radianos pelo ajuste de Fourier do NOAA.
    let declination = 0.006_918 - 0.399_912 * gamma.cos() + 0.070_257 * gamma.sin() - 0.006_758 * (2.0 * gamma).cos() + 0.000_907 * (2.0 * gamma).sin()
        - 0.002_697 * (3.0 * gamma).cos()
        + 0.001_48 * (3.0 * gamma).sin();
    let phi = latitude_deg.to_radians();
    // Hora solar média: hora local + (longitude − 15·fuso)/15.
    let solar_hour = local_hour + (longitude_deg - 15.0 * time_zone) / 15.0;
    let hour_angle = ((solar_hour - 12.0) * 15.0).to_radians();
    let sin_elevation = phi.sin() * declination.sin() + phi.cos() * declination.cos() * hour_angle.cos();
    let elevation = sin_elevation.clamp(-1.0, 1.0).asin();
    let east = -declination.cos() * hour_angle.sin();
    let north = declination.sin() * phi.cos() - declination.cos() * phi.sin() * hour_angle.cos();
    let azimuth = east.atan2(north).rem_euclid(std::f64::consts::TAU);
    SolarPosition {
        elevation: elevation as f32,
        azimuth: azimuth as f32,
    }
}

/// Posição do sol dos settings do projeto.
#[must_use]
pub fn from_settings(settings: &RenderSettings) -> SolarPosition {
    let a = &settings.atmosphere;
    solar_position(a.latitude, a.longitude, &a.date, a.time_of_day, f64::from(a.time_zone))
}

/// Degrau suave 0→1 entre duas elevações em graus.
#[must_use]
pub fn ramp(elevation_rad: f32, from_deg: f32, to_deg: f32) -> f32 {
    let t = ((elevation_rad.to_degrees() - from_deg) / (to_deg - from_deg)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equinocio_ao_meio_dia_no_equador_fica_a_pino() {
        let sun = solar_position(0.0, 0.0, "2026-03-20", 12.0, 0.0);
        assert!(sun.elevation.to_degrees() > 89.0, "{sun:?}");
    }

    #[test]
    fn meia_noite_o_sol_esta_abaixo_do_horizonte_e_o_dia_acaba() {
        let sun = solar_position(-23.55, -46.63, "2026-03-20", 0.0, -3.0);
        assert!(sun.elevation.to_degrees() < -60.0, "{sun:?}");
        assert_eq!(ramp(sun.elevation, -0.8, 8.0), 0.0);
    }

    #[test]
    fn as_estacoes_mudam_a_altura_do_sol_ao_meio_dia() {
        // São Paulo: verão (dezembro) ≈ 90°, inverno (junho) ≈ 43°.
        let verao = solar_position(-23.55, -46.63, "2026-12-21", 12.0, -3.0).elevation.to_degrees();
        let inverno = solar_position(-23.55, -46.63, "2026-06-21", 12.0, -3.0).elevation.to_degrees();
        assert!((verao - 88.0).abs() < 3.0, "verão = {verao}");
        assert!((inverno - 43.0).abs() < 2.0, "inverno = {inverno}");
    }

    #[test]
    fn manha_o_sol_vem_do_leste_e_a_tarde_do_oeste() {
        let manha = solar_position(0.0, 0.0, "2026-03-20", 7.0, 0.0).azimuth.to_degrees();
        let tarde = solar_position(0.0, 0.0, "2026-03-20", 17.0, 0.0).azimuth.to_degrees();
        assert!((manha - 90.0).abs() < 3.0, "manhã = {manha}");
        assert!((tarde - 270.0).abs() < 3.0, "tarde = {tarde}");
    }

    #[test]
    fn dia_do_ano_considera_o_ano_bissexto() {
        assert_eq!(day_of_year("2026-03-20"), Some(79));
        assert_eq!(day_of_year("2024-03-01"), Some(61));
        assert_eq!(day_of_year("20/03/2026"), None);
    }

    #[test]
    fn dias_civis_ida_e_volta_e_bissexto() {
        let d0 = civil_days_from_date("2026-03-21").expect("data válida");
        let d1 = civil_days_from_date("2026-03-22").expect("data válida");
        assert_eq!(d1 - d0, 1);
        assert_eq!(date_from_civil_days(d0), "2026-03-21");
        assert_eq!(date_from_civil_days(d1), "2026-03-22");
        assert_eq!(civil_days_from_date("2026-02-29"), None);
        assert_eq!(civil_days_from_date("2024-02-29").map(date_from_civil_days), Some("2024-02-29".to_owned()));
        assert_eq!(civil_days_from_date("2027-01-01").unwrap() - civil_days_from_date("2026-12-31").unwrap(), 1);
        assert_eq!(civil_days_from_date("2026-12-15").unwrap() - civil_days_from_date("2026-01-15").unwrap(), 334);
    }
}
