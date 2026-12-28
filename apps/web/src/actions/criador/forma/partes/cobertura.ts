/**
 * O que as fotos decidem: de uma vista só não sai a medida na direção em que ela olha. Uma medida vale se alguma foto
 * olha a peça de bem de lado para essa direção, ou se duas a veem com ângulo suficiente entre si (o outro lado do móvel
 * conta espelhado). O que não se decide é dito, em vez de chutado.
 */

import type { V3 } from '../linear.ts';
import type { VistaPronta } from './conferirPartes.ts';

/** Entre duas vistas, para a profundidade de uma valer pela outra. */
const ENTRE = 40;
/** Olhando quase ao longo de um eixo (menos que isto, em graus), a vista não mede nesse eixo. */
export const RASANTE_DO_EIXO = 40;

/** Nome sem a indicação de lado: "lanterna esquerda" e "lanterna" são a mesma peça. */
export const nomeBase = (nome: string): string => nome.replace(/\s+(esquerd[ao]|direit[ao]|do lado|de fora|do outro lado)$/i, '').trim();

/** A vista mede neste eixo (0 = largura, 1 = profundidade)? */
export const medeNoEixo = (olho: V3, eixo: number): boolean => Math.abs(olho[eixo]!) / (Math.hypot(...olho) || 1) <= Math.cos((RASANTE_DO_EIXO * Math.PI) / 180);

/** Avisos das partes cuja largura (x) as fotos não decidem. `centro`: o meio do móvel, em mm. */
export function faltamVistas(vistas: readonly VistaPronta[]): string[] {
  const olhares = new Map<string, V3[]>();
  for (const v of vistas) {
    if (v.foto.achada.residuo > 0.03) continue;
    const d = v.foto.vista.paraOlho(v.centro);
    const n = Math.hypot(...d) || 1;
    // Com a simetria, olhar de um lado vale como olhar do outro.
    const u: V3 = [Math.abs(d[0] / n), d[1] / n, d[2] / n];
    for (const p of v.partes) if (!p.marca.cortada && !v.fora.has(p.marca.nome)) olhares.set(nomeBase(p.marca.nome), [...(olhares.get(nomeBase(p.marca.nome)) ?? []), u]);
  }
  const sem = [...olhares].filter(([, l]) => {
    if (l.some((u) => medeNoEixo(u, 0))) return false;
    return !l.some((a) => l.some((b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < Math.cos((ENTRE * Math.PI) / 180)));
  });
  return sem.length ? [`largura de ${sem.map(([n]) => `"${n}"`).join(', ')} não se decide com estas fotos: falta uma vista de frente, de trás ou de cima que mostre essas peças. Por ora só altura e comprimento valem; não chute a largura.`] : [];
}
