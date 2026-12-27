/**
 * Malha de longe de uma espécie, derivada da de menor detalhe: numa planta pequena na tela, fica 1 de cada `PASSO` folhas
 * (cada uma ampliada para cobrir a mesma área) e só o terço maior das peças de casca (tronco e galhos principais).
 * Partes com poucas peças (copa de palmeira, vaso, terra) ficam inteiras.
 */
import type { GeometriaMalhaVegetacao, GrupoMalhaVegetacao } from './geradorBase.ts';

const PASSO = 4;
const PECAS_MINIMAS_FOLHA = 40;
const PECAS_MINIMAS_CASCA = 20;
const FOLHAGEM: ReadonlySet<string> = new Set(['folha', 'flor', 'fruto', 'capitel']);

/** Triângulos de um grupo separados em peças soltas (que não dividem vértice), na ordem em que aparecem. */
function pecasDoGrupo(g: GeometriaMalhaVegetacao, grupo: GrupoMalhaVegetacao): number[][] {
  const pai = new Int32Array(g.vertexCount);
  for (let i = 0; i < pai.length; i++) pai[i] = i;
  const raiz = (v: number): number => {
    while (pai[v] !== v) v = pai[v] = pai[pai[v]!]!;
    return v;
  };
  const fim = grupo.start + grupo.count;
  for (let i = grupo.start; i < fim; i += 3) {
    const a = raiz(g.indices[i]!);
    pai[raiz(g.indices[i + 1]!)] = a;
    pai[raiz(g.indices[i + 2]!)] = a;
  }
  const pecas = new Map<number, number[]>();
  for (let i = grupo.start; i < fim; i += 3) {
    const r = raiz(g.indices[i]!);
    let p = pecas.get(r);
    if (!p) pecas.set(r, (p = []));
    p.push(g.indices[i]!, g.indices[i + 1]!, g.indices[i + 2]!);
  }
  return [...pecas.values()];
}

function diagonal(g: GeometriaMalhaVegetacao, peca: readonly number[]): number {
  let soma = 0;
  for (let e = 0; e < 3; e++) {
    let min = Infinity;
    let max = -Infinity;
    for (const v of peca) {
      const x = g.positions[v * 3 + e]!;
      if (x < min) min = x;
      if (x > max) max = x;
    }
    soma += (max - min) ** 2;
  }
  return soma;
}

export function malhaDeLonge(g: GeometriaMalhaVegetacao): GeometriaMalhaVegetacao {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const windWeights: number[] = [];
  const indices: number[] = [];
  const groups: GrupoMalhaVegetacao[] = [];
  const temUv = g.uvs.length === g.vertexCount * 2;
  for (const grupo of g.groups) {
    let pecas = pecasDoGrupo(g, grupo);
    let ampliar = 1;
    if (FOLHAGEM.has(grupo.slot) && pecas.length >= PECAS_MINIMAS_FOLHA) {
      pecas = pecas.filter((_, i) => i % PASSO === 0);
      ampliar = Math.sqrt(PASSO);
    } else if (grupo.slot === 'casca' && pecas.length >= PECAS_MINIMAS_CASCA) {
      const tamanho = new Map(pecas.map((p) => [p, diagonal(g, p)]));
      pecas = [...pecas].sort((a, b) => tamanho.get(b)! - tamanho.get(a)!).slice(0, Math.ceil(pecas.length / 3));
    }
    const start = indices.length;
    for (const peca of pecas) {
      const vertices = [...new Set(peca)];
      const centro = [0, 1, 2].map((e) => vertices.reduce((s, v) => s + g.positions[v * 3 + e]!, 0) / vertices.length);
      const novo = new Map<number, number>();
      for (const v of vertices) {
        novo.set(v, positions.length / 3);
        for (let e = 0; e < 3; e++) {
          positions.push(centro[e]! + (g.positions[v * 3 + e]! - centro[e]!) * ampliar);
          normals.push(g.normals[v * 3 + e]!);
        }
        if (temUv) uvs.push(g.uvs[v * 2]!, g.uvs[v * 2 + 1]!);
        for (let e = 0; e < 4; e++) windWeights.push(g.windWeights[v * 4 + e]!);
      }
      for (const v of peca) indices.push(novo.get(v)!);
    }
    groups.push({ ...grupo, start, count: indices.length - start });
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    windWeights: new Float32Array(windWeights),
    indices: new Uint32Array(indices),
    groups,
    vertexCount: positions.length / 3,
    indexCount: indices.length,
    boundsMin: g.boundsMin,
    boundsMax: g.boundsMax,
  };
}
