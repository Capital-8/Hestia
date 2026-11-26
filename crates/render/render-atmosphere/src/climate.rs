//! Clima automático das nuvens (W28-N5): cobertura, variedade e cirros efetivos a partir da hora,
//! da data e da latitude.
//!
//! Função **pura** e determinística, sem relógio de parede, `HashMap` ou aleatoriedade: o mesmo
//! `(base, hora, data, latitude)` devolve sempre os mesmos três valores. Com
//! `atmosphere.clouds.auto = false` (padrão e ausente) devolve os valores manuais do painel **sem
//! arredondar** — o comportamento de hoje fica idêntico. Ligado, os valores manuais são a base que o
//! clima modula:
//!
//! - **manhã** (4–11 h, pico às 7 h): ar mais limpo e estratos baixos (cobertura um pouco menor e
//!   variedade puxada para o estrato);
//! - **tarde** (9–21 h, pico às 15 h): convecção cresce, com mais cúmulos; o efeito é maior nos
//!   trópicos (`cos(latitude)`) e no verão local (`sen(latitude)·cos(fase sazonal)`);
//! - **fim do dia** (depois das 15 h): a convecção se desfaz e a cobertura volta à base;
//! - **inverno local**: mais céu limpo/estratos, com o efeito reduzido perto do equador.
//!
//! A estação é ancorada no solstício de junho (dia 172, hemisfério norte no verão); o hemisfério sul
//! inverte pelo `sen(latitude)`. O ano médio de 365,25 dias absorve o ciclo bissexto, e a data inválida
//! cai no equinócio de março (as configurações válidas já são recusadas antes de chegar aqui).

use render_core::settings::RenderSettings;

/// Cobertura, variedade e cirros efetivos (todos em [0, 1]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EffectiveClouds {
    /// Cobertura efetiva: base manual + convecção − inverno − manhã.
    pub density: f32,
    /// Mistura de tipos efetiva: base manual + convecção − estrato da manhã − inverno.
    pub variety: f32,
    /// Cirros efetivos: base manual + verão local − manhã.
    pub cirrus: f32,
}

// fonte: W28-N5 — convecção diurna nula antes das 9 h e depois das 21 h, com pico às 15 h.
pub const CONVECTION_START_H: f32 = 9.0;
// fonte: W28-N5 — pico de convecção no meio da tarde.
pub const CONVECTION_PEAK_H: f32 = 15.0;
// fonte: W28-N5 — convecção se desfaz até o fim do dia.
pub const CONVECTION_END_H: f32 = 21.0;
// fonte: W28-N5 — estratos da manhã entre 4 h e 11 h, com pico às 7 h.
pub const STRATUS_START_H: f32 = 4.0;
// fonte: W28-N5 — pico dos estratos logo depois do nascer do sol.
pub const STRATUS_PEAK_H: f32 = 7.0;
// fonte: W28-N5 — estratos se dissipam até o meio da manhã.
pub const STRATUS_END_H: f32 = 11.0;
// fonte: W28-N5 — solstício de junho (dia 172 do ano) ancora a fase sazonal no hemisfério norte.
pub const SUMMER_SOLSTICE_DOY: f32 = 172.0;
// fonte: W28-N5 — ano tropical médio (365,25 dias) absorve o ciclo bissexto da data.
pub const TROPICAL_YEAR_DAYS: f32 = 365.25;
// fonte: W28-N5 — equinócio de março (dia 80) é o fallback de uma data inválida.
pub const EQUINOX_FALLBACK_DOY: f32 = 80.0;
// fonte: W28-N5 — peso dos trópicos na convecção: no equador o fator é 1, nos polos 0,6.
pub const AUTO_TROPICAL_WEIGHT: f32 = 0.4;
// fonte: W28-N5 — o verão local acrescenta até 15 % à convecção; o inverno reduz na mesma ordem.
pub const AUTO_SUMMER_WEIGHT: f32 = 0.15;
// fonte: W28-N5 — no inverno, os trópicos só perdem metade do efeito de céu limpo.
pub const AUTO_TROPICAL_HALF: f32 = 0.5;
// fonte: W28-N5 — convecção plena soma 0,22 à cobertura manual.
pub const AUTO_DENSITY_GROWTH: f32 = 0.22;
// fonte: W28-N5 — inverno local subtrai até 0,12 da cobertura (céu mais limpo).
pub const AUTO_DENSITY_WINTER: f32 = 0.12;
// fonte: W28-N5 — estratos da manhã deixam a cobertura 0,04 mais limpa que a base.
pub const AUTO_DENSITY_MORNING: f32 = 0.04;
// fonte: W28-N5 — convecção plena soma 0,15 à variedade (mais cúmulos).
pub const AUTO_VARIETY_GROWTH: f32 = 0.15;
// fonte: W28-N5 — estratos da manhã puxam a variedade 0,18 para o tipo estrato.
pub const AUTO_VARIETY_STRATUS: f32 = 0.18;
// fonte: W28-N5 — inverno local também desloca a variedade 0,05 para o estrato.
pub const AUTO_VARIETY_WINTER: f32 = 0.05;
// fonte: W28-N5 — verão local soma até 0,08 de cirros à base manual.
pub const AUTO_CIRRUS_SUMMER: f32 = 0.08;
// fonte: W28-N5 — estratos da manhã removem 0,04 dos cirros.
pub const AUTO_CIRRUS_MORNING: f32 = 0.04;

