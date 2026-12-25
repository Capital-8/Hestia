import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { createEmptyProject, type Project } from '@hestia/model';
import { wrap } from './contexto.ts';
import { SigCache } from '../sheet/cache.ts';
import { cachedViewportParts, sheetCacheStats } from '../sheet/partsCache.ts';
import type { ViewportParts } from '../sheet/types.ts';
import {
  bytesCacheSecoesIncrementais,
  calcularCorteDaVista,
  limparSecoesIncrementais,
  TETO_BYTES_SECOES,
} from '@hestia/engine';
import {
  guardarPartesVista3dCache,
  limparCacheVista3d,
  obterPartesVista3dCache,
  TETO_PARTES_BYTES,
} from '../sheet/vista3dCache.ts';

function criarRendererFalso() {
  const listeners = new Map<string, Set<EventListener>>();
  const canvas = {
    addEventListener: (tipo: string, fn: EventListener) => {
      let s = listeners.get(tipo);
      if (!s) listeners.set(tipo, (s = new Set()));
      s.add(fn);
    },
    removeEventListener: (tipo: string, fn: EventListener) => {
      listeners.get(tipo)?.delete(fn);
    },
    dispatch: (tipo: string) => {
      for (const fn of [...(listeners.get(tipo) ?? [])]) {
        fn({ preventDefault: () => undefined } as unknown as Event);
      }
    },
    listenerCount: (tipo: string) => listeners.get(tipo)?.size ?? 0,
  };
  const loseContext = vi.fn();
  const restoreContext = vi.fn();
  const gl = {
    isContextLost: () => false,
    getExtension: (nome: string) => (nome === 'WEBGL_lose_context' ? { loseContext, restoreContext } : null),
  };
  const renderer = {
    domElement: canvas,
    getContext: () => gl,
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
  } as unknown as THREE.WebGLRenderer;
  return { renderer, canvas, loseContext, restoreContext };
}

function partesGrandes(qtdSegmentos: number): ViewportParts {
  const paths = Array.from({ length: qtdSegmentos }, (_, i) => ({
    pts: [
      { x: i, y: 0 },
      { x: i + 1, y: 1 },
    ],
    closed: false,
    widthMm: 0.18,
    color: '#000000',
  }));
  return { fills: [], paths, texts: [], dims: [], markers: [] } as unknown as ViewportParts;
}

describe('retencao de contexto WebGL e limites por bytes nos caches', () => {
  it('dispose remove listener webglcontextlost, perde contexto sem disparar onLost e solta callbacks', () => {
    const { renderer, canvas, loseContext } = criarRendererFalso();
    const ctx = wrap(renderer, 'webgl2');
    const onLost = vi.fn();
    const onRestored = vi.fn();
    ctx.onLost(onLost);
    ctx.onRestored(onRestored);
    expect(canvas.listenerCount('webglcontextlost')).toBe(1);

    ctx.dispose();

    expect(canvas.listenerCount('webglcontextlost')).toBe(0);
    expect(loseContext).toHaveBeenCalledTimes(1);
    // Mesmo que o navegador emita webglcontextlost apos dispose, onLost nao pode ser chamado.
    canvas.dispatch('webglcontextlost');
    expect(onLost).not.toHaveBeenCalled();
  });

  it('SigCache expulsa entradas LRU ao ultrapassar o teto em bytes', () => {
    const cache = new SigCache<{ bytes: number }>(100, 1000, (v) => v.bytes);
    cache.set('a', ['v1'], { bytes: 450 });
    cache.set('b', ['v1'], { bytes: 450 });
    cache.set('c', ['v1'], { bytes: 450 });
    expect(cache.size).toBe(2);
    expect(cache.bytes).toBe(900);
    expect(cache.has('a', ['v1'])).toBe(false);
    expect(cache.has('b', ['v1'])).toBe(true);
    expect(cache.has('c', ['v1'])).toBe(true);
  });

  it('partsCache aplica limite em bytes e expoe bytes em sheetCacheStats', () => {
    sheetCacheStats.clear();
    const p = createEmptyProject('pt');
    const grande = partesGrandes(500);
    const vp = {
      id: 'vp_a',
      view: { kind: 'plan' as const, levelId: p.levels[0]!.id },
      at: { x: 0, y: 0 },
      size: { w: 100, h: 100 },
      scale: 50,
    };
    cachedViewportParts(p, vp, 'pt', () => grande);
    const st = sheetCacheStats.parts() as { hits: number; misses: number; size: number; bytes?: number };
    expect(typeof st.bytes).toBe('number');
    expect(st.bytes!).toBeGreaterThan(0);
    sheetCacheStats.clear();
  });

  it('vista3dCache expulsa partes antigas ao ultrapassar TETO_PARTES_BYTES', () => {
    limparCacheVista3d();
    expect(TETO_PARTES_BYTES).toBeGreaterThan(0);
    // Cada segmento pesa >= 32 bytes (2 pontos x 16); 300_000 segmentos ~= 9.6 MB+
    const p = partesGrandes(300_000);
    for (let i = 0; i < 6; i++) guardarPartesVista3dCache(`k_${i}`, p);
    expect(obterPartesVista3dCache('k_0')).toBeUndefined();
    expect(obterPartesVista3dCache('k_5')).toBeDefined();
    limparCacheVista3d();
  });

  it('SecaoIncremental expoe bytesCacheSecoesIncrementais e TETO_BYTES_SECOES', () => {
    limparSecoesIncrementais();
    expect(TETO_BYTES_SECOES).toBeGreaterThan(0);
    const p: Project = createEmptyProject('pt');
    p.views = [
      { id: 'sec_b', kind: 'section', name: 'Corte', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, depth: 5 },
    ];
    calcularCorteDaVista(p, 'sec_b');
    expect(bytesCacheSecoesIncrementais()).toBeGreaterThan(0);
    limparSecoesIncrementais();
    expect(bytesCacheSecoesIncrementais()).toBe(0);
  });
});
