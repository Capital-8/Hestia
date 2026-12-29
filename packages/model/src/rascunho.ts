import type { Element, Id, Project } from './types.ts';

/*
 * Cópia mutável mínima de um projeto para ensaios descartáveis: os comandos de traçado só alteram instâncias, famílias de
 * componente (mapa raso: as famílias são imutáveis), ligações e sistemas. Copiar só o que pode mudar evita clonar os
 * catálogos padrão do projeto e evita que um projeto imutável seja alterado ou congelado pelo ensaio.
 */

export function copiarElementoParaRascunho(e: Element): Element {
  const c = { ...e } as Element & {
    ligacoes?: Record<string, { componenteId: Id; ligacaoId: string; sistemaId?: Id }>;
    values?: Record<string, unknown>;
    hospedeiro?: object;
  };
  if (c.ligacoes) {
    const ligacoes: Record<string, { componenteId: Id; ligacaoId: string; sistemaId?: Id }> = {};
    for (const [id, l] of Object.entries(c.ligacoes)) ligacoes[id] = { ...l };
    c.ligacoes = ligacoes;
  }
  if (c.values) c.values = { ...c.values };
  if (c.hospedeiro) c.hospedeiro = { ...c.hospedeiro };
  return c;
}

/** Cópia mutável do projeto (elementos, ligações, valores e mapas que comandos de instância/trecho podem alterar). */
export function copiarProjetoParaRascunho(p: Project): Project {
  const elements: Record<Id, Element> = {};
  for (const [id, e] of Object.entries(p.elements)) elements[id] = copiarElementoParaRascunho(e);
  const r: Project = {
    ...p,
    elements,
    ...(p.componentFamilies ? { componentFamilies: { ...p.componentFamilies } } : {}),
    ...(p.sistemasMep ? { sistemasMep: structuredClone(p.sistemasMep) } : {}),
    ...(p.componentGroups ? { componentGroups: structuredClone(p.componentGroups) } : {}),
    ...(p.levels ? { levels: p.levels.map((l) => ({ ...l, ...(l.tags ? { tags: l.tags.map((t) => ({ ...t })) } : {}) })) } : {}),
    ...(p.areaPlans ? { areaPlans: structuredClone(p.areaPlans) } : {}),
    ...(p.planViews ? { planViews: structuredClone(p.planViews) } : {}),
    ...(p.comandosEletricos ? { comandosEletricos: structuredClone(p.comandosEletricos) } : {}),
    ...(p.rotasFuga ? { rotasFuga: structuredClone(p.rotasFuga) } : {}),
    ...(p.plugins ? { plugins: structuredClone(p.plugins) } : {}),
  };
  return r;
}

/**
 * Projeto para um ensaio interno que usa `ProjectStore`: um projeto já imutável (do `ProjectStore`) pode ser lido direto;
 * um projeto mutável (rascunho de ensaio ou chamada pura) ganha uma cópia para o ensaio não congelar o original.
 */
export function projetoParaEnsaio(p: Project): Project {
  return Object.isFrozen(p) && Object.isFrozen(p.elements) ? p : copiarProjetoParaRascunho(p);
}

