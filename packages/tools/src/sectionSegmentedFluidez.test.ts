import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeLevel,
  makeWall,
  ProjectStore,
  setSectionSegmentLength,
  simplifySectionVertices,
  type Command,
  type SectionView,
} from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';

const VIEW_A: SectionView = {
  id: 'vA',
  name: 'Corte A',
  kind: 'section',
  a: { x: 0, y: 0 },
  b: { x: 10, y: 0 },
  vertices: [{ x: 4, y: 0 }, { x: 4, y: 3 }],
  depth: 2,
};

const VIEW_B: SectionView = { id: 'vB', name: 'Corte B', kind: 'section', a: { x: 0, y: 6 }, b: { x: 10, y: 6 }, depth: 2 };

function cenarioGrande() {
  const base = createEmptyProject('Projeto grande');
  const store = new ProjectStore({ ...base, levels: [], elements: {} });
  const comandos: Command[] = [];
  for (let i = 0; i < 4; i++) {
    comandos.push({ type: 'upsertLevel', level: makeLevel({ id: `lv_${i}`, name: `Pavimento ${i + 1}`, elevation: i * 3 }) });
    for (let j = 0; j < 75; j++) {
      const x = 0.5 + j * 0.6;
      comandos.push({
        type: 'addWall',
        wall: makeWall({ id: `w_${i}_${j}`, typeId: 'wt_alv14', levelId: `lv_${i}`, a: { x, y: -0.5 }, b: { x, y: 0.5 } }),
      });
    }
  }
  comandos.push({ type: 'addView', view: { ...VIEW_A } });
  comandos.push({ type: 'addView', view: { ...VIEW_B } });
  store.exec({ type: 'batch', commands: comandos });
  const ctx = makeEnv(store);
  ctx.env.setSelection(['vA']);
  return ctx;
}

function contarEscritas(env: ReturnType<typeof makeEnv>['env']): { total: () => number } {
  const original = env.exec;
  let total = 0;
  env.exec = (cmd: Command) => {
    total += 1;
    original(cmd);
  };
  return { total: () => total };
}

describe('fluidez do arraste da linha de corte segmentada em projeto grande (300 paredes)', () => {
  it('arrastar vértice e degrau não grava nem recalcula; digitar a distância grava uma vez; teto folgado', () => {
    const ctx = cenarioGrande();
    const escritas = contarEscritas(ctx.env);
    const t0 = tool('select', ctx.env);

    // Vértice (4,3): 120 pontos de arraste (prévia ao vivo) sem gravar nada.
    t0.move(P(4, 3));
    t0.down!(P(4, 3));
    const inicioVertice = performance.now();
    for (let k = 0; k < 120; k++) {
      t0.drag!(P(4 + 0.01 * (k % 10), 3 + 0.005 * k));
      expect(t0.inputPrompt()).not.toBeNull();
    }
    const msVertice = performance.now() - inicioVertice;
    expect(escritas.total()).toBe(0);
    expect(ctx.store.project.views.find((v) => v.id === 'vA')).toEqual(VIEW_A);
    // Último ponto perfeitamente vertical: a direção digitada é a de baixo para cima.
    t0.drag!(P(4, 4));

    // Enter com a distância digitada: um único comando; soltar depois não grava de novo.
    expect(t0.type('2,5')).toBe(true);
    expect(escritas.total()).toBe(1);
    t0.up!(P(4.1, 3.6));
    expect(escritas.total()).toBe(1);
    expect(ctx.store.project.views.find((v) => v.id === 'vA')!.vertices![1]!.y).toBeCloseTo(5.5, 6);
    expect(ctx.store.project.views.find((v) => v.id === 'vB')).toEqual(VIEW_B);
    ctx.store.undo();
    expect(ctx.store.project.views.find((v) => v.id === 'vA')).toEqual(VIEW_A);

    // Degrau novo no primeiro trecho: 120 pontos de arraste sem gravação; Enter grava uma vez.
    t0.move(P(1, 0));
    t0.down!(P(1, 0));
    const inicioDegrau = performance.now();
    for (let k = 0; k < 120; k++) {
      t0.drag!(P(1, 0.5 + 0.01 * k));
      expect(t0.inputPrompt()).not.toBeNull();
    }
    const msDegrau = performance.now() - inicioDegrau;
    expect(escritas.total()).toBe(1);
    expect(t0.type('1,2')).toBe(true);
    expect(escritas.total()).toBe(2);
    t0.up!(P(1, 1.7));
    expect(escritas.total()).toBe(2);
    expect(ctx.store.project.views.find((v) => v.id === 'vA')!.vertices!.length).toBe(4);
    expect(ctx.store.project.views.find((v) => v.id === 'vB')).toEqual(VIEW_B);
    ctx.store.undo();
    expect(ctx.store.project.views.find((v) => v.id === 'vA')).toEqual(VIEW_A);

    // Editar o comprimento de um trecho diretamente: um comando, paredes e outra vista intactas.
    const antes = ctx.store.project;
    const vA = antes.views.find((v) => v.id === 'vA')!;
    const r = setSectionSegmentLength(vA.a, vA.b, vA.vertices, 0, 6)!;
    const vertices = simplifySectionVertices(r.a, r.b, r.vertices);
    const inicioEdicao = performance.now();
    ctx.store.exec({ type: 'updateView', id: 'vA', patch: { a: r.a, b: r.b, vertices: vertices.length > 0 ? vertices : undefined } });
    const msEdicao = performance.now() - inicioEdicao;
    const depois = ctx.store.project;
    expect(depois.elements).toBe(antes.elements);
    expect(depois.views.find((v) => v.id === 'vB')).toEqual(VIEW_B);
    expect(depois.views.find((v) => v.id === 'vA')!.b.x).toBeCloseTo(12, 6);
    ctx.store.undo();
    expect(ctx.store.project.views.find((v) => v.id === 'vA')).toEqual(VIEW_A);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] arraste 300 paredes: 120 pontos vértice ${msVertice.toFixed(1)} ms, 120 pontos degrau ${msDegrau.toFixed(1)} ms, editar trecho ${msEdicao.toFixed(1)} ms; gravações ${escritas.total()}`);
    expect(msVertice).toBeLessThan(1000);
    expect(msDegrau).toBeLessThan(1000);
    expect(msEdicao).toBeLessThan(500);
  }, 10000);
});
