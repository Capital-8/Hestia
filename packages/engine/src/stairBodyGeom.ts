import { add, asMulti, difference, dot, intersection, mul, perp, ringArea, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';

const EPS = 1e-9;

/** Fundo plano de uma peça da escada monolítica: cota z = a·x + b·y + c (decisão 0012 §2). */
export interface BottomPlane {
  a: number;
  b: number;
  c: number;
}

/** Área e centróide de um anel simples (fórmula do polígono, não a média dos vértices). */
export function ringMoments(r: Ring): { area: number; cx: number; cy: number } {
  let twiceSigned = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    const cross = p.x * q.y - q.x * p.y;
    twiceSigned += cross;
    sx += (p.x + q.x) * cross;
    sy += (p.y + q.y) * cross;
  }
  if (Math.abs(twiceSigned) < 1e-15) return { area: 0, cx: r[0]?.x ?? 0, cy: r[0]?.y ?? 0 };
  return { area: Math.abs(twiceSigned) / 2, cx: sx / (3 * twiceSigned), cy: sy / (3 * twiceSigned) };
}

/**
 * Retângulo grande o bastante para cobrir `ref`, que é o semiplano `z ≤ level` (`below`) ou `z ≥ level` (`above`)
 * do plano `z = a·x + b·y + c`. O plano não pode ser horizontal (a = b = 0).
 */
function halfPlaneOf(plane: BottomPlane, level: number, side: 'below' | 'above', ref: Ring): MultiPolygon {
  const g = Math.hypot(plane.a, plane.b);
  const n = { x: plane.a / g, y: plane.b / g };
  const k = (level - plane.c) / g; // n·p = k sobre a linha de cota `level`
  const p0 = { x: n.x * k, y: n.y * k };
  const t = { x: -n.y, y: n.x };
  const R = 2 + 2 * Math.max(...ref.map((v) => Math.hypot(v.x - p0.x, v.y - p0.y)));
  const s = side === 'above' ? 1 : -1;
  const at = (u: number, w: number): Vec2 => ({ x: p0.x + t.x * u + s * n.x * R * w, y: p0.y + t.y * u + s * n.y * R * w });
  return [[[at(-R, 0), at(R, 0), at(R, 1), at(-R, 1)]]];
}

/**
 * Partes do anel que ficam no semiplano `z ≤ level` ou `z ≥ level` do plano dado (sem buracos: os degraus e patamares
 * não têm furos). Áreas nulas são descartadas.
 */
export function clipByLevel(ring: Ring, plane: BottomPlane, level: number, side: 'below' | 'above'): Ring[] {
  const parts = intersection(asMulti(ring), halfPlaneOf(plane, level, side, ring));
  const out: Ring[] = [];
  for (const poly of parts) {
    const outer = poly[0];
    if (outer && Math.abs(ringArea(outer)) > 1e-12) out.push(outer);
  }
  return out;
}

/** Degrau de escada monolítica antes do corte pelo piso base: fundo sem limite inferior, espessura T e nº do espelho de trás. */
export interface Tread {
  ci: number;
  polygon: Ring;
  zTop: number;
  T: number;
  plane: BottomPlane;
  /** Nº global do espelho de trás: o topo do degrau é num·h acima da base; o da frente é num + 1. */
  num: number;
}

/** Partes do anel com o fundo limitado por cima: onde o plano passa de `level`, o fundo é o nível (patamar de chegada). */
export function underLevel(ring: Ring, plane: BottomPlane, level: number | undefined): [Ring, BottomPlane][] {
  if (level === undefined) return [[ring, plane]];
  const flat = { a: 0, b: 0, c: level };
  const vals = ring.map((p) => plane.a * p.x + plane.b * p.y + plane.c);
  if (Math.max(...vals) <= level + EPS) return [[ring, plane]];
  if (Math.min(...vals) >= level - EPS) return [[ring, flat]];
  return [
    ...clipByLevel(ring, plane, level, 'below').map((r): [Ring, BottomPlane] => [r, plane]),
    ...clipByLevel(ring, plane, level, 'above').map((r): [Ring, BottomPlane] => [r, flat]),
  ];
}

/**
 * Fundo do patamar (liso): plano em `level`, menos nas faixas dos lances vizinhos, onde vai até a interseção com o fundo
 * da rampa (a que chega desce abaixo do nível; a que sai sobe acima dele). Uma dobra só, sem degrau.
 */
export function landingFold(rings: Ring[], level: number, treads: Tread[], ci: number): [Ring, BottomPlane][] {
  const flat = { a: 0, b: 0, c: level };
  let plain = rings;
  const out: [Ring, BottomPlane][] = [];
  const vizinhos: [Tread | undefined, 'below' | 'above'][] = [
    [treads.filter((t) => t.ci === ci - 1).sort((a, b) => b.num - a.num)[0], 'below'],
    [treads.filter((t) => t.ci === ci + 1).sort((a, b) => a.num - b.num)[0], 'above'],
  ];
  for (const [t, side] of vizinhos) {
    const g = t ? Math.hypot(t.plane.a, t.plane.b) : 0;
    if (!t || !(g > EPS)) continue;
    const d = { x: t.plane.a / g, y: t.plane.b / g };
    const n = perp(d);
    const lados = t.polygon.map((p) => dot(p, n));
    const at = (u: number, w: number): Vec2 => add(mul(d, u), mul(n, w));
    const meio = dot(t.polygon[0]!, d);
    const [w0, w1] = [Math.min(...lados), Math.max(...lados)];
    const faixa: Ring = [at(meio - 100, w0), at(meio + 100, w0), at(meio + 100, w1), at(meio - 100, w1)];
    const strip = asMulti(ringArea(faixa) < 0 ? faixa.reverse() : faixa);
    const resto: Ring[] = [];
    for (const ring of plain) {
      for (const part of intersection(asMulti(ring), strip).map((poly) => poly[0]!)) {
        for (const r of clipByLevel(part, t.plane, level, side)) out.push([r, t.plane]);
        resto.push(...clipByLevel(part, t.plane, level, side === 'below' ? 'above' : 'below'));
      }
      resto.push(...difference(asMulti(ring), strip).map((poly) => poly[0]!));
    }
    plain = resto;
  }
  return [...out, ...plain.map((r): [Ring, BottomPlane] => [r, flat])];
}
