import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  ProjectStore,
  setSectionSegmentLength,
  simplifySectionVertices,
  type Command,
  type SectionView,
} from '@hestia/model';
import { t } from './i18n.ts';
import { makeEnv, P, tool } from './testEnv.ts';
import { gripHoldAt } from './selectGrips.ts';

const VIEW: SectionView = {
  id: 'v1',
  name: 'Corte segmentado',
  kind: 'section',
  a: { x: 0, y: 0 },
  b: { x: 8, y: 0 },
  vertices: [{ x: 4, y: 0 }, { x: 4, y: 3 }],
  depth: 4,
};

const OTHER: SectionView = { id: 'v2', name: 'Corte outro', kind: 'section', a: { x: 0, y: 8 }, b: { x: 6, y: 8 }, depth: 4 };

function withViews(view: SectionView = VIEW) {
  const ctx = makeEnv(new ProjectStore(createEmptyProject('pt')));
  ctx.store.exec({ type: 'addView', view });
  ctx.store.exec({ type: 'addView', view: OTHER });
  ctx.env.setSelection(['v1']);
  return { ...ctx, view };
}

const viewOf = (store: ProjectStore, id = 'v1'): SectionView => store.project.views.find((v) => v.id === id)!;

/** Conta comandos gravados (um comando = uma edição no projeto). */
function contarEscritas(env: ReturnType<typeof makeEnv>['env']): { total: () => number } {
  const original = env.exec;
  let total = 0;
  env.exec = (cmd: Command) => {
    total += 1;
    original(cmd);
  };
  return { total: () => total };
}

describe('regressão do corte segmentado: distância digitada nas alças', () => {
  it('vértice de linha segmentada: digitar a distância durante o arraste grava na direção do cursor, em um passo', () => {
    const ctx = withViews();
    const escritas = contarEscritas(ctx.env);
    const t0 = tool('select', ctx.env);
    const handle = gripHoldAt(ctx.env, { x: 4, y: 3 })!;
    expect(handle).toBeTruthy();

    t0.move(P(4, 3));
    t0.down!(P(4, 3));
    t0.drag!(P(4, 4.5));
    expect(t0.inputPrompt()).toBe(t('pt', 'tl_inp_length'));
    expect(escritas.total()).toBe(0);

    expect(t0.type('2')).toBe(true);
    expect(escritas.total()).toBe(1);
    t0.up!(P(4, 4.5));
    expect(escritas.total()).toBe(1);

    const v = viewOf(ctx.store);
    expect(v.a).toEqual({ x: 0, y: 0 });
    expect(v.b).toEqual({ x: 8, y: 0 });
    expect(v.vertices).toHaveLength(2);
    expect(v.vertices![0]!.x).toBeCloseTo(4, 6);
    expect(v.vertices![0]!.y).toBeCloseTo(0, 6);
    expect(v.vertices![1]!.x).toBeCloseTo(4, 6);
    expect(v.vertices![1]!.y).toBeCloseTo(5, 6);
    expect(viewOf(ctx.store, 'v2')).toEqual(OTHER);

    ctx.store.undo();
    expect(viewOf(ctx.store)).toEqual(VIEW);
    expect(viewOf(ctx.store, 'v2')).toEqual(OTHER);
  });

  it('degrau novo em linha segmentada: digitar a distância grava só a perpendicular, sem soltar mudar de novo', () => {
    const ctx = withViews();
    const escritas = contarEscritas(ctx.env);
    const t0 = tool('select', ctx.env);
    // 1/4 do primeiro trecho (0,0)->(4,0).
    t0.move(P(1, 0));
    t0.down!(P(1, 0));
    t0.drag!(P(1, 1.2));
    expect(t0.inputPrompt()).toBe(t('pt', 'tl_inp_length'));
    expect(escritas.total()).toBe(0);

    expect(t0.type('0,8')).toBe(true);
    expect(escritas.total()).toBe(1);
    t0.up!(P(1, 1.2));
    expect(escritas.total()).toBe(1);

    const v = viewOf(ctx.store);
    expect(v.a!.x).toBeCloseTo(0, 6);
    expect(v.a!.y).toBeCloseTo(0.8, 6);
    expect(v.b).toEqual({ x: 8, y: 0 });
    expect(v.vertices).toHaveLength(4);
    expect(v.vertices![0]!.x).toBeCloseTo(1, 6);
    expect(v.vertices![0]!.y).toBeCloseTo(0.8, 6);
    expect(v.vertices![1]!.x).toBeCloseTo(1, 6);
    expect(v.vertices![1]!.y).toBeCloseTo(0, 6);
    expect(v.vertices![2]).toEqual({ x: 4, y: 0 });
    expect(v.vertices![3]).toEqual({ x: 4, y: 3 });
    expect(viewOf(ctx.store, 'v2')).toEqual(OTHER);

    ctx.store.undo();
    expect(viewOf(ctx.store)).toEqual(VIEW);
  });

  it('degrau existente (salto em U): digitar a distância move o topo do salto a partir da base', () => {
    const jogado: SectionView = {
      ...VIEW,
      a: { x: 0, y: 2 },
      b: { x: 8, y: 2 },
      vertices: [{ x: 1.5, y: 2 }, { x: 1.5, y: 3.5 }, { x: 2.5, y: 3.5 }, { x: 2.5, y: 2 }],
    };
    const ctx = withViews(jogado);
    const escritas = contarEscritas(ctx.env);
    const t0 = tool('select', ctx.env);
    t0.move(P(2, 3.5));
    t0.down!(P(2, 3.5));
    t0.drag!(P(2, 4.2));
    expect(t0.inputPrompt()).toBe(t('pt', 'tl_inp_length'));
    expect(escritas.total()).toBe(0);

    expect(t0.type('1')).toBe(true);
    t0.up!(P(2, 4.2));
    expect(escritas.total()).toBe(1);

    const v = viewOf(ctx.store);
    expect(v.a).toEqual(jogado.a);
    expect(v.b).toEqual(jogado.b);
    expect(v.vertices).toHaveLength(4);
    expect(v.vertices![1]!.x).toBeCloseTo(1.5, 6);
    expect(v.vertices![1]!.y).toBeCloseTo(3, 6);
    expect(v.vertices![2]!.x).toBeCloseTo(2.5, 6);
    expect(v.vertices![2]!.y).toBeCloseTo(3, 6);
    expect(v.vertices![0]!.y).toBeCloseTo(2, 6);
    expect(v.vertices![3]!.y).toBeCloseTo(2, 6);
    ctx.store.undo();
    expect(viewOf(ctx.store)).toEqual(jogado);
  });
});

