import { ehQuadro } from './circuitosEletricosConsulta.ts';
import type { Familia } from './familia/tipos.ts';
import { projectGridTypes, type Grid, type GridType } from './grid.ts';
import type { Component, Id, Project } from './types.ts';

/** Escopo da validação de lote recebido de `pluginCommands.ts` (módulo separado por tipo de comando). */
export interface MepScope {
  pluginId: string;
  project: Project;
  known: Set<Id>;
  created: Set<Id>;
  removed: Set<Id>;
  isIssuedId: (id: Id) => boolean;
  familyFromLibrary?: (id: string) => Familia | undefined;
}

export interface MepState {
  levels: Set<Id>;
  families: Map<Id, Familia>;
  removedFamilies: Set<Id>;
  components: Map<Id, Component>;
  groups: Set<Id>;
  circuits: Set<Id>;
  removedCircuits: Set<Id>;
  comandos: Set<Id>;
  removedComandos: Set<Id>;
  grids: Set<Id>;
  removedGrids: Set<Id>;
  gridData: Map<Id, Grid>;
  gridTypes: Map<Id, GridType>;
  removedGridTypes: Set<Id>;
  modulos: Map<Id, Set<Id>>;
}

const states = new WeakMap<object, MepState>();

export function stateOf(sc: MepScope): MepState {
  let s = states.get(sc);
  if (!s) {
    s = {
      levels: new Set(), families: new Map(), removedFamilies: new Set(), components: new Map(), groups: new Set(),
      circuits: new Set(), removedCircuits: new Set(), comandos: new Set(), removedComandos: new Set(),
      grids: new Set(), removedGrids: new Set(), gridData: new Map(),
      gridTypes: new Map(), removedGridTypes: new Set(), modulos: new Map(),
    };
    states.set(sc, s);
  }
  return s;
}

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const obj = (v: unknown, what: string): Record<string, unknown> => {
  if (!isObj(v)) throw new Error(`${what} inválido.`);
  return v;
};
export const text = (v: unknown, what: string, max = 200): string => {
  if (typeof v !== 'string' || v.length === 0 || v.length > max) throw new Error(`${what} inválido.`);
  return v;
};
export const finite = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} precisa ser número finito.`);
  return v;
};
export const missing = (what: string, id: unknown): never => {
  throw new Error(`${what} inexistente: ${String(id)}.`);
};
export const ownId = (sc: MepScope, v: unknown, what: string): string => {
  const id = text(v, what);
  if (!id.startsWith(`${sc.pluginId}:`) || id.length === sc.pluginId.length + 1) {
    throw new Error(`Id "${id}" deve começar por "${sc.pluginId}:".`);
  }
  return id;
};
export const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

export function newElementId(sc: MepScope, v: unknown, what = 'Id do elemento'): Id {
  const id = text(v, what);
  if (!sc.isIssuedId(id)) throw new Error(`Id "${id}" não foi emitido pelo host (use model.newId).`);
  if (sc.known.has(id) || sc.created.has(id)) throw new Error(`Id "${id}" já existe no projeto.`);
  sc.known.add(id);
  sc.created.add(id);
  return id;
}

export function newIssuedId(sc: MepScope, v: unknown, what: string): Id {
  const id = text(v, what);
  if (!sc.isIssuedId(id)) throw new Error(`Id "${id}" não foi emitido pelo host (use model.newId).`);
  if (sc.known.has(id) || sc.created.has(id)) throw new Error(`Id "${id}" já existe no projeto.`);
  sc.created.add(id);
  return id;
}

export function levelExists(sc: MepScope, st: MepState, id: Id): boolean {
  return st.levels.has(id) || sc.project.levels.some((l) => l.id === id);
}

export function requireLevel(sc: MepScope, st: MepState, v: unknown, what = 'Nível'): Id {
  const id = text(v, what);
  if (!levelExists(sc, st, id)) missing(what, id);
  return id;
}

export function familyOf(sc: MepScope, st: MepState, id: Id): Familia | undefined {
  const added = st.families.get(id);
  if (added !== undefined) return added;
  if (st.removedFamilies.has(id)) return undefined;
  return sc.project.componentFamilies?.[id];
}

export function componentOf(sc: MepScope, st: MepState, id: Id): Component | undefined {
  if (sc.removed.has(id)) return undefined;
  const added = st.components.get(id);
  if (added !== undefined) return added;
  const e = sc.project.elements[id];
  return e?.kind === 'component' ? e : undefined;
}

export function requireComponent(sc: MepScope, st: MepState, v: unknown, what = 'Componente'): Id {
  const id = text(v, what === 'Componente' ? 'Id do componente' : `Id do ${what.toLowerCase()}`);
  if (!componentOf(sc, st, id)) missing(what, id);
  return id;
}

export function groupExists(sc: MepScope, st: MepState, id: Id): boolean {
  return st.groups.has(id) || sc.project.componentGroups?.[id] !== undefined;
}

export function groupOf(sc: MepScope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do conjunto');
  if (!groupExists(sc, st, id)) missing('Conjunto', id);
  return id;
}

export function circuitExists(sc: MepScope, st: MepState, id: Id): boolean {
  if (st.circuits.has(id)) return true;
  if (st.removedCircuits.has(id)) return false;
  return sc.project.circuitosEletricos?.[id] !== undefined;
}

export function requireCircuit(sc: MepScope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do circuito');
  if (!circuitExists(sc, st, id)) missing('Circuito', id);
  return id;
}

export function comandoExists(sc: MepScope, st: MepState, id: Id): boolean {
  if (st.comandos.has(id)) return true;
  if (st.removedComandos.has(id)) return false;
  return sc.project.comandosEletricos?.[id] !== undefined;
}

export function requireComando(sc: MepScope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do comando elétrico');
  if (!comandoExists(sc, st, id)) missing('Comando elétrico', id);
  return id;
}

export function quadroOf(sc: MepScope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do quadro');
  const comp = componentOf(sc, st, id);
  if (!comp) missing('Quadro', id);
  if (!ehQuadro(comp)) throw new Error(`O componente "${id}" não é um quadro de distribuição.`);
  return id;
}

/** Quadro para módulos DIN: o comando real reconhece pela família que declara o parâmetro `modulosDIN`. */
export function quadroModuloOf(sc: MepScope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do quadro');
  const comp = componentOf(sc, st, id);
  if (!comp) return missing('Quadro', id);
  const family = familyOf(sc, st, comp.familyId);
  if (!family?.parametros.some((q) => q.id === 'modulosDIN')) {
    throw new Error(`O componente "${id}" não é um quadro de distribuição.`);
  }
  return id;
}

export function gridExists(sc: MepScope, st: MepState, id: Id): boolean {
  if (st.grids.has(id)) return true;
  if (st.removedGrids.has(id)) return false;
  return (sc.project.grids ?? []).some((g) => g.id === id);
}

export function gridTypeOfState(sc: MepScope, st: MepState, id: Id): GridType | undefined {
  const added = st.gridTypes.get(id);
  if (added !== undefined) return added;
  if (st.removedGridTypes.has(id)) return undefined;
  return sc.project.gridTypes?.[id];
}

export function gridTypeExists(sc: MepScope, st: MepState, id: Id): boolean {
  if (st.gridTypes.has(id)) return true;
  if (st.removedGridTypes.has(id)) return false;
  return projectGridTypes(sc.project).some((t) => t.id === id);
}

export function modulosDoQuadro(sc: MepScope, st: MepState, quadroId: Id): Set<Id> {
  let set = st.modulos.get(quadroId);
  if (!set) {
    const comp = componentOf(sc, st, quadroId);
    set = new Set((comp?.modulos ?? []).map((m) => m.id));
    st.modulos.set(quadroId, set);
  }
  return set;
}

export function checkCircuitoRefs(sc: MepScope, st: MepState, o: Record<string, unknown>): void {
  if (o.circuitoId !== undefined && o.circuitoId !== null) requireCircuit(sc, st, o.circuitoId);
  if (o.circuitosIds !== undefined) {
    if (!Array.isArray(o.circuitosIds)) throw new Error('Lista de circuitos do módulo inválida.');
    for (const id of o.circuitosIds) requireCircuit(sc, st, id);
  }
}

export function checkComponentFields(sc: MepScope, st: MepState, component: Record<string, unknown>): void {
  const familyId = text(component.familyId, 'Id da família do componente');
  const family = familyOf(sc, st, familyId);
  if (!family) throw new Error(`Família do componente inexistente: ${familyId}.`);
  if (component.typeId !== null && component.typeId !== undefined) {
    const typeId = text(component.typeId, 'Id do tipo do componente');
    if (!family.tipos.some((t) => t.id === typeId)) missing('Tipo do componente', typeId);
  } else if (component.typeId === undefined) {
    throw new Error('O componente precisa de "typeId" (id do tipo ou null).');
  }
  requireLevel(sc, st, component.levelId);
  finite(component.x, 'Posição x do componente');
  finite(component.y, 'Posição y do componente');
  finite(component.z, 'Posição z do componente');
  finite(component.rotation, 'Rotação do componente');
  if (component.topLevelId !== undefined && component.topLevelId !== null) requireLevel(sc, st, component.topLevelId, 'Nível de topo');
  if (component.topOffset !== undefined) finite(component.topOffset, 'Folga do topo do componente');
  if (component.groupId !== undefined) groupOf(sc, st, component.groupId);
  if (component.caixaId !== undefined && component.caixaId !== null) requireComponent(sc, st, component.caixaId, 'Caixa');
  if (component.hospedeiro !== undefined) {
    const h = obj(component.hospedeiro, 'Hospedeiro do componente');
    const hid = text(h.id, 'Id do hospedeiro');
    if (!sc.known.has(hid) || sc.removed.has(hid)) missing('Hospedeiro', hid);
  }
  if (component.inclinacao !== undefined) {
    if (!Array.isArray(component.inclinacao) || component.inclinacao.length !== 2) throw new Error('Inclinação do componente inválida.');
    finite(component.inclinacao[0], 'Inclinação do componente');
    finite(component.inclinacao[1], 'Giro do componente');
  }
}
