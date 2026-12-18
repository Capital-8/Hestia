import { describe, expect, it } from 'vitest';
import {
  OverlayStore,
  combinedOverlays,
  overlayEntriesForRender,
  overlayStore,
} from './overlayBridge.ts';
import { OverlayValidationError, type PluginOverlay } from '@hestia/plugin-api/src/overlay.ts';

const pontos = (x: number): PluginOverlay => ({ kind: 'points', points: [[x, 0, 0]], color: '#ff0000' });

describe('OverlayStore: estado por plugin', () => {
  it('set/get/clear/clearPlugin e revisão crescente', () => {
    const store = new OverlayStore();
    expect(store.version()).toBe(0);
    expect(store.get('dev.a')).toBeNull();
    const rev1 = store.set('dev.a', pontos(1));
    expect(rev1).toBe(1);
    expect(store.version()).toBe(1);
    expect(store.get('dev.a')).toMatchObject({ layers: [{ kind: 'points', points: [[1, 0, 0]] }] });
    const rev2 = store.set('dev.b', pontos(2));
    expect(rev2).toBe(2);
    expect(store.entries().map((e) => e.pluginId)).toEqual(['dev.a', 'dev.b']);

    store.clear('dev.a');
    expect(store.get('dev.a')).toBeNull();
    expect(store.get('dev.b')).not.toBeNull();
    expect(store.version()).toBe(3);
    store.clear('dev.a'); // idempotente
    expect(store.version()).toBe(3);

    store.clearPlugin('dev.b');
    expect(store.size).toBe(0);
    expect(store.version()).toBe(4);
    expect(store.entries()).toEqual([]);
  });

  it('guarda e devolve cópias defensivas (structuredClone)', () => {
    const store = new OverlayStore();
    const input: PluginOverlay = { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
    store.set('dev.a', input);
    (input as { positions: number[] }).positions[0] = 99;
    const got = store.get('dev.a')!;
    expect((got.layers[0] as { positions: number[] }).positions[0]).toBe(0);
    (got.layers[0] as { positions: number[] }).positions[1] = 123;
    expect((store.get('dev.a')!.layers[0] as { positions: number[] }).positions[1]).toBe(0);
    const entry = store.entries()[0]!;
    (entry.overlay.layers[0] as { positions: number[] }).positions[2] = 77;
    expect((store.get('dev.a')!.layers[0] as { positions: number[] }).positions[2]).toBe(0);
  });

  it('recusa payload inválido sem alterar estado nem revisão', () => {
    const store = new OverlayStore();
    store.set('dev.a', pontos(1));
    expect(() => store.set('dev.a', { kind: 'elements', colors: { w1: 'azul' } })).toThrow(OverlayValidationError);
    expect(store.version()).toBe(1);
    expect(store.get('dev.a')).toMatchObject({ layers: [{ kind: 'points', points: [[1, 0, 0]] }] });
    expect(() => store.set('', pontos(1))).toThrow(/plugin/);
    expect(() => store.set('dev.x', { kind: 'points', points: [[0, 0]] } as never)).toThrow();
  });

  it('limita a quantidade de plugins com sobreposição', () => {
    const store = new OverlayStore({ maxPlugins: 1 });
    store.set('dev.a', pontos(1));
    expect(() => store.set('dev.b', pontos(2))).toThrow(/limite de 1/);
    // O mesmo plugin pode trocar a sobreposição livremente.
    expect(store.set('dev.a', pontos(3))).toBe(2);
    store.clear('dev.a');
    expect(store.set('dev.b', pontos(4))).toBe(4);
  });

  it('entries é estável até a próxima mudança e subscribe avisa (e isola erro de assinante)', () => {
    const store = new OverlayStore();
    let chamadas = 0;
    const off1 = store.subscribe(() => {
      chamadas += 1;
      throw new Error('assinante quebrado');
    });
    const off2 = store.subscribe(() => {
      chamadas += 1;
    });
    store.set('dev.a', pontos(1));
    const a = store.entries();
    expect(store.entries()).toBe(a);
    expect(chamadas).toBe(2);
    store.set('dev.a', pontos(2));
    expect(store.entries()).not.toBe(a);
    expect(chamadas).toBe(4);
    store.clear('nao-existe');
    expect(chamadas).toBe(4);
    off1();
    off2();
    store.clear('dev.a');
    expect(chamadas).toBe(4);
    store.clearAll();
    expect(store.version()).toBe(3);
  });

  it('combina camadas e legendas de todos os plugins', () => {
    const store = new OverlayStore();
    store.set('dev.a', {
      layers: [{ kind: 'elements', colors: { w1: '#ff0000' } }],
      legend: { title: 'A', items: [{ color: '#ff0000', label: 'A1', value: 1 }] },
    });
    expect(combinedOverlays(store).legend).toEqual({ title: 'A', items: [{ color: '#ff0000', label: 'A1', value: 1 }] });
    store.set('dev.b', {
      layers: [{ kind: 'lines', segments: [[[0, 0, 0], [1, 0, 0]]] }],
      legend: { title: 'B', items: [{ color: '#00ff00', label: 'B1' }] },
    });
    const c = combinedOverlays(store);
    expect(c.pluginIds).toEqual(['dev.a', 'dev.b']);
    expect(c.layers.map((l) => l.kind)).toEqual(['elements', 'lines']);
    expect(c.legends.map((l) => l.pluginId)).toEqual(['dev.a', 'dev.b']);
    expect(c.legend).toEqual({
      items: [
        { color: '#ff0000', label: 'A1', value: 1 },
        { color: '#00ff00', label: 'B1' },
      ],
    });
    // Cópia defensiva: mutar o combinado não afeta o store.
    (c.layers[0] as { colors: Record<string, string> }).colors.w1 = '#000000';
    expect((store.get('dev.a')!.layers[0] as { colors: Record<string, string> }).colors.w1).toBe('#ff0000');
  });

  it('exporta o registro global e a lista pronta para o render', () => {
    overlayStore.clearAll();
    try {
      overlayStore.set('dev.global', pontos(7));
      const entries = overlayEntriesForRender();
      expect(entries).toBe(overlayStore.entries());
      expect(entries.some((e) => e.pluginId === 'dev.global')).toBe(true);
    } finally {
      overlayStore.clearAll();
    }
    expect(overlayEntriesForRender()).toEqual([]);
  });
});
