import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Familia, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

function projeto(): Project {
  const p = createEmptyProject('Preventivo');
  const familias: Record<string, Familia> = {};
  for (const id of ['fam_inc_extintor_pqs', 'fam_inc_bloco_emergencia']) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  p.elements.ext = {
    id: 'ext', kind: 'component', familyId: 'fam_inc_extintor_pqs', typeId: 'pqs6', levelId: 'lv_0', order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'E1',
  };
  p.elements.bloco = {
    id: 'bloco', kind: 'component', familyId: 'fam_inc_bloco_emergencia', typeId: null, levelId: 'lv_0', order: 2,
    x: 3, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'B1',
    values: { nivelIluminacao: 30, potencia: 8, hInst: 2300, mostrarAnotacao: true },
  };
  return p;
}

describe('IFC mantém chamada e anotação do preventivo', () => {
  it('grava número da chamada e dados de iluminação de emergência no Hestia_Preventivo', () => {
    const text = exportIfc(projeto(), EMPTY, { timestamp: TS });
    expect(text).toContain("'Hestia_Preventivo'");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('NumeroChamada',$,IFCINTEGER(2),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('NivelIluminacao',$,IFCINTEGER(30),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Potencia',$,IFCINTEGER(8),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('AlturaAnotacao',$,IFCREAL(2.300000),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('MostrarAnotacao',$,IFCBOOLEAN(.T.),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Anotacao',$,IFCLABEL('NI: 30 lx");
    expect(text).toContain("P: 8 W");
    expect(text).toContain("H: 2,30 m'");
  });
});
