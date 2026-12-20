//! Registrador puro de tempo por etapa (perfil da captura e do vídeo).
//!
//! Nada aqui toca GPU, relógio, arquivo ou aleatoriedade: o chamador mede o intervalo e entrega
//! os milissegundos. O custo de registrar é uma busca linear numa lista curta (uma dezena de
//! etapas), sem `HashMap`, e a ordem de inserção é preservada para JSON e tabela estáveis.
//!
//! As etapas de um quadro de vídeo também podem ser guardadas por índice; o relatório agregado
//! continua sendo o mesmo [`RegistrarEtapas`], acrescido da lista `quadros`.

use serde_json::{json, Value};

use crate::orcamento::arredondar;

/// Identificador do formato do relatório de etapas.
pub const ESQUEMA: &str = "hestia.perfil-etapas/1";

/// Acúmulo de uma etapa nomeada.
#[derive(Debug, Clone, PartialEq)]
pub struct EtapaAcumulada {
    pub nome: String,
    pub total_ms: f64,
    pub vezes: u32,
    pub maior_ms: f64,
}

/// Linha já calculada para tabela/JSON (soma, média, maior e percentual do total).
#[derive(Debug, Clone, PartialEq)]
pub struct LinhaPerfil {
    pub nome: String,
    pub total_ms: f64,
    pub vezes: u32,
    pub media_ms: f64,
    pub maior_ms: f64,
    pub percentual: f64,
}

/// Registrador de etapas nomeadas. `Default` equivale a [`Self::novo`].
#[derive(Debug, Clone, PartialEq, Default)]
pub struct RegistrarEtapas {
    etapas: Vec<EtapaAcumulada>,
}

impl RegistrarEtapas {
    #[must_use]
    pub const fn novo() -> Self {
        Self { etapas: Vec::new() }
    }

    /// Soma `ms` à etapa `nome`, criando-a na ordem de primeira aparição. Valores negativos ou
    /// não finitos são ignorados (não poluem soma nem contagem).
    pub fn registrar(&mut self, nome: &str, ms: f64) {
        if !ms.is_finite() || ms < 0.0 {
            return;
        }
        if let Some(etapa) = self.etapas.iter_mut().find(|etapa| etapa.nome == nome) {
            etapa.total_ms += ms;
            etapa.vezes = etapa.vezes.saturating_add(1);
            if ms > etapa.maior_ms {
                etapa.maior_ms = ms;
            }
            return;
        }
        self.etapas.push(EtapaAcumulada {
            nome: nome.to_owned(),
            total_ms: ms,
            vezes: 1,
            maior_ms: ms,
        });
    }

    /// Junta outro registrador neste (somas, contagens e maiores por nome), preservando a ordem
    /// de destino e acrescentando etapas novas na ordem do outro.
    pub fn fundir(&mut self, outro: &Self) {
        for etapa in &outro.etapas {
            if let Some(destino) = self.etapas.iter_mut().find(|destino| destino.nome == etapa.nome) {
                destino.total_ms += etapa.total_ms;
                destino.vezes = destino.vezes.saturating_add(etapa.vezes);
                if etapa.maior_ms > destino.maior_ms {
                    destino.maior_ms = etapa.maior_ms;
                }
            } else {
                self.etapas.push(etapa.clone());
            }
        }
    }

    #[must_use]
    pub fn etapas(&self) -> &[EtapaAcumulada] {
        &self.etapas
    }

    #[must_use]
    pub fn vazio(&self) -> bool {
        self.etapas.is_empty()
    }

    /// Soma de todas as etapas (ms).
    #[must_use]
    pub fn total_ms(&self) -> f64 {
        self.etapas.iter().map(|etapa| etapa.total_ms).sum()
    }

    /// Linhas calculadas na ordem de inserção; percentual de cada etapa sobre o total.
    #[must_use]
    pub fn linhas(&self) -> Vec<LinhaPerfil> {
        let total = self.total_ms();
        self.etapas
            .iter()
            .map(|etapa| {
                let media_ms = if etapa.vezes == 0 {
                    0.0
                } else {
                    etapa.total_ms / f64::from(etapa.vezes)
                };
                let percentual = if total > 0.0 {
                    etapa.total_ms / total * 100.0
                } else {
                    0.0
                };
                LinhaPerfil {
                    nome: etapa.nome.clone(),
                    total_ms: etapa.total_ms,
                    vezes: etapa.vezes,
                    media_ms,
                    maior_ms: etapa.maior_ms,
                    percentual,
                }
            })
            .collect()
    }

