//! Decisão de pós-processamento ligada aos settings do projeto (W14a).
//!
//! Funções **puras** (sem GPU) que traduzem `atmosphere.grade` em [`BloomPlan`], [`GradeParams`] e
//! no conjunto [`PassesDePos`] de nós que precisam executar. O `render_once` só aloca textura e
//! grava passe quando a decisão manda; com todos os controles no neutro nenhum passe de pós além do
//! tonemap roda (a imagem fica bit a bit a de antes, regra de ouro da W14a).
//!
//! Campos de `RenderSettings` usados (não há campo novo no contrato):
//! `grade.bloom`, `grade.vignette`, `grade.saturation`, `grade.color_temperature`,
//! `grade.color_temperature_strength`, `grade.auto_contrast`.

use render_core::settings::RenderSettings;
use render_post::bloom::BloomPlan;
use render_post::grade::GradeParams;

/// Referência do balanço de branco: a 6500 K o ganho é exatamente `(1,1,1)`.
// spec: SPEC-COLOR-MANAGEMENT §7.2 item 1 — branco de referência D65 (≈6500 K) no espaço de trabalho linear-sRGB.
pub const GRADE_WB_REFERENCE_K: f32 = 6500.0;

/// Contraste aplicado quando `grade.auto_contrast` está ligado.
// spec: SPEC-POST-AA-LENTE §6.1 — auto-contraste por percentis; sem histograma na grade, o Hestia usa 1,1 fixo.
pub const GRADE_AUTO_CONTRAST_AMOUNT: f32 = 1.1;

/// Borda interna da vinheta (centro intacto) quando o projeto pede vinheta.
// spec: SPEC-POST-AA-LENTE §6.1 — `v = 1 − smoothstep(inner, outer, d)`; 0,5 é o meio da rampa.
pub const GRADE_VIGNETTE_INNER: f32 = 0.5;

/// Borda externa da vinheta (canto escurecido).
// spec: SPEC-POST-AA-LENTE §6.1 — `smoothstep(inner, outer, d)`; 1,0 alcança o canto da tela.
pub const GRADE_VIGNETTE_OUTER: f32 = 1.0;

/// Quais nós de pós do `render_once` executam para os settings dados.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PassesDePos {
    /// `bloom-down` (pirâmide de downsample).
    pub bloom_down: bool,
    /// `bloom-up` (upsample e mistura).
    pub bloom_up: bool,
    /// Cadeia do `grade` no nó `sharpen` (nitidez, correção de cor e vinheta).
    pub grade: bool,
}

impl PassesDePos {
    /// Nenhum passe de pós além do tonemap: o caso neutro da W14a.
    #[must_use]
    pub const fn nenhum() -> Self {
        Self {
            bloom_down: false,
            bloom_up: false,
            grade: false,
        }
    }
}

/// Decide os passes de pós a partir de `atmosphere.grade` (função pura, testável em CPU).
///
/// - Bloom: ligado quando `grade.bloom > 0` (peso da composição `c + bloom·k` no tonemap).
/// - Grade: ligado quando a [`GradeParams`] derivada difere do neutro (saturação, temperatura com
///   força, auto-contraste ou vinheta). Nitidez não tem campo em `RenderSettings`, então fica em
///   `k = 0` (o passe de nitidez nunca roda sozinho nesta ficha).
#[must_use]
pub fn passes_de_pos(settings: &RenderSettings) -> PassesDePos {
    let bloom = settings.atmosphere.grade.bloom > 0.0;
    PassesDePos {
        bloom_down: bloom,
        bloom_up: bloom,
        grade: grade_params(settings) != GradeParams::neutral(),
    }
}

/// Plano do bloom do projeto (`grade.bloom` vira o peso; o resto são os padrões do módulo).
#[must_use]
pub fn bloom_plan(settings: &RenderSettings) -> BloomPlan {
    BloomPlan::from_settings(settings)
}

/// Parâmetros da grade derivados do painel. No neutro devolve [`GradeParams::neutral`] bit a bit,
/// então o `render_once` não roda o passe e a imagem não muda.
#[must_use]
pub fn grade_params(settings: &RenderSettings) -> GradeParams {
    let grade = &settings.atmosphere.grade;
    // spec: SPEC-POST-AA-LENTE §6.1 — balanço de branco e vinheta da cadeia de cor.
    let white = white_balance_gain(grade.color_temperature as f32, grade.color_temperature_strength as f32);
    let contrast = if grade.auto_contrast { GRADE_AUTO_CONTRAST_AMOUNT } else { 1.0 };
    GradeParams {
        // x = nitidez (sem campo no contrato: 0, neutro); yzw = ganho do balanço de branco.
        sharpen_white: [0.0, white[0], white[1], white[2]],
        // x = contraste, y = saturação (Rec.709), z = vibrance (sem campo: 0).
        look: [contrast, grade.saturation as f32, 0.0, 0.0],
        lift: [0.0; 4],
        gamma: [1.0; 4],
        gain: [1.0; 4],
        vignette: [GRADE_VIGNETTE_INNER, GRADE_VIGNETTE_OUTER, grade.vignette as f32, 0.0],
    }
}

/// Ganho de balanço de branco para `kelvin`, misturado por `strength`.
///
/// A razão é relativa a [`GRADE_WB_REFERENCE_K`] (6500 K ⇒ `(1,1,1)` exato) e a mistura é linear, de
/// modo que `strength = 0` também devolve o neutro exato, qualquer que seja a temperatura.
#[must_use]
pub fn white_balance_gain(kelvin: f32, strength: f32) -> [f32; 3] {
    if strength <= 0.0 {
        return [1.0; 3];
    }
    let target = kelvin_rgb(kelvin);
    let reference = kelvin_rgb(GRADE_WB_REFERENCE_K);
    let strength = strength.clamp(0.0, 1.0);
    [0, 1, 2].map(|channel| 1.0 + (target[channel] / reference[channel] - 1.0) * strength)
}

