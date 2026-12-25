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
import { Materiais3D } from '../model3d/materiais3d.ts';
import { descartarTexturasMobiliario, obterTexturasAcabamento } from '../model3d/texturasMobiliario.ts';
import { SectionFrame } from '../section/frame.ts';
import { LIGHT } from '../plan/types.ts';
import { PlanScene } from '../plan/gpuPlan.ts';
import { hatchTexture } from '../plan/hatchTexture.ts';
import { versoesDaPlanta } from '../plan/versoesPlanta.ts';
import { limparCachePlanView } from '../plan/view.ts';
import { view3dOf } from '@hestia/model';
import type { SectionResult } from '@hestia/engine';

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

  it('Materiais3D clona texturas globais e nao retem listener dispose no singleton apos dispose()', () => {
    descartarTexturasMobiliario();
    const globalTex = obterTexturasAcabamento('comp_carvalho')!;
    const mats = new Materiais3D();
    mats.marco = { view: { ...view3dOf({}), style: 'shaded' }, dark: false };
    const mat = mats.face({
      id: 'comp_carvalho',
      name: 'Carvalho',
      color: '#a07040',
      opacity: 1,
      gloss: 0.2,
      category: 'wood',
      hatch: 'none',
    } as never, 'generic') as THREE.MeshLambertMaterial;
    expect(mat.map).toBeDefined();
    expect(mat.map).not.toBe(globalTex.map);
    const onDispose = vi.fn();
    mat.map!.addEventListener('dispose', onDispose);
    mats.dispose();
    expect(onDispose).toHaveBeenCalledTimes(1);
    const listenersGlobal = (globalTex.map as unknown as { _listeners?: { dispose?: unknown[] } })._listeners?.dispose?.length ?? 0;
    expect(listenersGlobal).toBe(0);
    descartarTexturasMobiliario();
  });

  it('hatchTexture guarda so dados no modulo e PlanScene e dona da textura, uma por padrao, descartada no dispose', () => {
    const dados = hatchTexture('gravel');
    expect('textura' in dados).toBe(false);
    expect(dados.data).toBeInstanceOf(Float32Array);
    expect(hatchTexture('gravel')).toBe(dados);
    const quad = [[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }]];
    const dl = {
      background: '#ffffff',
      fills: [
        { polygons: [quad], color: '#cccccc', alpha: 1, hatch: { kind: 'gravel' as const, color: '#333333' } },
        { polygons: [quad], color: '#dddddd', alpha: 1, hatch: { kind: 'gravel' as const, color: '#444444' } },
      ],
      strokes: [],
      labels: [],
    };
    const vp = { cx: 0, cy: 0, zoom: 10, width: 400, height: 300 };
    const vistas = new Set<object>();
    const descartadas: number[] = [];
    let vivas = 0;
    for (let i = 0; i < 5; i++) {
      const cena = new PlanScene();
      cena.setDrawList(dl, vp);
      const texturas = (cena.scene.children as { children?: unknown[] }[])
        .flatMap((g) => (g.children ?? []) as { material?: { uniforms?: { uFam?: { value?: unknown } } } }[])
        .map((m) => m.material?.uniforms?.uFam?.value)
        .filter((t): t is { addEventListener: (tipo: string, fn: () => void) => void } => t !== undefined && t !== null && typeof (t as { addEventListener?: unknown }).addEventListener === 'function');
      expect(texturas.length, `ciclo ${i}`).toBeGreaterThan(0);
      // Duas cores do mesmo padrão: um único material por cor, mas a MESMA textura do padrão dentro da cena.
      for (const t of texturas) expect(t).toBe(texturas[0]);
      expect(vistas.has(texturas[0]!)).toBe(false);
      vistas.add(texturas[0]!);
      vivas += 1;
      texturas[0]!.addEventListener('dispose', () => {
        vivas -= 1;
        descartadas.push(i);
      });
      cena.dispose();
      expect(vivas, `renderer antigo retido no ciclo ${i}`).toBe(0);
    }
    expect(descartadas).toEqual([0, 1, 2, 3, 4]);
  });

  it('limparCachePlanView solta o ultimo projeto das versoes sem mudar o contrato nem repetir o contador', () => {
    limparCachePlanView();
    const p1 = createEmptyProject('pt');
    const levelId = p1.levels[0]!.id;
    const v1 = versoesDaPlanta(p1);
    const r1 = { id: 'r_1', kind: 'railing' as const, levelId } as unknown as (typeof p1.elements)[string];
    const p2: Project = { ...p1, elements: { ...p1.elements, r_1: r1 } };
    const v2 = versoesDaPlanta(p2);
    expect(v2.resto).toBe(v1.resto);
    expect(v2.global).toBe(v1.global);
    expect(v2.massa).toBe(v1.massa);
    const doNivel = v2.porNivel.get(levelId)!;
    expect(doNivel).toBeGreaterThan(Math.max(v1.resto, v1.global, v1.massa));
    const maxAntes = Math.max(v1.resto, v1.global, v1.massa, doNivel);
    limparCachePlanView();
    const depois = versoesDaPlanta(p2);
    expect(depois).not.toBe(v2);
    expect(depois.resto).toBeGreaterThan(maxAntes);
    expect(depois.global).toBeGreaterThan(depois.resto);
    expect(depois.massa).toBeGreaterThan(depois.global);
    limparCachePlanView();
  });

  it('SectionFrame descarta versoes obsoletas do mesmo sectionId quando o Project muda', () => {
    const sf = new SectionFrame();
    const p1 = createEmptyProject('pt');
    const p2 = { ...p1, elements: { ...p1.elements } };
    const sec1 = { cut: [], beyond: [], openings: [], membranes: [], silhouette: [], levels: [], zMin: 0, zMax: 3, length: 5 } as unknown as SectionResult;
    const sec2 = { cut: [], beyond: [], openings: [], membranes: [], silhouette: [], levels: [], zMin: 0, zMax: 3, length: 5 } as unknown as SectionResult;
    const vp = { cx: 0, cy: 0, zoom: 10, width: 800, height: 600 };
    sf.drawList({ project: p1, version: 1, sectionId: 'sec_0', section: sec1, theme: LIGHT, dark: false, showGrid: false }, vp, true);
    sf.drawList({ project: p2, version: 2, sectionId: 'sec_0', section: sec2, theme: LIGHT, dark: false, showGrid: false }, vp, true);
    const cache = (sf as unknown as { cache: Map<string, unknown> }).cache;
    expect(cache.size).toBe(1);
    sf.reset();
  });
});
