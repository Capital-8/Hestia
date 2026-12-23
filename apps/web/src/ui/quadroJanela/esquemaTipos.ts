/*
 * Desenho da janela de montagem do quadro: uma vista de frente sem escala, que cresce com a quantidade de fios para
 * cada caminho ficar visível. Coordenadas em unidades do desenho; medidas reais, 3D e materiais não usam isto.
 */

export type FaceTerminal = 'cima' | 'baixo';
export type PapelFio = 'fase' | 'neutro' | 'terra';

export interface TerminalEsquema {
  /** Id do ponto de ligação do modelo. */
  id: string;
  x: number;
  y: number;
  /** Para onde o fio sai do terminal. */
  face: FaceTerminal;
  /** Canaleta horizontal em que o fio deste terminal entra. */
  canal: number;
  papel: PapelFio;
  funcao: string;
  rotulo: string;
  nome: string;
  categoria: string;
  moduloId?: string;
  barramentoId?: string;
  circuitoId?: string;
}

export interface ModuloEsquema {
  id: string;
  tipo: string;
  x: number;
  y: number;
  w: number;
  h: number;
  trilho: number;
  slot: number;
  polos: number;
  foraDoTrilho: boolean;
}

export interface TrilhoEsquema { numero: number; x: number; y: number; w: number; h: number; comprimento: number }
export interface BarraEsquema { id: string; funcao: string; rotulo: string; x: number; y: number; w: number; h: number; dedicadaDr?: string }
export interface SaidaEsquema { moduloId: string; circuitoId: string; x: number; y: number; w: number; h: number; eletroduto: string | null }
export interface ChegadaEsquema { x: number; y: number; w: number; h: number; lado: 'cima' | 'baixo' | 'esquerda' | 'direita' }

export interface FioEsquema {
  id: string;
  de: string;
  para: string;
  tipo: PapelFio;
  funcao: string;
  secaoMm2: number;
  d: string;
  pontos: ReadonlyArray<readonly [number, number]>;
}

export interface Esquema {
  largura: number;
  altura: number;
  modulos: ModuloEsquema[];
  trilhos: TrilhoEsquema[];
  barras: BarraEsquema[];
  saidas: SaidaEsquema[];
  chegada: ChegadaEsquema;
  terminais: ReadonlyMap<string, TerminalEsquema>;
  fios: FioEsquema[];
  /** Ligações do quadro cujo ponto não aparece neste desenho. */
  fiosForaDaVista: string[];
}

export const LARGURA_POSICAO = 46;
export const ALTURA_MODULO = 116;
