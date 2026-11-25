//! Medidor de tempo por recurso (ficha W25c): variantes de settings, estatística das amostras e
//! formatação do relatório.
//!
//! Tudo aqui é **puro** (sem GPU, relógio, arquivo ou aleatoriedade), no mesmo espírito de
//! [`crate::post_plan`] e [`crate::gi_plan`]: o exemplo `examples/orcamento.rs` só executa os
//! frames e entrega as amostras. As variantes são cumulativas (cada uma parte da anterior) e
//! isoladas (só o recurso muda em relação à base), além dos presets de prévia.
//!
//! A base é o `settings.default.json` (prévia `balanced`), como no `frame_bench`. Dois recursos do
//! padrão **já vêm ligados** — `grade.bloom = 0,1` e `clouds.density = 0,4` —, então o custo deles
//! é medido por remoção (`isolada: sem bloom` / `isolada: sem nuvens`, custo negativo); as
//! variantes de acréscimo só elevam o peso e não alocam passe novo.

use render_core::scene::{LightKind, SceneLight};
use render_core::settings::{LensSettings, PreviewQuality, RenderSettings};
use render_core::Vec3;
use serde_json::{json, Value};

/// Quadros de aquecimento antes de medir (ficha W25c).
// spec: ficha W25c — 120 quadros de aquecimento.
pub const AQUECIMENTO_PADRAO: u32 = 120;

/// Quadros medidos por variante (ficha W25c).
// spec: ficha W25c — 120 quadros medidos.
pub const QUADROS_PADRAO: u32 = 120;

/// Meta da prévia padrão: 60 fps.
// spec: ficha W25c — encerra com código 2 se a mediana da prévia `balanced` passar de 16,7 ms.
pub const ALVO_MEDIANA_MS: f64 = 16.7;

/// Peso do bloom no degrau cumulativo e na variante isolada (o padrão é 0,1).
// spec: ficha W25c — bloom ligado com peso visível para o passe executar de fato.
pub const BLOOM_PESO: f64 = 0.5;

/// Vinheta da variante de grade (0 no padrão, ou seja, o passe não roda).
// spec: ficha W25c — grade ligada pela vinheta, sem tocar em luminância.
pub const GRADE_VINHETA: f64 = 0.5;

/// Fração de tela do motion blur (0 no padrão).
// spec: SPEC-POST-AA-LENTE §4.4 — `r_motionblur` é a fração global de tela, 0..1.
pub const MOTION_BLUR: f64 = 0.5;

/// Densidade da névoa (0 no padrão) e passos fixos do raymarch.
// spec: SCHEMAS §1.1 — `atmosphere.fog.steps` aceita `0` (auto) ou 8..96.
pub const FOG_DENSIDADE: f64 = 0.3;
// spec: SCHEMAS §1.1 — 32 passos é o valor médio da faixa 8..96.
pub const FOG_PASSOS: u32 = 32;

/// Densidade das nuvens no degrau/variante (o padrão é 0,4).
// spec: SCHEMAS §1.1 — `atmosphere.clouds.density` em 0..1.
pub const NUVENS_DENSIDADE: f64 = 0.8;

/// Foco e abertura do DOF sintético (metros / f-number).
// spec: SPEC-POST-AA-LENTE §3.2 — faixa de foco 0,1..1000 m e abertura 1..32.
pub const DOF_FOCO_M: f64 = 8.0;
// spec: SPEC-POST-AA-LENTE §3.2 — abertura sintética f/2,8.
pub const DOF_ABERTURA: f64 = 2.8;

/// Intensidade das duas pontuais de teste (cd) e da luz de área (cd/m²).
// spec: ficha W25c — luzes de teste no shot frontal da REF-praca-v1.
pub const PONTUAL_CD: f32 = 200.0;
// spec: SCHEMAS §1.1 — luz de área em cd/m².
pub const AREA_CD_M2: f32 = 600.0;

