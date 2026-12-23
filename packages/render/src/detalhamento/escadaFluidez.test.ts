import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  defaultStairTypeId,
  estatisticasCacheArmadura,
  limparEstatisticasCacheArmadura,
  makeLevel,
  makeStair,
  type Element,
  type Project,
  type StairRun,
} from '@hestia/model';
import { detalharEscada } from './escada.ts';
import type { DetalheElemento } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };

function runEm(x: number, y: number): StairRun {
  return {
    id: 'r1', kind: 'run',
    boundaryLeft: [{ a: { x, y }, b: { x, y: y + 4.48 }, sag: 0 }],
    boundaryRight: [{ a: { x: x + 1.2, y }, b: { x: x + 1.2, y: y + 4.48 }, sag: 0 }],
    risers: Array.from({ length: 16 }, (_, i) => ({ a: { x, y: y + i * 0.28 }, b: { x: x + 1.2, y: y + i * 0.28 }, sag: 0 })),
    path: [],
  };
}

/** 200 escadas com armadura (2 malhas cada), longe umas das outras. */
function cenario(n = 200): { store: ProjectStore; ids: string[] } {
  const p: Project = {
    ...createEmptyProject('Fluidez 200 escadas'),
    levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 2.8 })],
    elements: {},
  };
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `st${i}`;
    ids.push(id);
    const x = (i % 20) * 20;
    const y = Math.floor(i / 20) * 20;
    const st = makeStair({ id, typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [runEm(x, y)], mark: `ES${i + 1}` });
    p.elements[id] = { ...st, order: i + 1 } as Element;
  }
  return { store: new ProjectStore(p), ids };
}

describe('fluidez do detalhamento da escada em cenário grande (200 escadas)', () => {
  it('gerar, mover, girar, espelhar, copiar e inserir uma escada não recalcula as outras', () => {
    const { store, ids } = cenario();
    const primeira = ids.map((id) => detalharEscada(store.project, id, PT));
    expect(primeira.every((d) => d.desenhos.some((x) => x.id === 'corte-A'))).toBe(true);

    limparEstatisticasCacheArmadura();
    const t0 = performance.now();
    const segunda = ids.map((id) => detalharEscada(store.project, id, PT));
    const quente = performance.now() - t0;
    expect(estatisticasCacheArmadura().calculos).toBe(0);
    for (let i = 0; i < ids.length; i++) expect(segunda[i]).toBe(primeira[i]);

    const ops: Array<{ id: string; cmd: object; alvo?: string; extra?: boolean }> = [
      { id: 'st0', cmd: { type: 'transform', ids: ['st0'], transform: { kind: 'translate', d: { x: 0.2, y: 0.1 } } } },
      { id: 'st1', cmd: { type: 'transform', ids: ['st1'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } } },
      { id: 'st2', cmd: { type: 'transform', ids: ['st2'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } } },
      { id: 'st3', cmd: { type: 'updateElements', ids: ['st3'], patch: { comments: 'editado' } } },
    ];
    for (const op of ops) {
      const antes = ids.map((id) => detalharEscada(store.project, id, PT));
      limparEstatisticasCacheArmadura();
      const tx0 = performance.now();
      store.exec(op.cmd as never);
      const depois = ids.map((id) => detalharEscada(store.project, id, PT));
      const dt = performance.now() - tx0;
      const mudou = ids.filter((_, i) => depois[i] !== antes[i]);
      expect(mudou, op.id).toEqual([op.id]);
      expect(estatisticasCacheArmadura().calculos, op.id).toBeLessThanOrEqual(1);
      expect(dt, op.id).toBeLessThan(2000);
    }

    // Copiar (ferramenta Copiar/Colar com idMap) cria só a cópia.
    const antesCopia = ids.map((id) => detalharEscada(store.project, id, PT));
    limparEstatisticasCacheArmadura();
    const tCopia = performance.now();
    store.exec({ type: 'transform', ids: ['st4'], transform: { kind: 'translate', d: { x: 0.1, y: 0 } }, copy: { idMap: { st4: 'st_copia' } } } as never);
    const depoisCopia = ids.map((id) => detalharEscada(store.project, id, PT));
    const dtCopia = performance.now() - tCopia;
    for (let i = 0; i < ids.length; i++) expect(depoisCopia[i]).toBe(antesCopia[i]);
    const copia: DetalheElemento = detalharEscada(store.project, 'st_copia', PT);
    expect(copia.desenhos.length).toBeGreaterThan(0);
    expect(estatisticasCacheArmadura().calculos).toBeLessThanOrEqual(1);
    expect(dtCopia).toBeLessThan(2000);

    // Inserir uma escada nova não recalcula as 200 antigas.
    const antes = ids.map((id) => detalharEscada(store.project, id, PT));
    limparEstatisticasCacheArmadura();
    const tInserir = performance.now();
    store.exec({ type: 'addStair', stair: makeStair({ id: 'st_nova', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [runEm(1000, 0)], mark: 'ESN' }) });
    const depois = ids.map((id) => detalharEscada(store.project, id, PT));
    const dtInserir = performance.now() - tInserir;
    for (let i = 0; i < ids.length; i++) expect(depois[i]).toBe(antes[i]);
    expect(detalharEscada(store.project, 'st_nova', PT).desenhos.length).toBeGreaterThan(0);
    expect(estatisticasCacheArmadura().calculos).toBe(1);
    expect(dtInserir).toBeLessThan(2000);

    console.log(`[fluidez escada 200] cache ${quente.toFixed(1)} ms; copiar ${dtCopia.toFixed(1)} ms; inserir ${dtInserir.toFixed(1)} ms; cálculos extras por edição <=1`);
    expect(quente).toBeLessThan(1500);
  }, 120_000);
});
