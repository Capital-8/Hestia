import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, ProjectStore, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

/** Oitão de 6 m: topo em V, 3,205 m nas pontas e 4,105 m na cumeeira (x = 3). */
function gable(topProfile?: Array<{ t: number; h: number }>, height = 4.105): { p: Project; geo: IfcGeometry } {
  const s = new ProjectStore(createEmptyProject());
  s.exec({
    type: 'addWall',
    wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3, attachTopToRoof: true }),
  });
  const th = 0.15;
  const footprints = [[[{ x: 0, y: th / 2 }, { x: 6, y: th / 2 }, { x: 6, y: -th / 2 }, { x: 0, y: -th / 2 }]]];
  return {
    p: s.project,
    geo: { walls: [{ wallId: 'w1', footprints, baseZ: 0, height, topProfile }], openings: [], floors: [], slabs: [], roofs: [], stairs: [] },
  };
}

describe('topo de parede anexada ao telhado (oitão)', () => {
  const profile = [{ t: 0, h: 3.205 }, { t: 3, h: 4.105 }, { t: 6, h: 3.205 }];

  it('com perfil em V recorta a malha triangulada até o perfil (sem booleano na ReferenceView)', () => {
    const { p, geo } = gable(profile);
    const text = exportIfc(p, geo, { timestamp: TS });
    expect(count(text, 'IFCPOLYGONALBOUNDEDHALFSPACE')).toBe(0);
    expect(count(text, 'IFCBOOLEANCLIPPINGRESULT')).toBe(0);
    expect(text).not.toContain('IFCFACETEDBREP');
    expect(text).toMatch(/IFCSHAPEREPRESENTATION\(#\d+,'Body','Tessellation'/);
    expect(text).toContain('IFCTRIANGULATEDFACESET(');
    // O topo segue o perfil em V: os vértices de topo incluem o beiral (3,205 m) e a cumeeira (4,105 m).
    const coords = /IFCCARTESIANPOINTLIST3D\(([^;]*)\);/.exec(text)?.[1] ?? '';
    const zs = [...coords.matchAll(/\(-?[\d.]+,-?[\d.]+,(-?[\d.]+)\)/g)].map((m) => Number(m[1]));
    expect(Math.max(...zs)).toBeCloseTo(4.105, 6);
    expect(zs.some((z) => Math.abs(z - 3.205) < 1e-6)).toBe(true);
  });

  it('com topo plano continua prisma simples, sem recorte', () => {
    const { p, geo } = gable([{ t: 0, h: 3 }, { t: 6, h: 3 }], 3);
    const text = exportIfc(p, geo, { timestamp: TS });
    expect(count(text, 'IFCPOLYGONALBOUNDEDHALFSPACE')).toBe(0);
  });

  it('sem perfil não recorta', () => {
    const { p, geo } = gable();
    expect(count(exportIfc(p, geo, { timestamp: TS }), 'IFCBOOLEANCLIPPINGRESULT')).toBe(0);
  });
});
