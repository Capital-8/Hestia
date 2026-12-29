import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, type Id, type SectionView } from '@hestia/model';
import { createTool, type PointerInfo, type Tool, type ToolEnv, type ToolId, type ToolOptions } from './index.ts';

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
  return { store, env, messages, select: (ids: Id[]) => { selection = ids; } };
}

const P = (x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ...extra });
const tool = (id: ToolId, env: ToolEnv): Tool => { const t = createTool(id, env); t.start(); return t; };
const view = (s: ProjectStore, id: Id) => s.project.views.find((v) => v.id === id)!;

const VIEW: SectionView = { id: 'v1', name: 'Corte A', kind: 'section', a: { x: 1, y: 2 }, b: { x: 5, y: 2 }, depth: 4 };

function withView(extra: Partial<SectionView> = {}) {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'addView', view: { ...VIEW, ...extra } });
  ctx.select(['v1']);
  return ctx;
}

describe('distância digitada durante o arraste de alça da linha de corte', () => {
  it('ponta b: o número define o comprimento a partir da ponta a, na direção do cursor', () => {
    const { store, env } = withView();
    const t = tool('select', env);
    t.move(P(5, 2));
    t.down!(P(5, 2));
    t.drag!(P(5.5, 2.2));
    expect(t.type('2')).toBe(true);
    t.up!(P(5.5, 2.2));
    const v = view(store, 'v1');
    expect(Math.hypot(v.b.x - v.a.x, v.b.y - v.a.y)).toBeCloseTo(2, 6);
    // Direção do cursor (4.5, 0.2): a ponta continua no mesmo lado da ponta a.
    expect((v.b.y - v.a.y) / (v.b.x - v.a.x)).toBeCloseTo(0.2 / 4.5, 6);
    expect(v.a).toEqual({ x: 1, y: 2 });
  });

  it('vértice: o deslocamento do vértice é o número digitado, na direção atual', () => {
    const { store, env } = withView({ vertices: [{ x: 3, y: 2 }] });
    const t = tool('select', env);
    t.move(P(3, 2));
    t.down!(P(3, 2));
    t.drag!(P(3, 3.5));
    expect(t.type('1')).toBe(true);
    t.up!(P(3, 3.5));
    const v = view(store, 'v1');
    expect(v.vertices).toHaveLength(1);
    expect(v.vertices![0]!.x).toBeCloseTo(3, 6);
    expect(v.vertices![0]!.y).toBeCloseTo(3, 6);
  });

  it('número inválido é recusado e não grava nada', () => {
    const { store, env } = withView();
    const t = tool('select', env);
    t.move(P(5, 2));
    t.down!(P(5, 2));
    t.drag!(P(5.5, 2.2));
    expect(t.type('-3')).toBe(false);
    expect(t.type('abc')).toBe(false);
    t.up!(P(5.5, 2.2));
    // Sem número válido, a soltura grava só o arraste (a posição do cursor), como antes.
    const v = view(store, 'v1');
    expect(v.b.x).toBeCloseTo(5.5, 6);
    expect(v.b.y).toBeCloseTo(2.2, 6);
  });

  it('fora do arraste de alça o número não move a linha pela alça', () => {
    const { store, env } = withView();
    const t = tool('select', env);
    expect(t.inputPrompt()).toBeNull();
    t.type('2');
    expect(view(store, 'v1').b).toEqual({ x: 5, y: 2 });
  });

  it('durante o arraste da ponta o prompt de distância aparece', () => {
    const { env } = withView();
    const t = tool('select', env);
    t.move(P(5, 2));
    t.down!(P(5, 2));
    t.drag!(P(5.5, 2.2));
    expect(t.inputPrompt()).not.toBeNull();
  });
});
