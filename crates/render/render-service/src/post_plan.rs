//! Decisão de pós-processamento ligada aos settings do projeto (W14a/W21b).
//!
//! Funções **puras** (sem GPU) que traduzem `atmosphere.grade` em [`BloomPlan`], [`GradeParams`] e
//! `quality.sharpness` em [`SharpenParams`], além do conjunto [`PassesDePos`] de nós que precisam
//! executar, e `lens` em [`DofParams`] / [`MotionBlurSettings`] (W21b). O `render_once` só aloca
//! textura e grava passe quando a decisão manda; com todos os controles no neutro nenhum passe de
//! pós além do tonemap roda (a imagem fica bit a bit a de antes, regra de ouro da W14a/W21b).
//!
//! Campos de `RenderSettings` usados (não há campo novo no contrato):
//! `grade.bloom`, `grade.vignette`, `grade.saturation`, `grade.color_temperature`,
//! `grade.color_temperature_strength`, `grade.auto_contrast`, `quality.sharpness` (W76) e
//! `lens.dofEnabled`, `lens.focusDistance`, `lens.aperture`, `lens.motionBlur`.

use render_core::settings::RenderSettings;
use render_core::Tier;
use render_post::bloom::BloomPlan;
use render_post::dof::DofParams;
use render_post::grade::GradeParams;
use render_post::motion_blur::{MotionBlurSettings, MOTION_BLUR_SCREEN_FRACTION};
use render_post::params::{EXPOSURE_CALIBRATION, EXPOSURE_INTERIOR_APPLIED_EV_LIMIT};
use render_post::sharpen::SharpenParams;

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
    /// Nitidez adaptativa (CAS) no nó `sharpen`, antes da grade/tonemap (ficha W76).
    pub sharpen: bool,
    /// `dof` (profundidade de campo + foco automático).
    pub dof: bool,
    /// `motion-blur` (blur por vetor de velocidade).
    pub motion_blur: bool,
}

impl PassesDePos {
    /// Nenhum passe de pós além do tonemap: o caso neutro da W14a/W21b.
    #[must_use]
    pub const fn nenhum() -> Self {
        Self {
            bloom_down: false,
            bloom_up: false,
            grade: false,
            sharpen: false,
            dof: false,
            motion_blur: false,
        }
    }
}

/// `true` quando efeitos da seção Imagem (`G-foto`) precisam da pirâmide do bloom pré-filtrada
/// (atualmente o starburst de lente em fontes muito brilhantes).
#[must_use]
pub fn photo_uses_bloom(settings: &RenderSettings) -> bool {
    settings.effective_photo().lens_flare > 0.0
}

/// Posição do sol na tela para os efeitos de lente: `(ndc, raio_do_disco_como_fração_da_altura)`, ou `None` quando o sol
/// está atrás da câmera. Pode cair fora do quadro (o shader decide; as reflexões de lente ainda dependem do eixo).
/// `view_proj` é a view-projection da câmera, `sun_dir` a direção para o sol (mundo), `tan_half_fov_y` a tangente da
/// metade do campo vertical e `sun_radius_rad` o raio angular do disco.
#[must_use]
pub fn sun_screen_fx(view_proj: &render_core::Mat4, sun_dir: [f32; 3], tan_half_fov_y: f32, sun_radius_rad: f32) -> Option<([f32; 2], f32)> {
    let clip = view_proj.mul_vec4([sun_dir[0], sun_dir[1], sun_dir[2], 0.0]);
    if clip[3] <= 1e-6 || !tan_half_fov_y.is_finite() || tan_half_fov_y <= 0.0 {
        return None;
    }
    let ndc = [clip[0] / clip[3], clip[1] / clip[3]];
    // Altura total da imagem = 2·tan(fov/2) em unidades de tangente: o raio vale `tan(R) / (2·tan(fov/2))` da altura.
    let radius_frac = sun_radius_rad.tan() / (2.0 * tan_half_fov_y);
    Some((ndc, radius_frac))
}

