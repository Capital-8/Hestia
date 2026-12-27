/**
 * Geometria da conferência e do "encostar na superfície": triângulos em mm numa grade em planta, com distância de um
 * ponto à malha, teste de ponto dentro, corte por raio e subdivisão que não abre frestas entre triângulos vizinhos.
 */

import type { Vec } from './formas.ts';
import type { Solido } from './geometria.ts';

export interface Tri {
  a: Vec;
  b: Vec;
  c: Vec;
}

export interface MalhaMm {
  tris: Tri[];
  min: Vec;
  max: Vec;
  celula: number;
  grade: Map<number, number[]>;
}

const chave = (i: number, j: number): number => i * 100003 + j;

export function malhaMm(s: Pick<Solido, 'posicoes' | 'indices' | 'min' | 'max'>): MalhaMm {
  const v = (k: number): Vec => {
    const i = s.indices[k]! * 3;
    return [s.posicoes[i]! * 1000, s.posicoes[i + 1]! * 1000, s.posicoes[i + 2]! * 1000];
  };
  const tris: Tri[] = [];
  for (let k = 0; k + 2 < s.indices.length; k += 3) tris.push({ a: v(k), b: v(k + 1), c: v(k + 2) });
  const celula = Math.max(10, Math.max(s.max[0] - s.min[0], s.max[1] - s.min[1]) / 48);
  const grade = new Map<number, number[]>();
  tris.forEach((t, n) => {
    const faixa = (d: 0 | 1): [number, number] => [Math.floor(Math.min(t.a[d], t.b[d], t.c[d]) / celula), Math.floor(Math.max(t.a[d], t.b[d], t.c[d]) / celula)];
    const [i0, i1] = faixa(0);
    const [j0, j1] = faixa(1);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = chave(i, j);
        const lista = grade.get(k);
        if (lista) lista.push(n);
        else grade.set(k, [n]);
      }
    }
  });
  return { tris, min: s.min, max: s.max, celula, grade };
}

const sub = (p: Vec, q: Vec): Vec => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p: Vec, q: Vec): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cruz = (p: Vec, q: Vec): Vec => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const combinar = (p: Vec, u: Vec, s: number, v: Vec, t: number): Vec => [p[0] + u[0] * s + v[0] * t, p[1] + u[1] * s + v[1] * t, p[2] + u[2] * s + v[2] * t];

export const areaDe = (t: Tri): number => Math.hypot(...cruz(sub(t.b, t.a), sub(t.c, t.a))) / 2;

