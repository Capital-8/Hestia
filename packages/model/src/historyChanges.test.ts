import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore, type ModelChange } from './history.ts';
import { PluginIdIssuer, applyPluginBatch, type PluginBatchOptions } from './pluginCommands.ts';
import { makeWall } from './wall.ts';

const PID = 'dev.exemplo.eventos';

function setup() {
  const store = new ProjectStore(createEmptyProject('pt'));
  const seen: ModelChange[] = [];
  const unsubscribe = store.subscribeChanges((e) => seen.push(e));
  return { store, seen, unsubscribe };
}

describe('ProjectStore.subscribeChanges', () => {
  it('exec isolado emite change e commit na mesma versão, sem alterar subscribe', () => {
    const store = new ProjectStore(createEmptyProject('pt'));
    const seen: ModelChange[] = [];
    let plain = 0;
    store.subscribe(() => {
      plain += 1;
    });
    store.subscribeChanges((e) => seen.push(e));

    store.exec({ type: 'setProjectName', name: 'Casa' });
    expect(plain).toBe(1);
    expect(store.version).toBe(1);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({
      kind: 'change',
      version: 1,
      label: 'Renomear projeto',
      committed: false,
      origin: { type: 'user' },
    });
    expect(seen[1]).toMatchObject({
      kind: 'commit',
      version: 1,
      label: 'Renomear projeto',
      committed: true,
      origin: { type: 'user' },
    });
    expect(seen[1]!.touchedIds).toContain('__settings__');
  });

  it('transaction emite change por comando e UM commit no fim', () => {
    const { store, seen } = setup();
    store.transaction('Lote teste', () => {
      store.exec({ type: 'setProjectName', name: 'A' });
      store.exec({ type: 'setProjectName', name: 'B' });
      store.exec({ type: 'setProjectName', name: 'C' });
    });
    expect(seen.map((e) => e.kind)).toEqual(['change', 'change', 'change', 'commit']);
    for (const e of seen.slice(0, 3)) {
      expect(e.label).toBe('Lote teste');
      expect(e.committed).toBe(false);
    }
    const commit = seen[3]!;
    expect(commit).toMatchObject({ kind: 'commit', label: 'Lote teste', committed: true, version: store.version });
    expect(store.undoLabel).toBe('Lote teste');
  });

  it('undo, redo, load e save emitem seus eventos com origem e rótulo', () => {
    const { store, seen } = setup();
    store.exec({ type: 'setProjectName', name: 'Casa' });
    seen.length = 0;

    store.undo();
    expect(seen).toEqual([
      expect.objectContaining({
        kind: 'undo',
        origin: { type: 'undo' },
        label: 'Renomear projeto',
        committed: true,
        version: store.version,
      }),
    ]);
    expect(seen[0]!.touchedIds).toContain('__settings__');

    seen.length = 0;
    store.redo();
    expect(seen).toEqual([
      expect.objectContaining({ kind: 'redo', origin: { type: 'redo' }, committed: true, version: store.version }),
    ]);

    seen.length = 0;
    store.markSaved();
    expect(seen).toEqual([
      expect.objectContaining({ kind: 'save', origin: { type: 'save' }, committed: true, version: store.version }),
    ]);

    seen.length = 0;
    store.load(createEmptyProject('en'));
    expect(seen).toEqual([
      expect.objectContaining({ kind: 'open', origin: { type: 'load' }, committed: true, version: store.version }),
    ]);
  });

  it('aplicar lote de plugin marca origem plugin com pluginId e expectedVersion recusa lote vencido', () => {
    const store = new ProjectStore(createEmptyProject('pt'));
    const issuer = new PluginIdIssuer();
    const seen: ModelChange[] = [];
    store.subscribeChanges((e) => seen.push(e));
    const run = (commands: unknown[], extra: Partial<PluginBatchOptions> = {}) =>
      applyPluginBatch(store, {
        pluginId: PID,
        label: 'Exemplo: gerar',
        commands,
        isIssuedId: (id) => issuer.has(PID, id),
        ...extra,
      });
    const wall = (id: string) => ({
      type: 'addWall',
      wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 2, y: 0 } }),
    });
    const id = issuer.issue(PID, 'w');

    expect(run([wall(id)], { expectedVersion: store.version })).toEqual({ ok: true, applied: 1 });
    expect(seen.map((e) => e.kind)).toEqual(['change', 'commit']);
    for (const e of seen) {
      expect(e.origin).toEqual({ type: 'plugin', pluginId: PID });
      expect(e.label).toBe('Exemplo: gerar');
    }
    expect(seen[0]!.version).toBeLessThan(seen[1]!.version);
    expect(seen[1]!.version).toBe(store.version);
    expect(seen[1]!.touchedIds).toEqual([id]);

    // Versão antiga: recusado, sem evento e sem alterar o projeto/histórico.
    const v = store.version;
    const before = store.project;
    const old = run([{ type: 'deleteElements', ids: [id] }], { expectedVersion: v - 1 });
    expect(old.ok).toBe(false);
    if (!old.ok) expect(old.error).toMatch(/Revisão desatualizada/);
    expect(store.version).toBe(v);
    expect(store.project).toBe(before);
    expect(seen).toHaveLength(2);

    // A versão atual é aceita.
    expect(run([{ type: 'deleteElements', ids: [id] }], { expectedVersion: v })).toEqual({ ok: true, applied: 1 });
    expect(store.project.elements[id]).toBeUndefined();
  });

  it('withOrigin restaura a origem ao sair e unsubscribe para de emitir', () => {
    const { store, seen, unsubscribe } = setup();
    store.withOrigin({ type: 'plugin', pluginId: PID }, () => {
      store.exec({ type: 'setProjectName', name: 'Dentro' });
    });
    store.exec({ type: 'setProjectName', name: 'Fora' });
    expect(seen[0]!.origin).toEqual({ type: 'plugin', pluginId: PID });
    expect(seen[2]!.origin).toEqual({ type: 'user' });
    unsubscribe();
    seen.length = 0;
    store.exec({ type: 'setProjectName', name: 'Depois' });
    expect(seen).toEqual([]);
  });
});
