import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeTerrain, makeTerrainRegion, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry, IfcTerrenoGeo } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

function projetoComRegioes(): Project {
  const base = createEmptyProject('Terreno com Regiões');
  const tn1 = {
    ...makeTerrain({ id: 'tn1', levelId: 'lv_0', name: 'Terreno base', materialId: 'mat_grama' }),
    order: 1,
  };
  const rg1 = {
    ...makeTerrainRegion({
      id: 'rg1',
      levelId: 'lv_0',
      name: 'Caminho de pedra',
      terrenoId: 'tn1',
      contorno: [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
        { x: 6, y: 8 },
        { x: 2, y: 8 },
      ],
      papel: 'subdivisao',
      materialId: 'mat_cascalho',
    }),
    order: 2,
  };
  const rg2 = {
    ...makeTerrainRegion({
      id: 'rg2',
      levelId: 'lv_0',
      name: 'Deck madeira',
      terrenoId: 'tn1',
      contorno: [
        { x: 10, y: 2 },
        { x: 16, y: 2 },
        { x: 16, y: 8 },
        { x: 10, y: 8 },
      ],
      papel: 'subdivisao',
      materialId: 'mat_deck_terreno',
    }),
    order: 3,
  };
  return {
    ...base,
    materials: {
      ...base.materials,
      mat_deck_terreno: {
        id: 'mat_deck_terreno',
        name: 'Deck Madeira',
        color: '#8b5a2b',
        hatch: 'none',
        opacity: 1,
        gloss: 0.2,
        cost: 0,
        unit: 'm2',
      },
    },
    elements: {
      ...base.elements,
      tn1,
      rg1,
      rg2,
    },
  };
}

const geoComPartes = (): IfcGeometry => {
  const terreno: IfcTerrenoGeo = {
    terrenoId: 'tn1',
    mesh: {
      positions: [0, 0, 0, 20, 0, 0, 20, 20, 0],
      indices: [0, 1, 2],
    },
    partes: [
      {
        regiaoId: null,
        mesh: {
          positions: [0, 0, 0, 20, 0, 0, 20, 20, 0, 0, 20, 0],
          indices: [0, 1, 2, 0, 2, 3],
        },
      },
      {
        regiaoId: 'rg1',
        mesh: {
          positions: [2, 2, 0.01, 6, 2, 0.01, 6, 8, 0.01, 2, 8, 0.01],
          indices: [0, 1, 2, 0, 2, 3],
        },
      },
      {
        regiaoId: 'rg2',
        mesh: {
          positions: [10, 2, 0.02, 16, 2, 0.02, 16, 8, 0.02, 10, 8, 0.02],
          indices: [0, 1, 2, 0, 2, 3],
        },
      },
    ],
  };
  return { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [], terrenos: [terreno] };
};

describe('exportIfc: terreno com regiões de materiais distintos', () => {
  it('associa o material do terreno base e o material próprio de cada região via IFCMATERIALCONSTITUENTSET e estilos por malha', () => {
    const p = projetoComRegioes();
    const avisos: string[] = [];
    const ifc = exportIfc(p, geoComPartes(), { timestamp: TS, avisos });
    expect(avisos).toEqual([]);
    expect(count(ifc, 'IFCGEOGRAPHICELEMENT')).toBe(1);
    expect(count(ifc, 'IFCTRIANGULATEDFACESET')).toBe(3);
    expect(count(ifc, 'IFCMATERIALCONSTITUENTSET')).toBe(1);
    expect(count(ifc, 'IFCMATERIALCONSTITUENT')).toBe(3);
    expect(count(ifc, 'IFCRELASSOCIATESMATERIAL')).toBe(1);
    expect(ifc).toContain("IFCMATERIAL('Grama'");
    expect(ifc).toContain("IFCMATERIAL('Cascalho'");
    expect(ifc).toContain("IFCMATERIAL('Deck Madeira'");

    const terrainId = /^#(\d+)=IFCGEOGRAPHICELEMENT\(/m.exec(ifc)![1]!;
    const relLine = ifc.split('\n').find((l) => l.includes('=IFCRELASSOCIATESMATERIAL(') && l.includes(`#${terrainId}`)) ?? '';
    const matSetId = /^#(\d+)=IFCMATERIALCONSTITUENTSET\(/m.exec(ifc)![1]!;
    expect(relLine).toContain(`#${matSetId}`);

    const faceSetIds = [...ifc.matchAll(/^#(\d+)=IFCTRIANGULATEDFACESET\(/gm)].map((m) => m[1]!);
    expect(faceSetIds).toHaveLength(3);
    for (const fsId of faceSetIds) {
      const styledLine = ifc.split('\n').find((l) => l.includes('=IFCSTYLEDITEM(') && l.includes(`#${fsId},`));
      expect(styledLine).toBeDefined();
    }
  });
});
