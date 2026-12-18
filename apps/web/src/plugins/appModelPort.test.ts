import { createEmptyProject, makeWall, ProjectStore } from '@hestia/model';
import { PermissionDeniedError, pluginDataApi, type PluginDataPort } from '@hestia/plugin-api';
import { describe, expect, it } from 'vitest';
import { createModelPort, setPluginInfoResolver } from './appModelPort.ts';

const PID = 'dev.exemplo.web';

describe('createModelPort', () => {
  it('lê cópia, emite ids, aplica com rótulo do plugin e mantém dados próprios', () => {
    setPluginInfoResolver(() => ({ name: 'Grade', dataSchema: 2, version: '1.0.0' }));
    const store = new ProjectStore(createEmptyProject());
    const { model, data } = createModelPort(() => store);
    const snap = model.read() as { elements: Record<string, unknown> };
    snap.elements['x'] = 1; // mexer na cópia não afeta o projeto
    expect(store.project.elements['x']).toBeUndefined();

    const id = model.newId(PID, 'w');
    const r = model.apply(PID, 'gerar', [{ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) }]);
    expect(r).toEqual({ ok: true, applied: 1 });
    expect(store.undoLabel).toBe('Grade: gerar');

    data.set(PID, 'ultima', { nx: 4 });
    expect(data.get(PID, 'ultima')).toEqual({ nx: 4 });
    expect(data.keys(PID)).toEqual(['ultima']);
    expect(data.readOnly(PID)).toBe(false);
    setPluginInfoResolver(() => ({ name: 'Grade', dataSchema: 1, version: '0.9.0' }));
    expect(data.readOnly(PID)).toBe(true);
    expect(() => data.set(PID, 'ultima', 1)).toThrow(/somente leitura/);
    setPluginInfoResolver((p) => ({ name: p, dataSchema: 1, version: '' }));
  });

  it('id inventado é recusado e nada muda', () => {
    const store = new ProjectStore(createEmptyProject());
    const { model } = createModelPort(() => store);
    const r = model.apply(PID, 'x', [{ type: 'addWall', wall: makeWall({ id: 'inventado', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) }]);
    expect(r.ok).toBe(false);
    expect(store.canUndo).toBe(false);
  });

  it('dados do plugin por elemento: um passo de desfazer por gravação, isolados por plugin e somente leitura pelo schema', () => {
    setPluginInfoResolver(() => ({ name: 'Grade', dataSchema: 2, version: '1.0.0' }));
    try {
      const store = new ProjectStore(createEmptyProject());
      const { model, data } = createModelPort(() => store);
      const id = model.newId(PID, 'w');
      expect(model.apply(PID, 'criar', [{ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) }]).ok).toBe(true);

      data.setForElement!(PID, id, 'peso', { kg: 12 });
      expect(data.getForElement!(PID, id, 'peso')).toEqual({ kg: 12 });
      expect(data.keysForElement!(PID, id)).toEqual(['peso']);
      expect(data.getForElement!('dev.outro.x', id, 'peso')).toBeUndefined();
      expect(data.keysForElement!('dev.outro.x', id)).toEqual([]);
      expect(store.undoLabel).toBe('Grade: gravar dados do elemento');

      const copia = data.getForElement!(PID, id, 'peso') as { kg: number };
      copia.kg = 99;
      expect(data.getForElement!(PID, id, 'peso')).toEqual({ kg: 12 });

      store.undo();
      expect(data.getForElement!(PID, id, 'peso')).toBeUndefined();
      // O dado mudou e o passo de desfazer foi só a gravação (a parede continua no projeto).
      expect(store.project.elements[id]).toBeDefined();

      data.setForElement!(PID, id, 'peso', 1);
      data.deleteForElement!(PID, id, 'peso');
      expect(data.getForElement!(PID, id, 'peso')).toBeUndefined();
      expect(store.undoLabel).toBe('Grade: remover dados do elemento');
      expect(() => data.setForElement!(PID, 'nao_existe', 'k', 1)).toThrow(/Elemento inexistente/);

      setPluginInfoResolver(() => ({ name: 'Grade', dataSchema: 1, version: '0.9.0' }));
      expect(data.readOnly(PID)).toBe(true);
      expect(data.readOnlyForElement!(PID, id)).toBe(true);
      expect(() => data.setForElement!(PID, id, 'k', 2)).toThrow(/somente leitura/);
    } finally {
      setPluginInfoResolver((p) => ({ name: p, dataSchema: 1, version: '' }));
    }
  });

  it('PluginDataApi expõe o namespace element com o pluginId fixado e a permissão conferida', () => {
    setPluginInfoResolver(() => ({ name: 'Grade', dataSchema: 1, version: '1.0.0' }));
    try {
      const store = new ProjectStore(createEmptyProject());
      const { model, data } = createModelPort(() => store);
      const id = model.newId(PID, 'w');
      expect(model.apply(PID, 'criar', [{ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) }]).ok).toBe(true);

      const semPermissao = pluginDataApi(data, PID, () => []);
      expect(() => semPermissao.element.get(id, 'k')).toThrow(PermissionDeniedError);
      expect(() => semPermissao.element.set(id, 'k', 1)).toThrow(PermissionDeniedError);

      const api = pluginDataApi(data, PID, () => ['plugindata.rw']);
      api.element.set(id, 'k', { a: 1 });
      expect(api.element.get(id, 'k')).toEqual({ a: 1 });
      expect(api.element.keys(id)).toEqual(['k']);
      expect(api.element.readOnly(id)).toBe(false);
      api.element.delete(id, 'k');
      expect(api.element.get(id, 'k')).toBeUndefined();

      // Porta antiga sem os métodos opcionais continua compilando e falha com mensagem clara.
      const antiga: PluginDataPort = {
        get: () => undefined, keys: () => [], set: () => undefined, delete: () => undefined, readOnly: () => false,
      };
      const apiAntiga = pluginDataApi(antiga, PID, () => ['plugindata.rw']);
      expect(() => apiAntiga.element.get(id, 'k')).toThrow(/não suporta/);
      expect(() => apiAntiga.element.set(id, 'k', 1)).toThrow(/não suporta/);
    } finally {
      setPluginInfoResolver((p) => ({ name: p, dataSchema: 1, version: '' }));
    }
  });
});
