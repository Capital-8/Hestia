//! Fila limitada de quadros da prévia: 1 ou 2 em voo (adaptativo) + 1 esperando (*mais novo vence*).
//!
//! Módulo puro (sem GPU nem relógio do sistema): impede o empilhamento de quadros velhos na frente
//! de comandos novos de câmera ou edição. Quando um pedido novo chega enquanto já existe outro
//! esperando, o anterior é substituído imediatamente; quando um quadro termina de renderizar,
//! qualquer resultado com sequência ou revisão de câmera menor que a já publicada é descartado.

use crate::fluidez_chaves::ModoEmVoo;
use crate::preview_render::PreviewKey;

const LIMITE_RAPIDO_MS: f64 = 18.0;
const LIMITE_LENTO_MS: f64 = 22.0;
const ALPHA_EMA: f64 = 0.25;

/// Pedido mais recente aguardando liberação de vaga em voo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PedidoQuadro {
    pub key: PreviewKey,
    pub camera_rev: u32,
    pub now_ms: u64,
}

/// Metadados de um quadro em execução na GPU.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EmVoo {
    pub seq: u64,
    pub key: PreviewKey,
    pub camera_rev: u32,
    pub submitted_ms: u64,
    pub em_repouso: bool,
    pub amostras: u32,
}

/// Contadores de diagnóstico da fila (sem alocação por quadro).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct StatsFilaQuadro {
    /// Quantos pedidos em espera foram substituídos por pedidos mais novos.
    pub substituidos: u64,
    /// Quantos quadros concluídos foram descartados por já estarem velhos ou invalidados.
    pub descartados: u64,
    /// Quantos quadros concluídos foram aceitos para publicação.
    pub aceitos: u64,
}

/// Máquina de estados pura: até 2 quadros em voo (sem alocação) + 1 pedido em espera.
#[derive(Debug, Clone)]
pub struct FilaQuadro {
    em_voo: [Option<EmVoo>; 2],
    pendente: Option<PedidoQuadro>,
    modo: ModoEmVoo,
    limite_atual: usize,
    ema_movel_ms: Option<f64>,
    amostras_rapidas: u8,
    descartar_antes_seq: u64,
    ultimo_publicado_seq: Option<u64>,
    ultimo_publicado_cam_rev: u32,
    stats: StatsFilaQuadro,
}

impl Default for FilaQuadro {
    fn default() -> Self {
        Self::new()
    }
}

impl FilaQuadro {
    /// Cria fila estritamente com 1 quadro em voo + 1 esperando.
    #[must_use]
    pub const fn new() -> Self {
        Self::com_modo(ModoEmVoo::Um)
    }

    /// Cria fila seguindo a política de sobreposição (`Um`, `Dois` ou `Auto`).
    #[must_use]
    pub const fn com_modo(modo: ModoEmVoo) -> Self {
        let limite_atual = match modo {
            ModoEmVoo::Dois => 2,
            ModoEmVoo::Um | ModoEmVoo::Auto => 1,
        };
        Self {
            em_voo: [None, None],
            pendente: None,
            modo,
            limite_atual,
            ema_movel_ms: None,
            amostras_rapidas: 0,
            descartar_antes_seq: 0,
            ultimo_publicado_seq: None,
            ultimo_publicado_cam_rev: 0,
            stats: StatsFilaQuadro {
                substituidos: 0,
                descartados: 0,
                aceitos: 0,
            },
        }
    }

    /// Oferece um pedido novo ao slot de espera.
    ///
    /// Retorna `true` se substituiu um pedido anterior que ainda não havia sido submetido.
    /// Quando a cena, os materiais, os ajustes e os overrides são os mesmos e já há um pedido
    /// esperando com `camera_rev` maior, não regride o pedido pendente.
    pub fn oferecer(&mut self, pedido: PedidoQuadro) -> bool {
        if let Some(atual) = self.pendente {
            let mesmo_contexto = atual.key.scene_revision == pedido.key.scene_revision
                && atual.key.materials_revision == pedido.key.materials_revision
                && atual.key.settings_revision == pedido.key.settings_revision
                && atual.key.overrides == pedido.key.overrides;
            if mesmo_contexto && pedido.camera_rev < atual.camera_rev {
                return false;
            }
            let substituiu = atual.key != pedido.key || atual.camera_rev != pedido.camera_rev;
            self.pendente = Some(pedido);
            if substituiu {
                self.stats.substituidos = self.stats.substituidos.saturating_add(1);
            }
            return substituiu;
        }
        self.pendente = Some(pedido);
        false
    }

