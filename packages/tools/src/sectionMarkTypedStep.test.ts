import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, type Id, type SectionView } from '@hestia/model';
import { createTool, type PointerInfo, type Tool, type ToolEnv, type ToolId, type ToolOptions } from './index.ts';

function makeEnv(store = new ProjectStore(createEmptyProject())) {
  let selection: Id[] = [];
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
    say: () => {},
    done: () => {},
    options: () => options,
  };
  return { store, env, select: (ids: Id[]) => { selection = ids; } };
}

const P = (x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ...extra });
const tool = (id: ToolId, env: ToolEnv): Tool => { const t = createTool(id, env); t.start(); return t; };

describe('distância digitada no degrau (inserção) da linha de corte', () => {
  it('o número define a altura do degrau, perpendicular à linha', () => {
    const { store, env, select } = makeEnv();
    const v: SectionView = { id: 'v1', name: 'Corte A', kind: 'section', a: { x: 1, y: 2 }, b: { x: 5, y: 2 }, depth: 4 };
    store.exec({ type: 'addView', view: v });
    select(['v1']);
    const t = tool('select', env);
    // Pega o trecho a 1/4 (alça de degrau), arrasta para cima e digita 1.
    t.move(P(2, 2));
    t.down!(P(2, 2));
    t.drag!(P(2, 3.5));
    expect(t.type('1')).toBe(true);
    t.up!(P(2, 3.5));
    const out = store.project.views.find((x) => x.id === 'v1')!;
    expect(out.vertices).toHaveLength(2);
    const [v0, v1] = out.vertices!;
    expect(v0!.x).toBeCloseTo(2, 6);
    expect(v1!.x).toBeCloseTo(2, 6);
    expect(Math.abs(v0!.y - v1!.y)).toBeCloseTo(1, 6);
  });
});
