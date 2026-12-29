import { describe, expect, it } from 'vitest';
import { computeSection, resolveLevel } from '@hestia/engine';
import { ProjectStore, buildTemplate, createEmptyProject, defaultPenTable, makeCeiling, makeFloor, makeRoof, makeSlab, makeWall, PEN_KEYS, penMm, type PenKey, type Project } from '@hestia/model';
import { buildPlanDrawList, buildSectionDrawList, LIGHT, partsOf, type StrokeOp } from '@hestia/render';
import { sectionDxf, sectionDxfGeometryOf } from './dxfExport.ts';

/*
 * Pena por função de camada: a mesma espessura na tela, na folha (PDF) e no código 370 do DXF. A parede usa o MESMO material em
 * duas funções (substrato e acabamento), cada uma com a sua pena.
 */
// Valores da série que o DXF guarda (código 370), distintos dentro de cada elemento.
const PENAS = {
  wall: { cut: 0.7, substrate: 0.2, structure: 0.25, finish1: 0.15 },
  floor: { cut: 0.6, finish1: 0.18, structure: 0.3 },
  slab: { cut: 0.53, finish1: 0.13, structure: 0.25 },
  roof: { cut: 0.8, finish1: 0.15, structure: 0.3 },
  ceiling: { cut: 0.5, finish1: 0.18, structure: 0.2 },
} as const;
const VISTA = 0.09;

const CAMADAS = [
  { function: 'finish1', materialId: 'mat_ceramica', thickness: 0.06 },
  { function: 'structure', materialId: 'mat_concreto', thickness: 0.14 },
] as const;
const contorno = (x0: number): Array<{ x: number; y: number }> => [{ x: x0, y: -2 }, { x: x0 + 2, y: -2 }, { x: x0 + 2, y: 2 }, { x: x0, y: 2 }];

function projeto(escala: number): Project {
  const s = new ProjectStore(createEmptyProject());
  const ok = (c: Parameters<typeof s.exec>[0]): void => { s.exec(c); };
  const p = s.project;
  const tipo = <T extends { layers: Array<object> }>(base: T, camadas: ReadonlyArray<object>): T => ({ ...structuredClone(base), id: 't_penas', layers: camadas.map((l) => ({ ...structuredClone(base.layers[0]!), ...l })) });
  ok({ type: 'upsertWallType', wallType: tipo(p.wallTypes.wt_alv14!, [{ function: 'substrate', materialId: 'mat_reboco', thickness: 0.06 }, { function: 'structure', materialId: 'mat_bloco14', thickness: 0.14 }, { function: 'finish1', materialId: 'mat_reboco', thickness: 0.06 }]) });
  ok({ type: 'upsertFloorType', floorType: tipo(Object.values(p.floorTypes)[0]!, CAMADAS) });
  ok({ type: 'upsertSlabType', slabType: tipo(Object.values(p.slabTypes)[0]!, CAMADAS) });
  ok({ type: 'upsertRoofType', roofType: tipo(Object.values(p.roofTypes)[0]!, CAMADAS) });
  ok({ type: 'upsertCeilingType', ceilingType: tipo(Object.values(p.ceilingTypes)[0]!, CAMADAS) });
  ok({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 't_penas', levelId: 'lv_0', a: { x: 0, y: -2 }, b: { x: 0, y: 2 }, height: 2.8 }) });
  ok({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 't_penas', levelId: 'lv_0', boundary: contorno(1) }) });
  ok({ type: 'addSlab', slab: makeSlab({ id: 'sl', typeId: 't_penas', levelId: 'lv_0', boundary: contorno(4), heightOffset: 1.5 }) });
  ok({ type: 'addRoof', roof: makeRoof({ id: 'r', typeId: 't_penas', levelId: 'lv_0', boundary: contorno(7), heightOffset: 2.8, shape: 'gable', slopePercent: 30, dir: { x: 1, y: 0 } }) });
  ok({ type: 'addCeiling', ceiling: makeCeiling({ id: 'c', typeId: 't_penas', levelId: 'lv_0', boundary: contorno(10), heightOffset: 2.6 }) });
  const rows: Partial<Record<PenKey, { mm: number }>> = { 'wall.elev': { mm: VISTA } };
  for (const [el, v] of Object.entries(PENAS)) for (const [k, mm] of Object.entries(v)) rows[(k === 'cut' ? `${el}.cut` : `${el}.layer.${k}`) as PenKey] = { mm };
  ok({ type: 'setProjectGraphics', patch: { penTable: { mode: 'fixed', rows } } as never });
  ok({ type: 'setSectionGraphics', patch: { scale: escala } });
  ok({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: escala } });
  ok({ type: 'addView', view: { id: 'corte_p', name: 'Corte P', kind: 'section', a: { x: -1, y: 0 }, b: { x: 13, y: 0 }, depth: 4 } });
  return s.project;
}

