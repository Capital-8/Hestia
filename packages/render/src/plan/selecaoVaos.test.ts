import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeLevel, makeWall, type Opening } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { buildPlanScreenOverlay, buildPlanSelectionOverlay, type PlanInput } from './build.ts';
import { LIGHT } from './types.ts';

const s = new ProjectStore({ ...createEmptyProject(), levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })] });
for (const [w, levelId, y] of [['w0', 'lv_0', 0], ['w1', 'lv_1', 5]] as const) {
  s.exec({ type: 'addWall', wall: makeWall({ id: w, typeId: 'wt_alv14', levelId, a: { x: 0, y }, b: { x: 4, y } }) });
  s.exec({ type: 'addOpening', opening: { id: `d_${w}`, kind: 'door', typeId: 'ot_p80', hostId: w, offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening });
}

const sobreposicao = (selection: string[], montar = buildPlanSelectionOverlay) => {
  const input: PlanInput = { project: s.project, levelId: 'lv_0', resolved: resolveLevel(s.project, 'lv_0'), below: null, viewport: { cx: 2, cy: 0, zoom: 50, width: 800, height: 600 }, theme: LIGHT, dark: false, selection, hover: null, preview: [], inference: null, showGrid: false };
  return montar(input);
};

describe('realce de portas e janelas selecionadas', () => {
  it('a do nível atual tem faixa e contorno na cor de seleção', () => {
    const o = sobreposicao(['d_w0']);
    expect(o.fills.filter((f) => f.color === LIGHT.select)).toHaveLength(1);
    expect(o.strokes.filter((k) => k.color === LIGHT.select && k.widthPx === 2 && k.closed)).toHaveLength(1);
  });

  it('a sobreposição que a tela usa tem o mesmo contorno', () => {
    const contornos = sobreposicao(['d_w0'], buildPlanScreenOverlay).strokes.filter((k) => k.color === LIGHT.select && k.widthPx === 2 && k.closed);
    expect(contornos).toHaveLength(1);
    expect(sobreposicao(['d_w1'], buildPlanScreenOverlay).strokes).toEqual(sobreposicao([], buildPlanScreenOverlay).strokes);
  });

  it('a de outro nível não aparece na planta', () => {
    expect(sobreposicao(['d_w0', 'd_w1'])).toEqual(sobreposicao(['d_w0']));
    const sozinha = sobreposicao(['d_w1']);
    expect([...sozinha.fills, ...sozinha.strokes]).toEqual([]);
  });
});
