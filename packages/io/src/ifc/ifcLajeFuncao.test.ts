import { describe, expect, it } from 'vitest';
import { buildTemplate, makeSlab, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry, IfcPolygon, IfcWallGeo } from './ifcTypes.ts';

/* Laje sem função declarada: cobertura só quando é a mais alta e não há pavimento apoiado nela. */

const TS = '2026-01-01T00:00:00';
const quadrado: IfcPolygon = [[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }]];

/** Tipo IFC da laje de topo em z = 3 m, com as paredes dadas. */
function tipoDaLaje(paredes: Array<{ baseZ: number; height: number }>): string {
  const base = buildTemplate('blank');
  const typeId = Object.keys(base.slabTypes)[0]!;
  const tipo = { ...base.slabTypes[typeId]! };
  delete tipo.funcao;
  const laje = { ...makeSlab({ id: 's1', typeId, levelId: 'lv_0', boundary: quadrado[0]! }), order: 1 };
  const p: Project = { ...base, slabTypes: { ...base.slabTypes, [typeId]: tipo }, elements: { s1: laje } };
  const walls: IfcWallGeo[] = paredes.map((w, i) => ({ wallId: `w${i}`, footprints: [quadrado], ...w }));
  const prisms = [{ polygon: quadrado, bottom: { a: 0, b: 0, c: 2.85 }, top: { a: 0, b: 0, c: 3 } }];
  const geo: IfcGeometry = { walls, openings: [], floors: [], slabs: [{ slabId: 's1', prisms }], roofs: [], stairs: [] };
  const linha = exportIfc(p, geo, { timestamp: TS }).split('\n').find((l) => l.includes('=IFCSLAB('))!;
  return /\.(\w+)\.\);$/.exec(linha)![1]!;
}

describe('IFC: função da laje sem declaração', () => {
  it('a mais alta, sem nada apoiado, é cobertura', () => {
    expect(tipoDaLaje([{ baseZ: 0, height: 2.85 }])).toBe('ROOF');
  });

  it('com platibanda em cima continua cobertura', () => {
    expect(tipoDaLaje([{ baseZ: 0, height: 2.85 }, { baseZ: 3, height: 1.1 }])).toBe('ROOF');
  });

  it('entre pavimentos, com a cobertura ainda por modelar, é piso', () => {
    expect(tipoDaLaje([{ baseZ: 0, height: 2.85 }, { baseZ: 3, height: 2.8 }])).toBe('FLOOR');
  });
});
