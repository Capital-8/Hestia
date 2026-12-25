/* Subtração de sólidos, etapa 2: divide uma face em triângulos que respeitam os pontos e segmentos marcados. */
import { TOL, chave, cross, dot, lerp, norma, sub } from './solidoBase.ts';
import type { Face, Pontos, V3 } from './solidoBase.ts';
import type { Marcas } from './solidoPares.ts';

/** Flecha (m) dada às arestas da face só para as contas no plano. */
const BOJO = 1e-10;

type T3 = [number, number, number];
type P2 = [number, number];

/** Distância com sinal de `c` à reta orientada `a→b` (positiva à esquerda). */
function lado(a: P2, b: P2, c: P2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.sqrt(dx * dx + dy * dy);
  return l > 0 ? (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / l : 0;
}

const area2 = (a: P2, b: P2, c: P2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function qualidade(a: P2, b: P2, c: P2): number {
  const q = (x: P2, y: P2): number => (x[0] - y[0]) * (x[0] - y[0]) + (x[1] - y[1]) * (x[1] - y[1]);
  const m = Math.max(q(a, b), q(b, c), q(c, a));
  return m > 0 ? area2(a, b, c) / m : 0;
}

/** Triângulo que contém a aresta orientada `a→b`: `[índice, vértice oposto]`, ou `null`. */
function vizinho(tris: T3[], a: number, b: number): [number, number] | null {
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i]!;
    for (let k = 0; k < 3; k++) if (t[k] === a && t[(k + 1) % 3] === b) return [i, t[(k + 2) % 3]!];
  }
  return null;
}

/** Divide a aresta `a→b` no ponto `p`, nos triângulos dos dois lados. */
function dividir(tris: T3[], a: number, b: number, p: number): void {
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const v = vizinho(tris, x, y);
    if (!v) continue;
    const [i, o] = v;
    tris[i] = [x, p, o];
    tris.push([p, y, o]);
  }
}

/** Cruzamento pelo sinal exato das áreas: é o que mantém a triangulação coerente mesmo com lascas. */
function atravessa(xy: P2[], a: number, b: number, c: number, d: number): boolean {
  if (a === c || a === d || b === c || b === d) return false;
  const s1 = area2(xy[a]!, xy[b]!, xy[c]!), s2 = area2(xy[a]!, xy[b]!, xy[d]!);
  const s3 = area2(xy[c]!, xy[d]!, xy[a]!), s4 = area2(xy[c]!, xy[d]!, xy[b]!);
  return ((s1 > 0 && s2 < 0) || (s1 < 0 && s2 > 0)) && ((s3 > 0 && s4 < 0) || (s3 < 0 && s4 > 0));
}

/** A aresta `a→b` pode ser dividida em `p` sem virar nenhum triângulo? */
function divisivel(tris: T3[], xy: P2[], a: number, b: number, p: number): boolean {
  return [[a, b], [b, a]].every(([x, y]) => {
    const v = vizinho(tris, x!, y!);
    return !v || (area2(xy[x!]!, xy[p]!, xy[v[1]]!) > 0 && area2(xy[p]!, xy[y!]!, xy[v[1]]!) > 0);
  });
}

function inserir(tris: T3[], xy: P2[], p: number): void {
  let melhor = -1, folga = -Infinity, aresta = 0;
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i]!;
    let menor = Infinity, qual = 0;
    for (let k = 0; k < 3; k++) {
      const d = lado(xy[t[k]!]!, xy[t[(k + 1) % 3]!]!, xy[p]!);
      if (d < menor) { menor = d; qual = k; }
    }
    if (menor > folga) { folga = menor; melhor = i; aresta = qual; }
  }
  if (melhor < 0) return;
  const t = tris[melhor]!;
  const a = t[aresta]!, b = t[(aresta + 1) % 3]!;
  if (folga <= TOL && (folga <= 0 || divisivel(tris, xy, a, b, p))) {
    dividir(tris, a, b, p);
    return;
  }
  tris[melhor] = [t[0], t[1], p];
  tris.push([t[1], t[2], p], [t[2], t[0], p]);
}

