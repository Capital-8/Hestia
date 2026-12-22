import { boxOf, boxesOverlap, multiPoints, pointInPolygon, type Box, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';

/** Obstáculo espacial de um rótulo (pegada da escada, em metros do modelo). */
export interface LabelObstacle {
  polygons: MultiPolygon;
  box: Box;
}

/** Um rótulo (caixa alinhada aos eixos, em metros do modelo) que precisa desviar de obstáculos. */
export interface LabelBox {
  at: Vec2;
  hw: number;
  hh: number;
}

const EPS = 1e-9;

/** Constrói os obstáculos das pegadas dadas (sem nenhuma, lista vazia). */
export function labelObstaclesOf(footprints: readonly MultiPolygon[]): LabelObstacle[] {
  const out: LabelObstacle[] = [];
  for (const polygons of footprints) {
    if (polygons.length === 0) continue;
    const pts = multiPoints(polygons);
    if (pts.length === 0) continue;
    out.push({ polygons, box: boxOf(pts) });
  }
  return out;
}

const rectBox = (b: LabelBox): Box => ({
  minX: b.at.x - b.hw,
  minY: b.at.y - b.hh,
  maxX: b.at.x + b.hw,
  maxY: b.at.y + b.hh,
});

function pointInRect(p: Vec2, b: Box): boolean {
  return p.x > b.minX - EPS && p.x < b.maxX + EPS && p.y > b.minY - EPS && p.y < b.maxY + EPS;
}

function segIntersectsRect(a: Vec2, b: Vec2, r: Box): boolean {
  if (pointInRect(a, r) || pointInRect(b, r)) return true;
  // Liang–Barsky: recorta o segmento contra o retângulo.
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) <= EPS) return q >= -EPS;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, a.x - r.minX) &&
    clip(dx, r.maxX - a.x) &&
    clip(-dy, a.y - r.minY) &&
    clip(dy, r.maxY - a.y) &&
    t0 <= t1
  );
}

function polygonHitsRect(polygon: Polygon, rect: Box): boolean {
  if (pointInPolygon({ x: (rect.minX + rect.maxX) / 2, y: (rect.minY + rect.maxY) / 2 }, polygon)) return true;
  for (const ring of polygon) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      if (pointInRect(a, rect)) return true;
      const b = ring[(i + 1) % ring.length]!;
      if (segIntersectsRect(a, b, rect)) return true;
    }
  }
  return false;
}

/** A caixa do rótulo encosta em algum obstáculo? */
export function labelHitsObstacles(box: LabelBox, obstacles: readonly LabelObstacle[]): boolean {
  if (obstacles.length === 0) return false;
  const rect = rectBox(box);
  for (const o of obstacles) {
    if (!boxesOverlap(rect, o.box, 1e-9)) continue;
    for (const poly of o.polygons) if (polygonHitsRect(poly, rect)) return true;
  }
  return false;
}

/** A caixa do rótulo cabe inteira no polígono do ambiente (cantos, centro e meios das bordas)? */
export function labelFitsPolygon(box: LabelBox, polygon: Polygon | null | undefined): boolean {
  if (!polygon) return true;
  const { x, y } = box.at;
  const { hw, hh } = box;
  const samples: Vec2[] = [
    { x: x - hw, y: y - hh },
    { x: x + hw, y: y - hh },
    { x: x + hw, y: y + hh },
    { x: x - hw, y: y + hh },
    { x, y },
    { x, y: y - hh },
    { x, y: y + hh },
    { x: x - hw, y },
    { x: x + hw, y },
  ];
  return samples.every((p) => pointInPolygon(p, polygon));
}

const DIRS: Vec2[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
  { x: Math.SQRT1_2, y: Math.SQRT1_2 },
  { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
  { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
];

/**
 * Ponto do rótulo automático que não cobre os obstáculos. Se a posição original já está livre, não move. Senão
 * procura em anéis determinísticos (primeiro dentro do ambiente, do mais perto ao mais longe; depois o primeiro livre,
 * se nenhum couber inteiro). O rótulo é pequeno e a busca só acontece quando há colisão.
 */
export function freeLabelPoint(start: Vec2, hw: number, hh: number, polygon: Polygon | null | undefined, obstacles: readonly LabelObstacle[]): Vec2 {
  const original: LabelBox = { at: start, hw, hh };
  if (!labelHitsObstacles(original, obstacles)) return start;
  const step = Math.max(Math.min(hw, hh) * 2, 0.05);
  let fallback: Vec2 | null = null;
  let maxRings = 200;
  if (polygon?.[0]?.length) {
    const b = boxOf(polygon[0]);
    maxRings = Math.min(400, Math.max(16, Math.ceil(Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / step) + 4));
  }
  for (let k = 1; k <= maxRings; k++) {
    const d = step * k;
    for (const dir of DIRS) {
      const at = { x: start.x + dir.x * d, y: start.y + dir.y * d };
      const candidate: LabelBox = { at, hw, hh };
      if (labelHitsObstacles(candidate, obstacles)) continue;
      if (labelFitsPolygon(candidate, polygon)) return at;
      if (!fallback) fallback = at;
    }
  }
  return fallback ?? start;
}
