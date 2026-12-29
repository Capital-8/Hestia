//! Controlador de orçamento da prévia (ficha W60): mantém 60 fps trocando qualidade por
//! histerese, sem tocar na captura.
//!
//! O chamador entrega o relógio da conexão e o tempo de GPU de cada quadro **publicado**. A
//! decisão é pura: nada de `Instant`, `HashMap`, ambiente ou aleatoriedade. O nível 0 é a
//! qualidade cheia; os níveis 1..3 economizam recursos pesados (SSR/volumétrico em ¼, nuvens vivas
//! com metade dos passos e GI em ¼, e a escala de repouso adaptativa em 0,75).
//!
//! A câmera parada por mais de [`CAMERA_PARADA_MS`] devolve o nível 0 *antes* de qualquer outra
//! regra: com a pose estável a prévia converge em qualidade cheia. A captura nunca usa este
//! controlador (`economia_do_quadro(false, _) == Economia::CHEIO`).

/// Tempo de quadro da meta de 60 fps: 1000 ms / 60.
// spec: ficha W60 (2026-11-27) — meta de 60 fps na prévia.
pub const ALVO_QUADRO_MS: f64 = 16.666_666_666_666_668;
/// Abaixo deste tempo médio há folga para subir a qualidade.
// spec: ficha W60 (2026-11-27) — limiar de 14 ms.
pub const LIMIAR_RAPIDO_MS: f64 = 14.0;
/// Acima deste tempo médio a prévia precisa descer a qualidade.
// spec: ficha W60 (2026-11-27) — limiar de 17,5 ms.
pub const LIMIAR_LENTO_MS: f64 = 17.5;
/// Tempo estável abaixo do limiar rápido antes de subir um nível de qualidade.
// spec: ficha W60 (2026-11-27) — ~1 s.
pub const PROMOVER_APOS_MS: u64 = 1_000;
/// Tempo estável acima do limiar lento antes de descer um nível de qualidade.
// spec: ficha W60 (2026-11-27) — 0,3 s.
pub const DEGRADAR_APOS_MS: u64 = 300;
/// Câmera parada por este tempo volta ao nível 0 (qualidade cheia para convergir).
// spec: ficha W60 (2026-11-27) — > 0,5 s.
pub const CAMERA_PARADA_MS: u64 = 500;
/// Quadros usados na média móvel (queda de ~200 ms a 60 Hz).
// spec: ficha W60 (2026-11-27) — média móvel dos últimos quadros.
pub const MEDIA_QUADROS: usize = 12;
/// Nível máximo de economia.
// spec: ficha W60 (2026-11-27) — níveis 0..3.
pub const MAX_NIVEL: u8 = 3;
/// Resolução do traço SSR em repouso (metade por eixo, comportamento da W51).
// spec: ficha W51 (2026-11-27) — SSR da prévia em meia resolução (`full_res = false`).
pub const SSR_DOWNSCALE_CHEIO: u32 = 2;
/// Resolução do traço SSR no nível 1 (¼ por eixo).
// spec: ficha W60 (2026-11-27) — nível 1: SSR em ¼.
pub const SSR_DOWNSCALE_NIVEL_1: u32 = 4;
/// Resolução do alvo do volumétrico em repouso (metade por eixo, comportamento da W58).
// spec: ficha W58 (2026-11-27) — volumétrico da prévia em meia resolução.
pub const VOLUMETRICO_DOWNSCALE_CHEIO: u32 = 2;
/// Resolução do alvo do volumétrico no nível 1 (¼ por eixo).
// spec: ficha W60 (2026-11-27) — nível 1: volumétrico em ¼.
pub const VOLUMETRICO_DOWNSCALE_NIVEL_1: u32 = 4;
/// Divisor dos passos das nuvens vivas no nível 2 (metade dos passos).
// spec: ficha W60 (2026-11-27) — nível 2: nuvens vivas com ½ dos passos.
pub const NUVENS_PASSOS_DIVISOR_NIVEL_2: u32 = 2;
/// Divisor dos raios por sonda do GI no nível 2 (¼ dos raios).
// spec: ficha W60 (2026-11-27) — nível 2: traço do GI em ¼.
pub const GI_RAIOS_DIVISOR_NIVEL_2: u32 = 4;
/// Escala adaptativa de repouso no nível 3 (0,75 por eixo).
// spec: ficha W60 (2026-11-27) — nível 3: resolução adaptativa parada em 0,75.
pub const ESCALA_ADAPTATIVA_NIVEL_3: f64 = 0.75;
/// Tempo de quadro mínimo aceito como amostra (descarta leituras duplicadas).
// spec: ficha W60 (2026-11-27) — amostras de 0 ms não são quadros.
pub const QUADRO_MIN_MS: f64 = 1.0;
/// Tempo de quadro máximo aceito como amostra (pausas/captura não degradam a prévia).
// spec: ficha W60 (2026-11-27) — acima de 250 ms é pausa, não quadro lento.
pub const QUADRO_MAX_MS: f64 = 250.0;

