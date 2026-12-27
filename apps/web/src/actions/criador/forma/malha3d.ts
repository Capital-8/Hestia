/** Triângulos em mm: normais, subdivisão conforme, raio contra a superfície e normais com quinas. */

import { escalar, menos, soma, unitario, vetorial, vezes, type V3 } from './linear.ts';

export interface Triangulos {
  p: V3[];
  t: [number, number, number][];
}

export const normalDaFace = (m: Triangulos, f: readonly number[]): V3 => vetorial(menos(m.p[f[1]!]!, m.p[f[0]!]!), menos(m.p[f[2]!]!, m.p[f[0]!]!));

export function normaisDosVertices(m: Triangulos): V3[] {
  const n: V3[] = m.p.map(() => [0, 0, 0]);
  for (const f of m.t) {
    const nf = normalDaFace(m, f);
    for (const i of f) n[i] = soma(n[i]!, nf);
  }
  return n.map(unitario);
}

const chave = (a: number, b: number): number => (a < b ? a * 1e6 + b : b * 1e6 + a);
const d2 = (a: V3, b: V3): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/**
 * Divide ao meio a maior aresta dos triângulos escolhidos que passam de `h`, levando junto os vizinhos (sem vértice solto
 * no meio de aresta). Repete até não haver escolhido grande.
 */
export function refinar(m: Triangulos, escolher: (f: readonly number[]) => boolean, h: number, voltas = 12): void {
  for (let v = 0; v < voltas && m.t.length < 60_000; v++) {
    const maior = (f: readonly number[]): [number, number] => {
      const e: [number, number][] = [[f[0]!, f[1]!], [f[1]!, f[2]!], [f[2]!, f[0]!]];
      return e.reduce((x, y) => (d2(m.p[y[0]]!, m.p[y[1]]!) > d2(m.p[x[0]]!, m.p[x[1]]!) ? y : x));
    };
    const marcadas = new Set<number>();
    for (const f of m.t) {
      const [a, b] = maior(f);
      if (d2(m.p[a]!, m.p[b]!) > h * h && escolher(f)) marcadas.add(chave(a, b));
    }
    if (marcadas.size === 0) return;
    // Fecho: quem tem uma aresta marcada também divide a sua maior.
    for (let mudou = true; mudou; ) {
      mudou = false;
      for (const f of m.t) {
        if (![0, 1, 2].some((i) => marcadas.has(chave(f[i]!, f[(i + 1) % 3]!)))) continue;
        const [a, b] = maior(f);
        if (!marcadas.has(chave(a, b))) {
          marcadas.add(chave(a, b));
          mudou = true;
        }
      }
    }
    const meios = new Map<number, number>();
    const meio = (a: number, b: number): number => {
      const k = chave(a, b);
      let i = meios.get(k);
      if (i === undefined) meios.set(k, (i = m.p.push(vezes(soma(m.p[a]!, m.p[b]!), 0.5)) - 1));
      return i;
    };
    const novas: Triangulos['t'] = [];
    for (const f of m.t) {
      const [a, b] = maior(f);
      if (!marcadas.has(chave(a, b))) {
        novas.push(f);
        continue;
      }
      // Gira o triângulo para a maior aresta ser (x, y).
      const i = f.indexOf(a);
      const [x, y, z] = [f[i]!, f[(i + 1) % 3]!, f[(i + 2) % 3]!];
      const M = meio(x, y);
      if (marcadas.has(chave(x, z))) {
        const N = meio(x, z);
        novas.push([x, M, N], [M, z, N]);
      } else novas.push([x, M, z]);
      if (marcadas.has(chave(y, z))) {
        const N = meio(y, z);
        novas.push([M, y, N], [M, N, z]);
      } else novas.push([M, y, z]);
    }
    m.t = novas;
  }
}

/** Todos os cruzamentos do raio com a superfície (parâmetro, ponto e normal da face). */
export function cruzamentos(m: Triangulos, origem: V3, direcao: V3): { t: number; ponto: V3; normal: V3 }[] {
  const achados: { t: number; ponto: V3; normal: V3 }[] = [];
  for (const f of m.t) {
    const a = m.p[f[0]]!;
    const e1 = menos(m.p[f[1]]!, a);
    const e2 = menos(m.p[f[2]]!, a);
    const h = vetorial(direcao, e2);
    const det = escalar(e1, h);
    if (Math.abs(det) < 1e-9) continue;
    const s = menos(origem, a);
    const u = escalar(s, h) / det;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const q = vetorial(s, e1);
    const v = escalar(direcao, q) / det;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const t = escalar(e2, q) / det;
    if (t > 1e-6) achados.push({ t, ponto: soma(origem, vezes(direcao, t)), normal: unitario(vetorial(e1, e2)) });
  }
  return achados.sort((x, y) => x.t - y.t);
}

/** Malha com normais lisas, duplicando vértice onde as faces fazem quina maior que `graus`. */
export function comQuinas(m: Triangulos, graus = 38): { p: V3[]; n: V3[]; t: number[] } {
  const limite = Math.cos((graus * Math.PI) / 180);
  const faces = m.t.map((f) => unitario(normalDaFace(m, f)));
  const doVertice: number[][] = m.p.map(() => []);
  m.t.forEach((f, i) => f.forEach((v) => doVertice[v]!.push(i)));
  const p: V3[] = [];
  const n: V3[] = [];
  const t = new Array<number>(m.t.length * 3);
  doVertice.forEach((lista, v) => {
    // Grupos de faces ligadas por aresta deste vértice e quase no mesmo plano.
    const grupo = new Map<number, number>();
    for (const inicio of lista) {
      if (grupo.has(inicio)) continue;
      const id = p.push(m.p[v]!) - 1;
      let soma0: V3 = [0, 0, 0];
      const fila = [inicio];
      grupo.set(inicio, id);
      while (fila.length) {
        const i = fila.pop()!;
        soma0 = soma(soma0, unitario(normalDaFace(m, m.t[i]!)));
        for (const j of lista) {
          if (grupo.has(j) || escalar(faces[i]!, faces[j]!) < limite) continue;
          if (!m.t[i]!.some((x) => x !== v && m.t[j]!.includes(x))) continue;
          grupo.set(j, id);
          fila.push(j);
        }
      }
      n[id] = unitario(soma0);
    }
    for (const i of lista) t[i * 3 + m.t[i]!.indexOf(v)] = grupo.get(i)!;
  });
  return { p, n, t };
}
