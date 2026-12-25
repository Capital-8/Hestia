import { type Ring, type Vec2 } from '@hestia/geom';

/* Geometria auxiliar do tubo em planta: versor, paralela de uma polilinha e círculo facetado. */
const LADOS_CIRCULO = 24;

export const unit = (dx: number, dy: number): Vec2 => { const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };

/** Paralelas à polilinha a distância `d` (positiva à esquerda), com quina em esquadro (miter limitado) nos vértices. */
export function paralela(pts: readonly Vec2[], d: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const ant = i > 0 ? unit(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y) : null;
    const pro = i < pts.length - 1 ? unit(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y) : null;
    const t = ant && pro ? unit(ant.x + pro.x, ant.y + pro.y) : (ant ?? pro)!;
    const nx = -t.y, ny = t.x;
    const ref = ant ?? pro!;
    const cos = Math.max(0.35, nx * -ref.y + ny * ref.x);
    out.push({ x: pts[i]!.x + (nx * d) / cos, y: pts[i]!.y + (ny * d) / cos });
  }
  return out;
}

export function circulo(c: Vec2, r: number): Ring {
  const ring: Ring = [];
  for (let i = 0; i < LADOS_CIRCULO; i++) { const a = (2 * Math.PI * i) / LADOS_CIRCULO; ring.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }); }
  return ring;
}

