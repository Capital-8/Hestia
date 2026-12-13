import { act, mais, panel, soon, soonS, stack, t, type RibbonPanel } from '../model.ts';

/**
 * Painel HVAC da aba Sistemas (decisão do dono, 12/12: faixa por disciplina). O Duto ainda não tem ferramenta de traçado:
 * continua "em breve" (como o Tubo flexível já era) e as peças de biblioteca (conexão, terminal de ar, equipamento,
 * acessórios) abrem o grupo HVAC da Biblioteca.
 */
export function painelHvac(): RibbonPanel {
  return panel('sis-hvac', t('HVAC', 'HVAC'),
    soon(t('Duto', 'Duct'), 'mepHvac'),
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