describe('regressão do corte segmentado: comprimento editável por trecho', () => {
  it('editar um trecho muda a ponta seguinte e o resto acompanha, em um passo; a outra vista não muda', () => {
    const refs = { a: { wallId: 'wx', end: 'a' as const }, b: { wallId: 'wy', end: 'b' as const } };
    const view: SectionView = { ...VIEW, refs };
    const ctx = withViews(view);
    const v = viewOf(ctx.store);
    const r = setSectionSegmentLength(v.a, v.b, v.vertices, 0, 6)!;
    expect(r.a).toEqual({ x: 0, y: 0 });
    expect(r.vertices).toEqual([{ x: 6, y: 0 }, { x: 6, y: 3 }]);
    expect(r.b).toEqual({ x: 10, y: 0 });
    expect(r.movedB).toBe(true);
    const vertices = simplifySectionVertices(r.a, r.b, r.vertices);
    ctx.store.exec({
      type: 'updateView',
      id: 'v1',
      patch: {
        a: r.a,
        b: r.b,
        vertices: vertices.length > 0 ? vertices : undefined,
        refs: { ...view.refs, b: undefined },
      },
    });
    const depois = viewOf(ctx.store);
    expect(depois.vertices).toHaveLength(2);
    expect(depois.vertices![0]!.x).toBeCloseTo(6, 6);
    expect(depois.vertices![1]!.y).toBeCloseTo(3, 6);
    expect(depois.b.x).toBeCloseTo(10, 6);
    expect(depois.refs?.a).toEqual(refs.a);
    expect(depois.refs?.b).toBeUndefined();
    expect(viewOf(ctx.store, 'v2')).toEqual(OTHER);
    ctx.store.undo();
    expect(viewOf(ctx.store)).toEqual(view);
  });
});
