import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore } from './history.ts';
import { PluginIdIssuer, applyPluginBatch } from './pluginCommands.ts';
import type { Component, Project } from './types.ts';

const PID = 'dev.exemplo.grupos';

/** Invariante dos conjuntos: todo `groupId` aponta para um conjunto que lista o componente, e todo membro existe com o `groupId`. */
function problemasDeGrupo(p: Project): string[] {
  const out: string[] = [];
  const grupos = p.componentGroups ?? {};
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || e.groupId === undefined) continue;
    const g = grupos[e.groupId];
    if (!g) out.push(`componente ${e.id} aponta para conjunto inexistente ${e.groupId}`);
    else if (!g.membros.includes(e.id)) out.push(`componente ${e.id} não consta nos membros de ${e.groupId}`);
  }
  for (const g of Object.values(grupos)) {
    for (const m of g.membros) {
      const e = p.elements[m];
      if (e?.kind !== 'component') out.push(`conjunto ${g.id} lista membro inexistente ${m}`);
      else if (e.groupId !== g.id) out.push(`membro ${m} de ${g.id} sem groupId`);
    }
  }
  return out;
}

function cenario() {
  const store = new ProjectStore(createEmptyProject());
  const fam = familiaDaBiblioteca('fam_tomada')!;
  store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  const nivel = store.project.levels[0]!.id;
  const mk = (id: string, x: number): Omit<Component, 'order'> => ({ id, kind: 'component', familyId: fam.id, typeId: fam.tipos[0]!.id, levelId: nivel, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: id } as Omit<Component, 'order'>);
  store.exec({ type: 'addComponent', component: mk('c1', 0) });
  store.exec({ type: 'addComponent', component: mk('c2', 1) });
  store.exec({ type: 'upsertComponentGroup', group: { id: 'g1', nome: 'G1', levelId: nivel, membros: ['c1', 'c2'] } as never });
  const issuer = new PluginIdIssuer();
  const run = (commands: unknown) => applyPluginBatch(store, { pluginId: PID, label: 'Teste: grupos', commands, isIssuedId: (id) => issuer.has(PID, id) });
  return { store, run };
}

describe('conjuntos de componentes e lotes de plugin', () => {
  it('base: o cenário nasce consistente', () => {
    const { store } = cenario();
    expect(problemasDeGrupo(store.project)).toEqual([]);
  });

  it('apagar um membro do conjunto por lote mantém o conjunto consistente (e desfazer volta)', () => {
    const { store, run } = cenario();
    const r = run([{ type: 'deleteElements', ids: ['c1'] }]);
    expect(r.ok).toBe(true);
    expect(problemasDeGrupo(store.project)).toEqual([]);
    store.undo();
    expect(problemasDeGrupo(store.project)).toEqual([]);
    expect(store.project.componentGroups?.g1?.membros).toEqual(['c1', 'c2']);
  });

  it('o lote não pode apontar o componente para um conjunto inexistente (patch groupId)', () => {
    const { store, run } = cenario();
    const r = run([{ type: 'updateElements', ids: ['c1'], patch: { groupId: 'fantasma' } }]);
    expect(problemasDeGrupo(store.project)).toEqual([]);
    expect(r.ok).toBe(false);
  });

  it('o lote não pode tirar o componente do conjunto só mudando o groupId para outro conjunto', () => {
    const { store, run } = cenario();
    store.exec({ type: 'addComponent', component: { id: 'c3', kind: 'component', familyId: (store.project.elements.c1 as Component).familyId, typeId: (store.project.elements.c1 as Component).typeId, levelId: (store.project.elements.c1 as Component).levelId, x: 5, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c3' } as never });
    store.exec({ type: 'upsertComponentGroup', group: { id: 'g2', nome: 'G2', levelId: (store.project.elements.c1 as Component).levelId, membros: ['c3'] } as never });
    const r = run([{ type: 'updateElements', ids: ['c1'], patch: { groupId: 'g2' } }]);
    expect(problemasDeGrupo(store.project)).toEqual([]);
    expect(r.ok).toBe(false);
  });
});