/** Ponto do triângulo mais próximo de `p` (regiões de Voronoi). */
function maisProximo(p: Vec, t: Tri): Vec {
  const ab = sub(t.b, t.a);
  const ac = sub(t.c, t.a);
  const ap = sub(p, t.a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return t.a;
  const bp = sub(p, t.b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return t.b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return combinar(t.a, ab, d1 / (d1 - d3), ac, 0);
  const cp = sub(p, t.c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return t.c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return combinar(t.a, ab, 0, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 >= d3 && d5 >= d6) return combinar(t.b, sub(t.c, t.b), (d4 - d3) / (d4 - d3 + (d5 - d6)), ac, 0);
  const soma = va + vb + vc || 1;
  return combinar(t.a, ab, vb / soma, ac, vc / soma);
}

/** `true` se a malha passa a menos de `tol` mm do ponto. */
export function perto(m: MalhaMm, p: Vec, tol: number): boolean {
  const c = m.celula;
  for (let i = Math.floor((p[0] - tol) / c); i <= Math.floor((p[0] + tol) / c); i++) {
    for (let j = Math.floor((p[1] - tol) / c); j <= Math.floor((p[1] + tol) / c); j++) {
      for (const n of m.grade.get(chave(i, j)) ?? []) {
        const t = m.tris[n]!;
        if (Math.min(t.a[2], t.b[2], t.c[2]) > p[2] + tol || Math.max(t.a[2], t.b[2], t.c[2]) < p[2] - tol) continue;
        if (Math.hypot(...sub(p, maisProximo(p, t))) <= tol) return true;
      }
    }
  }
  return false;
}

/** Cotas z em que a reta vertical por (x, y) corta a malha, em ordem crescente. */
export function cortesVerticais(m: MalhaMm, x: number, y: number): number[] {
  // Um desvio mínimo evita contar duas vezes a aresta comum de dois triângulos.
  const px = x + 1.37e-4;
  const py = y + 2.91e-4;
  const saida: number[] = [];
  for (const n of m.grade.get(chave(Math.floor(px / m.celula), Math.floor(py / m.celula))) ?? []) {
    const t = m.tris[n]!;
    const d = (t.b[1] - t.c[1]) * (t.a[0] - t.c[0]) + (t.c[0] - t.b[0]) * (t.a[1] - t.c[1]);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((t.b[1] - t.c[1]) * (px - t.c[0]) + (t.c[0] - t.b[0]) * (py - t.c[1])) / d;
    const l2 = ((t.c[1] - t.a[1]) * (px - t.c[0]) + (t.a[0] - t.c[0]) * (py - t.c[1])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < 0 || l2 < 0 || l3 < 0) continue;
    saida.push(l1 * t.a[2] + l2 * t.b[2] + l3 * t.c[2]);
  }
  return saida.sort((p, q) => p - q);
}

/** Distância (mm) do ponto à malha, até `maximo`; busca binária sobre `perto`. */
export function distancia(m: MalhaMm, p: Vec, maximo = 64): number {
  if (!perto(m, p, maximo)) return maximo;
  let [baixo, alto] = [0, maximo];
  for (let k = 0; k < 12; k++) {
    const meioDe = (baixo + alto) / 2;
    if (perto(m, p, meioDe)) alto = meioDe;
    else baixo = meioDe;
  }
  return alto;
}

export function dentro(m: MalhaMm, p: Vec): boolean {
  if (p.some((v, d) => v < m.min[d]! || v > m.max[d]!)) return false;
  return cortesVerticais(m, p[0], p[1]).filter((z) => z > p[2]).length % 2 === 1;
}

const meio = (p: Vec, q: Vec): Vec => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
const lado = (p: Vec, q: Vec): number => Math.hypot(...sub(p, q));

/**
 * Corta os lados maiores que `h` até todos caberem. A decisão é por LADO, então dois vizinhos cortam o lado comum no
 * mesmo ponto. `visitar` recebe os triângulos finais; `podar` descarta ramos fora da região de interesse.
 */
export function subdividir(t: Tri, h: number, visitar: (t: Tri) => void, podar?: (t: Tri) => boolean): void {
  if (podar?.(t)) return;
  const pts = [t.a, t.b, t.c] as const;
  const longos = [lado(t.a, t.b) > h, lado(t.b, t.c) > h, lado(t.c, t.a) > h];
  const quantos = longos.filter(Boolean).length;
  if (quantos === 0) return visitar(t);
  const ir = (a: Vec, b: Vec, c: Vec): void => subdividir({ a, b, c }, h, visitar, podar);
  if (quantos === 3) {
    const [ab, bc, ca] = [meio(t.a, t.b), meio(t.b, t.c), meio(t.c, t.a)];
    ir(t.a, ab, ca);
    ir(ab, t.b, bc);
    ir(ca, bc, t.c);
    return ir(ab, bc, ca);
  }
  // Gira para o primeiro lado longo ser a→b (e, com dois, o segundo ser b→c).
  const i = quantos === 1 ? longos.indexOf(true) : (longos.indexOf(false) + 1) % 3;
  const [a, b, c] = [pts[i]!, pts[(i + 1) % 3]!, pts[(i + 2) % 3]!];
  const ab = meio(a, b);
  if (quantos === 1) {
    ir(a, ab, c);
    return ir(ab, b, c);
  }
  const bc = meio(b, c);
  ir(ab, b, bc);
  ir(a, ab, bc);
  ir(a, bc, c);
}

/** Primeiro ponto da malha numa reta paralela a `eixo`, vindo do lado pedido; `null` se a reta não a toca. */
export function naSuperficie(m: MalhaMm, eixo: 0 | 1 | 2, sentido: 'menor' | 'maior', a: number, b: number): number | null {
  const [u, v] = ([0, 1, 2] as const).filter((d) => d !== eixo) as [0 | 1 | 2, 0 | 1 | 2];
  // Reaproveita o corte vertical trocando os eixos para o pedido virar z.
  const virar = (p: Vec): Vec => [p[u], p[v], p[eixo]];
  const trocada = eixo === 2 ? m : malhaMm({
    posicoes: m.tris.flatMap((t) => [t.a, t.b, t.c].flatMap((p) => virar(p).map((n) => n / 1000))),
    indices: Array.from({ length: m.tris.length * 3 }, (_, i) => i),
    min: virar(m.min),
    max: virar(m.max),
  });
  const cortes = cortesVerticais(trocada, a, b);
  return (sentido === 'menor' ? cortes[0] : cortes[cortes.length - 1]) ?? null;
}
