/**
 * Campo de deslocamento suave sobre o móvel inteiro (grade de controle de Bernstein), espelhado no plano médio: poucos
 * parâmetros mexem em tudo o que está perto junto, então peças presas continuam presas e a simetria não se perde. As
 * medidas de fora (largura, profundidade, altura) ficam as mesmas: depois de deformar, a caixa volta ao tamanho.
 */

import type { V3 } from '../linear.ts';

/** Graus da grade em x, y e z. */
const [GY, GZ] = [6, 4];
/** Por nó (j, k): lateral (dx, dy, dz) e do meio (dy, dz). */
const POR_NO = 5;
/** Células da grade de interpolação em x, y e z. */
const CELULAS = [16, 48, 24] as const;
export const PARAMETROS = (GY + 1) * (GZ + 1) * POR_NO;

export interface Caixa {
  min: V3;
  max: V3;
}

function bernstein(n: number, t: number): number[] {
  let b = [1];
  for (let k = 0; k < n; k++) b = Array.from({ length: b.length + 1 }, (_, i) => (i < b.length ? b[i]! * (1 - t) : 0) + (i > 0 ? b[i - 1]! * t : 0));
  return b;
}

/** Influência de cada parâmetro num ponto: lista [parâmetro, eixo, peso]. */
export function influencias(p: V3, c: Caixa): [number, 0 | 1 | 2, number][] {
  const u = [0, 1, 2].map((d) => Math.max(0, Math.min(1, (p[d]! - c.min[d]!) / Math.max(1, c.max[d]! - c.min[d]!))));
  const [bx, by, bz] = [bernstein(2, u[0]!), bernstein(GY, u[1]!), bernstein(GZ, u[2]!)];
  const saida: [number, 0 | 1 | 2, number][] = [];
  for (let j = 0; j <= GY; j++) {
    for (let k = 0; k <= GZ; k++) {
      const w = by[j]! * bz[k]!;
      if (w < 1e-4) continue;
      const i = (j * (GZ + 1) + k) * POR_NO;
      saida.push([i, 0, w * (bx[2]! - bx[0]!)], [i + 1, 1, w * (bx[0]! + bx[2]!)], [i + 2, 2, w * (bx[0]! + bx[2]!)], [i + 3, 1, w * bx[1]!], [i + 4, 2, w * bx[1]!]);
    }
  }
  return saida;
}

export function deslocamento(p: V3, c: Caixa, q: readonly number[], base: (n: number, t: number) => number[] = bernstein): V3 {
  // O mesmo que somar `influencias`, sem montar listas: é chamado para cada vértice a cada tentativa.
  const u = (p[0] - c.min[0]) / Math.max(1, c.max[0] - c.min[0]);
  const v = (p[1] - c.min[1]) / Math.max(1, c.max[1] - c.min[1]);
  const w = (p[2] - c.min[2]) / Math.max(1, c.max[2] - c.min[2]);
  const x = u < 0 ? 0 : u > 1 ? 1 : u;
  const y = v < 0 ? 0 : v > 1 ? 1 : v;
  const z = w < 0 ? 0 : w > 1 ? 1 : w;
  const lado = x * x - (1 - x) * (1 - x);
  const fora = x * x + (1 - x) * (1 - x);
  const meio = 2 * x * (1 - x);
  const by = base(GY, y);
  const bz = base(GZ, z);
  let dx = 0;
  let dy = 0;
  let dz = 0;
  for (let j = 0, i = 0; j <= GY; j++) {
    for (let k = 0; k <= GZ; k++, i += POR_NO) {
      const t = by[j]! * bz[k]!;
      dx += q[i]! * t * lado;
      dy += t * (q[i + 1]! * fora + q[i + 3]! * meio);
      dz += t * (q[i + 2]! * fora + q[i + 4]! * meio);
    }
  }
  return [dx, dy, dz];
}

