/** O móvel desenhado em pixels por uma vista, e distâncias sobre a máscara (transformada exata, linear no tamanho). */

import type { V2 } from '../linear.ts';
import type { Vista } from '../vista.ts';
import type { CorpoVisto } from './tipos.ts';

export interface Quadro {
  largura: number;
  altura: number;
  /** Índice do corpo visível em cada pixel (-1 = fundo). */
  dono: Int16Array;
  /** Triângulo (índice na malha do dono) visível em cada pixel; só com `comFaces`. */
  face?: Int32Array;
}

/** Desenha os corpos pela vista, com profundidade: cada pixel fica com o corpo da frente. */
export function rasterizar(corpos: readonly CorpoVisto[], vista: Vista, comFaces = false): Quadro {
  const { largura, altura } = vista;
  const dono = new Int16Array(largura * altura).fill(-1);
  const fundo = new Float32Array(largura * altura).fill(Infinity);
  const face = comFaces ? new Int32Array(largura * altura) : undefined;
  const olho = vista.raio([largura / 2, altura / 2]).origem;
  corpos.forEach((c, id) => {
    const n = c.malha.p.length;
    const [U, V, D, ok] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Uint8Array(n)];
    c.malha.p.forEach((p, i) => {
      const q = vista.projetar(p);
      if (!q) return;
      const [x, y, z] = [p[0] - olho[0], p[1] - olho[1], p[2] - olho[2]];
      U[i] = q[0];
      V[i] = q[1];
      D[i] = Math.sqrt(x * x + y * y + z * z);
      ok[i] = 1;
    });
    const faces = c.malha.t;
    for (let n = 0; n < faces.length; n++) {
      const [i, j, k] = faces[n]!;
      if (!ok[i] || !ok[j] || !ok[k]) continue;
      const ax = U[i]!;
      const ay = V[i]!;
      const bx = U[j]!;
      const by = V[j]!;
      const dx = U[k]!;
      const dy = V[k]!;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, dx)));
      const x1 = Math.min(largura - 1, Math.floor(Math.max(ax, bx, dx)));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, dy)));
      const y1 = Math.min(altura - 1, Math.floor(Math.max(ay, by, dy)));
      if (x1 < x0 || y1 < y0) continue;
      const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const w0 = ((bx - x) * (dy - y) - (by - y) * (dx - x)) / area;
          const w1 = ((dx - x) * (ay - y) - (dy - y) * (ax - x)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
          const z = w0 * D[i]! + w1 * D[j]! + w2 * D[k]!;
          const q = y * largura + x;
          if (z < fundo[q]!) {
            fundo[q] = z;
            dono[q] = id;
            if (face) face[q] = n;
          }
        }
      }
    }
  });
  return { largura, altura, dono, ...(face ? { face } : {}) };
}

/** Pixels da máscara que tocam o lado de fora. */
export function bordaDaMascara(q: Quadro, tem: (dono: number) => boolean): V2[] {
  const { largura, altura, dono } = q;
  const saida: V2[] = [];
  for (let y = 1; y < altura - 1; y++) {
    for (let x = 1; x < largura - 1; x++) {
      const i = y * largura + x;
      if (dono[i]! < 0 || !tem(dono[i]!)) continue;
      const fora = (j: number): boolean => dono[j]! < 0 || !tem(dono[j]!);
      if (fora(i - 1) || fora(i + 1) || fora(i - largura) || fora(i + largura)) saida.push([x, y]);
    }
  }
  return saida;
}

function passada(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    v[++k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    d[q] = (q - v[k]!) ** 2 + f[v[k]!]!;
  }
}

/** Distância (px) de cada posição ao ponto dado mais perto; consulta com `em`. */
export function mapaDeDistancias(pontos: readonly V2[], largura: number, altura: number): { em(p: V2): number } {
  const LONGE = 1e12;
  const g = new Float64Array(largura * altura).fill(LONGE);
  const dentroX = (x: number): number => Math.max(0, Math.min(largura - 1, Math.round(x)));
  const dentroY = (y: number): number => Math.max(0, Math.min(altura - 1, Math.round(y)));
  for (const [x, y] of pontos) g[dentroY(y) * largura + dentroX(x)] = 0;
  const n = Math.max(largura, altura);
  const [f, d, v, z] = [new Float64Array(n), new Float64Array(n), new Int32Array(n), new Float64Array(n + 1)];
  for (let x = 0; x < largura; x++) {
    for (let y = 0; y < altura; y++) f[y] = g[y * largura + x]!;
    passada(f, altura, d, v, z);
    for (let y = 0; y < altura; y++) g[y * largura + x] = d[y]!;
  }
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) f[x] = g[y * largura + x]!;
    passada(f, largura, d, v, z);
    for (let x = 0; x < largura; x++) g[y * largura + x] = d[x]!;
  }
  return {
    // Fora da imagem soma o que passou da borda.
    em([x, y]) {
      const [cx, cy] = [dentroX(x), dentroY(y)];
      return Math.sqrt(g[cy * largura + cx]!) + Math.hypot(Math.max(0, -x, x - largura + 1), Math.max(0, -y, y - altura + 1));
    },
  };
}

/** Só o contorno de fora: os furos por dentro da máscara não contam (o traçado de uma silhueta não os tem). */
export function bordaExterna(q: Quadro, tem: (dono: number) => boolean): V2[] {
  const { largura, altura, dono } = q;
  const cheio = (i: number): boolean => dono[i]! >= 0 && tem(dono[i]!);
  const fora = new Uint8Array(largura * altura);
  const fila = new Int32Array(largura * altura);
  let fim = 0;
  const entra = (i: number): void => {
    if (fora[i] || cheio(i)) return;
    fora[i] = 1;
    fila[fim++] = i;
  };
  for (let x = 0; x < largura; x++) {
    entra(x);
    entra((altura - 1) * largura + x);
  }
  for (let y = 0; y < altura; y++) {
    entra(y * largura);
    entra(y * largura + largura - 1);
  }
  for (let k = 0; k < fim; k++) {
    const i = fila[k]!;
    const x = i % largura;
    if (x > 0) entra(i - 1);
    if (x < largura - 1) entra(i + 1);
    if (i >= largura) entra(i - largura);
    if (i < largura * (altura - 1)) entra(i + largura);
  }
  const saida: V2[] = [];
  for (let y = 1; y < altura - 1; y++) {
    for (let x = 1; x < largura - 1; x++) {
      const i = y * largura + x;
      if (cheio(i) && (fora[i - 1] || fora[i + 1] || fora[i - largura] || fora[i + largura])) saida.push([x, y]);
    }
  }
  return saida;
}
