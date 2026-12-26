//! Parâmetros do `tonemap`.
//!
//! Subconjunto declarado de `ToneParams` (`SPEC-POST-AA-LENTE §9.3`): exposição (manual ou a
//! medida pelo passe `exposure`, F2.6b), saturação e vinheta (em linear, antes do ACES) e a escala
//! do ACES Hill; não há bloom, grade de tint nem aberração. A lista completa é F2/F3 e não vira
//! campo morto aqui.
//!
//! Nenhum número estrutural novo: a exposição vem de `settings.atmosphere.exposure` e as matrizes
//! e o fit do ACES ficam no WGSL (espelho em `tonemap_cpu.rs`), não em constante de cena.

use bytemuck::{Pod, Zeroable};

/// Escala de entrada do ACES Hill (`v = toneMapScale · c`): o `2,0` do original, explícito no uniform.
// spec: SPEC-COLOR-MANAGEMENT §7.2 item 6
pub const TONE_MAP_SCALE_DEFAULT: f32 = 2.0;

/// Calibração da exposição `1/(1,2·2^EV)` (manual e automática).
// spec: SPEC-POST-AA-LENTE §9.3 — fator 1,2 (B5); SPEC-ATMOSFERA-V2 §5.2 — mesma `1/(1,2·2^EV)`.
pub const EXPOSURE_CALIBRATION: f32 = 1.2;

/// Bins do histograma de luminância do passe `exposure`.
// spec: SPEC-ATMOSFERA-V2 §5.2 — histograma de 64 bins (0,52 stop por bin).
pub const HIST_BINS: usize = 64;

/// Escala de `bin(u)`: `u = log2(L)·0,03 + 0,556`; `bin = floor(64·u)`, com faixa 2^-18,5 … 2^14,8.
// spec: SPEC-ATMOSFERA-V2 §5.2 — `bin(u)`: u = log2(L)·0,03 + 0,556.
pub const HIST_LOG2_SCALE: f32 = 0.03;

/// Deslocamento de `bin(u)` (ver [`HIST_LOG2_SCALE`]).
// spec: SPEC-ATMOSFERA-V2 §5.2 — `bin(u)`: offset 0,556.
pub const HIST_LOG2_OFFSET: f32 = 0.556;

/// Percentil baixo da média log: a média é entre P40 e P90 (ficha W52).
// spec: SPEC-ATMOSFERA-V2 §5.2 — média entre os percentis 0,40 e 0,90 (baixo).
pub const EXPOSURE_PCT_LOW: f32 = 0.40;

/// Percentil alto da média log: a média é entre P40 e P90, rejeitando as altas luzes (ficha W52).
/// Fontes e janelas deixam de dominar a medição; o teto anterior (P99,5) era puxado por elas.
// spec: ficha W52 (2026-11-26) — rejeição do percentil superior (P90) na média log.
// spec: SPEC-ATMOSFERA-V2 §5.2 — média entre percentis (o alto muda para 0,90 por esta ficha).
pub const EXPOSURE_PCT_HIGH: f32 = 0.90;

/// Sigma da gaussiana de ponderação central, em coordenadas normalizadas por meia-largura/altura
/// (`0,5` = o centro pesa 1 e o canto `exp(−4) ≈ 0,018`).
// spec: ficha W52 (2026-11-26) — medição ponderada ao centro (gaussiana, estilo Enscape).
pub const EXPOSURE_CENTER_SIGMA: f32 = 0.5;

/// Escala inteira do peso central no histograma (`64` = centro 64, canto 1; o total de um frame de
/// 64 MP ainda cabe em `u32`).
// spec: ficha W52 (2026-11-26) — peso fixo em ponto (soma atômica no histórico da GPU).
pub const EXPOSURE_CENTER_WEIGHT_SCALE: f32 = 64.0;

/// Viés do modo interior, em EV, somado ao EV-alvo (positivo clareia o interior).
// spec: ficha W52 (2026-11-26) — modo interior = viés de +1 EV.
pub const EXPOSURE_INTERIOR_BIAS_EV: f32 = 1.0;

/// Teto da compensação automática no modo interior, em módulo (menor que os 5 EV do modo auto).
// spec: ficha W52 (2026-11-26) — modo interior = teto de compensação menor.
pub const EXPOSURE_INTERIOR_EV_LIMIT: f32 = 3.0;

