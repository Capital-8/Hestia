import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, FAMILIA_ARMARIO, type Component, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/mapping.ts';
import { ifcBoxes, ref as boxRef } from '../ifcImport/ifcTestKit.ts';
import type { IfcGeometry } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

/** Spot de embutir do catálogo (800 lm, 3000 K, 25°/45°), com a fotometria sobrescrita pela instância. */
function spot(): Component {
  return {
    id: 'luz1',
    kind: 'component',
    familyId: 'fam_luz_spot_embutir',
    typeId: 'padrao',
    levelId: 'lv_0',
    order: 1,
    x: 1.25,
    y: -0.5,
    z: 2.7,
    rotation: 0.5,
    mirrored: false,
    mark: 'L-01',
    values: { 'luz.fluxoLm': 950, 'luz.kelvin': 3500, 'luz.coneExterno': 30, 'luz.sombra': false },
  };
}

function projectWith(comp?: Component): Project {
  const p = createEmptyProject('Luminária');
  p.componentFamilies = { [familiaDaBiblioteca('fam_luz_spot_embutir')!.id]: structuredClone(familiaDaBiblioteca('fam_luz_spot_embutir')!) };
  if (comp) p.elements[comp.id] = comp;
  return p;
}

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

describe('exportIfc: luminária (IFCLIGHTFIXTURE)', () => {
  const text = exportIfc(projectWith(spot()), EMPTY, { timestamp: TS });

  it('sai como IFCLIGHTFIXTURE com ObjectType = família e o tipo IfcLightFixtureType com PredefinedType de fonte direcional', () => {
    expect(count(text, 'IFCLIGHTFIXTURE')).toBe(1);
    // A ocorrência tipada deixa o PredefinedType vazio (OJT001); ele fica no IfcLightFixtureType.
    expect(text).toMatch(/IFCLIGHTFIXTURE\('[^']*',\$,'[^']*',\$,'fam_luz_spot_embutir',#\d+,#\d+,'L-01',\$\);/);
    expect(count(text, 'IFCLIGHTFIXTURETYPE')).toBe(1);
    expect(text).toMatch(/=IFCLIGHTFIXTURETYPE\([^;]*\.DIRECTIONSOURCE\.\);/);
    expect(count(text, 'IFCFURNITURE')).toBe(0);
  });

  it('o Pset_LightFixtureTypeCommon traz fluxo, temperatura, feixe, fontes e sombra literais', () => {
    expect(text).toContain("'Pset_LightFixtureTypeCommon'");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('LuminousFlux',$,IFCINTEGER(950),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('ColorTemperature',$,IFCINTEGER(3500),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('BeamAngle',$,IFCINTEGER(30),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('NumberOfSources',$,IFCINTEGER(1),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('CastsShadow',$,IFCBOOLEAN(.F.),$)");
  });

  it('o IfcLocalPlacement guarda x, y, z e a rotação (cos/sin do eixo X)', () => {
    expect(text).toContain('IFCCARTESIANPOINT((1.250000,-0.500000,2.700000))');
    expect(text).toContain('IFCDIRECTION((0.877583,0.479426,0.000000))');
  });

  it('ida e volta: importa a mesma família, posição, rotação e valores de fotometria', () => {
    const { project } = importIfc(text);
    const comp = Object.values(project.elements).find((e) => e.kind === 'component') as Component;
    expect(comp.familyId).toBe('fam_luz_spot_embutir');
    expect(comp.levelId).toBe('lv_0');
    expect(comp.x).toBeCloseTo(1.25, 6);
    expect(comp.y).toBeCloseTo(-0.5, 6);
    expect(comp.z).toBeCloseTo(2.7, 6);
    expect(comp.rotation).toBeCloseTo(0.5, 6);
    expect(comp.mark).toBe('L-01');
    expect(comp.values?.['luz.fluxoLm']).toBe(950);
    expect(comp.values?.['luz.kelvin']).toBe(3500);
    expect(comp.values?.['luz.coneExterno']).toBe(30);
    expect(comp.values?.['luz.sombra']).toBe(false);
    expect(project.componentFamilies?.[comp.familyId]?.luz).toBeDefined();
  });
});

describe('exportIfc: projeto sem luminária', () => {
  it('cadastrar a família de iluminação sem instância não muda o texto e não escreve IFCLIGHTFIXTURE', () => {
    const semFamilia = exportIfc(createEmptyProject('Luminária'), EMPTY, { timestamp: TS });
    const comFamilia = exportIfc(projectWith(), EMPTY, { timestamp: TS });
    expect(comFamilia).toBe(semFamilia);
    expect(count(comFamilia, 'IFCLIGHTFIXTURE')).toBe(0);
  });

  it('o móvel continua IFCFURNITURE (o caminho dos componentes de antes não mudou)', () => {
    const p = createEmptyProject('Com móvel');
    p.componentFamilies = { [FAMILIA_ARMARIO.id]: structuredClone(FAMILIA_ARMARIO) };
    p.elements.c1 = { ...spot(), id: 'c1', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', values: undefined };
    const out = exportIfc(p, EMPTY, { timestamp: TS });
    expect(count(out, 'IFCFURNITURE')).toBe(1);
    expect(count(out, 'IFCLIGHTFIXTURE')).toBe(0);
  });
});

describe('importIfc: IfcLightFixture de outro programa (sem extensão Hestia)', () => {
  it('vira componente da família de iluminação mais próxima com a fotometria das propriedades', () => {
    const pset = [
      "#201=IFCPROPERTYSINGLEVALUE('LuminousFlux',$,IFCREAL(1200.),$);",
      "#202=IFCPROPERTYSINGLEVALUE('ColorTemperature',$,IFCREAL(2700.),$);",
      "#203=IFCPROPERTYSINGLEVALUE('BeamAngle',$,IFCREAL(36.),$);",
      "#204=IFCPROPERTYSINGLEVALUE('CastsShadow',$,IFCBOOLEAN(.T.),$);",
      "#205=IFCPROPERTYSET('PROPSET0000000000000205',$,'Pset_LightFixtureTypeCommon',$,(#201,#202,#203,#204));",
      `#206=IFCRELDEFINESBYPROPERTIES('RELDEFS0000000000000206',$,$,$,(#${boxRef(1).slice(1)}),#205);`,
    ];
    const text = ifcBoxes(
      [{ id: 1, type: 'IFCLIGHTFIXTURE', name: 'Spot de embutir', x: 2, y: 3, z: 0, dx: 0.09, dy: 0.09, dz: 0.085, tail: '.DIRECTIONSOURCE.' }],
      pset,
    );
    const { project } = importIfc(text);
    const comps = Object.values(project.elements).filter((e) => e.kind === 'component') as Component[];
    expect(comps).toHaveLength(1);
    const comp = comps[0]!;
    expect(comp.familyId).toBe('fam_luz_spot_embutir');
    expect(comp.x).toBe(2);
    expect(comp.y).toBe(3);
    expect(comp.z).toBe(0);
    expect(comp.values?.['luz.fluxoLm']).toBe(1200);
    expect(comp.values?.['luz.kelvin']).toBe(2700);
    expect(comp.values?.['luz.coneExterno']).toBe(36);
    expect(comp.values?.['luz.sombra']).toBe(true);
    expect(project.componentFamilies?.[comp.familyId]?.luz).toBeDefined();
  });
});
