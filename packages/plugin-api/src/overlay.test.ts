import { describe, expect, it, vi } from 'vitest';
import { PermissionDeniedError } from './modelPort.ts';
import {
  CAP_VIEW_OVERLAY,
  OVERLAY_LIMITS,
  OverlayValidationError,
  applyOverlayPatch,
  normalizePluginOverlay,
  pluginOverlayApi,
  validatePluginOverlay,
  type NormalizedOverlay,
  type OverlayEntry,
  type OverlayPort,
  type PluginOverlay,
} from './overlay.ts';

function fakePort() {
  let revision = 0;
  const store = new Map<string, { overlay: NormalizedOverlay; rev: number }>();
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const cb of [...listeners]) cb();
  };
  const set = vi.fn((pluginId: string, overlay: NormalizedOverlay): number => {
    const normalized = normalizePluginOverlay(overlay);
    revision += 1;
    store.set(pluginId, { overlay: structuredClone(normalized), rev: revision });
    notify();
    return revision;
  });
  const clear = vi.fn((pluginId: string): void => {
    if (store.delete(pluginId)) {
      revision += 1;
      notify();
    }
  });
  const clearPlugin = vi.fn((pluginId: string): void => {
    clear(pluginId);
  });
  const get = vi.fn((pluginId: string): NormalizedOverlay | null => {
    const s = store.get(pluginId);
    return s ? structuredClone(s.overlay) : null;
  });
  const entries = vi.fn((): readonly OverlayEntry[] => [...store.entries()].map(([pluginId, s]) => ({ pluginId, overlay: structuredClone(s.overlay), rev: s.rev })));
  const version = vi.fn(() => revision);
  const subscribe = vi.fn((cb: () => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  });
  const port: OverlayPort = { set, clear, clearPlugin, get, entries, version, subscribe };
  return { port, store, calls: { set, clear, clearPlugin, get, entries, version, subscribe } };
}