const desenho = (p: Project) => buildSectionDrawList({ project: p, section: computeSection(p, { a: { x: -1, y: 0 }, b: { x: 13, y: 0 }, depth: 4 }), viewport: { cx: 6, cy: 1.5, zoom: 100, width: 1500, height: 700 }, theme: LIGHT, dark: false, showGrid: false });
const mm = (s: StrokeOp): number => Math.round((s.papel?.mm ?? 0) * 1000) / 1000;
/** Espessuras usadas nos traços fechados que ficam entre x0 e x1 (m ao longo do corte). */
const naFaixa = (l: ReturnType<typeof desenho>, x0: number, x1: number): number[] => [...new Set(l.strokes.filter((s) => s.papel && s.closed && s.pts.every((q) => q.x >= x0 - 0.2 && q.x <= x1 + 0.2)).map(mm))].sort();
// Posição de cada elemento na linha do corte, que começa em x = −1.
const FAIXAS = { wall: [0.87, 1.13], floor: [2, 4], slab: [5, 7], roof: [8, 10], ceiling: [11, 13] } as const;

describe.each([20, 50, 100])('corte em 1:%i: pena por função na tela, no PDF e no DXF', (escala) => {
  const p = projeto(escala);
  const tela = desenho(p);
  const pdf = partsOf(tela, (q) => ({ x: (q.x * 1000) / escala, y: (-q.y * 1000) / escala }), LIGHT);
  const mmPdf = new Set(pdf.paths.map((x) => Math.round(x.widthMm * 1000) / 1000));
  const geo = sectionDxfGeometryOf(p, 'corte_p');
  const texto = sectionDxf(p, 'corte_p');

  for (const [el, penas] of Object.entries(PENAS) as Array<[keyof typeof PENAS, Record<string, number>]>) {
    it(`${el}: cada função com a sua linha e o contorno com a de cortado`, () => {
      const [x0, x1] = FAIXAS[el];
      expect(naFaixa(tela, x0, x1)).toEqual(expect.arrayContaining(Object.values(penas)));
      for (const v of Object.values(penas)) expect(mmPdf.has(v), `PDF ${v}`).toBe(true);
      const noDxf = new Set(geo.cut.filter((i) => i.category === el).map((i) => i.lineWeight));
      expect([...noDxf].sort()).toEqual(Object.values(penas).map((v) => Math.round(v * 100)).sort());
      for (const v of Object.values(penas)) expect(texto).toContain(`\r\n370\r\n${Math.round(v * 100)}\r\n`);
    });
  }

  it('o contorno do elemento sai por cima das divisas', () => {
    const ordem = tela.strokes.filter((s) => s.papel && s.closed && s.pts.every((q) => q.x > 4.8 && q.x < 7.2)).map(mm);
    expect(ordem.lastIndexOf(PENAS.slab.structure)).toBeLessThan(ordem.lastIndexOf(PENAS.slab.cut));
  });
});

/** Conjunto padrão, modo fixo, 1:50: o reboco de 2 cm continua separado do contorno (0,4 mm de papel). */
describe('reboco de 2 cm em 1:50 com o conjunto padrão', () => {
  const s = new ProjectStore(buildTemplate('house2'));
  s.exec({ type: 'setProjectGraphics', patch: { penTable: defaultPenTable() } as never });
  s.exec({ type: 'setSectionGraphics', patch: { scale: 50 } });
  s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: 50 } });
  const p = s.project;
  const linha = defaultPenTable().rows['wall.layer.substrate'].mm;
  const corte = defaultPenTable().rows['wall.cut'].mm;

  it('sobra papel branco entre as duas linhas', () => {
    expect((0.02 * 1000) / 50 - corte / 2 - linha / 2).toBeGreaterThan(0);
  });

  it('a divisa do reboco sai na planta e no corte', () => {
    const planta = buildPlanDrawList({ project: p, levelId: 'lv_0', resolved: resolveLevel(p, 'lv_0', new Map()), below: null, viewport: { cx: 3, cy: 3, zoom: 100, width: 900, height: 700 }, theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false });
    const secao = buildSectionDrawList({ project: p, section: computeSection(p, { a: { x: 3, y: -2 }, b: { x: 3, y: 8 }, depth: 6 }), viewport: { cx: 3, cy: 1.5, zoom: 100, width: 900, height: 700 }, theme: LIGHT, dark: false, showGrid: false });
    for (const l of [planta, secao]) {
      expect(l.strokes.some((st) => st.closed && mm(st) === linha)).toBe(true);
      expect(l.strokes.some((st) => mm(st) === corte)).toBe(true);
    }
  });
});

/** A conferência na folha marca cada linha da tabela com milionésimos de mm: isso não pode mudar a ordem de desenho. */
describe('penas iguais não trocam a ordem dos traços', () => {
  const base = projeto(50);
  const com = (menos: number): Project => {
    const table = defaultPenTable('fixed');
    const rows = Object.fromEntries(PEN_KEYS.map((k, i) => [k, { ...table.rows[k], mm: penMm(table, k, 50) - (i + 1) * menos }]));
    return { ...base, graphics: { ...base.graphics, penTable: { mode: 'fixed', rows } } } as Project;
  };
  const ordem = (p: Project): string[] => desenho(p).strokes.map((s) => `${s.pts.map((q) => `${q.x.toFixed(4)},${q.y.toFixed(4)}`).join(' ')}`);

  it('no corte', () => {
    expect(ordem(com(1e-6))).toEqual(ordem(com(0)));
  });
});
