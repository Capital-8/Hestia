import type { Ponto3 } from '@hestia/model';

/*
 * Apoio puro do editor do caminho da varredura NA TELA: projeta os pontos (X, Y em mm) num quadro SVG e converte o
 * arrasto do ponteiro em deslocamento de fórmula. Nada de React aqui; o componente só desenha e chama o modelo.
 */

export interface CaixaCaminhoTela {
  /** Largura e altura do `viewBox` do SVG (unidades de tela). */
  largura: number;
  altura: number;
  /** Margem em unidades de tela (padrão 14). */
  margem?: number;
}

export interface PontoCaminhoTela {
  indice: number;
  /** Coordenadas no `viewBox` (y para baixo). */
  x: number;
  y: number;
}

export interface ProjecaoCaminhoTela {
  pontos: PontoCaminhoTela[];
  /** Unidades de tela por mm (a mesma escala nos dois eixos). */
  escala: number;
}

/** Trio de coordenadas em mm (o mesmo formato do caminho resolvido, sem as fórmulas). */
export type Ponto3Numerico = readonly [number, number, number];

/** Projeta os pontos do caminho (mm, quadro do corpo) num quadro SVG; o eixo Y do mundo sobe, o da tela desce. */
export function projetarCaminhoTela(pontos: readonly Ponto3Numerico[], caixa: CaixaCaminhoTela): ProjecaoCaminhoTela {
  const margem = caixa.margem ?? 14;
  if (pontos.length === 0) return { pontos: [], escala: 1 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pontos) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const utilL = Math.max(1, caixa.largura - 2 * margem);
  const utilA = Math.max(1, caixa.altura - 2 * margem);
  const escala = Math.min(utilL / (spanX > 0 ? spanX : 1), utilA / (spanY > 0 ? spanY : 1));
  const sobraX = (utilL - spanX * escala) / 2;
  const sobraY = (utilA - spanY * escala) / 2;
  return {
    escala,
    pontos: pontos.map(([x, y], indice) => ({
      indice,
      x: margem + sobraX + (x - minX) * escala,
      y: caixa.altura - margem - sobraY - (y - minY) * escala,
    })),
  };
}

/** Fórmula com um deslocamento somado: `(L / 2) + 20`; deslocamento 0 devolve a fórmula como está. */
export function deslocarFormula(atual: string, deltaMm: number): string {
  const arred = Math.round(deltaMm * 1000) / 1000;
  if (arred === 0) return atual;
  const sinal = arred > 0 ? '+' : '-';
  return `(${atual}) ${sinal} ${Math.abs(arred)}`;
}

/** Ponto do caminho deslocado em X e Y (mm), preservando Z e as fórmulas existentes. */
export function arrastarPontoCaminho(ponto: Ponto3, deltaXmm: number, deltaYmm: number): Ponto3 {
  return [deslocarFormula(ponto[0], deltaXmm), deslocarFormula(ponto[1], deltaYmm), ponto[2]];
}
