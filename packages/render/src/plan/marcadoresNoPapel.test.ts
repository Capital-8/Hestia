import { describe, expect, it } from 'vitest';
import { generateLShape, resolveLevel } from '@hestia/engine';
import { ProjectStore, createEmptyProject, defaultStairTypeId, makeStair, type StairLanding, type StairRun } from '@hestia/model';
import { SHEET_PX_PER_MM } from '../sheet/convert.ts';
import { buildPlanDrawListPapel } from './build.ts';
import { LIGHT } from './types.ts';

/** Asas da ponta da seta de subida na folha, em mm de papel. */
function asasEmMm(escala: number): number[] {
  const inicial = createEmptyProject();
  const levelId = inicial.levels[0]!.id;
  const sketch = generateLShape({
    start: { x: 0, y: 0 }, dir: { x: 0, y: 1 }, width: 1, risersFirst: 8, risersSecond: 9, tread: 0.28, turn: 'left',
  });
  const components: Array<StairRun | StairLanding> = sketch.map((c, i) => (c.kind === 'run'
    ? { id: `r_${i}`, kind: 'run', ...c.run }
    : { id: `p_${i}`, kind: 'landing', boundary: c.landing.boundary }));
  const store = new ProjectStore(inicial);
  store.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId, components }) });
  const zoom = (SHEET_PX_PER_MM * 1000) / escala;
  const lista = buildPlanDrawListPapel({
    project: store.project, resolved: resolveLevel(store.project, levelId), levelId, viewport: { cx: 2, cy: 1, zoom, width: 40000, height: 40000 }, theme: LIGHT, showGrid: false, selection: [], hover: null, preview: [], inference: null, below: null, dark: false, lang: 'pt',
  });
  const ponta = lista.strokes.find((s) => !s.closed && s.pts.length === 3 && Math.hypot(s.pts[0]!.x - s.pts[2]!.x, s.pts[0]!.y - s.pts[2]!.y) > 0);
  const [a, bico, b] = ponta!.pts;
  return [a!, b!].map((q) => (Math.hypot(q.x - bico!.x, q.y - bico!.y) * 1000) / escala);
}

describe('seta de subida na folha', () => {
  it('a ponta mede o mesmo no papel (7 px = 1,85 mm) a 1:50 e a 1:100', () => {
    for (const escala of [50, 100]) {
      for (const mm of asasEmMm(escala)) expect(mm).toBeCloseTo((7 * 25.4) / 96, 2);
    }
  });
});