/// RGB aproximado do corpo negro (aproximação de Tanner Helland), normalizado pelo maior canal.
///
/// Só decide a **direção** do desvio (mais quente ou mais frio); a referência de 6500 K cancela a
/// escala absoluta da aproximação.
fn kelvin_rgb(kelvin: f32) -> [f32; 3] {
    let t = kelvin.clamp(1000.0, 40_000.0) / 100.0;
    let (r, g, b) = if t <= 66.0 {
        let r = 255.0;
        let g = 99.470_8 * t.ln() - 161.119_57;
        let b = if t <= 19.0 { 0.0 } else { 138.517_73 * (t - 10.0).ln() - 305.044_8 };
        (r, g, b)
    } else {
        let r = 329.698_73 * (t - 60.0).powf(-0.133_204_76);
        let g = 288.122_16 * (t - 60.0).powf(-0.075_514_85);
        let b = 255.0;
        (r, g, b)
    };
    let max = r.max(g).max(b).max(1e-6);
    [r / max, g / max, b / max]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings_neutro() -> RenderSettings {
        let mut settings = RenderSettings::default();
        settings.atmosphere.grade.bloom = 0.0;
        settings.atmosphere.grade.vignette = 0.0;
        settings.atmosphere.grade.saturation = 1.0;
        settings.atmosphere.grade.color_temperature = 6500.0;
        settings.atmosphere.grade.color_temperature_strength = 0.0;
        settings.atmosphere.grade.auto_contrast = false;
        settings
    }

    #[test]
    fn tudo_neutro_nao_executa_nenhum_passe_de_pos() {
        // bloom 0, vinheta 0, saturação 1, temperatura 6500 com força 0, sem auto-contraste.
        assert_eq!(passes_de_pos(&settings_neutro()), PassesDePos::nenhum());
        assert_eq!(grade_params(&settings_neutro()), GradeParams::neutral());
    }

    #[test]
    fn so_bloom_liga_down_e_up_sem_grade() {
        let mut settings = settings_neutro();
        settings.atmosphere.grade.bloom = 0.5;
        let passes = passes_de_pos(&settings);
        assert!(passes.bloom_down);
        assert!(passes.bloom_up);
        assert!(!passes.grade);
        // O peso da composição é literalmente o do painel.
        let tone = render_post::ToneParams::from_settings(&settings);
        assert_eq!(tone.bloom, [0.5, 0.0, 0.0, 0.0]);
    }

    #[test]
    fn so_vinheta_liga_a_grade_sem_bloom() {
        let mut settings = settings_neutro();
        settings.atmosphere.grade.vignette = 0.5;
        let passes = passes_de_pos(&settings);
        assert!(!passes.bloom_down);
        assert!(!passes.bloom_up);
        assert!(passes.grade);
        assert_eq!(grade_params(&settings).vignette, [0.5, 1.0, 0.5, 0.0]);
    }

    #[test]
    fn saturacao_auto_contraste_e_temperatura_com_forca_ligam_a_grade() {
        // Saturação 0,5 (1 é neutro).
        let mut settings = settings_neutro();
        settings.atmosphere.grade.saturation = 0.5;
        assert!(passes_de_pos(&settings).grade);
        assert_eq!(grade_params(&settings).look, [1.0, 0.5, 0.0, 0.0]);

        // Auto-contraste: 1,1 fixo no pivô de 18 % (sem histograma na grade).
        let mut settings = settings_neutro();
        settings.atmosphere.grade.auto_contrast = true;
        assert!(passes_de_pos(&settings).grade);
        assert_eq!(grade_params(&settings).look[0], 1.1);

        // Temperatura 8000 K sem força continua neutra; com força 0,5 liga o ganho.
        let mut settings = settings_neutro();
        settings.atmosphere.grade.color_temperature = 8000.0;
        assert_eq!(passes_de_pos(&settings), PassesDePos::nenhum());
        settings.atmosphere.grade.color_temperature_strength = 0.5;
        assert!(passes_de_pos(&settings).grade);
    }

    #[test]
    fn balanco_de_branco_e_neutro_na_referencia_e_na_forca_zero() {
        // 6500 K em qualquer força e qualquer temperatura com força 0 ⇒ ganho exato (1,1,1).
        assert_eq!(white_balance_gain(6500.0, 1.0), [1.0, 1.0, 1.0]);
        assert_eq!(white_balance_gain(2000.0, 0.0), [1.0, 1.0, 1.0]);
        assert_eq!(white_balance_gain(12_000.0, 0.0), [1.0, 1.0, 1.0]);
        // Quente (3000 K) reduz G e B (imagem mais vermelha); frio (9000 K) reduz R e sobe B.
        let warm = white_balance_gain(3000.0, 1.0);
        let cool = white_balance_gain(9000.0, 1.0);
        assert_eq!(warm[0], 1.0);
        assert!(warm[1] < 1.0 && warm[2] < 1.0, "{warm:?}");
        assert!(cool[0] < 1.0 && cool[2] > 1.0, "{cool:?}");
        // A mistura é linear: metade da força fica a meio caminho do ganho cheio.
        let half = white_balance_gain(3000.0, 0.5);
        for channel in 0..3 {
            assert!((half[channel] - 0.5 * (warm[channel] + 1.0)).abs() < 1e-6, "{half:?}");
        }
    }
}
