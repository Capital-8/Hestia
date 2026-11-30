import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, type Id, type SectionView } from '@hestia/model';
import { createTool, type PointerInfo, type Tool, type ToolEnv, type ToolId, type ToolOptions } from './index.ts';
import { gripHoldAt, ringHandlePreview } from './selectGrips.ts';
import { sectionMarkGripAt } from './sectionMarkGrips.ts';

function makeEnv(store = new ProjectStore(createEmptyProject())) {
  let selection: Id[] = [];
  const messages: string[] = [];
  const options: ToolOptions = {
    wallTypeId: 'wt_alv14', locationLine: 'wallCenter', wallHeight: 2.8, chain: true, wallShape: 'line',
    doorTypeId: 'ot_p80', windowTypeId: 'ot_j120', orthoLock: false, arrayCount: 3, offsetDistance: 1,
    rotateCopy: false, mirrorCopy: false, offsetCopy: true, floorTypeId: 'ft_ceram', floorOffset: 0, slabTypeId: 'ls_mac12', slabOffset: 0, slabSlopePercent: 2,
  };
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => 'lv_0',
    selection: () => selection,
    setSelection: (ids) => { selection = ids; },
    exec: (c) => store.exec(c),
    transaction: (l, fn) => store.transaction(l, fn),
    metersPerPixel: () => 0.01,
    gridStep: () => 0.1,
    say: (m) => { messages.push(m); },
    done: () => {},
    options: () => options,
  };
  return { store, env, messages, sel: () => selection, select: (ids: Id[]) => { selection = ids; } };
}

const P = (x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ...extra });
const tool = (id: ToolId, env: ToolEnv) => { const t = createTool(id, env); t.start(); return t; };
/** Arrasto: move até o início, pressiona, arrasta por um ponto intermediário e solta em `to`. */
const drag = (t: Tool, from: [number, number], to: [number, number], extra: Partial<PointerInfo> = {}) => {
  t.move(P(...from));
  t.down!(P(...from, extra));
  t.drag!(P((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra));
  t.drag!(P(...to, extra));
  t.up!(P(...to, extra));
};

const VIEW: SectionView = { id: 'v1', name: 'Corte A', kind: 'section', a: { x: 1, y: 2 }, b: { x: 5, y: 2 }, depth: 4 };
const OTHER: SectionView = { id: 'v2', name: 'Corte B', kind: 'section', a: { x: 1, y: 8 }, b: { x: 5, y: 8 }, depth: 4 };

function withViews() {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'addView', view: { ...VIEW } });
  ctx.store.exec({ type: 'addView', view: { ...OTHER } });
  return ctx;
}
const view = (s: ProjectStore, id: Id) => s.project.views.find((v) => v.id === id)!;

