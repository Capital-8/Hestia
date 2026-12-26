import { describe, expect, it } from 'vitest';
import { generateLShape, generateStraightRun, generateUShape, resolveLevel, resolveStairsOnLevel, type StairComponentSketch } from '@hestia/engine';
import { ProjectStore, createEmptyProject, defaultStairTypeId, makeStair, type Project, type Sheet, type StairLanding, type StairRun } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { buildSheetDrawList } from '../sheet/build.ts';
import { SHEET_PX_PER_MM } from '../sheet/convert.ts';
import { buildPlanDrawListPapel } from './build.ts';
import { LIGHT } from './types.ts';

/** Asa da ponta da seta: 7 px de tela a 96 por polegada. */
const ASA_MM = (7 * 25.4) / 96;

const BASE = { start: { x: 0, y: 0 }, dir: { x: 0, y: 1 }, width: 1, tread: 0.28 };
const TURN = { ...BASE, risersFirst: 8, risersSecond: 9, turn: 'left' as const };

const FORMAS: Array<[string, () => StairComponentSketch[]]> = [
  ['reta', () => [{ kind: 'run', run: generateStraightRun({ ...BASE, risers: 17 }) }]],
  ['L', () => generateLShape(TURN)],
  ['U', () => generateUShape(TURN)],
];

function projeto(sketch: StairComponentSketch[]): Project {
  const inicial = createEmptyProject();
  const components: Array<StairRun | StairLanding> = sketch.map((c, i) => (c.kind === 'run'
    ? { id: `r_${i}`, kind: 'run', ...c.run }
    : { id: `p_${i}`, kind: 'landing', boundary: c.landing.boundary }));
  const store = new ProjectStore(inicial);
  store.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId: inicial.levels[0]!.id, components }) });
  return store.project;
}

type Traco = { closed: boolean; pts: Vec2[] };
const d = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

/** A ponta (três pontos, asas iguais) e a haste, que termina no bico. */
function seta(tracos: Traco[]) {
  const pontas = tracos.filter((s) => !s.closed && s.pts.length === 3 && Math.abs(d(s.pts[0]!, s.pts[1]!) - d(s.pts[2]!, s.pts[1]!)) < 1e-6);
  expect(pontas).toHaveLength(1);
  const [asa1, bico, asa2] = pontas[0]!.pts as [Vec2, Vec2, Vec2];
  const haste = tracos.find((s) => !s.closed && s.pts.length >= 2 && s !== pontas[0] && d(s.pts[s.pts.length - 1]!, bico) < 1e-6)!;
  expect(haste).toBeDefined();
  return { asa1, bico, asa2, haste: haste.pts };
}

/** As asas medem `ASA_MM`, abrem 60° e ficam atrás do bico no sentido em que a haste chega. `porMm`: unidades por mm. */
function conferirPonta({ asa1, bico, asa2, haste }: ReturnType<typeof seta>, porMm: number): void {
  const antes = haste[haste.length - 2]!;
  for (const asa of [asa1, asa2]) {
    expect(d(asa, bico) / porMm).toBeCloseTo(ASA_MM, 2);
    expect((asa.x - bico.x) * (bico.x - antes.x) + (asa.y - bico.y) * (bico.y - antes.y)).toBeLessThan(0);
  }
  expect(d(asa1, asa2) / porMm).toBeCloseTo(ASA_MM, 2);
}

describe.each(FORMAS)('seta de subida no papel, escada %s', (_forma, croqui) => {
  it.each([50, 100])('a 1:%i a ponta está na chegada, voltada no sentido da subida e com 1,85 mm', (escala) => {
    const p = projeto(croqui());
    const levelId = p.levels[0]!.id;
    const lista = buildPlanDrawListPapel({
      project: p, resolved: resolveLevel(p, levelId), levelId, viewport: { cx: 2, cy: 1, zoom: (SHEET_PX_PER_MM * 1000) / escala, width: 40000, height: 40000 }, theme: LIGHT, showGrid: false, selection: [], hover: null, preview: [], inference: null, below: null, dark: false, lang: 'pt',
    });
    const s = seta(lista.strokes);
    conferirPonta(s, escala / 1000);
    const espelhos = resolveStairsOnLevel(p, levelId)[0]!.risers;
    const meio = (r: (typeof espelhos)[number]): Vec2 => ({ x: (r.a.x + r.b.x) / 2, y: (r.a.y + r.b.y) / 2 });
    const [primeiro, ultimo] = [meio(espelhos[0]!), meio(espelhos[espelhos.length - 1]!)];
    expect(d(s.haste[0]!, primeiro)).toBeLessThan(0.3);
    expect(d(s.bico, ultimo)).toBeLessThan(0.3);
  });

  it.each([50, 100])('na folha a 1:%i a ponta sai com 1,85 mm', (escala) => {
    const p = projeto(croqui());
    const sheet: Sheet = {
      id: 'sh1', number: 'A-01', name: 'Planta', size: 'A1', orientation: 'landscape', margin: 10, titleBlock: { project: 'Teste', client: '', author: '', date: '26/12/2026', revision: '0' },
      viewports: [{ id: 'v1', view: { kind: 'plan', levelId: p.levels[0]!.id }, at: { x: 100, y: 100 }, size: { w: 300, h: 300 }, scale: escala }],
    } as Sheet;
    const store = new ProjectStore(p);
    store.exec({ type: 'addSheet', sheet });
    const folha = buildSheetDrawList(store.project, 'sh1')!;
    conferirPonta(seta(folha.groups[0]!.paths), 1);
  });
});
