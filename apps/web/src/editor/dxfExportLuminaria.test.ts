import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { dxfLayerTableOf, planDxf } from './dxfExport.ts';

/** Spot do catálogo no nível `lv_0`, em (1, 2). */
function spot(): Component {
  return {
    id: 'luz1',
    kind: 'component',
    familyId: 'fam_luz_spot_embutir',
    typeId: 'padrao',
    levelId: 'lv_0',
    order: 1,
    x: 1,
    y: 2,
    z: 2.7,
    rotation: 0,
    mirrored: false,
    mark: 'L-01',
  };
}

/** Projeto com a família de iluminação no cadastro; a instância entra só quando pedida. */
function projectWithLight(comInstancia: boolean): Project {
  const p = createEmptyProject('Luminárias');
  const spotFamily = familiaDaBiblioteca('fam_luz_spot_embutir')!;
  p.componentFamilies = { [spotFamily.id]: structuredClone(spotFamily) };
  if (comInstancia) p.elements.luz1 = spot();
  return p;
}

describe('planDxf: camada HESTIA_LUMINARIA', () => {
  it('a luminária entra no arquivo na camada própria, com o amarelo (ACI 2)', () => {
    const p = projectWithLight(true);
    const text = planDxf(p, 'lv_0');
    expect(text).toContain('\r\nHESTIA_LUMINARIA\r\n');
    // Só a luminária no nível: a camada COMPONENTES (contorno de móvel) não entra.
    expect(text).not.toContain('\r\nCOMPONENTES\r\n');
    const row = dxfLayerTableOf(p, { kind: 'plan', levelId: 'lv_0' }).find((r) => r.name === 'HESTIA_LUMINARIA');
    expect(row?.style).toEqual({ color: 2, lineWeight: -3, linetype: 'CONTINUOUS' });
  });

  it('sem instância de luminária a camada não entra e o DXF é o de antes', () => {
    const semFamilia = createEmptyProject('Vazio');
    const comFamilia = projectWithLight(false);
    expect(planDxf(comFamilia, 'lv_0')).toBe(planDxf(semFamilia, 'lv_0'));
    expect(planDxf(comFamilia, 'lv_0')).not.toContain('HESTIA_LUMINARIA');
    expect(dxfLayerTableOf(comFamilia, { kind: 'plan', levelId: 'lv_0' }).some((r) => r.name === 'HESTIA_LUMINARIA')).toBe(false);
  });
});
