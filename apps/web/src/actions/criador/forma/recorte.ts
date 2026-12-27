/**
 * Recortes que seguem a superfície do corpo: o contorno (numa vista do móvel ou traçado numa foto) é projetado na
 * casca, a malha é refinada até ele, e a região vira vão, peça (vidro, lente, refletor) ou friso.
 */

import { ActionError } from '@hestia/action-api';
import { escalar, menos, soma, unitario, vezes, type V2, type V3 } from './linear.ts';
import { cruzamentos, normaisDosVertices, refinar, type Triangulos } from './malha3d.ts';

/** Projeção usada pelo recorte: ponto 3D → 2D da vista, raio de volta e direção até quem olha. */
export interface Projecao {
  projetar(p: V3): V2 | null;
  raio(q: V2): { origem: V3; direcao: V3 };
  paraOlho(p: V3): V3;
  /** Tamanho de 1 unidade 2D em mm, perto da região. */
  mmPorUnidade: number;
}

/** Projeção paralela ao eixo, olhando do lado `+` ou `-`. Coordenadas 2D: x→[y,z], y→[x,z], z→[x,y]. */
export function projecaoDoEixo(eixo: 'x' | 'y' | 'z', lado: 1 | -1): Projecao {
  const [a, b, f] = eixo === 'x' ? [1, 2, 0] : eixo === 'y' ? [0, 2, 1] : [0, 1, 2];
  const olho: V3 = [0, 0, 0];
  olho[f!] = lado;
  return {
    projetar: (p) => [p[a!]!, p[b!]!],
    raio(q) {
      const origem: V3 = [0, 0, 0];
      origem[a!] = q[0];
      origem[b!] = q[1];
      origem[f!] = lado * 1e6;
      return { origem, direcao: vezes(olho, -1) };
    },
    paraOlho: () => olho,
    mmPorUnidade: 1,
  };
}

export function dentro(q: V2, poligono: readonly V2[]): boolean {
  let d = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const [a, b] = [poligono[i]!, poligono[j]!];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) d = !d;
  }
  return d;
}

