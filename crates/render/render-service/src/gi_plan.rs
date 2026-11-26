//! Decisão de qualidade do GI por traço em tela (F5.1/F5.4) e do denoise da sombra RT (F4.4).
//!
//! Funções **puras** (sem GPU), no mesmo espírito de [`crate::post_plan`]: o `render_once` só cria
//! texturas, compila pipelines e grava passes quando a decisão manda. Com o GI desligado (preset
//! `draft`) ou o denoise da sombra sem máscara RT, nenhum recurso novo é alocado e a imagem fica
//! bit a bit a de hoje (regra de ouro da W22b).
//!
//! O mapeamento é por preset de renderização (`render_core::Tier`):
//! - `draft`: GI **desligado**;
//! - `medium` (prévia “balanced”): traço em **um quarto** de resolução (`scale = 4`) — o preset de
//!   prévia tem o orçamento de 3 ms a 1280×720 e o traço é o passe mais caro; o upscale bilateral
//!   na composição reconstrói a borda;
//! - `high`: traço em **meia** resolução (`scale = 2`);
//! - `ultra` e `capture`: resolução cheia (`scale = 1`), com mais raios em [`gi_rays`].
//!
//! O denoise da máscara de sombra (F4.4) só roda quando o nó `shadows-rt` executou de fato; sem RT
//! não há máscara a filtrar e o `fs_direct` continua lendo a visibilidade branca neutra.

use render_core::Tier;

/// O que o nó `gi-trace` liga neste frame (lógica pura, testável sem GPU).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GiRunPlan {
    /// O traço e o denoiser do GI executam.
    pub enabled: bool,
    /// Fator de redução do traço: `1` (cheia), `2` (meia) ou `4` (quarto). Ignorado quando desligado.
    pub scale: u32,
}

/// GI no render de produção. **Desligado** (2026-11-25, terceira conferência em GPU): depois da W26a sumiram os
/// vagalumes, mas ficaram blocos serrilhados (upscale de baixa resolução) na esfera, na parede e no cilindro com sol
/// baixo, e +4–5 ms por quadro a 960×540. Religar só com a imagem limpa e dentro do orçamento.
pub const GI_IN_PRODUCTION: bool = false;

impl GiRunPlan {
    /// Aplica o interruptor de produção à decisão do preset.
    #[must_use]
    pub const fn for_production(mut self) -> Self {
        self.enabled = self.enabled && GI_IN_PRODUCTION;
        self
    }

    /// Fator de redução do traço (sempre `1` com o GI desligado).
    #[must_use]
    pub const fn scale(self) -> u32 {
        if self.enabled {
            self.scale
        } else {
            1
        }
    }
}

/// Decide o GI pelo preset efetivo do frame.
#[must_use]
pub const fn gi_run_plan(tier: Tier) -> GiRunPlan {
    match tier {
        // spec: SPEC-QUALIDADE-PRESETS §7 (GI v1 desligada; a ficha W22b liga por preset) — `draft` sem GI.
        Tier::Draft => GiRunPlan { enabled: false, scale: 1 },
        // spec: ficha W25d §Orçamento — `medium` num quarto de resolução para caber em ≤ 3 ms a 1280×720.
        Tier::Medium => GiRunPlan { enabled: true, scale: 4 },
        // spec: ficha W25d §Orçamento — `high` em meia resolução (o custo do `medium` antigo).
        Tier::High => GiRunPlan { enabled: true, scale: 2 },
        // spec: ficha W22b — presets acima de `high` em resolução cheia (nunca menos que `high`).
        Tier::Ultra | Tier::Capture => GiRunPlan { enabled: true, scale: 1 },
    }
}

/// Raios por pixel do traço do GI no preset: 2 no traço base, 4 em `ultra`/`capture`
/// (`render_raster::gi_trace::GiPlan`).
#[must_use]
pub const fn gi_rays(tier: Tier) -> u32 {
    match tier {
        // spec: docs/render/GI-F5.1.md §Parâmetros — `GI_RAYS_HIGH = 2` no preset base.
        Tier::Draft | Tier::Medium | Tier::High => 2,
        // spec: docs/render/GI-F5.1.md §Parâmetros — `GI_RAYS_ULTRA = 4` no teto de qualidade.
        Tier::Ultra | Tier::Capture => 4,
    }
}

/// O denoise da sombra RT roda só quando o nó `shadows-rt` executou (máscara por raio disponível).
#[must_use]
pub const fn shadow_denoise_enabled(rt_executed: bool) -> bool {
    rt_executed
}

