import { describe, expect, it } from 'vitest';
import type { MalhaTerreno } from '@hestia/engine';
import { createEmptyProject, makeTerrain, makeTerrainRegion, type Project } from '@hestia/model';
import { exportIfc } from '@hestia/io';
import { terrenosOf } from './ifcExportTerreno.ts';

function projetoMinimo(): Project {
  const base = createEmptyProject('Minimo');
  const tn1 = { ...makeTerrain({ id: 'tn1', levelId: 'lv_0', name: 'Lote', materialId: 'mat_grama' }), order: 1 };
  const rg1 = {
    ...makeTerrainRegion({
      id: 'rg1',
      levelId: 'lv_0',
      name: 'Pedra',
      terrenoId: 'tn1',
      contorno: [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 4 }, { x: 1, y: 4 }],
      papel: 'subdivisao',
      materialId: 'mat_brita',
    }),
    order: 2,
  };
  const rg2 = {
    ...makeTerrainRegion({
      id: 'rg2',
      levelId: 'lv_0',
      name: 'Terra',
      terrenoId: 'tn1',
      contorno: [{ x: 6, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 4 }, { x: 6, y: 4 }],
      papel: 'subdivisao',
      materialId: 'mat_terra',
    }),
    order: 3,
  };
  return { ...base, elements: { ...base.elements, tn1, rg1, rg2 } };
}

describe('terrenosOf com partes por região', () => {
  it('preserva partes separadas por regiaoId para o IFC associar cada material', () => {
    const p = projetoMinimo();
    const malhas: MalhaTerreno[] = [
      {
        terrenoId: 'tn1',
        partes: [
          { regiaoId: null, papel: 'superficie', positions: [0, 0, 0, 10, 0, 0, 10, 10, 0], indices: [0, 1, 2] },
          { regiaoId: 'rg1', papel: 'superficie', positions: [1, 1, 0, 4, 1, 0, 4, 4, 0], indices: [0, 1, 2] },
          { regiaoId: 'rg2', papel: 'superficie', positions: [6, 1, 0, 9, 1, 0, 9, 4, 0], indices: [0, 1, 2] },
          { regiaoId: null, papel: 'saia', positions: [0, 0, 0, 0, 0, -1, 10, 0, -1], indices: [0, 1, 2] },
        ],
      },
    ];
    const terrenos = terrenosOf(p, { malha: () => malhas })!;
    expect(terrenos).toHaveLength(1);
    expect(terrenos[0]!.partes?.map((x) => x.regiaoId)).toEqual([null, 'rg1', 'rg2']);
    const ifc = exportIfc(p, { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [], terrenos }, { timestamp: '2026-01-01T00:00:00' });
    expect(ifc).toContain("IFCMATERIAL('Grama'");
    expect(ifc).toContain("IFCMATERIAL('Brita'");
    expect(ifc).toContain("IFCMATERIAL('Terra'");
  });
});
