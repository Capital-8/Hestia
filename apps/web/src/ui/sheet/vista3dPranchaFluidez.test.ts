import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  interface Slot {
    value?: unknown;
    deps?: unknown[];
    prevDeps?: unknown[];
    cleanup?: void | (() => void);
    mounted?: boolean;
    fn?: () => void | (() => void);
  }
  let slots: Slot[] = [];
  let cursor = 0;
  let effects: Slot[] = [];
  const sameDeps = (a: unknown[] | undefined, b: unknown[] | undefined): boolean =>
    a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const slot = (): Slot => (slots[cursor++] ??= {});
  return {
    reset() { slots = []; cursor = 0; effects = []; },
    begin() { cursor = 0; effects = []; },
    end() {
      for (const s of effects) {
        if (s.mounted && sameDeps(s.deps, s.prevDeps)) continue;
        if (typeof s.cleanup === 'function') s.cleanup();
        s.cleanup = undefined;
        s.mounted = true;
        s.prevDeps = s.deps;
        s.cleanup = s.fn?.();
      }
    },
    unmount() {
      for (const s of slots) {
        if (typeof s.cleanup === 'function') s.cleanup();
        s.cleanup = undefined;
        s.mounted = false;
      }
    },
    useState(initial: unknown) {
      const s = slot();
      if (!('value' in s)) s.value = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      const set = (next: unknown) => {
        s.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(s.value) : next;
      };
      return [s.value, set];
    },
    useRef(initial: unknown) {
      const s = slot();
      if (!('value' in s)) s.value = { current: initial };
      return s.value as { current: unknown };
    },
    useMemo(fn: () => unknown, deps: unknown[]) {
      const s = slot();
      if (!s.mounted || !sameDeps(s.deps, deps)) {
        s.value = fn();
        s.deps = deps;
        s.mounted = true;
      }
      return s.value;
    },
    useCallback<T>(fn: T, deps: unknown[]) {
      const s = slot();
      if (!s.mounted || !sameDeps(s.deps, deps)) {
        s.value = fn;
        s.deps = deps;
        s.mounted = true;
      }
      return s.value as T;
    },
    useEffect(fn: () => void | (() => void), deps?: unknown[]) {
      const s = slot();
      s.fn = fn;
      s.deps = deps;
      effects.push(s);
    },
  };
});

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: (initial: unknown) => harness.useState(initial),
    useRef: (initial: unknown) => harness.useRef(initial),
    useMemo: (fn: () => unknown, deps: unknown[]) => harness.useMemo(fn, deps),
    useCallback: <T,>(fn: T, deps: unknown[]) => harness.useCallback(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => harness.useEffect(fn, deps),
  };
});

import { ProjectStore, createEmptyProject, makeWall, type Project, type SheetViewport } from '@hestia/model';
import { assinaturaCenaVista3d, limparCacheVista3d, type ViewportParts } from '@hestia/render';
import {
  DE_CANVAS_SHEET,
  EN_CANVAS_SHEET,
  ES_CANVAS_SHEET,
  FR_CANVAS_SHEET,
  IT_CANVAS_SHEET,
  PL_CANVAS_SHEET,
  PT_CANVAS_SHEET,
} from '../../editor/i18n/areas/canvas-sheet.ts';
import { criarConstrutorLayerStrings } from './SheetGroupContent.tsx';
import { fatiasDoGrupoSvg } from './sheetSvgSlices.tsx';
import {
  encerrarVista3dWorker,
  limparCacheVista3dWorker,
  useVista3dAsync as executarVista3dAsync,
} from './vista3dCliente.ts';

class WorkerFalso {
  static ultimo: WorkerFalso | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  readonly mensagens: Array<Record<string, unknown>> = [];
  terminated = false;
  constructor() { WorkerFalso.ultimo = this; }
  postMessage(msg: Record<string, unknown>): void { this.mensagens.push(msg); }
  terminate(): void { this.terminated = true; }
  responder(data: Record<string, unknown>): void { this.onmessage?.({ data }); }
}

const VP: SheetViewport = {
  id: 'vp_3d',
  view: { kind: '3d' },
  at: { x: 10, y: 10 },
  size: { w: 200, h: 150 },
  scale: 100,
};

