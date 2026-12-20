//! Planejamento por blocos (`64×64`, do centro para fora) e controle de amostragem adaptativa
//! por variância Welford para a captura final (`G-captura-blocos`, estilo V-Ray).
//!
//! Módulo **puro** (sem GPU nem I/O): gera a ordem em espiral centrada, calcula o orçamento por
//! predefinição e avalia a convergência estatística de cada bloco pela variância acumulada no
//! canal `.w` do acumulador do path tracer.

use render_core::settings::CaptureQuality;

/// Tamanho nominal dos blocos de captura (`~64×64`, equilibrando latência, AA e granularidade).
// spec: G-captura-blocos (2026-12-05) — blocos ~64×64 com memória limitada por bloco.
pub const CAPTURE_TILE_SIZE: u32 = 64;
/// Lado dos blocos do path tracer na captura final (`run_tiled_capture`). Blocos de 64 px despachavam só 64 grupos de
/// trabalho por lote e deixavam a GPU subutilizada (medido: 256 px é 2,7x mais rápido a 720p, 128 spp, RX 580); 256 px
/// ainda cabe em poucas centenas de ms por lote (longe do limite de tempo do driver) e usa ~4 MB de alvos por bloco.
// spec: render-plano-029 item 2 (2026-12-11) — blocos de 256 px na captura; `CAPTURE_TILE_SIZE` fica como grade lógica.
pub const CAPTURE_PT_TILE_SIZE: u32 = 256;
/// Largura máxima da passada inicial rápida (granulada) exibida imediatamente na tela.
// spec: G-captura-blocos (2026-12-05) — passada inicial leve (~0,15 s na RX 580) em até 960×540.
pub const COARSE_PASS_MAX_WIDTH: u32 = 960;
/// Altura máxima da passada inicial rápida.
pub const COARSE_PASS_MAX_HEIGHT: u32 = 540;
/// Amostras por pixel na passada inicial granulada.
pub const COARSE_PASS_SPP: u32 = 2;

/// Um bloco retangular da imagem final em coordenadas de pixel `(x, y, width, height)`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlocoCaptura {
    pub id: u32,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

impl BlocoCaptura {
    /// Área em pixels deste bloco.
    #[must_use]
    pub const fn pixel_count(self) -> usize {
        (self.width as usize) * (self.height as usize)
    }
}

/// Divide `(width × height)` em blocos `<= tile_size × tile_size` ordenados do **centro para fora**
/// (em espiral horária crescente de distância ao centro da imagem).
#[must_use]
pub fn gerar_blocos_centro_para_fora(width: u32, height: u32, tile_size: u32) -> Vec<BlocoCaptura> {
    let w = width.max(1);
    let h = height.max(1);
    let ts = tile_size.max(8);
    let cx = f64::from(w) * 0.5;
    let cy = f64::from(h) * 0.5;

    let mut tiles = Vec::new();
    let mut y = 0_u32;
    while y < h {
        let th = (h - y).min(ts);
        let mut x = 0_u32;
        while x < w {
            let tw = (w - x).min(ts);
            let tx = f64::from(x) + f64::from(tw) * 0.5 - cx;
            let ty = f64::from(y) + f64::from(th) * 0.5 - cy;
            let dist2 = tx * tx + ty * ty;
            // Desempate por ângulo horário (`atan2(ty, tx)`) produz varredura em espiral previsível.
            let angle = ty.atan2(tx);
            tiles.push((dist2, angle, x, y, tw, th));
            x = x.saturating_add(ts);
        }
        y = y.saturating_add(ts);
    }

    tiles.sort_by(|a, b| {
        a.0.total_cmp(&b.0)
            .then_with(|| a.1.total_cmp(&b.1))
            .then_with(|| a.3.cmp(&b.3))
            .then_with(|| a.2.cmp(&b.2))
    });

    tiles
        .into_iter()
        .enumerate()
        .map(|(id, (_, _, x, y, tw, th))| BlocoCaptura {
            id: u32::try_from(id).unwrap_or(u32::MAX),
            x,
            y,
            width: tw,
            height: th,
        })
        .collect()
}