/// Origem de uma variante no relatório.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tipo {
    /// `settings.default.json`, prévia `balanced`.
    Base,
    /// Parte da variante anterior (soma recursos).
    Cumulativa,
    /// Só este recurso difere da base.
    Isolada,
    /// Preset de prévia (`draft`, `balanced`, `high`).
    Preset,
}

impl Tipo {
    /// Rótulo da tabela/JSON.
    #[must_use]
    pub const fn rotulo(self) -> &'static str {
        match self {
            Self::Base => "base",
            Self::Cumulativa => "cumulativa",
            Self::Isolada => "isolada",
            Self::Preset => "preset",
        }
    }
}

/// Uma variante pronta para renderizar: settings e luzes acrescentadas à cena base.
#[derive(Debug, Clone, PartialEq)]
pub struct Variante {
    pub nome: &'static str,
    pub tipo: Tipo,
    pub settings: RenderSettings,
    pub luzes: Vec<SceneLight>,
}

/// Variante que a ficha pede mas os settings não expõem; registrada em vez de inventada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pulada {
    pub nome: &'static str,
    pub motivo: &'static str,
}

/// Conjunto de variantes e os recursos pulados, na ordem de execução.
#[derive(Debug, Clone, PartialEq)]
pub struct PlanoVariantes {
    pub variantes: Vec<Variante>,
    pub puladas: Vec<Pulada>,
}

/// Amostras ordenadas de uma variante (ms).
#[derive(Debug, Clone, PartialEq)]
pub struct Medicao {
    pub nome: String,
    pub tipo: Tipo,
    pub mediana_ms: f64,
    pub p95_ms: f64,
}

/// Linha da tabela Markdown, já com o custo sobre a base.
#[derive(Debug, Clone, PartialEq)]
pub struct LinhaTabela {
    pub nome: String,
    pub tipo: Tipo,
    pub mediana_ms: f64,
    pub p95_ms: f64,
    pub custo_ms: f64,
}

/// Identidade do adaptador para o JSON (só o necessário; nada de VRAM inventada).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AdaptadorResumo<'a> {
    pub nome: &'a str,
    pub backend: &'a str,
    pub software: bool,
}

/// Entrada de [`json_resultado`].
#[derive(Debug, Clone, Copy)]
pub struct ResumoExecucao<'a> {
    pub cena: &'a str,
    pub largura: u32,
    pub altura: u32,
    pub aquecimento: u32,
    pub quadros: u32,
    pub adaptador: AdaptadorResumo<'a>,
    pub linhas: &'a [LinhaTabela],
    pub puladas: &'a [Pulada],
    pub codigo_saida: i32,
}

/// Mediana de uma lista de amostras (ms). Lista vazia dá `None`; a entrada não é alterada.
///
/// Para `n` par é a média das duas posições centrais; para `n` ímpar, o elemento central.
#[must_use]
pub fn mediana(amostras: &[f64]) -> Option<f64> {
    if amostras.is_empty() {
        return None;
    }
    let mut ordenadas = amostras.to_vec();
    ordenadas.sort_by(f64::total_cmp);
    let len = ordenadas.len();
    if len.is_multiple_of(2) {
        Some((ordenadas[len / 2 - 1] + ordenadas[len / 2]) / 2.0)
    } else {
        Some(ordenadas[len / 2])
    }
}

/// p95 **nearest-rank**: `ceil(n · 0,95)`-ésima amostra (1-based). Lista vazia dá `None`.
#[must_use]
pub fn p95(amostras: &[f64]) -> Option<f64> {
    if amostras.is_empty() {
        return None;
    }
    let mut ordenadas = amostras.to_vec();
    ordenadas.sort_by(f64::total_cmp);
    let len = ordenadas.len();
    let rank = ((len as f64) * 0.95).ceil() as usize;
    Some(ordenadas[rank.saturating_sub(1).min(len - 1)])
}

