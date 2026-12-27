/** Passagem de pixel para mm num plano declarado, e os dois eixos que o plano deixa livres (a convenção das formas). */

import type { V2, V3 } from './linear.ts';
import type { Plano } from './sessao.ts';
import type { Vista } from './vista.ts';

export const EIXOS_DO_PLANO: Record<Plano['eixo'], [number, number, number]> = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] };

/** Ponto do plano (dois eixos livres) em 3D. */
export function noEspaco(p: readonly number[], plano: Plano): V3 {
  const [a, b, fixo] = EIXOS_DO_PLANO[plano.eixo];
  const q: V3 = [0, 0, 0];
  q[a] = p[0]!;
  q[b] = p[1]!;
  q[fixo] = plano.valor;
  return q;
}

export function doEspaco(q: V3, eixo: Plano['eixo']): V2 {
  const [a, b] = EIXOS_DO_PLANO[eixo];
  return [q[a]!, q[b]!];
}

/** Onde o raio do pixel fura o plano; `null` se o plano é visto quase de perfil ou fica atrás. */
export function pixelNoPlano(vista: Vista, px: V2, plano: Plano): V3 | null {
  const { origem, direcao } = vista.raio(px);
  const fixo = EIXOS_DO_PLANO[plano.eixo][2];
  if (Math.abs(direcao[fixo]!) < 0.08) return null;
  const t = (plano.valor - origem[fixo]!) / direcao[fixo]!;
  return t <= 0 ? null : [origem[0] + direcao[0] * t, origem[1] + direcao[1] * t, origem[2] + direcao[2] * t];
}
