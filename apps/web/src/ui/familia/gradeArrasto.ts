/*
 * Ajuda pura do editor de grade FFD na tela (0.2.9): pontos da camada, índice do ponto e o delta de arrasto em mm. O
 * componente `FamiliaGradeTela` só desenha e chama de volta; a regra fica aqui e é testável sem navegador.
 */

export type PlanoGrade = 'xy' | 'xz' | 'yz';

export interface PontoTela {
  /** Índice do ponto na grade completa (x mais rápido). */
  indice: number;
  /** Coluna e linha dentro da camada (0..divisões−1). */
  i: number;
  j: number;
}

/** Eixos de tela de cada plano (coluna, linha). */
export function eixosDoPlano(plano: PlanoGrade): [0 | 1 | 2, 0 | 1 | 2] {
  if (plano === 'xy') return [0, 1];
  if (plano === 'xz') return [0, 2];
  return [1, 2];
}

/** Os `divisoes[0] × divisoes[1]` pontos da camada `k` (1 = primeiro índice de camada). */
export function pontosDaCamada(divisoes: readonly [number, number, number], camada: number): PontoTela[] {
  const [dx, dy] = divisoes;
  const k = Math.max(0, Math.min(divisoes[2] - 1, Math.trunc(camada)));
  const out: PontoTela[] = [];
  for (let j = 0; j < dy; j++) {
    for (let i = 0; i < dx; i++) out.push({ indice: i + dx * (j + dy * k), i, j });
  }
  return out;
}

/** Posição normalizada (0..1) do ponto `i,j` dentro da camada. */
export function posicaoNormalizada(ponto: PontoTela, divisoes: readonly [number, number, number]): [number, number] {
  const [dx, dy] = divisoes;
  return [dx <= 1 ? 0 : ponto.i / (dx - 1), dy <= 1 ? 0 : ponto.j / (dy - 1)];
}

/** Ponto mais próximo de `(x, y)` em pixels, dentro de `raio`; `null` se nenhum. */
export function pontoMaisProximo(x: number, y: number, pontos: readonly { ponto: PontoTela; x: number; y: number }[], raio: number): PontoTela | null {
  let melhor: PontoTela | null = null;
  let dist = raio;
  for (const p of pontos) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= dist) {
      dist = d;
      melhor = p.ponto;
    }
  }
  return melhor;
}

/**
 * Delta de arrasto (mm) nos três eixos da família: os dois eixos do plano recebem `dx`/`dy` em pixels × escala; o eixo
 * perpendicular fica 0. A tela cresce para a direita e para BAIXO; o eixo vertical da família cresce para cima.
 */
export function deltaDoArrasto(plano: PlanoGrade, dxPx: number, dyPx: number, escalaMmPorPx: number): [number, number, number] {
  const [coluna, linha] = eixosDoPlano(plano);
  const delta: [number, number, number] = [0, 0, 0];
  delta[coluna] = Math.round(dxPx * escalaMmPorPx * 1000) / 1000;
  delta[linha] = Math.round(-dyPx * escalaMmPorPx * 1000) / 1000;
  return delta;
}

/** Aplica um delta a um deslocamento existente em mm, sem tocar no eixo perpendicular. */
export function somarDeltaAoPonto(atual: readonly [number, number, number], delta: readonly [number, number, number]): [number, number, number] {
  return [
    Math.round((atual[0] + delta[0]) * 1000) / 1000,
    Math.round((atual[1] + delta[1]) * 1000) / 1000,
    Math.round((atual[2] + delta[2]) * 1000) / 1000,
  ];
}

/** Centro (px) de um ponto na tela: `tamanho` px úteis, margem `margem`. */
export function posicaoNaTela(ponto: PontoTela, divisoes: readonly [number, number, number], tamanho: number, margem: number): [number, number] {
  const [u, v] = posicaoNormalizada(ponto, divisoes);
  return [margem + u * tamanho, margem + v * tamanho];
}