/// Teto de **clareamento** do EV aplicado, em stops: a auto-exposição deixa de clarear além disto
/// quando a câmera está dentro de um volume fechado (fichas W66/W70). Diferente do
/// [`EXPOSURE_INTERIOR_EV_LIMIT`] (que limita só a compensação da cena e, com o desvio de calibração
/// de 1,34 e o viés de 1,0, ainda chegava a 5,34 EV aplicados), este vale para o EV final.
// spec: ficha W66 (2026-11-27) §Causa (exposição) — a W66 fixou 3,0. Ela removeu o véu, mas a
// `v3-cena1` (casa fechada, 14h20) saiu com lum 62/255: o teto de 3,0 aplicados travava o clareamento.
// spec: ficha W70 (2026-11-27) §calibração — 4,5 aplicados (+1,5 stop ⇒ multiplicador ×2,83) levam a
// captura de 62 para ≈118 de média (alvo 110–135), mantendo o contraste: o teto é só exposição, não
// reintroduz os termos de céu sem oclusão que causavam o véu (esses seguem em 12 %).
pub const EXPOSURE_INTERIOR_APPLIED_EV_LIMIT: f32 = 4.5;

/// Assimetria da adaptação: se a cena clareia (exposição-alvo menor), a retenção vira `a^3,75`.
// spec: SPEC-ATMOSFERA-V2 §5.2 — `a ← a^3,75` quando o alvo escurece a exposição (olho mais lento ao clarear).
pub const EXPOSURE_ASYMMETRY: f32 = 3.75;

/// Passo de tempo da adaptação: 60 fps fixos, sem relógio (determinismo, rule 10).
// spec: PLANO-F2 §2.6 — EV converge em ≤ 60 frames a 60 fps (alvo da prévia).
pub const EXPOSURE_FRAME_DT_S: f32 = 1.0 / 60.0;

/// Tolerância (EV) para a prévia considerar a auto-exposição convergida e parar de se rearmar.
// spec: ficha W32 (2026-11-26) — 0,05 EV fica abaixo do degrau visível do tonemap e evita girar a prévia para sempre.
pub const EXPOSURE_SETTLE_EV: f32 = 0.05;

/// Desvio de calibração do alvo automático, em stops: o alvo efetivo é `target·2^(offset)`.
/// Fonte: calibração contra a exposição manual EV 0 nas cenas REF-praca sol-baixo (17h30) e sol-alto
/// (12h), ficha F2.6b. A spec pede alvo 18 % cinza (`SPEC-ATMOSFERA-V2 §5.2`, `SCHEMAS`), que mede a
/// média log com o chão ao sol e dá exposição ~1,9 stop abaixo da manual nessa cena. O céu não é a
/// causa (medido: excluí-lo deixa a cena ensolarada ainda mais clara na medição).
// fonte: calibração F2.6b (relatório) — desvio de SPEC-ATMOSFERA-V2 §5.2 (alvo 18 %), justificado pela medição.
pub const EXPOSURE_KEY_OFFSET_STOPS: f32 = 1.34;

/// Limite de EV da compensação e do teto do multiplicador (faixa de `atmosphere.exposure.ev`).
// spec: SCHEMAS (tabela `atmosphere.exposure`): ev em −5…+5.
pub const EXPOSURE_EV_LIMIT: f32 = 5.0;
// fonte: teste do dono em 2026-11-24 — com ±5 EV a auto-exposição clareava a noite até parecer dia; com o sol abaixo do
// horizonte o ganho/atenuação automático fica limitado a este valor (interpolado até `EXPOSURE_EV_LIMIT` de dia).
pub const EXPOSURE_NIGHT_EV_LIMIT: f32 = 1.0;