/// Valores efetivos do settings: manuais intactos com `auto = false`; clima ligado aplica a modulação.
#[must_use]
pub fn effective_clouds_for(settings: &RenderSettings) -> EffectiveClouds {
    let clouds = &settings.atmosphere.clouds;
    let base = EffectiveClouds {
        density: clouds.density as f32,
        variety: clouds.variety as f32,
        cirrus: clouds.cirrus as f32,
    };
    if !clouds.auto {
        return base;
    }
    effective_clouds(
        base.density,
        base.variety,
        base.cirrus,
        settings.atmosphere.time_of_day as f32,
        &settings.atmosphere.date,
        settings.atmosphere.latitude as f32,
    )
}

/// Regra pura do clima automático (ver o cabeçalho do módulo).
///
/// `hour` é a hora local do projeto (0…24), `date` é `YYYY-MM-DD` e `latitude_deg` está em graus.
/// O resultado é recortado em [0, 1] **depois** da modulação; a base manual nunca é alterada fora
/// do retorno.
#[must_use]
pub fn effective_clouds(base_density: f32, base_variety: f32, base_cirrus: f32, hour: f32, date: &str, latitude_deg: f32) -> EffectiveClouds {
    let convection = convection(hour);
    let stratus = morning_stratus(hour);
    let latitude = latitude_deg.to_radians();
    // Solstício de junho positivo no norte; `sen(latitude)` inverte no hemisfério sul.
    let summer = seasonal_cosine(date) * latitude.sin();
    let tropical = latitude.cos().max(0.0);
    let growth = convection * (1.0 - AUTO_TROPICAL_WEIGHT + AUTO_TROPICAL_WEIGHT * tropical) * (1.0 + AUTO_SUMMER_WEIGHT * summer);
    let winter = (-summer).max(0.0) * (1.0 - AUTO_TROPICAL_HALF * tropical);
    EffectiveClouds {
        density: (base_density + AUTO_DENSITY_GROWTH * growth - AUTO_DENSITY_WINTER * winter - AUTO_DENSITY_MORNING * stratus).clamp(0.0, 1.0),
        variety: (base_variety + AUTO_VARIETY_GROWTH * growth - AUTO_VARIETY_STRATUS * stratus - AUTO_VARIETY_WINTER * winter).clamp(0.0, 1.0),
        cirrus: (base_cirrus + AUTO_CIRRUS_SUMMER * summer.max(0.0) - AUTO_CIRRUS_MORNING * stratus).clamp(0.0, 1.0),
    }
}

/// Convecção diurna: 0 antes das 9 h e depois das 21 h, 1 no pico das 15 h (triângulo).
fn convection(hour: f32) -> f32 {
    if !(CONVECTION_START_H..CONVECTION_END_H).contains(&hour) {
        0.0
    } else if hour < CONVECTION_PEAK_H {
        ramp(CONVECTION_START_H, CONVECTION_PEAK_H, hour)
    } else {
        1.0 - ramp(CONVECTION_PEAK_H, CONVECTION_END_H, hour)
    }
}

