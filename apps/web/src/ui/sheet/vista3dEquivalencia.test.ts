/**
 * A vista 3D depois de editar tem de ser igual à calculada do zero, passando pelo protocolo real do worker.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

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

// No processo de teste não há URL para o worker baixar o kernel: o despacho é iniciado pelos bytes em `novoAmbiente`.
vi.mock('../../editor/preferenciasKernel.ts', () => ({ configDoDespacho: () => ({ fatiaA: true, fatiaB: true, sombra: false }) }));

import { makeColumn, makeLevel, makeWall, view3dOf, type Project } from '@hestia/model';
import {
  VP_CANTO,
  VP_FRENTE,
  VP_ISO,
  VP_OCULTA,
  cenaBase,
  comElemento,
  diferenca,
  espessura,
  moverParede,
  mudarElemento,
  novoAmbiente,
  retangulo,
  semElemento,
  type Ambiente,
} from './vista3dEquivalencia.apoio.ts';

const IGUAL = { sobram: 0, faltam: 0 };
let amb: Ambiente;

type Um = <T>(lista: readonly T[]) => T;

/** Uma edição sorteada: mover, apagar, criar, trocar tipo, mudar altura, mudar tipos, níveis, visibilidade, desfazer... */
function umaEdicao(p: Project, acaso: () => number, um: Um, entre: (a: number, b: number) => number, passo: number): [string, Project] {
  const idsDe = (kind: string): string[] => Object.values(p.elements).filter((e) => e.kind === kind).map((e) => e.id);
  const parede = (): string => um(idsDe('wall'));
  const paredeNova = (q: Project): Project => {
    const x = entre(0, 26);
    const y = entre(-3, 8);
    const levelId = um(q.levels).id;
    return comElemento(q, makeWall({ id: `n${passo}`, typeId: um(['wt_alv14', 'wt_ext19']), levelId, a: { x, y }, b: { x: x + entre(1, 5), y: y + um([0, 0, 2]) }, height: entre(2, 7) }));
  };
  const edicoes: Array<[string, () => Project]> = [
    ['mover parede', () => moverParede(p, parede(), entre(-6, 6), um([0, 0, entre(-2, 2)]))],
    ['mover parede', () => moverParede(p, parede(), entre(-6, 6), 0)],
    ['apagar', () => semElemento(p, um(Object.keys(p.elements).filter((id) => id !== 'fundo')))],
    ['criar parede', () => paredeNova(p)],
    ['trocar tipo da parede', () => mudarElemento(p, parede(), () => ({ typeId: um(['wt_alv9', 'wt_ext19', 'wt_conc15', 'wt_alv14']) }))],
    ['altura da parede', () => mudarElemento(p, parede(), () => ({ height: entre(1, 9) }) as never)],
    ['espessura do piso', () => espessura(p, 'floorTypes', 'ft_ceram', entre(0.05, 2.5))],
    ['espessura do tipo de parede', () => espessura(p, 'wallTypes', 'wt_alv14', entre(0.01, 0.6))],
    ['piso junto com parede', () => moverParede(espessura(p, 'floorTypes', 'ft_ceram', entre(0.05, 2.5)), parede(), entre(-3, 3), 0)],
    ['inclinação do telhado', () => mudarElemento(p, 'telhado', () => ({ edgeSlopes: Array<number>(4).fill(um([30, 120, 600])) }) as never)],
    ['mover piso', () => mudarElemento(p, 'piso', () => ({ boundary: retangulo(entre(0, 20), -2, 28, entre(0, 1)) }) as never)],
    ['altura do guarda-corpo', () => mudarElemento(p, 'gc', () => ({ altura: entre(0.8, 2.5) }) as never)],
    ['terreno', () => mudarElemento(p, 'terreno', () => ({ pontos: [-4, -6, entre(-1, 1.5), 34, -6, entre(-1, 1.5), 34, 14, -1, -4, 14, -1] }) as never)],
    ['mover guarda-corpo', () => {
      const y = entre(-3, 1);
      return mudarElemento(p, 'gc', () => ({ hospedeiro: { tipo: 'manual', uso: 'livre', caminho: [{ x: 12, y, dz: 0 }, { x: entre(14, 19), y, dz: 0 }], fechado: false, ladoDeslocamento: 'centro' } }) as never);
    }],
    ['planta do terreno', () => mudarElemento(p, 'terreno', () => ({ pontos: [entre(-9, -2), -6, -1, entre(31, 40), -6, -1, 34, entre(11, 18), -1, -4, 14, -1] }) as never)],
    ['mover janela', () => mudarElemento(p, 'j1', () => ({ offset: entre(2, 27) }) as never)],
    ['pilar', () => comElemento(p, makeColumn({ id: 'pilar', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: entre(1, 28), y: entre(-2, 7) }, height: entre(2, 8) }))],
    ['cota do nível', () => ({ ...p, levels: p.levels.map((l) => (l.id === 'lv_1' ? { ...l, elevation: um([2.6, 3, 4]) } : l)) })],
    ['criar ou tirar nível', () => (p.levels.length > 2 ? { ...p, levels: p.levels.slice(0, 2), elements: Object.fromEntries(Object.entries(p.elements).filter(([, e]) => (e as { levelId?: string }).levelId !== 'lv_2')) } : { ...p, levels: [...p.levels, makeLevel({ id: 'lv_2', name: 'Nível 3', elevation: 6 })] })],
    ['esconder categoria', () => esconder(p, um(['wall', 'floor', 'roof', 'window', 'railing', 'site'] as const))],
    ['cor do material', () => ({ ...p, materials: { ...p.materials, mat_tinta: { ...p.materials.mat_tinta!, color: um(['#112233', '#445566']) } } })],
    ['desfazer', () => p],
    ['desfazer', () => p],
    ['refazer', () => p],
  ];
  const [nome, f] = um(edicoes);
  return [nome, acaso() < 0.25 && nome !== 'desfazer' && nome !== 'refazer' ? moverParede(f(), 'fundo', 0, um([-0.5, 0.5])) : f()];
}