/// Uniform do passe de tonemap (96 bytes = `4 f32` + `5 × vec4`, `std140`-compatível).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ToneParams {
    /// Multiplicador linear: `1/(1,2·2^EV)` (`SPEC-POST §9.3`); EV maior escurece a cena.
    pub exposure: f32,
    /// 0 = cinza, 1 = original. Aplicada em linear, antes do ACES.
    pub saturation: f32,
    /// 0 = sem vinheta, 1 = escurece os cantos. Aplicada em linear, antes do ACES.
    pub vignette: f32,
    /// Escala de entrada do ACES Hill (default [`TONE_MAP_SCALE_DEFAULT`]).
    pub tone_map_scale: f32,
    /// Composição do bloom (`SPEC-POST-AA-LENTE §2.4`): `x` = peso `k` de `c + bloom·k`;
    /// `yzw` reservado. `x = 0` desliga a soma e o shader não lê a textura de bloom.
    pub bloom: [f32; 4],
    /// W36: `x` = índice da amostra do dither (0 na prévia; 0..N no still, cuja média cancela o
    /// ruído); `y` = nitidez RCAS (`G-upscale`); `z` = dither desligado; `w` = efeitos do sol empacotados ([`pack_sun_fx`]).
    // fonte: ficha W36 (2026-11-26) — dither determinístico por amostra na captura.
    pub dither: [f32; 4],
    /// Ganho RGB do balanço de branco automático (`G-foto`, padrão `[1, 1, 1, 1]`).
    pub awb_gain: [f32; 4],
    /// Aparência fotográfica (`G-foto`): `[local_tonemap, tone_curve (0=ACES,1=AgX), look_strength, film_grain]`.
    pub photo: [f32; 4],
    /// Efeitos físicos de lente (`G-foto`): `[chromatic_aberration, lens_flare, grain_seed, god_rays]`.
    pub lens_fx: [f32; 4],
}

/// Empacota brilho, estrela e reflexos do sol (0..1 cada, 8 bits) num inteiro exato de f32 (`dither.w`; o shader
/// desempacota). Cabe nos 24 bits da mantissa; evita crescer o uniform de 96 B.
#[must_use]
pub fn pack_sun_fx(glow: f64, star: f64, ghosts: f64) -> f32 {
    // fonte: 8 bits por efeito (255 = 1,0).
    let q = |v: f64| (v.clamp(0.0, 1.0) * 255.0).round() as u32;
    (q(glow) | (q(star) << 8) | (q(ghosts) << 16)) as f32
}

impl ToneParams {
    /// Deriva do settings sem clamp (a validação de `SCHEMAS §1` já recusou fora de faixa).
    #[must_use]
    pub fn from_settings(settings: &render_core::settings::RenderSettings) -> Self {
        let ev = settings.atmosphere.exposure.ev as f32;
        let p = settings.effective_photo();
        let tone_curve_id = match p.tone_curve {
            render_core::settings::ToneCurve::Aces => 0.0,
            render_core::settings::ToneCurve::Agx => 1.0,
        };
        let look_strength = match p.color_look {
            render_core::settings::ColorLook::Neutral => 0.0,
            _ => p.color_look_strength as f32,
        };
        Self {
            // spec: SPEC-POST-AA-LENTE §9.3 — multiplicador linear `1/(1,2·2^EV)` (B5).
            exposure: 1.0 / (EXPOSURE_CALIBRATION * ev.exp2()),
            saturation: settings.atmosphere.grade.saturation as f32,
            vignette: settings.atmosphere.grade.vignette as f32,
            tone_map_scale: TONE_MAP_SCALE_DEFAULT,
            // spec: SPEC-POST-AA-LENTE §2.4 — peso do bloom somado ao HDR antes do tonemap.
            bloom: [settings.effective_bloom(), 0.0, 0.0, 0.0],
            // W36: a prévia usa a amostra 0 (padrão de dither fixo); o still sobrescreve por quadro.
            // fonte: ficha W36 (2026-11-26).
            dither: [
                0.0,
                0.0,
                0.0,
                pack_sun_fx(p.effective_sun_glow(), p.effective_sun_star(), p.effective_sun_ghosts()),
            ],
            awb_gain: [1.0, 1.0, 1.0, 1.0],
            photo: [p.local_tonemap as f32, tone_curve_id, look_strength, p.film_grain as f32],
            lens_fx: [
                p.chromatic_aberration as f32,
                p.lens_flare as f32,
                0.0,
                p.god_rays.unwrap_or(0.0).clamp(0.0, 1.0) as f32,
            ],
        }
    }

