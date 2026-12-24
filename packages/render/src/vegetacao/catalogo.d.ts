import { type EspecieVegetacao, type GrupoVegetacao, type IdadeVegetacao } from './catalogoDados.ts';
export type { EspecieVegetacao, GrupoVegetacao, IdadeVegetacao, SimboloPlanta2d } from './catalogoDados.ts';
export { CATALOGO_VEGETACAO, ESPECIES_PILOTO, ESPECIES_NOVAS } from './catalogoDados.ts';
export declare function obterEspecieVegetacao(id: string): EspecieVegetacao;
export declare function especiesDoGrupo(grupo: GrupoVegetacao): EspecieVegetacao[];
export declare function fatoresDeIdade(idade: IdadeVegetacao): {
    scaleH: number;
    scaleCopa: number;
    densityScale: number;
};
