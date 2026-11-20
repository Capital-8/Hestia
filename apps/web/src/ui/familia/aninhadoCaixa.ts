import type { PecaResolvida } from '@hestia/engine';
import type { CaixaMm } from '@hestia/model';

/** Metros → mm com tolerância de 1 µm (apaga o ruído de ponto flutuante) e sem `-0`. */
const mm = (m: number): number => {
  const v = Math.round(m * 1e6) / 1e3;
  return v === 0 ? 0 : v;
};

/**
 * Caixa envolvente, em mm, de todas as peças do aninhado `aninhadoId` (instâncias de `repetir` incluídas: o conjunto
 * se move junto). Ignora peças `vazio`. Sem peças → null. A origem e a extensão já trazem rotação e posição do pai.
 */
export function caixaMmDoAninhado(pecas: readonly PecaResolvida[], aninhadoId: string): CaixaMm | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let achou = false;
  for (const p of pecas) {
    if (p.deAninhado !== aninhadoId || p.vazio) continue;
    achou = true;
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, mm(p.origem[i]!));
      max[i] = Math.max(max[i]!, mm(p.origem[i]! + p.extensao[i]!));
    }
  }
  return achou ? { id: aninhadoId, min, max } : null;
}
