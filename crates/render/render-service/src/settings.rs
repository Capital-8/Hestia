//! Settings do serviço: validação sem clamp, `settingsHash` canônico e *last-wins*
//! (`PROTOCOLO §3.5/§6.1`, `SCHEMAS §1`).
//!
//! Regras aplicadas aqui:
//!
//! - o objeto chega **completo** (replace) já validado pelo decodificador do protocolo; o serviço
//!   revalida no modelo do `render-core` (fonte única do `settingsHash`) e **nunca** corrige um
//!   valor: faixa/tipo/`NaN`/`Inf` voltam como `invalid_settings` e o último settings aplicado
//!   permanece intacto (`SCHEMAS §1.3`);
//! - `quality.denoise` é reservado e volta como `unsupported_feature` (F6), também sem clamp;
//! - `settingsRev ≤` aplicado é **ignorado** (duplicata/atraso); salto é aceito porque o objeto é
//!   completo;
//! - o host limita a **20/s** com debounce de **80 ms** ([`HostSettingsPacer::try_send`], que
//!   consome a mudança); o backend aplica o último que chegar, porque uma mensagem atrasada não
//!   pode reaquecer um passe antigo.

use crate::settings_class::{classificar_settings, SettingsClass};
use render_core::settings::RenderSettings as CoreSettings;
use render_protocol::limits::{SETTINGS_DEBOUNCE_MS, SETTINGS_MAX_PER_SECOND};
use render_protocol::{ProtocolError, RenderSettings};

/// Settings aplicados na sessão (não no job: cada job pina a própria cópia).
#[derive(Debug, Clone, PartialEq)]
pub struct AppliedSettings {
    pub revision: u32,
    /// `settingsHash` de `CONTRATO-CENA §5.4`: `blake3:<64 hex>` do JSON canônico.
    pub hash: String,
    /// Objeto completo, usado pelos pins do job e por quem for montar a cena.
    pub settings: RenderSettings,
    pub applied_at_ms: u64,
    /// W72: o que a mudança pediu em relação ao settings anterior (`None` no primeiro settings,
    /// que é a montagem inicial da sessão, não uma mudança).
    pub class: Option<SettingsClass>,
}

/// Resultado de um `render.settings.set`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SettingsChange {
    /// Aplicado; `hash` é o `settingsHash` canônico.
    Applied { revision: u32, hash: String },
    /// `settingsRev` não é maior que o aplicado; o estado não mudou.
    IgnoredOlder { requested: u32, applied: u32 },
}

/// Estado dos settings da sessão (o job não lê daqui: recebe a cópia pinada).
#[derive(Debug, Default, Clone)]
pub struct SettingsState {
    applied: Option<AppliedSettings>,
    applied_count: u64,
    ignored_count: u64,
    /// W72: quantas mudanças aplicadas só trocaram uniformes / exigiram rebuild.
    uniform_count: u64,
    rebuild_count: u64,
    /// Settings do `render-core` da última aplicação: base da classificação sem re-serializar.
    applied_core: Option<CoreSettings>,
}

impl SettingsState {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Valida e aplica o objeto completo. Erro nunca altera o estado.
    pub fn apply(&mut self, revision: u32, settings: RenderSettings, now_ms: u64) -> Result<SettingsChange, ProtocolError> {
        // `PROTOCOLO §3.5`: `settingsRev ≤` aplicado é **ignorado** (duplicata/atraso), e o
        // corpo nem precisa ser válido — um objeto velho não pode gerar `invalid_settings` nem
        // reaquecer um passe. Por isso a checagem de revisão vem **antes** da validação (`L1`).
        if let Some(current) = &self.applied {
            if revision <= current.revision {
                self.ignored_count = self.ignored_count.saturating_add(1);
                return Ok(SettingsChange::IgnoredOlder {
                    requested: revision,
                    applied: current.revision,
                });
            }
        }

        // O decodificador já validou; a revalidação garante o mesmo veredito em qualquer borda
        // (web, testes, chamada direta) e mantém o `unsupported_feature` do denoise.
        settings.validate()?;
        let core = to_core(&settings)?;
        let issues = core.validate();
        if let Some(issue) = issues.first() {
            return Err(ProtocolError::invalid_settings(format!("{}: {}", issue.field, issue.message)));
        }
        let hash = core.settings_hash();
        // W72: uniforme × rebuild em relação ao settings anterior (o primeiro é montagem inicial).
        let class = self.applied_core.as_ref().map(|antes| classificar_settings(antes, &core));
        match &class {
            Some(SettingsClass::Uniforme) => self.uniform_count = self.uniform_count.saturating_add(1),
            Some(SettingsClass::Rebuild { .. }) => self.rebuild_count = self.rebuild_count.saturating_add(1),
            None => {}
        }
        self.applied_core = Some(core);

        self.applied = Some(AppliedSettings {
            revision,
            hash: hash.clone(),
            settings,
            applied_at_ms: now_ms,
            class,
        });
        self.applied_count = self.applied_count.saturating_add(1);
        Ok(SettingsChange::Applied { revision, hash })
    }

