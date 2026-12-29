import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeFloor, makeRoom, makeWall } from '@hestia/model';
import {
  estatisticasCacheJuncaoNivel,
  junctionLevel,
  zerarEstatisticasCacheJuncaoNivel,
} from './junctionLevel.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function cenario(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f1', typeId: 'ft_ceram', levelId: 'lv_0', boundary: rect(0, 0, 4, 3) }) });
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 2, y: 2 } }) });
  return s;
}

describe('cache de conteúdo da junção por nível', () => {
  it('mover elemento que não é cortador reaproveita a junção; mudar parede refaz', () => {
    const s = cenario();
    zerarEstatisticasCacheJuncaoNivel();
    const j0 = junctionLevel(s.project, 'lv_0');
    expect(estatisticasCacheJuncaoNivel()).toEqual({ calculos: 1, acertos: 0 });

    // Mesmo snapshot: atalho por projeto.
    zerarEstatisticasCacheJuncaoNivel();
    expect(junctionLevel(s.project, 'lv_0')).toBe(j0);
    expect(estatisticasCacheJuncaoNivel()).toEqual({ calculos: 0, acertos: 1 });

    // Editar ambiente (não entra nos cortadores da junção): fontes idênticas, sem novo cálculo.
    zerarEstatisticasCacheJuncaoNivel();
    s.exec({ type: 'updateElements', ids: ['r1'], patch: { point: { x: 2.2, y: 2.1 } } });
    const j1 = junctionLevel(s.project, 'lv_0');
    expect(j1).toBe(j0);
    expect(estatisticasCacheJuncaoNivel()).toEqual({ calculos: 0, acertos: 1 });

    // Mover parede do nível muda as fontes: recalcula.
    zerarEstatisticasCacheJuncaoNivel();
    s.exec({ type: 'setWallEnds', id: 'w1', a: { x: 0, y: 0 }, b: { x: 4.5, y: 0 } });
    const j2 = junctionLevel(s.project, 'lv_0');
    expect(j2).not.toBe(j0);
    expect(estatisticasCacheJuncaoNivel()).toEqual({ calculos: 1, acertos: 0 });
  });
});
