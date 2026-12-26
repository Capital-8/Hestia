/**
 * Os `overrides` de uma cena não viajam no delta e o snapshot não troca o que o motor já guarda: o que mudou entre duas
 * cenas publicadas (gramado de um material pintado depois, vento) vai por `overrides.set`/`overrides.clear`.
 */
import type { SceneSnapshot } from '@hestia/plugin-api';

export function mensagensDeOverrides(anterior: SceneSnapshot, cena: SceneSnapshot): Record<string, unknown>[] {
  const antes = anterior.overrides as Record<string, unknown>;
  const depois = cena.overrides as Record<string, unknown>;
  const out: Record<string, unknown>[] = [];
  for (const [materialId, override] of Object.entries(depois)) {
    if (JSON.stringify(antes[materialId]) !== JSON.stringify(override)) out.push({ t: 'overrides.set', materialId, override });
  }
  for (const materialId of Object.keys(antes)) {
    if (!(materialId in depois)) out.push({ t: 'overrides.clear', materialId });
  }
  return out;
}
