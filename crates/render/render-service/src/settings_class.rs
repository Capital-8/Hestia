//! W72 — classificação de mudanças de settings: **uniforme** × **rebuild**.
//!
//! O painel Render manda `render.settings.set` a cada gesto (arraste de deslizador, estudo solar,
//! presets). Nem toda mudança custa o mesmo: exposição, bloom, grade, piso e lente só trocam
//! uniformes e valem no próximo quadro; já atmosfera (hora/data/sol/nuvens/névoa), qualidade de
//! sombra e preset de qualidade (resolução do DDGI/orçamento de passes, sampler de textura) exigem
//! reconstruir caches, alvos/pipelines de sombra e o volume de GI.
//!
//! Esta classificação é pura e determinística (compara o settings anterior com o novo, sem GPU,
//! `HashMap`, tempo ou aleatoriedade). O serviço a usa para:
//! - contar mudanças caras na sessão ([`crate::settings::SettingsState`], `DispatchStats`);
//! - **não** deixar uma mudança uniforme mexer na geometria da prévia (a resolução adaptativa
//!   recriava os alvos de tela a cada passo do arraste — o rebuild que travava o app);
//! - manter o último quadro enquanto o trabalho caro (tabelas do céu, nuvens, fatias do DDGI)
//!   segue amortizado/em segundo plano, sem bloquear o laço que lê o socket.
//!
//! Ordem dos motivos é fixa ([`SettingsRebuildReason`]) para o log e os testes serem determinísticos.

use render_core::settings::RenderSettings;

/// Por que a mudança pede um rebuild (um settings pode pedir mais de um).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum SettingsRebuildReason {
    /// Hora/data/localização/sol/nuvens/vento/névoa/céu/volumétricos: LUTs do céu e cache das nuvens.
    Atmosfera,
    /// `shadows.quality` ou `quality.shadows`: atlas/cascatas/taps da sombra.
    QualidadeDeSombra,
    /// `quality.preview`: o preset decide o tier da prévia e, com ele, a resolução do DDGI e o
    /// orçamento dos passes.
    ResolucaoDoGi,
    /// `quality.atmosphere`: passos de marcha do céu/nuvens/névoa.
    QualidadeDaAtmosfera,
    /// `quality.textures`: filtro/anisotropia das texturas (sampler).
    QualidadeDeTexturas,
}

impl SettingsRebuildReason {
    /// Rótulo estável para log/diagnóstico.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Atmosfera => "atmosfera",
            Self::QualidadeDeSombra => "qualidade-de-sombra",
            Self::ResolucaoDoGi => "resolucao-do-gi",
            Self::QualidadeDaAtmosfera => "qualidade-da-atmosfera",
            Self::QualidadeDeTexturas => "qualidade-de-texturas",
        }
    }
}

/// Classificação de uma mudança de settings já validada.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SettingsClass {
    /// Aplica no próximo quadro trocando só uniformes: sem rebuild de caches, alvos ou pipelines.
    Uniforme,
    /// Exige trabalho caro; `motivos` vem na ordem fixa de [`SettingsRebuildReason`].
    Rebuild { motivos: Vec<SettingsRebuildReason> },
}

impl SettingsClass {
    #[must_use]
    pub const fn is_rebuild(&self) -> bool {
        matches!(self, Self::Rebuild { .. })
    }

    /// Motivos do rebuild (vazio quando uniforme).
    #[must_use]
    pub fn motivos(&self) -> &[SettingsRebuildReason] {
        match self {
            Self::Uniforme => &[],
            Self::Rebuild { motivos } => motivos,
        }
    }

    /// Resumo determinístico para log (`"uniforme"` ou `"rebuild: atmosfera+qualidade-de-sombra"`).
    #[must_use]
    pub fn resumo(&self) -> String {
        match self {
            Self::Uniforme => "uniforme".to_owned(),
            Self::Rebuild { motivos } => {
                let lista: Vec<&str> = motivos.iter().map(|motivo| motivo.as_str()).collect();
                format!("rebuild: {}", lista.join("+"))
            }
        }
    }
}

/// Compara dois settings do `render-core` e devolve o que a mudança exige.
///
/// Campos que só trocam uniformes (exposição, grade, piso, lente, iluminação global, sombra ligada/
/// desligada/`sharpness`, texturas globais, `temporalAA`, `maxFps`, arestas, preset de captura) não
/// entram em nenhum motivo: o serviço os aplica no próximo quadro, sem rebuild.
#[must_use]
pub fn classificar_settings(antes: &RenderSettings, depois: &RenderSettings) -> SettingsClass {
    let mut motivos = Vec::new();
    if atmosfera_muda(antes, depois) {
        motivos.push(SettingsRebuildReason::Atmosfera);
    }
    if sombra_muda(antes, depois) {
        motivos.push(SettingsRebuildReason::QualidadeDeSombra);
    }
    if depois.quality.preview != antes.quality.preview {
        motivos.push(SettingsRebuildReason::ResolucaoDoGi);
    }
    if depois.quality.atmosphere != antes.quality.atmosphere {
        motivos.push(SettingsRebuildReason::QualidadeDaAtmosfera);
    }
    if depois.quality.textures != antes.quality.textures {
        motivos.push(SettingsRebuildReason::QualidadeDeTexturas);
    }
    if motivos.is_empty() {
        SettingsClass::Uniforme
    } else {
        SettingsClass::Rebuild { motivos }
    }
}

