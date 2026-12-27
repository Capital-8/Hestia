/**
 * Malha de um ativo de vegetação no formato do contrato de cena (`SceneMesh`): arrays completos, caixa local e o hash
 * de conteúdo que o motor confere (`HSM1`). A conversão e o hash são feitos uma vez por espécie e nível de detalhe
 * (a geometria e os ids de material dependem só da chave).
 */
import { meshHashOf } from '@hestia/model';
import type { GeometriaMalhaVegetacao } from './gerador.ts';

export interface MalhaDeCena {
  hash: string;
  vertexCount: number;
  indexCount: number;
  positions: number[];
  normals: number[];
  uvs: number[];
  /** 4 pesos por vértice (tronco, galho, folha, altura): é o que faz a planta balançar. */
  windWeights: number[];
  indices: number[];
  groups: Array<{ start: number; count: number; materialId: string | null }>;
  /** Caixa local `[minX, minY, minZ, maxX, maxY, maxZ]`. */
  aabb: [number, number, number, number, number, number];
}

/** Referência de uma planta à malha do ativo: só o hash e as contagens, sem os arrays. */
export interface ReferenciaDeMalha extends Pick<MalhaDeCena, 'hash' | 'vertexCount' | 'indexCount' | 'groups' | 'aabb'> {
  positions: number[];
  indices: number[];
  shared: true;
}

const ATIVOS = new Map<string, MalhaDeCena>();

function caixaDe(positions: ArrayLike<number>): MalhaDeCena['aabb'] {
  const caixa: MalhaDeCena['aabb'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 1) {
    const eixo = i % 3;
    caixa[eixo] = Math.min(caixa[eixo]!, positions[i]!);
    caixa[eixo + 3] = Math.max(caixa[eixo + 3]!, positions[i]!);
  }
  return caixa;
}

export function malhaDeAtivo(chave: string, geo: GeometriaMalhaVegetacao, mats: Record<string, string>): MalhaDeCena {
  let malha = ATIVOS.get(chave);
  if (!malha) {
    malha = converterMalha(geo, mats);
    ATIVOS.set(chave, malha);
  }
  return malha;
}

/** A conversão sem guardar: para malhas que são de um só elemento (quem chama guarda junto do elemento). */
export function converterMalha(geo: GeometriaMalhaVegetacao, mats: Record<string, string>): MalhaDeCena {
  const positions = Array.from(geo.positions);
  const normals = Array.from(geo.normals);
  const uvs = Array.from(geo.uvs);
  const indices = Array.from(geo.indices);
  const groups = geo.groups.map((g) => ({ start: g.start, count: g.count, materialId: mats[g.slot] ?? null }));
  return {
    hash: meshHashOf({ positions, normals, uvs, indices, groups }),
    vertexCount: geo.vertexCount,
    indexCount: geo.indexCount,
    positions,
    normals,
    uvs,
    windWeights: Array.from(geo.windWeights),
    indices,
    groups,
    aabb: caixaDe(geo.positions),
  };
}

export function referenciaDaMalha(malha: MalhaDeCena): ReferenciaDeMalha {
  const { hash, vertexCount, indexCount, groups, aabb } = malha;
  return { hash, vertexCount, indexCount, positions: [], indices: [], groups, aabb, shared: true };
}