/// Arredonda para o número de casas decimais do relatório (determinístico, sem locale).
#[must_use]
pub fn arredondar(valor: f64, casas: u32) -> f64 {
    let factor = 10_f64.powi(i32::try_from(casas).unwrap_or(0));
    (valor * factor).round() / factor
}

/// Monta as variantes cumulativas/isoladas e os presets a partir da base.
///
/// A câmera entra só para posicionar as luzes de teste em frente ao shot (como no `diag_luzes`).
/// A ordem é fixa: base, cadeia cumulativa, variantes isoladas, remoções (bloom/nuvens) e presets.
#[must_use]
pub fn montar_variantes(base: &RenderSettings, camera: Vec3) -> PlanoVariantes {
    let pontos = luzes_pontuais(camera);
    let area = luz_area(camera);
    let mut variantes = Vec::with_capacity(22);

    variantes.push(Variante {
        nome: "base (padrão)",
        tipo: Tipo::Base,
        settings: base.clone(),
        luzes: Vec::new(),
    });

    // --- cadeia cumulativa: cada degrau parte do anterior ---
    let mut cum_settings = base.clone();
    let mut cum_luzes: Vec<SceneLight> = Vec::new();
    cum_luzes.extend(pontos.iter().cloned());
    variantes.push(Variante {
        nome: "cumulativa: +2 pontuais com sombra",
        tipo: Tipo::Cumulativa,
        settings: cum_settings.clone(),
        luzes: cum_luzes.clone(),
    });

    cum_luzes.push(area.clone());
    variantes.push(Variante {
        nome: "cumulativa: +1 área com sombra",
        tipo: Tipo::Cumulativa,
        settings: cum_settings.clone(),
        luzes: cum_luzes.clone(),
    });

    cum_settings.atmosphere.grade.bloom = BLOOM_PESO;
    variantes.push(Variante {
        nome: "cumulativa: bloom",
        tipo: Tipo::Cumulativa,
        settings: cum_settings.clone(),
        luzes: cum_luzes.clone(),
    });

    cum_settings.atmosphere.grade.vignette = GRADE_VINHETA;
    variantes.push(Variante {
        nome: "cumulativa: grade",
        tipo: Tipo::Cumulativa,
        settings: cum_settings.clone(),
        luzes: cum_luzes.clone(),
    });

    cum_settings.lens = Some(lente_dof());
    variantes.push(Variante {
        nome: "cumulativa: DOF",
        tipo: Tipo::Cumulativa,
        settings: cum_settings.clone(),
        luzes: cum_luzes.clone(),
    });

    let mut lente = cum_settings.lens.clone().unwrap_or_default();
    lente.motion_blur = MOTION_BLUR;
    cum_settings.lens = Some(lente);
    variantes.push(Variante {
        nome: "cumulativa: motion blur",
        tipo: Tipo::Cumulativa,
        settings: cum_settings.clone(),
        luzes: cum_luzes.clone(),
    });

    cum_settings.atmosphere.fog.density = FOG_DENSIDADE;
    cum_settings.atmosphere.fog.steps = FOG_PASSOS;
    variantes.push(Variante {
        nome: "cumulativa: névoa",
        tipo: Tipo::Cumulativa,
        settings: cum_settings.clone(),
        luzes: cum_luzes.clone(),
    });

    cum_settings.atmosphere.clouds.density = NUVENS_DENSIDADE;
    variantes.push(Variante {
        nome: "cumulativa: nuvens",
        tipo: Tipo::Cumulativa,
        settings: cum_settings,
        luzes: cum_luzes,
    });

    // --- variantes isoladas: só o recurso muda em relação à base ---
    variantes.push(Variante {
        nome: "isolada: +2 pontuais com sombra",
        tipo: Tipo::Isolada,
        settings: base.clone(),
        luzes: pontos.clone(),
    });
    variantes.push(Variante {
        nome: "isolada: +1 área com sombra",
        tipo: Tipo::Isolada,
        settings: base.clone(),
        luzes: vec![area],
    });

    let mut bloom = base.clone();
    bloom.atmosphere.grade.bloom = BLOOM_PESO;
    variantes.push(Variante {
        nome: "isolada: bloom",
        tipo: Tipo::Isolada,
        settings: bloom,
        luzes: Vec::new(),
    });

    let mut grade = base.clone();
    grade.atmosphere.grade.vignette = GRADE_VINHETA;
    variantes.push(Variante {
        nome: "isolada: grade",
        tipo: Tipo::Isolada,
        settings: grade,
        luzes: Vec::new(),
    });

    let mut dof = base.clone();
    dof.lens = Some(lente_dof());
    variantes.push(Variante {
        nome: "isolada: DOF",
        tipo: Tipo::Isolada,
        settings: dof,
        luzes: Vec::new(),
    });

    let mut motion = base.clone();
    motion.lens = Some(LensSettings {
        motion_blur: MOTION_BLUR,
        ..LensSettings::default()
    });
    variantes.push(Variante {
        nome: "isolada: motion blur",
        tipo: Tipo::Isolada,
        settings: motion,
        luzes: Vec::new(),
    });

    let mut fog = base.clone();
    fog.atmosphere.fog.density = FOG_DENSIDADE;
    fog.atmosphere.fog.steps = FOG_PASSOS;
    variantes.push(Variante {
        nome: "isolada: névoa",
        tipo: Tipo::Isolada,
        settings: fog,
        luzes: Vec::new(),
    });

    let mut nuvens = base.clone();
    nuvens.atmosphere.clouds.density = NUVENS_DENSIDADE;
    variantes.push(Variante {
        nome: "isolada: nuvens",
        tipo: Tipo::Isolada,
        settings: nuvens,
        luzes: Vec::new(),
    });

    // O padrão já liga bloom 0,1 e nuvens 0,4: o custo real vem da remoção.
    let mut sem_bloom = base.clone();
    sem_bloom.atmosphere.grade.bloom = 0.0;
    variantes.push(Variante {
        nome: "isolada: sem bloom (padrão já liga)",
        tipo: Tipo::Isolada,
        settings: sem_bloom,
        luzes: Vec::new(),
    });

    let mut sem_nuvens = base.clone();
    sem_nuvens.atmosphere.clouds.density = 0.0;
    variantes.push(Variante {
        nome: "isolada: sem nuvens (padrão já liga)",
        tipo: Tipo::Isolada,
        settings: sem_nuvens,
        luzes: Vec::new(),
    });

    // --- presets de prévia (o `balanced` repete a base para conferir estabilidade) ---
    for (nome, preview) in [
        ("preset: draft", PreviewQuality::Draft),
        ("preset: balanced", PreviewQuality::Balanced),
        ("preset: high", PreviewQuality::High),
    ] {
        let mut settings = base.clone();
        settings.quality.preview = preview;
        variantes.push(Variante {
            nome,
            tipo: Tipo::Preset,
            settings,
            luzes: Vec::new(),
        });
    }

    let puladas = vec![
        Pulada {
            nome: "IBL",
            motivo: "sem campo em RenderSettings e sem ligação no frame graph desta branch",
        },
        Pulada {
            nome: "GI",
            motivo: "sem campo dedicado: liga pelo preset (draft desligado, balanced meia, high cheia); coberto pelas variantes de preset",
        },
        Pulada {
            nome: "denoise de sombra",
            motivo: "sem campo dedicado: roda junto do RT quando o preset high executa shadows-rt; coberto pela variante preset: high",
        },
    ];

    PlanoVariantes { variantes, puladas }
}