/// Decide os passes de pós a partir de `atmosphere.grade` e `lens` (função pura, testável em CPU).
///
/// - Bloom: ligado quando `grade.bloom > 0` (peso da composição `c + bloom·k` no tonemap).
/// - Grade: ligado quando a [`GradeParams`] derivada difere do neutro (saturação, temperatura com
///   força, auto-contraste ou vinheta). A nitidez do `grade` fica em `k = 0`: o afiamento do nó é a
///   nitidez adaptativa (`sharpen`, ficha W76).
/// - DOF: `lens.dofEnabled` com abertura positiva e preset diferente de `draft` (a §7.2 desliga
///   `r_dof` no draft); o preset `capture` usa a amostragem máxima disponível.
/// - Motion blur: `lens.motionBlur > 0` (escala global `r_motionblur` da §4.4).
#[must_use]
pub fn passes_de_pos(settings: &RenderSettings, tier: Tier) -> PassesDePos {
    let bloom = settings.effective_bloom() > 0.0 || photo_uses_bloom(settings);
    PassesDePos {
        bloom_down: bloom,
        bloom_up: bloom,
        grade: grade_params(settings) != GradeParams::neutral(),
        sharpen: settings.quality.sharpness_enabled() && settings.quality.sharpness_strength() > 0.0,
        dof: dof_active(settings, tier),
        motion_blur: motion_blur_active(settings),
    }
}

/// Parâmetros da nitidez adaptativa do nó `sharpen` (ficha W76); `None` quando desligada ou com
/// força 0. `still = true` (captura) fixa a força "parado" no uniform.
#[must_use]
pub fn sharpen_params(settings: &RenderSettings, still: bool) -> Option<SharpenParams> {
    if !settings.quality.sharpness_enabled() {
        return None;
    }
    let params = SharpenParams::new(settings.quality.sharpness_strength() as f32, !still);
    params.enabled().then_some(params)
}

/// `true` quando o DOF deve executar: lente com `dofEnabled`, abertura positiva e preset ≠ draft.
fn dof_active(settings: &RenderSettings, tier: Tier) -> bool {
    tier != Tier::Draft
        && settings
            .lens
            .as_ref()
            .is_some_and(|lens| lens.dof_enabled && lens.aperture.is_finite() && lens.aperture > 0.0 && lens.focus_distance.is_finite())
}

/// `true` quando o motion blur deve executar (`lens.motionBlur` é a escala global 0..1).
fn motion_blur_active(settings: &RenderSettings) -> bool {
    settings
        .lens
        .as_ref()
        .is_some_and(|lens| lens.motion_blur.is_finite() && lens.motion_blur > 0.0)
}

/// Parâmetros do DOF do painel; `None` quando o passe não executa (caso neutro).
///
/// `focusDistance = 0` liga o foco automático (o módulo lê a profundidade do pixel central na GPU).
/// `taps` é o máximo implementado (33, v1): o still usa o mesmo orçamento da prévia até o gather de
/// 49 taps da v2 existir.
#[must_use]
pub fn dof_params(settings: &RenderSettings, tier: Tier, depth_ab: [f32; 2]) -> Option<DofParams> {
    if !dof_active(settings, tier) {
        return None;
    }
    let lens = settings.lens.as_ref()?;
    let focus = lens.focus_distance as f32;
    Some(DofParams {
        enabled: true,
        focus_m: focus,
        f_number: lens.aperture as f32,
        focus_auto: lens.focus_distance == 0.0,
        depth_ab,
        ..DofParams::default()
    })
}

/// Settings do motion blur do painel; `None` quando o passe não executa.
///
/// `motionBlur` (0..1) escala a fração de tela da §4.4: `screen_fraction = 0,05 · motionBlur`
/// (o `MOTION_BLUR_SCREEN_FRACTION` do módulo é o valor em 100 %). O obturador fica no default
/// cinematográfico de 180°.
#[must_use]
pub fn motion_blur_settings(settings: &RenderSettings) -> Option<MotionBlurSettings> {
    if !motion_blur_active(settings) {
        return None;
    }
    let lens = settings.lens.as_ref()?;
    Some(MotionBlurSettings {
        screen_fraction: MOTION_BLUR_SCREEN_FRACTION * lens.motion_blur as f32,
        ..MotionBlurSettings::default()
    })
}

/// Luminância **exposta** (depois do ganho de exposição do tonemap) onde o realce começa no bloom.
///
/// W74: o limiar 0 anterior fazia TODO pixel entrar no bloom; perto da janela o halo do céu lavava a
/// parede (o véu branco). `1,0` é o branco do espaço exposto; o limiar do HDR pré-exposição é este
/// valor dividido pelo ganho `1/(1,2·2^EV)` do tonemap.
// spec: ficha W74 §véu — limiar de realce em luminância exposta, não no HDR cru nem no LDR.
pub const BLOOM_HIGHLIGHT_LEVEL: f32 = 1.0;