describe('contrato e validação da sobreposição', () => {
  it('normaliza camada única, composto e atalhos de elementos', () => {
    const elems = normalizePluginOverlay({ kind: 'elements', colors: { w1: '#ff0000', w2: { opacity: 0.3 } } });
    expect(elems.layers).toEqual([
      { kind: 'elements', colors: { w1: '#ff0000', w2: { opacity: 0.3 } } },
    ]);
    const faces = normalizePluginOverlay({ kind: 'faces', faces: [{ elementId: 'w1', face: 'sideExt', color: '#00FF00', opacity: 0.4 }] });
    expect(faces.layers[0]).toMatchObject({ kind: 'faces' });
    const mesh = normalizePluginOverlay({ kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], color: '#0000ff' });
    expect(mesh.layers[0]).toMatchObject({ kind: 'mesh', indices: [0, 1, 2] });
    const lines = normalizePluginOverlay({ kind: 'lines', segments: [[[0, 0, 0], [1, 2, 3]]], color: '#123456', width: 3 });
    expect(lines.layers[0]).toMatchObject({ kind: 'lines', width: 3 });
    const points = normalizePluginOverlay({ kind: 'points', points: [[1, 2, 3]], size: 12, opacity: 0.9 });
    expect(points.layers[0]).toMatchObject({ kind: 'points', size: 12 });
    const composite = normalizePluginOverlay({
      layers: [mesh.layers[0]!, lines.layers[0]!],
      legend: { title: 'Resultado', items: [{ color: '#ff0000', label: 'Máximo', value: 12.5 }] },
    });
    expect(composite.layers).toHaveLength(2);
    expect(composite.legend).toEqual({ title: 'Resultado', items: [{ color: '#ff0000', label: 'Máximo', value: 12.5 }] });
    expect(normalizePluginOverlay({ colors: { w1: '#abcdef' } }).layers[0]).toEqual({ kind: 'elements', colors: { w1: '#abcdef' } });
    expect(normalizePluginOverlay({ elements: { w1: '#abcdef' } }).layers[0]).toEqual({ kind: 'elements', colors: { w1: '#abcdef' } });
    expect(normalizePluginOverlay({ w1: '#abcdef', w2: { color: '#000000', opacity: 0.2 } }).layers[0]).toEqual({
      kind: 'elements',
      colors: { w1: '#abcdef', w2: { color: '#000000', opacity: 0.2 } },
    });
    // Cópia defensiva: alterar a entrada não muda o normalizado.
    const raw: PluginOverlay = { kind: 'mesh', positions: [0, 0, 0, 1, 1, 1, 2, 2, 2] };
    const norm = normalizePluginOverlay(raw);
    (raw as { positions: number[] }).positions[0] = 99;
    expect((norm.layers[0] as { positions: number[] }).positions[0]).toBe(0);
  });

  it('recusa cor inválida, número não finito, opacidade fora de 0..1, campo desconhecido e ids vazios', () => {
    const bad: unknown[] = [
      { kind: 'elements', colors: { w1: 'red' } },
      { kind: 'elements', colors: { w1: '#fff' } },
      { kind: 'elements', colors: { w1: { opacity: 1.2 } } },
      { kind: 'elements', colors: { w1: {} } },
      { kind: 'elements', colors: { '  ': '#ffffff' } },
      { kind: 'elements', colors: {}, extra: true },
      { kind: 'faces', faces: [{ elementId: '', face: 'top', color: '#ffffff' }] },
      { kind: 'faces', faces: [{ elementId: 'w1', face: 'top', color: 'blue' }] },
      { kind: 'mesh', positions: [0, 0, 0, 1, Number.NaN, 0, 2, 0, 0] },
      { kind: 'mesh', positions: [0, 0, 0, 1, 0] },
      { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 3] },
      { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], indices: [0, 1, 2, 1] },
      { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2.5] },
      { kind: 'lines', segments: [[[0, 0, 0], [1, Infinity, 0]]] },
      { kind: 'lines', segments: [[[0, 0, 0]]] },
      { kind: 'lines', segments: [[[0, 0, 0], [1, 0, 0]]], width: 0 },
      { kind: 'lines', segments: [[[0, 0, 0], [1, 0, 0]]], width: 40 },
      { kind: 'points', points: [[0, 0, 0, 1]] },
      { kind: 'points', points: [[0, 0, 0]], size: -1 },
      { kind: 'points', points: [[0, 0, 0]], extra: 1 },
      { kind: 'nada', positions: [] },
      { layers: 'x' },
      { layers: [], legend: { items: [{ color: '#fff', label: 'ok' }] } },
      { layers: [], legend: { items: [{ color: '#ffffff', label: '' }] } },
      { layers: [], legend: { items: [{ color: '#ffffff', label: 'ok', value: Infinity }] } },
      { layers: [], legend: { items: [{ color: '#ffffff', label: 'ok' }], extra: 1 } },
      {},
    ];
    for (const raw of bad) {
      let err: unknown;
      try {
        normalizePluginOverlay(raw);
      } catch (e) {
        err = e;
      }
      expect(err, JSON.stringify(raw)).toBeInstanceOf(OverlayValidationError);
    }
    const r = validatePluginOverlay({ kind: 'elements', colors: { w1: '#ffffff' } });
    expect(r.ok).toBe(true);
    expect(validatePluginOverlay({ kind: 'elements', colors: { w1: 'x' } })).toMatchObject({ ok: false });
  });

  it('aplica limites de vértices, faces, elementos, segmentos, pontos e legenda', () => {
    const faces = Array.from({ length: OVERLAY_LIMITS.maxFaces + 1 }, () => ({ elementId: 'w', face: 'top', color: '#ffffff' }));
    expect(() => normalizePluginOverlay({ kind: 'faces', faces })).toThrow(/limite/);
    const positions = new Array((OVERLAY_LIMITS.maxVertices + 1) * 3).fill(0);
    expect(() => normalizePluginOverlay({ kind: 'mesh', positions })).toThrow(/limite/);
    const manyPoints = Array.from({ length: OVERLAY_LIMITS.maxPoints + 1 }, () => [0, 0, 0]);
    expect(() => normalizePluginOverlay({ kind: 'points', points: manyPoints })).toThrow(/limite/);
    const manySegments = Array.from({ length: OVERLAY_LIMITS.maxSegments + 1 }, () => [[0, 0, 0], [1, 0, 0]]);
    expect(() => normalizePluginOverlay({ kind: 'lines', segments: manySegments })).toThrow(/limite/);
    const elems = Object.fromEntries(Array.from({ length: OVERLAY_LIMITS.maxElements + 1 }, (_, i) => [`e${i}`, '#ffffff']));
    expect(() => normalizePluginOverlay({ kind: 'elements', colors: elems })).toThrow(/limite/);
    const items = Array.from({ length: OVERLAY_LIMITS.maxLegendItems + 1 }, (_, i) => ({ color: '#ffffff', label: `i${i}` }));
    expect(() => normalizePluginOverlay({ layers: [], legend: { items } })).toThrow(/passa de 100 itens/);
    const manyLayers = Array.from({ length: OVERLAY_LIMITS.maxLayers + 1 }, () => ({ kind: 'points', points: [[0, 0, 0]] }));
    expect(() => normalizePluginOverlay({ layers: manyLayers })).toThrow(/camadas/);
  });

  it('patch de update troca só o informado e aceita legend: null', () => {
    const cur = normalizePluginOverlay({ layers: [{ kind: 'points', points: [[1, 2, 3]] }], legend: { items: [{ color: '#ffffff', label: 'a' }] } });
    const next = applyOverlayPatch(cur, { legend: null });
    expect(next.layers).toEqual(cur.layers);
    expect(next.legend).toBeUndefined();
    const next2 = applyOverlayPatch(next, { legend: { items: [{ color: '#000000', label: 'b' }] } });
    expect(next2.legend).toEqual({ items: [{ color: '#000000', label: 'b' }] });
    expect(() => applyOverlayPatch(cur, { layers: [{ kind: 'x' }] })).toThrow(OverlayValidationError);
    expect(() => applyOverlayPatch(cur, { nope: 1 })).toThrow(OverlayValidationError);
  });
});

