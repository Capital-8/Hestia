import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeRoom, makeWall, ProjectStore, type Command, type Project } from '@hestia/model';
import { openingTagPoint, TAG_PLACE_GAP } from './tagPlacement.ts';

/** Raio do contorno (2,5 mm) a 1:50, em m. */
const RAIO = 2.5 * 0.05;

const parede = (id: string, a: { x: number; y: number }, b: { x: number; y: number }) =>
  ({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a, b, height: 3 }) }) as Command;

function casa(): ProjectStore {
  const store = new ProjectStore(createEmptyProject());
  store.exec(parede('w1', { x: 0, y: 0 }, { x: 4, y: 0 }));
  store.exec({ type: 'addOpening', opening: { kind: 'window', id: 'j1', hostId: 'w1', typeId: 'ot_j120', offset: 2, sillHeight: 1, flipHand: false, flipFacing: false, mark: '' } } as unknown as Command);
  return store;
}

const meiaEspessura = (p: Project) => p.wallTypes['wt_alv14']!.layers.reduce((s, l) => s + l.thickness, 0) / 2;

const ponto = (p: Project) => openingTagPoint(p, 'j1', { scale: 50 })!;

describe('posição da etiqueta de esquadria', () => {
  it('sem nada por perto, fica a TAG_PLACE_GAP da face, no meio do vão', () => {
    const at = ponto(casa().project);
    expect(at.x).toBeCloseTo(2, 9);
    // Face externa de `wt_alv14` (17 cm de camadas, eixo no meio) mais o afastamento.
    expect(Math.abs(at.y)).toBeCloseTo(meiaEspessura(casa().project) + TAG_PLACE_GAP, 6);
  });

  it('desvia da linha e do texto da cota, do mesmo lado da parede e sempre igual', () => {
    const store = casa();
    const partida = ponto(store.project);
    const lado = Math.sign(partida.y);
    // Linha de cota 0,12 m aquém do ponto de partida: o texto dela cai sobre o contorno.
    const linha = partida.y - lado * 0.12;
    store.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'dim_t', a: { x: 1.4, y: 0 }, b: { x: 2.6, y: 0 }, offset: linha, mode: 'horizontal' } } as Command);
    const at = ponto(store.project);
    expect(at).not.toEqual(partida);
    expect(Math.sign(at.y)).toBe(lado);
    expect(Math.abs(at.y - linha)).toBeGreaterThanOrEqual(RAIO - 1e-9);
    expect(ponto(store.project)).toEqual(at);
  });

  it('desvia do nome do ambiente', () => {
    const store = casa();
    const partida = ponto(store.project);
    const y = Math.sign(partida.y) * 3;
    store.exec(parede('w2', { x: 4, y: 0 }, { x: 4, y }));
    store.exec(parede('w3', { x: 4, y }, { x: 0, y }));
    store.exec(parede('w4', { x: 0, y }, { x: 0, y: 0 }));
    store.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 2, y: y / 2 }, labelPosition: partida }) } as Command);
    const at = ponto(store.project);
    // Caixa do nome "Sala": 4 letras; o centro da etiqueta fica fora dela por pelo menos o raio.
    expect(Math.hypot(at.x - partida.x, at.y - partida.y)).toBeGreaterThanOrEqual(RAIO - 1e-9);
  });

  it('desvia de outra etiqueta', () => {
    const store = casa();
    const partida = ponto(store.project);
    store.exec({ type: 'addTag', levelId: 'lv_0', item: { id: 'tag_t', hostId: 'w1', at: partida, property: 'type', familyId: 'x', leader: false } } as unknown as Command);
    const at = ponto(store.project);
    expect(Math.hypot(at.x - partida.x, at.y - partida.y)).toBeGreaterThanOrEqual(2 * RAIO - 1e-9);
  });
});
