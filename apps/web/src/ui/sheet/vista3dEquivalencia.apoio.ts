/**
 * Apoio dos testes de equivalência da vista 3D: liga o gancho do cliente ao servidor REAL do worker no mesmo processo
 * (mensagens copiadas por `structuredClone`, como entre threads) e monta a referência calculada do zero.
 */
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import type { ResolvedLevel } from '@hestia/engine';
import {
  createEmptyProject,
  makeFloor,
  makeGuardaCorpo,
  makeRoof,
  makeTerrain,
  makeWall,
  type Element,
  type Id,
  type Project,
  type SheetViewport,
} from '@hestia/model';
import type { ViewportParts } from '@hestia/render';

export interface Ganchos {
  reset(): void;
  begin(): void;
  end(): void;
  unmount(): void;
}

/**
 * Vista de frente (olhando para +y), um pouco de cima: o que está perto de y=0 esconde o que está no fundo. O azimute
 * não é exato de propósito: raio rasante a uma face decide conforme a árvore de busca, e a comparação é entre árvores.
 */
export const VP_FRENTE: SheetViewport = {
  id: 'vp_frente',
  view: { kind: '3d', camera: { azimuth: -Math.PI / 2 - 0.013, elevation: 0.15, distance: 40, target: { x: 15, y: 3, z: 4 }, ortho: true } },
  at: { x: 10, y: 10 },
  size: { w: 380, h: 220 },
  scale: 100,
};
export const VP_CANTO: SheetViewport = {
  id: 'vp_canto',
  view: { kind: '3d', camera: { azimuth: -Math.PI / 2 - 0.6, elevation: 0.5, distance: 45, target: { x: 15, y: 3, z: 3 }, ortho: false } },
  at: { x: 10, y: 240 },
  size: { w: 300, h: 180 },
  scale: 100,
};
/** A mesma vista de frente, escondendo um anteparo e uma categoria: o desenho sai do projeto recortado para ela. */
export const VP_OCULTA: SheetViewport = {
  ...VP_FRENTE,
  id: 'vp_oculta',
  view: { ...(VP_FRENTE.view as Extract<SheetViewport['view'], { kind: '3d' }>), hidden: { elements: ['a1'], categories: ['railing'] } },
};
/** Mora numa folha de hidráulica: é desenhada pelo caminho isométrico (sem o motor por partes). */
export const VP_ISO: SheetViewport = { ...VP_CANTO, id: 'vp_iso' };

function folha(id: string, discipline: string, viewports: SheetViewport[]): NonNullable<Project['sheets']>[number] {
  return {
    id,
    number: id,
    name: id,
    size: 'A1',
    orientation: 'landscape',
    margin: 10,
    discipline,
    titleBlock: { project: 'T', client: '', author: '', date: '25/12/2026', revision: '0' },
    viewports,
  };
}

export function comElemento(p: Project, e: Omit<Element, 'order'>): Project {
  const anterior = p.elements[e.id];
  const order = (anterior as { order?: number } | undefined)?.order ?? p.nextOrder;
  return { ...p, elements: { ...p.elements, [e.id]: { ...e, order } as Element }, nextOrder: Math.max(p.nextOrder, order + 1) };
}
export function semElemento(p: Project, id: Id): Project {
  const elements = { ...p.elements };
  delete elements[id];
  return { ...p, elements };
}
export function mudarElemento<T extends Element>(p: Project, id: Id, f: (e: T) => Partial<T>): Project {
  const e = p.elements[id] as T | undefined;
  return e ? comElemento(p, { ...e, ...f(e) }) : p;
}
export function moverParede(p: Project, id: Id, dx: number, dy: number): Project {
  return mudarElemento<Extract<Element, { kind: 'wall' }>>(p, id, (w) => ({ a: { x: w.a.x + dx, y: w.a.y + dy }, b: { x: w.b.x + dx, y: w.b.y + dy } }));
}
/** Muda a espessura da primeira camada de um tipo de piso, laje ou telhado. */
export function espessura(p: Project, colecao: 'floorTypes' | 'slabTypes' | 'roofTypes' | 'wallTypes', tipoId: Id, m: number): Project {
  const tipos = p[colecao] as Record<Id, { layers: { thickness: number }[] }>;
  const t = tipos[tipoId]!;
  const layers = t.layers.map((l, i) => (i === 0 ? { ...l, thickness: m } : l));
  return { ...p, [colecao]: { ...tipos, [tipoId]: { ...t, layers } } };
}

