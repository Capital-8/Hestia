import type { EspecieVegetacao } from './catalogo.ts';
import { type GeometriaMalhaVegetacao, type Vec3 } from './geradorBase.ts';
/** Pontos da nervura de uma folha que sai com inclinação `subida` e vai caindo `queda` radianos até a ponta. */
export declare function arco(origem: Vec3, rumo: number, subida: number, queda: number, comp: number, passos: number): Vec3[];
export declare function buildPalmeiraLod(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: 0 | 1 | 2): GeometriaMalhaVegetacao;
export declare function buildArbustoLod(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: 0 | 1 | 2, floracao: number): GeometriaMalhaVegetacao;
