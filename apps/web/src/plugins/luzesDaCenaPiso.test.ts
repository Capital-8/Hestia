import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { esquecerAvisosDeLuz, luzesDaCena, type AvisoDeLuz } from './luzesDaCena.ts';

const FAMILIA = 'fam_luz_piso';
const BASE = familiaDaBiblioteca(FAMILIA)!;

function projeto(): Project {
  const p = createEmptyProject('luzes');
  p.componentFamilies = { [FAMILIA]: BASE };
  const c: Component = {
    id: 'cm_b246030e4q', kind: 'component', familyId: FAMILIA, typeId: null, levelId: 'lv_0',
    order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'cm_b246030e4q',
  };
  p.elements[c.id] = c;
  return p;
}

beforeEach(() => esquecerAvisosDeLuz());

describe('D28: luz da luminária de piso no contrato de cena', () => {
  it('cone externo do catálogo dentro do limite de 90° e sem aviso de luz descartada', () => {
    const avisos: AvisoDeLuz[] = [];
    const luzes = luzesDaCena(projeto(), undefined, (a) => avisos.push(a));
    expect(avisos).toEqual([]);
    expect(luzes).toHaveLength(1);
    expect(luzes[0]!.id).toBe('luz:cm_b246030e4q');
    expect(luzes[0]!.innerConeDeg).toBe(60);
    expect(luzes[0]!.outerConeDeg).toBe(90);
  });
});
