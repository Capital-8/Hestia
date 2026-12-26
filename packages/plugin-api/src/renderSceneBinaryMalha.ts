/**
 * Malhas no blob `HSR1` (`CONTRATO-CENA §3.3`): empacota cada hash uma vez, em trechos alinhados a 16 bytes, e troca os
 * arrays das entidades pelo layout binário ou pela referência `shared`.
 */

import type { SceneEntity, SceneMesh, SceneMeshBinaryLayout } from './scene.ts';

const align16 = (n: number): number => (n + 15) & ~15;

export interface PlannedMesh {
  mesh: SceneMesh;
  posOffset: number;
  normOffset: number | null;
  uvOffset: number | null;
  windOffset: number | null;
  idxOffset: number;
  start: number;
  end: number;
}

export function packMeshesBlob(
  meshes: readonly SceneMesh[],
  knownHashes: ReadonlySet<string>,
): { packedByHash: Map<string, PlannedMesh>; blob: Uint8Array | null } {
  const seen = new Set<string>(knownHashes);
  const plans: PlannedMesh[] = [];
  let cursor = 0;
  for (const mesh of meshes) {
    if (!mesh.hash || mesh.shared || seen.has(mesh.hash)) continue;
    if (mesh.positions.length === 0 || mesh.indices.length === 0 || mesh.vertexCount <= 0) continue;
    seen.add(mesh.hash);
    const start = align16(cursor);
    let p = start;
    const posOffset = p;
    p = align16(p + mesh.vertexCount * 12);
    const hasNorm = Boolean(mesh.normals && mesh.normals.length >= mesh.vertexCount * 3);
    const normOffset = hasNorm ? p : null;
    if (hasNorm) p = align16(p + mesh.vertexCount * 12);
    const hasUv = Boolean(mesh.uvs && mesh.uvs.length >= mesh.vertexCount * 2);
    const uvOffset = hasUv ? p : null;
    if (hasUv) p = align16(p + mesh.vertexCount * 8);
    const hasWind = Boolean(mesh.windWeights && mesh.windWeights.length >= mesh.vertexCount * 4);
    const windOffset = hasWind ? p : null;
    if (hasWind) p = align16(p + mesh.vertexCount * 16);
    const idxOffset = p;
    p = align16(p + mesh.indexCount * 4);
    plans.push({ mesh, posOffset, normOffset, uvOffset, windOffset, idxOffset, start, end: p });
    cursor = p;
  }
  if (plans.length === 0 || cursor === 0) return { packedByHash: new Map(), blob: null };

  const blob = new Uint8Array(cursor);
  const view = new DataView(blob.buffer);
  const packedByHash = new Map<string, PlannedMesh>();
  for (const plan of plans) {
    const m = plan.mesh;
    let off = plan.posOffset;
    const posLen = m.vertexCount * 3;
    for (let i = 0; i < posLen; i++, off += 4) view.setFloat32(off, m.positions[i]!, true);
    if (plan.normOffset !== null && m.normals) {
      off = plan.normOffset;
      for (let i = 0; i < posLen; i++, off += 4) view.setFloat32(off, m.normals[i]!, true);
    }
    if (plan.uvOffset !== null && m.uvs) {
      off = plan.uvOffset;
      const uvLen = m.vertexCount * 2;
      for (let i = 0; i < uvLen; i++, off += 4) view.setFloat32(off, m.uvs[i]!, true);
    }
    if (plan.windOffset !== null && m.windWeights) {
      off = plan.windOffset;
      const windLen = m.vertexCount * 4;
      for (let i = 0; i < windLen; i++, off += 4) view.setFloat32(off, m.windWeights[i]!, true);
    }
    off = plan.idxOffset;
    for (let i = 0; i < m.indexCount; i++, off += 4) view.setUint32(off, m.indices[i]! >>> 0, true);
    packedByHash.set(m.hash, plan);
  }
  return { packedByHash, blob };
}

export function projectEntitiesBinary(
  entities: readonly SceneEntity[],
  knownHashes: ReadonlySet<string>,
  packedByHash: ReadonlyMap<string, PlannedMesh>,
  blobLength: number,
  blobId: number,
): SceneEntity[] {
  const emitted = new Set<string>(knownHashes);
  return entities.map((entity) => {
    const mesh = entity.mesh;
    if (!mesh) return entity;
    if (mesh.shared || emitted.has(mesh.hash)) {
      return {
        ...entity,
        mesh: { vertexCount: mesh.vertexCount, indexCount: mesh.indexCount, positions: [], indices: [], groups: mesh.groups, hash: mesh.hash, shared: true },
      };
    }
    const plan = packedByHash.get(mesh.hash);
    if (!plan) return entity;
    emitted.add(mesh.hash);
    const layout: SceneMeshBinaryLayout = {
      positions: { offset: plan.posOffset, type: 'f32x3' },
      ...(plan.normOffset !== null ? { normals: { offset: plan.normOffset, type: 'f32x3' } } : {}),
      ...(plan.uvOffset !== null ? { uvs: { offset: plan.uvOffset, type: 'f32x2' } } : {}),
      ...(plan.windOffset !== null ? { windWeights: { offset: plan.windOffset, type: 'f32x4' } } : {}),
      indices: { offset: plan.idxOffset, type: 'u32' },
    };
    return {
      ...entity,
      mesh: {
        vertexCount: mesh.vertexCount,
        indexCount: mesh.indexCount,
        positions: [],
        indices: [],
        groups: mesh.groups,
        hash: mesh.hash,
        binary: { blobId, byteLength: blobLength, layout },
      },
    };
  });
}
