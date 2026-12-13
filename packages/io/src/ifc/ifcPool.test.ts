import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePool, type Pool, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/*
 * Piscina no IFC4 (item 5): um `IFCBUILDINGELEMENTPROXY` no pavimento, com a geometria da caixa e o volume de água em
 * `Hestia_Piscina`/`Hestia_PiscinaAgua`. Valores literais do tipo de alvenaria (retangular 4×8): 31,45 m³ de água,
 * 52,16 m² de revestimento e 24 m de perímetro de borda.
 */

const TS = '2026-01-01T00:00:00';

const GEO: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [], ramps: [] };

const PISCINA: Pool = {
  ...makePool({ id: 'p1', levelId: 'lv_0', typeId: 'pool_alvenaria', mark: 'PI-01', params: { center: { x: 0, y: 0 }, width: 4, length: 8 } }),
  order: 0,
};

const projeto = (pool: Pool = PISCINA): Project => {
  const p = createEmptyProject('Teste');
  p.elements[pool.id] = pool;
  return p;
};

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

describe('exportIfc: piscina', () => {
  const text = exportIfc(projeto(), GEO, { timestamp: TS });

  it('sai um IFCBUILDINGELEMENTPROXY contido no pavimento', () => {
    expect(count(text, 'IFCBUILDINGELEMENTPROXY')).toBe(1);
    expect(text).toContain("'PISCINA'");
    expect(text).toContain("'PI-01'");
  });

  it('leva o volume de água e os quantitativos nos psets da piscina', () => {
    expect(text).toContain("'Hestia_Piscina'");
    expect(text).toContain("'Hestia_PiscinaAgua'");
    expect(text).toContain("'VolumeAgua'");
    expect(text).toContain('IFCREAL(31.450000)');
    expect(text).toContain('IFCREAL(52.160000)');
    expect(text).toContain('IFCINTEGER(24)');
    expect(text).toContain('IFCREAL(25.160000)');
  });

  it('usa o material da água (`mat_agua`) na caixa exportada', () => {
    expect(text).toContain("'Hestia_PiscinaAgua'");
    expect(text).toContain('IFCMATERIAL');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('NaN');
  });

  it('é determinístico com o mesmo carimbo de tempo', () => {
    expect(exportIfc(projeto(), GEO, { timestamp: TS })).toBe(text);
  });

  it('contorno livre também vira caixa (um proxy)', () => {
    const livre: Pool = {
      ...PISCINA,
      shape: 'free',
      boundary: [
        { x: 0, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 4 },
        { x: 0, y: 4 },
      ],
    };
    expect(count(exportIfc(projeto(livre), GEO, { timestamp: TS }), 'IFCBUILDINGELEMENTPROXY')).toBe(1);
  });

  it('sem piscina não sai proxy', () => {
    expect(count(exportIfc(createEmptyProject('Teste'), GEO, { timestamp: TS }), 'IFCBUILDINGELEMENTPROXY')).toBe(0);
  });
});