/// Monta as linhas da tabela; a **primeira** medição é a base do custo.
#[must_use]
pub fn montar_linhas(medicoes: &[Medicao]) -> Vec<LinhaTabela> {
    let base = medicoes.first().map_or(0.0, |medicao| medicao.mediana_ms);
    medicoes
        .iter()
        .map(|medicao| LinhaTabela {
            nome: medicao.nome.clone(),
            tipo: medicao.tipo,
            mediana_ms: medicao.mediana_ms,
            p95_ms: medicao.p95_ms,
            custo_ms: medicao.mediana_ms - base,
        })
        .collect()
}

/// Tabela Markdown (sem a seção de puladas). Números com duas casas e custo assinado.
#[must_use]
pub fn formatar_tabela(linhas: &[LinhaTabela]) -> String {
    let mut texto = String::from("| Variante | Tipo | Mediana (ms) | p95 (ms) | Custo vs base (ms) |\n|---|---|---:|---:|---:|");
    for linha in linhas {
        texto.push_str(&format!(
            "\n| {} | {} | {:.2} | {:.2} | {} |",
            linha.nome,
            linha.tipo.rotulo(),
            linha.mediana_ms,
            linha.p95_ms,
            formatar_custo(linha.custo_ms)
        ));
    }
    texto
}