/// Estratos da manhã: 0 antes das 4 h e depois das 11 h, 1 no pico das 7 h (triângulo).
fn morning_stratus(hour: f32) -> f32 {
    if !(STRATUS_START_H..STRATUS_END_H).contains(&hour) {
        0.0
    } else if hour < STRATUS_PEAK_H {
        ramp(STRATUS_START_H, STRATUS_PEAK_H, hour)
    } else {
        1.0 - ramp(STRATUS_PEAK_H, STRATUS_END_H, hour)
    }
}

/// Rampa linear de `a` a `b`, recortada em [0, 1]; `a == b` devolve 0 (evita divisão por zero).
fn ramp(a: f32, b: f32, value: f32) -> f32 {
    if a == b {
        0.0
    } else {
        ((value - a) / (b - a)).clamp(0.0, 1.0)
    }
}

/// Cosseno da fase sazonal: +1 no solstício de junho, −1 no de dezembro (hemisfério norte).
fn seasonal_cosine(date: &str) -> f32 {
    let doy = day_of_year(date).unwrap_or(EQUINOX_FALLBACK_DOY as u32) as f32;
    (std::f32::consts::TAU * (doy - SUMMER_SOLSTICE_DOY) / TROPICAL_YEAR_DAYS).cos()
}

/// Dia do ano (1…366) de uma data `YYYY-MM-DD` válida.
#[must_use]
pub fn day_of_year(date: &str) -> Option<u32> {
    let mut parts = date.split('-');
    let year: i32 = parts.next()?.parse().ok()?;
    let month: u32 = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&month) || day == 0 || day > days_in_month(year, month) {
        return None;
    }
    Some(days_before_month(year, month) + day)
}

// fonte: calendário gregoriano — dias antes do dia 1 de cada mês em um ano comum.
const DAYS_BEFORE_MONTH: [u32; 12] = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

