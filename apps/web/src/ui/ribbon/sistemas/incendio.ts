import { act, mais, panel, stack, t, tool, type RibbonPanel } from '../model.ts';

/**
 * Painel Incêndio da aba Sistemas (decisão do dono, 12/12: faixa por disciplina). Extintor é a ferramenta grande; hidrante,
 * detector e sprinkler ficam pequenos ao lado. O restante — inclusive os tipos de extintor, as placas e as conferências —
 * continua no "Mais ▾" do grupo, para nenhum botão existente sumir nem sair da busca de comandos.
 */
export function painelIncendio(): RibbonPanel {
  return panel('sis-incendio', t('Incêndio', 'Fire Protection'),
    act('incExtintorPqs6', 'large', t('Extintor', 'Extinguisher')),
    stack(
      act('incHidranteAbrigo', 'small', t('Hidrante', 'Hydrant')),
      act('incDetectorFumaca', 'small', t('Detector', 'Detector')),
      tool('gradeAmbiente', 'small', { label: t('Sprinkler', 'Sprinkler'), icon: 'mepEquipamento' }),
    ),
    mais(t('Mais', 'More'),
      // M97/M98: alarme, emergência, rota de fuga e placas
      act('incAcionador', 'small', t('Alarme', 'Alarm')),
      act('incBlocoEmergencia', 'small', t('Iluminação de emergência', 'Emergency lighting')),
      tool('rotaFuga', 'small', { label: t('Rota de fuga', 'Escape route'), icon: 'mepEquipamento' }),
      act('incPlacaExtintor', 'small', t('Placas', 'Signs')),
      act('incPlacaSaida', 'small'),
      act('incPlacaHidrante', 'small'),
      act('incPlacaAlarme', 'small'),
      act('incPlacaSeta', 'small'),
      // M61: preparar a planta e a disciplina de incêndio
      act('incendioPreparar', 'small'),
      act('incendioAdicionarDisciplina', 'small'),
      // M94: os demais tipos de extintor e a cobertura/conferência
      act('incExtintorPqs4', 'small'),
      act('incExtintorPqs12', 'small'),
      act('incExtintorCo2_4', 'small'),
      act('incExtintorCo2_6', 'small'),
      act('incExtintorAgua10', 'small'),
      act('incMostrarCobertura', 'small'),
      act('incConferirExtintores', 'small'),
      // M95: mangotinho, recalque, alcance e conferências
      act('incHidranteMangotinho', 'small'),
      act('incHidranteRecalque', 'small'),
      act('incMostrarAlcance', 'small'),
      act('incConferirHidrantes', 'small'),
      act('incConferirChuveiros', 'small'),
      // M97: central, temperatura, avisador e conferência do alarme
      act('incCentralAlarme', 'small'),
      act('incDetectorTemperatura', 'small'),
      act('incAvisador', 'small'),
      act('incConferirAlarme', 'small'),
      act('incQuantitativoPreventivo', 'small'),
      // M98: sugestão de placas e conferência das rotas
      act('incSugerirPlacas', 'small'),
      act('incLegendaPlacas', 'small'),
      act('incConferirRotas', 'small'),
      // 0.3.0: abrigo de gás, ventilação permanente e suporte de extintor
      act('incAbrigoGas1', 'small'),
      act('incAbrigoGas2', 'small'),
      act('incAbrigoGas4', 'small'),
      act('incVentilacaoPar', 'small'),
      act('incVentilacaoUnica', 'small'),
      act('incSuporteExtintorParede', 'small'),
      act('incSuporteExtintorPiso', 'small'),
      act('incConferirAbrigoGas', 'small'),
      act('incConferirVentilacao', 'small'),
      act('incConferirSuporteExtintor', 'small'),
      // 0.3.1: plano de emergência e detalhes construtivos
      act('incVoceAqui', 'small'),
      act('incPontoEncontro', 'small'),
      act('incPlanoEmergencia', 'small'),
    ),
  );
}
