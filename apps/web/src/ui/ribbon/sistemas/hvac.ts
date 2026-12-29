import { act, mais, panel, soonS, stack, t, tool, type RibbonPanel } from '../model.ts';

/**
 * Painel HVAC da aba Sistemas (decisão do dono, 12/12: faixa por disciplina). O Duto ativa a ferramenta de traçado de ar
 * (o mesmo motor do Tubo, com as famílias de duto) e as peças de biblioteca (conexão, terminal de ar, equipamento,
 * acessórios) abrem o grupo HVAC da Biblioteca.
 */
export function painelHvac(): RibbonPanel {
  return panel('sis-hvac', t('HVAC', 'HVAC'),
    tool('duto', 'large', { label: t('Duto', 'Duct'), icon: 'mepHvac' }),
    stack(
      act('familiasHvac', 'small', t('Conexão', 'Fitting')),
      act('familiasHvac', 'small', t('Terminal de ar', 'Air terminal')),
      act('familiasHvac', 'small', t('Equipamento', 'Equipment')),
    ),
    mais(t('Mais', 'More'),
      soonS(t('Tubo flexível', 'Flex duct'), 'mepTuboFlexivel'),
      act('familiasHvac', 'small', t('Acessórios', 'Accessories')),
      act('familiasHvac', 'small', t('Famílias de HVAC', 'HVAC families')),
      act('plantaHvac', 'small'),
    ),
  );
}