function esconder(p: Project, categoria: 'wall' | 'floor' | 'roof' | 'window' | 'railing' | 'site'): Project {
  const v = view3dOf(p);
  const visivel = v.overrides[categoria]?.visible !== false;
  return { ...p, view3d: { ...v, overrides: { ...v.overrides, [categoria]: { visible: !visivel, transparency: 0, halftone: false } } } };
}

async function conferir(p: Project, vps = [VP_FRENTE]): Promise<void> {
  amb.respostas.length = 0;
  const tela = await amb.desenhar(p, vps);
  expect(amb.respostas.map((r) => r.erro).filter(Boolean)).toEqual([]);
  vps.forEach((vp, i) => {
    expect(tela[i], vp.id).not.toBeNull();
    expect(diferenca(tela[i]!, amb.doZero(p, vp)), vp.id).toEqual(IGUAL);
  });
}

afterEach(() => {
  amb.encerrar();
  vi.unstubAllGlobals();
});

describe('vista 3D: nunca fica desatualizada', { timeout: 60_000 }, () => {
  it('a referência do zero bate na primeira abertura', async () => {
    amb = await novoAmbiente(harness);
    await conferir(cenaBase(), [VP_FRENTE, VP_CANTO]);
    await conferir(cenaBase(), [VP_ISO]);
  });


  it('1a: edição desenhada só em vista isométrica não se perde', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0);
    const p1 = moverParede(p0, 'a1', 9, 0);
    await conferir(p1, [VP_ISO]);
    await conferir(moverParede(p1, 'a2', -2, 0));
  });

  it('1b: exceção no worker não deixa linha antiga', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0);
    const p1 = moverParede(p0, 'a1', 9, 0);
    await amb.desenhar(p1, [VP_FRENTE], (id) => ({ levelId: id }) as never);
    expect(amb.respostas.at(-1)!.erro).not.toBeNull();
    await conferir(moverParede(p1, 'a2', -2, 0));
  });

  it('2: nível resolvido coletado da memória não continua em uso no worker', async () => {
    let coletado = false;
    class RefColetavel<T extends object> {
      constructor(private readonly alvo: T) {}
      deref(): T | undefined {
        return coletado && !('schemaVersion' in this.alvo) ? undefined : this.alvo;
      }
    }
    vi.stubGlobal('WeakRef', RefColetavel);
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0);
    coletado = true;
    const p1 = moverParede(p0, 'a1', 9, 0);
    const [tela] = await amb.desenhar(p1, [VP_FRENTE], () => null);
    expect(diferenca(tela!, amb.doZero(p1, VP_FRENTE))).toEqual(IGUAL);
  });

  it('3: recálculo total pendente não é trocado pela caixa da edição seguinte', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0);
    const p1 = espessura(p0, 'floorTypes', 'ft_ceram', 2.5);
    amb.pedir(p1, [VP_FRENTE]);
    await conferir(moverParede(p1, 'a2', -2, 0));
  });

  it('4: tipo de piso e parede na mesma edição', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0);
    await conferir(moverParede(espessura(p0, 'floorTypes', 'ft_ceram', 2.5), 'a2', -2, 0));
  });

  it('5: geometria que passa da caixa estimada do elemento (telhado muito inclinado)', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0, [VP_FRENTE]);
    await conferir(mudarElemento(p0, 'telhado', () => ({ edgeSlopes: [600, 600, 600, 600], slopePercent: 600 }) as never));
  });

  it('6a: guarda-corpo editado (parte global) é redesenhado', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0);
    await conferir(mudarElemento(p0, 'gc', () => ({ altura: 2.2 }) as never));
  });

  it('6c: vista que oculta elementos acompanha as edições, junto de outra que não oculta', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0, [VP_OCULTA, VP_FRENTE]);
    const p1 = moverParede(p0, 'a1', 9, 0);
    await conferir(p1, [VP_OCULTA, VP_FRENTE]);
    await conferir(moverParede(p1, 'a2', -2, 0), [VP_OCULTA]);
  });

  it('7: a vista que oculta a parede que recorta o piso não deixa o recorte dela para a vista seguinte', async () => {
    amb = await novoAmbiente(harness);
    await conferir(cenaBase());
    await conferir(espessura(cenaBase(), 'floorTypes', 'ft_ceram', 1.2), [VP_OCULTA, VP_FRENTE]);
  });

  it('6b: terreno editado é redesenhado', async () => {
    amb = await novoAmbiente(harness);
    const p0 = cenaBase();
    await conferir(p0);
    await conferir(mudarElemento(p0, 'terreno', () => ({ pontos: [-4, -6, 1.5, 34, -6, 1.5, 34, 14, -1, -4, 14, -1] }) as never));
  });
});

