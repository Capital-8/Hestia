import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, isComponent, makeCeiling, makeWall, ProjectStore, type Component } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from './inserirBloco.ts';

/*
 * Inserção da biblioteca com peça hospedada (0.2.9): a arandela/luminária de parede nasce ligada à parede e a luminária
 * de teto ou o terminal de ar nasce ligado ao forro (ou à laje do nível de cima), mantendo o comportamento antigo quando
 * não há hospedeiro sob o clique.
 */

function setup(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('hospedada'));
  const levelId = store.project.levels[0]!.id;
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
  useUi.setState({ levelId, selection: [], view: '3d' });
  return store;
}

const el = (store: ProjectStore, id: string): Component => store.project.elements[id] as Component;

describe('inserção de peça hospedada da biblioteca', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('arandela encaixada na parede nasce hospedada na face e segue a parede', () => {
    const store = setup();
    iniciarInsercaoBloco('fam_luz_arandela', 'clique', store);
    moverInsercaoBloco({ x: 2, y: 1.7 }, { semEncaixe: false, cameraPos: { x: 2, y: -1 } });
    const id = confirmarInsercaoBloco(false, store);
    expect(id).not.toBeNull();
    const c = el(store, id!);
    expect(c.hospedeiro).toMatchObject({ tipo: 'parede', id: 'w1' });
    const y = c.y;
    store.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    expect(isComponent(store.project.elements[id!])).toBe(true);
    expect(el(store, id!).x).toBeCloseTo(c.x + 1, 6);
    expect(el(store, id!).y).toBeCloseTo(y, 6);
  });

  it('luminária de teto nasce hospedada no forro do nível', () => {
    const store = setup();
    store.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }] }) });
    iniciarInsercaoBloco('fam_luz_plafon', 'clique', store);
    moverInsercaoBloco({ x: 3, y: 4 }, { semEncaixe: false });
    const id = confirmarInsercaoBloco(false, store);
    expect(id).not.toBeNull();
    expect(el(store, id!).hospedeiro).toEqual({ tipo: 'forro', id: 'cf1', face: 'baixo', x: 2.8, y: 3.8, rotacao: 0, profundidadeMm: 0 });
    // Forro de gesso: face inferior 2,5575 m; plafon de 80 mm encosta o topo nela => origem em 2,4775 m.
    expect(el(store, id!).z).toBeCloseTo(2.4775, 6);
  });

  it('fora do forro, a luminária continua solta (comportamento antigo)', () => {
    const store = setup();
    iniciarInsercaoBloco('fam_luz_plafon', 'clique', store);
    moverInsercaoBloco({ x: 3, y: 4 }, { semEncaixe: true });
    const id = confirmarInsercaoBloco(false, store);
    expect(el(store, id!).hospedeiro).toBeUndefined();
  });
});
