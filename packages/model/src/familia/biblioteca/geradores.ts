import type { Familia } from '../tipos.ts';
import { GERADORES_SOFA } from './geradoresSofa.ts';
import { GERADORES_CADEIRA } from './geradoresCadeira.ts';
import { GERADORES_CAMA } from './geradoresCama.ts';
import { GERADORES_MESA } from './geradoresMesa.ts';

/*
 * Geradores paramétricos de móveis (0.2.9): uma família por tipo, com opções (enum, número, ângulo) e alças na tela.
 * Ficam FORA de `BIBLIOTECA_BASE` de propósito: são a porta de entrada do criador e não mudam a contagem nem os
 * snapshots da biblioteca antiga. Entram na galeria (`FAMILIAS_GALERIA`) como categoria `mobiliario`.
 */
export const GERADORES_MOVEIS: Familia[] = [
  ...GERADORES_SOFA,
  ...GERADORES_CAMA,
  ...GERADORES_CADEIRA,
  ...GERADORES_MESA,
];

export { FAMILIA_GERADOR_SOFA, FAMILIA_GERADOR_POLTRONA } from './geradoresSofa.ts';
export { FAMILIA_GERADOR_CAMA, FAMILIA_GERADOR_COLCHAO, FAMILIA_GERADOR_TRAVESSEIRO } from './geradoresCama.ts';
export { FAMILIA_GERADOR_CADEIRA, FAMILIA_GERADOR_BANQUETA } from './geradoresCadeira.ts';
export { FAMILIA_GERADOR_MESA } from './geradoresMesa.ts';