    /// Quantos quadros estão atualmente em voo (`0..=2`).
    #[must_use]
    pub fn em_voo_contagem(&self) -> usize {
        self.em_voo.iter().filter(|slot| slot.is_some()).count()
    }

    /// Limite atual de quadros em voo em movimento (`1` ou `2`).
    #[must_use]
    pub const fn limite_em_voo(&self) -> usize {
        self.limite_atual
    }

    /// `true` quando há vaga em voo para o regime informado (repouso limita sempre a `1`).
    #[must_use]
    pub fn tem_vaga_em_voo(&self, em_repouso: bool) -> bool {
        let limite = if em_repouso { 1 } else { self.limite_atual };
        self.em_voo_contagem() < limite
    }

    /// `true` quando há vaga em voo em movimento e existe um pedido pronto para ser submetido.
    #[must_use]
    pub fn pode_submeter(&self) -> bool {
        self.tem_vaga_em_voo(false) && self.pendente.is_some()
    }

    /// Quadro atualmente em voo (o de maior `seq`, se houver dois).
    #[must_use]
    pub fn em_voo(&self) -> Option<&EmVoo> {
        self.em_voo.iter().filter_map(Option::as_ref).max_by_key(|info| info.seq)
    }

    /// Pedido mais recente esperando vaga (no máximo um).
    #[must_use]
    pub const fn pendente(&self) -> Option<&PedidoQuadro> {
        self.pendente.as_ref()
    }

    #[must_use]
    pub const fn stats(&self) -> StatsFilaQuadro {
        self.stats
    }

    /// Atualiza o limite adaptativo no modo `Auto` usando histerese entre 18 ms e 22 ms.
    pub fn ajustar_limite_por_tempo(&mut self, tempo_movel_ms: f64) {
        if self.modo != ModoEmVoo::Auto || !tempo_movel_ms.is_finite() || tempo_movel_ms <= 0.0 {
            return;
        }
        let ema = match self.ema_movel_ms {
            Some(anterior) => anterior + ALPHA_EMA * (tempo_movel_ms - anterior),
            None => tempo_movel_ms,
        };
        self.ema_movel_ms = Some(ema);
        if ema < LIMITE_RAPIDO_MS {
            self.amostras_rapidas = self.amostras_rapidas.saturating_add(1);
            if self.amostras_rapidas >= 2 {
                self.limite_atual = 2;
            }
        } else if ema >= LIMITE_LENTO_MS {
            self.amostras_rapidas = 0;
            self.limite_atual = 1;
        }
    }

    /// Promove o pedido pendente para um slot `em_voo` livre respeitando o limite atual.
    pub fn tomar_para_submeter(&mut self, seq: u64, em_repouso: bool, amostras: u32) -> Option<EmVoo> {
        if !self.tem_vaga_em_voo(em_repouso) {
            return None;
        }
        let slot = self.em_voo.iter_mut().find(|s| s.is_none())?;
        let pedido = self.pendente.take()?;
        let info = EmVoo {
            seq,
            key: pedido.key,
            camera_rev: pedido.camera_rev,
            submitted_ms: pedido.now_ms,
            em_repouso,
            amostras,
        };
        *slot = Some(info);
        Some(info)
    }

