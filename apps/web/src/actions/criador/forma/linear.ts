/** Álgebra pequena e o mínimos quadrados amortecido usado pela câmera e pelo ajuste da forma. */

export type V2 = [number, number];
export type V3 = [number, number, number];

export const soma = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const menos = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vezes = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const escalar = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vetorial = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unitario = (a: V3): V3 => vezes(a, 1 / (Math.hypot(...a) || 1));

/** Resolve A·x = b (A quadrada) por eliminação com pivô; devolve null se singular. */
export function resolverSistema(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((linha, i) => [...linha, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let l = c + 1; l < n; l++) if (Math.abs(M[l]![c]!) > Math.abs(M[p]![c]!)) p = l;
    if (Math.abs(M[p]![c]!) < 1e-12) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let l = c + 1; l < n; l++) {
      const f = M[l]![c]! / M[c]![c]!;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[l]![k]! -= f * M[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let l = n - 1; l >= 0; l--) {
    let s = M[l]![n]!;
    for (let k = l + 1; k < n; k++) s -= M[l]![k]! * x[k]!;
    x[l] = s / M[l]![l]!;
  }
  return x;
}

export interface OpcoesAjuste {
  iteracoes?: number;
  /** Passo da derivada numérica, por variável. */
  passo?: number[];
  /** Devolve true para parar (prazo esgotado). */
  parar?: () => boolean;
}

const custo = (r: number[]): number => r.reduce((s, v) => s + v * v, 0);

/** Levenberg-Marquardt com derivada numérica: minimiza a soma dos quadrados de `residuos(x)`. */
export function minimizar(residuos: (x: number[]) => number[], x0: number[], opcoes: OpcoesAjuste = {}): { x: number[]; custo: number; passos: number } {
  let x = x0.slice();
  let r = residuos(x);
  let c = custo(r);
  let lambda = 1e-3;
  let passos = 0;
  for (; passos < (opcoes.iteracoes ?? 40) && !opcoes.parar?.(); passos++) {
    const J = x.map((v, j) => {
      const h = opcoes.passo?.[j] ?? 1e-5;
      const x1 = x.slice();
      x1[j] = v + h;
      const r1 = residuos(x1);
      return r1.map((a, i) => (a - r[i]!) / h);
    });
    const JtJ = J.map((a) => J.map((b) => a.reduce((s, v, i) => s + v * b[i]!, 0)));
    const Jtr = J.map((a) => -a.reduce((s, v, i) => s + v * r[i]!, 0));
    let melhorou = false;
    for (let t = 0; t < 8 && !melhorou; t++) {
      const A = JtJ.map((linha, i) => linha.map((v, j) => (i === j ? v * (1 + lambda) + lambda * 1e-6 : v)));
      const d = resolverSistema(A, Jtr);
      if (d) {
        const x1 = x.map((v, i) => v + d[i]!);
        const r1 = residuos(x1);
        const c1 = custo(r1);
        if (c1 < c) {
          melhorou = c - c1 > c * 1e-7;
          x = x1;
          r = r1;
          c = c1;
          lambda = Math.max(1e-7, lambda / 4);
          break;
        }
      }
      lambda *= 8;
    }
    if (!melhorou) break;
  }
  return { x, custo: c, passos };
}