    /// Tabela de texto em pt-BR, com casas fixas e sem locale.
    #[must_use]
    pub fn tabela(&self) -> String {
        let linhas = self.linhas();
        let mut texto = format!(
            "{:<30} {:>6} {:>11} {:>11} {:>11} {:>10}\n",
            "Etapa", "Vezes", "Total (ms)", "Média (ms)", "Maior (ms)", "% do total"
        );
        texto.push_str(&format!(
            "{:<30} {:>6} {:>11} {:>11} {:>11} {:>10}\n",
            "-".repeat(30),
            "------",
            "-----------",
            "-----------",
            "-----------",
            "----------"
        ));
        for linha in &linhas {
            texto.push_str(&format!(
                "{:<30} {:>6} {:>11.3} {:>11.3} {:>11.3} {:>9.2}%\n",
                linha.nome, linha.vezes, linha.total_ms, linha.media_ms, linha.maior_ms, linha.percentual
            ));
        }
        texto.push_str(&format!("Total geral: {:.3} ms", self.total_ms()));
        texto
    }

    /// JSON estável (ordem de inserção nas etapas; números arredondados a 3 casas).
    #[must_use]
    pub fn json(&self) -> Value {
        let linhas = self.linhas();
        json!({
            "schema": ESQUEMA,
            "totalMs": arredondar(self.total_ms(), 3),
            "etapas": linhas
                .iter()
                .map(|linha| json!({
                    "nome": linha.nome,
                    "vezes": linha.vezes,
                    "totalMs": arredondar(linha.total_ms, 3),
                    "mediaMs": arredondar(linha.media_ms, 3),
                    "maiorMs": arredondar(linha.maior_ms, 3),
                    "percentual": arredondar(linha.percentual, 3),
                }))
                .collect::<Vec<_>>(),
        })
    }

    /// Reconstrói o registrador a partir do JSON emitido por [`Self::json`].
    #[must_use]
    pub fn de_json(valor: &Value) -> Option<Self> {
        let etapas = valor.get("etapas")?.as_array()?;
        let mut registro = Self::novo();
        for etapa in etapas {
            let nome = etapa.get("nome")?.as_str()?;
            let total_ms = etapa.get("totalMs")?.as_f64()?;
            let vezes = u32::try_from(etapa.get("vezes")?.as_u64()?).ok()?;
            let maior_ms = etapa.get("maiorMs")?.as_f64()?;
            if !total_ms.is_finite() || !maior_ms.is_finite() || total_ms < 0.0 || maior_ms < 0.0 {
                return None;
            }
            registro.etapas.push(EtapaAcumulada {
                nome: nome.to_owned(),
                total_ms,
                vezes,
                maior_ms,
            });
        }
        Some(registro)
    }
}

/// Tempos de um quadro de vídeo, separados nas etapas que o chamador observou.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct QuadroVideoPerfil {
    pub indice: u32,
    pub tracado_ms: f64,
    pub reducao_ruido_ms: f64,
    pub codificacao_ms: f64,
    pub gravacao_ms: f64,
    /// CPU esperando a GPU (submissão + leitura/tonemap do quadro).
    pub cpu_esperando_gpu_ms: f64,
    /// GPU ociosa esperando a CPU (codificação/gravação/fila).
    pub gpu_ociosa_esperando_cpu_ms: f64,
}

/// Relatório de vídeo: etapas agregadas + um registro por quadro. O `RegistrarEtapas` continua
/// sendo a fonte das somas/percentuais; `quadros` permite ver o custo de cada quadro.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct PerfilVideo {
    etapas: RegistrarEtapas,
    quadros: Vec<QuadroVideoPerfil>,
}

impl PerfilVideo {
    #[must_use]
    pub fn novo() -> Self {
        Self::default()
    }

    pub fn registrar_etapa(&mut self, nome: &str, ms: f64) {
        self.etapas.registrar(nome, ms);
    }

    pub fn adicionar_quadro(&mut self, quadro: QuadroVideoPerfil) {
        self.quadros.push(quadro);
    }

    pub fn fundir(&mut self, outro: &Self) {
        self.etapas.fundir(&outro.etapas);
        self.quadros.extend(outro.quadros.iter().cloned());
    }

    #[must_use]
    pub fn etapas(&self) -> &RegistrarEtapas {
        &self.etapas
    }

    #[must_use]
    pub fn quadros(&self) -> &[QuadroVideoPerfil] {
        &self.quadros
    }

    #[must_use]
    pub fn total_ms(&self) -> f64 {
        self.etapas.total_ms()
    }