    /// Processa o término do quadro `seq`.
    ///
    /// Retorna `Some(info)` somente quando o quadro deve ser publicado. Descarta se:
    /// - `seq < descartar_antes_seq` (foi invalidado por novo gesto/resize/sessão);
    /// - `seq` for menor ou igual ao último `seq` já publicado;
    /// - `camera_rev > 0` for menor que o `ultimo_publicado_cam_rev`.
    pub fn ao_concluir(&mut self, seq: u64) -> Option<EmVoo> {
        let pos = self.em_voo.iter().position(|slot| slot.is_some_and(|info| info.seq == seq));
        let info = if let Some(idx) = pos {
            self.em_voo[idx].take()?
        } else {
            self.stats.descartados = self.stats.descartados.saturating_add(1);
            return None;
        };

        // Limpa eventuais quadros mais antigos ainda ocupando o outro slot.
        for slot in &mut self.em_voo {
            if slot.is_some_and(|other| other.seq < seq) {
                *slot = None;
                self.stats.descartados = self.stats.descartados.saturating_add(1);
            }
        }

        if seq < self.descartar_antes_seq {
            self.stats.descartados = self.stats.descartados.saturating_add(1);
            return None;
        }
        if self.ultimo_publicado_seq.is_some_and(|ultimo| seq <= ultimo) {
            self.stats.descartados = self.stats.descartados.saturating_add(1);
            return None;
        }
        if info.camera_rev > 0 && info.camera_rev < self.ultimo_publicado_cam_rev {
            self.stats.descartados = self.stats.descartados.saturating_add(1);
            return None;
        }

        self.ultimo_publicado_seq = Some(seq);
        if info.camera_rev > self.ultimo_publicado_cam_rev {
            self.ultimo_publicado_cam_rev = info.camera_rev;
        }
        self.stats.aceitos = self.stats.aceitos.saturating_add(1);
        Some(info)
    }

    /// Marca qualquer quadro em voo anterior a `proxima_seq` como obsoleto (ex.: retomou movimento).
    /// Mantém `ultimo_publicado_cam_rev` e o pedido `pendente`.
    pub fn invalidar_em_voo(&mut self, proxima_seq: u64) {
        self.descartar_antes_seq = self.descartar_antes_seq.max(proxima_seq);
    }

    /// Reinicia o estado da fila para uma nova sessão, resize ou retomada após captura.
    pub fn reiniciar(&mut self, proxima_seq: u64) {
        self.em_voo = [None, None];
        self.pendente = None;
        self.descartar_antes_seq = proxima_seq;
        self.ultimo_publicado_seq = None;
        self.ultimo_publicado_cam_rev = 0;
    }