/// Nível de economia já traduzido nos parâmetros que o frame graph consome.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Economia {
    nivel: u8,
}

impl Economia {
    /// Qualidade cheia (também a captura).
    pub const CHEIO: Self = Self { nivel: 0 };

    /// Economia do nível pedido, limitada a `0..=MAX_NIVEL`.
    #[must_use]
    pub const fn para_nivel(nivel: u8) -> Self {
        Self {
            nivel: if nivel > MAX_NIVEL { MAX_NIVEL } else { nivel },
        }
    }

    /// Nível efetivo (`0..=3`).
    #[must_use]
    pub const fn nivel(self) -> u8 {
        self.nivel
    }

    /// Divisor do traço SSR: 2 no repouso e 4 a partir do nível 1.
    #[must_use]
    pub const fn ssr_downscale(self) -> u32 {
        if self.nivel >= 1 {
            SSR_DOWNSCALE_NIVEL_1
        } else {
            SSR_DOWNSCALE_CHEIO
        }
    }

    /// Divisor do alvo do volumétrico: 2 no repouso e 4 a partir do nível 1.
    #[must_use]
    pub const fn volumetrico_downscale(self) -> u32 {
        if self.nivel >= 1 {
            VOLUMETRICO_DOWNSCALE_NIVEL_1
        } else {
            VOLUMETRICO_DOWNSCALE_CHEIO
        }
    }

    /// Divisor dos passos das nuvens vivas: 1 até o nível 1 e 2 a partir do nível 2.
    #[must_use]
    pub const fn nuvens_passos_divisor(self) -> u32 {
        if self.nivel >= 2 {
            NUVENS_PASSOS_DIVISOR_NIVEL_2
        } else {
            1
        }
    }

    /// Divisor dos raios do GI: 1 até o nível 1 e 4 a partir do nível 2.
    #[must_use]
    pub const fn gi_raios_divisor(self) -> u32 {
        if self.nivel >= 2 {
            GI_RAIOS_DIVISOR_NIVEL_2
        } else {
            1
        }
    }

    /// Escala de repouso da resolução adaptativa: 1,0 até o nível 2 e 0,75 no nível 3.
    #[must_use]
    pub const fn escala_adaptativa(self) -> f64 {
        if self.nivel >= 3 {
            ESCALA_ADAPTATIVA_NIVEL_3
        } else {
            1.0
        }
    }
}

impl Default for Economia {
    fn default() -> Self {
        Self::CHEIO
    }
}

