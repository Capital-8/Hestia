import type { RetanguloQuadro } from './quadroGeometria.ts';

/*
 * Tipos públicos e internos do roteador físico da fiação do quadro (ficha elet-quadro-fiacao): contratos de entrada,
 * rota, canal, aviso e cruzamento. Medidas em milímetros; valores típicos de mercado (conferir).
 */

export interface RetanguloObstaculoFiacao {
  x: number;
  z: number;
  largura: number;
  altura: number;
  tipo?: 'modulo' | 'barramento' | 'trilho' | string;
}

export interface PontoRoteavelFiacao {
  id: string;
  posicao: [number, number, number];
  fuga: { dx: number; dz: number };
}

export interface FioRoteavelFiacao {
  id: string;
  de: string;
  para: string;
  diametroMm: number;
  grupo?: string;
  /** Função elétrica do fio (faseR, faseS, faseT, neutro, terra, comando, sinal); usada para separar pistas por função. */
  funcao?: string;
  ordem?: number;
  canal?: string;
}

export interface FileiraParaRotuloFiacao {
  indice: number;
  zMin: number;
  zMax: number;
}

export interface OpcoesRoteamentoFiacao {
  L: number;
  A: number;
  P?: number;
  obstaculos: readonly (RetanguloObstaculoFiacao | RetanguloQuadro)[];
  pontos: ReadonlyMap<string, PontoRoteavelFiacao> | Record<string, PontoRoteavelFiacao>;
  fios: readonly FioRoteavelFiacao[];
  margemObstaculoMm?: number;
  margemBordaMm?: number;
  folgaMm?: number;
  fatorRaioCurva?: number;
  fileiras?: readonly FileiraParaRotuloFiacao[];
  yFioMm?: number;
}

export interface SegmentoRotaFiacao {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface CruzamentoFiacao {
  fioA: string;
  fioB: string;
  x: number;
  z: number;
}

export interface AvisoRoteamentoFiacao {
  codigo: string;
  severidade: 'erro' | 'aviso';
  mensagem: string;
  fioId?: string;
  canalId?: string;
  canalRotulo?: string;
  precisaMm?: number;
  hojeMm?: number;
  sugestao?: string;
}

export interface RotaFioFisico {
  fioId: string;
  de: string;
  para: string;
  pontos: Array<[number, number, number]>;
  pontos2d: Array<[number, number]>;
  raios: number[];
  comprimentoMm: number;
  diametroMm: number;
  raioMinimoMm: number;
  camada: number;
  deslocamentoCamadaMm: number;
  canais: string[];
  excedeCanal: boolean;
  semRota: boolean;
  cruzamentos: number;
  trechos: SegmentoRotaFiacao[];
}

export interface CanalRoteamentoFiacao {
  id: string;
  eixo: 'h' | 'v';
  rotulo: string;
  min: number;
  max: number;
  largura: number;
  centro: number;
  fios: string[];
  precisaMm: number;
  excede: boolean;
}

export interface ResultadoRoteamentoFiacao {
  rotas: Map<string, RotaFioFisico>;
  lista: RotaFioFisico[];
  avisos: AvisoRoteamentoFiacao[];
  cruzamentos: CruzamentoFiacao[];
  canais: CanalRoteamentoFiacao[];
}

export type { RetanguloQuadro };

export interface RetExp {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  tipo: string;
}

export interface CanalBase {
  id: string;
  eixo: 'h' | 'v';
  rotulo: string;
  min: number;
  max: number;
  centro: number;
  fios: string[];
  precisa: number;
  excede: boolean;
}

export interface LimitesBuscaFiacao {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export interface ConexaoPonta {
  eixo: 'h' | 'v';
  trackId: number;
  stubMm: number;
  /** Penalidade de custo quando a conexão não sai pelo sentido preferido do borne (curva/desvio). */
  custoDirecao?: number;
  entryX: number;
  entryZ: number;
  /** Nós da grade alcançáveis andando na pista a partir do ponto de entrada (custo = distância). */
  nos: Array<{ id: number; custo: number }>;
  intervalo: number;
}

export const r3 = (v: number): number => Math.round(v * 1000) / 1000;