/// Janela do limiar suave do bloom, como fração do limiar (smoothstep); 0 seria degrau.
// spec: ficha W74 §véu — rampa de meio limiar para o realce não cintilar na parede.
pub const BLOOM_HIGHLIGHT_KNEE_FRACTION: f32 = 0.5;
/// Níveis da pirâmide do bloom no plano do projeto (prévia e captura); o padrão do módulo é 6.
pub const BLOOM_MIPS_WIDE: u32 = 8;

/// Fator de intensidade do bloom num interior fechado de dia (W74).
// spec: ficha W74 §véu — o peso do painel (`grade.bloom`) é reduzido à metade no interior.
pub const BLOOM_INDOOR_INTENSITY_FACTOR: f32 = 0.5;

/// Plano do bloom do projeto (`grade.bloom` vira o peso; o resto são os padrões do módulo).
#[must_use]
pub fn bloom_plan(settings: &RenderSettings) -> BloomPlan {
    bloom_plan_for(settings, false)
}

/// Limiar do HDR pré-exposição correspondente a [`BLOOM_HIGHLIGHT_LEVEL`] no EV dado.
///
/// O tonemap multiplica o HDR por `1/(EXPOSURE_CALIBRATION·2^EV)` (`SPEC-POST-AA-LENTE §9.3`); logo
/// o valor de HDR que chega a `1,0` exposto é `EXPOSURE_CALIBRATION·2^EV`. EV não finito cai no
/// limiar de EV 0 (sem bloom absurdo).
#[must_use]
pub fn bloom_threshold_for_ev(exposure_ev: f32) -> f32 {
    let ev = if exposure_ev.is_finite() { exposure_ev } else { 0.0 };
    EXPOSURE_CALIBRATION * BLOOM_HIGHLIGHT_LEVEL * ev.exp2()
}

/// Plano do bloom com o limiar de realce e a moderação de interior (W74).
///
/// O bloom é somado ao HDR **antes** da exposição (`SPEC-POST-AA-LENTE §2.4`); o limiar em
/// luminância escolhe só o que já é realce (céu, sol, emissivos) e deixa as paredes difusas de fora.
/// Num interior fechado de dia (W66/W70, teto aplicado de 4,5 EV) o limiar sobe para `1,2·2^4,5` e o
/// peso cai à metade, para o halo da janela não lavar a parede ao lado.
#[must_use]
pub fn bloom_plan_for(settings: &RenderSettings, interior_day: bool) -> BloomPlan {
    let exposure_ev = if interior_day {
        EXPOSURE_INTERIOR_APPLIED_EV_LIMIT
    } else {
        settings.atmosphere.exposure.ev as f32
    };
    let threshold = bloom_threshold_for_ev(exposure_ev);
    let mut plan = BloomPlan {
        threshold,
        knee: threshold * BLOOM_HIGHLIGHT_KNEE_FRACTION,
        // 8 níveis (6 antes): o halo do sol/janelas alcança ~250 px a 1440p e fecha suave, sem borda do último nível.
        mips: BLOOM_MIPS_WIDE,
        ..BloomPlan::from_settings(settings)
    };
    if interior_day {
        plan.intensity *= BLOOM_INDOOR_INTENSITY_FACTOR;
    }
    plan
}