/// Reset do histórico temporal do GI com a **mesma regra do TAA**: primeiro quadro, salto de câmera
/// (`TAA_CAMERA_JUMP_M`) ou corte de cena reiniciam o histórico; sem isso, o denoiser acumula.
#[must_use]
pub const fn gi_history_reset(valid: bool, camera_jump: bool, scene_cut: bool) -> bool {
    !valid || camera_jump || scene_cut
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gi_por_preset_tem_valores_literais() {
        assert_eq!(gi_run_plan(Tier::Draft), GiRunPlan { enabled: false, scale: 1 });
        assert_eq!(gi_run_plan(Tier::Medium), GiRunPlan { enabled: true, scale: 4 });
        assert_eq!(gi_run_plan(Tier::High), GiRunPlan { enabled: true, scale: 2 });
        assert_eq!(gi_run_plan(Tier::Ultra), GiRunPlan { enabled: true, scale: 1 });
        assert_eq!(gi_run_plan(Tier::Capture), gi_run_plan(Tier::Ultra));
    }

    #[test]
    fn escala_e_raios_por_preset_sao_literais() {
        assert_eq!(gi_run_plan(Tier::Draft).scale(), 1);
        assert_eq!(gi_run_plan(Tier::Medium).scale(), 4);
        assert_eq!(gi_run_plan(Tier::High).scale(), 2);
        assert_eq!(gi_run_plan(Tier::Ultra).scale(), 1);
        assert_eq!(gi_rays(Tier::Draft), 2);
        assert_eq!(gi_rays(Tier::Medium), 2);
        assert_eq!(gi_rays(Tier::High), 2);
        assert_eq!(gi_rays(Tier::Ultra), 4);
        assert_eq!(gi_rays(Tier::Capture), 4);
    }

    #[test]
    fn denoise_da_sombra_so_com_o_rt_executado() {
        assert!(!shadow_denoise_enabled(false));
        assert!(shadow_denoise_enabled(true));
    }

    /// W25b: a prévia padrão (`balanced` ⇒ `medium`) roda **só CSM+PCSS**: o plano não pede raios, então
    /// o nó `shadows-rt` não executa e o denoise (F4.4) não tem máscara a filtrar. Com raios (`high` e o
    /// still), o nó executa e o denoise é aplicado (`shadow_denoise_enabled`).
    #[test]
    fn previa_balanced_e_csm_pcss_e_o_denoise_so_liga_quando_ha_raio() {
        use render_core::{QualityPlan, RenderSettings, Tier};
        let preview = QualityPlan::for_preview(&RenderSettings::default());
        assert_eq!(preview.tier, Tier::Medium);
        assert_eq!(preview.rt_shadow_samples, 0);
        assert!(!shadow_denoise_enabled(preview.rt_shadow_samples > 0));
        assert_eq!(QualityPlan::for_tier(Tier::High).rt_shadow_samples, 1);
        assert!(shadow_denoise_enabled(QualityPlan::for_tier(Tier::High).rt_shadow_samples > 0));
    }

    /// Regra de ouro da W22b: com o GI desligado em produção nenhum recurso é alocado e a imagem é a
    /// de hoje. O interruptor `GI_IN_PRODUCTION` é o único ponto que liga o módulo em todos os presets.
    #[test]
    fn gi_desligado_em_producao_nao_aloca_nem_muda_a_imagem() {
        // `draft` nunca roda o GI (contrato do preset); os demais seguem o interruptor de produção.
        assert!(!gi_run_plan(Tier::Draft).for_production().enabled);
        for tier in [Tier::Medium, Tier::High, Tier::Ultra, Tier::Capture] {
            let plan = gi_run_plan(tier).for_production();
            assert_eq!(plan.enabled, GI_IN_PRODUCTION, "{tier:?}");
            if !GI_IN_PRODUCTION {
                assert!(!plan.enabled, "{tier:?} ligou o GI com o interruptor desligado");
                assert_eq!(plan.scale(), 1, "{tier:?}: sem redução quando o GI não roda");
            }
        }
    }

    #[test]
    fn reset_do_historico_segue_a_regra_do_taa() {
        // Primeiro quadro, salto de câmera e corte de cena reiniciam.
        assert!(gi_history_reset(false, false, false));
        assert!(gi_history_reset(true, true, false));
        assert!(gi_history_reset(true, false, true));
        assert!(gi_history_reset(false, true, true));
        // Histórico válido, câmera contínua e cena estável: acumula.
        assert!(!gi_history_reset(true, false, false));
    }
}
