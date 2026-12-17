import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, type Component, type Familia, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/* 0.3.0: abrigo de gás, ventilação permanente e suporte de extintor saem no IFC como proxy com PredefinedType USERDEFINED. */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };
const IDS = ['fam_inc_abrigo_gas', 'fam_inc_ventilacao_permanente', 'fam_inc_suporte_extintor'];

function cena(id: string): Project {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`Família ${id} não está na biblioteca MEP.`);
  const p = createEmptyProject('Incêndio 0.3.0');
  p.componentFamilies = { [f.id]: structuredClone(f as Familia) };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: f.id, typeId: null, levelId: 'lv_0', order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'C1',
  };
  p.elements.c1 = c;
  return p;
}

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

describe('IFC dos itens novos do preventivo (0.3.0)', () => {
  for (const id of IDS) {
    it(`${id}: sai como IFCBUILDINGELEMENTPROXY USERDEFINED com malha e Pset do tipo`, () => {
      const text = exportIfc(cena(id), EMPTY, { timestamp: TS });
      expect(count(text, 'IFCBUILDINGELEMENTPROXY')).toBe(1);
      expect(text).toMatch(/=IFCBUILDINGELEMENTPROXY\([^;]*\.USERDEFINED\.\);/);
      expect(count(text, 'IFCTRIANGULATEDFACESET')).toBe(1);
      expect(text).toContain('Pset_BuildingElementProxyTypeCommon');
      expect(text).toContain(`IFCLABEL('${id}')`);
    });
  }
});