export const retangulo = (x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Fundo alto em y=10 (com divisórias), anteparos baixos na frente, piso no nível de cima, telhado, guarda-corpo e terreno. */
export function cenaBase(): Project {
  let p = createEmptyProject();
  const parede = (id: string, levelId: string, x0: number, y0: number, x1: number, y1: number, height = 2.8): void => {
    p = comElemento(p, makeWall({ id, typeId: 'wt_alv14', levelId, a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, height }));
  };
  parede('fundo', 'lv_0', 0, 10, 30, 10, 12);
  for (let i = 1; i <= 6; i++) parede(`div${i}`, 'lv_0', i * 4.5, 8, i * 4.5, 10, 10);
  parede('a1', 'lv_0', 2, 0, 6, 0);
  parede('a2', 'lv_0', 24, 0, 28, 0);
  parede('c1', 'lv_1', 20, 3, 23, 3);
  p = comElemento(p, { kind: 'window', id: 'j1', typeId: 'ot_j120', hostId: 'fundo', offset: 8, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Omit<Element, 'order'>);
  p = comElemento(p, makeFloor({ id: 'piso', typeId: 'ft_ceram', levelId: 'lv_1', boundary: retangulo(1, -2, 9, 0) }));
  p = comElemento(p, makeRoof({ id: 'telhado', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: retangulo(11, 2, 18, 6) }));
  p = comElemento(
    p,
    makeGuardaCorpo({
      id: 'gc',
      typeId: 'gct_balaustres',
      levelId: 'lv_1',
      hospedeiro: { tipo: 'manual', uso: 'livre', caminho: [{ x: 12, y: -1, dz: 0 }, { x: 16, y: -1, dz: 0 }], fechado: false, ladoDeslocamento: 'centro' },
    }),
  );
  p = comElemento(p, makeTerrain({ id: 'terreno', levelId: 'lv_0', pontos: [-4, -6, -1, 34, -6, -1, 34, 14, -1, -4, 14, -1] }));
  p = { ...p, sheets: [folha('f_arq', 'arquitetura', [VP_FRENTE, VP_CANTO, VP_OCULTA]), folha('f_hid', 'hidraulica', [VP_ISO])] };
  return p;
}

export const DESPACHO = { fatiaA: true, fatiaB: true, sombra: false };

export async function lerWasm(): Promise<ArrayBuffer> {
  const b = readFileSync(new URL('../../../../../packages/geom/assets/geom_wasm.wasm', import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

interface RespostaDoServidor {
  id: number;
  erro: string | null;
}

/** Sobe um cliente e um servidor novos (módulos reiniciados), como ao abrir o programa. */
export async function novoAmbiente(ganchos: Ganchos, incremental = false) {
  vi.resetModules();
  const respostas: RespostaDoServidor[] = [];
  const fila: unknown[] = [];
  const clientes: WorkerLocal[] = [];
  class WorkerLocal {
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    constructor() {
      clientes.push(this);
    }
    postMessage(msg: unknown): void {
      fila.push(structuredClone(msg));
    }
    terminate(): void {}
  }
  const g = globalThis as unknown as Record<string, unknown>;
  g.Worker = WorkerLocal;
  g.WorkerGlobalScope = class {
    static [Symbol.hasInstance](): boolean {
      return true;
    }
  };
  g.onmessage = null;
  g.postMessage = (msg: RespostaDoServidor): void => {
    const copia = structuredClone(msg);
    respostas.push(copia);
    clientes.at(-1)?.onmessage?.({ data: copia });
  };
  const geom = await import('@hestia/geom');
  const bytes = await lerWasm();
  await geom.carregarVista3dWasm(bytes);
  // O mesmo despacho do programa: sem ele guarda-corpo, cortina e massa não têm malha.
  const engine = await import('@hestia/engine');
  await engine.iniciarDespachoKernel(DESPACHO, async () => bytes.slice(0));
  const render = await import('@hestia/render');
  await import('./vista3dWorker.ts');
  const worker = await import('./vista3dCliente.ts');
  const tipos = await import('./vista3dTipos.ts');
  if (incremental) tipos.CHAVE_VISTA3D.incremental = true;

  const { useVista3dAsync: executarGancho } = worker;

  const porProjeto = new WeakMap<Project, Map<Id, ResolvedLevel>>();
  const resolver = (p: Project, id: Id): ResolvedLevel => {
    let m = porProjeto.get(p);
    if (!m) porProjeto.set(p, (m = new Map()));
    let r = m.get(id);
    if (!r) m.set(id, (r = engine.resolveLevel(p, id)));
    return r;
  };
  const versoes = new WeakMap<Project, number>();
  let versao = 0;
  ganchos.reset();

  /** Uma renderização do gancho (o pedido sai, sem esperar a resposta: a próxima cancela esta, como na tela). */
  const pedir = (p: Project, vps: readonly SheetViewport[], obter?: ((id: Id) => ResolvedLevel | null) | undefined) => {
    let v = versoes.get(p);
    if (v === undefined) versoes.set(p, (v = ++versao));
    const fn = obter ?? ((id: Id) => resolver(p, id));
    ganchos.begin();
    const r = executarGancho(p, v, vps, fn);
    ganchos.end();
    return r;
  };
  /** Entrega ao servidor tudo o que está na fila e espera ele terminar. */
  const drenar = async (): Promise<void> => {
    while (fila.length > 0) {
      const lote = fila.splice(0);
      const onmessage = g.onmessage as (ev: { data: unknown }) => void;
      for (const data of lote) onmessage({ data });
      for (let i = 0; i < 3; i++) await new Promise<void>((ok) => setTimeout(ok, 0));
    }
  };
  const desenhar = async (p: Project, vps: readonly SheetViewport[], obter?: (id: Id) => ResolvedLevel | null) => {
    pedir(p, vps, obter);
    await drenar();
    const r = pedir(p, vps, obter);
    return vps.map((vp) => r.resolverVista3d?.(vp) ?? null);
  };

  /**
   * Cálculo do zero (cena nova, sem nada guardado), pelo caminho de sempre em uma peça só. Sobre uma CÓPIA do projeto: o
   * objeto original já foi resolvido pelo "editor" do teste e levaria junto o que está memorizado por identidade.
   */
  const doZero = (p: Project, vp: SheetViewport): ViewportParts => {
    render.limparCacheVista3d();
    const r = render.vista3dParts(structuredClone(p), vp);
    render.limparCacheVista3d();
    return r;
  };

  return {
    render,
    chave: tipos.CHAVE_VISTA3D,
    pedir,
    drenar,
    desenhar,
    doZero,
    resolver,
    respostas,
    encerrar: (): void => {
      ganchos.unmount();
      worker.encerrarVista3dWorker();
      worker.limparCacheVista3dWorker();
    },
  };
}
export type Ambiente = Awaited<ReturnType<typeof novoAmbiente>>;

/** Multiconjunto canônico dos traços (µm no papel, sem sentido), contando repetidos. */
export function canon(parts: ViewportParts): string[] {
  const r = (v: number): number => Math.round(v * 1000);
  return parts.paths
    .map((p) => {
      let [x0, y0, x1, y1] = [r(p.pts[0]!.x), r(p.pts[0]!.y), r(p.pts[1]!.x), r(p.pts[1]!.y)];
      if (x1 < x0 || (x1 === x0 && y1 < y0)) [x0, y0, x1, y1] = [x1, y1, x0, y0];
      return `${x0},${y0},${x1},${y1},${p.color},${p.widthMm}`;
    })
    .sort();
}

/** Quantos traços sobram de cada lado. */
export function diferenca(tela: ViewportParts, referencia: ViewportParts): { sobram: number; faltam: number } {
  const conta = new Map<string, number>();
  for (const s of canon(tela)) conta.set(s, (conta.get(s) ?? 0) + 1);
  for (const s of canon(referencia)) conta.set(s, (conta.get(s) ?? 0) - 1);
  let sobram = 0;
  let faltam = 0;
  for (const n of conta.values()) {
    if (n > 0) sobram += n;
    else faltam -= n;
  }
  return { sobram, faltam };
}
