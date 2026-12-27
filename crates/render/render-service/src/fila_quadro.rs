//! Fila limitada de quadros da prévia: no máximo 1 em voo e 1 esperando (*mais novo vence*).
//!
//! Módulo puro (sem GPU nem relógio do sistema): impede o empilhamento de quadros velhos na frente
//! de comandos novos de câmera ou edição. Quando um pedido novo chega enquanto já existe outro
//! esperando, o anterior é substituído imediatamente; quando um quadro termina de renderizar,
//! qualquer resultado com sequência ou revisão de câmera menor que a já publicada é descartado.

use crate::preview_render::PreviewKey;

/// Pedido mais recente aguardando liberação do único slot em voo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PedidoQuadro {
    pub key: PreviewKey,
    pub camera_rev: u32,
    pub now_ms: u64,
}

/// Metadados do único quadro em execução na GPU.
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

/// Máquina de estados pura: no máximo 1 quadro em voo + 1 pedido em espera.
#[derive(Debug, Clone, Default)]
pub struct FilaQuadro {
    em_voo: Option<EmVoo>,
    pendente: Option<PedidoQuadro>,
    descartar_antes_seq: u64,
    ultimo_publicado_seq: Option<u64>,
    ultimo_publicado_cam_rev: u32,
    stats: StatsFilaQuadro,
}

impl FilaQuadro {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            em_voo: None,
            pendente: None,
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

    /// `true` quando não há quadro em voo e existe um pedido pronto para ser submetido.
    #[must_use]
    pub const fn pode_submeter(&self) -> bool {
        self.em_voo.is_none() && self.pendente.is_some()
    }