    #[must_use]
    pub fn current(&self) -> Option<&AppliedSettings> {
        self.applied.as_ref()
    }

    #[must_use]
    pub fn revision(&self) -> Option<u32> {
        self.applied.as_ref().map(|applied| applied.revision)
    }

    #[must_use]
    pub fn hash(&self) -> Option<&str> {
        self.applied.as_ref().map(|applied| applied.hash.as_str())
    }

    #[must_use]
    pub fn applied_count(&self) -> u64 {
        self.applied_count
    }

    #[must_use]
    pub fn ignored_count(&self) -> u64 {
        self.ignored_count
    }

    /// W72: classificação da última mudança aplicada (`None` no primeiro settings da sessão).
    #[must_use]
    pub fn class(&self) -> Option<&SettingsClass> {
        self.applied.as_ref().and_then(|applied| applied.class.as_ref())
    }

    /// W72: mudanças aplicadas que só trocaram uniformes.
    #[must_use]
    pub fn uniform_count(&self) -> u64 {
        self.uniform_count
    }

    /// W72: mudanças aplicadas que pediram rebuild (atmosfera, sombra, preset…).
    #[must_use]
    pub fn rebuild_count(&self) -> u64 {
        self.rebuild_count
    }
}

/// Converte o tipo de fio para o modelo canônico do `render-core`. Campo/tipo incompatível é
/// `invalid_settings` (fail-closed), nunca um valor corrigido.
fn to_core(settings: &RenderSettings) -> Result<CoreSettings, ProtocolError> {
    let value = serde_json::to_value(settings).map_err(|error| ProtocolError::invalid_settings(format!("settings: {error}")))?;
    serde_json::from_value(value).map_err(|error| ProtocolError::invalid_settings(format!("settings: {error}")))
}

/// Portão do **host** para `render.settings.set` (`PROTOCOLO §3.5/§6.1`).
///
/// O backend não precisa dele (aplica o último); o supervisor usa a mesma regra para não mandar
/// mais de 20 por segundo e para agrupar mudanças num debounce de 80 ms. A implementação fica
/// aqui para que o número e o teste sejam únicos no workspace Rust.
///
/// `try_send` **consome a mudança**: sem `change_id` novo, o mesmo settings não é reenviado, por
/// mais que o intervalo de 50 ms já tenha vencido (`A1`).
#[derive(Debug, Clone)]
pub struct HostSettingsPacer {
    last_sent_ms: Option<u64>,
    last_sent_change: Option<u64>,
    debounce_ms: u64,
    min_interval_ms: u64,
}

impl Default for HostSettingsPacer {
    fn default() -> Self {
        Self::new()
    }
}

impl HostSettingsPacer {
    #[must_use]
    pub fn new() -> Self {
        Self {
            last_sent_ms: None,
            last_sent_change: None,
            debounce_ms: SETTINGS_DEBOUNCE_MS,
            min_interval_ms: 1_000 / u64::from(SETTINGS_MAX_PER_SECOND),
        }
    }

    /// `true` somente quando: (a) `change_id` ainda não foi enviada, (b) o debounce de 80 ms desde
    /// `changed_at_ms` venceu e (c) o teto de 20/s permite. Quando devolve `true`, a mudança é
    /// registrada como enviada — chamadas repetidas com o mesmo `change_id` devolvem `false`
    /// mesmo muito depois (`A1`).
    pub fn try_send(&mut self, change_id: u64, changed_at_ms: u64, now_ms: u64) -> bool {
        if self.last_sent_change == Some(change_id) {
            return false;
        }
        if now_ms.saturating_sub(changed_at_ms) < self.debounce_ms {
            return false;
        }
        match self.last_sent_ms {
            Some(last) if now_ms.saturating_sub(last) < self.min_interval_ms => false,
            _ => {
                self.last_sent_ms = Some(now_ms);
                self.last_sent_change = Some(change_id);
                true
            }
        }
    }