function cruzam(xy: P2[], a: number, b: number, c: number, d: number): boolean {
  if (a === c || a === d || b === c || b === d) return false;
  const s1 = lado(xy[a]!, xy[b]!, xy[c]!), s2 = lado(xy[a]!, xy[b]!, xy[d]!);
  const s3 = lado(xy[c]!, xy[d]!, xy[a]!), s4 = lado(xy[c]!, xy[d]!, xy[b]!);
  return ((s1 > TOL && s2 < -TOL) || (s1 < -TOL && s2 > TOL)) && ((s3 > TOL && s4 < -TOL) || (s3 < -TOL && s4 > TOL));
}

/** Troca a diagonal `a–b` por `c–d` se o quadrilátero for estritamente convexo. */
function trocar(tris: T3[], xy: P2[], a: number, b: number): [number, number] | null {
  const e = vizinho(tris, a, b), d = vizinho(tris, b, a);
  if (!e || !d) return null;
  const c = e[1], o = d[1];
  if (!(area2(xy[c]!, xy[a]!, xy[o]!) > 0 && area2(xy[o]!, xy[b]!, xy[c]!) > 0)) return null;
  tris[e[0]] = [c, a, o];
  tris[d[0]] = [o, b, c];
  return [c, o];
}

/** Faz do segmento `a–b` uma aresta, trocando as diagonais que o atravessam. */
function impor(tris: T3[], xy: P2[], a: number, b: number, fixas: Set<number>): void {
  if (vizinho(tris, a, b) || vizinho(tris, b, a)) return;
  const fila: [number, number][] = [];
  for (const t of tris) {
    for (let k = 0; k < 3; k++) {
      const u = t[k]!, w = t[(k + 1) % 3]!;
      if (u < w && !fixas.has(chave(u, w)) && atravessa(xy, a, b, u, w)) fila.push([u, w]);
    }
  }
  let limite = 8 * (fila.length + 1) * (fila.length + 1);
  for (let i = 0; i < fila.length && limite > 0; i++, limite--) {
    const [u, w] = fila[i]!;
    const nova = trocar(tris, xy, u, w);
    if (!nova) fila.push([u, w]);
    else if (atravessa(xy, a, b, nova[0], nova[1])) fila.push(nova);
  }
}

/** Melhora a forma dos triângulos sem tocar nos segmentos fixos. */
function alisar(tris: T3[], xy: P2[], fixas: Set<number>): void {
  for (let volta = 0; volta < 8; volta++) {
    let mudou = false;
    for (let i = 0; i < tris.length; i++) {
      for (let k = 0; k < 3; k++) {
        const t = tris[i]!;
        const a = t[k]!, b = t[(k + 1) % 3]!, c = t[(k + 2) % 3]!;
        if (fixas.has(chave(a, b))) continue;
        const v = vizinho(tris, b, a);
        if (!v) continue;
        const o = v[1];
        const antes = Math.min(qualidade(xy[a]!, xy[b]!, xy[c]!), qualidade(xy[b]!, xy[a]!, xy[o]!));
        const depois = Math.min(qualidade(xy[c]!, xy[a]!, xy[o]!), qualidade(xy[o]!, xy[b]!, xy[c]!));
        if (depois > antes * 1.001 + 1e-12 && trocar(tris, xy, a, b)) mudou = true;
      }
    }
    if (!mudou) return;
  }
}

export interface Retalho {
  tris: T3[];
  /** Segmentos de encontro já quebrados nos pontos intermediários. */
  cortes: [number, number][];
}