fn formatar_custo(valor: f64) -> String {
    if valor == 0.0 {
        "0.00".to_owned()
    } else {
        format!("{valor:+.2}")
    }
}

/// JSON do relatório (chaves camelCase, números com 3 casas, ordem fixa).
#[must_use]
pub fn json_resultado(resumo: &ResumoExecucao<'_>) -> Value {
    let previa = resumo
        .linhas
        .iter()
        .find(|linha| linha.tipo == Tipo::Base)
        .map(|linha| arredondar(linha.mediana_ms, 3));
    json!({
        "cena": resumo.cena,
        "resolucao": format!("{}x{}", resumo.largura, resumo.altura),
        "aquecimento": resumo.aquecimento,
        "quadros": resumo.quadros,
        "alvoMedianaMs": ALVO_MEDIANA_MS,
        "adaptador": {
            "nome": resumo.adaptador.nome,
            "backend": resumo.adaptador.backend,
            "software": resumo.adaptador.software,
        },
        "variantes": resumo
            .linhas
            .iter()
            .map(|linha| json!({
                "nome": linha.nome,
                "tipo": linha.tipo.rotulo(),
                "medianaMs": arredondar(linha.mediana_ms, 3),
                "p95Ms": arredondar(linha.p95_ms, 3),
                "custoMs": arredondar(linha.custo_ms, 3),
            }))
            .collect::<Vec<_>>(),
        "puladas": resumo
            .puladas
            .iter()
            .map(|pulada| json!({ "nome": pulada.nome, "motivo": pulada.motivo }))
            .collect::<Vec<_>>(),
        "previaPadraoMs": previa,
        "dentroDoAlvo": previa.is_some_and(|ms| ms <= ALVO_MEDIANA_MS),
        "codigoSaida": resumo.codigo_saida,
    })
}

fn lente_dof() -> LensSettings {
    LensSettings {
        dof_enabled: true,
        focus_distance: DOF_FOCO_M,
        aperture: DOF_ABERTURA,
        motion_blur: 0.0,
    }
}

fn luzes_pontuais(camera: Vec3) -> Vec<SceneLight> {
    [
        ("w25-ponto-a", Vec3::new(camera.x - 4.0, camera.y + 6.0, camera.z + 2.0)),
        ("w25-ponto-b", Vec3::new(camera.x + 4.0, camera.y + 6.0, camera.z + 2.0)),
    ]
    .into_iter()
    .map(|(id, position)| SceneLight {
        id: id.to_owned(),
        kind: LightKind::Point,
        position,
        direction: None,
        color: "#ffe9c4".to_owned(),
        intensity: PONTUAL_CD,
        unit: "cd".to_owned(),
        cast_shadow: true,
        ..SceneLight::default()
    })
    .collect()
}