describe('portão de permissões pluginOverlayApi', () => {
  const overlay = (): PluginOverlay => ({ kind: 'elements', colors: { w1: '#ff0000' } });

  it('exige view.overlay e model.read a cada chamada e fixa o pluginId', () => {
    const { port, calls } = fakePort();
    const semNada = pluginOverlayApi(port, 'dev.teste', () => []);
    expect(() => semNada.set(overlay())).toThrow(PermissionDeniedError);
    expect(() => semNada.clear()).toThrow(/view\.overlay/);
    expect(calls.set).toHaveBeenCalledTimes(0);

    const soOverlay = pluginOverlayApi(port, 'dev.teste', () => [CAP_VIEW_OVERLAY]);
    expect(() => soOverlay.set(overlay())).toThrow(/permission_denied: model\.read/);
    const soRead = pluginOverlayApi(port, 'dev.teste', () => ['model.read']);
    expect(() => soRead.set(overlay())).toThrow(/permission_denied: view\.overlay/);

    let grants = [CAP_VIEW_OVERLAY, 'model.read'];
    const api = pluginOverlayApi(port, 'dev.teste', () => grants);
    const rev = api.set(overlay());
    expect(rev).toBe(1);
    expect(calls.set).toHaveBeenCalledWith('dev.teste', { layers: [{ kind: 'elements', colors: { w1: '#ff0000' } }] });
    expect(port.get('dev.teste')).toEqual({ layers: [{ kind: 'elements', colors: { w1: '#ff0000' } }] });
    expect(api.version()).toBe(1);

    grants = [];
    expect(() => api.set(overlay())).toThrow(PermissionDeniedError);
    expect(() => api.update({ legend: null })).toThrow(PermissionDeniedError);
    expect(() => api.clear()).toThrow(PermissionDeniedError);
    expect(calls.clear).toHaveBeenCalledTimes(0);
  });

  it('valida antes de entregar à porta e devolve erro de validação sem alterar estado', () => {
    const { port, calls } = fakePort();
    const api = pluginOverlayApi(port, 'dev.teste', () => [CAP_VIEW_OVERLAY, 'model.read']);
    expect(() => api.set({ kind: 'elements', colors: { w1: 'roxo' } })).toThrow(OverlayValidationError);
    expect(calls.set).toHaveBeenCalledTimes(0);
    expect(port.entries()).toEqual([]);
  });

  it('update mescla sobre a sobreposição atual; clear limpa; subscribe avisa só mudanças do próprio plugin', () => {
    const { port } = fakePort();
    const api = pluginOverlayApi(port, 'dev.a', () => [CAP_VIEW_OVERLAY, 'model.read']);
    const other = pluginOverlayApi(port, 'dev.b', () => [CAP_VIEW_OVERLAY, 'model.read']);
    const vistos: Array<{ overlay: NormalizedOverlay | null; version: number }> = [];
    const off = api.subscribe((s) => vistos.push(s));
    api.set({ kind: 'elements', colors: { w1: '#ff0000' } });
    expect(api.update({ legend: { items: [{ color: '#ff0000', label: 'A' }] } })).toBe(2);
    expect(port.get('dev.a')?.legend?.items[0]?.label).toBe('A');
    expect(port.get('dev.a')?.layers).toHaveLength(1);
    other.set({ kind: 'points', points: [[0, 0, 0]] });
    expect(vistos).toHaveLength(2);
    expect(vistos[0]?.overlay?.layers[0]?.kind).toBe('elements');
    expect(vistos[1]?.overlay?.legend?.items[0]?.label).toBe('A');
    api.clear();
    expect(port.get('dev.a')).toBeNull();
    expect(vistos).toHaveLength(3);
    expect(vistos[2]?.overlay).toBeNull();
    off();
    api.set({ kind: 'points', points: [[1, 2, 3]] });
    expect(vistos).toHaveLength(3);
  });
});
