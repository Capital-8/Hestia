import { beforeEach, describe, expect, it } from 'vitest';
import { areaPlanOf, createEmptyProject, levelDimensions, makeWall, ProjectStore } from '@hestia/model';
import { createAreaPlanAction } from './areaPlanActions.ts';
import { editor } from './controller.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';

/** Gerar as cotas automáticas de novo substitui as anteriores (mesmo nível/planta), em um só passo de desfazer. */
function sala(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  const pts: Array<[number, number]> = [[0, 0], [6, 0], [6, 4], [0, 4]];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, flipped: true }) });
  });
  return s;
}

const ids = (list: ReadonlyArray<{ id: string }>): string[] => list.map((d) => d.id);

describe('cotas automáticas: gerar de novo', () => {
  beforeEach(() => {
    editor.load(sala().project, 'teste.hestia.json');
    useUi.setState({ view: 'plan', levelId: 'lv_0', planKind: 'floor', planViewId: null, areaPlanId: null, selection: [], hover: null, options: DEFAULT_OPTIONS });
  });

  it('na planta do nível, a segunda geração substitui a primeira sem duplicar ids e preserva as manuais', () => {
    editor.store.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'manual', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, offset: 1 } });
    editor.cotasAutomaticasDaPlanta({});
    const primeira = ids(levelDimensions(editor.project, 'lv_0'));
    expect(primeira.filter((id) => id.startsWith('auto-')).length).toBeGreaterThan(0);

    editor.cotasAutomaticasDaPlanta({});
    const segunda = ids(levelDimensions(editor.project, 'lv_0'));
    expect(new Set(segunda).size).toBe(segunda.length);
    expect(segunda.length).toBe(primeira.length);
    expect(segunda).toContain('manual');

    // Um único desfazer volta ao estado da primeira geração (o lote inteiro: remoções + adições).
    editor.store.undo();
    expect(ids(levelDimensions(editor.project, 'lv_0'))).toEqual(primeira);
  });

  it('gerar só um lado não apaga as automáticas dos outros', () => {
    editor.cotasAutomaticasDaPlanta({});
    const antes = levelDimensions(editor.project, 'lv_0').filter((d) => d.id.startsWith('auto-lv_0-norte-')).length;
    expect(antes).toBeGreaterThan(0);
    editor.cotasAutomaticasDaPlanta({ lados: 'sul' });
    const dims = levelDimensions(editor.project, 'lv_0');
    expect(new Set(ids(dims)).size).toBe(dims.length);
    expect(dims.filter((d) => d.id.startsWith('auto-lv_0-norte-')).length).toBe(antes);
  });

  it('na planta de área, substitui só as da própria planta', () => {
    const s = sala();
    const planId = createAreaPlanAction(s, 'lv_0');
    editor.load(s.project, 'teste.hestia.json');
    useUi.setState({ view: 'plan', levelId: 'lv_0', planKind: 'area', areaPlanId: planId, selection: [], hover: null, options: DEFAULT_OPTIONS });
    editor.cotasAutomaticasDaPlanta({});
    const n = areaPlanOf(editor.project, planId)!.annotations!.dimensions.length;
    editor.cotasAutomaticasDaPlanta({});
    const dims = areaPlanOf(editor.project, planId)!.annotations!.dimensions;
    expect(dims.length).toBe(n);
    expect(new Set(ids(dims)).size).toBe(dims.length);
    expect(levelDimensions(editor.project, 'lv_0')).toHaveLength(0);
  });
});
