import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component } from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

const fundoDe = (id: string, sombreado: boolean, values: Component['values'] = {}): string => {
  const p = createEmptyProject('t');
  p.componentFamilies = { [id]: familiaDaBiblioteca(id)! };
  const levelId = p.levels[0]!.id;
  p.elements.c = { id: 'c', kind: 'component', familyId: id, typeId: null, levelId, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c', values } as Component;
  return componentsPlanOps(p, levelId, LIGHT, undefined, sombreado).fills.find((f) => f.simbolo === true)!.color;
};

describe('móvel com símbolo próprio na planta sombreada', () => {
  it('leva a cor do acabamento; sem sombreado, o fundo do papel', () => {
    for (const id of ['fam_mesa_jantar', 'fam_sofa', 'fam_cadeira']) {
      expect(fundoDe(id, false), id).toBe(LIGHT.bg);
      expect(fundoDe(id, true), id).not.toBe(LIGHT.bg);
    }
  });

  it('acompanha a troca de tecido do sofá', () => {
    expect(fundoDe('fam_sofa', true, { acab: 'comp_tecido_couro' })).not.toBe(fundoDe('fam_sofa', true));
  });
});
