/** Triângulos em mm: normais, raio contra a superfície e normais com quinas. */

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
        soma0 = soma(soma0, normalDaFace(m, m.t[i]!));
        for (const j of lista) {
          // Lasca sem área (sobra de corte) não tem direção: entra no grupo do vizinho.
          const semDirecao = Math.hypot(...faces[i]!) < 0.5 || Math.hypot(...faces[j]!) < 0.5;
          if (grupo.has(j) || (!semDirecao && escalar(faces[i]!, faces[j]!) < limite)) continue;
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