    /// Última mudança efetivamente consumida (diagnóstico e teste de paridade com o supervisor).
    #[must_use]
    pub fn last_sent_change(&self) -> Option<u64> {
        self.last_sent_change
    }

    #[must_use]
    pub fn debounce_ms(&self) -> u64 {
        self.debounce_ms
    }

    #[must_use]
    pub fn min_interval_ms(&self) -> u64 {
        self.min_interval_ms
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::settings::RenderSettings as Core;

    fn wire() -> RenderSettings {
        serde_json::from_value(Core::default().to_wire_value()).expect("default é settings válido")
    }

    #[test]
    fn primeiro_settings_vira_hash_canonico_e_repeticoes_sao_ignoradas() {
        let mut state = SettingsState::new();
        let settings = wire();
        let expected = render_core::settings_hash(&Core::default());
        match state.apply(7, settings.clone(), 10).unwrap() {
            SettingsChange::Applied { revision, hash } => {
                assert_eq!(revision, 7);
                assert_eq!(hash, expected);
            }
            other => panic!("esperava aplicado, veio {other:?}"),
        }
        assert!(matches!(
            state.apply(7, settings.clone(), 20).unwrap(),
            SettingsChange::IgnoredOlder { requested: 7, applied: 7 }
        ));
        assert!(matches!(state.apply(6, settings, 30).unwrap(), SettingsChange::IgnoredOlder { .. }));
        assert_eq!(state.applied_count(), 1);
        assert_eq!(state.ignored_count(), 2);
        assert_eq!(state.revision(), Some(7));
    }

    #[test]
    fn cinquenta_mudancas_uniformes_nao_contam_rebuild() {
        // W72: mede o custo classificado de um arraste (50 passos) numa mudança que só troca uniforme.
        let mut state = SettingsState::new();
        let mut settings = wire();
        assert!(state.class().is_none(), "primeiro settings é montagem inicial, não mudança");
        state.apply(1, settings.clone(), 0).unwrap();
        for passo in 0..50_u32 {
            settings.atmosphere.exposure.ev = f64::from(passo) * 0.01;
            state.apply(2 + passo, settings.clone(), u64::from(passo) + 1).unwrap();
        }
        assert_eq!(state.uniform_count(), 50);
        assert_eq!(state.rebuild_count(), 0);
        assert_eq!(state.class().map(SettingsClass::resumo), Some("uniforme".to_owned()));
    }

    #[test]
    fn hora_do_dia_e_preset_contam_como_rebuild() {
        let mut state = SettingsState::new();
        let mut settings = wire();
        state.apply(1, settings.clone(), 0).unwrap();
        settings.atmosphere.time_of_day = 9.5;
        state.apply(2, settings.clone(), 1).unwrap();
        assert_eq!(state.rebuild_count(), 1);
        assert_eq!(state.uniform_count(), 0);
        let motivos = state.class().expect("classe presente").motivos();
        assert_eq!(motivos.len(), 1);
        assert_eq!(motivos[0], crate::settings_class::SettingsRebuildReason::Atmosfera);
    }

    #[test]
    fn settings_fora_da_faixa_nao_aplica_nem_clampa() {
        let mut state = SettingsState::new();
        state.apply(1, wire(), 0).unwrap();
        let mut bad = wire();
        bad.atmosphere.time_of_day = 25.0;
        let error = state.apply(2, bad, 1).expect_err("timeOfDay 25 é inválido");
        assert_eq!(error.code, render_protocol::ErrorCode::InvalidSettings);
        assert_eq!(state.revision(), Some(1), "o último válido continua aplicado");
        assert_eq!(state.applied_count(), 1);
    }

    #[test]
    fn denoise_e_unsupported_feature_sem_aplicar() {
        let mut state = SettingsState::new();
        let mut settings = wire();
        settings.quality.denoise = true;
        let error = state.apply(1, settings, 0).expect_err("denoise é F6");
        assert_eq!(error.code, render_protocol::ErrorCode::UnsupportedFeature);
        assert!(state.current().is_none());
    }

    #[test]
    fn rev_antigo_invalido_e_ignorado_antes_da_validacao() {
        let mut state = SettingsState::new();
        state.apply(5, wire(), 0).unwrap();
        let mut bad = wire();
        bad.atmosphere.time_of_day = 25.0;
        assert!(matches!(
            state.apply(5, bad.clone(), 10).unwrap(),
            SettingsChange::IgnoredOlder { requested: 5, applied: 5 }
        ));
        assert!(matches!(
            state.apply(4, bad, 20).unwrap(),
            SettingsChange::IgnoredOlder { requested: 4, applied: 5 }
        ));
        assert_eq!(state.revision(), Some(5), "rev antigo não vira invalid_settings");
        assert_eq!(state.applied_count(), 1);
        assert_eq!(state.ignored_count(), 2);
    }

    #[test]
    fn lens_do_fio_chega_ao_core_muda_o_hash_e_recusa_faixa_sem_clamp() {
        let mut state = SettingsState::new();
        let base_hash = state
            .apply(1, wire(), 0)
            .map(|change| match change {
                SettingsChange::Applied { hash, .. } => hash,
                other => panic!("esperava aplicado, veio {other:?}"),
            })
            .unwrap();

        let mut value = serde_json::to_value(wire()).expect("wire serializa");
        value["lens"] = serde_json::json!({ "dofEnabled": true, "focusDistance": 4.25, "aperture": 2.8, "motionBlur": 0.35 });
        let with_lens: RenderSettings = serde_json::from_value(value.clone()).expect("lens decodifica");
        let lens = with_lens.lens.as_ref().expect("lens presente");
        assert_eq!(lens.focus_distance, 4.25);
        assert_eq!(lens.aperture, 2.8);
        assert_eq!(lens.motion_blur, 0.35);
        let hash = state
            .apply(2, with_lens, 1)
            .map(|change| match change {
                SettingsChange::Applied { hash, .. } => hash,
                other => panic!("esperava aplicado, veio {other:?}"),
            })
            .unwrap();
        assert_ne!(hash, base_hash, "lens presente entra no hash canônico");
        assert!(state.current().expect("aplicado").settings.lens.is_some(), "o tipo do fio preserva lens");

        let mut bad = value;
        bad["lens"] = serde_json::json!({ "dofEnabled": true, "focusDistance": 0.05, "aperture": 2.8, "motionBlur": 0.35 });
        let settings: RenderSettings = serde_json::from_value(bad).expect("decodifica mesmo inválido");
        let error = state.apply(3, settings, 2).expect_err("focusDistance 0,05 é inválido");
        assert_eq!(error.code, render_protocol::ErrorCode::InvalidSettings);
        assert_eq!(state.revision(), Some(2), "o último válido continua aplicado");
    }

    #[test]
    fn volumetrico_do_fio_chega_ao_core_muda_o_hash_e_recusa_faixa_sem_clamp() {
        let mut state = SettingsState::new();
        let base_hash = state
            .apply(1, wire(), 0)
            .map(|change| match change {
                SettingsChange::Applied { hash, .. } => hash,
                other => panic!("esperava aplicado, veio {other:?}"),
            })
            .unwrap();
        assert!(
            state.current().expect("aplicado").settings.atmosphere.volumetric.is_none(),
            "ausente preserva o fio"
        );

        let mut value = serde_json::to_value(wire()).expect("wire serializa");
        value["atmosphere"]["volumetric"] = serde_json::json!({ "enabled": true, "intensity": 0.25 });
        let with_volumetric: RenderSettings = serde_json::from_value(value.clone()).expect("volumetric decodifica");
        let volumetric = with_volumetric.atmosphere.volumetric.as_ref().expect("bloco presente");
        assert!(volumetric.enabled);
        assert_eq!(volumetric.intensity, 0.25);
        let hash = state
            .apply(2, with_volumetric, 1)
            .map(|change| match change {
                SettingsChange::Applied { hash, .. } => hash,
                other => panic!("esperava aplicado, veio {other:?}"),
            })
            .unwrap();
        assert_ne!(hash, base_hash, "volumetric presente entra no hash canônico");
        assert!(state.current().expect("aplicado").settings.atmosphere.volumetric.is_some());

        let mut bad = value;
        bad["atmosphere"]["volumetric"] = serde_json::json!({ "enabled": true, "intensity": 1.5 });
        let settings: RenderSettings = serde_json::from_value(bad).expect("decodifica mesmo inválido");
        let error = state.apply(3, settings, 2).expect_err("intensity 1,5 é inválido");
        assert_eq!(error.code, render_protocol::ErrorCode::InvalidSettings);
        assert_eq!(state.revision(), Some(2), "o último válido continua aplicado");
    }

    #[test]
    fn nitidez_do_fio_chega_ao_core_muda_o_hash_e_recusa_faixa_sem_clamp() {
        let mut state = SettingsState::new();
        let base_hash = state
            .apply(1, wire(), 0)
            .map(|change| match change {
                SettingsChange::Applied { hash, .. } => hash,
                other => panic!("esperava aplicado, veio {other:?}"),
            })
            .unwrap();
        let sem_bloco = state.current().expect("aplicado").settings.clone();
        let core = Core::from_json_str(&serde_json::to_string(&sem_bloco).expect("wire")).expect("core");
        assert_eq!(core.quality.sharpness, None, "ausente preserva o fio");
        // Ausente = ligada com 0,4 no core (o padrão da ficha W76).
        assert!(core.quality.sharpness_enabled());
        assert_eq!(core.quality.sharpness_strength(), 0.4);

        let mut value = serde_json::to_value(wire()).expect("wire serializa");
        value["quality"]["sharpness"] = serde_json::json!({ "enabled": false, "strength": 0.8 });
        let com_nitidez: RenderSettings = serde_json::from_value(value.clone()).expect("sharpness decodifica");
        let sharpness = com_nitidez.quality.sharpness.as_ref().expect("bloco presente");
        assert!(!sharpness.enabled);
        assert_eq!(sharpness.strength, 0.8);
        let hash = state
            .apply(2, com_nitidez, 1)
            .map(|change| match change {
                SettingsChange::Applied { hash, .. } => hash,
                other => panic!("esperava aplicado, veio {other:?}"),
            })
            .unwrap();
        assert_ne!(hash, base_hash, "sharpness presente entra no hash canônico");
        assert!(state.current().expect("aplicado").settings.quality.sharpness.is_some());

        let mut bad = value;
        bad["quality"]["sharpness"] = serde_json::json!({ "enabled": true, "strength": 1.5 });
        let settings: RenderSettings = serde_json::from_value(bad).expect("decodifica mesmo inválido");
        let error = state.apply(3, settings, 2).expect_err("strength 1,5 é inválido");
        assert_eq!(error.code, render_protocol::ErrorCode::InvalidSettings);
        assert_eq!(state.revision(), Some(2), "o último válido continua aplicado");
    }

    #[test]
    fn pacer_do_host_respeita_80ms_20_por_segundo_e_consome_a_mudanca() {
        let mut pacer = HostSettingsPacer::new();
        assert_eq!(pacer.debounce_ms(), 80);
        assert_eq!(pacer.min_interval_ms(), 50);
        assert!(!pacer.try_send(1, 1_000, 1_050), "debounce de 80 ms ainda não venceu");
        assert!(pacer.try_send(1, 1_000, 1_080));
        assert_eq!(pacer.last_sent_change(), Some(1));
        assert!(!pacer.try_send(1, 1_000, 1_600), "a mesma mudança não é reenviada (A1)");
        assert!(!pacer.try_send(2, 0, 1_100), "50 ms desde o último envio");
        assert!(pacer.try_send(2, 0, 1_130));
        assert_eq!(pacer.last_sent_change(), Some(2));

        let mut sent = 0;
        let mut pacer = HostSettingsPacer::new();
        for change in 0..20 {
            if pacer.try_send(change, 0, 1_000 + change * 50) {
                sent += 1;
            }
        }
        assert_eq!(sent, 20, "20 envios no primeiro segundo");
        assert!(!pacer.try_send(20, 0, 1_999), "a 21ª mudança ainda cai na janela de 50 ms");
        assert!(pacer.try_send(20, 0, 2_000), "o segundo seguinte libera de novo");
    }
}
