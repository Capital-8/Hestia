import type { AlcaFamilia, Eixo, Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { corpoEstofado } from '../estofadoMalha.ts';
import { booleano, comprimento, derivado } from './geralApoio.ts';
import { enumerado, inteiro } from './novosApoio.ts';

/*
 * Apoio dos geradores paramétricos de móveis (0.2.9): opções em português (como o resto da Biblioteca), materiais
 * com veio, alças arrastáveis e o atalho do corpo de estofado congelado. As fórmulas trabalham em mm.
 */

// Ids do catálogo de acabamentos de móvel (`ACABAMENTOS_MOVEIS`): são as chaves do mapa de cores do 3D do editor.
export const TECIDO = 'comp_tecido_linho';
export const COURO = 'comp_tecido_couro';
export const MADEIRA = 'comp_carvalho';
export const METAL = 'comp_aluminio';
export const CHENILLE = 'comp_tecido_chenille';
export const LA = 'comp_tecido_la';
export const ALGODAO = 'comp_tecido_algodao';
export const CAMURCA = 'comp_tecido_camurca';

/** Madeiras, metal e preto: estrutura (pés, pernas, cabeceira de madeira). */
export const OPCOES_ESTRUTURA: ReadonlyArray<readonly [string, string]> = [
  [MADEIRA, 'Madeira clara'],
  ['comp_nogueira', 'Madeira escura'],
  [METAL, 'Metal'],
  ['comp_grafite', 'Preto'],
];

/** Opções de acabamento: o VALOR é o id de material (peça e corpo leem o parâmetro). */
export const OPCOES_ACABAMENTO: ReadonlyArray<readonly [string, string]> = [
  [TECIDO, 'Tecido (linho)'],
  ['comp_tecido_chenille', 'Tecido (chenille)'],
  ['comp_tecido_la', 'Tecido (lã)'],
  ['comp_tecido_algodao', 'Tecido (algodão)'],
  ['comp_tecido_veludo', 'Veludo'],
  ['comp_tecido_camurca', 'Camurça'],
  [COURO, 'Couro'],
  ['comp_tecido_couro_sintetico', 'Couro sintético'],
  [MADEIRA, 'Madeira clara'],
  ['comp_nogueira', 'Madeira escura'],
  [METAL, 'Metal'],
  ['comp_grafite', 'Preto'],
];

export const OPCOES_VEIO: ReadonlyArray<readonly [string, string]> = [
  ['a', 'Ao comprimento'],
  ['b', 'Na largura'],
  ['livre', 'Livre'],
];

export function acabamento(id = 'acab', nome = 'Acabamento', padrao: string = TECIDO): Parametro {
  return enumerado(id, nome, padrao, OPCOES_ACABAMENTO);
}

export function veio(id = 'veio', nome = 'Direção do veio', padrao = 'a'): Parametro {
  return enumerado(id, nome, padrao, OPCOES_VEIO);
}

export function numero(id: string, nome: string, padrao: number, min: number, max: number, passo = 0.05): Parametro {
  return { id, nome, tipo: 'numero', escopo: 'instancia', padrao, min, max, passo, grupo: 'Gerador' };
}

export function angulo(id: string, nome: string, padrao: number, min: number, max: number): Parametro {
  return { id, nome, tipo: 'angulo', escopo: 'instancia', padrao, min, max, passo: 1, grupo: 'Gerador' };
}

export function opcao(id: string, nome: string, padrao: string, opcoes: ReadonlyArray<readonly [string, string]>): Parametro {
  return enumerado(id, nome, padrao, opcoes);
}

export function simNao(id: string, nome: string, padrao: boolean): Parametro {
  return booleano(id, nome, padrao);
}

export function medida(id: string, nome: string, padrao: number, min: number, max: number, passo = 10): Parametro {
  return comprimento(id, nome, padrao, min, max, passo);
}

export function calc(id: string, nome: string, formula: string): Parametro {
  return derivado(id, nome, formula);
}

export function contar(id: string, nome: string, padrao: number, min: number, max: number): Parametro {
  return inteiro(id, nome, padrao, min, max);
}

export function alca(
  id: string,
  parametro: string,
  posicao: [string, string, string],
  eixo: Eixo,
  ganho: number,
  extras: { sentido?: 1 | -1; passo?: number; quando?: string } = {},
): AlcaFamilia {
  return { id, parametro, posicao, eixo, ganho, ...extras };
}

export interface MedidasEstofado {
  largura: string;
  profundidade: string;
  altura: string;
  fofo?: string;
  segmentos?: string;
  costura?: string;
  quadrado?: string;
  coroa?: string;
  travesseiro?: string;
  pano?: string;
  panoRaio?: string;
  cortina?: string;
  pregas?: string;
  semente?: string;
}

/** Corpo de estofado congelado, já com a receita de "Refazer estofado". */
export function estofado(
  id: string,
  nome: string,
  medidas: MedidasEstofado,
  iniciais: { larguraM: number; profundidadeM: number; alturaM: number; fofo: number; segmentos?: number; costura?: boolean; quadrado?: number; coroa?: number; travesseiro?: boolean; pano?: boolean; panoRaioM?: number; cortina?: boolean; pregas?: number; semente?: number },
  extra: Partial<Omit<Corpo, 'id' | 'nome' | 'forma'>> = {},
): Corpo {
  return corpoEstofado(id, nome, {
    largura: medidas.largura,
    profundidade: medidas.profundidade,
    altura: medidas.altura,
    fofo: medidas.fofo ?? 'fofo',
    ...(medidas.segmentos === undefined ? {} : { segmentos: medidas.segmentos }),
    ...(medidas.costura === undefined ? {} : { costura: medidas.costura }),
    ...(medidas.quadrado === undefined ? {} : { quadrado: medidas.quadrado }),
    ...(medidas.coroa === undefined ? {} : { coroa: medidas.coroa }),
    ...(medidas.travesseiro === undefined ? {} : { travesseiro: medidas.travesseiro }),
    ...(medidas.pano === undefined ? {} : { pano: medidas.pano }),
    ...(medidas.panoRaio === undefined ? {} : { panoRaio: medidas.panoRaio }),
    ...(medidas.cortina === undefined ? {} : { cortina: medidas.cortina }),
    ...(medidas.pregas === undefined ? {} : { pregas: medidas.pregas }),
    ...(medidas.semente === undefined ? {} : { semente: medidas.semente }),
  }, iniciais, extra);
}

/** Peça de chapa com acabamento escolhido pelo parâmetro `acab` (enum de materiais). */
export function comAcabamento(p: Peca, acab = 'acab'): Peca {
  return { ...p, material: acab };
}

/** Peça com a direção do veio vinda do parâmetro `veio` (enum a/b/livre), mantendo o literal como reserva. */
export function comVeio(p: Peca, parametro = 'veio'): Peca {
  return { ...p, veioParametro: parametro };
}

/** Marca a família para mostrar só os corpos no 3D; as peças ficam como estrutura de referência (corte, orçamento e caixa nominal). */
export function comCorposNo3d(f: Familia): Familia {
  return { ...f, corposSubstituemPecas3d: true };
}
