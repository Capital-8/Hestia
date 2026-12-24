import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  interface Slot {
    kind: string;
    value?: unknown;
    deps?: unknown[];
    prevDeps?: unknown[];
    cleanup?: void | (() => void);
    mounted?: boolean;
    fn?: () => void | (() => void);
  }
  let slots: Slot[] = [];
  let cursor = 0;
  let renderEffects: Slot[] = [];
  const sameDeps = (a: unknown[] | undefined, b: unknown[] | undefined): boolean =>
    a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const slot = (kind: string): Slot => {
    const i = cursor++;
    const s = (slots[i] ??= { kind });
    return s;
  };
  const runEffects = (): void => {
    for (const s of renderEffects) {
      const mudou = !s.mounted || !sameDeps(s.deps, s.prevDeps);
      if (!mudou) continue;
      if (typeof s.cleanup === 'function') s.cleanup();
      s.cleanup = undefined;
      s.mounted = true;
      s.prevDeps = s.deps;
      s.cleanup = s.fn?.();
    }
  };
  return {
    reset() {
      slots = [];
      cursor = 0;
      renderEffects = [];
    },
    begin() {
      cursor = 0;
      renderEffects = [];
    },
    end() {
      runEffects();
    },
    unmount() {
      for (const s of slots) {
        if (typeof s.cleanup === 'function') s.cleanup();
        s.cleanup = undefined;
        s.mounted = false;
      }
    },
    useState(initial: unknown): unknown {
      const s = slot('state');
      if (!('value' in s)) s.value = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      const set = (next: unknown): void => {
        s.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(s.value) : next;
      };
      return [s.value, set];
    },
    useRef(initial: unknown): { current: unknown } {
      const s = slot('ref');
      if (!('value' in s)) s.value = { current: initial };
      return s.value as { current: unknown };
    },
    useMemo(fn: () => unknown, deps: unknown[]): unknown {
      const s = slot('memo');
      if (!s.mounted || !sameDeps(s.deps, deps)) {
        s.value = fn();
        s.deps = deps;
        s.mounted = true;
      }
      return s.value;
    },
    useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
      const s = slot('effect');
      s.fn = fn;
      s.deps = deps;
      renderEffects.push(s);
    },
    useSyncExternalStore(subscribe: (f: () => void) => () => void, getSnapshot: () => unknown): unknown {
      const s = slot('external');
      const atual = getSnapshot();
      s.fn = () => subscribe(() => undefined);
      s.deps = [subscribe];
      renderEffects.push(s);
      return atual;
    },
  };
});

vi.mock('react', () => ({
  useState: (initial: unknown) => harness.useState(initial),
  useRef: (initial: unknown) => harness.useRef(initial),
  useMemo: (fn: () => unknown, deps: unknown[]) => harness.useMemo(fn, deps),
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => harness.useEffect(fn, deps),
  useSyncExternalStore: (subscribe: (f: () => void) => () => void, getSnapshot: () => unknown) => harness.useSyncExternalStore(subscribe, getSnapshot),
}));

import {
  definirGerenciadorDoKernel, gerenciadorDoKernel, prepararKernelEmNode, projetoTerreno, servicoTerreno,
} from '@hestia/engine';
import { makeWall, ProjectStore, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import {
  assinaturaDoKernelDoDesenho, sheetCacheStats, temViewportPartsCached,
} from '@hestia/render';
import { packViewportParts } from './sheetPartsPack.ts';
import {
  ControleDoWorkerDePrancha, encerrarSheetPartsWorker, TEMPO_ESPERA_RECUSA_MS,
  useSheetPartsAsync as executarSheetPartsAsync,
} from './sheetPartsWorker.ts';

class WorkerFalso {
  static ultimo: WorkerFalso | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  readonly mensagens: Array<Record<string, unknown>> = [];
  terminated = false;
  constructor() {
    WorkerFalso.ultimo = this;
  }
  postMessage(msg: Record<string, unknown>): void {
    this.mensagens.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
  responder(data: Record<string, unknown>): void {
    this.onmessage?.({ data });
  }
}

const VAZIO = packViewportParts({ fills: [], paths: [], texts: [] }).payload;

function cenario(): { p: Project; sheet: Sheet; sheet2: Sheet; vp: SheetViewport } {
  const s = new ProjectStore(projetoTerreno('T2'));
  const levelId = s.project.levels[0]!.id;
  const pts = [
    { x: 6, y: 6 },
    { x: 14, y: 6 },
    { x: 14, y: 14 },
    { x: 6, y: 14 },
  ];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId, a, b, locationLine: 'finishInterior' }) });
  });
  const vp: SheetViewport = {
    id: 'vp_planta',
    view: { kind: 'plan', levelId },
    at: { x: 20, y: 20 },
    size: { w: 200, h: 160 },
    scale: 100,
  };
  const carimbo = { project: 'Espera', client: '', author: '', date: '24/12/2026', revision: '0' };
  const sheet: Sheet = {
    id: 'sh_espera_1', number: 'A-101', name: 'Espera', size: 'A1', orientation: 'landscape', margin: 10, titleBlock: carimbo, viewports: [vp],
  };
  const sheet2: Sheet = { ...sheet, id: 'sh_espera_2', number: 'A-102', name: 'Outra', viewports: [vp] };
  return { p: s.project, sheet, sheet2, vp };
}

