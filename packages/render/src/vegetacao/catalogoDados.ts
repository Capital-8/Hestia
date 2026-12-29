import type { EspecieVegetacao } from './catalogoTipos.ts';
import { ESPECIES_GRUPO_A } from './catalogoEspeciesA.ts';
import { ESPECIES_GRUPO_B } from './catalogoEspeciesB.ts';
import { ESPECIES_GRUPO_C } from './catalogoEspeciesC.ts';

export type { EspecieVegetacao, GrupoVegetacao, IdadeVegetacao, SimboloPlanta2d } from './catalogoTipos.ts';
export { ESPECIES_PILOTO } from './catalogoTipos.ts';
export { ESPECIES_NOVAS } from './catalogoEspeciesC.ts';

export const CATALOGO_VEGETACAO: readonly EspecieVegetacao[] = [...ESPECIES_GRUPO_A, ...ESPECIES_GRUPO_B, ...ESPECIES_GRUPO_C];