    /// Limpa apenas o pedido em espera (usado ao pausar ou convergir).
    pub fn limpar_pendente(&mut self) {
        self.pendente = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chave(cena: u64, cam: u32) -> PreviewKey {
        PreviewKey {
            scene_revision: cena,
            materials_revision: 0,
            camera_revision: cam,
            settings_revision: 1,
            overrides: 0,
        }
    }

    fn ped(cena: u64, cam: u32, now_ms: u64) -> PedidoQuadro {
        PedidoQuadro {
            key: chave(cena, cam),
            camera_rev: cam,
            now_ms,
        }
    }

    fn ped_chave(key: PreviewKey, camera_rev: u32, now_ms: u64) -> PedidoQuadro {
        PedidoQuadro { key, camera_rev, now_ms }
    }

    #[test]
    fn no_maximo_um_em_voo_e_um_esperando() {
        let mut fila = FilaQuadro::new();
        assert!(!fila.pode_submeter());
        assert!(!fila.oferecer(ped(1, 1, 0)));
        assert_eq!(fila.tomar_para_submeter(0, false, 0).map(|f| f.seq), Some(0));
        assert!(!fila.pode_submeter());
        assert!(!fila.oferecer(ped(1, 2, 10)));
        assert!(fila.oferecer(ped(1, 3, 20)));
        assert!(fila.tomar_para_submeter(1, false, 0).is_none(), "não aceita 2 em voo");
        assert_eq!(fila.pendente().map(|p| p.camera_rev), Some(3));
        assert_eq!(fila.ao_concluir(0).map(|f| f.camera_rev), Some(1));
        assert_eq!(fila.tomar_para_submeter(1, false, 0).map(|f| f.camera_rev), Some(3));
    }

    #[test]
    fn cinquenta_pedidos_substituem_o_que_espera_e_so_o_ultimo_sai() {
        let mut fila = FilaQuadro::new();
        fila.oferecer(ped(1, 1, 0));
        let _ = fila.tomar_para_submeter(0, false, 0).unwrap();
        for rev in 2..=51_u32 {
            let _ = fila.oferecer(ped(1, rev, u64::from(rev)));
        }
        assert_eq!(fila.stats().substituidos, 49);
        let _ = fila.ao_concluir(0).unwrap();
        assert_eq!(fila.tomar_para_submeter(1, false, 0).map(|f| f.camera_rev), Some(51));
    }

    #[test]
    fn modo_dois_em_voo_permite_sobreposicao_sem_formar_fila() {
        let mut fila = FilaQuadro::com_modo(ModoEmVoo::Dois);
        fila.oferecer(ped(1, 1, 0));
        let _ = fila.tomar_para_submeter(0, false, 0).expect("slot 1");
        fila.oferecer(ped(1, 2, 8));
        let _ = fila.tomar_para_submeter(1, false, 0).expect("slot 2");
        assert_eq!(fila.em_voo_contagem(), 2);
        assert!(!fila.pode_submeter());

        for rev in 3..=52_u32 {
            let _ = fila.oferecer(ped(1, rev, u64::from(rev)));
        }
        assert!(fila.tomar_para_submeter(2, false, 0).is_none());
        assert_eq!(fila.pendente().map(|p| p.camera_rev), Some(52));
        assert_eq!(fila.ao_concluir(0).map(|f| f.camera_rev), Some(1));
        assert_eq!(fila.tomar_para_submeter(2, false, 0).map(|f| f.camera_rev), Some(52));
        assert_eq!(fila.ao_concluir(1).map(|f| f.camera_rev), Some(2));
        assert_eq!(fila.ao_concluir(2).map(|f| f.camera_rev), Some(52));
    }

    #[test]
    fn modo_auto_sobe_para_dois_em_placa_rapida_e_volta_a_um_em_placa_lenta() {
        let mut fila = FilaQuadro::com_modo(ModoEmVoo::Auto);
        assert_eq!(fila.limite_em_voo(), 1);
        fila.ajustar_limite_por_tempo(10.0);
        assert_eq!(fila.limite_em_voo(), 1, "exige pelo menos 2 amostras rápidas");
        fila.ajustar_limite_por_tempo(10.0);
        assert_eq!(fila.limite_em_voo(), 2);
        assert!(fila.tem_vaga_em_voo(false));
        fila.oferecer(ped(1, 1, 0));
        let _ = fila.tomar_para_submeter(0, false, 0).unwrap();
        assert!(!fila.tem_vaga_em_voo(true), "em repouso limita sempre a 1");

        for _ in 0..5 {
            fila.ajustar_limite_por_tempo(30.0);
        }
        assert_eq!(fila.limite_em_voo(), 1);
    }

    #[test]
    fn edicao_com_camera_parada_e_quadro_em_voo_nunca_e_perdida() {
        let mut fila = FilaQuadro::com_modo(ModoEmVoo::Um);
        let base = chave(1, 10);
        fila.oferecer(ped_chave(base, 10, 0));
        let _ = fila.tomar_para_submeter(1, true, 4).unwrap();
        assert_eq!(fila.ao_concluir(1).map(|f| f.camera_rev), Some(10));

        let mut seq_atual = 1_u64;
        for (mat, cena, cfg, ov) in [(1, 1, 1, 0), (1, 2, 1, 0), (1, 2, 2, 0), (1, 2, 2, 1)] {
            let ed = PreviewKey {
                scene_revision: cena,
                materials_revision: mat,
                settings_revision: cfg,
                overrides: ov,
                ..base
            };
            fila.oferecer(ped_chave(base, 10, 10));
            let _ = fila.tomar_para_submeter(seq_atual + 1, true, 4).unwrap();
            fila.invalidar_em_voo(seq_atual + 2);
            let _ = fila.oferecer(ped_chave(ed, 10, 12));
            assert!(fila.ao_concluir(seq_atual + 1).is_none(), "repouso antigo invalidado");
            let proximo = fila.tomar_para_submeter(seq_atual + 2, false, 0).expect("edição preservada");
            assert_eq!(proximo.key, ed);
            assert_eq!(fila.ao_concluir(seq_atual + 2).map(|f| f.key), Some(ed));
            seq_atual += 2;
        }
    }

    #[test]
    fn quadro_velho_nunca_aparece_depois_de_um_mais_novo() {
        let mut fila = FilaQuadro::new();
        fila.oferecer(ped(1, 10, 0));
        let _ = fila.tomar_para_submeter(5, false, 0).unwrap();
        assert_eq!(fila.ao_concluir(5).map(|f| f.camera_rev), Some(10));
        fila.oferecer(ped(1, 9, 30));
        let _ = fila.tomar_para_submeter(6, false, 0).unwrap();
        assert!(fila.ao_concluir(6).is_none());
        fila.oferecer(ped(1, 12, 40));
        assert!(!fila.oferecer(ped(1, 8, 41)));
        assert_eq!(fila.pendente().map(|p| p.camera_rev), Some(12));
    }
}
