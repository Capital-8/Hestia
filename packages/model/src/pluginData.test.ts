import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore } from './history.ts';
import { serializeProject } from './meshArrays.ts';
import { migrateProject } from './migrate.ts';
import {
  PLUGIN_DATA_LIMITS, pluginDataReadOnly, pluginDataSpace, pluginElementData,
} from './pluginData.ts';
import { makeWall } from './wall.ts';

const PID = 'dev.exemplo.dados';

function cenario() {
  const store = new ProjectStore(createEmptyProject());
  const id = 'w_1';
  store.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) });
  const set = (key: string, value: unknown, elementId = id, schema = 1) =>
    store.exec({ type: 'setElementPluginData', pluginId: PID, elementId, key, value: value as never, schema, version: '1.0.0' });
  const del = (key: string, elementId = id, schema = 1) =>
    store.exec({ type: 'deleteElementPluginData', pluginId: PID, elementId, key, schema });
  return { store, id, set, del };
}

describe('dados de plugin por elemento', () => {
  it('grava, lê, lista, apaga e desfaz sem tocar no espaço do projeto', () => {
    const { store, id, set, del } = cenario();
    set('peso', { kg: 12 });
    set('cor', 'azul');
    expect(pluginElementData(store.project, PID, id)).toEqual({ peso: { kg: 12 }, cor: 'azul' });
    expect(pluginDataSpace(store.project, PID)?.values).toEqual({});
    expect(pluginDataSpace(store.project, PID)?.elements).toEqual({ [id]: { peso: { kg: 12 }, cor: 'azul' } });
    store.undo();
    expect(pluginElementData(store.project, PID, id)).toEqual({ peso: { kg: 12 } });
    del('peso');
    expect(pluginElementData(store.project, PID, id)).toBeUndefined();
    expect(pluginDataSpace(store.project, PID)?.elements).toBeUndefined();
    store.undo();
    expect(pluginElementData(store.project, PID, id)).toEqual({ peso: { kg: 12 } });
  });

  it('separa dados de plugins e de elementos diferentes', () => {
    const { store, id, set } = cenario();
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w_2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 3, y: 2 } }) });
    set('a', 1, id);
    set('a', 2, 'w_2');
    store.exec({ type: 'setElementPluginData', pluginId: 'dev.outro.x', elementId: id, key: 'a', value: 3, schema: 1 });
    expect(pluginElementData(store.project, PID, id)).toEqual({ a: 1 });
    expect(pluginElementData(store.project, PID, 'w_2')).toEqual({ a: 2 });
    expect(pluginElementData(store.project, 'dev.outro.x', id)).toEqual({ a: 3 });
  });

  it('recusa elemento inexistente, chave inválida, JSON não puro e schema inválido sem mudar nada', () => {
    const { store, id, set } = cenario();
    expect(() => set('k', 1, 'nao_existe')).toThrow(/Elemento inexistente/);
    expect(() => store.exec({ type: 'deleteElementPluginData', pluginId: PID, elementId: 'nao_existe', key: 'k', schema: 1 })).toThrow(/Elemento inexistente/);
    expect(() => set('', 1)).toThrow(/Chave/);
    expect(() => set('x'.repeat(PLUGIN_DATA_LIMITS.maxKeyLength + 1), 1)).toThrow(/Chave/);
    expect(() => set('__proto__', 1)).toThrow(/Chave/);
    expect(() => set('k', undefined)).toThrow();
    expect(() => set('k', () => 1)).toThrow();
    expect(() => set('k', Number.POSITIVE_INFINITY)).toThrow();
    expect(() => set('k', 1, id, 0)).toThrow(/Schema/);
    let fundo: unknown = 1;
    for (let i = 0; i < PLUGIN_DATA_LIMITS.maxDepth + 2; i++) fundo = { f: fundo };
    expect(() => set('k', fundo)).toThrow(/profundidade/);
    expect(() => store.exec({ type: 'deleteElementPluginData', pluginId: PID, elementId: '__proto__', key: 'k', schema: 1 })).toThrow();
    expect(pluginElementData(store.project, PID, id)).toBeUndefined();
    // O único passo no histórico é a criação da parede.
    store.undo();
    expect(store.canUndo).toBe(false);
  });

  it('soma projeto + elementos no teto de 1 MiB do plugin e no teto de 4 MiB do projeto', () => {
    const { store, id, set } = cenario();
    const meio = 'x'.repeat(600 * 1024);
    store.exec({ type: 'setPluginData', pluginId: PID, key: 'projeto', value: meio, schema: 1 });
    expect(() => set('elemento', meio)).toThrow(/1 MiB/);
    expect(pluginElementData(store.project, PID, id)).toBeUndefined();

    // Três plugins de 900 KiB + um de 900 KiB por elemento: o quinto estoura os 4 MiB somando os dois espaços.
    const outro = cenario();
    const grande = 'y'.repeat(900 * 1024);
    for (let i = 0; i < 3; i++) {
      outro.store.exec({ type: 'setPluginData', pluginId: `dev.p${i}.x`, key: 'k', value: grande, schema: 1 });
    }
    outro.store.exec({ type: 'setElementPluginData', pluginId: 'dev.p3.x', elementId: outro.id, key: 'k', value: grande, schema: 1 });
    expect(() => outro.store.exec({ type: 'setElementPluginData', pluginId: 'dev.p4.x', elementId: outro.id, key: 'k', value: grande, schema: 1 })).toThrow(/4 MiB/);
  });

  it('respeita o schema: mais novo é somente leitura e o menor migra os dois espaços', () => {
    const { store, id, set } = cenario();
    set('k', 1, id, 3);
    expect(pluginDataReadOnly(store.project, PID, 2)).toBe(true);
    expect(() => set('k', 2, id, 2)).toThrow(/somente leitura/);
    expect(() => store.exec({ type: 'deleteElementPluginData', pluginId: PID, elementId: id, key: 'k', schema: 2 })).toThrow(/somente leitura/);
    set('k', 5, id, 4);
    expect(pluginDataSpace(store.project, PID)).toMatchObject({ schema: 4, version: '1.0.0', elements: { [id]: { k: 5 } } });
  });

  it('serializa e reabre preservando os dados por elemento sem mudar SCHEMA_VERSION', () => {
    const { store, id, set } = cenario();
    set('peso', { kg: 12, tags: ['a', 'b'] });
    const texto = serializeProject(store.project);
    const reaberto = migrateProject(JSON.parse(texto));
    expect(reaberto.schemaVersion).toBe(createEmptyProject().schemaVersion);
    expect(pluginElementData(reaberto, PID, id)).toEqual({ peso: { kg: 12, tags: ['a', 'b'] } });
    expect(serializeProject(reaberto)).toBe(texto);
  });
});
