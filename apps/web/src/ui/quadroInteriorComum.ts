import { isComponent, type Component, type Id, type ProjectStore } from '@hestia/model';

export type ResultadoAcaoInterior<T = undefined> = { ok: true; valor: T } | { ok: false; erro: string; codigo?: string };

export function falha(codigo: string | undefined, erro: string): ResultadoAcaoInterior<never> {
  return { ok: false, erro, ...(codigo ? { codigo } : {}) };
}

export function quadroDe(store: ProjectStore, quadroId: Id): Component {
  const e = store.project.elements[quadroId];
  if (!isComponent(e)) throw new Error(`Quadro inexistente: ${quadroId}`);
  return e;
}

export function executar<T>(fn: () => T): ResultadoAcaoInterior<T> {
  try {
    return { ok: true, valor: fn() };
  } catch (e) {
    return falha(undefined, e instanceof Error ? e.message : String(e));
  }
}