fn luz_area(camera: Vec3) -> SceneLight {
    SceneLight {
        id: "w25-area".to_owned(),
        kind: LightKind::Area,
        position: Vec3::new(camera.x, camera.y + 5.0, camera.z + 2.5),
        direction: Some(Vec3::new(0.0, 0.0, -1.0)),
        color: "#fff4e0".to_owned(),
        intensity: AREA_CD_M2,
        unit: "cd/m2".to_owned(),
        width: Some(1.2),
        height: Some(0.3),
        cast_shadow: true,
        ..SceneLight::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = include_str!("../../../../tests/render/contract/fixtures/settings.default.json");

    fn base() -> RenderSettings {
        RenderSettings::from_json_str(FIXTURE).expect("settings.default.json")
    }

    fn por_nome<'a>(plano: &'a PlanoVariantes, nome: &str) -> &'a Variante {
        plano
            .variantes
            .iter()
            .find(|variante| variante.nome == nome)
            .unwrap_or_else(|| panic!("variante {nome:?} ausente"))
    }

    #[test]
    fn mediana_e_p95_com_valores_literais() {
        assert_eq!(mediana(&[]), None);
        assert_eq!(p95(&[]), None);
        // Ímpar: elemento central.
        assert_eq!(mediana(&[30.0, 10.0, 20.0]), Some(20.0));
        // Par: média das duas posições centrais (10, 20, 30, 40 → (20+30)/2).
        assert_eq!(mediana(&[40.0, 10.0, 30.0, 20.0]), Some(25.0));
        // p95 nearest-rank de 10 amostras: ceil(9,5) = 10ª → o máximo.
        assert_eq!(p95(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0]), Some(10.0));
        // p95 de 20 amostras: ceil(19) = 19ª → 19,0.
        let vinte: Vec<f64> = (1..=20).map(f64::from).collect();
        assert_eq!(p95(&vinte), Some(19.0));
        // 120 amostras: ceil(114) = 114ª → 114,0.
        let cento_e_vinte: Vec<f64> = (1..=120).map(f64::from).collect();
        assert_eq!(p95(&cento_e_vinte), Some(114.0));
        assert_eq!(mediana(&cento_e_vinte), Some(60.5));
    }

    #[test]
    fn variantes_cumulativas_acumulam_recursos_na_ordem() {
        let plano = montar_variantes(&base(), Vec3::ZERO);
        let nomes: Vec<&str> = plano.variantes.iter().map(|variante| variante.nome).collect();
        assert_eq!(
            nomes,
            vec![
                "base (padrão)",
                "cumulativa: +2 pontuais com sombra",
                "cumulativa: +1 área com sombra",
                "cumulativa: bloom",
                "cumulativa: grade",
                "cumulativa: DOF",
                "cumulativa: motion blur",
                "cumulativa: névoa",
                "cumulativa: nuvens",
                "isolada: +2 pontuais com sombra",
                "isolada: +1 área com sombra",
                "isolada: bloom",
                "isolada: grade",
                "isolada: DOF",
                "isolada: motion blur",
                "isolada: névoa",
                "isolada: nuvens",
                "isolada: sem bloom (padrão já liga)",
                "isolada: sem nuvens (padrão já liga)",
                "preset: draft",
                "preset: balanced",
                "preset: high",
            ]
        );
        assert_eq!(plano.variantes[0].settings, base(), "a base é a fixture intacta");
        assert_eq!(plano.variantes[0].luzes.len(), 0);

        let pontos = por_nome(&plano, "cumulativa: +2 pontuais com sombra");
        assert_eq!(pontos.luzes.len(), 2);
        assert!(pontos.luzes.iter().all(|luz| luz.cast_shadow && luz.kind == LightKind::Point));

        let area = por_nome(&plano, "cumulativa: +1 área com sombra");
        assert_eq!(area.luzes.len(), 3, "a cadeia manteve as duas pontuais");
        assert_eq!(area.luzes[2].kind, LightKind::Area);
        assert!(area.luzes[2].cast_shadow);

        let bloom = por_nome(&plano, "cumulativa: bloom");
        assert_eq!(bloom.settings.atmosphere.grade.bloom, 0.5);
        assert_eq!(bloom.luzes.len(), 3, "o degrau de bloom não perdeu luzes");

        let motion = por_nome(&plano, "cumulativa: motion blur");
        assert_eq!(motion.settings.lens.as_ref().expect("lente").motion_blur, 0.5);
        assert!(motion.settings.lens.as_ref().expect("lente").dof_enabled, "o DOF do degrau anterior ficou");
        assert_eq!(motion.settings.atmosphere.fog.density, 0.0, "a névoa só entra no degrau seguinte");

        let nuvens = por_nome(&plano, "cumulativa: nuvens");
        assert_eq!(nuvens.settings.atmosphere.fog.density, 0.3);
        assert_eq!(nuvens.settings.atmosphere.clouds.density, 0.8);
    }

    #[test]
    fn variantes_isoladas_nao_herdam_recursos_da_base_ou_da_cadeia() {
        let plano = montar_variantes(&base(), Vec3::ZERO);

        let pontos = por_nome(&plano, "isolada: +2 pontuais com sombra");
        assert_eq!(pontos.luzes.len(), 2);
        assert_eq!(pontos.settings, base(), "settings da base, sem a cadeia");

        let area = por_nome(&plano, "isolada: +1 área com sombra");
        assert_eq!(area.luzes.len(), 1);
        assert_eq!(area.luzes[0].kind, LightKind::Area);

        let bloom = por_nome(&plano, "isolada: bloom");
        assert_eq!(bloom.settings.atmosphere.grade.bloom, 0.5);
        assert_eq!(bloom.settings.atmosphere.grade.vignette, 0.0, "a grade não veio junto");
        assert!(bloom.luzes.is_empty() && bloom.settings.lens.is_none());

        let grade = por_nome(&plano, "isolada: grade");
        assert_eq!(grade.settings.atmosphere.grade.vignette, 0.5);
        assert_eq!(grade.settings.atmosphere.grade.bloom, 0.1, "o bloom do padrão ficou");

        let dof = por_nome(&plano, "isolada: DOF");
        let lente = dof.settings.lens.as_ref().expect("lente");
        assert!(lente.dof_enabled);
        assert_eq!(lente.focus_distance, 8.0);
        assert_eq!(lente.aperture, 2.8);
        assert_eq!(lente.motion_blur, 0.0);

        let motion = por_nome(&plano, "isolada: motion blur");
        let lente = motion.settings.lens.as_ref().expect("lente");
        assert!(!lente.dof_enabled);
        assert_eq!(lente.motion_blur, 0.5);

        let fog = por_nome(&plano, "isolada: névoa");
        assert_eq!(fog.settings.atmosphere.fog.density, 0.3);
        assert_eq!(fog.settings.atmosphere.fog.steps, 32);

        let nuvens = por_nome(&plano, "isolada: nuvens");
        assert_eq!(nuvens.settings.atmosphere.clouds.density, 0.8);

        assert_eq!(por_nome(&plano, "isolada: sem bloom (padrão já liga)").settings.atmosphere.grade.bloom, 0.0);
        assert_eq!(por_nome(&plano, "isolada: sem nuvens (padrão já liga)").settings.atmosphere.clouds.density, 0.0);
    }

    #[test]
    fn presets_e_recursos_sem_campo_ficam_registrados() {
        let plano = montar_variantes(&base(), Vec3::ZERO);
        assert_eq!(por_nome(&plano, "preset: draft").settings.quality.preview, PreviewQuality::Draft);
        assert_eq!(por_nome(&plano, "preset: balanced").settings.quality.preview, PreviewQuality::Balanced);
        assert_eq!(por_nome(&plano, "preset: high").settings.quality.preview, PreviewQuality::High);
        assert_eq!(por_nome(&plano, "preset: balanced").settings, base());

        let puladas: Vec<&str> = plano.puladas.iter().map(|pulada| pulada.nome).collect();
        assert_eq!(puladas, vec!["IBL", "GI", "denoise de sombra"]);
        assert!(plano.puladas.iter().all(|pulada| !pulada.motivo.is_empty()));
    }

    #[test]
    fn custo_e_tabela_markdown_tem_valores_literais() {
        let medicoes = vec![
            Medicao {
                nome: "base (padrão)".to_owned(),
                tipo: Tipo::Base,
                mediana_ms: 10.0,
                p95_ms: 12.5,
            },
            Medicao {
                nome: "isolada: bloom".to_owned(),
                tipo: Tipo::Isolada,
                mediana_ms: 11.25,
                p95_ms: 14.0,
            },
            Medicao {
                nome: "preset: draft".to_owned(),
                tipo: Tipo::Preset,
                mediana_ms: 8.0,
                p95_ms: 9.0,
            },
        ];
        let linhas = montar_linhas(&medicoes);
        assert_eq!(linhas[0].custo_ms, 0.0);
        assert_eq!(linhas[1].custo_ms, 1.25);
        assert_eq!(linhas[2].custo_ms, -2.0);

        let esperado = "| Variante | Tipo | Mediana (ms) | p95 (ms) | Custo vs base (ms) |\n\
                        |---|---|---:|---:|---:|\n\
                        | base (padrão) | base | 10.00 | 12.50 | 0.00 |\n\
                        | isolada: bloom | isolada | 11.25 | 14.00 | +1.25 |\n\
                        | preset: draft | preset | 8.00 | 9.00 | -2.00 |";
        assert_eq!(formatar_tabela(&linhas), esperado);
    }

    #[test]
    fn json_do_relatorio_tem_chaves_e_valores_literais() {
        let linhas = vec![
            LinhaTabela {
                nome: "base (padrão)".to_owned(),
                tipo: Tipo::Base,
                mediana_ms: 10.0,
                p95_ms: 12.5,
                custo_ms: 0.0,
            },
            LinhaTabela {
                nome: "isolada: bloom".to_owned(),
                tipo: Tipo::Isolada,
                mediana_ms: 11.25,
                p95_ms: 14.0,
                custo_ms: 1.25,
            },
        ];
        let puladas = [Pulada {
            nome: "IBL",
            motivo: "sem campo",
        }];
        let resumo = ResumoExecucao {
            cena: "REF-praca-v1.json",
            largura: 1280,
            altura: 720,
            aquecimento: 120,
            quadros: 120,
            adaptador: AdaptadorResumo {
                nome: "teste",
                backend: "vulkan",
                software: false,
            },
            linhas: &linhas,
            puladas: &puladas,
            codigo_saida: 0,
        };
        let valor = json_resultado(&resumo);
        assert_eq!(valor["resolucao"], "1280x720");
        assert_eq!(valor["aquecimento"], 120);
        assert_eq!(valor["alvoMedianaMs"], 16.7);
        assert_eq!(valor["variantes"][0]["tipo"], "base");
        assert_eq!(valor["variantes"][1]["custoMs"], 1.25);
        assert_eq!(valor["previaPadraoMs"], 10.0);
        assert_eq!(valor["dentroDoAlvo"], true);
        assert_eq!(valor["puladas"][0]["nome"], "IBL");
        assert_eq!(valor["codigoSaida"], 0);
    }

    #[test]
    fn arredondamento_do_relatorio_usa_o_valor_literal() {
        assert_eq!(arredondar(2.5, 0), 3.0);
        assert_eq!(arredondar(1.25, 2), 1.25);
        assert_eq!(arredondar(16.7049, 3), 16.705);
        assert_eq!(arredondar(-2.0, 3), -2.0);
    }
}
