/*
 * Acumulador de malha triangular das placas: triângulos e quadriláteros com a normal pedida.
 */

export type P3 = [number, number, number];

export interface Acumulador {
  positions: number[];
  normals: number[];
  indices: number[];
}

export function acumulador(): Acumulador {
  return { positions: [], normals: [], indices: [] };
}

function sub(a: P3, b: P3): P3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: P3, b: P3): P3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: P3, b: P3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Triângulo com a normal desejada; corrige o sentido dos vértices para bater com ela. */
export function tri(acc: Acumulador, a: P3, b: P3, c: P3, normal: P3): void {
  const n = cross(sub(b, a), sub(c, a));
  const area = Math.hypot(n[0], n[1], n[2]);
  if (area < 1e-15) return;
  const lenN = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const un: P3 = [normal[0] / lenN, normal[1] / lenN, normal[2] / lenN];
  const [v1, v2] = dot(n, un) < 0 ? [c, b] : [b, c];
  const base = acc.positions.length / 3;
  for (const p of [a, v1, v2]) acc.positions.push(p[0], p[1], p[2]);
  for (let k = 0; k < 3; k++) acc.normals.push(un[0], un[1], un[2]);
  acc.indices.push(base, base + 1, base + 2);
}

export function quad(acc: Acumulador, a: P3, b: P3, c: P3, d: P3, normal: P3): void {
  tri(acc, a, b, c, normal);
  tri(acc, a, c, d, normal);
}