    /// Quadro atualmente em voo (no máximo um).
    #[must_use]
    pub const fn em_voo(&self) -> Option<&EmVoo> {
        self.em_voo.as_ref()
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

    /// Promove o pedido pendente para o slot `em_voo`. Só deve ser chamado quando `em_voo` está livre.
    pub fn tomar_para_submeter(&mut self, seq: u64, em_repouso: bool, amostras: u32) -> Option<EmVoo> {
        if self.em_voo.is_some() {
            return None;
        }
        let pedido = self.pendente.take()?;
        let info = EmVoo {
            seq,
            key: pedido.key,
            camera_rev: pedido.camera_rev,
            submitted_ms: pedido.now_ms,
            em_repouso,
            amostras,
        };
        self.em_voo = Some(info);
        Some(info)
    }

    /// Processa o término do quadro `seq`.
    ///
    /// Retorna `Some(info)` somente quando o quadro deve ser publicado. Descarta se:
    /// - `seq < descartar_antes_seq` (foi invalidado por novo gesto/resize/sessão);
    /// - `seq` for menor ou igual ao último `seq` já publicado;
    /// - `camera_rev > 0` for menor que o `ultimo_publicado_cam_rev`.
    pub fn ao_concluir(&mut self, seq: u64) -> Option<EmVoo> {
        let info = match self.em_voo {
            Some(atual) if atual.seq == seq => self.em_voo.take()?,
            Some(atual) if atual.seq < seq => {
                // O slot em voo foi pulado por descarte interno; limpa e não inventa metadado.
                self.em_voo = None;
                self.stats.descartados = self.stats.descartados.saturating_add(1);
                return None;
            }
            _ => {
                self.stats.descartados = self.stats.descartados.saturating_add(1);
                return None;
            }
        };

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
        self.em_voo = None;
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

    #[test]
    fn no_maximo_um_em_voo_e_um_esperando() {
        let mut fila = FilaQuadro::new();
        assert!(!fila.pode_submeter());

        assert!(!fila.oferecer(PedidoQuadro {
            key: chave(1, 1),
            camera_rev: 1,
            now_ms: 0,
        }));
        assert!(fila.pode_submeter());

        let q0 = fila.tomar_para_submeter(0, false, 0).expect("submete primeiro");
        assert_eq!(q0.seq, 0);
        assert!(fila.em_voo().is_some());
        assert!(fila.pendente().is_none());
        assert!(!fila.pode_submeter());

        // Enquanto q0 está em voo, pedidos novos substituem o único slot de espera.
        assert!(!fila.oferecer(PedidoQuadro {
            key: chave(1, 2),
            camera_rev: 2,
            now_ms: 10,
        }));
        assert!(fila.oferecer(PedidoQuadro {
            key: chave(1, 3),
            camera_rev: 3,
            now_ms: 20,
        }));
        assert!(fila.tomar_para_submeter(1, false, 0).is_none(), "não aceita 2 em voo");
        assert_eq!(fila.pendente().map(|p| p.camera_rev), Some(3));

        let pronto = fila.ao_concluir(0).expect("q0 aceito");
        assert_eq!(pronto.camera_rev, 1);
        assert!(fila.pode_submeter());
        let q1 = fila.tomar_para_submeter(1, false, 0).expect("submete o mais recente");
        assert_eq!(q1.camera_rev, 3);
    }

    #[test]
    fn cinquenta_pedidos_substituem_o_que_espera_e_so_o_ultimo_sai() {
        let mut fila = FilaQuadro::new();
        fila.oferecer(PedidoQuadro {
            key: chave(1, 1),
            camera_rev: 1,
            now_ms: 0,
        });
        let _ = fila.tomar_para_submeter(0, false, 0).unwrap();

        for rev in 2..=51_u32 {
            let _ = fila.oferecer(PedidoQuadro {
                key: chave(1, rev),
                camera_rev: rev,
                now_ms: u64::from(rev),
            });
        }
        assert_eq!(fila.stats().substituidos, 49);
        let _ = fila.ao_concluir(0).unwrap();
        let proximo = fila.tomar_para_submeter(1, false, 0).unwrap();
        assert_eq!(proximo.camera_rev, 51, "sempre o comando mais recente");
    }

    #[test]
    fn quadro_velho_nunca_aparece_depois_de_um_mais_novo() {
        let mut fila = FilaQuadro::new();
        fila.oferecer(PedidoQuadro {
            key: chave(1, 10),
            camera_rev: 10,
            now_ms: 0,
        });
        let _ = fila.tomar_para_submeter(5, false, 0).unwrap();
        assert_eq!(fila.ao_concluir(5).map(|f| f.camera_rev), Some(10));

        // Sequência repetida ou menor é sempre descartada.
        fila.oferecer(PedidoQuadro {
            key: chave(1, 11),
            camera_rev: 11,
            now_ms: 20,
        });
        let _ = fila.tomar_para_submeter(4, false, 0).unwrap();
        assert!(fila.ao_concluir(4).is_none());

        // Revisão de câmera menor que a já publicada também é descartada.
        fila.oferecer(PedidoQuadro {
            key: chave(1, 9),
            camera_rev: 9,
            now_ms: 30,
        });
        let _ = fila.tomar_para_submeter(6, false, 0).unwrap();
        assert!(fila.ao_concluir(6).is_none());

        // Mesmo no slot pendente, revisão menor no mesmo contexto não regride.
        fila.oferecer(PedidoQuadro {
            key: chave(1, 12),
            camera_rev: 12,
            now_ms: 40,
        });
        assert!(!fila.oferecer(PedidoQuadro {
            key: chave(1, 8),
            camera_rev: 8,
            now_ms: 41,
        }));
        assert_eq!(fila.pendente().map(|p| p.camera_rev), Some(12));
    }

    #[test]
    fn invalidar_em_voo_descarta_repouso_antigo_sem_perder_pedido_novo() {
        let mut fila = FilaQuadro::new();
        fila.oferecer(PedidoQuadro {
            key: chave(1, 5),
            camera_rev: 5,
            now_ms: 0,
        });
        let _ = fila.tomar_para_submeter(10, true, 8).unwrap();
        fila.invalidar_em_voo(11);
        fila.oferecer(PedidoQuadro {
            key: chave(1, 6),
            camera_rev: 6,
            now_ms: 16,
        });
        assert!(fila.ao_concluir(10).is_none(), "quadro de repouso em voo descartado");
        let proximo = fila.tomar_para_submeter(11, false, 0).unwrap();
        assert_eq!(proximo.camera_rev, 6);
        assert_eq!(fila.ao_concluir(11).map(|f| f.camera_rev), Some(6));
    }
}