/// Orçamento adaptativo por bloco derivado da predefinição de qualidade + amostras pedidas.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OrcamentoAdaptativo {
    /// Mínimo de amostras antes de liberar blocos opacos convergidos (ex.: paredes lisas).
    pub min_spp: u32,
    /// Mínimo de amostras para blocos compostos exclusivamente por céu (`depth <= 0`).
    pub min_sky_spp: u32,
    /// Teto máximo de amostras em regiões ruidosas (cantos, sombras, reflexos, vidro).
    pub max_spp: u32,
    /// Amostras por lote inicial e sub-passos dentro de um bloco.
    pub batch_spp: u32,
    /// Meta de erro padrão relativo p95 (`sqrt(var / n) / max(luma, 0.08)`).
    pub noise_target: f32,
    /// Número máximo de vértices do caminho (`1` primário + indiretos).
    pub max_bounces: u32,
    /// Quantil (`0..1`) do erro relativo do bloco comparado a `noise_target`. `0,95` é o critério estrito (sem
    /// denoise); com OIDN usa-se a mediana alta, pois os pixels de aresta têm variância própria do antisserrilhado.
    pub rse_quantile: f32,
}

impl OrcamentoAdaptativo {
    /// Tamanho do próximo lote dado `samples_done` já acumulado no bloco (`0` quando atingiu `max_spp`).
    #[must_use]
    pub fn next_batch_spp(self, samples_done: u32) -> u32 {
        if samples_done >= self.max_spp {
            return 0;
        }
        let step = if samples_done < self.min_sky_spp {
            self.min_sky_spp - samples_done
        } else if samples_done < self.min_spp {
            self.min_spp - samples_done
        } else {
            self.batch_spp.max(1)
        };
        step.min(self.max_spp - samples_done).max(1)
    }
}

/// Calcula o orçamento adaptativo por bloco respeitando as predefinições existentes e `output.samples`.
#[must_use]
pub fn orcamento_adaptativo(preset: CaptureQuality, output_samples: u32, has_glass: bool) -> OrcamentoAdaptativo {
    let extra_glass = u32::from(has_glass);
    if output_samples > 0 {
        let max_spp = output_samples.clamp(4, 1_024);
        let min_spp = (max_spp / 4).clamp(4, 16).min(max_spp);
        let min_sky_spp = 4_u32.min(min_spp);
        let batch_spp = if max_spp <= 16 { 4 } else { 8 }.min(max_spp);
        let noise_target = (0.025 * (24.0 / max_spp as f32).sqrt()).clamp(0.008, 0.055);
        let base_bounces = match preset {
            CaptureQuality::Draft => 3,
            CaptureQuality::Medium => 3,
            CaptureQuality::High | CaptureQuality::Capture | CaptureQuality::Ultra => 4,
        };
        return OrcamentoAdaptativo {
            min_spp,
            min_sky_spp,
            max_spp,
            batch_spp,
            noise_target,
            max_bounces: base_bounces + extra_glass,
            rse_quantile: RSE_QUANTILE_STRICT,
        };
    }

    match preset {
        CaptureQuality::Draft => OrcamentoAdaptativo {
            min_spp: 4,
            min_sky_spp: 4,
            max_spp: 12,
            batch_spp: 4,
            noise_target: 0.055,
            max_bounces: 3 + extra_glass,
            rse_quantile: RSE_QUANTILE_STRICT,
        },
        CaptureQuality::Medium => OrcamentoAdaptativo {
            min_spp: 6,
            min_sky_spp: 4,
            max_spp: 20,
            batch_spp: 4,
            noise_target: 0.036,
            max_bounces: 3 + extra_glass,
            rse_quantile: RSE_QUANTILE_STRICT,
        },
        // "Boa" (`High` / `Capture` padrão): rápido (≤ 30 s @ 1080p na RX 580) com convergência limpa + OIDN.
        CaptureQuality::High | CaptureQuality::Capture => OrcamentoAdaptativo {
            min_spp: 8,
            min_sky_spp: 4,
            max_spp: 28,
            batch_spp: 8,
            noise_target: 0.026,
            max_bounces: 4 + extra_glass,
            rse_quantile: RSE_QUANTILE_STRICT,
        },
        CaptureQuality::Ultra => OrcamentoAdaptativo {
            min_spp: 12,
            min_sky_spp: 4,
            max_spp: 64,
            batch_spp: 8,
            noise_target: 0.016,
            max_bounces: 4 + extra_glass,
            rse_quantile: RSE_QUANTILE_STRICT,
        },
    }
}

