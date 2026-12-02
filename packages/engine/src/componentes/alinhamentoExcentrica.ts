/*
 * Alinhamento da redução EXCÊNTRICA (ficha B6b, decisão do dono em 2026-11-26). Folha pura, sem imports do motor.
 *
 * A redução excêntrica do catálogo (Krona esgoto) tem as duas bocas com eixos distintos: o eixo da boca MENOR fica deslocado de
 * `Dx = (De - Db) / 2` (lido da própria família: posição da ligação menor, nada vem de constante nem de norma) em relação ao eixo da boca
 * MAIOR. O catálogo desenha o lado do deslocamento (+X local da família) como a geratriz COMUM das duas bocas (a tangente que não muda).
 *
 * CONVENÇÃO DE SINAL (fica aqui por escrito):
 *  - 'fundo' (padrão no esgoto): a geratriz comum fica EMBAIXO (o fundo do tubo, por onde corre o líquido, não degrau). Como a boca menor
 *    tem raio menor, o EIXO do tubo MENOR fica `Dx` ABAIXO do eixo do maior (o centro do círculo menor desce quando o fundo é comum).
 *  - 'topo': a geratriz comum fica EM CIMA; o eixo do tubo MENOR fica `Dx` ACIMA do eixo do maior.
 *  - O deslocamento é o mesmo se o trecho menor está a montante ou a jusante: depende só de qual lado é o menor.
 *  - Horizontal: o deslocamento é vertical (em z). Inclinado ou vertical: o deslocamento é perpendicular ao eixo, no plano VERTICAL que
 *    contém a direção do tubo, e 'fundo' é o lado de BAIXO da seção. Tubo exatamente vertical não tem lado de baixo: vale o eixo X do
 *    mundo ('fundo' = +X, 'topo' = -X), por convenção, só para a posição ser determinística.
 *  - Vale só com os dois trechos colineares (a redução tem as bocas opostas); fora disso a redução não é excêntrica.
 */

export type AlinhamentoExcentrica = 'fundo' | 'topo';

/** Alinhamento de quando o tipo de tubulação não declara. */
export const ALINHAMENTO_PADRAO: AlinhamentoExcentrica = 'fundo';

type Fonte = (familiaDaReducao: string) => AlinhamentoExcentrica | undefined;

let fonte: Fonte | null = null;

/** `tiposTubulacao.ts` registra aqui a leitura do campo editável do tipo (única fonte do valor; o motor só consulta). */
export function registrarFonteDeAlinhamento(f: Fonte): void {
  fonte = f;
}

/** Alinhamento do tipo de tubulação que usa a redução `familiaDaReducao`; o padrão se nenhum tipo o declara. */
export function alinhamentoDaReducao(familiaDaReducao: string): AlinhamentoExcentrica {
  return fonte?.(familiaDaReducao) ?? ALINHAMENTO_PADRAO;
}

type V3 = readonly [number, number, number];

/**
 * Direção unitária (mundo) para onde o eixo do tubo MENOR se desloca em relação ao do maior, para o eixo comum `u` (unitário) do nó.
 * Perpendicular a `u`; ver a convenção no cabeçalho.
 */
export function direcaoDoDeslocamento(u: V3, alinhamento: AlinhamentoExcentrica): [number, number, number] {
  const k = u[2];
  let p: [number, number, number] = [-k * u[0], -k * u[1], 1 - k * u[2]];
  const n = Math.hypot(p[0], p[1], p[2]);
  // Vertical (ou quase): sem lado de baixo; o eixo X do mundo, tirada a componente ao longo de `u`.
  if (n < 1e-3) {
    const c = u[0];
    p = [-(1 - c * u[0]), c * u[1], c * u[2]]; // sinal já invertido: 'fundo' (sinal -1) cai em +X
  }
  const m = Math.hypot(p[0], p[1], p[2]) || 1;
  const sinal = alinhamento === 'fundo' ? -1 : 1;
  return [(sinal * p[0]) / m, (sinal * p[1]) / m, (sinal * p[2]) / m];
}