    /// Posição do sol na tela para os efeitos de lente dependentes do ângulo (`bloom.yzw`, reservados até aqui):
    /// `ndc` = centro do sol em coordenadas normalizadas (`-1..1`, y para cima) e `radius_frac` = raio aparente do disco como
    /// fração da altura da imagem. `None` (ou raio 0) desliga: o shader volta ao starburst fixo anterior.
    #[must_use]
    pub fn with_sun_fx(mut self, sun: Option<([f32; 2], f32)>) -> Self {
        match sun {
            Some((ndc, radius_frac)) if radius_frac > 0.0 && ndc[0].is_finite() && ndc[1].is_finite() => {
                self.bloom[1] = ndc[0];
                self.bloom[2] = ndc[1];
                self.bloom[3] = radius_frac;
            }
            _ => {
                self.bloom[1] = 0.0;
                self.bloom[2] = 0.0;
                self.bloom[3] = 0.0;
            }
        }
        self
    }

    /// Mesmo uniform com a semente do grão de filme atualizada (`G-foto`).
    #[must_use]
    pub fn with_grain_seed(mut self, seed: f32) -> Self {
        self.lens_fx[2] = seed;
        self
    }

    /// Mesmo uniform com o multiplicador de um EV congelado (`EV = −log2(1,2·m)`), mantendo
    /// saturação, vinheta e escala do ACES. Usado pelo still que reutiliza o EV do primeiro quadro.
    #[must_use]
    pub fn with_exposure_ev(self, ev: f32) -> Self {
        Self {
            // spec: SPEC-POST-AA-LENTE §9.3 — multiplicador linear `1/(1,2·2^EV)` (B5).
            exposure: 1.0 / (EXPOSURE_CALIBRATION * ev.exp2()),
            ..self
        }
    }

    /// Zera a saturação e a vinheta do tonemap: quem cuida delas é a grade (`render_post::grade`).
    /// Mantém exposição, escala do ACES e o peso do bloom. Com os controles neutros o resultado é
    /// o mesmo uniform que `from_settings` já produziria (saturação 1, vinheta 0).
    #[must_use]
    pub fn without_grade_look(self) -> Self {
        Self {
            saturation: 1.0,
            vignette: 0.0,
            ..self
        }
    }

    /// Empacota supressão de dither (bit 0), aparência noturna 0..1 (bits 1..8) e compressão regional
    /// de claros 0..1 (bits 9..16) em `dither[2]`.
    /// Quando `strength <= 0.0` e `highlight_compress == 0`, mantém exatamente `0.0` ou `1.0` como antes.
    #[must_use]
    pub fn with_night_look(mut self, suppress_bayer: bool, strength: f32) -> Self {
        let s = strength.clamp(0.0, 1.0);
        let bit0 = u32::from(suppress_bayer);
        let high = (self.dither[2].max(0.0).round() as u32) & !0x1FFu32;
        let low = if s <= 0.0 {
            bit0
        } else {
            // fonte: campo de 8 bits (1..8) de `dither[2]`: 255 = 1,0.
            let q = (s * 255.0).round() as u32;
            bit0 | (q.max(1) << 1)
        };
        self.dither[2] = (high | low) as f32;
        self
    }

    /// Empacota compressão regional de claros 0..1 (bits 9..16) em `dither[2]`.
    #[must_use]
    pub fn with_highlight_compress(mut self, strength: f32) -> Self {
        let s = strength.clamp(0.0, 1.0);
        // fonte: campo de 8 bits (9..16) de `dither[2]`: 255 = 1,0.
        let q = (s * 255.0).round() as u32;
        let cur = self.dither[2].max(0.0).round() as u32;
        let keep = cur & !(0xFFu32 << 9);
        self.dither[2] = (keep | (q << 9)) as f32;
        self
    }

    /// Empacota balanço de branco parcial para luz quente ~2700 K 0..1 (bits 17..23) em `dither[2]`.
    #[must_use]
    pub fn with_warm_wb(mut self, strength: f32) -> Self {
        let s = strength.clamp(0.0, 1.0);
        // fonte: campo de 7 bits (17..23) de `dither[2]`: 127 = 1,0.
        let q = (s * 127.0).round() as u32;
        let cur = self.dither[2].max(0.0).round() as u32;
        let keep = cur & !(0x7Fu32 << 17);
        // fonte: campo de 7 bits a partir do bit 17 de `dither[2]`.
        self.dither[2] = (keep | (q << 17)) as f32;
        self
    }

    /// Ativa nitidez leve anti-ringing (`tone.dither.y`) direto no passe `tonemap` quando a prévia
    /// usa escala reduzida (`G-upscale`), evitando uma passada intermediária inteira em VRAM.
    #[must_use]
    pub fn with_rcas(mut self, sharpness: f32) -> Self {
        self.dither[1] = sharpness.clamp(0.0, 1.0);
        self
    }
}

