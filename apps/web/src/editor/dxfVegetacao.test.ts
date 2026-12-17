import { describe, expect, it } from 'vitest';
import { createEmptyProject, DEFAULT_LINE_WEIGHTS, graphicsOf, makePlanta, ProjectStore, type Project } from '@hestia/model';
import { dxfSectionLayerOf } from '@hestia/io';
import { dxfVegetacaoEntidades, DXF_LAYER_VEGETACAO } from './dxfVegetacao.ts';
import { dxfLayerTableOf, planDxf, sectionDxf, sectionDxfGeometryOf } from './dxfExport.ts';

function projeto(vista = false): Project {
  const s = new ProjectStore(createEmptyProject('Vegetação'));
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p1', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 2, y: 1 }, altura: 8, copa: 6, giro: 0.3, semente: 5 }) });
  if (vista) {
    s.exec({ type: 'addView', view: { id: 'v1', name: 'Corte', kind: 'section', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, depth: 10 } });
  }
  return s.project;
}

function comTabelaDePenas(p: Project, mm100: number): Project {
  const lineWeights = DEFAULT_LINE_WEIGHTS.map((r, i) => (i === 0 ? ([0.18, mm100, mm100] as const) : r));
  return { ...p, graphics: { ...graphicsOf(p), lineWeights } };
}

const bounds = (pts: Array<{ x: number; y: number }>) => ({
  x0: Math.min(...pts.map((q) => q.x)),
  x1: Math.max(...pts.map((q) => q.x)),
  y0: Math.min(...pts.map((q) => q.y)),
  y1: Math.max(...pts.map((q) => q.y)),
});

describe('DXF da vegetação: planta e corte/elevação', () => {
  it('em planta os anéis saem na camada da categoria com o diâmetro real da copa e a marca do tronco', () => {
    const p = projeto();
    const ents = dxfVegetacaoEntidades(p, 'lv_0');
    expect(ents.length).toBeGreaterThan(2);
    expect(ents.every((e) => e.layer === DXF_LAYER_VEGETACAO)).toBe(true);
    const aneis = ents.filter((e) => e.kind === 'polyline' && e.closed);
    expect(aneis.length).toBeGreaterThan(0);
    const pts = aneis.flatMap((e) => (e.kind === 'polyline' ? e.points : []));
    const raio = Math.max(...pts.map((q) => Math.hypot(q.x - 2, q.y - 1)));
    expect(raio).toBeCloseTo(3, 6);
    expect(ents.some((e) => e.kind === 'polyline' && !e.closed)).toBe(true);
    expect(planDxf(p, 'lv_0')).toContain(DXF_LAYER_VEGETACAO);
  });

  it('a camada da planta usa a tabela de penas do projeto (peso da categoria vegetacao) e o padrão sem ela', () => {
    const p = projeto();
    const row = dxfLayerTableOf(p, { kind: 'plan', levelId: 'lv_0' }).find((r) => r.name === DXF_LAYER_VEGETACAO);
    expect(row?.style.lineWeight).toBe(9); // 0,10 mm → centésimos arredondados ao valor válido
    const p2 = comTabelaDePenas(p, 0.55);
    const row2 = dxfLayerTableOf(p2, { kind: 'plan', levelId: 'lv_0' }).find((r) => r.name === DXF_LAYER_VEGETACAO);
    expect(row2?.style.lineWeight).toBe(53);
  });

  it('no corte e na elevação a silhueta sai em CORTE_VEGETACAO_PROJECAO com altura e copa reais e o peso da categoria', () => {
    const p = projeto(true);
    const geo = sectionDxfGeometryOf(p, 'v1');
    const layer = dxfSectionLayerOf('vegetacao', 'projection');
    expect(layer).toBe('CORTE_VEGETACAO_PROJECAO');
    const itens = geo.beyond.filter((b) => b.category === 'vegetacao');
    expect(itens.length).toBe(1);
    const pts = itens[0]!.polygons.flat(2);
    const b = bounds(pts);
    expect(b.y1 - b.y0).toBeCloseTo(8, 6);
    expect(b.x1 - b.x0).toBeCloseTo(6, 6);
    expect(geo.lineWeights?.[layer]).toBe(9);
    expect(sectionDxf(p, 'v1')).toContain(layer);
    const p2 = comTabelaDePenas(p, 0.55);
    expect(sectionDxfGeometryOf(p2, 'v1').lineWeights?.[layer]).toBe(53);
  });
});