function montarHook(p: Project, sheet: Sheet): {
  renderizar: (novo?: { sheet?: Sheet }) => { workerAtivo: boolean; revisao: number; pendente: boolean };
  unmount: () => void;
} {
  let args = { p, versao: 1, sheet, lang: 'pt' as const };
  let resultado = { workerAtivo: true, revisao: 0, pendente: false };
  harness.reset();
  const renderizarHook = (novo?: { sheet?: Sheet }): typeof resultado => {
    if (novo?.sheet) args = { ...args, sheet: novo.sheet };
    harness.begin();
    resultado = executarSheetPartsAsync(args.p, args.versao, args.sheet, args.lang);
    harness.end();
    return resultado;
  };
  renderizarHook();
  return { renderizar: (novo) => renderizarHook(novo), unmount: () => harness.unmount() };
}

let gerReal: ReturnType<typeof gerenciadorDoKernel> = null;
let workerOriginal: unknown;

beforeEach(() => {
  vi.useFakeTimers();
  sheetCacheStats.clear();
  prepararKernelEmNode();
  gerReal = gerenciadorDoKernel();
  workerOriginal = (globalThis as { Worker?: unknown }).Worker;
  (globalThis as { Worker?: unknown }).Worker = WorkerFalso;
  WorkerFalso.ultimo = null;
});

