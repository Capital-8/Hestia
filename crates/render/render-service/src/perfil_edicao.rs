//! Instrumentação de etapas de edição ao vivo (Etapa 0, desligada por padrão).
//!
//! Ativada exclusivamente por `HESTIA_PERFIL_EDICAO=1`; com a chave ausente ou `0`,
//! [`ativo()`] devolve `false` após uma única leitura em `OnceLock`, sem custo de relógio
//! nem alocação no caminho quente.
//!
//! Separa explicitamente as etapas do motor em JSONL no `stderr`:
//! - `leitura_cena_ms`: recepção/aplicação do snapshot ou delta na sessão;
//! - `upload_malhas_placa_ms`: upload/atualização de malhas e materiais na GPU;
//! - `estrutura_raios_peca_ms`: construção de BLAS / triângulos de mundo por peça;
//! - `estrutura_raios_conjunto_ms`: construção/refit do conjunto (BVH/TLAS);
//! - `luz_indireta_ms`: preparação e atualização da luz indireta (DDGI);
//! - `primeiro_quadro_ms`: tempo do quadro após a mudança até submissão;
//! - `copia_ate_tela_ms`: entrega do quadro (readback/envio ou apresentação nativa).

use serde_json::{json, Value};

/// Chave de ambiente que liga o registro detalhado de etapas de edição.
pub const ENV_PERFIL_EDICAO: &str = "HESTIA_PERFIL_EDICAO";

/// Snapshot imutável das etapas medidas para uma revisão de cena editada.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RegistroEdicaoMotor {
    pub revisao: u64,
    pub modo_upload: &'static str,
    pub leitura_cena_ms: f64,
    pub upload_malhas_placa_ms: f64,
    pub estrutura_raios_peca_ms: f64,
    pub estrutura_raios_conjunto_ms: f64,
    pub luz_indireta_ms: f64,
    pub primeiro_quadro_ms: f64,
    pub copia_ate_tela_ms: f64,
}

impl RegistroEdicaoMotor {
    /// Soma apenas as etapas do motor (não inclui espera fixa nem preparo no app TS).
    #[must_use]
    pub fn total_motor_ms(&self) -> f64 {
        self.leitura_cena_ms
            + self.upload_malhas_placa_ms
            + self.estrutura_raios_peca_ms
            + self.estrutura_raios_conjunto_ms
            + self.luz_indireta_ms
            + self.primeiro_quadro_ms
            + self.copia_ate_tela_ms
    }

    /// Serializa o registro em JSON estável para análise externa.
    #[must_use]
    pub fn para_json(&self) -> Value {
        json!({
            "tipo": "hestia.perfil_edicao.motor/1",
            "revisao": self.revisao,
            "modoUpload": self.modo_upload,
            "etapas": {
                "leitura_cena_ms": arredondar3(self.leitura_cena_ms),
                "upload_malhas_placa_ms": arredondar3(self.upload_malhas_placa_ms),
                "estrutura_raios_peca_ms": arredondar3(self.estrutura_raios_peca_ms),
                "estrutura_raios_conjunto_ms": arredondar3(self.estrutura_raios_conjunto_ms),
                "luz_indireta_ms": arredondar3(self.luz_indireta_ms),
                "primeiro_quadro_ms": arredondar3(self.primeiro_quadro_ms),
                "copia_ate_tela_ms": arredondar3(self.copia_ate_tela_ms),
            },
            "total_motor_ms": arredondar3(self.total_motor_ms()),
        })
    }
}

