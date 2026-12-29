import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, ProjectStore } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { cancelarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from './inserirBloco.ts';

/*
 * D15: o spot de teto clicado a 0,5 m da face interna não é puxado até a parede: o alcance de encaixe padrão não
 * transforma o clique em parede. O ponto do usuário é preservado.
 */

function setupComParede(): ProjectStore {
  const store = new ProjectStore(createEmptyProject());
  const levelId = store.project.levels[0]!.id;
  store.exec({
    type: 'addWall',
    wall: makeWall({
      id: 'w1',
      typeId: store.project.defaults.wallTypeId,
      levelId,
      a: { x: 0, y: 2 },
      b: { x: 4, y: 2 },
    }),
  });
  useUi.setState({ levelId, selection: [], view: '3d' });
  return store;
}

describe('spot de teto a 0,5 m da parede (D15)', () => {
  beforeEach(() => {
    cancelarInsercaoBloco();
  });

  it('fica no ponto clicado, sem encaixar na parede', () => {
    const store = setupComParede();
    expect(iniciarInsercaoBloco('fam_luz_spot_embutir', 'clique', store)).toBe(true);
    // Parede com face sul em y = 1,93 (espessura 0,14); clique em y = 1,43 = 0,5 m da face.
    const mov = moverInsercaoBloco({ x: 2, y: 1.43 }, { semEncaixe: false })!;
    expect(mov.paredeSnap).toBeUndefined();
    expect(mov.rascunho.x).toBeCloseTo(2, 9);
    expect(mov.rascunho.y).toBeCloseTo(1.43, 9);
    expect(mov.rascunho.rotation).toBeCloseTo(0, 9);
  });
});
