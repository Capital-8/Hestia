//! Destaque de material no palco (conta-gotas): regras puras, sem GPU.
//!
//! O overlay mistura verde translúcido pulsando por [`PULSE_MS`] e depois deixa só o contorno
//! enquanto o painel de materiais estiver aberto. Nada aqui toca a cena nem os materiais: o motor só
//! recebe a lista de ids e o instante de início, então o destaque liga e desliga sem recompilar nada.

use std::collections::HashSet;

/// Duração da fase de pulso (milissegundos).
pub const PULSE_MS: u64 = 1000;
/// Períodos de pulso dentro de [`PULSE_MS`].
pub const PULSE_CYCLES: f32 = 2.0;
/// Opacidade máxima do preenchimento verde.
pub const FILL_ALPHA_MAX: f32 = 0.6;
/// Tinta verde que fica depois do pulso, junto do contorno (com a casa inteira na tela o contorno sozinho some).
pub const HOLD_FILL_ALPHA: f32 = 0.2;
/// Passo (ms) em que a prévia pede quadro novo durante o pulso.
pub const PULSE_TICK_MS: u64 = 33;
/// Cor do destaque em sRGB (o `ldr` já é sRGB codificado).
pub const HIGHLIGHT_RGB: [f32; 3] = [0.18, 0.86, 0.34];

/// Modo inicial do destaque.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Pulse,
    Outline,
}

/// Parâmetros de um quadro: opacidade do preenchimento e do contorno.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FrameParams {
    pub fill_alpha: f32,
    pub outline_alpha: f32,
}

/// Remove sufixos sintéticos (`mat~hash`, `ent#0`) para comparar o id base do material.
#[must_use]
pub fn base_id(id: &str) -> &str {
    let sem_til = id.split('~').next().unwrap_or(id);
    sem_til.split('#').next().unwrap_or(sem_til)
}

/// Conjunto de ids base do destaque.
#[must_use]
pub fn id_set(ids: &[String]) -> HashSet<String> {
    ids.iter().map(|id| base_id(id).to_owned()).collect()
}

/// Opacidade do preenchimento e do contorno após `elapsed_ms` do início.
#[must_use]
pub fn params_at(mode: Mode, elapsed_ms: u64) -> FrameParams {
    if mode == Mode::Outline || elapsed_ms >= PULSE_MS {
        return FrameParams {
            fill_alpha: HOLD_FILL_ALPHA,
            outline_alpha: 1.0,
        };
    }
    let t = elapsed_ms as f32 / PULSE_MS as f32;
    // 0 → 1 → 0 em cada ciclo; envelope suave para sumir sem corte no fim do pulso.
    let onda = 0.5 - 0.5 * (std::f32::consts::TAU * PULSE_CYCLES * t).cos();
    let envelope = 1.0 - t * t * 0.5;
    FrameParams {
        fill_alpha: HOLD_FILL_ALPHA + (FILL_ALPHA_MAX - HOLD_FILL_ALPHA) * onda * envelope,
        outline_alpha: 1.0,
    }
}

/// `true` enquanto a prévia precisa de quadros novos para animar o pulso.
#[must_use]
pub fn animating(mode: Mode, elapsed_ms: u64) -> bool {
    mode == Mode::Pulse && elapsed_ms < PULSE_MS + PULSE_TICK_MS
}

/// Valor (0 = desligado) que entra na chave da prévia: muda a cada passo durante o pulso e uma vez
/// ao entrar no contorno, para a prévia desenhar um quadro novo sem reiniciar nada além disso.
#[must_use]
pub fn key_tick(revision: u32, mode: Mode, elapsed_ms: u64) -> u16 {
    let fase: u32 = if animating(mode, elapsed_ms) {
        1 + (elapsed_ms / PULSE_TICK_MS) as u32
    } else {
        0xFF
    };
    (((revision & 0x7F) << 8) | fase.min(0xFF)) as u16 | 0x8000
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_id_remove_sufixos() {
        assert_eq!(base_id("mat_tinta~ab12"), "mat_tinta");
        assert_eq!(base_id("furn_1#0"), "furn_1");
        assert_eq!(base_id("mat_tinta"), "mat_tinta");
    }

    #[test]
    fn conjunto_compara_pelo_id_base() {
        let set = id_set(&["mat_a~x".to_owned(), "mat_b".to_owned()]);
        assert!(set.contains(base_id("mat_a~outro")));
        assert!(set.contains("mat_b"));
        assert!(!set.contains("mat_c"));
    }

    #[test]
    fn pulso_comeca_zerado_pulsa_e_termina_so_com_contorno() {
        let ini = params_at(Mode::Pulse, 0);
        assert!((ini.fill_alpha - HOLD_FILL_ALPHA).abs() < 1e-6);
        let meio = params_at(Mode::Pulse, 250);
        assert!(meio.fill_alpha > 0.2 && meio.fill_alpha <= FILL_ALPHA_MAX);
        assert!((meio.outline_alpha - 1.0).abs() < 1e-6);
        let fim = params_at(Mode::Pulse, PULSE_MS);
        assert_eq!(fim.fill_alpha, HOLD_FILL_ALPHA);
        assert_eq!(fim.outline_alpha, 1.0);
    }

    #[test]
    fn modo_contorno_so_tem_a_tinta_fixa() {
        for ms in [0, 100, 700, 5000] {
            assert_eq!(params_at(Mode::Outline, ms).fill_alpha, HOLD_FILL_ALPHA);
        }
    }

    #[test]
    fn preenchimento_nunca_passa_do_maximo() {
        for ms in 0..PULSE_MS {
            let f = params_at(Mode::Pulse, ms).fill_alpha;
            assert!((HOLD_FILL_ALPHA - 1e-6..=FILL_ALPHA_MAX + 1e-6).contains(&f), "ms={ms} f={f}");
        }
    }

    #[test]
    fn chave_muda_durante_o_pulso_e_estabiliza_no_contorno() {
        let a = key_tick(1, Mode::Pulse, 0);
        let b = key_tick(1, Mode::Pulse, 40);
        assert_ne!(a, b);
        assert_eq!(key_tick(1, Mode::Pulse, 2000), key_tick(1, Mode::Pulse, 9000));
        assert_eq!(key_tick(1, Mode::Outline, 0), key_tick(1, Mode::Outline, 500));
        assert_ne!(key_tick(1, Mode::Outline, 0), key_tick(2, Mode::Outline, 0));
        assert!(!animating(Mode::Outline, 0));
        assert!(animating(Mode::Pulse, 500));
        assert!(!animating(Mode::Pulse, 1100));
    }
}
