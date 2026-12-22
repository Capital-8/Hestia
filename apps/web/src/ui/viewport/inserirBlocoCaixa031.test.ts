import { beforeEach, describe, expect, it } from 'vitest';
import { caixaLocalDoComponente } from '@hestia/engine';
import { createEmptyProject, isComponent, makeWall, pontoNoMundo, ProjectStore, type Component } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from './inserirBloco.ts';

/* A inserção pela Biblioteca encaixa tomada/interruptor e caixa avulsa postos no mesmo lugar da parede. */

function sala(): ProjectStore {
  const store = new ProjectStore(createEmptyProject());
  const levelId = store.project.levels[0]!.id;
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: 8, y: 6 }, b: { x: 0, y: 6 } }) });
  useUi.setState({ levelId, selection: [], view: 'plan' });
  return store;
}

function inserir(store: ProjectStore, familiaId: string, x: number): Component {
  iniciarInsercaoBloco(familiaId, 'clique', store);
  moverInsercaoBloco({ x, y: 5.9 }, { pxPorM: 100, desligarSnap: false });
  const id = confirmarInsercaoBloco(false, store)!;
  const c = store.project.elements[id];
  if (!isComponent(c)) throw new Error('não inseriu');
  return c;
}

const centro = (store: ProjectStore, c: Component): number => {
  const b = caixaLocalDoComponente(store.project, c)!;
  return pontoNoMundo(c, { x: (b.min[0] + b.max[0]) / 2, y: 0, z: 0 }).x;
};

describe('inserção pela Biblioteca: caixa e tomada/interruptor', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('tomada sobre caixa 4×2: mesmo centro, ligada à caixa e marcada com caixa', () => {
    const store = sala();
    const caixa = inserir(store, 'fam_caixa_4x2', 5.6);
    const tomada = inserir(store, 'fam_tomada_2p_t', 5.6);
    expect(tomada.caixaEmbutida).toBe(true);
    expect(tomada.caixaId).toBe(caixa.id);
    expect(centro(store, tomada)).toBeCloseTo(centro(store, caixa), 3);
  });

  it('caixa 4×2 posta sobre a tomada: a tomada passa a morar nela', () => {
    const store = sala();
    const tomada = inserir(store, 'fam_tomada_2p_t', 3);
    const caixa = inserir(store, 'fam_caixa_4x2', 3);
    const depois = store.project.elements[tomada.id] as Component;
    expect(depois.caixaId).toBe(caixa.id);
    expect(centro(store, caixa)).toBeCloseTo(centro(store, depois), 3);
  });
});