/// Amostras da sequência de jitter do TAA (Halton(2,3), índices `1..=8`, ciclando).
// spec: ROADMAP-V1 E7 (F4.5) — jitter de TAA com 8 amostras por ciclo (ficha F4.5 §1).
pub const TAA_HALTON_SAMPLES: u32 = 8;
/// Quantas amostras jitteradas o still acumula (média determinística). O `QualityPlan` ainda não
/// tem esse campo, então vale o 16 da ficha F4.5 §3.
// spec: ficha F4.5 §3 — still acumula N = 16 frames jitterados quando o QualityPlan não define N.
pub const CAPTURE_JITTER_SAMPLES: u32 = 16;
/// Largura do bounding box do histórico em desvios-padrão (`mean ± σ·stddev`, em YCoCg).
// spec: SPEC-POST-AA-LENTE §5.2 passo 6 — BB_SIGMA = 1,0 (clamp de variância, não min/max).
pub const TAA_BB_SIGMA: f32 = 1.0;
/// σ enviado no modo progressivo em repouso (`>= 16` pula o clamp 3×3 sem desligar a rejeição por
/// profundidade, para acumular amostras jitteradas sem perder detalhe sub-pixel).
// fonte: ficha G-repouso — acumulação progressiva da prévia com câmera/cena paradas.
pub const TAA_PROGRESSIVE_BB_SIGMA: f32 = 32.0;
/// Quantas amostras únicas da sequência Halton(2,3) o refino em repouso percorre antes de ciclar.
// fonte: ficha G-repouso — 64 posições sub-pixel distintas na acumulação estacionária.
pub const TAA_PROGRESSIVE_HALTON_SAMPLES: u32 = 64;
/// Peso do frame novo quando a câmera está parada (histórico domina; acumula o sub-pixel).
// spec: SPEC-POST-AA-LENTE §9.7 — peso do frame novo com histórico dominante (ficha F4.5 §2: α = 0,1).
pub const TAA_ALPHA_STILL: f32 = 0.1;
/// Acréscimo do peso do frame novo por pixel de movimento (velocidade em px).
// spec: SPEC-POST-AA-LENTE §9.7 — peso do frame novo cresce com o movimento (ficha F4.5 §2).
pub const TAA_ALPHA_PER_PX: f32 = 0.1;
/// Teto do peso do frame novo, atingido com movimento rápido.
// spec: SPEC-POST-AA-LENTE §9.7 — teto do feedback; valor escolhido pelo Hestia (ficha F4.5 §2).
pub const TAA_ALPHA_MAX: f32 = 0.5;
/// Rejeição do histórico quando a profundidade muda mais que esta fração da profundidade atual.
// spec: ficha F4.5 §2 — rejeição por mudança de profundidade (10 % relativo).
pub const TAA_DEPTH_REJECT_REL: f32 = 0.1;
/// Salto de câmera (em metros entre frames) que reinicia o histórico.
// spec: ficha F4.5 §2 — teletransporte de câmera > limiar (2 m por frame; decisão do Hestia).
pub const TAA_CAMERA_JUMP_M: f32 = 2.0;

/// Tolerância mínima em pixels para considerar o render menor que a exibição (`upscale` ativo).
// spec: ficha G-upscale (2026-11-28) — limiar de diferença sub-pixel entre entradas e saída.
const UPSCALE_DIM_EPS_PX: f32 = 0.5;
/// Metade do espaço NDC (`[-1, 1]` tem amplitude `2`) para converter jitter em texels.
// spec: SPEC-POST-AA-LENTE §5.2 — fator 0,5 entre coordenada NDC e texels.
const UPSCALE_NDC_HALF: f32 = 0.5;

