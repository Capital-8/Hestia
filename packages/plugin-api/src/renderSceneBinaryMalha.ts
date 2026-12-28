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

const MAX_CACHE_MALHAS = 512;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;
const cacheBytesMalha = new Map<string, Uint8Array>();
let cacheBytesTotal = 0;

function empacotarMalhaUnica(m: SceneMesh, plan: PlannedMesh): Uint8Array {
  const cached = cacheBytesMalha.get(m.hash);
  if (cached && cached.byteLength === plan.end - plan.start) {
    // LRU: move para o fim
    cacheBytesMalha.delete(m.hash);
    cacheBytesMalha.set(m.hash, cached);
    return cached;
  }
  const size = plan.end - plan.start;
  const local = new Uint8Array(size);
  const view = new DataView(local.buffer);
  let off = plan.posOffset - plan.start;
  const posLen = m.vertexCount * 3;
  for (let i = 0; i < posLen; i++, off += 4) view.setFloat32(off, m.positions[i]!, true);
  if (plan.normOffset !== null && m.normals) {
    off = plan.normOffset - plan.start;
    for (let i = 0; i < posLen; i++, off += 4) view.setFloat32(off, m.normals[i]!, true);
  }
  if (plan.uvOffset !== null && m.uvs) {
    off = plan.uvOffset - plan.start;
    const uvLen = m.vertexCount * 2;
    for (let i = 0; i < uvLen; i++, off += 4) view.setFloat32(off, m.uvs[i]!, true);
  }
  if (plan.windOffset !== null && m.windWeights) {
    off = plan.windOffset - plan.start;
    const windLen = m.vertexCount * 4;
    for (let i = 0; i < windLen; i++, off += 4) view.setFloat32(off, m.windWeights[i]!, true);
  }
  off = plan.idxOffset - plan.start;
  for (let i = 0; i < m.indexCount; i++, off += 4) view.setUint32(off, m.indices[i]! >>> 0, true);

  if (size <= MAX_CACHE_BYTES / 4) {
    while ((cacheBytesMalha.size >= MAX_CACHE_MALHAS || cacheBytesTotal + size > MAX_CACHE_BYTES) && cacheBytesMalha.size > 0) {
      const oldestKey = cacheBytesMalha.keys().next().value;
      if (oldestKey === undefined) break;
      const old = cacheBytesMalha.get(oldestKey)!;
      cacheBytesMalha.delete(oldestKey);
      cacheBytesTotal -= old.byteLength;
    }
    cacheBytesMalha.set(m.hash, local);
    cacheBytesTotal += size;
  }
  return local;
}

export function planejarMeshesBlob(
  meshes: readonly SceneMesh[],
  knownHashes: ReadonlySet<string>,
): { plans: PlannedMesh[]; cursor: number } {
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
  return { plans, cursor };
}

export function escreverPlanosNoBlob(
  plans: readonly PlannedMesh[],
  blob: Uint8Array,
  packedByHash: Map<string, PlannedMesh>,
  inicio = 0,
  fim = plans.length,
): void {
  for (let idx = inicio; idx < fim; idx++) {
    const plan = plans[idx]!;
    const bytes = empacotarMalhaUnica(plan.mesh, plan);
    blob.set(bytes, plan.start);
    packedByHash.set(plan.mesh.hash, plan);
  }
}

export function packMeshesBlob(
  meshes: readonly SceneMesh[],
  knownHashes: ReadonlySet<string>,
): { packedByHash: Map<string, PlannedMesh>; blob: Uint8Array | null } {
  const { plans, cursor } = planejarMeshesBlob(meshes, knownHashes);
  if (plans.length === 0 || cursor === 0) return { packedByHash: new Map(), blob: null };
  const blob = new Uint8Array(cursor);
  const packedByHash = new Map<string, PlannedMesh>();
  escreverPlanosNoBlob(plans, blob, packedByHash);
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