/** Sorteio com semente fixa (mulberry32): a mesma sequência em qualquer máquina. */
function sorteio(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `HESTIA_EQUIVALENCIA=semente_inicial:quantidade` roda muitas sequências (busca de falhas); na suíte, poucas.
const [PRIMEIRA, QUANTAS] = (process.env.HESTIA_EQUIVALENCIA ?? '1:4').split(':').map(Number) as [number, number];
const PASSOS = 14;
// Por omissão, o caminho que o programa usa. `HESTIA_INCREMENTAL=1` liga o incremental, para investigá-lo.
const INCREMENTAL = process.env.HESTIA_INCREMENTAL === '1';

describe('vista 3D: chave do cálculo incremental', { timeout: 60_000 }, () => {
  const parede = (p: Project, id: string, x: number): Project =>
    comElemento(p, makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x, y: 4 }, b: { x: x + 1, y: 4 }, height: 0.5 }));
  const diag = (): { stats: { arestasReaproveitadas: number } | null } => (amb.respostas.at(-1) as unknown as { diag: { stats: { arestasReaproveitadas: number } | null } }).diag;

  it('o programa recalcula a cena inteira: o motor por partes não é chamado', async () => {
    amb = await novoAmbiente(harness);
    expect(amb.chave.incremental).toBe(false);
    const motor = vi.spyOn(amb.render.MotorPartesVista3d.prototype, 'atualizarProjeto');
    const p0 = cenaBase();
    await conferir(p0, [VP_FRENTE, VP_CANTO]);
    await conferir(parede(p0, 'eco1', 10), [VP_FRENTE, VP_CANTO]);
    expect(motor).not.toHaveBeenCalled();
    expect(diag().stats).toBeNull();
    motor.mockRestore();
  });

  it('ligada, a segunda de duas edições pequenas sai do caminho incremental', async () => {
    amb = await novoAmbiente(harness, true);
    const p0 = parede(cenaBase(), 'eco1', 10);
    await conferir(cenaBase());
    await conferir(p0);
    await conferir(parede(p0, 'eco2', 13));
    expect(diag().stats!.arestasReaproveitadas).toBeGreaterThan(0);
  });
});

