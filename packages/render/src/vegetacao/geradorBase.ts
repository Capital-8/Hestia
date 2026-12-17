import type { IdadeVegetacao } from './catalogo.ts';

export type SlotVegetacao = 'casca' | 'folha' | 'flor' | 'capitel' | 'fruto' | 'vaso' | 'solo';

export interface GrupoMalhaVegetacao {
  readonly start: number;
  readonly count: number;
  readonly slot: SlotVegetacao;
}

export interface GeometriaMalhaVegetacao {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly windWeights: Float32Array;
  readonly indices: Uint32Array;
  readonly groups: GrupoMalhaVegetacao[];
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly boundsMin: [number, number, number];
  readonly boundsMax: [number, number, number];
}

export interface MalhaVegetacaoCompleta {
  readonly especieId: string;
  readonly variacao: number;
  readonly idade: IdadeVegetacao;
  readonly alturaM: number;
  readonly diametroCopaM: number;
  readonly lod0: GeometriaMalhaVegetacao;
  readonly lod1: GeometriaMalhaVegetacao;
  readonly lod2: GeometriaMalhaVegetacao;
}

export interface OpcoesGeracaoVegetacao {
  readonly especieId: string;
  readonly idade?: IdadeVegetacao;
  readonly alturaM?: number;
  readonly diametroCopaM?: number;
  readonly variacao?: number;
  readonly floracao?: number;
}

export type Vec3 = [number, number, number];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function len3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
export function norm3(a: Vec3): Vec3 {
  const l = len3(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
}
export function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t];
}

/** Subdivide pontos e raios por Catmull-Rom para eliminar quinas secas em troncos e galhos. */
export function sampleCurve(pts: readonly Vec3[], rads: readonly number[], segsPerSpan: number): { pts: Vec3[]; rads: number[] } {
  if (pts.length < 2 || segsPerSpan <= 1) {
    return { pts: [...pts], rads: [...rads] };
  }
  const outPts: Vec3[] = [];
  const outRads: number[] = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(n - 1, i + 2)]!;
    const r1 = rads[i]!;
    const r2 = rads[i + 1]!;
    const steps = i === n - 2 ? segsPerSpan : segsPerSpan - 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / segsPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      const z =
        0.5 *
        (2 * p1[2] +
          (-p0[2] + p2[2]) * t +
          (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 +
          (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3);
      outPts.push([x, y, z]);
      outRads.push(r1 * (1 - t) + r2 * t);
    }
  }
  return { pts: outPts, rads: outRads };
}

export function hashSeed(id: string, variacao: number, lod: number): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= (variacao & 7) * 374761393 + lod * 668265263;
  return h >>> 0;
}

export type UvRect = readonly [number, number, number, number];

const QUAD_ATLAS_RECTS: readonly UvRect[] = [
  [0.005, 0.005, 0.495, 0.495],
  [0.505, 0.005, 0.995, 0.495],
  [0.005, 0.505, 0.495, 0.995],
  [0.505, 0.505, 0.995, 0.995],
];

export function pickQuadUvRect(rng: () => number): UvRect {
  const r = rng();
  if (r < 0.35) return QUAD_ATLAS_RECTS[0]!;
  if (r < 0.70) return QUAD_ATLAS_RECTS[1]!;
  if (r < 0.90) return QUAD_ATLAS_RECTS[2]!;
  return QUAD_ATLAS_RECTS[3]!;
}

