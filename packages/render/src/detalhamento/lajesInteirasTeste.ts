/**
 * Apoio de teste: o modelo de exemplo com as lajes inteiras, como antes da divisão pelas vigas. Junta os painéis de cada
 * lançamento no contorno e nos vãos originais (LJ1 = pavimento superior, LJ2 = sacada, LJ3 = cobertura, LJ4 = cobertura
 * do estar, LJ5 = passeio de acesso), para as conferências de barra longa, emenda e corte continuarem sobre o mesmo caso.
 */
import type { Element, Project, Slab } from '@hestia/model';

export function comLajesInteiras(project: Project): Project {
  const grupos = new Map<string, Slab[]>();
  const elements: Record<string, Element> = {};
  for (const [id, e] of Object.entries(project.elements) as Array<[string, Element]>) {
    if (e.kind === 'slab' && e.grupoLancamento) grupos.set(e.grupoLancamento, [...(grupos.get(e.grupoLancamento) ?? []), e]);
    else elements[id] = e;
  }
  const emOrdem = [...grupos].map(([grupo, paineis]) => ({ grupo, base: paineis.sort((a, b) => a.order - b.order)[0]! })).sort((a, b) => a.base.order - b.base.order);
  emOrdem.forEach(({ grupo, base }, i) => {
    const { grupoContorno, grupoFuros, grupoLancamento: _g, apoiosBorda: _a, balanco: _b, ...resto } = base;
    const id = grupo.replace(/^gl_/, '');
    elements[id] = { ...resto, id, boundary: grupoContorno!, holes: grupoFuros ?? [], mark: '', marca: `LJ${i + 1}` };
  });
  return { ...project, elements };
}
