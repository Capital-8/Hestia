import { dist, type Vec2 } from '@hestia/geom';
import type { SectionMarkGeometry } from '@hestia/model';

/** Círculo de uma marca (bolha), em metros de desenho. */
interface Circle {
  c: Vec2;
  r: number;
}

/** Polígono de uma marca (bandeira/pino), em metros de desenho. */
type Poly = readonly Vec2[];

/** Formas que o afastamento move: bolhas e bandeiras/pinos da marca. */
export interface MovingMark {
  circles: Circle[];
  polygons: Poly[];
}

/** Formas fixas que o marcador de elevação não pode cobrir: bolhas, bandeiras, pinos e traços da linha de corte. */
export interface MarkObstacle {
  circles: Circle[];
  polygons: Poly[];
  segments: Array<readonly [Vec2, Vec2]>;
}

/** Geometria visível do marcador (a linha de elevação fica de fora: ela continua no lugar). */
export function movingMarkOf(g: SectionMarkGeometry): MovingMark {
  return {
    circles: g.bubbles.map((b) => ({ c: b.at, r: b.r })),
    polygons: g.flags.map((p) => p),
  };
}

/** Geometria visível de uma marca de corte/elevação inteira, como obstáculo. */
export function obstacleOf(g: SectionMarkGeometry): MarkObstacle {
  return {
    circles: g.bubbles.map((b) => ({ c: b.at, r: b.r })),
    polygons: g.flags.map((p) => p),
    segments: g.segments.map(([a, b]) => [a, b] as const),
  };
}

const EPS = 1e-12;

function pointInPolygon(p: Vec2, ring: Poly): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function pointSegDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 <= EPS) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function orient(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 === 0 && pointSegDist(c, a, b) <= 1e-12) return true;
  if (o2 === 0 && pointSegDist(d, a, b) <= 1e-12) return true;
  if (o3 === 0 && pointSegDist(a, c, d) <= 1e-12) return true;
  if (o4 === 0 && pointSegDist(b, c, d) <= 1e-12) return true;
  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

function polyEdges(p: Poly): Array<readonly [Vec2, Vec2]> {
  const out: Array<readonly [Vec2, Vec2]> = [];
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) out.push([p[j]!, p[i]!]);
  return out;
}

function circleCircle(a: Circle, b: Circle, gap: number): boolean {
  return dist(a.c, b.c) < a.r + b.r + gap;
}

function circleSeg(c: Circle, a: Vec2, b: Vec2, gap: number): boolean {
  return pointSegDist(c.c, a, b) < c.r + gap;
}

function circlePoly(c: Circle, poly: Poly, gap: number): boolean {
  if (pointInPolygon(c.c, poly)) return true;
  for (const [a, b] of polyEdges(poly)) if (circleSeg(c, a, b, gap)) return true;
  return false;
}

function polyPoly(a: Poly, b: Poly): boolean {
  for (const [p0, p1] of polyEdges(a)) {
    for (const [q0, q1] of polyEdges(b)) if (segIntersect(p0, p1, q0, q1)) return true;
  }
  return a.length > 0 && b.length > 0 && (pointInPolygon(a[0]!, b) || pointInPolygon(b[0]!, a));
}

function polySeg(poly: Poly, a: Vec2, b: Vec2): boolean {
  if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return true;
  for (const [p0, p1] of polyEdges(poly)) if (segIntersect(p0, p1, a, b)) return true;
  return false;
}

function translateMoving(mark: MovingMark, d: Vec2): MovingMark {
  if (d.x === 0 && d.y === 0) return mark;
  return {
    circles: mark.circles.map((c) => ({ c: { x: c.c.x + d.x, y: c.c.y + d.y }, r: c.r })),
    polygons: mark.polygons.map((p) => p.map((q) => ({ x: q.x + d.x, y: q.y + d.y }))),
  };
}

function collides(mark: MovingMark, obstacles: readonly MarkObstacle[], gap: number): boolean {
  for (const o of obstacles) {
    for (const mc of mark.circles) {
      for (const oc of o.circles) if (circleCircle(mc, oc, gap)) return true;
      for (const [a, b] of o.segments) if (circleSeg(mc, a, b, gap)) return true;
      for (const poly of o.polygons) if (circlePoly(mc, poly, gap)) return true;
    }
    for (const mp of mark.polygons) {
      for (const oc of o.circles) if (circlePoly(oc, mp, gap)) return true;
      for (const [a, b] of o.segments) if (polySeg(mp, a, b)) return true;
      for (const poly of o.polygons) if (polyPoly(mp, poly)) return true;
    }
  }
  return false;
}

/**
 * Acha o menor deslocamento ao longo da linha de elevação (`u`, em metros) que tira o marcador de cima de qualquer
 * obstáculo (marcador ou linha de corte). Determinístico: testa distâncias crescentes, começando pelo sentido de a→b.
 * Sem colisão, devolve 0. `maxShift` limita o deslocamento para o marcador não sair da linha da elevação.
 */
export function findMarkerShift(
  mark: MovingMark,
  obstacles: readonly MarkObstacle[],
  u: Vec2,
  maxShift: number,
  mPerMm: number,
): number {
  if (obstacles.length === 0 || maxShift <= 0) return 0;
  if (mark.circles.length === 0 && mark.polygons.length === 0) return 0;
  const gap = 0.35 * mPerMm;
  if (!collides(mark, obstacles, gap)) return 0;
  const step = 0.25 * mPerMm;
  const total = Math.ceil(maxShift / step);
  for (let k = 1; k <= total; k++) {
    const d = Math.min(k * step, maxShift);
    for (const sign of [1, -1] as const) {
      if (d > maxShift) continue;
      const moved = translateMoving(mark, { x: u.x * sign * d, y: u.y * sign * d });
      if (!collides(moved, obstacles, gap)) return sign * d;
    }
    if (d >= maxShift) break;
  }
  return 0;
}
