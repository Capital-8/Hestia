import { pointInPolygon, polygonArea, type MultiPolygon, type Polygon, type Ring, type Vec2 } from '@hestia/geom';
import { lineIntervals } from './sectionGeom.ts';

/** Centroide de um anel (fórmula da área); cai na média dos vértices quando a área é zero. */
function ringCentroid(r: Ring): Vec2 {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    const k = p.x * q.y - q.x * p.y;
    a += k;
    cx += (p.x + q.x) * k;
    cy += (p.y + q.y) * k;
  }
  if (Math.abs(a) < 1e-12) {
    return { x: r.reduce((s, v) => s + v.x, 0) / r.length, y: r.reduce((s, v) => s + v.y, 0) / r.length };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/**
 * Ponto para a etiqueta do piso: o centroide do maior polígono se cair dentro dele (furos incluídos). Se cair fora
 * (piso em L, por exemplo), usa o meio do maior trecho interno na mesma altura.
 */
export function labelPoint(m: MultiPolygon): Vec2 | null {
  let best: Polygon | null = null;
  for (const q of m) if (!best || Math.abs(polygonArea(q)) > Math.abs(polygonArea(best))) best = q;
  const outer = best?.[0];
  if (!best || !outer || outer.length < 3) return null;
  const c = ringCentroid(outer);
  if (pointInPolygon(c, best)) return c;
  let span: [number, number] | null = null;
  for (const [t0, t1] of lineIntervals(best, { x: 0, y: c.y }, { x: 1, y: 0 }, { x: 0, y: 1 })) {
    if (!span || t1 - t0 > span[1] - span[0]) span = [t0, t1];
  }
  return span ? { x: (span[0] + span[1]) / 2, y: c.y } : c;
}
