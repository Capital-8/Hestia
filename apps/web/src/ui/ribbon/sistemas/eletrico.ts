import { act, mais, panel, split, stack, t, tool, type RibbonPanel } from '../model.ts';

/**
 * Painel Elétrico da aba Sistemas (decisão do dono, 12/12: faixa por disciplina). Eletroduto, Quadro de distribuição e
 * Luminária são as ferramentas grandes; caixa, fiação, tomada e interruptor ficam pequenos ao lado. "Dispositivo ▾" é o único
 * agrupador fora do "Mais ▾" do grupo e guarda os demais pontos elétricos.
 */
export function painelEletrico(): RibbonPanel {
  return panel('sis-eletrico', t('Elétrico', 'Electrical'),
    tool('eletroduto', 'large', { label: t('Eletroduto', 'Conduit'), icon: 'mepEletroduto' }),
    act('pontoQuadro', 'large', t('Quadro de distribuição', 'Distribution board')),
    stack(
      act('familiasEletrico', 'small', t('Caixa', 'Box')),
      act('circuitos', 'small', t('Fiação', 'Wiring')),
    ),
    act('lightFixture', 'large', t('Luminária', 'Lighting')),
    stack(
      act('pontoTomada', 'small', t('Tomada', 'Outlet')),
      act('pontoInterruptor', 'small', t('Interruptor', 'Switch')),
    ),
    split(act('pontoTomadaDupla', 'small', t('Dispositivo', 'Device')), [
      act('pontoTomadaEspecifica', 'small'),
      act('pontoInterruptorParalelo', 'small'),
      act('pontoTv', 'small'),
      act('pontoSensor', 'small'),
      tool('interruptor', 'small', { label: t('Comando de luz', 'Light switching'), icon: 'mepInterruptor' }),
    ], t('Dispositivo', 'Device')),
    mais(t('Mais', 'More'),
      tool('bandeja', 'small', { label: t('Bandeja/eletrocalha', 'Cable tray'), icon: 'mepBandeja' }),
      act('pontoDados', 'small', t('Dados e telefone', 'Data & telephone')),
      act('pontoTelefone', 'small'),
      act('familiasEletrico', 'small', t('Equipamento elétrico', 'Electrical equipment')),
      act('familiasEletrico', 'small', t('Famílias elétricas', 'Electrical families')),
      act('plantaEletrico', 'small'),
    ),
  );
}
