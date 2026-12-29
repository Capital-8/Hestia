import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, makeWall, type Component, type Familia } from '@hestia/model';
import { niveisComPlacas } from './legendaPlacas.ts';

function cenario(): ProjectStore {
  const p = createEmptyProject('placas');
  const familia = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida') as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.c1 = {
    id: 'c1', kind: 'component', familyId: familia.id, typeId: familia.tipoPadrao ?? null, levelId: 'lv_0', order: 2,
    x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: '',
  } as Component;
  p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
  return new ProjectStore(p);
}

describe('niveisComPlacas: cache por conteúdo', () => {
  it('editar parede reaproveita a mesma lista; mover placa refaz', () => {
    const s = cenario();
    const antes = niveisComPlacas(s.project);
    expect(antes).toEqual([{ levelId: 'lv_0', nome: 'Térreo', quantidade: 1 }]);
    s.exec({ type: 'setWallEnds', id: 'w1', a: { x: 0, y: 1 }, b: { x: 4, y: 1 } });
    const depoisParede = niveisComPlacas(s.project);
    expect(depoisParede).toBe(antes);
    s.exec({ type: 'updateComponent', id: 'c1', patch: { x: 2 } });
    const depoisComponente = niveisComPlacas(s.project);
    expect(depoisComponente).not.toBe(antes);
    expect(depoisComponente).toEqual(antes);
  });
});