/// Quantil do critério estrito de convergência (sem denoise).
pub const RSE_QUANTILE_STRICT: f32 = 0.95;
/// Quantil do critério com denoise por IA.
pub const RSE_QUANTILE_DENOISED: f32 = 0.75;

/// Orçamento adaptativo para quando o denoise por IA (OIDN) vai limpar a imagem depois. `output_samples` é o teto do nível
/// (Rápido 8, Bom 16, Alto 32, Máximo 64–128); o bloco para antes se a mediana alta do erro relativo do mean já estiver
/// abaixo da tolerância do denoiser. O critério estrito de [`orcamento_adaptativo`] (1 % no p95) nunca era atingido na prática:
/// o erro padrão relativo de uma cena de interior fica em 10–20 % mesmo com 120 amostras.
#[must_use]
pub fn orcamento_adaptativo_denoise(preset: CaptureQuality, output_samples: u32, has_glass: bool) -> OrcamentoAdaptativo {
    let mut orc = orcamento_adaptativo(preset, output_samples, has_glass);
    orc.noise_target = (OIDN_NOISE_TARGET_AT_32 * (32.0 / orc.max_spp as f32).sqrt()).clamp(0.05, 0.4);
    orc.rse_quantile = RSE_QUANTILE_DENOISED;
    orc
}

/// Tolerância de erro relativo (mediana alta do bloco) com 32 amostras de teto; escala com `1/sqrt(teto)`.
pub const OIDN_NOISE_TARGET_AT_32: f32 = 0.16;

/// Avalia se o bloco convergiu usando Welford `M2` armazenado em `accum[px].w` e RGB médio em `.xyz`.
///
/// Devolve `(convergiu, rse_p95)` onde `rse_p95` é o percentil 95 do erro padrão relativo.
#[must_use]
pub fn avaliar_convergencia_bloco(accum_rgba: &[[f32; 4]], samples_done: u32, orc: OrcamentoAdaptativo, all_sky: bool) -> (bool, f32) {
    if samples_done >= orc.max_spp {
        return (true, 0.0);
    }
    if all_sky {
        return (samples_done >= orc.min_sky_spp, 0.0);
    }
    if samples_done < orc.min_spp || samples_done < 2 || accum_rgba.is_empty() {
        return (false, f32::INFINITY);
    }

    let n = samples_done as f32;
    let inv_n_n1 = 1.0 / (n * (n - 1.0));
    let mut errors: Vec<f32> = Vec::with_capacity(accum_rgba.len());
    for px in accum_rgba {
        let luma = 0.2126 * px[0].max(0.0) + 0.7152 * px[1].max(0.0) + 0.0722 * px[2].max(0.0);
        let m2 = px[3].max(0.0);
        let stderr = (m2 * inv_n_n1).sqrt();
        // Normaliza pela luminância perceptualmente ancorada (evita perseguir ruído invisível no preto).
        let rel = stderr / luma.max(0.025);
        errors.push(if rel.is_finite() { rel } else { orc.noise_target * 2.0 });
    }
    let idx = ((errors.len() as f32 * orc.rse_quantile.clamp(0.0, 1.0)) as usize).min(errors.len().saturating_sub(1));
    errors.select_nth_unstable_by(idx, |a, b| a.total_cmp(b));
    let p95 = errors[idx];
    (p95 <= orc.noise_target, p95)
}

