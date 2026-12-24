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
  /** Só nas barras: identificação e profundidade da face da frente (os condutores alheios passam à frente dela). */
  id?: string;
  yFrente?: number;
  /** Barra de distribuição montada no vão entre as fileiras. */
  noVao?: boolean;
}

export interface PontoRoteavelFiacao {
  id: string;
  posicao: [number, number, number];
  fuga: { dx: number; dz: number };
  /** Quanto o condutor pode entrar fora do centro do terminal (mm); ausente = meio polo de módulo. */
  meiaJanela?: number;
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
  /** Fios do mesmo tronco (pente) saem juntos do terminal de origem e dividem o caminho. */
  tronco?: string;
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
  /** Menor comprimento possível saindo reto dos dois bornes e contornando os módulos (mm). */
  diretoMm?: number;
  diametroMm: number;
  /** Espessura desenhada de cada trecho de `pontos` e de `pontos2d`; `diametroMm` é a menor. */
  espessuras?: number[];
  espessuras2d?: number[];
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

export const r3 = (v: number): number => Math.round(v * 1000) / 1000;