    /// Tabela de texto: agregado por etapa e, quando há quadros, uma linha por quadro.
    #[must_use]
    pub fn tabela(&self) -> String {
        let mut texto = self.etapas.tabela();
        if !self.quadros.is_empty() {
            texto.push_str("\n\nPor quadro:\n");
            texto.push_str(&format!(
                "{:<9} {:>11} {:>13} {:>13} {:>11} {:>13} {:>11}\n",
                "Quadro", "Traçado ms", "Ruído ms", "Codifica ms", "Grava ms", "CPU→GPU ms", "GPU→CPU ms"
            ));
            texto.push_str(&format!(
                "{:<9} {:>11} {:>13} {:>13} {:>11} {:>13} {:>11}\n",
                "--------", "-----------", "-------------", "-------------", "-----------", "-------------", "-----------"
            ));
            for quadro in &self.quadros {
                texto.push_str(&format!(
                    "{:<9} {:>11.3} {:>13.3} {:>13.3} {:>11.3} {:>13.3} {:>11.3}\n",
                    quadro.indice,
                    quadro.tracado_ms,
                    quadro.reducao_ruido_ms,
                    quadro.codificacao_ms,
                    quadro.gravacao_ms,
                    quadro.cpu_esperando_gpu_ms,
                    quadro.gpu_ociosa_esperando_cpu_ms
                ));
            }
        }
        texto
    }

