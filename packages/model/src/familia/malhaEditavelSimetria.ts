import { chaveAresta, clonarMalha, moverVertices, numeroDeVertices, posicao, type MalhaControle, type SelecaoMalha, type Vec3 } from './malhaEditavel.ts';

/* Simetria */

export type EixoSimetria = 'x' | 'y' | 'z';
const INDICE: Record<EixoSimetria, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

/** Posição do plano de simetria: o meio da caixa que envolve os vértices no eixo. */
export function planoDeSimetria(m: MalhaControle, eixo: EixoSimetria): number {
  const k = INDICE[eixo];
  let min = Infinity;
  let max = -Infinity;
  for (let i = k; i < m.vertices.length; i += 3) {
    min = Math.min(min, m.vertices[i]!);
    max = Math.max(max, m.vertices[i]!);
  }
  return (min + max) / 2;
}

/** Vértice → vértice espelhado (ele mesmo se está no plano). Vértices sem par ficam de fora. */
export function paresDeSimetria(m: MalhaControle, eixo: EixoSimetria): Map<number, number> {
  const k = INDICE[eixo];
  const c = planoDeSimetria(m, eixo);
  const q = 1e-5;
  const chave = (p: Vec3): string => `${Math.round(p[0] / q)}|${Math.round(p[1] / q)}|${Math.round(p[2] / q)}`;
  const porPos = new Map<string, number>();
  const n = numeroDeVertices(m);
  for (let i = 0; i < n; i++) porPos.set(chave(posicao(m, i)), i);
  const pares = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const p = posicao(m, i);
    const e: Vec3 = [p[0], p[1], p[2]];
    e[k] = 2 * c - p[k];
    const j = porPos.get(chave(e));
    if (j !== undefined) pares.set(i, j);
  }
  return pares;
}

/** Move os vértices e, com simetria, os espelhados (no plano, só componentes dentro do plano). */
export function moverComSimetria(m: MalhaControle, vertices: readonly number[], delta: Vec3, eixo: EixoSimetria | null): MalhaControle {
  if (eixo === null) return moverVertices(m, vertices, delta);
  const k = INDICE[eixo];
  const pares = paresDeSimetria(m, eixo);
  const proprios = new Set(vertices);
  const novo = clonarMalha(m);
  const somar = (v: number, d: Vec3): void => {
    for (let c = 0; c < 3; c++) novo.vertices[v * 3 + c] = (novo.vertices[v * 3 + c] ?? 0) + d[c]!;
  };
  const espelhado: Vec3 = [delta[0], delta[1], delta[2]];
  espelhado[k] = -delta[k];
  const noPlano: Vec3 = [delta[0], delta[1], delta[2]];
  noPlano[k] = 0;
  for (const v of proprios) {
    const par = pares.get(v);
    somar(v, par === v ? noPlano : delta);
  }
  for (const v of proprios) {
    const par = pares.get(v);
    if (par === undefined || par === v || proprios.has(par)) continue;
    somar(par, espelhado);
  }
  return novo;
}

/** Seleção ampliada com os elementos espelhados (vértices, arestas ou faces). */
export function selecaoComSimetria(m: MalhaControle, sel: SelecaoMalha, eixo: EixoSimetria | null): SelecaoMalha {
  if (eixo === null) return sel;
  const pares = paresDeSimetria(m, eixo);
  const ids = new Set(sel.ids);
  if (sel.modo === 'vertice') {
    for (const id of sel.ids) {
      const p = pares.get(Number(id));
      if (p !== undefined) ids.add(String(p));
    }
  } else if (sel.modo === 'aresta') {
    for (const id of sel.ids) {
      const [a, b] = id.split('-').map(Number) as [number, number];
      const pa = pares.get(a);
      const pb = pares.get(b);
      if (pa !== undefined && pb !== undefined && pa !== pb) ids.add(chaveAresta(pa, pb));
    }
  } else {
    const porConjunto = new Map<string, number>();
    m.faces.forEach((f, i) => porConjunto.set([...f].sort((x, y) => x - y).join(','), i));
    for (const id of sel.ids) {
      const f = m.faces[Number(id)];
      if (f === undefined) continue;
      const espelho = f.map((v) => pares.get(v));
      if (espelho.some((x) => x === undefined)) continue;
      const alvo = porConjunto.get((espelho as number[]).sort((x, y) => x - y).join(','));
      if (alvo !== undefined) ids.add(String(alvo));
    }
  }
  return { modo: sel.modo, ids: [...ids] };
}
