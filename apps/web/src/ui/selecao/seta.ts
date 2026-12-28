import type { Pt } from './projecao.ts';

/** Comprimento da seta na tela (px): o mesmo em qualquer zoom. */
export const COMPRIMENTO = 26;

/** Seta fina de ponta aberta, de `de` na direção unitária `u` da tela. */
export function seta(de: Pt, u: Pt): { d: string; ponta: Pt } {
  const ponta = { x: de.x + u.x * COMPRIMENTO, y: de.y + u.y * COMPRIMENTO };
  const asa = (lado: number): string => `${ponta.x - u.x * 7 + u.y * 5 * lado} ${ponta.y - u.y * 7 - u.x * 5 * lado}`;
  return { d: `M${de.x} ${de.y}L${ponta.x} ${ponta.y}M${asa(1)}L${ponta.x} ${ponta.y}L${asa(-1)}`, ponta };
}
