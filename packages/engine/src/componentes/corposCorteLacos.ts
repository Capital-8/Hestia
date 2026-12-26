import type { Malha } from './malha.ts';

/*
 * Geometria do corte por plano (ver o método em `cortarCorpos.ts`): triângulos por corpo, cruzamento com o plano e
 * encadeamento dos segmentos em laços.
 */

export interface PlanoDeCorte {
  origem: [number, number, number];
  /** Normal do plano (não precisa ser unitária; nula devolve vazio). */
  normal: [number, number, number];
}

/** Matriz 4×4 em ordem de coluna (como `matrizDoComponente`), local → destino. */
export type MatrizColuna = readonly number[];

export const EPS_PLANO = 1e-12;

export const GRADE = 1e-7;

export const AREA_MINIMA = 1e-12;

const MAX_LACOS_POR_CORPO = 4096;

export type P3 = [number, number, number];

export type Triangulo = [P3, P3, P3];

const chavePonto = (p: P3): string => `${Math.round(p[0] / GRADE)},${Math.round(p[1] / GRADE)},${Math.round(p[2] / GRADE)}`;

function aplicar(m: MatrizColuna | undefined, x: number, y: number, z: number): P3 {
  if (!m) return [x, y, z];
  const g = (i: number): number => m[i] ?? 0;
  return [g(0) * x + g(4) * y + g(8) * z + g(12), g(1) * x + g(5) * y + g(9) * z + g(13), g(2) * x + g(6) * y + g(10) * z + g(14)];
}

/** Determinante da parte 3×3: negativo = espelhamento, que inverte o sentido dos triângulos. */
function espelha(m: MatrizColuna | undefined): boolean {
  if (!m) return false;
  const g = (i: number): number => m[i] ?? 0;
  const det = g(0) * (g(5) * g(10) - g(9) * g(6)) - g(4) * (g(1) * g(10) - g(9) * g(2)) + g(8) * (g(1) * g(6) - g(5) * g(2));
  return det < 0;
}

/** Triângulos da malha SÓLIDA agrupados por corpo (índice da entrada), já na matriz, com sentido externo preservado. */
export function triangulosPorCorpo(solidas: Malha, matriz?: MatrizColuna): Map<number, Triangulo[]> {
  const inverte = espelha(matriz);
  const porCorpo = new Map<number, Triangulo[]>();
  const ponto = (i: number): P3 => aplicar(matriz, solidas.positions[i * 3] ?? 0, solidas.positions[i * 3 + 1] ?? 0, solidas.positions[i * 3 + 2] ?? 0);
  for (let t = 0; t * 3 + 2 < solidas.indices.length; t++) {
    const a = ponto(solidas.indices[t * 3] ?? 0);
    const b = ponto(solidas.indices[t * 3 + 1] ?? 0);
    const c = ponto(solidas.indices[t * 3 + 2] ?? 0);
    const corpo = solidas.pecaDoTriangulo[t] ?? 0;
    const lista = porCorpo.get(corpo) ?? [];
    lista.push(inverte ? [a, c, b] : [a, b, c]);
    porCorpo.set(corpo, lista);
  }
  return porCorpo;
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const cruz = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Ponto do cruzamento da aresta (a, b) com o plano; a ordem canônica faz as duas faces vizinhas chegarem ao mesmo número. */
function cruzamento(a: P3, da: number, b: P3, db: number): P3 {
  if (Math.abs(da) <= EPS_PLANO) return a;
  if (Math.abs(db) <= EPS_PLANO) return b;
  const ordem = a[0] !== b[0] ? a[0] - b[0] : a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2];
  const [p, dp, q, dq] = ordem <= 0 ? [a, da, b, db] : [b, db, a, da];
  const k = dp / (dp - dq);
  return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
}

export interface Segmento {
  de: P3;
  para: P3;
  deChave: string;
  paraChave: string;
}

export function segmentosDoCorte(triangulos: Triangulo[], origem: P3, normal: P3): Segmento[] {
  const segmentos: Segmento[] = [];
  for (const tri of triangulos) {
    const d = tri.map((v) => dot(sub(v, origem), normal));
    const acima = d.map((x) => x > -EPS_PLANO);
    if (acima[0] === acima[1] && acima[1] === acima[2]) continue;
    // O vértice isolado (o único de um lado) define as duas arestas que cruzam.
    const solo = acima[0] !== acima[1] ? (acima[0] === acima[2] ? 1 : 0) : 2;
    const v0 = tri[solo]!;
    const v1 = tri[(solo + 1) % 3]!;
    const v2 = tri[(solo + 2) % 3]!;
    const d0 = d[solo]!;
    const p = cruzamento(v0, d0, v1, d[(solo + 1) % 3]!);
    const q = cruzamento(v0, d0, v2, d[(solo + 2) % 3]!);
    const chaveP = chavePonto(p);
    const chaveQ = chavePonto(q);
    if (chaveP === chaveQ) continue;
    const nTri = cruz(sub(tri[1], tri[0]), sub(tri[2], tri[0]));
    const direcao = cruz(normal, nTri);
    const reto = dot(sub(q, p), direcao) >= 0;
    segmentos.push(reto ? { de: p, para: q, deChave: chaveP, paraChave: chaveQ } : { de: q, para: p, deChave: chaveQ, paraChave: chaveP });
  }
  return segmentos;
}

/** Encadeia segmentos em laços fechados; cadeias que não fecham (malha aberta) são descartadas. */
export function encadear(segmentos: Segmento[]): P3[][] {
  const porInicio = new Map<string, Segmento[]>();
  for (const s of segmentos) {
    const l = porInicio.get(s.deChave) ?? [];
    l.push(s);
    porInicio.set(s.deChave, l);
  }
  const usados = new Set<Segmento>();
  const lacos: P3[][] = [];
  for (const inicio of segmentos) {
    if (usados.has(inicio)) continue;
    usados.add(inicio);
    const pontos: P3[] = [inicio.de];
    let atual = inicio;
    let fechou = false;
    for (let passo = 0; passo <= segmentos.length; passo++) {
      if (atual.paraChave === inicio.deChave) { fechou = true; break; }
      pontos.push(atual.para);
      const proximo = (porInicio.get(atual.paraChave) ?? []).find((s) => !usados.has(s));
      if (!proximo) break;
      usados.add(proximo);
      atual = proximo;
    }
    if (fechou && pontos.length >= 3) lacos.push(pontos);
    if (lacos.length >= MAX_LACOS_POR_CORPO) break;
  }
  return lacos;
}

/** Tira os pontos colineares (o corte atravessa a diagonal de cada face em quadrilátero e deixa vértices no meio da aresta). */
export function semColineares(laco: P3[]): P3[] {
  let atual = laco;
  for (let rodada = 0; rodada < 2; rodada++) {
    atual = atual.filter((p, i) => {
      const a = atual[(i + atual.length - 1) % atual.length]!;
      const b = atual[(i + 1) % atual.length]!;
      const ab = sub(b, a);
      const comp = Math.hypot(...ab);
      if (comp < GRADE) return false;
      return Math.hypot(...cruz(ab, sub(p, a))) / comp > 1e-9;
    });
    if (atual.length < 3) return [];
  }
  return atual;
}