    /// JSON estável: agregado + lista `quadros`.
    #[must_use]
    pub fn json(&self) -> Value {
        let mut valor = self.etapas.json();
        if let Some(objeto) = valor.as_object_mut() {
            objeto.insert(
                "quadros".to_owned(),
                json!(self
                    .quadros
                    .iter()
                    .map(|quadro| json!({
                        "indice": quadro.indice,
                        "tracadoMs": arredondar(quadro.tracado_ms, 3),
                        "reducaoRuidoMs": arredondar(quadro.reducao_ruido_ms, 3),
                        "codificacaoMs": arredondar(quadro.codificacao_ms, 3),
                        "gravacaoMs": arredondar(quadro.gravacao_ms, 3),
                        "cpuEsperandoGpuMs": arredondar(quadro.cpu_esperando_gpu_ms, 3),
                        "gpuOciosaEsperandoCpuMs": arredondar(quadro.gpu_ociosa_esperando_cpu_ms, 3),
                    }))
                    .collect::<Vec<_>>()),
            );
        }
        valor
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acumula_soma_vezes_maior_e_percentual_com_literais() {
        let mut registro = RegistrarEtapas::novo();
        registro.registrar("traçado", 10.0);
        registro.registrar("codificação", 5.0);
        registro.registrar("traçado", 30.0);
        // Negativos e não finitos não entram.
        registro.registrar("traçado", -2.0);
        registro.registrar("traçado", f64::NAN);

        let linhas = registro.linhas();
        assert_eq!(linhas.len(), 2, "ordem de inserção mantida");
        assert_eq!(linhas[0].nome, "traçado");
        assert_eq!(linhas[0].vezes, 2);
        assert_eq!(linhas[0].total_ms, 40.0);
        assert_eq!(linhas[0].media_ms, 20.0);
        assert_eq!(linhas[0].maior_ms, 30.0);
        assert_eq!(linhas[0].percentual, 40.0 / 45.0 * 100.0);
        assert_eq!(linhas[1].nome, "codificação");
        assert_eq!(linhas[1].vezes, 1);
        assert_eq!(linhas[1].total_ms, 5.0);
        assert_eq!(linhas[1].media_ms, 5.0);
        assert_eq!(linhas[1].maior_ms, 5.0);
        assert_eq!(linhas[1].percentual, 5.0 / 45.0 * 100.0);
        assert_eq!(registro.total_ms(), 45.0);
    }

    #[test]
    fn vazio_e_zero_nao_quebram_percentual() {
        let registro = RegistrarEtapas::novo();
        assert!(registro.vazio());
        assert_eq!(registro.total_ms(), 0.0);
        assert!(registro.linhas().is_empty());

        let mut zeros = RegistrarEtapas::novo();
        zeros.registrar("espera", 0.0);
        let linhas = zeros.linhas();
        assert_eq!(linhas.len(), 1);
        assert_eq!(linhas[0].vezes, 1);
        assert_eq!(linhas[0].percentual, 0.0);
    }

    #[test]
    fn fundir_soma_vezes_e_maior_e_preserva_ordem() {
        let mut a = RegistrarEtapas::novo();
        a.registrar("traçado", 10.0);
        a.registrar("codificação", 4.0);
        let mut b = RegistrarEtapas::novo();
        b.registrar("traçado", 25.0);
        b.registrar("gravação", 3.0);
        a.fundir(&b);

        let linhas = a.linhas();
        let nomes: Vec<&str> = linhas.iter().map(|linha| linha.nome.as_str()).collect();
        assert_eq!(nomes, vec!["traçado", "codificação", "gravação"]);
        assert_eq!(linhas[0].vezes, 2);
        assert_eq!(linhas[0].total_ms, 35.0);
        assert_eq!(linhas[0].maior_ms, 25.0);
        assert_eq!(linhas[1].total_ms, 4.0);
        assert_eq!(linhas[2].vezes, 1);
        assert_eq!(linhas[2].total_ms, 3.0);
    }

    #[test]
    fn tabela_de_texto_tem_valores_literais() {
        let mut registro = RegistrarEtapas::novo();
        registro.registrar("traçado", 10.0);
        registro.registrar("codificação", 2.5);
        registro.registrar("traçado", 20.0);

        let esperado = "\
Etapa                           Vezes  Total (ms)  Média (ms)  Maior (ms) % do total
------------------------------ ------ ----------- ----------- ----------- ----------
traçado                             2      30.000      15.000      20.000     92.31%
codificação                         1       2.500       2.500       2.500      7.69%
Total geral: 32.500 ms";
        assert_eq!(registro.tabela(), esperado);
    }

    #[test]
    fn json_tem_chaves_e_valores_literais_e_volta_por_de_json() {
        let mut registro = RegistrarEtapas::novo();
        registro.registrar("traçado", 10.0);
        registro.registrar("traçado", 20.0);
        registro.registrar("codificação", 2.5);

        let valor = registro.json();
        assert_eq!(valor["schema"], ESQUEMA);
        assert_eq!(valor["totalMs"], 32.5);
        assert_eq!(valor["etapas"][0]["nome"], "traçado");
        assert_eq!(valor["etapas"][0]["vezes"], 2);
        assert_eq!(valor["etapas"][0]["totalMs"], 30.0);
        assert_eq!(valor["etapas"][0]["mediaMs"], 15.0);
        assert_eq!(valor["etapas"][0]["maiorMs"], 20.0);
        assert_eq!(valor["etapas"][0]["percentual"], 92.308);
        assert_eq!(valor["etapas"][1]["nome"], "codificação");
        assert_eq!(valor["etapas"][1]["totalMs"], 2.5);
        assert_eq!(valor["etapas"][1]["percentual"], 7.692);

        let voltou = RegistrarEtapas::de_json(&valor).expect("JSON válido");
        assert_eq!(voltou, registro);
        assert!(RegistrarEtapas::de_json(&json!({"etapas": "x"})).is_none());
    }

    #[test]
    fn perfil_video_guarda_por_quadro_e_agregado() {
        let mut perfil = PerfilVideo::novo();
        perfil.registrar_etapa("traçado", 10.0);
        perfil.registrar_etapa("traçado", 14.0);
        perfil.registrar_etapa("codificação", 3.0);
        perfil.adicionar_quadro(QuadroVideoPerfil {
            indice: 0,
            tracado_ms: 10.0,
            reducao_ruido_ms: 0.0,
            codificacao_ms: 3.0,
            gravacao_ms: 1.0,
            cpu_esperando_gpu_ms: 10.0,
            gpu_ociosa_esperando_cpu_ms: 4.0,
        });
        perfil.adicionar_quadro(QuadroVideoPerfil {
            indice: 1,
            tracado_ms: 14.0,
            reducao_ruido_ms: 2.0,
            codificacao_ms: 0.0,
            gravacao_ms: 0.0,
            cpu_esperando_gpu_ms: 14.0,
            gpu_ociosa_esperando_cpu_ms: 0.0,
        });

        let valor = perfil.json();
        assert_eq!(valor["totalMs"], 27.0);
        assert_eq!(valor["etapas"][0]["vezes"], 2);
        assert_eq!(valor["quadros"][0]["indice"], 0);
        assert_eq!(valor["quadros"][0]["gpuOciosaEsperandoCpuMs"], 4.0);
        assert_eq!(valor["quadros"][1]["reducaoRuidoMs"], 2.0);
        assert_eq!(valor["quadros"][1]["cpuEsperandoGpuMs"], 14.0);

        let tabela = perfil.tabela();
        assert!(tabela.contains("Por quadro:"), "{tabela}");
        assert!(tabela.contains("traçado"), "{tabela}");
        assert!(tabela.contains("Total geral: 27.000 ms"), "{tabela}");
    }
}