/// Força padrão da nitidez adaptativa (Render › Qualidade › Nitidez).
// spec: ficha W76 §Configuração — força padrão 0,4 na faixa 0…1.
pub const SHARPEN_STRENGTH_DEFAULT: f32 = 0.4;
/// Fator da força com a câmera parada: 75 % da força do painel (o histórico do TAA está cheio).
// spec: ficha W76 §força — força menor parado.
pub const SHARPEN_STILL_FACTOR: f32 = 0.75;
/// Fator da força em movimento rápido (α do TAA no teto): força cheia do painel.
// spec: ficha W76 §força — força maior em movimento (histórico do TAA com peso menor).
pub const SHARPEN_MOTION_FACTOR: f32 = 1.0;
/// Piso de contraste relativo local (2 %): abaixo dele o afiamento é zero (ruído/chapado).
// spec: ficha W76 §força — nunca afiar ruído/serrilhado: limite por contraste local.
pub const SHARPEN_NOISE_FLOOR: f32 = 0.02;
/// Divisor do pico do CAS com a força no mínimo (publicado: `mix(8, 5, força)`).
// spec: AMD FidelityFX CAS (algoritmo público) — pico = −1/mix(8, 5, força).
pub const SHARPEN_CAS_PEAK_WEAK: f32 = 8.0;
/// Divisor do pico do CAS com a força no máximo (peso maior e afiamento mais forte).
// spec: AMD FidelityFX CAS (algoritmo público) — pico = −1/mix(8, 5, força).
pub const SHARPEN_CAS_PEAK_STRONG: f32 = 5.0;
/// Guarda do divisor do contraste local na generalização HDR (evita divisão por zero em preto).
// spec: ficha W76 §força — `mn/mx` do CAS estendido ao HDR (mx pode passar de 1).
pub const SHARPEN_SIGNAL_EPS: f32 = 1e-6;
/// Razão HDR máxima/mínima na vizinhança em que o CAS começa a recuar em bordas de alto alcance.
// fonte: ficha G-profissional (item f) — borda janela/céu no HDR linear gerava halo preto e desvio cromático no CAS.
pub const SHARPEN_HDR_EDGE_RATIO_START: f32 = 4.0;
/// Razão HDR máxima/mínima a partir da qual o afiamento zera na borda para evitar ringing no HDR.
// fonte: ficha G-profissional (item f) — desliga CAS em transições bruscas de janela/especular (>= 12×).
pub const SHARPEN_HDR_EDGE_RATIO_END: f32 = 12.0;
/// Piso relativo do undershoot permitido pelo CAS sobre o pixel central (evita pontos pretos em bordas).
// fonte: ficha G-profissional (item f) — limita escurecimento do CAS a 65 % da amostra original.
pub const SHARPEN_UNDERSHOOT_FLOOR: f32 = 0.65;
/// Teto relativo do overshoot permitido pelo CAS sobre o pixel central (evita amplificação de fireflies).
// fonte: ficha G-profissional (item f) — limita realce do CAS a 135 % da amostra original.
pub const SHARPEN_OVERSHOOT_CEIL: f32 = 1.35;

/// Uniform do passe `taa` (144 B = 5 × vec4 + mat4, `std140`-compatível).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct TaaParams {
    /// `(largura_saida, altura_saida, 1/largura_saida, 1/altura_saida)`.
    pub size: [f32; 4],
    /// `(largura_render, altura_render, 1/largura_render, 1/altura_render)`.
    pub src_size: [f32; 4],
    /// `(α parado, α por px de movimento, α máximo, σ do bounding box)`.
    pub alpha: [f32; 4],
    /// `(a, b)` de `z = −a/(d − b)`, rejeição relativa de profundidade, `reset` (1 = sem histórico).
    pub depth: [f32; 4],
    /// `(upscaling 0/1, nitidez RCAS, jitter_x_px, jitter_y_px)` em texels da entrada.
    pub upscale: [f32; 4],
    /// Reprojeção do céu (profundidade far, sem velocidade do GBuffer): `prev_unj · inv(cur_unj)`.
    pub reproj: [[f32; 4]; 4],
}

impl TaaParams {
    /// Parâmetros do frame: `depth_ab` é o `(a, b)` de `Camera::depth_reconstruction`.
    #[must_use]
    pub fn new(width: u32, height: u32, depth_ab: (f32, f32), reset: bool, reproj: [[f32; 4]; 4]) -> Self {
        let w = width.max(1) as f32;
        let h = height.max(1) as f32;
        let size = [w, h, 1.0 / w, 1.0 / h];
        Self {
            size,
            src_size: size,
            alpha: [TAA_ALPHA_STILL, TAA_ALPHA_PER_PX, TAA_ALPHA_MAX, TAA_BB_SIGMA],
            depth: [depth_ab.0, depth_ab.1, TAA_DEPTH_REJECT_REL, if reset { 1.0 } else { 0.0 }],
            upscale: [0.0; 4],
            reproj,
        }
    }

