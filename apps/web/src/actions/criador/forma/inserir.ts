/**
 * Insere o contorno projetado NA malha: os vértices dele viram vértices e cada aresta cruzada é partida no ponto exato
 * do cruzamento, até o contorno ser uma fileira de arestas. A borda do recorte sai na linha pedida, sem dentes, e a
 * superfície não muda (os pontos novos ficam sobre as faces que já existiam).
 */

import { escalar, menos, soma, unitario, vezes, type V2, type V3 } from './linear.ts';
import { cruzamentos, normalDaFace, type Triangulos } from './malha3d.ts';
import { RASANTE, semNadaNaFrente, type Projecao } from './recorte.ts';

/** Folga (mm): vértice a menos disto da linha conta como estando nela. */
const EPS = 0.6;

const chave = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

class Malha {
  private readonly arestas = new Map<string, Set<number>>();
  constructor(
    readonly m: Triangulos,
    /** Faces que a projeção vê: só elas são cortadas (as vizinhas acompanham a aresta partida). */
    readonly vista: boolean[],
  ) {
    m.t.forEach((_, i) => this.ligar(i));
  }
  private ligar(i: number): void {
    const f = this.m.t[i]!;
    for (let k = 0; k < 3; k++) {
      const c = chave(f[k]!, f[(k + 1) % 3]!);
      let s = this.arestas.get(c);
      if (!s) this.arestas.set(c, (s = new Set()));
      s.add(i);
    }
  }
  private desligar(i: number): void {
    const f = this.m.t[i]!;
    for (let k = 0; k < 3; k++) this.arestas.get(chave(f[k]!, f[(k + 1) % 3]!))?.delete(i);
  }
  private trocar(i: number, f: [number, number, number]): void {
    this.desligar(i);
    this.m.t[i] = f;
    this.ligar(i);
  }
  private nova(f: [number, number, number], vista: boolean): void {
    this.vista.push(vista);
    this.ligar(this.m.t.push(f) - 1);
  }
  /** Parte a aresta (a, b) no ponto novo `v`, em todas as faces que a usam. */
  partirAresta(a: number, b: number, v: number): void {
    for (const i of [...(this.arestas.get(chave(a, b)) ?? [])]) {
      const f = this.m.t[i]!;
      const k = [0, 1, 2].find((j) => chave(f[j]!, f[(j + 1) % 3]!) === chave(a, b))!;
      const [x, y, z] = [f[k]!, f[(k + 1) % 3]!, f[(k + 2) % 3]!];
      this.trocar(i, [x, v, z]);
      this.nova([v, y, z], this.vista[i]!);
    }
  }
  partirFace(i: number, v: number): void {
    const [a, b, c] = this.m.t[i]!;
    this.trocar(i, [a, b, v]);
    this.nova([b, c, v], this.vista[i]!);
    this.nova([c, a, v], this.vista[i]!);
  }
}

/** Menos pontos sem afastar a linha mais que `tol` (nas unidades da projeção). */
export function simplificar(p: readonly V2[], tol: number): V2[] {
  if (p.length <= 3) return [...p];
  const longe = (a: V2, b: V2, q: V2): number => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
  };
  const fechado = [...p, p[0]!];
  const meio = p.reduce((m, q, i) => (Math.hypot(q[0] - p[0]![0], q[1] - p[0]![1]) > Math.hypot(p[m]![0] - p[0]![0], p[m]![1] - p[0]![1]) ? i : m), 0);
  const manter = new Set([0, meio, p.length]);
  const pilha: [number, number][] = [[0, meio], [meio, p.length]];
  while (pilha.length) {
    const [i, j] = pilha.pop()!;
    let pior = tol;
    let onde = -1;
    for (let k = i + 1; k < j; k++) {
      const d = longe(fechado[i]!, fechado[j]!, fechado[k]!);
      if (d > pior) [pior, onde] = [d, k];
    }
    if (onde < 0) continue;
    manter.add(onde);
    pilha.push([i, onde], [onde, j]);
  }
  return [...manter].sort((a, b) => a - b).filter((i) => i < p.length).map((i) => p[i]!);
}

