//! Medição do atraso comando → imagem: a parte que só o motor conhece.
//!
//! Vai junto do quadro `ws` como **campos opcionais**: a revisão da câmera no `reserved` do
//! cabeçalho e, depois dos pixels, um sufixo de 20 bytes. Quem lê só `payloadLen` bytes ignora os
//! dois. Do motor saem **durações** (nunca instantes): os relógios dos processos não se comparam.
//! Tudo em anéis de tamanho fixo, sem alocação por quadro.
//!
//! Existe **só no app de teste**: os chamadores se protegem com [`ATIVA`].

use std::time::{Duration, Instant};

/// Ligada só quando o programa é compilado com `VITE_HESTIA_MEDICAO=1` (a mesma chave da
/// interface). Sem ela o motor não anota instantes nem acrescenta nada ao quadro.
// Comparação por bytes: texto não se compara em constante.
pub const ATIVA: bool = matches!(option_env!("VITE_HESTIA_MEDICAO"), Some(v) if matches!(v.as_bytes(), b"1"));

/// Magia do sufixo.
pub const MAGIA_SUFIXO: [u8; 4] = *b"HMD1";
/// Tamanho do sufixo.
pub const BYTES_SUFIXO: usize = 20;

const ANEL: usize = 16;

/// Medidas de um quadro publicado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MedidaQuadro {
    pub camera_rev: u32,
    /// Chegada do `camera.update` ao laço de controle → início do desenho.
    pub espera_us: u32,
    /// Início do desenho → leitura de volta pronta (CPU de gravação + placa + cópia).
    pub desenho_us: u32,
    /// Leitura pronta → quadro codificado no canal.
    pub publica_us: u32,
    /// Nível de economia do orçamento de quadro (`0` = cheio).
    pub nivel: u8,
    /// Escala interna de desenho, em %.
    pub escala_pct: u8,
}

fn micros(d: Duration) -> u32 {
    u32::try_from(d.as_micros()).unwrap_or(u32::MAX)
}

/// Instante de chegada das últimas revisões de câmera.
#[derive(Debug, Default)]
pub struct ChegadasCamera {
    anel: [Option<(u32, Instant)>; ANEL],
}

impl ChegadasCamera {
    pub fn anotar(&mut self, rev: u32, agora: Instant) {
        self.anel[rev as usize % ANEL] = Some((rev, agora));
    }

    #[must_use]
    pub fn de(&self, rev: u32) -> Option<Instant> {
        self.anel[rev as usize % ANEL].filter(|(anotada, _)| *anotada == rev).map(|(_, quando)| quando)
    }
}

#[derive(Debug, Clone, Copy)]
struct Submissao {
    seq: u64,
    inicio: Instant,
    medida: MedidaQuadro,
}

/// Casa a submissão do quadro `seq` com a leitura que volta um tique depois.
#[derive(Debug, Default)]
pub struct MedidasQuadro {
    anel: [Option<Submissao>; ANEL],
}

impl MedidasQuadro {
    pub fn submeteu(&mut self, seq: u64, camera_rev: u32, chegada: Option<Instant>, inicio: Instant, nivel: u8, escala_pct: u8) {
        let espera_us = chegada.map_or(0, |c| micros(inicio.saturating_duration_since(c)));
        let medida = MedidaQuadro {
            camera_rev,
            espera_us,
            desenho_us: 0,
            publica_us: 0,
            nivel,
            escala_pct,
        };
        self.anel[seq as usize % ANEL] = Some(Submissao { seq, inicio, medida });
    }

    /// Medida do quadro `seq`, lido em `pronto` e publicado até `publicado`.
    #[must_use]
    pub fn concluir(&mut self, seq: u64, pronto: Instant, publicado: Instant) -> Option<MedidaQuadro> {
        let s = self.anel[seq as usize % ANEL].take().filter(|s| s.seq == seq)?;
        Some(MedidaQuadro {
            desenho_us: micros(pronto.saturating_duration_since(s.inicio)),
            publica_us: micros(publicado.saturating_duration_since(pronto)),
            ..s.medida
        })
    }
}