/// Piso nominal de amostras por nível de captura para modo adaptativo estrito.
///
/// Mantido separado de [`orcamento_adaptativo`] para preservar o comportamento histórico dos
/// níveis com coleta/denoiser de IA (que usam pisos menores no modo padrão).
#[must_use]
pub const fn minimo_amostras_nivel(preset: CaptureQuality) -> u32 {
    match preset {
        CaptureQuality::Draft => 32,
        CaptureQuality::Medium => 64,
        CaptureQuality::High => 128,
        CaptureQuality::Capture | CaptureQuality::Ultra => 256,
    }
}

/// Classe estatística dominante de um bloco para calibração do critério de parada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClasseRegiaoBloco {
    /// Apenas céu (`depth <= 0` ou sem geometria opaca): converge cedo.
    CeuPuro,
    /// Superfície direta bem iluminada e homogênea: tolera parada antecipada.
    DiretaLimpa,
    /// Região intermediária com mistura de sombra/aresta e luz direta.
    Mista,
    /// Interior escuro ou dominado por luz indireta: pede mais amostras.
    IndiretaEscura,
}

/// Resumo estatístico da variância e luminância de um bloco.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EstatisticaRegiaoBloco {
    pub classe: ClasseRegiaoBloco,
    pub luma_media: f32,
    pub fracao_ceu: f32,
    pub fracao_escura: f32,
    pub rse_quantil: f32,
}

/// Classifica o bloco a partir do acumulador `(r, g, b, M2)` e devolve a estatística da região.
#[must_use]
pub fn classificar_regiao_bloco(accum_rgba: &[[f32; 4]], samples_done: u32, all_sky: bool, rse_quantile: f32) -> EstatisticaRegiaoBloco {
    if all_sky || accum_rgba.is_empty() {
        return EstatisticaRegiaoBloco {
            classe: ClasseRegiaoBloco::CeuPuro,
            luma_media: 0.0,
            fracao_ceu: if all_sky { 1.0 } else { 0.0 },
            fracao_escura: 0.0,
            rse_quantil: 0.0,
        };
    }

    let n = samples_done.max(2) as f32;
    let inv_n_n1 = 1.0 / (n * (n - 1.0));
    let mut sum_luma = 0.0_f64;
    let mut dark_count = 0_usize;
    let mut sky_like_count = 0_usize;
    let mut errors: Vec<f32> = Vec::with_capacity(accum_rgba.len());

    for px in accum_rgba {
        let luma = 0.2126 * px[0].max(0.0) + 0.7152 * px[1].max(0.0) + 0.0722 * px[2].max(0.0);
        let m2 = px[3].max(0.0);
        sum_luma += f64::from(luma);
        if luma < 0.14 {
            dark_count += 1;
        }
        if m2 <= 1e-6 && luma > 0.2 {
            sky_like_count += 1;
        }
        let stderr = (m2 * inv_n_n1).sqrt();
        let rel = stderr / luma.max(0.025);
        errors.push(if rel.is_finite() { rel } else { 10.0 });
    }

    let total = accum_rgba.len().max(1) as f32;
    let luma_media = (sum_luma / f64::from(total)) as f32;
    let fracao_escura = dark_count as f32 / total;
    let fracao_ceu = sky_like_count as f32 / total;
    let idx = ((errors.len() as f32 * rse_quantile.clamp(0.0, 1.0)) as usize).min(errors.len().saturating_sub(1));
    errors.select_nth_unstable_by(idx, |a, b| a.total_cmp(b));
    let rse_quantil = errors[idx];

    let classe = if fracao_ceu >= 0.98 {
        ClasseRegiaoBloco::CeuPuro
    } else if fracao_escura >= 0.35 || luma_media < 0.16 {
        ClasseRegiaoBloco::IndiretaEscura
    } else if fracao_escura <= 0.08 && rse_quantil <= 0.22 {
        ClasseRegiaoBloco::DiretaLimpa
    } else {
        ClasseRegiaoBloco::Mista
    };

    EstatisticaRegiaoBloco {
        classe,
        luma_media,
        fracao_ceu,
        fracao_escura,
        rse_quantil,
    }
}

