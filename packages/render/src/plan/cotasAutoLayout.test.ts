import { describe, expect, it } from 'vitest';
import { cotasAutomaticas } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeWall, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { boxCorners, layoutDimensions } from './dimDraw.ts';
import { dimensionItems } from './notes.ts';

/**
 * As cotas automáticas de prancha (engine) desenhadas pelo layout (render): sala de 18,4 cm com divisórias coladas. Nenhuma
 * chamada atravessa a linha de outra cota e nenhum texto cai sobre outro.
 */
const SCALE = 100;

function sala(): Project {
  const s = new ProjectStore(createEmptyProject());
  const w = (id: string, a: Vec2, b: Vec2): void => {
    s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a, b, flipped: true, joinStart: { kind: 'butt', flip: false }, joinEnd: { kind: 'butt', flip: false } }) });
  };
  w('s', { x: 0, y: 0 }, { x: 6, y: 0 });
  w('l', { x: 6, y: 0 }, { x: 6, y: 4 });
  w('n', { x: 6, y: 4 }, { x: 0, y: 4 });
  w('o', { x: 0, y: 4 }, { x: 0, y: 0 });
  [1, 1.35].forEach((x, i) => w(`d${i}`, { x, y: 0 }, { x, y: 4 }));
  return s.project;
}

const cruza = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean => {
  const o = (p: Vec2, q: Vec2, r: Vec2): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

describe('cotas automáticas desenhadas: chamadas e textos', () => {
  const p = sala();
  const cotas = cotasAutomaticas(p, 'lv_0', { lados: 'sul', aberturas: false, espessura: 'completa' });
  const ls = layoutDimensions(dimensionItems(p, 'lv_0', cotas), { scale: SCALE });

  it('há chamadas (o valor de 0,17 m não cabe ao lado) e nenhuma cruza a linha de outra cota', () => {
    const comChamada = ls.filter((l) => l.leaderPath);
    expect(comChamada.length).toBeGreaterThan(0);
    for (const l of comChamada) {
      const caminho = l.leaderPath!;
      for (let i = 0; i + 1 < caminho.length; i++) {
        for (const o of ls) if (o !== l) expect(cruza(caminho[i]!, caminho[i + 1]!, o.g!.line[0], o.g!.line[1])).toBe(false);
      }
    }
  });

  it('nenhum par de textos se sobrepõe', () => {
    const pts = ls.map((l) => boxCorners(l.box));
    const sobrepoe = (a: Vec2[], b: Vec2[]): boolean => {
      for (const poly of [a, b]) for (let i = 0; i < 2; i++) {
        const ex = poly[i + 1]!.x - poly[i]!.x; const ey = poly[i + 1]!.y - poly[i]!.y;
        const pr = (q: Vec2[]): number[] => q.map((v) => v.x * -ey + v.y * ex);
        if (Math.max(...pr(a)) <= Math.min(...pr(b)) || Math.max(...pr(b)) <= Math.min(...pr(a))) return false;
      }
      return true;
    };
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(sobrepoe(pts[i]!, pts[j]!)).toBe(false);
  });
});