/// Plano do bloom adaptado ao HDR pré-exposto do quadro (noite com pré-exposição e auto-exposição):
/// de dia com `pre_exp_stops == 0` devolve o mesmo plano de [`bloom_plan_for`]; à noite escala o
/// limiar para o EV efetivo e reduz a intensidade para preservar discos nítidos (~0,5° para a Lua).
#[must_use]
pub fn bloom_plan_for_hdr(
    settings: &RenderSettings,
    interior_day: bool,
    pre_exp_stops: f32,
    daylight: f32,
    applied_ev: Option<f32>,
) -> BloomPlan {
    if daylight > 0.5 && pre_exp_stops.abs() <= 1e-4 {
        return bloom_plan_for(settings, interior_day);
    }
    let day_k = (daylight * 2.0).clamp(0.0, 1.0);
    let base_ev = if interior_day {
        EXPOSURE_INTERIOR_APPLIED_EV_LIMIT + pre_exp_stops
    } else if let Some(ev) = applied_ev.filter(|v| v.is_finite()) {
        ev
    } else {
        settings.atmosphere.exposure.ev as f32 + pre_exp_stops
    };
    let night_boost_stops = 5.0 * (1.0 - day_k);
    let threshold = bloom_threshold_for_ev(base_ev + night_boost_stops);
    let night_day_w = day_k * day_k;
    let mips = if day_k < 0.25 { 4 } else { BLOOM_MIPS_WIDE };
    let mut plan = BloomPlan {
        threshold,
        knee: threshold * BLOOM_HIGHLIGHT_KNEE_FRACTION,
        mips,
        ..BloomPlan::from_settings(settings)
    };
    if interior_day {
        plan.intensity *= BLOOM_INDOOR_INTENSITY_FACTOR;
    }
    plan.intensity *= 0.002 + 0.998 * night_day_w;
    plan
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
    use render_core::settings::LensSettings;
    use render_post::dof::DOF_GATHER_TAPS_V1;
    use render_post::motion_blur::MotionBlurParams;

    fn settings_neutro() -> RenderSettings {
        let mut settings = RenderSettings::default();
        settings.atmosphere.grade.bloom = 0.0;
        settings.atmosphere.grade.vignette = 0.0;
        settings.atmosphere.grade.saturation = 1.0;
        settings.atmosphere.grade.color_temperature = 6500.0;
        settings.atmosphere.grade.color_temperature_strength = 0.0;
        settings.atmosphere.grade.auto_contrast = false;
        // W76: a nitidez adaptativa nasce **ligada**; o neutro dos testes de pós a desliga para
        // continuar significando "nenhum passe além do tonemap".
        settings.quality.sharpness = Some(render_core::settings::SharpnessSettings {
            enabled: false,
            strength: f64::from(render_post::params::SHARPEN_STRENGTH_DEFAULT),
        });
        settings
    }

    fn settings_com_lente(dof_enabled: bool, focus: f64, aperture: f64, motion_blur: f64) -> RenderSettings {
        let mut settings = settings_neutro();
        settings.lens = Some(LensSettings {
            dof_enabled,
            focus_distance: focus,
            aperture,
            motion_blur,
        });
        settings
    }

    #[test]
    fn tudo_neutro_nao_executa_nenhum_passe_de_pos() {
        // bloom 0, vinheta 0, saturação 1, temperatura 6500 com força 0, sem auto-contraste.
        assert_eq!(passes_de_pos(&settings_neutro(), Tier::Medium), PassesDePos::nenhum());
        assert_eq!(grade_params(&settings_neutro()), GradeParams::neutral());
    }

    #[test]
    fn so_bloom_liga_down_e_up_sem_grade() {
        let mut settings = settings_neutro();
        settings.atmosphere.grade.bloom = 0.5;
        let passes = passes_de_pos(&settings, Tier::Medium);
        assert!(passes.bloom_down);
        assert!(passes.bloom_up);
        assert!(!passes.grade);
        // O peso da composição é literalmente o do painel.
        let tone = render_post::ToneParams::from_settings(&settings);
        assert_eq!(tone.bloom, [0.5, 0.0, 0.0, 0.0]);
    }

    #[test]
    fn sol_na_tela_projeta_a_direcao_e_o_raio_do_disco() {
        // Câmera olhando para +Y (Z para cima), fov vertical 60°, aspecto 1: o sol 30° à direita do eixo cai no NDC x = tan30/tan30.
        let id = render_core::Mat4::IDENTITY;
        // Identidade: clip = dir; w = 0 => atrás/no infinito, sem sol.
        assert!(sun_screen_fx(&id, [0.0, 1.0, 0.0], 0.577, 0.0046).is_none());
        // Matriz que põe w = z (como uma projeção simples olhando para +Z).
        let mut m = render_core::Mat4::IDENTITY.0;
        m[11] = 1.0; // linha 3, coluna 2: w = z
        m[15] = 0.0;
        let vp = render_core::Mat4(m);
        let (ndc, r) = sun_screen_fx(&vp, [0.5, 0.25, 1.0], 0.5, 0.0046).expect("à frente");
        assert!((ndc[0] - 0.5).abs() < 1e-6 && (ndc[1] - 0.25).abs() < 1e-6);
        assert!((r - 0.0046 / 1.0).abs() < 1e-4, "raio {r}");
        assert!(sun_screen_fx(&vp, [0.0, 0.0, -1.0], 0.5, 0.0046).is_none());
    }

    #[test]
    fn w74_bloom_so_pega_realce_e_metade_do_peso_no_interior() {
        // Painel 0,1 (default): exterior mantém 0,1; interior de dia cai para 0,05.
        let mut settings = settings_neutro();
        settings.atmosphere.grade.bloom = 0.1;
        // Exterior com EV 0: HDR que chega a 1,0 exposto = 1,2·2^0 = 1,2; knee = 0,6.
        let externo = bloom_plan_for(&settings, false);
        assert!((externo.threshold - 1.2).abs() < 1e-6, "limiar = {}", externo.threshold);
        assert!((externo.knee - 0.6).abs() < 1e-6, "knee = {}", externo.knee);
        assert!((externo.intensity - 0.1).abs() < 1e-9);
        // Interior de dia (W70): 1,2·2^4,5 = 27,1529; knee = 13,57645; peso à metade.
        let interno = bloom_plan_for(&settings, true);
        assert!((interno.threshold - 27.152_9).abs() < 1e-3, "limiar = {}", interno.threshold);
        assert!((interno.knee - 13.576_45).abs() < 1e-3, "knee = {}", interno.knee);
        assert!((interno.intensity - 0.05).abs() < 1e-9, "k = {}", interno.intensity);

        // Critério de luminância: parede difusa do interior (20 cd/m²) fica fora (peso 0); céu/janela
        // (300 cd/m²) entra inteiro (peso 1); realce quente na rampa (32,808) fica entre 0 e 1.
        use render_post::bloom_cpu::{luma, threshold_weight};
        assert_eq!(threshold_weight(luma([20.0, 20.0, 20.0]), interno.threshold, interno.knee), 0.0);
        assert_eq!(threshold_weight(luma([300.0, 300.0, 300.0]), interno.threshold, interno.knee), 1.0);
        let quente = threshold_weight(luma([50.0, 30.0, 10.0]), interno.threshold, interno.knee);
        assert!(quente > 0.0 && quente < 1.0, "peso = {quente}");
        // EV fora da faixa finita não gera limiar NaN: cai no limiar de EV 0.
        assert!((bloom_threshold_for_ev(f32::NAN) - 1.2).abs() < 1e-6);
    }

    #[test]
    fn so_vinheta_liga_a_grade_sem_bloom() {
        let mut settings = settings_neutro();
        settings.atmosphere.grade.vignette = 0.5;
        let passes = passes_de_pos(&settings, Tier::Medium);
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
        assert!(passes_de_pos(&settings, Tier::Medium).grade);
        assert_eq!(grade_params(&settings).look, [1.0, 0.5, 0.0, 0.0]);

        // Auto-contraste: 1,1 fixo no pivô de 18 % (sem histograma na grade).
        let mut settings = settings_neutro();
        settings.atmosphere.grade.auto_contrast = true;
        assert!(passes_de_pos(&settings, Tier::Medium).grade);
        assert_eq!(grade_params(&settings).look[0], 1.1);

        // Temperatura 8000 K sem força continua neutra; com força 0,5 liga o ganho.
        let mut settings = settings_neutro();
        settings.atmosphere.grade.color_temperature = 8000.0;
        assert_eq!(passes_de_pos(&settings, Tier::Medium), PassesDePos::nenhum());
        settings.atmosphere.grade.color_temperature_strength = 0.5;
        assert!(passes_de_pos(&settings, Tier::Medium).grade);
    }

    #[test]
    fn lente_ausente_nao_executa_dof_nem_motion_blur() {
        // Sem o objeto `lens` (default), os dois nós novos ficam NoOp em qualquer preset.
        let settings = settings_neutro();
        for tier in [Tier::Draft, Tier::Medium, Tier::Capture] {
            let passes = passes_de_pos(&settings, tier);
            assert!(!passes.dof, "tier {tier:?}");
            assert!(!passes.motion_blur, "tier {tier:?}");
            assert_eq!(dof_params(&settings, tier, [-0.1, 0.0]), None);
            assert_eq!(motion_blur_settings(&settings), None);
        }
    }

    #[test]
    fn dof_usa_foco_abertura_e_respeita_o_preset() {
        // Painel: DOF ligado, foco 4,25 m, f/2,8, sem motion blur.
        let settings = settings_com_lente(true, 4.25, 2.8, 0.0);
        let medium = passes_de_pos(&settings, Tier::Medium);
        assert!(medium.dof);
        assert!(!medium.motion_blur);
        let params = dof_params(&settings, Tier::Medium, [-0.1, 0.0]).expect("DOF ligado");
        assert!(params.enabled);
        assert_eq!(params.focus_m, 4.25);
        assert_eq!(params.f_number, 2.8);
        assert!(!params.focus_auto);
        assert_eq!(params.depth_ab, [-0.1, 0.0]);
        assert_eq!(params.taps, DOF_GATHER_TAPS_V1);
        assert!(params.is_enabled(1920, 1080));
        // Draft desliga o nó (`r_dof = 0` na §7.2); captura e high executam.
        assert!(!passes_de_pos(&settings, Tier::Draft).dof);
        assert_eq!(dof_params(&settings, Tier::Draft, [-0.1, 0.0]), None);
        assert!(passes_de_pos(&settings, Tier::High).dof);
        assert!(passes_de_pos(&settings, Tier::Capture).dof);
    }

    #[test]
    fn foco_automatico_zero_marca_a_flag_sem_readback() {
        // `focusDistance = 0` é o foco automático: `focus_m = 0` e `focus_auto = true` no uniform.
        let settings = settings_com_lente(true, 0.0, 5.6, 0.0);
        let params = dof_params(&settings, Tier::Medium, [-0.1, 0.0]).expect("DOF ligado");
        assert!(params.focus_auto);
        assert_eq!(params.focus_m, 0.0);
        assert_eq!(params.f_number, 5.6);
        // O uniform grava a flag em `depth_ab.z` (80 B, o mesmo layout do W13b).
        let uniform = render_post::dof::DofUniform::new(1920, 1080, &params);
        assert_eq!(uniform.depth_ab, [-0.1, 0.0, 1.0, 1.0]);
    }

    #[test]
    fn motion_blur_0_35_mapeia_para_1_75_por_cento_da_largura() {
        // `motionBlur` é a escala global `r_motionblur` (0..1): 0,35 × 5 % = 1,75 % da largura.
        let settings = settings_com_lente(false, 10.0, 5.6, 0.35);
        let passes = passes_de_pos(&settings, Tier::Medium);
        assert!(!passes.dof);
        assert!(passes.motion_blur);
        let motion = motion_blur_settings(&settings).expect("motion blur ligado");
        assert!(motion.enabled);
        assert_eq!(motion.shutter_degrees, 180.0);
        assert!((motion.screen_fraction - 0.0175).abs() < 1e-6, "{}", motion.screen_fraction);
        // Em 1920 px o teto da esteira é 33,6 px (0,0175 × 1920).
        let params = MotionBlurParams::new(1920, 1080, motion, Some((-0.1, 0.0)));
        assert_eq!(params.motion[0], 0.5, "180° / 360°");
        assert!((params.motion[1] - 33.6).abs() < 1e-4, "{}", params.motion[1]);
        assert_eq!(params.filter[2], 1.0);
        assert_eq!(params.depth, [-0.1, 0.0, 0.0, 0.0]);
        // O motion blur não é desligado pelo preset draft (sem evidência na §7.2).
        assert!(passes_de_pos(&settings, Tier::Draft).motion_blur);
    }

    #[test]
    fn dof_e_motion_blur_sao_independentes() {
        let ambos = settings_com_lente(true, 10.0, 5.6, 0.5);
        let passes = passes_de_pos(&ambos, Tier::Medium);
        assert!(passes.dof && passes.motion_blur);
        let so_blur = settings_com_lente(false, 10.0, 5.6, 0.5);
        let passes = passes_de_pos(&so_blur, Tier::Medium);
        assert!(!passes.dof && passes.motion_blur);
        assert_eq!(dof_params(&so_blur, Tier::Medium, [-0.1, 0.0]), None);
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

    #[test]
    fn nitidez_adaptativa_nasce_ligada_sem_ligar_a_grade() {
        // W76: o padrão do contrato é ligado com 0,4; a captura fixa a força "parado" (w = 0).
        let settings = RenderSettings::default();
        let passes = passes_de_pos(&settings, Tier::Medium);
        assert!(passes.sharpen, "padrão ligado");
        assert!(!passes.grade, "o CAS não é a grade de cor (saturação/vinheta)");
        let preview = sharpen_params(&settings, false).expect("ligada na prévia");
        assert_eq!(preview.strength, [0.4, 0.75, 1.0, 1.0]);
        let still = sharpen_params(&settings, true).expect("ligada na captura");
        assert_eq!(still.strength, [0.4, 0.75, 1.0, 0.0], "captura usa a força parado");

        // Desligar ou força 0 remove o nó.
        let mut off = RenderSettings::default();
        off.quality.sharpness = Some(render_core::settings::SharpnessSettings { enabled: false, strength: 0.4 });
        assert!(!passes_de_pos(&off, Tier::Medium).sharpen);
        assert_eq!(sharpen_params(&off, false), None);
        let mut zero = RenderSettings::default();
        zero.quality.sharpness = Some(render_core::settings::SharpnessSettings { enabled: true, strength: 0.0 });
        assert!(!passes_de_pos(&zero, Tier::Medium).sharpen);
        assert_eq!(sharpen_params(&zero, false), None);

        // A força do painel chega ao uniform sem escala.
        let mut strong = RenderSettings::default();
        strong.quality.sharpness = Some(render_core::settings::SharpnessSettings { enabled: true, strength: 0.9 });
        assert_eq!(sharpen_params(&strong, false).expect("ligada").strength, [0.9, 0.75, 1.0, 1.0]);
    }

    #[test]
    fn halo_das_lampadas_escala_bloom_e_desliga_no_zero() {
        use render_core::settings::LightingSettings;

        let mut settings = settings_neutro();
        settings.atmosphere.grade.bloom = 0.1;
        assert!(passes_de_pos(&settings, Tier::Medium).bloom_up);
        assert!((bloom_plan(&settings).intensity - 0.1).abs() < 1e-6);

        settings.lighting = Some(LightingSettings {
            lamp_halo: Some(0.0),
            ..LightingSettings::default()
        });
        assert!(!passes_de_pos(&settings, Tier::Medium).bloom_up);
        assert_eq!(bloom_plan(&settings).intensity, 0.0);

        settings.lighting = Some(LightingSettings {
            lamp_halo: Some(2.0),
            ..LightingSettings::default()
        });
        assert!(passes_de_pos(&settings, Tier::Medium).bloom_up);
        assert!((bloom_plan(&settings).intensity - 0.2).abs() < 1e-6);
    }

    #[test]
    fn photo_neutro_nao_ativa_bloom_e_starburst_prepara_piramide() {
        let mut settings = settings_neutro();
        assert_eq!(passes_de_pos(&settings, Tier::Medium), PassesDePos::nenhum());
        assert!(!photo_uses_bloom(&settings));

        settings.photo = Some(render_core::settings::PhotoSettings {
            lens_flare: 0.25,
            ..render_core::settings::PhotoSettings::default()
        });
        assert!(photo_uses_bloom(&settings));
        assert!(passes_de_pos(&settings, Tier::Medium).bloom_down);
    }

    #[test]
    fn bloom_noturno_escala_com_pre_exposicao_e_suaviza_intensidade() {
        let mut settings = settings_neutro();
        settings.atmosphere.grade.bloom = 0.1;
        // De dia com pre_exp_stops = 0 mantém exatamente o plano padrão.
        assert_eq!(bloom_plan_for_hdr(&settings, false, 0.0, 1.0, None), bloom_plan_for(&settings, false));
        // À noite com auto-exposição em EV efetivo -2,9 (pré-exposição 4096×): limiar sobe (+5,0 stops), mips compactos e intensidade ultra-suave preservando o disco de 0,5°.
        let noite_auto = bloom_plan_for_hdr(&settings, false, 12.0, 0.0, Some(-2.9));
        let expected_thresh = bloom_threshold_for_ev(-2.9 + 5.0);
        assert!((noite_auto.threshold - expected_thresh).abs() < 1e-4, "threshold = {}", noite_auto.threshold);
        assert!((noite_auto.intensity - 0.1 * 0.002).abs() < 1e-7, "intensity = {}", noite_auto.intensity);
        assert_eq!(noite_auto.mips, 4);
        // Em manual com pre_exp_stops = 12 e EV 0: acompanha 12 + 5,0 stops.
        let noite_manual = bloom_plan_for_hdr(&settings, false, 12.0, 0.0, None);
        assert!((noite_manual.threshold - bloom_threshold_for_ev(17.0)).abs() < 1e-1);
    }
}
