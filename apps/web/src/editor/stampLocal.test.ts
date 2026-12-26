import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, gridCellAt, newGrid, putGridCell, type StampGridEl, type StampTemplate } from '@hestia/model';
import { STAMP_LOCAL_KEY, freeName, keepStamp, readKeptStamps, removeKeptStamp, renameKeptStamp, type StampStorage } from './stampLocal.ts';
import { applyStamp } from './stampUse.ts';
import { addSheetAction } from './sheetActions.ts';

function memory(limit = Infinity): StampStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) throw Object.assign(new Error('cheio'), { name: 'QuotaExceededError' });
      data.set(k, v);
    },
  };
}

const stamp = (id = 'stp_a', name = 'Meu selo'): StampTemplate => ({
  id,
  name,
  w: 120,
  h: 40,
  elements: [putGridCell(newGrid('grid-1', { x: 0, y: 0, w: 120, h: 40 }, 4, 3), { r: 0, c: 0, field: 'custom:fld_1', fill: '#eeeeee' })],
});
const fields = [{ id: 'fld_1', name: 'Alvará' }];
const list = (r: ReturnType<typeof keepStamp>): string[] => ('list' in r ? r.list.map((k) => k.name) : [r.error]);

describe('selos guardados no computador', () => {
  it('guarda, substitui pelo id, renomeia sem repetir nome e exclui', () => {
    const s = memory();
    expect(list(keepStamp(s, stamp(), fields))).toEqual(['Meu selo']);
    expect(list(keepStamp(s, stamp(), fields))).toEqual(['Meu selo']);
    expect(list(keepStamp(s, stamp('stp_b'), fields))).toEqual(['Meu selo', 'Meu selo 2']);
    expect(list(renameKeptStamp(s, 'stp_b', 'meu selo'))).toEqual(['Meu selo', 'meu selo 2']);
    expect(list(removeKeptStamp(s, 'stp_a'))).toEqual(['meu selo 2']);
    expect(readKeptStamps(s)[0]!.fields).toEqual(fields);
    expect(freeName('A', ['a', 'a 2'])).toBe('A 3');
  });

  it('armazenamento cheio, ausente ou bloqueado avisa; lixo não derruba nada', () => {
    expect(keepStamp(memory(10), stamp(), fields)).toEqual({ error: 'full' });
    expect(keepStamp(null, stamp(), fields)).toEqual({ error: 'off' });
    const blocked: StampStorage = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => undefined };
    expect(keepStamp(blocked, stamp(), fields)).toEqual({ error: 'off' });
    expect(readKeptStamps(blocked)).toEqual([]);
    const s = memory();
    s.data.set(STAMP_LOCAL_KEY, '{quebrado');
    expect(readKeptStamps(s)).toEqual([]);
    s.data.set(STAMP_LOCAL_KEY, JSON.stringify([{ id: 'x', name: 'x', file: '{}' }, 3]));
    expect(readKeptStamps(s)).toEqual([]);
    keepStamp(s, stamp(), fields);
    expect(JSON.parse(s.data.get(STAMP_LOCAL_KEY)!)).toHaveLength(2);
  });

  it('usar em outro projeto copia modelo e campos sem duplicar, num passo de desfazer', () => {
    const s = memory();
    keepStamp(s, stamp(), fields);
    const kept = readKeptStamps(s)[0]!;
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'setStampFields', fields: [{ id: 'fld_9', name: 'alvará', value: '123' }] });
    addSheetAction(store);
    addSheetAction(store);
    const r = applyStamp(store, { kind: 'kept', stamp: kept }, 'all');
    expect(r).toMatchObject({ sheets: 2 });
    const tpl = store.project.stampTemplates![0]!;
    expect(store.project.stampFields).toHaveLength(1);
    expect(gridCellAt(tpl.elements[0] as StampGridEl, 0, 0)).toMatchObject({ field: 'custom:fld_9', fill: '#eeeeee' });
    expect(store.project.sheets!.every((x) => x.stamp?.templateId === tpl.id)).toBe(true);
    applyStamp(store, { kind: 'kept', stamp: kept }, 'all');
    expect(store.project.stampTemplates).toHaveLength(1);
    store.undo();
    store.undo();
    expect(store.project.stampTemplates ?? []).toHaveLength(0);
    expect(store.project.sheets!.every((x) => x.stamp?.templateId !== tpl.id)).toBe(true);
  });
});
