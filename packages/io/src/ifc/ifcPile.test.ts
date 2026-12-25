import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePile, type Pile, type PileType, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { pileKindOf } from './ifcStructural.ts';
import { importIfc } from '../ifcImport/index.ts';
import type { IfcGeometry } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const VAZIA: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };
const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

const tipoEscavada: PileType = {
  id: 'pt_escavada_40',
  name: 'Estaca escavada Ø40',
  code: 'E-40',
  description: 'Estaca escavada de concreto armado',
  radiusM: 0.2,
  materialId: 'mat_concreto',
  armadura: [
    { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6 },
    { papel: 'estribo', bitolaMm: 6.3, espacamentoCm: 20 },
  ],
  recobrimentoMm: 30,
};

const p1: Pile = {
  ...makePile({ id: 'e1', typeId: tipoEscavada.id, levelId: 'lv_0', at: { x: 6, y: 8 }, length: 8, topOffset: -0.6, mark: 'E1', marca: 'E1' }),
  order: 1,
  rotation: Math.PI / 6,
  armadura: [{ papel: 'longitudinal', bitolaMm: 16, quantidade: 5, ganchoInicio: 90 }],
  armaduraPosicoes: { 'long:16:5': 4 },
  estrutural: true,
};

function projeto(): Project {
  const p = createEmptyProject('Estacas');
  p.pileTypes = { [tipoEscavada.id]: structuredClone(tipoEscavada), [ 'pt_driven' ]: { id: 'pt_driven', name: 'Estaca cravada', code: 'E-30', description: '', radiusM: 0.15, materialId: 'mat_concreto' } };
  p.elements[p1.id] = structuredClone(p1);
  return p;
}

describe('estaca no IFC', () => {
  const p = projeto();
  const text = exportIfc(p, VAZIA, { timestamp: TS });

  it('sai como IFCPILE com IFCPILETYPE, PredefinedType coerente, material, corpo, nível e dados próprios', () => {
    expect(count(text, 'IFCPILE')).toBe(1);
    expect(count(text, 'IFCPILETYPE')).toBe(1);
    expect(text).toContain('.BORED.');
    expect(text).toContain('IFCRELDEFINESBYTYPE');
    expect(text).toContain('IFCRELASSOCIATESMATERIAL');
    expect(text).toContain('IFCRELCONTAINEDINSPATIALSTRUCTURE');
    expect(text).toContain('Pset_PileCommon');
    expect(text).toContain("'Hestia_Estaca'");
    expect(text).toContain("'Comprimento',$,IFCINTEGER(8)");
    expect(text).toContain('IFCEXTRUDEDAREASOLID');
    expect(text).toContain('IFCBUILDINGSTOREY');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('NaN');
  });

  it('escolhe o PredefinedType pelo método declarado no tipo', () => {
    expect(pileKindOf({ name: 'Estaca escavada', description: '' })).toBe('BORED');
    expect(pileKindOf({ name: 'Estaca cravada', description: '' })).toBe('DRIVEN');
    expect(pileKindOf({ name: 'Estaca de concreto', description: '' })).toBe('NOTDEFINED');
    expect(pileKindOf({ name: 'Estaca injetada', description: '' })).toBe('JETGROUTING');
  });

  it('ida e volta devolve a mesma estaca, com tipo, armadura, posições, marca e material', () => {
    const { project } = importIfc(text);
    const voltou = project.elements.e1 as Pile | undefined;
    expect(voltou).toBeDefined();
    expect(voltou!.kind).toBe('pile');
    expect(voltou).toEqual(p1);
    expect(project.pileTypes).toEqual(p.pileTypes);
  });

  it('é determinístico e sem estaca não escreve IFCPILE', () => {
    expect(exportIfc(p, VAZIA, { timestamp: TS })).toBe(text);
    expect(count(exportIfc(createEmptyProject('sem'), VAZIA, { timestamp: TS }), 'IFCPILE')).toBe(0);
  });
});