fn days_before_month(year: i32, month: u32) -> u32 {
    let leap = is_leap(year) && month > 2;
    DAYS_BEFORE_MONTH[(month - 1) as usize] + u32::from(leap)
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        2 if is_leap(year) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

fn is_leap(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn approx(actual: f32, expected: f32) {
        assert!((actual - expected).abs() < 1e-5, "{actual} != {expected}");
    }

    /// Com `auto` desligado o clima não entra: os valores manuais saem exatamente como estão.
    #[test]
    fn desligado_devolve_os_valores_manuais_sem_arredondar() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.clouds.density = 0.37;
        settings.atmosphere.clouds.variety = 0.61;
        settings.atmosphere.clouds.cirrus = 0.23;
        settings.atmosphere.clouds.auto = false;
        let effective = effective_clouds_for(&settings);
        assert_eq!(effective.density, 0.37);
        assert_eq!(effective.variety, 0.61);
        assert_eq!(effective.cirrus, 0.23);
    }

    /// Equador, equinócio: manhã com estratos, tarde com convecção plena e fim do dia se desfazendo.
    #[test]
    fn hora_do_dia_bate_com_os_literais_no_equador() {
        let base = |hour: f32| effective_clouds(0.4, 0.5, 0.3, hour, "2026-03-21", 0.0);

        let manha = base(7.0);
        approx(manha.density, 0.36);
        approx(manha.variety, 0.32);
        approx(manha.cirrus, 0.26);

        // 9 h: estrato pela metade e convecção ainda nula.
        let nove = base(9.0);
        approx(nove.density, 0.38);
        approx(nove.variety, 0.41);
        approx(nove.cirrus, 0.28);

        let tarde = base(15.0);
        approx(tarde.density, 0.62);
        approx(tarde.variety, 0.65);
        approx(tarde.cirrus, 0.30);

        // 18 h: metade da convecção (fim do dia se desfazendo).
        let fim = base(18.0);
        approx(fim.density, 0.51);
        approx(fim.variety, 0.575);
        approx(fim.cirrus, 0.30);

        let noite = base(21.0);
        approx(noite.density, 0.40);
        approx(noite.variety, 0.50);
        approx(noite.cirrus, 0.30);
    }

    /// Estação e latitude: junho no norte e dezembro no sul dão a mesma tarde de verão; dezembro no
    /// norte é a tarde de inverno mais limpa.
    #[test]
    fn estacoes_e_hemisferios_batem_com_os_literais() {
        let norte_verao = effective_clouds(0.4, 0.5, 0.3, 15.0, "2026-06-21", 45.0);
        approx(norte_verao.density, 0.614_826);
        approx(norte_verao.variety, 0.646_472);
        approx(norte_verao.cirrus, 0.356_569);

        let sul_verao = effective_clouds(0.4, 0.5, 0.3, 15.0, "2026-12-21", -45.0);
        approx(sul_verao.density, 0.614_826);
        approx(sul_verao.variety, 0.646_472);
        approx(sul_verao.cirrus, 0.356_567);

        let norte_inverno = effective_clouds(0.4, 0.5, 0.3, 15.0, "2026-12-21", 45.0);
        approx(norte_inverno.density, 0.518_773);
        approx(norte_inverno.variety, 0.595_526);
        approx(norte_inverno.cirrus, 0.300_000);
        assert!(norte_inverno.density < norte_verao.density, "inverno tem de ser mais limpo");
    }

    /// Os trópicos ampliam a convecção: em janeiro o equador já cresce mais cúmulo que o verão de 45° N.
    #[test]
    fn latitudes_tropicais_ampliam_a_conveccao() {
        let equador = effective_clouds(0.4, 0.5, 0.3, 15.0, "2026-01-15", 0.0);
        let temperado = effective_clouds(0.4, 0.5, 0.3, 15.0, "2026-01-15", 45.0);
        assert!(equador.density > temperado.density, "{} <= {}", equador.density, temperado.density);
        // No equador o inverno não subtrai: a cobertura é a base + convecção plena.
        approx(equador.density, 0.62);
        // Em janeiro, 45° N ainda não está no solstício: convecção menor e céu limpo parcial
        // (fator de inverno ≈0,41) dão 0,526, acima do inverno pleno de dezembro (0,519).
        approx(temperado.density, 0.525_985);
    }

    /// Manhã de inverno: os dois efeitos (estrato e céu limpo) se somam sem passar de zero.
    #[test]
    fn manha_de_inverno_soma_estrato_e_ceu_limpo() {
        let frio = effective_clouds(0.4, 0.5, 0.3, 7.0, "2026-12-21", 45.0);
        approx(frio.density, 0.305_148);
        approx(frio.variety, 0.297_145);
        approx(frio.cirrus, 0.26);

        let seco = effective_clouds(0.0, 0.0, 0.0, 7.0, "2026-12-21", 45.0);
        assert_eq!(seco.density, 0.0, "o recorte impede cobertura negativa");
        assert_eq!(seco.cirrus, 0.0, "o recorte impede cirros negativos");
    }

    /// Os três campos são recortados em [0, 1] depois da modulação (sem clamp silencioso da base).
    #[test]
    fn resultado_satura_em_zero_e_um() {
        let cheio = effective_clouds(1.0, 1.0, 1.0, 15.0, "2026-06-21", 45.0);
        assert_eq!(
            cheio,
            EffectiveClouds {
                density: 1.0,
                variety: 1.0,
                cirrus: 1.0
            }
        );
        let vazio = effective_clouds(0.0, 0.0, 0.0, 7.0, "2026-12-21", 60.0);
        assert!(vazio.density >= 0.0 && vazio.variety >= 0.0 && vazio.cirrus >= 0.0);
    }

    #[test]
    fn dia_do_ano_e_bissexto() {
        assert_eq!(day_of_year("2026-03-21"), Some(80));
        assert_eq!(day_of_year("2026-06-21"), Some(172));
        assert_eq!(day_of_year("2026-12-21"), Some(355));
        assert_eq!(day_of_year("2024-12-31"), Some(366));
        assert_eq!(day_of_year("2024-02-29"), Some(60));
        assert_eq!(day_of_year("2026-02-29"), None);
        assert_eq!(day_of_year("2026-13-01"), None);
        assert_eq!(day_of_year("lixo"), None);
    }
}