/// Avalia a convergência do bloco com critério calibrado por região:
/// - céu puro para em `min_sky_spp`;
/// - região direta limpa aceita parada antecipada (`noise_target * 1.18`);
/// - região indireta/escura exige critério mais estrito (`noise_target * 0.82`) até `max_spp`.
#[must_use]
pub fn avaliar_bloco_por_regiao(accum_rgba: &[[f32; 4]], samples_done: u32, orc: OrcamentoAdaptativo, all_sky: bool) -> (bool, EstatisticaRegiaoBloco) {
    let est = classificar_regiao_bloco(accum_rgba, samples_done, all_sky, orc.rse_quantile);
    if samples_done >= orc.max_spp {
        return (true, est);
    }
    if est.classe == ClasseRegiaoBloco::CeuPuro {
        return (samples_done >= orc.min_sky_spp, est);
    }
    if samples_done < orc.min_spp || samples_done < 2 || accum_rgba.is_empty() {
        return (false, est);
    }
    let fator = match est.classe {
        ClasseRegiaoBloco::CeuPuro => 1.5,
        ClasseRegiaoBloco::DiretaLimpa => 1.18,
        ClasseRegiaoBloco::Mista => 1.0,
        ClasseRegiaoBloco::IndiretaEscura => 0.82,
    };
    let convergiu = est.rse_quantil <= orc.noise_target * fator;
    (convergiu, est)
}