function projetoSimples(dx = 0): Project {
  const p = createEmptyProject();
  const s = new ProjectStore(p);
  s.exec({
    type: 'addWall',
    wall: makeWall({
      id: 'w1',
      typeId: 'wt_alv14',
      levelId: 'lv_0',
      a: { x: dx, y: 0 },
      b: { x: 4 + dx, y: 0 },
    }),
  });
  return s.project;
}

let workerOriginal: unknown;
let rafOriginal: unknown;
let cancelRafOriginal: unknown;

beforeEach(() => {
  workerOriginal = (globalThis as { Worker?: unknown }).Worker;
  rafOriginal = (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
  cancelRafOriginal = (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
  (globalThis as { Worker?: unknown }).Worker = WorkerFalso;
  // Executa rAF de forma síncrona neste teste para despachar mensagens determinísticas.
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (cb: () => void) => {
    cb();
    return 1;
  };
  (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = () => undefined;
  WorkerFalso.ultimo = null;
  limparCacheVista3dWorker();
  limparCacheVista3d();
  harness.reset();
});

afterEach(() => {
  harness.unmount();
  encerrarVista3dWorker();
  limparCacheVista3dWorker();
  limparCacheVista3d();
  (globalThis as { Worker?: unknown }).Worker = workerOriginal;
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = rafOriginal;
  (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = cancelRafOriginal;
});

describe('fluidez e segurança da vista 3D na prancha', () => {
  it('cvs_preparing_3d existe e não está vazia nos 7 idiomas', () => {
    const tabelas = [
      PT_CANVAS_SHEET,
      EN_CANVAS_SHEET,
      ES_CANVAS_SHEET,
      DE_CANVAS_SHEET,
      FR_CANVAS_SHEET,
      IT_CANVAS_SHEET,
      PL_CANVAS_SHEET,
    ];
    for (const tab of tabelas) {
      expect(typeof tab.cvs_preparing_3d).toBe('string');
      expect(tab.cvs_preparing_3d.trim().length).toBeGreaterThan(3);
    }
  });

  it('construtor de LayerStrings cede em fatias e preserva todos os subcaminhos', () => {
    const g: ViewportParts = {
      fills: [],
      paths: Array.from({ length: 120 }, (_, i) => ({
        pts: [{ x: i * 0.1, y: 0 }, { x: i * 0.1 + 1, y: 10 }],
        closed: false,
        widthMm: 0.18 + (i % 5) * 0.05,
        color: i % 2 === 0 ? '#16181c' : '#555555',
      })),
      texts: [],
    };
    const construtor = criarConstrutorLayerStrings(g, 300);
    let chamadas = 0;
    while (construtor.avancar(0)) {
      chamadas++;
      if (chamadas > 5000) break;
    }
    expect(construtor.concluido).toBe(true);
    expect(chamadas).toBeGreaterThan(1);
    const st = construtor.resultado!;
    const totalSub = st.runs.reduce((acc, r) => acc + (r.d.match(/M/g)?.length ?? 0), 0);
    expect(totalSub).toBe(g.paths.length);
    const fatias = fatiasDoGrupoSvg(st, g, 1, 2, 100);
    expect(fatias.length).toBeGreaterThan(1);
    const totalItens = fatias.reduce((acc, f) => acc + f.length, 0);
    expect(totalItens).toBe(st.runs.length);
  });

  it('descarta resposta antiga quando há edição durante o cálculo', () => {
    const p1 = projetoSimples(0);
    const p2 = projetoSimples(1);
    let res: ReturnType<typeof executarVista3dAsync>;
    const vps = [VP];
    const render = (p: Project, versao: number) => {
      harness.begin();
      res = executarVista3dAsync(p, versao, vps);
      harness.end();
      return res;
    };

    const r1 = render(p1, 1);
    expect(r1.pendente).toBe(true);
    const w = WorkerFalso.ultimo!;
    const ped1 = w.mensagens[0]!;

    // Edita antes da resposta 1 chegar: novo pedido deve substituir o antigo.
    render(p2, 2);
    expect(w.mensagens.length).toBe(2);
    const ped2 = w.mensagens[1]!;

    // Resposta atrasada do pedido 1 deve ser ignorada.
    w.responder({
      id: ped1.id,
      versao: 1,
      itens: [{
        viewportId: VP.id,
        chave: JSON.stringify([VP.id, VP.view, VP.at.x, VP.at.y, VP.size.w, VP.size.h, VP.scale]),
        sig3d: assinaturaCenaVista3d(p1, false),
        segs: new Float32Array([0, 0, 10, 10]),
        redes: [],
      }],
      erro: null,
    });
    expect(render(p2, 2).resolverVista3d?.(VP)).toBeNull();

    // Resposta do pedido 2 é aceita e libera a vista 3D completa.
    w.responder({
      id: ped2.id,
      versao: 2,
      itens: [{
        viewportId: VP.id,
        chave: JSON.stringify([VP.id, VP.view, VP.at.x, VP.at.y, VP.size.w, VP.size.h, VP.scale]),
        sig3d: assinaturaCenaVista3d(p2, false),
        segs: new Float32Array([5, 5, 25, 25]),
        redes: [],
      }],
      erro: null,
    });
    const rFinal = render(p2, 2);
    expect(rFinal.pendente).toBe(false);
    expect(rFinal.resolverVista3d?.(VP)?.paths.length).toBe(1);
  });

  it('troca de projeto no meio do cálculo descarta resultado do projeto anterior', () => {
    const p1 = projetoSimples(0);
    let res: ReturnType<typeof executarVista3dAsync>;
    harness.begin();
    res = executarVista3dAsync(p1, 1, [VP]);
    harness.end();
    expect(res.pendente).toBe(true);
    const w = WorkerFalso.ultimo!;
    const ped1 = w.mensagens[0]!;
    const sig1 = assinaturaCenaVista3d(p1, false);

    // Simula fechamento/troca de projeto enquanto o worker ainda está processando.
    encerrarVista3dWorker();
    limparCacheVista3dWorker();
    expect(w.terminated).toBe(true);

    // Mesmo que o worker antigo entregasse uma mensagem tardia, ela é descartada pela geração.
    w.responder({
      id: ped1.id,
      versao: 1,
      itens: [{
        viewportId: VP.id,
        chave: JSON.stringify([VP.id, VP.view, VP.at.x, VP.at.y, VP.size.w, VP.size.h, VP.scale]),
        sig3d: sig1,
        segs: new Float32Array([1, 2, 3, 4]),
        redes: [],
      }],
      erro: null,
    });

    harness.begin();
    res = executarVista3dAsync(p1, 1, [VP]);
    harness.end();
    expect(res.resolverVista3d?.(VP)).toBeNull();
    expect(res.pendente).toBe(true);
  });

  it('envia caixasAlteradas e apenas ResolvedLevel alterado apos edicao no worker quente', () => {
    const pBase = projetoSimples(0);
    const p1Dois: Project = { ...pBase, levels: [...pBase.levels, { ...pBase.levels[0]!, id: 'lv_1', elevation: 3 }] };
    const st = new ProjectStore(p1Dois);
    st.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'translate', d: { x: 0.25, y: 0 } } });
    const p2Dois = st.project;
    const rn0 = { levelId: 'lv_0' } as never;
    const rn0Novo = { levelId: 'lv_0', mudou: true } as never;
    const rn1 = { levelId: 'lv_1' } as never;
    let atual: Record<string, unknown> = { lv_0: rn0, lv_1: rn1 };
    const obter = (id: string) => (atual[id] as never) ?? null;

    harness.begin();
    executarVista3dAsync(p1Dois, 1, [VP], obter);
    harness.end();
    const w = WorkerFalso.ultimo!;
    expect(w.mensagens.length).toBe(1);
    const ped1 = w.mensagens[0]!;
    expect(ped1.resetResolvidos).toBe(true);
    expect(Object.keys((ped1.resolvedPorNivel as Record<string, unknown>) ?? {})).toEqual(['lv_0', 'lv_1']);

    // Responde o 1º pedido e edita w1 (apenas lv_0 muda).
    atual = { lv_0: rn0Novo, lv_1: rn1 };
    harness.begin();
    executarVista3dAsync(p2Dois, 2, [VP], obter);
    harness.end();
    expect(w.mensagens.length).toBe(2);
    const ped2 = w.mensagens[1]!;
    expect(ped2.resetResolvidos).toBeUndefined();
    expect(ped2.caixasAlteradas).toBeInstanceOf(Float32Array);
    expect((ped2.caixasAlteradas as Float32Array).length).toBe(6);
    expect(Object.keys((ped2.resolvedPorNivel as Record<string, unknown>) ?? {})).toEqual(['lv_0']);
  });
});
