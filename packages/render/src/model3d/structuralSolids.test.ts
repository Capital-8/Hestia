import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
} from '@hestia/model';
import { buildStructuralSolids } from './structuralSolids.ts';

describe('buildStructuralSolids', () => {
  it('constrói sólidos para pilares, vigas e sapatas com a categoria própria de cada um', () => {
    const p = createEmptyProject();
    const c = makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 1 } });
    const b = makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } });
    const f = makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 1, y: 1 } });
    p.elements[c.id] = { ...c, order: 1 };
    p.elements[b.id] = { ...b, order: 2 };
    p.elements[f.id] = { ...f, order: 3 };

    const batches = buildStructuralSolids(p, 'lv_0');
    expect(batches.length).toBeGreaterThanOrEqual(1);

    const columnBatch = batches.find((x) => x.category === 'column');
    expect(columnBatch).toBeDefined();
    expect(columnBatch?.ids.some((idRange) => idRange.id === 'c1')).toBe(true);
    expect(columnBatch?.positions.length).toBeGreaterThan(0);

    const beamBatch = batches.find((x) => x.category === 'beam');
    expect(beamBatch).toBeDefined();
    expect(beamBatch?.ids.some((idRange) => idRange.id === 'b1')).toBe(true);
    expect(beamBatch?.positions.length).toBeGreaterThan(0);

    const footingBatch = batches.find((x) => x.category === 'footing');
    expect(footingBatch).toBeDefined();
    expect(footingBatch?.ids.some((idRange) => idRange.id === 'f1')).toBe(true);
    expect(footingBatch?.positions.length).toBeGreaterThan(0);
    // As categorias antigas (parede/laje) não recebem mais pilar, viga nem sapata.
    expect(batches.some((x) => x.category === 'wall' || x.category === 'slab')).toBe(false);
  });

  it('respeita filtro oculto', () => {
    const p = createEmptyProject();
    const c = makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 1 } });
    p.elements[c.id] = { ...c, order: 1 };

    const batches = buildStructuralSolids(p, 'lv_0', (id) => id === 'c1');
    expect(batches).toHaveLength(0);
  });

  it('viga metálica W (i-section) gera malha 3D com mais vértices que viga retangular do mesmo vão', () => {
    const p = createEmptyProject();
    const bRect = makeBeam({ id: 'b_rect', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
    p.elements[bRect.id] = { ...bRect, order: 1 };
    const rectBatch = buildStructuralSolids(p, 'lv_0').find((x) => x.category === 'beam');

    delete p.elements[bRect.id];
    const bW = makeBeam({ id: 'b_w', typeId: 'bt_steel_w310', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
    p.elements[bW.id] = { ...bW, order: 2 };
    const wBatch = buildStructuralSolids(p, 'lv_0').find((x) => x.category === 'beam');

    expect(rectBatch).toBeDefined();
    expect(wBatch).toBeDefined();
    expect(wBatch!.positions.length).toBeGreaterThan(rectBatch!.positions.length);
  });
});

  it('sapata piramidal gera tronco (topo menor) e bloco sob estaca gera cilindros das estacas abaixo da base', () => {
    const p = createEmptyProject();
    const ft = p.footingTypes!['ft_iso_100x100']!;
    p.footingTypes!['ft_pir'] = { ...ft, id: 'ft_pir', shape: 'piramidal', width: 2, length: 2, thickness: 0.6, topWidth: 1, topLength: 1, baseHeight: 0.2 };
    const f = makeFooting({ id: 'f_pir', typeId: 'ft_pir', levelId: 'lv_0', at: { x: 0, y: 0 } });
    p.elements[f.id] = { ...f, order: 1 };
    const bPir = buildStructuralSolids(p, 'lv_0').find((x) => x.category === 'footing')!;
    expect(bPir).toBeDefined();
    // Topo do tronco tem meia largura 0.5 (não 1.0 da base): nenhum vértice no topo z=0 além de ±0.5 em x/y.
    const topo = bPir.positions.filter((_, i) => i % 3 === 2 && Math.abs(bPir.positions[i]!) < 1e-9);
    expect(topo.length).toBeGreaterThan(0);
    for (let i = 0; i < bPir.positions.length; i += 3) {
      const z = bPir.positions[i + 2]!;
      if (Math.abs(z) < 1e-6) {
        expect(Math.abs(bPir.positions[i]!)).toBeLessThanOrEqual(0.5001);
        expect(Math.abs(bPir.positions[i + 1]!)).toBeLessThanOrEqual(0.5001);
      }
    }

    const pb = createEmptyProject();
    const fb = pb.footingTypes!['ft_bloco_80x80']!;
    pb.pileTypes = {
      pt_geo: { id: 'pt_geo', name: 'E', code: 'E', description: '', radiusM: 0.15, materialId: 'mat_concreto' },
    };
    pb.footingTypes!['ft_bloco_80x80'] = {
      ...fb, shape: 'blocoEstaca', width: 1.2, length: 1.2, thickness: 0.6,
      piles: [{ pileTypeId: 'pt_geo', x: 0, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 }],
    };
    const f2 = makeFooting({ id: 'f_bl', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 0, y: 0 } });
    pb.elements[f2.id] = { ...f2, order: 1 };
    const bBl = buildStructuralSolids(pb, 'lv_0').find((x) => x.category === 'footing')!;
    expect(bBl).toBeDefined();
    expect(bBl.ids.some((r) => r.id === 'f_bl')).toBe(true);
    const zs = Array.from({ length: bBl.positions.length / 3 }, (_, k) => bBl.positions[k * 3 + 2]!);
    expect(Math.min(...zs)).toBeLessThanOrEqual(-4.6); // fundo do bloco (z0=-0.6) − trecho abaixo 4 m
    expect(Math.max(...zs)).toBeCloseTo(0, 6);
  });
