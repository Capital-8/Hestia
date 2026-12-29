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
  /** Polo de fase que não chega ao quadro. */
  semUso?: boolean;
  /** Tem pelo menos um fio. */
  ligado?: boolean;
  /** Com o fio da saída recolhido: onde a outra ponta está ("N12", "T7") e qual ligação é. */
  etiqueta?: string;
  fioRecolhido?: string;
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
export interface BarraEsquema { id: string; funcao: string; rotulo: string; x: number; y: number; w: number; h: number; dedicadaDr?: string; indice?: number }

/** Barramento pente de um trecho: uma barra só, com um dente em cada disjuntor e um fio de alimentação. */
export interface PenteEsquema {
  id: string;
  funcao: string;
  y: number;
  x0: number;
  x1: number;
  dentes: Array<{ x: number; y: number; pontoId: string; ligacaoId: string; alimentador: boolean }>;
}
export interface SaidaEsquema { moduloId: string; circuitoId: string; x: number; y: number; w: number; h: number; eletroduto: string | null }
export interface ChegadaEsquema { x: number; y: number; w: number; h: number; lado: 'cima' | 'baixo' | 'esquerda' | 'direita' }

export interface FioEsquema {
  id: string;
  de: string;
  para: string;
  tipo: PapelFio;
  funcao: string;
  secaoMm2: number;
  /** Número da anilha (o mesmo da lista de fios); dente de pente não tem. */
  numero?: number;
  d: string;
  pontos: ReadonlyArray<readonly [number, number]>;
  /** Não desenhado na camada de base: é dente de pente ou fio de saída recolhido. Aparece ao ser destacado. */
  oculto?: 'pente' | 'recolhido';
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
  pentes: PenteEsquema[];
  /** Há circuitos o bastante para valer recolher os fios das saídas; `recolhido` diz se estão. */
  podeRecolher: boolean;
  recolhido: boolean;
  /** Ligações do quadro cujo ponto não aparece neste desenho. */
  fiosForaDaVista: string[];
}

export const LARGURA_POSICAO = 52;
export const ALTURA_MODULO = 146;