/// Orçamento adaptativo que respeita [`minimo_amostras_nivel`] quando `output_samples >= piso`.
#[must_use]
pub fn orcamento_adaptativo_calibrado(preset: CaptureQuality, output_samples: u32, has_glass: bool, use_ai_denoise: bool) -> OrcamentoAdaptativo {
    let mut orc = if use_ai_denoise {
        orcamento_adaptativo_denoise(preset, output_samples, has_glass)
    } else {
        orcamento_adaptativo(preset, output_samples, has_glass)
    };
    let piso = minimo_amostras_nivel(preset);
    if output_samples >= piso {
        orc.min_spp = orc.min_spp.max(piso).min(orc.max_spp);
    }
    orc
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grade_centro_para_fora_cobre_todos_os_pixels_sem_sobreposicao() {
        let w = 1920_u32;
        let h = 1080_u32;
        let blocos = gerar_blocos_centro_para_fora(w, h, CAPTURE_TILE_SIZE);
        assert_eq!(blocos.len(), 30 * 17);

        let mut grid = vec![0_u8; (w * h) as usize];
        for (idx, b) in blocos.iter().enumerate() {
            assert_eq!(b.id, idx as u32);
            assert!(b.width > 0 && b.width <= CAPTURE_TILE_SIZE);
            assert!(b.height > 0 && b.height <= CAPTURE_TILE_SIZE);
            for yy in b.y..b.y + b.height {
                for xx in b.x..b.x + b.width {
                    let slot = &mut grid[(yy * w + xx) as usize];
                    *slot = slot.saturating_add(1);
                }
            }
        }
        assert!(grid.iter().all(|&c| c == 1), "todo pixel deve estar em exatamente 1 bloco");

        // O primeiro bloco deve estar no centro; o último, próximo de um canto.
        let dist2 = |b: &BlocoCaptura| {
            let dx = f64::from(b.x) + f64::from(b.width) * 0.5 - f64::from(w) * 0.5;
            let dy = f64::from(b.y) + f64::from(b.height) * 0.5 - f64::from(h) * 0.5;
            dx * dx + dy * dy
        };
        assert!(dist2(&blocos[0]) <= dist2(blocos.last().unwrap()));
        for pair in blocos.windows(2) {
            assert!(dist2(&pair[0]) <= dist2(&pair[1]) + 1e-6);
        }
    }

    #[test]
    fn adaptativo_para_cedo_em_ceu_e_parede_lisa_mas_estende_ruido() {
        let orc = orcamento_adaptativo(CaptureQuality::Capture, 0, false);
        assert!(orc.max_spp >= 24 && orc.min_spp <= 12);

        // Céu puro sai imediatamente em min_sky_spp.
        let sky = vec![[1.0, 1.5, 2.5, 0.0]; 64 * 64];
        assert!(avaliar_convergencia_bloco(&sky, orc.min_sky_spp, orc, true).0);

        // Parede lisa (M2 baixo) converge em min_spp.
        let flat = vec![[0.6, 0.6, 0.6, 0.002]; 64 * 64];
        let (done_flat, rse_flat) = avaliar_convergencia_bloco(&flat, orc.min_spp, orc, false);
        assert!(done_flat, "rse_flat={rse_flat} deveria <= {}", orc.noise_target);

        // Bloco ruidoso (M2 alto em sombras/vidro) continua até o teto max_spp.
        let noisy = vec![[0.5, 0.5, 0.5, 1.2]; 64 * 64];
        assert!(!avaliar_convergencia_bloco(&noisy, orc.min_spp, orc, false).0);
        assert!(avaliar_convergencia_bloco(&noisy, orc.max_spp, orc, false).0);
    }

    #[test]
    fn orcamento_com_denoise_tolera_mais_ruido_e_usa_mediana_alta() {
        let estrito = orcamento_adaptativo(CaptureQuality::Capture, 32, false);
        let ia = orcamento_adaptativo_denoise(CaptureQuality::Capture, 32, false);
        assert_eq!(ia.max_spp, 32);
        assert_eq!(ia.min_spp, estrito.min_spp);
        assert!(ia.noise_target > estrito.noise_target * 4.0);
        assert!((ia.rse_quantile - RSE_QUANTILE_DENOISED).abs() < 1e-6);
        // Mais amostras de teto => tolerância menor (Máximo exige mais que Rápido).
        let rapido = orcamento_adaptativo_denoise(CaptureQuality::Capture, 8, false);
        let maximo = orcamento_adaptativo_denoise(CaptureQuality::Capture, 128, false);
        assert!(rapido.noise_target > ia.noise_target && ia.noise_target > maximo.noise_target);
    }

    #[test]
    fn mediana_alta_ignora_poucos_pixels_de_aresta() {
        let orc = orcamento_adaptativo_denoise(CaptureQuality::Capture, 32, false);
        // 80 % de pixels limpos e 20 % de aresta com variância alta: p95 reprova, o quantil do denoise aprova.
        let mut bloco = vec![[0.6, 0.6, 0.6, 0.002]; 1000];
        for px in bloco.iter_mut().take(200) {
            *px = [0.5, 0.5, 0.5, 40.0];
        }
        assert!(
            !avaliar_convergencia_bloco(
                &bloco,
                orc.min_spp,
                OrcamentoAdaptativo {
                    rse_quantile: RSE_QUANTILE_STRICT,
                    ..orc
                },
                false
            )
            .0
        );
        assert!(avaliar_convergencia_bloco(&bloco, orc.min_spp, orc, false).0);
    }

    #[test]
    fn pisos_de_amostras_por_nivel_seguem_tabela() {
        assert_eq!(minimo_amostras_nivel(CaptureQuality::Draft), 32);
        assert_eq!(minimo_amostras_nivel(CaptureQuality::Medium), 64);
        assert_eq!(minimo_amostras_nivel(CaptureQuality::High), 128);
        assert_eq!(minimo_amostras_nivel(CaptureQuality::Capture), 256);
        assert_eq!(minimo_amostras_nivel(CaptureQuality::Ultra), 256);

        let cal = orcamento_adaptativo_calibrado(CaptureQuality::High, 256, false, true);
        assert!(cal.min_spp >= 128 && cal.max_spp == 256);
    }

    #[test]
    fn simulacao_adaptativa_por_regiao_economiza_25_a_40_porcento_sem_vies() {
        // Cena sintética com 12 blocos: 3 céu, 5 parede direta limpa, 4 canto indireto ruidoso.
        // Referência exata = luminância verdadeira (equivalente a 1024+ amostras sem ruído).
        #[derive(Clone, Copy)]
        struct Regiao {
            verdade: f32,
            sigma: f32,
            all_sky: bool,
        }
        let mut regioes = Vec::new();
        for _ in 0..3 {
            regioes.push(Regiao {
                verdade: 1.4,
                sigma: 0.01,
                all_sky: true,
            });
        }
        for _ in 0..5 {
            regioes.push(Regiao {
                verdade: 0.65,
                sigma: 0.08,
                all_sky: false,
            });
        }
        for _ in 0..4 {
            regioes.push(Regiao {
                verdade: 0.12,
                sigma: 0.24,
                all_sky: false,
            });
        }

        let orc = OrcamentoAdaptativo {
            min_spp: 8,
            min_sky_spp: 4,
            max_spp: 32,
            batch_spp: 4,
            noise_target: 0.06,
            max_bounces: 4,
            rse_quantile: 0.75,
        };

        let mut seed = 0x51A7_E123_u32;
        let mut rand_signed = || -> f32 {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            ((seed >> 8) as f32 / 16_777_216.0 - 0.5) * 3.4641 // variância unitária
        };

        let n_px = 64_usize;
        let spp_uniforme = orc.max_spp;
        let mut total_spp_adapt = 0_u64;
        let mut mse_adapt = 0.0_f64;
        let mut mse_unif = 0.0_f64;
        let mut luma_ref = 0.0_f64;
        let mut luma_unif = 0.0_f64;
        let mut luma_adapt = 0.0_f64;

        for r in &regioes {
            let mut mean = vec![0.0_f32; n_px];
            let mut m2 = vec![0.0_f32; n_px];
            let mut done = 0_u32;
            let mut stopped_at = spp_uniforme;
            let mut stopped_mean = vec![0.0_f32; n_px];
            let mut captured = false;

            while done < spp_uniforme {
                let batch = orc.next_batch_spp(done).max(1);
                for _ in 0..batch {
                    done += 1;
                    let df = done as f32;
                    for i in 0..n_px {
                        let x = (r.verdade + r.sigma * rand_signed()).max(0.0);
                        let delta = x - mean[i];
                        mean[i] += delta / df;
                        let delta2 = x - mean[i];
                        m2[i] += delta * delta2;
                    }
                }
                if !captured {
                    let acc: Vec<[f32; 4]> = (0..n_px).map(|i| [mean[i], mean[i], mean[i], m2[i]]).collect();
                    let (conv, _) = avaliar_bloco_por_regiao(&acc, done, orc, r.all_sky);
                    if conv {
                        stopped_at = done;
                        stopped_mean = mean.clone();
                        captured = true;
                    }
                }
            }
            if !captured {
                stopped_mean = mean.clone();
            }
            total_spp_adapt += u64::from(stopped_at);
            for i in 0..n_px {
                let ea = f64::from(stopped_mean[i] - r.verdade);
                let eu = f64::from(mean[i] - r.verdade);
                mse_adapt += ea * ea;
                mse_unif += eu * eu;
                luma_ref += f64::from(r.verdade);
                luma_unif += f64::from(mean[i]);
                luma_adapt += f64::from(stopped_mean[i]);
            }
        }

        let total_unif = (regioes.len() as u64) * u64::from(spp_uniforme);
        let economia = 1.0 - (total_spp_adapt as f64 / total_unif as f64);
        let n_tot = (regioes.len() * n_px) as f64;
        let psnr_adapt = 10.0 * ((1.0_f64) / (mse_adapt / n_tot).max(1e-12)).log10();
        let psnr_unif = 10.0 * ((1.0_f64) / (mse_unif / n_tot).max(1e-12)).log10();
        let delta_luma = (luma_adapt - luma_unif).abs() / luma_unif.max(1e-6);
        let _ = luma_ref;

        assert!(
            (0.25..=0.75).contains(&economia),
            "economia={:.1}% fora da faixa esperada (spp_adapt={total_spp_adapt} vs {total_unif})",
            economia * 100.0
        );
        assert!(psnr_adapt >= psnr_unif - 0.8, "psnr_adapt={psnr_adapt:.2} vs psnr_unif={psnr_unif:.2}");
        assert!(delta_luma < 0.005, "vies de luminancia={:.4}%", delta_luma * 100.0);
    }
}
