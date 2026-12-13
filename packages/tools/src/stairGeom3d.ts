import { dist, dot, norm, sub, type Vec2 } from '@hestia/geom';
import { generateStraightRun, stairLandingPolygon, stairRunSteps, turnLandingSketch, type StairComponentSketch } from '@hestia/engine';
import { runSketch } from './stairSketchState.ts';
import type { SegmentoPrevia3D } from './types.ts';

/*
 * Geometria pura do traço 3D da escada: os lances clicados viram componentes (lance reto + patamar de giro) e os
 * componentes viram a prévia com os degraus. Nada aqui altera o projeto.
 */

/** Ângulo entre dois lances (rad); 0 = colinear. */
export const TURN_COLLINEAR = (3 * Math.PI) / 180;
/** Giro maior que este ângulo não cabe num patamar só. */
export const TURN_MAX = (150 * Math.PI) / 180;

/** Um lance clicado: centro do 1º espelho (a) ao centro do último (b). */
export interface Voo3d {
  a: Vec2;
  b: Vec2;
}

export const runLength = (v: Voo3d): number => dist(v.a, v.b);

export const turnAngle = (a: Voo3d, b: Voo3d): number => {
  const da = norm(sub(a.b, a.a));
  const db = norm(sub(b.b, b.a));
  return Math.acos(Math.max(-1, Math.min(1, dot(da, db))));
};

/** Espelhos por lance: N total distribuído pelos comprimentos (cada lance com pelo menos 2 espelhos). */
export function distribuirEspelhos(lengths: number[], N: number, ideal: number, minTread: number): number[] | null {
  if (N < 2 * lengths.length) return null;
  const ns = lengths.map((l) => {
    const byIdeal = Math.max(2, Math.round(l / ideal) + 1);
    const byMin = Math.max(2, Math.floor(l / minTread) + 1);
    return Math.min(byIdeal, byMin);
  });
  let sum = ns.reduce((s, n) => s + n, 0);
  // Tira do lance com o maior piso enquanto passa de N (mantém o piso o mais próximo possível do ideal).
  while (sum > N) {
    let idx = -1;
    let best = -Infinity;
    ns.forEach((n, i) => {
      if (n <= 2) return;
      const p = lengths[i]! / (n - 1);
      if (p > best) { best = p; idx = i; }
    });
    if (idx < 0) return null;
    ns[idx] = ns[idx]! - 1;
    sum -= 1;
  }
  // Falta: acrescenta ao lance de maior vão (o piso fica mais perto do ideal).
  while (sum < N) {
    let idx = 0;
    for (let i = 1; i < ns.length; i++) if (lengths[i]! / ns[i]! > lengths[idx]! / ns[idx]!) idx = i;
    ns[idx] = ns[idx]! + 1;
    sum += 1;
  }
  return ns;
}

/** Componentes do traço: lance reto por trecho e patamar de giro entre eles. */
export function componentesDoTraco(voos: Voo3d[], ns: number[], treads: number[], width: number): StairComponentSketch[] {
  const out: StairComponentSketch[] = [];
  for (let i = 0; i < voos.length; i++) {
    const v = voos[i]!;
    const d = norm(sub(v.b, v.a));
    const run = generateStraightRun({ start: v.a, dir: d, width, risers: ns[i]!, tread: treads[i]! });
    out.push({ kind: 'run', run });
    const next = voos[i + 1];
    if (!next) continue;
    const d2 = norm(sub(next.b, next.a));
    const ang = Math.acos(Math.max(-1, Math.min(1, dot(d, d2))));
    if (ang > TURN_COLLINEAR) out.push(turnLandingSketch(v.b, d, d2, width, width / 2, width / 2));
  }
  return out;
}

/** Prévia dos degraus: cada espelho sobe h, cada piso fica na cota do espelho seguinte; patamar é plano. */
export function previaDosComponentes(components: StairComponentSketch[], baseZ: number, h: number): SegmentoPrevia3D[] {
  const out: SegmentoPrevia3D[] = [];
  let z = baseZ;
  for (const c of components) {
    if (c.kind === 'run') {
      const steps = stairRunSteps(runSketch(c.run), { baseZ: z, riserHeight: h });
      for (const r of steps.risers) {
        out.push({ a: [r.a.x, r.a.y, r.z0], b: [r.a.x, r.a.y, r.z1] });
        out.push({ a: [r.b.x, r.b.y, r.z0], b: [r.b.x, r.b.y, r.z1] });
        out.push({ a: [r.a.x, r.a.y, r.z1], b: [r.b.x, r.b.y, r.z1] });
      }
      for (const t of steps.treads) {
        const ring = t.polygon;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!;
          const b = ring[(i + 1) % ring.length]!;
          out.push({ a: [a.x, a.y, t.z], b: [b.x, b.y, t.z] });
          out.push({ a: [a.x, a.y, t.z - h], b: [a.x, a.y, t.z] });
        }
      }
      z += c.run.risers.length * h;
      continue;
    }
    const poly = stairLandingPolygon(c.landing).polygon;
    if (!poly) continue;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      out.push({ a: [a.x, a.y, z], b: [b.x, b.y, z] });
      out.push({ a: [a.x, a.y, z - h], b: [a.x, a.y, z] });
    }
  }
  return out;
}
