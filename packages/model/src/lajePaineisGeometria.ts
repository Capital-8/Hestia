import { pointInPolygon, ringArea, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import type { ApoioBordaLaje, Id } from './types.ts';

export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const copiarAnel = (r: readonly Vec2[]): Vec2[] => r.map((p) => ({ x: p.x, y: p.y }));

const TOL_APOIO = 2e-4;

export function poligonoBruto(boundary: readonly Vec2[], holes: readonly (readonly Vec2[])[]): Polygon {
  return [copiarAnel(boundary), ...holes.map(copiarAnel)];
}

export function pontoDentro(poly: Polygon | MultiPolygon, pt: Vec2): boolean {
  if (poly.length === 0) return false;
  if (Array.isArray(poly[0]) && Array.isArray((poly[0] as Polygon)[0])) {
    return (poly as MultiPolygon).some((p) => pointInPolygon(pt, p));
  }
  return pointInPolygon(pt, poly as Polygon);
}

function normalizarAnel(r: readonly Vec2[], ccw: boolean): Vec2[] {
  const copia = copiarAnel(r);
  const pos = ringArea(copia) > 0;
  return pos === ccw ? copia : copia.reverse();
}

export function normalizarPoligono(boundary: readonly Vec2[], holes: readonly (readonly Vec2[])[]): Polygon {
  return [normalizarAnel(boundary, true), ...holes.filter((h) => h.length >= 3).map((h) => normalizarAnel(h, false))];
}

export function anelParaMulti(r: readonly Vec2[]): MultiPolygon {
  return [[normalizarAnel(r, true)]];
}

function distPontoSegmento(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = 0;
  if (l2 > 1e-18) {
    t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const dx = p.x - (a.x + abx * t);
  const dy = p.y - (a.y + aby * t);
  return Math.hypot(dx, dy);
}

/** Distância ao segmento sem alocar vetores (caminho quente de classificação das bordas). */
function pertoDoSegmento(p: Vec2, a: Vec2, b: Vec2, tol2: number): boolean {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = 0;
  if (l2 > 1e-18) {
    t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const dx = p.x - (a.x + abx * t);
  const dy = p.y - (a.y + aby * t);
  return dx * dx + dy * dy <= tol2;
}

function pertoDaPolilinha(p: Vec2, pts: readonly Vec2[], tol: number): boolean {
  const tol2 = tol * tol;
  for (let i = 0; i + 1 < pts.length; i++) if (pertoDoSegmento(p, pts[i]!, pts[i + 1]!, tol2)) return true;
  return false;
}

export function distPontoPolilinha(p: Vec2, pts: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = distPontoSegmento(p, pts[i]!, pts[i + 1]!);
    if (d < best) best = d;
  }
  return best;
}

function distPontoAnel(p: Vec2, ring: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const d = distPontoSegmento(p, ring[i]!, ring[(i + 1) % ring.length]!);
    if (d < best) best = d;
  }
  return best;
}

export function distPontoContorno(p: Vec2, rings: readonly (readonly Vec2[])[]): number {
  let best = Infinity;
  for (const r of rings) {
    const d = distPontoAnel(p, r);
    if (d < best) best = d;
  }
  return best;
}

export function pontoMaisProximoPolilinha(p: Vec2, pts: readonly Vec2[]): { pt: Vec2; d: number } {
  let bestX = p.x;
  let bestY = p.y;
  let bestD2 = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const l2 = abx * abx + aby * aby;
    let t = 0;
    if (l2 > 1e-18) {
      t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const qx = a.x + abx * t;
    const qy = a.y + aby * t;
    const dx = p.x - qx;
    const dy = p.y - qy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestX = qx;
      bestY = qy;
    }
  }
  return { pt: { x: bestX, y: bestY }, d: Math.sqrt(bestD2) };
}

