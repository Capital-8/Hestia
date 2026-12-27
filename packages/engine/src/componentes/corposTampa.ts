import { triangulate, type Vec2 } from '@hestia/geom';
import type { Malha } from './malha.ts';
import { adicionarTriangulo, type Ponto3, type Pt2 } from './corposMalhaApoio.ts';

/*
 * Tampa sem emendas em T. A triangulação salta pontos alinhados (lados retos amostrados, fileiras de furos) e gera
 * triângulos sem área: a parede ficaria com arestas sem par. Numa tampa certa, cada aresta de anel tem um triângulo e cada
 * aresta interna tem dois. Aqui toda aresta solta que não é de anel é dividida nos pontos por onde passa.
 */

const TOL = 1e-8;

type Tri = [number, number, number];

export function tampaFechada(m: Malha, aneis: Pt2[][], levar: (u: number, v: number) => Ponto3, normal: Ponto3): void {
  const poligono: Vec2[][] = aneis.map((anel) => anel.map(([x, y]) => ({ x, y })));
  const plana = triangulate(poligono);
  const P: Pt2[] = [];
  for (let i = 0; i + 1 < plana.positions.length; i += 2) P.push([plana.positions[i]!, plana.positions[i + 1]!]);
  const porX = P.map((_, i) => i).sort((a, b) => P[a]![0] - P[b]![0]);
  const primeiroApos = (x: number): number => {
    let a = 0, b = porX.length;
    while (a < b) {
      const meio = (a + b) >> 1;
      if (P[porX[meio]!]![0] < x) a = meio + 1;
      else b = meio;
    }
    return a;
  };
  /** Ponto que está no meio do segmento `a`–`b`, ou -1. */
  const noMeio = (a: number, b: number): number => {
    const [ax, ay] = P[a]!, [bx, by] = P[b]!;
    const dx = bx - ax, dy = by - ay;
    const l = Math.hypot(dx, dy);
    if (l < TOL) return -1;
    const fim = Math.max(ax, bx) + TOL;
    for (let k = primeiroApos(Math.min(ax, bx) - TOL); k < porX.length && P[porX[k]!]![0] <= fim; k++) {
      const i = porX[k]!;
      const [px, py] = P[i]!;
      if (Math.abs((px - ax) * dy - (py - ay) * dx) / l > TOL * 2) continue;
      const u = ((px - ax) * dx + (py - ay) * dy) / l;
      if (u > TOL * 4 && u < l - TOL * 4) return i;
    }
    return -1;
  };
  const semArea = ([i, j, k]: Tri): boolean => {
    const a = P[i]!, b = P[j]!, c = P[k]!;
    const maior = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1]));
    return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) <= maior * TOL;
  };
  const nome = (p: Pt2): string => `${Math.round(p[0] * 1e8)},${Math.round(p[1] * 1e8)}`;
  const chave = (a: number, b: number): string => {
    const x = nome(P[a]!), y = nome(P[b]!);
    return x < y ? `${x}|${y}` : `${y}|${x}`;
  };
  const deAnel = new Set<string>();
  for (const anel of aneis) {
    anel.forEach((p, i) => {
      const x = nome(p), y = nome(anel[(i + 1) % anel.length]!);
      deAnel.add(x < y ? `${x}|${y}` : `${y}|${x}`);
    });
  }
  let tris: Tri[] = [];
  for (let t = 0; t + 2 < plana.indices.length; t += 3) {
    const tri: Tri = [plana.indices[t]!, plana.indices[t + 1]!, plana.indices[t + 2]!];
    if (!semArea(tri)) tris.push(tri);
  }
  for (let volta = 0; volta < 40; volta++) {
    const usos = new Map<string, number>();
    for (const t of tris) for (let k = 0; k < 3; k++) usos.set(chave(t[k]!, t[(k + 1) % 3]!), (usos.get(chave(t[k]!, t[(k + 1) % 3]!)) ?? 0) + 1);
    let mudou = false;
    const nova: Tri[] = [];
    for (const t of tris) {
      let dividido = false;
      for (let k = 0; k < 3 && !dividido; k++) {
        const i = t[k]!, j = t[(k + 1) % 3]!, o = t[(k + 2) % 3]!;
        const c = chave(i, j);
        if (usos.get(c) !== 1 || deAnel.has(c)) continue;
        const p = noMeio(i, j);
        if (p < 0 || p === o) continue;
        for (const filho of [[i, p, o], [p, j, o]] as Tri[]) if (!semArea(filho)) nova.push(filho);
        dividido = mudou = true;
      }
      if (!dividido) nova.push(t);
    }
    tris = nova;
    if (!mudou) break;
  }
  const base = m.positions.length / 3;
  for (const [u, v] of P) {
    m.positions.push(...levar(u, v));
    m.normals.push(...normal);
  }
  for (const [a, b, c] of tris) adicionarTriangulo(m, base + a, base + b, base + c);
}
