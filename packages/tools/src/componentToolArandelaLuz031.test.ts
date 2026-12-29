import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { caixaDoComponente, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ resolucoes: 0, resolvidos: [] as string[] }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
  };
});

/*
 * Ficha elet-fix-arandela: `fam_luz_arandela` (com luz) recebe `hInst` (padrão 1900 mm) e desloca corpo, difusor, luz e
 * ligações; a base nasce a 1,90 m após inserir. Projeto salvo sem `hInst` continua resolvendo pelo valor padrão, e a
 * inserção/movimento num cenário grande não recalcula os outros componentes. Números literais, em metros no motor.
 */

const FAMILIA = 'fam_luz_arandela';

function carregar(ctx: ReturnType<typeof makeEnv>, familia: Familia): void {
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
  ctx.options.componentFamilyId = familia.id;
  ctx.options.componentTypeId = null;
}

function componentes(p: Project): Component[] {
  return Object.values(p.elements).filter(isComponent);
}

function componente(id: string, familyId: string, x: number, y: number, values?: Record<string, number>): Component {
  return {
    id,
    kind: 'component',
    familyId,
    typeId: null,
    levelId: 'lv_0',
    order: 1,
    x,
    y,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: id,
    ...(values ? { values } : {}),
  };
}

function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
}

describe('arandela de parede (com luz): altura de instalação', () => {
  it('nasce com a base a 1900 mm após inserir e mantém L/A/P e luz acima do topo', () => {
    const ctx = makeEnv();
    carregar(ctx, familiaDaBiblioteca(FAMILIA)!);
    tool('component', ctx.env).click(P(1, 2));
    const novo = componentes(ctx.store.project).find((c) => c.familyId === FAMILIA)!;
    expect(novo).toBeDefined();
    expect(novo.z).toBe(0);
    const caixa = caixaDoComponente(ctx.store.project, novo)!;
    expect(caixa).not.toBeNull();
    expect(caixa.min[2]).toBeCloseTo(1.9, 6);
    expect(caixa.max[2]).toBeCloseTo(2.1, 6);
    expect(caixa.max[0] - caixa.min[0]).toBeCloseTo(0.12, 6);
    expect(caixa.max[1] - caixa.min[1]).toBeCloseTo(0.08, 6);
    const luz = familiaDaBiblioteca(FAMILIA)!.luz!.posicaoLocalMm!;
    expect(luz.z).toBe(2110);
    expect(luz.z).toBeGreaterThan(2100);
  });

  it('projeto salvo sem hInst no componente resolve pelo padrão 1900 mm sem erro', () => {
    const f = familiaDaBiblioteca(FAMILIA)!;
    const p = createEmptyProject('arandela-salva');
    p.componentFamilies = { [FAMILIA]: structuredClone(f) };
    const antigo = componente('a1', FAMILIA, 1, 2);
    p.elements.a1 = antigo;
    const r = resolverComponente(p, antigo);
    expect(r.erros).toEqual([]);
    const caixa = caixaDoComponente(p, antigo, r)!;
    expect(caixa.min[2]).toBeCloseTo(1.9, 6);
    expect(caixa.max[2]).toBeCloseTo(2.1, 6);
    const forca = ligacoesDoComponenteNoMundo(r, antigo).find((l) => l.id === 'forca')!;
    expect(forca.posicao[2]).toBeCloseTo(2.1, 6);
  });

  it('hInst editado desloca corpo, difusor e ligações (1200 mm: base 1,2 m, topo 1,4 m)', () => {
    const f = familiaDaBiblioteca(FAMILIA)!;
    const p = createEmptyProject('arandela-hinst');
    p.componentFamilies = { [FAMILIA]: structuredClone(f) };
    const c = componente('a2', FAMILIA, 1, 2, { hInst: 1200 });
    p.elements.a2 = c;
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const caixa = caixaDoComponente(p, c, r)!;
    expect(caixa.min[2]).toBeCloseTo(1.2, 6);
    expect(caixa.max[2]).toBeCloseTo(1.4, 6);
    const forca = ligacoesDoComponenteNoMundo(r, c).find((l) => l.id === 'forca')!;
    expect(forca.posicao[2]).toBeCloseTo(1.4, 6);
  });
});

function cenarioGrande(n = 300): ReturnType<typeof makeEnv> {
  const p = createEmptyProject('arandela-luz-grande');
  const f = familiaDaBiblioteca(FAMILIA)!;
  p.componentFamilies = { [FAMILIA]: structuredClone(f) };
  for (let i = 0; i < n; i++) {
    p.elements[`c${i}`] = {
      ...componente(`c${i}`, FAMILIA, (i % 20) * 2 + 1, Math.floor(i / 20) * 2 + 1),
      order: i + 1,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('fluidez da arandela de parede (com luz) em cenário grande (300 componentes)', () => {
  it('inserir e mover um não recalcula os outros; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: 300 }, (_, i) => `c${i}`);
    carregar(ctx, familiaDaBiblioteca(FAMILIA)!);
    const insercao = tool('component', ctx.env);
    insercao.move(P(50, 50));
    const antes = ids.map((id) => ctx.store.project.elements[id] as Component);
    zera();
    const tIns = performance.now();
    insercao.click(P(50, 50));
    const msIns = performance.now() - tIns;
    const novo = componentes(ctx.store.project).find((c) => !ids.includes(c.id))!;
    expect(novo).toBeDefined();
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(ids.map((id) => ctx.store.project.elements[id])).toEqual(antes);
    expect(msIns).toBeLessThan(5000);

    ctx.env.setSelection(['c0']);
    const aquecimento = tool('move', ctx.env);
    aquecimento.move?.(P(1, 1));
    zera();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    for (let k = 1; k <= 30; k++) {
      mover.move?.(P(1 + k * 0.01, 1 + k * 0.005));
      mover.preview();
    }
    clickAt(mover, 1.3, 1.15);
    const msMove = performance.now() - tMove;
    const c0 = ctx.store.project.elements.c0 as Component;
    expect([c0.x, c0.y]).not.toEqual([1, 1]);
    expect(espiao.resolvidos.filter((id) => id !== 'c0')).toEqual([]);
    expect(ids.slice(1).map((id) => ctx.store.project.elements[id])).toEqual(antes.slice(1));
    expect(msMove).toBeLessThan(5000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] arandela luz 300: inserir ${msIns.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
  }, 60_000);
});
