import { describe, expect, it } from 'vitest';
import type { MultiPolygon } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import { ProjectStore, createEmptyProject, isBeam, isColumn, makeColumn, type Beam } from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { SectionToolContext, ToolEnv } from './types.ts';

const rect = (t0: number, z0: number, t1: number, z1: number): MultiPolygon => [[[{ x: t0, y: z0 }, { x: t1, y: z0 }, { x: t1, y: z1 }, { x: t0, y: z1 }]]];

function cenario() {
  const store = new ProjectStore(createEmptyProject());
  for (const [id, x] of [['c1', 1], ['c2', 5]] as const) {
    store.exec({ type: 'addColumn', column: makeColumn({ id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, topLevelId: 'lv_1', height: 3 }) });
  }
  const cut = [
    { materialId: 'mat_concreto', polygons: rect(0.9, 0, 1.1, 3), sources: [{ columnId: 'c1' }], parts: [{ origin: { columnId: 'c1' }, polygons: rect(0.9, 0, 1.1, 3) }] },
    { materialId: 'mat_concreto', polygons: rect(4.9, 0, 5.1, 3), sources: [{ columnId: 'c2' }], parts: [{ origin: { columnId: 'c2' }, polygons: rect(4.9, 0, 5.1, 3) }] },
  ];
  const resultado = {
    length: 10, zMin: 0, zMax: 3, cut, silhouette: [], beyond: [], openings: [], membranes: [], levels: [],
  } as unknown as SectionResult;
  const ctx = makeEnv(store);
  const sec: SectionToolContext = {
    id: 'v1',
    line: { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, depth: 6 },
    annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], filledRegions: [], tags: [] }),
    setAnnotations: () => {},
    inferContext: (extra = {}) => ({ project: store.project, levelId: 'lv_0', mpp: 0.01, gridStep: 0.1, section: true, noGrid: true, extraPoints: [], extraSegments: [], ...extra }),
    result: () => resultado,
  };
  const env: ToolEnv = { ...ctx.env, isSectionView: () => true, section: () => sec };
  store.exec({ type: 'addView', view: { id: 'v1', name: 'Corte A', kind: 'section', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, depth: 6 } });
  return { ...ctx, env };
}

const vigas = (store: ProjectStore): Beam[] => Object.values(store.project.elements).filter(isBeam);

describe('Viga no corte/elevação: clique-clique entre pilares', () => {
  it('captura o centro dos pilares e nasce no nível da cota do topo', () => {
    const { store, env } = cenario();
    const t = tool('beam', env);
    t.move({ raw: { x: 1, y: 3 }, shift: false, ctrl: false, alt: false });
    expect(t.preview().some((i) => i.kind === 'highlight')).toBe(true);
    t.click({ raw: { x: 1, y: 3 }, shift: false, ctrl: false, alt: false });

    t.move({ raw: { x: 5, y: 3 }, shift: false, ctrl: false, alt: false });
    const previa = t.preview().find((i) => i.kind === 'polygon');
    expect(previa?.kind).toBe('polygon');
    const anel = previa && previa.kind === 'polygon' ? previa.ring : [];
    expect(Math.min(...anel.map((q) => q.x))).toBeCloseTo(1, 9);
    expect(Math.max(...anel.map((q) => q.x))).toBeCloseTo(5, 9);
    expect(Math.min(...anel.map((q) => q.y))).toBeCloseTo(2.6, 9);
    expect(Math.max(...anel.map((q) => q.y))).toBeCloseTo(3, 9);

    t.click({ raw: { x: 5, y: 3 }, shift: false, ctrl: false, alt: false });
    const [v] = vigas(store);
    expect(v).toBeDefined();
    expect(v!.a).toEqual({ x: 1, y: 0 });
    expect(v!.b).toEqual({ x: 5, y: 0 });
    expect(v!.levelId).toBe('lv_1');
    expect(v!.zOffset).toBeCloseTo(0, 9);

    store.undo();
    expect(vigas(store)).toHaveLength(0);
    expect(Object.values(store.project.elements).filter(isColumn)).toHaveLength(2);
  });

  it('fora de pilar usa o ponto do plano do corte (a viga não inventa apoio)', () => {
    const { store, env } = cenario();
    const t = tool('beam', env);
    t.click({ raw: { x: 2, y: 2.8 }, shift: false, ctrl: false, alt: false });
    t.click({ raw: { x: 4, y: 2.8 }, shift: false, ctrl: false, alt: false });
    const [v] = vigas(store);
    expect(v!.a).toEqual({ x: 2, y: 0 });
    expect(v!.b).toEqual({ x: 4, y: 0 });
    expect(v!.zOffset).toBeCloseTo(2.8, 9);
  });

  it('Esc cancela o primeiro ponto e não grava nada', () => {
    const { store, env } = cenario();
    const t = tool('beam', env);
    t.click({ raw: { x: 1, y: 3 }, shift: false, ctrl: false, alt: false });
    t.cancel();
    t.click({ raw: { x: 5, y: 3 }, shift: false, ctrl: false, alt: false });
    expect(vigas(store)).toHaveLength(0);
  });
});
