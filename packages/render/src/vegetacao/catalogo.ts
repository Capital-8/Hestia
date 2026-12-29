import {
  CATALOGO_VEGETACAO,
  type EspecieVegetacao,
  type GrupoVegetacao,
  type IdadeVegetacao,
} from './catalogoDados.ts';

export type { EspecieVegetacao, GrupoVegetacao, IdadeVegetacao, SimboloPlanta2d } from './catalogoDados.ts';
export { CATALOGO_VEGETACAO, ESPECIES_PILOTO, ESPECIES_NOVAS } from './catalogoDados.ts';


const POR_ID = new Map(CATALOGO_VEGETACAO.map((e) => [e.id, e]));

export function obterEspecieVegetacao(id: string): EspecieVegetacao {
  return POR_ID.get(id) ?? CATALOGO_VEGETACAO[0]!;
}

export function especiesDoGrupo(grupo: GrupoVegetacao): EspecieVegetacao[] {
  return CATALOGO_VEGETACAO.filter((e) => e.grupo === grupo);
}

export function fatoresDeIdade(idade: IdadeVegetacao): { scaleH: number; scaleCopa: number; densityScale: number } {
  switch (idade) {
    case 'jovem':
      return { scaleH: 0.62, scaleCopa: 0.58, densityScale: 0.85 };
    case 'madura':
      return { scaleH: 1.28, scaleCopa: 1.32, densityScale: 1.15 };
    case 'adulta':
    default:
      return { scaleH: 1.0, scaleCopa: 1.0, densityScale: 1.0 };
  }
}
