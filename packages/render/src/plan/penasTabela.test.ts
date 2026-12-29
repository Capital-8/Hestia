import { describe, expect, it } from 'vitest';
import { computeSection, resolveLevel } from '@hestia/engine';
import { ProjectStore, buildTemplate, defaultPenTable, espessuraDoPoligono, graphicsOf, type PenKey, type Project } from '@hestia/model';
import { buildSectionDrawList } from '../section/build.ts';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { penEspessuras } from './penas.ts';
import { planStyleOf } from './style.ts';
import { sectionStyleOf } from '../section/style.ts';
import { LIGHT, type PlanDrawList, type StrokeOp } from './types.ts';

/** Valores bem distintos por linha: cada espessura que aparece no desenho aponta a linha da tabela de onde veio. */
const LINHAS: Partial<Record<PenKey, number>> = {
  'wall.cut': 0.71, 'wall.layer.structure': 0.37, 'wall.layer.substrate': 0.11, 'wall.view': 0.23,
  'door.cut': 0.29, 'door.view': 0.17, 'window.cut': 0.31, dim: 0.19, hatch: 0.09,
  'cutMark.ends': 0.61, 'cutMark.mid': 0.07,
};

function projeto(modo: 'fixed' | 'byScale' = 'fixed', escala = 100): Project {
  const s = new ProjectStore(buildTemplate('house2'));
  const rows: Record<string, { mm: number }> = {};
  for (const [k, mm] of Object.entries(LINHAS)) rows[k] = { mm };
  s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: modo, rows } } as never });
  s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: escala } });
  s.exec({ type: 'setSectionGraphics', patch: { scale: escala } });
  return s.project;
}

function planta(p: Project, zoom = 100): PlanDrawList {
  const input: PlanInput = {
    project: p, levelId: 'lv_0', resolved: resolveLevel(p, 'lv_0', new Map()), below: null,
    viewport: { cx: 3, cy: 3, zoom, width: 900, height: 700 }, theme: LIGHT, dark: false,
    selection: [], hover: null, preview: [], inference: null, showGrid: false,
  };
  return buildPlanDrawList(input);
}

function corte(p: Project): PlanDrawList {
  const section = computeSection(p, { a: { x: 3, y: -2 }, b: { x: 3, y: 8 }, depth: 6 });
  return buildSectionDrawList({ project: p, section, viewport: { cx: 3, cy: 1.5, zoom: 100, width: 900, height: 700 }, theme: LIGHT, dark: false, showGrid: false });
}

const comMm = (l: PlanDrawList, mm: number): StrokeOp[] => l.strokes.filter((s) => s.papel && Math.abs(s.papel.mm - mm) < 1e-9);

describe('planta pela tabela única de penas', () => {
  it('contorno, estrutura e revestimento da parede saem cada um com a sua linha (1:50)', () => {
    const l = planta(projeto('fixed', 50));
    expect(comMm(l, 0.71).length).toBeGreaterThan(0); // contorno cortado
    expect(comMm(l, 0.37).length).toBeGreaterThan(0); // divisa da estrutura
    expect(comMm(l, 0.11).length).toBeGreaterThan(0); // divisa do revestimento
  });

  it('em 1:100 o revestimento de 2 cm (0,2 mm de papel, menos que 2 x 0,11 mm) não desenha a divisa; a estrutura desenha', () => {
    const l = planta(projeto('fixed', 100));
    expect(comMm(l, 0.37).length).toBeGreaterThan(0);
    expect(comMm(l, 0.11)).toHaveLength(0);
  });

  it('nenhuma divisa de revestimento mais fina que as duas linhas, nem no detalhe fino (1:50)', () => {
    const p = projeto('fixed', 50);
    expect(planStyleOf(p, 'lv_0', 100).detail).toBe('fine');
    const minimo = (2 * 0.11 * 50) / 1000;
    const rev = comMm(planta(p), 0.11).filter((s) => s.closed);
    expect(rev.length).toBeGreaterThan(0);
    for (const s of rev) expect(espessuraDoPoligono([s.pts])).toBeGreaterThanOrEqual(minimo - 1e-9);
  });

  it('a espessura de papel acompanha o ajuste pela escala', () => {
    const p100 = projeto('byScale', 100);
    const p50 = projeto('byScale', 50);
    const e100 = planStyleOf(p100, 'lv_0', 100).paint.wall.pen!;
    const e50 = planStyleOf(p50, 'lv_0', 100).paint.wall.pen!;
    expect(e100['wall.cut'].papel!.mm).toBe(0.71);
    expect(e50['wall.cut'].papel!.mm).toBeCloseTo(0.99, 2); // fora da série: x1,4
    expect(e50.dim.papel!.mm).toBe(0.19); // cota não muda
  });

  it('a tabela resolve na escala e no zoom pedidos', () => {
    const t = graphicsOf(projeto('fixed')).penTable!;
    const e = penEspessuras(t, 200, 100);
    expect(e['wall.cut'].papel).toEqual({ mm: 0.71, escala: 100 });
    expect(e['wall.cut'].widthPx).toBeCloseTo(0.71 * 200 * 100 / 1000, 6);
  });

  it('a exceção por vista continua valendo sobre a tabela', () => {
    const s = new ProjectStore(projeto('fixed', 100));
    s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { overrides: { wall: { cutWeight: 1 } } } as never });
    const pt = planStyleOf(s.project, 'lv_0', 100).paint.wall;
    expect(pt.cut.papel!.mm).not.toBe(0.71);
    expect(pt.proj.papel!.mm).toBe(0.23);
  });
});

describe('corte pela tabela única de penas', () => {
  it('o contorno da parede cortada sai com a linha de corte e as divisas de camada com as suas (1:50)', () => {
    const l = corte(projeto('fixed', 50));
    expect(comMm(l, 0.71).length).toBeGreaterThan(0);
    expect(comMm(l, 0.37).length).toBeGreaterThan(0);
  });

  it('a divisa que não cabe não sai (1:100)', () => {
    const l = corte(projeto('fixed', 100));
    expect(comMm(l, 0.11)).toHaveLength(0);
  });

  it('sectionStyleOf traz a tabela resolvida', () => {
    expect(sectionStyleOf(projeto('fixed', 100), 100).paint.wall.pen!['wall.layer.structure'].papel!.mm).toBe(0.37);
  });
});

describe('projeto sem tabela', () => {
  it('nenhuma pena de tabela no estilo', () => {
    const p = buildTemplate('house2');
    expect(planStyleOf(p, 'lv_0', 100).paint.wall.pen).toBeUndefined();
    expect(defaultPenTable().rows['wall.cut'].mm).toBe(0.5);
  });
});