export function pontoMaisProximoContorno(p: Vec2, rings: readonly (readonly Vec2[])[]): { pt: Vec2; d: number } {
  let best = { pt: p, d: Infinity };
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!;
      const b = r[(i + 1) % r.length]!;
      const ab = sub(b, a);
      const l2 = dot(ab, ab);
      const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
      const q = add(a, mul(ab, t));
      const d = dist(p, q);
      if (d < best.d) best = { pt: q, d };
    }
  }
  return best;
}

export function limparAnel(r: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of r) {
    if (out.length === 0 || dist(out[out.length - 1]!, p) > 1e-8) out.push({ x: p.x, y: p.y });
  }
  if (out.length > 1 && dist(out[0]!, out[out.length - 1]!) <= 1e-8) out.pop();
  return out;
}

export function simplificarAnelComApoios(
  ringOriginal: Vec2[],
  apoiosOriginais: ApoioBordaLaje[],
): { boundary: Vec2[]; apoiosBorda: ApoioBordaLaje[] } {
  const ring = limparAnel(ringOriginal);
  const apoios = apoiosOriginais.slice(0, Math.max(0, ring.length));
  let mudou = true;
  // Cada volta que muda tira um vértice: o laço termina sozinho.
  while (mudou && ring.length > 3) {
    mudou = false;
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const prev = ring[(i - 1 + n) % n]!;
      const atual = ring[i]!;
      const prox = ring[(i + 1) % n]!;
      const d1 = sub(atual, prev);
      const d2 = sub(prox, atual);
      const l1 = Math.hypot(d1.x, d1.y);
      const l2 = Math.hypot(d2.x, d2.y);
      if (l1 < 1e-9 || l2 < 1e-9) {
        ring.splice(i, 1);
        apoios.splice(i, 1);
        mudou = true;
        break;
      }
      // Desvio em metros: num pedaço de poucos milímetros o ângulo é só ruído da união dos polígonos.
      const desvio = Math.abs(cross(d1, d2)) / Math.max(1e-9, dist(prev, prox));
      const dt = dot(d1, d2) / (l1 * l2);
      const aPrev = apoios[(i - 1 + n) % n];
      const aAt = apoios[i];
      const mesmoApoio = aPrev && aAt && aPrev.tipo === aAt.tipo && aPrev.vigaId === aAt.vigaId;
      if (desvio < 2e-6 && dt > 0.999 && mesmoApoio) {
        ring.splice(i, 1);
        apoios.splice(i, 1);
        mudou = true;
        break;
      }
    }
  }
  return { boundary: ring, apoiosBorda: apoios.map((a, i) => ({ ...a, borda: i })) };
}

/** Apoio de uma borda: sobre o eixo de uma viga, dentro da largura dela (face) ou livre. */
export function classificarApoio(
  a: Vec2,
  b: Vec2,
  vigas: ReadonlyArray<{ vigaId: Id; pts: Vec2[]; meia: number }>,
): ApoioBordaLaje {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  for (const e of vigas) {
    if (pertoDaPolilinha(mid, e.pts, TOL_APOIO)) return { borda: 0, tipo: 'eixo', vigaId: e.vigaId };
  }
  const comp = dist(a, b);
  let melhor: { id: Id; d: number } | null = null;
  for (const v of vigas) {
    for (let i = 0; i + 1 < v.pts.length; i++) {
      const p = v.pts[i]!;
      const u = sub(v.pts[i + 1]!, p);
      const l = Math.hypot(u.x, u.y);
      if (l < 1e-9 || Math.abs(cross(sub(b, a), u)) > 0.05 * comp * l) continue;
      const t = dot(sub(mid, p), u) / l;
      const d = Math.abs(cross(sub(mid, p), u)) / l;
      if (t < -v.meia - 1e-3 || t > l + v.meia + 1e-3 || d > v.meia + TOL_APOIO) continue;
      if (!melhor || d < melhor.d) melhor = { id: v.vigaId, d };
    }
  }
  return melhor ? { borda: 0, tipo: 'face', vigaId: melhor.id } : { borda: 0, tipo: 'livre' };
}
