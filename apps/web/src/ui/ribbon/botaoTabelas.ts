import { MASSA_NA_FAIXA } from './massaNaFaixa.ts';
import { act, panel, soonS, split, t, type RibbonItem, type RibbonPanel } from './model.ts';

/** Botão dividido "Tabelas": um só, usado nas abas Vista (painel Criar) e Analisar. */
export function botaoTabelas(): RibbonItem {
  return split(act('schedWalls', 'large', t('Tabelas', 'Schedules')), [
    act('schedWalls', 'small'), act('schedFloors', 'small'), act('schedSlabs', 'small'), act('schedCeilings', 'small'),
    act('schedRoofs', 'small'), act('schedStairs', 'small'), act('schedRooms', 'small'), act('schedOpenings', 'small'), MASSA_NA_FAIXA ? act('schedMass', 'small') : soonS(t('Massas por pavimento', 'Masses by Floor'), 'massSchedule'),
    act('schedColumns', 'small'), act('schedBeams', 'small'), act('schedFootings', 'small'),
  ]);
}

export function painelTabelas(): RibbonPanel {
  return panel('ana-tabelas', t('Tabelas', 'Schedules'), botaoTabelas());
}