describe('alças nas extremidades da linha de corte/elevação', () => {
  it('só aparecem com a vista selecionada', () => {
    const { store, env, select } = withViews();
    expect(gripHoldAt(env, { x: 1, y: 2 })).toBeNull();
    expect(ringHandlePreview(store.project, [], null).filter((i) => i.kind === 'point')).toHaveLength(0);
    select(['v1']);
    expect(gripHoldAt(env, { x: 1, y: 2.02 })?.at).toEqual({ x: 1, y: 2 });
    expect(gripHoldAt(env, { x: 5, y: 2 })?.at).toEqual({ x: 5, y: 2 });
    expect(gripHoldAt(env, { x: 3, y: 2 })).toBeNull();
    // A outra vista não está selecionada.
    expect(sectionMarkGripAt(store.project, ['v1'], { x: 1, y: 8 }, 0.01)).toBeNull();
    const pts = ringHandlePreview(store.project, ['v1'], null).filter((i) => i.kind === 'point');
    expect(pts).toEqual([{ kind: 'point', at: { x: 1, y: 2 } }, { kind: 'point', at: { x: 5, y: 2 } }]);
  });

  it('marca oculta não tem alça', () => {
    const { store, env, select } = withViews();
    store.exec({ type: 'updateView', id: 'v1', patch: { mark: { visible: false } } });
    select(['v1']);
    expect(gripHoldAt(env, { x: 1, y: 2 })).toBeNull();
  });

  it('arrastar a ponta A move só A (prévia ao vivo) e desfazer volta num passo', () => {
    const { store, env, select } = withViews();
    select(['v1']);
    const hold = gripHoldAt(env, { x: 1, y: 2 })!;
    const items = hold.drag(P(0, 3), () => ({ x: 0, y: 3 }));
    expect(items).toContainEqual(expect.objectContaining({ kind: 'sectionLine', a: { x: 0, y: 3 }, b: { x: 5, y: 2 } }));
    // Nada gravado antes de soltar.
    expect(view(store, 'v1').a).toEqual({ x: 1, y: 2 });
    hold.release(P(0, 3), () => {});
    expect(view(store, 'v1').a).toEqual({ x: 0, y: 3 });
    expect(view(store, 'v1').b).toEqual({ x: 5, y: 2 });
    expect(view(store, 'v2')).toEqual(OTHER);
    store.undo();
    expect(view(store, 'v1')).toEqual(VIEW);
  });

  it('a mesma alça estende a ponta B para além do original', () => {
    const { store, env, select } = withViews();
    select(['v1']);
    const hold = gripHoldAt(env, { x: 5, y: 2 })!;
    hold.drag(P(9, 2), () => ({ x: 9, y: 2 }));
    hold.release(P(9, 2), () => {});
    expect(view(store, 'v1').a).toEqual({ x: 1, y: 2 });
    expect(view(store, 'v1').b).toEqual({ x: 9, y: 2 });
  });

  it('a ponta movida perde a associação com a parede (como setA/setB); a outra mantém a dela', () => {
    const { store, env, select } = withViews();
    store.exec({ type: 'updateView', id: 'v1', patch: { refs: { a: { wallId: 'w_x', end: 'a' }, b: { wallId: 'w_y', end: 'b' } } } });
    select(['v1']);
    // Sem as paredes no projeto, as pontas valem os pontos guardados.
    const hold = gripHoldAt(env, { x: 1, y: 2 })!;
    hold.drag(P(0, 2), () => ({ x: 0, y: 2 }));
    expect(view(store, 'v1').refs?.a).toBeDefined();
    hold.release(P(0, 2), () => {});
    expect(view(store, 'v1').refs?.a).toBeUndefined();
    expect(view(store, 'v1').refs?.b).toEqual({ wallId: 'w_y', end: 'b' });
  });

  it('ponta sobre a outra é recusada com aviso e nada é gravado', () => {
    const { store, env, messages, select } = withViews();
    select(['v1']);
    const hold = gripHoldAt(env, { x: 1, y: 2 })!;
    hold.drag(P(5, 2), () => ({ x: 5, y: 2 }));
    hold.release(P(5, 2), () => {});
    expect(messages.at(-1)).toContain('dois pontos distintos');
    expect(view(store, 'v1')).toEqual(VIEW);
  });

  it('pela ferramenta Selecionar: a alça move só uma ponta, com ortogonal (Shift) em relação à outra ponta', () => {
    const { store, env, select } = withViews();
    select(['v1']);
    const t = tool('select', env);
    // Sem Shift, a captura leva o cursor à grade/inferência; com Shift, a ponta fica alinhada ao eixo da outra (y = 2).
    drag(t, [1, 2], [-1, 2.4], { shift: true });
    const v = view(store, 'v1');
    expect(v.b).toEqual({ x: 5, y: 2 });
    expect(v.a.y).toBeCloseTo(2, 6);
    expect(v.a.x).toBeLessThan(1);
    store.undo();
    expect(view(store, 'v1')).toEqual(VIEW);
    // Sem Shift a ponta segue o cursor (y deixa de ser o da outra ponta).
    drag(t, [1, 2], [-1, 2.4]);
    expect(Math.abs(view(store, 'v1').a.y - 2)).toBeGreaterThan(0.1);
    expect(view(store, 'v1').b).toEqual({ x: 5, y: 2 });
  });

  it('pela ferramenta Selecionar: arrastar o meio ainda move a linha inteira', () => {
    const { store, env, select } = withViews();
    select(['v1']);
    const t = tool('select', env);
    drag(t, [3, 2], [3, 3]);
    const v = view(store, 'v1');
    expect(v.a.x).toBeCloseTo(1, 6);
    expect(v.b.x).toBeCloseTo(5, 6);
    expect(v.a.y).toBeCloseTo(3, 6);
    expect(v.b.y).toBeCloseTo(3, 6);
    store.undo();
    expect(view(store, 'v1')).toEqual(VIEW);
  });
});