/// Escreve a revisão no `reserved` do cabeçalho `HSR1` e anexa o sufixo.
pub fn anotar(quadro: &mut Vec<u8>, m: &MedidaQuadro) {
    let Some(reservado) = quadro.get_mut(28..32) else {
        return;
    };
    reservado.copy_from_slice(&m.camera_rev.to_le_bytes());
    quadro.extend_from_slice(&MAGIA_SUFIXO);
    quadro.extend_from_slice(&m.espera_us.to_le_bytes());
    quadro.extend_from_slice(&m.desenho_us.to_le_bytes());
    quadro.extend_from_slice(&m.publica_us.to_le_bytes());
    quadro.extend_from_slice(&[m.nivel, m.escala_pct, 0, 0]);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anota_revisao_e_sufixo_sem_tocar_nos_pixels() {
        let mut quadro = vec![0_u8; 32];
        quadro.extend_from_slice(&[7, 8, 9, 10]);
        let m = MedidaQuadro {
            camera_rev: 0x0102_0304,
            espera_us: 5,
            desenho_us: 6,
            publica_us: 7,
            nivel: 2,
            escala_pct: 67,
        };
        anotar(&mut quadro, &m);
        assert_eq!(quadro.len(), 36 + BYTES_SUFIXO);
        assert_eq!(&quadro[28..32], &[4, 3, 2, 1]);
        assert_eq!(&quadro[32..36], &[7, 8, 9, 10]);
        assert_eq!(&quadro[36..40], b"HMD1");
        assert_eq!(u32::from_le_bytes(quadro[40..44].try_into().unwrap()), 5);
        assert_eq!(&quadro[52..56], &[2, 67, 0, 0]);
    }

    #[test]
    fn so_liga_com_a_chave_de_compilacao() {
        assert_eq!(ATIVA, option_env!("VITE_HESTIA_MEDICAO") == Some("1"));
        let chamadores = [include_str!("dispatch.rs"), include_str!("session.rs"), include_str!("preview_render.rs")];
        // Todo ponto de coleta fica logo abaixo da guarda.
        for (fonte, chamada) in [
            (chamadores[0], "chegadas_camera.anotar("),
            (chamadores[1], "set_chegada_camera("),
            (chamadores[2], "medidas.submeteu("),
            (chamadores[2], "medidas.concluir("),
        ] {
            let linhas: Vec<&str> = fonte.lines().collect();
            let i = linhas.iter().position(|l| l.contains(chamada)).expect(chamada);
            assert!(linhas[i.saturating_sub(2)..=i].iter().any(|l| l.contains("medida_quadro::ATIVA")), "{chamada}");
        }
    }

    #[test]
    fn casa_submissao_com_leitura_e_ignora_sequencia_trocada() {
        let mut chegadas = ChegadasCamera::default();
        let mut medidas = MedidasQuadro::default();
        let t0 = Instant::now();
        chegadas.anotar(3, t0);
        assert_eq!(chegadas.de(3), Some(t0));
        assert_eq!(chegadas.de(3 + ANEL as u32), None, "mesma casa, outra revisão");
        medidas.submeteu(9, 3, chegadas.de(3), t0 + Duration::from_millis(4), 1, 67);
        assert!(medidas.concluir(9 + ANEL as u64, t0, t0).is_none());
        medidas.submeteu(9, 3, chegadas.de(3), t0 + Duration::from_millis(4), 1, 67);
        let m = medidas
            .concluir(9, t0 + Duration::from_millis(24), t0 + Duration::from_millis(25))
            .expect("medida");
        assert_eq!((m.camera_rev, m.espera_us, m.desenho_us, m.publica_us), (3, 4_000, 20_000, 1_000));
        assert!(medidas.concluir(9, t0, t0).is_none(), "uma vez só");
    }
}
