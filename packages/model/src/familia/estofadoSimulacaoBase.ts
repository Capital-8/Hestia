
/*
 * TRAVESSEIRO e COLCHA por simulação simples baseada em posições (PBD), poucos passos e determinística, com o
 * resultado CONGELADO em malha editável comum (fechada, sem NaN, mesma semente = mesma malha).
 *
 * Convenções: as opções entram em metros no espaço do objeto (a caixa de apoio é o próprio corpo, com origem no
 * canto inferior esquerdo); a saída tem vértices normalizados em [0, 1]³ pelas dimensões devolvidas pelas funções
 * `dimensoes...`. O colchão/assento é uma caixa simples; o travesseiro também pode usar uma caixa de apoio.
 */

export type SimulacaoEstofado = 'travesseiro' | 'colcha';

export const LIMITE_TRIANGULOS_SIMULACAO_PADRAO = 6000;
/** Margem horizontal da colcha além da caixa do colchão (mm), de cada lado. */
export const COLCHA_MARGEM_MM = 20;
export const COLCHA_MARGEM_M = COLCHA_MARGEM_MM / 1000;
export const COLCHA_ESPESSURA_M = 0.003;
export const COLCHA_DOBRA_M = 0.012;
/** Altura da malha da colcha acima da caixa do colchão (mm), sem e com a dobra da cabeceira. */
export const COLCHA_EXTRA_TOPO_MM = 6;
export const COLCHA_EXTRA_TOPO_DOBRA_MM = 18;
export const COLCHA_FOLGA_Z_M = 0.003;

export interface OpcoesTravesseiroSimulado {
  larguraM: number;
  profundidadeM: number;
  alturaM: number;
  /** Altura da costura/borda antes de estufar (ausente = fração da altura). */
  espessuraBordaM?: number;
  /** Pressão do enchimento (m): controla o quanto o topo estufa além da borda. */
  pressaoM?: number;
  /** Um ou dois vincos de amassado (1 ou 2; ausente = 1). */
  vincos?: number;
  semente?: number;
  limiteTriangulos?: number;
  passos?: number;
  /** Apoio: plano (padrão) ou caixa com a planta informada. */
  apoio?: 'plano' | 'caixa';
  apoioCaixaM?: { larguraM: number; profundidadeM: number };
}

export interface OpcoesColchaSimulada {
  /** Planta da caixa do colchão (m). */
  larguraM: number;
  profundidadeM: number;
  alturaColchaoM: number;
  /** Comprimento de tecido que cai nas laterais e no pé (m). */
  quedaM: number;
  /** Dobra virada sobre o topo junto à cabeceira. */
  dobraCabeca?: boolean;
  semente?: number;
  limiteTriangulos?: number;
  passos?: number;
  espessuraM?: number;
}

export const num = (v: number | undefined, reserva: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : reserva);
export const limitar = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
export const suave = (a: number, b: number, x: number): number => {
  const t = limitar((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Ruído pseudoaleatório determinístico (mesma semente = mesma sequência). */
export function criarRng(semente: number): () => number {
  let estado = (Math.floor(Number.isFinite(semente) ? semente : 0) >>> 0) ^ 0x9e3779b9;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const triangulosDaGrade = (nx: number, ny: number): number => 4 * nx * ny + 4 * (nx + ny);

export function escolherGrade(
  limite: number,
  minX: number,
  minY: number,
  alvoX: number,
  alvoY: number,
): [number, number] {
  const minimo = triangulosDaGrade(minX, minY);
  const L = Math.max(minimo, Math.floor(limite));
  if (triangulosDaGrade(alvoX, alvoY) <= L) return [alvoX, alvoY];
  let melhorNx = minX;
  let melhorNy = minY;
  let melhorPontos = -1;
  let melhorErro = Infinity;
  const maxX = Math.min(64, Math.max(alvoX, Math.floor(Math.sqrt(L)) + 2));
  for (let nx = minX; nx <= maxX; nx++) {
    const nyMax = Math.floor((L - 4 * nx) / (4 * (nx + 1)));
    if (nyMax < minY) continue;
    const ny = Math.min(nyMax, 64);
    const pontos = nx * ny;
    const erro = Math.abs(nx / alvoX - ny / alvoY);
    if (pontos > melhorPontos || (pontos === melhorPontos && erro < melhorErro)) {
      melhorPontos = pontos;
      melhorErro = erro;
      melhorNx = nx;
      melhorNy = ny;
    }
  }
  return [melhorNx, melhorNy];
}
