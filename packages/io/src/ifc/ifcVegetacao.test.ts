import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeEspalhamento, makePlanta } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/index.ts';
import type { IfcGeometry } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const geo: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };
const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;
const lines = (text: string, type: string): string[] => text.split('\n').filter((l) => l.includes(`=${type}(`));

function projeto() {
  const s = new ProjectStore(createEmptyProject('Paisagismo'));
  s.exec({
    type: 'addPlanta',
    planta: makePlanta({ id: 'p1', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 2, y: 3 }, altura: 8.5, copa: 6, giro: 0.5, semente: 2 }),
  });
  s.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e1',
      levelId: 'lv_0',
      forma: 'regiao',
      tracado: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }],
      mistura: [{ especieId: 'clusia', peso: 1, altura: 1.5, copa: 1.2 }],
      densidade: 0.25,
      distanciaMinima: 0.5,
      semente: 5,
    }),
  });
  return s.project;
}

describe('exportIfc: vegetação', () => {
  it('exporta cada planta como elemento geográfico de vegetação, com nome da espécie e altura', () => {
    const avisos: string[] = [];
    const texto = exportIfc(projeto(), geo, { timestamp: TS, avisos });
    expect(avisos).toEqual([]);
    expect(count(texto, 'IFCGEOGRAPHICELEMENT')).toBe(2);
    const elems = lines(texto, 'IFCGEOGRAPHICELEMENT');
    // O IFC4 não tem `VEGETATION` no enum: `USERDEFINED` com `ObjectType` 'VEGETATION'.
    expect(elems.every((l) => l.includes("'VEGETATION'") && l.endsWith('.USERDEFINED.);'))).toBe(true);
    expect(elems.some((l) => l.includes("'Ipe amarelo'"))).toBe(true);
    expect(elems.some((l) => l.includes("'Clusia'"))).toBe(true);
    expect(count(texto, 'IFCPROPERTYSET')).toBeGreaterThanOrEqual(2);
    expect(texto).toContain("'Hestia_Vegetacao'");
    expect(texto).toContain("'Altura'");
    expect(texto).toContain('IFCREAL(8.500000)');
    const idSite = /^#(\d+)=IFCSITE\(/m.exec(texto)![1]!;
    for (const el of elems) {
      const id = /^#(\d+)=/.exec(el)![1]!;
      const rel = texto.split('\n').find((l) => l.includes('IFCRELCONTAINEDINSPATIALSTRUCTURE') && l.includes(`#${id}`)) ?? '';
      expect(rel).toMatch(new RegExp(`#${idSite}\\);?$`));
    }
  });

  it('é determinístico e não gera produto sem planta', () => {
    const p = projeto();
    expect(exportIfc(p, geo, { timestamp: TS })).toBe(exportIfc(p, geo, { timestamp: TS }));
    const vazio = exportIfc(createEmptyProject('Vazio'), geo, { timestamp: TS });
    expect(count(vazio, 'IFCGEOGRAPHICELEMENT')).toBe(0);
  });
});

describe('ida e volta: vegetação', () => {
  it('planta e espalhamento voltam como eram, sem um objeto genérico por planta gerada', () => {
    const s = new ProjectStore(projeto());
    s.exec({
      type: 'addEspalhamento',
      espalhamento: makeEspalhamento({
        id: 'e2', levelId: 'lv_0', forma: 'regiao', densidade: 4, distanciaMinima: 0.28, semente: 7,
        tracado: [{ x: 4, y: 0 }, { x: 7, y: 0 }, { x: 7, y: 2 }, { x: 4, y: 2 }],
        mistura: [{ especieId: 'ixora', peso: 1, altura: 0.6, copa: 0.6 }],
      }),
    });
    const texto = exportIfc(s.project, geo, { timestamp: TS });
    expect(count(texto, 'IFCGEOGRAPHICELEMENT')).toBeGreaterThan(5);
    const volta = importIfc(texto).project;
    expect(Object.keys(volta.elements).sort()).toEqual(['e1', 'e2', 'p1']);
    for (const id of ['e1', 'e2', 'p1']) expect(volta.elements[id]).toEqual(s.project.elements[id]);
  });
});