/// Economia de um quadro: a captura (`preview = false`) é sempre nível 0.
#[must_use]
pub const fn economia_do_quadro(preview: bool, nivel: u8) -> Economia {
    if preview {
        Economia::para_nivel(nivel)
    } else {
        Economia::CHEIO
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Condicao {
    Rapida,
    Morta,
    Lenta,
}

/// Controlador puro de nível 0..3 com histerese e retorno por câmera parada.
#[derive(Debug, Clone)]
pub struct ControladorOrcamento {
    nivel: u8,
    alvo_ms: f64,
    amostras: [f64; MEDIA_QUADROS],
    cursor: usize,
    quantidade: usize,
    condicao: Condicao,
    condicao_desde_ms: u64,
    parada_desde_ms: Option<u64>,
    ultima_observacao_ms: Option<u64>,
}

impl ControladorOrcamento {
    /// Começa em qualidade cheia (abertura nítida) usando o alvo padrão de 60 Hz (`16,67 ms`).
    #[must_use]
    pub fn novo() -> Self {
        Self::com_alvo_ms(ALVO_QUADRO_MS)
    }

    /// Cria um controlador calibrado para um orçamento de GPU `alvo_ms` (ex.: `10/16/20/33 ms` de `niveis.rs`).
    #[must_use]
    pub fn com_alvo_ms(alvo_ms: f64) -> Self {
        let alvo = if alvo_ms.is_finite() && alvo_ms >= 5.0 { alvo_ms } else { ALVO_QUADRO_MS };
        Self {
            nivel: 0,
            alvo_ms: alvo,
            amostras: [0.0; MEDIA_QUADROS],
            cursor: 0,
            quantidade: 0,
            condicao: Condicao::Morta,
            condicao_desde_ms: 0,
            parada_desde_ms: None,
            ultima_observacao_ms: None,
        }
    }

    /// Atualiza o orçamento alvo (ms por quadro), mantendo os limiares proporcionais.
    pub fn set_alvo_ms(&mut self, alvo_ms: f64) {
        if alvo_ms.is_finite() && alvo_ms >= 5.0 {
            self.alvo_ms = alvo_ms;
        }
    }

    /// Limiares `(rapido_ms, lento_ms)` derivados do alvo corrente.
    #[must_use]
    pub fn limiares_ms(&self) -> (f64, f64) {
        if (self.alvo_ms - ALVO_QUADRO_MS).abs() < 1e-6 {
            (LIMIAR_RAPIDO_MS, LIMIAR_LENTO_MS)
        } else {
            let fator = self.alvo_ms / ALVO_QUADRO_MS;
            (LIMIAR_RAPIDO_MS * fator, LIMIAR_LENTO_MS * fator)
        }
    }

    /// Nível corrente (`0..=3`).
    #[must_use]
    pub const fn nivel(&self) -> u8 {
        self.nivel
    }

    /// Economia corrente, pronta para o frame graph.
    #[must_use]
    pub const fn economia(&self) -> Economia {
        Economia::para_nivel(self.nivel)
    }

    /// Volta ao nível 0 e zera a média (abertura, retomada depois de captura ou troca de sessão).
    pub fn reiniciar(&mut self) {
        let alvo_ms = self.alvo_ms;
        *self = Self::com_alvo_ms(alvo_ms);
    }

    /// Média móvel dos quadros aceitos (`0` sem amostras).
    #[must_use]
    pub fn media_ms(&self) -> f64 {
        if self.quantidade == 0 {
            return 0.0;
        }
        self.amostras[..self.quantidade].iter().sum::<f64>() / self.quantidade as f64
    }

    /// Observa um tique: `quadro_ms` é o tempo de GPU do quadro publicado desde a última chamada
    /// (`None` quando nenhum quadro ficou pronto). A câmera parada vence a decisão de tempo.
    pub fn observar(&mut self, agora_ms: u64, quadro_ms: Option<f64>, camera_movel: bool) -> u8 {
        let ultima_observacao = self.ultima_observacao_ms;
        self.ultima_observacao_ms = Some(agora_ms);

        if camera_movel {
            self.parada_desde_ms = None;
        } else {
            let inicio = *self.parada_desde_ms.get_or_insert(agora_ms);
            if agora_ms.saturating_sub(inicio) >= CAMERA_PARADA_MS {
                self.voltar_ao_cheio(agora_ms);
                return self.nivel;
            }
            // Com a câmera parada (ainda dentro dos 0,5 s) não se degrada por tempo.
            return self.nivel;
        }

        let Some(quadro) = quadro_ms.filter(|valor| valor.is_finite() && *valor >= QUADRO_MIN_MS && *valor <= QUADRO_MAX_MS) else {
            // Uma pausa longa sem quadro não é um quadro lento: reinicia a janela de condição.
            if ultima_observacao.is_some_and(|ultima| agora_ms.saturating_sub(ultima) > QUADRO_MAX_MS as u64) {
                self.condicao = Condicao::Morta;
                self.condicao_desde_ms = agora_ms;
            }
            return self.nivel;
        };
        self.adicionar(quadro);
        let media = self.media_ms();
        let (limiar_rapido, limiar_lento) = self.limiares_ms();
        let condicao = if media < limiar_rapido {
            Condicao::Rapida
        } else if media > limiar_lento {
            Condicao::Lenta
        } else {
            Condicao::Morta
        };
        if condicao != self.condicao {
            self.condicao = condicao;
            self.condicao_desde_ms = agora_ms;
        }
        let estavel_ms = agora_ms.saturating_sub(self.condicao_desde_ms);
        match self.condicao {
            Condicao::Rapida if self.nivel > 0 && estavel_ms >= PROMOVER_APOS_MS => {
                self.nivel = self.nivel.saturating_sub(1);
                self.condicao_desde_ms = agora_ms;
            }
            Condicao::Lenta if self.nivel < MAX_NIVEL && estavel_ms >= DEGRADAR_APOS_MS => {
                self.nivel += 1;
                self.condicao_desde_ms = agora_ms;
            }
            Condicao::Rapida | Condicao::Morta | Condicao::Lenta => {}
        }
        self.nivel
    }

    fn adicionar(&mut self, quadro: f64) {
        self.amostras[self.cursor] = quadro;
        self.cursor = (self.cursor + 1) % MEDIA_QUADROS;
        if self.quantidade < MEDIA_QUADROS {
            self.quantidade += 1;
        }
    }

    fn voltar_ao_cheio(&mut self, agora_ms: u64) {
        self.nivel = 0;
        self.condicao = Condicao::Morta;
        self.condicao_desde_ms = agora_ms;
        self.cursor = 0;
        self.quantidade = 0;
    }
}

impl Default for ControladorOrcamento {
    fn default() -> Self {
        Self::novo()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn observar_lento(controlador: &mut ControladorOrcamento, inicio: u64, duracao_ms: u64) {
        // Quadros de 20 ms (abaixo do teto de pausa), um a cada 50 ms de relógio.
        let mut agora = inicio;
        let fim = inicio + duracao_ms;
        while agora <= fim {
            controlador.observar(agora, Some(20.0), true);
            agora += 50;
        }
    }

    #[test]
    fn limiares_e_janelas_da_ficha_sao_literais() {
        assert!((ALVO_QUADRO_MS - 16.666_666_666_666_668).abs() < f64::EPSILON);
        assert_eq!(LIMIAR_RAPIDO_MS, 14.0);
        assert_eq!(LIMIAR_LENTO_MS, 17.5);
        assert_eq!(PROMOVER_APOS_MS, 1_000);
        assert_eq!(DEGRADAR_APOS_MS, 300);
        assert_eq!(CAMERA_PARADA_MS, 500);
        assert_eq!(MEDIA_QUADROS, 12);
        assert_eq!(MAX_NIVEL, 3);
    }

    #[test]
    fn desce_um_nivel_a_cada_300ms_acima_de_17_5() {
        let mut controlador = ControladorOrcamento::novo();
        // Primeira amostra em 0 abre a condição lenta; 300 ms depois cai para o nível 1.
        assert_eq!(controlador.observar(0, Some(20.0), true), 0);
        assert_eq!(controlador.observar(299, Some(20.0), true), 0, "299 ms ainda é o nível 0");
        assert_eq!(controlador.observar(300, Some(20.0), true), 1, "300 ms fecham o nível 1");
        assert_eq!(controlador.observar(600, Some(20.0), true), 2, "mais 300 ms: nível 2");
        assert_eq!(controlador.observar(900, Some(20.0), true), 3, "mais 300 ms: nível 3");
        assert_eq!(controlador.observar(1_200, Some(20.0), true), 3, "o nível 3 é o teto");
    }

    #[test]
    fn sobe_um_nivel_a_cada_1s_abaixo_de_14() {
        let mut controlador = ControladorOrcamento::novo();
        observar_lento(&mut controlador, 0, 900);
        assert_eq!(controlador.nivel(), 3, "900 ms lentos: nível 3");
        // A janela ainda tem 12 quadros lentos; 12 quadros de 10 ms a limpam em 950 + 11×50 =
        // 1.500 ms. A condição rápida abre ali e cada 1 s devolve um nível.
        let mut agora = 950;
        while agora <= 2_500 {
            let nivel = controlador.observar(agora, Some(10.0), true);
            if agora == 1_500 {
                assert_eq!(nivel, 3, "média limpa em 1.500 ms, condição rápida recém-aberta");
            }
            agora += 50;
        }
        assert_eq!(controlador.nivel(), 2, "1 s depois (2.500 ms): nível 2");
        while agora <= 3_500 {
            controlador.observar(agora, Some(10.0), true);
            agora += 50;
        }
        assert_eq!(controlador.nivel(), 1, "2 s depois (3.500 ms): nível 1");
        while agora <= 4_500 {
            controlador.observar(agora, Some(10.0), true);
            agora += 50;
        }
        assert_eq!(controlador.nivel(), 0, "3 s depois (4.500 ms): nível 0");
    }

    #[test]
    fn banda_morta_entre_14_e_17_5_nao_oscila() {
        let mut controlador = ControladorOrcamento::novo();
        let mut agora = 0;
        for indice in 0..120 {
            let quadro = if indice % 2 == 0 { 13.0 } else { 18.0 };
            let nivel = controlador.observar(agora, Some(quadro), true);
            assert_eq!(nivel, 0, "alternância 13/18 tem média 15,5 ms (banda morta)");
            agora += 50;
        }
    }

    #[test]
    fn camera_parada_por_500ms_volta_ao_cheio() {
        let mut controlador = ControladorOrcamento::novo();
        observar_lento(&mut controlador, 0, 600);
        assert_eq!(controlador.nivel(), 2, "600 ms lentos: nível 2");
        assert_eq!(controlador.observar(1_100, None, false), 2, "parada desde 1.100");
        assert_eq!(controlador.observar(1_599, None, false), 2, "499 ms parada mantém o nível");
        assert_eq!(controlador.observar(1_600, None, false), 0, "500 ms parada volta ao nível 0");
        // Ao voltar a mover, a janela está limpa e o tempo recomeça.
        assert_eq!(controlador.observar(1_650, Some(10.0), true), 0);
        assert_eq!(controlador.media_ms(), 10.0);
    }

    #[test]
    fn nivel_3_para_a_escala_adaptativa_em_0_75() {
        let cheio = Economia::para_nivel(0);
        assert_eq!(cheio.ssr_downscale(), 2);
        assert_eq!(cheio.volumetrico_downscale(), 2);
        assert_eq!(cheio.nuvens_passos_divisor(), 1);
        assert_eq!(cheio.gi_raios_divisor(), 1);
        assert_eq!(cheio.escala_adaptativa(), 1.0);

        let nivel_1 = Economia::para_nivel(1);
        assert_eq!(nivel_1.ssr_downscale(), 4);
        assert_eq!(nivel_1.volumetrico_downscale(), 4);
        assert_eq!(nivel_1.nuvens_passos_divisor(), 1);

        let nivel_2 = Economia::para_nivel(2);
        assert_eq!(nivel_2.ssr_downscale(), 4);
        assert_eq!(nivel_2.nuvens_passos_divisor(), 2);
        assert_eq!(nivel_2.gi_raios_divisor(), 4);
        assert_eq!(nivel_2.escala_adaptativa(), 1.0);

        let nivel_3 = Economia::para_nivel(3);
        assert_eq!(nivel_3.escala_adaptativa(), 0.75);
        assert_eq!(Economia::para_nivel(9).nivel(), 3, "o nível é limitado a 3");
    }

    #[test]
    fn captura_ignora_o_nivel_da_previa() {
        assert_eq!(economia_do_quadro(true, 3), Economia::para_nivel(3));
        assert_eq!(economia_do_quadro(false, 3), Economia::CHEIO);
        assert_eq!(economia_do_quadro(false, 0).ssr_downscale(), 2);
        assert_eq!(economia_do_quadro(false, 3).escala_adaptativa(), 1.0);
    }

    #[test]
    fn pausa_longa_nao_vira_quadro_lento() {
        let mut controlador = ControladorOrcamento::novo();
        assert_eq!(controlador.observar(0, Some(10.0), true), 0);
        // Um tique 5 s depois (captura/aba escondida) não pode degradar por 5 s acumulados.
        assert_eq!(controlador.observar(5_000, None, true), 0);
        assert_eq!(controlador.observar(5_050, Some(10.0), true), 0);
        assert_eq!(controlador.nivel(), 0);
    }

    #[test]
    fn alvo_configuravel_escala_os_limiares_para_niveis_de_maquina() {
        // `Referencia` (33 ms): quadro de 28 ms continua folgado (não degrada).
        let mut referencia = ControladorOrcamento::com_alvo_ms(33.0);
        for step in 0..20 {
            let lvl = referencia.observar(step * 50, Some(28.0), true);
            assert_eq!(lvl, 0, "28 ms dentro do orçamento Referencia de 33 ms");
        }
        // `Basico` (10 ms): quadro de 12 ms excede o orçamento proporcional (~10,5 ms) e degrada em 300 ms.
        let mut basico = ControladorOrcamento::com_alvo_ms(10.0);
        assert_eq!(basico.observar(0, Some(12.0), true), 0);
        assert_eq!(basico.observar(300, Some(12.0), true), 1);
    }

    fn passo_relogio(indice: u64) -> u64 {
        // 60 Hz realista: 16, 17, 16, 17… ms por observação (média ~16,67 ms).
        if indice.is_multiple_of(2) {
            16
        } else {
            17
        }
    }

    #[test]
    fn cena_pesada_desce_rapido_e_sobe_devagar_sem_oscilar() {
        let mut controlador = ControladorOrcamento::novo();
        let mut agora = 0_u64;
        let mut indice = 0_u64;
        let mut mudancas = 0_usize;
        let mut nivel_anterior = controlador.nivel();
        let conferir = |nivel: u8, mudancas: &mut usize, anterior: &mut u8| {
            if nivel != *anterior {
                *mudancas += 1;
                *anterior = nivel;
            }
        };
        // 1 s de cena pesada (300 luminárias/vegetação): 80 ms por quadro, câmera movendo.
        while agora < 1_000 {
            let nivel = controlador.observar(agora, Some(80.0), true);
            conferir(nivel, &mut mudancas, &mut nivel_anterior);
            agora += passo_relogio(indice);
            indice += 1;
        }
        assert_eq!(controlador.nivel(), 3, "em 1 s o controlador desce até o nível 3");
        assert_eq!(mudancas, 3, "um degrau a cada 300 ms, sem pular nem voltar");
        // Próximo 1 s quase todo no alvo: ainda não subiu (a média limpa em ~200 ms e sobe em 1 s).
        let fim_rapido = agora + 920;
        while agora < fim_rapido {
            conferir(controlador.observar(agora, Some(10.0), true), &mut mudancas, &mut nivel_anterior);
            agora += passo_relogio(indice);
            indice += 1;
        }
        assert_eq!(controlador.nivel(), 3, "subida é lenta: 920 ms de quadro rápido ainda não devolvem nível");
        // Mais 55 s estáveis a 10 ms: sobe um nível por segundo e nunca oscila de volta.
        let fim = agora + 55_000;
        while agora < fim {
            conferir(controlador.observar(agora, Some(10.0), true), &mut mudancas, &mut nivel_anterior);
            agora += passo_relogio(indice);
            indice += 1;
        }
        assert_eq!(controlador.nivel(), 0, "com folga sustentada volta ao nível 0");
        assert_eq!(mudancas, 6, "3 descidas + 3 subidas no minuto inteiro");
        assert!(mudancas <= 8, "não oscila mais do que 8 vezes por minuto");
    }

    #[test]
    fn picos_isolados_de_quadro_nao_fazem_o_nivel_oscilar() {
        let mut controlador = ControladorOrcamento::novo();
        let mut agora = 0_u64;
        let mut indice = 0_u64;
        let mut anterior = controlador.nivel();
        let mut mudancas = 0_usize;
        let fim = 60_000_u64;
        while agora < fim {
            // Pico de 120 ms a cada 15 quadros (~250 ms), abaixo do teto de pausa de 250 ms.
            let quadro = if indice.is_multiple_of(15) { 120.0 } else { 16.0 };
            let nivel = controlador.observar(agora, Some(quadro), true);
            if nivel != anterior {
                mudancas += 1;
                anterior = nivel;
            }
            agora += passo_relogio(indice);
            indice += 1;
        }
        assert!(mudancas <= 6, "picos periódicos não podem virar oscilação (mudou {mudancas} vezes/min)");
    }

    #[test]
    fn queda_lenta_de_tempo_volta_ao_cheio_sem_oscilacao() {
        let mut controlador = ControladorOrcamento::novo();
        let mut agora = 0_u64;
        let mut indice = 0_u64;
        let mut anterior = controlador.nivel();
        let mut mudancas = 0_usize;
        // 10 s de quadro piorando de 60 ms até 12 ms (cena aliviando devagar) + 50 s estáveis.
        let fim = 60_000_u64;
        while agora < fim {
            let quadro = if agora < 10_000 { 60.0 - 48.0 * (agora as f64 / 10_000.0) } else { 12.0 };
            let nivel = controlador.observar(agora, Some(quadro), true);
            if nivel != anterior {
                mudancas += 1;
                anterior = nivel;
            }
            agora += passo_relogio(indice);
            indice += 1;
        }
        assert_eq!(controlador.nivel(), 0);
        assert!(mudancas <= 8, "queda lenta não oscila mais do que 8 vezes/min (mudou {mudancas})");
    }
}
