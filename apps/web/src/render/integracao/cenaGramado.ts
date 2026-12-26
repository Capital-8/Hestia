/** Gramado 3D na cena do projeto: os materiais de grama saem com os parâmetros que ligam os tufos no motor. */
import { materialDeGrama, type Project } from '@hestia/model';
import type { SceneSnapshot } from '@hestia/plugin-api';
import { PARAMS_GRAMADO, paramsDeVento } from '@hestia/render';

type Overrides = SceneSnapshot['overrides'];

/** `id` da cena pode ser variante (`<id>~<chave>`); o componente do programa `comp_grama` não vive no projeto. */
function ehGrama(p: Project, idNaCena: string): boolean {
  const id = idNaCena.split('~')[0]!;
  const m = p.materials[id];
  return m ? materialDeGrama(m) : id === 'comp_grama' || id === 'mat_grama';
}

/**
 * `overrides` da cena mais os de gramado. O que o material já traz vence (só entram chaves que faltam) e, havendo grama,
 * o vento do projeto vale para ela mesmo sem nenhuma planta. Sem material de grama devolve o mesmo objeto.
 */
export function comGramado(p: Project, materiais: readonly { id: string }[], overrides: Overrides): Overrides {
  const deGrama = materiais.filter((m) => ehGrama(p, m.id));
  if (deGrama.length === 0) return overrides;
  const out: Record<string, unknown> = { ...overrides };
  for (const { id } of deGrama) {
    const atual = (out[id] ?? {}) as { params?: Record<string, unknown> };
    out[id] = { ...atual, params: { ...PARAMS_GRAMADO, ...atual.params } };
  }
  out['__hestia_wind'] ??= { params: paramsDeVento(p) };
  return out as Overrides;
}