    /// Configura reconstrução temporal estilo FSR 2 quando o render interno é menor que a saída.
    #[must_use]
    pub fn with_upscale(mut self, src_width: u32, src_height: u32, jitter_ndc: [f32; 2], rcas_sharpness: f32) -> Self {
        let sw = src_width.max(1) as f32;
        let sh = src_height.max(1) as f32;
        self.src_size = [sw, sh, 1.0 / sw, 1.0 / sh];
        let active = if (sw - self.size[0]).abs() > UPSCALE_DIM_EPS_PX || (sh - self.size[1]).abs() > UPSCALE_DIM_EPS_PX {
            1.0
        } else {
            0.0
        };
        if active > UPSCALE_DIM_EPS_PX {
            self.alpha[0] = crate::upscale_cpu::UPSCALE_HISTORY_MIN_ALPHA;
            self.alpha[1] = crate::upscale_cpu::UPSCALE_HISTORY_MOTION_GAIN;
            self.depth[2] = crate::upscale_cpu::UPSCALE_DISOCCLUSION_REL;
        }
        // Jitter NDC (+x direita, +y cima) convertido para deslocamento em texels de entrada.
        self.upscale = [
            active,
            rcas_sharpness.clamp(0.0, 1.0),
            jitter_ndc[0] * UPSCALE_NDC_HALF * sw,
            -jitter_ndc[1] * UPSCALE_NDC_HALF * sh,
        ];
        self
    }

