import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectStore, createEmptyProject, defaultStairTypeId, makeLevel, makeStair, makeWall, type Stair, type StairRun, type Wall } from '@hestia/model';

// Conta quantas vezes os corpos das paredes (a parte cara do aviso de invasão) são calculados em um plano.
const espiao = vi.hoisted(() => ({ corpos: 0, resolvidas: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDasParedes: (p: Parameters<typeof m.corposDasParedes>[0]) => { espiao.corpos++; return m.corposDasParedes(p); },
    resolveStairOne: (...a: Parameters<typeof m.resolveStairOne>) => { espiao.resolvidas++; return m.resolveStairOne(...a); },
  };
});

import { stairWallOverlapIssues } from '@hestia/engine';
import { moveLevel, planLevelMove } from './levelActions.ts';

const curva = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, sag: 0 });
const lance = (x: number, n = 18): StairRun => ({
  id: 'r1',
  kind: 'run',
  boundaryLeft: [curva(x, 0, x, (n - 1) * 0.28)],
  boundaryRight: [curva(x + 1, 0, x + 1, (n - 1) * 0.28)],
  risers: Array.from({ length: n }, (_, i) => curva(x, i * 0.28, x + 1, i * 0.28)),
  path: [],
});

/** Três níveis, uma escada por pavimento (lv_0→lv_1 e lv_1→lv_2) e paredes em todos, longe das escadas. */
function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'P3', elevation: 6 }) });
  for (const n of [0, 1, 2]) {
    for (let k = 0; k < 6; k++) s.exec({ type: 'addWall', wall: makeWall({ id: `w${n}_${k}`, typeId: 'wt_alv14', levelId: `lv_${n}`, topLevelId: n < 2 ? `lv_${n + 1}` : null, height: 3, a: { x: 0, y: k * 3 }, b: { x: 8, y: k * 3 } }) });
  }
  s.exec({ type: 'addStair', stair: makeStair({ id: 'sA', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [lance(20)] }) });
  s.exec({ type: 'addStair', stair: makeStair({ id: 'sB', typeId: defaultStairTypeId, levelId: 'lv_1', topLevelId: 'lv_2', components: [lance(20)] }) });
  return s;
}

describe('plano da cota do nível: custo do aviso de invasão', () => {
  beforeEach(() => { espiao.corpos = 0; espiao.resolvidas = 0; });

  it('calcula os corpos das paredes uma vez para todas as escadas afetadas (antes: uma vez por escada)', () => {
    const s = projeto();
    const plano = planLevelMove(s, 'lv_1', 2.95);
    expect('error' in plano).toBe(false);
    if ('error' in plano) return;
    expect(plano.stairs.map((x) => x.id).sort()).toEqual(['sA', 'sB']);
    expect(plano.stairs.every((x) => !!x.components)).toBe(true);
    expect(espiao.corpos).toBe(1);
    // Resolve só a escada candidata, não todas do projeto, a cada candidata.
    expect(espiao.resolvidas).toBe(2);
  });

  it('o resultado do reajuste é o mesmo de antes (invasão detectada igual ao caminho completo)', () => {
    const s = projeto();
    // Parede atravessando a escada sA: o plano deve apontar o conflito com o mesmo texto do aviso completo.
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wInvade', typeId: 'wt_alv14', levelId: 'lv_0', topLevelId: 'lv_1', height: 3, a: { x: 20.5, y: -1 }, b: { x: 20.5, y: 6 } }) });
    const plano = planLevelMove(s, 'lv_1', 2.95);
    if ('error' in plano) throw new Error(plano.error);
    const sA = plano.stairs.find((x) => x.id === 'sA')!;
    expect(sA.status).toBe('conflict');
    const candidata = { ...s.project, elements: { ...s.project.elements, sA: { ...(s.project.elements.sA as Stair), components: sA.components ?? (s.project.elements.sA as Stair).components } } };
    const p1 = new ProjectStore(s.project);
    p1.exec({ type: 'upsertLevel', level: { ...s.project.levels.find((l) => l.id === 'lv_1')!, elevation: 2.95 } });
    const completo = stairWallOverlapIssues({ ...p1.project, elements: { ...p1.project.elements, sA: candidata.elements.sA } }).find((i) => i.stairId === 'sA');
    expect(completo).toBeTruthy();
    expect(sA.reason).toBe(completo!.message);
  });

  it('mover o nível com escadas continua gravando em um passo de desfazer', () => {
    const s = projeto();
    const antes = s.project;
    const r = moveLevel(s, 'lv_1', 2.95);
    expect(r.ok).toBe(true);
    expect(r.needsDecision).toBeUndefined();
    expect(s.project.levels.find((l) => l.id === 'lv_1')!.elevation).toBe(2.95);
    expect((s.project.elements.w0_0 as Wall).topLevelId).toBe('lv_1');
    s.undo();
    expect(s.project.levels.find((l) => l.id === 'lv_1')!.elevation).toBe(3);
    expect(s.project).toEqual(antes);
  });
});
