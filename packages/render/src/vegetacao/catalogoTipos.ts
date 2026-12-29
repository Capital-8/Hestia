export type GrupoVegetacao = 'arvores' | 'palmeiras' | 'arbustos' | 'forracoes' | 'vasos';

export type IdadeVegetacao = 'jovem' | 'adulta' | 'madura';

export type SimboloPlanta2d = 'copa_irregular' | 'palmeira' | 'arbusto' | 'forracao' | 'vaso' | 'araucaria' | 'conifera' | 'coluna' | 'pendente';

export interface EspecieVegetacao {
  readonly id: string;
  readonly grupo: GrupoVegetacao;
  readonly nomeCientifico: string;
  readonly alturaPadraoM: number;
  readonly diametroCopaM: number;
  readonly alturaMinM: number;
  readonly alturaMaxM: number;
  readonly troncoDiametroM: number;
  readonly subsuperficieFolha: number;
  readonly rugosidadeFolha: number;
  readonly alphaCutoff: number;
  readonly pesoVento: number;
  readonly razaoFlores: number;
  readonly texturaFolha: string;
  readonly texturaFolhaNormal: string;
  readonly texturaFolhaRoughness: string;
  readonly texturaFlor?: string;
  readonly texturaFlorNormal?: string;
  readonly texturaFlorRoughness?: string;
  readonly texturaCasca: string;
  readonly texturaCascaNormal?: string;
  readonly texturaCascaRoughness: string;
  readonly texturaCapitel?: string;
  readonly texturaCapitelRoughness?: string;
  readonly corFolhaTint: string;
  readonly corFlorTint?: string;
  readonly corCascaTint: string;
  readonly corSimbolo2d: string;
  readonly simbolo2d: SimboloPlanta2d;
  readonly ifcTipo: string;
}

export const ESPECIES_PILOTO: readonly string[] = ['ipe_amarelo', 'palmeira_imperial', 'clusia'];
