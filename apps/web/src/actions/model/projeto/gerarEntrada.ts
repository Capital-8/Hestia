/** Medidas mínimas que o programa pede, sem mobiliar as plantas. */

import { avaliarFormas } from './gerar.ts';
import { pedidoDe } from './gerarModelo.ts';
import type { Programa } from './tipos.ts';

/** Larguras e profundidades das plantas viáveis do programa (medidas mínimas). */
export function medidasPossiveis(p: Programa): { largura: number; profundidade: number }[] {
  return [...avaliarFormas(p, pedidoDe(p)).values()].map((s) => ({ largura: s.largura, profundidade: s.profundidade }));
}
