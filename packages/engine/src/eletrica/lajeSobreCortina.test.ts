import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeSlab, makeWall, type Project } from '@hestia/model';
import { conferirDentroDaConstrucao } from './lajeSobre.ts';

/** Pele de vidro não embute eletroduto: a descida por ela é trecho solto no ambiente. */
function projeto(tipo: string): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: tipo, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l', typeId: Object.keys(s.project.slabTypes)[0]!, levelId: 'lv_0', boundary: [{ x: 0, y: -2 }, { x: 4, y: -2 }, { x: 4, y: 2 }, { x: 0, y: 2 }], heightOffset: 3 }) });
  return s.project;
}
const descida = [{ a: [2, 0, 2.9], b: [2, 0, 0.3] }];

describe('conferência dentro da construção × pele de vidro', () => {
  it('na parede de alvenaria a descida passa', () => {
    const p = projeto(Object.keys(createEmptyProject().wallTypes).find((k) => !createEmptyProject().wallTypes[k]!.family)!);
    expect(conferirDentroDaConstrucao(p, 'lv_0', descida, 0.01)).toBeNull();
  });

  it('na pele de vidro a descida é acusada', () => {
    const base = createEmptyProject();
    const cortina = Object.keys(base.wallTypes).find((k) => base.wallTypes[k]!.family === 'curtain')!;
    expect(conferirDentroDaConstrucao(projeto(cortina), 'lv_0', descida, 0.01)).toBe('fora_da_parede');
  });
});

describe('conferência dentro da construção × linha do peitoril', () => {
  it('trecho correndo na linha do peitoril é acusado (meio tubo fica no vão); 5 cm abaixo passa', () => {
    const base = createEmptyProject();
    const alvenaria = Object.keys(base.wallTypes).find((k) => !base.wallTypes[k]!.family)!;
    const p = projeto(alvenaria);
    const janela = Object.keys(p.openingTypes).find((k) => (p.openingTypes[k]!.sill ?? 0) > 0.5)!;
    const peitoril = p.openingTypes[janela]!.sill!;
    const q = { ...p, elements: { ...p.elements, j: { id: 'j', kind: 'window', typeId: janela, hostId: 'w', offset: 2, order: 9 } as never } };
    const trecho = (z: number) => [{ a: [0.2, 0, z], b: [3.8, 0, z] }];
    expect(conferirDentroDaConstrucao(q, 'lv_0', trecho(peitoril), 0.01)).toBe('atravessa_vao');
    expect(conferirDentroDaConstrucao(q, 'lv_0', trecho(peitoril - 0.05), 0.01)).toBeNull();
  });
});
