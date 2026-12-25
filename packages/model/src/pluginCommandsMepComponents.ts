import { familyIssue } from './componentes.ts';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import type { Familia } from './familia/tipos.ts';
import type { Component } from './types.ts';
import {
  checkComponentFields, componentOf, familyOf, finite, groupExists, groupOf, missing, newElementId, obj, ownId,
  requireComponent, requireLevel, stable, stateOf, text, type MepScope, type MepState,
} from './pluginCommandsMepShared.ts';

export const COMPONENT_MEP_COMMANDS: ReadonlySet<string> = new Set([
  'addComponent', 'updateComponent', 'connectComponents', 'disconnectComponents',
  'upsertFamily', 'deleteFamily',
  'upsertComponentGroup', 'moveComponentGroup', 'rotateComponentGroup',
]);

const SYSTEM_ID_ISSUED = /^sis_[1-9]\d*$/;

function checkFamily(sc: MepScope, st: MepState, raw: unknown): void {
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

function checkSystemId(sc: MepScope, raw: unknown): void {
  const id = text(raw, 'Id do sistema');
  if (id.trim() === '') throw new Error('O id do sistema não pode ser vazio.');
  const exists = sc.project.sistemasMep?.[id] !== undefined;
  if (!exists && !SYSTEM_ID_ISSUED.test(id)) {
    throw new Error(`Sistema de MEP inexistente: ${id}. Use um sistema existente ou um id criado pelo programa (sis_<n>).`);
  }
}

/** Comandos de famílias, componentes e conjuntos (grupo da criação/edição de peças). */
export function checkComponentMepCommand(sc: MepScope, c: Record<string, unknown>): void {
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
        if (!sc.known.has(hid) || sc.removed.has(hid)) missing('Hospedeiro', hid);
      }
      if (patch.caixaId !== undefined && patch.caixaId !== null) requireComponent(sc, st, patch.caixaId, 'Caixa');
      const antes = st.components.get(id) ?? (componentOf(sc, st, id) as Component);
      const next: Component = { ...antes, ...(patch as Partial<Component>), id: antes.id, kind: antes.kind };
      // Mover/posicionar a própria peça pelo patch a solta do hospedeiro, como no comando real.
      if (next.hospedeiro && patch.hospedeiro === undefined
        && (patch.x !== undefined || patch.y !== undefined || patch.rotation !== undefined || patch.z !== undefined)) {
        delete next.hospedeiro;
      }
      checkComponentFields(sc, st, next as unknown as Record<string, unknown>);
      st.components.set(id, next);
      return;
    }
    case 'connectComponents': {
      requireComponent(sc, st, c.a);
      requireComponent(sc, st, c.b);
      text(c.ligacaoA, 'Ligação A', 200);
      text(c.ligacaoB, 'Ligação B', 200);
      if (c.sistemaId !== undefined) checkSystemId(sc, c.sistemaId);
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
  }
}
