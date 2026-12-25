/* Base da subtração de sólidos: tolerância, vetores, soldagem de pontos e faces. */

/** Distância (m) abaixo da qual dois pontos, ou um ponto e um plano/aresta, são considerados coincidentes. */
export const TOL = 1e-7;
/** Pontos a até esta distância (por eixo) viram um só. */
export const SOLDA = TOL;
const CELULA = 1e-5;

export type V3 = [number, number, number];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norma = (a: V3): number => Math.sqrt(dot(a, a));
export const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Chave de aresta sem orientação (identificadores de ponto abaixo de 2^26). */
export const chave = (a: number, b: number): number => (a < b ? a * 67108864 + b : b * 67108864 + a);
/** Chave de aresta orientada. */
export const chaveDir = (a: number, b: number): number => a * 67108864 + b;

const espalha = (x: number, y: number, z: number): number =>
  Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791);

/** Conjunto de pontos unificados: coordenadas a até `SOLDA` recebem o mesmo identificador (o primeiro que chegou). */
export class Pontos {
  readonly p: V3[] = [];
  /** Células por número espalhado: uma colisão só acrescenta candidatos, que a distância descarta. */
  private readonly celulas = new Map<number, number[]>();

  id(q: V3): number {
    const de = [0, 0, 0], ate = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      de[k] = Math.floor((q[k]! - SOLDA) / CELULA);
      ate[k] = Math.floor((q[k]! + SOLDA) / CELULA);
    }
    for (let x = de[0]!; x <= ate[0]!; x++) {
      for (let y = de[1]!; y <= ate[1]!; y++) {
        for (let z = de[2]!; z <= ate[2]!; z++) {
          for (const i of this.celulas.get(espalha(x, y, z)) ?? []) {
            const r = this.p[i]!;
            if (Math.abs(r[0] - q[0]) <= SOLDA && Math.abs(r[1] - q[1]) <= SOLDA && Math.abs(r[2] - q[2]) <= SOLDA) return i;
          }
        }
      }
    }
    const novo = this.p.length;
    this.p.push(q);
    const nome = espalha(Math.floor(q[0] / CELULA), Math.floor(q[1] / CELULA), Math.floor(q[2] / CELULA));
    const lista = this.celulas.get(nome);
    if (lista) lista.push(novo); else this.celulas.set(nome, [novo]);
    return novo;
  }
}

export interface Face {
  v: [number, number, number];
  /** Normal geométrica unitária. */
  n: V3;
  /** Normais dos três cantos (atributo). */
  cn: [V3, V3, V3];
}

export interface Solido {
  faces: Face[];
  min: V3;
  max: V3;
}

/** Vetor unitário, ou `reserva` quando o módulo é nulo ou não finito. */
export function unitario(a: V3, reserva: V3): V3 {
  const m = norma(a);
  return m > 1e-12 && Number.isFinite(m) ? [a[0] / m, a[1] / m, a[2] / m] : [reserva[0], reserva[1], reserva[2]];
}

/** Altura do triângulo em relação ao maior lado (0 para triângulo sem área). */
export function altura(a: V3, b: V3, c: V3): number {
  const lado = Math.max(norma(sub(b, a)), norma(sub(c, b)), norma(sub(a, c)));
  return lado > 0 ? norma(cross(sub(b, a), sub(c, a))) / lado : 0;
}

/** Valor em `p` do campo linear que vale `cn` nos cantos `a`, `b`, `c` (sem normalizar). */
export function campo(a: V3, b: V3, c: V3, cn: readonly [V3, V3, V3], p: V3): V3 {
  const e1 = sub(b, a), e2 = sub(c, a), d = sub(p, a);
  const d11 = dot(e1, e1), d12 = dot(e1, e2), d22 = dot(e2, e2), r1 = dot(d, e1), r2 = dot(d, e2);
  const den = d11 * d22 - d12 * d12;
  if (!(Math.abs(den) > 0)) return [cn[0][0], cn[0][1], cn[0][2]];
  const v = (d22 * r1 - d12 * r2) / den;
  const w = (d11 * r2 - d12 * r1) / den;
  const u = 1 - v - w;
  return [
    cn[0][0] * u + cn[1][0] * v + cn[2][0] * w,
    cn[0][1] * u + cn[1][1] * v + cn[2][1] * w,
    cn[0][2] * u + cn[1][2] * v + cn[2][2] * w,
  ];
}

/** Lê uma malha triangular, soldando os vértices em `pontos`; faces com pontos repetidos ou inválidas são ignoradas. */
export function lerSolido(
  pos: ArrayLike<number>, nor: ArrayLike<number>, idx: ArrayLike<number>, pontos: Pontos,
): Solido {
  const faces: Face[] = [];
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  const nv = Math.floor(pos.length / 3);
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const i = [idx[t]!, idx[t + 1]!, idx[t + 2]!];
    if (i.some((k) => !(k < nv))) continue;
    if (i.some((k) => !Number.isFinite(pos[k * 3]! + pos[k * 3 + 1]! + pos[k * 3 + 2]!))) continue;
    const v = i.map((k) => pontos.id([pos[k * 3]!, pos[k * 3 + 1]!, pos[k * 3 + 2]!])) as [number, number, number];
    if (v[0] === v[1] || v[1] === v[2] || v[2] === v[0]) continue;
    const a = pontos.p[v[0]]!, b = pontos.p[v[1]]!, c = pontos.p[v[2]]!;
    const n = unitario(cross(sub(b, a), sub(c, a)), [0, 0, 1]);
    const cn = i.map((k) => unitario([nor[k * 3] ?? 0, nor[k * 3 + 1] ?? 0, nor[k * 3 + 2] ?? 0], n)) as [V3, V3, V3];
    faces.push({ v, n, cn });
    for (const p of [a, b, c]) {
      for (let k = 0; k < 3; k++) {
        if (p[k]! < min[k]!) min[k] = p[k]!;
        if (p[k]! > max[k]!) max[k] = p[k]!;
      }
    }
  }
  return { faces, min, max };
}
