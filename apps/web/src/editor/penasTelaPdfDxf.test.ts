import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { ProjectStore, buildTemplate, type Project } from '@hestia/model';
import { buildPlanDrawList, buildPlanDrawListPapel, LIGHT, partsOf, type PlanInput, type StrokeOp } from '@hestia/render';
import { dxfLayersOf, dxfLayerOfMaterial, dxfLineWeight, DXF_LAYER_CONTOUR, DXF_LAYER_COTAS, DXF_LAYER_OPENING_SYMBOL } from '@hestia/io';
import { dxfGeometryOf, lineWeightsOf, planDxf } from './dxfExport.ts';

/**
 * Tela = PDF = DXF: a mesma espessura de papel da tabela única de penas chega ao desenho da tela, à folha do PDF e à largura
 * de linha das camadas do DXF, em 1:50 e em 1:100, para a parede (contorno, estrutura, revestimento), a porta, a cota e a
 * hachura. Valores distintos por linha mostram de qual linha da tabela cada traço veio.
 */
const VALORES = {
  'wall.cut': 0.7, 'wall.layer.structure': 0.35, 'wall.layer.substrate': 0.18,
  'door.cut': 0.25, 'window.cut': 0.25, dim: 0.5, hatch: 0.09,
} as const;

function projeto(escala: number): Project {
  const s = new ProjectStore(buildTemplate('house2'));
  const rows: Record<string, { mm: number }> = {};
  for (const [k, mm] of Object.entries(VALORES)) rows[k] = { mm };
  s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'fixed', rows } } as never });
  s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: escala } });
  s.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'd1', a: { x: 0, y: -0.5 }, b: { x: 6, y: -0.5 }, offset: 0.4 } });
  return s.project;
}

function entrada(p: Project, zoom: number): PlanInput {
  return {
    project: p, levelId: 'lv_0', resolved: resolveLevel(p, 'lv_0', new Map()), below: null,
    viewport: { cx: 3, cy: 2.5, zoom, width: 900, height: 700 }, theme: LIGHT, dark: false,
    selection: [], hover: null, preview: [], inference: null, showGrid: false,
  };
}

const mmTela = (ss: StrokeOp[]): Set<number> => new Set(ss.filter((s) => s.papel).map((s) => Math.round(s.papel!.mm * 1000) / 1000));

describe.each([50, 100])('tela, PDF e DXF com a mesma espessura em 1:%i', (escala) => {
  const p = projeto(escala);
  const tela = buildPlanDrawList(entrada(p, 100));
  const folha = buildPlanDrawListPapel(entrada(p, 1e6 / escala));
  const partes = partsOf(folha, (q) => ({ x: q.x * 1000 / escala, y: -q.y * 1000 / escala }), LIGHT);
  const mmPdf = new Set(partes.paths.map((x) => Math.round(x.widthMm * 1000) / 1000));
  const geo = dxfGeometryOf(p, 'lv_0');
  const pesos = lineWeightsOf(p, 'lv_0', geo);
  const dxfMm = (layer: string): number | undefined => {
    const k = dxfLayersOf(p, geo).find((l) => l === layer);
    return k && pesos[k] !== undefined ? pesos[k]! / 100 : undefined;
  };

  it('contorno da parede: 0,70 mm nos três', () => {
    expect(mmTela(tela.strokes).has(0.7)).toBe(true);
    expect(mmPdf.has(0.7)).toBe(true);
    expect(dxfMm(DXF_LAYER_CONTOUR)).toBe(0.7);
  });

  it('estrutura da parede: 0,35 mm nos três', () => {
    expect(mmTela(tela.strokes).has(0.35)).toBe(true);
    expect(mmPdf.has(0.35)).toBe(true);
    const camada = dxfLayerOfMaterial(p.materials['mat_bloco19']!.name);
    expect(dxfMm(camada)).toBe(0.35);
  });

  it('revestimento da parede: 0,18 mm onde a divisa cabe no papel (1:50) e em nenhum lugar onde não cabe (1:100)', () => {
    const camada = dxfLayerOfMaterial(p.materials['mat_reboco']!.name);
    const desenha = escala === 50;
    expect(mmTela(tela.strokes).has(0.18)).toBe(desenha);
    expect(mmPdf.has(0.18)).toBe(desenha);
    // No DXF a camada de revestimento leva a mesma largura; sem divisa que caiba, ela fica sem linhas.
    if (desenha) expect(dxfMm(camada)).toBe(0.18);
    else expect(geo.clusters.flatMap((c) => c.regions).filter((r) => r.materialId === 'mat_reboco').flatMap((r) => r.polygons)).toHaveLength(0);
  });

  it('porta e janela: 0,25 mm nos três', () => {
    expect(mmTela(tela.strokes).has(0.25)).toBe(true);
    expect(mmPdf.has(0.25)).toBe(true);
    expect(dxfMm(DXF_LAYER_OPENING_SYMBOL)).toBe(0.25);
  });

  it('cota: 0,50 mm nos três, em qualquer escala', () => {
    expect(mmTela(tela.strokes).has(0.5)).toBe(true);
    expect(mmPdf.has(0.5)).toBe(true);
    expect(dxfMm(DXF_LAYER_COTAS)).toBe(0.5);
  });

  it('hachura: 0,09 mm na tela e no PDF', () => {
    const hachuras = tela.fills.filter((f) => f.hatch?.papel);
    expect(hachuras.length).toBeGreaterThan(0);
    for (const f of hachuras) expect(f.hatch!.papel!.lineMm).toBe(0.09);
    expect(mmPdf.has(0.09)).toBe(true);
  });

  it('o DXF guarda a largura em centésimos de mm válidos', () => {
    expect(dxfLineWeight(70)).toBe(70);
    expect(pesos[DXF_LAYER_CONTOUR]).toBe(70);
  });
});

describe('DXF: espessura por entidade na camada comum', () => {
  const diferente = (): Project => {
    const s = new ProjectStore(buildTemplate('house2'));
    s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'fixed', rows: { 'door.cut': { mm: 0.35 }, 'window.cut': { mm: 0.18 } } } } as never });
    return s.project;
  };

  it('porta e janela com valores diferentes saem certas (370 em cada vão)', () => {
    const p = diferente();
    const geo = dxfGeometryOf(p, 'lv_0');
    const pesos = new Set(geo.openings.map((o) => o.lineWeight));
    expect(pesos.has(35)).toBe(true);
    expect(pesos.has(18)).toBe(true);
    const texto = planDxf(p, 'lv_0');
    expect(texto).toContain('\r\n370\r\n35\r\n');
    expect(texto).toContain('\r\n370\r\n18\r\n');
  });

  it('projeto antigo: nenhum vão leva espessura própria', () => {
    const geo = dxfGeometryOf(buildTemplate('house2'), 'lv_0');
    expect(geo.openings.every((o) => o.lineWeight === undefined)).toBe(true);
  });
});
