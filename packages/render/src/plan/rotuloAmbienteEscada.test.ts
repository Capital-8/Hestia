import { describe, expect, it } from 'vitest';
import { pointInMulti, pointInPolygon, type Vec2 } from '@hestia/geom';
import { resolveRooms, resolveStairsOnLevel } from '@hestia/engine';
import { ProjectStore, createEmptyProject, defaultStairTypeId, makeRoom, makeStair, makeWall, type Project, type StairRun, type StairCurve } from '@hestia/model';
import { roomOps } from './rooms.ts';
import { planFootprint } from './stairs.ts';
import { LIGHT } from './types.ts';
import { defaultPaint } from './style.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });

function fundo(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  const corners = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
  corners.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: corners[(i + 1) % 4]! }) }));
  return s;
}

function lance(): StairRun {
  const N = 8;
  const passo = 0.25;
  const W = 1.2;
  const x0 = 1.2;
  const y0 = 2;
  const ln = (ax: number, ay: number, bx: number, by: number): StairCurve => ({ a: P(ax, ay), b: P(bx, by), sag: 0 });
  const x1 = x0 + (N + 1) * passo;
  return {
    id: 'r1', kind: 'run',
    boundaryLeft: [ln(x0, y0 + W / 2, x1, y0 + W / 2)],
    boundaryRight: [ln(x0, y0 - W / 2, x1, y0 - W / 2)],
    risers: Array.from({ length: N }, (_, i) => ln(x0 + (i + 1) * passo, y0 - W / 2, x0 + (i + 1) * passo, y0 + W / 2)),
    path: [],
    generatedBy: 'straight',
  };
}

function projeto(extra: Partial<Parameters<typeof makeRoom>[0]> = {}): Project {
  const s = fundo();
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: P(3, 2), ...extra }) });
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId: 'lv_0', components: [lance()] }) });
  return s.project;
}

const paint = () => defaultPaint('room', 100);
const labelDe = (p: Project) => roomOps(p, 'lv_0', LIGHT, false, 'fine', 100, undefined, paint()).labels.find((l) => l.text === 'Sala')!;

describe('nome do ambiente desvia da escada quando colide', () => {
  it('o rótulo automático sai de cima da escada e continua dentro do ambiente', () => {
    const p = projeto();
    const [st] = resolveStairsOnLevel(p, 'lv_0');
    const footprint = planFootprint(st!);
    const antes = resolveRooms(p, 'lv_0')[0]!;
    const centro = P(3, 2);
    expect(pointInMulti(centro, footprint)).toBe(true);
    const at = labelDe(p).at;
    expect(Math.hypot(at.x - centro.x, at.y - centro.y)).toBeGreaterThan(0.2);
    expect(pointInMulti(at, footprint)).toBe(false);
    expect(pointInPolygon(at, antes.polygon!)).toBe(true);
    // Determinístico.
    expect(labelDe(p).at).toEqual(at);
  });

  it('rótulo posicionado à mão não se move, mesmo sobre a escada', () => {
    const p = projeto({ labelPosition: P(3, 2) });
    const at = labelDe(p).at;
    expect(at).toEqual({ x: 3, y: 2 });
  });

  it('sem escada o rótulo continua no centro do ambiente', () => {
    const s = fundo();
    s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: P(3, 2) }) });
    const at = labelDe(s.project).at;
    expect(at.x).toBeCloseTo(3, 6);
    expect(at.y).toBeCloseTo(2, 6);
  });
});