export function retalhar(faces: Face[], i: number, m: Marcas, pontos: Pontos): Retalho {
  const f = faces[i]!;
  const bordas = [0, 1, 2].map((k) => m.arestas.get(chave(f.v[k]!, f.v[(k + 1) % 3]!)) ?? []);
  if (!m.dentro[i]!.length && !m.segmentos[i]!.length && bordas.every((b) => !b.length)) return { tris: [[...f.v]], cortes: [] };

  const origem = pontos.p[f.v[0]]!;
  const e = sub(pontos.p[f.v[1]]!, origem);
  const le = norma(e);
  const u: V3 = [e[0] / le, e[1] / le, e[2] / le];
  const w = cross(f.n, u);
  const ids: number[] = [];
  const xy: P2[] = [];
  const local = new Map<number, number>();
  const usar = (id: number): number => {
    let l = local.get(id);
    if (l === undefined) {
      l = ids.length;
      const d = sub(pontos.p[id]!, origem);
      ids.push(id);
      xy.push([dot(d, u), dot(d, w)]);
      local.set(id, l);
    }
    return l;
  };
  for (const v of f.v) usar(v);
  const tris: T3[] = [[0, 1, 2]];

  for (let k = 0; k < 3; k++) {
    const a = pontos.p[f.v[k]!]!, d = sub(pontos.p[f.v[(k + 1) % 3]!]!, a);
    const ordem = bordas[k]!
      .filter((id) => !f.v.includes(id))
      .map((id) => ({ id, t: dot(sub(pontos.p[id]!, a), d) }))
      .sort((p, q) => p.t - q.t || p.id - q.id);
    // No plano 2D o ponto vai para a aresta, um fio para fora: o contorno fica estritamente convexo.
    const pa = xy[k]!, pb = xy[(k + 1) % 3]!;
    const ex = pb[0] - pa[0], ey = pb[1] - pa[1];
    const comp = Math.sqrt(ex * ex + ey * ey);
    let antes = k;
    for (const { id, t } of ordem) {
      // Num canto muito agudo o mesmo ponto pode cair em duas arestas: cada uma recebe a sua cópia.
      const l = local.has(id) ? ids.push(id) - 1 : usar(id);
      const s = t / (comp * comp);
      const fio = BOJO * 4 * s * (1 - s) / comp;
      xy[l] = [pa[0] + ex * s + ey * fio, pa[1] + ey * s - ex * fio];
      dividir(tris, antes, (k + 1) % 3, l);
      antes = l;
    }
  }

  const interiores: number[] = [];
  const incluir = (id: number): number => {
    const havia = local.has(id);
    const l = usar(id);
    if (!havia) interiores.push(l);
    return l;
  };
  for (const id of m.dentro[i]!) incluir(id);
  const segs: [number, number][] = m.segmentos[i]!.map(([a, b]) => [incluir(a), incluir(b)]);

  // Segmentos que se atravessam ganham um ponto no cruzamento.
  for (let s = 0; s < segs.length; s++) {
    for (let r = s + 1; r < segs.length; r++) {
      const [a, b] = segs[s]!, [c, d] = segs[r]!;
      if (!cruzam(xy, a, b, c, d)) continue;
      const sc = lado(xy[a]!, xy[b]!, xy[c]!), sd = lado(xy[a]!, xy[b]!, xy[d]!);
      const novo = incluir(pontos.id(lerp(pontos.p[ids[c]!]!, pontos.p[ids[d]!]!, sc / (sc - sd))));
      if (novo === a || novo === b || novo === c || novo === d) continue;
      segs[s] = [a, novo];
      segs[r] = [c, novo];
      segs.push([novo, b], [novo, d]);
    }
  }
  for (const l of interiores) inserir(tris, xy, l);

  const fixas = new Set<number>();
  const cortes: [number, number][] = [];
  const pedacos: [number, number][] = [];
  for (const [a, b] of segs) {
    const pa = xy[a]!, pb = xy[b]!;
    const dx = pb[0] - pa[0], dy = pb[1] - pa[1];
    const q = dx * dx + dy * dy;
    const meio: { l: number; t: number }[] = [];
    for (let l = 0; l < ids.length; l++) {
      if (l === a || l === b) continue;
      const t = ((xy[l]![0] - pa[0]) * dx + (xy[l]![1] - pa[1]) * dy) / q;
      if (t > 0 && t < 1 && Math.abs(lado(pa, pb, xy[l]!)) <= 2 * TOL) meio.push({ l, t });
    }
    meio.sort((x, y) => x.t - y.t || x.l - y.l);
    let antes = a;
    for (const { l } of meio) { pedacos.push([antes, l]); antes = l; }
    pedacos.push([antes, b]);
  }
  for (const [a, b] of pedacos) {
    impor(tris, xy, a, b, fixas);
    fixas.add(chave(a, b));
    cortes.push([ids[a]!, ids[b]!]);
  }
  alisar(tris, xy, fixas);
  const saida = tris.map((t): T3 => [ids[t[0]]!, ids[t[1]]!, ids[t[2]]!]);
  return { tris: saida.filter(([a, b, c]) => a !== b && b !== c && c !== a), cortes };
}