fn arredondar3(v: f64) -> f64 {
    if !v.is_finite() || v < 0.0 {
        0.0
    } else {
        (v * 1_000.0).round() / 1_000.0
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod imp {
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;

    use super::{RegistroEdicaoMotor, ENV_PERFIL_EDICAO};

    pub fn ativo() -> bool {
        static ATIVO: OnceLock<bool> = OnceLock::new();
        *ATIVO.get_or_init(|| matches!(std::env::var(ENV_PERFIL_EDICAO).ok().as_deref().map(str::trim), Some("1" | "true" | "TRUE")))
    }

    pub struct Marco(Instant);

    pub fn iniciar() -> Option<Marco> {
        ativo().then(|| Marco(Instant::now()))
    }

    pub fn decorrido_ms(marco: Option<Marco>) -> f64 {
        marco.map_or(0.0, |m| m.0.elapsed().as_secs_f64() * 1_000.0)
    }

    fn pendente() -> &'static Mutex<Option<RegistroEdicaoMotor>> {
        static SLOT: OnceLock<Mutex<Option<RegistroEdicaoMotor>>> = OnceLock::new();
        SLOT.get_or_init(|| Mutex::new(None))
    }

    pub fn comecar_revisao(revisao: u64, leitura_cena_ms: f64) {
        if !ativo() {
            return;
        }
        let mut g = pendente().lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        *g = Some(RegistroEdicaoMotor {
            revisao,
            modo_upload: "nenhum",
            leitura_cena_ms,
            ..RegistroEdicaoMotor::default()
        });
    }

    pub fn registrar_upload(modo: &'static str, ms: f64) {
        if !ativo() {
            return;
        }
        if let Some(r) = pendente().lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
            r.modo_upload = modo;
            r.upload_malhas_placa_ms += ms;
        }
    }

    pub fn registrar_raios_peca(ms: f64) {
        if !ativo() {
            return;
        }
        if let Some(r) = pendente().lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
            r.estrutura_raios_peca_ms += ms;
        }
    }

    pub fn registrar_raios_conjunto(ms: f64) {
        if !ativo() {
            return;
        }
        if let Some(r) = pendente().lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
            r.estrutura_raios_conjunto_ms += ms;
        }
    }

    pub fn registrar_luz_indireta(ms: f64) {
        if !ativo() {
            return;
        }
        if let Some(r) = pendente().lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
            r.luz_indireta_ms += ms;
        }
    }

    pub fn finalizar_quadro(primeiro_quadro_ms: f64, copia_ate_tela_ms: f64) {
        if !ativo() {
            return;
        }
        let reg = pendente().lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
        if let Some(mut r) = reg {
            r.primeiro_quadro_ms = primeiro_quadro_ms;
            r.copia_ate_tela_ms = copia_ate_tela_ms;
            eprintln!("[perfil-edicao] {}", r.para_json());
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod imp {
    pub struct Marco;

    #[inline]
    pub fn ativo() -> bool {
        false
    }

    #[inline]
    pub fn iniciar() -> Option<Marco> {
        None
    }

    #[inline]
    pub fn decorrido_ms(_marco: Option<Marco>) -> f64 {
        0.0
    }

    #[inline]
    pub fn comecar_revisao(_revisao: u64, _leitura_cena_ms: f64) {}

    #[inline]
    pub fn registrar_upload(_modo: &'static str, _ms: f64) {}

    #[inline]
    pub fn registrar_raios_peca(_ms: f64) {}

    #[inline]
    pub fn registrar_raios_conjunto(_ms: f64) {}

    #[inline]
    pub fn registrar_luz_indireta(_ms: f64) {}

    #[inline]
    pub fn finalizar_quadro(_primeiro_quadro_ms: f64, _copia_ate_tela_ms: f64) {}
}

pub use imp::{
    ativo, comecar_revisao, decorrido_ms, finalizar_quadro, iniciar, registrar_luz_indireta, registrar_raios_conjunto, registrar_raios_peca, registrar_upload,
    Marco,
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializa_todas_as_etapas_de_edicao_e_soma_total_do_motor() {
        let reg = RegistroEdicaoMotor {
            revisao: 7,
            modo_upload: "transforms_only",
            leitura_cena_ms: 1.25,
            upload_malhas_placa_ms: 0.5,
            estrutura_raios_peca_ms: 0.0,
            estrutura_raios_conjunto_ms: 2.3456,
            luz_indireta_ms: 4.1,
            primeiro_quadro_ms: 12.0,
            copia_ate_tela_ms: 3.25,
        };
        assert!((reg.total_motor_ms() - 23.4456).abs() < 1e-6);
        let j = reg.para_json();
        assert_eq!(j["revisao"], 7);
        assert_eq!(j["modoUpload"], "transforms_only");
        assert_eq!(j["etapas"]["leitura_cena_ms"], 1.25);
        assert_eq!(j["etapas"]["upload_malhas_placa_ms"], 0.5);
        assert_eq!(j["etapas"]["estrutura_raios_peca_ms"], 0.0);
        assert_eq!(j["etapas"]["estrutura_raios_conjunto_ms"], 2.346);
        assert_eq!(j["etapas"]["luz_indireta_ms"], 4.1);
        assert_eq!(j["etapas"]["primeiro_quadro_ms"], 12.0);
        assert_eq!(j["etapas"]["copia_ate_tela_ms"], 3.25);
        assert_eq!(j["total_motor_ms"], 23.446);
    }

    #[test]
    fn valores_negativos_ou_nao_finitos_sao_normalizados_para_zero() {
        assert_eq!(arredondar3(-3.0), 0.0);
        assert_eq!(arredondar3(f64::NAN), 0.0);
        assert_eq!(arredondar3(f64::INFINITY), 0.0);
    }
}
