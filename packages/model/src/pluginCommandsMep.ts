/* eslint-disable max-lines -- comandos e validações de MEP/eixos/níveis no mesmo módulo. */
import { checkStructuralFields } from './camposEstruturais.ts';
import { familyIssue } from './componentes.ts';
import { ehQuadro } from './circuitosEletricosConsulta.ts';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import type { Familia } from './familia/tipos.ts';
import { gridIssue, gridTypeIssue, projectGridTypes, type GridType } from './grid.ts';
import { unitsOf } from './units.ts';
import type { Component, Id, Project } from './types.ts';
import { viewRangeIssues } from './viewRange.ts';

/**
 * Comandos de instalações, conjuntos, estacas, eixos e criação de níveis liberados a plugins com `model.write`
 * (ficha plugins-escrita). Ficam separados para não crescer `pluginCommands.ts`; usam a MESMA lista única, o mesmo
 * ensaio e os mesmos limites do lote. Toda referência a elemento precisa existir no projeto ou ter sido criada antes
 * no mesmo lote; ids novos seguem a regra do host.
 */
export const MEP_ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
  'addComponent', 'updateComponent', 'connectComponents', 'disconnectComponents',
  'upsertFamily', 'deleteFamily',
  'addCircuitoEletrico', 'updateCircuitoEletrico', 'renameCircuitoEletrico', 'moveCircuitoEletrico',
  'removeCircuitoEletrico', 'assignPontoCircuito', 'removePontoCircuito',
  'addComandoEletrico', 'updateComandoEletrico', 'removeComandoEletrico',
  'addModuloQuadro', 'updateModuloQuadro', 'moveModuloQuadro', 'removeModuloQuadro', 'setModulosQuadro',
  'renameQuadroEletrico', 'setCaixaDoDispositivo',
  'upsertComponentGroup', 'moveComponentGroup', 'rotateComponentGroup',
  'addPile',
  'addGrid', 'updateGrid', 'removeGrid', 'addGridType', 'updateGridType', 'removeGridType',
  'upsertLevel',
]);

interface Scope {
  pluginId: string;
  project: Project;
  known: Set<Id>;
  created: Set<Id>;
  isIssuedId: (id: Id) => boolean;
  familyFromLibrary?: (id: string) => Familia | undefined;
}

interface MepState {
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
  gridTypes: Map<Id, GridType>;
  removedGridTypes: Set<Id>;
  modulos: Map<Id, Set<Id>>;
}

const states = new WeakMap<object, MepState>();