afterEach(() => {
  encerrarSheetPartsWorker();
  (globalThis as { Worker?: unknown }).Worker = workerOriginal;
  if (gerReal?.ligado) definirGerenciadorDoKernel(gerReal);
  else definirGerenciadorDoKernel(null);
  vi.restoreAllMocks();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('espera única da prancha pesada', () => {
  it('falha permanente de serviço da tela: após o limite monta na tela, sem laço, e volta ao worker na troca de assinatura', () => {
    const { p, vp } = cenario();
    const espiao = vi.spyOn(servicoTerreno(), 'pronto').mockReturnValue(false);
    definirGerenciadorDoKernel(null);
    const assinaturaCarregando = assinaturaDoKernelDoDesenho();
    expect(assinaturaCarregando).not.toBe('111111');
    const chave = `1|0|${vp.id}`;
    const controle = new ControleDoWorkerDePrancha({ aoEsgotarEspera: () => undefined });
    expect(controle.podeTentar(chave, assinaturaCarregando)).toBe(true);
    controle.registrarTentativa(chave, assinaturaCarregando);
    // Worker responde pronto; a tela continua sem o serviço, então a assinatura nunca muda sozinha.
    expect(controle.aoRecusar(chave, 'assinatura', {
      assinaturaNoEnvio: assinaturaCarregando, assinaturaAgora: assinaturaCarregando, kernelPronto: false, falhaDaTela: false,
    }).desligarWorker).toBe(false);
    expect(controle.deveMontarNaTela(assinaturaCarregando)).toBe(false);
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS - 1);
    expect(controle.deveMontarNaTela(assinaturaCarregando)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(controle.deveMontarNaTela(assinaturaCarregando)).toBe(true);
    expect(controle.podeTentar(chave, assinaturaCarregando)).toBe(false);
    expect(controle.podeTentar(chave, assinaturaCarregando)).toBe(false);
    // Assinatura muda depois: sai do caminho da tela e admite nova tentativa no worker.
    espiao.mockRestore();
    definirGerenciadorDoKernel(gerReal);
    const assinaturaPronta = assinaturaDoKernelDoDesenho();
    expect(assinaturaPronta).toBe('111111');
    expect(controle.deveMontarNaTela(assinaturaPronta)).toBe(false);
    expect(controle.podeTentar(chave, assinaturaPronta)).toBe(true);
    void p;
  });

  it('sinal real de falha permanente do serviço monta na tela sem esperar o limite', () => {
    const { p, vp } = cenario();
    const espiao = vi.spyOn(servicoTerreno(), 'pronto').mockReturnValue(false);
    const assinatura = assinaturaDoKernelDoDesenho();
    expect(assinatura).not.toBe('111111');
    const chave = `1|0|${vp.id}`;
    const controle = new ControleDoWorkerDePrancha();
    controle.registrarTentativa(chave, assinatura);
    controle.aoRecusar(chave, 'assinatura', {
      assinaturaNoEnvio: assinatura, assinaturaAgora: assinatura, kernelPronto: false,
    });
    expect(controle.deveMontarNaTela(assinatura)).toBe(true);
    expect(controle.estaEsperando(chave)).toBe(false);
    espiao.mockRestore();
    void p;
  });

  it('recusa vazio com kernel quebrado também vence o limite e monta na tela', () => {
    const { p, sheet } = cenario();
    definirGerenciadorDoKernel(null);
    const h = montarHook(p, sheet);
    expect(h.renderizar().workerAtivo).toBe(true);
    const worker = WorkerFalso.ultimo!;
    const pedido = worker.mensagens[0]!;
    const assinatura = assinaturaDoKernelDoDesenho();
    worker.responder({ id: pedido.id, versao: pedido.versao, tipo: 'vista', vpId: 'vp_planta', kernelSig: assinatura, packed: VAZIO });
    expect(h.renderizar().workerAtivo).toBe(true);
    expect(worker.mensagens).toHaveLength(1);
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS);
    const depois = h.renderizar();
    expect(depois.workerAtivo).toBe(false);
    expect(depois.pendente).toBe(false);
    // Sem laço: nada mais foi pedido ao worker enquanto a assinatura não muda.
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS * 2);
    h.renderizar();
    expect(worker.mensagens).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('carregamento lento que termina antes do limite continua no worker e não monta na tela', () => {
    const { p, sheet } = cenario();
    definirGerenciadorDoKernel(null);
    const h = montarHook(p, sheet);
    const worker = WorkerFalso.ultimo!;
    const pedido = worker.mensagens[0]!;
    const carregando = assinaturaDoKernelDoDesenho();
    worker.responder({ id: pedido.id, versao: pedido.versao, tipo: 'vista', vpId: 'vp_planta', kernelSig: '111111', packed: VAZIO });
    expect(h.renderizar().workerAtivo).toBe(true);
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS / 2);
    expect(h.renderizar().workerAtivo).toBe(true);
    // Kernel termina de carregar com sucesso: assinatura muda, worker é chamado de novo e aceito.
    definirGerenciadorDoKernel(gerReal);
    expect(assinaturaDoKernelDoDesenho()).toBe('111111');
    expect(assinaturaDoKernelDoDesenho()).not.toBe(carregando);
    h.renderizar();
    expect(worker.mensagens).toHaveLength(2);
    const pedido2 = worker.mensagens[1]!;
    worker.responder({ id: pedido2.id, versao: pedido2.versao, tipo: 'vista', vpId: 'vp_planta', kernelSig: '111111', packed: VAZIO });
    expect(h.renderizar().workerAtivo).toBe(true);
    expect(temViewportPartsCached(p, sheet.viewports[0]!, 'pt')).toBe(true);
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS);
    expect(h.renderizar().workerAtivo).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('troca de prancha durante a espera cancela o temporizador antigo; ao desmontar também limpa', () => {
    const { p, sheet, sheet2 } = cenario();
    definirGerenciadorDoKernel(null);
    const h = montarHook(p, sheet);
    const worker = WorkerFalso.ultimo!;
    const pedido = worker.mensagens[0]!;
    const carregando = assinaturaDoKernelDoDesenho();
    worker.responder({ id: pedido.id, versao: pedido.versao, tipo: 'vista', vpId: 'vp_planta', kernelSig: '111111', packed: VAZIO });
    h.renderizar();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS / 4);
    // Troca de prancha: limpa o temporizador da espera antiga e começa a nova sem herdar o vencimento.
    h.renderizar({ sheet: sheet2 });
    expect(vi.getTimerCount()).toBe(0);
    expect(worker.mensagens).toHaveLength(2);
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS * 2);
    const naOutra = h.renderizar();
    expect(naOutra.workerAtivo).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    // Recusa na prancha nova agenda um temporizador; desmontar cancela tudo.
    const pedidoNovo = worker.mensagens[1]!;
    worker.responder({ id: pedidoNovo.id, versao: pedidoNovo.versao, tipo: 'vista', vpId: 'vp_planta', kernelSig: carregando, packed: VAZIO });
    h.renderizar();
    expect(vi.getTimerCount()).toBe(1);
    h.unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(TEMPO_ESPERA_RECUSA_MS * 2);
    expect(vi.getTimerCount()).toBe(0);
    void sheet2;
  });
});
