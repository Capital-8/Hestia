import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeRamp,
  makeRoom,
  makeStair,
  makeWall,
  type Project,
} from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry, IfcPolygon, IfcPrism } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';

const rect: IfcPolygon = [[
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 3 },
  { x: 0, y: 3 },
]];
const prism = (z0: number, z1: number): IfcPrism => ({ polygon: rect, top: { a: 0, b: 0, c: z1 }, bottom: { a: 0, b: 0, c: z0 } });

function cena(): { p: Project; geo: IfcGeometry } {
  const s = new ProjectStore(createEmptyProject('Piso 3D'));
  const anel = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
  anel.forEach((a, i) => {
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % anel.length]!, locationLine: 'finishInterior' }) });
  });
  s.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 2, y: 1.5 } }), pisoAntiderrapante: 'Classe 3' } });
  s.exec({ type: 'addStair', stair: { ...makeStair({ id: 'esc', typeId: 'stt_monolitica', levelId: 'lv_0', mark: 'E1' }), pisoAntiderrapante: 'Classe 2' } });
  s.exec({ type: 'addRamp', ramp: { ...makeRamp({ id: 'ram', typeId: 'rmt_concreto_padrao', levelId: 'lv_0', mark: 'R1' }), pisoAntiderrapante: 'Classe 1' } });
  const geo: IfcGeometry = {
    walls: [],
    openings: [],
    floors: [],
    slabs: [],
    roofs: [],
    stairs: [{
      stairId: 'esc', levelId: 'lv_0', spiral: false, riserHeight: 0.18,
      flights: [{ componentIndex: 1, pieces: [prism(0.18, 0.36), prism(0.36, 0.54)], treads: 2, risers: 3 }],
      landings: [prism(0.54, 0.72)],
    }],
    ramps: [{
      rampId: 'ram', levelId: 'lv_0', shape: 'straight', slope: 1 / 12,
      flights: [{ componentIndex: 1, prism: prism(0, 0.4), length: 4.8 }],
      landings: [],
    }],
  };
  return { p: s.project, geo };
}

describe('IFC mantém o piso antiderrapante em ambiente, escada e rampa', () => {
  it('grava classe e número da chamada em Hestia_PreventivoIncendio nos três elementos', () => {
    const { p, geo } = cena();
    const text = exportIfc(p, geo, { timestamp: TS });
    expect(text).toContain("'Hestia_PreventivoIncendio'");
    expect((text.match(/AntiSlipFloorClass/g) ?? []).length).toBe(3);
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('AntiSlipFloorClass',$,IFCLABEL('Classe 3'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('AntiSlipFloorClass',$,IFCLABEL('Classe 2'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('AntiSlipFloorClass',$,IFCLABEL('Classe 1'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('NumeroChamada',$,IFCINTEGER(1),$)");
    // O registro nativo também leva o campo, para a volta sem heurística.
    expect(text).toContain('pisoAntiderrapante');
    expect(text).not.toContain('piso-antiderrapante-sem-marcacao');
  });

  it('sem marcação não polui o IFC com o conjunto do piso', () => {
    const { p, geo } = cena();
    const sem: Project = {
      ...p,
      elements: Object.fromEntries(Object.entries(p.elements).map(([id, e]) => {
        const c = { ...e } as Record<string, unknown>;
        delete c.pisoAntiderrapante;
        return [id, c];
      })) as unknown as Project['elements'],
    };
    const text = exportIfc(sem, geo, { timestamp: TS });
    expect(text).not.toContain('AntiSlipFloorClass');
    expect(text).not.toContain('Hestia_PreventivoIncendio');
  });
});