/** Aplica o campo a uma lista de pontos e devolve a caixa ao tamanho e ao lugar de antes. */
export function deformar(grupos: readonly (readonly V3[])[], c: Caixa, q: readonly number[]): V3[][] {
  // O campo é suave: calculado numa grade e interpolado, em vez de somar todos os nós em cada vértice.
  const passo = [0, 1, 2].map((d) => Math.max(1, c.max[d]! - c.min[d]!) / CELULAS[d]!);
  const [nx, ny, nz] = CELULAS.map((n) => n + 1) as [number, number, number];
  const grade = new Float64Array(nx * ny * nz * 3);
  // A grade repete os mesmos valores em cada eixo: cada base é calculada uma vez.
  const feitas = new Map<number, number[]>();
  const base = (n: number, t: number): number[] => {
    let b = feitas.get(n + t / 2);
    if (!b) feitas.set(n + t / 2, (b = bernstein(n, t)));
    return b;
  };
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      for (let k = 0; k < nz; k++) grade.set(deslocamento([c.min[0] + i * passo[0]!, c.min[1] + j * passo[1]!, c.min[2] + k * passo[2]!], c, q, base), ((i * ny + j) * nz + k) * 3);
    }
  }
  const movidos = grupos.map((g) =>
    g.map((p) => {
      let [a, b, z] = [0, 1, 2].map((d) => Math.max(0, Math.min(CELULAS[d]! - 1e-9, (p[d]! - c.min[d]!) / passo[d]!))) as [number, number, number];
      const [i, j, k] = [a | 0, b | 0, z | 0];
      a -= i;
      b -= j;
      z -= k;
      const r: V3 = [p[0], p[1], p[2]];
      for (let v = 0; v < 8; v++) {
        const [x, y, w] = [v & 1, (v >> 1) & 1, v >> 2];
        const peso = (x ? a : 1 - a) * (y ? b : 1 - b) * (w ? z : 1 - z);
        const em = (((i + x) * ny + j + y) * nz + k + w) * 3;
        for (let d = 0; d < 3; d++) r[d] = r[d]! + peso * grade[em + d]!;
      }
      return r;
    }),
  );
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const g of movidos) for (const p of g) for (let d = 0; d < 3; d++) [min[d], max[d]] = [Math.min(min[d]!, p[d]!), Math.max(max[d]!, p[d]!)];
  const escala = [0, 1, 2].map((d) => (c.max[d]! - c.min[d]!) / Math.max(1e-6, max[d]! - min[d]!));
  return movidos.map((g) => g.map((p) => [0, 1, 2].map((d) => c.min[d]! + (p[d]! - min[d]!) * escala[d]!) as V3));
}

/**
 * Nós vizinhos da grade tendem a andar juntos. É o que leva junto o que a foto não mostra: visto de frente, o fundo de
 * uma peça acompanha a frente. Forte na profundidade (y), fraco na altura, onde a forma muda de verdade.
 */
export function suavizar(A: Float64Array, g: Float64Array, q: readonly number[], forca: number): void {
  const ligar = (a: number, b: number, w: number): void => {
    const d = q[a]! - q[b]!;
    A[a * PARAMETROS + a] = A[a * PARAMETROS + a]! + w;
    A[b * PARAMETROS + b] = A[b * PARAMETROS + b]! + w;
    A[a * PARAMETROS + b] = A[a * PARAMETROS + b]! - w;
    A[b * PARAMETROS + a] = A[b * PARAMETROS + a]! - w;
    g[a] = g[a]! - w * d;
    g[b] = g[b]! + w * d;
  };
  for (let j = 0; j <= GY; j++) {
    for (let k = 0; k <= GZ; k++) {
      for (let c = 0; c < POR_NO; c++) {
        const i = (j * (GZ + 1) + k) * POR_NO + c;
        if (j < GY) ligar(i, i + (GZ + 1) * POR_NO, forca);
        if (k < GZ) ligar(i, i + POR_NO, forca * 0.05);
      }
    }
  }
}

/** Resolve (A + λI)x = b, A simétrica positiva (Cholesky). */
export function resolver(A: Float64Array, b: Float64Array, n: number): number[] {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * n + j]!;
      for (let k = 0; k < j; k++) s -= L[i * n + k]! * L[j * n + k]!;
      L[i * n + j] = i === j ? Math.sqrt(Math.max(1e-12, s)) : s / L[j * n + j]!;
    }
  }
  const x = Array.from(b);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) x[i] = x[i]! - L[i * n + k]! * x[k]!;
    x[i] = x[i]! / L[i * n + i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) x[i] = x[i]! - L[k * n + i]! * x[k]!;
    x[i] = x[i]! / L[i * n + i]!;
  }
  return x;
}
