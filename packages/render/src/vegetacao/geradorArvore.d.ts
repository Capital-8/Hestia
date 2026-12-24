import type { EspecieVegetacao } from './catalogo.ts';
import { type GeometriaMalhaVegetacao } from './geradorBase.ts';
export declare function buildArvoreLod(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: 0 | 1 | 2, floracao: number): GeometriaMalhaVegetacao;
