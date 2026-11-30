import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, sectionAnnotationsOf, type Dimension, type SectionAnnotations } from '@hestia/model';
import { sectionDimensionGripAt, sectionDimensionGripCommand } from './sectionHandles.ts';

/** Corte/elevação: alça do cotovelo da linha de chamada (mesmo caminho da planta, em (t,z)). Um desfazer, ida e volta. */
function projeto(extra: Partial<Dimension> = {}) {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3 }) });
  const annotations: SectionAnnotations = {
    dimensions: [{ id: 'dim1', a: { x: 0, y: 4 }, b: { x: 2, y: 4 }, offset: 0.5, textAt: { x: 3, y: 6 }, ...extra }],
    texts: [], detailLines: [], detailRegions: [], tags: [],
  };
  store.exec({ type: 'addView', view: { id: 'elev', name: 'Elevação Sul', kind: 'elevation', a: { x: -1, y: -2 }, b: { x: 7, y: -2 }, depth: 20 } });
  store.exec({ type: 'setSectionAnnotations', sectionId: 'elev', annotations });
  return store;
}
const dim = (s: ProjectStore): Dimension => sectionAnnotationsOf(s.project.views.find((v) => v.id === 'elev')).dimensions[0]!;

describe('cotovelo da chamada no corte', () => {
  it('a alça do cotovelo vale com a cota selecionada e tem prioridade sobre o texto e o meio da linha', () => {
    const s = projeto();
    const alca = sectionDimensionGripAt(s.project, 'elev', ['dim1'], { x: 1, y: 4.5 }, 0.1, 0.3, 100);
    expect(alca?.kind).toBe('offset');
    // O cotovelo automático fica à altura do texto, sobre a origem deslocada; procura a alça em volta dele.
    let achou = null as ReturnType<typeof sectionDimensionGripAt>;
    for (let x = 0; x <= 6 && !achou; x += 0.05) for (let y = 4; y <= 7 && !achou; y += 0.05) {
      const g = sectionDimensionGripAt(s.project, 'elev', ['dim1'], { x, y }, 0.02, 0.05, 100);
      if (g?.kind === 'elbow') achou = g;
    }
    expect(achou).not.toBeNull();
    expect(achou!.at.x).toBeGreaterThan(1);
  });

  it('arrastar a alça cria o cotovelo num só comando; desfazer volta; ida e volta por JSON guarda o campo', () => {
    const s = projeto();
    const cmd = sectionDimensionGripCommand(s.project, 'elev', { id: 'dim1', kind: 'elbow', at: { x: 1, y: 6 } }, { x: 2.5, y: 5 }, 100);
    expect(cmd).toMatchObject({ type: 'updateDimension', sectionId: 'elev', id: 'dim1', patch: { leaderElbow: { x: 2.5, y: 5 } } });
    s.exec(cmd!);
    expect(dim(s).leaderElbow).toEqual({ x: 2.5, y: 5 });
    const volta = JSON.parse(JSON.stringify(s.project)) as typeof s.project;
    expect(sectionAnnotationsOf(volta.views.find((v) => v.id === 'elev')).dimensions[0]!.leaderElbow).toEqual({ x: 2.5, y: 5 });
    s.undo();
    expect(dim(s).leaderElbow).toBeUndefined();
  });

  it('mudar o afastamento leva o cotovelo junto; cota antiga (sem cotovelo) mantém o patch só do offset', () => {
    const s = projeto({ leaderElbow: { x: 2.5, y: 5 } });
    const cmd = sectionDimensionGripCommand(s.project, 'elev', { id: 'dim1', kind: 'offset', at: { x: 1, y: 4.5 } }, { x: 1, y: 5.2 }, 100);
    const patch = (cmd as Extract<typeof cmd, { type: 'updateDimension' }>).patch;
    expect(patch.offset).toBeCloseTo(1.2, 9);
    expect(patch.leaderElbow!.y).toBeCloseTo(5.7, 9);
    const antigo = projeto();
    const c2 = sectionDimensionGripCommand(antigo.project, 'elev', { id: 'dim1', kind: 'offset', at: { x: 1, y: 4.5 } }, { x: 1, y: 5.2 }, 100);
    expect(Object.keys((c2 as Extract<typeof c2, { type: 'updateDimension' }>).patch).sort()).toEqual(['offset', 'textAt']);
  });
});
