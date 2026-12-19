import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeLevel,
  makeWall,
  ProjectStore,
  sectionLineOf,
  setSectionSegmentLength,
  simplifySectionVertices,
  viewTransformCommands,
  type Command,
  type SectionView,
} from '@hestia/model';
import { SecaoIncremental } from './sectionIncremental.ts';

const NIVEIS = 4;
const POR_NIVEL = 75;

/** 4 pavimentos × 75 paredes = 300 paredes; a linha A atravessa todas e a B fica em outro alinhamento. */
function projetoGrande(): ProjectStore {
  const base = createEmptyProject('Projeto grande');
  const store = new ProjectStore({ ...base, levels: [], elements: {} });
  const comandos: Command[] = [];
  for (let i = 0; i < NIVEIS; i++) {
    comandos.push({ type: 'upsertLevel', level: makeLevel({ id: `lv_${i}`, name: `Pavimento ${i + 1}`, elevation: i * 3 }) });
    for (let j = 0; j < POR_NIVEL; j++) {
      const x = 0.5 + j * 0.6;
      comandos.push({
        type: 'addWall',
        wall: makeWall({ id: `w_${i}_${j}`, typeId: 'wt_alv14', levelId: `lv_${i}`, a: { x, y: -0.5 }, b: { x, y: 0.5 } }),
      });
    }
  }
  store.exec({ type: 'batch', commands: comandos });
  return store;
}

const VIEW_A: SectionView = {
  id: 'vA',
  name: 'Corte A',
  kind: 'section',
  a: { x: -1, y: 0 },
  b: { x: 47, y: 0 },
  vertices: [{ x: 20, y: 0 }, { x: 20, y: 4 }],
  depth: 2,
};

const VIEW_B: SectionView = {
  id: 'vB',
  name: 'Corte B',
  kind: 'section',
  a: { x: -1, y: 10 },
  b: { x: 47, y: 10 },
  depth: 2,
};

describe('fluidez do corte segmentado em projeto grande (300 paredes)', () => {
  it('selecionar, arrastar sem gravar, inserir vista ou editar um trecho não recalcula as outras vistas; teto folgado', () => {
    const store = projetoGrande();
    expect(Object.keys(store.project.elements)).toHaveLength(NIVEIS * POR_NIVEL);
    store.exec({ type: 'addView', view: VIEW_A });
    store.exec({ type: 'addView', view: { ...VIEW_B } });
    const p0 = store.project;
    const incA = new SecaoIncremental();
    const incB = new SecaoIncremental();
    const lineA = sectionLineOf(p0, VIEW_A);
    const lineB = sectionLineOf(p0, VIEW_B);

    const t0 = performance.now();
    incA.calcular(p0, lineA);
    expect(incA.recalculados).toBe(NIVEIS);
    incB.calcular(p0, lineB);
    expect(incB.recalculados).toBe(NIVEIS);
    const msInicial = performance.now() - t0;

    // Selecionar e reler o mesmo projeto (cursor/pan/zoom): nada é recalculado.
    const t1 = performance.now();
    incA.calcular(store.project, lineA);
    expect(incA.recalculados).toBe(0);
    incB.calcular(store.project, lineB);
    expect(incB.recalculados).toBe(0);
    const msParado = performance.now() - t1;

    // Inserir uma terceira vista não muda a linha nem o conteúdo dos pavimentos das outras.
    store.exec({ type: 'addView', view: { id: 'vC', name: 'Corte C', kind: 'section', a: { x: -1, y: -5 }, b: { x: 47, y: -5 }, depth: 2 } });
    const pC = store.project;
    incA.calcular(pC, sectionLineOf(pC, VIEW_A));
    expect(incA.recalculados).toBe(0);
    incB.calcular(pC, lineB);
    expect(incB.recalculados).toBe(0);

    // Editar o comprimento de um trecho da vista A: só a vista A refaz o próprio corte; a B continua em cache.
    const vA = pC.views.find((v) => v.id === 'vA')!;
    const r = setSectionSegmentLength(vA.a, vA.b, vA.vertices, 0, 25)!;
    const vertices = simplifySectionVertices(r.a, r.b, r.vertices);
    const t2 = performance.now();
    store.exec({
      type: 'updateView',
      id: 'vA',
      patch: { a: r.a, b: r.b, vertices: vertices.length > 0 ? vertices : undefined },
    });
    const pEdit = store.project;
    incA.calcular(pEdit, sectionLineOf(pEdit, pEdit.views.find((v) => v.id === 'vA')!));
    expect(incA.recalculados).toBe(NIVEIS);
    incB.calcular(pEdit, lineB);
    expect(incB.recalculados).toBe(0);
    const msEdicao = performance.now() - t2;

    // Mover a vista A (translação no plano): a vista B continua sem recálculo.
    const [cmd] = viewTransformCommands(pEdit, ['vA'], { kind: 'translate', d: { x: 0, y: 1 } }, false);
    expect(cmd).toBeDefined();
    store.exec(cmd!);
    const pMove = store.project;
    incA.calcular(pMove, sectionLineOf(pMove, pMove.views.find((v) => v.id === 'vA')!));
    expect(incA.recalculados).toBe(NIVEIS);
    incB.calcular(pMove, lineB);
    expect(incB.recalculados).toBe(0);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] corte segmentado 300 paredes: inicial ${msInicial.toFixed(1)} ms, leitura parada ${msParado.toFixed(1)} ms, editar trecho ${msEdicao.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(4000);
    expect(msParado).toBeLessThan(1000);
    expect(msEdicao).toBeLessThan(4000);
  }, 20000);
});