export function inserirContorno(m: Triangulos, contorno: readonly V2[], pr: Projecao, sob: (q: V2) => Triangulos): void {
  const tol = EPS / pr.mmPorUnidade;
  // Só a face que a caixa do contorno alcança pode ser cortada: as outras nem precisam do teste de visibilidade,
  // que lança um raio por face e era o que mais custava.
  const P = m.p.map((p) => pr.projetar(p));
  let [u0, v0, u1, v1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [u, v] of contorno) [u0, v0, u1, v1] = [Math.min(u0, u - tol), Math.min(v0, v - tol), Math.max(u1, u + tol), Math.max(v1, v + tol)];
  const olhando = m.t.map((f) => {
    const [a, b, d] = [P[f[0]], P[f[1]], P[f[2]]];
    if (a && b && d && (Math.min(a[0], b[0], d[0]) > u1 || Math.max(a[0], b[0], d[0]) < u0 || Math.min(a[1], b[1], d[1]) > v1 || Math.max(a[1], b[1], d[1]) < v0)) return false;
    if (escalar(unitario(normalDaFace(m, f)), pr.paraOlho(m.p[f[0]!]!)) < RASANTE) return false;
    // Escondida atrás de outra parte do corpo não se corta.
    const c = vezes(soma(soma(m.p[f[0]]!, m.p[f[1]]!), m.p[f[2]]!), 1 / 3);
    const q = pr.projetar(c);
    if (!q) return false;
    return semNadaNaFrente(sob(q), c, pr.paraOlho(c));
  });
  const malha = new Malha(m, olhando);
  const ponto = (p: V3): number => {
    P.push(pr.projetar(p));
    return m.p.push(p) - 1;
  };
  const linha = simplificar(contorno, tol);

  // 1. Cada vértice do contorno vira vértice da malha.
  for (const q of linha) {
    const r = pr.raio(q);
    let melhor: { i: number; t: number; ponto: V3 } | null = null;
    for (let i = 0; i < m.t.length; i++) {
      if (!malha.vista[i]) continue;
      const f = m.t[i]!;
      const c = f.map((v) => P[v]);
      if (c.some((x) => !x)) continue;
      const k = c as V2[];
      if (q[0] < Math.min(k[0]![0], k[1]![0], k[2]![0]) - tol || q[0] > Math.max(k[0]![0], k[1]![0], k[2]![0]) + tol) continue;
      if (q[1] < Math.min(k[0]![1], k[1]![1], k[2]![1]) - tol || q[1] > Math.max(k[0]![1], k[1]![1], k[2]![1]) + tol) continue;
      const h = cruzamentos({ p: m.p, t: [f] }, r.origem, r.direcao)[0];
      if (h && (!melhor || h.t < melhor.t)) melhor = { i, t: h.t, ponto: h.ponto };
    }
    if (!melhor) continue;
    const f = m.t[melhor.i]!;
    const alvo = melhor.ponto;
    const perto = f.find((v) => Math.hypot(...menos(m.p[v]!, alvo)) < EPS);
    if (perto !== undefined) continue;
    const aresta = [0, 1, 2].find((k) => {
      const [a, b] = [m.p[f[k]!]!, m.p[f[(k + 1) % 3]!]!];
      const ab = menos(b, a);
      const t = Math.max(0, Math.min(1, escalar(menos(alvo, a), ab) / (escalar(ab, ab) || 1)));
      return Math.hypot(...menos(alvo, soma(a, vezes(ab, t)))) < EPS;
    });
    const v = ponto(alvo);
    if (aresta === undefined) malha.partirFace(melhor.i, v);
    else malha.partirAresta(f[aresta]!, f[(aresta + 1) % 3]!, v);
  }

  // 2. Parte as arestas que cruzam cada trecho do contorno.
  for (let s = 0; s < linha.length; s++) {
    const [a, b] = [linha[s]!, linha[(s + 1) % linha.length]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const lado = (q: V2): number => (dx * (q[1] - a[1]) - dy * (q[0] - a[0])) / len;
    const ao = (q: V2): number => (dx * (q[0] - a[0]) + dy * (q[1] - a[1])) / len;
    const vistas = new Set<string>();
    const cruzar: [number, number][] = [];
    for (let i = 0; i < m.t.length; i++) {
      if (!malha.vista[i]) continue;
      const f = m.t[i]!;
      for (let k = 0; k < 3; k++) {
        const [x, y] = [f[k]!, f[(k + 1) % 3]!];
        const [px, py] = [P[x], P[y]];
        if (!px || !py || vistas.has(chave(x, y))) continue;
        vistas.add(chave(x, y));
        const [lx, ly] = [lado(px), lado(py)];
        if ((lx > tol && ly < -tol) || (lx < -tol && ly > tol)) {
          const onde = ao(px) + ((ao(py) - ao(px)) * lx) / (lx - ly);
          if (onde > -tol && onde < len + tol) cruzar.push([x, y]);
        }
      }
    }
    for (const [x, y] of cruzar) {
      // Na perspectiva o meio em 3D não é o meio na tela: acha o ponto por bisseção.
      const inicio = lado(P[x]!) > 0;
      let [t0, t1] = [0, 1];
      for (let n = 0; n < 30; n++) {
        const t = (t0 + t1) / 2;
        const q = pr.projetar(soma(m.p[x]!, vezes(menos(m.p[y]!, m.p[x]!), t)));
        if (q && lado(q) > 0 === inicio) t0 = t;
        else t1 = t;
      }
      malha.partirAresta(x, y, ponto(soma(m.p[x]!, vezes(menos(m.p[y]!, m.p[x]!), (t0 + t1) / 2))));
    }
  }
}