function maisPertoNaBorda(q: V2, poligono: readonly V2[]): V2 {
  let melhor: V2 = poligono[0]!;
  let dist = Infinity;
  for (let i = 0; i < poligono.length; i++) {
    const [a, b] = [poligono[i]!, poligono[(i + 1) % poligono.length]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const c: V2 = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(q[0] - c[0], q[1] - c[1]);
    if (d < dist) [dist, melhor] = [d, c];
  }
  return melhor;
}

/** A face está na região: centro dentro do contorno, virada para quem olha e sem nada na frente. */
function naRegiao(m: Triangulos, base: Triangulos, f: readonly number[], poligono: readonly V2[], pr: Projecao): boolean {
  const c = vezes(soma(soma(m.p[f[0]!]!, m.p[f[1]!]!), m.p[f[2]!]!), 1 / 3);
  const q = pr.projetar(c);
  if (!q || !dentro(q, poligono)) return false;
  const n = unitario([0, 1, 2].map((d) => {
    const [a, b] = [menos(m.p[f[1]!]!, m.p[f[0]!]!), menos(m.p[f[2]!]!, m.p[f[0]!]!)];
    return a[(d + 1) % 3]! * b[(d + 2) % 3]! - a[(d + 2) % 3]! * b[(d + 1) % 3]!;
  }) as V3);
  const olho = pr.paraOlho(c);
  if (escalar(n, olho) < 0.08) return false;
  return cruzamentos(base, soma(c, vezes(olho, 2)), olho).every((h) => h.t > 1e5);
}

/** Divide a malha até a borda do contorno e encosta nela os vértices da fronteira. Depois, `faces` diz quem está dentro. */
export function preparar(m: Triangulos, base: Triangulos, poligono: readonly V2[], pr: Projecao): void {
  if (poligono.length < 3) throw new ActionError('invalid_params', 'o contorno do recorte precisa de ao menos 3 pontos');
  const us = poligono.map((q) => q[0]);
  const vs = poligono.map((q) => q[1]);
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const h = Math.max(9, Math.min(45, (Math.max(u1 - u0, v1 - v0) * pr.mmPorUnidade) / 28));
  const folga = (h * 1.2) / pr.mmPorUnidade;
  // Só o que cruza a borda (ou está perto dela) é dividido.
  refinar(
    m,
    (f) => {
      const q = f.map((i) => pr.projetar(m.p[i]!));
      if (q.some((x) => !x)) return false;
      const p = q as V2[];
      if (Math.max(...p.map((x) => x[0])) < u0 - folga || Math.min(...p.map((x) => x[0])) > u1 + folga) return false;
      if (Math.max(...p.map((x) => x[1])) < v0 - folga || Math.min(...p.map((x) => x[1])) > v1 + folga) return false;
      const meio: V2 = [(p[0]![0] + p[1]![0] + p[2]![0]) / 3, (p[0]![1] + p[1]![1] + p[2]![1]) / 3];
      const d = dentro(meio, poligono);
      return p.some((x) => dentro(x, poligono) !== d) || poligono.some((c) => p.some((x) => Math.hypot(x[0] - c[0], x[1] - c[1]) < folga * 2));
    },
    h,
  );
  const escolhidas = faces(m, base, poligono, pr);
  const deDentro = new Set<number>();
  const deFora = new Set<number>();
  m.t.forEach((f, i) => f.forEach((v) => (escolhidas.has(i) ? deDentro : deFora).add(v)));
  for (const v of deDentro) {
    if (!deFora.has(v)) continue;
    const q = pr.projetar(m.p[v]!);
    if (!q) continue;
    const alvo = maisPertoNaBorda(q, poligono);
    if (Math.hypot(alvo[0] - q[0], alvo[1] - q[1]) * pr.mmPorUnidade > h) continue;
    const r = pr.raio(alvo);
    const onde = m.p[v]!;
    const hit = cruzamentos(base, r.origem, r.direcao).sort((a, b) => Math.hypot(...menos(a.ponto, onde)) - Math.hypot(...menos(b.ponto, onde)))[0];
    if (hit && Math.hypot(...menos(hit.ponto, onde)) < h * 3) m.p[v] = hit.ponto;
  }
}

/** Faces dentro do contorno, do lado que a projeção vê. */
export function faces(m: Triangulos, base: Triangulos, poligono: readonly V2[], pr: Projecao): Set<number> {
  const escolhidas = new Set<number>();
  m.t.forEach((f, i) => {
    if (naRegiao(m, base, f, poligono, pr)) escolhidas.add(i);
  });
  return escolhidas;
}

/** As faces dadas mais as que encostam nelas: a aba que fica presa dentro da parede do corpo. */
export function comAba(m: Triangulos, escolhidas: ReadonlySet<number>): Set<number> {
  const vertices = new Set<number>();
  for (const i of escolhidas) for (const v of m.t[i]!) vertices.add(v);
  return new Set(m.t.flatMap((f, i) => (f.some((v) => vertices.has(v)) ? [i] : [])));
}

/** Pontos do contorno assentados na superfície e afastados `saliencia` mm pela normal. */
export function sobreSuperficie(base: Triangulos, linha: readonly V2[], pr: Projecao, saliencia: number): V3[] {
  return linha.flatMap((q) => {
    const r = pr.raio(q);
    const hit = cruzamentos(base, r.origem, r.direcao)[0];
    return hit ? [soma(hit.ponto, vezes(hit.normal, saliencia))] : [];
  });
}

/** Casca fechada: as faces dadas, a cópia `espessura` mm para dentro e a borda ligando as duas. */
export function casca(m: Triangulos, faces: ReadonlySet<number>, saliencia: number, espessura: number, normais = normaisDosVertices(m)): Triangulos {
  const fora = new Map<number, number>();
  const dentro_ = new Map<number, number>();
  const p: V3[] = [];
  const em = (mapa: Map<number, number>, v: number, d: number): number => {
    let i = mapa.get(v);
    if (i === undefined) mapa.set(v, (i = p.push(soma(m.p[v]!, vezes(normais[v]!, d))) - 1));
    return i;
  };
  const t: Triangulos['t'] = [];
  const arestas = new Map<string, [number, number] | null>();
  for (const i of faces) {
    const f = m.t[i]!;
    t.push(f.map((v) => em(fora, v, saliencia)) as [number, number, number]);
    t.push([...f].reverse().map((v) => em(dentro_, v, saliencia - espessura)) as [number, number, number]);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [f[k]!, f[(k + 1) % 3]!];
      const chave = a < b ? `${a}-${b}` : `${b}-${a}`;
      arestas.set(chave, arestas.has(chave) ? null : [a, b]);
    }
  }
  for (const e of arestas.values()) {
    if (!e) continue;
    const [a, b] = e;
    const [af, bf, ad, bd] = [fora.get(a)!, fora.get(b)!, dentro_.get(a)!, dentro_.get(b)!];
    t.push([bf, af, ad], [bf, ad, bd]);
  }
  return { p, t };
}