/// Atmosfera **física**: tudo o que alimenta as LUTs do céu/cache das nuvens. `exposure` e `grade`
/// ficam de fora de propósito (são uniformes do tonemap/grade).
fn atmosfera_muda(antes: &RenderSettings, depois: &RenderSettings) -> bool {
    let a = &antes.atmosphere;
    let b = &depois.atmosphere;
    a.time_of_day != b.time_of_day
        || a.date != b.date
        || a.time_zone != b.time_zone
        || a.latitude != b.latitude
        || a.longitude != b.longitude
        || a.true_north_offset != b.true_north_offset
        || a.sun != b.sun
        || a.clouds != b.clouds
        || a.wind != b.wind
        || a.fog != b.fog
        || a.sky != b.sky
        || a.volumetric != b.volumetric
}

/// Qualidade de sombra vem do bloco `shadows` **e** do preset (`quality.shadows`).
fn sombra_muda(antes: &RenderSettings, depois: &RenderSettings) -> bool {
    antes.shadows.quality != depois.shadows.quality || antes.quality.shadows != depois.quality.shadows
}

/// W72 + G-materiais-vivo: atualizações recebidas por `scene.materials.update` alteram apenas o
/// buffer `MaterialGpu` e as texturas na GPU; malhas, BVH, céu e sombras ficam intactos.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MaterialUpdateClass {
    Uniforme,
}

impl MaterialUpdateClass {
    #[must_use]
    pub const fn resumo(self) -> &'static str {
        match self {
            Self::Uniforme => "uniforme",
        }
    }
}

/// Classifica uma atualização em lote de materiais (`scene.materials.update`) no modelo W72.
#[must_use]
pub const fn classificar_atualizacao_material(quantidade_materiais: usize) -> MaterialUpdateClass {
    let _ = quantidade_materiais;
    MaterialUpdateClass::Uniforme
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> RenderSettings {
        RenderSettings::default()
    }

    #[test]
    fn cinquenta_passos_de_exposicao_sao_uniformes() {
        // Antes da W72 cada passo também recriava os alvos de tela (resolução adaptativa por
        // `settingsRev`); a classificação prova que nenhum deles pede rebuild.
        let mut uniformes = 0;
        let mut atual = base();
        for passo in 0..50_u32 {
            let mut proximo = atual.clone();
            proximo.atmosphere.exposure.ev = f64::from(passo) * 0.01;
            let classe = classificar_settings(&atual, &proximo);
            assert_eq!(classe, SettingsClass::Uniforme, "passo {passo}");
            if !classe.is_rebuild() {
                uniformes += 1;
            }
            atual = proximo;
        }
        assert_eq!(uniformes, 50);
    }

    #[test]
    fn hora_do_dia_e_rebuild_de_atmosfera() {
        let antes = base();
        let mut depois = antes.clone();
        depois.atmosphere.time_of_day = 9.5;
        assert_eq!(
            classificar_settings(&antes, &depois),
            SettingsClass::Rebuild {
                motivos: vec![SettingsRebuildReason::Atmosfera]
            }
        );
    }

    #[test]
    fn qualidade_de_sombra_e_resolucao_do_gi_tem_motivos_proprios_e_ordenados() {
        let antes = base();
        let mut depois = antes.clone();
        depois.shadows.quality = render_core::settings::QualityLevel::Ultra;
        depois.quality.preview = render_core::settings::PreviewQuality::High;
        depois.atmosphere.date = "2026-06-21".to_owned();
        let classe = classificar_settings(&antes, &depois);
        assert_eq!(
            classe.motivos(),
            &[
                SettingsRebuildReason::Atmosfera,
                SettingsRebuildReason::QualidadeDeSombra,
                SettingsRebuildReason::ResolucaoDoGi,
            ]
        );
        assert_eq!(classe.resumo(), "rebuild: atmosfera+qualidade-de-sombra+resolucao-do-gi");
    }

    #[test]
    fn uniformes_nao_entram_em_nenhum_motivo() {
        let antes = base();
        let mut depois = antes.clone();
        depois.atmosphere.grade.saturation = 1.4;
        depois.atmosphere.exposure.ev = -1.5;
        depois.atmosphere.exposure.mode = Some(render_core::settings::ExposureMode::Manual);
        depois.ground.roughness = 0.4;
        depois.ground.mode = render_core::settings::GroundMode::Plane;
        depois.shadows.enabled = false;
        depois.shadows.sharpness = 0.9;
        depois.shadows.cloud_shadow = false;
        depois.quality.temporal_aa = false;
        depois.quality.max_fps = 30;
        depois.quality.capture = render_core::settings::CaptureQuality::Draft;
        depois.quality.moving_render_scale = Some(80);
        depois.quality.ai_denoise = Some(false);
        depois.lens = Some(render_core::settings::LensSettings::default());
        depois.lighting = Some(render_core::settings::LightingSettings::default());
        depois.textures = Some(render_core::settings::TextureSettings::default());
        depois.photo = Some(render_core::settings::PhotoSettings {
            local_tonemap: 0.5,
            auto_white_balance: true,
            tone_curve: render_core::settings::ToneCurve::Agx,
            color_look: render_core::settings::ColorLook::Architectural,
            color_look_strength: 0.65,
            film_grain: 0.08,
            lens_flare: 0.15,
            chromatic_aberration: 0.12,
        });
        assert_eq!(classificar_settings(&antes, &depois), SettingsClass::Uniforme);
        assert_eq!(classificar_settings(&antes, &depois).resumo(), "uniforme");
    }

    #[test]
    fn atualizacao_material_ao_vivo_eh_sempre_uniforme() {
        assert_eq!(classificar_atualizacao_material(1), MaterialUpdateClass::Uniforme);
        assert_eq!(classificar_atualizacao_material(16).resumo(), "uniforme");
    }
}
