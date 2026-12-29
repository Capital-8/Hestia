import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeLevel, makeWall, ProjectStore, type Command } from '@hestia/model';
import { WallScheduleCache } from './schedule.ts';

const NIVEIS = 12;
const POR_NIVEL = 93;

/** 12 pavimentos × 93 paredes = 1.116 paredes, no tamanho da cena grande da auditoria. */
function projetoGrande(): ProjectStore {
  const base = createEmptyProject('Tabela grande');
  const store = new ProjectStore({ ...base, levels: [], elements: {} });
  const comandos: Command[] = [];
  for (let i = 0; i < NIVEIS; i++) {
    comandos.push({ type: 'upsertLevel', level: makeLevel({ id: `lv_${i}`, name: `Pavimento ${i + 1}`, elevation: i * 3 }) });
    for (let j = 0; j < POR_NIVEL; j++) {
      const x = (j % 31) * 4 + 0.5;
      const y = Math.floor(j / 31) * 4 + 0.5;
      comandos.push({
        type: 'addWall',
        wall: makeWall({ id: `w_${i}_${j}`, typeId: 'wt_alv14', levelId: `lv_${i}`, a: { x, y }, b: { x, y: y + 3 } }),
      });
    }
  }
  store.exec({ type: 'batch', commands: comandos });
  return store;
}

describe('fluidez da tabela de paredes em projeto grande (1.116 paredes)', () => {
  it('cache por nível: selecionar e reabrir não recalcula; mover ou inserir uma parede recalcula só o nível dela', () => {
    const store = projetoGrande();
    const cache = new WallScheduleCache();
    const p0 = store.project;

    const t0 = performance.now();
    const s0 = cache.calcular(p0);
    const msInicial = performance.now() - t0;
    expect(s0.rows).toHaveLength(NIVEIS * POR_NIVEL);
    expect(cache.recalculados).toBe(NIVEIS);
    expect(s0).toEqual(new WallScheduleCache().calcular(p0));

    // Reabrir/selecionar com o mesmo projeto: nenhum nível recalculado e resultado idêntico.
    cache.recalculados = 0;
    const t1 = performance.now();
    const s1 = cache.calcular(store.project);
    const msParado = performance.now() - t1;
    expect(cache.recalculados).toBe(0);
    expect(s1).toEqual(s0);

    // Mover uma parede do pavimento 0: só lv_0 recalcula; os outros 11 níveis ficam em cache.
    store.exec({ type: 'setWallEnds', id: 'w_0_0', a: { x: 0.5, y: 0.5 }, b: { x: 4.5, y: 0.5 } });
    const p1 = store.project;
    cache.recalculados = 0;
    const t2 = performance.now();
    const s2 = cache.calcular(p1);
    const msEdicao = performance.now() - t2;
    expect(cache.recalculados).toBe(1);
    expect(s2).toEqual(new WallScheduleCache().calcular(p1));

    // Inserir uma parede no pavimento 5: só lv_5 recalcula.
    store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'w_nova', typeId: 'wt_alv14', levelId: 'lv_5', a: { x: 0, y: 20 }, b: { x: 3, y: 20 } }),
    });
    const p2 = store.project;
    cache.recalculados = 0;
    const s3 = cache.calcular(p2);
    expect(cache.recalculados).toBe(1);
    expect(s3.rows).toHaveLength(NIVEIS * POR_NIVEL + 1);
    expect(s3).toEqual(new WallScheduleCache().calcular(p2));

    // Editar a marca de uma parede no pavimento 2: só lv_2 recalcula.
    store.exec({ type: 'updateElements', ids: ['w_2_0'], patch: { mark: 'P-EDITADA' } });
    const p3 = store.project;
    cache.recalculados = 0;
    const s4 = cache.calcular(p3);
    expect(cache.recalculados).toBe(1);
    expect(s4.rows.find((r) => r.wallId === 'w_2_0')?.mark).toBe('P-EDITADA');
    expect(s4).toEqual(new WallScheduleCache().calcular(p3));

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] tabela de paredes 1.116 paredes: inicial ${msInicial.toFixed(1)} ms, parado ${msParado.toFixed(1)} ms, editar parede ${msEdicao.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(8000);
    expect(msParado).toBeLessThan(500);
    expect(msEdicao).toBeLessThan(2000);
  }, 30000);
});
