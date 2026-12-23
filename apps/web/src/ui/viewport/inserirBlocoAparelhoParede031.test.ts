import { beforeEach, describe, expect, it } from 'vitest';
import { caixaLocalDoComponente } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, pontoNoMundo, ProjectStore, type Component } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { clickAt, makeEnv, tool } from '@hestia/tools/src/testEnv.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from './inserirBloco.ts';

/*
 * Ficha hidro-aparelhos (031), A2: lavatório e chuveiro (louças de parede) clicados por dentro do banheiro ficavam na
 * face oposta (corpo atravessava a parede e saía do lado de fora). A parede fica no eixo y = 2 (alvenaria de 0,184 m):
 * face interna/banheiro em y = 1,908 e externa em y = 2,092. A peça tem o FUNDO na face e o corpo no lado livre do clique.
 */

const FACE_BANHEIRO_Y = 1.908;
const FAMILIAS = ['fam_lavatorio', 'fam_chuveiro_misturador', 'fam_chuveiro_eletrico'] as const;

function sala(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('hidro-aparelho-face-parede'));
  const levelId = store.project.levels[0]!.id;
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
  useUi.setState({ levelId, selection: [], view: 'plan' });
  return store;
}

function inserir(store: ProjectStore, familiaId: string, y: number): Component {
  expect(iniciarInsercaoBloco(familiaId, 'clique', store)).toBe(true);
  const mov = moverInsercaoBloco({ x: 2, y }, { semEncaixe: false })!;
  expect(mov.paredeSnap, familiaId).toBeDefined();
  const id = confirmarInsercaoBloco(false, store);
  expect(id, familiaId).not.toBeNull();
  const c = store.project.elements[id!];
  if (!isComponent(c)) throw new Error('não inseriu componente');
  return c;
}

/** Faixa em Y (m) do corpo da peça no mundo. */
function faixaY(store: ProjectStore, c: Component): { minY: number; maxY: number } {
  const b = caixaLocalDoComponente(store.project, c)!;
  const ys: number[] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) ys.push(pontoNoMundo(c, { x, y, z: 0 }).y);
  return { minY: Math.min(...ys), maxY: Math.max(...ys) };
}

describe('aparelho sanitário de parede entra na face clicada (031 A2)', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('lavatório e chuveiro clicados por dentro do banheiro ficam no lado de dentro, com o fundo na face da parede', () => {
    for (const familiaId of FAMILIAS) {
      const store = sala();
      const c = inserir(store, familiaId, 1.8);
      const { minY, maxY } = faixaY(store, c);
      expect(maxY, familiaId).toBeLessThanOrEqual(FACE_BANHEIRO_Y + 1e-6);
      expect(maxY, familiaId).toBeGreaterThan(FACE_BANHEIRO_Y - 0.01);
      expect(minY, familiaId).toBeLessThan(FACE_BANHEIRO_Y - 0.05);
      if (c.hospedeiro) {
        expect(c.hospedeiro, familiaId).toMatchObject({ tipo: 'parede', id: 'w1', lado: 'direita' });
      }
    }
  });

  it('a louça acompanha a parede sem atravessá-la para o lado oposto', () => {
    const store = sala();
    const lav = inserir(store, 'fam_lavatorio', 1.6);
    store.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'translate', d: { x: 0, y: 0.5 } } });
    const depois = store.project.elements[lav.id];
    if (!isComponent(depois)) throw new Error('componente sumiu');
    const { maxY } = faixaY(store, depois);
    // A parede andou +0,5 m; a face do banheiro acompanhou.
    expect(maxY).toBeCloseTo(FACE_BANHEIRO_Y + 0.5, 3);
  });

  it('a ferramenta Componente também põe a louça na face clicada (não na oposta)', () => {
    const ctx = makeEnv();
    const lv = ctx.store.project.levels[0]!.id;
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: lv, a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_lavatorio')!) });
    ctx.options.componentFamilyId = 'fam_lavatorio';
    ctx.options.componentTypeId = null;
    const t = tool('component', ctx.env);
    clickAt(t, 2, 1.8);
    const componente = Object.values(ctx.store.project.elements).find((e) => isComponent(e) && e.familyId === 'fam_lavatorio');
    expect(componente).toBeDefined();
    const { maxY } = faixaY(ctx.store, componente as Component);
    expect(maxY).toBeLessThanOrEqual(FACE_BANHEIRO_Y + 1e-3);
    expect(maxY).toBeGreaterThan(FACE_BANHEIRO_Y - 0.02);
  });
});
