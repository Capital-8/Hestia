import type { Malha } from './malha.ts';
import type { PlanoDeCorte, MatrizColuna } from './corposCorteLacos.ts';

/*
 * Faixa de distâncias da malha de um corpo a um plano, independente da posição da instância, com cache: permite decidir o
 * corte e a projeção de `cortarCorpos.ts` sem montar triângulo por triângulo.
 */

/**
 * O que a malha local de um corpo tem de INDEPENDENTE da posição da instância, para uma direção de plano: `vmin`/`vmax` (distância
 * assinada dos vértices ao plano, sem a translação) e `cmin`/`cmax` (o mesmo para o centro de cada triângulo). Com a translação da
 * instância (um escalar, `deslocamento`) dá para decidir, sem montar um triângulo, se o plano atravessa o corpo e se todos os triângulos
 * caem numa faixa atrás do plano. `contornos0` é a silhueta projetada SEM translação (calculada sob demanda e só quando todos os triângulos
 * entram na faixa): a silhueta de um corpo inteiro só se desloca com a instância, então tubos iguais com a mesma orientação dividem uma
 * única união de triângulos (antes, uma união por instância: minutos num prédio com centenas de tubos e tês de 8 mil triângulos).
 */
export interface FaixaDaMalha {
  vmin: number;
  vmax: number;
  cmin: number;
  cmax: number;
  contornos0?: number[][];
  /** Corpo que o plano atravessa a faixa (parte dos triângulos dentro): silhueta sem translação e distância mínima, por deslocamento (1e-7). */
  parcial?: Map<number, { contornos0: number[][]; distMin: number }>;
}

const FAIXAS = new WeakMap<Malha, Map<string, FaixaDaMalha>>();

const arred9 = (v: number): number => Math.round(v * 1e9) / 1e9;

/** Parte linear da matriz (as três colunas) e a normal unitária, como chave do cache da faixa. */
function chaveDaFaixa(m: MatrizColuna, n: readonly number[]): string {
  return [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => arred9(m[i] ?? 0)).join(',') + '|' + n.map(arred9).join(',');
}

export function faixaDaMalha(malha: Malha, m: MatrizColuna, n: readonly number[]): FaixaDaMalha {
  const chave = chaveDaFaixa(m, n);
  let porChave = FAIXAS.get(malha);
  if (!porChave) { porChave = new Map(); FAIXAS.set(malha, porChave); }
  const guardada = porChave.get(chave);
  if (guardada) return guardada;
  const g = (i: number): number => m[i] ?? 0;
  // v·(Lᵀ n): distância ao plano sem a translação.
  const nl0 = g(0) * n[0]! + g(1) * n[1]! + g(2) * n[2]!;
  const nl1 = g(4) * n[0]! + g(5) * n[1]! + g(6) * n[2]!;
  const nl2 = g(8) * n[0]! + g(9) * n[1]! + g(10) * n[2]!;
  const pos = malha.positions;
  const proj = (i: number): number => (pos[i * 3] ?? 0) * nl0 + (pos[i * 3 + 1] ?? 0) * nl1 + (pos[i * 3 + 2] ?? 0) * nl2;
  let vmin = Infinity, vmax = -Infinity, cmin = Infinity, cmax = -Infinity;
  for (let t = 0; t * 3 + 2 < malha.indices.length; t++) {
    const a = proj(malha.indices[t * 3] ?? 0), b = proj(malha.indices[t * 3 + 1] ?? 0), c = proj(malha.indices[t * 3 + 2] ?? 0);
    vmin = Math.min(vmin, a, b, c); vmax = Math.max(vmax, a, b, c);
    const cm = (a + b + c) / 3;
    cmin = Math.min(cmin, cm); cmax = Math.max(cmax, cm);
  }
  const f: FaixaDaMalha = { vmin, vmax, cmin, cmax };
  porChave.set(chave, f);
  return f;
}

/** Deslocamento do plano até a origem da instância: distância assinada da translação da matriz ao plano. */
export const deslocamentoAoPlano = (m: MatrizColuna, plano: PlanoDeCorte, n: readonly number[]): number =>
  ((m[12] ?? 0) - plano.origem[0]) * n[0]! + ((m[13] ?? 0) - plano.origem[1]) * n[1]! + ((m[14] ?? 0) - plano.origem[2]) * n[2]!;

/** Folga numérica das decisões por faixa: só decide pela faixa quando a margem é segura; o resto cai no cálculo triângulo a triângulo. */
export const MARGEM_FAIXA = 1e-9;
