/** Forrações (touceira ou tapete fechado) e plantas de vaso. */
import type { EspecieVegetacao } from './catalogo.ts';
import { type GeometriaMalhaVegetacao } from './geradorBase.ts';
export declare function buildForracaoLod(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: 0 | 1 | 2, floracao: number): GeometriaMalhaVegetacao;
export declare function buildVasoLod(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: 0 | 1 | 2): GeometriaMalhaVegetacao;
