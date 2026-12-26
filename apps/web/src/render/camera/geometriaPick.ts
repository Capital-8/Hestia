/**
 * Geometria local de cada entidade para o clique e o enquadramento. Plantas e trepadeiras chegam só com o hash da malha
 * do ativo (até dezenas de milhares de vértices): copiar a árvore por planta travaria, então vale a caixa da espécie.
 */

import type { SceneEntity } from '@hestia/plugin-api';

export interface GeometriaLocal {
  positions: readonly number[];
  indices: readonly number[];
}

/** Doze triângulos da caixa, com os cantos na ordem binária (bit 0 = x, bit 1 = y, bit 2 = z). */
const FACES_DA_CAIXA: readonly number[] = [
  0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5,
];

/** Os 8 cantos (locais) da caixa de uma planta; `null` para o que não é planta ou não traz caixa. */
export function cantosDaPlanta(entidade: SceneEntity): number[] | null {
  const caixa = entidade.mesh?.aabb;
  if (!caixa || (entidade.kind !== 'vegetation' && entidade.kind !== 'vine')) return null;
  const cantos: number[] = [];
  for (let i = 0; i < 8; i += 1) cantos.push(caixa[i & 1 ? 3 : 0], caixa[i & 2 ? 4 : 1], caixa[i & 4 ? 5 : 2]);
  return cantos;
}

const completa = (indices: readonly number[], positions: readonly number[]): boolean => indices.length >= 3 && positions.length >= 9;

/** Resolve a geometria de cada entidade; `shared` reaproveita a malha completa do mesmo hash na mesma cena. */
export function resolvedorDeGeometria(entities: readonly SceneEntity[]): (entidade: SceneEntity) => GeometriaLocal | null {
  const porHash = new Map<string, GeometriaLocal>();
  for (const { mesh } of entities) {
    if (mesh && completa(mesh.indices, mesh.positions) && !porHash.has(mesh.hash)) porHash.set(mesh.hash, mesh);
  }
  const caixas = new Map<string, GeometriaLocal>();
  return (entidade) => {
    const malha = entidade.mesh;
    if (!malha) return null;
    if (completa(malha.indices, malha.positions)) return malha;
    const pronta = caixas.get(malha.hash);
    if (pronta) return pronta;
    const cantos = cantosDaPlanta(entidade);
    if (!cantos) return porHash.get(malha.hash) ?? null;
    const caixa = { positions: cantos, indices: FACES_DA_CAIXA };
    caixas.set(malha.hash, caixa);
    return caixa;
  };
}