    /// Ajusta `α_parado` e `σ` do bounding box para acumulação progressiva em repouso.
    #[must_use]
    pub fn with_progressive(mut self, alpha_still: f32, bb_sigma: f32) -> Self {
        let alpha = alpha_still.clamp(0.0, 1.0);
        self.alpha[0] = alpha;
        self.alpha[2] = self.alpha[2].max(alpha);
        self.alpha[3] = bb_sigma;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn efeitos_do_sol_empacotam_e_ausente_usa_os_padroes() {
        let settings = render_core::settings::RenderSettings::default();
        let packed = ToneParams::from_settings(&settings).dither[3] as u32;
        // fonte: `pack_sun_fx` com os padrões (0,5; 0,5; 0,25) em 8 bits.
        assert_eq!(packed & 255, 128); // brilho 0,5
        assert_eq!((packed >> 8) & 255, 128); // estrela 0,5
        assert_eq!((packed >> 16) & 255, 64); // reflexos 0,25
        let photo = render_core::settings::PhotoSettings {
            sun_glow: Some(1.0),
            sun_star: Some(0.0),
            sun_ghosts: Some(1.0),
            ..Default::default()
        };
        let mut s = settings;
        s.photo = Some(photo);
        let packed = ToneParams::from_settings(&s).dither[3] as u32;
        // fonte: `pack_sun_fx`, 8 bits por efeito (255 = 1,0).
        assert_eq!((packed & 255, (packed >> 8) & 255, (packed >> 16) & 255), (255, 0, 255));
    }

    #[test]
    fn raios_de_luz_vao_para_lens_fx_w_e_ausente_desliga() {
        let mut settings = render_core::settings::RenderSettings::default();
        assert_eq!(ToneParams::from_settings(&settings).lens_fx[3], 0.0);
        settings.photo = Some(render_core::settings::PhotoSettings {
            // fonte: valor arbitrário de entrada do teste.
            god_rays: Some(0.6),
            ..Default::default()
        });
        // fonte: valor de entrada deste teste, repassado sem mudança; 7,0 fora de faixa satura em 1.
        assert!((ToneParams::from_settings(&settings).lens_fx[3] - 0.6).abs() < 1e-6);
        settings.photo = Some(render_core::settings::PhotoSettings {
            god_rays: Some(7.0),
            ..Default::default()
        });
        assert_eq!(ToneParams::from_settings(&settings).lens_fx[3], 1.0);
    }

    #[test]
    fn uniforme_tem_96_bytes_como_o_shader() {
        // spec: SPEC-POST-AA-LENTE §9.3 + G-foto — uniform de 96 B (4 f32 + 5 × vec4),
        // mesmo layout de `struct Tone` no WGSL.
        assert_eq!(std::mem::size_of::<ToneParams>(), 96);
    }

    #[test]
    fn uniforme_do_taa_tem_144_bytes_como_o_shader() {
        // spec: ficha F4.5 §2 + G-upscale — uniform do TAA: 5 × vec4 + mat4 (144 B).
        assert_eq!(std::mem::size_of::<TaaParams>(), 144);
    }

    #[test]
    fn ev_zero_aplica_a_escala_de_1_2_da_spec() {
        let mut settings = render_core::settings::RenderSettings::default();
        settings.atmosphere.exposure.ev = 0.0;
        // spec: SPEC-POST-AA-LENTE §9.3 — EV 0 → 1/(1,2·1) = 0,833… (B5).
        assert!((ToneParams::from_settings(&settings).exposure - 1.0 / 1.2).abs() < 1e-6);
        settings.atmosphere.exposure.ev = 1.0;
        // spec: SPEC-POST-AA-LENTE §9.3 — EV maior escurece: 1/(1,2·2).
        let expected = 1.0 / (1.2 * 2.0);
        assert!((ToneParams::from_settings(&settings).exposure - expected).abs() < 1e-6);
        // spec: SPEC-COLOR-MANAGEMENT §7.2 item 6 — escala do ACES Hill default 2,0 (literal).
        assert_eq!(ToneParams::from_settings(&settings).tone_map_scale, 2.0);
    }

    #[test]
    fn uniforme_leva_o_peso_do_bloom_do_projeto() {
        let mut settings = render_core::settings::RenderSettings::default();
        // spec: SPEC-POST-AA-LENTE §2.4 — peso `k` = 0,5 é o valor do exemplo da spec (só prova o encaminhamento).
        settings.atmosphere.grade.bloom = 0.5;
        // spec: SPEC-POST-AA-LENTE §2.4 — o peso `k` é o `grade.bloom`, em x; o resto é reservado.
        assert_eq!(ToneParams::from_settings(&settings).bloom, [0.5, 0.0, 0.0, 0.0]);
        settings.atmosphere.grade.bloom = 0.0;
        assert_eq!(ToneParams::from_settings(&settings).bloom, [0.0; 4]);
        // `without_grade_look` não mexe no peso do bloom (a composição continua no tonemap).
        assert_eq!(
            ToneParams::from_settings(&settings).bloom,
            ToneParams::from_settings(&settings).without_grade_look().bloom
        );
    }

    #[test]
    fn night_look_empacota_sem_alterar_caminho_diurno() {
        let base = ToneParams::from_settings(&render_core::settings::RenderSettings::default());
        assert_eq!(base.with_night_look(false, 0.0).dither[2], 0.0);
        assert_eq!(base.with_night_look(true, 0.0).dither[2], 1.0);
        let on = base.with_night_look(false, 1.0).dither[2] as u32;
        assert_eq!(on & 1, 0);
        // fonte: campos de bits do uniform; força do night look em 8 bits (255 = 1,0).
        assert_eq!(on >> 1, 255);
        // fonte: campos de bits do uniform; força do night look nos bits 1..8 (metade de 255).
        let both = base.with_night_look(true, 0.5).dither[2] as u32;
        assert_eq!(both & 1, 1);
        assert!((both >> 1) >= 127);
    }

    #[test]
    fn highlight_compress_e_warm_wb_empacotam_sem_conflito_com_night_look() {
        let base = ToneParams::from_settings(&render_core::settings::RenderSettings::default());
        let packed = base
            // fonte: campos de bits do uniform; mesmas larguras e posições das funções `with_*` acima.
            .with_night_look(true, 0.5)
            .with_highlight_compress(0.95)
            .with_warm_wb(0.85);
        let bits = packed.dither[2] as u32;
        assert_eq!(bits & 1, 1, "bit de night_look invertido preservado");
        // fonte: campos de 8 bits (1..8 e 9..16) e de 7 bits (17..23) de `dither[2]`; pisos = valor × máximo do campo.
        assert_eq!((bits >> 1) & 0xFF, 128, "força do night_look preservada em bits 1..8");
        assert!(((bits >> 9) & 0xFF) >= 240, "highlight_compress nos bits 9..16");
        assert!(((bits >> 17) & 0x7F) >= 106, "warm_wb nos bits 17..23");
    }
}