describe('vista 3D: equivalência em sequências sorteadas de edições', { timeout: 120_000 }, () => {
  for (let semente = PRIMEIRA; semente < PRIMEIRA + QUANTAS; semente++) {
    it(`semente ${semente}`, async () => {
      amb = await novoAmbiente(harness, INCREMENTAL);
      const acaso = sorteio(semente);
      const um = <T,>(lista: readonly T[]): T => lista[Math.floor(acaso() * lista.length)]!;
      const entre = (a: number, b: number): number => Math.round((a + acaso() * (b - a)) * 10) / 10;
      const passos: string[] = [];
      const historico: Project[] = [cenaBase()];
      let cursor = 0;
      await conferir(historico[0]!);

      for (let passo = 0; passo < PASSOS; passo++) {
        const atual = historico[cursor]!;
        const [nome, novo] = umaEdicao(atual, acaso, um, entre, passo);
        passos.push(nome);
        if (nome === 'desfazer') cursor = Math.max(0, cursor - 1);
        else if (nome === 'refazer') cursor = Math.min(historico.length - 1, cursor + 1);
        else {
          historico.length = cursor + 1;
          historico.push(novo);
          cursor++;
        }
        const p = historico[cursor]!;
        const depois = acaso();
        if (depois < 0.15) {
          passos.push('sem desenhar');
          continue;
        }
        const camera = um([VP_FRENTE, VP_FRENTE, VP_CANTO]);
        const vps = um([[VP_FRENTE], [VP_FRENTE], [VP_FRENTE], [camera], [VP_FRENTE, VP_CANTO], [VP_ISO], [VP_OCULTA], [VP_OCULTA, VP_FRENTE]]);
        if (depois < 0.3) {
          passos.push('pedido cancelado');
          amb.pedir(p, vps);
          continue;
        }
        const semResolvido = acaso() < 0.2 ? um(p.levels).id : null;
        passos.push(`desenhar ${vps.map((v) => v.id).join('+')}${semResolvido ? ` sem ${semResolvido}` : ''}`);
        const obter = semResolvido ? (id: string) => (id === semResolvido ? null : amb.resolver(p, id)) : undefined;
        amb.respostas.length = 0;
        const tela = await amb.desenhar(p, vps, obter);
        const trilha = passos.join(' > ');
        expect(amb.respostas.map((r) => r.erro).filter(Boolean), trilha).toEqual([]);
        vps.forEach((vp, i) => {
          expect(tela[i], trilha).not.toBeNull();
          expect(diferenca(tela[i]!, amb.doZero(p, vp)), `${vp.id}: ${trilha}`).toEqual(IGUAL);
        });
      }
      await conferir(historico[cursor]!);
    });
  }
});