function stateOf(sc: Scope): MepState {
  let s = states.get(sc);
  if (!s) {
    s = {
      levels: new Set(), families: new Map(), removedFamilies: new Set(), components: new Map(), groups: new Set(),
      circuits: new Set(), removedCircuits: new Set(), comandos: new Set(), removedComandos: new Set(),
      grids: new Set(), removedGrids: new Set(), gridTypes: new Map(), removedGridTypes: new Set(), modulos: new Map(),
    };
    states.set(sc, s);
  }
  return s;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, what: string): Record<string, unknown> => {
  if (!isObj(v)) throw new Error(`${what} inválido.`);
  return v;
};
const text = (v: unknown, what: string, max = 200): string => {
  if (typeof v !== 'string' || v.length === 0 || v.length > max) throw new Error(`${what} inválido.`);
  return v;
};
const finite = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} precisa ser número finito.`);
  return v;
};
const missing = (what: string, id: unknown): never => {
  throw new Error(`${what} inexistente: ${String(id)}.`);
};
const ownId = (sc: Scope, v: unknown, what: string): string => {
  const id = text(v, what);
  if (!id.startsWith(`${sc.pluginId}:`) || id.length === sc.pluginId.length + 1) {
    throw new Error(`Id "${id}" deve começar por "${sc.pluginId}:".`);
  }
  return id;
};
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

function newElementId(sc: Scope, v: unknown, what = 'Id do elemento'): Id {
  const id = text(v, what);
  if (!sc.isIssuedId(id)) throw new Error(`Id "${id}" não foi emitido pelo host (use model.newId).`);
  if (sc.known.has(id) || sc.created.has(id)) throw new Error(`Id "${id}" já existe no projeto.`);
  sc.known.add(id);
  sc.created.add(id);
  return id;
}

function newIssuedId(sc: Scope, v: unknown, what: string): Id {
  const id = text(v, what);
  if (!sc.isIssuedId(id)) throw new Error(`Id "${id}" não foi emitido pelo host (use model.newId).`);
  if (sc.known.has(id) || sc.created.has(id)) throw new Error(`Id "${id}" já existe no projeto.`);
  sc.created.add(id);
  return id;
}

function levelExists(sc: Scope, st: MepState, id: Id): boolean {
  return st.levels.has(id) || sc.project.levels.some((l) => l.id === id);
}

function requireLevel(sc: Scope, st: MepState, v: unknown, what = 'Nível'): Id {
  const id = text(v, what);
  if (!levelExists(sc, st, id)) missing(what, id);
  return id;
}

function familyOf(sc: Scope, st: MepState, id: Id): Familia | undefined {
  const added = st.families.get(id);
  if (added !== undefined) return added;
  if (st.removedFamilies.has(id)) return undefined;
  return sc.project.componentFamilies?.[id];
}

function componentOf(sc: Scope, st: MepState, id: Id): Component | undefined {
  const added = st.components.get(id);
  if (added !== undefined) return added;
  const e = sc.project.elements[id];
  return e?.kind === 'component' ? e : undefined;
}

function requireComponent(sc: Scope, st: MepState, v: unknown, what = 'Componente'): Id {
  const id = text(v, what === 'Componente' ? 'Id do componente' : `Id do ${what.toLowerCase()}`);
  if (!componentOf(sc, st, id)) missing(what, id);
  return id;
}

function groupExists(sc: Scope, st: MepState, id: Id): boolean {
  return st.groups.has(id) || sc.project.componentGroups?.[id] !== undefined;
}

function groupOf(sc: Scope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do conjunto');
  if (!groupExists(sc, st, id)) missing('Conjunto', id);
  return id;
}

function circuitExists(sc: Scope, st: MepState, id: Id): boolean {
  if (st.circuits.has(id)) return true;
  if (st.removedCircuits.has(id)) return false;
  return sc.project.circuitosEletricos?.[id] !== undefined;
}

function requireCircuit(sc: Scope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do circuito');
  if (!circuitExists(sc, st, id)) missing('Circuito', id);
  return id;
}

function comandoExists(sc: Scope, st: MepState, id: Id): boolean {
  if (st.comandos.has(id)) return true;
  if (st.removedComandos.has(id)) return false;
  return sc.project.comandosEletricos?.[id] !== undefined;
}

function requireComando(sc: Scope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do comando elétrico');
  if (!comandoExists(sc, st, id)) missing('Comando elétrico', id);
  return id;
}

function quadroOf(sc: Scope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do quadro');
  const comp = componentOf(sc, st, id);
  if (!comp) missing('Quadro', id);
  if (!ehQuadro(comp)) throw new Error(`O componente "${id}" não é um quadro de distribuição.`);
  return id;
}

/** Quadro para módulos DIN: o comando real reconhece pela família que declara o parâmetro `modulosDIN`. */
function quadroModuloOf(sc: Scope, st: MepState, v: unknown): Id {
  const id = text(v, 'Id do quadro');
  const comp = componentOf(sc, st, id);
  if (!comp) return missing('Quadro', id);
  const family = familyOf(sc, st, comp.familyId);
  if (!family?.parametros.some((q) => q.id === 'modulosDIN')) {
    throw new Error(`O componente "${id}" não é um quadro de distribuição.`);
  }
  return id;
}

function gridExists(sc: Scope, st: MepState, id: Id): boolean {
  if (st.grids.has(id)) return true;
  if (st.removedGrids.has(id)) return false;
  return (sc.project.grids ?? []).some((g) => g.id === id);
}

function gridTypeOfState(sc: Scope, st: MepState, id: Id): GridType | undefined {
  const added = st.gridTypes.get(id);
  if (added !== undefined) return added;
  if (st.removedGridTypes.has(id)) return undefined;
  return sc.project.gridTypes?.[id];
}

function gridTypeExists(sc: Scope, st: MepState, id: Id): boolean {
  if (st.gridTypes.has(id)) return true;
  if (st.removedGridTypes.has(id)) return false;
  return projectGridTypes(sc.project).some((t) => t.id === id);
}

function modulosDoQuadro(sc: Scope, st: MepState, quadroId: Id): Set<Id> {
  let set = st.modulos.get(quadroId);
  if (!set) {
    const comp = componentOf(sc, st, quadroId);
    set = new Set((comp?.modulos ?? []).map((m) => m.id));
    st.modulos.set(quadroId, set);
  }
  return set;
}

function checkCircuitoRefs(sc: Scope, st: MepState, o: Record<string, unknown>): void {
  if (o.circuitoId !== undefined && o.circuitoId !== null) requireCircuit(sc, st, o.circuitoId);
  if (o.circuitosIds !== undefined) {
    if (!Array.isArray(o.circuitosIds)) throw new Error('Lista de circuitos do módulo inválida.');
    for (const id of o.circuitosIds) requireCircuit(sc, st, id);
  }
}

function checkComponentFields(sc: Scope, st: MepState, component: Record<string, unknown>): void {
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
    if (!sc.known.has(hid)) missing('Hospedeiro', hid);
  }
  if (component.inclinacao !== undefined) {
    if (!Array.isArray(component.inclinacao) || component.inclinacao.length !== 2) throw new Error('Inclinação do componente inválida.');
    finite(component.inclinacao[0], 'Inclinação do componente');
    finite(component.inclinacao[1], 'Giro do componente');
  }
}

function checkFamily(sc: Scope, st: MepState, raw: unknown): void {
  const family = obj(raw, 'Família') as unknown as Familia;
  const issue = familyIssue(family);
  if (issue) throw new Error(`Família inválida: ${issue}`);
  const id = text(family.id, 'Id da família');
  const own = id.startsWith(`${sc.pluginId}:`) && id.length > sc.pluginId.length + 1;
  let expected: Familia;
  if (own) {
    expected = family;
  } else {
    const lib = sc.familyFromLibrary ? sc.familyFromLibrary(id) : familiaDaBiblioteca(id);
    if (!lib) throw new Error(`Família "${id}" não tem o prefixo "${sc.pluginId}:" nem está na biblioteca.`);
    if (stable(family) !== stable(lib)) throw new Error(`Família da biblioteca "${id}" com conteúdo diferente do da biblioteca não é aceita.`);
    expected = lib;
  }
  const existing = familyOf(sc, st, id);
  if (existing !== undefined && stable(existing) !== stable(expected)) {
    throw new Error(`A família "${id}" já existe no projeto com outro conteúdo e não pode ser sobrescrita.`);
  }
  st.families.set(id, structuredClone(family));
  st.removedFamilies.delete(id);
}

function checkCommandMep(sc: Scope, c: Record<string, unknown>): void {
  const st = stateOf(sc);
  switch (c.type) {
    case 'upsertFamily':
      checkFamily(sc, st, c.family);
      return;
    case 'deleteFamily': {
      const id = ownId(sc, c.id, 'Id da família');
      if (!familyOf(sc, st, id)) missing('Família', id);
      st.families.delete(id);
      st.removedFamilies.add(id);
      return;
    }
    case 'addComponent': {
      const component = obj(c.component, 'Componente');
      const id = newElementId(sc, component.id);
      checkComponentFields(sc, st, component);
      st.components.set(id, { ...(component as unknown as Component), id, order: 0 });
      return;
    }
    case 'updateComponent': {
      const id = requireComponent(sc, st, c.id);
      const patch = obj(c.patch, 'Alteração (patch)');
      for (const k of ['id', 'kind', 'order', 'groupId']) {
        if (k in patch) throw new Error(`O patch não pode alterar "${k}".`);
      }
      if (patch.levelId !== undefined) requireLevel(sc, st, patch.levelId);
      if (patch.familyId !== undefined) {
        const fid = text(patch.familyId, 'Id da família do componente');
        if (!familyOf(sc, st, fid)) missing('Família do componente', fid);
      }
      if (patch.hospedeiro !== undefined) {
        const h = obj(patch.hospedeiro, 'Hospedeiro do componente');
        const hid = text(h.id, 'Id do hospedeiro');
        if (!sc.known.has(hid)) missing('Hospedeiro', hid);
      }
      if (patch.caixaId !== undefined && patch.caixaId !== null) requireComponent(sc, st, patch.caixaId, 'Caixa');
      const atual = componentOf(sc, st, id);
      if (atual && st.components.has(id)) {
        st.components.set(id, { ...atual, ...(patch as Partial<Component>) });
      }
      return;
    }
    case 'connectComponents': {
      requireComponent(sc, st, c.a);
      requireComponent(sc, st, c.b);
      text(c.ligacaoA, 'Ligação A', 200);
      text(c.ligacaoB, 'Ligação B', 200);
      if (c.sistemaId !== undefined) text(c.sistemaId, 'Id do sistema');
      return;
    }
    case 'disconnectComponents': {
      requireComponent(sc, st, c.a);
      text(c.ligacaoA, 'Ligação A', 200);
      return;
    }
    case 'upsertComponentGroup': {
      const group = obj(c.group, 'Conjunto');
      const id = text(group.id, 'Id do conjunto');
      if (!groupExists(sc, st, id)) {
        if (!sc.isIssuedId(id)) throw new Error(`Id "${id}" não foi emitido pelo host (use model.newId).`);
        if (sc.known.has(id) || sc.created.has(id)) throw new Error(`Id "${id}" já existe no projeto.`);
        sc.created.add(id);
      }
      requireLevel(sc, st, group.levelId, 'Nível do conjunto');
      if (!Array.isArray(group.membros) || group.membros.length === 0) throw new Error('O conjunto precisa de pelo menos um componente.');
      for (const membro of group.membros) requireComponent(sc, st, membro);
      if (group.linha !== undefined) {
        const linha = obj(group.linha, 'Linha do conjunto');
        obj(linha.a, 'Ponto A da linha');
        obj(linha.b, 'Ponto B da linha');
      }
      st.groups.add(id);
      return;
    }
    case 'moveComponentGroup': {
      groupOf(sc, st, c.id);
      finite(c.dx, 'Deslocamento x do conjunto');
      finite(c.dy, 'Deslocamento y do conjunto');
      return;
    }
    case 'rotateComponentGroup': {
      groupOf(sc, st, c.id);
      const centro = obj(c.centro, 'Centro da rotação');
      finite(centro.x, 'Centro x da rotação');
      finite(centro.y, 'Centro y da rotação');
      finite(c.angulo, 'Ângulo da rotação');
      return;
    }
    case 'addPile': {
      const pile = obj(c.pile, 'Estaca');
      newElementId(sc, pile.id);
      requireLevel(sc, st, pile.levelId);
      text(pile.typeId, 'Id do tipo da estaca');
      const comprimento = finite(pile.length, 'Comprimento da estaca');
      if (comprimento <= 0) throw new Error('Comprimento da estaca deve ser maior que zero.');
      checkStructuralFields(pile, `estaca ${String(pile.id)}`);
      return;
    }
    case 'addCircuitoEletrico': {
      const circuito = obj(c.circuito, 'Circuito');
      const id = newIssuedId(sc, circuito.id, 'Id do circuito');
      if (circuitExists(sc, st, id)) throw new Error(`Já existe um circuito com este id: ${id}.`);
      if (!Array.isArray(circuito.pontos)) throw new Error('Os pontos do circuito devem ser uma lista.');
      for (const item of circuito.pontos) {
        const ponto = obj(item, 'Ponto do circuito');
        requireComponent(sc, st, ponto.componenteId);
        const potencia = finite(ponto.potenciaVA, 'Potência do ponto');
        if (potencia < 0) throw new Error('A potência do ponto precisa ser maior ou igual a zero (VA).');
        if (ponto.fator !== undefined) {
          const fator = finite(ponto.fator, 'Fator do ponto');
          if (fator < 0) throw new Error('O fator do ponto precisa ser maior ou igual a zero.');
        }
      }
      if (circuito.quadroId !== undefined) quadroOf(sc, st, circuito.quadroId);
      st.circuits.add(id);
      st.removedCircuits.delete(id);
      return;
    }
    case 'updateCircuitoEletrico': {
      requireCircuit(sc, st, c.id);
      const patch = obj(c.patch, 'Alteração do circuito');
      if (patch.tensao !== undefined) finite(patch.tensao, 'Tensão do circuito');
      return;
    }
    case 'renameCircuitoEletrico': {
      requireCircuit(sc, st, c.id);
      text(c.nome, 'Nome do circuito');
      return;
    }
    case 'moveCircuitoEletrico': {
      requireCircuit(sc, st, c.id);
      if (c.quadroId !== undefined) quadroOf(sc, st, c.quadroId);
      return;
    }
    case 'removeCircuitoEletrico': {
      const id = requireCircuit(sc, st, c.id);
      st.circuits.delete(id);
      st.removedCircuits.add(id);
      return;
    }
    case 'assignPontoCircuito': {
      requireCircuit(sc, st, c.circuitoId);
      const ponto = obj(c.ponto, 'Ponto do circuito');
      requireComponent(sc, st, ponto.componenteId);
      const potencia = finite(ponto.potenciaVA, 'Potência do ponto');
      if (potencia < 0) throw new Error('A potência do ponto precisa ser maior ou igual a zero (VA).');
      if (ponto.fator !== undefined) {
        const fator = finite(ponto.fator, 'Fator do ponto');
        if (fator < 0) throw new Error('O fator do ponto precisa ser maior ou igual a zero.');
      }
      return;
    }
    case 'removePontoCircuito':
      requireComponent(sc, st, c.componenteId);
      return;
    case 'addComandoEletrico': {
      const comando = obj(c.comando, 'Comando elétrico');
      const id = text(comando.id, 'Id do comando elétrico');
      if (comandoExists(sc, st, id)) throw new Error(`Já existe um comando elétrico com o id ${id}.`);
      requireComponent(sc, st, comando.interruptorId, 'Interruptor');
      if (!Array.isArray(comando.luminariaIds)) throw new Error('Lista de luminárias do comando inválida.');
      for (const lid of comando.luminariaIds) requireComponent(sc, st, lid, 'Luminária');
      if (comando.interruptoresExtras !== undefined) {
        if (!Array.isArray(comando.interruptoresExtras)) throw new Error('Lista de interruptores extras inválida.');
        for (const iid of comando.interruptoresExtras) requireComponent(sc, st, iid, 'Interruptor');
      }
      st.comandos.add(id);
      st.removedComandos.delete(id);
      return;
    }
    case 'updateComandoEletrico': {
      requireComando(sc, st, c.id);
      const patch = obj(c.patch, 'Alteração do comando elétrico');
      if (patch.interruptorId !== undefined) requireComponent(sc, st, patch.interruptorId, 'Interruptor');
      if (patch.luminariaIds !== undefined) {
        if (!Array.isArray(patch.luminariaIds)) throw new Error('Lista de luminárias do comando inválida.');
        for (const lid of patch.luminariaIds) requireComponent(sc, st, lid, 'Luminária');
      }
      if (patch.interruptoresExtras !== undefined) {
        if (!Array.isArray(patch.interruptoresExtras)) throw new Error('Lista de interruptores extras inválida.');
        for (const iid of patch.interruptoresExtras) requireComponent(sc, st, iid, 'Interruptor');
      }
      return;
    }
    case 'removeComandoEletrico': {
      const id = requireComando(sc, st, c.id);
      st.comandos.delete(id);
      st.removedComandos.add(id);
      return;
    }
    case 'addModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const modulo = obj(c.modulo, 'Módulo do quadro');
      const moduloId = text(modulo.id, 'Id do módulo');
      checkCircuitoRefs(sc, st, modulo);
      const ids = modulosDoQuadro(sc, st, quadroId);
      if (ids.has(moduloId)) throw new Error(`Já existe um módulo com este id no quadro: ${moduloId}.`);
      if (c.indice !== undefined) finite(c.indice, 'Índice do módulo');
      ids.add(moduloId);
      return;
    }
    case 'updateModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const moduloId = text(c.moduloId, 'Id do módulo');
      if (!modulosDoQuadro(sc, st, quadroId).has(moduloId)) missing('Módulo', moduloId);
      const patch = obj(c.patch, 'Alteração do módulo');
      checkCircuitoRefs(sc, st, patch);
      return;
    }
    case 'moveModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const moduloId = text(c.moduloId, 'Id do módulo');
      if (!modulosDoQuadro(sc, st, quadroId).has(moduloId)) missing('Módulo', moduloId);
      for (const k of ['indice', 'trilho', 'slot']) if (c[k] !== undefined) finite(c[k], `Campo ${k} do módulo`);
      return;
    }
    case 'removeModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const moduloId = text(c.moduloId, 'Id do módulo');
      const ids = modulosDoQuadro(sc, st, quadroId);
      if (!ids.has(moduloId)) missing('Módulo', moduloId);
      ids.delete(moduloId);
      return;
    }
    case 'setModulosQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      if (!Array.isArray(c.modulos)) throw new Error('Lista de módulos do quadro inválida.');
      const ids = modulosDoQuadro(sc, st, quadroId);
      ids.clear();
      for (const item of c.modulos) {
        const modulo = obj(item, 'Módulo do quadro');
        const moduloId = text(modulo.id, 'Id do módulo');
        checkCircuitoRefs(sc, st, modulo);
        ids.add(moduloId);
      }
      return;
    }
    case 'renameQuadroEletrico': {
      quadroOf(sc, st, c.id);
      text(c.nome, 'Nome do quadro');
      return;
    }
    case 'setCaixaDoDispositivo': {
      const dispositivoId = requireComponent(sc, st, c.dispositivoId, 'Dispositivo');
      if (c.caixaId !== null) {
        const caixaId = requireComponent(sc, st, c.caixaId, 'Caixa');
        if (caixaId === dispositivoId) throw new Error('Um dispositivo não pode ser a própria caixa.');
      }
      return;
    }
    case 'addGrid': {
      const grid = obj(c.grid, 'Grade');
      const id = newIssuedId(sc, grid.id, 'Id da grade');
      if (gridExists(sc, st, id)) throw new Error(`Já existe uma grade com este id: ${id}.`);
      if (typeof grid.name !== 'string') throw new Error('Nome da grade inválido.');
      if (!Array.isArray(grid.points)) throw new Error('Os pontos da grade devem ser uma lista.');
      const issue = gridIssue(grid as unknown as Parameters<typeof gridIssue>[0], unitsOf(sc.project));
      if (issue) throw new Error(`Grade inválida: ${issue}`);
      const typeId = text(grid.typeId, 'Id do tipo da grade');
      if (!gridTypeExists(sc, st, typeId)) missing('Tipo de grade', typeId);
      st.grids.add(id);
      st.removedGrids.delete(id);
      return;
    }
    case 'updateGrid': {
      const id = text(c.id, 'Id da grade');
      if (!gridExists(sc, st, id)) missing('Grade', id);
      const patch = obj(c.patch, 'Alteração da grade');
      if ('id' in patch || 'order' in patch) throw new Error('O patch não pode alterar "id" nem "order".');
      if (patch.typeId !== undefined) {
        const typeId = text(patch.typeId, 'Id do tipo da grade');
        if (!gridTypeExists(sc, st, typeId)) missing('Tipo de grade', typeId);
      }
      return;
    }
    case 'removeGrid': {
      const id = text(c.id, 'Id da grade');
      if (!gridExists(sc, st, id)) missing('Grade', id);
      st.grids.delete(id);
      st.removedGrids.add(id);
      return;
    }
    case 'addGridType': {
      const gridType = obj(c.gridType, 'Tipo de grade');
      const id = ownId(sc, gridType.id, 'Id do tipo de grade');
      const issue = gridTypeIssue(gridType as unknown as GridType);
      if (issue) throw new Error(`Tipo de grade inválido: ${issue}`);
      if (gridTypeExists(sc, st, id)) throw new Error(`Já existe um tipo de grade com este id: ${id}.`);
      st.gridTypes.set(id, structuredClone(gridType as unknown as GridType));
      st.removedGridTypes.delete(id);
      return;
    }
    case 'updateGridType': {
      const id = ownId(sc, c.id, 'Id do tipo de grade');
      const atual = gridTypeOfState(sc, st, id);
      if (!atual) missing('Tipo de grade', id);
      const patch = obj(c.patch, 'Alteração do tipo de grade');
      if ('id' in patch) throw new Error('O patch não pode alterar "id".');
      const next = { ...atual, ...(patch as Partial<GridType>), id } as GridType;
      const issue = gridTypeIssue(next);
      if (issue) throw new Error(`Tipo de grade inválido: ${issue}`);
      st.gridTypes.set(id, next);
      return;
    }
    case 'removeGridType': {
      const id = ownId(sc, c.id, 'Id do tipo de grade');
      if (!gridTypeOfState(sc, st, id)) missing('Tipo de grade', id);
      st.gridTypes.delete(id);
      st.removedGridTypes.add(id);
      return;
    }
    case 'upsertLevel': {
      const level = obj(c.level, 'Nível');
      const id = text(level.id, 'Id do nível');
      if (levelExists(sc, st, id)) {
        throw new Error(`Editar nível existente não é permitido a plugins (upsertLevel só cria níveis): ${id}.`);
      }
      newIssuedId(sc, id, 'Id do nível');
      finite(level.elevation, 'Elevação do nível');
      if (typeof level.name !== 'string') throw new Error('Nome do nível inválido.');
      const viewRange = obj(level.viewRange, 'Intervalo de vista do nível');
      const issues = viewRangeIssues(viewRange as unknown as Parameters<typeof viewRangeIssues>[0]);
      if (issues.length > 0) throw new Error(`Intervalo de vista do nível inválido: ${issues[0]}`);
      st.levels.add(id);
      return;
    }
    default:
      throw new Error(`Comando "${String(c.type)}" não é permitido a plugins.`);
  }
}

/** Valida um comando novo da família MEP/eixos/níveis (chamado por `pluginCommands.ts`). */
export function checkPluginMepCommand(sc: Scope, c: Record<string, unknown>): void {
  checkCommandMep(sc, c);
}
