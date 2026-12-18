import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, type Component, type Project } from '@hestia/model';
import { DXF_LAYER_COMPONENTE, dxfComponentEntities } from './dxfComponentes.ts';

/** Projeto vazio com a família pedida e um trecho horizontal de eletroduto/tubo na cota dada. */
function cena(familyId: string, z: number, typeId = 'dn20'): Project {
  const p = createEmptyProject('dxf-eletroduto');
  const base = BIBLIOTECA_MEP.find((f) => f.id === familyId);
  if (!base) throw new Error(`família ausente: ${familyId}`);
  p.componentFamilies = { [familyId]: structuredClone(base) };
  const c: Component = {
    id: 'tubo1', kind: 'component', familyId, typeId, levelId: 'lv_0', order: 1,
    x: 1, y: 2, z, rotation: 0, mirrored: false, mark: 'tubo1',
    inclinacao: [Math.PI / 2, 0], values: { L: 2000 },
  };
  p.elements[c.id] = c;
  return p;
}

describe('DXF dos componentes: eletroduto no piso tracejado', () => {
  it('eletroduto elétrico no piso sai com o tipo de linha tracejado; no teto, contínuo', () => {
    const piso = dxfComponentEntities(cena('fam_eletroduto_rigido', 0), 'lv_0');
    const teto = dxfComponentEntities(cena('fam_eletroduto_rigido', 2.8), 'lv_0');
    expect(piso.length).toBeGreaterThan(0);
    expect(teto.length).toBeGreaterThan(0);
    expect(piso.every((e) => e.layer === DXF_LAYER_COMPONENTE)).toBe(true);
    expect(piso.every((e) => e.kind === 'polyline' && e.dashed === true)).toBe(true);
    expect(teto.every((e) => e.kind === 'polyline' && e.dashed !== true)).toBe(true);
  });

  it('tubo de água no piso continua contínuo no DXF', () => {
    const agua = dxfComponentEntities(cena('fam_pvc_esgoto_tubo_corte', 0, 'dn100'), 'lv_0');
    expect(agua.length).toBeGreaterThan(0);
    expect(agua.every((e) => e.kind === 'polyline' && e.dashed !== true)).toBe(true);
  });
});
