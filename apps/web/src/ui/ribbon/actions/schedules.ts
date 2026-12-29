/**
 * Tabelas da faixa: cada uma abre o diálogo da sua categoria. Os diálogos leem as MESMAS funções do engine que as
 * consultas `consulta.tabela.*` (`buildWallSchedule`, `buildSlabSchedule`, `buildRoomSchedule`,
 * `buildOpeningSchedule`) e desenham de forma síncrona o projeto vivo; a consulta é o invólucro headless para o
 * agente, não uma segunda regra. Ligar o diálogo à consulta exigiria um salto assíncrono no primeiro desenho (o
 * quadro de portas é testado no render estático), sem ganho de comportamento.
 */
import { t } from '../model.ts';
import type { ActionDef } from './ctx.ts';
import { sched } from './helpers.ts';

/** Tabelas da faixa: cada uma abre o diálogo da sua categoria. */
export const scheduleActions = {
  schedWalls: sched(t('Tabela de paredes', 'Wall Schedule'), 'schedule'),
  schedFloors: sched(t('Tabela de pisos', 'Floor Schedule'), 'floorSchedule'),
  schedSlabs: sched(t('Tabela de lajes', 'Slab Schedule'), 'slabSchedule'),
  schedCeilings: sched(t('Tabela de forros', 'Ceiling Schedule'), 'ceilingSchedule'),
  schedRoofs: sched(t('Tabela de telhados', 'Roof Schedule'), 'roofSchedule'),
  schedStairs: sched(t('Tabela de escadas', 'Stair Schedule'), 'stairSchedule'),
  schedRamps: sched(t('Tabela de rampas', 'Ramp Schedule'), 'rampSchedule'),
  schedRooms: sched(t('Tabela de ambientes', 'Room Schedule'), 'roomSchedule'),
  schedOpenings: sched(t('Tabela de portas e janelas', 'Door/Window Schedule'), 'openingSchedule'),
  schedMass: sched(t('Massas por pavimento', 'Masses by Floor'), 'massSchedule'),
  schedVegetacao: sched(t('Quantitativo de vegetação', 'Vegetation schedule'), 'vegetacaoSchedule'),
  schedColumns: sched(t('Tabela de pilares', 'Column Schedule'), 'columnSchedule'),
  schedBeams: sched(t('Tabela de vigas', 'Beam Schedule'), 'beamSchedule'),
  schedFootings: sched(t('Tabela de sapatas', 'Footing Schedule'), 'footingSchedule'),
} satisfies Record<
  'schedWalls' | 'schedFloors' | 'schedSlabs' | 'schedCeilings' | 'schedRoofs' | 'schedStairs' | 'schedRamps'
  | 'schedRooms' | 'schedOpenings' | 'schedMass' | 'schedVegetacao' | 'schedColumns' | 'schedBeams' | 'schedFootings',
  ActionDef
>;
